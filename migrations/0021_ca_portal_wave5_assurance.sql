-- Wave 5: Enterprise Assurance, Tamper-Evident WORM Audit Trail & Security Policies
-- Idempotent migration (safe to re-run)

CREATE TABLE IF NOT EXISTS ca_worm_audit_events (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ca_partner_id VARCHAR NOT NULL,
  actor_user_id VARCHAR,
  event_type VARCHAR(50) NOT NULL,
  entity_type VARCHAR(40) NOT NULL,
  entity_id VARCHAR(120) NOT NULL,
  input_context JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_summary TEXT NOT NULL,
  confidence_score NUMERIC(5, 2),
  factors_considered JSONB NOT NULL DEFAULT '[]'::jsonb,
  model_version VARCHAR(80) NOT NULL,
  mandatory_disclaimer TEXT,
  human_reviewed BOOLEAN NOT NULL DEFAULT false,
  reviewed_by VARCHAR(150),
  reviewed_at TIMESTAMP,
  prev_event_hash VARCHAR(64) NOT NULL,
  event_hash VARCHAR(64) NOT NULL,
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ca_worm_audit_partner_created
  ON ca_worm_audit_events (ca_partner_id, created_at);

CREATE INDEX IF NOT EXISTS idx_ca_worm_audit_event_type
  ON ca_worm_audit_events (ca_partner_id, event_type);

CREATE TABLE IF NOT EXISTS ca_security_policies (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id VARCHAR NOT NULL,
  mfa_enforced_for_team BOOLEAN NOT NULL DEFAULT true,
  allowed_ip_cidrs JSONB NOT NULL DEFAULT '[]'::jsonb,
  session_timeout_minutes INTEGER NOT NULL DEFAULT 30,
  require_pan_masking_in_exports BOOLEAN NOT NULL DEFAULT true,
  require_human_approval_for_ai_drafts BOOLEAN NOT NULL DEFAULT true,
  dpdp_data_retention_years INTEGER NOT NULL DEFAULT 8,
  soc2_last_assessed_at TIMESTAMP,
  iso27001_last_assessed_at TIMESTAMP,
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_security_policy_partner
  ON ca_security_policies (partner_id);
