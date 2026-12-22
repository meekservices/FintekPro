import { describe, it, expect, vi } from "vitest";
import { classifyPanEntity } from "@shared/pan-entity-classifier";
import { CashfreePANService } from "../services/cashfree-pan-service";
import * as sandboxConfig from "../utils/sandbox-config";
import {
	caIndividualClientService,
	deriveFinancialYear,
	hashConsentToken,
	hashPan,
	maskPan,
	validateIndividualPan,
	verifyPanLast4,
} from "../services/ca-individual-client-service";

describe("PAN Entity Classifier — Auto-Detection Matrix", () => {
	it("detects Individual (P) with ITR-1..4 and DPDP individual consent", () => {
		const res = classifyPanEntity("abcpe1234f");
		expect(res.valid).toBe(true);
		expect(res.entityCode).toBe("P");
		expect(res.broadCategory).toBe("INDIVIDUAL");
		expect(res.workflowTrack).toBe("INDIVIDUAL_HUF");
		expect(res.taxpayerCategory).toBe("INDIVIDUAL");
		expect(res.eligibleItrForms).toEqual(["ITR-1", "ITR-2", "ITR-3", "ITR-4"]);
		expect(res.defaultItrForm).toBe("ITR-1");
		expect(res.consentPolicy).toBe("DPDP_INDIVIDUAL_CONSENT");
		expect(res.redirectToCompanyPortal).toBe(false);
		expect(res.engine_version).toBe("PAN_CLASSIFIER_V1.0");
	});

	it("detects HUF (H) and excludes ITR-1 with ITR-2 as default", () => {
		const res = classifyPanEntity("AAAHR1234K");
		expect(res.valid).toBe(true);
		expect(res.entityCode).toBe("H");
		expect(res.broadCategory).toBe("HUF");
		expect(res.workflowTrack).toBe("INDIVIDUAL_HUF");
		expect(res.taxpayerCategory).toBe("HUF");
		expect(res.eligibleItrForms).toEqual(["ITR-2", "ITR-3", "ITR-4"]);
		expect(res.eligibleItrForms).not.toContain("ITR-1");
		expect(res.defaultItrForm).toBe("ITR-2");
		expect(res.consentPolicy).toBe("DPDP_INDIVIDUAL_CONSENT");
	});

	it("detects Company (C) and routes to Company Compliance with ITR-6 & ROC/MCA", () => {
		const res = classifyPanEntity("AAACD1234E");
		expect(res.valid).toBe(true);
		expect(res.entityCode).toBe("C");
		expect(res.broadCategory).toBe("NON_INDIVIDUAL");
		expect(res.workflowTrack).toBe("COMPANY_COMPLIANCE");
		expect(res.eligibleItrForms).toEqual(["ITR-6"]);
		expect(res.defaultItrForm).toBe("ITR-6");
		expect(res.suggestedCompanyEntityTypes).toContain("PRIVATE_LIMITED");
		expect(res.defaultCompanyEntityType).toBe("PRIVATE_LIMITED");
		expect(res.applicableRegimes).toContain("ROC_MCA");
		expect(res.applicableRegimes).toContain("GST");
		expect(res.requiresCinOrLlpin).toBe(true);
		expect(res.consentPolicy).toBe("AUTHORIZED_SIGNATORY_DSC");
		expect(res.redirectToCompanyPortal).toBe(true);
	});

	it("detects Partnership Firm / LLP (F) and routes to ITR-5 with LLP default", () => {
		const res = classifyPanEntity("ABYFM7655C");
		expect(res.valid).toBe(true);
		expect(res.entityCode).toBe("F");
		expect(res.broadCategory).toBe("NON_INDIVIDUAL");
		expect(res.workflowTrack).toBe("COMPANY_COMPLIANCE");
		expect(res.defaultItrForm).toBe("ITR-5");
		expect(res.defaultCompanyEntityType).toBe("LLP");
		expect(res.suggestedCompanyEntityTypes).toEqual(["LLP", "PARTNERSHIP"]);
		expect(res.applicableRegimes).toContain("UDYAM_MSME");
	});

	it("detects Trust (T) and routes to ITR-7", () => {
		const res = classifyPanEntity("AAATN1234A");
		expect(res.valid).toBe(true);
		expect(res.entityCode).toBe("T");
		expect(res.broadCategory).toBe("NON_INDIVIDUAL");
		expect(res.defaultItrForm).toBe("ITR-7");
		expect(res.defaultCompanyEntityType).toBe("TRUST");
	});

	it("detects AOP (A) and BOI (B) as Non-Individual AOP_BOI", () => {
		const aop = classifyPanEntity("AAAAB1234C");
		const boi = classifyPanEntity("AAABZ5678D");
		expect(aop.broadCategory).toBe("NON_INDIVIDUAL");
		expect(aop.defaultCompanyEntityType).toBe("AOP_BOI");
		expect(boi.broadCategory).toBe("NON_INDIVIDUAL");
		expect(boi.defaultCompanyEntityType).toBe("AOP_BOI");
	});

	it("supports partial 4-character live preview before 10 chars are completed", () => {
		const partial = classifyPanEntity("AAAC");
		expect(partial.valid).toBe(false);
		expect(partial.formatComplete).toBe(false);
		expect(partial.partialDetected).toBe(true);
		expect(partial.entityCode).toBe("C");
		expect(partial.broadCategory).toBe("NON_INDIVIDUAL");
		expect(partial.workflowTrack).toBe("COMPANY_COMPLIANCE");
	});

	it("rejects invalid PAN formats and unrecognized 4th character codes", () => {
		const short = classifyPanEntity("ABC");
		expect(short.valid).toBe(false);
		expect(short.errorCode).toBe("INVALID_PAN_FORMAT");

		const unknown = classifyPanEntity("AAAXE1234F");
		expect(unknown.valid).toBe(false);
		expect(unknown.errorCode).toBe("UNKNOWN_ENTITY_CODE");
	});
});

