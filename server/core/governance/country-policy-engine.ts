/**
 * Country-Wise Executable Policy-as-Code Engine
 *
 * Purpose:
 *   Evaluates runtime decisions (onboarding, trade execution, FX spreads,
 *   capital controls, data residency / LLM egress, breach-reporting SLAs,
 *   and country-scoped kill-switches) against versioned, cryptographically
 *   hashed country policy bundles — eliminating hardcoded country branches.
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0.
 */

import crypto from "crypto";
import {
	getJurisdictionProfile,
	type JurisdictionCode,
} from "../international/jurisdiction-registry";

export const POLICY_ENGINE_VERSION = "country-policy-v1.0.0";

export type CountryOperationalMode =
	| "ACTIVE"
	| "ADVISORY_ONLY"
	| "READ_ONLY"
	| "HALTED";

export type GovernedAction =
	| "PORTFOLIO_READ"
	| "AI_ADVISORY"
	| "CLIENT_ONBOARDING"
	| "FX_CONVERSION"
	| "TRADE_EXECUTION"
	| "LLM_EGRESS";

export interface CountryPolicyBundle {
	countryCode: JurisdictionCode;
	version: string;
	operationalMode: CountryOperationalMode;
	breachReportingSlaMinutes: number; // CERT-In 360m (6h), GDPR/UK/SG 4320m (72h)
	allowedStorageRegions: string[];
	allowedLlmRegions: string[];
	capitalControlLimitUsd: number | null; // e.g., 250_000 for India RBI LRS
	maxFxMarkupBps: number;
	kycRevalidationDays: number;
	minAiConfidenceThreshold: number;
	requireHumanApprovalForTrade: true; // Non-negotiable global FASP-AI invariant
}

export interface PolicyEvaluationContext {
	llmRegion?: string;
	remittanceAmountUsd?: number;
	fxMarkupBps?: number;
	aiConfidence?: number;
	humanApproved?: boolean;
}

export interface PolicyDecision {
	allowed: boolean;
	countryCode: JurisdictionCode;
	operationalMode: CountryOperationalMode;
	action: GovernedAction;
	reasonCode: string;
	message: string;
	policyVersion: string;
	policyHash: string;
	engine_version: string;
	calculation_timestamp: string;
}

