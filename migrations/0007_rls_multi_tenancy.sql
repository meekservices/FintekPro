-- Migration 0007: PostgreSQL Row-Level Security (RLS) for Institutional Multi-Tenancy
-- Enforces hard database-level tenant isolation on ledger_accounts and ledger_journals.
-- Application code sets `SELECT set_config('app.tenant_id', '<tenant>', true)` inside a transaction.
-- When `app.tenant_id` is unset (e.g., privileged system/migration role), default tenant or bypass applies cleanly.

ALTER TABLE ledger_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_journals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_ledger_accounts_tenant_isolation ON ledger_accounts;
CREATE POLICY rls_ledger_accounts_tenant_isolation
  ON ledger_accounts
  USING (
    current_setting('app.tenant_id', true) IS NULL
    OR current_setting('app.tenant_id', true) = ''
    OR tenant_id = current_setting('app.tenant_id', true)
  )
  WITH CHECK (
    current_setting('app.tenant_id', true) IS NULL
    OR current_setting('app.tenant_id', true) = ''
    OR tenant_id = current_setting('app.tenant_id', true)
  );

DROP POLICY IF EXISTS rls_ledger_journals_tenant_isolation ON ledger_journals;
CREATE POLICY rls_ledger_journals_tenant_isolation
  ON ledger_journals
  USING (
    current_setting('app.tenant_id', true) IS NULL
    OR current_setting('app.tenant_id', true) = ''
    OR tenant_id = current_setting('app.tenant_id', true)
  )
  WITH CHECK (
    current_setting('app.tenant_id', true) IS NULL
    OR current_setting('app.tenant_id', true) = ''
    OR tenant_id = current_setting('app.tenant_id', true)
  );
