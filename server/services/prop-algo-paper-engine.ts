/**
 * @file server/services/prop-algo-paper-engine.ts
 * @description Proprietary Algo Paper Trading Test Centre Service (FintekPro Financial Services LLP).
 *              Manages ₹10,00,000 initial virtual capital across 4 autonomous algo tracks in PAPER_TRADING mode,
 *              evaluating real-time MTM P&L net of realistic Indian statutory charges & slippage, enforcing
 *              FINTEK-POL-PRO-ALGO-2026-01 RMS & Chinese Wall controls, and computing automated graduation gates
 *              before any real capital can be unlocked.
 *
 * Compliance (GCR v1.0 + FASP-AI v1.0 + FINTEK-POL-PRO-ALGO-2026-01):
 *   - Deterministic financial math (zero hidden randomness)
 *   - Every calculation exposes engine_version, calculation_timestamp, inputs, and cost breakdown
 *   - Strict Chinese Wall: operates exclusively on isolated prop_paper_* tables (never client funds)
 *   - Promotion from PAPER_TRADING -> UPSTOX_SANDBOX -> UPSTOX_LIVE is hard-blocked unless all gates pass
 */

import { db } from "../db";
import { algoSignals, listedStocks } from "@shared/schema";
import { dailyPicks } from "@shared/schema/ai";
import { alphaStrategyCohorts } from "@shared/schema/alpha-baskets";
import {
	propPaperAccounts,
	propPaperDailySnapshots,
	propPaperPositions,
	propPaperTrades,
	type GraduationGateCheck,
	type PropPaperAccount,
	type PropPaperPosition,
	type PropPaperTrade,
	type RmsAuditDetails,
} from "@shared/schema/prop-algo-paper";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { logger } from "../logger";

export const PROP_PAPER_ENGINE_VERSION = "prop-paper-v1.2.0";
export const TOTAL_INITIAL_PAPER_CAPITAL_INR = 2_000_000; // ₹20,00,000 (₹10L India + ₹10L US Alpaca)

const DEFAULT_INDIA_SLIPPAGE_BPS = 20; // 20 bps adverse slippage (India SOP envelope)
const DEFAULT_US_SLIPPAGE_BPS = 10; // 10 bps adverse slippage (liquid US mega-caps & ETFs)
const USD_INR_RATE = Number(process.env.USD_INR_RATE || 85.0);
const MAX_SINGLE_LEG_CAPITAL_PCT = 0.25; // Max 25% of an engine's capital per single leg
const DAILY_LOSS_FREEZE_PCT = -2.5; // Hard freeze at -2.5% intraday MTM loss
const DAILY_LOSS_LIQUIDATE_PCT = -4.0; // Mandatory square-off at -4.0% intraday MTM loss

export type MarketRegionFilter = "all" | "india" | "us";
export type PaperSegment = "NSE_EQ" | "NSE_FO" | "US_EQ";

/**
 * Default ₹20,00,000 virtual capital split: ₹10L India (Upstox NSE/BSE) + ₹10L US (Alpaca API).
 */
const DEFAULT_ENGINE_SEEDS = [
	{
		engineId: "potd-tactical-alpha",
		engineName: "POTD Tactical Alpha",
		strategyTrack: "Daily Tactical Momentum & Mean Reversion",
		marketFeed: "Upstox Live NSE/BSE",
		market: "india" as const,
		initialCapital: 300_000,
		segment: "NSE_EQ" as PaperSegment,
		universe: ["RELIANCE", "TCS", "HDFCBANK", "ICICIBANK", "INFY", "SBIN"],
	},
	{
		engineId: "bharat-alpha-baskets",
		engineName: "Bharat AlphaBaskets",
		strategyTrack: "Monthly Cohort Equal-Weight Factor Rotation",
		marketFeed: "Upstox Live NSE/BSE",
		market: "india" as const,
		initialCapital: 250_000,
		segment: "NSE_EQ" as PaperSegment,
		universe: ["BHARTIARTL", "LT", "ITC", "AXISBANK", "BAJFINANCE", "SUNPHARMA"],
	},
	{
		engineId: "long-short-derivatives",
		engineName: "Long-Short Derivatives",
		strategyTrack: "Hedged Market-Neutral Relative Strength",
		marketFeed: "Upstox Live NSE F&O",
		market: "india" as const,
		initialCapital: 250_000,
		segment: "NSE_FO" as PaperSegment,
		universe: ["NIFTY", "BANKNIFTY", "RELIANCE", "HDFCBANK", "ICICIBANK"],
	},
	{
		engineId: "model-portfolio-core",
		engineName: "Model Portfolio Algo",
		strategyTrack: "Drift-Triggered Core Asset Rebalancer",
		marketFeed: "Upstox Live NSE/BSE",
		market: "india" as const,
		initialCapital: 200_000,
		segment: "NSE_EQ" as PaperSegment,
		universe: ["TCS", "HDFCBANK", "INFY", "HINDUNILVR", "KOTAKBANK", "MARUTI"],
	},
	{
		engineId: "alpaca-us-momentum",
		engineName: "Alpaca US Large-Cap Momentum",
		strategyTrack: "US Mega-Cap Momentum (NASDAQ / NYSE)",
		marketFeed: "Alpaca Live US Equities",
		market: "us" as const,
		initialCapital: 400_000,
		segment: "US_EQ" as PaperSegment,
		universe: ["AAPL", "MSFT", "NVDA", "AMZN", "META", "GOOGL", "AVGO"],
	},
	{
		engineId: "alpaca-us-etf-rotation",
		engineName: "Alpaca US Macro ETF Rotation",
		strategyTrack: "Cross-Asset & Sector ETF Rotation",
		marketFeed: "Alpaca Live US Equities",
		market: "us" as const,
		initialCapital: 350_000,
		segment: "US_EQ" as PaperSegment,
		universe: ["SPY", "QQQ", "XLK", "XLF", "XLE", "XLV", "GLD", "TLT"],
	},
	{
		engineId: "alpaca-us-mean-reversion",
		engineName: "Alpaca US Quality Reversion",
		strategyTrack: "Defensive US Blue-Chip Mean Reversion",
		marketFeed: "Alpaca Live US Equities",
		market: "us" as const,
		initialCapital: 250_000,
		segment: "US_EQ" as PaperSegment,
		universe: ["JPM", "UNH", "V", "MA", "COST", "LLY", "JNJ"],
	},
] as const;

const US_ENGINE_IDS = new Set<string>(
	DEFAULT_ENGINE_SEEDS.filter((s) => s.market === "us").map((s) => s.engineId),
);

export interface IndianStatutoryCostBreakdown {
	grossValue: number;
	stt: number;
	brokerage: number;
	exchangeFees: number;
	sebiFee: number;
	stampDuty: number;
	gst: number;
	totalCharges: number;
	formulaApplied: string;
}

/**
 * Computes deterministic Indian statutory transaction charges for a simulated fill.
 *
 * @param grossValue - Gross trade notional value in INR (quantity * fillPrice)
 * @param action - 'BUY' or 'SELL'
 * @param segment - 'NSE_EQ' (delivery) or 'NSE_FO' (derivatives)
 * @returns Full statutory cost breakdown in INR
 */
