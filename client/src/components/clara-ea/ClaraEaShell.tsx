/**
 * ClaraEaShell — the single "CLARA EA" (Executive Assistant) workspace frame.
 *
 * Purpose: Wraps every CLARA EA module (Today, Business Health, Risk & Compliance, Communications,
 *          Work Queue, Advisory Desks, My Account) in one header + section/sub-view navigation,
 *          replacing the separate "Clara-EA Assistant", "Admin Copilot Hub" and "Executive Desk" entries.
 * Inputs: children (the active module page). Active section/view is derived from the current URL,
 *         so existing deep links (/admin/copilot/*, /admin/*-desk) keep working inside the shell.
 * Outputs: JSX frame.
 * Edge cases: Unknown routes fall back to the "Today" section highlight.
 */
import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";

export interface ClaraEaView {
	label: string;
	href: string;
}

export interface ClaraEaSection {
	id: "today" | "health" | "risk" | "comms" | "work" | "desks" | "account";
	label: string;
	icon: string;
	hint: string;
	views: ClaraEaView[];
}

/** Single source of truth for CLARA EA navigation. */
export const CLARA_EA_SECTIONS: ClaraEaSection[] = [
	{ id: "today", label: "Today", icon: "🧭", hint: "What needs your attention", views: [{ label: "Today's Brief", href: "/admin/clara-ea" }] },
	{
		id: "health", label: "Business Health", icon: "📈", hint: "Revenue, books, leads & service",
		views: [
			{ label: "BI Dashboard", href: "/admin/copilot/bi" },
			{ label: "Finance (Books)", href: "/admin/copilot/finance" },
			{ label: "CRM & Leads", href: "/admin/copilot/crm" },
			{ label: "Service Desk", href: "/admin/copilot/desk" },
		],
	},
	{
		id: "risk", label: "Risk & Compliance", icon: "🛡️", hint: "Regulatory flags & audit trail",
		views: [
			{ label: "Compliance Alerts", href: "/admin/copilot/compliance" },
			{ label: "Audit Logs", href: "/admin/copilot/audit-logs" },
		],
	},
	{
		id: "comms", label: "Communications", icon: "📧", hint: "Email, meetings & concierge",
		views: [
			{ label: "Email", href: "/admin/copilot/email" },
			{ label: "Meetings", href: "/admin/copilot/meetings" },
			{ label: "Concierge & Bookings", href: "/admin/copilot/ea" },
		],
	},
	{
		id: "work", label: "Work Queue", icon: "✅", hint: "Drafts awaiting your approval",
		views: [
			{ label: "Tasks", href: "/admin/copilot/tasks" },
			{ label: "Proposal Drafts", href: "/admin/copilot/proposals" },
		],
	},
	{
		id: "desks", label: "Advisory Desks", icon: "🏛️", hint: "COO · CFO · CBO · CCO · CTO · CIO",
		views: [
			{ label: "COO", href: "/admin/coo-desk" },
			{ label: "CFO", href: "/admin/cfo-desk" },
			{ label: "CBO", href: "/admin/cbo-desk" },
			{ label: "CCO", href: "/admin/cco-desk" },
			{ label: "CTO", href: "/admin/cto-desk" },
			{ label: "CIO", href: "/admin/cio-desk" },
			{ label: "EA", href: "/admin/ea-desk" },
		],
	},
	{ id: "account", label: "My Account", icon: "🏦", hint: "Demat, bank & prop desk target", views: [{ label: "My Account", href: "/admin/clara-ea/account" }] },
];

/**
 * Purpose: Resolves the active section and view for a pathname.
 * Inputs: pathname. Outputs: { section, view } (defaults to Today).
 */
export function resolveClaraEaLocation(pathname: string): { section: ClaraEaSection; view: ClaraEaView } {
	const path = pathname.split("?")[0].replace(/\/+$/, "") || "/";
	for (const section of CLARA_EA_SECTIONS) {
		const view = section.views.find((v) => v.href === path);
		if (view) return { section, view };
	}
	return { section: CLARA_EA_SECTIONS[0], view: CLARA_EA_SECTIONS[0].views[0] };
}

const pill = (active: boolean): React.CSSProperties => ({
	display: "inline-flex",
	alignItems: "center",
	gap: "0.35rem",
	padding: "0.45rem 0.85rem",
	borderRadius: 999,
	fontSize: "0.8rem",
	fontWeight: 600,
	textDecoration: "none",
	whiteSpace: "nowrap",
	background: active ? "#2563eb" : "rgba(255,255,255,0.05)",
	color: active ? "#fff" : "#cbd5e1",
	border: active ? "1px solid #3b82f6" : "1px solid rgba(255,255,255,0.08)",
});

/** Purpose: Renders the CLARA EA frame around the active module. */
export default function ClaraEaShell({ children }: { children: ReactNode }) {
	const [location] = useLocation();
	const { section, view } = resolveClaraEaLocation(location);

	return (
		<div style={{ background: "linear-gradient(135deg, #0b1120, #172554 55%, #0f172a)", minHeight: "100vh", color: "#f1f5f9" }}>
			<div style={{ padding: "1.25rem 2rem 0.75rem", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
				<div style={{ display: "flex", alignItems: "baseline", gap: "0.75rem", flexWrap: "wrap" }}>
					<h1 style={{ margin: 0, fontSize: "1.5rem", fontWeight: 800 }}>🤖 CLARA EA</h1>
					<span style={{ color: "#94a3b8", fontSize: "0.85rem" }}>
						Executive Assistant — guides and suggests; you decide. Every action needs your approval.
					</span>
				</div>

				<nav aria-label="CLARA EA sections" style={{ display: "flex", gap: "0.5rem", overflowX: "auto", marginTop: "0.9rem", paddingBottom: "0.25rem" }}>
					{CLARA_EA_SECTIONS.map((s) => (
						<Link key={s.id} href={s.views[0].href} style={pill(s.id === section.id)} title={s.hint}>
							<span aria-hidden>{s.icon}</span>
							{s.label}
						</Link>
					))}
				</nav>

				{section.views.length > 1 && (
					<nav aria-label={`${section.label} views`} style={{ display: "flex", gap: "1.1rem", overflowX: "auto", marginTop: "0.7rem" }}>
						{section.views.map((v) => {
							const active = v.href === view.href;
							return (
								<Link
									key={v.href}
									href={v.href}
									style={{
										fontSize: "0.8rem",
										fontWeight: active ? 700 : 500,
										color: active ? "#38bdf8" : "#94a3b8",
										textDecoration: "none",
										paddingBottom: "0.35rem",
										borderBottom: active ? "2px solid #38bdf8" : "2px solid transparent",
										whiteSpace: "nowrap",
									}}
								>
									{v.label}
								</Link>
							);
						})}
					</nav>
				)}
			</div>
			<div>{children}</div>
		</div>
	);
}
