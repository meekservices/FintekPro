import { sql } from "drizzle-orm";
import {
	pgTable,
	text,
	varchar,
	timestamp,
	boolean,
	index,
	jsonb,
	decimal,
	uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { users } from "./users";

export type CompanyEntityType =
	| "LLP"
	| "PRIVATE_LIMITED"
	| "PUBLIC_LIMITED"
	| "OPC"
	| "PARTNERSHIP"
	| "PROPRIETORSHIP"
	| "TRUST"
	| "AOP_BOI";

export type ComplianceRegime =
	| "GST"
	| "INCOME_TAX"
	| "TDS_TCS"
	| "ROC_MCA"
	| "PROFESSIONAL_TAX"
	| "UDYAM_MSME"
	| "EPF_ESIC"
	| "STATE_LICENSE";

export type NoticeRegime =
	| "INCOME_TAX"
	| "GST"
	| "TDS_TRACES"
	| "ROC_MCA"
	| "PROFESSIONAL_TAX"
	| "EPF_ESIC";

export type ComplianceFilingStatus =
	| "UPCOMING"
	| "IN_PROGRESS"
	| "PENDING_OTP"
	| "FILED"
	| "APPROVED"
	| "OVERDUE"
	| "NOT_APPLICABLE";

export type ChangeWorkflowType =
	| "NAME_CHANGE"
	| "REGISTERED_OFFICE_CHANGE"
	| "PARTNER_DIRECTOR_CHANGE"
	| "BANK_ACCOUNT_CHANGE";

export interface AuthorizedSignatoryInfo {
	name: string;
	role: string; // e.g. "Designated Partner & Primary Authorized Signatory"
	dinOrPan?: string;
	email?: string;
	mobile?: string;
	isPrimary?: boolean;
}

export interface PrimaryBankInfo {
	bankName: string;
	branch?: string;
	accountType: "CURRENT" | "SAVINGS" | "OD";
	accountNumberMasked: string;
	ifsc?: string;
	nameUpdated?: boolean;
}

export interface CertificateVaultItem {
	type:
		| "COI"
		| "PAN"
		| "TAN"
		| "GST_REG_06"
		| "UDYAM"
		| "PTEC"
		| "PTRC"
		| "EPF"
		| "ESIC"
		| "SHOPS_ESTAB"
		| "CANCELLED_CHEQUE"
		| "OTHER";
	label: string;
	issueDate?: string;
	validTill?: string;
	documentUrl?: string;
	arnOrReference?: string;
}

export interface ChangeWorkflowStep {
	stepKey: string;
	label: string;
	portal: string;
	order: number;
	status: "PENDING" | "IN_PROGRESS" | "PENDING_OTP" | "COMPLETED" | "NOT_APPLICABLE";
	arnOrReference?: string;
	completedAt?: string;
	notes?: string;
}

/**
 * 1. Central Client Company / LLP Compliance Master
 */
export const caCompanyEntities = pgTable(
	"ca_company_entities",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		clientUserId: varchar("client_user_id").references(() => users.id),

		// Identity
		entityType: varchar("entity_type", { length: 30 }).notNull().$type<CompanyEntityType>(),
		legalName: varchar("legal_name", { length: 255 }).notNull(),
		tradeName: varchar("trade_name", { length: 255 }),
		cinOrLlpin: varchar("cin_or_llpin", { length: 30 }),
		pan: varchar("pan", { length: 20 }).notNull(),
		panHash: varchar("pan_hash", { length: 64 }),
		encryptedPan: text("encrypted_pan"),
		maskedPan: varchar("masked_pan", { length: 16 }),
		tan: varchar("tan", { length: 20 }),
		incorporationDate: varchar("incorporation_date", { length: 20 }),
		registeredState: varchar("registered_state", { length: 60 }).notNull().default("Karnataka"),
		registeredAddress: text("registered_address"),

		// Udyam / MSME
		udyamNumber: varchar("udyam_number", { length: 30 }),
		udyamCategory: varchar("udyam_category", { length: 20 }), // MICRO | SMALL | MEDIUM
		udyamNicCodes: jsonb("udyam_nic_codes").$type<string[]>().default([]),

		// Professional Tax (State-wise)
		ptecNumber: varchar("ptec_number", { length: 40 }),
		ptrcNumber: varchar("ptrc_number", { length: 40 }),
		ptState: varchar("pt_state", { length: 60 }),

		// Labour & State Licenses
		epfCode: varchar("epf_code", { length: 40 }),
		esicCode: varchar("esic_code", { length: 40 }),
		shopsEstabNumber: varchar("shops_estab_number", { length: 60 }),
		shopsEstabValidTill: varchar("shops_estab_valid_till", { length: 20 }),
		tradeLicenseNumber: varchar("trade_license_number", { length: 60 }),

		// Tax & Filing Flags
		gstFilingScheme: varchar("gst_filing_scheme", { length: 20 }).default("MONTHLY"), // MONTHLY | QRMP | COMPOSITION | EXEMPT
		isTaxAuditApplicable: boolean("is_tax_audit_applicable").default(false).notNull(),
		managedByDesk: varchar("managed_by_desk", { length: 40 }).default("CA_PRACTICE").notNull(), // EXECUTIVE_DESK | CA_PRACTICE
		isOwnCompany: boolean("is_own_company").default(false).notNull(),
		status: varchar("status", { length: 20 }).default("ACTIVE").notNull(),

		// Structured Metadata
		authorizedSignatories: jsonb("authorized_signatories")
			.$type<AuthorizedSignatoryInfo[]>()
			.default([]),
		primaryBankDetails: jsonb("primary_bank_details").$type<PrimaryBankInfo | null>(),
		certificateVault: jsonb("certificate_vault").$type<CertificateVaultItem[]>().default([]),

		// GCR v1.0 Audit Columns
		source: varchar("source", { length: 20 }).default("api").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ca_company_entities_partner").on(table.caPartnerId),
		index("idx_ca_company_entities_pan").on(table.pan),
		index("idx_ca_company_entities_pan_hash").on(table.panHash),
		uniqueIndex("uq_ca_company_entities_partner_pan_hash").on(
			table.caPartnerId,
			table.panHash,
		),
	],
);

