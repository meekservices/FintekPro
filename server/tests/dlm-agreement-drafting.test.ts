import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../db", () => ({
	db: {},
}));

vi.mock("./dlm-workflow-service", () => ({
	DLMWorkflowService: {},
}));

import { DLMAIComplianceService } from "../services/dlm-ai-compliance-service";

describe("DLMAIComplianceService.draftAgreement", () => {
	const origEnv = { ...process.env };

	beforeEach(() => {
		delete process.env.GEMINI_API_KEY;
		delete process.env.GOOGLE_API_KEY;
		delete process.env.AI_INTEGRATIONS_GOOGLE_API_KEY;
	});

	afterEach(() => {
		process.env = { ...origEnv };
	});

	it("generates a deterministic Work Order draft with Indian law clauses, masked PAN, and FASP-AI metadata when AI key is absent", async () => {
		const result = await DLMAIComplianceService.draftAgreement({
			agreementType: "work_order",
			customAgreementTitle: "Cloud Security Audit Work Order",
			entityType: "vendor",
			entityName: "CyberShield India Pvt Ltd",
			entityPan: "ABCDE1234F",
			purpose: "Conduct VAPT and SEBI CSCRF gap assessment for FintekPro",
			scopeOfWork: "Web app, APIs, and GCP Cloud Run penetration testing",
			deliverables: "Initial findings report, re-test certificate",
			commercialValue: "INR 3,50,000 + GST",
			paymentTerms: "50% on kickoff, 50% on final closure report",
			effectiveDate: "2026-12-10",
			expiryDate: "2027-01-15",
			governingLaw: "Laws of India",
			jurisdiction: "Mumbai, Maharashtra",
			specialClauses: "100% IP vests in FintekPro; strict NDA",
		});

		expect(result.fallbackUsed).toBe(true);
		expect(result.engine_version).toBe("DLM-DRAFT-1.0.0");
		expect(result.calculation_timestamp).toBeTruthy();
		expect(result.title).toContain("Cloud Security Audit Work Order");
		expect(result.title).toContain("CyberShield India Pvt Ltd");
		expect(result.draftContent).toContain("FINTEKPRO TECHNOLOGIES PRIVATE LIMITED");
		expect(result.draftContent).toContain("CyberShield India Pvt Ltd");
		expect(result.draftContent).toContain("INR 3,50,000 + GST");
		expect(result.draftContent).toContain("DPDP ACT, 2023");
		expect(result.draftContent).toContain("Arbitration and Conciliation Act, 1996");
		expect(result.draftContent).toContain("100% IP vests in FintekPro; strict NDA");
		expect(result.inputsUsed.entityPan).toBe("AB******4F");
		expect(result.disclaimer).toContain("DECISION SUPPORT ONLY");
		expect(result.complianceChecklist.length).toBeGreaterThanOrEqual(3);
	});

	it("supports custom/advocate engagement drafts and warns on missing PAN and fee cap", async () => {
		const result = await DLMAIComplianceService.draftAgreement({
			agreementType: "advocate_engagement",
			entityType: "advocate",
			entityName: "Adv. Meera Kulkarni",
			purpose: "Represent FintekPro in civil recovery suit under Commercial Courts Act",
		});

		expect(result.fallbackUsed).toBe(true);
		expect(result.draftContent).toContain("Advocate Engagement");
		expect(result.missingInputsWarnings).toEqual(
			expect.arrayContaining([
				expect.stringContaining("PAN / GSTIN"),
				expect.stringContaining("commercial fee"),
			]),
		);
	});
});
