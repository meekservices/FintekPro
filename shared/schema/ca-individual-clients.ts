import { sql } from "drizzle-orm";
import {
	pgTable,
	text,
	varchar,
	timestamp,
	index,
	uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { users } from "./users";

export type IndividualTaxpayerCategory = "INDIVIDUAL" | "HUF";

export type IndividualClientOrigin =
	| "EXISTING_USER"
	| "WALK_IN"
	| "SELF_INVITE";

export type IndividualConsentStatus =
	| "PENDING_CONSENT"
	| "CONSENTED"
	| "REVOKED"
	| "WALK_IN_ACTIVE";

export type IndividualResidentialStatus = "RESIDENT" | "NRI" | "RNOR";

export type IndividualServiceType =
	| "ITR_FILING"
	| "ADVANCE_TAX"
	| "TAX_NOTICE"
	| "FORM_15CB"
	| "NET_WORTH_CERT";

export type IndividualPanVerificationStatus =
	| "verified"
	| "format_valid_unverified"
	| "name_mismatch"
	| "unverified";

/**
 * CA Portal Individual / HUF Client Roster
 *
 * Stores encrypted PAN, SHA-256 lookup hash, masked display PAN, DPDP consent
 * tracking, and link to the corresponding FintekPro `users` record.
 */
export const caIndividualClients = pgTable(
	"ca_individual_clients",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		caUserId: varchar("ca_user_id").notNull(),
		clientUserId: varchar("client_user_id").references(() => users.id),

		// PAN security fields (AES-256-GCM encrypted + SHA-256 lookup hash + masked display)
		panHash: varchar("pan_hash", { length: 64 }).notNull(),
		encryptedPan: text("encrypted_pan").notNull(),
		maskedPan: varchar("masked_pan", { length: 16 }).notNull(),

		// Taxpayer identity
		taxpayerCategory: varchar("taxpayer_category", { length: 20 })
			.$type<IndividualTaxpayerCategory>()
			.notNull(),
		fullName: varchar("full_name", { length: 200 }).notNull(),
		panVerifiedName: varchar("pan_verified_name", { length: 200 }),
		panVerificationStatus: varchar("pan_verification_status", { length: 30 })
			.$type<IndividualPanVerificationStatus>()
			.notNull()
			.default("unverified"),
		panVerificationSource: varchar("pan_verification_source", { length: 40 }),
		aadhaarSeedingStatus: varchar("aadhaar_seeding_status", { length: 20 }).default(
			"UNKNOWN",
		),

		// CA-supplied contact info (never auto-populated from an unconsented existing user)
		email: varchar("email", { length: 200 }),
		mobile: varchar("mobile", { length: 20 }),
		dateOfBirth: varchar("date_of_birth", { length: 20 }),
		residentialStatus: varchar("residential_status", { length: 20 })
			.$type<IndividualResidentialStatus>()
			.notNull()
			.default("RESIDENT"),

		// Onboarding origin & DPDP consent state
		clientOrigin: varchar("client_origin", { length: 30 })
			.$type<IndividualClientOrigin>()
			.notNull(),
		consentStatus: varchar("consent_status", { length: 30 })
			.$type<IndividualConsentStatus>()
			.notNull()
			.default("PENDING_CONSENT"),
		consentTokenHash: varchar("consent_token_hash", { length: 64 }),
		consentTokenExpiresAt: timestamp("consent_token_expires_at"),
		consentedAt: timestamp("consented_at"),
		consentIpAddress: varchar("consent_ip_address", { length: 64 }),

		// Engagement defaults
		assessmentYear: varchar("assessment_year", { length: 15 }),
		defaultItrForm: varchar("default_itr_form", { length: 20 }),
		serviceType: varchar("service_type", { length: 40 })
			.$type<IndividualServiceType>()
			.notNull()
			.default("ITR_FILING"),
		notes: text("notes"),

		// Idempotency & audit metadata (GCR v1.0)
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ca_ind_clients_ca_user").on(table.caUserId),
		index("idx_ca_ind_clients_ca_partner").on(table.caPartnerId),
		index("idx_ca_ind_clients_pan_hash").on(table.panHash),
		uniqueIndex("uq_ca_ind_clients_ca_pan").on(table.caUserId, table.panHash),
		index("idx_ca_ind_clients_consent_token").on(table.consentTokenHash),
		uniqueIndex("uq_ca_ind_clients_idempotency").on(table.idempotencyKey),
	],
);

export const insertCaIndividualClientSchema = createInsertSchema(
	caIndividualClients,
	{
		maskedPan: z.string().min(6).max(16),
		fullName: z.string().min(2).max(200),
		taxpayerCategory: z.enum(["INDIVIDUAL", "HUF"]),
		residentialStatus: z.enum(["RESIDENT", "NRI", "RNOR"]).optional(),
		clientOrigin: z.enum(["EXISTING_USER", "WALK_IN", "SELF_INVITE"]),
		consentStatus: z
			.enum(["PENDING_CONSENT", "CONSENTED", "REVOKED", "WALK_IN_ACTIVE"])
			.optional(),
	},
).omit({
	id: true,
	createdAt: true,
	updatedAt: true,
});

export type CaIndividualClient = typeof caIndividualClients.$inferSelect;
export type InsertCaIndividualClient = typeof caIndividualClients.$inferInsert;
