import { describe, expect, it } from "vitest";
import {
	CA_BULK_IMPORT_ENGINE_VERSION,
	CA_BULK_IMPORT_MAX_ROWS,
	parseClientCsv,
	validateBulkClientRows,
} from "../core/ca-client-bulk-import-engine";
import { createClientRelationshipSchema } from "@shared/ca-client-onboarding-validation";
import {
	maskCompanyPan,
	sanitizeCompanyEntityDto,
} from "../services/ca-company-compliance-service";
import type { CaCompanyEntity } from "@shared/schema";

describe("Company Entity PAN Encryption & Safe DTO Projection", () => {
	it("masks PANs consistently and strips encryptedPan from outbound DTOs", () => {
		expect(maskCompanyPan("ABYFM7655C")).toBe("ABXXXXX5C");
		expect(maskCompanyPan("ABXXXXX5C")).toBe("ABXXXXX5C");
		expect(maskCompanyPan("AB")).toBe("***");

		const rawEntity: CaCompanyEntity = {
			id: "co-1",
			caPartnerId: "partner-1",
			clientUserId: null,
			entityType: "PRIVATE_LIMITED",
			legalName: "Acme FinTech Pvt Ltd",
			tradeName: null,
			cinOrLlpin: "U12345KA2024PTC000001",
			pan: "AAACA1234C",
			panHash: "deadbeef".repeat(8),
			encryptedPan: "iv:tag:ciphertext-secret",
			maskedPan: "AAXXXXX4C",
			tan: null,
			incorporationDate: null,
			registeredState: "Karnataka",
			registeredAddress: null,
			udyamNumber: null,
			udyamCategory: null,
			udyamNicCodes: [],
			ptecNumber: null,
			ptrcNumber: null,
			ptState: null,
			epfCode: null,
			esicCode: null,
			shopsEstabNumber: null,
			shopsEstabValidTill: null,
			tradeLicenseNumber: null,
			gstFilingScheme: "MONTHLY",
			isTaxAuditApplicable: false,
			managedByDesk: "CA_PRACTICE",
			isOwnCompany: false,
			status: "ACTIVE",
			authorizedSignatories: [],
			primaryBankDetails: null,
			certificateVault: [],
			source: "api",
			createdAt: new Date("2026-12-22T00:00:00.000Z"),
			updatedAt: new Date("2026-12-22T00:00:00.000Z"),
		};

		const dto = sanitizeCompanyEntityDto(rawEntity);
		expect(dto.pan).toBe("AAXXXXX4C");
		expect(dto.maskedPan).toBe("AAXXXXX4C");
		expect(dto).not.toHaveProperty("encryptedPan");
		expect(JSON.stringify(dto)).not.toContain("AAACA1234C");
		expect(JSON.stringify(dto)).not.toContain("ciphertext-secret");
	});
});

describe("Bulk Client CSV Import Engine", () => {
	it("parses RFC-4180 CSV with quoted commas and header aliases", () => {
		const csv = [
			"pan_number,legal_name,email,phone,state",
			'aaapa1234a,"Sharma, Aarav",aarav@example.com,9876543210,Maharashtra',
			"AAAHA1234B,Sharma HUF,,,Karnataka",
			'AAACA1234C,"Acme, Pvt Ltd",ops@acme.in,,Karnataka',
			"AAAFA1234D,Beta LLP,,,Delhi",
			"AAATA1234E,Gamma Trust,,,Tamil Nadu",
		].join("\n");

		const parsed = parseClientCsv(csv);
		expect(parsed.engine_version).toBe(CA_BULK_IMPORT_ENGINE_VERSION);
		expect(parsed.result).toHaveLength(5);
		expect(parsed.result[0].name).toBe("Sharma, Aarav");
		expect(parsed.result[2].name).toBe("Acme, Pvt Ltd");
		expect(parsed.result[0].mobile).toBe("9876543210");
	});

	it("classifies mixed P/H/C/F/T rows, detects intra-batch duplicates and invalid PANs", () => {
		const evaluated = validateBulkClientRows([
			{ rowNumber: 2, pan: "AAAPA1234A", name: "Aarav Sharma" },
			{ rowNumber: 3, pan: "AAAHA1234B", name: "Sharma HUF" },
			{ rowNumber: 4, pan: "AAACA1234C", name: "Acme Pvt Ltd" },
			{ rowNumber: 5, pan: "AAAFA1234D", name: "Beta LLP" },
			{ rowNumber: 6, pan: "AAATA1234E", name: "Gamma Trust" },
			{ rowNumber: 7, pan: "aaapa1234a", name: "Duplicate Aarav" },
			{ rowNumber: 8, pan: "INVALID", name: "Bad Pan Client" },
			{ rowNumber: 9, pan: "AAAPA5678F", name: "" },
		]);

		expect(evaluated.result.summary).toEqual({
			total: 8,
			ready: 5,
			invalid: 2,
			duplicateInBatch: 1,
			individualHufCount: 2,
			companyComplianceCount: 3,
		});
		expect(evaluated.result.rows[0].workflowTrack).toBe("INDIVIDUAL_HUF");
		expect(evaluated.result.rows[1].defaultItrForm).toBe("ITR-2");
		expect(evaluated.result.rows[2].workflowTrack).toBe("COMPANY_COMPLIANCE");
		expect(evaluated.result.rows[5].status).toBe("DUPLICATE_IN_BATCH");
		expect(evaluated.result.rows[5].issues[0]).not.toContain("AAAPA1234A");
		expect(evaluated.result.rows[6].status).toBe("INVALID");
		expect(evaluated.result.rows[7].status).toBe("INVALID");
	});

	it("rejects batches exceeding the 200-row safety cap", () => {
		const header = "pan,name";
		const rows = Array.from(
			{ length: CA_BULK_IMPORT_MAX_ROWS + 1 },
			(_, i) => `AAAPA${String(1000 + (i % 9000))}A,Client ${i}`,
		);
		expect(() => parseClientCsv([header, ...rows].join("\n"))).toThrow(
			/maximum limit/,
		);
	});
});

describe("Client Relationship Graph Validation", () => {
	it("accepts valid director/partner/family links", () => {
		expect(
			createClientRelationshipSchema.safeParse({
				fromType: "INDIVIDUAL",
				fromId: "ind-1",
				toType: "COMPANY",
				toId: "co-1",
				relationshipRole: "DIRECTOR",
				ownershipPercent: 50,
				dinOrDpin: "09876543",
			}).success,
		).toBe(true);
	});

	it("rejects self-links and out-of-range ownershipPercent", () => {
		expect(
			createClientRelationshipSchema.safeParse({
				fromType: "INDIVIDUAL",
				fromId: "ind-1",
				toType: "INDIVIDUAL",
				toId: "ind-1",
				relationshipRole: "SPOUSE",
			}).success,
		).toBe(false);

		expect(
			createClientRelationshipSchema.safeParse({
				fromType: "INDIVIDUAL",
				fromId: "ind-1",
				toType: "COMPANY",
				toId: "co-1",
				relationshipRole: "SHAREHOLDER",
				ownershipPercent: 120,
			}).success,
		).toBe(false);
	});
});
