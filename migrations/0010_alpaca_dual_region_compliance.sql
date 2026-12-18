-- Migration 0010: Alpaca Dual-Region (IN_GIFT + US_GLOBAL) & IFSCA/SEBI Reg 22 Compliance
-- Idempotent DDL safe for repeated execution in local dev and Cloud Run production.

-- 1. Users table: dual-region routing & SEBI IA Reg 22 client-level segregation
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS alpaca_region VARCHAR(16) DEFAULT 'US_GLOBAL',
  ADD COLUMN IF NOT EXISTS sebi_engagement_mode VARCHAR(20) DEFAULT 'DISTRIBUTION';

-- 2. Alpaca Accounts table: authoritative region, SEBI segregation & IFSCA client safeguards
ALTER TABLE alpaca_accounts
  ADD COLUMN IF NOT EXISTS alpaca_region VARCHAR(16) NOT NULL DEFAULT 'US_GLOBAL',
  ADD COLUMN IF NOT EXISTS sebi_engagement_mode VARCHAR(20) NOT NULL DEFAULT 'DISTRIBUTION',
  ADD COLUMN IF NOT EXISTS trading_frozen BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS trading_frozen_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS max_single_order_usd NUMERIC(15, 2),
  ADD COLUMN IF NOT EXISTS max_daily_turnover_usd NUMERIC(15, 2),
  ADD COLUMN IF NOT EXISTS risk_disclosure_accepted_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS source VARCHAR(20) NOT NULL DEFAULT 'api';

-- 3. Indexes for fast compliance lookups and regional reporting
CREATE INDEX IF NOT EXISTS idx_alpaca_accounts_region
  ON alpaca_accounts (alpaca_region);

CREATE INDEX IF NOT EXISTS idx_alpaca_accounts_engagement_mode
  ON alpaca_accounts (sebi_engagement_mode);
