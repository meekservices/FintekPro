import { z } from "zod";

/**
 * Zod validation schemas for CA Portal Wave 6:
 * Self-Serve PBC Upload Portal, 3-Way Recon Working Paper Lock,
 * Form 16 Parser, Domestic CG Schedule CG Table F Matrix, and Old vs New Regime Comparison.
 */

export const issuePbcUploadTokenSchema = z.object({
	expiresInDays: z.coerce.number().int().min(1).max(30).default(14),
	idempotencyKey: z.string().max(120).optional(),
});

export const publicPbcDocUploadSchema = z.object({
	docId: z.string().min(1).max(80),
	fileName: z.string().min(1).max(255),
	mimeType: z
		.string()
		.min(3)
		.max(120)
		.default("application/octet-stream"),
	fileSizeBytes: z.coerce
		.number()
		.int()
		.min(1)
		.max(15 * 1024 * 1024),
	sha256Checksum: z
		.string()
		.regex(/^[a-fA-F0-9]{64}$/, "sha256Checksum must be a 64-character hex digest")
		.optional(),
	clientRemark: z.string().max(500).optional(),
	fileBase64: z.string().max(8_000_000).optional(),
	idempotencyKey: z.string().max(120).optional(),
});

export const publicPbcNoteSchema = z.object({
	message: z.string().trim().min(2).max(1000),
	idempotencyKey: z.string().max(120).optional(),
});

export const lockReconWorkpaperSchema = z.object({
	assessmentYear: z
		.string()
		.regex(/^\d{4}-\d{2}$/, "assessmentYear must be formatted like 2026-27"),
	clientName: z.string().trim().min(2).max(200),
	caseId: z.string().max(120).optional(),
	individualClientId: z.string().max(120).optional(),
	companyEntityId: z.string().max(120).optional(),
	report: z.record(z.string(), z.unknown()),
	notes: z.string().max(1000).optional(),
	idempotencyKey: z.string().max(120).optional(),
});

export const form16ParseSchema = z
	.object({
		rawText: z.string().max(250_000).optional(),
		pdfBase64: z.string().max(20_000_000).optional(),
		pdfPassword: z.string().max(64).optional(),
		mimeType: z
			.enum([
				"application/pdf",
				"image/jpeg",
				"image/png",
				"image/webp",
				"image/heic",
				"image/heif",
			])
			.default("application/pdf"),
		enableOcr: z.boolean().default(true),
		assessmentYear: z
			.string()
			.regex(/^\d{4}-\d{2}$/)
			.default("2026-27"),
	})
	.refine((v) => Boolean(v.rawText?.trim() || v.pdfBase64?.trim()), {
		message: "Either rawText or pdfBase64 is required to parse Form 16",
	});

export const domesticCgTransactionSchema = z.object({
	symbol: z.string().min(1).max(120),
	isin: z.string().max(20).optional(),
	assetType: z
		.enum([
			"LISTED_EQUITY_STT",
			"EQUITY_MF_STT",
			"DEBT_MF_POST_APR2023",
			"UNLISTED_OR_FOREIGN",
			"REAL_ESTATE_GOLD",
		])
		.default("LISTED_EQUITY_STT"),
	buyDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
	sellDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
	quantity: z.coerce.number().positive(),
	buyValue: z.coerce.number().min(0),
	sellValue: z.coerce.number().min(0),
	fmv31Jan2018: z.coerce.number().min(0).optional(),
	expenses: z.coerce.number().min(0).default(0),
});

export const domesticCgMatrixSchema = z
	.object({
		financialYear: z
			.string()
			.regex(/^\d{4}-\d{2}$/, "financialYear must be formatted like 2025-26")
			.default("2025-26"),
		csvText: z.string().max(500_000).optional(),
		transactions: z.array(domesticCgTransactionSchema).max(5000).optional(),
	})
	.refine(
		(v) =>
			Boolean(
				(v.csvText && v.csvText.trim().length > 0) ||
					(v.transactions && v.transactions.length > 0),
			),
		{ message: "Provide either csvText or transactions array" },
	);

export const regimeComparisonSchema = z.object({
	assessmentYear: z
		.string()
		.regex(/^\d{4}-\d{2}$/)
		.default("2026-27"),
	taxpayerCategory: z.enum(["INDIVIDUAL", "HUF"]).default("INDIVIDUAL"),
	residentialStatus: z.enum(["RESIDENT", "NRI", "RNOR"]).default("RESIDENT"),
	ageCategory: z
		.enum(["BELOW_60", "SENIOR_60_79", "SUPER_SENIOR_80_PLUS"])
		.default("BELOW_60"),
	hasBusinessIncome: z.boolean().default(false),
	grossSalary: z.coerce.number().min(0).default(0),
	exemptAllowancesSec10: z.coerce.number().min(0).default(0),
	professionalTaxSec16: z.coerce.number().min(0).max(5000).default(0),
	homeLoanInterestSelfOccupied: z.coerce.number().min(0).default(0),
	otherIncomeSavingsFd: z.coerce.number().min(0).default(0),
	businessOrProfessionIncome: z.coerce.number().min(0).default(0),
	rentalIncomeNet: z.coerce.number().default(0),
	stcg111a: z.coerce.number().default(0),
	stcgOtherSlab: z.coerce.number().default(0),
	ltcg112aGross: z.coerce.number().default(0),
	ltcgOther12_5: z.coerce.number().default(0),
	sec80C: z.coerce.number().min(0).default(0),
	sec80CCD1B: z.coerce.number().min(0).default(0),
	sec80CCD2EmployerNps: z.coerce.number().min(0).default(0),
	sec80D: z.coerce.number().min(0).default(0),
	sec80TTAOrTTB: z.coerce.number().min(0).default(0),
	sec80GAndOtherVia: z.coerce.number().min(0).default(0),
	tdsAndTcsTotal: z.coerce.number().min(0).default(0),
	advanceAndSelfAssessmentTax: z.coerce.number().min(0).default(0),
	foreignTaxCreditForm67: z.coerce.number().min(0).default(0),
});

export type IssuePbcUploadTokenInput = z.infer<typeof issuePbcUploadTokenSchema>;
export type PublicPbcDocUploadInput = z.infer<typeof publicPbcDocUploadSchema>;
export type PublicPbcNoteInput = z.infer<typeof publicPbcNoteSchema>;
export type LockReconWorkpaperInput = z.infer<typeof lockReconWorkpaperSchema>;
export type Form16ParseInput = z.infer<typeof form16ParseSchema>;
export type DomesticCgTransactionInput = z.infer<
	typeof domesticCgTransactionSchema
>;
export type DomesticCgMatrixInput = z.infer<typeof domesticCgMatrixSchema>;
export type RegimeComparisonInput = z.infer<typeof regimeComparisonSchema>;
