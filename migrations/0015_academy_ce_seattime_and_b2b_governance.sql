-- Migration 0015: FintekPro Academy Reusable CE Seat-Time Engine & B2B Firm Compliance Governance
-- Complies with FintekPro GCR v1.0 (idempotent DDL, created_at/updated_at/source columns)

CREATE TABLE IF NOT EXISTS academy_ce_seat_time_sessions (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL,
  track_slug VARCHAR(64) NOT NULL,
  course_id VARCHAR(64) NOT NULL,
  required_minutes INTEGER NOT NULL DEFAULT 30,
  verified_minutes INTEGER NOT NULL DEFAULT 0,
  heartbeat_count INTEGER NOT NULL DEFAULT 0,
  attention_checks_passed INTEGER NOT NULL DEFAULT 0,
  tab_hidden_count INTEGER NOT NULL DEFAULT 0,
  last_heartbeat_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source VARCHAR(16) NOT NULL DEFAULT 'api'
);

CREATE UNIQUE INDEX IF NOT EXISTS unq_academy_ce_seattime_user_course
  ON academy_ce_seat_time_sessions (user_id, course_id);

CREATE INDEX IF NOT EXISTS idx_academy_ce_seattime_user_track
  ON academy_ce_seat_time_sessions (user_id, track_slug);

CREATE TABLE IF NOT EXISTS academy_b2b_ce_assignments (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL,
  assigned_by_user_id VARCHAR(128) NOT NULL,
  track_slug VARCHAR(64) NOT NULL,
  course_id VARCHAR(64) NOT NULL,
  title VARCHAR(200) NOT NULL,
  body_code VARCHAR(32) NOT NULL DEFAULT 'SEBI_PMLA',
  required_ce_hours NUMERIC(5, 2) NOT NULL DEFAULT 2.00,
  due_date VARCHAR(16) NOT NULL,
  is_mandatory BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source VARCHAR(16) NOT NULL DEFAULT 'api'
);

CREATE UNIQUE INDEX IF NOT EXISTS unq_academy_b2b_assign_org_course_due
  ON academy_b2b_ce_assignments (org_id, course_id, due_date);

CREATE INDEX IF NOT EXISTS idx_academy_b2b_assign_org_active
  ON academy_b2b_ce_assignments (org_id, is_active);