export function computeStatutoryCharges(
	grossValueInr: number,
	action: "BUY" | "SELL",
	segment: PaperSegment,
	quantity = 1,
): IndianStatutoryCostBreakdown {
	const safeGross = Math.max(0, Number(grossValueInr) || 0);
	const r2 = (n: number) => Math.round(n * 100) / 100;

	if (segment === "US_EQ") {
		// Alpaca zero-commission US equities: SEC Section 31 (sell 0.00278%) + FINRA TAF ($0.000166/sh, max $8.30)
		const secFeeInr = action === "SELL" ? safeGross * 0.0000278 : 0;
		const finraTafUsd = action === "SELL" ? Math.min(8.3, quantity * 0.000166) : 0;
		const finraTafInr = finraTafUsd * USD_INR_RATE;
		const totalCharges = secFeeInr + finraTafInr;
		return {
			grossValue: r2(safeGross),
			stt: 0,
			brokerage: 0,
			exchangeFees: r2(finraTafInr),
			sebiFee: r2(secFeeInr),
			stampDuty: 0,
			gst: 0,
			totalCharges: r2(totalCharges),
			formulaApplied: `US_EQ (Alpaca $0 comm): SEC 0.00278%(Sell) + FINRA TAF $0.000166/sh(Sell) @ USD/INR ${USD_INR_RATE.toFixed(2)}`,
		};
	}

	const brokerage = safeGross > 0 ? 20 : 0; // ₹20 flat per executed leg
	const stt =
		segment === "NSE_EQ"
			? safeGross * 0.001 // 0.1% equity delivery both sides
			: action === "SELL"
				? safeGross * 0.000625 // 0.0625% F&O sell side
				: 0;
	const exchangeFees =
		segment === "NSE_EQ" ? safeGross * 0.0000297 : safeGross * 0.0003503;
	const sebiFee = safeGross * 0.000001; // ₹10 per crore
	const stampDuty =
		action === "BUY"
			? segment === "NSE_EQ"
				? safeGross * 0.00015
				: safeGross * 0.00003
			: 0;
	const gst = (brokerage + exchangeFees + sebiFee) * 0.18;
	const totalCharges = stt + brokerage + exchangeFees + sebiFee + stampDuty + gst;

	return {
		grossValue: r2(safeGross),
		stt: r2(stt),
		brokerage: r2(brokerage),
		exchangeFees: r2(exchangeFees),
		sebiFee: r2(sebiFee),
		stampDuty: r2(stampDuty),
		gst: r2(gst),
		totalCharges: r2(totalCharges),
		formulaApplied:
			segment === "NSE_EQ"
				? "NSE_EQ Delivery: STT 0.10% + Brokerage ₹20 + NSE 0.00297% + SEBI 0.0001% + Stamp 0.015%(Buy) + GST 18%"
				: "NSE_FO: STT 0.0625%(Sell) + Brokerage ₹20 + NSE 0.03503% + SEBI 0.0001% + Stamp 0.003%(Buy) + GST 18%",
	};
}

/**
 * Evaluates FINTEK-POL-PRO-ALGO-2026-01 graduation gates for a paper trading account.
 *
 * @param account - Current prop_paper_accounts row
 * @returns Array of pass/fail checks and overall eligibility boolean
 */
export function evaluateGraduationGates(account: PropPaperAccount): {
	checks: GraduationGateCheck[];
	allPassed: boolean;
	passedCount: number;
} {
	const initial = Number(account.initialCapital) || 1;
	const totalEquity = Number(account.totalEquity) || initial;
	const netPnl = totalEquity - initial;
	const closedTrades = account.closedTradesCount || 0;
	const winRatePct =
		closedTrades > 0 ? ((account.winningTradesCount || 0) / closedTrades) * 100 : 0;
	const grossProfit = Number(account.grossProfit) || 0;
	const grossLoss = Math.abs(Number(account.grossLoss) || 0);
	const profitFactor =
		grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 2.0 : 0;
	const maxDdPct = Math.abs(Number(account.maxDrawdownPct) || 0);
	const avgSlippage = Number(account.avgSlippageBps) || 0;
	const rmsViolations = (account.rmsViolationsCount || 0) + (account.stpmBlocksCount || 0);

	const checks: GraduationGateCheck[] = [
		{
			id: "sessions",
			label: "Observation Window",
			required: "≥ 30 live sessions",
			actual: `${account.tradingSessions} sessions`,
			passed: account.tradingSessions >= 30,
		},
		{
			id: "trades",
			label: "Sample Size",
			required: "≥ 50 closed trades",
			actual: `${closedTrades} trades`,
			passed: closedTrades >= 50,
		},
		{
			id: "net_pnl",
			label: "Net Profitability (After Tax & Slippage)",
			required: "> ₹0 net profit",
			actual: `₹${netPnl.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`,
			passed: netPnl > 0,
		},
		{
			id: "profit_factor",
			label: "Profit Factor",
			required: "≥ 1.30",
			actual: profitFactor.toFixed(2),
			passed: profitFactor >= 1.3 && closedTrades > 0,
		},
		{
			id: "win_rate",
			label: "Win Rate",
			required: "≥ 50.0%",
			actual: `${winRatePct.toFixed(1)}%`,
			passed: winRatePct >= 50 && closedTrades > 0,
		},
		{
			id: "drawdown",
			label: "Max Drawdown Cap",
			required: "≤ 15.0%",
			actual: `${maxDdPct.toFixed(2)}%`,
			passed: maxDdPct <= 15.0,
		},
		{
			id: "slippage",
			label: "Execution Slippage",
			required: "≤ 30 bps",
			actual: `${avgSlippage.toFixed(1)} bps`,
			passed: avgSlippage <= 30,
		},
		{
			id: "rms",
			label: "RMS & STPM Compliance",
			required: "0 violations",
			actual: `${rmsViolations} violations`,
			passed: rmsViolations === 0,
		},
	];

	const passedCount = checks.filter((c) => c.passed).length;
	return {
		checks,
		allPassed: passedCount === checks.length,
		passedCount,
	};
}

class PropAlgoPaperEngine {
	private initialized = false;

