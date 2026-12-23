-- Wave 6: Self-Serve Client PBC Upload Portal & Client 360 Linkage
-- Fully idempotent migration extending ca_pbc_document_requests.

ALTER TABLE ca_pbc_document_requests
  ADD COLUMN IF NOT EXISTS individual_client_id VARCHAR,
  ADD COLUMN IF NOT EXISTS company_entity_id VARCHAR,
  ADD COLUMN IF NOT EXISTS upload_token_hash VARCHAR(64),
  ADD COLUMN IF NOT EXISTS upload_token_expires_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS client_notes JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_ca_pbc_ind_client
  ON ca_pbc_document_requests (ca_partner_id, individual_client_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ca_pbc_upload_token
  ON ca_pbc_document_requests (upload_token_hash)
  WHERE upload_token_hash IS NOT NULL;
