/**
 * @file server/core/finance/monthly-profit-target.ts
 * @description Pure, deterministic core math for the Own-Account "Monthly Profit Target Mode".
 *
 * Design (agreed with Admin, Option A):
 *   - Profit cycles run EXPIRY → EXPIRY (NSE monthly F&O expiry = last Tuesday, preponed on holidays).
 *   - Profit withdrawal date = 5th of the month following the cycle's expiry, rolled to the next
 *     trading day if the 5th is a weekend/holiday, and never earlier than expiry + 3 trading days
 *     (T+1 settlement + P&L reconciliation + bank transfer buffer).
 *   - The target only ever REDUCES risk. Sizing multiplier is hard-capped at 1.0x:
 *     no catch-up sizing, no martingale, no averaging down when behind target.
 *
 * v2.0 (backtest-driven, NIFTY+VIX Feb-2015 → Nov-2026, 142 cycles):
 *   - Profit-side throttles (TARGET_LOCKED / AHEAD_PROTECT_GAINS) are OFF by default — capping good
 *     months while bad months take full losses eroded capital to 8–75% of initial across all risk levels.
 *   - Loss-side guards stay ON; MONTHLY_LOSS_HALT now also requests closing open positions (kill-switch).
 *   - Withdrawals default to a FIXED amount (target % of enrollment principal) paid from the accumulated
 *     profit reserve above principal, with a warm-up buffer before the first payout. Principal is never paid out.
 *
 * Compliance (GCR v1.0 + FASP-AI v1.0):
 *   - Zero I/O, zero randomness: same input → same output.
 *   - Holiday awareness is injected via an `isTradingDay` predicate (keeps /core free of services).
 *   - Every evaluation exposes inputs, formula, intermediate steps, engine_version, calculation_timestamp.
 */

export const MONTHLY_PROFIT_TARGET_ENGINE_VERSION = "own-account-monthly-target@2.0.0";
/** Default warm-up: reserve must hold this many monthly payouts before the first withdrawal. */
export const DEFAULT_RESERVE_WARMUP_MONTHS = 3;

/** Default NSE monthly expiry weekday (0=Sun … 2=Tue). NSE moved monthly F&O expiry to Tuesday from Sep-2025. */
export const DEFAULT_MONTHLY_EXPIRY_WEEKDAY = 2;
/** Option A: withdrawal on the 5th of the month after expiry. */
export const DEFAULT_WITHDRAWAL_DAY_OF_MONTH = 5;
/** Minimum trading days between expiry and withdrawal (settlement + reconciliation + transfer). */
export const MIN_TRADING_DAYS_AFTER_EXPIRY = 3;

/** Predicate: is the given IST calendar date (YYYY-MM-DD) a trading day? */
export type TradingDayPredicate = (isoDate: string) => boolean;

/** Fallback predicate (weekends only) used when no holiday calendar is injected. */
export const weekdayOnlyPredicate: TradingDayPredicate = (isoDate) => {
	const dow = weekdayOf(isoDate);
	return dow !== 0 && dow !== 6;
};

// ─────────────────────────────────────────────────────────────────────────────
// Date helpers (pure, UTC-arithmetic on calendar dates to avoid TZ drift)
// ─────────────────────────────────────────────────────────────────────────────

function pad2(n: number): string {
	return n < 10 ? `0${n}` : String(n);
}

/**
 * Purpose: Formats a (year, 1-based month, day) triple as YYYY-MM-DD.
 * Inputs: year, month (1-12), day.  Outputs: ISO date string.
 * Edge cases: Normalises overflow (e.g. month 13 → next year) via Date.UTC.
 */
