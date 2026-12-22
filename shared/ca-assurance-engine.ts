/**
 * Pure browser-safe Enterprise Assurance, FASP-AI v1.0 Governance & Compliance Engine.
 *
 * IMPORTANT: Do NOT import Node built-ins (`crypto`, `fs`, etc.) in this module
 * so both server services and Vite client bundles can share it safely.
 */

export const CA_ASSURANCE_ENGINE_VERSION = "CA_ASSURANCE_SOC2_DPDP_V1.0";

export const FASP_AI_MANDATORY_DISCLAIMER =
	"DECISION SUPPORT DISCLAIMER (FASP-AI v1.0 / ICAI & SEBI Aligned): This output is generated solely as a decision-support aid and does not constitute an autonomous statutory filing, binding legal opinion, tax ruling, or guarantee of assessment/regulatory outcome. Market, valuation, and litigation outcomes carry statutory and volatility risk. All drafts, computations, and citations MUST be independently verified, edited as appropriate, and signed off by a practicing Chartered Accountant (ACA/FCA) or authorized legal counsel prior to submission or client reliance.";

export interface FaspAiEnvelopeInput {
	recommendation: string;
	confidenceScore: number;
	factorsConsidered: string[];
	modelVersion: string;
	confidenceThreshold?: number;
	riskProfile?: string;
	investmentOrComplianceHorizon?: string;
	userSegment?: string;
}

export interface FaspAiGovernanceEnvelope {
	recommendation: string;
	confidence_score: number;
	confidence_threshold: number;
	factors_considered: string[];
	model_version: string;
	timestamp: string;
	engine_version: string;
	decisionSupportOnly: true;
	humanApprovalRequired: true;
	downgraded: boolean;
	requiresHumanAdvisorEscalation: boolean;
	mandatory_disclaimer: string;
	risk_profile?: string;
	compliance_horizon?: string;
	user_segment?: string;
}

/**
 * Builds a deterministic FASP-AI v1.0 governance envelope around any AI or
 * rules-assisted tax/legal recommendation.
 *
 * Purpose: Guarantees consistent explainability, disclaimer attachment, and
 *   automatic downgrade/escalation when confidence falls below threshold.
 * Inputs: Recommendation text, confidence score (0-1 or 0-100), factors, model version, optional threshold.
 * Outputs: Standardized `FaspAiGovernanceEnvelope`.
 * Edge cases: Normalizes percentage scores (> 1) to [0, 1] and clamps out-of-range values.
 */
export function buildFaspAiEnvelope(
	input: FaspAiEnvelopeInput,
): FaspAiGovernanceEnvelope {
	const rawScore = Number.isFinite(input.confidenceScore)
		? input.confidenceScore
		: 0;
	const normalizedScore = round2(
		clamp(rawScore > 1 ? rawScore / 100 : rawScore, 0, 1),
	);
	const rawThreshold = input.confidenceThreshold ?? 0.75;
	const threshold = round2(
		clamp(rawThreshold > 1 ? rawThreshold / 100 : rawThreshold, 0, 1),
	);
	const belowThreshold = normalizedScore < threshold;

	const recommendation = belowThreshold
		? `LOW-CONFIDENCE ESCALATION REQUIRED (Human CA / Tax Counsel Review Mandatory): ${input.recommendation}`
		: input.recommendation;

	return {
		recommendation,
		confidence_score: normalizedScore,
		confidence_threshold: threshold,
		factors_considered:
			input.factorsConsidered.length > 0
				? [...input.factorsConsidered]
				: ["statutory_rule_set_default"],
		model_version: input.modelVersion,
		timestamp: new Date().toISOString(),
		engine_version: CA_ASSURANCE_ENGINE_VERSION,
		decisionSupportOnly: true,
		humanApprovalRequired: true,
		downgraded: belowThreshold,
		requiresHumanAdvisorEscalation: belowThreshold,
		mandatory_disclaimer: FASP_AI_MANDATORY_DISCLAIMER,
		...(input.riskProfile ? { risk_profile: input.riskProfile } : {}),
		...(input.investmentOrComplianceHorizon
			? { compliance_horizon: input.investmentOrComplianceHorizon }
			: {}),
		...(input.userSegment ? { user_segment: input.userSegment } : {}),
	};
}

