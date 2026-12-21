/**
 * @file server/services/own-account/monthly-profit-target-service.ts
 * @description Own-Account "Monthly Profit Target Mode" orchestration for the proprietary algo desk.
 *
 * Responsibilities:
 *   1. Persist Admin config (target %, loss limits, withdrawal day = 5th, engine scope) in `admin_settings`.
 *   2. Compute live expiry-to-expiry cycle P&L from `prop_paper_*` tables and expose a cached,
 *      RISK-REDUCING sizing guard consumed by the prop algo engine (multiplier ∈ [0, 1]).
 *   3. On the withdrawal date (5th of the month after NSE monthly expiry, next trading day if holiday),
 *      stage an Clara-EA own-account `bank_transfer_draft` for LIVE engines only. Paper-mode profits are
 *      reported as simulated and never drafted. Two withdrawal modes:
 *        - "reserve" (v2.0 default): FIXED amount = target % of enrollment principal, paid only from the
 *          accumulated realized profit reserve above principal, after a warm-up buffer. Principal is never paid out.
 *        - "cycle_profit" (legacy v1): that cycle's realized profit, capped at target % of capital.
 *      The backtest (NIFTY+VIX 2015–2026) showed the legacy mode + profit-side throttles eroded capital.
 *
 * Compliance (GCR v1.0 + FASP-AI v1.0 + FINTEK-POL-PRO-ALGO-2026-01):
 *   - Never executes a bank transfer: drafts go through the existing 2-step Clara-EA confirmation + bank OTP.
 *   - Idempotent sweep keyed by cycleId (`own_account_profit_sweep:<cycleId>`).
 *   - Self-healing: guard evaluation failures fall back to a conservative 0.5x multiplier, never crash the engine.
 *   - Structured logs { event, user_id, latency_ms, status } + audit trail for every sweep.
 */

import { db } from "../../db";
import { adminSettings } from "@shared/schema";
import { aiAdminTasks } from "@shared/schema/admin-copilot";
import { propPaperAccounts, propPaperTrades } from "@shared/schema/prop-algo-paper";
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { logger, auditLog } from "../../logger";
import { marketHolidayService } from "../market-holiday-service";
import { createOwnAccountActionDraft } from "../admin-copilot/eaOwnAccountService";
import {
	DEFAULT_MONTHLY_EXPIRY_WEEKDAY,
	DEFAULT_RESERVE_WARMUP_MONTHS,
	DEFAULT_WITHDRAWAL_DAY_OF_MONTH,
	MONTHLY_PROFIT_TARGET_ENGINE_VERSION,
	assessGapRisk,
	computeProfitSweepAmount,
	computeReserveWithdrawalAmount,
	countTradingDays,
	evaluateProfitTargetModulation,
	listUpcomingCycles,
	resolveDueWithdrawalCycle,
	resolveProfitCycle,
	toIstDateKey,
	type OnTargetReachedMode,
	type ProfitCycle,
	type ProfitTargetModulationResult,
	type TradingDayPredicate,
} from "../../core/finance/monthly-profit-target";

// ─────────────────────────────────────────────────────────────────────────────
// Types & constants
// ─────────────────────────────────────────────────────────────────────────────

/** India prop engines eligible for INR profit withdrawal (US/Alpaca engines are excluded). */
export const DEFAULT_PROFIT_TARGET_ENGINE_IDS = [
	"potd-tactical-alpha",
	"bharat-alpha-baskets",
	"long-short-derivatives",
	"model-portfolio-core",
] as const;

const CONFIG_KEY = "own_account_monthly_profit_target";
const SWEEP_KEY_PREFIX = "own_account_profit_sweep:";
const GUARD_CACHE_TTL_MS = 60_000;
const FALLBACK_MULTIPLIER = 0.5;

export type WithdrawalMode = "reserve" | "cycle_profit";

export interface MonthlyProfitTargetConfig {
	enabled: boolean;
	targetPct: number;
	monthlyLossLimitPct: number;
	dailyLossLimitPct: number;
	/** Option A: 5th of the month after monthly expiry. */
	withdrawalDayOfMonth: number;
	onTargetReached: OnTargetReachedMode;
	/** v2.0: "reserve" = fixed payout from profit reserve (default); "cycle_profit" = legacy capped cycle profit. */
	withdrawalMode: WithdrawalMode;
	/** Reserve must hold this many monthly payouts before the first withdrawal (0–12). */
	warmupMonths: number;
	/** Legacy profit-side throttles (TARGET_LOCKED / AHEAD_PROTECT_GAINS). Default false. */
	profitSideGuards: boolean;
	/** Declared max loss of a single position as % of capital — used for the gap-risk warning. */
	maxRiskPerTradePct: number;
	/** Realized equity per engine locked at enrollment — never withdrawn. */
	principalByEngine: Record<string, number>;
	principalSetAt: string | null;
	engineIds: string[];
	/** Admin who owns the withdrawal draft (must be the signed-in admin who configured it). */
	ownerAdminUserId: string | null;
	beneficiaryLabel: string;
	/** Locked invariants. */
	maxSizingMultiplier: 1;
	autonomousWithdrawalAllowed: false;
	updatedAt: string;
	updatedBy: string | null;
	engine_version: string;
}