export function isoDate(year: number, month: number, day: number): string {
	const d = new Date(Date.UTC(year, month - 1, day));
	return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function parseIso(iso: string): { y: number; m: number; d: number } {
	const [y, m, d] = iso.split("-").map(Number);
	return { y, m, d };
}

/** Purpose: Weekday (0=Sun…6=Sat) of an ISO date. */
export function weekdayOf(iso: string): number {
	const { y, m, d } = parseIso(iso);
	return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Purpose: Adds N calendar days to an ISO date. */
export function addCalendarDays(iso: string, days: number): string {
	const { y, m, d } = parseIso(iso);
	return isoDate(y, m, d + days);
}

/**
 * Purpose: Converts an instant to its Asia/Kolkata calendar date (YYYY-MM-DD).
 * Inputs: now (Date). Outputs: IST date key.
 * Edge cases: IST has no DST, so a fixed +05:30 offset is exact.
 */
export function toIstDateKey(now: Date): string {
	const ist = new Date(now.getTime() + 330 * 60 * 1000);
	return `${ist.getUTCFullYear()}-${pad2(ist.getUTCMonth() + 1)}-${pad2(ist.getUTCDate())}`;
}

/** Purpose: Next trading day strictly after `iso` (bounded scan of 30 days). */
export function nextTradingDay(iso: string, isTradingDay: TradingDayPredicate): string {
	let cur = addCalendarDays(iso, 1);
	for (let i = 0; i < 30 && !isTradingDay(cur); i++) cur = addCalendarDays(cur, 1);
	return cur;
}

/** Purpose: Same day if trading day, else the next trading day. */
export function onOrNextTradingDay(iso: string, isTradingDay: TradingDayPredicate): string {
	return isTradingDay(iso) ? iso : nextTradingDay(iso, isTradingDay);
}

/** Purpose: Counts trading days in the inclusive range [fromIso, toIso]. Returns 0 if from > to. */
export function countTradingDays(
	fromIso: string,
	toIso: string,
	isTradingDay: TradingDayPredicate,
): number {
	if (fromIso > toIso) return 0;
	let count = 0;
	let cur = fromIso;
	for (let i = 0; i < 400 && cur <= toIso; i++) {
		if (isTradingDay(cur)) count++;
		cur = addCalendarDays(cur, 1);
	}
	return count;
}

// ─────────────────────────────────────────────────────────────────────────────
// Expiry & withdrawal calendar
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Purpose: NSE monthly F&O expiry for a month = last `expiryWeekday` of the month,
 *          preponed to the previous trading day if it is a holiday.
 * Inputs: year, month (1-12), isTradingDay predicate, expiryWeekday (default Tuesday).
 * Outputs: ISO date of the monthly expiry.
 * Edge cases: e.g. Jan-2027 last Tuesday is 26-Jan (Republic Day) → preponed to Mon 25-Jan.
 */
export function getMonthlyExpiryDate(
	year: number,
	month: number,
	isTradingDay: TradingDayPredicate = weekdayOnlyPredicate,
	expiryWeekday: number = DEFAULT_MONTHLY_EXPIRY_WEEKDAY,
): string {
	let cur = isoDate(year, month + 1, 0); // last calendar day of month
	while (weekdayOf(cur) !== expiryWeekday) cur = addCalendarDays(cur, -1);
	for (let i = 0; i < 10 && !isTradingDay(cur); i++) cur = addCalendarDays(cur, -1);
	return cur;
}

/**
 * Purpose: Withdrawal date for the cycle that ends on `expiryIso` (Option A rule).
 * Inputs: expiryIso, isTradingDay, withdrawalDayOfMonth (default 5).
 * Outputs: ISO withdrawal date.
 * Formula: max( onOrNext(DAY of month after expiry), expiry + MIN_TRADING_DAYS_AFTER_EXPIRY trading days ).
 * Edge cases: Holiday clusters (Diwali) push the date forward automatically.
 */
export function getWithdrawalDateForExpiry(
	expiryIso: string,
	isTradingDay: TradingDayPredicate = weekdayOnlyPredicate,
	withdrawalDayOfMonth: number = DEFAULT_WITHDRAWAL_DAY_OF_MONTH,
): string {
	const { y, m } = parseIso(expiryIso);
	const nominal = onOrNextTradingDay(isoDate(y, m + 1, withdrawalDayOfMonth), isTradingDay);
	let minDate = expiryIso;
	for (let i = 0; i < MIN_TRADING_DAYS_AFTER_EXPIRY; i++) {
		minDate = nextTradingDay(minDate, isTradingDay);
	}
	return nominal >= minDate ? nominal : minDate;
}

export interface ProfitCycle {
	/** Cycle identifier = expiry month, e.g. "2027-01". */
	cycleId: string;
	/** First calendar day of the cycle (day after previous monthly expiry). */
	cycleStart: string;
	/** Monthly expiry date that closes the cycle (inclusive). */
	cycleEnd: string;
	/** Profit withdrawal date for this cycle (Option A). */
	withdrawalDate: string;
}

/**
 * Purpose: Builds the cycle whose expiry falls in (year, month).
 * Inputs: year, month (1-12), predicate, expiry weekday, withdrawal day.
 * Outputs: ProfitCycle.
 */
export function buildCycleForExpiryMonth(
	year: number,
	month: number,
	isTradingDay: TradingDayPredicate = weekdayOnlyPredicate,
	expiryWeekday: number = DEFAULT_MONTHLY_EXPIRY_WEEKDAY,
	withdrawalDayOfMonth: number = DEFAULT_WITHDRAWAL_DAY_OF_MONTH,
): ProfitCycle {
	const prev = parseIso(isoDate(year, month - 1, 1));
	const prevExpiry = getMonthlyExpiryDate(prev.y, prev.m, isTradingDay, expiryWeekday);
	const expiry = getMonthlyExpiryDate(year, month, isTradingDay, expiryWeekday);
	return {
		cycleId: `${year}-${pad2(month)}`,
		cycleStart: addCalendarDays(prevExpiry, 1),
		cycleEnd: expiry,
		withdrawalDate: getWithdrawalDateForExpiry(expiry, isTradingDay, withdrawalDayOfMonth),
	};
}

/**
 * Purpose: Resolves the profit cycle that contains a given IST date.
 * Inputs: todayIso (IST), predicate, expiry weekday, withdrawal day.
 * Outputs: Active ProfitCycle (expiry-to-expiry).
 * Edge cases: Dates after this month's expiry belong to next month's cycle.
 */
export function resolveProfitCycle(
	todayIso: string,
	isTradingDay: TradingDayPredicate = weekdayOnlyPredicate,
	expiryWeekday: number = DEFAULT_MONTHLY_EXPIRY_WEEKDAY,
	withdrawalDayOfMonth: number = DEFAULT_WITHDRAWAL_DAY_OF_MONTH,
): ProfitCycle {
	const { y, m } = parseIso(todayIso);
	const thisMonth = buildCycleForExpiryMonth(y, m, isTradingDay, expiryWeekday, withdrawalDayOfMonth);
	if (todayIso <= thisMonth.cycleEnd) return thisMonth;
	const next = parseIso(isoDate(y, m + 1, 1));
	return buildCycleForExpiryMonth(next.y, next.m, isTradingDay, expiryWeekday, withdrawalDayOfMonth);
}

/**
 * Purpose: Lists the next N cycles (starting from the cycle containing todayIso).
 * Inputs: todayIso, count, predicate, expiry weekday, withdrawal day.
 * Outputs: ProfitCycle[] in chronological order.
 */
export function listUpcomingCycles(
	todayIso: string,
	count: number,
	isTradingDay: TradingDayPredicate = weekdayOnlyPredicate,
	expiryWeekday: number = DEFAULT_MONTHLY_EXPIRY_WEEKDAY,
	withdrawalDayOfMonth: number = DEFAULT_WITHDRAWAL_DAY_OF_MONTH,
): ProfitCycle[] {
	const first = resolveProfitCycle(todayIso, isTradingDay, expiryWeekday, withdrawalDayOfMonth);
	const { y, m } = parseIso(`${first.cycleId}-01`);
	const out: ProfitCycle[] = [];
	for (let i = 0; i < Math.max(0, Math.min(count, 36)); i++) {
		const t = parseIso(isoDate(y, m + i, 1));
		out.push(buildCycleForExpiryMonth(t.y, t.m, isTradingDay, expiryWeekday, withdrawalDayOfMonth));
	}
	return out;
}

/**
 * Purpose: Finds the completed cycle whose withdrawal is due on/before todayIso
 *          (within a catch-up window), i.e. the cycle that the sweep should process.
 * Inputs: todayIso, predicate, expiry weekday, withdrawal day, catchUpDays (default 10).
 * Outputs: ProfitCycle or null if no withdrawal is due.
 */
export function resolveDueWithdrawalCycle(
	todayIso: string,
	isTradingDay: TradingDayPredicate = weekdayOnlyPredicate,
	expiryWeekday: number = DEFAULT_MONTHLY_EXPIRY_WEEKDAY,
	withdrawalDayOfMonth: number = DEFAULT_WITHDRAWAL_DAY_OF_MONTH,
	catchUpDays = 10,
): ProfitCycle | null {
	const { y, m } = parseIso(todayIso);
	for (const offset of [-1, -2]) {
		const t = parseIso(isoDate(y, m + offset, 1));
		const cycle = buildCycleForExpiryMonth(t.y, t.m, isTradingDay, expiryWeekday, withdrawalDayOfMonth);
		if (
			todayIso >= cycle.withdrawalDate &&
			todayIso <= addCalendarDays(cycle.withdrawalDate, catchUpDays)
		) {
			return cycle;
		}
	}
	return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Risk modulation (target-aware, risk-reducing only)
// ─────────────────────────────────────────────────────────────────────────────

export type ProfitTargetState =
	| "DISABLED"
	| "ON_TRACK"
	| "AHEAD_PROTECT_GAINS"
	| "BEHIND_NO_CATCH_UP"
	| "DRAWDOWN_CAUTION"
	| "TARGET_LOCKED"
	| "DAILY_LOSS_HALT"
	| "MONTHLY_LOSS_HALT";

export type OnTargetReachedMode = "halt" | "defensive";

export interface ProfitTargetModulationInput {
	/** Cycle-to-date P&L as % of cycle starting capital (realized + open MTM). */
	cyclePnlPct: number;
	/** Today's P&L as % of today's starting equity. */
	dailyPnlPct: number;
	/** Monthly profit target %, e.g. 2. */
	targetPct: number;
	/** Monthly loss limit % (positive number), e.g. 3. */
	monthlyLossLimitPct: number;
	/** Daily loss limit % (positive number), e.g. 0.75. */
	dailyLossLimitPct: number;
	/** Fraction of the cycle's trading days elapsed (0..1). */
	elapsedFraction: number;
	/** Behaviour once target is reached (only used when profitSideGuards = true). */
	onTargetReached: OnTargetReachedMode;
	/**
	 * Legacy v1 profit-side throttles (TARGET_LOCKED / AHEAD_PROTECT_GAINS). Default false:
	 * backtests showed they erode capital when combined with per-cycle withdrawals.
	 */
	profitSideGuards?: boolean;
}

export interface ProfitTargetModulationResult {
	state: ProfitTargetState;
	/** Position sizing multiplier, ALWAYS within [0, 1]. */
	multiplier: number;
	allowNewEntries: boolean;
	/** When true, only defined-risk (hedged) structures may be opened. */
	forceDefinedRisk: boolean;
	/** Kill-switch: when true the engine must square off open positions in scope (monthly loss limit hit). */
	closeOpenPositions: boolean;
	reason: string;
	explainability: {
		inputs: ProfitTargetModulationInput;
		formula: string;
		intermediate: { expectedPnlPctToDate: number; aheadThresholdPct: number; behindThresholdPct: number };
	};
	engine_version: string;
	calculation_timestamp: string;
}

function clamp(n: number, lo: number, hi: number): number {
	return Math.min(hi, Math.max(lo, n));
}

/**
 * Purpose: Converts cycle progress vs the monthly target into a RISK-REDUCING sizing multiplier.
 * Inputs: ProfitTargetModulationInput; optional `now` for the timestamp.
 * Outputs: ProfitTargetModulationResult (multiplier ∈ [0,1]) with explainability.
 * Rules (evaluated in priority order):
 *   1. cycle P&L ≤ −monthlyLossLimit     → MONTHLY_LOSS_HALT   (0.00x, no entries, CLOSE open positions)
 *   2. daily P&L ≤ −dailyLossLimit       → DAILY_LOSS_HALT     (0.00x, no entries)
 *   3. [profitSideGuards] P&L ≥ target   → TARGET_LOCKED       (halt: 0.00x | defensive: 0.25x defined-risk)
 *   4. cycle P&L ≤ −50% of loss limit    → DRAWDOWN_CAUTION    (0.50x, defined-risk only)
 *   5. [profitSideGuards] ahead of pace  → AHEAD_PROTECT_GAINS (0.50x)
 *   6. cycle P&L < expected − 25% target → BEHIND_NO_CATCH_UP  (1.00x — NEVER above 1.00x)
 *   7. otherwise                         → ON_TRACK            (1.00x)
 * Edge cases: Non-finite inputs are treated as 0; elapsedFraction is clamped to [0,1].
 */
export function evaluateProfitTargetModulation(
	rawInput: ProfitTargetModulationInput,
	now: Date = new Date(),
): ProfitTargetModulationResult {
	const safe = (n: number) => (Number.isFinite(n) ? n : 0);
	const input: ProfitTargetModulationInput = {
		...rawInput,
		cyclePnlPct: safe(rawInput.cyclePnlPct),
		dailyPnlPct: safe(rawInput.dailyPnlPct),
		targetPct: Math.max(0.01, safe(rawInput.targetPct)),
		monthlyLossLimitPct: Math.max(0.01, Math.abs(safe(rawInput.monthlyLossLimitPct))),
		dailyLossLimitPct: Math.max(0.01, Math.abs(safe(rawInput.dailyLossLimitPct))),
		elapsedFraction: clamp(safe(rawInput.elapsedFraction), 0, 1),
	};

	const expected = input.targetPct * input.elapsedFraction;
	const aheadThreshold = expected + 0.25 * input.targetPct;
	const behindThreshold = expected - 0.25 * input.targetPct;
	const r2 = (n: number) => Number(n.toFixed(4));

	const build = (
		state: ProfitTargetState,
		multiplier: number,
		allowNewEntries: boolean,
		forceDefinedRisk: boolean,
		reason: string,
		closeOpenPositions = false,
	): ProfitTargetModulationResult => ({
		state,
		multiplier: clamp(multiplier, 0, 1),
		allowNewEntries,
		forceDefinedRisk,
		closeOpenPositions,
		reason,
		explainability: {
			inputs: input,
			formula:
				"expected = target × elapsed; ahead if pnl ≥ expected + 0.25×target; behind if pnl < expected − 0.25×target; multiplier ∈ [0,1] (risk-reducing only); profit-side throttles only when profitSideGuards=true",
			intermediate: {
				expectedPnlPctToDate: r2(expected),
				aheadThresholdPct: r2(aheadThreshold),
				behindThresholdPct: r2(behindThreshold),
			},
		},
		engine_version: MONTHLY_PROFIT_TARGET_ENGINE_VERSION,
		calculation_timestamp: now.toISOString(),
	});

	const pnl = input.cyclePnlPct;
	const profitSide = input.profitSideGuards === true;
	if (pnl <= -input.monthlyLossLimitPct) {
		return build("MONTHLY_LOSS_HALT", 0, false, true,
			`Monthly loss limit hit (${pnl.toFixed(2)}% ≤ −${input.monthlyLossLimitPct}%). Kill-switch: squaring off open positions; new entries paused until next expiry cycle.`,
			true);
	}
	if (input.dailyPnlPct <= -input.dailyLossLimitPct) {
		return build("DAILY_LOSS_HALT", 0, false, true,
			`Daily loss limit hit (${input.dailyPnlPct.toFixed(2)}% ≤ −${input.dailyLossLimitPct}%). New entries paused for today.`);
	}
	if (profitSide && pnl >= input.targetPct) {
		return input.onTargetReached === "defensive"
			? build("TARGET_LOCKED", 0.25, true, true,
				`Monthly target reached (${pnl.toFixed(2)}% ≥ ${input.targetPct}%). Defensive mode: 0.25x, defined-risk only.`)
			: build("TARGET_LOCKED", 0, false, true,
				`Monthly target reached (${pnl.toFixed(2)}% ≥ ${input.targetPct}%). Gains locked — no new entries this cycle.`);
	}
	if (pnl <= -0.5 * input.monthlyLossLimitPct) {
		return build("DRAWDOWN_CAUTION", 0.5, true, true,
			`Cycle drawdown ${pnl.toFixed(2)}% beyond half the loss limit. De-risking to 0.50x, defined-risk only.`);
	}
	if (profitSide && pnl >= aheadThreshold) {
		return build("AHEAD_PROTECT_GAINS", 0.5, true, false,
			`Ahead of pace (${pnl.toFixed(2)}% vs expected ${expected.toFixed(2)}%). Halving size to protect gains.`);
	}
	if (pnl < behindThreshold) {
		return build("BEHIND_NO_CATCH_UP", 1, true, false,
			`Behind pace (${pnl.toFixed(2)}% vs expected ${expected.toFixed(2)}%). Normal sizing — catch-up/martingale sizing is prohibited.`);
	}
	return build("ON_TRACK", 1, true, false,
		`On track (${pnl.toFixed(2)}% vs expected ${expected.toFixed(2)}%). Normal sizing.`);
}

/**
 * Purpose: Amount eligible for withdrawal for a completed cycle — realized profit only, capped at target.
 * Inputs: cycleRealizedPnlInr (LIVE engines only), capitalBaseInr, targetPct, availableCashInr.
 * Outputs: { amountInr, cappedBy } — floored to whole rupees, never negative, never touches capital.
 * Formula: min( max(0, realized), capital × target%, availableCash ).
 */
export function computeProfitSweepAmount(params: {
	cycleRealizedPnlInr: number;
	capitalBaseInr: number;
	targetPct: number;
	availableCashInr: number;
}): { amountInr: number; cappedBy: "no_profit" | "realized_profit" | "target_cap" | "available_cash" } {
	const realized = Number.isFinite(params.cycleRealizedPnlInr) ? params.cycleRealizedPnlInr : 0;
	if (realized <= 0) return { amountInr: 0, cappedBy: "no_profit" };
	const targetCap = Math.max(0, params.capitalBaseInr) * (Math.max(0, params.targetPct) / 100);
	const cash = Math.max(0, Number.isFinite(params.availableCashInr) ? params.availableCashInr : 0);
	const amount = Math.min(realized, targetCap, cash);
	const cappedBy =
		amount === realized ? "realized_profit" : amount === targetCap ? "target_cap" : "available_cash";
	return { amountInr: Math.max(0, Math.floor(amount)), cappedBy };
}


// ─────────────────────────────────────────────────────────────────────────────
// v2.0 — Fixed-amount withdrawal from accumulated profit reserve
// ─────────────────────────────────────────────────────────────────────────────

export type ReserveWithdrawalCappedBy =
	| "no_reserve"
	| "warmup"
	| "fixed_amount"
	| "reserve_limit"
	| "available_cash";

export interface ReserveWithdrawalInput {
	/** Capital locked at enrollment — never withdrawn. */
	principalInr: number;
	/** Current equity EXCLUDING open MTM (realized only). */
	realizedEquityInr: number;
	/** Non-rejected withdrawals already drafted since enrollment (not reflected in engine equity). */
	withdrawnToDateInr: number;
	/** Monthly payout as % of principal, e.g. 2. */
	monthlyWithdrawalPct: number;
	availableCashInr: number;
	/** Reserve must hold this many monthly payouts before the FIRST withdrawal. */
	warmupMonths: number;
	/** True once at least one non-rejected withdrawal has been drafted. */
	withdrawalsStarted: boolean;
}

export interface ReserveWithdrawalResult {
	amountInr: number;
	cappedBy: ReserveWithdrawalCappedBy;
	reserveInr: number;
	fixedAmountInr: number;
	warmupRequiredInr: number;
	explainability: { inputs: ReserveWithdrawalInput; formula: string };
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Purpose: Fixed monthly withdrawal paid out of the accumulated profit reserve (v2.0 default mode).
 * Inputs: ReserveWithdrawalInput; optional `now` for the timestamp.
 * Outputs: ReserveWithdrawalResult — whole rupees, never negative, NEVER dips into principal.
 * Formula: reserve = realizedEquity − withdrawnToDate − principal;  fixed = principal × pct;
 *          first payout requires reserve ≥ warmupMonths × fixed;
 *          amount = min(fixed, reserve, availableCash).
 * Edge cases: Non-finite inputs → 0. Losing streak that empties the reserve → 0 (no_reserve), capital untouched.
 */
export function computeReserveWithdrawalAmount(
	raw: ReserveWithdrawalInput,
	now: Date = new Date(),
): ReserveWithdrawalResult {
	const safe = (n: number) => (Number.isFinite(n) ? n : 0);
	const input: ReserveWithdrawalInput = {
		...raw,
		principalInr: Math.max(0, safe(raw.principalInr)),
		realizedEquityInr: safe(raw.realizedEquityInr),
		withdrawnToDateInr: Math.max(0, safe(raw.withdrawnToDateInr)),
		monthlyWithdrawalPct: Math.max(0, safe(raw.monthlyWithdrawalPct)),
		availableCashInr: Math.max(0, safe(raw.availableCashInr)),
		warmupMonths: Math.max(0, Math.floor(safe(raw.warmupMonths))),
	};
	const reserve = input.realizedEquityInr - input.withdrawnToDateInr - input.principalInr;
	const fixed = input.principalInr * (input.monthlyWithdrawalPct / 100);
	const warmupRequired = input.withdrawalsStarted ? 0 : input.warmupMonths * fixed;
	const r2 = (n: number) => Number(n.toFixed(2));

	const out = (amountInr: number, cappedBy: ReserveWithdrawalCappedBy): ReserveWithdrawalResult => ({
		amountInr: Math.max(0, Math.floor(amountInr)),
		cappedBy,
		reserveInr: r2(reserve),
		fixedAmountInr: r2(fixed),
		warmupRequiredInr: r2(warmupRequired),
		explainability: {
			inputs: input,
			formula:
				"reserve = realizedEquity − withdrawnToDate − principal; fixed = principal × pct; first payout needs reserve ≥ warmupMonths × fixed; amount = min(fixed, reserve, cash)",
		},
		engine_version: MONTHLY_PROFIT_TARGET_ENGINE_VERSION,
		calculation_timestamp: now.toISOString(),
	});

	if (reserve <= 0 || fixed <= 0) return out(0, "no_reserve");
	if (!input.withdrawalsStarted && reserve < warmupRequired) return out(0, "warmup");
	const amount = Math.min(fixed, reserve, input.availableCashInr);
	const cappedBy: ReserveWithdrawalCappedBy =
		amount === fixed ? "fixed_amount" : amount === reserve ? "reserve_limit" : "available_cash";
	return out(amount, cappedBy);
}

export interface GapRiskAssessment {
	level: "ok" | "warning";
	enforceable: boolean;
	message: string;
}

/**
 * Purpose: Flags configurations where a single overnight gap can breach the monthly loss limit.
 * Inputs: maxRiskPerTradePct (max loss of one position as % of capital), monthlyLossLimitPct.
 * Outputs: GapRiskAssessment. Edge cases: non-positive inputs → treated as not enforceable (warning).
 */
export function assessGapRisk(maxRiskPerTradePct: number, monthlyLossLimitPct: number): GapRiskAssessment {
	const risk = Number.isFinite(maxRiskPerTradePct) ? maxRiskPerTradePct : 0;
	const limit = Number.isFinite(monthlyLossLimitPct) ? monthlyLossLimitPct : 0;
	if (risk <= 0 || limit <= 0) {
		return { level: "warning", enforceable: false, message: "Per-trade risk or monthly loss limit not configured." };
	}
	if (risk > limit) {
		return {
			level: "warning",
			enforceable: false,
			message: `Per-trade max loss ${risk}% exceeds the ${limit}% monthly loss limit — one overnight gap can breach the limit before the kill-switch can act.`,
		};
	}
	return { level: "ok", enforceable: true, message: `Per-trade max loss ${risk}% is within the ${limit}% monthly loss limit.` };
}