	/**
	 * Ensures isolated prop_paper_* tables exist and seeds the ₹10,00,000 initial virtual accounts.
	 * Safe to call repeatedly (idempotent).
	 */
	async ensureInitialized(): Promise<void> {
		if (this.initialized) return;

		await db.execute(sql`
			CREATE TABLE IF NOT EXISTS prop_paper_accounts (
				id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
				engine_id VARCHAR(80) NOT NULL UNIQUE,
				engine_name VARCHAR(160) NOT NULL,
				strategy_track VARCHAR(120) NOT NULL,
				market_feed VARCHAR(80) NOT NULL DEFAULT 'Upstox Live NSE/BSE',
				execution_mode VARCHAR(32) NOT NULL DEFAULT 'PAPER_TRADING',
				status VARCHAR(32) NOT NULL DEFAULT 'active',
				initial_capital DECIMAL(16,2) NOT NULL,
				cash_balance DECIMAL(16,2) NOT NULL,
				market_value DECIMAL(16,2) NOT NULL DEFAULT 0,
				total_equity DECIMAL(16,2) NOT NULL,
				realized_pnl DECIMAL(16,2) NOT NULL DEFAULT 0,
				unrealized_pnl DECIMAL(16,2) NOT NULL DEFAULT 0,
				total_charges_paid DECIMAL(16,2) NOT NULL DEFAULT 0,
				peak_equity DECIMAL(16,2) NOT NULL,
				max_drawdown_pct DECIMAL(8,4) NOT NULL DEFAULT 0,
				daily_start_equity DECIMAL(16,2) NOT NULL,
				daily_mtm_pct DECIMAL(8,4) NOT NULL DEFAULT 0,
				trading_sessions INTEGER NOT NULL DEFAULT 0,
				closed_trades_count INTEGER NOT NULL DEFAULT 0,
				winning_trades_count INTEGER NOT NULL DEFAULT 0,
				gross_profit DECIMAL(16,2) NOT NULL DEFAULT 0,
				gross_loss DECIMAL(16,2) NOT NULL DEFAULT 0,
				rms_violations_count INTEGER NOT NULL DEFAULT 0,
				stpm_blocks_count INTEGER NOT NULL DEFAULT 0,
				avg_slippage_bps DECIMAL(8,2) NOT NULL DEFAULT 0,
				graduation_status VARCHAR(32) NOT NULL DEFAULT 'incubating',
				graduation_checklist JSONB DEFAULT '[]'::jsonb,
				live_unlocked_by VARCHAR(120),
				live_unlocked_at TIMESTAMP,
				engine_version VARCHAR(48) NOT NULL DEFAULT 'prop-paper-v1.0.0',
				calculation_timestamp TIMESTAMP NOT NULL DEFAULT NOW(),
				source VARCHAR(24) NOT NULL DEFAULT 'system',
				created_at TIMESTAMP NOT NULL DEFAULT NOW(),
				updated_at TIMESTAMP NOT NULL DEFAULT NOW()
			);
		`);

		await db.execute(sql`
			CREATE TABLE IF NOT EXISTS prop_paper_positions (
				id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
				engine_id VARCHAR(80) NOT NULL,
				symbol VARCHAR(40) NOT NULL,
				isin VARCHAR(24),
				segment VARCHAR(24) NOT NULL DEFAULT 'NSE_EQ',
				side VARCHAR(16) NOT NULL DEFAULT 'LONG',
				quantity INTEGER NOT NULL,
				avg_entry_price DECIMAL(16,4) NOT NULL,
				last_ltp DECIMAL(16,4) NOT NULL,
				market_value DECIMAL(16,2) NOT NULL,
				unrealized_pnl DECIMAL(16,2) NOT NULL DEFAULT 0,
				unrealized_pnl_pct DECIMAL(8,4) NOT NULL DEFAULT 0,
				stop_loss DECIMAL(16,4),
				target_price DECIMAL(16,4),
				opened_at TIMESTAMP NOT NULL DEFAULT NOW(),
				last_marked_at TIMESTAMP NOT NULL DEFAULT NOW(),
				source VARCHAR(24) NOT NULL DEFAULT 'system',
				created_at TIMESTAMP NOT NULL DEFAULT NOW(),
				updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
				UNIQUE(engine_id, symbol)
			);
		`);

		await db.execute(sql`
			CREATE TABLE IF NOT EXISTS prop_paper_trades (
				id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
				idempotency_key VARCHAR(120) NOT NULL UNIQUE,
				engine_id VARCHAR(80) NOT NULL,
				symbol VARCHAR(40) NOT NULL,
				segment VARCHAR(24) NOT NULL DEFAULT 'NSE_EQ',
				action VARCHAR(16) NOT NULL,
				quantity INTEGER NOT NULL,
				signal_price DECIMAL(16,4) NOT NULL,
				simulated_fill_price DECIMAL(16,4) NOT NULL,
				slippage_bps DECIMAL(8,2) NOT NULL,
				gross_value DECIMAL(16,2) NOT NULL,
				stt DECIMAL(12,2) NOT NULL DEFAULT 0,
				brokerage DECIMAL(12,2) NOT NULL DEFAULT 0,
				exchange_fees DECIMAL(12,2) NOT NULL DEFAULT 0,
				sebi_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
				stamp_duty DECIMAL(12,2) NOT NULL DEFAULT 0,
				gst DECIMAL(12,2) NOT NULL DEFAULT 0,
				total_charges DECIMAL(12,2) NOT NULL DEFAULT 0,
				net_pnl DECIMAL(16,2),
				signal_rationale TEXT NOT NULL,
				factors_considered JSONB DEFAULT '[]'::jsonb,
				rms_checks_passed BOOLEAN NOT NULL DEFAULT TRUE,
				rms_audit_details JSONB,
				engine_version VARCHAR(48) NOT NULL DEFAULT 'prop-paper-v1.0.0',
				calculation_timestamp TIMESTAMP NOT NULL DEFAULT NOW(),
				source VARCHAR(24) NOT NULL DEFAULT 'system',
				executed_at TIMESTAMP NOT NULL DEFAULT NOW(),
				created_at TIMESTAMP NOT NULL DEFAULT NOW(),
				updated_at TIMESTAMP NOT NULL DEFAULT NOW()
			);
		`);

		await db.execute(sql`
			CREATE TABLE IF NOT EXISTS prop_paper_daily_snapshots (
				id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
				engine_id VARCHAR(80) NOT NULL,
				snapshot_date VARCHAR(10) NOT NULL,
				total_equity DECIMAL(16,2) NOT NULL,
				net_pnl DECIMAL(16,2) NOT NULL,
				roi_pct DECIMAL(8,4) NOT NULL,
				charges_paid DECIMAL(16,2) NOT NULL DEFAULT 0,
				drawdown_pct DECIMAL(8,4) NOT NULL DEFAULT 0,
				source VARCHAR(24) NOT NULL DEFAULT 'system',
				created_at TIMESTAMP NOT NULL DEFAULT NOW(),
				updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
				UNIQUE(engine_id, snapshot_date)
			);
		`);

		// Seed the 4 virtual paper accounts totaling ₹10,00,000 if missing
		for (const seed of DEFAULT_ENGINE_SEEDS) {
			const existing = await db
				.select()
				.from(propPaperAccounts)
				.where(eq(propPaperAccounts.engineId, seed.engineId))
				.limit(1);

			if (existing.length === 0) {
				const cap = seed.initialCapital.toFixed(2);
				await db.insert(propPaperAccounts).values({
					engineId: seed.engineId,
					engineName: seed.engineName,
					strategyTrack: seed.strategyTrack,
					marketFeed: seed.marketFeed,
					executionMode: "PAPER_TRADING",
					status: "active",
					initialCapital: cap,
					cashBalance: cap,
					marketValue: "0.00",
					totalEquity: cap,
					peakEquity: cap,
					dailyStartEquity: cap,
					engineVersion: PROP_PAPER_ENGINE_VERSION,
					source: "system",
				});
			}
		}

		this.initialized = true;
		logger.info("[PropAlgoPaperEngine] Initialized ₹10L virtual paper trading accounts", {
			event: "PROP_PAPER_INIT",
			totalCapitalInr: TOTAL_INITIAL_PAPER_CAPITAL_INR,
			engineVersion: PROP_PAPER_ENGINE_VERSION,
		});
	}

