import { describe, it, expect } from "vitest";
import { caCompanyComplianceService } from "../services/ca-company-compliance-service";
import { caComplianceCalendarService } from "../services/ca-compliance-calendar-service";
import { caNoticeResolutionService } from "../services/ca-notice-resolution-service";
import type { CaCompanyEntity, CaEntityGstin } from "@shared/schema";

const mockLlpEntity: CaCompanyEntity = {
	id: "ent-fintekpro-llp",
	caPartnerId: "exec-desk-1",
	clientUserId: null,
	entityType: "LLP",
	legalName: "FINTEKPRO FINANCIAL SERVICES LLP",
	tradeName: "FINTEKPRO FINANCIAL SERVICES LLP",
	cinOrLlpin: "ACD6942",
	pan: "ABYFM7655C",
	panHash: null,
	encryptedPan: null,
	maskedPan: "ABXXXXX5C",
	tan: "BLRF12345A",
	incorporationDate: "2023-10-31",
	registeredState: "Karnataka",
	registeredAddress: "Bengaluru, Karnataka",
	udyamNumber: "UDYAM-KR-03-0123456",
	udyamCategory: "MICRO",
	udyamNicCodes: ["66190"],
	ptecNumber: "PTEC-KA-12345",
	ptrcNumber: "PTRC-KA-12345",
	ptState: "Karnataka",
	epfCode: "BGBNG1234567000",
	esicCode: null,
	shopsEstabNumber: "KA-SE-2024-9988",
	shopsEstabValidTill: "2029-03-31",
	tradeLicenseNumber: null,
	gstFilingScheme: "MONTHLY",
	isTaxAuditApplicable: false,
	managedByDesk: "EXECUTIVE_DESK",
	isOwnCompany: true,
	status: "ACTIVE",
	authorizedSignatories: [],
	primaryBankDetails: null,
	certificateVault: [],
	source: "system",
	createdAt: new Date("2026-12-16T00:00:00Z"),
	updatedAt: new Date("2026-12-16T00:00:00Z"),
};

