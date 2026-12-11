-- FintekPro Institutional Migration 0002: WebAuthn Biometric Authentication Tables & Users FK Repair
-- Idempotent (IF NOT EXISTS). Safe for repeated execution via fintekpro-schema-repairs job.

CREATE TABLE IF NOT EXISTS user_webauthn_credentials (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id VARCHAR NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  sign_count INTEGER NOT NULL DEFAULT 0,
  device_type VARCHAR(50),
  device_name VARCHAR(100),
  aaguid VARCHAR(100),
  backed_up BOOLEAN DEFAULT FALSE,
  transports TEXT[],
  last_used_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webauthn_creds_user ON user_webauthn_credentials (user_id);
CREATE INDEX IF NOT EXISTS idx_webauthn_creds_credential_id ON user_webauthn_credentials (credential_id);

CREATE TABLE IF NOT EXISTS webauthn_challenges (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id VARCHAR NOT NULL,
  challenge TEXT NOT NULL,
  type VARCHAR(20) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_user ON webauthn_challenges (user_id);
CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_expires ON webauthn_challenges (expires_at);

CREATE TABLE IF NOT EXISTS webauthn_audit_log (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id VARCHAR NOT NULL,
  event VARCHAR(50) NOT NULL,
  credential_id TEXT,
  ip_address VARCHAR(100),
  user_agent TEXT,
  device_type VARCHAR(50),
  risk_score INTEGER,
  risk_factors JSONB,
  step_up_required VARCHAR(30),
  success BOOLEAN NOT NULL,
  failure_reason TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webauthn_audit_user ON webauthn_audit_log (user_id);
CREATE INDEX IF NOT EXISTS idx_webauthn_audit_event ON webauthn_audit_log (event);
CREATE INDEX IF NOT EXISTS idx_webauthn_audit_created ON webauthn_audit_log (created_at);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_webauthn_credentials_user_id_user_profiles_id_fk'
  ) THEN
    ALTER TABLE user_webauthn_credentials
      DROP CONSTRAINT user_webauthn_credentials_user_id_user_profiles_id_fk;
    ALTER TABLE user_webauthn_credentials
      ADD CONSTRAINT user_webauthn_credentials_user_id_users_id_fk
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
  END IF;
END $$;
