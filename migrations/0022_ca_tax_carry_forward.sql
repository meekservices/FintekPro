-- Migration 0022: CA Portal Tax Carry-Forward Register ("Tax Memory")
-- PAN-type-aware polymorphic ownership across ca_individual_clients and ca_company_entities.

CREATE TABLE IF NOT EXISTS ca_client_foreign_lots (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ca_partner_id VARCHAR NOT NULL,
  owner_track VARCHAR(30) NOT NULL,
  pan_entity_code VARCHAR(1) NOT NULL,
  individual_client_id VARCHAR REFERENCES ca_individual_clients(id),
  company_entity_id VARCHAR REFERENCES ca_company_entities(id),

  asset_class VARCHAR(30) NOT NULL,
  symbol VARCHAR(40) NOT NULL,
  issuer_name VARCHAR(200) NOT NULL,
  country_iso VARCHAR(3) NOT NULL DEFAULT 'USA',
  custodian_name VARCHAR(120) NOT NULL,
  custodian_account_encrypted TEXT,
  custodian_account_masked VARCHAR(32),
  grant_id VARCHAR(80),
  lot_ref VARCHAR(80),

  qty_acquired NUMERIC(18, 9) NOT NULL,
  qty_open NUMERIC(18, 9) NOT NULL,

  acquisition_date DATE NOT NULL,
  acquisition_fmv_per_share_fx NUMERIC(18, 6) NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'USD',
  acquisition_fx_rate NUMERIC(14, 6) NOT NULL,
  acquisition_cost_inr NUMERIC(18, 2) NOT NULL,
  perquisite_taxed_inr NUMERIC(18, 2) NOT NULL DEFAULT 0,
  perquisite_fy VARCHAR(15),
  india_long_term_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  source_working_paper_id VARCHAR,
  notes TEXT,

  idempotency_key VARCHAR(120),
  engine_version VARCHAR(40) NOT NULL DEFAULT 'CA_CF_ENGINE_V1.0',
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_ca_cf_lots_owner CHECK (
    (owner_track = 'INDIVIDUAL_HUF' AND individual_client_id IS NOT NULL AND company_entity_id IS NULL)
    OR (owner_track = 'NON_INDIVIDUAL' AND company_entity_id IS NOT NULL AND individual_client_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_ca_cf_lots_partner_ind ON ca_client_foreign_lots (ca_partner_id, individual_client_id);
CREATE INDEX IF NOT EXISTS idx_ca_cf_lots_partner_co ON ca_client_foreign_lots (ca_partner_id, company_entity_id);
CREATE INDEX IF NOT EXISTS idx_ca_cf_lots_status ON ca_client_foreign_lots (status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_cf_lots_partner_idemp ON ca_client_foreign_lots (ca_partner_id, idempotency_key);

CREATE TABLE IF NOT EXISTS ca_client_foreign_lot_disposals (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_id VARCHAR NOT NULL REFERENCES ca_client_foreign_lots(id) ON DELETE CASCADE,
  sale_date DATE NOT NULL,
  qty NUMERIC(18, 9) NOT NULL,
  proceeds_fx NUMERIC(18, 6) NOT NULL,
  rule115_fx_rate NUMERIC(14, 6) NOT NULL,
  proceeds_inr NUMERIC(18, 2) NOT NULL,
  cost_inr NUMERIC(18, 2) NOT NULL,
  gain_inr NUMERIC(18, 2) NOT NULL,
  india_term VARCHAR(4) NOT NULL,
  tax_year VARCHAR(15) NOT NULL,
  reported_case_id VARCHAR,
  ack_no VARCHAR(30),
  explainability_jsonb JSONB NOT NULL DEFAULT '{}'::jsonb,

  idempotency_key VARCHAR(120),
  engine_version VARCHAR(40) NOT NULL DEFAULT 'CA_CF_ENGINE_V1.0',
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ca_cf_disposals_lot ON ca_client_foreign_lot_disposals (lot_id);
CREATE INDEX IF NOT EXISTS idx_ca_cf_disposals_tax_year ON ca_client_foreign_lot_disposals (tax_year);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_cf_disposals_lot_idemp ON ca_client_foreign_lot_disposals (lot_id, idempotency_key);

CREATE TABLE IF NOT EXISTS ca_client_schedule_fa_snapshots (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ca_partner_id VARCHAR NOT NULL,
  owner_track VARCHAR(30) NOT NULL,
  pan_entity_code VARCHAR(1) NOT NULL,
  individual_client_id VARCHAR REFERENCES ca_individual_clients(id),
  company_entity_id VARCHAR REFERENCES ca_company_entities(id),

  calendar_year INTEGER NOT NULL,
  assessment_year VARCHAR(15) NOT NULL,
  rows_jsonb JSONB NOT NULL DEFAULT '{}'::jsonb,
  totals_jsonb JSONB NOT NULL DEFAULT '{}'::jsonb,
  ack_no VARCHAR(30),
  filed_at TIMESTAMP,
  source_working_paper_id VARCHAR,

  idempotency_key VARCHAR(120),
  engine_version VARCHAR(40) NOT NULL DEFAULT 'CA_CF_ENGINE_V1.0',
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_ca_cf_fa_owner CHECK (
    (owner_track = 'INDIVIDUAL_HUF' AND individual_client_id IS NOT NULL AND company_entity_id IS NULL)
    OR (owner_track = 'NON_INDIVIDUAL' AND company_entity_id IS NOT NULL AND individual_client_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_ca_cf_fa_partner_ind ON ca_client_schedule_fa_snapshots (ca_partner_id, individual_client_id);
CREATE INDEX IF NOT EXISTS idx_ca_cf_fa_partner_co ON ca_client_schedule_fa_snapshots (ca_partner_id, company_entity_id);
CREATE INDEX IF NOT EXISTS idx_ca_cf_fa_cy_ay ON ca_client_schedule_fa_snapshots (calendar_year, assessment_year);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_cf_fa_partner_idemp ON ca_client_schedule_fa_snapshots (ca_partner_id, idempotency_key);

CREATE TABLE IF NOT EXISTS ca_client_carry_forward_items (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ca_partner_id VARCHAR NOT NULL,
  owner_track VARCHAR(30) NOT NULL,
  pan_entity_code VARCHAR(1) NOT NULL,
  individual_client_id VARCHAR REFERENCES ca_individual_clients(id),
  company_entity_id VARCHAR REFERENCES ca_company_entities(id),

  origin_tax_year VARCHAR(15) NOT NULL,
  target_tax_year VARCHAR(15) NOT NULL,
  category VARCHAR(40) NOT NULL,
  title VARCHAR(240) NOT NULL,
  description TEXT,
  amount_inr NUMERIC(18, 2),
  due_date DATE,
  reminder_offsets_days JSONB NOT NULL DEFAULT '[30, 7, 1]'::jsonb,
  last_reminded_at TIMESTAMP,
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  priority VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
  resolved_case_id VARCHAR,
  source_working_paper_id VARCHAR,
  payload_jsonb JSONB NOT NULL DEFAULT '{}'::jsonb,

  idempotency_key VARCHAR(120),
  engine_version VARCHAR(40) NOT NULL DEFAULT 'CA_CF_ENGINE_V1.0',
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_ca_cf_items_owner CHECK (
    (owner_track = 'INDIVIDUAL_HUF' AND individual_client_id IS NOT NULL AND company_entity_id IS NULL)
    OR (owner_track = 'NON_INDIVIDUAL' AND company_entity_id IS NOT NULL AND individual_client_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_ca_cf_items_partner_ind ON ca_client_carry_forward_items (ca_partner_id, individual_client_id);
CREATE INDEX IF NOT EXISTS idx_ca_cf_items_partner_co ON ca_client_carry_forward_items (ca_partner_id, company_entity_id);
CREATE INDEX IF NOT EXISTS idx_ca_cf_items_target_status ON ca_client_carry_forward_items (target_tax_year, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_cf_items_partner_idemp ON ca_client_carry_forward_items (ca_partner_id, idempotency_key);
