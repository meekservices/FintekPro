-- Migration 0024: Audited Encrypted CA Portal Credential Vault
-- Stores ITD / GST / TRACES / MCA delegation mode and optional case-preserving
-- AES-256-GCM encrypted credentials with mandatory DPDP consent and WORM auditing.

CREATE TABLE IF NOT EXISTS ca_client_portal_credentials (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ca_partner_id VARCHAR NOT NULL,
  owner_track VARCHAR(30) NOT NULL,
  pan_entity_code VARCHAR(1) NOT NULL,
  individual_client_id VARCHAR REFERENCES ca_individual_clients(id),
  company_entity_id VARCHAR REFERENCES ca_company_entities(id),

  portal_type VARCHAR(30) NOT NULL,
  access_mode VARCHAR(30) NOT NULL DEFAULT 'MY_CA_AUTHORIZED',

  username_encrypted TEXT,
  username_masked VARCHAR(64),
  password_encrypted TEXT,
  has_password BOOLEAN NOT NULL DEFAULT FALSE,

  client_consent_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  consent_confirmed_at TIMESTAMP,
  last_rotated_at TIMESTAMP,
  expires_at DATE,
  notes TEXT,

  idempotency_key VARCHAR(120),
  engine_version VARCHAR(40) NOT NULL DEFAULT 'CA_CRED_VAULT_V1.0',
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_ca_cred_owner CHECK (
    (owner_track = 'INDIVIDUAL_HUF' AND individual_client_id IS NOT NULL AND company_entity_id IS NULL)
    OR (owner_track = 'NON_INDIVIDUAL' AND company_entity_id IS NOT NULL AND individual_client_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_ca_cred_partner_ind
  ON ca_client_portal_credentials (ca_partner_id, individual_client_id);

CREATE INDEX IF NOT EXISTS idx_ca_cred_partner_co
  ON ca_client_portal_credentials (ca_partner_id, company_entity_id);

CREATE INDEX IF NOT EXISTS idx_ca_cred_portal_type
  ON ca_client_portal_credentials (portal_type);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_cred_ind_portal
  ON ca_client_portal_credentials (ca_partner_id, individual_client_id, portal_type)
  WHERE individual_client_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_cred_co_portal
  ON ca_client_portal_credentials (ca_partner_id, company_entity_id, portal_type)
  WHERE company_entity_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_cred_partner_idemp
  ON ca_client_portal_credentials (ca_partner_id, idempotency_key);
