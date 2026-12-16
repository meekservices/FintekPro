import { sql } from "drizzle-orm";
import {
	index,
	jsonb,
	numeric,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	varchar,
} from "drizzle-orm/pg-core";

/**
 * Institutional Double-Entry Accounting Ledger Schema (IBOR / ABOR)
 *
 * Enforces multi-tenant, multi-currency, append-only double-entry bookkeeping.
 * Every posted journal must satisfy SUM(debits) === SUM(credits) per currency.
 * Corrections are always recorded as reversing journals; ledger_entries are WORM.
 */

export const ledgerAccounts = pgTable(
	"ledger_accounts",
	{
		id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
		tenantId: varchar("tenant_id").notNull().default("default"),
		accountCode: varchar("account_code", { length: 64 }).notNull(),
		name: text("name").notNull(),
		accountType: varchar("account_type", { length: 24 }).notNull(), // ASSET | LIABILITY | EQUITY | REVENUE | EXPENSE
		currency: varchar("currency", { length: 3 }).notNull().default("INR"),
		ownerUserId: varchar("owner_user_id"),
		status: varchar("status", { length: 24 }).notNull().default("active"),
		metadata: jsonb("metadata"),
		source: varchar("source", { length: 32 }).notNull().default("system"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("uq_ledger_accounts_tenant_code_currency").on(
			table.tenantId,
			table.accountCode,
			table.currency,
		),
		index("idx_ledger_accounts_owner").on(table.ownerUserId),
	],
);

export const ledgerJournals = pgTable(
	"ledger_journals",
	{
		id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
		tenantId: varchar("tenant_id").notNull().default("default"),
		idempotencyKey: varchar("idempotency_key", { length: 128 }).notNull(),
		referenceType: varchar("reference_type", { length: 48 }).notNull(),
		referenceId: varchar("reference_id", { length: 128 }).notNull(),
		description: text("description").notNull(),
		effectiveDate: timestamp("effective_date").defaultNow().notNull(),
		postedBy: varchar("posted_by", { length: 128 }).notNull().default("system"),
		engineVersion: varchar("engine_version", { length: 32 })
			.notNull()
			.default("ledger-v1.0"),
		metadata: jsonb("metadata"),
		source: varchar("source", { length: 32 }).notNull().default("system"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("uq_ledger_journals_tenant_idempotency").on(
			table.tenantId,
			table.idempotencyKey,
		),
		index("idx_ledger_journals_reference").on(
			table.referenceType,
			table.referenceId,
		),
		index("idx_ledger_journals_effective_date").on(table.effectiveDate),
	],
);

export const ledgerEntries = pgTable(
	"ledger_entries",
	{
		id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
		journalId: varchar("journal_id")
			.references(() => ledgerJournals.id)
			.notNull(),
		accountId: varchar("account_id")
			.references(() => ledgerAccounts.id)
			.notNull(),
		direction: varchar("direction", { length: 8 }).notNull(), // DEBIT | CREDIT
		amount: numeric("amount", { precision: 24, scale: 8 }).notNull(),
		currency: varchar("currency", { length: 3 }).notNull(),
		fxRateToBase: numeric("fx_rate_to_base", { precision: 24, scale: 10 }),
		baseCurrency: varchar("base_currency", { length: 3 }),
		baseAmount: numeric("base_amount", { precision: 24, scale: 8 }),
		source: varchar("source", { length: 32 }).notNull().default("system"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ledger_entries_journal").on(table.journalId),
		index("idx_ledger_entries_account_currency").on(
			table.accountId,
			table.currency,
		),
	],
);
