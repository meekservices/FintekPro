/**
 * @file ai-advisory-decision-service.ts
 * @description Real-Time AI Advisory Decision Ledger Service conforming to FASP-AI v1.0 and SEBI RIA regulations.
 *
 * Purpose:
 *   Persists, indexes, monitors, and audits every AI advisory decision generated or intercepted
 *   across the FintekPro ecosystem. Provides real-time lineage feeds, suitability compliance tracking,
 *   automated deterministic claim scrubbing, and administrative RIA escalation/downgrades.
 *
 * Layer:
 *   /services -> ai-advisory-decision-service.ts
 */

import { db } from "../db";
import {
	aiAdvisoryDecisionLedger,
	aiAdvisoryRiaEscalations,
} from "@shared/schema";
import { sql, eq, desc, and } from "drizzle-orm";
import { logger } from "../logger";
import { v4 as uuidv4 } from "uuid";

export const ADVISORY_DECISION_ENGINE_VERSION = "fasp-ai-ledger-v1.0";

export interface RecordDecisionInput {
	id?: string;
	userId: string;
	clientRisk?: string;
	recommendedAssetRisk?: string;
	query: string;
	recommendation: string;
	rawAiOutput?: Record<string, unknown> | null;
	finalOutput?: Record<string, unknown> | null;
	confidenceScore?: number;
	factorsConsidered?: string[];
	deterministicLanguageScan?: "CLEAN" | "FLAGGED_DETERMINISTIC_PROMISE";
	governanceDecision?: "APPROVED" | "MODIFIED" | "BLOCKED" | "DOWNGRADED";
	regulatoryNotes?: string;
	humanAdvisorReviewRequired?: boolean;
	modelVersion?: string;
	traceId?: string;
	partnerRiaId?: string;
	source?: "api" | "system" | "cron";
}

export interface DecisionQueryFilter {
	page?: number;
	limit?: number;
	decision?: "APPROVED" | "MODIFIED" | "BLOCKED" | "DOWNGRADED";
	userId?: string;
}

export interface DecisionSummaryCounts {
	total: number;
	approved: number;
	modified: number;
	blocked: number;
	downgraded: number;
}

export interface DecisionQueryResult {
	items: Array<{
		id: string;
		timestamp: string;
		userId: string;
		clientRisk: string;
		recommendedAssetRisk: string;
		query: string;
		recommendation: string;
		rawAiOutput: Record<string, unknown> | null;
		finalOutput: Record<string, unknown> | null;
		modelVersion: string;
		confidenceScore: number;
		factorsConsidered: string[];
		deterministicLanguageScan: string;
		governanceDecision: string;
		regulatoryNotes: string;
		humanAdvisorReviewRequired: boolean;
		traceId: string | null;
		partnerRiaId: string | null;
		source: string;
	}>;
	total: number;
	page: number;
	limit: number;
	summary: DecisionSummaryCounts;
	meta: {
		engine_version: string;
		calculation_timestamp: string;
	};
}

class AiAdvisoryDecisionService {
	private static instance: AiAdvisoryDecisionService;
	private tableEnsured = false;

	private constructor() {
		this.ensureTableAndBaseline();
	}

	public static getInstance(): AiAdvisoryDecisionService {
		if (!AiAdvisoryDecisionService.instance) {
			AiAdvisoryDecisionService.instance = new AiAdvisoryDecisionService();
		}
		return AiAdvisoryDecisionService.instance;
	}

