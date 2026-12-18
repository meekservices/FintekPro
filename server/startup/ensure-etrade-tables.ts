/**
 * Idempotent PostgreSQL DDL initializer for E*TRADE Stock Plan & Schedule FA tables.
 *
 * Uses CREATE TABLE IF NOT EXISTS and CREATE INDEX IF NOT EXISTS so it can be run
 * safely on dev, staging, or production without affecting any existing FintekPro tables.
 */

import "dotenv/config";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";

export async function ensureEtradeStockPlanTables(): Promise<void> {
	await db.execute(sql`
		CREATE TABLE IF NOT EXISTS etrade_stock_plan_accounts (
			id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
			user_id VARCHAR NOT NULL REFERENCES users(id),
			connection_mode VARCHAR(30) NOT NULL DEFAULT 'STATEMENT_IMPORT',
			etrade_account_id_key VARCHAR(128),
			account_number_masked VARCHAR(32) NOT NULL,
			account_name VARCHAR(150) DEFAULT 'E*TRADE Stock Plan',
			account_type VARCHAR(40) DEFAULT 'STOCK_PLAN',
			employer_name VARCHAR(150),
			employer_ticker VARCHAR(16),
			oauth_token_encrypted TEXT,
			oauth_token_secret_encrypted TEXT,
			oauth_expires_at TIMESTAMP,
			aggregator_provider VARCHAR(40),
			aggregator_account_id VARCHAR(128),
			w8ben_status VARCHAR(30) DEFAULT 'UNKNOWN',
			w8ben_submitted_at TIMESTAMP,
			w8ben_expires_at TIMESTAMP,
			dtaa_dividend_withholding_pct DECIMAL(5, 2) DEFAULT '25.00',
			status VARCHAR(30) NOT NULL DEFAULT 'connected',
			last_sync_at TIMESTAMP,
			last_sync_error TEXT,
			source VARCHAR(20) NOT NULL DEFAULT 'api',
			created_at TIMESTAMP NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMP NOT NULL DEFAULT NOW()
		);
	`);

	await db.execute(sql`
		CREATE INDEX IF NOT EXISTS idx_etrade_accounts_user
		ON etrade_stock_plan_accounts (user_id);
	`);
	await db.execute(sql`
		CREATE INDEX IF NOT EXISTS idx_etrade_accounts_status
		ON etrade_stock_plan_accounts (status);
	`);
	await db.execute(sql`
		CREATE UNIQUE INDEX IF NOT EXISTS uq_etrade_user_account_key
		ON etrade_stock_plan_accounts (user_id, etrade_account_id_key);
	`);

	await db.execute(sql`
		CREATE TABLE IF NOT EXISTS etrade_equity_lots (
			id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
			user_id VARCHAR NOT NULL REFERENCES users(id),
			account_id VARCHAR NOT NULL REFERENCES etrade_stock_plan_accounts(id) ON DELETE CASCADE,
			symbol VARCHAR(16) NOT NULL,
			company_name VARCHAR(150),
			isin VARCHAR(20),
			grant_type VARCHAR(20) NOT NULL DEFAULT 'RSU',
			grant_number VARCHAR(64),
			external_lot_id VARCHAR(128),
			acquisition_date TIMESTAMP NOT NULL,
			quantity DECIMAL(18, 6) NOT NULL,
			cost_basis_per_share_usd DECIMAL(15, 4) NOT NULL,
			total_cost_basis_usd DECIMAL(18, 2) NOT NULL,
			current_price_usd DECIMAL(15, 4),
			peak_price_usd_cy DECIMAL(15, 4),
			closing_price_usd_cy DECIMAL(15, 4),
			dividends_received_usd DECIMAL(15, 2) DEFAULT '0.00',
			us_tax_withheld_usd DECIMAL(15, 2) DEFAULT '0.00',
			sale_proceeds_usd DECIMAL(15, 2) DEFAULT '0.00',
			sbi_tt_rate_acquisition DECIMAL(10, 4),
			sbi_tt_rate_peak DECIMAL(10, 4),
			sbi_tt_rate_closing DECIMAL(10, 4),
			is_sold BOOLEAN NOT NULL DEFAULT FALSE,
			idempotency_key VARCHAR(128),
			source VARCHAR(20) NOT NULL DEFAULT 'api',
			created_at TIMESTAMP NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMP NOT NULL DEFAULT NOW()
		);
	`);

	await db.execute(sql`
		CREATE INDEX IF NOT EXISTS idx_etrade_lots_user
		ON etrade_equity_lots (user_id);
	`);
	await db.execute(sql`
		CREATE INDEX IF NOT EXISTS idx_etrade_lots_account
		ON etrade_equity_lots (account_id);
	`);
	await db.execute(sql`
		CREATE INDEX IF NOT EXISTS idx_etrade_lots_symbol
		ON etrade_equity_lots (symbol);
	`);
	await db.execute(sql`
		CREATE UNIQUE INDEX IF NOT EXISTS uq_etrade_lot_idempotency
		ON etrade_equity_lots (user_id, idempotency_key);
	`);

	await db.execute(sql`
		CREATE TABLE IF NOT EXISTS etrade_schedule_fa_reports (
			id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
			user_id VARCHAR NOT NULL REFERENCES users(id),
			account_id VARCHAR REFERENCES etrade_stock_plan_accounts(id) ON DELETE SET NULL,
			calendar_year INTEGER NOT NULL,
			assessment_year VARCHAR(16) NOT NULL,
			engine_version VARCHAR(32) NOT NULL,
			total_initial_value_inr DECIMAL(18, 2) NOT NULL,
			total_peak_value_inr DECIMAL(18, 2) NOT NULL,
			total_closing_value_inr DECIMAL(18, 2) NOT NULL,
			total_dividends_inr DECIMAL(18, 2) NOT NULL,
			total_us_tax_withheld_inr DECIMAL(18, 2) NOT NULL,
			eligible_form67_credit_inr DECIMAL(18, 2) NOT NULL,
			report_payload JSONB NOT NULL,
			idempotency_key VARCHAR(128),
			source VARCHAR(20) NOT NULL DEFAULT 'api',
			created_at TIMESTAMP NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMP NOT NULL DEFAULT NOW()
		);
	`);

	await db.execute(sql`
		CREATE INDEX IF NOT EXISTS idx_etrade_fa_user_cy
		ON etrade_schedule_fa_reports (user_id, calendar_year);
	`);
	await db.execute(sql`
		CREATE UNIQUE INDEX IF NOT EXISTS uq_etrade_fa_idempotency
		ON etrade_schedule_fa_reports (user_id, idempotency_key);
	`);

	logger.info("[EnsureEtradeTables] Verified all 3 etrade_* tables & indexes.");
}

// Direct CLI execution support — only run when executed directly as ensure-etrade-tables,
// NEVER when bundled by esbuild into dist/startup/schema-repairs-runner.js or dist/index.js
const _entryPath = process.argv[1] ?? "";
if (
	import.meta.url === `file://${_entryPath}` &&
	/ensure-etrade-tables\.(ts|js|mjs)$/.test(_entryPath)
) {
	ensureEtradeStockPlanTables()
		.then(() => {
			console.log("ETRADE_TABLES_READY");
			process.exit(0);
		})
		.catch((err) => {
			console.error("ETRADE_TABLES_FAILED", err);
			process.exit(1);
		});
}
