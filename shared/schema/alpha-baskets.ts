/**
 * @file shared/schema/alpha-baskets.ts
 * @description Drizzle ORM schemas for FintekPro AlphaBaskets (Monthly-Rebalanced Bharat Alpha Strategies)
 *              and 5-Pillar Financial Health & Multi-Model Fair Value persistence.
 *
 * Compliance (FintekPro GCR v1.0 + FASP-AI v1.0):
 *   - Every table stores created_at, updated_at, and source ('api' | 'system' | 'cron')
 *   - Write tables include idempotency_key for safe retries
 *   - Deterministic financial outputs store engine_version, calculation_timestamp, and explainability payloads
 */

import { sql } from "drizzle-orm";
import {
  boolean,
  decimal,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export interface AlphaConstituentSnapshot {
  symbol: string;
  isin?: string | null;
  companyName: string;
  sector: string;
  marketCapCategory: "Large Cap" | "Mid Cap" | "Small Cap";
  weightPct: number;
  entryPrice: number;
  currentPrice: number;
  returnSinceEntryPct: number;
  fairValue: number | null;
  fairValueUpsidePct: number | null;
  financialHealthScore: number; // 1.0 - 5.0
  mlCompositeScore: number;     // 0 - 100
  rationale: string;
  factorsConsidered: string[];
}

export interface StrategyEquityPoint {
  date: string;
  strategyNav: number;
  benchmarkNav: number;
  strategyCumulativePct: number;
  benchmarkCumulativePct: number;
}

export const alphaStrategyBaskets = pgTable(
  "alpha_strategy_baskets",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    slug: varchar("slug", { length: 80 }).notNull().unique(),
    name: varchar("name", { length: 160 }).notNull(),
    tagline: varchar("tagline", { length: 255 }).notNull(),
    description: text("description").notNull(),
    benchmarkSymbol: varchar("benchmark_symbol", { length: 50 }).notNull().default("NIFTY 50"),
    universeSegment: varchar("universe_segment", { length: 50 }).notNull().default("NSE_ALL"),
    riskProfile: varchar("risk_profile", { length: 40 }).notNull().default("moderate"),
    investmentHorizon: varchar("investment_horizon", { length: 60 }).notNull().default("3-5 years"),
    userSegment: varchar("user_segment", { length: 40 }).notNull().default("retail"),
    rebalanceFrequency: varchar("rebalance_frequency", { length: 30 }).notNull().default("monthly"),
    targetHoldingsCount: integer("target_holdings_count").notNull().default(15),
    weightingScheme: varchar("weighting_scheme", { length: 30 }).notNull().default("equal_weight"),
    inceptionDate: varchar("inception_date", { length: 20 }).notNull().default("2021-01-01"),
    twrr1Y: decimal("twrr_1y", { precision: 10, scale: 4 }),
    twrr3Y: decimal("twrr_3y", { precision: 10, scale: 4 }),
    twrrSinceInception: decimal("twrr_since_inception", { precision: 10, scale: 4 }),
    benchmarkTwrrSinceInception: decimal("benchmark_twrr_since_inception", { precision: 10, scale: 4 }),
    sharpeRatio: decimal("sharpe_ratio", { precision: 8, scale: 4 }),
    maxDrawdownPct: decimal("max_drawdown_pct", { precision: 8, scale: 4 }),
    winRatePct: decimal("win_rate_pct", { precision: 6, scale: 2 }),
    equityCurve: jsonb("equity_curve").$type<StrategyEquityPoint[]>().default([]),
    isActive: boolean("is_active").default(true).notNull(),
    engineVersion: varchar("engine_version", { length: 50 }).notNull().default("alpha-baskets@1.0.0"),
    calculationTimestamp: timestamp("calculation_timestamp").defaultNow().notNull(),
    source: varchar("source", { length: 20 }).notNull().default("system"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_alpha_strategy_baskets_slug").on(table.slug),
    index("idx_alpha_strategy_baskets_active").on(table.isActive),
  ],
);

export const alphaStrategyCohorts = pgTable(
  "alpha_strategy_cohorts",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    strategySlug: varchar("strategy_slug", { length: 80 }).notNull(),
    cohortMonth: varchar("cohort_month", { length: 7 }).notNull(), // YYYY-MM
    rebalanceDate: varchar("rebalance_date", { length: 10 }).notNull(), // YYYY-MM-DD
    constituents: jsonb("constituents").$type<AlphaConstituentSnapshot[]>().notNull().default([]),
    addedCount: integer("added_count").notNull().default(0),
    removedCount: integer("removed_count").notNull().default(0),
    retainedCount: integer("retained_count").notNull().default(0),
    cohortReturnPct: decimal("cohort_return_pct", { precision: 10, scale: 4 }),
    benchmarkReturnPct: decimal("benchmark_return_pct", { precision: 10, scale: 4 }),
    alphaPct: decimal("alpha_pct", { precision: 10, scale: 4 }),
    macroRegime: varchar("macro_regime", { length: 40 }).default("NORMAL"),
    confidenceScore: decimal("confidence_score", { precision: 5, scale: 2 }).notNull().default("78.00"),
    modelVersion: varchar("model_version", { length: 64 }).notNull().default("FASP-AI-v3.0"),
    engineVersion: varchar("engine_version", { length: 50 }).notNull().default("alpha-baskets@1.0.0"),
    calculationTimestamp: timestamp("calculation_timestamp").defaultNow().notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 128 }).notNull(),
    source: varchar("source", { length: 20 }).notNull().default("cron"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_alpha_cohort_slug_month").on(table.strategySlug, table.cohortMonth),
    uniqueIndex("uq_alpha_cohort_idempotency").on(table.idempotencyKey),
    index("idx_alpha_cohort_slug").on(table.strategySlug),
  ],
);

