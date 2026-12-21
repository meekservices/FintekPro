/**
 * @file shared/schema/prop-algo-paper.ts
 * @description Drizzle ORM schemas for the FintekPro Proprietary Algo Paper Trading Test Centre.
 *              Isolated PRO paper accounts (₹10,00,000 initial virtual capital), live-MTM positions,
 *              and immutable shadow trade blotter with realistic Indian statutory friction & RMS logs.
 *
 * Compliance (FintekPro GCR v1.0 + FASP-AI v1.0 + FINTEK-POL-PRO-ALGO-2026-01):
 *   - Complete Chinese Wall separation from client accounts & client order flow
 *   - Every table stores created_at, updated_at, and source ('api' | 'system' | 'cron')
 *   - Write trades require idempotency_key for safe retries
 *   - Deterministic outputs store engine_version, calculation_timestamp, and explainability payloads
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

export interface GraduationGateCheck {
	id: string;
	label: string;
	required: string;
	actual: string;
	passed: boolean;
}

export interface RmsAuditDetails {
	singleLegCapPassed: boolean;
	dailyLossCapPassed: boolean;
	stpmAntiWashPassed: boolean;
	chineseWallPassed: boolean;
	priceBandPassed: boolean;
	notes?: string[];
	/** Live-OMS & Sandbox broker order lifecycle tracking (v2.1.0+) */
	brokerOrderId?: string;
	brokerTag?: string;
	instrumentKey?: string;
	omsStatus?:
		| "FILLED"
		| "PARTIALLY_FILLED"
		| "PENDING_FILL"
		| "CANCELLED"
		| "REJECTED"
		| "ROLLED_BACK";
	requestedQty?: number;
	filledQty?: number;
	gttStopOrderId?: string;
	liveMarginAvailableInr?: number;
	liveMarginRequiredInr?: number;
}

export const propPaperAccounts = pgTable(
	"prop_paper_accounts",
	{
		id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
		engineId: varchar("engine_id", { length: 80 }).notNull().unique(),
		engineName: varchar("engine_name", { length: 160 }).notNull(),
		strategyTrack: varchar("strategy_track", { length: 120 }).notNull(),
		marketFeed: varchar("market_feed", { length: 80 }).notNull().default("Upstox Live NSE/BSE"),
		executionMode: varchar("execution_mode", { length: 32 }).notNull().default("PAPER_TRADING"),
		status: varchar("status", { length: 32 }).notNull().default("active"),
		initialCapital: decimal("initial_capital", { precision: 16, scale: 2 }).notNull(),
		cashBalance: decimal("cash_balance", { precision: 16, scale: 2 }).notNull(),
		marketValue: decimal("market_value", { precision: 16, scale: 2 }).notNull().default("0"),
		totalEquity: decimal("total_equity", { precision: 16, scale: 2 }).notNull(),
		realizedPnl: decimal("realized_pnl", { precision: 16, scale: 2 }).notNull().default("0"),
		unrealizedPnl: decimal("unrealized_pnl", { precision: 16, scale: 2 }).notNull().default("0"),
		totalChargesPaid: decimal("total_charges_paid", { precision: 16, scale: 2 }).notNull().default("0"),
		peakEquity: decimal("peak_equity", { precision: 16, scale: 2 }).notNull(),
		maxDrawdownPct: decimal("max_drawdown_pct", { precision: 8, scale: 4 }).notNull().default("0"),
		dailyStartEquity: decimal("daily_start_equity", { precision: 16, scale: 2 }).notNull(),
		dailyMtmPct: decimal("daily_mtm_pct", { precision: 8, scale: 4 }).notNull().default("0"),
		tradingSessions: integer("trading_sessions").notNull().default(0),
		closedTradesCount: integer("closed_trades_count").notNull().default(0),
		winningTradesCount: integer("winning_trades_count").notNull().default(0),
		grossProfit: decimal("gross_profit", { precision: 16, scale: 2 }).notNull().default("0"),
		grossLoss: decimal("gross_loss", { precision: 16, scale: 2 }).notNull().default("0"),
		rmsViolationsCount: integer("rms_violations_count").notNull().default(0),
		stpmBlocksCount: integer("stpm_blocks_count").notNull().default(0),
		avgSlippageBps: decimal("avg_slippage_bps", { precision: 8, scale: 2 }).notNull().default("0"),
		graduationStatus: varchar("graduation_status", { length: 32 }).notNull().default("incubating"),
		graduationChecklist: jsonb("graduation_checklist").$type<GraduationGateCheck[]>().default([]),
		liveUnlockedBy: varchar("live_unlocked_by", { length: 120 }),
		liveUnlockedAt: timestamp("live_unlocked_at", { withTimezone: true }),
		engineVersion: varchar("engine_version", { length: 48 }).notNull().default("prop-paper-v1.0.0"),
		calculationTimestamp: timestamp("calculation_timestamp", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 24 }).notNull().default("system"),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("idx_prop_paper_accounts_engine_id").on(table.engineId),
	],
);

