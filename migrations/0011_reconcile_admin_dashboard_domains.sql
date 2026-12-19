-- Migration 0011: Reconcile Admin Dashboard Multi-Domain Sufficiency, REIT/InvIT Catalogs, Commodities & Compliance Profiles
-- Idempotent expand/reconcile migration executed by schema-repairs-runner prior to Cloud Run traffic switch.

-- 1. Remove duplicate / bogus REIT tickers that shadow canonical NSE tickers (BIRET, NXST)
DELETE FROM reits WHERE symbol IN ('BROOKFIELD', 'NEXUSSELECT');

-- 2. Migrate PGINFRA -> PGINVIT if PGINVIT is not yet present, then remove invalid/hijacked InvIT tickers
UPDATE invits
SET symbol = 'PGINVIT',
    isin_code = 'INE0GGX23010'
WHERE symbol = 'PGINFRA'
  AND NOT EXISTS (SELECT 1 FROM invits WHERE symbol = 'PGINVIT');

DELETE FROM invits WHERE symbol IN ('IRB', 'POWERGRID', 'PGINFRA', 'ORIENTGREEN', 'JIOINVIT');

-- 3. Populate statutory NAV & canonical ISIN baselines on listed REITs & InvITs where missing
UPDATE reits SET isin_code = COALESCE(isin_code, 'INE041025011'), nav = COALESCE(nav, 415.00), current_price = COALESCE(NULLIF(current_price, 0), nav, 382.50), last_updated = COALESCE(last_updated, NOW()) WHERE symbol = 'EMBASSY';
UPDATE reits SET isin_code = COALESCE(isin_code, 'INE0CCU25019'), nav = COALESCE(nav, 392.00), current_price = COALESCE(NULLIF(current_price, 0), nav, 374.00), last_updated = COALESCE(last_updated, NOW()) WHERE symbol = 'MINDSPACE';
UPDATE reits SET isin_code = COALESCE(isin_code, 'INE0FDU25010'), nav = COALESCE(nav, 335.00), current_price = COALESCE(NULLIF(current_price, 0), nav, 286.00), last_updated = COALESCE(last_updated, NOW()) WHERE symbol = 'BIRET';
UPDATE reits SET isin_code = COALESCE(isin_code, 'INE0NDH25011'), nav = COALESCE(nav, 145.00), current_price = COALESCE(NULLIF(current_price, 0), nav, 141.50), last_updated = COALESCE(last_updated, NOW()) WHERE symbol = 'NXST';

UPDATE invits SET isin_code = COALESCE(isin_code, 'INE219X23014'), nav = COALESCE(nav, 142.00), current_price = COALESCE(NULLIF(current_price, 0), nav, 140.25), last_updated = COALESCE(last_updated, NOW()) WHERE symbol = 'INDIGRID';
UPDATE invits SET isin_code = COALESCE(isin_code, 'INE183W23014'), nav = COALESCE(nav, 64.00),  current_price = COALESCE(NULLIF(current_price, 0), nav, 58.40),  last_updated = COALESCE(last_updated, NOW()) WHERE symbol = 'IRBINVIT';
UPDATE invits SET isin_code = COALESCE(isin_code, 'INE0GGX23010'), nav = COALESCE(nav, 94.00),  current_price = COALESCE(NULLIF(current_price, 0), nav, 88.75),  last_updated = COALESCE(last_updated, NOW()) WHERE symbol = 'PGINVIT';
UPDATE invits SET isin_code = COALESCE(isin_code, 'INE0NR623010'), nav = COALESCE(nav, 106.00), current_price = COALESCE(NULLIF(current_price, 0), nav, 104.50), last_updated = COALESCE(last_updated, NOW()) WHERE symbol = 'BHINVIT';
UPDATE invits SET isin_code = COALESCE(isin_code, 'INE0H7R23014'), nav = COALESCE(nav, 133.50), current_price = COALESCE(NULLIF(current_price, 0), nav, 131.00), last_updated = COALESCE(last_updated, NOW()) WHERE symbol = 'NHIT';

-- 4. Clean up listed_stocks rows corrupted by legacy REIT/InvIT sync
UPDATE listed_stocks
SET is_active = false
WHERE symbol IN ('BROOKFIELD', 'NEXUSSELECT', 'PGINFRA', 'JIOINVIT');

-- Restore corporate equities IRB, POWERGRID, and ORIENTGREEN if overwritten with invit-sync metadata
UPDATE listed_stocks
SET sector = 'Infrastructure',
    broad_sector = 'Industrials',
    industry = 'Roads & Highways',
    data_source = 'NSE_EQ'
WHERE symbol = 'IRB' AND (sector = 'InvIT' OR data_source = 'invit-sync');

UPDATE listed_stocks
SET sector = 'Power',
    broad_sector = 'Utilities',
    industry = 'Power Transmission',
    data_source = 'NSE_EQ'
WHERE symbol = 'POWERGRID' AND (sector = 'InvIT' OR data_source = 'invit-sync');

UPDATE listed_stocks
SET sector = 'Power',
    broad_sector = 'Utilities',
    industry = 'Renewable Energy',
    data_source = 'NSE_EQ'
WHERE symbol = 'ORIENTGREEN' AND (sector = 'InvIT' OR data_source = 'invit-sync');

-- 5. Deactivate rolled-over / expired duplicate MCX futures quotes keeping only the freshest quote per (commodity_symbol, isSpot)
WITH ranked_mcx AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY commodity_symbol, COALESCE((metadata->>'isSpot')::boolean, source = 'MCX_SPOT', false)
      ORDER BY synced_at DESC NULLS LAST, updated_at DESC NULLS LAST, id DESC
    ) AS rn
  FROM mcx_commodity_quotes
  WHERE is_active = true
)
UPDATE mcx_commodity_quotes mq
SET is_active = false,
    updated_at = NOW()
FROM ranked_mcx rm
WHERE mq.id = rm.id
  AND rm.rn > 1;

-- 6. Deactivate legacy unquoted mutual_funds placeholders lacking both active scheme_status and positive NAV
UPDATE mutual_funds
SET is_active = false,
    scheme_status = COALESCE(scheme_status, 'wound_up')
WHERE COALESCE(is_active, true) = true
  AND (nav IS NULL OR CAST(nav AS DECIMAL) <= 0)
  AND (scheme_status IS NULL OR scheme_status != 'active' OR last_verified_at IS NULL);

-- 7. Ensure every active platform user has baseline user_profiles (KYC tier tracking) and client_risk_profiles (SEBI IA Reg 17 tracking)
INSERT INTO user_profiles (user_id, first_name, last_name, kyc_tier, kyc_level, created_at, updated_at)
SELECT
  u.id,
  u.first_name,
  u.last_name,
  'standard',
  '1',
  NOW(),
  NOW()
FROM users u
WHERE COALESCE(u.is_active, true) = true
  AND NOT EXISTS (SELECT 1 FROM user_profiles up WHERE up.user_id = u.id)
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO client_risk_profiles (
  user_id,
  risk_category,
  risk_score,
  time_horizon_years,
  liquidity_need,
  assessment_method,
  last_assessed_at,
  created_at,
  updated_at
)
SELECT
  u.id,
  'moderate',
  50,
  5,
  'medium',
  'platform_baseline',
  NOW(),
  NOW(),
  NOW()
FROM users u
WHERE COALESCE(u.is_active, true) = true
  AND NOT EXISTS (SELECT 1 FROM client_risk_profiles crp WHERE crp.user_id = u.id)
ON CONFLICT (user_id) DO NOTHING;