/**
 * 2. Multi-State GSTIN Registrations per Company Entity
 */
export const caEntityGstins = pgTable(
	"ca_entity_gstins",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		entityId: varchar("entity_id")
			.notNull()
			.references(() => caCompanyEntities.id, { onDelete: "cascade" }),
		caPartnerId: varchar("ca_partner_id").notNull(),
		gstin: varchar("gstin", { length: 20 }).notNull(),
		stateCode: varchar("state_code", { length: 5 }).notNull(),
		stateName: varchar("state_name", { length: 60 }).notNull(),
		legalNameOnGstn: varchar("legal_name_on_gstn", { length: 255 }).notNull(),
		tradeNameOnGstn: varchar("trade_name_on_gstn", { length: 255 }),
		registrationType: varchar("registration_type", { length: 30 }).default("REGULAR").notNull(),
		filingFrequency: varchar("filing_frequency", { length: 20 }).default("MONTHLY").notNull(),
		lutArn: varchar("lut_arn", { length: 40 }),
		lutValidTill: varchar("lut_valid_till", { length: 20 }),
		eWayBillSynced: boolean("e_way_bill_synced").default(false).notNull(),
		eInvoiceEnabled: boolean("e_invoice_enabled").default(false).notNull(),
		reg06IssueDate: varchar("reg06_issue_date", { length: 20 }),
		reg06DocumentUrl: text("reg06_document_url"),
		status: varchar("status", { length: 20 }).default("ACTIVE").notNull(),
		source: varchar("source", { length: 20 }).default("api").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ca_entity_gstins_entity").on(table.entityId),
		uniqueIndex("uq_ca_entity_gstins_entity_gstin").on(table.entityId, table.gstin),
	],
);

