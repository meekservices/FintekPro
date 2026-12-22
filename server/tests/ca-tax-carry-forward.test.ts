import { describe, expect, it } from "vitest";
import {
	CA_CF_ENGINE_VERSION,
	CarryForwardEngineError,
	addMonthsClamped,
	classifyDisposal,
	computeDisposalInr,
	computeIndiaLongTermDate,
	deriveIndianFinancialYear,
	nextLotStatus,
	resolveOwnerTrack,
	rule115RateDateFor,
} from "../core/ca-carry-forward-engine";
import {
	createCarryForwardItemSchema,
	createForeignLotSchema,
	taxMemoryOwnerSchema,
} from "@shared/ca-tax-carry-forward-validation";
import {
	maskAccountNumber,
	toLotDto,
} from "../services/ca-tax-carry-forward-service";
import type { CaClientForeignLot } from "@shared/schema/ca-tax-carry-forward";

describe("PAN-Type-Aware Track Resolution (resolveOwnerTrack)", () => {
	const cases: Array<{
		pan: string;
		code: string;
		track: "INDIVIDUAL_HUF" | "NON_INDIVIDUAL";
		expectRsu: boolean;
		expectMatCredit: boolean;
		expectScheduleFaTab: boolean;
	}> = [
		{ pan: "AAAPA1234A", code: "P", track: "INDIVIDUAL_HUF", expectRsu: true, expectMatCredit: false, expectScheduleFaTab: true },
		{ pan: "AAAHA1234B", code: "H", track: "INDIVIDUAL_HUF", expectRsu: false, expectMatCredit: false, expectScheduleFaTab: true },
		{ pan: "AAACA1234C", code: "C", track: "NON_INDIVIDUAL", expectRsu: false, expectMatCredit: true, expectScheduleFaTab: false },
		{ pan: "AAAFA1234D", code: "F", track: "NON_INDIVIDUAL", expectRsu: false, expectMatCredit: false, expectScheduleFaTab: false },
		{ pan: "AAATA1234E", code: "T", track: "NON_INDIVIDUAL", expectRsu: false, expectMatCredit: false, expectScheduleFaTab: false },
		{ pan: "AAAAA1234F", code: "A", track: "NON_INDIVIDUAL", expectRsu: false, expectMatCredit: false, expectScheduleFaTab: false },
		{ pan: "AAABA1234G", code: "B", track: "NON_INDIVIDUAL", expectRsu: false, expectMatCredit: false, expectScheduleFaTab: false },
		{ pan: "AAALA1234H", code: "L", track: "NON_INDIVIDUAL", expectRsu: false, expectMatCredit: false, expectScheduleFaTab: false },
		{ pan: "AAAJA1234J", code: "J", track: "NON_INDIVIDUAL", expectRsu: false, expectMatCredit: false, expectScheduleFaTab: false },
		{ pan: "AAAGA1234K", code: "G", track: "NON_INDIVIDUAL", expectRsu: false, expectMatCredit: false, expectScheduleFaTab: false },
	];

	for (const tc of cases) {
		it(`maps PAN code '${tc.code}' to ${tc.track} with correct permissions`, () => {
			const out = resolveOwnerTrack(tc.pan);
			expect(out.engine_version).toBe(CA_CF_ENGINE_VERSION);
			expect(out.result.panEntityCode).toBe(tc.code);
			expect(out.result.ownerTrack).toBe(tc.track);
			expect(out.result.allowedLotTypes.includes("RSU")).toBe(tc.expectRsu);
			expect(out.result.allowedItemTypes.includes("MAT_CREDIT")).toBe(
				tc.expectMatCredit,
			);
			expect(out.result.defaultTabs.includes("schedule_fa")).toBe(
				tc.expectScheduleFaTab,
			);
			expect(out.inputs).not.toHaveProperty("pan");
		});
	}

	it("gives Firm/LLP (F) partner remuneration and Trust (T) s.11(2) categories", () => {
		const firm = resolveOwnerTrack("AAAFA1234D").result;
		expect(firm.allowedItemTypes).toContain("PARTNER_REMUNERATION_NOTE");
		expect(firm.allowedItemTypes).not.toContain("ACCUMULATED_INCOME_11_2");

		const trust = resolveOwnerTrack("AAATA1234E").result;
		expect(trust.allowedItemTypes).toContain("ACCUMULATED_INCOME_11_2");
		expect(trust.allowedItemTypes).not.toContain("MAT_CREDIT");
	});

	it("throws PAN_TYPE_UNSUPPORTED for invalid or unknown entity codes", () => {
		expect(() => resolveOwnerTrack("AAAXA1234A")).toThrow(
			CarryForwardEngineError,
		);
		expect(() => resolveOwnerTrack("SHORT")).toThrow(CarryForwardEngineError);
	});
});

