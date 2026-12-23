import { z } from "zod";
import { ISO_DATE_SCHEMA } from "./ca-tax-carry-forward-validation";

export const PORTAL_CREDENTIAL_TYPE_ENUM = z.enum([
	"ITD_EFILING",
	"GST",
	"TDS_TRACES",
	"MCA_V3",
	"EPF_ESIC",
	"OTHER",
]);

export const PORTAL_ACCESS_MODE_ENUM = z.enum([
	"MY_CA_AUTHORIZED",
	"ERI_OTP_LINKED",
	"CLIENT_UPLOAD_JSON",
	"VAULT_CREDENTIAL",
]);

export const upsertPortalCredentialSchema = z
	.object({
		portalType: PORTAL_CREDENTIAL_TYPE_ENUM,
		accessMode: PORTAL_ACCESS_MODE_ENUM.default("MY_CA_AUTHORIZED"),
		username: z.string().trim().max(160).optional(),
		password: z.string().max(160).optional(),
		clientConsentConfirmed: z.boolean().default(false),
		expiresAt: ISO_DATE_SCHEMA.optional().nullable(),
		notes: z.string().trim().max(1000).optional(),
		idempotencyKey: z.string().trim().min(1).max(120).optional(),
	})
	.refine(
		(val) => {
			const storingPassword =
				(typeof val.password === "string" && val.password.length > 0) ||
				val.accessMode === "VAULT_CREDENTIAL";
			if (storingPassword && !val.clientConsentConfirmed) {
				return false;
			}
			return true;
		},
		{
			message:
				"Explicit DPDP client consent confirmation is mandatory before storing a portal password or enabling VAULT_CREDENTIAL mode.",
			path: ["clientConsentConfirmed"],
		},
	);

export const revealPortalCredentialSchema = z.object({
	reason: z
		.string()
		.trim()
		.min(3, "Provide a brief audit reason (min 3 characters).")
		.max(200)
		.default("CA portal compliance filing"),
});

export type UpsertPortalCredentialInput = z.infer<
	typeof upsertPortalCredentialSchema
>;
export type RevealPortalCredentialInput = z.infer<
	typeof revealPortalCredentialSchema
>;
