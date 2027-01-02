import { describe, expect, it } from "vitest";
import {
	normalizeEmailAddress,
	runDirectorContactPipeline,
} from "../services/director-contact-logic";
import { mcaService } from "../services/mca-service";
import { getBatchEnrichContactsStatus } from "../services/prospect-contact-enricher";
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

describe("MCA nested master data & async batch enrich status", () => {
	it("extracts email_id and directors/designated_partners from nested company_master_data and llp_master_data", () => {
		const transform = (
			mcaService as unknown as {
				transformMCAResponse: (
					masterData: Record<string, unknown>,
					fullData: Record<string, unknown>,
				) => {
					emailId?: string;
					paidUpCapital: number;
					directors: Array<{ din: string; name: string }>;
				};
			}
		).transformMCAResponse.bind(mcaService);

		const corp = transform(
			{
				cin: "U55204KA2006PTC039562",
				company_name: "ABC International Pvt Ltd",
				email_id: "info@abcinternational.in",
				paid_up_capital: "10,00,000",
			},
			{
				"directors/signatory_details": [
					{ "din/pan": "01234567", name: "Ramesh Rao", designation: "Director" },
				],
			},
		);
		expect(corp.emailId).toBe("info@abcinternational.in");
		expect(corp.paidUpCapital).toBe(1000000);
		expect(corp.directors).toHaveLength(1);

		const llp = transform(
			{
				cin: "ADA-3235",
				company_name: "Sample Advisory LLP",
			},
			{
				llp_master_data: { email_id: "partners@samplellp.in" },
				designated_partners: [
					{ din: "07654321", name: "Priya Nair", designation: "Designated Partner" },
				],
			},
		);
		expect(llp.emailId).toBe("partners@samplellp.in");
		expect(llp.directors[0].name).toBe("Priya Nair");
	});

	it("returns idle async batch enrich status snapshot before any run", () => {
		const status = getBatchEnrichContactsStatus("unseen-agent-id");
		expect(status.status).toBe("idle");
		expect(status.total).toBe(0);
		expect(status.engine_version).toContain("prospect-contact-enricher");
	});
});