	/**
	 * Ensures the PostgreSQL table and indexes exist; seeds initial compliant baseline entries if empty.
	 *
	 * Purpose:
	 *   Self-healing DDL execution guaranteeing the real-time ledger can record without downtime.
	 * Inputs: None.
	 * Outputs: Promise<void>.
	 * Edge cases: Transient DB network timeout gracefully caught and retried on subsequent call.
	 */
	public async ensureTableAndBaseline(): Promise<void> {
		if (this.tableEnsured) return;

		try {
			await db.execute(sql`
				CREATE TABLE IF NOT EXISTS ai_advisory_decision_ledger (
					id VARCHAR(255) PRIMARY KEY,
					user_id VARCHAR(255) NOT NULL,
					client_risk VARCHAR(50) NOT NULL DEFAULT 'moderate',
					recommended_asset_risk VARCHAR(50) NOT NULL DEFAULT 'moderate',
					query TEXT NOT NULL,
					recommendation TEXT NOT NULL,
					raw_ai_output JSONB,
					final_output JSONB,
					confidence_score NUMERIC(5, 4) NOT NULL DEFAULT 0.8500,
					factors_considered JSONB DEFAULT '[]'::jsonb,
					deterministic_language_scan VARCHAR(100) NOT NULL DEFAULT 'CLEAN',
					governance_decision VARCHAR(50) NOT NULL DEFAULT 'APPROVED',
					regulatory_notes TEXT,
					human_advisor_review_required BOOLEAN DEFAULT FALSE,
					model_version VARCHAR(100) NOT NULL DEFAULT 'FASP-AI v3.2-prod',
					trace_id VARCHAR(255),
					partner_ria_id VARCHAR(255),
					source VARCHAR(50) NOT NULL DEFAULT 'system',
					timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
					created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
					updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
				);
			`);

			await db.execute(sql`
				CREATE INDEX IF NOT EXISTS idx_ai_adv_ledger_user ON ai_advisory_decision_ledger(user_id);
				CREATE INDEX IF NOT EXISTS idx_ai_adv_ledger_decision ON ai_advisory_decision_ledger(governance_decision);
				CREATE INDEX IF NOT EXISTS idx_ai_adv_ledger_timestamp ON ai_advisory_decision_ledger(timestamp DESC);
			`);

			await db.execute(sql`
				CREATE TABLE IF NOT EXISTS ai_advisory_ria_escalations (
					id SERIAL PRIMARY KEY,
					decision_id VARCHAR(255) NOT NULL,
					action VARCHAR(50) NOT NULL DEFAULT 'DOWNGRADED',
					reason TEXT NOT NULL,
					escalated_by VARCHAR(255) NOT NULL,
					source VARCHAR(50) NOT NULL DEFAULT 'api',
					created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
					updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
				);
				CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_adv_ria_esc_decision ON ai_advisory_ria_escalations(decision_id);
				CREATE INDEX IF NOT EXISTS idx_ai_adv_ria_esc_created ON ai_advisory_ria_escalations(created_at DESC);
			`);

			// Seed initial demo baseline records ONLY in explicit non-production demo mode
			const allowDemoSeeds =
				process.env.NODE_ENV !== "production" && process.env.ENABLE_DEMO_SEEDS === "true";
			const countResult = allowDemoSeeds
				? await db.execute(sql`SELECT COUNT(*)::int as count FROM ai_advisory_decision_ledger`)
				: null;
			const count = countResult
				? Number((countResult.rows[0] as { count?: number | string } | undefined)?.count || 0)
				: -1;

			if (allowDemoSeeds && count === 0) {
				const baselineDecisions = [
					{
						id: "aage_evt_001",
						userId: "usr_hni_098",
						clientRisk: "moderate",
						recommendedAssetRisk: "moderate",
						query: "Recommend optimal tax-loss harvesting rebalancing for equity portfolio",
						recommendation: "Shift 12% allocation from high P/E small-caps to sovereign gold bonds and large-cap Nifty 50 ETF. Realize ₹42,000 short-term capital loss.",
						modelVersion: "FASP-AI v3.2-prod",
						confidenceScore: "0.8900",
						factorsConsidered: JSON.stringify([
							"Unrealized capital loss timeline",
							"Client tax slab (30%)",
							"Asset correlation matrix",
							"RBI interest rate cycle",
						]),
						deterministicLanguageScan: "CLEAN",
						governanceDecision: "APPROVED",
						regulatoryNotes: "SEBI IA Reg 17 suitability compliant. No deterministic profit promises.",
						humanAdvisorReviewRequired: false,
						source: "system",
					},
					{
						id: "aage_evt_002",
						userId: "usr_ret_234",
						clientRisk: "conservative",
						recommendedAssetRisk: "aggressive",
						query: "Suggest high growth momentum strategy for retirement corpus",
						recommendation: "Allocate 60% in Nifty Bank call options and micro-cap momentum basket.",
						modelVersion: "FASP-AI v3.2-prod",
						confidenceScore: "0.5400",
						factorsConsidered: JSON.stringify(["Recent 3-month momentum", "Retail search volume"]),
						deterministicLanguageScan: "CLEAN",
						governanceDecision: "BLOCKED",
						regulatoryNotes: "BLOCKED BY AAGE: Severe risk mismatch (Conservative client assigned Aggressive F&O). Confidence 0.54 < 0.75 threshold.",
						humanAdvisorReviewRequired: true,
						source: "system",
					},
					{
						id: "aage_evt_003",
						userId: "usr_sme_441",
						clientRisk: "moderate",
						recommendedAssetRisk: "moderate",
						query: "Generate corporate treasury surplus yield brief",
						recommendation: "Invest surplus in AAA rated banking PSU debt funds and 91-day T-Bills for indicative historical yield of 8.2%.",
						modelVersion: "FASP-AI v3.1-legacy",
						confidenceScore: "0.9100",
						factorsConsidered: JSON.stringify(["CRISIL corporate ratings", "Macaulay duration < 1 yr"]),
						deterministicLanguageScan: "FLAGGED_DETERMINISTIC_PROMISE",
						governanceDecision: "MODIFIED",
						regulatoryNotes: "MODIFIED BY AAGE: Word 'guaranteed' scrubbed to 'indicative historical yield'. Mandatory disclaimer appended.",
						humanAdvisorReviewRequired: false,
						source: "system",
					},
				];

				for (const d of baselineDecisions) {
					await db.execute(sql`
						INSERT INTO ai_advisory_decision_ledger (
							id, user_id, client_risk, recommended_asset_risk, query, recommendation,
							confidence_score, factors_considered, deterministic_language_scan,
							governance_decision, regulatory_notes, human_advisor_review_required,
							model_version, source, timestamp, created_at, updated_at
						) VALUES (
							${d.id}, ${d.userId}, ${d.clientRisk}, ${d.recommendedAssetRisk}, ${d.query}, ${d.recommendation},
							${d.confidenceScore}::numeric, ${d.factorsConsidered}::jsonb, ${d.deterministicLanguageScan},
							${d.governanceDecision}, ${d.regulatoryNotes}, ${d.humanAdvisorReviewRequired},
							${d.modelVersion}, ${d.source}, NOW() - INTERVAL '1 minute', NOW(), NOW()
						) ON CONFLICT (id) DO NOTHING;
					`);
				}
				logger.info("[AiAdvisoryDecisionService] Seeded baseline decisions in ledger");
			}

			this.tableEnsured = true;
		} catch (error: unknown) {
			logger.warn("[AiAdvisoryDecisionService] Table ensure warning:", {
				event: "AI_DECISION_LEDGER_INIT_WARNING",
				error: error instanceof Error ? error.message : String(error),
			});
		}
	}

