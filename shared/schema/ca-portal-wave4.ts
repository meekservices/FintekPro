import { sql } from "drizzle-orm";
import {
	pgTable,
	text,
	varchar,
	timestamp,
	boolean,
	integer,
	jsonb,
	index,
	uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export type PbcRequestStatus =
	| "OPEN"
	| "PARTIALLY_RECEIVED"
	| "COMPLETED"
	| "OVERDUE";

export interface PbcDocAiVerification {
	verified: boolean;
	status: "VERIFIED_MATCH" | "NEEDS_CA_REVIEW" | "MISMATCH_WARNING" | "SKIPPED";
	detectedDocType: string;
	detectedAssessmentYear: string | null;
	detectedMaskedPan: string | null;
	confidence: "high" | "medium" | "low" | "unknown";
	ocrProvider: "gemini" | "pdf_text" | "none";
	warnings: string[];
	verifiedAt: string;
}

export interface PbcRequestedDoc {
	docId: string;
	label: string;
	received: boolean;
	receivedAt?: string;
	workingPaperId?: string;
	uploadedFileName?: string;
	uploadedBy?: "CLIENT" | "CA";
	sha256Checksum?: string;
	fileSizeBytes?: number;
	clientRemark?: string;
	aiVerification?: PbcDocAiVerification;
}

export interface PbcClientNote {
	id: string;
	author: "CLIENT" | "CA";
	message: string;
	createdAt: string;
}

/**
 * 1. White-Label Firm Branding & Auto-Chase Configuration
 */
export const caFirmBrandingProfiles = pgTable(
	"ca_firm_branding_profiles",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		partnerId: varchar("partner_id").notNull(),
		firmDisplayName: varchar("firm_display_name", { length: 200 }).notNull(),
		customSubdomainSlug: varchar("custom_subdomain_slug", { length: 80 }),
		logoUrl: text("logo_url"),
		primaryColorHex: varchar("primary_color_hex", { length: 16 })
			.notNull()
			.default("#4f46e5"),
		letterheadAddress: text("letterhead_address"),
		icaiFrn: varchar("icai_frn", { length: 30 }),
		footerDisclaimer: text("footer_disclaimer"),
		whatsappSenderName: varchar("whatsapp_sender_name", { length: 120 }),
		autoChaseEnabled: boolean("auto_chase_enabled").notNull().default(true),
		chaseCadenceDays: integer("chase_cadence_days").notNull().default(3),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("uq_ca_branding_partner").on(table.partnerId),
		uniqueIndex("uq_ca_branding_slug").on(table.customSubdomainSlug),
	],
);

/**
 * 2. Automated PBC (Provided By Client) Document Requests & Escalation Tracker
 */
export const caPbcDocumentRequests = pgTable(
	"ca_pbc_document_requests",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		caseId: varchar("case_id"),
		individualClientId: varchar("individual_client_id"),
		companyEntityId: varchar("company_entity_id"),
		uploadTokenHash: varchar("upload_token_hash", { length: 64 }),
		uploadTokenExpiresAt: timestamp("upload_token_expires_at"),
		clientNotes: jsonb("client_notes")
			.$type<PbcClientNote[]>()
			.notNull()
			.default([]),
		clientName: varchar("client_name", { length: 200 }).notNull(),
		clientEmail: varchar("client_email", { length: 200 }),
		clientMobile: varchar("client_mobile", { length: 20 }),
		assessmentOrFy: varchar("assessment_or_fy", { length: 20 })
			.notNull()
			.default("AY 2026-27"),
		requestedDocuments: jsonb("requested_documents")
			.$type<PbcRequestedDoc[]>()
			.notNull()
			.default([]),
		dueDate: varchar("due_date", { length: 20 }).notNull(),
		escalationLevel: integer("escalation_level").notNull().default(0),
		status: varchar("status", { length: 25 })
			.$type<PbcRequestStatus>()
			.notNull()
			.default("OPEN"),
		lastChasedAt: timestamp("last_chased_at"),
		chaseCount: integer("chase_count").notNull().default(0),
		lastChannel: varchar("last_channel", { length: 20 }),
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ca_pbc_partner_status").on(table.caPartnerId, table.status),
		index("idx_ca_pbc_ind_client").on(
			table.caPartnerId,
			table.individualClientId,
		),
		uniqueIndex("uq_ca_pbc_upload_token").on(table.uploadTokenHash),
		uniqueIndex("uq_ca_pbc_idempotency").on(table.idempotencyKey),
	],
);

export const insertCaFirmBrandingProfileSchema = createInsertSchema(
	caFirmBrandingProfiles,
	{
		chaseCadenceDays: z.coerce.number().int().min(1).max(30).optional(),
	},
).omit({ id: true, createdAt: true, updatedAt: true });

export const insertCaPbcDocumentRequestSchema = createInsertSchema(
	caPbcDocumentRequests,
).omit({ id: true, createdAt: true, updatedAt: true });

export type CaFirmBrandingProfile = typeof caFirmBrandingProfiles.$inferSelect;
export type CaPbcDocumentRequest = typeof caPbcDocumentRequests.$inferSelect;