export interface PiiEncryptionPostureInput {
	totalIndividualClients: number;
	encryptedPanClients: number;
	dpdpConsentedClients: number;
	legacyPlaintextPanCount: number;
	mfaEnforced: boolean;
	ipAllowlistCount: number;
	sessionTimeoutMinutes: number;
	requirePanMaskingInExports: boolean;
	requireHumanApprovalForAiDrafts: boolean;
	dpdpDataRetentionYears: number;
	wormAuditCount: number;
	wormChainValid: boolean;
	unreviewedAiDraftCount: number;
	totalWorkpapers: number;
	wormLockedWorkpapers: number;
}

export interface AssuranceControlScore {
	controlId: string;
	name: string;
	frameworkRef: string;
	score: number;
	maxScore: number;
	status: "COMPLIANT" | "ATTENTION" | "CRITICAL";
	summary: string;
}

export interface PiiEncryptionPostureReport {
	overallScore: number;
	grade: "A+" | "A" | "B" | "C" | "D";
	frameworks: {
		soc2TypeII: number;
		iso27001: number;
		dpdpAct2023: number;
	};
	controls: AssuranceControlScore[];
	remediationActions: string[];
	inputsUsed: PiiEncryptionPostureInput;
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Deterministically audits PII encryption, access security, WORM audit trail,
 * DPDP consent/retention, and FASP-AI human-in-the-loop posture.
 *
 * Purpose: Produces SOC 2 Type II / ISO 27001 / DPDP Act 2023 readiness scores.
 * Inputs: Aggregated counts and partner security policy settings (no raw PII).
 * Outputs: Overall score (0-100), letter grade, framework scores, control breakdown, and remediations.
 * Edge cases: Zero clients/workpapers receive full proportional baseline credit without divide-by-zero.
 */
export function auditPiiAndEncryptionPosture(
	input: PiiEncryptionPostureInput,
): PiiEncryptionPostureReport {
	const remediations: string[] = [];

	// 1. PII Encryption at Rest (20 pts)
	let encryptionScore = 20;
	const unencryptedClients = Math.max(
		0,
		input.totalIndividualClients - input.encryptedPanClients,
	);
	if (input.legacyPlaintextPanCount > 0) {
		encryptionScore -= 8;
		remediations.push(
			`Rotate/encrypt ${input.legacyPlaintextPanCount} legacy plaintext PAN record(s) in partner KYC storage to AES-256-GCM.`,
		);
	}
	if (unencryptedClients > 0) {
		encryptionScore -= 6;
		remediations.push(
			`Encrypt PAN fields for ${unencryptedClients} individual client record(s) lacking ciphertext.`,
		);
	}
	if (!input.requirePanMaskingInExports) {
		encryptionScore -= 4;
		remediations.push(
			"Enable mandatory PAN masking in exports and downloadable compliance packs.",
		);
	}
	encryptionScore = clamp(encryptionScore, 0, 20);

	// 2. Access Control, MFA & Network Fencing (20 pts)
	let accessScore = 0;
	if (input.mfaEnforced) {
		accessScore += 10;
	} else {
		remediations.push(
			"Enforce mandatory MFA for all CA firm team seats.",
		);
	}
	if (input.sessionTimeoutMinutes <= 30) {
		accessScore += 5;
	} else {
		remediations.push(
			`Reduce session idle timeout from ${input.sessionTimeoutMinutes} min to 30 min or less.`,
		);
	}
	if (input.ipAllowlistCount > 0) {
		accessScore += 5;
	} else {
		remediations.push(
			"Configure at least one office/VPN CIDR in the IP allowlist for strict network fencing.",
		);
	}

	// 3. Tamper-Evident WORM Audit Trail (20 pts)
	let wormScore = 0;
	if (input.wormChainValid) {
		wormScore += 10;
	} else {
		remediations.push(
			"CRITICAL: WORM audit hash chain verification failed. Investigate potential record tampering immediately.",
		);
	}
	if (input.wormAuditCount > 0) {
		wormScore += 5;
	} else {
		remediations.push(
			"Generate initial WORM-chained audit events by reviewing policies or drafting statutory notices.",
		);
	}
	const workpaperRatio =
		input.totalWorkpapers === 0
			? 1
			: clamp(input.wormLockedWorkpapers / input.totalWorkpapers, 0, 1);
	const workpaperPts = Math.round(workpaperRatio * 5);
	wormScore += workpaperPts;
	if (input.totalWorkpapers > 0 && input.wormLockedWorkpapers < input.totalWorkpapers) {
		remediations.push(
			`Apply 8-year WORM lock to ${input.totalWorkpapers - input.wormLockedWorkpapers} unlocked working paper(s).`,
		);
	}

	// 4. DPDP Act 2023 Consent & Retention (20 pts)
	let dpdpScore = 0;
	if (input.dpdpDataRetentionYears >= 8) {
		dpdpScore += 10;
	} else {
		remediations.push(
			"Increase DPDP / statutory data retention policy to at least 8 years (IT Act § 149 alignment).",
		);
	}
	const consentRatio =
		input.totalIndividualClients === 0
			? 1
			: clamp(input.dpdpConsentedClients / input.totalIndividualClients, 0, 1);
	const consentPts = Math.round(consentRatio * 10);
	dpdpScore += consentPts;
	if (
		input.totalIndividualClients > 0 &&
		input.dpdpConsentedClients < input.totalIndividualClients
	) {
		remediations.push(
			`Obtain DPDP consent for ${input.totalIndividualClients - input.dpdpConsentedClients} pending/unconsented individual client(s).`,
		);
	}

	// 5. FASP-AI v1.0 Human-in-the-Loop Governance (20 pts)
	let faspScore = 0;
	if (input.requireHumanApprovalForAiDrafts) {
		faspScore += 12;
	} else {
		remediations.push(
			"Enable mandatory human CA review/approval for all AI-assisted notice and appeal drafts.",
		);
	}
	if (input.unreviewedAiDraftCount === 0) {
		faspScore += 8;
	} else if (input.unreviewedAiDraftCount <= 3) {
		faspScore += 4;
		remediations.push(
			`Complete practicing CA sign-off on ${input.unreviewedAiDraftCount} unreviewed AI-assisted draft(s).`,
		);
	} else {
		remediations.push(
			`Backlog alert: ${input.unreviewedAiDraftCount} AI-assisted drafts await human CA review and sign-off.`,
		);
	}

	const controls: AssuranceControlScore[] = [
		toControl(
			"PII_ENCRYPTION",
			"PII Encryption at Rest",
			"SOC 2 CC6.1 · ISO A.8.24 · DPDP § 8(5)",
			encryptionScore,
			20,
			`${input.encryptedPanClients}/${input.totalIndividualClients} clients encrypted; ${input.legacyPlaintextPanCount} legacy plaintext PAN(s).`,
		),
		toControl(
			"ACCESS_MFA_IP",
			"Access Control, MFA & IP Fencing",
			"SOC 2 CC6.2 · ISO A.8.5",
			accessScore,
			20,
			`MFA ${input.mfaEnforced ? "ON" : "OFF"}; timeout ${input.sessionTimeoutMinutes}m; ${input.ipAllowlistCount} IP CIDR rule(s).`,
		),
		toControl(
			"WORM_AUDIT",
			"Tamper-Evident WORM Audit Trail",
			"SOC 2 CC7.2 · ISO A.8.15 · SQC 1",
			wormScore,
			20,
			`Chain ${input.wormChainValid ? "VERIFIED" : "BROKEN"}; ${input.wormAuditCount} event(s); ${input.wormLockedWorkpapers}/${input.totalWorkpapers} papers locked.`,
		),
		toControl(
			"DPDP_CONSENT_RETENTION",
			"DPDP Act 2023 Consent & Retention",
			"DPDP §§ 6–8 · IT Act § 149",
			dpdpScore,
			20,
			`Retention ${input.dpdpDataRetentionYears} yrs; ${input.dpdpConsentedClients}/${input.totalIndividualClients} clients consented/active.`,
		),
		toControl(
			"FASP_AI_HITL",
			"FASP-AI v1.0 Human-in-the-Loop",
			"ICAI Code · SEBI Advisory DSS",
			faspScore,
			20,
			`Human gate ${input.requireHumanApprovalForAiDrafts ? "ON" : "OFF"}; ${input.unreviewedAiDraftCount} unreviewed AI draft(s).`,
		),
	];

	const overallScore = controls.reduce((acc, c) => acc + c.score, 0);
	const grade: PiiEncryptionPostureReport["grade"] =
		overallScore >= 95
			? "A+"
			: overallScore >= 85
				? "A"
				: overallScore >= 70
					? "B"
					: overallScore >= 55
						? "C"
						: "D";

	const soc2TypeII = Math.round(
		((encryptionScore + accessScore + wormScore + faspScore) / 80) * 100,
	);
	const iso27001 = Math.round(
		((encryptionScore + accessScore + wormScore + dpdpScore) / 80) * 100,
	);
	const dpdpAct2023 = Math.round(
		((encryptionScore + dpdpScore + wormScore) / 60) * 100,
	);

	return {
		overallScore,
		grade,
		frameworks: { soc2TypeII, iso27001, dpdpAct2023 },
		controls,
		remediationActions: remediations,
		inputsUsed: { ...input },
		engine_version: CA_ASSURANCE_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}

export interface HashChainLinkInput {
	id: string;
	prevEventHash: string;
	eventHash: string;
	expectedHash: string;
}

export interface HashChainVerificationResult {
	valid: boolean;
	checkedCount: number;
	brokenAtIndex: number | null;
	brokenEventId: string | null;
	reason: string | null;
}

/**
 * Verifies continuity and tamper-evidence of a SHA-256 hash-chained audit trail.
 *
 * Purpose: Detects modified fields, reordered entries, or deleted links.
 * Inputs: Links ordered oldest to newest with precomputed `expectedHash`.
 * Outputs: Integrity status, checked count, and first broken link index if invalid.
 * Edge cases: Empty chain is valid with `checkedCount: 0`.
 */
export function verifyHashChainIntegrity(
	links: HashChainLinkInput[],
): HashChainVerificationResult {
	if (links.length === 0) {
		return {
			valid: true,
			checkedCount: 0,
			brokenAtIndex: null,
			brokenEventId: null,
			reason: null,
		};
	}

	for (let i = 0; i < links.length; i++) {
		const link = links[i];
		const expectedPrev = i === 0 ? "GENESIS" : links[i - 1].eventHash;
		if (link.prevEventHash !== expectedPrev) {
			return {
				valid: false,
				checkedCount: i + 1,
				brokenAtIndex: i,
				brokenEventId: link.id,
				reason: `Broken prevEventHash link at index ${i} (expected ${expectedPrev.slice(0, 12)}, got ${link.prevEventHash.slice(0, 12)})`,
			};
		}
		if (link.eventHash !== link.expectedHash) {
			return {
				valid: false,
				checkedCount: i + 1,
				brokenAtIndex: i,
				brokenEventId: link.id,
				reason: `Content hash mismatch at index ${i} (stored hash does not match recomputed payload hash)`,
			};
		}
	}

	return {
		valid: true,
		checkedCount: links.length,
		brokenAtIndex: null,
		brokenEventId: null,
		reason: null,
	};
}

function toControl(
	controlId: string,
	name: string,
	frameworkRef: string,
	score: number,
	maxScore: number,
	summary: string,
): AssuranceControlScore {
	const ratio = score / maxScore;
	const status: AssuranceControlScore["status"] =
		ratio >= 0.9 ? "COMPLIANT" : ratio >= 0.65 ? "ATTENTION" : "CRITICAL";
	return { controlId, name, frameworkRef, score, maxScore, status, summary };
}

function clamp(val: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, val));
}

function round2(val: number): number {
	return Math.round(val * 100) / 100;
}