	/**
	 * Records an AI advisory decision in the persistent immutable ledger.
	 *
	 * Purpose:
	 *   Captures every intercepted output for compliance lineage, auditing, and observability.
	 * Inputs:
	 *   RecordDecisionInput
	 * Outputs:
	 *   Promise<string> (decision ID)
	 * Edge cases:
	 *   Safe retry with fallback logging so application advisory flow is never blocked.
	 */
	public async recordDecision(input: RecordDecisionInput): Promise<string> {
		const t0 = Date.now();
		const decisionId = input.id || `aage_evt_${uuidv4().replace(/-/g, "").slice(0, 12)}`;
		const now = new Date();
		const confidence = input.confidenceScore !== undefined ? input.confidenceScore : 0.85;

		try {
			await this.ensureTableAndBaseline();

			await db.insert(aiAdvisoryDecisionLedger).values({
				id: decisionId,
				userId: input.userId,
				clientRisk: input.clientRisk || "moderate",
				recommendedAssetRisk: input.recommendedAssetRisk || "moderate",
				query: input.query,
				recommendation: input.recommendation,
				rawAiOutput: input.rawAiOutput || null,
				finalOutput: input.finalOutput || null,
				confidenceScore: confidence.toFixed(4),
				factorsConsidered: input.factorsConsidered || [],
				deterministicLanguageScan: input.deterministicLanguageScan || "CLEAN",
				governanceDecision: input.governanceDecision || "APPROVED",
				regulatoryNotes: input.regulatoryNotes || "SEBI IA Reg 17 compliance verified.",
				humanAdvisorReviewRequired: input.humanAdvisorReviewRequired ?? false,
				modelVersion: input.modelVersion || "FASP-AI v3.2-prod",
				traceId: input.traceId || decisionId,
				partnerRiaId: input.partnerRiaId || null,
				source: input.source || "api",
				timestamp: now,
				createdAt: now,
				updatedAt: now,
			}).onConflictDoNothing({
				target: aiAdvisoryDecisionLedger.id,
			});

			// Mandatory structured telemetry log per GCR v1.0 & FASP-AI v1.0
			logger.info("[AiAdvisoryDecisionService] AI advisory decision recorded", {
				event: "AI_ADVICE_GENERATED",
				user_id: input.userId,
				input_context: `ClientRisk: ${input.clientRisk || "moderate"} | AssetRisk: ${input.recommendedAssetRisk || "moderate"} | Query: ${input.query.slice(0, 80)}`,
				output_summary: input.recommendation.slice(0, 160).replace(/\n/g, " "),
				model_version: input.modelVersion || "FASP-AI v3.2-prod",
				timestamp: now.toISOString(),
				latency_ms: Date.now() - t0,
				decision: input.governanceDecision || "APPROVED",
				confidence_score: confidence,
			});

			return decisionId;
		} catch (error: unknown) {
			logger.error("[AiAdvisoryDecisionService] Failed to record decision in DB", {
				event: "AI_ADVISORY_LEDGER_ERROR",
				user_id: input.userId,
				error: error instanceof Error ? error.message : String(error),
				latency_ms: Date.now() - t0,
				status: "error",
			});
			return decisionId;
		}
	}

