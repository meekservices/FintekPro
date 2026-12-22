import { describe, expect, it } from "vitest";
import {
	buildFaspAiEnvelope,
	auditPiiAndEncryptionPosture,
	verifyHashChainIntegrity,
	FASP_AI_MANDATORY_DISCLAIMER,
	CA_ASSURANCE_ENGINE_VERSION,
} from "@shared/ca-assurance-engine";
import {
	caNoticeResolutionService,
	type NoticeInputData,
} from "../services/ca-notice-resolution-service";
import {
	computeWormEventHash,
	maskPanForAudit,
} from "../services/ca-assurance-service";

describe("Wave 5 — Enterprise Assurance, FASP-AI v1.0 & WORM Hash Chain", () => {
	it("buildFaspAiEnvelope preserves high-confidence drafts with mandatory disclaimer", () => {
		const env = buildFaspAiEnvelope({
			recommendation: "File Section 143(1)(a) response contesting LTCG adjustment.",
			confidenceScore: 0.86,
			factorsConsidered: ["din_valid:true", "section_112a_grandfathering"],
			modelVersion: "NOTICE_RESOLVER_V1.0",
		});

		expect(env.decisionSupportOnly).toBe(true);
		expect(env.humanApprovalRequired).toBe(true);
		expect(env.downgraded).toBe(false);
		expect(env.requiresHumanAdvisorEscalation).toBe(false);
		expect(env.confidence_score).toBe(0.86);
		expect(env.mandatory_disclaimer).toBe(FASP_AI_MANDATORY_DISCLAIMER);
		expect(env.engine_version).toBe(CA_ASSURANCE_ENGINE_VERSION);
		expect(env.recommendation).not.toContain("LOW-CONFIDENCE ESCALATION REQUIRED");
	});

	it("buildFaspAiEnvelope downgrades and escalates when confidence < threshold", () => {
		const env = buildFaspAiEnvelope({
			recommendation: "Prepare notice reply for uncategorized claim.",
			confidenceScore: 0.6,
			factorsConsidered: ["din_valid:false"],
			modelVersion: "NOTICE_RESOLVER_V1.0",
		});

		expect(env.downgraded).toBe(true);
		expect(env.requiresHumanAdvisorEscalation).toBe(true);
		expect(env.confidence_score).toBe(0.6);
		expect(env.recommendation).toContain("LOW-CONFIDENCE ESCALATION REQUIRED");
	});

	it("auditPiiAndEncryptionPosture grades fully compliant firm A+ and penalizes gaps", () => {
		const strong = auditPiiAndEncryptionPosture({
			totalIndividualClients: 10,
			encryptedPanClients: 10,
			dpdpConsentedClients: 10,
			legacyPlaintextPanCount: 0,
			mfaEnforced: true,
			ipAllowlistCount: 2,
			sessionTimeoutMinutes: 30,
			requirePanMaskingInExports: true,
			requireHumanApprovalForAiDrafts: true,
			dpdpDataRetentionYears: 8,
			wormAuditCount: 12,
			wormChainValid: true,
			unreviewedAiDraftCount: 0,
			totalWorkpapers: 5,
			wormLockedWorkpapers: 5,
		});
		expect(strong.overallScore).toBe(100);
		expect(strong.grade).toBe("A+");
		expect(strong.remediationActions).toHaveLength(0);
		expect(strong.frameworks.soc2TypeII).toBe(100);
		expect(strong.frameworks.iso27001).toBe(100);
		expect(strong.frameworks.dpdpAct2023).toBe(100);

		const weak = auditPiiAndEncryptionPosture({
			totalIndividualClients: 10,
			encryptedPanClients: 6,
			dpdpConsentedClients: 4,
			legacyPlaintextPanCount: 2,
			mfaEnforced: false,
			ipAllowlistCount: 0,
			sessionTimeoutMinutes: 120,
			requirePanMaskingInExports: false,
			requireHumanApprovalForAiDrafts: false,
			dpdpDataRetentionYears: 5,
			wormAuditCount: 0,
			wormChainValid: false,
			unreviewedAiDraftCount: 6,
			totalWorkpapers: 5,
			wormLockedWorkpapers: 1,
		});
		expect(weak.overallScore).toBeLessThan(30);
		expect(weak.grade).toBe("D");
		expect(weak.remediationActions.length).toBeGreaterThanOrEqual(6);
		expect(weak.remediationActions.some((r) => r.includes("legacy plaintext PAN"))).toBe(true);
		expect(weak.remediationActions.some((r) => r.includes("hash chain verification failed"))).toBe(true);
	});

	it("verifyHashChainIntegrity validates intact chains and detects tampering", () => {
		const p1 = {
			caPartnerId: "partner-1",
			eventType: "SECURITY_POLICY_UPDATED",
			entityType: "SECURITY_POLICY",
			entityId: "pol-1",
			inputContext: { mfaEnforcedForTeam: true },
			outputSummary: "Policy initialized",
			confidenceScore: null,
			modelVersion: CA_ASSURANCE_ENGINE_VERSION,
		};
		const h1 = computeWormEventHash("GENESIS", p1);

		const p2 = {
			caPartnerId: "partner-1",
			eventType: "NOTICE_REBUTTAL_DRAFTED",
			entityType: "IT_NOTICE",
			entityId: "DIN-1",
			inputContext: { maskedPan: maskPanForAudit("ABCDE1234F") },
			outputSummary: "Drafted 143(1)(a) rebuttal",
			confidenceScore: "0.86",
			modelVersion: "NOTICE_RESOLVER_V1.0",
		};
		const h2 = computeWormEventHash(h1, p2);

		const p3 = {
			caPartnerId: "partner-1",
			eventType: "CIT_APPEAL_DRAFTED",
			entityType: "FORM_35_APPEAL",
			entityId: "DIN-1",
			inputContext: { demandAmount: 50000 },
			outputSummary: "Drafted Form 35 appeal",
			confidenceScore: "0.82",
			modelVersion: "NOTICE_RESOLVER_V1.0",
		};
		const h3 = computeWormEventHash(h2, p3);

		const validChain = verifyHashChainIntegrity([
			{ id: "e1", prevEventHash: "GENESIS", eventHash: h1, expectedHash: h1 },
			{ id: "e2", prevEventHash: h1, eventHash: h2, expectedHash: h2 },
			{ id: "e3", prevEventHash: h2, eventHash: h3, expectedHash: h3 },
		]);
		expect(validChain).toEqual({
			valid: true,
			checkedCount: 3,
			brokenAtIndex: null,
			brokenEventId: null,
			reason: null,
		});

		const tamperedContent = verifyHashChainIntegrity([
			{ id: "e1", prevEventHash: "GENESIS", eventHash: h1, expectedHash: h1 },
			{ id: "e2", prevEventHash: h1, eventHash: h2, expectedHash: "deadbeef".repeat(8) },
			{ id: "e3", prevEventHash: h2, eventHash: h3, expectedHash: h3 },
		]);
		expect(tamperedContent.valid).toBe(false);
		expect(tamperedContent.brokenAtIndex).toBe(1);
		expect(tamperedContent.brokenEventId).toBe("e2");

		const brokenLink = verifyHashChainIntegrity([
			{ id: "e1", prevEventHash: "GENESIS", eventHash: h1, expectedHash: h1 },
			{ id: "e2", prevEventHash: "0000".repeat(16), eventHash: h2, expectedHash: h2 },
			{ id: "e3", prevEventHash: h2, eventHash: h3, expectedHash: h3 },
		]);
		expect(brokenLink.valid).toBe(false);
		expect(brokenLink.brokenAtIndex).toBe(1);
	});

	it("notice resolution drafts attach FASP-AI v1.0 governance and escalate invalid DINs", () => {
		const validNotice: NoticeInputData = {
			din: "ITBA/AST/S/143(1)/2025-26/1068947291(1)",
			noticeSection: "143(1)(a)",
			assessmentYear: "2025-26",
			noticeDate: "2026-01-10",
			responseDueDate: "2026-02-09",
			demandAmount: 45000,
			proposedAdditionAmount: 180000,
			issueCategory: "CAPITAL_GAINS_MISMATCH",
		};
		const rebuttal = caNoticeResolutionService.generateRebuttal(
			validNotice,
			"Ananya Sharma",
			"ABCDE1234F",
			"Mohanty & Associates",
			"CA Sangram Mohanty",
			"123456",
		);
		expect(rebuttal.faspAiGovernance.decisionSupportOnly).toBe(true);
		expect(rebuttal.faspAiGovernance.humanApprovalRequired).toBe(true);
		expect(rebuttal.faspAiGovernance.confidence_score).toBe(0.86);
		expect(rebuttal.faspAiGovernance.requiresHumanAdvisorEscalation).toBe(false);
		expect(rebuttal.faspAiGovernance.mandatory_disclaimer).toBe(FASP_AI_MANDATORY_DISCLAIMER);

		const invalidNotice: NoticeInputData = {
			...validNotice,
			din: "BAD",
		};
		const lowConfRebuttal = caNoticeResolutionService.generateRebuttal(
			invalidNotice,
			"Ananya Sharma",
			"ABCDE1234F",
			"Mohanty & Associates",
			"CA Sangram Mohanty",
		);
		expect(lowConfRebuttal.faspAiGovernance.downgraded).toBe(true);
		expect(lowConfRebuttal.faspAiGovernance.requiresHumanAdvisorEscalation).toBe(true);

		const appeal = caNoticeResolutionService.draftCitAppeal(invalidNotice, "Ananya Sharma");
		expect(appeal.faspAiGovernance.decisionSupportOnly).toBe(true);
		expect(appeal.faspAiGovernance.requiresHumanAdvisorEscalation).toBe(true);

		const multiRegime = caNoticeResolutionService.generateMultiRegimeNoticeDraft({
			regime: "GST",
			noticeSection: "ASMT-10",
			dinOrReferenceNo: "ZD270126001234A",
			entityName: "Acme Pvt Ltd",
			identifier: "27AABCU9603R1ZM",
			taxPeriod: "FY 2024-25",
			issueDate: "2026-01-05",
			responseDueDate: "2026-02-04",
			demandAmount: 120000,
		});
		expect(multiRegime.faspAiGovernance.decisionSupportOnly).toBe(true);
		expect(multiRegime.faspAiGovernance.humanApprovalRequired).toBe(true);
		expect(multiRegime.faspAiGovernance.confidence_score).toBe(0.84);
	});

	it("maskPanForAudit never exposes middle PAN characters", () => {
		expect(maskPanForAudit("ABCDE1234F")).toBe("ABXXXXX34F");
		expect(maskPanForAudit("AB1")).toBe("****");
		expect(maskPanForAudit(null)).toBeNull();
	});
});
