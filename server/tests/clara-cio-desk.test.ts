import { describe, expect, it } from "vitest";
import { executiveSubAgentEngine } from "../services/admin-copilot/executiveSubAgents";

describe("Clara-CIO Executive Desk (POTD Health, Improvement & Data Sufficiency)", () => {
	it("returns live CIO desk status with POTD executive grade, data sufficiency, and calibration drafts", async () => {
		const status = await executiveSubAgentEngine.getDeskStatus("cio", "admin-test");
		expect(status.role).toBe("cio");
		expect(status.agentName).toContain("Clara-CIO");
		expect(status.keyMetrics).toHaveProperty("potdExecutiveGrade");
		expect(status.keyMetrics).toHaveProperty("dataSufficiencyPct");
		expect(status.keyMetrics).toHaveProperty("uicsQuarantinedSymbols");
		expect(status.keyMetrics).toHaveProperty("learningOrchestratorMode");
		expect(status.pendingDrafts.length).toBeGreaterThanOrEqual(1);
	});

	it("includes Clara-CIO directive and POTD workflow in master mentorship overview", async () => {
		const overview = await executiveSubAgentEngine.getMasterMentorship("admin-test");
		expect(overview.deskDirectives.cio).toBeDefined();
		expect(overview.deskDirectives.cio.executiveTitle).toBe("Chief Investment Officer");
		expect(overview.activeCrossDeskWorkflows.some((w) => w.leadAgent === "Clara-CIO")).toBe(true);
	});
});
