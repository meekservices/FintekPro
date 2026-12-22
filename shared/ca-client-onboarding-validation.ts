import { z } from "zod";

export const checkPanDuplicateSchema = z.object({
	pan: z.string().trim().min(4).max(15),
});

export const bulkClientRowSchema = z.object({
	rowNumber: z.number().int().positive().optional(),
	pan: z.string().trim().max(20),
	name: z.string().trim().max(255),
	email: z.string().trim().email().optional().or(z.literal("")),
	mobile: z.string().trim().max(20).optional(),
	dateOfBirth: z.string().trim().max(20).optional(),
	registeredState: z.string().trim().max(60).optional(),
	cinOrLlpin: z.string().trim().max(30).optional(),
	tan: z.string().trim().max(20).optional(),
	entityType: z.string().trim().max(30).optional(),
	assessmentYear: z.string().trim().max(15).optional(),
	residentialStatus: z.enum(["RESIDENT", "NRI", "RNOR"]).optional(),
});

export const bulkImportPreviewSchema = z
	.object({
		csvText: z.string().optional(),
		rows: z.array(bulkClientRowSchema).max(200).optional(),
	})
	.refine(
		(val) =>
			(typeof val.csvText === "string" && val.csvText.trim().length > 0) ||
			(Array.isArray(val.rows) && val.rows.length > 0),
		{
			message: "Provide either non-empty csvText or a rows array.",
		},
	);

export const bulkImportCommitSchema = z
	.object({
		csvText: z.string().optional(),
		rows: z.array(bulkClientRowSchema).max(200).optional(),
		idempotencyKey: z.string().trim().min(1).max(120).optional(),
		skipDuplicates: z.boolean().default(true),
	})
	.refine(
		(val) =>
			(typeof val.csvText === "string" && val.csvText.trim().length > 0) ||
			(Array.isArray(val.rows) && val.rows.length > 0),
		{
			message: "Provide either non-empty csvText or a rows array.",
		},
	);

export const RELATIONSHIP_NODE_TYPE_ENUM = z.enum(["INDIVIDUAL", "COMPANY"]);

export const RELATIONSHIP_ROLE_ENUM = z.enum([
	"DIRECTOR",
	"DESIGNATED_PARTNER",
	"PARTNER",
	"SHAREHOLDER",
	"AUTHORIZED_SIGNATORY",
	"SPOUSE",
	"HUF_KARTA",
	"HUF_COPARCENER",
	"TRUSTEE",
	"PROPRIETOR",
	"FAMILY_MEMBER",
]);

export const createClientRelationshipSchema = z
	.object({
		fromType: RELATIONSHIP_NODE_TYPE_ENUM,
		fromId: z.string().trim().min(1).max(120),
		toType: RELATIONSHIP_NODE_TYPE_ENUM,
		toId: z.string().trim().min(1).max(120),
		relationshipRole: RELATIONSHIP_ROLE_ENUM,
		ownershipPercent: z.number().finite().min(0).max(100).optional(),
		dinOrDpin: z.string().trim().max(20).optional(),
		notes: z.string().trim().max(1000).optional(),
		idempotencyKey: z.string().trim().min(1).max(120).optional(),
	})
	.refine((val) => !(val.fromType === val.toType && val.fromId === val.toId), {
		message: "A client/entity cannot be linked to itself.",
	});

export const listRelationshipsQuerySchema = z.object({
	nodeType: RELATIONSHIP_NODE_TYPE_ENUM,
	nodeId: z.string().trim().min(1).max(120),
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type CheckPanDuplicateInput = z.infer<typeof checkPanDuplicateSchema>;
export type BulkImportPreviewInput = z.infer<typeof bulkImportPreviewSchema>;
export type BulkImportCommitInput = z.infer<typeof bulkImportCommitSchema>;
export type CreateClientRelationshipInput = z.infer<
	typeof createClientRelationshipSchema
>;