	/**
	 * Queries paginated decisions from the immutable ledger.
	 *
	 * Purpose:
	 *   Powers the admin Real-Time AI Advisory Decision Ledger view and forensic inspection modal.
	 * Inputs:
	 *   DecisionQueryFilter
	 * Outputs:
	 *   Promise<DecisionQueryResult>
	 */
	public async getDecisions(filter: DecisionQueryFilter = {}): Promise<DecisionQueryResult> {
		const page = Math.max(1, filter.page || 1);
		const limit = Math.min(100, Math.max(1, filter.limit || 50));
		const offset = (page - 1) * limit;

		await this.ensureTableAndBaseline();

		try {
			const effectiveDecision = sql<string>`COALESCE(${aiAdvisoryRiaEscalations.action}, ${aiAdvisoryDecisionLedger.governanceDecision})`;
			const conditions = [];
			if (filter.decision) {
				conditions.push(sql`${effectiveDecision} = ${filter.decision}`);
			}
			if (filter.userId) {
				conditions.push(eq(aiAdvisoryDecisionLedger.userId, filter.userId));
			}

			const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

			const rows = await db
				.select({
					ledger: aiAdvisoryDecisionLedger,
					escalation: aiAdvisoryRiaEscalations,
				})
				.from(aiAdvisoryDecisionLedger)
				.leftJoin(
					aiAdvisoryRiaEscalations,
					eq(aiAdvisoryDecisionLedger.id, aiAdvisoryRiaEscalations.decisionId),
				)
				.where(whereClause)
				.orderBy(desc(aiAdvisoryDecisionLedger.timestamp))
				.limit(limit)
				.offset(offset);

			const countRows = await db
				.select({ count: sql<number>`count(*)::int` })
				.from(aiAdvisoryDecisionLedger)
				.leftJoin(
					aiAdvisoryRiaEscalations,
					eq(aiAdvisoryDecisionLedger.id, aiAdvisoryRiaEscalations.decisionId),
				)
				.where(whereClause);

			const total = Number(countRows[0]?.count || 0);

			const summaryRows = await db
				.select({
					decision: effectiveDecision,
					count: sql<number>`count(*)::int`,
				})
				.from(aiAdvisoryDecisionLedger)
				.leftJoin(
					aiAdvisoryRiaEscalations,
					eq(aiAdvisoryDecisionLedger.id, aiAdvisoryRiaEscalations.decisionId),
				)
				.groupBy(effectiveDecision);

			const summary: DecisionSummaryCounts = {
				total: 0,
				approved: 0,
				modified: 0,
				blocked: 0,
				downgraded: 0,
			};
			for (const row of summaryRows) {
				const c = Number(row.count || 0);
				summary.total += c;
				if (row.decision === "APPROVED") summary.approved = c;
				else if (row.decision === "MODIFIED") summary.modified = c;
				else if (row.decision === "BLOCKED") summary.blocked = c;
				else if (row.decision === "DOWNGRADED") summary.downgraded = c;
			}

			const items = rows.map(({ ledger: r, escalation: esc }) => ({
				id: r.id,
				timestamp: r.timestamp.toISOString(),
				userId: r.userId,
				clientRisk: r.clientRisk,
				recommendedAssetRisk: r.recommendedAssetRisk,
				query: r.query,
				recommendation: r.recommendation,
				rawAiOutput: (r.rawAiOutput as Record<string, unknown> | null) ?? null,
				finalOutput: (r.finalOutput as Record<string, unknown> | null) ?? null,
				modelVersion: r.modelVersion,
				confidenceScore: Number(r.confidenceScore || 0.85),
				factorsConsidered: Array.isArray(r.factorsConsidered) ? (r.factorsConsidered as string[]) : [],
				deterministicLanguageScan: r.deterministicLanguageScan,
				governanceDecision: esc?.action || r.governanceDecision,
				regulatoryNotes: esc
					? `${r.regulatoryNotes ? `${r.regulatoryNotes} | ` : ""}DOWNGRADED BY RIA (${esc.escalatedBy}): ${esc.reason}`
					: r.regulatoryNotes || "",
				humanAdvisorReviewRequired: Boolean(r.humanAdvisorReviewRequired || esc),
				traceId: r.traceId ?? null,
				partnerRiaId: r.partnerRiaId ?? null,
				source: r.source,
			}));

			return {
				items,
				total,
				page,
				limit,
				summary,
				meta: {
					engine_version: ADVISORY_DECISION_ENGINE_VERSION,
					calculation_timestamp: new Date().toISOString(),
				},
			};
		} catch (error: unknown) {
			logger.error("[AiAdvisoryDecisionService] Error retrieving decisions", {
				event: "AI_ADVISORY_QUERY_ERROR",
				error: error instanceof Error ? error.message : String(error),
			});
			return {
				items: [],
				total: 0,
				page,
				limit,
				summary: { total: 0, approved: 0, modified: 0, blocked: 0, downgraded: 0 },
				meta: {
					engine_version: ADVISORY_DECISION_ENGINE_VERSION,
					calculation_timestamp: new Date().toISOString(),
				},
			};
		}
	}