describe("Tax Memory Owner Union & Zod Validation", () => {
	it("accepts strictly individual or strictly company owner", () => {
		expect(
			taxMemoryOwnerSchema.safeParse({
				ownerType: "individual",
				individualClientId: "ind-1",
			}).success,
		).toBe(true);

		expect(
			taxMemoryOwnerSchema.safeParse({
				ownerType: "company",
				companyEntityId: "co-1",
			}).success,
		).toBe(true);
	});

	it("rejects both FKs, neither FK, and mismatched FK", () => {
		expect(
			taxMemoryOwnerSchema.safeParse({
				ownerType: "individual",
				individualClientId: "ind-1",
				companyEntityId: "co-1",
			}).success,
		).toBe(false);

		expect(
			taxMemoryOwnerSchema.safeParse({
				ownerType: "individual",
			}).success,
		).toBe(false);

		expect(
			taxMemoryOwnerSchema.safeParse({
				ownerType: "company",
				individualClientId: "ind-1",
			}).success,
		).toBe(false);
	});

	it("rejects disallowed assetClass / category pairs against track matrix", () => {
		const lotParsed = createForeignLotSchema.parse({
			assetClass: "RSU",
			symbol: "PANW",
			issuerName: "Palo Alto Networks",
			custodianName: "E*TRADE",
			qtyAcquired: 10,
			acquisitionDate: "2024-05-01",
			acquisitionFmvPerShareFx: 150,
			acquisitionFxRate: 83.5,
		});
		const companyProfile = resolveOwnerTrack("AAACA1234C").result;
		const hufProfile = resolveOwnerTrack("AAAHA1234B").result;
		expect(companyProfile.allowedLotTypes).not.toContain(lotParsed.assetClass);
		expect(hufProfile.allowedLotTypes).not.toContain(lotParsed.assetClass);

		const matParsed = createCarryForwardItemSchema.parse({
			originTaxYear: "FY 2025-26",
			targetTaxYear: "FY 2026-27",
			category: "MAT_CREDIT",
			title: "MAT Credit 115JAA",
		});
		const indProfile = resolveOwnerTrack("AAAPA1234A").result;
		expect(indProfile.allowedItemTypes).not.toContain(matParsed.category);
		expect(companyProfile.allowedItemTypes).toContain(matParsed.category);
	});
});

