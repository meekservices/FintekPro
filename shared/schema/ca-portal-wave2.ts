import { sql } from "drizzle-orm";
import {
	pgTable,
	text,
	varchar,
	timestamp,
	boolean,
	integer,
	decimal,
	jsonb,
	index,
	uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { users } from "./users";
import { agentItrCases } from "./agents";
import { caCompanyEntities } from "./ca-company-compliance";

export type FirmSeatRole =
	| "MANAGING_PARTNER"
	| "ENGAGEMENT_PARTNER"
	| "MANAGER"
	| "SENIOR"
	| "ARTICLE_CLERK"
	| "EXTERNAL_REVIEWER";

export type FirmDepartment =
	| "DIRECT_TAX"
	| "INDIRECT_TAX"
	| "AUDIT_ASSURANCE"
	| "CORPORATE_LAW"
	| "INTERNATIONAL_TAX";

export type SignoffEngagementType =
	| "ITR_FILING"
	| "TAX_AUDIT_3CD"
	| "FORM_15CB"
	| "GST_ANNUAL_9C"
	| "STATUTORY_AUDIT"
	| "NOTICE_DEFENSE";

export type SignoffStatus =
	| "DRAFT"
	| "PREPARED"
	| "REVIEWED"
	| "EQCR_PENDING"
	| "PARTNER_APPROVED"
	| "REJECTED";

export type UdinDocumentCategory =
	| "GST_TAX_AUDIT"
	| "STATUTORY_AUDIT"
	| "CERTIFICATES"
	| "FORM_15CB"
	| "NET_WORTH"
	| "OTHER_ATTEST";

export type QualityRecordType =
	| "ENGAGEMENT_LETTER_SA210"
	| "INDEPENDENCE_DECLARATION"
	| "CLIENT_ACCEPTANCE_SQC1"
	| "ISQM1_RISK_ASSESSMENT";

export type WorkingPaperFolder =
	| "PBC_CLIENT_DOCS"
	| "TRIAL_BALANCE"
	| "TAX_COMPUTATION"
	| "AUDIT_WORKPAPERS"
	| "SIGNED_DELIVERABLES"
	| "CORRESPONDENCE";

export type TimeWorkCategory =
	| "TAX_PREP"
	| "REVIEW"
	| "AUDIT_FIELDWORK"
	| "ADVISORY"
	| "NOTICE_LITIGATION"
	| "COMPLIANCE_FILING";

/**
 * 1. Multi-Seat CA Firm Members & RBAC Hierarchy
 */
export const caFirmMembers = pgTable(
	"ca_firm_members",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		memberUserId: varchar("member_user_id").references(() => users.id),
		fullName: varchar("full_name", { length: 160 }).notNull(),
		email: varchar("email", { length: 200 }).notNull(),
		icaiMembershipNumber: varchar("icai_membership_number", { length: 20 }),
		seatRole: varchar("seat_role", { length: 30 })
			.$type<FirmSeatRole>()
			.notNull(),
		department: varchar("department", { length: 40 })
			.$type<FirmDepartment>()
			.notNull()
			.default("DIRECT_TAX"),
		hourlyBillingRateInr: integer("hourly_billing_rate_inr")
			.notNull()
			.default(2500),
		weeklyCapacityHours: integer("weekly_capacity_hours")
			.notNull()
			.default(40),
		status: varchar("status", { length: 20 }).notNull().default("ACTIVE"),
		canApproveFilings: boolean("can_approve_filings").notNull().default(false),
		canSignCertificates: boolean("can_sign_certificates")
			.notNull()
			.default(false),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ca_firm_members_partner").on(table.caPartnerId),
		uniqueIndex("uq_ca_firm_members_partner_email").on(
			table.caPartnerId,
			table.email,
		),
	],
);

/**
 * 2. Maker-Checker & EQCR Engagement Sign-Off Workflow
 */
