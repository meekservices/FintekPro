import { describe, it, expect } from "vitest";
import {
	getJurisdictionProfile,
	listJurisdictions,
} from "../core/international/jurisdiction-registry";

describe("Multi-Jurisdiction Regulatory & Localization Registry", () => {
	it("registers all 7 institutional target corridors", () => {
		const codes = listJurisdictions().map((j) => j.code);
		expect(codes).toEqual(["IN", "IN-IFSC", "US", "GB", "EU", "SG", "AE"]);
	});

	it("enables RTL for UAE/MENA and preserves regulator & statutory retention metadata", () => {
		const uae = getJurisdictionProfile("AE", true);
		expect(uae.rtl).toBe(true);
		expect(uae.defaultCurrency).toBe("AED");
		expect(uae.statutoryRetentionYears).toBeGreaterThanOrEqual(7);

		const us = getJurisdictionProfile("us", true);
		expect(us.rtl).toBe(false);
		expect(us.defaultCurrency).toBe("USD");
		expect(us.regulator).toContain("SEC");
	});

	it("throws in strict mode for unknown jurisdictions and falls back to IN in non-strict mode", () => {
		expect(() => getJurisdictionProfile("XX", true)).toThrow(/UNSUPPORTED_JURISDICTION/);
		expect(getJurisdictionProfile("XX", false).code).toBe("IN");
	});
});