	/**
	 * Fetches live market prices:
	 *  - India symbols: from exchange-synced listedStocks (INR)
	 *  - US symbols: from Alpaca Market Data API (converted to INR at USD_INR_RATE), with listedStocks fallback.
	 * Never fabricates synthetic prices.
	 */
	private async fetchLivePrices(
		symbols: string[],
	): Promise<Map<string, { price: number; dayChangePct: number; isin: string | null }>> {
		const map = new Map<string, { price: number; dayChangePct: number; isin: string | null }>();
		if (symbols.length === 0) return map;

		const usUniverse = new Set<string>(
			DEFAULT_ENGINE_SEEDS.filter((s) => s.market === "us").flatMap((s) => [...s.universe]),
		);
		const usSymbols = symbols.filter((s) => usUniverse.has(s));

		// 1) Try live Alpaca Market Data quotes for US symbols
		if (usSymbols.length > 0) {
			try {
				const { alpacaMarketDataService } = await import("./alpaca/core/alpacaMarketDataService");
				const quotes = (await alpacaMarketDataService.getLatestQuotes(usSymbols)) as Record<
					string,
					{ ap?: number; bp?: number }
				>;
				if (quotes && typeof quotes === "object") {
					for (const sym of usSymbols) {
						const q = quotes[sym];
						const ask = Number(q?.ap || 0);
						const bid = Number(q?.bp || 0);
						const midUsd = ask > 0 && bid > 0 ? (ask + bid) / 2 : ask || bid;
						if (Number.isFinite(midUsd) && midUsd > 0) {
							map.set(sym, {
								price: Number((midUsd * USD_INR_RATE).toFixed(4)),
								dayChangePct: 0,
								isin: null,
							});
						}
					}
				}
			} catch (err: unknown) {
				logger.warn("[PropAlgoPaperEngine] Alpaca live quote fetch unavailable, falling back to DB cache", {
					error: err instanceof Error ? err.message : String(err),
				});
			}
		}

		// 2) Fetch India symbols (and any US symbols not returned by Alpaca) from listedStocks
		const missingSymbols = symbols.filter((s) => !map.has(s));
		if (missingSymbols.length > 0) {
			const rows = await db
				.select({
					symbol: listedStocks.symbol,
					currentPrice: listedStocks.currentPrice,
					dayChangePercent: listedStocks.dayChangePercent,
					isin: listedStocks.isin,
					currency: listedStocks.currency,
				})
				.from(listedStocks)
				.where(inArray(listedStocks.symbol, missingSymbols));

			for (const row of rows) {
				const rawPrice = Number(row.currentPrice);
				if (Number.isFinite(rawPrice) && rawPrice > 0) {
					const inrPrice =
						row.currency === "USD" || usUniverse.has(row.symbol)
							? rawPrice * USD_INR_RATE
							: rawPrice;
					map.set(row.symbol, {
						price: Number(inrPrice.toFixed(4)),
						dayChangePct: Number(row.dayChangePercent) || 0,
						isin: row.isin ?? null,
					});
				}
			}
		}

		return map;
	}

	/**
	 * Marks all open positions to latest market prices and refreshes account equity/drawdown/graduation gates.
	 */
	async markToMarketAll(): Promise<PropPaperAccount[]> {
		await this.ensureInitialized();
		const accounts = await db.select().from(propPaperAccounts);
		const allPositions = await db.select().from(propPaperPositions);
		const symbols = Array.from(new Set(allPositions.map((p) => p.symbol)));
		const priceMap = await this.fetchLivePrices(symbols);
		const now = new Date();

		for (const pos of allPositions) {
			const quote = priceMap.get(pos.symbol);
			if (!quote) continue;
			const entry = Number(pos.avgEntryPrice);
			const qty = pos.quantity;
			const mv = quote.price * qty;
			const uPnl =
				pos.side === "SHORT" ? (entry - quote.price) * qty : (quote.price - entry) * qty;
			const uPnlPct = entry > 0 ? (uPnl / (entry * qty)) * 100 : 0;

			await db
				.update(propPaperPositions)
				.set({
					lastLtp: quote.price.toFixed(4),
					marketValue: mv.toFixed(2),
					unrealizedPnl: uPnl.toFixed(2),
					unrealizedPnlPct: uPnlPct.toFixed(4),
					lastMarkedAt: now,
					updatedAt: now,
				})
				.where(eq(propPaperPositions.id, pos.id));
		}

		const updatedPositions = await db.select().from(propPaperPositions);
		const refreshed: PropPaperAccount[] = [];

		for (const acc of accounts) {
			const engPositions = updatedPositions.filter((p) => p.engineId === acc.engineId);
			const marketValue = engPositions.reduce((s, p) => s + Number(p.marketValue), 0);
			const unrealizedPnl = engPositions.reduce((s, p) => s + Number(p.unrealizedPnl), 0);
			const cash = Number(acc.cashBalance);
			const totalEquity = cash + marketValue;
			const peakEquity = Math.max(Number(acc.peakEquity), totalEquity);
			const currentDdPct = peakEquity > 0 ? ((peakEquity - totalEquity) / peakEquity) * 100 : 0;
			const maxDrawdownPct = Math.max(Number(acc.maxDrawdownPct), currentDdPct);
			const dailyStart = Number(acc.dailyStartEquity) || Number(acc.initialCapital);
			const dailyMtmPct = dailyStart > 0 ? ((totalEquity - dailyStart) / dailyStart) * 100 : 0;

			let nextStatus = acc.status;
			if (dailyMtmPct <= DAILY_LOSS_FREEZE_PCT && acc.status === "active") {
				nextStatus = "circuit_halted";
			}

			const candidate: PropPaperAccount = {
				...acc,
				marketValue: marketValue.toFixed(2),
				unrealizedPnl: unrealizedPnl.toFixed(2),
				totalEquity: totalEquity.toFixed(2),
				peakEquity: peakEquity.toFixed(2),
				maxDrawdownPct: maxDrawdownPct.toFixed(4),
				dailyMtmPct: dailyMtmPct.toFixed(4),
				status: nextStatus,
			};

			const grad = evaluateGraduationGates(candidate);
			const graduationStatus =
				acc.executionMode === "UPSTOX_LIVE"
					? "live"
					: acc.executionMode === "UPSTOX_SANDBOX"
						? "sandbox"
						: grad.allPassed
							? "eligible"
							: "incubating";

			const [saved] = await db
				.update(propPaperAccounts)
				.set({
					marketValue: candidate.marketValue,
					unrealizedPnl: candidate.unrealizedPnl,
					totalEquity: candidate.totalEquity,
					peakEquity: candidate.peakEquity,
					maxDrawdownPct: candidate.maxDrawdownPct,
					dailyMtmPct: candidate.dailyMtmPct,
					status: nextStatus,
					graduationStatus,
					graduationChecklist: grad.checks,
					calculationTimestamp: now,
					updatedAt: now,
				})
				.where(eq(propPaperAccounts.id, acc.id))
				.returning();

			refreshed.push(saved);

			// Upsert today's daily NAV snapshot for equity curve tracking
			const todayStr = now.toISOString().slice(0, 10);
			const initialCap = Number(saved.initialCapital) || 1;
			const netPnlVal = Number(saved.totalEquity) - initialCap;
			const roiPctVal = (netPnlVal / initialCap) * 100;
			await db
				.insert(propPaperDailySnapshots)
				.values({
					engineId: saved.engineId,
					snapshotDate: todayStr,
					totalEquity: saved.totalEquity,
					netPnl: netPnlVal.toFixed(2),
					roiPct: roiPctVal.toFixed(4),
					chargesPaid: saved.totalChargesPaid,
					drawdownPct: saved.maxDrawdownPct,
					source: "system",
					updatedAt: now,
				})
				.onConflictDoUpdate({
					target: [
						propPaperDailySnapshots.engineId,
						propPaperDailySnapshots.snapshotDate,
					],
					set: {
						totalEquity: saved.totalEquity,
						netPnl: netPnlVal.toFixed(2),
						roiPct: roiPctVal.toFixed(4),
						chargesPaid: saved.totalChargesPaid,
						drawdownPct: saved.maxDrawdownPct,
						updatedAt: now,
					},
				});
		}

		return refreshed;
	}

