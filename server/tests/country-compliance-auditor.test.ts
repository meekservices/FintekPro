import { describe, it, expect } from "vitest";
import {
	CountryComplianceAuditor,
	COMPLIANCE_AUDITOR_VERSION,
} from "../core/governance/country-compliance-auditor";

describe("Autonomous Country-Wise Compliance & Audit Evidence Pack Engine", () => {
	it("generates a SHA-256 sealed Global Audit Evidence Pack across all 7 corridors", () => {
		const auditor = new CountryComplianceAuditor();
		const pack = auditor.generateAuditEvidencePack();

		expect(pack.engine_version).toBe(COMPLIANCE_AUDITOR_VERSION);
		expect(pack.countriesAudited).toBe(7);
		expect(pack.overallScore).toBe(100);
		expect(pack.blockedCountries).toEqual([]);
		expect(pack.evidencePackHash).toMatch(/^[a-f0-9]{64}$/);
		expect(pack.countryReports.every((r) => r.status === "AUDIT_READY")).toBe(true);
	});

	it("marks a country BLOCKED immediately if any critical control fails (sanctions or WORM)", () => {
		const auditor = new CountryComplianceAuditor();
		const pack = auditor.generateAuditEvidencePack({
			EU: { sanctionsProviderLive: false },
			IN: { reconciliationBreaks: 2 },
			GB: { liveRegulatoryFeedActive: false, envelopeEncryptionActive: false },
		});

		const eu = pack.countryReports.find((r) => r.countryCode === "EU")!;
		const india = pack.countryReports.find((r) => r.countryCode === "IN")!;
		const uk = pack.countryReports.find((r) => r.countryCode === "GB")!;

		expect(eu.status).toBe("BLOCKED");
		expect(india.status).toBe("BLOCKED");
		expect(uk.status).toBe("CONDITIONAL"); // Non-critical failures only (score = 80)
		expect(uk.score).toBe(80);
		expect(pack.blockedCountries).toEqual(["IN", "EU"]);
	});
});
