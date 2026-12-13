-- YT-SOP v3.5.0: Executive Desk Audience Quality Telemetry & Self-Evolving SOP Amendments
-- Rule 5 Migration Parity for shared/schema/nism-monetization.ts

ALTER TABLE academy_youtube_videos
	ADD COLUMN IF NOT EXISTS views_count INTEGER NOT NULL DEFAULT 0,
	ADD COLUMN IF NOT EXISTS likes_count INTEGER NOT NULL DEFAULT 0,
	ADD COLUMN IF NOT EXISTS comments_count INTEGER NOT NULL DEFAULT 0,
	ADD COLUMN IF NOT EXISTS avg_view_pct INTEGER,
	ADD COLUMN IF NOT EXISTS ctr_pct INTEGER,
	ADD COLUMN IF NOT EXISTS aqs_score INTEGER,
	ADD COLUMN IF NOT EXISTS quiz_comment_posted BOOLEAN NOT NULL DEFAULT FALSE,
	ADD COLUMN IF NOT EXISTS telemetry_synced_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS academy_sop_amendments (
	id SERIAL PRIMARY KEY,
	sop_version VARCHAR(32) NOT NULL DEFAULT 'YT-SOP v3.5.0',
	parameter_key VARCHAR(64) NOT NULL,
	previous_value JSONB NOT NULL,
	proposed_value JSONB NOT NULL,
	rationale TEXT NOT NULL,
	evidence_metrics_json JSONB NOT NULL DEFAULT '{}'::jsonb,
	aqs_score INTEGER,
	zone VARCHAR(16) NOT NULL DEFAULT 'green',
	proposed_by_desk VARCHAR(16) NOT NULL DEFAULT 'cbo',
	cco_veto_passed BOOLEAN NOT NULL DEFAULT TRUE,
	cco_veto_reason TEXT,
	status VARCHAR(24) NOT NULL DEFAULT 'auto_applied',
	applied_at TIMESTAMPTZ,
	rolled_back_at TIMESTAMPTZ,
	rolled_back_by VARCHAR(128),
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	source VARCHAR(16) NOT NULL DEFAULT 'system'
);

CREATE INDEX IF NOT EXISTS idx_academy_sop_param_status
	ON academy_sop_amendments (parameter_key, status);

CREATE INDEX IF NOT EXISTS idx_academy_sop_created_at
	ON academy_sop_amendments (created_at);