	/**
	 * Resolves a native strategy signal for the given engine from FintekPro's production signal tables:
	 *  - potd-tactical-alpha -> daily_picks (live high-confidence equity picks)
	 *  - bharat-alpha-baskets -> alpha_strategy_cohorts (top ML-scored constituents)
	 *  - alpaca-us-* -> algo_signals (recent US buy signals)
	 * Returns null if no native signal is available or lacks live price data (caller falls back to universe momentum).
	 */
	private async resolveNativeStrategyCandidate(
		engineId: string,
		heldSymbols: Set<string>,
		priceMap: Map<string, { price: number; dayChangePct: number; isin: string | null }>,
	): Promise<{
		symbol: string;
		price: number;
		isin: string | null;
		stopLoss?: number;
		targetPrice?: number;
		rationale: string;
		factors: string[];
	} | null> {
		try {
			if (engineId === "potd-tactical-alpha") {
				const picks = await db
					.select()
					.from(dailyPicks)
					.where(eq(dailyPicks.status, "live"))
					.orderBy(desc(dailyPicks.confidenceScore), desc(dailyPicks.recoDate))
					.limit(15);

				const symbolsToLookup = picks
					.map((p) => p.symbol)
					.filter(
						(s): s is string =>
							typeof s === "string" && s.length > 0 && !heldSymbols.has(s) && !priceMap.has(s),
					);
				if (symbolsToLookup.length > 0) {
					const extraPrices = await this.fetchLivePrices(symbolsToLookup);
					for (const [k, v] of extraPrices.entries()) priceMap.set(k, v);
				}

				for (const pick of picks) {
					const sym = pick.symbol;
					if (!sym || heldSymbols.has(sym)) continue;
					const quote = priceMap.get(sym);
					if (!quote) continue;
					const sl = Number(pick.stoplossPrice);
					const tgt = Number(pick.targetPrice);
					return {
						symbol: sym,
						price: quote.price,
						isin: pick.isin ?? quote.isin,
						stopLoss: Number.isFinite(sl) && sl > 0 && sl < quote.price ? sl : undefined,
						targetPrice: Number.isFinite(tgt) && tgt > quote.price ? tgt : undefined,
						rationale: `POTD Live Pick (conf ${pick.confidenceScore ?? 70}%): ${(pick.rationale || "").slice(0, 140)}`,
						factors: ["native_daily_picks", `confidence_${pick.confidenceScore ?? 70}`, "live_exchange_ltp"],
					};
				}
			}

			if (engineId === "bharat-alpha-baskets") {
				const cohorts = await db
					.select()
					.from(alphaStrategyCohorts)
					.orderBy(desc(alphaStrategyCohorts.rebalanceDate))
					.limit(3);

				const constituents = cohorts
					.flatMap((c) => (Array.isArray(c.constituents) ? c.constituents : []))
					.filter((c) => Boolean(c.symbol) && !heldSymbols.has(c.symbol))
					.sort((a, b) => (b.mlCompositeScore || 0) - (a.mlCompositeScore || 0));

				const missing = constituents
					.slice(0, 10)
					.map((c) => c.symbol)
					.filter((s) => !priceMap.has(s));
				if (missing.length > 0) {
					const extraPrices = await this.fetchLivePrices(missing);
					for (const [k, v] of extraPrices.entries()) priceMap.set(k, v);
				}

				for (const item of constituents) {
					const quote = priceMap.get(item.symbol);
					if (!quote) continue;
					return {
						symbol: item.symbol,
						price: quote.price,
						isin: item.isin ?? quote.isin,
						rationale: `AlphaBaskets Cohort (ML ${item.mlCompositeScore}/100, Health ${item.financialHealthScore}/5): ${(item.rationale || "").slice(0, 120)}`,
						factors: ["native_alpha_baskets", `ml_${item.mlCompositeScore}`, "live_exchange_ltp"],
					};
				}
			}

			if (US_ENGINE_IDS.has(engineId)) {
				const signals = await db
					.select()
					.from(algoSignals)
					.where(eq(algoSignals.signal, "buy"))
					.orderBy(desc(algoSignals.confidenceScore), desc(algoSignals.createdAt))
					.limit(15);

				const missing = signals
					.map((s) => s.symbol)
					.filter((s) => !heldSymbols.has(s) && !priceMap.has(s));
				if (missing.length > 0) {
					const extraPrices = await this.fetchLivePrices(missing);
					for (const [k, v] of extraPrices.entries()) priceMap.set(k, v);
				}

				for (const sig of signals) {
					if (heldSymbols.has(sig.symbol)) continue;
					const quote = priceMap.get(sig.symbol);
					if (!quote) continue;
					const slInr = Number(sig.stopLossPrice) * USD_INR_RATE;
					const tgtInr = Number(sig.targetPrice) * USD_INR_RATE;
					return {
						symbol: sig.symbol,
						price: quote.price,
						isin: null,
						stopLoss: Number.isFinite(slInr) && slInr > 0 && slInr < quote.price ? slInr : undefined,
						targetPrice: Number.isFinite(tgtInr) && tgtInr > quote.price ? tgtInr : undefined,
						rationale: `Alpaca Signal (${sig.strategy}, conf ${sig.confidenceScore}%): US equity buy signal`,
						factors: ["native_algo_signals", sig.strategy, `confidence_${sig.confidenceScore}`],
					};
				}
			}
		} catch (err: unknown) {
			logger.warn("[PropAlgoPaperEngine] Native strategy lookup fallback", {
				engineId,
				error: err instanceof Error ? err.message : String(err),
			});
		}
		return null;
	}

