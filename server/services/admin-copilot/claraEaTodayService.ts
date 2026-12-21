/**
 * @file server/services/admin-copilot/claraEaTodayService.ts
 * @description CLARA EA "Today" briefing — one ranked list of what the Admin should look at today
 *              to keep the FintekPro business healthy.
 *
 * Sources (all read-only):
 *   - Executive desks (COO, CFO, CBO, CCO, CTO, CIO, EA) → pending action drafts + health + brief
 *   - Clara approval backlog (`ai_admin_tasks` with status = draft, grouped by source)
 *   - Own-account monthly profit target guard state (prop desk risk halts)
 *
 * FASP-AI v1.0: Decision support only. Every recommendation links to a review screen where the Admin
 * approves through the existing human-in-the-loop flows. Nothing is executed from this service.
 * Self-healing: each source is isolated with a timeout; failures degrade to partial results + warnings.
 */

import { db } from "../../db";
import { aiAdminTasks } from "@shared/schema/admin-copilot";
import { eq, sql } from "drizzle-orm";
import { logger } from "../../logger";
import {
	executiveSubAgentEngine,
	type DeskSubAgentStatus,
	type ExecutiveRole,
} from "./executiveSubAgents";
import { monthlyProfitTargetService } from "../own-account/monthly-profit-target-service";
import {
	CLARA_EA_BRIEFING_ENGINE_VERSION,
	CLARA_EA_CONFIDENCE_THRESHOLD,
	CLARA_EA_MODEL_VERSION,
	rankBriefingRecommendations,
	summariseBusinessHealth,
	type BriefingCandidate,
	type BriefingDomain,
	type RankedRecommendation,
} from "../../core/clara-ea-briefing";

const DESK_ROLES: ExecutiveRole[] = ["coo", "cfo", "cbo", "cco", "cto", "cio", "ea"];
const SOURCE_TIMEOUT_MS = 4_000;

const ROLE_DOMAIN: Record<ExecutiveRole, BriefingDomain> = {
	coo: "operations",
	cfo: "finance",
	cbo: "business",
	cco: "compliance",
	cto: "technology",
	cio: "investments",
	ea: "executive",
};

export interface DeskPulse {
	role: ExecutiveRole;
	agentName: string;
	health: "optimal" | "degraded" | "alert";
	executiveBrief: string;
	confidenceScore: number;
	pendingDrafts: number;
	reviewRoute: string;
}

export interface ClaraEaTodayBriefing {
	headline: string;
	businessHealth: "optimal" | "degraded" | "alert";
	recommendations: RankedRecommendation[];
	deskPulse: DeskPulse[];
	pendingApprovals: { total: number; bySource: Record<string, number> };
	warnings: string[];
	// FASP-AI v1.0 explainability envelope
	recommendation: string;
	confidence_score: number;
	factors_considered: string[];
	model_version: string;
	engine_version: string;
	timestamp: string;
	confidence_threshold: number;
	disclaimer: string;
}

/** Purpose: Races a promise against a timeout. Edge cases: rejects with a labelled timeout error. */
function withTimeout<T>(p: Promise<T>, label: string, ms = SOURCE_TIMEOUT_MS): Promise<T> {
	return Promise.race([
		p,
		new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)),
	]);
}

/**
 * Purpose: Maps an executive desk status into briefing candidates (one per pending draft).
 * Inputs: DeskSubAgentStatus. Outputs: BriefingCandidate[].
 * Edge cases: Non-admin target routes fall back to the desk's own route.
 */