export const caEngagementSignoffs = pgTable(
	"ca_engagement_signoffs",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		caseId: varchar("case_id").references(() => agentItrCases.id, {
			onDelete: "set null",
		}),
		entityId: varchar("entity_id").references(() => caCompanyEntities.id, {
			onDelete: "set null",
		}),
		clientName: varchar("client_name", { length: 200 }).notNull(),
		engagementType: varchar("engagement_type", { length: 30 })
			.$type<SignoffEngagementType>()
			.notNull(),
		assessmentOrFy: varchar("assessment_or_fy", { length: 20 }).notNull(),
		preparerMemberId: varchar("preparer_member_id"),
		preparerName: varchar("preparer_name", { length: 160 }),
		preparedAt: timestamp("prepared_at"),
		reviewerMemberId: varchar("reviewer_member_id"),
		reviewerName: varchar("reviewer_name", { length: 160 }),
		reviewedAt: timestamp("reviewed_at"),
		partnerMemberId: varchar("partner_member_id"),
		partnerName: varchar("partner_name", { length: 160 }),
		partnerApprovedAt: timestamp("partner_approved_at"),
		eqcrRequired: boolean("eqcr_required").notNull().default(false),
		eqcrReviewerMemberId: varchar("eqcr_reviewer_member_id"),
		eqcrReviewerName: varchar("eqcr_reviewer_name", { length: 160 }),
		eqcrCompletedAt: timestamp("eqcr_completed_at"),
		status: varchar("status", { length: 25 })
			.$type<SignoffStatus>()
			.notNull()
			.default("DRAFT"),
		rejectionReason: text("rejection_reason"),
		checklistSnapshot: jsonb("checklist_snapshot")
			.$type<Array<{ item: string; checked: boolean }>>()
			.default([]),
		signoffHash: varchar("signoff_hash", { length: 64 }),
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ca_signoffs_partner_status").on(table.caPartnerId, table.status),
		uniqueIndex("uq_ca_signoffs_idempotency").on(table.idempotencyKey),
	],
);

/**
 * 3. Centralized ICAI UDIN Register (15-Day Generation & 60-Day Revocation SLA)
 */
export const caUdinRegister = pgTable(
	"ca_udin_register",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		udin: varchar("udin", { length: 18 }).notNull(),
		icaiMembershipNumber: varchar("icai_membership_number", {
			length: 12,
		}).notNull(),
		documentCategory: varchar("document_category", { length: 30 })
			.$type<UdinDocumentCategory>()
			.notNull(),
		documentDescription: text("document_description").notNull(),
		clientName: varchar("client_name", { length: 200 }).notNull(),
		maskedClientPan: varchar("masked_client_pan", { length: 16 }),
		caseId: varchar("case_id"),
		entityId: varchar("entity_id"),
		financialYear: varchar("financial_year", { length: 15 }).notNull(),
		documentDate: varchar("document_date", { length: 20 }).notNull(),
		udinGeneratedDate: varchar("udin_generated_date", { length: 20 }).notNull(),
		revocationDeadlineDate: varchar("revocation_deadline_date", {
			length: 20,
		}).notNull(),
		lateGenerationFlag: boolean("late_generation_flag")
			.notNull()
			.default(false),
		verificationStatus: varchar("verification_status", { length: 25 })
			.notNull()
			.default("FORMAT_VALID"),
		revokedAt: timestamp("revoked_at"),
		revocationReason: text("revocation_reason"),
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("uq_ca_udin_register_udin").on(table.udin),
		index("idx_ca_udin_partner_status").on(
			table.caPartnerId,
			table.verificationStatus,
		),
		uniqueIndex("uq_ca_udin_idempotency").on(table.idempotencyKey),
	],
);

/**
 * 4. ISQM 1 / SQC 1 / SA 210 Quality Compliance & Peer Review Records
 */
export const caQualityComplianceRecords = pgTable(
	"ca_quality_compliance_records",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		recordType: varchar("record_type", { length: 35 })
			.$type<QualityRecordType>()
			.notNull(),
		clientName: varchar("client_name", { length: 200 }).notNull(),
		maskedClientPan: varchar("masked_client_pan", { length: 16 }),
		caseId: varchar("case_id"),
		entityId: varchar("entity_id"),
		financialYear: varchar("financial_year", { length: 15 }).notNull(),
		riskScore: integer("risk_score").notNull().default(20),
		riskRating: varchar("risk_rating", { length: 20 }).notNull().default("LOW"),
		eqcrTriggered: boolean("eqcr_triggered").notNull().default(false),
		independenceConfirmed: boolean("independence_confirmed")
			.notNull()
			.default(false),
		conflictDisclosure: text("conflict_disclosure"),
		engagementScope: text("engagement_scope"),
		feeAgreedInr: decimal("fee_agreed_inr", { precision: 14, scale: 2 }).default(
			"0",
		),
		signedByClientAt: timestamp("signed_by_client_at"),
		signedByPartnerAt: timestamp("signed_by_partner_at"),
		status: varchar("status", { length: 25 }).notNull().default("DRAFT"),
		checklistItems: jsonb("checklist_items")
			.$type<Array<{ label: string; completed: boolean }>>()
			.default([]),
		documentHash: varchar("document_hash", { length: 64 }),
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ca_quality_partner_type").on(
			table.caPartnerId,
			table.recordType,
		),
		uniqueIndex("uq_ca_quality_idempotency").on(table.idempotencyKey),
	],
);

