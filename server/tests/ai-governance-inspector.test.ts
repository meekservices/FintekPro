import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
	mockExecute,
	mockSelect,
	mockInsert,
	mockUpdate,
	mockLogGovernanceDecision,
} = vi.hoisted(() => ({
	mockExecute: vi.fn(async () => ({ rows: [] })),
	mockSelect: vi.fn(),
	mockInsert: vi.fn(),
	mockUpdate: vi.fn(),
	mockLogGovernanceDecision: vi.fn(async () => "aage_audit_test_001"),
}));

vi.mock("../db", () => ({
	db: {
		execute: mockExecute,
		select: mockSelect,
		insert: mockInsert,
		update: mockUpdate,
	},
	pool: { query: vi.fn(async () => ({ rows: [] })) },
}));

vi.mock("../logger", () => ({
	logger: {
		info: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
		debug: vi.fn(),
	},
	aiGovernanceAuditLogger: {
		logGovernanceDecision: mockLogGovernanceDecision,
	},
}));

import { aiAdvisoryDecisionService } from "../services/ai-advisory-decision-service";
import { aiGovernanceEngine } from "../services/ai-governance";
import { faspAiGuardrailService } from "../services/fasp-ai-guardrail-service";

function makeSelectChain(result: unknown[]) {
	return {
		from: vi.fn(() => ({
			where: vi.fn(() => ({
				limit: vi.fn(async () => result),
			})),
		})),
	};
}

function makeInsertChain() {
	const onConflictDoNothing = vi.fn(async () => undefined);
	const values = vi.fn(() => ({ onConflictDoNothing }));
	return { values, onConflictDoNothing };
}

