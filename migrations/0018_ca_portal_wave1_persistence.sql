-- CA Portal Wave 1: Institutional Persistence Tables & DSC Custody Columns
-- Idempotent expand-only migration (CREATE TABLE IF NOT EXISTS / ADD COLUMN IF NOT EXISTS).

-- 1. Client Computation Approval Tokens (hashed, TTL-bound, audit-logged)
CREATE TABLE IF NOT EXISTS ca_client_approval_tokens (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id VARCHAR NOT NULL REFERENCES agent_itr_cases(id) ON DELETE CASCADE,
  ca_partner_id VARCHAR NOT NULL,
  token_hash VARCHAR(64) NOT NULL,
  computation_snapshot JSONB NOT NULL,
  statutory_declaration TEXT NOT NULL,
  status VARCHAR(25) NOT NULL DEFAULT 'PENDING_APPROVAL',
  expires_at TIMESTAMP NOT NULL,
  approved_at TIMESTAMP,
  approver_ip VARCHAR(64),
  approver_user_agent TEXT,
  pan_last4_verified BOOLEAN NOT NULL DEFAULT FALSE,
  idempotency_key VARCHAR(120),
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_approval_token_hash ON ca_client_approval_tokens (token_hash);
CREATE INDEX IF NOT EXISTS idx_ca_approval_case_id ON ca_client_approval_tokens (case_id);
CREATE INDEX IF NOT EXISTS idx_ca_approval_partner ON ca_client_approval_tokens (ca_partner_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_approval_idempotency ON ca_client_approval_tokens (idempotency_key);

-- 2. CA Practice SaaS Subscriptions (GST SAC 998315, RBI pre-debit schedule)
CREATE TABLE IF NOT EXISTS ca_saas_subscriptions (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id VARCHAR(60) NOT NULL,
  ca_user_id VARCHAR NOT NULL,
  ca_partner_id VARCHAR,
  tier_key VARCHAR(30) NOT NULL,
  billing_cycle VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  supplier_state_code VARCHAR(5) NOT NULL DEFAULT '27',
  client_state_code VARCHAR(5) NOT NULL DEFAULT '27',
  base_amount_inr DECIMAL(12, 2) NOT NULL,
  cgst_amount_inr DECIMAL(12, 2) NOT NULL DEFAULT 0,
  sgst_amount_inr DECIMAL(12, 2) NOT NULL DEFAULT 0,
  igst_amount_inr DECIMAL(12, 2) NOT NULL DEFAULT 0,
  total_payable_inr DECIMAL(12, 2) NOT NULL,
  sac_code VARCHAR(15) NOT NULL DEFAULT '998315',
  start_date TIMESTAMP NOT NULL,
  current_period_end TIMESTAMP NOT NULL,
  next_billing_date TIMESTAMP NOT NULL,
  pre_debit_notice_date TIMESTAMP NOT NULL,
  auto_renew BOOLEAN NOT NULL DEFAULT TRUE,
  idempotency_key VARCHAR(120),
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_saas_sub_id ON ca_saas_subscriptions (subscription_id);
CREATE INDEX IF NOT EXISTS idx_ca_saas_user_status ON ca_saas_subscriptions (ca_user_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_saas_idempotency ON ca_saas_subscriptions (idempotency_key);

-- 3. CA Partner Fee Schedules
CREATE TABLE IF NOT EXISTS ca_partner_fee_schedules (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id VARCHAR NOT NULL,
  base_fee_itr1 INTEGER NOT NULL DEFAULT 500,
  base_fee_itr2 INTEGER NOT NULL DEFAULT 1500,
  base_fee_itr3 INTEGER NOT NULL DEFAULT 3000,
  base_fee_itr4 INTEGER NOT NULL DEFAULT 2000,
  base_fee_gst_monthly INTEGER NOT NULL DEFAULT 1500,
  base_fee_notice_reply INTEGER NOT NULL DEFAULT 2999,
  base_fee_form_15cb INTEGER NOT NULL DEFAULT 3499,
  currency VARCHAR(10) NOT NULL DEFAULT 'INR',
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_fee_schedule_partner ON ca_partner_fee_schedules (partner_id);

-- 4. DSC USB Token Custody Columns on ca_entity_dsc_tokens
ALTER TABLE ca_entity_dsc_tokens ADD COLUMN IF NOT EXISTS custody_status VARCHAR(30) NOT NULL DEFAULT 'IN_VAULT';
ALTER TABLE ca_entity_dsc_tokens ADD COLUMN IF NOT EXISTS custody_holder VARCHAR(120);
ALTER TABLE ca_entity_dsc_tokens ADD COLUMN IF NOT EXISTS last_checked_out_at TIMESTAMP;
