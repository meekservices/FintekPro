import { sql } from "drizzle-orm";
import {
	boolean,
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	varchar,
} from "drizzle-orm/pg-core";

/**
 * Country-Wise Executable Policy-as-Code & Autonomous SOP Schema
 *
 * Enables FintekPro to self-manage across jurisdictions using versioned,
 * cryptographically hashed policy bundles, country-scoped kill-switches,
 * and 3-tier autonomous SOP playbooks with strict 4-eyes governance.
 */

export const countryPolicyBundles = pgTable(
	"country_policy_bundles",
	{
		id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
		tenantId: varchar("tenant_id").notNull().default("default"),
		countryCode: varchar("country_code", { length: 16 }).notNull(), // IN | IN-IFSC | US | GB | EU | SG | AE
		version: varchar("version", { length: 32 }).notNull(),
		operationalMode: varchar("operational_mode", { length: 24 })
			.notNull()
			.default("ACTIVE"), // ACTIVE | ADVISORY_ONLY | READ_ONLY | HALTED
		policyPayload: jsonb("policy_payload").notNull(),
		policyHash: varchar("policy_hash", { length: 64 }).notNull(),
		approvedByMaker: varchar("approved_by_maker", { length: 128 }),
		approvedByChecker: varchar("approved_by_checker", { length: 128 }),
		effectiveFrom: timestamp("effective_from").defaultNow().notNull(),
		isActive: boolean("is_active").notNull().default(true),
		source: varchar("source", { length: 32 }).notNull().default("system"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("uq_country_policy_tenant_country_version").on(
			table.tenantId,
			table.countryCode,
			table.version,
		),
		index("idx_country_policy_active").on(
			table.tenantId,
			table.countryCode,
			table.isActive,
		),
	],
);

export const sopPlaybooks = pgTable(
	"sop_playbooks",
	{
		id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
		tenantId: varchar("tenant_id").notNull().default("default"),
		sopCode: varchar("sop_code", { length: 64 }).notNull(),
		countryCode: varchar("country_code", { length: 16 }).notNull().default("*"), // "*" = global
		title: text("title").notNull(),
		autonomyTier: varchar("autonomy_tier", { length: 32 }).notNull(), // TIER_0_AUTONOMOUS | TIER_1_MAKER_CHECKER | TIER_2_HUMAN_REQUIRED
		triggerEvent: varchar("trigger_event", { length: 64 }).notNull(),
		slaMinutes: integer("sla_minutes").notNull().default(60),
		steps: jsonb("steps").notNull(),
		version: varchar("version", { length: 32 }).notNull().default("1.0.0"),
		isActive: boolean("is_active").notNull().default(true),
		source: varchar("source", { length: 32 }).notNull().default("system"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("uq_sop_playbook_code_country_version").on(
			table.tenantId,
			table.sopCode,
			table.countryCode,
			table.version,
		),
		index("idx_sop_playbook_trigger").on(table.triggerEvent, table.isActive),
	],
);

export const sopExecutions = pgTable(
	"sop_executions",
	{
		id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
		tenantId: varchar("tenant_id").notNull().default("default"),
		playbookId: varchar("playbook_id").references(() => sopPlaybooks.id),
		sopCode: varchar("sop_code", { length: 64 }).notNull(),
		countryCode: varchar("country_code", { length: 16 }).notNull(),
		autonomyTier: varchar("autonomy_tier", { length: 32 }).notNull(),
		status: varchar("status", { length: 32 }).notNull(), // EXECUTED_AUTONOMOUSLY | PENDING_APPROVAL | APPROVED | REJECTED | BLOCKED_TIER_2 | FAILED
		slaDeadlineAt: timestamp("sla_deadline_at"),
		makerId: varchar("maker_id", { length: 128 }),
		checkerId: varchar("checker_id", { length: 128 }),
		evidencePayload: jsonb("evidence_payload"),
		evidenceHash: varchar("evidence_hash", { length: 64 }).notNull(),
		engineVersion: varchar("engine_version", { length: 32 }).notNull(),
		source: varchar("source", { length: 32 }).notNull().default("system"),
		completedAt: timestamp("completed_at"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_sop_exec_country_status").on(table.countryCode, table.status),
		index("idx_sop_exec_sla").on(table.slaDeadlineAt),
	],
);