export const alphaStrategyRotations = pgTable(
  "alpha_strategy_rotations",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    strategySlug: varchar("strategy_slug", { length: 80 }).notNull(),
    cohortMonth: varchar("cohort_month", { length: 7 }).notNull(),
    symbol: varchar("symbol", { length: 40 }).notNull(),
    companyName: varchar("company_name", { length: 200 }).notNull(),
    action: varchar("action", { length: 20 }).notNull(), // 'ADDED' | 'REMOVED' | 'RETAINED'
    weightPct: decimal("weight_pct", { precision: 6, scale: 2 }).notNull().default("0.00"),
    entryDate: varchar("entry_date", { length: 10 }),
    entryPrice: decimal("entry_price", { precision: 15, scale: 2 }),
    exitDate: varchar("exit_date", { length: 10 }),
    exitPrice: decimal("exit_price", { precision: 15, scale: 2 }),
    realizedOrLiveReturnPct: decimal("realized_or_live_return_pct", { precision: 10, scale: 4 }),
    rationale: text("rationale").notNull(),
    factorsConsidered: jsonb("factors_considered").$type<string[]>().notNull().default([]),
    financialHealthScore: decimal("financial_health_score", { precision: 4, scale: 2 }),
    fairValueUpsidePct: decimal("fair_value_upside_pct", { precision: 8, scale: 2 }),
    confidenceScore: decimal("confidence_score", { precision: 5, scale: 2 }).notNull().default("75.00"),
    modelVersion: varchar("model_version", { length: 64 }).notNull().default("FASP-AI-v3.0"),
    idempotencyKey: varchar("idempotency_key", { length: 140 }).notNull(),
    source: varchar("source", { length: 20 }).notNull().default("cron"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_alpha_rotation_idempotency").on(table.idempotencyKey),
    index("idx_alpha_rotation_slug_month").on(table.strategySlug, table.cohortMonth),
    index("idx_alpha_rotation_symbol").on(table.symbol),
  ],
);

export const stockFinancialHealthScores = pgTable(
  "stock_financial_health_scores",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    symbol: varchar("symbol", { length: 40 }).notNull().unique(),
    sector: varchar("sector", { length: 100 }),
    overallScore1To5: decimal("overall_score_1_to_5", { precision: 4, scale: 2 }).notNull(),
    overallPercentile: decimal("overall_percentile", { precision: 5, scale: 2 }).notNull(),
    healthLabel: varchar("health_label", { length: 30 }).notNull(), // 'GREAT' | 'GOOD' | 'FAIR' | 'WEAK' | 'RISKY'
    relativeValueScore: decimal("relative_value_score", { precision: 5, scale: 2 }).notNull(),
    priceMomentumScore: decimal("price_momentum_score", { precision: 5, scale: 2 }).notNull(),
    cashFlowHealthScore: decimal("cash_flow_health_score", { precision: 5, scale: 2 }).notNull(),
    profitabilityHealthScore: decimal("profitability_health_score", { precision: 5, scale: 2 }).notNull(),
    growthHealthScore: decimal("growth_health_score", { precision: 5, scale: 2 }).notNull(),
    compositeFairValue: decimal("composite_fair_value", { precision: 15, scale: 2 }),
    currentPrice: decimal("current_price", { precision: 15, scale: 2 }),
    fairValueUpsidePct: decimal("fair_value_upside_pct", { precision: 8, scale: 2 }),
    valuationLabel: varchar("valuation_label", { length: 30 }), // 'UNDERVALUED' | 'FAIRLY_VALUED' | 'OVERVALUED' | 'INSUFFICIENT_DATA'
    modelsUsed: jsonb("models_used").$type<string[]>().notNull().default([]),
    explainability: jsonb("explainability").$type<Record<string, unknown>>().notNull().default({}),
    engineVersion: varchar("engine_version", { length: 50 }).notNull().default("fin-health-fv@1.0.0"),
    calculationTimestamp: timestamp("calculation_timestamp").defaultNow().notNull(),
    source: varchar("source", { length: 20 }).notNull().default("system"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_stock_fin_health_symbol").on(table.symbol),
    index("idx_stock_fin_health_score").on(table.overallScore1To5),
  ],
);

export const insertAlphaStrategyBasketSchema = createInsertSchema(alphaStrategyBaskets).extend({
  id: z.any(),
  createdAt: z.any(),
  updatedAt: z.any(),
}).omit({ id: true, createdAt: true, updatedAt: true });

export type AlphaStrategyBasket = typeof alphaStrategyBaskets.$inferSelect;
export type InsertAlphaStrategyBasket = z.infer<typeof insertAlphaStrategyBasketSchema>;
export type AlphaStrategyCohort = typeof alphaStrategyCohorts.$inferSelect;
export type AlphaStrategyRotation = typeof alphaStrategyRotations.$inferSelect;
export type StockFinancialHealthScore = typeof stockFinancialHealthScores.$inferSelect;
