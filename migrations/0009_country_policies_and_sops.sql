-- Migration 0009: Country-Wise Executable Policy-as-Code & Autonomous SOP Engine
-- Supports versioned, hash-verified per-country policy bundles, country kill-switches,
-- and 3-tier autonomous SOP playbooks & auditable executions with PostgreSQL RLS.

CREATE TABLE IF NOT EXISTS country_policy_bundles (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id VARCHAR NOT NULL DEFAULT 'default',
  country_code VARCHAR(16) NOT NULL,
  version VARCHAR(32) NOT NULL,
  operational_mode VARCHAR(24) NOT NULL DEFAULT 'ACTIVE'
    CHECK (operational_mode IN ('ACTIVE', 'ADVISORY_ONLY', 'READ_ONLY', 'HALTED')),
  policy_payload JSONB NOT NULL,
  policy_hash VARCHAR(64) NOT NULL,
  approved_by_maker VARCHAR(128),
  approved_by_checker VARCHAR(128),
  effective_from TIMESTAMP NOT NULL DEFAULT NOW(),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  source VARCHAR(32) NOT NULL DEFAULT 'system',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_country_policy_tenant_country_version
  ON country_policy_bundles (tenant_id, country_code, version);

CREATE INDEX IF NOT EXISTS idx_country_policy_active
  ON country_policy_bundles (tenant_id, country_code, is_active);

CREATE TABLE IF NOT EXISTS sop_playbooks (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id VARCHAR NOT NULL DEFAULT 'default',
  sop_code VARCHAR(64) NOT NULL,
  country_code VARCHAR(16) NOT NULL DEFAULT '*',
  title TEXT NOT NULL,
  autonomy_tier VARCHAR(32) NOT NULL
    CHECK (autonomy_tier IN ('TIER_0_AUTONOMOUS', 'TIER_1_MAKER_CHECKER', 'TIER_2_HUMAN_REQUIRED')),
  trigger_event VARCHAR(64) NOT NULL,
  sla_minutes INTEGER NOT NULL DEFAULT 60 CHECK (sla_minutes > 0),
  steps JSONB NOT NULL,
  version VARCHAR(32) NOT NULL DEFAULT '1.0.0',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  source VARCHAR(32) NOT NULL DEFAULT 'system',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sop_playbook_code_country_version
  ON sop_playbooks (tenant_id, sop_code, country_code, version);

CREATE INDEX IF NOT EXISTS idx_sop_playbook_trigger
  ON sop_playbooks (trigger_event, is_active);

CREATE TABLE IF NOT EXISTS sop_executions (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id VARCHAR NOT NULL DEFAULT 'default',
  playbook_id VARCHAR REFERENCES sop_playbooks(id),
  sop_code VARCHAR(64) NOT NULL,
  country_code VARCHAR(16) NOT NULL,
  autonomy_tier VARCHAR(32) NOT NULL
    CHECK (autonomy_tier IN ('TIER_0_AUTONOMOUS', 'TIER_1_MAKER_CHECKER', 'TIER_2_HUMAN_REQUIRED')),
  status VARCHAR(32) NOT NULL
    CHECK (status IN ('EXECUTED_AUTONOMOUSLY', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'BLOCKED_TIER_2', 'FAILED')),
  sla_deadline_at TIMESTAMP,
  maker_id VARCHAR(128),
  checker_id VARCHAR(128),
  evidence_payload JSONB,
  evidence_hash VARCHAR(64) NOT NULL,
  engine_version VARCHAR(32) NOT NULL,
  source VARCHAR(32) NOT NULL DEFAULT 'system',
  completed_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sop_exec_country_status
  ON sop_executions (country_code, status);

CREATE INDEX IF NOT EXISTS idx_sop_exec_sla
  ON sop_executions (sla_deadline_at);

-- Multi-tenant PostgreSQL Row-Level Security
ALTER TABLE country_policy_bundles ENABLE ROW LEVEL SECURITY;
ALTER TABLE sop_playbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE sop_executions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_country_policy_bundles_tenant ON country_policy_bundles;
CREATE POLICY rls_country_policy_bundles_tenant ON country_policy_bundles
  USING (
    current_setting('app.tenant_id', true) IS NULL
    OR current_setting('app.tenant_id', true) = ''
    OR tenant_id = current_setting('app.tenant_id', true)
  )
  WITH CHECK (
    current_setting('app.tenant_id', true) IS NULL
    OR current_setting('app.tenant_id', true) = ''
    OR tenant_id = current_setting('app.tenant_id', true)
  );

DROP POLICY IF EXISTS rls_sop_playbooks_tenant ON sop_playbooks;
CREATE POLICY rls_sop_playbooks_tenant ON sop_playbooks
  USING (
    current_setting('app.tenant_id', true) IS NULL
    OR current_setting('app.tenant_id', true) = ''
    OR tenant_id = current_setting('app.tenant_id', true)
  )
  WITH CHECK (
    current_setting('app.tenant_id', true) IS NULL
    OR current_setting('app.tenant_id', true) = ''
    OR tenant_id = current_setting('app.tenant_id', true)
  );

DROP POLICY IF EXISTS rls_sop_executions_tenant ON sop_executions;
CREATE POLICY rls_sop_executions_tenant ON sop_executions
  USING (
    current_setting('app.tenant_id', true) IS NULL
    OR current_setting('app.tenant_id', true) = ''
    OR tenant_id = current_setting('app.tenant_id', true)
  )
  WITH CHECK (
    current_setting('app.tenant_id', true) IS NULL
    OR current_setting('app.tenant_id', true) = ''
    OR tenant_id = current_setting('app.tenant_id', true)
  );
