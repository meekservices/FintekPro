import { z } from "zod";

export const ISO_DATE_SCHEMA = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

export const ASSET_CLASS_ENUM = z.enum([
	"RSU",
	"ESPP",
	"PURCHASE",
	"ESOP_EXERCISE",
	"UNLISTED_PRIVATE",
]);

export const LOT_STATUS_ENUM = z.enum(["OPEN", "PARTIAL", "CLOSED"]);

export const CARRY_FORWARD_CATEGORY_ENUM = z.enum([
	"SCHEDULE_FA_ROW",
	"CG_LOSS",
	"NEXT_YEAR_INCOME",
	"FLAG_DECISION",
	"EXEMPTION_54F_86",
	"CGAS",
	"FTC",
	"ITR_U",
	"FAST_DS",
	"ADVANCE_TAX",
	"NOTICE",
	"LOT_LT_CONVERSION",
	"HOUSE_LOCKIN",
	"BUSINESS_LOSS",
	"UNABSORBED_DEPRECIATION",
	"MAT_CREDIT",
	"ACCUMULATED_INCOME_11_2",
	"PARTNER_REMUNERATION_NOTE",
	"OTHER",
]);

export const CARRY_FORWARD_STATUS_ENUM = z.enum(["OPEN", "DONE", "WAIVED"]);

export const CARRY_FORWARD_PRIORITY_ENUM = z.enum([
	"LOW",
	"MEDIUM",
	"HIGH",
	"CRITICAL",
]);

/**
 * Discriminated owner union preventing ambiguous (both) or missing (neither)
 * foreign keys when addressing a Tax Memory owner.
 */
export const taxMemoryOwnerSchema = z.discriminatedUnion("ownerType", [
	z
		.object({
			ownerType: z.literal("individual"),
			individualClientId: z.string().min(1).max(120),
			companyEntityId: z.undefined().optional(),
		})
		.strict(),
	z
		.object({
			ownerType: z.literal("company"),
			companyEntityId: z.string().min(1).max(120),
			individualClientId: z.undefined().optional(),
		})
		.strict(),
]);

export type TaxMemoryOwnerInput = z.infer<typeof taxMemoryOwnerSchema>;

export const createForeignLotSchema = z.object({
	assetClass: ASSET_CLASS_ENUM,
	symbol: z.string().trim().min(1).max(40),
	issuerName: z.string().trim().min(1).max(200),
	countryIso: z.string().trim().min(2).max(3).default("USA"),
	custodianName: z.string().trim().min(1).max(120),
	custodianAccount: z.string().trim().max(80).optional(),
	grantId: z.string().trim().max(80).optional(),
	lotRef: z.string().trim().max(80).optional(),
	qtyAcquired: z.number().finite().positive(),
	acquisitionDate: ISO_DATE_SCHEMA,
	acquisitionFmvPerShareFx: z.number().finite().nonnegative(),
	currency: z.string().trim().length(3).default("USD"),
	acquisitionFxRate: z.number().finite().positive(),
	acquisitionCostInr: z.number().finite().nonnegative().optional(),
	perquisiteTaxedInr: z.number().finite().nonnegative().default(0),
	perquisiteFy: z.string().trim().max(15).optional(),
	sourceWorkingPaperId: z.string().trim().max(120).optional(),
	notes: z.string().trim().max(2000).optional(),
	idempotencyKey: z.string().trim().min(1).max(120).optional(),
});

export const updateForeignLotSchema = z.object({
	lotRef: z.string().trim().max(80).optional(),
	grantId: z.string().trim().max(80).optional(),
	perquisiteTaxedInr: z.number().finite().nonnegative().optional(),
	perquisiteFy: z.string().trim().max(15).optional(),
	sourceWorkingPaperId: z.string().trim().max(120).optional(),
	notes: z.string().trim().max(2000).optional(),
});

export const createLotDisposalSchema = z.object({
	saleDate: ISO_DATE_SCHEMA,
	qty: z.number().finite().positive(),
	proceedsFx: z.number().finite().nonnegative(),
	rule115FxRate: z.number().finite().positive(),
	reportedCaseId: z.string().trim().max(120).optional(),
	ackNo: z.string().trim().max(30).optional(),
	idempotencyKey: z.string().trim().min(1).max(120).optional(),
});

export const createScheduleFaSnapshotSchema = z.object({
	calendarYear: z.number().int().min(2000).max(2100),
	assessmentYear: z.string().trim().min(7).max(15),
	rowsJsonb: z.record(z.string(), z.unknown()).default({}),
	totalsJsonb: z.record(z.string(), z.unknown()).default({}),
	ackNo: z.string().trim().max(30).optional(),
	filedAt: z.string().datetime().optional(),
	sourceWorkingPaperId: z.string().trim().max(120).optional(),
	idempotencyKey: z.string().trim().min(1).max(120).optional(),
});

