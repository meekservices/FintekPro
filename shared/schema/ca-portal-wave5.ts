import { sql } from "drizzle-orm";
import {
	pgTable,
	text,
	varchar,
	timestamp,
	boolean,
	integer,
	numeric,
	jsonb,
	index,
	uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export type CaWormAuditEventType =
	| "AI_ADVICE_GENERATED"
	| "NOTICE_REBUTTAL_DRAFTED"
	| "CIT_APPEAL_DRAFTED"
	| "MULTI_REGIME_NOTICE_DRAFTED"
	| "FORM_15CB_ISSUED"
	| "SIGNOFF_APPROVED"
	| "PII_AUDIT_EXPORTED"
	| "SECURITY_POLICY_UPDATED"
	| "PORTAL_CREDENTIAL_STORED"
	| "PORTAL_CREDENTIAL_REVEALED"
	| "PORTAL_CREDENTIAL_DELETED"
	| "AIS_PDF_PASSWORD_REVEALED"
	| "PBC_PORTAL_TOKEN_ISSUED"
	| "PBC_CLIENT_DOC_UPLOADED"
	| "RECON_WORKPAPER_LOCKED"
	| "OCR_DOCUMENT_EXTRACTED"
	| "PBC_AI_DOC_VERIFIED"
	| "SCRUTINY_SHIELD_AUDITED"
	| "CA_COPILOT_QUERY";

/**
 * 1. Tamper-Evident Hash-Chained WORM Audit Trail (SOC 2 CC7.2 / ISO A.8.15 / FASP-AI v1.0)
 *
 * Immutable event log chained by SHA-256 over canonical fields so any alteration
 * or deletion of historical records breaks verification immediately.
 */
export const caWormAuditEvents = pgTable(
	"ca_worm_audit_events",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		actorUserId: varchar("actor_user_id"),
		eventType: varchar("event_type", { length: 50 })
			.$type<CaWormAuditEventType>()
			.notNull(),
		entityType: varchar("entity_type", { length: 40 }).notNull(),
		entityId: varchar("entity_id", { length: 120 }).notNull(),
		inputContext: jsonb("input_context")
			.$type<Record<string, unknown>>()
			.notNull()
			.default({}),
		outputSummary: text("output_summary").notNull(),
		confidenceScore: numeric("confidence_score", { precision: 5, scale: 2 }),
		factorsConsidered: jsonb("factors_considered")
			.$type<string[]>()
			.notNull()
			.default([]),
		modelVersion: varchar("model_version", { length: 80 }).notNull(),
		mandatoryDisclaimer: text("mandatory_disclaimer"),
		humanReviewed: boolean("human_reviewed").notNull().default(false),
		reviewedBy: varchar("reviewed_by", { length: 150 }),
		reviewedAt: timestamp("reviewed_at"),
		prevEventHash: varchar("prev_event_hash", { length: 64 }).notNull(),
		eventHash: varchar("event_hash", { length: 64 }).notNull(),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ca_worm_audit_partner_created").on(
			table.caPartnerId,
			table.createdAt,
		),
		index("idx_ca_worm_audit_event_type").on(
			table.caPartnerId,
			table.eventType,
		),
	],
);

/**
 * 2. Per-Partner Enterprise Security, DPDP & FASP-AI Governance Policy
 */
export const caSecurityPolicies = pgTable(
	"ca_security_policies",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		partnerId: varchar("partner_id").notNull(),
		mfaEnforcedForTeam: boolean("mfa_enforced_for_team")
			.notNull()
			.default(true),
		allowedIpCidrs: jsonb("allowed_ip_cidrs")
			.$type<string[]>()
			.notNull()
			.default([]),
		sessionTimeoutMinutes: integer("session_timeout_minutes")
			.notNull()
			.default(30),
		requirePanMaskingInExports: boolean("require_pan_masking_in_exports")
			.notNull()
			.default(true),
		requireHumanApprovalForAiDrafts: boolean(
			"require_human_approval_for_ai_drafts",
		)
			.notNull()
			.default(true),
		dpdpDataRetentionYears: integer("dpdp_data_retention_years")
			.notNull()
			.default(8),
		soc2LastAssessedAt: timestamp("soc2_last_assessed_at"),
		iso27001LastAssessedAt: timestamp("iso27001_last_assessed_at"),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("uq_ca_security_policy_partner").on(table.partnerId),
	],
);

export const insertCaWormAuditEventSchema = createInsertSchema(
	caWormAuditEvents,
).omit({ id: true, createdAt: true });

export const insertCaSecurityPolicySchema = createInsertSchema(
	caSecurityPolicies,
	{
		sessionTimeoutMinutes: z.coerce.number().int().min(5).max(480).optional(),
		dpdpDataRetentionYears: z.coerce.number().int().min(8).max(15).optional(),
	},
).omit({ id: true, createdAt: true, updatedAt: true });

export type CaWormAuditEvent = typeof caWormAuditEvents.$inferSelect;
export type CaSecurityPolicy = typeof caSecurityPolicies.$inferSelect;
