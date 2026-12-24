import fs from "fs";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const selectMock = vi.fn();

vi.mock("../db", () => ({
	db: {
		select: (...args: unknown[]) => selectMock(...args),
	},
}));

import {
	assessmentYearToFinancialYear,
	buildDeterministicCapitalGainsExport,
	issueCapitalGainsConsentToken,
	issueTaxLegalSsoTicket,
	maskPanForBridge,
	signTaxLegalBridgePayload,
	verifyCapitalGainsConsentToken,
	verifyTaxLegalBridgeSignature,
} from "../core/taxlegal-consent-bridge-engine";
import { resolveConsentedClientCapitalGains } from "../services/taxlegal-consent-bridge-service";

function makeSelectChain(rows: unknown[]) {
	const promise = Promise.resolve(rows);
	return {
		from: () => ({
			where: () => {
				const thenable = Object.assign(promise, {
					orderBy: () => ({
						limit: () => promise,
					}),
					limit: () => promise,
				});
				return thenable;
			},
		}),
	};
}

describe("TaxLegal Consent Bridge Engine & Drizzle Service (Stage 2)", () => {
	const secret = "test-bridge-secret-32-chars-minimum";

	beforeEach(() => {
		selectMock.mockReset();
	});

	it("converts Indian assessment years to financial years deterministically including century rollover", () => {
		expect(assessmentYearToFinancialYear("2026-27")).toBe("2025-26");
		expect(assessmentYearToFinancialYear("2025-26")).toBe("2024-25");
		expect(assessmentYearToFinancialYear("2000-01")).toBe("1999-00");
		expect(() => assessmentYearToFinancialYear("2026-29")).toThrow(
			"INVALID_ASSESSMENT_YEAR",
		);
		expect(() => assessmentYearToFinancialYear("bad")).toThrow(
			"INVALID_ASSESSMENT_YEAR",
		);
	});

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
			dataSource: "capital_gains_reports",
			sourceRegistrars: ["kfintech", "cams"],
			recordCount: 2,
		});
		expect(cg.ltcg_112a_exempt_inr).toBe(125_000);
		expect(cg.ltcg_112a_inr).toBe(75_000);
		expect(cg.financial_year).toBe("2025-26");
		expect(cg.data_source).toBe("capital_gains_reports");
		expect(cg.engine_version).toBe("taxlegal-consent-bridge-v1.0.0");
		expect(cg.intermediate_steps.length).toBe(5);
	});

	it("hydrates Tier 1 capitalGainsReports across multiple registrars", async () => {
		selectMock.mockReturnValueOnce(
			makeSelectChain([
				{
					source: "cams",
					totalShortTermGains: "30000.00",
					totalLongTermGains: "100000.00",
					totalDividend: "4500.00",
					totalTdsDeducted: "450.00",
					reportData: { grandfatheredCostApplied: 20000 },
				},
				{
					source: "kfintech",
					totalShortTermGains: "15000.00",
					totalLongTermGains: "80000.00",
					totalDividend: "1500.00",
					totalTdsDeducted: "150.00",
					reportData: {},
				},
			]),
		);

		const res = await resolveConsentedClientCapitalGains({
			userId: "u1",
			maskedPan: "XXXXX1234F",
			assessmentYear: "2026-27",
			practitionerId: "ca-1",
		});
		expect(res.warning).toBeUndefined();
		expect(res.data.data_source).toBe("capital_gains_reports");
		expect(res.data.stcg_111a_inr).toBe(45_000);
		expect(res.data.ltcg_112a_exempt_inr).toBe(125_000);
		expect(res.data.ltcg_112a_inr).toBe(55_000);
		expect(res.data.dividend_inr).toBe(6_000);
		expect(res.data.tds_deducted_inr).toBe(600);
		expect(res.data.grandfathered_cost_applied_inr).toBe(20_000);
		expect(res.data.source_registrars).toEqual(["cams", "kfintech"]);
	});

	it("falls back to Tier 2 itrPrefilledForms when Tier 1 is empty", async () => {
		selectMock
			.mockReturnValueOnce(makeSelectChain([]))
			.mockReturnValueOnce(
				makeSelectChain([
					{
						incomeFromCapitalGains: {
							stcg111A: 12_000,
							ltcg112A: 150_000,
							grandfatheredCost: 10_000,
						},
						scheduleCG: null,
					},
				]),
			);

		const res = await resolveConsentedClientCapitalGains({
			userId: "u2",
			maskedPan: "XXXXX5678G",
			assessmentYear: "2026-27",
			practitionerId: "ca-1",
		});
		expect(res.data.data_source).toBe("itr_prefilled_forms");
		expect(res.data.stcg_111a_inr).toBe(12_000);
		expect(res.data.ltcg_112a_inr).toBe(25_000);
		expect(res.data.grandfathered_cost_applied_inr).toBe(10_000);
	});

	it("falls back to Tier 3 agentItrCases when Tiers 1 & 2 are empty", async () => {
		selectMock
			.mockReturnValueOnce(makeSelectChain([]))
			.mockReturnValueOnce(makeSelectChain([]))
			.mockReturnValueOnce(
				makeSelectChain([
					{
						capitalGainsStcg: "8000",
						capitalGainsLtcg: "140000",
						dividendIncome: "2000",
						tdsPaid: "200",
					},
				]),
			);

		const res = await resolveConsentedClientCapitalGains({
			userId: "u3",
			maskedPan: "XXXXX9999H",
			assessmentYear: "2026-27",
			practitionerId: "ca-1",
		});
		expect(res.data.data_source).toBe("agent_itr_cases");
		expect(res.data.stcg_111a_inr).toBe(8_000);
		expect(res.data.ltcg_112a_inr).toBe(15_000);
		expect(res.data.dividend_inr).toBe(2_000);
	});

	it("returns deterministic zero fallback with warning when no records exist", async () => {
		selectMock
			.mockReturnValueOnce(makeSelectChain([]))
			.mockReturnValueOnce(makeSelectChain([]))
			.mockReturnValueOnce(makeSelectChain([]));

		const res = await resolveConsentedClientCapitalGains({
			userId: "u4",
			maskedPan: "XXXXX0000Z",
			assessmentYear: "2026-27",
			practitionerId: "ca-1",
		});
		expect(res.data.data_source).toBe("none");
		expect(res.data.stcg_111a_inr).toBe(0);
		expect(res.data.ltcg_112a_inr).toBe(0);
		expect(res.warning).toContain("No realized capital gains records found");
	});

	it("keeps bridge route controller decoupled from direct DB access (GCR v1.0)", () => {
		const routeSrc = fs.readFileSync(
			path.resolve(__dirname, "../routes/taxlegal-bridge-routes.ts"),
			"utf8",
		);
		expect(routeSrc).not.toContain("../db");
	});
});
