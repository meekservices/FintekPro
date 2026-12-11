-- FintekPro Institutional Migration 0003: Autonomous Academy YouTube Publishing Queue & Live Embed Registry
-- Idempotent (IF NOT EXISTS). Supports YT-SOP v3.0.0 Option 2 (invideo Space + Cloud Run Job fintekpro-youtube-publisher).

CREATE TABLE IF NOT EXISTS academy_youtube_videos (
  id SERIAL PRIMARY KEY,
  pack_id VARCHAR(64) NOT NULL,
  track_slug VARCHAR(48) NOT NULL,
  course_id VARCHAR(64) NOT NULL,
  video_key VARCHAR(96) NOT NULL,
  kind VARCHAR(16) NOT NULL DEFAULT 'main',
  sort_order INTEGER NOT NULL DEFAULT 0,
  badge VARCHAR(48) NOT NULL DEFAULT '2024 REGS',
  duration_label VARCHAR(16) NOT NULL DEFAULT '2:00',
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  tags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  playlist_title VARCHAR(180),
  playlist_description TEXT,
  playlist_id VARCHAR(64),
  invideo_project_url TEXT,
  invideo_sequence_url TEXT,
  media_download_url TEXT,
  media_url_expires_at TIMESTAMPTZ,
  thumbnail_base64 TEXT,
  srt_content TEXT,
  schedule_ist_peak BOOLEAN NOT NULL DEFAULT TRUE,
  status VARCHAR(24) NOT NULL DEFAULT 'queued',
  youtube_video_id VARCHAR(32),
  scheduled_publish_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  invideo_archived BOOLEAN NOT NULL DEFAULT FALSE,
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source VARCHAR(16) NOT NULL DEFAULT 'system'
);

CREATE UNIQUE INDEX IF NOT EXISTS unq_academy_yt_video_key_kind
  ON academy_youtube_videos (video_key, kind);

CREATE INDEX IF NOT EXISTS idx_academy_yt_status_order
  ON academy_youtube_videos (status, sort_order);

CREATE INDEX IF NOT EXISTS idx_academy_yt_track_status
  ON academy_youtube_videos (track_slug, status);

CREATE INDEX IF NOT EXISTS idx_academy_yt_published_at
  ON academy_youtube_videos (published_at);
