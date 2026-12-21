-- Migration 0014: FintekPro Academy Continuing Education (CE/CPE) Ledger, Credential Wallet & Certificate Registry
-- Complies with FintekPro GCR v1.0 (idempotent DDL, created_at/updated_at/source columns)

CREATE TABLE IF NOT EXISTS academy_certificates (
  id SERIAL PRIMARY KEY,
  cert_id VARCHAR(512) NOT NULL UNIQUE,
  display_code VARCHAR(96) NOT NULL,
  user_id VARCHAR(128),
  candidate_name VARCHAR(120) NOT NULL,
  track_slug VARCHAR(64) NOT NULL,
  course_id VARCHAR(64) NOT NULL,
  course_title VARCHAR(240) NOT NULL,
  governing_body VARCHAR(160) NOT NULL,
  score_pct INTEGER NOT NULL,
  grade_band VARCHAR(24) NOT NULL,
  ce_hours NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  ce_category VARCHAR(32) NOT NULL DEFAULT 'technical',
  accreditation_type VARCHAR(32) NOT NULL DEFAULT 'exam_prep',
  attempt_session_id VARCHAR(96),
  issued_at VARCHAR(16) NOT NULL,
  expires_at VARCHAR(16),
  revoked_at TIMESTAMPTZ,
  revocation_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source VARCHAR(16) NOT NULL DEFAULT 'api'
);

CREATE INDEX IF NOT EXISTS idx_academy_certs_user_track
  ON academy_certificates (user_id, track_slug);

CREATE INDEX IF NOT EXISTS idx_academy_certs_display_code
  ON academy_certificates (display_code);

CREATE TABLE IF NOT EXISTS academy_professional_credentials (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL,
  credential_type VARCHAR(32) NOT NULL,
  credential_number VARCHAR(96) NOT NULL,
  series_or_subtype VARCHAR(96),
  issuing_body VARCHAR(120) NOT NULL,
  issued_date VARCHAR(16),
  expiry_date VARCHAR(16),
  annual_ce_target_hours NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  ethics_target_hours NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  verification_status VARCHAR(24) NOT NULL DEFAULT 'self_declared',
  digilocker_uri VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source VARCHAR(16) NOT NULL DEFAULT 'api'
);

CREATE UNIQUE INDEX IF NOT EXISTS unq_academy_prof_cred_user_type_num
  ON academy_professional_credentials (user_id, credential_type, credential_number);

CREATE INDEX IF NOT EXISTS idx_academy_prof_cred_user_expiry
  ON academy_professional_credentials (user_id, expiry_date);

CREATE TABLE IF NOT EXISTS academy_ce_credits_ledger (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  body_code VARCHAR(32) NOT NULL,
  cycle_year INTEGER NOT NULL,
  course_id VARCHAR(64),
  module_title VARCHAR(240) NOT NULL,
  circular_reference VARCHAR(160),
  ce_hours NUMERIC(5, 2) NOT NULL,
  category VARCHAR(32) NOT NULL DEFAULT 'technical',
  seat_time_minutes INTEGER NOT NULL DEFAULT 0,
  verification_source VARCHAR(32) NOT NULL DEFAULT 'fintekpro_ce',
  certificate_id VARCHAR(512),
  earned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source VARCHAR(16) NOT NULL DEFAULT 'api'
);

CREATE UNIQUE INDEX IF NOT EXISTS unq_academy_ce_user_idem
  ON academy_ce_credits_ledger (user_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_academy_ce_user_body_year
  ON academy_ce_credits_ledger (user_id, body_code, cycle_year);
