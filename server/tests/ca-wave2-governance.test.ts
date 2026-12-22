/**
 * @file ca-wave2-governance.test.ts
 * @description Wave 2 tests for CA Firm Governance, RBAC, Maker-Checker/EQCR,
 * UDIN SLA Register, ISQM 1 Risk Scoring, 8-Yr WORM Retention, WIP Billing & Peer Review Pack.
 */

import { describe, it, expect } from "vitest";
import {
	FIRM_SEAT_CAPABILITIES,
	validateSignoffTransition,
	evaluateUdinSla,
	scoreClientAcceptanceRisk,
	computeWormRetentionDate,
	computeEngagementWipSummary,
	computePeerReviewReadiness,
} from "@shared/ca-governance-engine";

describe("CA Wave 2 — Multi-Seat Firm RBAC & Segregation of Duties", () => {
	it("restricts Article Clerk from approving/signing while enabling Partners and External EQCR", () => {
		expect(FIRM_SEAT_CAPABILITIES.ARTICLE_CLERK.canPrepare).toBe(true);
		expect(FIRM_SEAT_CAPABILITIES.ARTICLE_CLERK.canReview).toBe(false);
		expect(FIRM_SEAT_CAPABILITIES.ARTICLE_CLERK.canPartnerApprove).toBe(false);
		expect(FIRM_SEAT_CAPABILITIES.ARTICLE_CLERK.canIssueUdin).toBe(false);

		expect(FIRM_SEAT_CAPABILITIES.MANAGING_PARTNER.canPartnerApprove).toBe(true);
		expect(FIRM_SEAT_CAPABILITIES.MANAGING_PARTNER.canIssueUdin).toBe(true);
		expect(FIRM_SEAT_CAPABILITIES.MANAGING_PARTNER.canManageSeats).toBe(true);

		expect(FIRM_SEAT_CAPABILITIES.EXTERNAL_REVIEWER.canPrepare).toBe(false);
		expect(FIRM_SEAT_CAPABILITIES.EXTERNAL_REVIEWER.canPerformEqcr).toBe(true);
	});

	it("blocks Preparer from self-reviewing without solo override", () => {
		const res = validateSignoffTransition({
			currentStatus: "PREPARED",
			targetAction: "REVIEW",
			actorId: "member-1",
			actorRole: "MANAGER",
			preparerMemberId: "member-1",
			eqcrRequired: false,
		});
		expect(res.allowed).toBe(false);
		expect(res.error).toContain("Segregation of duties");
	});

	it("enforces mandatory EQCR gate before Engagement Partner approval", () => {
		const blocked = validateSignoffTransition({
			currentStatus: "REVIEWED",
			targetAction: "PARTNER_APPROVE",
			actorId: "partner-1",
			actorRole: "ENGAGEMENT_PARTNER",
			preparerMemberId: "staff-1",
			reviewerMemberId: "mgr-1",
			eqcrRequired: true,
			eqcrCompletedAt: null,
		});
		expect(blocked.allowed).toBe(false);
		expect(blocked.requiresEqcrGate).toBe(true);
		expect(blocked.error).toContain("EQCR sign-off is mandatory");

		const eqcrDone = validateSignoffTransition({
			currentStatus: "EQCR_PENDING",
			targetAction: "COMPLETE_EQCR",
			actorId: "eqcr-1",
			actorRole: "EXTERNAL_REVIEWER",
			preparerMemberId: "staff-1",
			reviewerMemberId: "mgr-1",
			eqcrRequired: true,
		});
		expect(eqcrDone.allowed).toBe(true);
		expect(eqcrDone.nextStatus).toBe("REVIEWED");

		const approved = validateSignoffTransition({
			currentStatus: "REVIEWED",
			targetAction: "PARTNER_APPROVE",
			actorId: "partner-1",
			actorRole: "ENGAGEMENT_PARTNER",
			preparerMemberId: "staff-1",
			reviewerMemberId: "mgr-1",
			eqcrRequired: true,
			eqcrCompletedAt: new Date().toISOString(),
		});
		expect(approved.allowed).toBe(true);
		expect(approved.nextStatus).toBe("PARTNER_APPROVED");
	});
});