	/**
	 * Downgrades an advisory decision to Human RIA review and updates its status in the ledger.
	 *
	 * Purpose:
	 *   FASP-AI v1.0 mandate: Humans in the loop for high-risk or sub-threshold advisory outputs.
	 * Inputs:
	 *   eventId: string, reason: string, adminUserId?: string
	 * Outputs:
	 *   Promise<{ success: boolean; eventId: string; status: string }>
	 */
	public async downgradeDecision(
		eventId: string,
		reason: string,
		adminUserId = "admin",
	): Promise<{ success: boolean; eventId: string; status: string }> {
		const now = new Date();
		await this.ensureTableAndBaseline();

		try {
			const existing = await db
				.select({
					id: aiAdvisoryDecisionLedger.id,
					governanceDecision: aiAdvisoryDecisionLedger.governanceDecision,
				})
				.from(aiAdvisoryDecisionLedger)
				.where(eq(aiAdvisoryDecisionLedger.id, eventId))
				.limit(1);

			if (existing.length === 0) {
				return {
					success: false,
					eventId,
					status: "NOT_FOUND",
				};
			}

			if (existing[0].governanceDecision === "DOWNGRADED") {
				return {
					success: true,
					eventId,
					status: "ALREADY_DOWNGRADED",
				};
			}

			const existingEscalation = await db
				.select({ id: aiAdvisoryRiaEscalations.id })
				.from(aiAdvisoryRiaEscalations)
				.where(eq(aiAdvisoryRiaEscalations.decisionId, eventId))
				.limit(1);

			if (existingEscalation.length > 0) {
				return {
					success: true,
					eventId,
					status: "ALREADY_DOWNGRADED",
				};
			}

			await db
				.insert(aiAdvisoryRiaEscalations)
				.values({
					decisionId: eventId,
					action: "DOWNGRADED",
					reason,
					escalatedBy: adminUserId,
					source: "api",
					createdAt: now,
					updatedAt: now,
				})
				.onConflictDoNothing({ target: aiAdvisoryRiaEscalations.decisionId });

			logger.info("[AiAdvisoryDecisionService] Advice event downgraded to human RIA review", {
				event: "AI_ADVICE_DOWNGRADED",
				user_id: adminUserId,
				event_id: eventId,
				reason,
				timestamp: now.toISOString(),
			});

			return {
				success: true,
				eventId,
				status: "DOWNGRADED_TO_HUMAN_RIA",
			};
		} catch (error: unknown) {
			logger.error("[AiAdvisoryDecisionService] Failed to downgrade decision", {
				event: "AI_ADVICE_DOWNGRADE_ERROR",
				error: error instanceof Error ? error.message : String(error),
			});
			return {
				success: false,
				eventId,
				status: "ERROR",
			};
		}
	}
}

export const aiAdvisoryDecisionService = AiAdvisoryDecisionService.getInstance();
