/**
 * E*TRADE from Morgan Stanley — Stock Plan (RSU/ESPP/ESOP) & Foreign Asset Schema
 *
 * Stores linked E*TRADE Stock Plan accounts (via Direct OAuth 1.0a Vendor API,
 * SnapTrade/Yodlee aggregator, or statement import), individual RSU/ESPP/ESOP
 * tax lots, and generated Indian ITR Schedule FA / Form 67 snapshots.
 *
 * Compliant with FintekPro GCR v1.0:
 * - Every table includes created_at, updated_at, and source ('api' | 'system' | 'cron')
 * - OAuth tokens are stored encrypted (AES-256-GCM) and never logged in plaintext
 * - Account numbers are stored masked for display alongside hashed/external keys
 */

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

// ==================== 1. LINKED E*TRADE STOCK PLAN ACCOUNTS ====================

export const etradeStockPlanAccounts = pgTable(
	"etrade_stock_plan_accounts",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		userId: varchar("user_id")
			.references(() => users.id)
			.notNull(),

		// Connection Mode & Identity
		connectionMode: varchar("connection_mode", { length: 30 })
			.notNull()
			.default("STATEMENT_IMPORT"), // ETRADE_OAUTH | AGGREGATOR_SNAPTRADE | STATEMENT_IMPORT
		etradeAccountIdKey: varchar("etrade_account_id_key", { length: 128 }), // E*TRADE opaque accountIdKey
		accountNumberMasked: varchar("account_number_masked", { length: 32 }).notNull(), // e.g. ****4821
		accountName: varchar("account_name", { length: 150 }).default("E*TRADE Stock Plan"),
		accountType: varchar("account_type", { length: 40 }).default("STOCK_PLAN"), // STOCK_PLAN | INDIVIDUAL_BROKERAGE | JOINT
		employerName: varchar("employer_name", { length: 150 }),
		employerTicker: varchar("employer_ticker", { length: 16 }),

		// Encrypted OAuth 1.0a Credentials (AES-256-GCM ciphertext; never exposed via API)
		oauthTokenEncrypted: text("oauth_token_encrypted"),
		oauthTokenSecretEncrypted: text("oauth_token_secret_encrypted"),
		oauthExpiresAt: timestamp("oauth_expires_at"), // E*TRADE tokens expire daily at 00:00 US ET

		// External Aggregator Reference (Phase 1 fast-path via SnapTrade/Yodlee)
		aggregatorProvider: varchar("aggregator_provider", { length: 40 }),
		aggregatorAccountId: varchar("aggregator_account_id", { length: 128 }),

		// US Tax Certification (W-8BEN Tracking — 3-year renewal cycle)
		w8benStatus: varchar("w8ben_status", { length: 30 }).default("UNKNOWN"), // VALID | EXPIRING_SOON | EXPIRED | NOT_SUBMITTED | UNKNOWN
		w8benSubmittedAt: timestamp("w8ben_submitted_at"),
		w8benExpiresAt: timestamp("w8ben_expires_at"),
		dtaaDividendWithholdingPct: decimal("dtaa_dividend_withholding_pct", {
			precision: 5,
			scale: 2,
		}).default("25.00"),

		// Sync & Status
		status: varchar("status", { length: 30 }).notNull().default("connected"), // connected | token_expired | disconnected | error
		lastSyncAt: timestamp("last_sync_at"),
		lastSyncError: text("last_sync_error"),

		// Mandatory GCR v1.0 Audit Columns
		source: varchar("source", { length: 20 }).notNull().default("api"), // api | system | cron
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_etrade_accounts_user").on(table.userId),
		index("idx_etrade_accounts_status").on(table.status),
		uniqueIndex("uq_etrade_user_account_key").on(
			table.userId,
			table.etradeAccountIdKey,
		),
	],
);

export const insertEtradeStockPlanAccountSchema = createInsertSchema(
	etradeStockPlanAccounts,
).omit({ id: true, createdAt: true, updatedAt: true });

export type EtradeStockPlanAccount = typeof etradeStockPlanAccounts.$inferSelect;
export type InsertEtradeStockPlanAccount = z.infer<
	typeof insertEtradeStockPlanAccountSchema
>;

// ==================== 2. RSU / ESPP / ESOP HOLDINGS & TAX LOTS ====================

