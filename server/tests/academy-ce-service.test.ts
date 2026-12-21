import { describe, it, expect } from "vitest";
import {
	ACADEMY_CE_ENGINE_VERSION,
	CE_MIN_HEARTBEAT_INTERVAL_SEC,
	CE_REGULATORY_FRAMEWORKS,
	evaluateCeCycleProgress,
	evaluateCredentialRenewalStatus,
	evaluateSeatTimeHeartbeat,
	formatCeTranscriptCsv,
	formatFirmComplianceAuditCsv,
} from "../core/academy-ce-engine";
import { academyCertificateService } from "../services/academy-certificate-service";
import { POSP_QUESTION_BANK } from "../services/irdai-posp-training-service";
import { regulatoryAuditNormsService } from "../services/regulatory-audit-norms-service";

describe("FintekPro Academy Continuing Education (CE / CPE) Engine & Integrity Fixes", () => {
	it("exposes all 10 regulatory CE frameworks with deterministic metadata", () => {
		const keys = Object.keys(CE_REGULATORY_FRAMEWORKS);
		expect(keys).toEqual([
			"NISM",
			"AMFI",
			"IRDAI",
			"FPSB_CFP",
			"ICAI",
			"ICSI",
			"ICMAI",
			"CFA_PL",
			"GARP_CPD",
			"SEBI_PMLA",
		]);
		expect(CE_REGULATORY_FRAMEWORKS.FPSB_CFP.ethicsTargetHours).toBe(2);
		expect(CE_REGULATORY_FRAMEWORKS.CFA_PL.ethicsTargetHours).toBe(2);
		expect(CE_REGULATORY_FRAMEWORKS.NISM.cpeWindowDaysBeforeExpiry).toBe(365);
		expect(CE_REGULATORY_FRAMEWORKS.ICSI.annualTargetHours).toBe(20);
		expect(CE_REGULATORY_FRAMEWORKS.ICSI.structuredTargetHours).toBe(8);
		expect(CE_REGULATORY_FRAMEWORKS.ICSI.unitLabel).toBe("credits");
		expect(CE_REGULATORY_FRAMEWORKS.ICMAI.annualTargetHours).toBe(15);
		expect(CE_REGULATORY_FRAMEWORKS.ICMAI.structuredTargetHours).toBe(10);

		const icmaiStatus = evaluateCredentialRenewalStatus(
			{ credentialType: "ICMAI_CMA", expiryDate: null },
			"2026-12-21T00:00:00.000Z",
		);
		expect(icmaiStatus.mappedBodyCode).toBe("ICMAI");
		expect(icmaiStatus.recommendedTrackSlugs).toContain("ce-icmai-cost-audit-gst");

		const icmaiProgress = evaluateCeCycleProgress(
			"ICMAI",
			[
				{
					bodyCode: "ICMAI",
					cycleYear: 2026,
					ceHours: 15,
					category: "regulatory",
					verificationSource: "fintekpro_ce",
				},
			],
			2026,
			"2026-12-21T00:00:00.000Z",
		);
		expect(icmaiProgress.complianceStatus).toBe("compliant");

		const icsiStatus = evaluateCredentialRenewalStatus(
			{ credentialType: "ICSI_CS", expiryDate: null },
			"2026-12-21T00:00:00.000Z",
		);
		expect(icsiStatus.mappedBodyCode).toBe("ICSI");
		expect(icsiStatus.recommendedTrackSlugs).toContain("ce-icsi-lodr-rpt-pit");

		const icsiProgress = evaluateCeCycleProgress(
			"ICSI",
			[
				{
					bodyCode: "ICSI",
					cycleYear: 2026,
					ceHours: 20,
					category: "regulatory",
					verificationSource: "fintekpro_ce",
				},
			],
			2026,
			"2026-12-21T00:00:00.000Z",
		);
		expect(icsiProgress.complianceStatus).toBe("compliant");
	});

	it("evaluates credential renewal countdown bands deterministically", () => {
		const ref = "2026-12-21T00:00:00.000Z";

		const expired = evaluateCredentialRenewalStatus(
			{ credentialType: "NISM", expiryDate: "2026-12-01" },
			ref,
		);
		expect(expired.status).toBe("expired");
		expect(expired.daysRemaining).toBe(-20);
		expect(expired.inCpeWindow).toBe(true);
		expect(expired.engine_version).toBe(ACADEMY_CE_ENGINE_VERSION);

		const critical = evaluateCredentialRenewalStatus(
			{ credentialType: "AMFI_ARN", expiryDate: "2027-01-10" },
			ref,
		);
		expect(critical.status).toBe("critical_30d");
		expect(critical.daysRemaining).toBe(20);
		expect(critical.inCpeWindow).toBe(true);

		const warning = evaluateCredentialRenewalStatus(
			{ credentialType: "IRDAI_POSP", expiryDate: "2027-03-01" },
			ref,
		);
		expect(warning.status).toBe("warning_90d");
		expect(warning.inCpeWindow).toBe(true);

		const upcoming = evaluateCredentialRenewalStatus(
			{ credentialType: "NISM", expiryDate: "2027-05-15" },
			ref,
		);
		expect(upcoming.status).toBe("upcoming_180d");
		expect(upcoming.inCpeWindow).toBe(true);

		// NISM within 12-month CPE window even though > 180d remaining
		const nismCpeWindow = evaluateCredentialRenewalStatus(
			{ credentialType: "NISM", expiryDate: "2027-10-01" },
			ref,
		);
		expect(nismCpeWindow.status).toBe("active");
		expect(nismCpeWindow.inCpeWindow).toBe(true);

		const farActive = evaluateCredentialRenewalStatus(
			{ credentialType: "NISM", expiryDate: "2029-06-01" },
			ref,
		);
		expect(farActive.status).toBe("active");
		expect(farActive.inCpeWindow).toBe(false);

		const noExpiry = evaluateCredentialRenewalStatus(
			{ credentialType: "ICAI_CA", expiryDate: null },
			ref,
		);
		expect(noExpiry.status).toBe("no_expiry");
		expect(noExpiry.daysRemaining).toBeNull();
	});

	it("enforces BOTH total CE hours AND mandatory Ethics/SER sub-quotas", () => {
		const ref = "2026-11-15T00:00:00.000Z";

		// CFP: 16 total hrs but 0 Ethics hrs -> MUST NOT be compliant
		const cfpMissingEthics = evaluateCeCycleProgress(
			"FPSB_CFP",
			[
				{
					bodyCode: "FPSB_CFP",
					cycleYear: 2026,
					ceHours: 16,
					category: "technical",
					verificationSource: "fintekpro_ce",
				},
			],
			2026,
			ref,
		);
		expect(cfpMissingEthics.totalHoursEarned).toBe(16);
		expect(cfpMissingEthics.remainingTotalHours).toBe(0);
		expect(cfpMissingEthics.remainingEthicsHours).toBe(2);
		expect(cfpMissingEthics.complianceStatus).toBe("at_risk");

		// CFP: 15 total incl. 2 Ethics -> compliant
		const cfpCompliant = evaluateCeCycleProgress(
			"FPSB_CFP",
			[
				{
					bodyCode: "FPSB_CFP",
					cycleYear: 2026,
					ceHours: 13,
					category: "technical",
					verificationSource: "fintekpro_ce",
				},
				{
					bodyCode: "FPSB_CFP",
					cycleYear: 2026,
					ceHours: 2,
					category: "ethics",
					verificationSource: "fintekpro_ce",
				},
			],
			2026,
			ref,
		);
		expect(cfpCompliant.complianceStatus).toBe("compliant");
		expect(cfpCompliant.remainingEthicsHours).toBe(0);

		// CFA PL: 20 total incl. 2 SER ethics -> compliant
		const cfaCompliant = evaluateCeCycleProgress(
			"CFA_PL",
			[
				{
					bodyCode: "CFA_PL",
					cycleYear: 2026,
					ceHours: 18,
					category: "regulatory",
					verificationSource: "fintekpro_ce",
				},
				{
					bodyCode: "CFA_PL",
					cycleYear: 2026,
					ceHours: 2,
					category: "ethics",
					verificationSource: "fintekpro_ce",
				},
			],
			2026,
			ref,
		);
		expect(cfaCompliant.complianceStatus).toBe("compliant");

		// ICAI past year shortfall -> deficient
		const icaiPastDeficient = evaluateCeCycleProgress(
			"ICAI",
			[
				{
					bodyCode: "ICAI",
					cycleYear: 2025,
					ceHours: 12,
					category: "technical",
					verificationSource: "external_self_declared",
				},
			],
			2025,
			ref,
		);
		expect(icaiPastDeficient.complianceStatus).toBe("deficient");
		expect(icaiPastDeficient.remainingTotalHours).toBe(28);

		// SEBI PMLA 4 hrs annual mandate
		const pmlaOk = evaluateCeCycleProgress(
			"SEBI_PMLA",
			[
				{
					bodyCode: "SEBI_PMLA",
					cycleYear: 2026,
					ceHours: 4,
					category: "aml_compliance",
					verificationSource: "fintekpro_ce",
				},
			],
			2026,
			ref,
		);
		expect(pmlaOk.complianceStatus).toBe("compliant");
	});

	it("neutralizes spreadsheet formula injection in exported CE transcript CSV", () => {
		const csv = formatCeTranscriptCsv([
			{
				earnedAt: "2026-12-15T10:00:00.000Z",
				bodyCode: "ICAI",
				cycleYear: 2026,
				moduleTitle: '=HYPERLINK("https://evil.example","Click")',
				category: "technical",
				ceHours: 2,
				seatTimeMinutes: 120,
				circularReference: "Budget 2026, Sec 112A",
				verificationSource: "fintekpro_ce",
				certificateId: "FP-TEST-123",
			},
		]);
		expect(csv).toContain("Earned Date");
		expect(csv).toContain('"\'=HYPERLINK(""https://evil.example"",""Click"")"');
		expect(csv).toContain('"Budget 2026, Sec 112A"');
	});

	it("includes CE metadata & accreditation notice on issued certificates and fails closed in production without secret", () => {
		const cert = academyCertificateService.issueCertificate({
			candidateName: "Priya Nair",
			trackSlug: "ce-fiduciary-ethics-practice",
			scorePct: 92,
			issuedAt: "2026-12-20",
		});
		expect(cert.ceHours).toBe(2);
		expect(cert.ceCategory).toBe("ethics");
		expect(cert.accreditationType).toBe("structured_ce");
		expect(cert.accreditationNotice).toContain("Structured Professional Development");
		expect(cert.revoked).toBe(false);

		const verified = academyCertificateService.verifyCertificate(cert.certId);
		expect(verified).not.toBeNull();
		expect(verified!.ceHours).toBe(2);
		expect(verified!.ceCategory).toBe("ethics");

		// Production fail-closed test
		const savedEnv = {
			NODE_ENV: process.env.NODE_ENV,
			ACADEMY_CERT_SECRET: process.env.ACADEMY_CERT_SECRET,
			SESSION_SECRET: process.env.SESSION_SECRET,
			JWT_SECRET: process.env.JWT_SECRET,
		};
		try {
			process.env.NODE_ENV = "production";
			delete process.env.ACADEMY_CERT_SECRET;
			delete process.env.SESSION_SECRET;
			delete process.env.JWT_SECRET;
			expect(() =>
				academyCertificateService.issueCertificate({
					candidateName: "Fail Closed Test",
					trackSlug: "ce-pmla-aml-cscrf",
					scorePct: 80,
				}),
			).toThrow(/CERT_SECRET_MISSING/);
		} finally {
			process.env.NODE_ENV = savedEnv.NODE_ENV;
			if (savedEnv.ACADEMY_CERT_SECRET !== undefined)
				process.env.ACADEMY_CERT_SECRET = savedEnv.ACADEMY_CERT_SECRET;
			if (savedEnv.SESSION_SECRET !== undefined)
				process.env.SESSION_SECRET = savedEnv.SESSION_SECRET;
			if (savedEnv.JWT_SECRET !== undefined)
				process.env.JWT_SECRET = savedEnv.JWT_SECRET;
		}
	});

	it("reflects IRDAI 2024 uniform 30-day free-look period in POSP question q3", () => {
		const q3 = POSP_QUESTION_BANK.find((q) => q.id === "q3");
		expect(q3).toBeDefined();
		expect(q3!.correctIndex).toBe(1);
		expect(q3!.options[1]).toContain("30 days uniformly");
		expect(q3!.options[1]).not.toContain("15 days");
		expect(q3!.explanation).toContain("2024");
	});

	it("enforces anti-skipping CE seat-time heartbeat rules deterministically", () => {
		expect(CE_MIN_HEARTBEAT_INTERVAL_SEC).toBe(45);

		// First heartbeat on visible tab accepted (+1 min)
		const first = evaluateSeatTimeHeartbeat({
			previousVerifiedMinutes: 0,
			requiredMinutes: 30,
			lastHeartbeatAtIso: null,
			currentTimestampIso: "2026-12-21T10:00:00.000Z",
			tabVisible: true,
		});
		expect(first.accepted).toBe(true);
		expect(first.deltaMinutes).toBe(1);
		expect(first.newVerifiedMinutes).toBe(1);
		expect(first.isCompleted).toBe(false);

		// Rapid replay 20s later rejected
		const tooFast = evaluateSeatTimeHeartbeat({
			previousVerifiedMinutes: 1,
			requiredMinutes: 30,
			lastHeartbeatAtIso: "2026-12-21T10:00:00.000Z",
			currentTimestampIso: "2026-12-21T10:00:20.000Z",
			tabVisible: true,
		});
		expect(tooFast.accepted).toBe(false);
		expect(tooFast.reason).toBe("HEARTBEAT_TOO_FREQUENT");
		expect(tooFast.deltaMinutes).toBe(0);
		expect(tooFast.retryAfterSec).toBe(25);

		// Hidden tab rejected even after 90s
		const hidden = evaluateSeatTimeHeartbeat({
			previousVerifiedMinutes: 1,
			requiredMinutes: 30,
			lastHeartbeatAtIso: "2026-12-21T10:00:00.000Z",
			currentTimestampIso: "2026-12-21T10:01:30.000Z",
			tabVisible: false,
		});
		expect(hidden.accepted).toBe(false);
		expect(hidden.reason).toBe("TAB_NOT_VISIBLE");
		expect(hidden.newVerifiedMinutes).toBe(1);

		// Valid 60s heartbeat reaching required threshold marks completed
		const complete = evaluateSeatTimeHeartbeat({
			previousVerifiedMinutes: 29,
			requiredMinutes: 30,
			lastHeartbeatAtIso: "2026-12-21T10:29:00.000Z",
			currentTimestampIso: "2026-12-21T10:30:00.000Z",
			tabVisible: true,
			attentionChallengePassed: true,
		});
		expect(complete.accepted).toBe(true);
		expect(complete.newVerifiedMinutes).toBe(30);
		expect(complete.seatTimePct).toBe(100);
		expect(complete.isCompleted).toBe(true);
	});

	it("formats B2B firm compliance inspection CSV and neutralizes formula injection", () => {
		const csv = formatFirmComplianceAuditCsv([
			{
				orgCode: "FINTEK-ABC",
				cycleYear: 2026,
				seatCode: "FP-SEAT-1111-2222",
				learnerName: "=CMD|' /C calc'!A0",
				learnerEmail: "+SUM(1,2)@example.com",
				seatStatus: "active",
				ceHoursEarned: 6,
				ethicsHoursEarned: 2,
				mandatoryCompleted: 2,
				mandatoryAssigned: 2,
				mandatoryOverdue: 0,
				expiringCredentialsCount: 1,
				earliestExpiryDate: "2027-02-01",
				complianceStatus: "compliant",
			},
		]);
		expect(csv).toContain("Org Code");
		expect(csv).toContain("Compliance Status");
		expect(csv).toContain('"\'=CMD|\' /C calc\'!A0"');
		expect(csv).toContain('"\'+SUM(1,2)@example.com"');
		expect(csv).toContain('"6.00"');
	});

	it("wires NORM-CE-001 and NORM-CE-002 into regulatoryAuditNormsService safely", async () => {
		const report = await regulatoryAuditNormsService.runAllChecks(true);
		const normIds = report.norms.map((n) => n.id);
		expect(normIds).toContain("NORM-CE-001");
		expect(normIds).toContain("NORM-CE-002");

		const ce001 = report.results.find((r) => r.normId === "NORM-CE-001");
		const ce002 = report.results.find((r) => r.normId === "NORM-CE-002");
		expect(ce001).toBeDefined();
		expect(ce002).toBeDefined();
		expect(["pass", "warn", "fail", "skip"]).toContain(ce001!.status);
		expect(["pass", "warn", "fail", "skip"]).toContain(ce002!.status);
	});
});
