import { describe, expect, it } from "vitest";
import { executiveSubAgentEngine } from "../services/admin-copilot/executiveSubAgents";

describe("Clara-COO Executive Desk — CA Portal Operations (ITR, TDS & Notice Reconciliation)", () => {
	it("returns a deterministic CA Portal operations snapshot owned by COO", async () => {
		const snapshot = await executiveSubAgentEngine.getCaPortalOversightSnapshot();
		expect(snapshot.ownerDesk).toBe("coo");
		expect(snapshot.engineVersion).toBe("Clara-COO-CA-Operations-v1.0");
		expect(snapshot.calculationTimestamp).toBeTruthy();
		expect(snapshot.summary.complianceHealthScore).toBeGreaterThanOrEqual(0);
		expect(snapshot.summary.complianceHealthScore).toBeLessThanOrEqual(100);
		expect(snapshot.summary.factorsConsidered).toContain("tds_tcs_filings");
		expect(snapshot.summary.factorsConsidered).toContain("agent_itr_cases");
		expect(snapshot.summary.factorsConsidered).toContain("ca_entity_notices");
		expect(Array.isArray(snapshot.activeItrCaseList)).toBe(true);
		expect(Array.isArray(snapshot.overdueFilingList)).toBe(true);
		expect(Array.isArray(snapshot.openNoticeList)).toBe(true);
		expect(Array.isArray(snapshot.expiringDscList)).toBe(true);
	});

	it("surfaces ITR, TDS, and Notice Reconciliation metrics in COO desk status", async () => {
		const status = await executiveSubAgentEngine.getDeskStatus("coo", "admin-test", true);
		expect(status.role).toBe("coo");
		expect(status.agentName).toContain("CA Portal");
		expect(status.executiveBrief).toContain("CA Portal Operations");
		expect(status.keyMetrics).toHaveProperty("caPortalEntities");
		expect(status.keyMetrics).toHaveProperty("caActiveItrCases");
		expect(status.keyMetrics).toHaveProperty("caTdsPendingFilings");
		expect(status.keyMetrics).toHaveProperty("caOverdueFilings");
		expect(status.keyMetrics).toHaveProperty("caOpenNotices");
		expect(status.keyMetrics).toHaveProperty("caExpiringDscTokens");
		expect(status.keyMetrics).toHaveProperty("caOpsHealthScore");
	});

	it("registers CA Portal Operations workflow led by Clara-COO in master mentorship", async () => {
		const overview = await executiveSubAgentEngine.getMasterMentorship("admin-test");
		expect(overview.deskDirectives.coo.priorityFocus).toContain("CA Portal Operations");
		const caOpsWf = overview.activeCrossDeskWorkflows.find(
			(w) => w.id === "wf-ca-portal-operations",
		);
		expect(caOpsWf).toBeDefined();
		expect(caOpsWf?.leadAgent).toBe("Clara-COO");
		expect(caOpsWf?.purpose).toContain("ITR filing");
		expect(caOpsWf?.purpose).toContain("notice reconciliation");
	});
});
