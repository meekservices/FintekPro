import { describe, expect, it } from "vitest";
import {
	ACADEMY_INSTITUTIONAL_ENGINE_VERSION,
	buildOpenBadge3Assertion,
	buildXapiStatement,
	evaluateExamIntegrity,
	evaluateTrackFreshnessSla,
	exportInstitutionalPublicJwks,
	parseB2bSeatRosterCsv,
	verifyOpenBadge3Assertion,
} from "../core/academy-institutional-engine";
import { academyCertificateService } from "../services/academy-certificate-service";
import { academyTracksService } from "../services/academy-tracks-service";

const TEST_SECRET = "fintekpro-unit-test-secret-ed25519";

describe("FintekPro Academy Institutional & International Standards", () => {
	it("exports a deterministic RFC 7517 Ed25519 public JWKS", () => {
		const jwksA = exportInstitutionalPublicJwks(TEST_SECRET);
		const jwksB = exportInstitutionalPublicJwks(TEST_SECRET);
		expect(jwksA.keys).toHaveLength(1);
		expect(jwksA.keys[0].kty).toBe("OKP");
		expect(jwksA.keys[0].crv).toBe("Ed25519");
		expect(jwksA.keys[0].alg).toBe("EdDSA");
		expect(jwksA.keys[0].use).toBe("sig");
		expect(jwksA.keys[0].kid).toBe(jwksB.keys[0].kid);
		expect(jwksA.keys[0].x).toBe(jwksB.keys[0].x);
	});

	it("signs and verifies W3C VC / Open Badges 3.0 assertions and detects tampering", () => {
		const cert = academyCertificateService.issueCertificate({
			candidateName: "Ananya Iyer",
			trackSlug: "ce-pmla-aml-cscrf",
			scorePct: 92,
			issuedAt: "2026-12-20",
			ceHours: 4,
			ceCategory: "aml_compliance",
			accreditationType: "structured_ce",
		});

		const assertion = buildOpenBadge3Assertion(cert, TEST_SECRET);
		expect(assertion.type).toEqual(["VerifiableCredential", "OpenBadgeCredential"]);
		expect(assertion["@context"]).toContain("https://www.w3.org/ns/credentials/v2");
		expect(assertion["@context"]).toContain("https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json");

		const verifyOk = verifyOpenBadge3Assertion(assertion, TEST_SECRET);
		expect(verifyOk.valid).toBe(true);
		expect(verifyOk.kid).toMatch(/^fintekpro-acad-ed25519-/);

		// Tamper with candidate name -> signature must fail
		const tampered = JSON.parse(JSON.stringify(assertion)) as Record<string, unknown>;
		(tampered.credentialSubject as Record<string, unknown>).name = "Forged User";
		const verifyTampered = verifyOpenBadge3Assertion(tampered, TEST_SECRET);
		expect(verifyTampered.valid).toBe(false);
		expect(verifyTampered.reason).toBe("SIGNATURE_MISMATCH");
	});

	it("renders a valid print-grade landscape PDF certificate buffer with embedded QR code", async () => {
		const cert = academyCertificateService.issueCertificate({
			candidateName: "Vikram Deshmukh",
			trackSlug: "ce-icsi-lodr-rpt-pit",
			scorePct: 88,
			issuedAt: "2026-12-21",
			ceHours: 3,
			ceCategory: "regulatory",
			accreditationType: "structured_ce",
		});
		const pdfBuffer = await academyCertificateService.renderCertificatePdfBuffer(cert);
		expect(Buffer.isBuffer(pdfBuffer)).toBe(true);
		expect(pdfBuffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
		expect(pdfBuffer.length).toBeGreaterThan(3000);
	});

	it("evaluates exam integrity telemetry deterministically across clean, flagged, and rapid-guess sessions", () => {
		const clean = evaluateExamIntegrity({
			tabSwitchCount: 0,
			windowBlurCount: 0,
			copyAttemptCount: 0,
			fullscreenExits: 0,
			totalDurationSec: 450,
			totalQuestions: 10,
			attestationAccepted: true,
			calculationTimestamp: "2026-12-21T00:00:00.000Z",
		});
		expect(clean.integrityScore).toBe(100);
		expect(clean.integrityBand).toBe("verified_clean");
		expect(clean.engine_version).toBe(ACADEMY_INSTITUTIONAL_ENGINE_VERSION);

		const flagged = evaluateExamIntegrity({
			tabSwitchCount: 2,
			windowBlurCount: 1,
			copyAttemptCount: 0,
			fullscreenExits: 0,
			totalDurationSec: 300,
			totalQuestions: 10,
			attestationAccepted: true,
		});
		expect(flagged.integrityScore).toBe(71);
		expect(flagged.integrityBand).toBe("minor_flags");

		const rapid = evaluateExamIntegrity({
			tabSwitchCount: 3,
			windowBlurCount: 2,
			copyAttemptCount: 1,
			fullscreenExits: 1,
			totalDurationSec: 20,
			totalQuestions: 10,
			attestationAccepted: false,
		});
		expect(rapid.integrityBand).toBe("review_required");
		expect(rapid.flags).toContain("RAPID_GUESSING_AVG_2S");
		expect(rapid.flags).toContain("ATTESTATION_NOT_ACCEPTED");
	});

	it("classifies SME review freshness SLA accurately", () => {
		const fresh = evaluateTrackFreshnessSla({
			trackSlug: "ce-icsi-lodr-rpt-pit",
			category: "continuing_education",
			governingBody: "ICSI",
			lastReviewedAt: "2026-12-01",
			reviewCycleDays: 180,
			nowIso: "2026-12-21T00:00:00.000Z",
		});
		expect(fresh.freshnessStatus).toBe("fresh");
		expect(fresh.reviewedBy).toContain("Corporate Law");

		const soon = evaluateTrackFreshnessSla({
			trackSlug: "ce-pmla-aml-cscrf",
			category: "continuing_education",
			governingBody: "SEBI",
			lastReviewedAt: "2026-07-01",
			reviewCycleDays: 180,
			nowIso: "2026-12-10T00:00:00.000Z",
		});
		expect(soon.freshnessStatus).toBe("review_due_soon");

		const stale = evaluateTrackFreshnessSla({
			trackSlug: "ce-pmla-aml-cscrf",
			category: "continuing_education",
			governingBody: "SEBI",
			lastReviewedAt: "2025-01-01",
			reviewCycleDays: 180,
			nowIso: "2026-12-21T00:00:00.000Z",
		});
		expect(stale.freshnessStatus).toBe("stale_requires_sme_audit");
	});

	it("builds valid ADL xAPI 1.0.3 statements with CE extensions", () => {
		const stmt = buildXapiStatement({
			statementId: "stmt-test-001",
			actorEmail: "advisor@firm.in",
			actorName: "Riya Mehta",
			verb: "passed",
			objectId: "https://academy.fintekpro.com/tracks/ce-pmla-aml-cscrf",
			objectName: "Annual PMLA/AML & CSCRF Refresher",
			trackSlug: "ce-pmla-aml-cscrf",
			courseId: "ce-pmla-aml-cscrf",
			governingBody: "SEBI / FIU-IND",
			scoreRaw: 88,
			success: true,
			completion: true,
			durationMinutes: 60,
			ceHours: 4,
			timestampIso: "2026-12-21T10:00:00.000Z",
		}) as Record<string, any>;

		expect(stmt.version).toBe("1.0.3");
		expect(stmt.actor.mbox).toBe("mailto:advisor@firm.in");
		expect(stmt.verb.id).toBe("http://adlnet.gov/expapi/verbs/passed");
		expect(stmt.result.score.scaled).toBe(0.88);
		expect(stmt.result.duration).toBe("PT60M");
		expect(stmt.context.extensions["https://academy.fintekpro.com/xapi/ext/ce-hours"]).toBe(4);
	});

	it("parses B2B CSV bulk rosters with quoting, deduplication, and invalid row rejection", () => {
		const csv = [
			"email,full_name,department",
			'riya@firm.in,"Mehta, Riya",Wealth',
			"RIYA@firm.in,Duplicate Entry,Wealth",
			"bad-email,Invalid User,Ops",
			"karan@firm.in,Karan Shah,Compliance",
		].join("\n");

		const parsed = parseB2bSeatRosterCsv(csv);
		expect(parsed.validRows).toHaveLength(2);
		expect(parsed.validRows[0]).toEqual({
			email: "riya@firm.in",
			fullName: "Mehta, Riya",
			department: "Wealth",
		});
		expect(parsed.duplicateCount).toBe(1);
		expect(parsed.rejectedRows).toHaveLength(1);
		expect(parsed.rejectedRows[0].reason).toBe("INVALID_EMAIL");
	});

	it("exposes smeGovernance and caseVignettes via getTrackBySlug without reordering tracks", async () => {
		const cfa = await academyTracksService.getTrackBySlug("cfa");
		expect(cfa).not.toBeNull();
		expect(cfa?.smeGovernance?.freshnessStatus).toBeDefined();
		expect(cfa?.caseVignettes?.length).toBeGreaterThanOrEqual(1);
		expect(cfa?.caseVignettes?.[0].questions.length).toBeGreaterThanOrEqual(3);

		const icsi = await academyTracksService.getTrackBySlug("ce-icsi-lodr-rpt-pit");
		expect(icsi).not.toBeNull();
		expect(icsi?.smeGovernance?.reviewedBy).toContain("Corporate Law");
		expect(icsi?.caseVignettes?.length).toBeGreaterThanOrEqual(1);
	});
});