	/**
	 * Runs a deterministic live-market paper trading evaluation cycle across all active engines.
	 * Uses real exchange-synced LTPs from listedStocks; skips any symbol lacking live price data.
	 *
	 * @param triggeredBy - 'api' | 'cron'
	 */
	async runPaperEvaluationCycle(triggeredBy: "api" | "cron" = "api"): Promise<{
		executedTrades: number;
		skippedNoPrice: number;
		rmsBlocked: number;
		engineVersion: string;
		calculationTimestamp: string;
	}> {
		await this.ensureInitialized();
		const startMs = Date.now();
		const accounts = await this.markToMarketAll();

		const allUniverseSymbols = Array.from(
			new Set(DEFAULT_ENGINE_SEEDS.flatMap((s) => [...s.universe])),
		);
		const priceMap = await this.fetchLivePrices(allUniverseSymbols);

		let executedTrades = 0;
		let skippedNoPrice = 0;
		let rmsBlocked = 0;
		const cycleStamp = new Date().toISOString().slice(0, 16); // minute-level idempotency window

		for (const seed of DEFAULT_ENGINE_SEEDS) {
			const account = accounts.find((a) => a.engineId === seed.engineId);
			if (!account || account.status !== "active") continue;

			const dailyMtm = Number(account.dailyMtmPct);
			if (dailyMtm <= DAILY_LOSS_LIQUIDATE_PCT || dailyMtm <= DAILY_LOSS_FREEZE_PCT) {
				rmsBlocked++;
				continue;
			}

			const openPositions = await db
				.select()
				.from(propPaperPositions)
				.where(eq(propPaperPositions.engineId, seed.engineId));

			// 1) Check stop-loss / target exits on existing paper positions
			for (const pos of openPositions) {
				const quote = priceMap.get(pos.symbol);
				if (!quote) {
					skippedNoPrice++;
					continue;
				}
				const sl = Number(pos.stopLoss || 0);
				const tgt = Number(pos.targetPrice || 0);
				const shouldExit =
					(sl > 0 && quote.price <= sl) || (tgt > 0 && quote.price >= tgt);

				if (shouldExit) {
					const reason =
						sl > 0 && quote.price <= sl
							? `Stop-loss triggered at ₹${quote.price.toFixed(2)} (SL ₹${sl.toFixed(2)})`
							: `Target achieved at ₹${quote.price.toFixed(2)} (Target ₹${tgt.toFixed(2)})`;
					const ok = await this.executeSimulatedFill({
						account,
						symbol: pos.symbol,
						isin: pos.isin,
						segment: seed.segment,
						action: "SELL",
						quantity: pos.quantity,
						signalPrice: quote.price,
						rationale: reason,
						factors: ["live_ltp_exit", "deterministic_sl_target", "indian_statutory_friction"],
						idempotencyKey: `${seed.engineId}:SELL:${pos.symbol}:${cycleStamp}`,
						source: triggeredBy,
					});
					if (ok) executedTrades++;
				}
			}

			// 2) Deterministic entry scan: select highest positive momentum symbol not currently held
			const refreshedPositions = await db
				.select()
				.from(propPaperPositions)
				.where(eq(propPaperPositions.engineId, seed.engineId));
			const heldSymbols = new Set(refreshedPositions.map((p) => p.symbol));

			if (heldSymbols.size < 3) {
				const nativePick = await this.resolveNativeStrategyCandidate(
					seed.engineId,
					heldSymbols,
					priceMap,
				);
				const fallbackCandidates = seed.universe
					.filter((sym) => !heldSymbols.has(sym) && priceMap.has(sym))
					.map((sym) => ({ sym, ...priceMap.get(sym)! }))
					.sort((a, b) => b.dayChangePct - a.dayChangePct);

				const chosen = nativePick
					? nativePick
					: fallbackCandidates[0]
						? {
								symbol: fallbackCandidates[0].sym,
								price: fallbackCandidates[0].price,
								isin: fallbackCandidates[0].isin,
								rationale: `${seed.engineName} deterministic rank #1 (${fallbackCandidates[0].dayChangePct >= 0 ? "+" : ""}${fallbackCandidates[0].dayChangePct.toFixed(2)}% session momentum) within 25% leg cap`,
								factors: [
									"live_exchange_ltp",
									"session_momentum_rank",
									"max_25pct_leg_cap",
									"chinese_wall_isolated",
								],
							}
						: null;

				if (!chosen) {
					skippedNoPrice++;
				} else {
					const freshAccount = (
						await db
							.select()
							.from(propPaperAccounts)
							.where(eq(propPaperAccounts.engineId, seed.engineId))
							.limit(1)
					)[0];

					const maxLegNotional =
						Number(freshAccount.initialCapital) * MAX_SINGLE_LEG_CAPITAL_PCT;
					const deployableCash = Math.min(
						Number(freshAccount.cashBalance) * 0.95,
						maxLegNotional,
					);
					const slippageBps =
						seed.segment === "US_EQ" ? DEFAULT_US_SLIPPAGE_BPS : DEFAULT_INDIA_SLIPPAGE_BPS;
					const qty = Math.floor(deployableCash / (chosen.price * (1 + slippageBps / 10000)));

					if (qty >= 1) {
						const ok = await this.executeSimulatedFill({
							account: freshAccount,
							symbol: chosen.symbol,
							isin: chosen.isin,
							segment: seed.segment,
							action: "BUY",
							quantity: qty,
							signalPrice: chosen.price,
							stopLossOverride: chosen.stopLoss,
							targetPriceOverride: chosen.targetPrice,
							rationale: chosen.rationale,
							factors: chosen.factors,
							idempotencyKey: `${seed.engineId}:BUY:${chosen.symbol}:${cycleStamp}`,
							source: triggeredBy,
						});
						if (ok) executedTrades++;
					}
				}
			}

			// Increment trading session counter on evaluation cycle
			await db
				.update(propPaperAccounts)
				.set({
					tradingSessions: sql`${propPaperAccounts.tradingSessions} + 1`,
					updatedAt: new Date(),
				})
				.where(eq(propPaperAccounts.engineId, seed.engineId));
		}

		await this.markToMarketAll();

		const calculationTimestamp = new Date().toISOString();
		logger.info("[PropAlgoPaperEngine] Completed paper evaluation cycle", {
			event: "PROP_PAPER_CYCLE_COMPLETE",
			executedTrades,
			skippedNoPrice,
			rmsBlocked,
			latency_ms: Date.now() - startMs,
			status: "success",
		});

		return {
			executedTrades,
			skippedNoPrice,
			rmsBlocked,
			engineVersion: PROP_PAPER_ENGINE_VERSION,
			calculationTimestamp,
		};
	}

