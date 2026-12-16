-- Migration 0008: Institutional FX Markup, Spread & Corridor Fee Schedules + Auditable Quotes
-- Supports tiered segment/volume FX markups, weekend liquidity surcharges, fixed rail fees,
-- Indian GST Rule 32(2)(b) currency conversion tax, and Double-Entry Ledger settlement links.

CREATE TABLE IF NOT EXISTS fx_fee_schedules (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id VARCHAR NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  from_currency VARCHAR(3) NOT NULL DEFAULT '*',
  to_currency VARCHAR(3) NOT NULL DEFAULT '*',
  user_segment VARCHAR(32) NOT NULL DEFAULT 'retail',
  rail VARCHAR(32) NOT NULL DEFAULT 'internal',
  min_amount_usd NUMERIC(18, 2) NOT NULL DEFAULT 0,
  max_amount_usd NUMERIC(18, 2),
  markup_bps INTEGER NOT NULL DEFAULT 45 CHECK (markup_bps >= 0 AND markup_bps <= 1000),
  weekend_surcharge_bps INTEGER NOT NULL DEFAULT 50 CHECK (weekend_surcharge_bps >= 0 AND weekend_surcharge_bps <= 500),
  fixed_fee_amount NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (fixed_fee_amount >= 0),
  fixed_fee_currency VARCHAR(3) NOT NULL DEFAULT 'INR',
  min_fee_amount NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (min_fee_amount >= 0),
  max_fee_amount NUMERIC(18, 4),
  apply_indian_gst_slab BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  source VARCHAR(32) NOT NULL DEFAULT 'system',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fx_fee_schedules_lookup
  ON fx_fee_schedules (tenant_id, user_segment, rail, is_active);

CREATE TABLE IF NOT EXISTS fx_conversion_quotes (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id VARCHAR NOT NULL DEFAULT 'default',
  user_id VARCHAR,
  idempotency_key VARCHAR(128),
  schedule_id VARCHAR REFERENCES fx_fee_schedules(id),
  from_currency VARCHAR(3) NOT NULL,
  to_currency VARCHAR(3) NOT NULL,
  user_segment VARCHAR(32) NOT NULL DEFAULT 'retail',
  rail VARCHAR(32) NOT NULL DEFAULT 'internal',
  gross_input_amount NUMERIC(24, 8) NOT NULL CHECK (gross_input_amount > 0),
  mid_market_rate NUMERIC(24, 10) NOT NULL CHECK (mid_market_rate > 0),
  effective_customer_rate NUMERIC(24, 10) NOT NULL CHECK (effective_customer_rate > 0),
  markup_bps INTEGER NOT NULL CHECK (markup_bps >= 0),
  weekend_surcharge_bps INTEGER NOT NULL DEFAULT 0 CHECK (weekend_surcharge_bps >= 0),
  fx_markup_revenue NUMERIC(24, 8) NOT NULL DEFAULT 0,
  fixed_fee_amount NUMERIC(24, 8) NOT NULL DEFAULT 0,
  statutory_gst_amount NUMERIC(24, 8) NOT NULL DEFAULT 0,
  net_converted_amount NUMERIC(24, 8) NOT NULL CHECK (net_converted_amount >= 0),
  rate_source VARCHAR(64) NOT NULL,
  engine_version VARCHAR(32) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'quoted' CHECK (status IN ('quoted', 'locked', 'settled', 'expired')),
  expires_at TIMESTAMP NOT NULL,
  ledger_journal_id VARCHAR,
  explainability_payload JSONB,
  source VARCHAR(32) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_fx_quotes_tenant_idempotency
  ON fx_conversion_quotes (tenant_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_fx_quotes_user_status
  ON fx_conversion_quotes (user_id, status);

CREATE INDEX IF NOT EXISTS idx_fx_quotes_expires_at
  ON fx_conversion_quotes (expires_at);

-- Enable PostgreSQL RLS for multi-tenant isolation
ALTER TABLE fx_fee_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE fx_conversion_quotes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_fx_fee_schedules_tenant ON fx_fee_schedules;
CREATE POLICY rls_fx_fee_schedules_tenant ON fx_fee_schedules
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

DROP POLICY IF EXISTS rls_fx_conversion_quotes_tenant ON fx_conversion_quotes;
CREATE POLICY rls_fx_conversion_quotes_tenant ON fx_conversion_quotes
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
