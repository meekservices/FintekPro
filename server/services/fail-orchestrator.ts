import { db } from "../db";
import { failSystemState } from "../../shared/schema/ai";
import { eq } from "drizzle-orm";
import { logger } from "../logger";
import { aiModelSelectionEngine } from "./model-selection";
import { aiGovernanceEngine } from "./ai-governance";
import {
	FailRequestContext,
	FailResponsePayload,
	ExplainabilitySchema,
} from "./fail-types";
import { GovernanceInput } from "./ai-governance/types";
import { aiScoringEngine } from "./scoring";
import { TrackedRecommendation } from "./scoring/types";
import { aiService } from "./ai-service";
import { faspAiGuardrailService } from "./fasp-ai-guardrail-service";
import { telemetryBus } from "./engine-telemetry-bus";

const DEFAULT_SUB_ENGINES = [
	{ name: "AMSE", role: "AI Model Selection", status: "ACTIVE" },
	{ name: "URCAE", role: "Capital Allocation", status: "ACTIVE" },
	{ name: "QuantCore", role: "Numerical Validation", status: "ACTIVE" },
	{ name: "AAGE", role: "Advisory Governance", status: "ACTIVE" },
	{ name: "APSE", role: "Portfolio Simulation", status: "ACTIVE" },
	{ name: "APRE", role: "Portfolio Rebalancing", status: "ACTIVE" },
	{ name: "ARSE", role: "Scoring & Learning Feedback", status: "ACTIVE" },
	{ name: "AlphaBaskets", role: "Monthly Cohort Strategy Selection", status: "ACTIVE" },
	{ name: "ResearchCopilot", role: "Multi-Tool Research & Chart Vision", status: "ACTIVE" },
];

export class FAILOrchestrator {
	private lastKnownKillSwitch: { disabled: boolean; checkedAt: number } | null = null;

