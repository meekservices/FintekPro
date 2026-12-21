/**
 * CLARA EA — Today's Brief (/admin/clara-ea)
 *
 * Purpose: Landing view of CLARA EA. Shows overall business health, the top 5 ranked recommended
 *          next steps (why it matters, suggested step, confidence, review link), the pulse of every
 *          advisory desk, and the approval backlog — so the Admin can take the right step to keep
 *          FintekPro healthy.
 * FASP-AI v1.0: Decision support only. "Review" opens the owning screen; nothing executes from here.
 * Edge cases: Partial data shows warnings; empty state shows "no urgent actions".
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { authedFetch } from "@/lib/queryClient";

type Health = "optimal" | "degraded" | "alert";
type Urgency = "high" | "medium" | "low";

interface Recommendation {
	id: string;
	rank: number;
	domain: string;
	deskRole?: string;
	title: string;
	whyItMatters: string;
	suggestedStep: string;
	effectiveUrgency: Urgency;
	confidenceScore: number;
	impact?: string;
	factorsConsidered: string[];
	reviewRoute: string;
	requiresHumanVerification: boolean;
}

interface DeskPulse {
	role: string;
	agentName: string;
	health: Health;
	executiveBrief: string;
	confidenceScore: number;
	pendingDrafts: number;
	reviewRoute: string;
}

interface TodayBriefing {
	headline: string;
	businessHealth: Health;
	recommendations: Recommendation[];
	deskPulse: DeskPulse[];
	pendingApprovals: { total: number; bySource: Record<string, number> };
	warnings: string[];
	model_version: string;
	engine_version: string;
	timestamp: string;
	disclaimer: string;
}

const HEALTH_COLOR: Record<Health, string> = { optimal: "#4ade80", degraded: "#facc15", alert: "#f87171" };
const URGENCY_STYLE: Record<Urgency, { bg: string; color: string; label: string }> = {
	high: { bg: "rgba(239,68,68,0.16)", color: "#f87171", label: "HIGH" },
	medium: { bg: "rgba(234,179,8,0.16)", color: "#facc15", label: "MEDIUM" },
	low: { bg: "rgba(148,163,184,0.16)", color: "#cbd5e1", label: "LOW" },
};
const card: React.CSSProperties = {
	background: "rgba(255,255,255,0.03)",
	border: "1px solid rgba(255,255,255,0.08)",
	borderRadius: 12,
	padding: "1rem",
};
const SOURCE_LABEL: Record<string, string> = {
	email: "Email",
	crm: "CRM",
	desk: "Service desk",
	proposal: "Proposals",
	meeting: "Meetings",
	books: "Books",
	admin_prompt: "Admin prompts",
	manual: "Manual",
	clara_ea_own_account: "Own account",
	iris_ea_own_account: "Own account",
	clara_ea_concierge: "Concierge",
	iris_ea_concierge: "Concierge",
};

/** Purpose: Renders the CLARA EA Today briefing. */
export default function ClaraEaTodayPage() {
	const { data, isLoading, isError, refetch, isFetching } = useQuery({
		queryKey: ["clara-ea-today"],
		queryFn: async () => {
			const r = await authedFetch("/api/admin/copilot/ea/today");
			const json = await r.json();
			if (!r.ok || !json?.success) throw new Error(json?.error?.message || "Failed to load briefing");
			return json.data as TodayBriefing;
		},
		refetchInterval: 5 * 60_000,
	});

	return (
		<div style={{ padding: "1.25rem 2rem 2rem", fontFamily: "'Inter', sans-serif" }}>
			<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1rem" }}>
				<div>
					<div style={{ fontSize: "1.1rem", fontWeight: 800 }}>
						Good {greeting()}, here's what needs your attention
					</div>
					{data && (
						<div style={{ fontSize: "0.85rem", marginTop: "0.25rem", color: HEALTH_COLOR[data.businessHealth] }}>
							● {data.headline}
						</div>
					)}
				</div>
				<button
					type="button"
					onClick={() => refetch()}
					disabled={isFetching}
					style={{ background: "#334155", color: "#fff", border: "none", borderRadius: 8, padding: "0.45rem 0.9rem", fontSize: "0.8rem", cursor: "pointer" }}
				>
					{isFetching ? "Refreshing…" : "↻ Refresh brief"}
				</button>
			</div>

			{isLoading && <div style={{ color: "#94a3b8" }}>CLARA EA is preparing today's brief…</div>}
			{isError && <div style={{ color: "#f87171" }}>Could not load the brief. Try refreshing.</div>}

			{data && (
				<>
					{data.warnings.length > 0 && (
						<div style={{ ...card, borderColor: "rgba(234,179,8,0.35)", color: "#facc15", fontSize: "0.78rem", marginBottom: "1rem" }}>
							⚠️ Partial brief — {data.warnings.join(" · ")}
						</div>
					)}

					<div style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(260px, 1fr)", gap: "1rem" }}>
						{/* Recommended next steps */}
						<div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
							<div style={{ fontWeight: 700, fontSize: "0.95rem" }}>Recommended next steps</div>
							{data.recommendations.length === 0 && (
								<div style={{ ...card, color: "#4ade80" }}>✅ No urgent actions today. Review the desk briefs for opportunities.</div>
							)}
							{data.recommendations.map((r) => {
								const u = URGENCY_STYLE[r.effectiveUrgency];
								return (
									<div key={r.id} style={card}>
										<div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
											<span style={{ fontWeight: 800, color: "#94a3b8" }}>#{r.rank}</span>
											<span style={{ background: u.bg, color: u.color, borderRadius: 999, padding: "0.1rem 0.55rem", fontSize: "0.68rem", fontWeight: 700 }}>{u.label}</span>
											<span style={{ fontSize: "0.7rem", color: "#94a3b8", textTransform: "uppercase" }}>
												{r.deskRole ? `${r.deskRole} desk` : r.domain.replace(/_/g, " ")}
											</span>
											{r.impact && <span style={{ fontSize: "0.72rem", color: "#38bdf8" }}>· {r.impact}</span>}
										</div>
										<div style={{ fontWeight: 700, fontSize: "0.92rem", marginTop: "0.4rem" }}>{r.title}</div>
										<div style={{ fontSize: "0.8rem", color: "#cbd5e1", marginTop: "0.3rem" }}>
											<strong>Why it matters:</strong> {r.whyItMatters}
										</div>
										<div style={{ fontSize: "0.8rem", color: "#e2e8f0", marginTop: "0.25rem" }}>
											<strong>Suggested step:</strong> {r.suggestedStep}
										</div>
										{r.factorsConsidered.length > 0 && (
											<div style={{ fontSize: "0.72rem", color: "#94a3b8", marginTop: "0.3rem" }}>
												Factors: {r.factorsConsidered.slice(0, 4).join(" · ")}
											</div>
										)}
										<div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginTop: "0.6rem", flexWrap: "wrap" }}>
											<Link
												href={r.reviewRoute}
												style={{ background: "#2563eb", color: "#fff", borderRadius: 8, padding: "0.35rem 0.8rem", fontSize: "0.78rem", fontWeight: 700, textDecoration: "none" }}
											>
												Review &amp; decide →
											</Link>
											<span style={{ fontSize: "0.72rem", color: "#94a3b8" }}>
												Confidence {(r.confidenceScore * 100).toFixed(0)}%
											</span>
											{r.requiresHumanVerification && (
												<span style={{ fontSize: "0.72rem", color: "#fb923c" }}>
													Low confidence — verify with the desk owner or a human advisor
												</span>
											)}
										</div>
									</div>
								);
							})}
						</div>

						{/* Side column: approvals + desk pulse */}
						<div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
							<div style={card}>
								<div style={{ fontWeight: 700, fontSize: "0.88rem", marginBottom: "0.4rem" }}>
									Awaiting your approval: {data.pendingApprovals.total}
								</div>
								{Object.entries(data.pendingApprovals.bySource).map(([src, n]) => (
									<div key={src} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", color: "#cbd5e1" }}>
										<span>{SOURCE_LABEL[src] ?? src}</span>
										<span>{n}</span>
									</div>
								))}
								<Link href="/admin/copilot/tasks" style={{ display: "inline-block", marginTop: "0.5rem", fontSize: "0.78rem", color: "#38bdf8" }}>
									Open Work Queue →
								</Link>
							</div>

							<div style={card}>
								<div style={{ fontWeight: 700, fontSize: "0.88rem", marginBottom: "0.5rem" }}>Advisory desk pulse</div>
								{data.deskPulse.map((d) => (
									<Link key={d.role} href={d.reviewRoute} style={{ display: "block", textDecoration: "none", color: "inherit", padding: "0.45rem 0", borderTop: "1px solid rgba(255,255,255,0.06)" }}>
										<div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem" }}>
											<span>
												<span style={{ color: HEALTH_COLOR[d.health] }}>●</span> {d.agentName}
											</span>
											<span style={{ color: "#94a3b8" }}>{d.pendingDrafts} draft{d.pendingDrafts === 1 ? "" : "s"}</span>
										</div>
										<div style={{ fontSize: "0.72rem", color: "#94a3b8", marginTop: "0.15rem", overflow: "hidden", textOverflow: "ellipsis", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
											{d.executiveBrief}
										</div>
									</Link>
								))}
							</div>
						</div>
					</div>

					<div style={{ marginTop: "1rem", fontSize: "0.71rem", color: "#94a3b8" }}>
						{data.disclaimer} · {data.model_version} · {data.engine_version} · {new Date(data.timestamp).toLocaleString("en-IN")}
					</div>
				</>
			)}
		</div>
	);
}

/** Purpose: Time-of-day greeting in the browser's local time. */
function greeting(): string {
	const h = new Date().getHours();
	return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
}
