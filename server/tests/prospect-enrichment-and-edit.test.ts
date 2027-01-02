import { describe, expect, it } from "vitest";
import {
	normalizeEmailAddress,
	runDirectorContactPipeline,
} from "../services/director-contact-logic";
import {
	ProspectServiceError,
	parseCombinedContactCompany,
	parseProspectRouteId,
	validateEditEmail,
	validateEditPan,
	validateEditPhone,
} from "../services/unified-prospect-edit-service";

const NOW = new Date().toISOString();

describe("Director contact pipeline email + mobile support", () => {
	it("normalizes valid emails and rejects placeholders/invalid formats", () => {
		expect(normalizeEmailAddress("  Director@Acme.IN ")).toBe(
			"director@acme.in",
		);
		expect(normalizeEmailAddress("not-an-email")).toBeNull();
		expect(normalizeEmailAddress("demo@example.com")).toBeNull();
		expect(normalizeEmailAddress("N/A")).toBeNull();
		expect(normalizeEmailAddress("")).toBeNull();
	});

	it("preserves email-only directors when no mobile is returned", () => {
		const res = runDirectorContactPipeline(
			[
				{
					din: "D1",
					name: "Anita Rao",
					designation: "Managing Director",
					is_active: true,
					email: "anita@company.in",
				},
				{
					din: "D2",
					name: "No Contact",
					designation: "Director",
					is_active: true,
				},
			],
			NOW,
			"probe42",
		);

		expect(res.contacts).toHaveLength(1);
		expect(res.contacts[0]).toMatchObject({
			tier: "primary",
			name: "Anita Rao",
			mobile: null,
			email: "anita@company.in",
			source: "probe42",
		});
		expect(res.contactableDirectors).toBe(1);
	});

	it("prioritizes directors with both mobile and email over email-only directors", () => {
		const res = runDirectorContactPipeline(
			[
				{
					din: "D1",
					name: "Email Only MD",
					designation: "Managing Director",
					is_active: true,
					email: "md@company.in",
				},
				{
					din: "D2",
					name: "Reachable Director",
					designation: "Executive Director",
					is_active: true,
					mobile: "9876543210",
					email: "ed@company.in",
				},
			],
			NOW,
		);

		expect(res.contacts).toHaveLength(2);
		expect(res.contacts[0].name).toBe("Reachable Director");
		expect(res.contacts[0].mobile).toBe("+919876543210");
		expect(res.contacts[0].email).toBe("ed@company.in");
		expect(res.contacts[1].name).toBe("Email Only MD");
		expect(res.contacts[1].mobile).toBeNull();
		expect(res.contacts[1].email).toBe("md@company.in");
	});
});

describe("Unified prospect edit ID parsing and field validation", () => {
	it("parses raw, prospect_ and b2b_ prefixed route IDs cleanly", () => {
		expect(parseProspectRouteId("prospect_abc-123")).toEqual({
			cleanId: "abc-123",
			hint: "prospect_client",
			rawId: "prospect_abc-123",
		});
		expect(parseProspectRouteId("b2b_xyz-789")).toEqual({
			cleanId: "xyz-789",
			hint: "prospect_lead",
			rawId: "b2b_xyz-789",
		});
		expect(parseProspectRouteId("plain-uuid")).toEqual({
			cleanId: "plain-uuid",
			hint: null,
			rawId: "plain-uuid",
		});
	});

	it("splits combined contact + company display names accurately", () => {
		expect(
			parseCombinedContactCompany("Saumya Verma (Atrio Design Studio)"),
		).toEqual({
			contactName: "Saumya Verma",
			companyName: "Atrio Design Studio",
		});
		expect(parseCombinedContactCompany("Atrio Design Studio")).toBeNull();
	});

	it("validates email, phone, and PAN fields strictly and rejects masked +XXXX numbers", () => {
		expect(validateEditEmail("User@Corp.IN")).toBe("user@corp.in");
		expect(validateEditEmail("")).toBeNull();
		expect(validateEditEmail(undefined)).toBeUndefined();
		expect(() => validateEditEmail("invalid")).toThrow(ProspectServiceError);

		expect(validateEditPhone("9876543210")).toBe("+919876543210");
		expect(validateEditPhone("")).toBeNull();
		expect(() => validateEditPhone("+XXXX XXXX XXXX")).toThrow(
			ProspectServiceError,
		);
		expect(() => validateEditPhone("12345")).toThrow(ProspectServiceError);

		expect(validateEditPan("abcde1234f")).toBe("ABCDE1234F");
		expect(validateEditPan("")).toBeNull();
		expect(() => validateEditPan("BADPAN")).toThrow(ProspectServiceError);
	});
});