/**
 * 3. Statutory Compliance Filings & Challan Tracker
 */
export const caEntityComplianceFilings = pgTable(
	"ca_entity_compliance_filings",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		entityId: varchar("entity_id")
			.notNull()
			.references(() => caCompanyEntities.id, { onDelete: "cascade" }),
		caPartnerId: varchar("ca_partner_id").notNull(),
		regime: varchar("regime", { length: 30 }).notNull().$type<ComplianceRegime>(),
		formCode: varchar("form_code", { length: 50 }).notNull(),
		title: varchar("title", { length: 200 }).notNull(),
		statutorySection: varchar("statutory_section", { length: 120 }),
		period: varchar("period", { length: 40 }).notNull(),
		financialYear: varchar("financial_year", { length: 15 }).notNull(),
		dueDate: varchar("due_date", { length: 20 }).notNull(),
		filedDate: varchar("filed_date", { length: 20 }),
		arnOrAckNumber: varchar("arn_or_ack_number", { length: 60 }),
		challanNumber: varchar("challan_number", { length: 60 }),
		taxPaidAmount: decimal("tax_paid_amount", { precision: 14, scale: 2 }).default("0"),
		lateFeeAmount: decimal("late_fee_amount", { precision: 14, scale: 2 }).default("0"),
		status: varchar("status", { length: 25 })
			.default("UPCOMING")
			.notNull()
			.$type<ComplianceFilingStatus>(),
		notes: text("notes"),
		documentUrl: text("document_url"),
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		source: varchar("source", { length: 20 }).default("api").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ca_entity_filings_entity").on(table.entityId),
		index("idx_ca_entity_filings_regime_due").on(table.regime, table.dueDate),
		uniqueIndex("uq_ca_entity_filings_idempotency").on(table.idempotencyKey),
	],
);

/**
 * 4. Unified Multi-Regime Notice Desk (ITD, GST, TDS/TRACES, ROC/MCA, PT, EPF/ESIC)
 */
export const caEntityNotices = pgTable(
	"ca_entity_notices",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		entityId: varchar("entity_id")
			.notNull()
			.references(() => caCompanyEntities.id, { onDelete: "cascade" }),
		caPartnerId: varchar("ca_partner_id").notNull(),
		regime: varchar("regime", { length: 30 }).notNull().$type<NoticeRegime>(),
		noticeSection: varchar("notice_section", { length: 60 }).notNull(),
		dinOrReferenceNo: varchar("din_or_reference_no", { length: 80 }).notNull(),
		assessmentOrTaxPeriod: varchar("assessment_or_tax_period", { length: 40 }).notNull(),
		issueDate: varchar("issue_date", { length: 20 }).notNull(),
		responseDueDate: varchar("response_due_date", { length: 20 }).notNull(),
		demandAmount: decimal("demand_amount", { precision: 14, scale: 2 }).default("0"),
		issueSummary: text("issue_summary"),
		status: varchar("status", { length: 25 }).default("OPEN").notNull(), // OPEN | DRAFTING | REPLIED | HEARING_SCHEDULED | APPEAL_FILED | CLOSED
		rebuttalDraft: text("rebuttal_draft"),
		replyAckNumber: varchar("reply_ack_number", { length: 60 }),
		attachmentUrl: text("attachment_url"),
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		source: varchar("source", { length: 20 }).default("api").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ca_entity_notices_entity").on(table.entityId),
		index("idx_ca_entity_notices_regime_status").on(table.regime, table.status),
		uniqueIndex("uq_ca_entity_notices_idempotency").on(table.idempotencyKey),
	],
);

/**
 * 5. Persisted DSC Token Registry (replaces in-memory store in ca-dsc-service.ts)
 */