export interface CycleSnapshot {
	cycle: ProfitCycle;
	todayIst: string;
	capitalBaseInr: number;
	totalEquityInr: number;
	realizedInCycleInr: number;
	openMtmInr: number;
	cyclePnlInr: number;
	cyclePnlPct: number;
	dailyPnlPct: number;
	elapsedTradingDays: number;
	totalTradingDays: number;
	elapsedFraction: number;
	liveEngineIds: string[];
}

export type SweepStatus =
	| "DRAFTED"
	| "NO_PROFIT"
	| "PAPER_ONLY_SIMULATED"
	| "BLOCKED"
	| "NOT_DUE"
	| "DISABLED"
	| "DRY_RUN";

export interface SweepResult {
	status: SweepStatus;
	cycleId: string | null;
	withdrawalDate: string | null;
	amountInr: number;
	cappedBy?: string;
	withdrawalMode?: WithdrawalMode;
	reserveInr?: number;
	principalInr?: number;
	withdrawnToDateInr?: number;
	warmupRequiredInr?: number;
	realizedProfitInr?: number;
	capitalBaseInr?: number;
	draftActionId?: string;
	message: string;
	retryable: boolean;
	engine_version: string;
	calculation_timestamp: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Holiday-aware NSE trading-day predicate (injected into pure core math). */
const nseTradingDay: TradingDayPredicate = (iso) => marketHolidayService.isTradingDay(iso, "NSE");

function expiryWeekday(): number {
	const raw = Number(process.env.NSE_MONTHLY_EXPIRY_WEEKDAY);
	return Number.isInteger(raw) && raw >= 1 && raw <= 5 ? raw : DEFAULT_MONTHLY_EXPIRY_WEEKDAY;
}

function clampNum(n: unknown, lo: number, hi: number, fallback: number): number {
	const v = Number(n);
	return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}

function defaultConfig(): MonthlyProfitTargetConfig {
	return {
		enabled: false,
		targetPct: 2,
		monthlyLossLimitPct: 3,
		dailyLossLimitPct: 0.75,
		withdrawalDayOfMonth: DEFAULT_WITHDRAWAL_DAY_OF_MONTH,
		onTargetReached: "halt",
		withdrawalMode: "reserve",
		warmupMonths: DEFAULT_RESERVE_WARMUP_MONTHS,
		profitSideGuards: false,
		maxRiskPerTradePct: 3,
		principalByEngine: {},
		principalSetAt: null,
		engineIds: [...DEFAULT_PROFIT_TARGET_ENGINE_IDS],
		ownerAdminUserId: null,
		beneficiaryLabel: "Primary own bank account",
		maxSizingMultiplier: 1,
		autonomousWithdrawalAllowed: false,
		updatedAt: new Date(0).toISOString(),
		updatedBy: null,
		engine_version: MONTHLY_PROFIT_TARGET_ENGINE_VERSION,
	};
}

function normaliseConfig(raw: Record<string, unknown>, base: MonthlyProfitTargetConfig): MonthlyProfitTargetConfig {
	const allowedEngines = new Set<string>(DEFAULT_PROFIT_TARGET_ENGINE_IDS);
	const engineIds = Array.isArray(raw.engineIds)
		? (raw.engineIds as unknown[]).map(String).filter((id) => allowedEngines.has(id))
		: base.engineIds;
	return {
		enabled: typeof raw.enabled === "boolean" ? raw.enabled : base.enabled,
		targetPct: clampNum(raw.targetPct, 0.25, 5, base.targetPct),
		monthlyLossLimitPct: clampNum(raw.monthlyLossLimitPct, 0.5, 10, base.monthlyLossLimitPct),
		dailyLossLimitPct: clampNum(raw.dailyLossLimitPct, 0.25, 5, base.dailyLossLimitPct),
		withdrawalDayOfMonth: Math.round(clampNum(raw.withdrawalDayOfMonth, 3, 10, base.withdrawalDayOfMonth)),
		onTargetReached: raw.onTargetReached === "defensive" ? "defensive" : raw.onTargetReached === "halt" ? "halt" : base.onTargetReached,
		withdrawalMode:
			raw.withdrawalMode === "cycle_profit" ? "cycle_profit" : raw.withdrawalMode === "reserve" ? "reserve" : base.withdrawalMode,
		warmupMonths: Math.round(clampNum(raw.warmupMonths, 0, 12, base.warmupMonths)),
		profitSideGuards: typeof raw.profitSideGuards === "boolean" ? raw.profitSideGuards : base.profitSideGuards,
		maxRiskPerTradePct: clampNum(raw.maxRiskPerTradePct, 0.1, 50, base.maxRiskPerTradePct),
		principalByEngine: normalisePrincipalMap(raw.principalByEngine, base.principalByEngine, allowedEngines),
		principalSetAt: typeof raw.principalSetAt === "string" ? raw.principalSetAt : base.principalSetAt,
		engineIds: engineIds.length > 0 ? engineIds : base.engineIds,
		ownerAdminUserId: typeof raw.ownerAdminUserId === "string" ? raw.ownerAdminUserId : base.ownerAdminUserId,
		beneficiaryLabel:
			typeof raw.beneficiaryLabel === "string" && raw.beneficiaryLabel.trim()
				? raw.beneficiaryLabel.trim().slice(0, 120)
				: base.beneficiaryLabel,
		maxSizingMultiplier: 1,
		autonomousWithdrawalAllowed: false,
		updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : base.updatedAt,
		updatedBy: typeof raw.updatedBy === "string" ? raw.updatedBy : base.updatedBy,
		engine_version: MONTHLY_PROFIT_TARGET_ENGINE_VERSION,
	};
}

/** Purpose: Sanitises the per-engine principal map (finite, positive, allowed engines only). */
function normalisePrincipalMap(
	raw: unknown,
	base: Record<string, number>,
	allowed: Set<string>,
): Record<string, number> {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
	const out: Record<string, number> = {};
	for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
		const n = Number(v);
		if (allowed.has(k) && Number.isFinite(n) && n > 0) out[k] = Number(n.toFixed(2));
	}
	return out;
}