describe("CA Wave 2 — ICAI UDIN Register 15-Day & 60-Day SLAs", () => {
	it("validates 18-char UDIN, detects late generation (>15d), and computes 60-day revocation deadline", () => {
		const late = evaluateUdinSla({
			udin: "26123456ABCDE12345",
			expectedMembership: "123456",
			documentDate: "2026-09-01",
			udinGeneratedDate: "2026-09-20", // 19 days lag -> late
			referenceDate: new Date("2026-10-10T00:00:00Z"),
		});
		expect(late.isValid).toBe(true);
		expect(late.generationLagDays).toBe(19);
		expect(late.lateGenerationFlag).toBe(true);
		expect(late.revocationDeadlineDate).toBe("2026-11-19");
		expect(late.canRevoke).toBe(true);

		const expired = evaluateUdinSla({
			udin: "26123456ABCDE12345",
			documentDate: "2026-01-01",
			udinGeneratedDate: "2026-01-05",
			referenceDate: new Date("2026-04-01T00:00:00Z"),
		});
		expect(expired.lateGenerationFlag).toBe(false);
		expect(expired.canRevoke).toBe(false);
	});
});

describe("CA Wave 2 — ISQM 1 Risk Scoring, WORM Retention & WIP Billing", () => {
	it("triggers HIGH/PROHIBITED rating and mandatory EQCR for listed + cross-border + >15% fee dependence", () => {
		const res = scoreClientAcceptanceRisk({
			isListedEntity: true,
			hasCrossBorderFema: true,
			hasPriorTaxLitigation: false,
			isHighRiskSector: false,
			feeDependencePercent: 22,
			kycAndPanVerified: true,
		});
		expect(res.riskScore).toBe(70);
		expect(res.riskRating).toBe("HIGH");
		expect(res.eqcrTriggered).toBe(true);
		expect(res.mandatorySafeguards.length).toBeGreaterThanOrEqual(3);

		const prohibited = scoreClientAcceptanceRisk({
			isListedEntity: true,
			hasCrossBorderFema: true,
			hasPriorTaxLitigation: true,
			isHighRiskSector: false,
			feeDependencePercent: 18,
			kycAndPanVerified: false,
		});
		expect(prohibited.riskScore).toBe(100);
		expect(prohibited.riskRating).toBe("PROHIBITED");
	});

	it("computes mandatory 8-year WORM retention end date for Companies Act § 128 / SQC 1", () => {
		expect(computeWormRetentionDate("2026-27")).toBe("2035-03-31");
		expect(computeWormRetentionDate("2025-26")).toBe("2034-03-31");
	});

	it("computes WIP, realization %, and SAC 998221 18% GST breakup", () => {
		const intra = computeEngagementWipSummary(
			[
				{ durationMinutes: 120, billable: true, billableAmountInr: 10000, billedStatus: "WIP" },
				{ durationMinutes: 60, billable: true, billableAmountInr: 5000, billedStatus: "BILLED" },
				{ durationMinutes: 30, billable: false, billableAmountInr: 0, billedStatus: "WRITTEN_OFF" },
			],
			{ supplierStateCode: "27", clientStateCode: "27" },
		);
		expect(intra.totalHours).toBe(3.5);
		expect(intra.billableHours).toBe(3);
		expect(intra.wipAmountInr).toBe(10000);
		expect(intra.billedAmountInr).toBe(5000);
		expect(intra.wipCgstInr).toBe(900);
		expect(intra.wipSgstInr).toBe(900);
		expect(intra.wipIgstInr).toBe(0);
		expect(intra.wipTotalWithGstInr).toBe(11800);

		const inter = computeEngagementWipSummary(
			[{ durationMinutes: 60, billable: true, billableAmountInr: 10000, billedStatus: "WIP" }],
			{ supplierStateCode: "27", clientStateCode: "29" },
		);
		expect(inter.isInterstate).toBe(true);
		expect(inter.wipIgstInr).toBe(1800);
		expect(inter.wipCgstInr).toBe(0);
	});

	it("scores ICAI Peer Review readiness across 5 pillars and penalizes late UDINs / missing locks", () => {
		const ready = computePeerReviewReadiness({
			totalEngagements: 4,
			executedEngagementLetters: 4,
			confirmedIndependenceDecls: 4,
			partnerApprovedSignoffs: 4,
			validUdins: 4,
			lateUdins: 0,
			wormLockedWorkpapers: 10,
			totalWorkpapers: 10,
		});
		expect(ready.score).toBe(100);
		expect(ready.grade).toBe("PEER_REVIEW_READY");
		expect(ready.remediationActions).toEqual([]);

		const partial = computePeerReviewReadiness({
			totalEngagements: 4,
			executedEngagementLetters: 2,
			confirmedIndependenceDecls: 0,
			partnerApprovedSignoffs: 2,
			validUdins: 4,
			lateUdins: 2,
			wormLockedWorkpapers: 5,
			totalWorkpapers: 10,
		});
		expect(partial.score).toBe(40); // 10 + 0 + 10 + (20-10) + 10
		expect(partial.grade).toBe("ACTION_REQUIRED");
		expect(partial.remediationActions.length).toBeGreaterThanOrEqual(4);
	});
});
