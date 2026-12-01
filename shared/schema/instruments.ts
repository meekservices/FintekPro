import { sql } from "drizzle-orm";
import {
  pgTable,
  varchar,
  timestamp,
  boolean,
  index,
  uniqueIndex,
  numeric,
  bigint,
  date,
  jsonb,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * FintekPro Multi-Vendor Instrument & Historical Performance Schema
 * Architecture: GCR v1.0 + FASP-AI v1.0
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * Multi-Vendor Mapping Table
 * Maps a single canonical instrument (identified by ISIN) to multiple vendor
 * keys, symbols, feed tokens, and routing priorities (Upstox, IRIS, NSE, BSE, AMFI, etc.)
 */
export const instrumentVendorMappings = pgTable(
  "instrument_vendor_mappings",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    instrumentId: varchar("instrument_id"),
    isin: varchar("isin", { length: 50 }).notNull(),
    vendor: varchar("vendor", { length: 50 }).notNull(), // "upstox" | "iris" | "nse" | "bse" | "amfi" | "fmp" | "indianapi" | "alpaca"
    vendorSymbol: varchar("vendor_symbol", { length: 100 }), // e.g. "RELIANCE", "INF209K01157", "001849"
    vendorInstrumentToken: varchar("vendor_instrument_token", { length: 100 }).notNull(), // e.g. "NSE_EQ|INE002A01018", "2885"
    feedRole: varchar("feed_role", { length: 50 }).notNull().default("PRIMARY_QUOTE"), // "PRIMARY_QUOTE" | "FALLBACK" | "EXECUTION" | "REGISTRY"
    isActive: boolean("is_active").default(true).notNull(),
    syncStatus: varchar("sync_status", { length: 50 }).default("synced").notNull(),
    lastVerifiedAt: timestamp("last_verified_at"),
    vendorMetadata: jsonb("vendor_metadata").default({}),
    source: varchar("source", { length: 50 }).default("system").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("idx_ivm_vendor_token_unique").on(table.vendor, table.vendorInstrumentToken),
    index("idx_ivm_isin_vendor").on(table.isin, table.vendor),
    index("idx_ivm_instrument_id").on(table.instrumentId),
    index("idx_ivm_vendor_role").on(table.vendor, table.feedRole),
  ]
);

export const insertInstrumentVendorMappingSchema = createInsertSchema(instrumentVendorMappings).extend({
  id: z.any().optional(),
  createdAt: z.any().optional(),
  updatedAt: z.any().optional(),
});

export type InstrumentVendorMapping = typeof instrumentVendorMappings.$inferSelect;
export type InsertInstrumentVendorMapping = z.infer<typeof insertInstrumentVendorMappingSchema>;

/**
 * Historical Market Prices (OHLCV & Daily NAV Time-Series)
 * Unified time-series store for backtesting, charting, and comparative performance analysis.
 * Stores equities, mutual funds, bonds, ETFs, and market benchmarks (e.g. ^NSEI, ^BSESN).
 */
export const historicalMarketPrices = pgTable(
  "historical_market_prices",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    instrumentId: varchar("instrument_id"),
    isin: varchar("isin", { length: 50 }).notNull(),
    symbol: varchar("symbol", { length: 50 }),
    assetClass: varchar("asset_class", { length: 50 }).notNull(), // "equity" | "mutual_fund" | "bond" | "etf" | "index" | "commodity"
    priceDate: date("price_date").notNull(),
    open: numeric("open", { precision: 18, scale: 4 }),
    high: numeric("high", { precision: 18, scale: 4 }),
    low: numeric("low", { precision: 18, scale: 4 }),
    close: numeric("close", { precision: 18, scale: 4 }).notNull(),
    adjClose: numeric("adj_close", { precision: 18, scale: 4 }),
    // Immutable raw unadjusted OHLCV prior to corporate action adjustments
    rawOpen: numeric("raw_open", { precision: 18, scale: 4 }),
    rawHigh: numeric("raw_high", { precision: 18, scale: 4 }),
    rawLow: numeric("raw_low", { precision: 18, scale: 4 }),
    rawClose: numeric("raw_close", { precision: 18, scale: 4 }),
    rawVolume: bigint("raw_volume", { mode: "number" }),
    cumulativeAdjFactor: numeric("cumulative_adj_factor", { precision: 14, scale: 8 }).default("1.0"),
    volume: bigint("volume", { mode: "number" }),
    change: numeric("change", { precision: 18, scale: 4 }),
    changePercent: numeric("change_percent", { precision: 10, scale: 4 }),
    isCorporateActionAdjusted: boolean("is_corporate_action_adjusted").default(true).notNull(),
    dataSource: varchar("data_source", { length: 50 }).notNull(), // "upstox" | "bhavcopy" | "iris" | "mfapi" | "yahoo"
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("idx_hmp_isin_date_unique").on(table.isin, table.priceDate),
    index("idx_hmp_price_date_close").on(table.priceDate, table.close),
    index("idx_hmp_symbol_date").on(table.symbol, table.priceDate),
    index("idx_hmp_asset_class_date").on(table.assetClass, table.priceDate),
  ]
);

