/**
 * OwnAccountProfitTargetPanel — Clara-EA Control Center (/admin/copilot/ea)
 *
 * Purpose: Admin controls for the Own-Account "Monthly Profit Target Mode":
 *   - target %, monthly/daily loss limits, behaviour on target, withdrawal day (Option A: 5th)
 *   - v2.0: withdrawal mode (fixed payout from profit reserve vs legacy cycle profit), warm-up buffer,
 *     locked principal, reserve progress, gap-risk warning, optional legacy profit-side throttles
 *   - live expiry-to-expiry cycle P&L, current risk-reducing sizing multiplier & state
 *   - 12-cycle calendar (NSE monthly expiry → withdrawal date) and recent sweep outcomes
 *   - manual dry-run / run of the withdrawal sweep (only stages a Clara-EA bank draft)
 * Edge cases: Renders gracefully while loading or if the API is unavailable.
 */
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { authedFetch } from "@/lib/queryClient";

type ProfitTargetState =
	| "DISABLED"
	| "ON_TRACK"
	| "AHEAD_PROTECT_GAINS"
	| "BEHIND_NO_CATCH_UP"
	| "DRAWDOWN_CAUTION"
	| "TARGET_LOCKED"
	| "DAILY_LOSS_HALT"
	| "MONTHLY_LOSS_HALT";

interface ProfitCycle {
	cycleId: string;
	cycleStart: string;
	cycleEnd: string;
	withdrawalDate: string;
}

interface SweepResult {
	status: string;
	cycleId: string | null;
	withdrawalDate: string | null;
	amountInr: number;
	message: string;
}

interface ReserveStatus {
	amountInr: number;
	cappedBy: string;
	reserveInr: number;
	fixedAmountInr: number;
	warmupRequiredInr: number;
	principalInr: number;
	withdrawnToDateInr: number;
	withdrawalsStarted: boolean;
}

interface GapRisk {
	level: "ok" | "warning";
	enforceable: boolean;
	message: string;
}

interface ProfitTargetStatus {
	config: {
		enabled: boolean;
		targetPct: number;
		monthlyLossLimitPct: number;
		dailyLossLimitPct: number;
		withdrawalDayOfMonth: number;
		onTargetReached: "halt" | "defensive";
		beneficiaryLabel: string;
		withdrawalMode: "reserve" | "cycle_profit";
		warmupMonths: number;
		profitSideGuards: boolean;
		maxRiskPerTradePct: number;
		principalSetAt: string | null;
	};
	snapshot: {
		cycle: ProfitCycle;
		capitalBaseInr: number;
		realizedInCycleInr: number;
		openMtmInr: number;
		cyclePnlInr: number;
		cyclePnlPct: number;
		dailyPnlPct: number;
		elapsedTradingDays: number;
		totalTradingDays: number;
		liveEngineIds: string[];
	};
	modulation: {
		state: ProfitTargetState;
		multiplier: number;
		allowNewEntries: boolean;
		reason: string;
		explainability?: { intermediate?: { expectedPnlPctToDate: number } };
	};
	calendar: ProfitCycle[];
	reserve?: ReserveStatus;
	gapRisk?: GapRisk;
	recentSweeps: SweepResult[];
	disclaimer: string;
	engine_version: string;
}

const STATE_COLOR: Record<ProfitTargetState, string> = {
	DISABLED: "#94a3b8",
	ON_TRACK: "#4ade80",
	AHEAD_PROTECT_GAINS: "#60a5fa",
	BEHIND_NO_CATCH_UP: "#facc15",
	DRAWDOWN_CAUTION: "#fb923c",
	TARGET_LOCKED: "#22d3ee",
	DAILY_LOSS_HALT: "#f87171",
	MONTHLY_LOSS_HALT: "#ef4444",
};

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const fmtDate = (iso: string) =>
	new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", weekday: "short" });

const inputStyle: React.CSSProperties = {
	background: "rgba(15,23,42,0.8)",
	color: "#f8fafc",
	border: "1px solid rgba(255,255,255,0.15)",
	borderRadius: 6,
	padding: "0.35rem 0.5rem",
	fontSize: "0.78rem",
	width: "5.5rem",
};

