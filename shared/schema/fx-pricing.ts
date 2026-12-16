import { sql } from "drizzle-orm";
import {
	boolean,
	index,
	integer,
	jsonb,
	numeric,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	varchar,
} from "drizzle-orm/pg-core";

/**
 * Institutional FX Markup, Spread & Corridor Fee Schedules
 *
 * Allows treasury/compliance admins to configure transparent FX spreads (in bps),
 * weekend liquidity surcharges, fixed wire/corridor fees, and volume tiers per
 * tenant, user segment, and currency corridor without code deployments.
 */

export const fxFeeSchedules = pgTable(
	"fx_fee_schedules",
	{
		id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
		tenantId: varchar("tenant_id").notNull().default("default"),
		name: text("name").notNull(),
		fromCurrency: varchar("from_currency", { length: 3 }).notNull().default("*"), // "*" = wildcard
		toCurrency: varchar("to_currency", { length: 3 }).notNull().default("*"),
		userSegment: varchar("user_segment", { length: 32 }).notNull().default("retail"), // retail | hni | uhni | institutional | partner_b2b
		rail: varchar("rail", { length: 32 }).notNull().default("internal"), // internal | lrs_wire | swift | ach | sepa | card
		minAmountUsd: numeric("min_amount_usd", { precision: 18, scale: 2 }).notNull().default("0"),
		maxAmountUsd: numeric("max_amount_usd", { precision: 18, scale: 2 }),
		markupBps: integer("markup_bps").notNull().default(45), // 45 bps = 0.45%
		weekendSurchargeBps: integer("weekend_surcharge_bps").notNull().default(50), // +0.50% off-market buffer
		fixedFeeAmount: numeric("fixed_fee_amount", { precision: 18, scale: 4 }).notNull().default("0"),
		fixedFeeCurrency: varchar("fixed_fee_currency", { length: 3 }).notNull().default("INR"),
		minFeeAmount: numeric("min_fee_amount", { precision: 18, scale: 4 }).notNull().default("0"),
		maxFeeAmount: numeric("max_fee_amount", { precision: 18, scale: 4 }),
		applyIndianGstSlab: boolean("apply_indian_gst_slab").notNull().default(true),
		isActive: boolean("is_active").notNull().default(true),
		source: varchar("source", { length: 32 }).notNull().default("system"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_fx_fee_schedules_lookup").on(
			table.tenantId,
			table.userSegment,
			table.rail,
			table.isActive,
		),
	],
);

/**
 * Auditable FX Conversion Quotes (Rate Locks + Collected Markup Revenue)
 *
 * Stores every quoted/executed FX conversion with mid-market rate, applied
 * customer rate, collected FX markup revenue, fixed fee, statutory GST, and
 * optional link to the posted Double-Entry Ledger journal.
 */
export const fxConversionQuotes = pgTable(
	"fx_conversion_quotes",
	{
		id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
		tenantId: varchar("tenant_id").notNull().default("default"),
		userId: varchar("user_id"),
		idempotencyKey: varchar("idempotency_key", { length: 128 }),
		scheduleId: varchar("schedule_id").references(() => fxFeeSchedules.id),
		fromCurrency: varchar("from_currency", { length: 3 }).notNull(),
		toCurrency: varchar("to_currency", { length: 3 }).notNull(),
		userSegment: varchar("user_segment", { length: 32 }).notNull().default("retail"),
		rail: varchar("rail", { length: 32 }).notNull().default("internal"),
		grossInputAmount: numeric("gross_input_amount", { precision: 24, scale: 8 }).notNull(),
		midMarketRate: numeric("mid_market_rate", { precision: 24, scale: 10 }).notNull(),
		effectiveCustomerRate: numeric("effective_customer_rate", { precision: 24, scale: 10 }).notNull(),
		markupBps: integer("markup_bps").notNull(),
		weekendSurchargeBps: integer("weekend_surcharge_bps").notNull().default(0),
		fxMarkupRevenue: numeric("fx_markup_revenue", { precision: 24, scale: 8 }).notNull(),
		fixedFeeAmount: numeric("fixed_fee_amount", { precision: 24, scale: 8 }).notNull().default("0"),
		statutoryGstAmount: numeric("statutory_gst_amount", { precision: 24, scale: 8 }).notNull().default("0"),
		netConvertedAmount: numeric("net_converted_amount", { precision: 24, scale: 8 }).notNull(),
		rateSource: varchar("rate_source", { length: 64 }).notNull(),
		engineVersion: varchar("engine_version", { length: 32 }).notNull(),
		status: varchar("status", { length: 24 }).notNull().default("quoted"), // quoted | locked | settled | expired
		expiresAt: timestamp("expires_at").notNull(),
		ledgerJournalId: varchar("ledger_journal_id"),
		explainabilityPayload: jsonb("explainability_payload"),
		source: varchar("source", { length: 32 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("uq_fx_quotes_tenant_idempotency").on(
			table.tenantId,
			table.idempotencyKey,
		),
		index("idx_fx_quotes_user_status").on(table.userId, table.status),
		index("idx_fx_quotes_expires_at").on(table.expiresAt),
	],
);