describe("Pure Carry-Forward Engine — Anchor Test Vectors", () => {
	it("classifies 14 shs vested 2024-05-01, sold 2026-02-26 as ST (ignores US Long label)", () => {
		const res = classifyDisposal(
			{ assetClass: "RSU", acquisitionDate: "2024-05-01" },
			"2026-02-26",
		);
		expect(res.result.indiaTerm).toBe("ST");
		expect(res.result.indiaLongTermDate).toBe("2026-05-02");
		expect(res.engine_version).toBe(CA_CF_ENGINE_VERSION);
	});

	it("classifies 10 shs vested 2023-12-20, sold 2026-03-03 as LT", () => {
		const res = classifyDisposal(
			{ assetClass: "RSU", acquisitionDate: "2023-12-20" },
			"2026-03-03",
		);
		expect(res.result.indiaTerm).toBe("LT");
		expect(res.result.indiaLongTermDate).toBe("2025-12-21");
	});

	it("computes ESPP lot bought 2025-02-28 india_long_term_date = 2027-03-01", () => {
		const res = computeIndiaLongTermDate("ESPP", "2025-02-28");
		expect(res.result).toBe("2027-03-01");
	});

	it("clamps calendar months cleanly on leap days and month ends", () => {
		expect(addMonthsClamped("2024-01-31", 1)).toBe("2024-02-29");
		expect(addMonthsClamped("2024-02-29", 24)).toBe("2026-02-28");
	});

	it("computes Rule 115 TTBR reference date and Indian Financial Year", () => {
		expect(rule115RateDateFor("2026-01-15").result).toBe("2025-12-31");
		expect(rule115RateDateFor("2026-03-03").result).toBe("2026-02-28");
		expect(deriveIndianFinancialYear("2026-03-31")).toBe("FY 2025-26");
		expect(deriveIndianFinancialYear("2026-04-01")).toBe("FY 2026-27");
	});

	it("computes INR disposal gain and lifecycle status deterministically", () => {
		const calc = computeDisposalInr(
			{
				assetClass: "RSU",
				acquisitionDate: "2023-12-20",
				qtyAcquired: 10,
				acquisitionCostInr: 120000,
				acquisitionFmvPerShareFx: 145,
				acquisitionFxRate: 82.7586,
			},
			{
				saleDate: "2026-03-03",
				qty: 4,
				proceedsFx: 620,
			},
			90,
		);
		expect(calc.result.proceedsInr).toBe(55800);
		expect(calc.result.costInr).toBe(48000);
		expect(calc.result.gainInr).toBe(7800);
		expect(calc.result.indiaTerm).toBe("LT");
		expect(calc.result.taxYear).toBe("FY 2025-26");
		expect(calc.result.rule115RateDate).toBe("2026-02-28");
		expect(calc.steps.length).toBeGreaterThan(0);

		expect(nextLotStatus(10, 10)).toBe("OPEN");
		expect(nextLotStatus(10, 6)).toBe("PARTIAL");
		expect(nextLotStatus(10, 0)).toBe("CLOSED");
	});
});

describe("Masking & Zero-Leak DTO Projection", () => {
	it("masks custodian account numbers and strips encrypted fields from DTO", () => {
		expect(maskAccountNumber("111985822")).toBe("***5822");
		expect(maskAccountNumber("12")).toBe("***2");
		expect(maskAccountNumber("")).toBeNull();

		const row: CaClientForeignLot = {
			id: "lot-1",
			caPartnerId: "partner-1",
			ownerTrack: "INDIVIDUAL_HUF",
			panEntityCode: "P",
			individualClientId: "ind-1",
			companyEntityId: null,
			assetClass: "PURCHASE",
			symbol: "AVGO",
			issuerName: "Broadcom Inc.",
			countryIso: "USA",
			custodianName: "Alpaca",
			custodianAccountEncrypted: "ivhex:taghex:cipherhex",
			custodianAccountMasked: "***5822",
			grantId: null,
			lotRef: null,
			qtyAcquired: "0.693449868",
			qtyOpen: "0.693449868",
			acquisitionDate: "2025-12-10",
			acquisitionFmvPerShareFx: "340.000000",
			currency: "USD",
			acquisitionFxRate: "89.500000",
			acquisitionCostInr: "21102.00",
			perquisiteTaxedInr: "0.00",
			perquisiteFy: null,
			indiaLongTermDate: "2027-12-11",
			status: "OPEN",
			sourceWorkingPaperId: null,
			notes: null,
			idempotencyKey: "k1",
			engineVersion: CA_CF_ENGINE_VERSION,
			source: "api",
			createdAt: new Date("2026-12-22T00:00:00.000Z"),
			updatedAt: new Date("2026-12-22T00:00:00.000Z"),
		};

		const dto = toLotDto(row);
		expect(dto.custodianAccountMasked).toBe("***5822");
		expect(dto).not.toHaveProperty("custodianAccountEncrypted");
		expect(JSON.stringify(dto)).not.toContain("cipherhex");
		expect(JSON.stringify(dto)).not.toContain("111985822");
	});
});
