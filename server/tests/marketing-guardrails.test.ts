import { describe, expect, it } from "vitest";
import {
	computePhoneHash,
	computeRecipientDispatchHash,
	deduplicateUnifiedAudience,
	evaluateRecipientEligibility,
	getNextIstAllowedWindow,
	isWithinIstQuietHours,
	normalizePhoneLast10,
} from "../core/marketing-guardrails";

describe("marketing-guardrails core engine", () => {
	it("evaluates IST quiet hours accurately across UTC boundaries", () => {
		// 02:05 IST == 20:35 UTC prev day -> quiet
		const at0205Ist = new Date("2027-01-01T20:35:00.000Z");
		expect(isWithinIstQuietHours(at0205Ist)).toBe(true);
		expect(getNextIstAllowedWindow(at0205Ist).toISOString()).toBe(
			"2027-01-02T03:30:00.000Z", // 09:00 IST on 2027-01-02
		);

		// 08:59 IST == 03:29 UTC -> quiet -> 09:00 IST same day
		const at0859Ist = new Date("2027-01-02T03:29:00.000Z");
		expect(isWithinIstQuietHours(at0859Ist)).toBe(true);
		expect(getNextIstAllowedWindow(at0859Ist).toISOString()).toBe(
			"2027-01-02T03:30:00.000Z",
		);

		// 09:00 IST == 03:30 UTC -> allowed
		const at0900Ist = new Date("2027-01-02T03:30:00.000Z");
		expect(isWithinIstQuietHours(at0900Ist)).toBe(false);
		expect(getNextIstAllowedWindow(at0900Ist).toISOString()).toBe(
			"2027-01-02T03:30:00.000Z",
		);

		// 20:59 IST == 15:29 UTC -> allowed
		const at2059Ist = new Date("2027-01-02T15:29:00.000Z");
		expect(isWithinIstQuietHours(at2059Ist)).toBe(false);

		// 21:00 IST == 15:30 UTC -> quiet -> 09:00 IST next day
		const at2100Ist = new Date("2027-01-02T15:30:00.000Z");
		expect(isWithinIstQuietHours(at2100Ist)).toBe(true);
		expect(getNextIstAllowedWindow(at2100Ist).toISOString()).toBe(
			"2027-01-03T03:30:00.000Z",
		);
	});

	it("produces deterministic zero-PII SHA-256 hashes and rejects masked numbers", () => {
		expect(normalizePhoneLast10("+91 98765-43210")).toBe("9876543210");
		expect(normalizePhoneLast10("+XXXX XXXX 3210")).toBe("");
		expect(computePhoneHash("+919876543210")).toBe(
			computePhoneHash("9876543210"),
		);
		expect(computePhoneHash("+919876543210")).not.toContain("9876543210");
		expect(
			computeRecipientDispatchHash(
				"whatsapp",
				"fintekpro_festival_greeting",
				"+91 9876543210",
			),
		).toBe(
			computeRecipientDispatchHash(
				"whatsapp",
				"fintekpro_festival_greeting",
				"9876543210",
			),
		);
	});

	it("enforces unreachable, opt-out, 24h duplicate, and 7d weekly frequency cap", () => {
		const optedOutPhone = "9800000001";
		const dup24hPhone = "9800000002";
		const cappedPhone = "9800000003";
		const freshPhone = "9800000004";

		const result = evaluateRecipientEligibility({
			channel: "whatsapp",
			templateKey: "new_year_2027",
			recipients: [
				{ id: "r1", phone: "+XXXX XXXX 1111" }, // unreachable
				{ id: "r2", phone: optedOutPhone }, // opted out
				{ id: "r3", phone: dup24hPhone }, // sent same template in 24h
				{ id: "r4", phone: cappedPhone }, // hit weekly cap of 2
				{ id: "r5", phone: freshPhone }, // eligible
				{ id: "r6", phone: `+91 ${freshPhone}` }, // in-batch duplicate
			],
			optedOutHashes: new Set([computePhoneHash(optedOutPhone)]),
			recent24hDispatchHashes: new Set([
				computeRecipientDispatchHash("whatsapp", "new_year_2027", dup24hPhone),
			]),
			recent7dContactSendCounts: new Map([
				[computePhoneHash(cappedPhone), 2],
			]),
			maxWeeklyPerContact: 2,
		});

		expect(result.eligible.map((r) => r.id)).toEqual(["r5"]);
		expect(result.skippedUnreachable).toBe(1);
		expect(result.skippedOptOuts).toBe(1);
		expect(result.skippedDuplicates24h).toBe(2); // r3 + in-batch r6
		expect(result.skippedFrequencyCap).toBe(1);

		// forceResend bypasses 24h/frequency cap ONLY — never opt-out or unreachable
		const forced = evaluateRecipientEligibility({
			channel: "whatsapp",
			templateKey: "new_year_2027",
			recipients: [
				{ id: "r2", phone: optedOutPhone },
				{ id: "r3", phone: dup24hPhone },
				{ id: "r4", phone: cappedPhone },
			],
			optedOutHashes: new Set([computePhoneHash(optedOutPhone)]),
			recent24hDispatchHashes: new Set([
				computeRecipientDispatchHash("whatsapp", "new_year_2027", dup24hPhone),
			]),
			recent7dContactSendCounts: new Map([
				[computePhoneHash(cappedPhone), 2],
			]),
			forceResend: true,
		});

		expect(forced.eligible.map((r) => r.id)).toEqual(["r3", "r4"]);
		expect(forced.skippedOptOuts).toBe(1);
	});

	it("deduplicates 36 hand-picked agent_leads (with household shared phone) + 51 prospect_clients (16 dupes) + 45 prospect_leads to 116", () => {
		const agentLeads = Array.from({ length: 36 }, (_, i) => ({
			id: `al-${i}`,
			name: `Referral ${i}`,
			email: `ref${i}@example.com`,
			phone: i === 1 ? "9800000000" : `980000${String(i).padStart(4, "0")}`,
			origin: "agent_lead" as const,
		}));
		const uniqueProspects = Array.from({ length: 35 }, (_, i) => ({
			id: `pc-${i}`,
			name: `Bank ${i}`,
			email: null,
			phone: null,
			origin: "prospect_client" as const,
		}));
		const dupProspects = Array.from({ length: 16 }, (_, i) => ({
			id: `pc-dup-${i}`,
			name: `Bank ${i % 4}`,
			email: null,
			phone: null,
			origin: "prospect_client" as const,
		}));
		const b2bLeads = Array.from({ length: 45 }, (_, i) => ({
			id: `pl-${i}`,
			name: `Corp ${i}`,
			email: `corp${i}@example.com`,
			phone: `91960000${String(i).padStart(4, "0")}`,
			origin: "prospect_lead" as const,
		}));

		const unified = deduplicateUnifiedAudience([
			...agentLeads,
			...uniqueProspects,
			...dupProspects,
			...b2bLeads,
		]);
		expect(unified).toHaveLength(116);
		expect(unified.filter((u) => u.origin === "agent_lead")).toHaveLength(36);
	});
});
