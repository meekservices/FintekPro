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
import { agentItrCases } from "./agents";

export type ClientApprovalStatus =
	| "PENDING_APPROVAL"
	| "APPROVED"
	| "EXPIRED"
	| "REVOKED";

export type CaSaasTierKey = "CA_STARTER" | "CA_PROFESSIONAL" | "CA_ENTERPRISE";
export type CaSaasBillingCycle = "MONTHLY" | "ANNUAL";
export type CaSaasSubscriptionStatus =
	| "ACTIVE"
	| "PAUSED"
	| "EXPIRED"
	| "CANCELLED";

/**
 * 1. Persisted Client Computation Approval Tokens
 *
 * Replaces volatile in-memory Map in ca-client-approval-service.ts.
 * Stores only SHA-256 hash of approval token plus immutable computation snapshot.
 */
export const caClientApprovalTokens = pgTable(
	"ca_client_approval_tokens",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caseId: varchar("case_id")
			.notNull()
			.references(() => agentItrCases.id, { onDelete: "cascade" }),
		caPartnerId: varchar("ca_partner_id").notNull(),
		tokenHash: varchar("token_hash", { length: 64 }).notNull(),
		computationSnapshot: jsonb("computation_snapshot")
			.$type<Record<string, unknown>>()
			.notNull(),
		statutoryDeclaration: text("statutory_declaration").notNull(),
		status: varchar("status", { length: 25 })
			.$type<ClientApprovalStatus>()
			.notNull()
			.default("PENDING_APPROVAL"),
		expiresAt: timestamp("expires_at").notNull(),
		approvedAt: timestamp("approved_at"),
		approverIp: varchar("approver_ip", { length: 64 }),
		approverUserAgent: text("approver_user_agent"),
		panLast4Verified: boolean("pan_last4_verified").notNull().default(false),
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("uq_ca_approval_token_hash").on(table.tokenHash),
		index("idx_ca_approval_case_id").on(table.caseId),
		index("idx_ca_approval_partner").on(table.caPartnerId),
		uniqueIndex("uq_ca_approval_idempotency").on(table.idempotencyKey),
	],
);

/**
 * 2. Persisted CA Practice SaaS Subscriptions
 *
 * Replaces volatile in-memory Map in ca-saas-subscription-service.ts.
 * Records full GST-compliant billing metadata (SAC 998315) and RBI pre-debit schedule.
 */
export const caSaasSubscriptions = pgTable(
	"ca_saas_subscriptions",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		subscriptionId: varchar("subscription_id", { length: 60 }).notNull(),
		caUserId: varchar("ca_user_id").notNull(),
		caPartnerId: varchar("ca_partner_id"),
		tierKey: varchar("tier_key", { length: 30 })
			.$type<CaSaasTierKey>()
			.notNull(),
		billingCycle: varchar("billing_cycle", { length: 20 })
			.$type<CaSaasBillingCycle>()
			.notNull(),
		status: varchar("status", { length: 20 })
			.$type<CaSaasSubscriptionStatus>()
			.notNull()
			.default("ACTIVE"),
		supplierStateCode: varchar("supplier_state_code", { length: 5 })
			.notNull()
			.default("27"),
		clientStateCode: varchar("client_state_code", { length: 5 })
			.notNull()
			.default("27"),
		baseAmountInr: decimal("base_amount_inr", {
			precision: 12,
			scale: 2,
		}).notNull(),
		cgstAmountInr: decimal("cgst_amount_inr", { precision: 12, scale: 2 })
			.notNull()
			.default("0"),
		sgstAmountInr: decimal("sgst_amount_inr", { precision: 12, scale: 2 })
			.notNull()
			.default("0"),
		igstAmountInr: decimal("igst_amount_inr", { precision: 12, scale: 2 })
			.notNull()
			.default("0"),
		totalPayableInr: decimal("total_payable_inr", {
			precision: 12,
			scale: 2,
		}).notNull(),
		sacCode: varchar("sac_code", { length: 15 }).notNull().default("998315"),
		startDate: timestamp("start_date").notNull(),
		currentPeriodEnd: timestamp("current_period_end").notNull(),
		nextBillingDate: timestamp("next_billing_date").notNull(),
		preDebitNoticeDate: timestamp("pre_debit_notice_date").notNull(),
		autoRenew: boolean("auto_renew").notNull().default(true),
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("uq_ca_saas_sub_id").on(table.subscriptionId),
		index("idx_ca_saas_user_status").on(table.caUserId, table.status),
		uniqueIndex("uq_ca_saas_idempotency").on(table.idempotencyKey),
	],
);