export const etradeEquityLots = pgTable(
	"etrade_equity_lots",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		userId: varchar("user_id")
			.references(() => users.id)
			.notNull(),
		accountId: varchar("account_id")
			.references(() => etradeStockPlanAccounts.id, { onDelete: "cascade" })
			.notNull(),

		// Security & Grant Identification
		symbol: varchar("symbol", { length: 16 }).notNull(),
		companyName: varchar("company_name", { length: 150 }),
		isin: varchar("isin", { length: 20 }),
		grantType: varchar("grant_type", { length: 20 }).notNull().default("RSU"), // RSU | ESPP | NQSO | ISO | OPEN_MARKET
		grantNumber: varchar("grant_number", { length: 64 }),
		externalLotId: varchar("external_lot_id", { length: 128 }),

		// Acquisition / Vesting Details (Essential for Indian ITR Schedule FA Table A3)
		acquisitionDate: timestamp("acquisition_date").notNull(), // Vest date for RSU, purchase date for ESPP
		quantity: decimal("quantity", { precision: 18, scale: 6 }).notNull(),
		costBasisPerShareUsd: decimal("cost_basis_per_share_usd", {
			precision: 15,
			scale: 4,
		}).notNull(), // FMV on vest date for RSU (already taxed as Indian perquisite)
		totalCostBasisUsd: decimal("total_cost_basis_usd", {
			precision: 18,
			scale: 2,
		}).notNull(),

		// Valuation & Peak Tracking (Calendar Year for Schedule FA)
		currentPriceUsd: decimal("current_price_usd", { precision: 15, scale: 4 }),
		peakPriceUsdCalendarYear: decimal("peak_price_usd_cy", {
			precision: 15,
			scale: 4,
		}),
		closingPriceUsdCalendarYear: decimal("closing_price_usd_cy", {
			precision: 15,
			scale: 4,
		}),
		dividendsReceivedUsd: decimal("dividends_received_usd", {
			precision: 15,
			scale: 2,
		}).default("0.00"),
		usTaxWithheldUsd: decimal("us_tax_withheld_usd", {
			precision: 15,
			scale: 2,
		}).default("0.00"),
		saleProceedsUsd: decimal("sale_proceeds_usd", {
			precision: 15,
			scale: 2,
		}).default("0.00"),

		// FX Rates (SBI TT Buying Rate per Rule 115 of Income Tax Rules)
		sbiTtRateAcquisition: decimal("sbi_tt_rate_acquisition", {
			precision: 10,
			scale: 4,
		}),
		sbiTtRatePeak: decimal("sbi_tt_rate_peak", { precision: 10, scale: 4 }),
		sbiTtRateClosing: decimal("sbi_tt_rate_closing", {
			precision: 10,
			scale: 4,
		}),

		// Status & Idempotency
		isSold: boolean("is_sold").default(false).notNull(),
		idempotencyKey: varchar("idempotency_key", { length: 128 }),

		// Mandatory GCR v1.0 Audit Columns
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_etrade_lots_user").on(table.userId),
		index("idx_etrade_lots_account").on(table.accountId),
		index("idx_etrade_lots_symbol").on(table.symbol),
		uniqueIndex("uq_etrade_lot_idempotency").on(
			table.userId,
			table.idempotencyKey,
		),
	],
);

export const insertEtradeEquityLotSchema = createInsertSchema(
	etradeEquityLots,
).omit({ id: true, createdAt: true, updatedAt: true });

export type EtradeEquityLot = typeof etradeEquityLots.$inferSelect;
export type InsertEtradeEquityLot = z.infer<typeof insertEtradeEquityLotSchema>;

// ==================== 3. SCHEDULE FA & FORM 67 GENERATED SNAPSHOTS ====================

export const etradeScheduleFaReports = pgTable(
	"etrade_schedule_fa_reports",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		userId: varchar("user_id")
			.references(() => users.id)
			.notNull(),
		accountId: varchar("account_id").references(
			() => etradeStockPlanAccounts.id,
			{ onDelete: "set null" },
		),

		// Indian ITR Assessment / Calendar Year (Schedule FA uses Jan 1 – Dec 31)
		calendarYear: integer("calendar_year").notNull(),
		assessmentYear: varchar("assessment_year", { length: 16 }).notNull(), // e.g., "2026-27"
		engineVersion: varchar("engine_version", { length: 32 }).notNull(),

		// Aggregated Totals (INR)
		totalInitialValueInr: decimal("total_initial_value_inr", {
			precision: 18,
			scale: 2,
		}).notNull(),
		totalPeakValueInr: decimal("total_peak_value_inr", {
			precision: 18,
			scale: 2,
		}).notNull(),
		totalClosingValueInr: decimal("total_closing_value_inr", {
			precision: 18,
			scale: 2,
		}).notNull(),
		totalDividendsInr: decimal("total_dividends_inr", {
			precision: 18,
			scale: 2,
		}).notNull(),
		totalUsTaxWithheldInr: decimal("total_us_tax_withheld_inr", {
			precision: 18,
			scale: 2,
		}).notNull(),
		eligibleForm67CreditInr: decimal("eligible_form67_credit_inr", {
			precision: 18,
			scale: 2,
		}).notNull(),

		// Deterministic Explainability Payload (Table A3 rows, formulas, warnings)
		reportPayload: jsonb("report_payload").notNull(),
		idempotencyKey: varchar("idempotency_key", { length: 128 }),

		// Mandatory GCR v1.0 Audit Columns
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_etrade_fa_user_cy").on(table.userId, table.calendarYear),
		uniqueIndex("uq_etrade_fa_idempotency").on(
			table.userId,
			table.idempotencyKey,
		),
	],
);

export type EtradeScheduleFaReport = typeof etradeScheduleFaReports.$inferSelect;