/**
 * 5. Indexed Working Papers Vault with 8-Year WORM Retention Lock
 */
export const caWorkingPapers = pgTable(
	"ca_working_papers",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		caseId: varchar("case_id"),
		entityId: varchar("entity_id"),
		clientName: varchar("client_name", { length: 200 }).notNull(),
		financialYear: varchar("financial_year", { length: 15 }).notNull(),
		folderSection: varchar("folder_section", { length: 30 })
			.$type<WorkingPaperFolder>()
			.notNull(),
		indexCode: varchar("index_code", { length: 20 }).notNull(),
		title: varchar("title", { length: 200 }).notNull(),
		fileName: varchar("file_name", { length: 255 }).notNull(),
		mimeType: varchar("mime_type", { length: 100 })
			.notNull()
			.default("application/pdf"),
		fileSizeBytes: integer("file_size_bytes").notNull().default(0),
		storagePath: text("storage_path"),
		sha256Checksum: varchar("sha256_checksum", { length: 64 }).notNull(),
		versionNumber: integer("version_number").notNull().default(1),
		uploadedBy: varchar("uploaded_by", { length: 160 }).notNull(),
		reviewedBy: varchar("reviewed_by", { length: 160 }),
		reviewedAt: timestamp("reviewed_at"),
		wormLocked: boolean("worm_locked").notNull().default(false),
		wormLockedAt: timestamp("worm_locked_at"),
		retentionUntil: varchar("retention_until", { length: 20 }).notNull(),
		notes: text("notes"),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ca_workpapers_partner_folder").on(
			table.caPartnerId,
			table.folderSection,
		),
		index("idx_ca_workpapers_case").on(table.caseId),
	],
);

/**
 * 6. Time, WIP & Engagement Billing Entries (SAC 998221)
 */
export const caEngagementTimeEntries = pgTable(
	"ca_engagement_time_entries",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		memberId: varchar("member_id").references(() => caFirmMembers.id, {
			onDelete: "set null",
		}),
		memberName: varchar("member_name", { length: 160 }).notNull(),
		caseId: varchar("case_id"),
		entityId: varchar("entity_id"),
		clientName: varchar("client_name", { length: 200 }).notNull(),
		workCategory: varchar("work_category", { length: 30 })
			.$type<TimeWorkCategory>()
			.notNull(),
		workDate: varchar("work_date", { length: 20 }).notNull(),
		durationMinutes: integer("duration_minutes").notNull(),
		billable: boolean("billable").notNull().default(true),
		hourlyRateInr: decimal("hourly_rate_inr", {
			precision: 10,
			scale: 2,
		}).notNull(),
		billableAmountInr: decimal("billable_amount_inr", {
			precision: 12,
			scale: 2,
		}).notNull(),
		billedStatus: varchar("billed_status", { length: 20 })
			.notNull()
			.default("WIP"),
		invoiceNumber: varchar("invoice_number", { length: 60 }),
		sacCode: varchar("sac_code", { length: 15 }).notNull().default("998221"),
		notes: text("notes"),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ca_time_entries_partner_status").on(
			table.caPartnerId,
			table.billedStatus,
		),
	],
);

// Zod insert schemas
export const insertCaFirmMemberSchema = createInsertSchema(caFirmMembers).omit({
	id: true,
	createdAt: true,
	updatedAt: true,
});
export const insertCaEngagementSignoffSchema = createInsertSchema(
	caEngagementSignoffs,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCaUdinRegisterSchema = createInsertSchema(
	caUdinRegister,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCaQualityComplianceRecordSchema = createInsertSchema(
	caQualityComplianceRecords,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCaWorkingPaperSchema = createInsertSchema(
	caWorkingPapers,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCaEngagementTimeEntrySchema = createInsertSchema(
	caEngagementTimeEntries,
).omit({ id: true, createdAt: true, updatedAt: true });

// Inferred types
export type CaFirmMember = typeof caFirmMembers.$inferSelect;
export type CaEngagementSignoff = typeof caEngagementSignoffs.$inferSelect;
export type CaUdinRegisterEntry = typeof caUdinRegister.$inferSelect;
export type CaQualityComplianceRecord =
	typeof caQualityComplianceRecords.$inferSelect;
export type CaWorkingPaper = typeof caWorkingPapers.$inferSelect;
export type CaEngagementTimeEntry = typeof caEngagementTimeEntries.$inferSelect;