export const insertHistoricalMarketPriceSchema = createInsertSchema(historicalMarketPrices).extend({
  id: z.any().optional(),
  createdAt: z.any().optional(),
});

export type HistoricalMarketPrice = typeof historicalMarketPrices.$inferSelect;
export type InsertHistoricalMarketPrice = z.infer<typeof insertHistoricalMarketPriceSchema>;

/**
 * Pre-Computed Financial & Risk Analytics Engine Outputs
 * Adheres strictly to GCR Financial Logic Integrity:
 * Every output includes engine_version, calculation_timestamp, and explainability layer.
 */
export const instrumentPerformanceMetrics = pgTable(
  "instrument_performance_metrics",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    isin: varchar("isin", { length: 50 }).notNull(),
    benchmarkIsin: varchar("benchmark_isin", { length: 50 }).default("^NSEI").notNull(),
    return1D: numeric("return_1d", { precision: 10, scale: 4 }),
    return1W: numeric("return_1w", { precision: 10, scale: 4 }),
    return1M: numeric("return_1m", { precision: 10, scale: 4 }),
    return3M: numeric("return_3m", { precision: 10, scale: 4 }),
    return6M: numeric("return_6m", { precision: 10, scale: 4 }),
    return1Y: numeric("return_1y", { precision: 10, scale: 4 }),
    return3Y: numeric("return_3y", { precision: 10, scale: 4 }),
    return5Y: numeric("return_5y", { precision: 10, scale: 4 }),
    cagr: numeric("cagr", { precision: 10, scale: 4 }),
    volatility: numeric("volatility", { precision: 10, scale: 4 }),
    sharpeRatio: numeric("sharpe_ratio", { precision: 10, scale: 4 }),
    sortinoRatio: numeric("sortino_ratio", { precision: 10, scale: 4 }),
    maxDrawdown: numeric("max_drawdown", { precision: 10, scale: 4 }),
    beta: numeric("beta", { precision: 10, scale: 4 }),
    alpha: numeric("alpha", { precision: 10, scale: 4 }),
    engineVersion: varchar("engine_version", { length: 50 }).notNull().default("GCR-1.0"),
    calculationTimestamp: timestamp("calculation_timestamp").defaultNow().notNull(),
    explainability: jsonb("explainability").default({}).notNull(), // { formula, inputs_used, intermediate_steps }
    source: varchar("source", { length: 50 }).default("system").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_ipm_isin_timestamp").on(table.isin, table.calculationTimestamp),
    index("idx_ipm_isin_benchmark").on(table.isin, table.benchmarkIsin),
  ]
);

export const insertInstrumentPerformanceMetricsSchema = createInsertSchema(instrumentPerformanceMetrics).extend({
  id: z.any().optional(),
  createdAt: z.any().optional(),
  calculationTimestamp: z.any().optional(),
});

export type InstrumentPerformanceMetrics = typeof instrumentPerformanceMetrics.$inferSelect;
export type InsertInstrumentPerformanceMetrics = z.infer<typeof insertInstrumentPerformanceMetricsSchema>;

/**
 * Unified Instrument Consensus Records
 * Single source of truth for cross-engine investment consensus.
 * Aggregates signals from Research Desk, Quant Picks, Thematic Screener, and FASP-AI.
 * Architecture: GCR v1.0 + FASP-AI v1.0 (Zero Redis cost — backed by Cloud SQL Postgres)
 */
