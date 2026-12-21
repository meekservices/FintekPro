/* eslint-disable no-console */
import "dotenv/config";
import pg from "pg";

import {
  runStartupSchemaRepairs,
  runFASPAIv3Migrations,
  applyPhaseB_HoldingsUniqueIndex,
  ensureSharedRouteTables,
  applyFinancialInstrumentsCacheColumns,
  ensureAssetMetadataCacheTable,
  runGeoCoverageColumnsRepair,
  runThreeTierContactColumnsRepair,
  runTruecallerRegistrationColumnRepair,
  runVwapColumnRepair,
  runProspectLeadsDedupRepair,
  runFnOContractFlagRepair,
  runDbEfficiencyIndexesAndSnapshotsRepair,
  ensureScreenerHistoricalColumns,
  ensureEngineGapFixTables,
  createISINRegistryTable,
  applyPhaseC_ISINResolverAndColumns,
  ensureMultiVendorInstrumentMasterColumns,
  ensureIrisCatalogTables,
  ensureStrategyBacktestRunsTable,
  ensureAdminSettingsTable,
  ensureAlternativesMasterColumns,
  syncGoldenPricesIntoScreenerHistory,
  normalizeMarketCapHygiene,
  repairPotdCorruptedPicksHygiene,
} from "./schema-repairs";
import { ensureEtradeStockPlanTables } from "./ensure-etrade-tables";