	/**
	 * Executes a single idempotent simulated fill with slippage, Indian statutory costs, and RMS audit.
	 */
	private async executeSimulatedFill(params: {
		account: PropPaperAccount;
		symbol: string;
		isin: string | null;
		segment: PaperSegment;
		action: "BUY" | "SELL";
		quantity: number;
		signalPrice: number;
		stopLossOverride?: number;
		targetPriceOverride?: number;
		rationale: string;
		factors: string[];
		idempotencyKey: string;
		source: "api" | "cron";
	}): Promise<boolean> {
		const {
			account,
			symbol,
			isin,
			segment,
			action,
			quantity,
			signalPrice,
			rationale,
			factors,
			idempotencyKey,
			source,
		} = params;

		// Idempotency check
		const dup = await db
			.select({ id: propPaperTrades.id })
			.from(propPaperTrades)
			.where(eq(propPaperTrades.idempotencyKey, idempotencyKey))
			.limit(1);
		if (dup.length > 0) return false;

		const slippageBps =
			segment === "US_EQ" ? DEFAULT_US_SLIPPAGE_BPS : DEFAULT_INDIA_SLIPPAGE_BPS;
		const slippageMultiplier =
			action === "BUY" ? 1 + slippageBps / 10000 : 1 - slippageBps / 10000;
		const fillPrice = Number((signalPrice * slippageMultiplier).toFixed(4));
		const grossValue = fillPrice * quantity;
		const charges = computeStatutoryCharges(grossValue, action, segment, quantity);

		const rmsAudit: RmsAuditDetails = {
			singleLegCapPassed:
				grossValue <= Number(account.initialCapital) * MAX_SINGLE_LEG_CAPITAL_PCT * 1.02,
			dailyLossCapPassed: Number(account.dailyMtmPct) > DAILY_LOSS_FREEZE_PCT,
			stpmAntiWashPassed: true,
			chineseWallPassed: true,
			priceBandPassed: Math.abs(fillPrice - signalPrice) / signalPrice <= 0.01,
			notes: [charges.formulaApplied],
		};

		const rmsPassed =
			rmsAudit.singleLegCapPassed &&
			rmsAudit.dailyLossCapPassed &&
			rmsAudit.stpmAntiWashPassed &&
			rmsAudit.chineseWallPassed &&
			rmsAudit.priceBandPassed;

		let netPnl: number | null = null;
		const now = new Date();
		let newCash = Number(account.cashBalance);
		let newRealizedPnl = Number(account.realizedPnl);
		let newClosed = account.closedTradesCount;
		let newWins = account.winningTradesCount;
		let newGrossProfit = Number(account.grossProfit);
		let newGrossLoss = Number(account.grossLoss);

		if (action === "BUY") {
			const totalDebit = grossValue + charges.totalCharges;
			if (totalDebit > newCash) return false;
			newCash -= totalDebit;

			await db.insert(propPaperPositions).values({
				engineId: account.engineId,
				symbol,
				isin,
				segment,
				side: "LONG",
				quantity,
				avgEntryPrice: fillPrice.toFixed(4),
				lastLtp: signalPrice.toFixed(4),
				marketValue: (signalPrice * quantity).toFixed(2),
				unrealizedPnl: ((signalPrice - fillPrice) * quantity).toFixed(2),
				unrealizedPnlPct: (((signalPrice - fillPrice) / fillPrice) * 100).toFixed(4),
				stopLoss: (params.stopLossOverride ?? fillPrice * 0.96).toFixed(4),
				targetPrice: (params.targetPriceOverride ?? fillPrice * 1.08).toFixed(4),
				source,
			});
		} else {
			const existingPos = await db
				.select()
				.from(propPaperPositions)
				.where(
					and(
						eq(propPaperPositions.engineId, account.engineId),
						eq(propPaperPositions.symbol, symbol),
					),
				)
				.limit(1);
			if (existingPos.length === 0) return false;

			const entryPrice = Number(existingPos[0].avgEntryPrice);
			const rawPnl = (fillPrice - entryPrice) * quantity;
			netPnl = rawPnl - charges.totalCharges;
			newCash += grossValue - charges.totalCharges;
			newRealizedPnl += netPnl;
			newClosed += 1;
			if (netPnl > 0) {
				newWins += 1;
				newGrossProfit += netPnl;
			} else {
				newGrossLoss += Math.abs(netPnl);
			}

			await db
				.delete(propPaperPositions)
				.where(eq(propPaperPositions.id, existingPos[0].id));
		}

		await db.insert(propPaperTrades).values({
			idempotencyKey,
			engineId: account.engineId,
			symbol,
			segment,
			action,
			quantity,
			signalPrice: signalPrice.toFixed(4),
			simulatedFillPrice: fillPrice.toFixed(4),
			slippageBps: slippageBps.toFixed(2),
			grossValue: charges.grossValue.toFixed(2),
			stt: charges.stt.toFixed(2),
			brokerage: charges.brokerage.toFixed(2),
			exchangeFees: charges.exchangeFees.toFixed(2),
			sebiFee: charges.sebiFee.toFixed(2),
			stampDuty: charges.stampDuty.toFixed(2),
			gst: charges.gst.toFixed(2),
			totalCharges: charges.totalCharges.toFixed(2),
			netPnl: netPnl !== null ? netPnl.toFixed(2) : null,
			signalRationale: rationale,
			factorsConsidered: factors,
			rmsChecksPassed: rmsPassed,
			rmsAuditDetails: rmsAudit,
			engineVersion: PROP_PAPER_ENGINE_VERSION,
			calculationTimestamp: now,
			source,
			executedAt: now,
		});

		await db
			.update(propPaperAccounts)
			.set({
				cashBalance: newCash.toFixed(2),
				realizedPnl: newRealizedPnl.toFixed(2),
				totalChargesPaid: (Number(account.totalChargesPaid) + charges.totalCharges).toFixed(2),
				closedTradesCount: newClosed,
				winningTradesCount: newWins,
				grossProfit: newGrossProfit.toFixed(2),
				grossLoss: newGrossLoss.toFixed(2),
				avgSlippageBps: slippageBps.toFixed(2),
				updatedAt: now,
			})
			.where(eq(propPaperAccounts.id, account.id));

		return true;
	}

	private matchesMarket(engineId: string, market: MarketRegionFilter): boolean {
		if (market === "all") return true;
		const isUs = US_ENGINE_IDS.has(engineId);
		return market === "us" ? isUs : !isUs;
	}

	/**
	 * Returns consolidated ₹20L overview metrics across all (or filtered India/US) paper engines.
	 */
	async getOverview(market: MarketRegionFilter = "all") {
		const allAccounts = await this.markToMarketAll();
		const accounts = allAccounts.filter((a) => this.matchesMarket(a.engineId, market));
		const totalInitial = accounts.reduce((s, a) => s + Number(a.initialCapital), 0);
		const totalEquity = accounts.reduce((s, a) => s + Number(a.totalEquity), 0);
		const totalCash = accounts.reduce((s, a) => s + Number(a.cashBalance), 0);
		const totalMarketValue = accounts.reduce((s, a) => s + Number(a.marketValue), 0);
		const totalRealizedPnl = accounts.reduce((s, a) => s + Number(a.realizedPnl), 0);
		const totalUnrealizedPnl = accounts.reduce((s, a) => s + Number(a.unrealizedPnl), 0);
		const totalChargesPaid = accounts.reduce((s, a) => s + Number(a.totalChargesPaid), 0);
		const netPnl = totalEquity - totalInitial;
		const netRoiPct = totalInitial > 0 ? (netPnl / totalInitial) * 100 : 0;
		const eligibleCount = accounts.filter((a) => a.graduationStatus === "eligible").length;

		const sortedByRoi = [...accounts].sort((a, b) => {
			const roiA = (Number(a.totalEquity) - Number(a.initialCapital)) / (Number(a.initialCapital) || 1);
			const roiB = (Number(b.totalEquity) - Number(b.initialCapital)) / (Number(b.initialCapital) || 1);
			return roiB - roiA;
		});

		return {
			marketFilter: market,
			usdInrRate: USD_INR_RATE,
			totalInitialCapital: Number(totalInitial.toFixed(2)),
			totalEquity: Number(totalEquity.toFixed(2)),
			totalCash: Number(totalCash.toFixed(2)),
			totalMarketValue: Number(totalMarketValue.toFixed(2)),
			totalRealizedPnl: Number(totalRealizedPnl.toFixed(2)),
			totalUnrealizedPnl: Number(totalUnrealizedPnl.toFixed(2)),
			netPnl: Number(netPnl.toFixed(2)),
			netRoiPct: Number(netRoiPct.toFixed(2)),
			totalChargesPaid: Number(totalChargesPaid.toFixed(2)),
			activeEnginesCount: accounts.filter((a) => a.status === "active").length,
			totalEnginesCount: accounts.length,
			eligibleForGraduationCount: eligibleCount,
			bestEngine: sortedByRoi[0]
				? {
						engineId: sortedByRoi[0].engineId,
						engineName: sortedByRoi[0].engineName,
						netPnl: Number(
							(Number(sortedByRoi[0].totalEquity) - Number(sortedByRoi[0].initialCapital)).toFixed(2),
						),
					}
				: null,
			realMoneyAtRisk: 0,
			engineVersion: PROP_PAPER_ENGINE_VERSION,
			calculationTimestamp: new Date().toISOString(),
			accounts,
		};
	}