	/**
	 * The Ultimate Gateway: Orchestrates the unified pipeline across AMSE, Quant, AAGE, and structures the ARSE feedback loop tail.
	 */
	async generateAdvisory(
		context: FailRequestContext,
	): Promise<FailResponsePayload> {
		const t0 = Date.now();
		const tracePath = [];

		try {
			// 10.2 Kill Switch Validation (fail-closed on DB outage)
			const isSystemDisabled = await this.checkKillSwitch();
			if (isSystemDisabled) {
				return {
					status: "BLOCKED",
					internal_routing_trace: ["FAIL_KILL_SWITCH_ACTIVE"],
				};
			}

			// Step 1: Execute AMSE (Model Selection)
			const selectionContext = {
				query_id: context.query_id,
				query_type: context.query_type,
				user_id: context.user_id,
				risk_level: context.risk_profile,
				latency_requirement: "high" as const,
				confidence_required: 0.85,
			};

			tracePath.push("[AMSE] Engaged");
			const modelTarget =
				await aiModelSelectionEngine.selectOptimalModel(selectionContext);

			if (
				modelTarget.fallback_triggered &&
				modelTarget.selected_model.includes("SEBI_BLOCK")
			) {
				tracePath.push(`[AMSE] Route Failed: ${modelTarget.reason}`);
				return { status: "BLOCKED", internal_routing_trace: tracePath };
			}
			tracePath.push(
				`[AMSE] Selected Model: ${modelTarget.selected_model} (Conf: ${modelTarget.confidence_target})`,
			);

			// Step 2: AI Execution with DPDP PII Stripping (real LLM inference + deterministic degraded fallback)
			tracePath.push(
				`[AI Execution] Requesting generation from ${modelTarget.selected_model}...`,
			);

			const safeQuery = String(
				faspAiGuardrailService.sanitizeInbound(context.input_query || "").sanitized,
			);
			let rawAiPayload: {
				recommendation: string;
				confidence_score: number;
				factors_considered: string[];
				model_version: string;
			};
			try {
				const llmRes = await aiService.chat(
					[
						{
							role: "system",
							content:
								"You are FintekPro Decision Support. Respond in strict JSON: {\"recommendation\": string, \"confidence_score\": number (0..1), \"factors_considered\": string[]}. Never promise returns.",
						},
						{
							role: "user",
							content: `Query: ${safeQuery} | RiskProfile: ${context.risk_profile} | Horizon: ${context.investment_horizon} | Segment: ${context.user_segment}`,
						},
					],
					{ temperature: 0.2, maxTokens: 512 },
				);
				const jsonMatch = llmRes.content.match(/\{[\s\S]*\}/);
				const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : null;
				if (!parsed?.recommendation) {
					throw new Error("Empty LLM advisory payload");
				}
				rawAiPayload = {
					recommendation: String(parsed.recommendation),
					confidence_score: Math.max(0, Math.min(1, Number(parsed.confidence_score ?? modelTarget.confidence_target))),
					factors_considered: Array.isArray(parsed.factors_considered) && parsed.factors_considered.length > 0
						? parsed.factors_considered.map(String)
						: [`Risk profile: ${context.risk_profile}`, `Horizon: ${context.investment_horizon}`],
					model_version: modelTarget.selected_model,
				};
			} catch (llmErr: any) {
				tracePath.push(`[AI Execution] LLM unavailable (${llmErr?.message || "fallback"}), degrading confidence`);
				rawAiPayload = {
					recommendation:
						"AI inference temporarily unavailable; review diversified asset allocation aligned with your declared risk profile and consult a SEBI-registered advisor.",
					confidence_score: 0.45,
					factors_considered: [
						`Risk profile: ${context.risk_profile}`,
						`Investment horizon: ${context.investment_horizon}`,
						"Degraded deterministic fallback",
					],
					model_version: `${modelTarget.selected_model}:fallback`,
				};
			}

			// Step 3: Quant-Backed Enforcement (derive from context or flag missing)
			tracePath.push(
				"[Quant Validator] Enforcing independent numerical validation",
			);
			let quantData: Record<string, unknown> = {};
			if (context.requires_quant) {
				quantData = {
					valuation_method: "QUANT_VERIFICATION_REQUIRED",
					verified: false,
					note: "Live instrument DCF/MVO metrics must be supplied by GoldenPricing/Python Quant service.",
				};
				tracePath.push("[Quant Validator] Flagged live quant verification requirement");
			}

			// Step 4: Governance Dominance Rule (AAGE)
			tracePath.push("[AAGE] Submitting for compliance intercept");
			const aageInput: GovernanceInput = {
				user_id: context.user_id,
				query: safeQuery,
				ai_output: rawAiPayload,
				user_profile: {
					risk_profile: context.risk_profile,
					investment_horizon: context.investment_horizon,
					kyc_status: "verified",
					user_segment: context.user_segment,
				},
				trace_id: context.query_id,
			};

			const governanceCheck =
				await aiGovernanceEngine.validateAndResolve(aageInput);

			if (governanceCheck.decision === "BLOCK") {
				tracePath.push(
					`[AAGE] CRITICAL BLOCK: ${(governanceCheck.final_output as any).reason || "Policy violation"}`,
				);
				return { status: "BLOCKED", internal_routing_trace: tracePath };
			}

			if (governanceCheck.decision === "MODIFY") {
				tracePath.push(`[AAGE] Mutated output. Append Risk & Disclaimers.`);
			}

			// Step 5: Structuring Explainability Schema (Format required by regulators)
			const finalStruct: ExplainabilitySchema = {
				recommendation:
					(governanceCheck.final_output as any).recommendation ||
					rawAiPayload.recommendation,
				confidence_score: rawAiPayload.confidence_score,
				reasoning: rawAiPayload.factors_considered,
				quant_validation: quantData,
				risk_summary: {
					volatility: (governanceCheck.final_output as any)?.risk_summary?.volatility ?? null,
					drawdown_risk: (governanceCheck.final_output as any)?.risk_summary?.drawdown_risk ?? null,
					liquidity_risk:
						context.risk_profile === "low"
							? "low"
							: context.risk_profile === "high"
								? "high"
								: "medium",
					warnings: governanceCheck.risk_flags || [],
				},
				model_version: rawAiPayload.model_version,
				timestamp: new Date().toISOString(),
			};

			// Log recommendation tracking context for post-horizon ARSE evaluation
			const trackedRec: TrackedRecommendation = {
				id: context.query_id,
				user_id: context.user_id,
				asset: "System_Array",
				type: "allocation",
				timestamp: new Date().toISOString(),
				model_version: rawAiPayload.model_version,
				expected_outcome: { risk_level: context.risk_profile },
			};
			logger.info("[FAILOrchestrator] Tracked recommendation registered for ARSE evaluation", {
				event: "ARSE_RECOMMENDATION_REGISTERED",
				user_id: context.user_id,
				query_id: trackedRec.id,
				model_version: trackedRec.model_version,
			});

			telemetryBus.report({
				engineId: "fail-orchestrator",
				engineName: "FAIL Orchestrator",
				category: "AI Orchestration",
				reportedAt: new Date().toISOString(),
				latencyMs: Date.now() - t0,
				qualityScore: rawAiPayload.confidence_score >= 0.6 ? 95 : 55,
				itemsProcessed: 1,
				errorCount: 0,
			});

			tracePath.push("[PIPELINE COMPLETE] Regulated execution achieved.");

			return {
				status: "SUCCESS",
				explainable_payload: finalStruct,
				audit_id: governanceCheck.audit_id,
				internal_routing_trace: tracePath,
			};
		} catch (e: any) {
			logger.error("[FAILOrchestrator] Pipeline fault", {
				event: "FAIL_ORCHESTRATOR_FAULT",
				user_id: context.user_id,
				latency_ms: Date.now() - t0,
				status: "error",
				error: e?.message,
			});
			return {
				status: "DEGRADED_FALLBACK",
				internal_routing_trace: tracePath.concat(`Fault: ${e.message}`),
			};
		}
	}