/** Realized (ex-open-MTM) equity of a prop paper/live account. */
function realizedEquityOf(a: { totalEquity: unknown; unrealizedPnl: unknown }): number {
	return Number(a.totalEquity) - Number(a.unrealizedPnl || 0);
}

/** IST day boundaries as UTC instants. */
function istStartOfDay(iso: string): Date {
	return new Date(`${iso}T00:00:00+05:30`);
}
function istEndOfDay(iso: string): Date {
	return new Date(`${iso}T23:59:59.999+05:30`);
}

async function upsertSetting(key: string, value: unknown, description: string, updatedBy: string | null) {
	const now = new Date();
	const [existing] = await db
		.select({ id: adminSettings.id })
		.from(adminSettings)
		.where(eq(adminSettings.key, key))
		.limit(1);
	if (existing) {
		await db
			.update(adminSettings)
			.set({ value, updatedBy, updatedAt: now })
			.where(eq(adminSettings.id, existing.id));
	} else {
		await db.insert(adminSettings).values({ key, value, description, updatedBy, updatedAt: now });
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// Service
// ─────────────────────────────────────────────────────────────────────────────

class MonthlyProfitTargetService {
	private guardCache: { at: number; result: ProfitTargetModulationResult; config: MonthlyProfitTargetConfig } | null = null;

	/**
	 * Purpose: Reads the monthly profit target config.
	 * Inputs: none. Outputs: MonthlyProfitTargetConfig (safe disabled default on missing/DB error).
	 */
	async getConfig(): Promise<MonthlyProfitTargetConfig> {
		const base = defaultConfig();
		try {
			const [row] = await db.select().from(adminSettings).where(eq(adminSettings.key, CONFIG_KEY)).limit(1);
			if (!row?.value || typeof row.value !== "object") return base;
			return normaliseConfig(row.value as Record<string, unknown>, base);
		} catch {
			return base;
		}
	}

	/**
	 * Purpose: Updates config. The updating admin becomes the withdrawal draft owner.
	 * Inputs: adminUserId, partial config. Outputs: saved config.
	 * Edge cases: Locked invariants (max multiplier 1.0, no autonomous withdrawal) cannot be overridden.
	 */
	async updateConfig(
		adminUserId: string,
		patch: Partial<Pick<MonthlyProfitTargetConfig,
			"enabled" | "targetPct" | "monthlyLossLimitPct" | "dailyLossLimitPct" |
			"withdrawalDayOfMonth" | "onTargetReached" | "engineIds" | "beneficiaryLabel" |
			"withdrawalMode" | "warmupMonths" | "profitSideGuards" | "maxRiskPerTradePct">> & {
			/** Re-lock principal at current realized equity (e.g. after adding capital). */
			resetPrincipal?: boolean;
		},
	): Promise<MonthlyProfitTargetConfig> {
		const startMs = Date.now();
		const current = await this.getConfig();
		const { resetPrincipal, ...cleanPatch } = patch;
		const next = normaliseConfig(
			{ ...cleanPatch, ownerAdminUserId: adminUserId, updatedBy: adminUserId, updatedAt: new Date().toISOString() },
			current,
		);

		// Lock principal at enrollment (and for newly-scoped engines). Principal is never withdrawn.
		if (next.enabled) {
			const missing = next.engineIds.filter((id) => resetPrincipal || !(id in next.principalByEngine));
			if (missing.length > 0) {
				const accounts = await db.select().from(propPaperAccounts).where(inArray(propPaperAccounts.engineId, missing));
				const map = resetPrincipal ? {} : { ...next.principalByEngine };
				for (const a of accounts) {
					const eq0 = realizedEquityOf(a);
					map[a.engineId] = Number((eq0 > 0 ? eq0 : Number(a.initialCapital)).toFixed(2));
				}
				next.principalByEngine = map;
				next.principalSetAt = resetPrincipal || !next.principalSetAt ? new Date().toISOString() : next.principalSetAt;
			}
		}

		await upsertSetting(CONFIG_KEY, next, "Own-account monthly profit target mode (expiry-to-expiry, 5th-of-month withdrawal)", adminUserId);
		this.guardCache = null;

		await auditLog({
			userId: adminUserId,
			userRole: "admin",
			agentType: "own_account_profit_target",
			agentAction: "config_updated",
			entityId: CONFIG_KEY,
			entityType: "admin_settings",
			inputContext: patch as Record<string, unknown>,
			outputSummary: `Monthly profit target ${next.enabled ? "ENABLED" : "disabled"}: target ${next.targetPct}%, mode ${next.withdrawalMode}, warm-up ${next.warmupMonths}m, monthly loss limit ${next.monthlyLossLimitPct}%, daily ${next.dailyLossLimitPct}%, withdrawal day ${next.withdrawalDayOfMonth}, principal ₹${Object.values(next.principalByEngine).reduce((s, v) => s + v, 0).toFixed(0)}`,
			approvalStatus: "approved",
			approvingAdmin: adminUserId,
			latencyMs: Date.now() - startMs,
			status: "success",
			source: "api",
		});
		logger.info("[MonthlyProfitTarget] Config updated", {
			event: "OWN_ACCOUNT_PROFIT_TARGET_CONFIG_UPDATED",
			user_id: adminUserId,
			latency_ms: Date.now() - startMs,
			status: "success",
		});
		return next;
	}

	/**
	 * Purpose: Live snapshot of the active expiry-to-expiry cycle for scoped engines.
	 * Inputs: config, now. Outputs: CycleSnapshot.
	 * Formula: cyclePnl = Σ trade.netPnl (executed within cycle) + Σ open unrealized MTM;
	 *          capitalBase = totalEquity − cyclePnl (≈ equity at cycle start).
	 * Edge cases: Empty scope → zeros; capital base falls back to Σ initialCapital.
	 */
	async getCycleSnapshot(config: MonthlyProfitTargetConfig, now: Date = new Date()): Promise<CycleSnapshot> {
		const todayIst = toIstDateKey(now);
		const cycle = resolveProfitCycle(todayIst, nseTradingDay, expiryWeekday(), config.withdrawalDayOfMonth);

		const accounts = await db
			.select()
			.from(propPaperAccounts)
			.where(inArray(propPaperAccounts.engineId, config.engineIds));

		const [{ realized }] = await db
			.select({ realized: sql<string>`coalesce(sum(${propPaperTrades.netPnl}), 0)` })
			.from(propPaperTrades)
			.where(
				and(
					inArray(propPaperTrades.engineId, config.engineIds),
					gte(propPaperTrades.executedAt, istStartOfDay(cycle.cycleStart)),
					lte(propPaperTrades.executedAt, now),
				),
			);

		const totalEquityInr = accounts.reduce((s, a) => s + Number(a.totalEquity), 0);
		const openMtmInr = accounts.reduce((s, a) => s + Number(a.unrealizedPnl), 0);
		const dailyStart = accounts.reduce((s, a) => s + Number(a.dailyStartEquity), 0);
		const realizedInCycleInr = Number(realized) || 0;
		const cyclePnlInr = realizedInCycleInr + openMtmInr;
		const initialCapital = accounts.reduce((s, a) => s + Number(a.initialCapital), 0);
		const capitalBaseInr = totalEquityInr - cyclePnlInr > 0 ? totalEquityInr - cyclePnlInr : initialCapital;

		const totalTradingDays = Math.max(1, countTradingDays(cycle.cycleStart, cycle.cycleEnd, nseTradingDay));
		const elapsedTradingDays = countTradingDays(cycle.cycleStart, todayIst, nseTradingDay);

		return {
			cycle,
			todayIst,
			capitalBaseInr: Number(capitalBaseInr.toFixed(2)),
			totalEquityInr: Number(totalEquityInr.toFixed(2)),
			realizedInCycleInr: Number(realizedInCycleInr.toFixed(2)),
			openMtmInr: Number(openMtmInr.toFixed(2)),
			cyclePnlInr: Number(cyclePnlInr.toFixed(2)),
			cyclePnlPct: capitalBaseInr > 0 ? Number(((cyclePnlInr / capitalBaseInr) * 100).toFixed(4)) : 0,
			dailyPnlPct: dailyStart > 0 ? Number((((totalEquityInr - dailyStart) / dailyStart) * 100).toFixed(4)) : 0,
			elapsedTradingDays,
			totalTradingDays,
			elapsedFraction: Number(Math.min(1, elapsedTradingDays / totalTradingDays).toFixed(4)),
			liveEngineIds: accounts.filter((a) => a.executionMode === "UPSTOX_LIVE").map((a) => a.engineId),
		};
	}

	/**
	 * Purpose: Risk-reducing sizing guard for one prop engine (cached 60s, desk-level evaluation).
	 * Inputs: engineId. Outputs: ProfitTargetModulationResult (multiplier ∈ [0,1]).
	 * Edge cases: Disabled / out-of-scope engine → 1.0x pass-through. Evaluation failure → 0.5x fallback.
	 */
	async getSizingGuard(engineId: string, now: Date = new Date()): Promise<ProfitTargetModulationResult> {
		const passThrough = (reason: string): ProfitTargetModulationResult => ({
			...evaluateProfitTargetModulation({
				cyclePnlPct: 0, dailyPnlPct: 0, targetPct: 2, monthlyLossLimitPct: 3,
				dailyLossLimitPct: 0.75, elapsedFraction: 0, onTargetReached: "halt",
			}, now),
			state: "DISABLED",
			multiplier: 1,
			allowNewEntries: true,
			forceDefinedRisk: false,
			closeOpenPositions: false,
			reason,
		});

		try {
			if (this.guardCache && now.getTime() - this.guardCache.at < GUARD_CACHE_TTL_MS) {
				const { config, result } = this.guardCache;
				if (!config.enabled) return passThrough("Monthly profit target mode disabled");
				if (!config.engineIds.includes(engineId)) return passThrough("Engine outside profit-target scope");
				return result;
			}

			const config = await this.getConfig();
			if (!config.enabled) {
				this.guardCache = { at: now.getTime(), config, result: passThrough("Monthly profit target mode disabled") };
				return this.guardCache.result;
			}
			const snap = await this.getCycleSnapshot(config, now);
			const result = evaluateProfitTargetModulation({
				cyclePnlPct: snap.cyclePnlPct,
				dailyPnlPct: snap.dailyPnlPct,
				targetPct: config.targetPct,
				monthlyLossLimitPct: config.monthlyLossLimitPct,
				dailyLossLimitPct: config.dailyLossLimitPct,
				elapsedFraction: snap.elapsedFraction,
				onTargetReached: config.onTargetReached,
				profitSideGuards: config.profitSideGuards,
			}, now);
			this.guardCache = { at: now.getTime(), config, result };
			if (!config.engineIds.includes(engineId)) return passThrough("Engine outside profit-target scope");
			return result;
		} catch (err) {
			logger.warn("[MonthlyProfitTarget] Guard evaluation failed — conservative fallback applied", {
				event: "OWN_ACCOUNT_PROFIT_TARGET_GUARD_FALLBACK",
				engineId,
				error_code: "PROFIT_TARGET_GUARD_UNAVAILABLE",
				message: err instanceof Error ? err.message : String(err),
				retryable: true,
				status: "degraded",
			});
			return {
				...passThrough("Guard unavailable — conservative 0.50x fallback"),
				state: "DRAWDOWN_CAUTION",
				multiplier: FALLBACK_MULTIPLIER,
				forceDefinedRisk: true,
				closeOpenPositions: false,
			};
		}
	}

	/**
	 * Purpose: Sum of non-rejected withdrawals drafted since principal was locked.
	 * Inputs: config. Outputs: { withdrawnToDateInr, withdrawalsStarted }.
	 * Edge cases: Drafts rejected in Clara-EA are excluded (money stays in the reserve).
	 *             Engine equity does not reflect external bank transfers, so drafted amounts are subtracted here.
	 */
	async getWithdrawnToDate(config: MonthlyProfitTargetConfig): Promise<{ withdrawnToDateInr: number; withdrawalsStarted: boolean }> {
		const rows = await db
			.select({ value: adminSettings.value })
			.from(adminSettings)
			.where(sql`${adminSettings.key} like ${SWEEP_KEY_PREFIX + "%"}`);
		const drafted = rows
			.map((r) => r.value as SweepResult)
			.filter((s) => s?.status === "DRAFTED" && s.draftActionId && s.amountInr > 0)
			.filter((s) => !config.principalSetAt || s.calculation_timestamp >= config.principalSetAt);
		if (drafted.length === 0) return { withdrawnToDateInr: 0, withdrawalsStarted: false };
		const ids = drafted.map((s) => s.draftActionId as string);
		const rejected = new Set(
			(await db
				.select({ id: aiAdminTasks.id })
				.from(aiAdminTasks)
				.where(and(inArray(aiAdminTasks.id, ids), eq(aiAdminTasks.approvalStatus, "rejected")))).map((r) => r.id),
		);
		const live = drafted.filter((s) => !rejected.has(s.draftActionId as string));
		return {
			withdrawnToDateInr: live.reduce((sum, s) => sum + s.amountInr, 0),
			withdrawalsStarted: live.length > 0,
		};
	}

	/**
	 * Purpose: Status payload for the Control Center (config, live cycle, modulation, 12-month calendar).
	 * Inputs: now. Outputs: status object with engine_version + calculation_timestamp.
	 */
	async getStatus(now: Date = new Date()) {
		const config = await this.getConfig();
		const snapshot = await this.getCycleSnapshot(config, now);
		const modulation = evaluateProfitTargetModulation({
			cyclePnlPct: snapshot.cyclePnlPct,
			dailyPnlPct: snapshot.dailyPnlPct,
			targetPct: config.targetPct,
			monthlyLossLimitPct: config.monthlyLossLimitPct,
			dailyLossLimitPct: config.dailyLossLimitPct,
			elapsedFraction: snapshot.elapsedFraction,
			onTargetReached: config.onTargetReached,
			profitSideGuards: config.profitSideGuards,
		}, now);
		const calendar = listUpcomingCycles(snapshot.todayIst, 12, nseTradingDay, expiryWeekday(), config.withdrawalDayOfMonth);
		const recentSweeps = await db
			.select({ key: adminSettings.key, value: adminSettings.value })
			.from(adminSettings)
			.where(sql`${adminSettings.key} like ${SWEEP_KEY_PREFIX + "%"}`)
			.orderBy(sql`${adminSettings.key} desc`)
			.limit(12);

		// Reserve projection for the next withdrawal (all scoped engines; live-only applies at sweep time)
		const scoped = await db.select().from(propPaperAccounts).where(inArray(propPaperAccounts.engineId, config.engineIds));
		const principalInr = scoped.reduce(
			(s, a) => s + (config.principalByEngine[a.engineId] ?? Number(a.initialCapital)), 0);
		const withdrawn = await this.getWithdrawnToDate(config);
		const reserve = computeReserveWithdrawalAmount({
			principalInr,
			realizedEquityInr: scoped.reduce((s, a) => s + realizedEquityOf(a), 0),
			withdrawnToDateInr: withdrawn.withdrawnToDateInr,
			monthlyWithdrawalPct: config.targetPct,
			availableCashInr: scoped.reduce((s, a) => s + Number(a.cashBalance), 0),
			warmupMonths: config.warmupMonths,
			withdrawalsStarted: withdrawn.withdrawalsStarted,
		}, now);

		return {
			config,
			snapshot,
			modulation: config.enabled ? modulation : { ...modulation, state: "DISABLED" as const, multiplier: 1, allowNewEntries: true, closeOpenPositions: false },
			reserve: {
				...reserve,
				principalInr: Number(principalInr.toFixed(2)),
				withdrawnToDateInr: withdrawn.withdrawnToDateInr,
				withdrawalsStarted: withdrawn.withdrawalsStarted,
			},
			gapRisk: assessGapRisk(config.maxRiskPerTradePct, config.monthlyLossLimitPct),
			calendar,
			recentSweeps: recentSweeps.map((r) => r.value as SweepResult),
			disclaimer:
				"Own-account proprietary trading. Sizing guards only reduce risk; nothing here guarantees returns. Withdrawals are a fixed amount paid only from realized LIVE profit above locked principal (principal is never withdrawn) and require 2-step Clara-EA confirmation plus bank OTP. Past backtest results do not assure future performance.",
			engine_version: MONTHLY_PROFIT_TARGET_ENGINE_VERSION,
			calculation_timestamp: now.toISOString(),
		};
	}

	/**
	 * Purpose: Withdrawal sweep — on/after the due withdrawal date, stage an Clara-EA bank transfer draft
	 *          for the completed cycle's REALIZED LIVE profit (capped at target % of capital and available cash).
	 * Inputs: now, options { dryRun, triggeredBy }.
	 * Outputs: SweepResult (idempotent per cycleId; BLOCKED results may be retried).
	 * Edge cases: Paper-only desk → PAPER_ONLY_SIMULATED (no draft). Policy disabled / over cap → BLOCKED.
	 */
	async runProfitSweep(
		now: Date = new Date(),
		options: { dryRun?: boolean; triggeredBy?: "cron" | "api" } = {},
	): Promise<SweepResult> {
		const startMs = Date.now();
		const ts = now.toISOString();
		const base = { engine_version: MONTHLY_PROFIT_TARGET_ENGINE_VERSION, calculation_timestamp: ts };
		const config = await this.getConfig();

		if (!config.enabled) {
			return { ...base, status: "DISABLED", cycleId: null, withdrawalDate: null, amountInr: 0, message: "Monthly profit target mode is disabled.", retryable: false };
		}

		const todayIst = toIstDateKey(now);
		const cycle = resolveDueWithdrawalCycle(todayIst, nseTradingDay, expiryWeekday(), config.withdrawalDayOfMonth);
		if (!cycle) {
			const next = resolveProfitCycle(todayIst, nseTradingDay, expiryWeekday(), config.withdrawalDayOfMonth);
			return { ...base, status: "NOT_DUE", cycleId: next.cycleId, withdrawalDate: next.withdrawalDate, amountInr: 0, message: `No withdrawal due today. Next withdrawal date: ${next.withdrawalDate}.`, retryable: false };
		}

		const sweepKey = `${SWEEP_KEY_PREFIX}${cycle.cycleId}`;
		const [existing] = await db.select().from(adminSettings).where(eq(adminSettings.key, sweepKey)).limit(1);
		const prior = existing?.value as SweepResult | undefined;
		if (prior && prior.status !== "BLOCKED" && prior.status !== "DRY_RUN") {
			return prior; // idempotent replay
		}

		// Realized P&L within the completed cycle, split by execution mode
		const accounts = await db.select().from(propPaperAccounts).where(inArray(propPaperAccounts.engineId, config.engineIds));
		const liveIds = accounts.filter((a) => a.executionMode === "UPSTOX_LIVE").map((a) => a.engineId);
		const realizedFor = async (ids: string[]) => {
			if (ids.length === 0) return 0;
			const [{ v }] = await db
				.select({ v: sql<string>`coalesce(sum(${propPaperTrades.netPnl}), 0)` })
				.from(propPaperTrades)
				.where(and(
					inArray(propPaperTrades.engineId, ids),
					gte(propPaperTrades.executedAt, istStartOfDay(cycle.cycleStart)),
					lte(propPaperTrades.executedAt, istEndOfDay(cycle.cycleEnd)),
				));
			return Number(v) || 0;
		};
		const liveRealized = await realizedFor(liveIds);
		const allRealized = await realizedFor(config.engineIds);
		const liveAccounts = accounts.filter((a) => liveIds.includes(a.engineId));
		const capitalOf = (list: typeof accounts) => list.reduce((s, a) => s + Number(a.initialCapital), 0);
		const cashOf = (list: typeof accounts) => list.reduce((s, a) => s + Number(a.cashBalance), 0);
		const principalOf = (list: typeof accounts) =>
			list.reduce((s, a) => s + (config.principalByEngine[a.engineId] ?? Number(a.initialCapital)), 0);
		const withdrawn = await this.getWithdrawnToDate(config);

		/** Mode-aware amount: reserve (fixed payout from profit above principal) or legacy cycle profit. */
		const computeAmount = (list: typeof accounts, realized: number, countPriorDrafts: boolean) => {
			if (config.withdrawalMode === "cycle_profit") {
				const r = computeProfitSweepAmount({
					cycleRealizedPnlInr: realized, capitalBaseInr: capitalOf(list),
					targetPct: config.targetPct, availableCashInr: cashOf(list),
				});
				return { amountInr: r.amountInr, cappedBy: r.cappedBy as string, withdrawalMode: "cycle_profit" as const, capitalBaseInr: capitalOf(list), warmupRequiredInr: 0 } as {
					amountInr: number; cappedBy: string; withdrawalMode: WithdrawalMode; capitalBaseInr: number;
					warmupRequiredInr: number; principalInr?: number; reserveInr?: number; withdrawnToDateInr?: number;
				};
			}
			const principalInr = principalOf(list);
			const withdrawnToDateInr = countPriorDrafts ? withdrawn.withdrawnToDateInr : 0;
			const r = computeReserveWithdrawalAmount({
				principalInr,
				realizedEquityInr: list.reduce((s, a) => s + realizedEquityOf(a), 0),
				withdrawnToDateInr,
				monthlyWithdrawalPct: config.targetPct,
				availableCashInr: cashOf(list),
				warmupMonths: config.warmupMonths,
				withdrawalsStarted: countPriorDrafts && withdrawn.withdrawalsStarted,
			}, now);
			return {
				amountInr: r.amountInr, cappedBy: r.cappedBy as string, withdrawalMode: "reserve" as WithdrawalMode,
				capitalBaseInr: Number(principalInr.toFixed(2)), principalInr: Number(principalInr.toFixed(2)),
				reserveInr: r.reserveInr, withdrawnToDateInr, warmupRequiredInr: r.warmupRequiredInr,
			};
		};

		const persist = async (result: SweepResult) => {
			if (!options.dryRun) {
				await upsertSetting(sweepKey, result, `Own-account profit sweep for cycle ${cycle.cycleId}`, null);
			}
			await auditLog({
				userId: config.ownerAdminUserId ?? undefined,
				userRole: "system",
				agentType: "own_account_profit_target",
				agentAction: `profit_sweep_${result.status.toLowerCase()}`,
				entityId: sweepKey,
				entityType: "admin_settings",
				inputContext: { cycle, liveIds, liveRealized, allRealized, dryRun: Boolean(options.dryRun) },
				outputSummary: result.message,
				latencyMs: Date.now() - startMs,
				status: result.status === "BLOCKED" ? "failure" : "success",
				errorCode: result.status === "BLOCKED" ? "PROFIT_SWEEP_BLOCKED" : undefined,
				retryable: result.retryable,
				source: options.triggeredBy === "api" ? "api" : "cron",
			});
			logger.info("[MonthlyProfitTarget] Profit sweep evaluated", {
				event: "OWN_ACCOUNT_PROFIT_SWEEP",
				user_id: config.ownerAdminUserId ?? "system",
				latency_ms: Date.now() - startMs,
				status: result.status,
				cycleId: cycle.cycleId,
				amountInr: result.amountInr,
			});
			return result;
		};

		const common = { ...base, cycleId: cycle.cycleId, withdrawalDate: cycle.withdrawalDate };

		if (liveIds.length === 0) {
			const sim = computeAmount(accounts, allRealized, false);
			return persist({
				...common, status: "PAPER_ONLY_SIMULATED", ...sim,
				realizedProfitInr: Number(allRealized.toFixed(2)),
				message: `Cycle ${cycle.cycleId}: all scoped engines are in paper/sandbox mode. Simulated withdrawal ₹${sim.amountInr.toLocaleString("en-IN")} (${sim.cappedBy}) — no bank draft created.`,
				retryable: false,
			});
		}

		const sweep = computeAmount(liveAccounts, liveRealized, true);
		const warmupRequiredInr = sweep.warmupRequiredInr;
		const capitalBaseInr = sweep.capitalBaseInr;

		if (sweep.amountInr < 1) {
			const why =
				sweep.cappedBy === "warmup"
					? `reserve ₹${Number(sweep.reserveInr ?? 0).toFixed(0)} is still below the warm-up buffer ₹${warmupRequiredInr.toFixed(0)} (${config.warmupMonths} × monthly payout)`
					: sweep.withdrawalMode === "reserve"
						? `no profit reserve above locked principal (reserve ₹${Number(sweep.reserveInr ?? 0).toFixed(0)})`
						: `no realized live profit (₹${liveRealized.toFixed(0)})`;
			return persist({
				...common, status: "NO_PROFIT", ...sweep, amountInr: 0,
				realizedProfitInr: Number(liveRealized.toFixed(2)),
				message: `Cycle ${cycle.cycleId}: ${why}. Nothing withdrawn — principal untouched.`,
				retryable: false,
			});
		}

		const sweepMeta = { ...sweep, realizedProfitInr: Number(liveRealized.toFixed(2)) };

		if (options.dryRun) {
			return persist({
				...common, status: "DRY_RUN", ...sweepMeta,
				message: `Dry run: would draft ₹${sweep.amountInr.toLocaleString("en-IN")} (${sweep.withdrawalMode}, ${sweep.cappedBy}) for cycle ${cycle.cycleId}.`,
				retryable: true,
			});
		}

		if (!config.ownerAdminUserId) {
			return persist({
				...common, status: "BLOCKED", ...sweepMeta,
				message: "No owner admin configured. Re-save the profit target config from the Control Center.",
				retryable: true,
			});
		}

		const rationale =
			sweep.withdrawalMode === "reserve"
				? `Expiry cycle ${cycle.cycleStart} → ${cycle.cycleEnd}. Fixed payout ${config.targetPct}% of locked principal ₹${capitalBaseInr.toFixed(0)} from profit reserve ₹${Number(sweep.reserveInr ?? 0).toFixed(0)} (already withdrawn ₹${Number(sweep.withdrawnToDateInr ?? 0).toFixed(0)}); limited by ${sweep.cappedBy}. Cycle realized LIVE P&L ₹${liveRealized.toFixed(2)}. Engine ${MONTHLY_PROFIT_TARGET_ENGINE_VERSION}.`
				: `Expiry cycle ${cycle.cycleStart} → ${cycle.cycleEnd}. Realized LIVE P&L ₹${liveRealized.toFixed(2)}; cap ${config.targetPct}% of ₹${capitalBaseInr.toFixed(0)}; limited by ${sweep.cappedBy}. Engine ${MONTHLY_PROFIT_TARGET_ENGINE_VERSION}.`;

		try {
			const draft = await createOwnAccountActionDraft(config.ownerAdminUserId, {
				actionType: "bank_transfer_draft",
				title: `Monthly profit withdrawal — cycle ${cycle.cycleId} (₹${sweep.amountInr.toLocaleString("en-IN")})`,
				instrumentOrPayee: config.beneficiaryLabel,
				amountInr: sweep.amountInr,
				accountLabel: "Prop desk → own bank",
				rationale,
				priority: "high",
			});
			return persist({
				...common, status: "DRAFTED", ...sweepMeta, draftActionId: draft.action.id,
				message: `Drafted ₹${sweep.amountInr.toLocaleString("en-IN")} withdrawal for cycle ${cycle.cycleId}. Approve in Clara-EA (2-step) and complete bank OTP.`,
				retryable: false,
			});
		} catch (err) {
			return persist({
				...common, status: "BLOCKED", ...sweepMeta,
				message: `Draft blocked by own-account policy: ${err instanceof Error ? err.message : String(err)}`,
				retryable: true,
			});
		}
	}
}

export const monthlyProfitTargetService = new MonthlyProfitTargetService();
