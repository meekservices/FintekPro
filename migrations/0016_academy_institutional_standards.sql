-- Migration 0016: FintekPro Academy Institutional & International Standards
-- Adds ADL xAPI 1.0.3 LRS statements, Exam Integrity Telemetry, and Question Challenge Queue.
-- Fully idempotent (safe to re-run).

CREATE TABLE IF NOT EXISTS academy_xapi_statements (
	id SERIAL PRIMARY KEY,
	statement_id VARCHAR(64) NOT NULL UNIQUE,
	user_id VARCHAR(128) NOT NULL,
	org_id INTEGER,
	actor_email VARCHAR(160),
	verb_id VARCHAR(128) NOT NULL,
	verb_display VARCHAR(32) NOT NULL,
	object_id VARCHAR(255) NOT NULL,
	object_name VARCHAR(240) NOT NULL,
	track_slug VARCHAR(64) NOT NULL,
	course_id VARCHAR(64) NOT NULL,
	score_scaled NUMERIC(5, 4),
	success BOOLEAN,
	completion BOOLEAN,
	duration_iso VARCHAR(32),
	statement_json JSONB NOT NULL,
	occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	source VARCHAR(16) NOT NULL DEFAULT 'api'
);

CREATE INDEX IF NOT EXISTS idx_academy_xapi_user_occurred
	ON academy_xapi_statements (user_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_academy_xapi_org_occurred
	ON academy_xapi_statements (org_id, occurred_at);

CREATE TABLE IF NOT EXISTS academy_exam_integrity_logs (
	id SERIAL PRIMARY KEY,
	session_id VARCHAR(96) NOT NULL UNIQUE,
	user_id VARCHAR(128) NOT NULL,
	track_slug VARCHAR(64) NOT NULL,
	course_id VARCHAR(64) NOT NULL,
	shuffle_seed VARCHAR(64) NOT NULL,
	tab_switch_count INTEGER NOT NULL DEFAULT 0,
	window_blur_count INTEGER NOT NULL DEFAULT 0,
	copy_attempt_count INTEGER NOT NULL DEFAULT 0,
	fullscreen_exits INTEGER NOT NULL DEFAULT 0,
	total_duration_sec INTEGER NOT NULL DEFAULT 0,
	avg_item_latency_sec NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
	integrity_score INTEGER NOT NULL DEFAULT 100,
	integrity_band VARCHAR(24) NOT NULL DEFAULT 'verified_clean',
	attestation_accepted BOOLEAN NOT NULL DEFAULT FALSE,
	client_fingerprint_hash VARCHAR(64),
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	source VARCHAR(16) NOT NULL DEFAULT 'api'
);

CREATE INDEX IF NOT EXISTS idx_academy_integrity_user_course
	ON academy_exam_integrity_logs (user_id, course_id);

CREATE TABLE IF NOT EXISTS academy_question_challenges (
	id SERIAL PRIMARY KEY,
	user_id VARCHAR(128) NOT NULL,
	track_slug VARCHAR(64) NOT NULL,
	course_id VARCHAR(64) NOT NULL,
	question_id VARCHAR(96) NOT NULL,
	challenge_type VARCHAR(32) NOT NULL,
	circular_reference VARCHAR(160),
	rationale TEXT NOT NULL,
	status VARCHAR(24) NOT NULL DEFAULT 'open',
	reviewer_user_id VARCHAR(128),
	resolution_note TEXT,
	resolved_at TIMESTAMPTZ,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	source VARCHAR(16) NOT NULL DEFAULT 'api'
);

CREATE INDEX IF NOT EXISTS idx_academy_challenges_status_track
	ON academy_question_challenges (status, track_slug);