const DEFAULT_COUNTRY_POLICIES: Record<JurisdictionCode, CountryPolicyBundle> = {
	IN: {
		countryCode: "IN",
		version: "2026.12.1",
		operationalMode: "ACTIVE",
		breachReportingSlaMinutes: 360, // India CERT-In mandatory 6-hour cyber incident reporting
		allowedStorageRegions: ["asia-south1", "asia-south2"],
		allowedLlmRegions: ["asia-south1", "asia-south2", "us-central1"],
		capitalControlLimitUsd: 250_000, // RBI LRS annual cap
		maxFxMarkupBps: 150,
		kycRevalidationDays: 730,
		minAiConfidenceThreshold: 0.65,
		requireHumanApprovalForTrade: true,
	},
	"IN-IFSC": {
		countryCode: "IN-IFSC",
		version: "2026.12.1",
		operationalMode: "ACTIVE",
		breachReportingSlaMinutes: 360,
		allowedStorageRegions: ["asia-south1", "asia-south2"],
		allowedLlmRegions: ["asia-south1", "asia-south2", "us-central1"],
		capitalControlLimitUsd: 250_000,
		maxFxMarkupBps: 100,
		kycRevalidationDays: 365,
		minAiConfidenceThreshold: 0.7,
		requireHumanApprovalForTrade: true,
	},
	US: {
		countryCode: "US",
		version: "2026.12.1",
		operationalMode: "ACTIVE",
		breachReportingSlaMinutes: 5760, // SEC 4 business days (96h) materiality window
		allowedStorageRegions: ["us-east1", "us-central1", "us-west1"],
		allowedLlmRegions: ["us-central1", "us-east4"],
		capitalControlLimitUsd: null,
		maxFxMarkupBps: 100,
		kycRevalidationDays: 1095,
		minAiConfidenceThreshold: 0.7,
		requireHumanApprovalForTrade: true,
	},
	GB: {
		countryCode: "GB",
		version: "2026.12.1",
		operationalMode: "ACTIVE",
		breachReportingSlaMinutes: 4320, // UK GDPR / ICO 72-hour SLA
		allowedStorageRegions: ["europe-west2"],
		allowedLlmRegions: ["europe-west2", "europe-west4"],
		capitalControlLimitUsd: null,
		maxFxMarkupBps: 100,
		kycRevalidationDays: 730,
		minAiConfidenceThreshold: 0.7,
		requireHumanApprovalForTrade: true,
	},
	EU: {
		countryCode: "EU",
		version: "2026.12.1",
		operationalMode: "ACTIVE",
		breachReportingSlaMinutes: 4320, // EU GDPR 72-hour SLA
		allowedStorageRegions: ["europe-west4", "europe-west3"],
		allowedLlmRegions: ["europe-west4", "europe-west3"], // Strict EU data residency for LLM egress
		capitalControlLimitUsd: null,
		maxFxMarkupBps: 100,
		kycRevalidationDays: 730,
		minAiConfidenceThreshold: 0.7,
		requireHumanApprovalForTrade: true,
	},
	SG: {
		countryCode: "SG",
		version: "2026.12.1",
		operationalMode: "ACTIVE",
		breachReportingSlaMinutes: 4320, // Singapore PDPC 72-hour SLA
		allowedStorageRegions: ["asia-southeast1"],
		allowedLlmRegions: ["asia-southeast1", "asia-south1"],
		capitalControlLimitUsd: null,
		maxFxMarkupBps: 100,
		kycRevalidationDays: 730,
		minAiConfidenceThreshold: 0.7,
		requireHumanApprovalForTrade: true,
	},
	AE: {
		countryCode: "AE",
		version: "2026.12.1",
		operationalMode: "ACTIVE",
		breachReportingSlaMinutes: 4320, // DFSA / UAE PDPL 72-hour SLA
		allowedStorageRegions: ["me-central1", "me-central2"],
		allowedLlmRegions: ["me-central1", "europe-west4"],
		capitalControlLimitUsd: null,
		maxFxMarkupBps: 120,
		kycRevalidationDays: 365,
		minAiConfidenceThreshold: 0.7,
		requireHumanApprovalForTrade: true,
	},
};

/**
 * Computes a deterministic SHA-256 hash of a policy bundle for tamper & drift detection.
 */
export function computePolicyHash(bundle: CountryPolicyBundle): string {
	const canonical = JSON.stringify(bundle, Object.keys(bundle).sort());
	return crypto.createHash("sha256").update(canonical).digest("hex");
}

export class CountryPolicyEngine {
	private readonly bundles = new Map<JurisdictionCode, CountryPolicyBundle>();

	constructor() {
		for (const [code, bundle] of Object.entries(DEFAULT_COUNTRY_POLICIES)) {
			this.bundles.set(code as JurisdictionCode, { ...bundle });
		}
	}

	/** Retrieves the active executable policy bundle for a country. */
	getPolicy(countryCode: string): CountryPolicyBundle {
		const profile = getJurisdictionProfile(countryCode, true);
		const bundle = this.bundles.get(profile.code);
		if (!bundle) {
			throw new Error(`POLICY_NOT_FOUND: No policy bundle loaded for ${profile.code}`);
		}
		return { ...bundle };
	}

	/**
	 * Autonomously transitions a single country's operational kill-switch mode
	 * (e.g., degrading to ADVISORY_ONLY when a country's KYC/broker feed fails)
	 * without affecting any other country.
	 */
	setOperationalMode(
		countryCode: string,
		mode: CountryOperationalMode,
	): CountryPolicyBundle {
		const current = this.getPolicy(countryCode);
		const updated: CountryPolicyBundle = { ...current, operationalMode: mode };
		this.bundles.set(current.countryCode, updated);
		return { ...updated };
	}