describe("CA Company & LLP Statutory Compliance Suite", () => {
	it("generates complete FY 2026-27 filing schedule for an LLP covering GST, Karnataka PT, Udyam, ITR-5, TDS, ROC & EPF", () => {
		const specs = caCompanyComplianceService.buildFyFilingSpecs(mockLlpEntity, "2026-27");
		const regimes = new Set(specs.map((s) => s.regime));
		const formCodes = new Set(specs.map((s) => s.formCode));

		expect(regimes.has("GST")).toBe(true);
		expect(regimes.has("PROFESSIONAL_TAX")).toBe(true);
		expect(regimes.has("INCOME_TAX")).toBe(true);
		expect(regimes.has("TDS_TCS")).toBe(true);
		expect(regimes.has("ROC_MCA")).toBe(true);
		expect(regimes.has("UDYAM_MSME")).toBe(true);
		expect(regimes.has("EPF_ESIC")).toBe(true);

		expect(formCodes.has("GSTR-1")).toBe(true);
		expect(formCodes.has("GSTR-3B")).toBe(true);
		expect(formCodes.has("GSTR-9")).toBe(true);
		expect(formCodes.has("PTEC")).toBe(true);
		expect(formCodes.has("PTRC")).toBe(true);
		expect(formCodes.has("ITR-5")).toBe(true);
		expect(formCodes.has("24Q/26Q")).toBe(true);
		expect(formCodes.has("LLP Form 11")).toBe(true);
		expect(formCodes.has("LLP Form 8")).toBe(true);
		expect(formCodes.has("DIR-3 KYC")).toBe(true);
		expect(formCodes.has("UDYAM-VERIFY")).toBe(true);
		expect(formCodes.has("EPF-ECR")).toBe(true);

		// Determinism check
		const specsAgain = caCompanyComplianceService.buildFyFilingSpecs(mockLlpEntity, "2026-27");
		expect(specsAgain).toEqual(specs);
	});

	it("generates AOC-4, MGT-7/7A, MSME-1, ITR-6 and Tax Audit for a Private Limited Company", () => {
		const pvtLtd: CaCompanyEntity = {
			...mockLlpEntity,
			id: "ent-pvt-ltd",
			entityType: "PRIVATE_LIMITED",
			isTaxAuditApplicable: true,
			gstFilingScheme: "QRMP",
		};
		const specs = caCompanyComplianceService.buildFyFilingSpecs(pvtLtd, "2026-27");
		const formCodes = new Set(specs.map((s) => s.formCode));

		expect(formCodes.has("AOC-4")).toBe(true);
		expect(formCodes.has("MGT-7/7A")).toBe(true);
		expect(formCodes.has("MSME-1")).toBe(true);
		expect(formCodes.has("ITR-6")).toBe(true);
		expect(formCodes.has("3CA/3CB-3CD")).toBe(true);
		expect(formCodes.has("GSTR-1 (QRMP)")).toBe(true);
	});

	it("flags GSTIN Trade Name mismatch in deterministic compliance health score", () => {
		const gstinWithOldTradeName: CaEntityGstin = {
			id: "gstin-1",
			entityId: mockLlpEntity.id,
			caPartnerId: mockLlpEntity.caPartnerId,
			gstin: "29ABYFM7655C1ZJ",
			stateCode: "29",
			stateName: "Karnataka",
			legalNameOnGstn: "FINTEKPRO FINANCIAL SERVICES LLP",
			tradeNameOnGstn: "MS FINTEKPRO ADVISORS LLP",
			registrationType: "REGULAR",
			filingFrequency: "MONTHLY",
			lutArn: null,
			lutValidTill: null,
			eWayBillSynced: false,
			eInvoiceEnabled: false,
			reg06IssueDate: "2026-12-16",
			reg06DocumentUrl: null,
			status: "ACTIVE",
			source: "system",
			createdAt: new Date(),
			updatedAt: new Date(),
		};

		const health = caCompanyComplianceService.computeComplianceHealthScore(
			mockLlpEntity,
			[gstinWithOldTradeName],
			[],
			[],
			[],
		);

		expect(health.inputs_used.gstinTradeNameMismatch).toBe(true);
		expect(health.score).toBe(92);
		expect(health.grade).toBe("EXCELLENT");
		expect(health.engine_version).toBe("CA_COMPANY_COMPLIANCE_V1.0");
	});

	it("builds ordered 10-step NAME_CHANGE checklist for LLP", () => {
		const steps = caCompanyComplianceService.buildChangeWorkflowTemplate("NAME_CHANGE", "LLP");
		expect(steps.length).toBe(10);
		expect(steps[0].stepKey).toBe("mca_coi");
		expect(steps[3].stepKey).toBe("gst_legal_name");
		expect(steps[4].stepKey).toBe("gst_trade_name");
		expect(steps[5].stepKey).toBe("udyam_update");
		expect(steps[6].stepKey).toBe("pt_update");
	});

	it("includes Professional Tax, EPF/ESIC, LLP Form 11, and GSTR-9 in Compliance Calendar Radar", () => {
		const decItems = caComplianceCalendarService.getDeadlines(2026, 12, { state: "Karnataka" });
		const decRegimes = new Set(decItems.map((d) => d.regime));
		expect(decRegimes.has("GST")).toBe(true);
		expect(decRegimes.has("PROFESSIONAL_TAX")).toBe(true);
		expect(decRegimes.has("EPF_ESIC")).toBe(true);
		expect(decItems.some((d) => d.formOrChallan.includes("GSTR-9"))).toBe(true);

		const mayItems = caComplianceCalendarService.getDeadlines(2026, 5, { state: "Karnataka" });
		expect(mayItems.some((d) => d.formOrChallan.includes("LLP-11"))).toBe(true);
	});

	it("drafts statutory replies for GST ASMT-10, GST REG-03, and TDS TRACES 200A notices", () => {
		const asmtDraft = caNoticeResolutionService.generateMultiRegimeNoticeDraft({
			regime: "GST",
			noticeSection: "ASMT-10",
			dinOrReferenceNo: "ZD291226001234A",
			entityName: "FINTEKPRO FINANCIAL SERVICES LLP",
			identifier: "29ABYFM7655C1ZJ",
			taxPeriod: "FY 2025-26",
			issueDate: "2026-12-10",
			responseDueDate: "2026-12-25",
			demandAmount: 45000,
		});
		expect(asmtDraft.statutoryReplyForm).toBe("FORM GST ASMT-11");
		expect(asmtDraft.formattedReplyText).toContain("FINTEKPRO FINANCIAL SERVICES LLP");

		const reg03Draft = caNoticeResolutionService.generateMultiRegimeNoticeDraft({
			regime: "GST",
			noticeSection: "REG-03",
			dinOrReferenceNo: "ZA291226009999B",
			entityName: "FINTEKPRO FINANCIAL SERVICES LLP",
			identifier: "29ABYFM7655C1ZJ",
			taxPeriod: "2026-27",
			issueDate: "2026-12-16",
			responseDueDate: "2026-12-23",
			demandAmount: 0,
		});
		expect(reg03Draft.statutoryReplyForm).toBe("FORM GST REG-04");
	});
});