export const instrumentConsensusRecords = pgTable(
  "instrument_consensus_records",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    symbol: varchar("symbol", { length: 50 }).notNull(),
    isin: varchar("isin", { length: 50 }),
    instrumentName: varchar("instrument_name", { length: 255 }),
    consensusStatus: varchar("consensus_status", { length: 50 }).notNull().default("approved"), // "approved" | "quarantined" | "under_review"
    primaryRating: varchar("primary_rating", { length: 50 }).notNull().default("HOLD"), // "STRONG BUY" | "BUY" | "HOLD" | "SELL" | "STRONG SELL"
    compositeScore: numeric("composite_score", { precision: 6, scale: 2 }),
    engineRatings: jsonb("engine_ratings").default({}).notNull(),
    quarantineReason: varchar("quarantine_reason", { length: 500 }),
    quarantinedUntil: timestamp("quarantined_until"),
    quarantinedByEngine: varchar("quarantined_by_engine", { length: 50 }),
    driftDetected: boolean("drift_detected").default(false).notNull(),
    driftSpread: numeric("drift_spread", { precision: 6, scale: 2 }),
    manualOverride: boolean("manual_override").default(false).notNull(),
    overrideByUserId: varchar("override_by_user_id", { length: 50 }),
    overrideReason: varchar("override_reason", { length: 500 }),
    overrideExpiresAt: timestamp("override_expires_at"),
    engineVersion: varchar("engine_version", { length: 50 }).notNull().default("UICS-v1.0"),
    calculationTimestamp: timestamp("calculation_timestamp").defaultNow().notNull(),
    source: varchar("source", { length: 50 }).default("system").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("idx_icr_symbol_unique").on(table.symbol),
    index("idx_icr_status").on(table.consensusStatus),
    index("idx_icr_isin").on(table.isin),
    index("idx_icr_rating").on(table.primaryRating),
  ]
);

export const insertInstrumentConsensusRecordSchema = createInsertSchema(instrumentConsensusRecords).extend({
  id: z.any().optional(),
  createdAt: z.any().optional(),
  updatedAt: z.any().optional(),
});

export type InstrumentConsensusRecord = typeof instrumentConsensusRecords.$inferSelect;
export type InsertInstrumentConsensusRecord = z.infer<typeof insertInstrumentConsensusRecordSchema>;

/**
 * Adverse Signal Quarantine Audit Logs
 * Immutable audit trail of every quarantine and override event.
 */
export const instrumentQuarantineLogs = pgTable(
  "instrument_quarantine_logs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    symbol: varchar("symbol", { length: 50 }).notNull(),
    isin: varchar("isin", { length: 50 }),
    event: varchar("event", { length: 50 }).notNull(), // "QUARANTINE_ENTERED" | "QUARANTINE_LIFTED" | "OVERRIDE_APPLIED" | "OVERRIDE_EXPIRED"
    triggerEngine: varchar("trigger_engine", { length: 50 }).notNull(),
    triggerRating: varchar("trigger_rating", { length: 50 }).notNull(),
    triggerScore: numeric("trigger_score", { precision: 6, scale: 2 }),
    reason: varchar("reason", { length: 500 }),
    metadata: jsonb("metadata").default({}).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_iql_symbol").on(table.symbol),
    index("idx_iql_created_at").on(table.createdAt),
    index("idx_iql_event").on(table.event),
  ]
);

export const insertInstrumentQuarantineLogSchema = createInsertSchema(instrumentQuarantineLogs).extend({
  id: z.any().optional(),
  createdAt: z.any().optional(),
});

export type InstrumentQuarantineLog = typeof instrumentQuarantineLogs.$inferSelect;
export type InsertInstrumentQuarantineLog = z.infer<typeof insertInstrumentQuarantineLogSchema>;

/**
 * Bi-Temporal Instrument Identifier History
 * Tracks historical ISIN, ticker symbol, exchange token, and scheme code validity intervals
 * keyed to an immutable surrogate `instrument_uid`.
 */
export const instrumentIdentifierHistory = pgTable(
  "instrument_identifier_history",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    instrumentUid: varchar("instrument_uid", { length: 64 }).notNull(),
    idType: varchar("id_type", { length: 30 }).notNull(), // ISIN | NSE_SYMBOL | BSE_CODE | AMFI_CODE | SCHEME_CODE | UPSTOX_KEY
    idValue: varchar("id_value", { length: 120 }).notNull(),
    exchange: varchar("exchange", { length: 20 }).default("NSE").notNull(),
    validFrom: date("valid_from").notNull(),
    validTo: date("valid_to"), // null = currently active identifier
    isPrimary: boolean("is_primary").default(true).notNull(),
    source: varchar("source", { length: 50 }).default("system").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_iih_uid_type").on(table.instrumentUid, table.idType, table.isPrimary),
    index("idx_iih_value").on(table.idValue, table.idType),
  ]
);

export type InstrumentIdentifierHistoryRecord = typeof instrumentIdentifierHistory.$inferSelect;
export type InsertInstrumentIdentifierHistory = typeof instrumentIdentifierHistory.$inferInsert;

/**
 * Transactional Outbox for Instrument Lifecycle & Corporate Action Cascade
 * Ensures IBOR holdings, tax lots, orders, proposals, watchlists, and screeners
 * stay synchronized transactionally/idempotently without tightly coupling services.
 */
