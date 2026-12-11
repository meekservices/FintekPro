-- FintekPro Institutional Migration 0001: High-Volume Time-Series & Audit Covering Indexes
-- Idempotent (IF NOT EXISTS). Safe for repeated execution via fintekpro-schema-repairs job.

CREATE INDEX IF NOT EXISTS idx_sph_symbol_date_desc
  ON screener_price_history (symbol, price_date DESC);

CREATE INDEX IF NOT EXISTS idx_gp_isin_date_updated_desc
  ON golden_prices (isin, price_date DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_ledger_user_created_desc
  ON ai_advisory_decision_ledger (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_market_briefs_region_date_ver_desc
  ON market_briefs (region, date DESC, version DESC);
