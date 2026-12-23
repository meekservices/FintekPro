import { sql } from "drizzle-orm";
import {
	pgTable,
	text,
	varchar,
	timestamp,
	boolean,
	date,
	index,
	uniqueIndex,
	check,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { caIndividualClients } from "./ca-individual-clients";
import { caCompanyEntities } from "./ca-company-compliance";
import type { TaxMemoryOwnerTrack } from "./ca-tax-carry-forward";

export type PortalCredentialType =
	| "ITD_EFILING"
	| "GST"
	| "TDS_TRACES"
	| "MCA_V3"
	| "EPF_ESIC"
	| "OTHER";

export type PortalAccessMode =
	| "MY_CA_AUTHORIZED"
	| "ERI_OTP_LINKED"
	| "CLIENT_UPLOAD_JSON"
	| "VAULT_CREDENTIAL";

/**
 * Audited Encrypted Portal Credential Vault for CA Practices.
 *
 * Stores ITD / GST / TRACES / MCA delegation mode and optional case-preserving
 * AES-256-GCM encrypted credentials with mandatory DPDP client consent.
 * Polymorphic owner via two nullable FKs + CHECK constraint matching `owner_track`.
 */
export const caClientPortalCredentials = pgTable(
	"ca_client_portal_credentials",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		ownerTrack: varchar("owner_track", { length: 30 })
			.$type<TaxMemoryOwnerTrack>()
			.notNull(),
		panEntityCode: varchar("pan_entity_code", { length: 1 }).notNull(),
		individualClientId: varchar("individual_client_id").references(
			() => caIndividualClients.id,
		),
		companyEntityId: varchar("company_entity_id").references(
			() => caCompanyEntities.id,
		),

		portalType: varchar("portal_type", { length: 30 })
			.$type<PortalCredentialType>()
			.notNull(),
		accessMode: varchar("access_mode", { length: 30 })
			.$type<PortalAccessMode>()
			.notNull()
			.default("MY_CA_AUTHORIZED"),

		// Case-preserving AES-256-GCM encrypted username/password + safe masked display
		usernameEncrypted: text("username_encrypted"),
		usernameMasked: varchar("username_masked", { length: 64 }),
		passwordEncrypted: text("password_encrypted"),
		hasPassword: boolean("has_password").notNull().default(false),

		// DPDP consent & rotation governance
		clientConsentConfirmed: boolean("client_consent_confirmed")
			.notNull()
			.default(false),
		consentConfirmedAt: timestamp("consent_confirmed_at"),
		lastRotatedAt: timestamp("last_rotated_at"),
		expiresAt: date("expires_at"),
		notes: text("notes"),

		// Audit & idempotency metadata (GCR v1.0)
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		engineVersion: varchar("engine_version", { length: 40 })
			.notNull()
			.default("CA_CRED_VAULT_V1.0"),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		check(
			"chk_ca_cred_owner",
			sql`(${table.ownerTrack} = 'INDIVIDUAL_HUF' AND ${table.individualClientId} IS NOT NULL AND ${table.companyEntityId} IS NULL) OR (${table.ownerTrack} = 'NON_INDIVIDUAL' AND ${table.companyEntityId} IS NOT NULL AND ${table.individualClientId} IS NULL)`,
		),
		index("idx_ca_cred_partner_ind").on(
			table.caPartnerId,
			table.individualClientId,
		),
		index("idx_ca_cred_partner_co").on(
			table.caPartnerId,
			table.companyEntityId,
		),
		index("idx_ca_cred_portal_type").on(table.portalType),
		uniqueIndex("uq_ca_cred_partner_idemp").on(
			table.caPartnerId,
			table.idempotencyKey,
		),
	],
);

export const insertCaClientPortalCredentialSchema = createInsertSchema(
	caClientPortalCredentials,
	{
		ownerTrack: z.enum(["INDIVIDUAL_HUF", "NON_INDIVIDUAL"]),
		portalType: z.enum([
			"ITD_EFILING",
			"GST",
			"TDS_TRACES",
			"MCA_V3",
			"EPF_ESIC",
			"OTHER",
		]),
		accessMode: z.enum([
			"MY_CA_AUTHORIZED",
			"ERI_OTP_LINKED",
			"CLIENT_UPLOAD_JSON",
			"VAULT_CREDENTIAL",
		]),
	},
).omit({ id: true, createdAt: true, updatedAt: true });

export type CaClientPortalCredential =
	typeof caClientPortalCredentials.$inferSelect;
export type InsertCaClientPortalCredential =
	typeof caClientPortalCredentials.$inferInsert;