	/**
	 * Deterministically evaluates whether a governed action is permitted under
	 * the country's active Policy-as-Code bundle and operational mode.
	 */
	evaluateAction(
		countryCode: string,
		action: GovernedAction,
		context: PolicyEvaluationContext = {},
	): PolicyDecision {
		const bundle = this.getPolicy(countryCode);
		const policyHash = computePolicyHash(bundle);
		const nowIso = new Date().toISOString();

		const makeDecision = (
			allowed: boolean,
			reasonCode: string,
			message: string,
		): PolicyDecision => ({
			allowed,
			countryCode: bundle.countryCode,
			operationalMode: bundle.operationalMode,
			action,
			reasonCode,
			message,
			policyVersion: bundle.version,
			policyHash,
			engine_version: POLICY_ENGINE_VERSION,
			calculation_timestamp: nowIso,
		});

		// 1. Country-scoped Kill-Switch / Operational Mode Gating
		if (bundle.operationalMode === "HALTED") {
			return makeDecision(
				false,
				"COUNTRY_HALTED",
				`All operations for ${bundle.countryCode} are halted by country kill-switch.`,
			);
		}
		if (bundle.operationalMode === "READ_ONLY" && action !== "PORTFOLIO_READ") {
			return makeDecision(
				false,
				"COUNTRY_READ_ONLY",
				`${bundle.countryCode} is in READ_ONLY mode; only PORTFOLIO_READ is allowed.`,
			);
		}
		if (
			bundle.operationalMode === "ADVISORY_ONLY" &&
			(action === "CLIENT_ONBOARDING" ||
				action === "FX_CONVERSION" ||
				action === "TRADE_EXECUTION")
		) {
			return makeDecision(
				false,
				"COUNTRY_ADVISORY_ONLY",
				`${bundle.countryCode} is in ADVISORY_ONLY mode; ${action} is suspended.`,
			);
		}

		// 2. Non-negotiable FASP-AI Trade Execution Human-in-the-Loop Gate
		if (action === "TRADE_EXECUTION" && !context.humanApproved) {
			return makeDecision(
				false,
				"HUMAN_APPROVAL_REQUIRED",
				"Autonomous real-money trade execution is prohibited under FASP-AI v1.0; explicit client or RIA confirmation required.",
			);
		}

		// 3. Data Residency / LLM Egress Firewall
		if (action === "LLM_EGRESS" && context.llmRegion) {
			if (!bundle.allowedLlmRegions.includes(context.llmRegion)) {
				return makeDecision(
					false,
					"LLM_RESIDENCY_VIOLATION",
					`LLM region "${context.llmRegion}" is not permitted for ${bundle.countryCode} (allowed: ${bundle.allowedLlmRegions.join(", ")}).`,
				);
			}
		}

		// 4. Capital Controls (e.g., India RBI LRS $250,000 cap)
		if (
			action === "FX_CONVERSION" &&
			bundle.capitalControlLimitUsd !== null &&
			context.remittanceAmountUsd !== undefined &&
			context.remittanceAmountUsd > bundle.capitalControlLimitUsd
		) {
			return makeDecision(
				false,
				"CAPITAL_CONTROL_LIMIT_EXCEEDED",
				`Remittance of $${context.remittanceAmountUsd} exceeds ${bundle.countryCode} statutory limit of $${bundle.capitalControlLimitUsd}.`,
			);
		}

		// 5. Regulatory FX Markup Cap
		if (
			action === "FX_CONVERSION" &&
			context.fxMarkupBps !== undefined &&
			context.fxMarkupBps > bundle.maxFxMarkupBps
		) {
			return makeDecision(
				false,
				"FX_MARKUP_CAP_EXCEEDED",
				`FX markup ${context.fxMarkupBps} bps exceeds ${bundle.countryCode} policy cap of ${bundle.maxFxMarkupBps} bps.`,
			);
		}

		// 6. AI Advisory Confidence Threshold
		if (
			action === "AI_ADVISORY" &&
			context.aiConfidence !== undefined &&
			context.aiConfidence < bundle.minAiConfidenceThreshold
		) {
			return makeDecision(
				false,
				"AI_CONFIDENCE_BELOW_THRESHOLD",
				`AI confidence ${context.aiConfidence} is below ${bundle.countryCode} threshold (${bundle.minAiConfidenceThreshold}); escalate to human advisor.`,
			);
		}

		return makeDecision(
			true,
			"POLICY_ALLOWED",
			`Action ${action} permitted under ${bundle.countryCode} policy v${bundle.version}.`,
		);
	}
}

export const countryPolicyEngine = new CountryPolicyEngine();