export function deskStatusToCandidates(status: DeskSubAgentStatus): BriefingCandidate[] {
	const deskRoute = `/admin/${status.role}-desk`;
	return (status.pendingDrafts || [])
		.filter((d) => d.status === "draft")
		.map((d) => ({
			id: `desk:${status.role}:${d.id}`,
			domain: ROLE_DOMAIN[status.role],
			deskRole: status.role,
			title: d.title,
			whyItMatters: d.rationale,
			suggestedStep: d.proposedAction,
			urgency: d.urgency,
			confidenceScore: d.confidenceScore,
			impact: d.amountOrImpact,
			factorsConsidered: d.factorsConsidered || [],
			// Review happens on the owning desk, where the existing HITL approval flow lives.
			reviewRoute: deskRoute,
			createdAt: d.createdAt,
		}));
}

class ClaraEaTodayService {
	/**
	 * Purpose: Builds the Admin's "Today" briefing.
	 * Inputs: adminUserId. Outputs: ClaraEaTodayBriefing (partial results + warnings on source failure).
	 */
	async getTodayBriefing(adminUserId: string, now: Date = new Date()): Promise<ClaraEaTodayBriefing> {
		const startMs = Date.now();
		const warnings: string[] = [];
		const candidates: BriefingCandidate[] = [];
		const deskPulse: DeskPulse[] = [];

		// 1) Executive desks (parallel, isolated)
		const deskResults = await Promise.allSettled(
			DESK_ROLES.map((role) =>
				withTimeout(executiveSubAgentEngine.getDeskStatus(role, adminUserId), `${role.toUpperCase()} desk`),
			),
		);
		deskResults.forEach((r, i) => {
			const role = DESK_ROLES[i];
			if (r.status === "rejected") {
				warnings.push(`${role.toUpperCase()} desk unavailable: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`);
				return;
			}
			const s = r.value;
			candidates.push(...deskStatusToCandidates(s));
			deskPulse.push({
				role,
				agentName: s.agentName,
				health: s.health,
				executiveBrief: s.executiveBrief,
				confidenceScore: s.confidenceScore,
				pendingDrafts: (s.pendingDrafts || []).filter((d) => d.status === "draft").length,
				reviewRoute: `/admin/${role}-desk`,
			});
			if (s.health === "alert" && !(s.pendingDrafts || []).some((d) => d.status === "draft")) {
				candidates.push({
					id: `health:${role}`,
					domain: ROLE_DOMAIN[role],
					deskRole: role,
					title: `${s.agentName} reports an ALERT`,
					whyItMatters: s.executiveBrief,
					suggestedStep: `Open the ${role.toUpperCase()} desk and run an audit to identify the cause.`,
					urgency: "high",
					confidenceScore: s.confidenceScore,
					factorsConsidered: Object.entries(s.keyMetrics || {}).slice(0, 4).map(([k, v]) => `${k}: ${v}`),
					reviewRoute: `/admin/${role}-desk`,
				});
			}
		});

		// 2) Approval backlog across Clara modules
		let pendingApprovals = { total: 0, bySource: {} as Record<string, number> };
		try {
			const rows = await withTimeout(
				db
					.select({ source: aiAdminTasks.source, count: sql<number>`count(*)` })
					.from(aiAdminTasks)
					.where(eq(aiAdminTasks.status, "draft"))
					.groupBy(aiAdminTasks.source),
				"Approval backlog",
			);
			const bySource: Record<string, number> = {};
			for (const r of rows) bySource[r.source] = Number(r.count);
			const total = Object.values(bySource).reduce((s, n) => s + n, 0);
			pendingApprovals = { total, bySource };
			if (total >= 10) {
				candidates.push({
					id: "backlog:approvals",
					domain: "executive",
					title: `${total} items are waiting for your approval`,
					whyItMatters: "A growing approval queue delays client replies, proposals and payouts, and weakens SLA commitments.",
					suggestedStep: "Clear the oldest high-priority drafts in the Work Queue first.",
					urgency: total >= 25 ? "high" : "medium",
					confidenceScore: 0.95,
					factorsConsidered: Object.entries(bySource).map(([k, v]) => `${k}: ${v} draft(s)`),
					reviewRoute: "/admin/copilot/tasks",
				});
			}
		} catch (err) {
			warnings.push(`Approval backlog unavailable: ${err instanceof Error ? err.message : String(err)}`);
		}

		// 3) Own-account prop desk guard (risk halts only)
		try {
			const guard = await withTimeout(monthlyProfitTargetService.getSizingGuard("long-short-derivatives", now), "Profit target guard");
			if (guard.state === "MONTHLY_LOSS_HALT" || guard.state === "DAILY_LOSS_HALT" || guard.state === "DRAWDOWN_CAUTION") {
				candidates.push({
					id: `own_account:${guard.state}`,
					domain: "own_account",
					title: `Prop desk risk guard: ${guard.state.replace(/_/g, " ").toLowerCase()}`,
					whyItMatters: guard.reason,
					suggestedStep: "Review open positions and the monthly target settings before the next trading session.",
					urgency: guard.state === "DRAWDOWN_CAUTION" ? "medium" : "high",
					confidenceScore: 0.97,
					factorsConsidered: [
						`sizing multiplier ${guard.multiplier.toFixed(2)}x`,
						`expected P&L to date ${guard.explainability.intermediate.expectedPnlPctToDate}%`,
					],
					reviewRoute: "/admin/clara-ea/account",
				});
			}
		} catch (err) {
			warnings.push(`Prop desk guard unavailable: ${err instanceof Error ? err.message : String(err)}`);
		}

		// 4) Rank and summarise
		const recommendations = rankBriefingRecommendations(candidates, 5);
		const businessHealth = summariseBusinessHealth(deskPulse.map((d) => d.health));
		const highCount = recommendations.filter((r) => r.effectiveUrgency === "high").length;
		const headline =
			`Business health: ${businessHealth.toUpperCase()} · ` +
			`${highCount} high-priority action${highCount === 1 ? "" : "s"} · ` +
			`${pendingApprovals.total} item${pendingApprovals.total === 1 ? "" : "s"} awaiting approval`;
		const top = recommendations[0];
		const confidence = recommendations.length
			? Number((recommendations.reduce((s, r) => s + r.confidenceScore, 0) / recommendations.length).toFixed(3))
			: deskPulse.length ? 0.9 : 0.5;

		const briefing: ClaraEaTodayBriefing = {
			headline,
			businessHealth,
			recommendations,
			deskPulse,
			pendingApprovals,
			warnings,
			recommendation: top
				? `${top.title} — ${top.suggestedStep}`
				: "No urgent actions today. Review desk briefs for opportunities.",
			confidence_score: confidence,
			factors_considered: [
				`${deskPulse.length}/${DESK_ROLES.length} executive desks reporting`,
				`${candidates.length} candidate recommendations ranked`,
				`${pendingApprovals.total} pending approvals`,
				"Ranking: urgency × confidence, low-confidence items downgraded",
			],
			model_version: CLARA_EA_MODEL_VERSION,
			engine_version: CLARA_EA_BRIEFING_ENGINE_VERSION,
			timestamp: now.toISOString(),
			confidence_threshold: CLARA_EA_CONFIDENCE_THRESHOLD,
			disclaimer:
				"CLARA EA is a decision support system. Recommendations are suggestions for the Admin and are never executed automatically; every action requires your review and approval. Market-linked outcomes are subject to market risk and volatility.",
		};

		logger.info("[ClaraEA] Today briefing generated", {
			event: "AI_ADVICE_GENERATED",
			user_id: adminUserId,
			input_context: { desks: deskPulse.length, candidates: candidates.length, pendingApprovals: pendingApprovals.total },
			output_summary: headline,
			model_version: CLARA_EA_MODEL_VERSION,
			timestamp: briefing.timestamp,
			latency_ms: Date.now() - startMs,
			status: warnings.length ? "partial" : "success",
		});

		return briefing;
	}
}

export const claraEaTodayService = new ClaraEaTodayService();
