import { describe, it, expect } from "vitest";
import { executiveSubAgentEngine } from "../services/admin-copilot/executiveSubAgents";
import {
	getEaExecutiveOverview,
	getEaFinancialBriefing,
} from "../services/admin-copilot/eaConciergeService";
import { getOwnAccountPolicy } from "../services/admin-copilot/eaOwnAccountService";

describe("Iris-EA Executive Assistant Desk & Concierge", () => {
	it("returns live Iris-EA desk status with Gmail, meetings, and concierge telemetry", async () => {
		const status = await executiveSubAgentEngine.getDeskStatus("ea", "admin-test", true);

		expect(status.role).toBe("ea");
		expect(status.agentName).toBe("Iris-EA");
		expect(status.status).toBe("active");
		expect(["optimal", "degraded", "alert"]).toContain(status.health);
		expect(status.confidenceScore).toBeGreaterThan(0.8);
		expect(status.executiveBrief).toContain("Iris-EA");
		expect(status.keyMetrics).toHaveProperty("Pending Email Drafts");
		expect(status.keyMetrics).toHaveProperty("Concierge Bookings");
		expect(status.keyMetrics).toHaveProperty("Gmail DWD");
	});

	it("includes Iris-EA directive in master mentorship overview", async () => {
		const overview = await executiveSubAgentEngine.getMasterMentorship("admin-test");
		expect(overview.deskDirectives.ea).toBeDefined();
		expect(overview.deskDirectives.ea.deskRole).toBe("ea");
		expect(overview.deskDirectives.ea.executiveTitle).toContain("Iris-EA");
	});

	it("returns FASP-AI v1.0 guardrails and explainability metadata in EA executive overview", async () => {
		const overview = await getEaExecutiveOverview();
		expect(overview.engine_version).toBe("iris-ea-concierge@1.0");
		expect(overview.calculation_timestamp).toBeTruthy();
		expect(overview.guardrails.autoSendEmails).toBe(false);
		expect(overview.guardrails.autoBookPayments).toBe(false);
		expect(overview.guardrails.twoStepConfirmationRequired).toBe(true);
	});

	it("returns strictly READ-ONLY Demat & Bank briefing with FASP-AI guardrails", async () => {
		const briefing = await getEaFinancialBriefing("admin-test");
		expect(briefing.engine_version).toBe("iris-ea-financial-briefing@1.0");
		expect(briefing.calculation_timestamp).toBeTruthy();
		expect(briefing.accessMode).toBe("READ_ONLY");
		expect(briefing.guardrails.canExecuteTrades).toBe(false);
		expect(briefing.guardrails.canInitiateTransfers).toBe(false);
		expect(briefing.guardrails.canPledgeOrDebitDemat).toBe(false);
		expect(Array.isArray(briefing.bankAccounts)).toBe(true);
		expect(Array.isArray(briefing.dematAccounts)).toBe(true);
		expect(Array.isArray(briefing.alerts)).toBe(true);
		expect(briefing.holdingsSummary).toHaveProperty("totalMarketValueInr");
	});

	it("enforces FASP-AI v1.0 invariants on Iris-EA own-account delegation policy", async () => {
		const policy = await getOwnAccountPolicy("admin-test");
		expect(policy.engine_version).toBe("iris-ea-own-account@1.0");
		expect(policy.requireTwoStepConfirmation).toBe(true);
		expect(policy.autonomousExecutionAllowed).toBe(false);
		expect(policy.maxSingleDraftAmountInr).toBeGreaterThanOrEqual(1000);
	});
});
