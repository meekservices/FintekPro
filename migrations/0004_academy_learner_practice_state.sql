-- FintekPro Institutional Migration 0004: Cross-Device Academy Practice With Me State
-- Idempotent (IF NOT EXISTS). Stores Mistake Notebook & Flip Flashcards mastery per signed-in learner.

CREATE TABLE IF NOT EXISTS academy_learner_practice_state (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL,
  track_slug VARCHAR(64) NOT NULL,
  mistakes_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  mastered_cards_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  readiness_pct INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source VARCHAR(16) NOT NULL DEFAULT 'api'
);

CREATE UNIQUE INDEX IF NOT EXISTS unq_academy_practice_user_track
  ON academy_learner_practice_state (user_id, track_slug);

CREATE INDEX IF NOT EXISTS idx_academy_practice_user
  ON academy_learner_practice_state (user_id);