export const propPaperPositions = pgTable(
	"prop_paper_positions",
	{
		id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
		engineId: varchar("engine_id", { length: 80 }).notNull(),
		symbol: varchar("symbol", { length: 40 }).notNull(),
		isin: varchar("isin", { length: 24 }),
		segment: varchar("segment", { length: 24 }).notNull().default("NSE_EQ"),
		side: varchar("side", { length: 16 }).notNull().default("LONG"),
		quantity: integer("quantity").notNull(),
		avgEntryPrice: decimal("avg_entry_price", { precision: 16, scale: 4 }).notNull(),
		lastLtp: decimal("last_ltp", { precision: 16, scale: 4 }).notNull(),
		marketValue: decimal("market_value", { precision: 16, scale: 2 }).notNull(),
		unrealizedPnl: decimal("unrealized_pnl", { precision: 16, scale: 2 }).notNull().default("0"),
		unrealizedPnlPct: decimal("unrealized_pnl_pct", { precision: 8, scale: 4 }).notNull().default("0"),
		stopLoss: decimal("stop_loss", { precision: 16, scale: 4 }),
		targetPrice: decimal("target_price", { precision: 16, scale: 4 }),
		openedAt: timestamp("opened_at", { withTimezone: true }).defaultNow().notNull(),
		lastMarkedAt: timestamp("last_marked_at", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 24 }).notNull().default("system"),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		index("idx_prop_paper_positions_engine").on(table.engineId),
		uniqueIndex("idx_prop_paper_positions_engine_symbol").on(table.engineId, table.symbol),
	],
);

export const propPaperTrades = pgTable(
	"prop_paper_trades",
	{
		id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
		idempotencyKey: varchar("idempotency_key", { length: 120 }).notNull().unique(),
		engineId: varchar("engine_id", { length: 80 }).notNull(),
		symbol: varchar("symbol", { length: 40 }).notNull(),
		segment: varchar("segment", { length: 24 }).notNull().default("NSE_EQ"),
		action: varchar("action", { length: 16 }).notNull(), // BUY | SELL
		quantity: integer("quantity").notNull(),
		signalPrice: decimal("signal_price", { precision: 16, scale: 4 }).notNull(),
		simulatedFillPrice: decimal("simulated_fill_price", { precision: 16, scale: 4 }).notNull(),
		slippageBps: decimal("slippage_bps", { precision: 8, scale: 2 }).notNull(),
		grossValue: decimal("gross_value", { precision: 16, scale: 2 }).notNull(),
		stt: decimal("stt", { precision: 12, scale: 2 }).notNull().default("0"),
		brokerage: decimal("brokerage", { precision: 12, scale: 2 }).notNull().default("0"),
		exchangeFees: decimal("exchange_fees", { precision: 12, scale: 2 }).notNull().default("0"),
		sebiFee: decimal("sebi_fee", { precision: 12, scale: 2 }).notNull().default("0"),
		stampDuty: decimal("stamp_duty", { precision: 12, scale: 2 }).notNull().default("0"),
		gst: decimal("gst", { precision: 12, scale: 2 }).notNull().default("0"),
		totalCharges: decimal("total_charges", { precision: 12, scale: 2 }).notNull().default("0"),
		netPnl: decimal("net_pnl", { precision: 16, scale: 2 }),
		signalRationale: text("signal_rationale").notNull(),
		factorsConsidered: jsonb("factors_considered").$type<string[]>().default([]),
		rmsChecksPassed: boolean("rms_checks_passed").notNull().default(true),
		rmsAuditDetails: jsonb("rms_audit_details").$type<RmsAuditDetails>(),
		engineVersion: varchar("engine_version", { length: 48 }).notNull().default("prop-paper-v1.0.0"),
		calculationTimestamp: timestamp("calculation_timestamp", { withTimezone: true }).defaultNow().notNull(),
		source: varchar("source", { length: 24 }).notNull().default("system"),
		executedAt: timestamp("executed_at", { withTimezone: true }).defaultNow().notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		index("idx_prop_paper_trades_engine_exec").on(table.engineId, table.executedAt),
	],
);

export const propPaperDailySnapshots = pgTable(
	"prop_paper_daily_snapshots",
	{
		id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
		engineId: varchar("engine_id", { length: 80 }).notNull(),
		snapshotDate: varchar("snapshot_date", { length: 10 }).notNull(), // YYYY-MM-DD
		totalEquity: decimal("total_equity", { precision: 16, scale: 2 }).notNull(),
		netPnl: decimal("net_pnl", { precision: 16, scale: 2 }).notNull(),
		roiPct: decimal("roi_pct", { precision: 8, scale: 4 }).notNull(),
		chargesPaid: decimal("charges_paid", { precision: 16, scale: 2 }).notNull().default("0"),
		drawdownPct: decimal("drawdown_pct", { precision: 8, scale: 4 }).notNull().default("0"),
		source: varchar("source", { length: 24 }).notNull().default("system"),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("idx_prop_paper_snapshots_engine_date").on(
			table.engineId,
			table.snapshotDate,
		),
	],
);

export type PropPaperAccount = typeof propPaperAccounts.$inferSelect;
export type PropPaperPosition = typeof propPaperPositions.$inferSelect;
export type PropPaperTrade = typeof propPaperTrades.$inferSelect;
export type PropPaperDailySnapshot = typeof propPaperDailySnapshots.$inferSelect;
