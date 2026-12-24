import { describe, it, expect } from "vitest";
import {
	buildDeterministicCapitalGainsExport,
	issueCapitalGainsConsentToken,
	issueTaxLegalSsoTicket,
	maskPanForBridge,
	signTaxLegalBridgePayload,
	verifyCapitalGainsConsentToken,
	verifyTaxLegalBridgeSignature,
} from "../core/taxlegal-consent-bridge-engine";

describe("TaxLegal Consent Bridge Engine (Stage 2)", () => {
	const secret = "test-bridge-secret-32-chars-minimum";

	it("signs and verifies HMAC-SHA256 bridge payloads and blocks replay/tampering", () => {
		const ts = String(Math.floor(Date.now() / 1000));
		const body = JSON.stringify({ identifier: "ca@fintekpro.com" });
		const sig = signTaxLegalBridgePayload(ts, body, secret);
		expect(verifyTaxLegalBridgeSignature(ts, sig, body, secret)).toBe(true);
		expect(verifyTaxLegalBridgeSignature(ts, sig, body + "x", secret)).toBe(false);
		expect(verifyTaxLegalBridgeSignature(String(Number(ts) - 600), sig, body, secret)).toBe(false);
	});

	it("issues and verifies TLCG consent tokens without exposing raw PAN", () => {
		const masked = maskPanForBridge("ABCDE1234F");
		expect(masked).toBe("XXXXX1234F");
		const { token } = issueCapitalGainsConsentToken(
			{ userId: "u1", maskedPan: masked, assessmentYear: "2026-27" },
			secret,
		);
		expect(token.startsWith("TLCG-")).toBe(true);
		const verified = verifyCapitalGainsConsentToken(token, secret);
		expect(verified?.userId).toBe("u1");
		expect(verified?.maskedPan).toBe("XXXXX1234F");
		expect(verified?.scope).toBe("capital_gains_read_only");
		expect(verifyCapitalGainsConsentToken(token + "a", secret)).toBeNull();
	});

	it("issues TLSSO tickets and computes deterministic Sec 112A capital gains export", () => {
		const { ticket } = issueTaxLegalSsoTicket(
			{ fintekproUserId: "fp-1", email: "adv@firm.in", roles: ["advocate"] },
			secret,
		);
		expect(ticket.startsWith("TLSSO-")).toBe(true);

		const cg = buildDeterministicCapitalGainsExport({
			maskedPan: "XXXXX1234F",
			assessmentYear: "2026-27",
			stcg111aInr: 45_000,
			ltcg112aGrossInr: 200_000,
			grandfatheredCostAppliedInr: 50_000,
		});
		expect(cg.ltcg_112a_exempt_inr).toBe(125_000);
		expect(cg.ltcg_112a_inr).toBe(75_000);
		expect(cg.engine_version).toBe("taxlegal-consent-bridge-v1.0.0");
		expect(cg.intermediate_steps.length).toBe(4);
	});
});