export const caEntityDscTokens = pgTable(
	"ca_entity_dsc_tokens",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		entityId: varchar("entity_id").references(() => caCompanyEntities.id, { onDelete: "set null" }),
		partnerId: varchar("partner_id").notNull(),
		holderName: varchar("holder_name", { length: 180 }).notNull(),
		holderPanOrDin: varchar("holder_pan_or_din", { length: 30 }).notNull(),
		holderType: varchar("holder_type", { length: 30 }).notNull(), // CA_PARTNER | CORPORATE_DIRECTOR | INDIVIDUAL_CLIENT
		certifyingAuthority: varchar("certifying_authority", { length: 40 }).notNull(),
		serialNumber: varchar("serial_number", { length: 80 }).notNull(),
		certificateClass: varchar("certificate_class", { length: 40 }).notNull(),
		validFrom: varchar("valid_from", { length: 20 }).notNull(),
		validTo: varchar("valid_to", { length: 20 }).notNull(),
		contactEmail: varchar("contact_email", { length: 120 }),
		contactMobile: varchar("contact_mobile", { length: 20 }),
		renewalOrdered: boolean("renewal_ordered").default(false).notNull(),
		custodyStatus: varchar("custody_status", { length: 30 }).default("IN_VAULT").notNull(), // IN_VAULT | CHECKED_OUT | LOST | RETURNED_TO_CLIENT
		custodyHolder: varchar("custody_holder", { length: 120 }),
		lastCheckedOutAt: timestamp("last_checked_out_at"),
		source: varchar("source", { length: 20 }).default("api").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ca_entity_dsc_partner").on(table.partnerId),
		index("idx_ca_entity_dsc_entity").on(table.entityId),
	],
);

/**
 * 6. Event-Driven Statutory Change Checklists (e.g., Company Name Change across MCA -> PAN -> Bank -> GST -> Udyam -> PT)
 */
export const caEntityChangeWorkflows = pgTable(
	"ca_entity_change_workflows",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		entityId: varchar("entity_id")
			.notNull()
			.references(() => caCompanyEntities.id, { onDelete: "cascade" }),
		caPartnerId: varchar("ca_partner_id").notNull(),
		workflowType: varchar("workflow_type", { length: 40 }).notNull().$type<ChangeWorkflowType>(),
		title: varchar("title", { length: 200 }).notNull(),
		oldValue: text("old_value"),
		newValue: text("new_value"),
		effectiveDate: varchar("effective_date", { length: 20 }),
		steps: jsonb("steps").$type<ChangeWorkflowStep[]>().default([]).notNull(),
		status: varchar("status", { length: 25 }).default("IN_PROGRESS").notNull(), // IN_PROGRESS | COMPLETED
		source: varchar("source", { length: 20 }).default("api").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [index("idx_ca_entity_workflows_entity").on(table.entityId)],
);

// Zod insert schemas
export const insertCaCompanyEntitySchema = createInsertSchema(caCompanyEntities);
export const insertCaEntityGstinSchema = createInsertSchema(caEntityGstins);
export const insertCaEntityComplianceFilingSchema = createInsertSchema(caEntityComplianceFilings);
export const insertCaEntityNoticeSchema = createInsertSchema(caEntityNotices);
export const insertCaEntityDscTokenSchema = createInsertSchema(caEntityDscTokens);
export const insertCaEntityChangeWorkflowSchema = createInsertSchema(caEntityChangeWorkflows);

export type CaCompanyEntity = typeof caCompanyEntities.$inferSelect;
export type InsertCaCompanyEntity = typeof caCompanyEntities.$inferInsert;
export type CaEntityGstin = typeof caEntityGstins.$inferSelect;
export type CaEntityComplianceFiling = typeof caEntityComplianceFilings.$inferSelect;
export type CaEntityNotice = typeof caEntityNotices.$inferSelect;
export type CaEntityDscToken = typeof caEntityDscTokens.$inferSelect;
export type CaEntityChangeWorkflow = typeof caEntityChangeWorkflows.$inferSelect;
