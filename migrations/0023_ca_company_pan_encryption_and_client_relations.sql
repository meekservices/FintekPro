-- Migration 0023: Encrypt Company Entity PAN + Client Relationship Graph
-- Adds nullable AES-256-GCM encrypted PAN, SHA-256 hash, and masked PAN columns
-- to ca_company_entities (backward-compatible with legacy rows), and creates
-- ca_client_relationships for director/partner/spouse/HUF/trustee linking.

ALTER TABLE ca_company_entities
  ADD COLUMN IF NOT EXISTS pan_hash VARCHAR(64),
  ADD COLUMN IF NOT EXISTS encrypted_pan TEXT,
  ADD COLUMN IF NOT EXISTS masked_pan VARCHAR(16);

CREATE INDEX IF NOT EXISTS idx_ca_company_entities_pan_hash
  ON ca_company_entities (pan_hash);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_company_entities_partner_pan_hash
  ON ca_company_entities (ca_partner_id, pan_hash);

CREATE TABLE IF NOT EXISTS ca_client_relationships (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ca_partner_id VARCHAR NOT NULL,
  from_type VARCHAR(20) NOT NULL,
  from_id VARCHAR NOT NULL,
  to_type VARCHAR(20) NOT NULL,
  to_id VARCHAR NOT NULL,
  relationship_role VARCHAR(40) NOT NULL,
  ownership_percent NUMERIC(5, 2),
  din_or_dpin VARCHAR(20),
  notes TEXT,
  idempotency_key VARCHAR(120),
  source VARCHAR(20) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_ca_rel_no_self_link CHECK (NOT (from_type = to_type AND from_id = to_id))
);

CREATE INDEX IF NOT EXISTS idx_ca_rel_partner_from
  ON ca_client_relationships (ca_partner_id, from_type, from_id);

CREATE INDEX IF NOT EXISTS idx_ca_rel_partner_to
  ON ca_client_relationships (ca_partner_id, to_type, to_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_rel_edge
  ON ca_client_relationships (ca_partner_id, from_type, from_id, to_type, to_id, relationship_role);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_rel_partner_idemp
  ON ca_client_relationships (ca_partner_id, idempotency_key);
