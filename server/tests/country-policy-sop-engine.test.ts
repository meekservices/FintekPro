import { describe, it, expect } from "vitest";
import {
	CountryPolicyEngine,
	computePolicyHash,
} from "../core/governance/country-policy-engine";
import { AutonomousSopRunner } from "../core/governance/autonomous-sop-runner";

describe("Country-Wise Policy-as-Code & Autonomous 3-Tier SOP Engine", () => {
	it("enforces data residency LLM firewall, RBI LRS cap, and FASP-AI trade gate", () => {
		const engine = new CountryPolicyEngine();

		// EU strict data residency blocks us-central1 LLM egress, allows europe-west4
		const euBlocked = engine.evaluateAction("EU", "LLM_EGRESS", {
			llmRegion: "us-central1",
		});
		expect(euBlocked.allowed).toBe(false);
		expect(euBlocked.reasonCode).toBe("LLM_RESIDENCY_VIOLATION");

		const euAllowed = engine.evaluateAction("EU", "LLM_EGRESS", {
			llmRegion: "europe-west4",
		});
		expect(euAllowed.allowed).toBe(true);

		// India RBI LRS $250k cap
		const lrsBlocked = engine.evaluateAction("IN", "FX_CONVERSION", {
			remittanceAmountUsd: 300_000,
		});
		expect(lrsBlocked.allowed).toBe(false);
		expect(lrsBlocked.reasonCode).toBe("CAPITAL_CONTROL_LIMIT_EXCEEDED");

		// FASP-AI v1.0 blocks autonomous trade execution without human approval
		const tradeBlocked = engine.evaluateAction("US", "TRADE_EXECUTION", {
			humanApproved: false,
		});
		expect(tradeBlocked.allowed).toBe(false);
		expect(tradeBlocked.reasonCode).toBe("HUMAN_APPROVAL_REQUIRED");
	});

	it("autonomously degrades a single country via Tier-0 kill-switch without affecting other countries", () => {
		const engine = new CountryPolicyEngine();
		const runner = new AutonomousSopRunner(engine);

		const exec = runner.triggerSop({
			sopCode: "COUNTRY_PROVIDER_DEGRADATION_KILLSWITCH",
			countryCode: "AE",
			context: { targetMode: "ADVISORY_ONLY", reason: "DFSA sanctions provider timeout" },
		});

		expect(exec.status).toBe("EXECUTED_AUTONOMOUSLY");
		expect(engine.evaluateAction("AE", "CLIENT_ONBOARDING").allowed).toBe(false);
		expect(engine.evaluateAction("AE", "PORTFOLIO_READ").allowed).toBe(true);
		// Other countries remain completely unaffected
		expect(engine.evaluateAction("IN", "CLIENT_ONBOARDING").allowed).toBe(true);
	});

	it("applies country-mandated incident SLA clocks (CERT-In 6h vs GDPR 72h)", () => {
		const engine = new CountryPolicyEngine();
		const runner = new AutonomousSopRunner(engine);
		const fixedTime = new Date("2026-12-16T00:00:00Z");

		const inIncident = runner.triggerSop({
			sopCode: "INCIDENT_BREACH_RESPONSE",
			countryCode: "IN",
			asOf: fixedTime,
		});
		const euIncident = runner.triggerSop({
			sopCode: "INCIDENT_BREACH_RESPONSE",
			countryCode: "EU",
			asOf: fixedTime,
		});

		expect(inIncident.slaMinutes).toBe(360); // 6 hours CERT-In
		expect(inIncident.slaDeadlineAt).toBe("2026-12-16T06:00:00.000Z");
		expect(euIncident.slaMinutes).toBe(4320); // 72 hours GDPR
		expect(euIncident.slaDeadlineAt).toBe("2026-12-19T00:00:00.000Z");
	});

	it("enforces Tier-1 4-eyes segregation of duties and Tier-2 hard block", () => {
		const engine = new CountryPolicyEngine();
		const runner = new AutonomousSopRunner(engine);

		// Tier 1: Regulatory patch requires independent checker
		const staged = runner.triggerSop({
			sopCode: "REGULATORY_AMENDMENT_PATCH",
			countryCode: "SG",
			makerId: "compliance-officer-1",
		});
		expect(staged.status).toBe("PENDING_APPROVAL");

		// Self-approval must throw
		expect(() =>
			runner.approveSopExecution(staged.executionId, "compliance-officer-1"),
		).toThrow(/SOP_SEGREGATION_OF_DUTIES_VIOLATION/);

		const approved = runner.approveSopExecution(
			staged.executionId,
			"chief-compliance-officer-2",
		);
		expect(approved.status).toBe("APPROVED");

		// Tier 2: Real-money trade execution hard-blocked from autonomy
		const blocked = runner.triggerSop({
			sopCode: "CLIENT_TRADE_EXECUTION_GATE",
			countryCode: "IN",
		});
		expect(blocked.status).toBe("BLOCKED_TIER_2");

		// Policy hash is deterministic and detects drift
		const h1 = computePolicyHash(engine.getPolicy("IN"));
		const h2 = computePolicyHash(engine.getPolicy("IN"));
		expect(h1).toBe(h2);
	});
});