/** Purpose: Renders the monthly profit target controls. Inputs: none. Outputs: JSX panel. */
export default function OwnAccountProfitTargetPanel() {
	const qc = useQueryClient();
	const [form, setForm] = useState({
		targetPct: "2", monthlyLossLimitPct: "3", dailyLossLimitPct: "0.75", onTargetReached: "halt", beneficiaryLabel: "",
		withdrawalMode: "reserve", warmupMonths: "3", maxRiskPerTradePct: "3", profitSideGuards: false,
	});
	const [msg, setMsg] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [confirmRelock, setConfirmRelock] = useState(false);

	const { data: res, isLoading } = useQuery({
		queryKey: ["own-account-profit-target"],
		queryFn: async () => {
			const r = await authedFetch("/api/admin/copilot/ea/own-account/profit-target");
			return r.json();
		},
		refetchInterval: 60_000,
	});
	const status: ProfitTargetStatus | undefined = res?.data;

	useEffect(() => {
		if (!status?.config) return;
		setForm({
			targetPct: String(status.config.targetPct),
			monthlyLossLimitPct: String(status.config.monthlyLossLimitPct),
			dailyLossLimitPct: String(status.config.dailyLossLimitPct),
			onTargetReached: status.config.onTargetReached,
			beneficiaryLabel: status.config.beneficiaryLabel,
			withdrawalMode: status.config.withdrawalMode ?? "reserve",
			warmupMonths: String(status.config.warmupMonths ?? 3),
			maxRiskPerTradePct: String(status.config.maxRiskPerTradePct ?? 3),
			profitSideGuards: Boolean(status.config.profitSideGuards),
		});
	}, [status?.config?.targetPct, status?.config?.monthlyLossLimitPct, status?.config?.dailyLossLimitPct, status?.config?.onTargetReached, status?.config?.beneficiaryLabel, status?.config?.withdrawalMode, status?.config?.warmupMonths, status?.config?.maxRiskPerTradePct, status?.config?.profitSideGuards]);

	async function save(patch: Record<string, unknown>) {
		setBusy(true);
		setMsg(null);
		try {
			const r = await authedFetch("/api/admin/copilot/ea/own-account/profit-target", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(patch),
			});
			const json = await r.json().catch(() => ({}));
			setMsg(r.ok && json?.success ? "Saved." : json?.error?.message || "Save failed");
			qc.invalidateQueries({ queryKey: ["own-account-profit-target"] });
		} finally {
			setBusy(false);
		}
	}

	async function runSweep(dryRun: boolean) {
		setBusy(true);
		setMsg(null);
		try {
			const r = await authedFetch("/api/admin/copilot/ea/own-account/profit-target/sweep", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ dryRun }),
			});
			const json = await r.json().catch(() => ({}));
			setMsg(json?.data?.message || json?.error?.message || "Sweep request failed");
			qc.invalidateQueries({ queryKey: ["own-account-profit-target"] });
			qc.invalidateQueries({ queryKey: ["clara-ea-own-account-actions"] });
		} finally {
			setBusy(false);
		}
	}

	const cfg = status?.config;
	const snap = status?.snapshot;
	const mod = status?.modulation;
	const rsv = status?.reserve;
	const gap = status?.gapRisk;
	const reserveMode = (cfg?.withdrawalMode ?? "reserve") === "reserve";
	const reserveGoal = rsv ? (rsv.withdrawalsStarted ? rsv.fixedAmountInr : Math.max(rsv.warmupRequiredInr, rsv.fixedAmountInr)) : 0;
	const reserveProgressPct = rsv && reserveGoal > 0 ? Math.max(0, Math.min(100, (rsv.reserveInr / reserveGoal) * 100)) : 0;
	const progressPct = cfg && snap ? Math.max(0, Math.min(100, (snap.cyclePnlPct / cfg.targetPct) * 100)) : 0;

	return (
		<div style={{ marginTop: "1rem", paddingTop: "1rem", borderTop: "1px solid rgba(255,255,255,0.1)" }}>
			<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", marginBottom: "0.75rem" }}>
				<div>
					<div style={{ fontWeight: 700, fontSize: "0.9rem", color: "#f8fafc" }}>
						🎯 Monthly Profit Target Mode — Prop Desk (Expiry → Expiry, Withdraw on the {cfg?.withdrawalDayOfMonth ?? 5}th)
					</div>
					<div style={{ fontSize: "0.74rem", color: "#94a3b8", marginTop: "0.15rem" }}>
						Max sizing: <strong>1.00x LOCKED</strong> (no catch-up) · Withdrawal:{" "}
						<strong>
							{reserveMode
								? `fixed ${cfg?.targetPct ?? 2}% of locked principal from LIVE profit reserve`
								: "realized LIVE cycle profit (legacy)"}
							, 2-step + bank OTP
						</strong>
					</div>
				</div>
				<button
					type="button"
					disabled={busy || isLoading}
					onClick={() => save({ enabled: !cfg?.enabled })}
					style={{ background: cfg?.enabled ? "#16a34a" : "#334155", color: "#fff", border: "none", borderRadius: 999, padding: "0.42rem 0.95rem", fontSize: "0.78rem", fontWeight: 700, cursor: "pointer" }}
				>
					{cfg?.enabled ? "● ENABLED (Click to Disable)" : "○ DISABLED (Enable Target Mode)"}
				</button>
			</div>

			{isLoading && <div style={{ fontSize: "0.78rem", color: "#94a3b8" }}>Loading profit target status…</div>}

			{gap?.level === "warning" && (
				<div style={{ background: "rgba(251,146,60,0.12)", border: "1px solid rgba(251,146,60,0.4)", color: "#fdba74", borderRadius: 8, padding: "0.5rem 0.7rem", fontSize: "0.76rem", marginBottom: "0.75rem" }}>
					⚠️ Gap risk: {gap.message}
				</div>
			)}

			{status && snap && mod && cfg && (
				<div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "0.9rem" }}>
					{/* Live cycle */}
					<div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 10, padding: "0.9rem", fontSize: "0.78rem" }}>
						<div style={{ fontWeight: 700, fontSize: "0.84rem", marginBottom: "0.5rem" }}>
							Cycle {snap.cycle.cycleId}: {fmtDate(snap.cycle.cycleStart)} → {fmtDate(snap.cycle.cycleEnd)}
						</div>
						<div style={{ height: 8, background: "rgba(255,255,255,0.08)", borderRadius: 999, overflow: "hidden", marginBottom: "0.5rem" }}>
							<div style={{ width: `${progressPct}%`, height: "100%", background: snap.cyclePnlPct >= 0 ? "#22c55e" : "#ef4444" }} />
						</div>
						<div>Cycle P&amp;L: <strong style={{ color: snap.cyclePnlPct >= 0 ? "#4ade80" : "#f87171" }}>{snap.cyclePnlPct.toFixed(2)}% ({inr(snap.cyclePnlInr)})</strong> / target {cfg.targetPct}%</div>
						<div>Realized {inr(snap.realizedInCycleInr)} · Open MTM {inr(snap.openMtmInr)} · Capital {inr(snap.capitalBaseInr)}</div>
						<div>Today: {snap.dailyPnlPct.toFixed(2)}% · Trading days {snap.elapsedTradingDays}/{snap.totalTradingDays}</div>
						<div style={{ marginTop: "0.5rem" }}>
							State: <strong style={{ color: STATE_COLOR[mod.state] }}>{mod.state}</strong> · Sizing <strong>{mod.multiplier.toFixed(2)}x</strong> · New entries {mod.allowNewEntries ? "allowed" : "paused"}
						</div>
						<div style={{ color: "#94a3b8", marginTop: "0.25rem" }}>{mod.reason}</div>
						<div style={{ marginTop: "0.5rem" }}>
							Next withdrawal: <strong>{fmtDate(snap.cycle.withdrawalDate)}</strong>
							{snap.liveEngineIds.length === 0 && <span style={{ color: "#facc15" }}> · paper mode only (simulated, no bank draft)</span>}
						</div>
					</div>

					{/* Profit reserve */}
					{reserveMode && rsv && (
						<div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 10, padding: "0.9rem", fontSize: "0.78rem" }}>
							<div style={{ fontWeight: 700, fontSize: "0.84rem", marginBottom: "0.5rem" }}>Profit reserve (pays the fixed monthly withdrawal)</div>
							<div style={{ height: 8, background: "rgba(255,255,255,0.08)", borderRadius: 999, overflow: "hidden", marginBottom: "0.5rem" }}>
								<div style={{ width: `${reserveProgressPct}%`, height: "100%", background: rsv.reserveInr > 0 ? "#22c55e" : "#ef4444" }} />
							</div>
							<div>Reserve: <strong style={{ color: rsv.reserveInr >= 0 ? "#4ade80" : "#f87171" }}>{inr(rsv.reserveInr)}</strong> {rsv.withdrawalsStarted ? `/ next payout ${inr(rsv.fixedAmountInr)}` : `/ warm-up ${inr(rsv.warmupRequiredInr)} (${cfg.warmupMonths} × ${inr(rsv.fixedAmountInr)})`}</div>
							<div>Locked principal {inr(rsv.principalInr)} (never withdrawn){cfg.principalSetAt ? ` · since ${new Date(cfg.principalSetAt).toLocaleDateString("en-IN")}` : ""}</div>
							<div>Withdrawn to date: {inr(rsv.withdrawnToDateInr)}</div>
							<div style={{ marginTop: "0.5rem" }}>
								Projected next withdrawal: <strong>{inr(rsv.amountInr)}</strong>{" "}
								<span style={{ color: "#94a3b8" }}>
									({rsv.cappedBy === "warmup" ? "building warm-up buffer" : rsv.cappedBy === "no_reserve" ? "no profit above principal yet" : rsv.cappedBy.replace(/_/g, " ")})
								</span>
							</div>
							<div style={{ color: "#94a3b8", marginTop: "0.25rem" }}>All scoped engines shown; only LIVE engines are drafted on the withdrawal date.</div>
							{!confirmRelock ? (
								<button type="button" disabled={busy} onClick={() => setConfirmRelock(true)} style={{ marginTop: "0.5rem", background: "#334155", color: "#fff", border: "none", borderRadius: 6, padding: "0.35rem 0.7rem", cursor: "pointer", fontSize: "0.74rem" }}>Re-lock principal</button>
							) : (
								<div style={{ marginTop: "0.5rem", display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
									<span style={{ color: "#fbbf24", fontSize: "0.72rem" }}>Re-lock principal at current realized equity?</span>
									<button type="button" disabled={busy} onClick={() => { setConfirmRelock(false); void save({ resetPrincipal: true }); }} style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 6, padding: "0.3rem 0.65rem", cursor: "pointer", fontSize: "0.72rem" }}>Confirm</button>
									<button type="button" disabled={busy} onClick={() => setConfirmRelock(false)} style={{ background: "#334155", color: "#fff", border: "none", borderRadius: 6, padding: "0.3rem 0.65rem", cursor: "pointer", fontSize: "0.72rem" }}>Cancel</button>
								</div>
							)}
						</div>
					)}

					{/* Settings */}
					<div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 10, padding: "0.9rem", fontSize: "0.78rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
						<div style={{ fontWeight: 700, fontSize: "0.84rem" }}>Settings</div>
						<label>Monthly target % <input style={inputStyle} type="number" step="0.25" min="0.25" max="5" value={form.targetPct} onChange={(e) => setForm({ ...form, targetPct: e.target.value })} /></label>
						<label>Monthly loss limit % <input style={inputStyle} type="number" step="0.25" min="0.5" max="10" value={form.monthlyLossLimitPct} onChange={(e) => setForm({ ...form, monthlyLossLimitPct: e.target.value })} /></label>
						<label>Daily loss limit % <input style={inputStyle} type="number" step="0.05" min="0.25" max="5" value={form.dailyLossLimitPct} onChange={(e) => setForm({ ...form, dailyLossLimitPct: e.target.value })} /></label>
						<label>Max loss per trade % <input style={inputStyle} type="number" step="0.5" min="0.1" max="50" value={form.maxRiskPerTradePct} onChange={(e) => setForm({ ...form, maxRiskPerTradePct: e.target.value })} /></label>
						<label>
							Withdrawal mode{" "}
							<select style={{ ...inputStyle, width: "auto" }} value={form.withdrawalMode} onChange={(e) => setForm({ ...form, withdrawalMode: e.target.value })}>
								<option value="reserve">Fixed payout from profit reserve (recommended)</option>
								<option value="cycle_profit">This cycle's profit, capped (legacy)</option>
							</select>
						</label>
						{form.withdrawalMode === "reserve" && (
							<label>Warm-up (months of payouts banked first) <input style={inputStyle} type="number" step="1" min="0" max="12" value={form.warmupMonths} onChange={(e) => setForm({ ...form, warmupMonths: e.target.value })} /></label>
						)}
						<label style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
							<input type="checkbox" checked={form.profitSideGuards} onChange={(e) => setForm({ ...form, profitSideGuards: e.target.checked })} />
							Legacy profit-side throttles (stop/slow when ahead — not recommended)
						</label>
						{form.profitSideGuards && (
						<label>
							On target reached{" "}
							<select style={{ ...inputStyle, width: "auto" }} value={form.onTargetReached} onChange={(e) => setForm({ ...form, onTargetReached: e.target.value })}>
								<option value="halt">Stop new trades (lock gains)</option>
								<option value="defensive">Defensive 0.25x, hedged only</option>
							</select>
						</label>
						)}
						<label>Beneficiary label <input style={{ ...inputStyle, width: "12rem" }} value={form.beneficiaryLabel} onChange={(e) => setForm({ ...form, beneficiaryLabel: e.target.value })} /></label>
						<div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.25rem" }}>
							<button type="button" disabled={busy} onClick={() => save({
								targetPct: Number(form.targetPct),
								monthlyLossLimitPct: Number(form.monthlyLossLimitPct),
								dailyLossLimitPct: Number(form.dailyLossLimitPct),
								onTargetReached: form.onTargetReached,
								beneficiaryLabel: form.beneficiaryLabel || undefined,
								withdrawalMode: form.withdrawalMode,
								warmupMonths: Number(form.warmupMonths),
								maxRiskPerTradePct: Number(form.maxRiskPerTradePct),
								profitSideGuards: form.profitSideGuards,
							})} style={{ background: "#2563eb", color: "#fff", border: "none", borderRadius: 6, padding: "0.4rem 0.8rem", fontWeight: 700, cursor: "pointer" }}>Save</button>
							<button type="button" disabled={busy} onClick={() => runSweep(true)} style={{ background: "#334155", color: "#fff", border: "none", borderRadius: 6, padding: "0.4rem 0.8rem", cursor: "pointer" }}>Dry-run sweep</button>
							<button type="button" disabled={busy} onClick={() => runSweep(false)} style={{ background: "#7c3aed", color: "#fff", border: "none", borderRadius: 6, padding: "0.4rem 0.8rem", cursor: "pointer" }}>Run sweep now</button>
						</div>
						{msg && <div style={{ color: "#cbd5e1" }}>{msg}</div>}
					</div>

					{/* Calendar */}
					<div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 10, padding: "0.9rem", fontSize: "0.76rem" }}>
						<div style={{ fontWeight: 700, fontSize: "0.84rem", marginBottom: "0.5rem" }}>Expiry → Withdrawal calendar</div>
						<div className="overflow-x-auto">
						<table style={{ width: "100%", borderCollapse: "collapse" }}>
							<thead>
								<tr style={{ color: "#94a3b8", textAlign: "left" }}><th>Cycle</th><th>NSE monthly expiry</th><th>Withdrawal</th></tr>
							</thead>
							<tbody>
								{status.calendar.map((c) => (
									<tr key={c.cycleId} style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
										<td>{c.cycleId}</td><td>{fmtDate(c.cycleEnd)}</td><td>{fmtDate(c.withdrawalDate)}</td>
									</tr>
								))}
							</tbody>
						</table>
						</div>
						{status.recentSweeps.length > 0 && (
							<div style={{ marginTop: "0.6rem" }}>
								<div style={{ fontWeight: 700, marginBottom: "0.25rem" }}>Recent sweeps</div>
								{status.recentSweeps.map((s) => (
									<div key={`${s.cycleId}-${s.status}`} style={{ color: "#cbd5e1" }}>{s.cycleId}: {s.status} · {inr(s.amountInr)}</div>
								))}
							</div>
						)}
					</div>
				</div>
			)}

			{status?.disclaimer && <div style={{ marginTop: "0.6rem", fontSize: "0.71rem", color: "#94a3b8" }}>{status.disclaimer} · {status.engine_version}</div>}
		</div>
	);
}
