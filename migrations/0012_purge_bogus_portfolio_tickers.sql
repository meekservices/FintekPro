-- Migration 0012: Purge 8 Non-Canonical / Non-Equity Portfolio Seed Rows from listed_stocks & Reconcile Model Portfolio Holdings
-- Fixes the 8 critical deficits (BHANSPIPES, LTIMINDTREE, MTAR, PARASDEF, REC, SALAAR, SBILIQ, SGB) re-activated by legacy seedListedStocksFromPortfolios.

-- 1. Deactivate the 8 non-canonical alias / non-equity symbols in listed_stocks
UPDATE listed_stocks
SET is_active = false,
    last_updated = NOW()
WHERE symbol IN (
  'BHANSPIPES',
  'LTIMINDTREE',
  'MTAR',
  'PARASDEF',
  'REC',
  'SALAAR',
  'SBILIQ',
  'SGB'
);

-- 2. Reconcile model_portfolios JSONB holdings referencing the legacy wrong equity ticker aliases
UPDATE model_portfolios
SET holdings = REPLACE(
      REPLACE(
        REPLACE(
          REPLACE(
            REPLACE(
              REPLACE(holdings::text, '"symbol":"LTIMINDTREE"', '"symbol":"LTIM"'),
              '"symbol": "LTIMINDTREE"', '"symbol": "LTIM"'
            ),
            '"symbol":"MTAR"', '"symbol":"MTARTECH"'
          ),
          '"symbol": "MTAR"', '"symbol": "MTARTECH"'
        ),
        '"symbol":"PARASDEF"', '"symbol":"PARAS"'
      ),
      '"symbol": "PARASDEF"', '"symbol": "PARAS"'
    )::jsonb
WHERE holdings IS NOT NULL
  AND (
    holdings::text LIKE '%"LTIMINDTREE"%'
    OR holdings::text LIKE '%"MTAR"%'
    OR holdings::text LIKE '%"PARASDEF"%'
  );

UPDATE model_portfolios
SET holdings = REPLACE(
      REPLACE(
        REPLACE(
          REPLACE(
            REPLACE(
              REPLACE(holdings::text, '"symbol":"REC"', '"symbol":"RECLTD"'),
              '"symbol": "REC"', '"symbol": "RECLTD"'
            ),
            '"symbol":"BHANSPIPES"', '"symbol":"BEPL"'
          ),
          '"symbol": "BHANSPIPES"', '"symbol": "BEPL"'
        ),
        '"symbol":"SALAAR"', '"symbol":"BECTORFOOD"'
      ),
      '"symbol": "SALAAR"', '"symbol": "BECTORFOOD"'
    )::jsonb
WHERE holdings IS NOT NULL
  AND (
    holdings::text LIKE '%"REC"%'
    OR holdings::text LIKE '%"BHANSPIPES"%'
    OR holdings::text LIKE '%"SALAAR"%'
  );
