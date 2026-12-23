import { z } from "zod";

/**
 * Zod validation schemas for CA Portal Wave 7:
 * FASP-AI Powered Pre-Filing Scrutiny Shield ("Notice Protect" & "WHY ITR-X?"),
 * Gemini Vision Smart Document OCR & Extraction, Grounded Notice Rebuttal Drafter,
 * and Contextual Client 360° "Clara CA Tax Co-Pilot".
 */

export const scrutinyRiskProfileSchema = z
	.enum(["conservative", "moderate", "aggressive"])
	.default("moderate");

export const scrutinyHorizonSchema = z
	.enum(["short_term", "medium_term", "long_term"])
	.default("medium_term");

export const scrutinyUserSegmentSchema = z
	.enum(["salaried", "hni_global", "business_professional", "nri", "retiree"])
	.default("salaried");

export const scrutinyShieldInputSchema = z.object({
	assessmentYear: z
		.string()
		.regex(/^\d{4}-\d{2}$/, "assessmentYear must be formatted like 2026-27")
		.default("2026-27"),
	taxpayerCategory: z.enum(["INDIVIDUAL", "HUF"]).default("INDIVIDUAL"),
	residentialStatus: z.enum(["RESIDENT", "NRI", "RNOR"]).default("RESIDENT"),
	selectedRegime: z.enum(["NEW_REGIME", "OLD_REGIME"]).default("NEW_REGIME"),
	filingSection: z
		.enum(["139(1)", "139(4)", "139(5)", "139(8A)_ITRU"])
		.default("139(1)"),

	// FASP-AI suitability context
	riskProfile: scrutinyRiskProfileSchema,
	investmentHorizon: scrutinyHorizonSchema,
	userSegment: scrutinyUserSegmentSchema,

	// Income & asset profile
	grossSalary: z.coerce.number().min(0).default(0),
	exemptAllowancesSec10: z.coerce.number().min(0).default(0),
	housePropertyCount: z.coerce.number().int().min(0).max(50).default(1),
	homeLoanInterestSelfOccupied: z.coerce.number().min(0).default(0),
	rentalIncomeNet: z.coerce.number().default(0),
	otherIncomeSavingsFd: z.coerce.number().min(0).default(0),
	dividendIncome: z.coerce.number().min(0).default(0),
	agriculturalIncome: z.coerce.number().min(0).default(0),
	stcg111a: z.coerce.number().default(0),
	stcgOtherSlab: z.coerce.number().default(0),
	ltcg112aGross: z.coerce.number().default(0),
	ltcgOther12_5: z.coerce.number().default(0),
	foreignStcgInr: z.coerce.number().default(0),
	foreignLtcgInr: z.coerce.number().default(0),
	foreignDividendOrInterestInr: z.coerce.number().min(0).default(0),

	// Business, directorship & foreign flags
	hasBusinessOrProfessionIncome: z.boolean().default(false),
	businessGrossReceipts: z.coerce.number().min(0).default(0),
	isPresumptive44ADOr44ADA: z.boolean().default(false),
	hasFnoOrIntradayTurnover: z.boolean().default(false),
	fnoTurnover: z.coerce.number().min(0).default(0),
	isCompanyDirector: z.boolean().default(false),
	holdsUnlistedEquityShares: z.boolean().default(false),
	holdsForeignAssetsOrSigningAuthority: z.boolean().default(false),
	scheduleFaPopulated: z.boolean().default(false),
	aisShowsForeignOrLrsRemittance: z.boolean().default(false),
	lrsRemittanceInr: z.coerce.number().min(0).default(0),
	foreignTaxCreditClaimedInr: z.coerce.number().min(0).default(0),
	form67FiledBeforeDueDate: z.boolean().default(false),
	form10IeaFiled: z.boolean().default(false),

	// Deductions & proofs
	sec80C: z.coerce.number().min(0).default(0),
	sec80CCD1B: z.coerce.number().min(0).default(0),
	sec80CCD2EmployerNps: z.coerce.number().min(0).default(0),
	sec80D: z.coerce.number().min(0).default(0),
	sec80GAndOtherVia: z.coerce.number().min(0).default(0),
	pbcProofsReceivedCount: z.coerce.number().int().min(0).default(0),
	pbcProofsRequiredCount: z.coerce.number().int().min(0).default(0),

	// Reconciliation & tax credit checks
	tdsClaimedInItr: z.coerce.number().min(0).default(0),
	tdsIn26As: z.coerce.number().min(0).default(0),
	aisGrossReceiptsOrIncomeTotal: z.coerce.number().min(0).default(0),
	itrReportedGrossIncomeTotal: z.coerce.number().min(0).default(0),
	advanceAndSelfAssessmentTaxPaid: z.coerce.number().min(0).default(0),
	estimatedGrossTaxLiability: z.coerce.number().min(0).default(0),

	// Section 54F reinvestment planning
	plannedHousePurchaseInr: z.coerce.number().min(0).default(0),
	plannedHousePurchaseDate: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/, "plannedHousePurchaseDate must be YYYY-MM-DD")
		.optional()
		.or(z.literal("")),
	cgasDepositedInr: z.coerce.number().min(0).default(0),

	// Optional linkage for DB enrichment
	individualClientId: z.string().max(120).optional(),
	caseId: z.string().max(120).optional(),
	includeAiNarrative: z.boolean().default(true),
});