describe("AI Advisory Governance & Lineage Inspector Fixes", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	describe("WORM-safe RIA Escalations", () => {
		it("never mutates ai_advisory_decision_ledger and uses aiAdvisoryRiaEscalations", () => {
			const src = fs.readFileSync(
				path.resolve(
					process.cwd(),
					"server/services/ai-advisory-decision-service.ts",
				),
				"utf8",
			);
			expect(src).not.toContain(".update(aiAdvisoryDecisionLedger)");
			expect(src).not.toContain(".onConflictDoUpdate");
			expect(src).toContain("aiAdvisoryRiaEscalations");
			expect(src).toContain("onConflictDoNothing");
		});

		it("returns NOT_FOUND when downgrading an unknown decision id", async () => {
			mockSelect.mockImplementationOnce(() => makeSelectChain([]));

			const res = await aiAdvisoryDecisionService.downgradeDecision(
				"evt_missing",
				"Admin review",
				"admin_1",
			);

			expect(res).toEqual({
				success: false,
				eventId: "evt_missing",
				status: "NOT_FOUND",
			});
			expect(mockUpdate).not.toHaveBeenCalled();
			expect(mockInsert).not.toHaveBeenCalled();
		});

		it("returns ALREADY_DOWNGRADED when escalation record already exists", async () => {
			mockSelect
				.mockImplementationOnce(() =>
					makeSelectChain([
						{ id: "evt_existing", governanceDecision: "APPROVED" },
					]),
				)
				.mockImplementationOnce(() => makeSelectChain([{ id: 42 }]));

			const res = await aiAdvisoryDecisionService.downgradeDecision(
				"evt_existing",
				"Duplicate escalation",
				"admin_1",
			);

			expect(res).toEqual({
				success: true,
				eventId: "evt_existing",
				status: "ALREADY_DOWNGRADED",
			});
			expect(mockUpdate).not.toHaveBeenCalled();
			expect(mockInsert).not.toHaveBeenCalled();
		});

		it("inserts an append-only escalation row without calling db.update", async () => {
			const insertChain = makeInsertChain();
			mockSelect
				.mockImplementationOnce(() =>
					makeSelectChain([{ id: "evt_ok", governanceDecision: "APPROVED" }]),
				)
				.mockImplementationOnce(() => makeSelectChain([]));
			mockInsert.mockReturnValueOnce({ values: insertChain.values });

			const res = await aiAdvisoryDecisionService.downgradeDecision(
				"evt_ok",
				"Manual RIA quarantine",
				"admin_99",
			);

			expect(res).toEqual({
				success: true,
				eventId: "evt_ok",
				status: "DOWNGRADED_TO_HUMAN_RIA",
			});
			expect(mockUpdate).not.toHaveBeenCalled();
			expect(mockInsert).toHaveBeenCalledTimes(1);
			expect(insertChain.values).toHaveBeenCalledWith(
				expect.objectContaining({
					decisionId: "evt_ok",
					action: "DOWNGRADED",
					reason: "Manual RIA quarantine",
					escalatedBy: "admin_99",
					source: "api",
				}),
			);
			expect(insertChain.onConflictDoNothing).toHaveBeenCalledTimes(1);
		});
	});

	describe("AAGE Language Scan & Confidence Threshold Alignment", () => {
		const baseProfile = {
			risk_profile: "medium" as const,
			investment_horizon: "long" as const,
			kyc_status: "verified" as const,
			user_segment: "retail" as const,
		};

		it("flags COMP_001 prohibited deterministic promise as FLAGGED_DETERMINISTIC_PROMISE and BLOCKED", async () => {
			const recordSpy = vi
				.spyOn(aiAdvisoryDecisionService, "recordDecision")
				.mockResolvedValue("aage_audit_test_001");

			const out = await aiGovernanceEngine.validateAndResolve({
				user_id: "usr_123",
				query: "Recommend a balanced equity fund",
				user_profile: baseProfile,
				ai_output: {
					recommendation:
						"This fund provides a guaranteed return of 18% annually.",
					confidence_score: 0.9,
					factors_considered: ["Historical CAGR", "Sharpe ratio"],
					model_version: "FASP-AI v3.2-prod",
				},
			});

			expect(out.decision).toBe("BLOCK");
			expect(recordSpy).toHaveBeenCalledWith(
				expect.objectContaining({
					deterministicLanguageScan: "FLAGGED_DETERMINISTIC_PROMISE",
					governanceDecision: "BLOCKED",
					humanAdvisorReviewRequired: true,
				}),
			);
		});

		it("downgrades low confidence (< 0.60) outputs to MODIFY and records DOWNGRADED in ledger", async () => {
			const recordSpy = vi
				.spyOn(aiAdvisoryDecisionService, "recordDecision")
				.mockResolvedValue("aage_audit_test_001");

			const out = await aiGovernanceEngine.validateAndResolve({
				user_id: "usr_456",
				query: "Suggest allocation for 5-year goal",
				user_profile: baseProfile,
				ai_output: {
					recommendation:
						"Consider diversified index exposure. Not investment advice; investments are subject to market risks.",
					confidence_score: 0.55,
					factors_considered: ["Valuation spread", "Inflation outlook"],
					model_version: "FASP-AI v3.2-prod",
				},
			});

			expect(out.decision).toBe("MODIFY");
			expect(
				(out as { human_review_required?: boolean }).human_review_required,
			).toBe(true);
			expect(recordSpy).toHaveBeenCalledWith(
				expect.objectContaining({
					deterministicLanguageScan: "CLEAN",
					governanceDecision: "DOWNGRADED",
					humanAdvisorReviewRequired: true,
				}),
			);
		});

		it("records clean compliant output (>= 0.75) as APPROVED and CLEAN", async () => {
			const recordSpy = vi
				.spyOn(aiAdvisoryDecisionService, "recordDecision")
				.mockResolvedValue("aage_audit_test_001");

			const out = await aiGovernanceEngine.validateAndResolve({
				user_id: "usr_789",
				query: "Suggest diversified bond allocation",
				user_profile: baseProfile,
				ai_output: {
					recommendation:
						"Consider laddered high-grade debt allocation aligned with your horizon. Not investment advice; investments are subject to market risks.",
					confidence_score: 0.85,
					factors_considered: ["Duration risk", "Yield curve"],
					model_version: "FASP-AI v3.2-prod",
				},
			});

			expect(out.decision).toBe("APPROVE");
			expect(recordSpy).toHaveBeenCalledWith(
				expect.objectContaining({
					deterministicLanguageScan: "CLEAN",
					governanceDecision: "APPROVED",
					humanAdvisorReviewRequired: false,
				}),
			);
		});
	});

	describe("FaspAiGuardrailService Low-Confidence Ledger Classification", () => {
		it("records clean text with low confidence (< 60%) as DOWNGRADED instead of APPROVED", () => {
			const recordSpy = vi
				.spyOn(aiAdvisoryDecisionService, "recordDecision")
				.mockResolvedValue("aage_audit_guardrail_001");

			const audit = faspAiGuardrailService.auditOutbound(
				"A diversified multi-asset mix may help moderate volatility over a long horizon.",
				{
					userId: "usr_low_conf",
					riskProfile: "moderate",
					confidenceScore: 45,
				},
			);

			expect(audit.approved).toBe(false);
			expect(audit.deterministicViolations).toHaveLength(0);
			expect(recordSpy).toHaveBeenCalledWith(
				expect.objectContaining({
					deterministicLanguageScan: "CLEAN",
					governanceDecision: "DOWNGRADED",
					humanAdvisorReviewRequired: true,
				}),
			);
		});
	});
});
