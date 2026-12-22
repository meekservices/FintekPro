-- CA Portal: Individual & HUF Client Roster (Encrypted PAN + DPDP Consent)
-- Idempotent migration using CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS ca_individual_clients (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ca_partner_id VARCHAR NOT NULL,
  ca_user_id VARCHAR NOT NULL,
  client_user_id VARCHAR REFERENCES users(id),
  pan_hash VARCHAR(64) NOT NULL,
  encrypted_pan TEXT NOT NULL,
  masked_pan VARCHAR(16) NOT NULL,
  taxpayer_category VARCHAR(20) NOT NULL,
  full_name VARCHAR(200) NOT NULL,
  pan_verified_name VARCHAR(200),
  pan_verification_status VARCHAR(30) NOT NULL DEFAULT 'unverified',
  pan_verification_source VARCHAR(40),
  aadhaar_seeding_status VARCHAR(20) DEFAULT 'UNKNOWN',
  email VARCHAR(200),
  mobile VARCHAR(20),
  date_of_birth VARCHAR(20),
  residential_status VARCHAR(20) NOT NULL DEFAULT 'RESIDENT',
  client_origin VARCHAR(30) NOT NULL,
  consent_status VARCHAR(30) NOT NULL DEFAULT 'PENDING_CONSENT',
  consent_token_hash VARCHAR(64),
  consent_token_expires_at TIMESTAMP,
  consented_at TIMESTAMP,
  consent_ip_address VARCHAR(64),
  assessment_year VARCHAR(15),
  default_itr_form VARCHAR(20),
  service_type VARCHAR(40) NOT NULL DEFAULT 'ITR_FILING',
  notes TEXT,
  idempotency_key VARCHAR(120),
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ca_ind_clients_ca_user ON ca_individual_clients (ca_user_id);
CREATE INDEX IF NOT EXISTS idx_ca_ind_clients_ca_partner ON ca_individual_clients (ca_partner_id);
CREATE INDEX IF NOT EXISTS idx_ca_ind_clients_pan_hash ON ca_individual_clients (pan_hash);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_ind_clients_ca_pan ON ca_individual_clients (ca_user_id, pan_hash);
CREATE INDEX IF NOT EXISTS idx_ca_ind_clients_consent_token ON ca_individual_clients (consent_token_hash);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_ind_clients_idempotency ON ca_individual_clients (idempotency_key);
