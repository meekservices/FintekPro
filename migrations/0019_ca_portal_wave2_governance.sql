-- CA Portal Wave 2: Institutional Firm Governance, Multi-Seat RBAC, EQCR, UDIN Register, ISQM 1 / Peer Review, Working Papers Vault & WIP Billing
-- Idempotent expand-only migration (CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS).

-- 1. Multi-Seat CA Firm Members & RBAC Hierarchy
CREATE TABLE IF NOT EXISTS ca_firm_members (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ca_partner_id VARCHAR NOT NULL,
  member_user_id VARCHAR REFERENCES users(id),
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(200) NOT NULL,
  icai_membership_number VARCHAR(20),
  seat_role VARCHAR(30) NOT NULL,
  department VARCHAR(40) NOT NULL DEFAULT 'DIRECT_TAX',
  hourly_billing_rate_inr INTEGER NOT NULL DEFAULT 2500,
  weekly_capacity_hours INTEGER NOT NULL DEFAULT 40,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  can_approve_filings BOOLEAN NOT NULL DEFAULT FALSE,
  can_sign_certificates BOOLEAN NOT NULL DEFAULT FALSE,
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ca_firm_members_partner ON ca_firm_members (ca_partner_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_firm_members_partner_email ON ca_firm_members (ca_partner_id, email);

-- 2. Maker-Checker & EQCR Engagement Sign-Offs
CREATE TABLE IF NOT EXISTS ca_engagement_signoffs (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ca_partner_id VARCHAR NOT NULL,
  case_id VARCHAR REFERENCES agent_itr_cases(id) ON DELETE SET NULL,
  entity_id VARCHAR REFERENCES ca_company_entities(id) ON DELETE SET NULL,
  client_name VARCHAR(200) NOT NULL,
  engagement_type VARCHAR(30) NOT NULL,
  assessment_or_fy VARCHAR(20) NOT NULL,
  preparer_member_id VARCHAR,
  preparer_name VARCHAR(160),
  prepared_at TIMESTAMP,
  reviewer_member_id VARCHAR,
  reviewer_name VARCHAR(160),
  reviewed_at TIMESTAMP,
  partner_member_id VARCHAR,
  partner_name VARCHAR(160),
  partner_approved_at TIMESTAMP,
  eqcr_required BOOLEAN NOT NULL DEFAULT FALSE,
  eqcr_reviewer_member_id VARCHAR,
  eqcr_reviewer_name VARCHAR(160),
  eqcr_completed_at TIMESTAMP,
  status VARCHAR(25) NOT NULL DEFAULT 'DRAFT',
  rejection_reason TEXT,
  checklist_snapshot JSONB DEFAULT '[]'::jsonb,
  signoff_hash VARCHAR(64),
  idempotency_key VARCHAR(120),
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ca_signoffs_partner_status ON ca_engagement_signoffs (ca_partner_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_signoffs_idempotency ON ca_engagement_signoffs (idempotency_key);

-- 3. Centralized ICAI UDIN Register
CREATE TABLE IF NOT EXISTS ca_udin_register (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ca_partner_id VARCHAR NOT NULL,
  udin VARCHAR(18) NOT NULL,
  icai_membership_number VARCHAR(12) NOT NULL,
  document_category VARCHAR(30) NOT NULL,
  document_description TEXT NOT NULL,
  client_name VARCHAR(200) NOT NULL,
  masked_client_pan VARCHAR(16),
  case_id VARCHAR,
  entity_id VARCHAR,
  financial_year VARCHAR(15) NOT NULL,
  document_date VARCHAR(20) NOT NULL,
  udin_generated_date VARCHAR(20) NOT NULL,
  revocation_deadline_date VARCHAR(20) NOT NULL,
  late_generation_flag BOOLEAN NOT NULL DEFAULT FALSE,
  verification_status VARCHAR(25) NOT NULL DEFAULT 'FORMAT_VALID',
  revoked_at TIMESTAMP,
  revocation_reason TEXT,
  idempotency_key VARCHAR(120),
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_udin_register_udin ON ca_udin_register (udin);
CREATE INDEX IF NOT EXISTS idx_ca_udin_partner_status ON ca_udin_register (ca_partner_id, verification_status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_udin_idempotency ON ca_udin_register (idempotency_key);

-- 4. ISQM 1 / SQC 1 / SA 210 Quality Compliance Records
CREATE TABLE IF NOT EXISTS ca_quality_compliance_records (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ca_partner_id VARCHAR NOT NULL,
  record_type VARCHAR(35) NOT NULL,
  client_name VARCHAR(200) NOT NULL,
  masked_client_pan VARCHAR(16),
  case_id VARCHAR,
  entity_id VARCHAR,
  financial_year VARCHAR(15) NOT NULL,
  risk_score INTEGER NOT NULL DEFAULT 20,
  risk_rating VARCHAR(20) NOT NULL DEFAULT 'LOW',
  eqcr_triggered BOOLEAN NOT NULL DEFAULT FALSE,
  independence_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  conflict_disclosure TEXT,
  engagement_scope TEXT,
  fee_agreed_inr DECIMAL(14, 2) DEFAULT 0,
  signed_by_client_at TIMESTAMP,
  signed_by_partner_at TIMESTAMP,
  status VARCHAR(25) NOT NULL DEFAULT 'DRAFT',
  checklist_items JSONB DEFAULT '[]'::jsonb,
  document_hash VARCHAR(64),
  idempotency_key VARCHAR(120),
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ca_quality_partner_type ON ca_quality_compliance_records (ca_partner_id, record_type);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_quality_idempotency ON ca_quality_compliance_records (idempotency_key);

-- 5. Indexed Working Papers Vault (8-Year WORM Retention)
CREATE TABLE IF NOT EXISTS ca_working_papers (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ca_partner_id VARCHAR NOT NULL,
  case_id VARCHAR,
  entity_id VARCHAR,
  client_name VARCHAR(200) NOT NULL,
  financial_year VARCHAR(15) NOT NULL,
  folder_section VARCHAR(30) NOT NULL,
  index_code VARCHAR(20) NOT NULL,
  title VARCHAR(200) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL DEFAULT 'application/pdf',
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  storage_path TEXT,
  sha256_checksum VARCHAR(64) NOT NULL,
  version_number INTEGER NOT NULL DEFAULT 1,
  uploaded_by VARCHAR(160) NOT NULL,
  reviewed_by VARCHAR(160),
  reviewed_at TIMESTAMP,
  worm_locked BOOLEAN NOT NULL DEFAULT FALSE,
  worm_locked_at TIMESTAMP,
  retention_until VARCHAR(20) NOT NULL,
  notes TEXT,
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ca_workpapers_partner_folder ON ca_working_papers (ca_partner_id, folder_section);
CREATE INDEX IF NOT EXISTS idx_ca_workpapers_case ON ca_working_papers (case_id);

-- 6. Time, WIP & Engagement Billing Entries (SAC 998221)
CREATE TABLE IF NOT EXISTS ca_engagement_time_entries (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ca_partner_id VARCHAR NOT NULL,
  member_id VARCHAR REFERENCES ca_firm_members(id) ON DELETE SET NULL,
  member_name VARCHAR(160) NOT NULL,
  case_id VARCHAR,
  entity_id VARCHAR,
  client_name VARCHAR(200) NOT NULL,
  work_category VARCHAR(30) NOT NULL,
  work_date VARCHAR(20) NOT NULL,
  duration_minutes INTEGER NOT NULL,
  billable BOOLEAN NOT NULL DEFAULT TRUE,
  hourly_rate_inr DECIMAL(10, 2) NOT NULL,
  billable_amount_inr DECIMAL(12, 2) NOT NULL,
  billed_status VARCHAR(20) NOT NULL DEFAULT 'WIP',
  invoice_number VARCHAR(60),
  sac_code VARCHAR(15) NOT NULL DEFAULT '998221',
  notes TEXT,
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ca_time_entries_partner_status ON ca_engagement_time_entries (ca_partner_id, billed_status);