/**
 * 3. Persisted CA Partner Fee Schedules
 *
 * Replaces hardcoded fee card in ca-dashboard.tsx.
 */
export const caPartnerFeeSchedules = pgTable(
	"ca_partner_fee_schedules",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		partnerId: varchar("partner_id").notNull(),
		baseFeeItr1: integer("base_fee_itr1").notNull().default(500),
		baseFeeItr2: integer("base_fee_itr2").notNull().default(1500),
		baseFeeItr3: integer("base_fee_itr3").notNull().default(3000),
		baseFeeItr4: integer("base_fee_itr4").notNull().default(2000),
		baseFeeGstMonthly: integer("base_fee_gst_monthly").notNull().default(1500),
		baseFeeNoticeReply: integer("base_fee_notice_reply").notNull().default(2999),
		baseFeeForm15cb: integer("base_fee_form_15cb").notNull().default(3499),
		currency: varchar("currency", { length: 10 }).notNull().default("INR"),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [uniqueIndex("uq_ca_fee_schedule_partner").on(table.partnerId)],
);

// Zod insert schemas
export const insertCaClientApprovalTokenSchema = createInsertSchema(
	caClientApprovalTokens,
	{
		status: z
			.enum(["PENDING_APPROVAL", "APPROVED", "EXPIRED", "REVOKED"])
			.optional(),
	},
).omit({ id: true, createdAt: true, updatedAt: true });

export const insertCaSaasSubscriptionSchema = createInsertSchema(
	caSaasSubscriptions,
	{
		tierKey: z.enum(["CA_STARTER", "CA_PROFESSIONAL", "CA_ENTERPRISE"]),
		billingCycle: z.enum(["MONTHLY", "ANNUAL"]),
		status: z.enum(["ACTIVE", "PAUSED", "EXPIRED", "CANCELLED"]).optional(),
	},
).omit({ id: true, createdAt: true, updatedAt: true });

export const insertCaPartnerFeeScheduleSchema = createInsertSchema(
	caPartnerFeeSchedules,
	{
		baseFeeItr1: z.coerce.number().int().min(0).max(500000),
		baseFeeItr2: z.coerce.number().int().min(0).max(500000),
		baseFeeItr3: z.coerce.number().int().min(0).max(500000),
		baseFeeItr4: z.coerce.number().int().min(0).max(500000),
		baseFeeGstMonthly: z.coerce.number().int().min(0).max(500000),
		baseFeeNoticeReply: z.coerce.number().int().min(0).max(500000),
		baseFeeForm15cb: z.coerce.number().int().min(0).max(500000),
	},
).omit({ id: true, createdAt: true, updatedAt: true });

export type CaClientApprovalToken = typeof caClientApprovalTokens.$inferSelect;
export type InsertCaClientApprovalToken =
	typeof caClientApprovalTokens.$inferInsert;
export type CaSaasSubscription = typeof caSaasSubscriptions.$inferSelect;
export type InsertCaSaasSubscription = typeof caSaasSubscriptions.$inferInsert;
export type CaPartnerFeeSchedule = typeof caPartnerFeeSchedules.$inferSelect;
export type InsertCaPartnerFeeSchedule =
	typeof caPartnerFeeSchedules.$inferInsert;