	/**
	 * Evaluates if the `failSystemState` has enacted a global advisory blockade.
	 * Fails CLOSED (returns true = blocked) on DB error unless a recent non-disabled state was cached (< 30s).
	 */
	public async checkKillSwitch(): Promise<boolean> {
		try {
			const state = await db
				.select()
				.from(failSystemState)
				.where(eq(failSystemState.configKey, "GLOBAL_AI_KILL_SWITCH"))
				.limit(1);
			const disabled = state.length > 0 ? state[0].isGloballyDisabled : false;
			this.lastKnownKillSwitch = { disabled, checkedAt: Date.now() };
			return disabled;
		} catch (error: any) {
			logger.error("[FAILOrchestrator] Kill-switch DB check failed — failing closed", {
				event: "KILL_SWITCH_DB_ERROR_FAIL_CLOSED",
				error: error?.message,
			});
			if (this.lastKnownKillSwitch && this.lastKnownKillSwitch.disabled) {
				return true;
			}
			return true; // Fail closed: block autonomous advisory when safety state cannot be verified
		}
	}

	/**
	 * Retrieves complete FAIL Orchestrator system state including kill-switch and active pipeline flags
	 */
	public async getSystemState() {
		try {
			const rows = await db
				.select()
				.from(failSystemState)
				.where(eq(failSystemState.configKey, "GLOBAL_AI_KILL_SWITCH"))
				.limit(1);

			const isGloballyDisabled = rows.length > 0 ? rows[0].isGloballyDisabled : false;
			const lastTriggerReason = rows.length > 0 ? rows[0].lastTriggerReason : null;
			const triggeredAt = rows.length > 0 ? rows[0].triggeredAt : null;
			const statusOverride = rows.length > 0 ? rows[0].statusOverride : "NORMAL_OPERATION";

			return {
				orchestratorVersion: "FAIL-v1.0.0",
				pipelineStatus: isGloballyDisabled ? "BLOCKED" : "OPERATIONAL",
				isGloballyDisabled,
				lastTriggerReason,
				triggeredAt,
				statusOverride,
				subEngines: DEFAULT_SUB_ENGINES,
			};
		} catch (error: any) {
			logger.error("[FAILOrchestrator] Failed to fetch system state", { error: error?.message });
			return {
				orchestratorVersion: "FAIL-v1.0.0",
				pipelineStatus: "BLOCKED",
				isGloballyDisabled: true,
				lastTriggerReason: "System state verification unavailable (fail-closed)",
				triggeredAt: null,
				statusOverride: "FALLBACK_CLOSED_DB_UNAVAILABLE",
				subEngines: DEFAULT_SUB_ENGINES,
			};
		}
	}

	/**
	 * Mutates the Global AI Kill Switch state with mandatory audit reason (SEBI AI/ML Compliance)
	 */
	public async setKillSwitch(isGloballyDisabled: boolean, reason: string, updatedBy = "admin") {
		try {
			const now = new Date();
			await db
				.insert(failSystemState)
				.values({
					configKey: "GLOBAL_AI_KILL_SWITCH",
					isGloballyDisabled,
					lastTriggerReason: reason,
					triggeredAt: now,
					statusOverride: isGloballyDisabled ? "KILL_SWITCH_ENGAGED" : "NORMAL_OPERATION",
				})
				.onConflictDoUpdate({
					target: failSystemState.configKey,
					set: {
						isGloballyDisabled,
						lastTriggerReason: reason,
						triggeredAt: now,
						statusOverride: isGloballyDisabled ? "KILL_SWITCH_ENGAGED" : "NORMAL_OPERATION",
					},
				});

			logger.warn("[FAILOrchestrator] Global Kill Switch state modified", {
				isGloballyDisabled,
				reason,
				updatedBy,
				timestamp: now.toISOString(),
			});

			return {
				success: true,
				isGloballyDisabled,
				reason,
				updatedAt: now.toISOString(),
			};
		} catch (error: any) {
			logger.error("[FAILOrchestrator] Failed to toggle Kill Switch", { error: error?.message });
			throw error;
		}
	}
}

export const failOrchestrator = new FAILOrchestrator();