describe("CA Individual Client Service — Pure Helpers & Guardrails", () => {
	it("validateIndividualPan accepts P and H, rejects C/F/T with redirect flag", () => {
		expect(validateIndividualPan("ABCPE1234F").valid).toBe(true);
		expect(validateIndividualPan("AAAHR1234K").valid).toBe(true);

		for (const nonInd of ["AAACD1234E", "ABYFM7655C", "AAATN1234A"]) {
			const res = validateIndividualPan(nonInd);
			expect(res.valid).toBe(false);
			expect(res.errorCode).toBe("NON_INDIVIDUAL_PAN");
			expect(res.redirectToCompanyPortal).toBe(true);
		}
	});

	it("masks PAN safely without exposing middle characters", () => {
		const masked = maskPan("ABCPE1234F");
		expect(masked).toBe("ABXXXXX4F");
		expect(masked).not.toContain("CPE123");
		expect(maskPan("abc")).toBe("***");
	});

	it("computes deterministic SHA-256 hashes for PAN and consent tokens", () => {
		expect(hashPan("abcpe1234f")).toBe(hashPan("  ABCPE1234F  "));
		expect(hashPan("ABCPE1234F")).toHaveLength(64);
		expect(hashConsentToken("ca_con_123")).toBe(hashConsentToken("ca_con_123"));
		expect(hashConsentToken("ca_con_123")).not.toBe(
			hashConsentToken("ca_con_456"),
		);
	});

	it("verifies last 4 characters of PAN case-insensitively", () => {
		expect(verifyPanLast4("ABCPE1234F", "234f")).toBe(true);
		expect(verifyPanLast4("ABCPE1234F", "9999")).toBe(false);
		expect(verifyPanLast4("ABCPE1234F", "34F")).toBe(false);
	});

	it("derives Financial Year deterministically from Assessment Year", () => {
		expect(deriveFinancialYear("2026-27")).toBe("2025-26");
		expect(deriveFinancialYear("2025-26")).toBe("2024-25");
		expect(() => deriveFinancialYear("2026-28")).toThrow();
		expect(() => deriveFinancialYear("2026")).toThrow();
	});

	it("degrades gracefully when live PAN verification credentials are absent", async () => {
		const cfSpy = vi
			.spyOn(CashfreePANService, "hasVerificationCredentials")
			.mockReturnValue(false);
		const sbSpy = vi
			.spyOn(sandboxConfig, "hasSandboxCredentials")
			.mockReturnValue(false);

		try {
			const res = await caIndividualClientService.verifyIndividualPanWithFallback(
				"ABCPE1234F",
				"Rajesh Kumar",
			);
			expect(res.verified).toBe(false);
			expect(res.status).toBe("format_valid_unverified");
			expect(res.source).toBe("format_only");
			expect(res.warning).toBeTruthy();
		} finally {
			cfSpy.mockRestore();
			sbSpy.mockRestore();
		}
	});
});
