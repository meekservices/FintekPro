/**
 * Autonomous 3-Tier SOP Execution Engine
 *
 * Purpose:
 *   Converts static operational SOPs into deterministic, auditable runtime
 *   executions governed by country-wise policies and strict autonomy tiers:
 *     - TIER_0_AUTONOMOUS: Executes automatically (e.g., kill-switch degradation,
 *       breach SLA timer start, reconciliation, audit-chain checks).
 *     - TIER_1_MAKER_CHECKER: Autonomously prepares draft & stages PENDING_APPROVAL;
 *       requires independent 4-eyes checker approval (makerId !== checkerId).
 *     - TIER_2_HUMAN_REQUIRED: Hard-blocked from autonomous execution (e.g., real-money
 *       trade execution, statutory tax filing submission).
 */

import crypto from "crypto";
import {
	CountryPolicyEngine,
	countryPolicyEngine,
	type CountryOperationalMode,
} from "./country-policy-engine";
import type { JurisdictionCode } from "../international/jurisdiction-registry";

export const SOP_RUNNER_VERSION = "sop-runner-v1.0.0";

export type AutonomyTier =
	| "TIER_0_AUTONOMOUS"
	| "TIER_1_MAKER_CHECKER"
	| "TIER_2_HUMAN_REQUIRED";

export type SopExecutionStatus =
	| "EXECUTED_AUTONOMOUSLY"
	| "PENDING_APPROVAL"
	| "APPROVED"
	| "REJECTED"
	| "BLOCKED_TIER_2"
	| "FAILED";

export interface SopPlaybookDefinition {
	sopCode: string;
	title: string;
	autonomyTier: AutonomyTier;
	defaultSlaMinutes: number;
	steps: string[];
}

export interface SopExecutionRecord {
	executionId: string;
	sopCode: string;
	countryCode: JurisdictionCode;
	autonomyTier: AutonomyTier;
	status: SopExecutionStatus;
	slaMinutes: number;
	slaDeadlineAt: string;
	makerId?: string;
	checkerId?: string;
	evidencePayload: Record<string, unknown>;
	evidenceHash: string;
	engine_version: string;
	calculation_timestamp: string;
}

const BUILTIN_SOP_PLAYBOOKS: Record<string, SopPlaybookDefinition> = {
	INCIDENT_BREACH_RESPONSE: {
		sopCode: "INCIDENT_BREACH_RESPONSE",
		title: "Country-Aware Cyber Incident & Data Breach Reporting SOP",
		autonomyTier: "TIER_0_AUTONOMOUS",
		defaultSlaMinutes: 360, // Overridden dynamically by country policy (CERT-In 6h vs GDPR 72h)
		steps: [
			"Snapshot immutable forensic audit logs and active session telemetry",
			"Compute statutory breach notification deadline from country policy bundle",
			"Notify Data Protection Officer / CISO and open regulatory filing dossier",
		],
	},
	COUNTRY_PROVIDER_DEGRADATION_KILLSWITCH: {
		sopCode: "COUNTRY_PROVIDER_DEGRADATION_KILLSWITCH",
		title: "Autonomous Country Degradation to ADVISORY_ONLY on Upstream Failure",
		autonomyTier: "TIER_0_AUTONOMOUS",
		defaultSlaMinutes: 15,
		steps: [
			"Verify upstream KYC/AML/broker circuit breaker state",
			"Downgrade affected country operational mode to ADVISORY_ONLY",
			"Emit WORM audit log and alert regional operations desk",
		],
	},
	REGULATORY_AMENDMENT_PATCH: {
		sopCode: "REGULATORY_AMENDMENT_PATCH",
		title: "Staged Country Policy / Tax / SOP Amendment Promotion",
		autonomyTier: "TIER_1_MAKER_CHECKER",
		defaultSlaMinutes: 1440,
		steps: [
			"Ingest regulator circular and compute impact diff",
			"Execute automated Vitest regression sandbox",
			"Stage policy patch for independent 4-eyes Compliance Officer approval",
		],
	},
	CLIENT_TRADE_EXECUTION_GATE: {
		sopCode: "CLIENT_TRADE_EXECUTION_GATE",
		title: "Real-Money Client Trade Execution (Human Confirmation Required)",
		autonomyTier: "TIER_2_HUMAN_REQUIRED",
		defaultSlaMinutes: 60,
		steps: [
			"Block autonomous execution under FASP-AI v1.0",
			"Generate 1-click client/RIA confirmation proposal with full risk disclosures",
		],
	},
};

function hashEvidence(payload: Record<string, unknown>): string {
	return crypto
		.createHash("sha256")
		.update(JSON.stringify(payload, Object.keys(payload).sort()))
		.digest("hex");
}