export const instrumentLifecycleOutbox = pgTable(
  "instrument_lifecycle_outbox",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    eventType: varchar("event_type", { length: 40 }).notNull(), // RENAME | ISIN_CHANGE | SPLIT | BONUS | DIVIDEND | MERGER | DEMERGER | MATURITY | DELISTING | MF_MERGER | MF_STALE | LISTING
    instrumentUid: varchar("instrument_uid", { length: 64 }),
    isin: varchar("isin", { length: 20 }),
    symbol: varchar("symbol", { length: 50 }),
    payload: jsonb("payload").default({}).notNull(),
    status: varchar("status", { length: 20 }).default("pending").notNull(), // pending | processing | completed | failed | quarantined
    attempts: numeric("attempts", { precision: 4, scale: 0 }).default("0").notNull(),
    lastError: varchar("last_error", { length: 500 }),
    processedAt: timestamp("processed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_ilo_status_created").on(table.status, table.createdAt),
    index("idx_ilo_isin_type").on(table.isin, table.eventType),
  ]
);

export type InstrumentLifecycleOutboxEvent = typeof instrumentLifecycleOutbox.$inferSelect;
export type InsertInstrumentLifecycleOutboxEvent = typeof instrumentLifecycleOutbox.$inferInsert;

/**
 * Dual-Source Maker-Checker Governance Queue (P2)
 * Gates high-impact ISIN changes, mergers, demergers, delistings, and extreme corporate
 * action factors behind dual-source corroboration and independent Maker != Checker sign-off.
 */
export const lifecycleGovernanceQueue = pgTable(
  "lifecycle_governance_queue",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    eventType: varchar("event_type", { length: 40 }).notNull(), // ISIN_CHANGE | DELISTING | MERGER | DEMERGER | CORP_ACTION_OVERRIDE | RENAME
    isin: varchar("isin", { length: 20 }),
    symbol: varchar("symbol", { length: 50 }),
    instrumentName: varchar("instrument_name", { length: 255 }),
    primarySource: varchar("primary_source", { length: 60 }).notNull(),
    secondarySource: varchar("secondary_source", { length: 60 }),
    dualVerified: boolean("dual_verified").default(false).notNull(),
    payload: jsonb("payload").default({}).notNull(),
    status: varchar("status", { length: 30 }).default("pending_checker").notNull(), // pending_checker | approved | rejected
    makerId: varchar("maker_id", { length: 100 }).notNull(),
    checkerId: varchar("checker_id", { length: 100 }),
    decisionNotes: varchar("decision_notes", { length: 500 }),
    decidedAt: timestamp("decided_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_lgq_status_created").on(table.status, table.createdAt),
    index("idx_lgq_isin_type").on(table.isin, table.eventType),
  ]
);

export type LifecycleGovernanceItem = typeof lifecycleGovernanceQueue.$inferSelect;
export type InsertLifecycleGovernanceItem = typeof lifecycleGovernanceQueue.$inferInsert;

/**
 * Daily IBOR vs Depository/Broker Reconciliation Breaks (P2)
 * Compares internal `portfolio_holdings` against external depository/CAS/broker feeds
 * (`external_holdings`) to catch unrecorded bonus/split/demerger share credits early.
 */
export const iborReconciliationBreaks = pgTable(
  "ibor_reconciliation_breaks",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id", { length: 100 }),
    portfolioId: varchar("portfolio_id", { length: 100 }),
    isin: varchar("isin", { length: 20 }),
    symbol: varchar("symbol", { length: 50 }),
    breakType: varchar("break_type", { length: 50 }).notNull(), // quantity_mismatch | unrecorded_corp_action_credit | missing_internal_holding | isin_mismatch
    externalSource: varchar("external_source", { length: 50 }).notNull(), // CDSL | NSDL | CAS | UPSTOX | ALPACA
    internalQuantity: numeric("internal_quantity", { precision: 15, scale: 4 }).default("0").notNull(),
    externalQuantity: numeric("external_quantity", { precision: 15, scale: 4 }).default("0").notNull(),
    deltaQuantity: numeric("delta_quantity", { precision: 15, scale: 4 }).default("0").notNull(),
    suspectedRatio: numeric("suspected_ratio", { precision: 10, scale: 4 }),
    status: varchar("status", { length: 20 }).default("open").notNull(), // open | investigating | resolved | dismissed
    resolutionNotes: varchar("resolution_notes", { length: 500 }),
    detectedAt: timestamp("detected_at").defaultNow().notNull(),
    resolvedAt: timestamp("resolved_at"),
  },
  (table) => [
    index("idx_irb_status_detected").on(table.status, table.detectedAt),
    index("idx_irb_user_isin").on(table.userId, table.isin),
  ]
);

export type IborReconciliationBreak = typeof iborReconciliationBreaks.$inferSelect;
export type InsertIborReconciliationBreak = typeof iborReconciliationBreaks.$inferInsert;
