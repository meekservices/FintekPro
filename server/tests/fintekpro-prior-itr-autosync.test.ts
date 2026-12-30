import { describe, it, expect } from "vitest";
import {
	FINTEKPRO_PRIOR_ITR_SYNC_ENGINE_VERSION,
	maskAadhaarInObject,
	rollForwardPriorItrDraftToTargetAy,
	synthesizeCbdtCompatiblePriorItrJson,
} from "../core/fintekpro-itr-prior-ay-sync-engine";
import { selectBridgeCandidateUsers } from "../services/taxlegal-consent-bridge-service";

describe("FintekPro Prior-Year ITR Auto-Sync & CBDT JSON Bridge Engine", () => {
	it("masks 12-digit Aadhaar strings recursively while preserving PAN/TAN/IFSC", () => {
		const out = maskAadhaarInObject({
			pan: "ABCDE1234F",
			aadhaarNumber: "1234 5678 9012",
			ifsc: "HDFC0001234",
			note: "Linked 987654321098",
			_rawDraft: { secret: true },
		});
		expect(out.pan).toBe("ABCDE1234F");
		expect(out.ifsc).toBe("HDFC0001234");
		expect(out.aadhaarNumber).toBe("********9012");
		expect(out.note).toBe("Linked ********1098");
		expect("_rawDraft" in out).toBe(false);
	});

	it("deterministically rolls forward master info, bank, employer TAN skeletons, and 8-AY CFL losses", () => {
		const prior = {
			assessmentYear: "2024-25",
			itrForm: "ITR-2",
			taxRegime: "old",
			personalInfo: { name: "Test Taxpayer", pan: "ABCDE1234F", aadhar: "123456789012" },
			bankDetails: { ifscCode: "ICIC0000104", bankName: "ICICI Bank", accountNumber: "0011223344" },
			salaryDetails: { employers: [{ employerName: "Infosys Ltd", employerTan: "BLRI01234A", grossSalary: 1800000 }] },
			housePropertyDetails: { properties: [{ address: "Bhubaneswar", ownershipPercent: 50, annualRentInr: 240000 }] },
			taxComputation: {
				unabsorbedLossesCfl: [
					{ lossType: "LTCL", originAy: "2020-21", amountInr: 120000 }, // 6 yrs old -> kept
					{ lossType: "STCL", originAy: "2016-17", amountInr: 50000 }, // 10 yrs old -> expired
					{ lossType: "UNABSORBED_DEPRECIATION", originAy: "2014-15", amountInr: 90000 }, // unlimited -> kept
				],
			},
		};
		const rolled = rollForwardPriorItrDraftToTargetAy(prior, "2026-27");
		expect(rolled.engine_version).toBe(FINTEKPRO_PRIOR_ITR_SYNC_ENGINE_VERSION);
		expect(rolled.targetFy).toBe("2025-26");
		expect(rolled.personalInfo.aadhar).toBe("********9012");
		expect(rolled.salaryEmployersCarryForward).toEqual([{ employerName: "Infosys Ltd", employerTan: "BLRI01234A" }]);
		expect(rolled.housePropertyStructureCarryForward[0].annualRentInr).toBe(0);
		expect(rolled.unabsorbedLossesCfl.map((l) => l.lossType)).toEqual(["LTCL", "UNABSORBED_DEPRECIATION"]);
	});

	it("synthesizes a CBDT-compatible ITR root JSON object from saved itr_prefilled_forms row", () => {
		const cbdt = synthesizeCbdtCompatiblePriorItrJson({
			assessmentYear: "2025-26",
			itrForm: "ITR-2",
			acknowledgmentNumber: "123456789012345",
			filedAt: "2025-07-20T00:00:00.000Z",
			personalInfo: { name: "Sangram", pan: "AMXXX1234P", aadhaar: "444455556666" },
			incomeFromSalary: { grossSalary: 2000000 },
			deductionsChapter6A: { totalDeductions: 150000 },
			taxComputation: { totalIncome: 1850000, totalTaxLiability: 245000 },
		});
		const itr = cbdt.ITR as Record<string, any>;
		expect(itr.ITR2).toBeDefined();
		expect(itr.ITR2.PartA_GEN1.PersonalInfo.PAN).toBe("AMXXX1234P");
		expect(itr.ITR2.PartA_GEN1.FilingStatus.OrigRetFiledAckNo).toBe("123456789012345");
		expect(JSON.stringify(cbdt)).not.toContain("444455556666");
	});

	it("prioritizes PAN matches over foreign WALK_IN UUIDs and blocks conflicting PAN IDs", () => {
		const panUser = { id: "fp-user-1", firstName: "Sangram", lastName: "Mohanty", panNumber: "AMXXX1234P" };
		const conflictingUser = { id: "other-pan-user", firstName: "Other", lastName: "User", panNumber: "ZZZPP9999Z" };
		const panlessUser = { id: "fp-user-2", firstName: "Sangram", lastName: "Mohanty", panNumber: null };

		// Foreign WALK_IN UUID not found -> PAN match still returned
		expect(
			selectBridgeCandidateUsers({
				normPan: "AMXXX1234P",
				panMatchedUsers: [panUser],
				idMatchedUser: null,
			}).map((u) => u.id),
		).toEqual(["fp-user-1"]);

		// Conflicting PAN on supplied ID -> excluded to prevent cross-account leakage
		expect(
			selectBridgeCandidateUsers({
				normPan: "AMXXX1234P",
				panMatchedUsers: [panUser],
				idMatchedUser: conflictingUser,
			}).map((u) => u.id),
		).toEqual(["fp-user-1"]);

		// Verified linked account with missing PAN -> included alongside PAN match
		expect(
			selectBridgeCandidateUsers({
				normPan: "AMXXX1234P",
				panMatchedUsers: [panUser],
				idMatchedUser: panlessUser,
			}).map((u) => u.id),
		).toEqual(["fp-user-1", "fp-user-2"]);
	});
});