export class AutonomousSopRunner {
	private readonly executions = new Map<string, SopExecutionRecord>();

	constructor(private readonly policyEngine: CountryPolicyEngine = countryPolicyEngine) {}

	/**
	 * Triggers a registered SOP for a specific country, automatically enforcing
	 * its Autonomy Tier and country-specific SLA deadline.
	 */
	triggerSop(params: {
		sopCode: keyof typeof BUILTIN_SOP_PLAYBOOKS | string;
		countryCode: string;
		makerId?: string;
		context?: Record<string, unknown>;
		asOf?: Date;
	}): SopExecutionRecord {
		const playbook = BUILTIN_SOP_PLAYBOOKS[params.sopCode];
		if (!playbook) {
			throw new Error(`SOP_NOT_FOUND: Unknown SOP playbook "${params.sopCode}".`);
		}

		const policy = this.policyEngine.getPolicy(params.countryCode);
		const now = params.asOf ?? new Date();
		const nowIso = now.toISOString();

		// Dynamically bind country-mandated incident SLA (e.g., CERT-In 6h vs GDPR 72h)
		const slaMinutes =
			playbook.sopCode === "INCIDENT_BREACH_RESPONSE"
				? policy.breachReportingSlaMinutes
				: playbook.defaultSlaMinutes;
		const slaDeadlineAt = new Date(now.getTime() + slaMinutes * 60_000).toISOString();

		let status: SopExecutionStatus;
		const actionResult: Record<string, unknown> = {};

		if (playbook.autonomyTier === "TIER_2_HUMAN_REQUIRED") {
			status = "BLOCKED_TIER_2";
			actionResult.blockedReason =
				"Hard-blocked from autonomous execution; requires explicit human client/advisor confirmation.";
		} else if (playbook.autonomyTier === "TIER_1_MAKER_CHECKER") {
			status = "PENDING_APPROVAL";
			actionResult.requiresIndependentChecker = true;
		} else {
			// TIER_0_AUTONOMOUS
			status = "EXECUTED_AUTONOMOUSLY";
			if (playbook.sopCode === "COUNTRY_PROVIDER_DEGRADATION_KILLSWITCH") {
				const targetMode =
					(params.context?.targetMode as CountryOperationalMode) || "ADVISORY_ONLY";
				const updated = this.policyEngine.setOperationalMode(
					policy.countryCode,
					targetMode,
				);
				actionResult.newOperationalMode = updated.operationalMode;
			}
			actionResult.executedSteps = playbook.steps;
		}

		const evidencePayload: Record<string, unknown> = {
			sopCode: playbook.sopCode,
			countryCode: policy.countryCode,
			policyVersion: policy.version,
			autonomyTier: playbook.autonomyTier,
			slaMinutes,
			context: params.context ?? {},
			actionResult,
			triggeredAt: nowIso,
		};

		const record: SopExecutionRecord = {
			executionId: crypto.randomUUID(),
			sopCode: playbook.sopCode,
			countryCode: policy.countryCode,
			autonomyTier: playbook.autonomyTier,
			status,
			slaMinutes,
			slaDeadlineAt,
			makerId: params.makerId ?? "autonomous_system",
			evidencePayload,
			evidenceHash: hashEvidence(evidencePayload),
			engine_version: SOP_RUNNER_VERSION,
			calculation_timestamp: nowIso,
		};

		this.executions.set(record.executionId, record);
		return { ...record };
	}

	/**
	 * Approves a TIER_1_MAKER_CHECKER staged SOP execution with strict 4-eyes segregation.
	 * Rejects self-approval (`makerId === checkerId`).
	 */
	approveSopExecution(
		executionId: string,
		checkerId: string,
	): SopExecutionRecord {
		const record = this.executions.get(executionId);
		if (!record) {
			throw new Error(`SOP_EXECUTION_NOT_FOUND: Execution "${executionId}" does not exist.`);
		}
		if (record.status !== "PENDING_APPROVAL") {
			throw new Error(
				`SOP_INVALID_TRANSITION: Execution "${executionId}" is in state "${record.status}", expected "PENDING_APPROVAL".`,
			);
		}
		if (!checkerId?.trim()) {
			throw new Error("SOP_CHECKER_REQUIRED: checkerId is mandatory for 4-eyes approval.");
		}
		if (record.makerId && record.makerId === checkerId) {
			throw new Error(
				"SOP_SEGREGATION_OF_DUTIES_VIOLATION: Maker and checker cannot be the same principal.",
			);
		}

		const updated: SopExecutionRecord = {
			...record,
			status: "APPROVED",
			checkerId,
			calculation_timestamp: new Date().toISOString(),
		};
		this.executions.set(executionId, updated);
		return { ...updated };
	}
}

export const autonomousSopRunner = new AutonomousSopRunner();
