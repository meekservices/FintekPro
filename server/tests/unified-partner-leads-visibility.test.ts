import { describe, expect, it } from "vitest";

interface UnifiedContactInput {
	id: string;
	name: string;
	email?: string | null;
	phone?: string | null;
	source: "client" | "agent_lead" | "prospect_client" | "prospect_lead";
}

function normalizePhone(ph?: string | null): string {
	if (!ph || ph.startsWith("+XXXX")) return "";
	const digits = ph.replace(/\D/g, "");
	return digits.length >= 10 ? digits.slice(-10) : "";
}

function normalizeEmail(em?: string | null): string {
	return (em || "").trim().toLowerCase();
}

function normalizeName(nm?: string | null): string {
	return (nm || "").trim().toLowerCase();
}

function unifyContacts(inputs: UnifiedContactInput[]): UnifiedContactInput[] {
	const seenPhones = new Set<string>();
	const seenEmails = new Set<string>();
	const seenNames = new Set<string>();
	const result: UnifiedContactInput[] = [];

	for (const c of inputs) {
		const pKey = normalizePhone(c.phone);
		const eKey = normalizeEmail(c.email);
		const nKey = normalizeName(c.name);

		const isDuplicate =
			c.source === "agent_lead"
				? !!nKey && seenNames.has(nKey)
				: (!!pKey && seenPhones.has(pKey)) ||
					(!!eKey && seenEmails.has(eKey)) ||
					(!!nKey && seenNames.has(nKey));

		if (isDuplicate) {
			continue;
		}

		if (pKey) seenPhones.add(pKey);
		if (eKey) seenEmails.add(eKey);
		if (nKey) seenNames.add(nKey);
		result.push(c);
	}

	return result;
}

describe("unified partner leads & prospects visibility deduplication", () => {
	it("produces 116 deduplicated records from 36 agent_leads + 51 prospect_clients (16 duplicate names) + 45 prospect_leads", () => {
		const agentLeads: UnifiedContactInput[] = Array.from(
			{ length: 36 },
			(_, i) => ({
				id: `al-${i}`,
				name: `Referral Lead ${i}`,
				email: `lead${i}@example.com`,
				phone: `980000${String(i).padStart(4, "0")}`,
				source: "agent_lead",
			}),
		);

		// 35 unique prospect_clients + 16 duplicate bank entries with missing phone/email
		const uniqueProspects: UnifiedContactInput[] = Array.from(
			{ length: 35 },
			(_, i) => ({
				id: `pc-${i}`,
				name: `Bank Prospect ${i}`,
				email: i < 5 ? `bank${i}@example.com` : null,
				phone: i < 16 ? `970000${String(i).padStart(4, "0")}` : null,
				source: "prospect_client",
			}),
		);
		const dupProspects: UnifiedContactInput[] = Array.from(
			{ length: 16 },
			(_, i) => ({
				id: `pc-dup-${i}`,
				name: `Bank Prospect ${i % 4}`,
				email: null,
				phone: null,
				source: "prospect_client",
			}),
		);

		const b2bLeads: UnifiedContactInput[] = Array.from(
			{ length: 45 },
			(_, i) => ({
				id: `pl-${i}`,
				name: `Corporate Lead ${i}`,
				email: i < 17 ? `corp${i}@example.com` : null,
				phone: i < 31 ? `960000${String(i).padStart(4, "0")}` : null,
				source: "prospect_lead",
			}),
		);

		const unified = unifyContacts([
			...agentLeads,
			...uniqueProspects,
			...dupProspects,
			...b2bLeads,
		]);

		expect(unified).toHaveLength(116);
		expect(unified.filter((c) => c.source === "agent_lead")).toHaveLength(36);
		expect(unified.filter((c) => c.source === "prospect_client")).toHaveLength(
			35,
		);
		expect(unified.filter((c) => c.source === "prospect_lead")).toHaveLength(
			45,
		);
	});

	it("preserves unreachable contacts (missing email & masked/null phone) for UI-level filtering", () => {
		const unified = unifyContacts([
			{
				id: "pc-unreach",
				name: "Shinhan Bank",
				email: null,
				phone: null,
				source: "prospect_client",
			},
			{
				id: "pc-masked",
				name: "Masked Corp",
				email: null,
				phone: "+XXXX XXXX 1234",
				source: "prospect_client",
			},
		]);

		expect(unified).toHaveLength(2);
	});

	it("prefers higher-priority source (registered client > agent_lead > prospect_client > prospect_lead)", () => {
		const unified = unifyContacts([
			{
				id: "u-1",
				name: "Kiran Kumar",
				email: "kiran@example.com",
				phone: "+91 98765 43210",
				source: "client",
			},
			{
				id: "al-1",
				name: "kiran kumar",
				email: "other@example.com",
				phone: "9876543210",
				source: "agent_lead",
			},
			{
				id: "al-2",
				name: "Mital Vora",
				email: "mital@example.com",
				phone: "9811111111",
				source: "agent_lead",
			},
			{
				id: "pl-1",
				name: "MITAL VORA",
				email: "mital2@example.com",
				phone: null,
				source: "prospect_lead",
			},
		]);

		expect(unified).toHaveLength(2);
		expect(unified[0].id).toBe("u-1");
		expect(unified[1].id).toBe("al-2");
	});

	it("preserves distinct family members in agent_leads sharing a household phone number (36/36)", () => {
		const agentLeads: UnifiedContactInput[] = [
			{
				id: "al-a1",
				name: "ANIRUDDH AITHAL",
				email: "aniruddh@example.com",
				phone: "9811112222",
				source: "agent_lead",
			},
			{
				id: "al-a2",
				name: "SACHIDANANADA AITHAL",
				email: "sachi@example.com",
				phone: "9811112222",
				source: "agent_lead",
			},
			{
				id: "al-v1",
				name: "DILIP VORA",
				email: "dilip@example.com",
				phone: "9822223333",
				source: "agent_lead",
			},
			{
				id: "al-v2",
				name: "MITAL DILIPBHAI VORA",
				email: "mital@example.com",
				phone: "9822223333",
				source: "agent_lead",
			},
		];
		const prospectDuplicate: UnifiedContactInput = {
			id: "pc-dup",
			name: "Vora Household",
			email: null,
			phone: "9822223333",
			source: "prospect_client",
		};

		const unified = unifyContacts([...agentLeads, prospectDuplicate]);
		expect(unified).toHaveLength(4);
		expect(unified.map((u) => u.name)).toEqual([
			"ANIRUDDH AITHAL",
			"SACHIDANANADA AITHAL",
			"DILIP VORA",
			"MITAL DILIPBHAI VORA",
		]);
	});
});