async function main() {
  console.log("Starting FintekPro schema repair job...");
  await runStartupSchemaRepairs();
  console.log("Phase A complete — running FASP-AI v3.0 migrations...");
  await runFASPAIv3Migrations();
  console.log("Phase B — applying holdings unique index...");
  await applyPhaseB_HoldingsUniqueIndex();
  console.log("Phase C — ensuring shared route tables...");
  await ensureSharedRouteTables();
  console.log("Phase C-1 — financial_instruments_cache bond columns...");
  await applyFinancialInstrumentsCacheColumns();
  console.log("Phase C-2 — ensuring asset_metadata_cache table...");
  await ensureAssetMetadataCacheTable();
  console.log("Phase C-3 — ensuring E*TRADE Stock Plan & Schedule FA tables...");
  await ensureEtradeStockPlanTables();

  // ── Phase D: FASP-5 & FASP-6 portfolio seeds ──────────────────────────────
  // Uses Drizzle ORM db.insert().onConflictDoNothing() — same pattern as the
  // working /admin/seed-missing-portfolios route. Correct camelCase→snake_case
  // column mapping, proper type handling, isPublished: true, Regular Plan ISINs.
  console.log("Phase D — seeding FASP-5 (PSU & Defence) and FASP-6 (Future Multibaggers)...");
  try {
    const { db: seedDb } = await import("../db");
    const { modelPortfolios: mp } = await import("../../shared/schema");

    // FASP-5: PSU & Defence Atmanirbhar
    await seedDb.insert(mp).values({
      id:                  "psu-defence-atmanirbhar",
      name:                "PSU & Defence Atmanirbhar",
      tagline:             "India self-reliance mission — government capex + defence indigenisation",
      riskProfile:         "aggressive",
      assetClass:          "thematic",
      goals:               ["capital_appreciation", "thematic", "government_capex"],
      minInvestment:       "15000",
      timeHorizon:         "5-7 years",
      benchmarkName:       "Nifty India Defence Index",
      lastRebalanced:      "2026-07-10",
      rebalancingFrequency:"quarterly",
      totalHoldings:       8,
      highlight:           "HAL, BEL, GRSE, Cochin Shipyard — India defence capex supercycle",
      icon:                "[D]",
      isPublished:         true,
      isFeatured:          true,
      isNew:               true,
      allocation: [
        { type: "defence", label: "Defence & Aerospace", weight: 55, color: "#1D4ED8" },
        { type: "psu",     label: "PSU Equity",          weight: 30, color: "#059669" },
        { type: "liquid",  label: "Liquid Buffer",        weight: 15, color: "#6B7280" },
      ],
      holdings: [
        { name: "SBI Defence Opportunities Fund",  isin: "INF200KB1290", weight: 20, type: "equity" },
        { name: "HDFC Defence Fund",               isin: "INF179KC1GL9", weight: 18, type: "equity" },
        { name: "Edelweiss India Defence Fund",    isin: "INF754K01LN7", weight: 17, type: "equity" },
        { name: "SBI PSU Fund",                    isin: "INF200K01BC0", weight: 15, type: "equity" },
        { name: "ICICI Pru Manufacturing Fund",    isin: "INF109K01AW3", weight: 10, type: "equity" },
        { name: "Nippon India Power & Infra Fund", isin: "INF204K01UB5", weight: 10, type: "equity" },
        { name: "SBI Liquid Fund",                 isin: "INF200K01MA1", weight:  8, type: "liquid" },
        { name: "ICICI Pru Liquid Fund",           isin: "INF109K01027", weight:  2, type: "liquid" },
      ],
      source:        "api",
      engineVersion: "1.0.0",
    }).onConflictDoNothing();
    console.log("  ✅ FASP-5: psu-defence-atmanirbhar — seeded (ON CONFLICT DO NOTHING)");

    // FASP-6: Future Multibaggers
    await seedDb.insert(mp).values({
      id:                  "future-multibaggers",
      name:                "Future Multibaggers",
      tagline:             "Tomorrow's 10x stocks today — early-mover exposure to India's next wave of compounders",
      riskProfile:         "aggressive",
      assetClass:          "equity",
      goals:               ["capital_appreciation", "wealth_creation", "high_growth"],
      minInvestment:       "25000",
      timeHorizon:         "7-10 years",
      benchmarkName:       "Nifty Smallcap 250",
      lastRebalanced:      "2026-07-12",
      rebalancingFrequency:"quarterly",
      totalHoldings:       8,
      highlight:           "Nippon Small Cap, Quant Small Cap, Motilal Midcap — India's next growth decade",
      icon:                "[R]",
      isPublished:         true,
      isFeatured:          true,
      isNew:               true,
      allocation: [
        { type: "small_cap", label: "Small Cap",       weight: 60, color: "#7C3AED" },
        { type: "mid_cap",   label: "Mid Cap",         weight: 25, color: "#0891B2" },
        { type: "multi_cap", label: "Multi Cap Alpha", weight: 10, color: "#059669" },
        { type: "liquid",    label: "Liquid Buffer",   weight:  5, color: "#6B7280" },
      ],
      holdings: [
        { name: "Nippon India Small Cap Fund", isin: "INF204K01GQ2", weight: 20, type: "equity" },
        { name: "SBI Small Cap Fund",          isin: "INF200K01T28", weight: 18, type: "equity" },
        { name: "Quant Small Cap Fund",        isin: "INF966L01AA0", weight: 12, type: "equity" },
        { name: "HDFC Small Cap Fund",         isin: "INF179KA1RZ8", weight: 10, type: "equity" },
        { name: "Motilal Oswal Midcap Fund",   isin: "INF247L01965", weight: 15, type: "equity" },
        { name: "PGIM India Midcap Opp Fund",  isin: "INF663L01CA3", weight: 10, type: "equity" },
        { name: "Quant Active Fund",           isin: "INF082J01275", weight: 10, type: "equity" },
        { name: "SBI Liquid Fund",             isin: "INF200K01MA1", weight:  5, type: "liquid" },
      ],
      source:        "api",
      engineVersion: "1.0.0",
    }).onConflictDoNothing();
    console.log("  ✅ FASP-6: future-multibaggers — seeded (ON CONFLICT DO NOTHING)");
  } catch (e: any) {
    console.error("  ❌ Phase D seed error:", e.message, "| code:", e.code, "| detail:", e.detail);
    // Non-fatal: do not abort remaining schema migrations
  }

  // ── Phase E: Convert MF scheme holdings → direct NSE equity stocks ──────────
  // Only updates portfolios still holding INF-prefix MF ISINs.
  // AI-rebalanced portfolios (already INE-based) are conditionally skipped.
  // Excluded: ELSS, Arbitrage, Passive Index, International (per user directive).
  console.log("Phase E — converting MF scheme holdings to direct equity stocks...");
  try {
    const { db: stockSeedDb } = await import("../db");
    const { seedStockPortfolios } = await import("./portfolio-stock-seeds");
    await seedStockPortfolios(stockSeedDb);
  } catch (e: any) {
    console.error("  ❌ Phase E error:", e.message);
    // Non-fatal: schema repair job continues even if stock seed fails
  }

  // ── Phase P: Repair model portfolio holdings (dedup, ISINs, 100% weights) ─────
  console.log("Phase P — repairing model portfolio holdings (dedup, ISIN fix, 100% weight normalization)...");
  try {
    const { repairModelPortfolioHoldings } = await import("./schema-repairs");
    await repairModelPortfolioHoldings();
  } catch (e: any) {
    console.error("  ❌ Phase P error:", e.message);
  }

  // ── Phase P2: Recalibrate corrupted model portfolio CAGRs ─────────────────────
  console.log("Phase P2 — recalibrating model portfolio CAGRs (resetting corrupt multipliers and decimals)...");
  try {
    const { repairCorruptModelPortfolioCAGRs } = await import("./schema-repairs");
    await repairCorruptModelPortfolioCAGRs();
  } catch (e: any) {
    console.error("  ❌ Phase P2 error:", e.message);
  }

  // ── Phase E-2: Sync portfolio stocks → listed_stocks ─────────────────────────
  // Ensures every stock referenced in any model portfolio is discoverable by the
  // research note /search endpoint (listed_stocks table). Fixes: "company not found"
  // for stocks like Kaynes Technology that exist in portfolio seeds but not in listed_stocks.
  // Uses ON CONFLICT DO UPDATE — safe to run on every startup, never overwrites price data.
  console.log("Phase E-2 — syncing portfolio stocks → listed_stocks for research note search...");
  try {
    const { db: listedSeedDb } = await import("../db");
    const { seedListedStocksFromPortfolios } = await import("./portfolio-stock-seeds");
    await seedListedStocksFromPortfolios(listedSeedDb);
  } catch (e: any) {
    console.error("  ❌ Phase E-2 error:", e.message);
    // Non-fatal
  }

  // ── Phase F: Populate portfolioCode (FP-NNN) + inceptionDate + rebalancingMode ─
  // portfolioCode — stable FP-NNN code printed on cards, reports and audit logs.
  // inceptionDate — required for inception-based rolling bar chart.
  // rebalancingMode — default all to drift_triggered per product decision.
  // Also ensures model_portfolio_nav_history table exists (idempotent CREATE).
  console.log("Phase F — populating portfolioCode, inceptionDate, rebalancingMode + nav history table...");
  try {
    const { db: phFDb } = await import("../db");
    const { sql: phFSql } = await import("drizzle-orm");

    // 1. Ensure model_portfolio_nav_history table exists
    await phFDb.execute(phFSql`
      CREATE TABLE IF NOT EXISTS model_portfolio_nav_history (
        id               SERIAL PRIMARY KEY,
        portfolio_id     VARCHAR NOT NULL REFERENCES model_portfolios(id) ON DELETE CASCADE,
        month_start      DATE NOT NULL,
        nav              NUMERIC(15,4),
        monthly_return   NUMERIC(8,4),
        absolute_return  NUMERIC(8,4),
        benchmark_return NUMERIC(8,4),
        benchmark_cum_return NUMERIC(8,4),
        had_rebalance_event BOOLEAN DEFAULT FALSE,
        rebalance_trigger   TEXT,
        source           VARCHAR DEFAULT 'cron',
        engine_version   VARCHAR DEFAULT 'FASP-AI-v3.0',
        created_at       TIMESTAMP DEFAULT NOW(),
        updated_at       TIMESTAMP DEFAULT NOW(),
        CONSTRAINT uq_mpnh_portfolio_month UNIQUE (portfolio_id, month_start)
      )
    `);
    await phFDb.execute(phFSql`CREATE INDEX IF NOT EXISTS idx_mpnh_portfolio_id ON model_portfolio_nav_history(portfolio_id)`);
    await phFDb.execute(phFSql`CREATE INDEX IF NOT EXISTS idx_mpnh_month_start ON model_portfolio_nav_history(month_start)`);
    console.log("  ✅ Phase F.1: model_portfolio_nav_history table ensured");

    // 2. Ensure rebalancing_mode column exists (Drizzle migration may lag)
    await phFDb.execute(phFSql`
      ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS rebalancing_mode VARCHAR DEFAULT 'drift_triggered'
    `).catch(() => {/* column may already exist */});

    // 2b. Ensure portfolio_dividend_yield column exists
    await phFDb.execute(phFSql`
      ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS portfolio_dividend_yield NUMERIC(8,4)
    `).catch(() => {/* column may already exist */});
    console.log("  ✅ Phase F.2b: portfolio_dividend_yield column ensured");

    // 3. Assign FP-NNN codes to all portfolios that don't have one yet.
    //    Uses a deterministic ordering by created_at so codes never change on re-runs.
    const uncodedRes = await phFDb.execute(phFSql`
      SELECT id FROM model_portfolios
      WHERE portfolio_code IS NULL
      ORDER BY created_at ASC
    `);
    const uncoded = (uncodedRes as any).rows ?? [];

    // Find current max FP code to continue numbering
    const maxCodeRes = await phFDb.execute(phFSql`
      SELECT MAX(CAST(SUBSTRING(portfolio_code FROM 4) AS INTEGER)) AS max_num
      FROM model_portfolios
      WHERE portfolio_code IS NOT NULL AND portfolio_code ~ '^FP-[0-9]+$'
    `);
    const startNum = ((maxCodeRes as any).rows?.[0]?.max_num ?? 0) + 1;

    for (let i = 0; i < uncoded.length; i++) {
      const code = `FP-${String(startNum + i).padStart(3, "0")}`;
      await phFDb.execute(phFSql`
        UPDATE model_portfolios SET portfolio_code = ${code} WHERE id = ${uncoded[i].id}
      `);
    }
    console.log(`  ✅ Phase F.2: portfolioCode populated for ${uncoded.length} portfolios (starting FP-${String(startNum).padStart(3, "0")})`);

    // 4. Set inceptionDate from created_at for portfolios that are missing it.
    const inceptionRes = await phFDb.execute(phFSql`
      UPDATE model_portfolios
      SET inception_date = CAST(created_at AS DATE)
      WHERE inception_date IS NULL
      RETURNING id
    `);
    const inceptionCount = ((inceptionRes as any).rowCount ?? (inceptionRes as any).rows?.length ?? 0);
    console.log(`  ✅ Phase F.3: inceptionDate populated for ${inceptionCount} portfolios`);

    // 5. Set rebalancingMode = drift_triggered for all portfolios (product decision)
    await phFDb.execute(phFSql`
      UPDATE model_portfolios SET rebalancing_mode = 'drift_triggered'
      WHERE rebalancing_mode IS NULL OR rebalancing_mode = 'quarterly'
    `);
    console.log("  ✅ Phase F.4: rebalancingMode = drift_triggered applied to all portfolios");

    // 6. Ensure SEBI institutional tiering columns exist (FASP-AI v3.1 / GCR v1.0)
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS portfolio_tier VARCHAR(50) DEFAULT 'retail_mf'`);
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS vehicle_type VARCHAR(50) DEFAULT 'MUTUAL_FUND'`);
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS sebi_regulatory_regime VARCHAR(255) DEFAULT 'SEBI (Mutual Funds) Regulations, 1996 & SEBI (Investment Advisers) Regulations, 2013'`);
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS sebi_regulation_ref VARCHAR(100) DEFAULT 'SEBI MF Regs 1996'`);
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS statutory_min_investment NUMERIC DEFAULT '5000'`);
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS execution_route VARCHAR(50) DEFAULT 'iris'`);
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS custody_structure VARCHAR(100) DEFAULT 'DIRECT_AMC_FOLIO'`);
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS allowed_asset_classes JSONB DEFAULT '[]'`);
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS accreditation_required BOOLEAN DEFAULT FALSE`);
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS lock_in_period_months INTEGER DEFAULT 0`);
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS sebi_compliance_rules JSONB`);
    // Performance guardrail columns (SOP upgrade 2026 / FASP-AI v3.1)
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS max_cash_drag NUMERIC DEFAULT '10'`);
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS alpha_drag_floor NUMERIC DEFAULT '-8'`);
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS days_to_liquidate_25 NUMERIC`);
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS days_to_liquidate_50 NUMERIC`);
    await phFDb.execute(phFSql`ALTER TABLE model_portfolios ADD COLUMN IF NOT EXISTS apmi_benchmark_name VARCHAR(100)`);
    // PMS/AIF fee & demat compliance columns
    await phFDb.execute(phFSql`ALTER TABLE iris_pms_aif_products ADD COLUMN IF NOT EXISTS hurdle_rate DECIMAL(6,4)`);
    await phFDb.execute(phFSql`ALTER TABLE iris_pms_aif_products ADD COLUMN IF NOT EXISTS high_water_mark_nav DECIMAL(12,4)`);
    await phFDb.execute(phFSql`ALTER TABLE iris_pms_aif_products ADD COLUMN IF NOT EXISTS is_demat_mandatory BOOLEAN DEFAULT TRUE`);
    await phFDb.execute(phFSql`CREATE INDEX IF NOT EXISTS idx_model_portfolios_tier ON model_portfolios(portfolio_tier)`);

    // Backfill any portfolios with asset_class='hni' or min_investment >= 5000000 to hni_pms
    await phFDb.execute(phFSql`
      UPDATE model_portfolios
      SET portfolio_tier = 'hni_pms',
          vehicle_type = 'PMS_MULTI_ASSET',
          sebi_regulatory_regime = 'SEBI (Portfolio Managers) Regulations, 2020',
          sebi_regulation_ref = 'SEBI PMS Reg 23(2)',
          statutory_min_investment = '5000000',
          execution_route = 'upstox_pms',
          custody_structure = 'SEGREGATED_CLIENT_DEMAT'
      WHERE (asset_class = 'hni' OR id LIKE '%pms%' OR min_investment >= 5000000)
        AND (min_investment < 10000000 OR min_investment IS NULL);
    `);

    // Backfill any portfolios with min_investment >= 10000000 or id containing 'aif' to uhni_aif
    await phFDb.execute(phFSql`
      UPDATE model_portfolios
      SET portfolio_tier = 'uhni_aif',
          vehicle_type = 'AIF_MULTI_ASSET',
          sebi_regulatory_regime = 'SEBI (Alternative Investment Funds) Regulations, 2012',
          sebi_regulation_ref = 'SEBI AIF Reg 10(c)',
          statutory_min_investment = '10000000',
          execution_route = 'multi_asset_orchestration',
          custody_structure = 'POOLED_TRUST_UNITS',
          accreditation_required = TRUE
      WHERE id LIKE '%aif%' OR min_investment >= 10000000;
    `);

    console.log("  ✅ Phase F.5: SEBI model portfolio institutional tiers ensured and backfilled");

  } catch (e: any) {
    console.error("  ❌ Phase F error:", e.message, "|", e.code);
    // Non-fatal
  }

  console.log("Phase G — ensuring agent geo coverage columns (operating_cities + operating_states)...");
  await runGeoCoverageColumnsRepair();

  console.log("Phase H — adding 3-tier contact columns to prospect_leads...");
  await runThreeTierContactColumnsRepair();

  console.log("Phase I — adding Truecaller registration flag to users...");
  await runTruecallerRegistrationColumnRepair();

  console.log("Phase J — adding VWAP column to listed_stocks (fixes N/A in Research Note)...");
  await runVwapColumnRepair();

  console.log("Phase K — deduplicating prospect_leads + enforcing CIN uniqueness...");
  await runProspectLeadsDedupRepair();

  console.log("Phase L — adding has_fno_contract to listed_stocks (NSE/BSE Closing Auction Session, Aug 2026)...");
  await runFnOContractFlagRepair();

  console.log("Phase M — transitioning already-listed unlisted companies & expiring zero-price picks...");
  const { runUnlistedListedTransitionRepair, runEtfInstrumentClassificationRepair } = await import("./schema-repairs");
  await runUnlistedListedTransitionRepair();

  console.log("Phase N — classifying ETF instruments in instrument_master & ensuring volume column...");
  await runEtfInstrumentClassificationRepair();

  console.log("Phase O — synchronizing audited 5-year Screener financials for NSE...");
  const { repairNSEConsolidatedFinancials } = await import("./schema-repairs");
  await repairNSEConsolidatedFinancials();

  console.log("Phase P — ensuring BigQuery analytics warehouse tables...");
  try {
    const { bigQueryTimeSeriesService } = await import("../services/bigquery-timeseries-service");
    await bigQueryTimeSeriesService.ensureDatasetAndTables();
  } catch (bqErr: any) {
    console.warn("Phase P (BigQuery warehouse) non-fatal error:", bqErr?.message);
  }

  console.log("Phase Q — purging stale POTD cache...");
  try {
    const { pickOfTheDayService } = await import("../services/pick-of-the-day-service");
    await pickOfTheDayService.invalidatePicksCache();
  } catch (cacheErr: any) {
    console.warn("Phase Q (POTD cache purge) non-fatal error:", cacheErr?.message);
  }

  // ── Phase Q-2 — Screener Master Snapshot Table & DB Efficiency Indexes ─────
  console.log("Phase Q-2 — ensuring screener_master_snapshots table and composite performance indexes...");
  try {
    await runDbEfficiencyIndexesAndSnapshotsRepair();
  } catch (idxErr: any) {
    console.warn("Phase Q-2 (DB efficiency indexes) non-fatal error:", idxErr?.message);
  }

  // ── Phase R — Screener Master Snapshot Rebuild (opt-in only) ────────────────
  // Full symbol-by-symbol snapshot backfill is handled by enrichment jobs and can
  // exceed the 5-minute schema-repair job timeout; run here only when opted in.
  if (process.env.RUN_SNAPSHOT_REBUILD === "true") {
    console.log("Phase R — rebuilding screener master snapshots...");
    try {
      const { screenerMasterSnapshotService } = await import("../services/screener/screener-master-snapshot-service");
      const snapResult = await screenerMasterSnapshotService.rebuildFullSnapshot();
      console.log(`  ✅ [Phase R] Master snapshots rebuilt: ${snapResult.succeeded}/${snapResult.total} succeeded, ${snapResult.failed} failed.`);
      if (snapResult.failedSymbols.length > 0) {
        console.warn(`  ⚠️ [Phase R] Failed symbols: ${snapResult.failedSymbols.slice(0, 10).join(", ")}${snapResult.failedSymbols.length > 10 ? "..." : ""}`);
      }
    } catch (snapErr: any) {
      console.warn("Phase R (screener master snapshot rebuild) non-fatal error:", snapErr?.message?.slice(0, 100));
    }
  } else {
    console.log("Phase R — skipping full screener snapshot backfill during schema-repair gate (handled by enrichment jobs).");
  }

  // ── Phase S: Ensure SEBI Risk Assessment Questions ─────────────────────────
  console.log("Phase S — ensuring SEBI Risk Assessment Questions...");
  try {
    const { seedRiskAssessmentQuestions } = await import("./risk-questions-seeds");
    await seedRiskAssessmentQuestions();
  } catch (rqErr: any) {
    console.warn("Phase S (risk assessment questions) non-fatal error:", rqErr?.message);
  }

  // ── Phase T: Enforce SEBI WORM Audit Immutability Triggers & Indexes ───────
  console.log("Phase T — enforcing WORM audit immutability triggers and indexes...");
  const { ensureWormAuditTriggersAndIndexes } = await import("./worm-audit-triggers");
  await ensureWormAuditTriggersAndIndexes();

  // ── Phase U: Versioned SQL Migrations (migrations/*.sql) ──────────────────
  console.log("Phase U — applying versioned SQL migrations from migrations/...");
  try {
    const fs = await import("fs");
    const path = await import("path");
    const { pool: migPool } = await import("../db");
    const migrationsDir = path.resolve(process.cwd(), "migrations");
    if (fs.existsSync(migrationsDir)) {
      await migPool.query(`
        CREATE TABLE IF NOT EXISTS fintekpro_schema_migrations (
          filename VARCHAR(255) PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      const appliedRes = await migPool.query<{ filename: string }>(
        "SELECT filename FROM fintekpro_schema_migrations",
      );
      const applied = new Set(appliedRes.rows.map((r) => r.filename));
      const files = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith(".sql"))
        .sort();
      let newlyApplied = 0;
      for (const file of files) {
        if (applied.has(file)) continue;
        const sqlText = fs.readFileSync(path.join(migrationsDir, file), "utf-8");
        console.log(`  ▶ Applying migration: ${file}`);
        await migPool.query(sqlText);
        await migPool.query(
          "INSERT INTO fintekpro_schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING",
          [file],
        );
        newlyApplied++;
      }
      console.log(`  ✅ [Phase U] Versioned SQL migrations complete (${newlyApplied} applied, ${applied.size} already applied).`);
    }
  } catch (migErr: any) {
    console.error("❌ [Phase U] Versioned SQL migration FAILED (fail-closed):", migErr?.message || migErr);
    throw migErr;
  }

  // ── Phase V: Multi-Domain Sufficiency & Catalog Reconciliation ─────────────
  console.log("Phase V — reconciling multi-domain sufficiency catalogs (AIF, PMS, Unlisted, Commodities, Equities)...");
  try {
    const { dataSufficiencyEngine } = await import("../services/data-sufficiency-engine");
    const syncRes = await dataSufficiencyEngine.syncSufficiencyMetrics();
    console.log(
      `  ✅ [Phase V] Multi-domain catalogs & equity sufficiency reconciled (deactivated=${syncRes.inactiveDeactivated}, piotroski=${syncRes.piotroskiSynced}, technicals=${syncRes.technicalsSynced}).`,
    );
  } catch (suffErr: any) {
    console.warn("Phase V (multi-domain catalog reconciliation) non-fatal error:", suffErr?.message);
  }

  // ── Phase W: Engine Gap-Fix Tables & Screener Historical JSONB Columns ──────
  // Previously only wired in server/index.ts (skipped in prod because RUN_STARTUP_MIGRATIONS=false).
  // Ensures golden_prices raw_* OHLCV preservation columns and screener_financials JSONB columns exist.
  console.log("Phase W — ensuring screener historical JSONB columns & engine gap-fix tables (golden_prices raw_*)...");
  try {
    await ensureScreenerHistoricalColumns();
  } catch (scrErr: any) {
    console.warn("Phase W (ensureScreenerHistoricalColumns) non-fatal error:", scrErr?.message);
  }
  try {
    const { pool: gpPool } = await import("../db");
    await gpPool.query(`
      ALTER TABLE golden_prices ADD COLUMN IF NOT EXISTS raw_price DECIMAL(20, 6);
      ALTER TABLE golden_prices ADD COLUMN IF NOT EXISTS raw_open DECIMAL(20, 6);
      ALTER TABLE golden_prices ADD COLUMN IF NOT EXISTS raw_high DECIMAL(20, 6);
      ALTER TABLE golden_prices ADD COLUMN IF NOT EXISTS raw_low DECIMAL(20, 6);
      ALTER TABLE golden_prices ADD COLUMN IF NOT EXISTS raw_volume DECIMAL(20, 0);
      ALTER TABLE golden_prices ADD COLUMN IF NOT EXISTS cumulative_adj_factor DECIMAL(14, 8) DEFAULT 1.0;
    `);
    console.log("  ✅ [Phase W] golden_prices raw_* OHLCV preservation columns ensured");
  } catch (gpErr: any) {
    console.warn("Phase W (golden_prices raw_* columns) non-fatal error:", gpErr?.message);
  }
  try {
    const { pool: qfPool } = await import("../db");
    await qfPool.query(`
      DELETE FROM stock_quarterly_financials a
      USING stock_quarterly_financials b
      WHERE a.id < b.id
        AND a.symbol = b.symbol
        AND a.quarter_end = b.quarter_end
        AND COALESCE(a.statement_nature, 'CONSOLIDATED') = COALESCE(b.statement_nature, 'CONSOLIDATED');
      CREATE UNIQUE INDEX IF NOT EXISTS uq_quarterly_symbol_end_nature
        ON stock_quarterly_financials (symbol, quarter_end, statement_nature);
    `);
    console.log("  ✅ [Phase W] stock_quarterly_financials deduplicated & uq_quarterly_symbol_end_nature ensured");
  } catch (qfErr: any) {
    console.warn("Phase W (stock_quarterly_financials dedup) non-fatal error:", qfErr?.message);
  }
  try {
    await ensureEngineGapFixTables();
  } catch (gapErr: any) {
    console.warn("Phase W (ensureEngineGapFixTables) non-fatal error:", gapErr?.message);
  }

  // ── Phase W-2: Remaining Startup Repairs (Full Parity with server/index.ts) ─
  // Ensures all exported schema repairs run in prod when RUN_STARTUP_MIGRATIONS=false.
  console.log("Phase W-2 — running remaining schema repairs for prod parity...");
  const parityRepairs: Array<{ name: string; fn: () => Promise<void> }> = [
    { name: "createISINRegistryTable", fn: createISINRegistryTable },
    { name: "applyPhaseC_ISINResolverAndColumns", fn: applyPhaseC_ISINResolverAndColumns },
    { name: "ensureMultiVendorInstrumentMasterColumns", fn: ensureMultiVendorInstrumentMasterColumns },
    { name: "ensureIrisCatalogTables", fn: ensureIrisCatalogTables },
    { name: "ensureStrategyBacktestRunsTable", fn: ensureStrategyBacktestRunsTable },
    { name: "ensureAdminSettingsTable", fn: ensureAdminSettingsTable },
  ];
  for (const { name, fn } of parityRepairs) {
    try {
      await fn();
      console.log(`  ✅ [Phase W-2] ${name} complete`);
    } catch (err: any) {
      console.warn(`Phase W-2 (${name}) non-fatal error:`, err?.message);
    }
  }

  // ── Phase W-3: Alternatives Master Schema Parity & Stale Error Cleanup ─────
  console.log("Phase W-3 — ensuring pms_master/aif_master columns & resolving stale error_ledger rows...");
  try {
    await ensureAlternativesMasterColumns();
    console.log("  ✅ [Phase W-3] ensureAlternativesMasterColumns complete");
    await syncGoldenPricesIntoScreenerHistory();
    console.log("  ✅ [Phase W-3] syncGoldenPricesIntoScreenerHistory complete");
    await normalizeMarketCapHygiene();
    console.log("  ✅ [Phase W-3] normalizeMarketCapHygiene complete");
    await repairPotdCorruptedPicksHygiene();
    console.log("  ✅ [Phase W-3] repairPotdCorruptedPicksHygiene complete");
  } catch (err: unknown) {
    console.warn(
      "Phase W-3 (ensureAlternativesMasterColumns) non-fatal error:",
      err instanceof Error ? err.message : String(err),
    );
  }

  console.log("FintekPro schema repair job complete.");
  try {
    const { pool } = await import("../db");
    if (pool && typeof pool.end === "function") {
      await pool.end();
    }
  } catch {
    // ignore
  }
  process.exit(0);
}

main().catch((error) => {
  console.error("FintekPro schema repair job failed:", error);
  process.exit(1);
});