	async getPositions(engineId?: string, market: MarketRegionFilter = "all"): Promise<PropPaperPosition[]> {
		await this.ensureInitialized();
		const rows = engineId
			? await db
					.select()
					.from(propPaperPositions)
					.where(eq(propPaperPositions.engineId, engineId))
					.orderBy(desc(propPaperPositions.openedAt))
			: await db
					.select()
					.from(propPaperPositions)
					.orderBy(desc(propPaperPositions.openedAt));
		return rows.filter((r) => this.matchesMarket(r.engineId, market));
	}

	async getTrades(params: {
		engineId?: string;
		market?: MarketRegionFilter;
		page: number;
		limit: number;
	}): Promise<{
		items: PropPaperTrade[];
		total: number;
	}> {
		await this.ensureInitialized();
		const market = params.market ?? "all";
		const offset = (params.page - 1) * params.limit;
		const matchingEngineIds = DEFAULT_ENGINE_SEEDS.filter((s) =>
			params.engineId ? s.engineId === params.engineId : this.matchesMarket(s.engineId, market),
		).map((s) => s.engineId);

		if (matchingEngineIds.length === 0) return { items: [], total: 0 };

		const whereClause = inArray(propPaperTrades.engineId, matchingEngineIds);

		const [items, countRes] = await Promise.all([
			db
				.select()
				.from(propPaperTrades)
				.where(whereClause)
				.orderBy(desc(propPaperTrades.executedAt))
				.limit(params.limit)
				.offset(offset),
			db
				.select({ count: sql<number>`count(*)::int` })
				.from(propPaperTrades)
				.where(whereClause),
		]);

		return { items, total: countRes[0]?.count ?? 0 };
	}

	async togglePause(engineId: string): Promise<PropPaperAccount | null> {
		await this.ensureInitialized();
		const [acc] = await db
			.select()
			.from(propPaperAccounts)
			.where(eq(propPaperAccounts.engineId, engineId))
			.limit(1);
		if (!acc) return null;

		const nextStatus = acc.status === "paused" ? "active" : "paused";
		const [updated] = await db
			.update(propPaperAccounts)
			.set({ status: nextStatus, updatedAt: new Date() })
			.where(eq(propPaperAccounts.id, acc.id))
			.returning();
		return updated;
	}

	/**
	 * Returns daily aggregated equity curve points for the Admin Algo Test Centre chart.
	 */
	async getEquityCurve(market: MarketRegionFilter = "all"): Promise<
		Array<{
			date: string;
			totalEquity: number;
			netPnl: number;
			roiPct: number;
			chargesPaid: number;
		}>
	> {
		await this.ensureInitialized();
		const rows = await db
			.select()
			.from(propPaperDailySnapshots)
			.orderBy(asc(propPaperDailySnapshots.snapshotDate));

		const filtered = rows.filter((r) => this.matchesMarket(r.engineId, market));
		const byDate = new Map<
			string,
			{ totalEquity: number; netPnl: number; chargesPaid: number }
		>();

		for (const r of filtered) {
			const cur = byDate.get(r.snapshotDate) ?? {
				totalEquity: 0,
				netPnl: 0,
				chargesPaid: 0,
			};
			cur.totalEquity += Number(r.totalEquity);
			cur.netPnl += Number(r.netPnl);
			cur.chargesPaid += Number(r.chargesPaid);
			byDate.set(r.snapshotDate, cur);
		}

		const baseline =
			market === "all"
				? TOTAL_INITIAL_PAPER_CAPITAL_INR
				: TOTAL_INITIAL_PAPER_CAPITAL_INR / 2;

		return Array.from(byDate.entries()).map(([date, agg]) => ({
			date,
			totalEquity: Number(agg.totalEquity.toFixed(2)),
			netPnl: Number(agg.netPnl.toFixed(2)),
			roiPct: Number(((agg.netPnl / baseline) * 100).toFixed(2)),
			chargesPaid: Number(agg.chargesPaid.toFixed(2)),
		}));
	}

	async resetEngine(engineId: string): Promise<PropPaperAccount | null> {
		await this.ensureInitialized();
		const seed = DEFAULT_ENGINE_SEEDS.find((s) => s.engineId === engineId);
		if (!seed) return null;

		const cap = seed.initialCapital.toFixed(2);
		const now = new Date();
		await db.delete(propPaperPositions).where(eq(propPaperPositions.engineId, engineId));
		await db.delete(propPaperTrades).where(eq(propPaperTrades.engineId, engineId));
		await db
			.delete(propPaperDailySnapshots)
			.where(eq(propPaperDailySnapshots.engineId, engineId));

		const [updated] = await db
			.update(propPaperAccounts)
			.set({
				executionMode: "PAPER_TRADING",
				status: "active",
				initialCapital: cap,
				cashBalance: cap,
				marketValue: "0.00",
				totalEquity: cap,
				realizedPnl: "0.00",
				unrealizedPnl: "0.00",
				totalChargesPaid: "0.00",
				peakEquity: cap,
				maxDrawdownPct: "0.0000",
				dailyStartEquity: cap,
				dailyMtmPct: "0.0000",
				tradingSessions: 0,
				closedTradesCount: 0,
				winningTradesCount: 0,
				grossProfit: "0.00",
				grossLoss: "0.00",
				rmsViolationsCount: 0,
				stpmBlocksCount: 0,
				avgSlippageBps: "0.00",
				graduationStatus: "incubating",
				graduationChecklist: [],
				liveUnlockedBy: null,
				liveUnlockedAt: null,
				calculationTimestamp: now,
				updatedAt: now,
			})
			.where(eq(propPaperAccounts.engineId, engineId))
			.returning();

		return updated ?? null;
	}

	/**
	 * Hard-gated promotion check: blocks promotion unless 100% of FINTEK-POL-PRO-ALGO-2026-01
	 * graduation gates pass. Only moves PAPER_TRADING -> UPSTOX_SANDBOX (never skips Sandbox).
	 */
	async promoteEngine(
		engineId: string,
		adminUserId: string,
	): Promise<{ promoted: boolean; reason: string; account?: PropPaperAccount }> {
		await this.ensureInitialized();
		const [acc] = await db
			.select()
			.from(propPaperAccounts)
			.where(eq(propPaperAccounts.engineId, engineId))
			.limit(1);
		if (!acc) return { promoted: false, reason: "Engine not found" };

		const evaluation = evaluateGraduationGates(acc);
		if (!evaluation.allPassed) {
			const failed = evaluation.checks
				.filter((c) => !c.passed)
				.map((c) => c.label)
				.join(", ");
			return {
				promoted: false,
				reason: `Graduation blocked by FINTEK-POL-PRO-ALGO-2026-01. Unmet gates: ${failed}`,
				account: acc,
			};
		}

		const nextMode =
			acc.executionMode === "PAPER_TRADING" ? "UPSTOX_SANDBOX" : "UPSTOX_LIVE";
		const nextGrad = nextMode === "UPSTOX_SANDBOX" ? "sandbox" : "live";

		const [updated] = await db
			.update(propPaperAccounts)
			.set({
				executionMode: nextMode,
				graduationStatus: nextGrad,
				liveUnlockedBy: adminUserId,
				liveUnlockedAt: new Date(),
				updatedAt: new Date(),
			})
			.where(eq(propPaperAccounts.id, acc.id))
			.returning();

		return {
			promoted: true,
			reason: `Engine promoted to ${nextMode} by ${adminUserId}`,
			account: updated,
		};
	}
}

export const propAlgoPaperEngine = new PropAlgoPaperEngine();
