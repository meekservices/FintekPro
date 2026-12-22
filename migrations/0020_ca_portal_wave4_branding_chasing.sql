-- CA Portal Wave 4: White-Label Firm Branding & Automated PBC Document Chasing
-- Idempotent expand-only migration.

CREATE TABLE IF NOT EXISTS ca_firm_branding_profiles (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id VARCHAR NOT NULL,
  firm_display_name VARCHAR(200) NOT NULL,
  custom_subdomain_slug VARCHAR(80),
  logo_url TEXT,
  primary_color_hex VARCHAR(16) NOT NULL DEFAULT '#4f46e5',
  letterhead_address TEXT,
  icai_frn VARCHAR(30),
  footer_disclaimer TEXT,
  whatsapp_sender_name VARCHAR(120),
  auto_chase_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  chase_cadence_days INTEGER NOT NULL DEFAULT 3,
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_branding_partner ON ca_firm_branding_profiles (partner_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_branding_slug ON ca_firm_branding_profiles (custom_subdomain_slug);

CREATE TABLE IF NOT EXISTS ca_pbc_document_requests (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ca_partner_id VARCHAR NOT NULL,
  case_id VARCHAR,
  client_name VARCHAR(200) NOT NULL,
  client_email VARCHAR(200),
  client_mobile VARCHAR(20),
  assessment_or_fy VARCHAR(20) NOT NULL DEFAULT 'AY 2026-27',
  requested_documents JSONB NOT NULL DEFAULT '[]'::jsonb,
  due_date VARCHAR(20) NOT NULL,
  escalation_level INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(25) NOT NULL DEFAULT 'OPEN',
  last_chased_at TIMESTAMP,
  chase_count INTEGER NOT NULL DEFAULT 0,
  last_channel VARCHAR(20),
  idempotency_key VARCHAR(120),
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ca_pbc_partner_status ON ca_pbc_document_requests (ca_partner_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_pbc_idempotency ON ca_pbc_document_requests (idempotency_key);
