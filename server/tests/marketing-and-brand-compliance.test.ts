import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
	GURUKUL_ISOLATION_POLICY,
	SATELLITE_ISOLATION_POLICIES,
	TAXLEGAL_ISOLATION_POLICY,
	UPRANK_ISOLATION_POLICY,
} from "../../shared/portal";

describe("FintekPro Brand, Trademark & SEBI Advertising Compliance (BT-AC v1.0)", () => {
	const rootDir = path.resolve(__dirname, "../..");
	const pricingPagePath = path.join(rootDir, "client/src/pages/pricing.tsx");
	const globalRulesPath = path.join(rootDir, "docs/FINTEKPRO_GLOBAL_CODING_RULES.md");
	const systemRulesPath = path.join(rootDir, "SYSTEM_RULES.md");
	const agentPolicyPath = path.join(rootDir, ".agents/rules/brand-and-marketing-compliance-policy.md");
	const standaloneDocPolicyPath = path.join(rootDir, "docs/BRAND_AND_MARKETING_COMPLIANCE_POLICY.md");
	const multiRegPolicyPath = path.join(rootDir, "ai-policy/multi_regulator_ai_compliance_policy.md");

	it("pricing page uses compliant 'Wall Street Analytics' badge and has zero 'Bloomberg Terminal' claims", () => {
		const content = fs.readFileSync(pricingPagePath, "utf-8");
		expect(content).toContain("Wall Street Analytics, Built for Indian Investors");
		expect(content).not.toContain("Bloomberg Terminal for Indian Investors");
		expect(content).not.toContain("Bloomberg Terminal");
	});

	it("ensures all client pages are free of unauthorized proprietary trademarks and deceptive claims", () => {
		const pagesDir = path.join(rootDir, "client/src/pages");
		const pageFiles = fs.readdirSync(pagesDir).filter((f) => f.endsWith(".tsx"));

		const prohibitedPatterns = [
			/Bloomberg\s+Terminal/i,
			/Reuters\s+Eikon\s+for/i,
			/FactSet\s+for\s+Indian/i,
			/Robinhood\s+of\s+India/i,
			/guaranteed\s+\d+%\s+returns/i,
			/sure-shot\s+profit/i,
			/risk-free\s+profit/i,
		];

		const violations: string[] = [];

		for (const file of pageFiles) {
			const filePath = path.join(pagesDir, file);
			const code = fs.readFileSync(filePath, "utf-8");
			for (const pattern of prohibitedPatterns) {
				if (pattern.test(code)) {
					violations.push(`${file} matches forbidden pattern: ${pattern}`);
				}
			}
		}

		expect(violations).toEqual([]);
	});

	it("verifies global coding rules mandate Section 8: Brand, Trademark & Advertising Compliance", () => {
		const content = fs.readFileSync(globalRulesPath, "utf-8");
		expect(content).toContain("## 8. Brand, Trademark & Advertising Compliance (GCR BT-AC v1.0)");
		expect(content).toContain("Zero Third-Party Trademark Appropriation");
		expect(content).toContain("Wall Street Analytics, Built for Indian Investors");
	});

	it("verifies SYSTEM_RULES.md defines Rule 34: Brand, Trademark & SEBI Advertising Compliance Policy", () => {
		const content = fs.readFileSync(systemRulesPath, "utf-8");
		expect(content).toContain("34. BRAND, TRADEMARK & SEBI ADVERTISING COMPLIANCE POLICY (BT-AC v1.0)");
		expect(content).toContain("NEVER appropriate proprietary commercial trademarks");
	});

	it("verifies .agents/rules/ and docs/ brand-and-marketing-compliance-policy.md exist with non-negotiable invariants", () => {
		expect(fs.existsSync(agentPolicyPath)).toBe(true);
		expect(fs.existsSync(standaloneDocPolicyPath)).toBe(true);
		const content = fs.readFileSync(standaloneDocPolicyPath, "utf-8");
		expect(content).toContain("BRAND-POLICY v1.0");
		expect(content).toContain("SEBI (Investment Advisers) Regulations");
		expect(content).toContain("Trade Marks Act, 1999");
	});

	it("verifies multi-regulator AI compliance framework has Section 2.4 trademark guardrail", () => {
		const content = fs.readFileSync(multiRegPolicyPath, "utf-8");
		expect(content).toContain("2.4 Brand, Trademark & Advertising Compliance Guardrail");
	});

	it("verifies taxlegal.fintekpro.com is ring-fenced outside the SEBI retail financial-intermediary perimeter under ICAI/ICSI/BCI", () => {
		for (const policyPath of [standaloneDocPolicyPath, agentPolicyPath]) {
			const content = fs.readFileSync(policyPath, "utf-8");
			expect(content).toContain("BRAND-POLICY v1.0 (Updated v1.2");
			expect(content).toContain("`fintekpro.com`, `partner.fintekpro.com`, `admin.fintekpro.com`");
			expect(content).not.toContain("`partner.fintekpro.com`, `taxlegal.fintekpro.com`, `admin.fintekpro.com`");
			expect(content).toContain("TaxLegal by FintekPro");
			expect(content).toContain("ICAI, ICSI, BCI Ethics");
			expect(content).toContain("BSA 2023 Sec. 132");
		}
	});

	it("synchronizes FintekPro site legal pages, policies, SOPs, and shared metadata with standalone TaxLegal v2.0", () => {
		expect(TAXLEGAL_ISOLATION_POLICY.policyVersion).toBe("2.0.0");
		expect(TAXLEGAL_ISOLATION_POLICY.independentFromFintekProPolicy).toBe(true);

		const compliancePolicy = fs.readFileSync(
			path.join(rootDir, "docs/COMPLIANCE_POLICY.md"),
			"utf-8",
		);
		expect(compliancePolicy).toContain("TAXLEGAL-POL-SOP-2026-01 v2.0.0");
		expect(compliancePolicy).toContain("__session");
		expect(compliancePolicy).toContain("taxlegal-vault/vault-kek");
		expect(compliancePolicy).toContain("SOP-TL-01");
		expect(compliancePolicy).not.toContain("taxlegal.sid");

		for (const relPath of [
			"client/src/pages/terms.tsx",
			"client/src/pages/privacy.tsx",
			"client/src/pages/refund-policy.tsx",
			"client/src/pages/disclaimer.tsx",
		]) {
			const page = fs.readFileSync(path.join(rootDir, relPath), "utf-8");
			expect(page).toContain("taxlegal.fintekpro.com");
			expect(page).toContain("TAXLEGAL-POL-SOP-2026-01 v2.0.0");
			expect(page).toContain("December 29, 2026");
		}

		const footer = fs.readFileSync(
			path.join(rootDir, "client/src/components/layout/footer.tsx"),
			"utf-8",
		);
		expect(footer).toContain("taxlegal.fintekpro.com");
		expect(footer).toContain("TAXLEGAL-POL-SOP-2026-01 v2.0.0");
	});

	it("synchronizes FintekPro policies, SOPs, rules, shared metadata, and legal pages with all three independent satellites (Gurukul, UpRank, TaxLegal)", () => {
		expect(UPRANK_ISOLATION_POLICY.independentFromFintekProPolicy).toBe(true);
		expect(UPRANK_ISOLATION_POLICY.policyDocumentCode).toBe("UPRANK-POL-SOP-2026-01");
		expect(GURUKUL_ISOLATION_POLICY.independentFromFintekProPolicy).toBe(true);
		expect(GURUKUL_ISOLATION_POLICY.dpdpChildSafetySection).toBe("DPDP_2023_SEC_9");
		expect(Object.keys(SATELLITE_ISOLATION_POLICIES).sort()).toEqual([
			"gurukul",
			"taxlegal",
			"uprank",
		]);

		const compliancePolicy = fs.readFileSync(
			path.join(rootDir, "docs/COMPLIANCE_POLICY.md"),
			"utf-8",
		);
		expect(compliancePolicy).toContain("## 9. Structural Ring-Fencing");
		expect(compliancePolicy).toContain("## 10. Structural Ring-Fencing");
		expect(compliancePolicy).toContain("## 11. Structural Ring-Fencing");
		expect(compliancePolicy).toContain("Gurukul by FintekPro");
		expect(compliancePolicy).toContain("gurukul_db");
		expect(compliancePolicy).toContain("DPDP Act, 2023 Section 9");

		const feePolicy = fs.readFileSync(
			path.join(rootDir, "docs/POLICY_AND_SOP_WEBSITE_COMMERCIAL_FEE_COLLECTION.md"),
			"utf-8",
		);
		expect(feePolicy).toContain("CAT-GURUKUL-OUT");
		expect(feePolicy).toContain("SOP-FEES-10");
		expect(feePolicy).toContain("GRK_");

		for (const relDoc of [
			"docs/SOP_DPDP_DATA_PRIVACY_AND_LLM_FIREWALL.md",
			"docs/SOP_AI_ADVISORY_AND_MODEL_GOVERNANCE.md",
			"docs/SOP_CERTIN_CYBER_INCIDENT_AND_TIME_SYNC.md",
			"docs/POLICY_CLIENT_ACQUISITION_AND_NATIVE_CRM.md",
			"docs/SOP_AML_PMLA_AND_SANCTIONS_SCREENING.md",
			"docs/RISK_POLICY.md",
			"ai-policy/multi_regulator_ai_compliance_policy.md",
			"ai-policy/fintekpro_system_policy.md",
			"ai-policy/sop_executive_csuite_subagents_governance.md",
			".agents/rules/infra-policy.md",
			"docs/FINTEKPRO_GLOBAL_CODING_RULES.md",
			"SYSTEM_RULES.md",
		]) {
			const content = fs.readFileSync(path.join(rootDir, relDoc), "utf-8");
			expect(content).toMatch(/Gurukul/i);
			expect(content).toMatch(/UpRank/i);
			expect(content).toMatch(/TaxLegal/i);
		}

		for (const relPath of [
			"client/src/pages/terms.tsx",
			"client/src/pages/privacy.tsx",
			"client/src/pages/refund-policy.tsx",
			"client/src/pages/disclaimer.tsx",
			"client/src/components/layout/footer.tsx",
		]) {
			const page = fs.readFileSync(path.join(rootDir, relPath), "utf-8");
			expect(page).toContain("gurukul.fintekpro.com");
			expect(page).toContain("uprank.fintekpro.com");
			expect(page).toContain("taxlegal.fintekpro.com");
			expect(page).toContain("GURUKUL-OPS-SOP");
			expect(page).toContain("UPRANK-POL-SOP-2026-01");
		}
	});
});