export const smartDocumentTypeSchema = z.enum([
	"AUTO",
	"FORM_16",
	"ITD_NOTICE",
	"CHALLAN_280",
	"FOREIGN_EQUITY_STATEMENT",
	"BANK_INTEREST_CERT",
	"DEDUCTION_PROOF",
]);

export const smartDocumentExtractSchema = z
	.object({
		fileName: z.string().trim().min(1).max(255).default("document.pdf"),
		mimeType: z
			.enum([
				"application/pdf",
				"image/jpeg",
				"image/png",
				"image/webp",
				"image/heic",
				"image/heif",
				"text/plain",
			])
			.default("application/pdf"),
		fileBase64: z.string().max(20_000_000).optional(),
		rawText: z.string().max(250_000).optional(),
		pdfPassword: z.string().max(64).optional(),
		expectedDocType: smartDocumentTypeSchema.default("AUTO"),
		assessmentYear: z
			.string()
			.regex(/^\d{4}-\d{2}$/)
			.default("2026-27"),
		individualClientId: z.string().max(120).optional(),
	})
	.refine((v) => Boolean(v.fileBase64?.trim() || v.rawText?.trim()), {
		message: "Provide either fileBase64 or rawText for smart document extraction",
	});

export const groundedNoticeRebuttalSchema = z.object({
	notice: z.object({
		din: z.string().trim().min(1).max(120),
		noticeSection: z.enum([
			"143(1)(a)",
			"142(1)",
			"143(2)",
			"148",
			"148A(b)",
			"156",
			"245",
			"139(9)",
			"FAST_DS_ADVISORY",
		]),
		assessmentYear: z
			.string()
			.regex(/^\d{4}-\d{2}$/)
			.default("2026-27"),
		noticeDate: z.string().min(4).max(32),
		responseDueDate: z.string().min(4).max(32),
		demandAmount: z.coerce.number().min(0).default(0),
		proposedAdditionAmount: z.coerce.number().min(0).default(0),
		issueCategory: z
			.enum([
				"CAPITAL_GAINS_MISMATCH",
				"TDS_CREDIT_MISMATCH",
				"DEDUCTION_DISALLOWANCE",
				"HIGH_VALUE_TRANSACTION",
				"FOREIGN_ASSETS_DISCLOSURE",
				"OTHER",
			])
			.default("OTHER"),
		issueDescription: z.string().max(4000).optional(),
		extractedNoticeText: z.string().max(20_000).optional(),
		caseId: z.string().max(120).optional(),
		individualClientId: z.string().max(120).optional(),
	}),
	clientName: z.string().trim().min(1).max(200),
	clientMaskedPan: z.string().max(20).optional(),
	caFirmName: z.string().max(200).optional(),
	caName: z.string().max(150).optional(),
	icaiNumber: z.string().max(40).optional(),
	riskProfile: z
		.enum(["conservative", "moderate", "aggressive"])
		.default("conservative"),
	investmentHorizon: scrutinyHorizonSchema,
	userSegment: z
		.enum(["salaried", "hni_global", "business_professional", "nri", "retiree"])
		.default("hni_global"),
});

export const caCopilotQuerySchema = z.object({
	ownerType: z.enum(["individual", "company"]).default("individual"),
	ownerId: z.string().min(1).max(120),
	assessmentYear: z
		.string()
		.regex(/^\d{4}-\d{2}$/)
		.default("2026-27"),
	mode: z
		.enum([
			"COPILOT_QA",
			"CLIENT_VARIANCE_EMAIL",
			"COMPUTATION_SUMMARY_NOTE",
			"TAX_SAVING_MEMO",
		])
		.default("COPILOT_QA"),
	question: z.string().trim().min(3).max(2000),
	riskProfile: scrutinyRiskProfileSchema,
	investmentHorizon: scrutinyHorizonSchema,
	userSegment: scrutinyUserSegmentSchema,
});

export type ScrutinyShieldInput = z.infer<typeof scrutinyShieldInputSchema>;
export type SmartDocumentType = z.infer<typeof smartDocumentTypeSchema>;
export type SmartDocumentExtractInput = z.infer<
	typeof smartDocumentExtractSchema
>;
export type GroundedNoticeRebuttalInput = z.infer<
	typeof groundedNoticeRebuttalSchema
>;
export type CaCopilotQueryInput = z.infer<typeof caCopilotQuerySchema>;