export const createCarryForwardItemSchema = z.object({
	originTaxYear: z.string().trim().min(4).max(15),
	targetTaxYear: z.string().trim().min(4).max(15),
	category: CARRY_FORWARD_CATEGORY_ENUM,
	title: z.string().trim().min(2).max(240),
	description: z.string().trim().max(2000).optional(),
	amountInr: z.number().finite().nonnegative().optional(),
	dueDate: ISO_DATE_SCHEMA.optional(),
	reminderOffsetsDays: z
		.array(z.number().int().min(0).max(365))
		.max(10)
		.default([30, 7, 1]),
	priority: CARRY_FORWARD_PRIORITY_ENUM.default("MEDIUM"),
	resolvedCaseId: z.string().trim().max(120).optional(),
	sourceWorkingPaperId: z.string().trim().max(120).optional(),
	payloadJsonb: z.record(z.string(), z.unknown()).default({}),
	idempotencyKey: z.string().trim().min(1).max(120).optional(),
});

export const updateCarryForwardItemSchema = z.object({
	title: z.string().trim().min(2).max(240).optional(),
	description: z.string().trim().max(2000).optional(),
	amountInr: z.number().finite().nonnegative().nullable().optional(),
	dueDate: ISO_DATE_SCHEMA.nullable().optional(),
	status: CARRY_FORWARD_STATUS_ENUM.optional(),
	priority: CARRY_FORWARD_PRIORITY_ENUM.optional(),
	resolvedCaseId: z.string().trim().max(120).nullable().optional(),
	payloadJsonb: z.record(z.string(), z.unknown()).optional(),
});

export const paginationQuerySchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const importBrokerFileSchema = z
	.object({
		brokerType: z.enum(["ETRADE_XLSX", "INDMONEY_CSV", "CARTA_CSV"]),
		fileBase64: z.string().optional(),
		csvText: z.string().optional(),
		defaultFxRate: z.number().finite().positive().default(85),
		dryRun: z.boolean().default(true),
		idempotencyKey: z.string().trim().min(1).max(120).optional(),
	})
	.refine(
		(v) =>
			(v.brokerType === "ETRADE_XLSX" && Boolean(v.fileBase64?.trim())) ||
			(v.brokerType !== "ETRADE_XLSX" &&
				Boolean(v.csvText?.trim() || v.fileBase64?.trim())),
		{
			message:
				"Provide fileBase64 for ETRADE_XLSX, or csvText/fileBase64 for INDMONEY_CSV / CARTA_CSV.",
		},
	);

export const rolloverPreviewSchema = z.object({
	targetTaxYear: z.string().trim().min(4).max(15).default("AY 2027-28"),
});

export const createOrganizerSchema = z.object({
	targetTaxYear: z.string().trim().min(4).max(15).default("AY 2027-28"),
	dueDate: ISO_DATE_SCHEMA.optional(),
	idempotencyKey: z.string().trim().min(1).max(120).optional(),
});

const threeWayBucketSchema = z.object({
	salary: z.number().finite().nonnegative().optional(),
	domesticDividends: z.number().finite().nonnegative().optional(),
	foreignDividends: z.number().finite().nonnegative().optional(),
	savingsInterest: z.number().finite().nonnegative().optional(),
	fdRdNcdInterest: z.number().finite().nonnegative().optional(),
	stcg: z.number().finite().nonnegative().optional(),
	ltcg: z.number().finite().nonnegative().optional(),
	lrsRemittance: z.number().finite().nonnegative().optional(),
	tdsTotal: z.number().finite().nonnegative().optional(),
	tcsTotal: z.number().finite().nonnegative().optional(),
});

export const threeWayReconciliationSchema = z.object({
	assessmentYear: z.string().trim().min(7).max(15).default("2026-27"),
	aisJson: z.record(z.string(), z.unknown()).optional(),
	aisTis: threeWayBucketSchema.default({}),
	form26As: threeWayBucketSchema.default({}),
	booksReported: threeWayBucketSchema.default({}),
});

export type ImportBrokerFileInput = z.infer<typeof importBrokerFileSchema>;
export type RolloverPreviewInput = z.infer<typeof rolloverPreviewSchema>;
export type CreateOrganizerInput = z.infer<typeof createOrganizerSchema>;
export type ThreeWayReconciliationInput = z.infer<
	typeof threeWayReconciliationSchema
>;

export type CreateForeignLotInput = z.infer<typeof createForeignLotSchema>;
export type UpdateForeignLotInput = z.infer<typeof updateForeignLotSchema>;
export type CreateLotDisposalInput = z.infer<typeof createLotDisposalSchema>;
export type CreateScheduleFaSnapshotInput = z.infer<
	typeof createScheduleFaSnapshotSchema
>;
export type CreateCarryForwardItemInput = z.infer<
	typeof createCarryForwardItemSchema
>;
export type UpdateCarryForwardItemInput = z.infer<
	typeof updateCarryForwardItemSchema
>;
