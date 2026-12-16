-- Migration 0006: Institutional Double-Entry Accounting Ledger (IBOR / ABOR)
-- Multi-tenant, multi-currency, append-only double-entry ledger with WORM triggers.

CREATE TABLE IF NOT EXISTS ledger_accounts (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id VARCHAR NOT NULL DEFAULT 'default',
  account_code VARCHAR(64) NOT NULL,
  name TEXT NOT NULL,
  account_type VARCHAR(24) NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
  currency VARCHAR(3) NOT NULL DEFAULT 'INR',
  owner_user_id VARCHAR,
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  metadata JSONB,
  source VARCHAR(32) NOT NULL DEFAULT 'system',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_accounts_tenant_code_currency
  ON ledger_accounts (tenant_id, account_code, currency);

CREATE INDEX IF NOT EXISTS idx_ledger_accounts_owner
  ON ledger_accounts (owner_user_id);

CREATE TABLE IF NOT EXISTS ledger_journals (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id VARCHAR NOT NULL DEFAULT 'default',
  idempotency_key VARCHAR(128) NOT NULL,
  reference_type VARCHAR(48) NOT NULL,
  reference_id VARCHAR(128) NOT NULL,
  description TEXT NOT NULL,
  effective_date TIMESTAMP NOT NULL DEFAULT NOW(),
  posted_by VARCHAR(128) NOT NULL DEFAULT 'system',
  engine_version VARCHAR(32) NOT NULL DEFAULT 'ledger-v1.0',
  metadata JSONB,
  source VARCHAR(32) NOT NULL DEFAULT 'system',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_journals_tenant_idempotency
  ON ledger_journals (tenant_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_ledger_journals_reference
  ON ledger_journals (reference_type, reference_id);

CREATE INDEX IF NOT EXISTS idx_ledger_journals_effective_date
  ON ledger_journals (effective_date);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id VARCHAR NOT NULL REFERENCES ledger_journals(id),
  account_id VARCHAR NOT NULL REFERENCES ledger_accounts(id),
  direction VARCHAR(8) NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
  amount NUMERIC(24, 8) NOT NULL CHECK (amount > 0),
  currency VARCHAR(3) NOT NULL,
  fx_rate_to_base NUMERIC(24, 10),
  base_currency VARCHAR(3),
  base_amount NUMERIC(24, 8),
  source VARCHAR(32) NOT NULL DEFAULT 'system',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_journal
  ON ledger_entries (journal_id);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_account_currency
  ON ledger_entries (account_id, currency);

-- Enforce WORM immutability on posted ledger entries (corrections must be reversing journals)
CREATE OR REPLACE FUNCTION prevent_ledger_entry_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'LEDGER_WORM_VIOLATION: ledger_entries is append-only; post a reversing journal instead.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ledger_entries_worm ON ledger_entries;
CREATE TRIGGER trg_ledger_entries_worm
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW
  EXECUTE FUNCTION prevent_ledger_entry_mutation();
