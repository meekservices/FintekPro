import { logger } from "../../logger";
import { db, readDb } from "../../db";
import {
	listedStocks,
	goldenPrices,
	stockFinancialMetrics,
} from "@shared/schema";
import { screenerShareholding } from "@shared/schema/screener";
import { and, eq, sql, gte, asc, desc, count, or, ilike, inArray } from "drizzle-orm";

import { BaseStrategy } from "./base-strategy";
import { StrategyContext } from "./types";
import {
	DailyPickData,
	PickCategory,
	calculateSuggestedAllocation,
	SCORER_MIN_THRESHOLD,
} from "../pick-of-the-day-service";

import {
	getEnrichedStockSnapshots,
	getEnrichedStockSnapshotsFromMaster,
	EnrichedStockSnapshot,
} from "../screener/enriched-stock-data";
import { FinancialMetricsCalculator } from "../financial-metrics-calculator";
import { evaluateExchangeSurveillanceGate } from "../picks-data-quality-sentinel";
import { unifiedAIRecommendationEngine } from "../unified-ai-recommendation-engine";
import { indianApiService } from "../indian-api-service";
import {
	fetchFIISectorSignal,
	getFIISectorScoreBoost,
	reorderBroadSectorsByFII,
	type FIISectorSignal,
} from "./fii-sector-signal";
import { marketHolidayService } from "../market-holiday-service";
import { upstoxMarketDataService } from "../upstox-market-data-service";
import { proThematicScreenerService, type ThematicSynergyInfo } from "../pro-thematic-screener-service";
import { computeRating } from "../../modules/research/recommendationEngine";
import { getFinancialData } from "../../modules/research/dataService";
import { momentumSignal } from "../../modules/research/technicalEngine";
import { priceToTargetUpside } from "../../modules/research/valuationEngine";
import { unifiedInstrumentConsensusService } from "../unified-instrument-consensus-service";
import { resolveCanonicalEquityIdentity } from "../instrument-lifecycle-manager";
import { centralMacroContextBus } from "../macro/central-macro-context-bus";
import { computeRegimeAdjustedCategoryThreshold } from "../scorer-calibration-service";
import {
	computeApprovedSignalBoost,
	computeLearnedSignalPenalty,
	warmSignalWeightOverrides,
} from "./signal-weight-overrides";
import type { DailyMarketBriefSnapshot } from "../golden-pricing/GoldenPricingEngine";

const BLOCKED_EXCHANGE_SERIES = new Set(["BE", "BZ", "SZ", "SM", "ST", "Z", "MT", "IT", "T", "IV", "RR"]);
const NON_EQUITY_SYMBOL_REGEX = /(INVIT|REIT|BEES|IETF|ETF|GOLDCASE|LIQUIDCASE|NIFTYCASE|-IV|-RR)$/i;
const NON_EQUITY_NAME_REGEX = /\b(INFRA\s+TRUST|INFRASTRUCTURE\s+TRUST|INVESTMENT\s+TRUST|INVIT|REIT|REAL\s+ESTATE\s+INVESTMENT|EXCHANGE\s+TRADED\s+FUND|ETF)\b/i;
export const MIN_INSTITUTIONAL_MARKET_CAP_CRORES = 500;
export const POTD_STOCKS_ENGINE_VERSION = "potd-stocks-v3.3-institutional";

export const INSTITUTIONAL_STOCK_GUARDRAILS = {
	/** Minimum daily traded turnover (₹) for positional equity picks (non-large-cap / general liquidity floor) */
	MIN_ADTV_INR_POSITIONAL: 20_000_000, // ₹2 Cr
	/** Minimum daily traded turnover (₹) for intraday equity picks */
	MIN_ADTV_INR_INTRADAY: 100_000_000, // ₹10 Cr
	/** Hard RSI ceiling to block parabolic blow-off tops */
	MAX_RSI_OVERBOUGHT: 78,
	/** Minimum CMP / SMA200 ratio for positional longs (blocks falling knives >15% below 200-DMA) */
	MIN_SMA200_RATIO_POSITIONAL: 0.85,
	/** Maximum allowed overvaluation vs 6-Model Composite Fair Value for positional BUY picks */
	MIN_FAIR_VALUE_UPSIDE_PCT_POSITIONAL: -25,
	/** Maximum Debt-to-Equity ratio allowed for non-BFSI companies */
	MAX_DEBT_TO_EQUITY_NON_BFSI: 2.5,
	/** Maximum promoter share pledge percentage allowed */
	MAX_PROMOTER_PLEDGE_PCT: 25,
	/** India VIX threshold above which macro risk-off throttling applies to high-beta intraday longs */
	MAX_INTRADAY_VIX: 22,
	/** Maximum equity beta allowed for intraday longs during VIX > 22 or risk_off macro regime */
	MAX_INTRADAY_BETA_RISK_OFF: 1.3,
} as const;

export interface StockGuardrailInput {
	symbol: string;
	currentPrice: number;
	timeHorizon: "intraday" | "ultra_short_term" | "short_term" | "medium_term";
	broadSectorId: string;
	isLargeCap: boolean;
	averageVolume?: number | null;
	rsi?: number | null;
	sma200?: number | null;
	fairValueUpsidePct?: number | null;
	debtToEquity?: number | null;
	promoterPledgePct?: number | null;
	beta?: number | null;
	indiaVix?: number | null;
	isRiskOffRegime?: boolean;
	asmStage?: number | null;
	gsmStage?: number | null;
	pctFromCircuitBand?: number | null;
}

export interface StockGuardrailReport {
	passed: boolean;
	failedGuardrails: string[];
	warnings: string[];
	checksEvaluated: string[];
	convertIntradayToPositional: boolean;
	metrics: {
		dailyTurnoverInr: number | null;
		rsi: number | null;
		sma200Ratio: number | null;
		fairValueUpsidePct: number | null;
		debtToEquity: number | null;
		promoterPledgePct: number | null;
		beta: number | null;
		indiaVix: number | null;
	};
	engineVersion: string;
	calculationTimestamp: string;
}

/**
 * Deterministic institutional pre-publish guardrail validator for POTD Listed Stock picks.
 * Purpose: Enforces ADTV liquidity floors, parabolic RSI exhaustion veto, structural 200-DMA
 * downtrend veto, 6-model fair-value overvaluation ceiling, non-BFSI solvency & promoter pledge
 * governance gates, and macro VIX/risk-off throttling on high-beta intraday calls.
 * Inputs: Candidate stock price, horizon, liquidity, technicals, fundamentals, and macro regime.
 * Outputs: Structured StockGuardrailReport with pass/fail status, failed codes, and audit metrics.
 * Edge cases: Missing optional metrics (null/undefined) do not falsely trigger vetoes.
 */
export function evaluateStockInstitutionalGuardrails(
	input: StockGuardrailInput,
): StockGuardrailReport {
	const {
		currentPrice,
		timeHorizon,
		broadSectorId,
		isLargeCap,
		averageVolume = null,
		rsi = null,
		sma200 = null,
		fairValueUpsidePct = null,
		debtToEquity = null,
		promoterPledgePct = null,
		beta = null,
		indiaVix = null,
		isRiskOffRegime = false,
	} = input;

	const failedGuardrails: string[] = [];
	const warnings: string[] = [];
	const checksEvaluated = [
		"ADTV_LIQUIDITY_GATE",
		"RSI_PARABOLIC_EXHAUSTION_GATE",
		"STRUCTURAL_SMA200_GATE",
		"FAIR_VALUE_OVERVALUATION_GATE",
		"SOLVENCY_LEVERAGE_GATE",
		"PROMOTER_PLEDGE_GATE",
		"MACRO_RISK_OFF_INTRADAY_GATE",
		"EXCHANGE_SURVEILLANCE_ASM_GSM_GATE",
	];

	const survGate = evaluateExchangeSurveillanceGate({
		asmStage: input.asmStage,
		gsmStage: input.gsmStage,
		pctFromCircuitBand: input.pctFromCircuitBand,
	});
	if (!survGate.passed) {
		failedGuardrails.push(...survGate.vetoReasons);
	}

	const dailyTurnoverInr =
		averageVolume !== null && Number.isFinite(averageVolume) && averageVolume > 0 && currentPrice > 0
			? Math.round(averageVolume * currentPrice)
			: null;
	const sma200Ratio =
		sma200 !== null && Number.isFinite(sma200) && sma200 > 0 && currentPrice > 0
			? +(currentPrice / sma200).toFixed(4)
			: null;

	// 1. ADTV Liquidity Floor Gate (Fail-Closed on missing ADV for intraday & non-large-cap)
	let convertIntradayToPositional = false;
	if (dailyTurnoverInr !== null) {
		if (timeHorizon === "intraday" && dailyTurnoverInr < INSTITUTIONAL_STOCK_GUARDRAILS.MIN_ADTV_INR_INTRADAY) {
			failedGuardrails.push("ADTV_INTRADAY_LIQUIDITY_VETO");
			if (isLargeCap || dailyTurnoverInr >= INSTITUTIONAL_STOCK_GUARDRAILS.MIN_ADTV_INR_POSITIONAL) {
				convertIntradayToPositional = true;
				warnings.push(
					`Intraday ADTV ₹${(dailyTurnoverInr / 1e7).toFixed(2)} Cr below ₹10 Cr MIS floor; eligible for positional CNC downgrade.`,
				);
			}
		} else if (!isLargeCap && dailyTurnoverInr < INSTITUTIONAL_STOCK_GUARDRAILS.MIN_ADTV_INR_POSITIONAL) {
			failedGuardrails.push("ADTV_POSITIONAL_LIQUIDITY_VETO");
		}
	} else {
		if (timeHorizon === "intraday") {
			failedGuardrails.push("ADTV_INTRADAY_LIQUIDITY_VETO");
			if (isLargeCap) {
				convertIntradayToPositional = true;
				warnings.push("Intraday ADV unavailable; eligible for large-cap positional CNC downgrade.");
			} else {
				warnings.push("Intraday ADV unavailable for non-large-cap candidate — fail-closed liquidity veto.");
			}
		} else if (!isLargeCap) {
			failedGuardrails.push("ADTV_POSITIONAL_LIQUIDITY_VETO");
			warnings.push("Positional ADV unavailable for non-large-cap candidate — fail-closed liquidity veto.");
		} else {
			warnings.push("ADV unavailable; large-cap liquidity floor assumed from market-cap tier.");
		}
	}

	// 2. Parabolic Overbought Exhaustion Gate
	if (rsi !== null && Number.isFinite(rsi) && rsi >= INSTITUTIONAL_STOCK_GUARDRAILS.MAX_RSI_OVERBOUGHT) {
		failedGuardrails.push("RSI_PARABOLIC_EXHAUSTION_VETO");
	}

	// 3. Structural 200-DMA Downtrend Gate (positional longs only)
	if (
		timeHorizon !== "intraday" &&
		sma200Ratio !== null &&
		sma200Ratio < INSTITUTIONAL_STOCK_GUARDRAILS.MIN_SMA200_RATIO_POSITIONAL
	) {
		failedGuardrails.push("STRUCTURAL_DOWNTREND_VETO");
	}

	// 4. 6-Model Fair-Value Overvaluation Ceiling (positional longs only)
	if (
		timeHorizon !== "intraday" &&
		fairValueUpsidePct !== null &&
		Number.isFinite(fairValueUpsidePct) &&
		fairValueUpsidePct <= INSTITUTIONAL_STOCK_GUARDRAILS.MIN_FAIR_VALUE_UPSIDE_PCT_POSITIONAL
	) {
		failedGuardrails.push("FAIR_VALUE_OVERVALUATION_VETO");
	}

	// 5. Solvency & Promoter Pledge Governance Gate
	const isBfsi = broadSectorId === "banking_finance";
	if (
		!isBfsi &&
		debtToEquity !== null &&
		Number.isFinite(debtToEquity) &&
		debtToEquity > INSTITUTIONAL_STOCK_GUARDRAILS.MAX_DEBT_TO_EQUITY_NON_BFSI
	) {
		failedGuardrails.push("SOLVENCY_LEVERAGE_VETO");
	}
	if (
		promoterPledgePct !== null &&
		Number.isFinite(promoterPledgePct) &&
		promoterPledgePct >= INSTITUTIONAL_STOCK_GUARDRAILS.MAX_PROMOTER_PLEDGE_PCT
	) {
		failedGuardrails.push("PROMOTER_PLEDGE_VETO");
	}

	// 6. Macro Risk-Off / High-VIX Intraday Throttle
	const highVix = indiaVix !== null && Number.isFinite(indiaVix) && indiaVix > INSTITUTIONAL_STOCK_GUARDRAILS.MAX_INTRADAY_VIX;
	if (
		timeHorizon === "intraday" &&
		(highVix || isRiskOffRegime) &&
		beta !== null &&
		Number.isFinite(beta) &&
		beta > INSTITUTIONAL_STOCK_GUARDRAILS.MAX_INTRADAY_BETA_RISK_OFF
	) {
		convertIntradayToPositional = true;
		warnings.push(
			`Macro risk-off throttle triggered (VIX=${indiaVix ?? "N/A"}, beta=${beta.toFixed(2)}): downgraded intraday MIS to positional CNC swing.`,
		);
	}

	return {
		passed: failedGuardrails.length === 0,
		failedGuardrails,
		warnings,
		checksEvaluated,
		convertIntradayToPositional,
		metrics: {
			dailyTurnoverInr,
			rsi,
			sma200Ratio,
			fairValueUpsidePct,
			debtToEquity,
			promoterPledgePct,
			beta,
			indiaVix,
		},
		engineVersion: POTD_STOCKS_ENGINE_VERSION,
		calculationTimestamp: new Date().toISOString(),
	};
}

/**
 * Normalizes `marketCapValue` into ₹ Crores regardless of whether the source row
 * stores absolute Rupees (>= 1e8, per schema.ts) or legacy Crores (< 1e8).
 *
 * @param rawValue - Raw market cap from DB or feed
 * @returns Market cap in ₹ Crores, or null if unavailable/non-positive
 */
export function normalizeMarketCapCrores(rawValue: number | string | null | undefined): number | null {
	const v = Number(rawValue);
	if (!Number.isFinite(v) || v <= 0) return null;
	return v >= 1e8 ? v / 1e7 : v;
}

/**
 * Institutional POTD eligibility gate: strictly rejects NSE Emerge / BSE SME boards,
 * Trade-for-Trade / Surveillance series (SM, ST, BE, BZ, Z, etc.), Micro Cap stocks,
 * and equities below ₹500 Cr market capitalization.
 *
 * @param stock - Candidate equity metadata
 * @returns `{ eligible, reason?, marketCapCrores }`
 */
export function checkInstitutionalPotdEligibility(stock: {
	symbol?: string | null;
	companyName?: string | null;
	series?: string | null;
	exchange?: string | null;
	marketCapCategory?: string | null;
	marketCapValue?: number | string | null;
}): { eligible: boolean; reason?: string; marketCapCrores: number | null } {
	const sym = (stock.symbol || "").trim().toUpperCase();
	const name = (stock.companyName || "").trim();
	const series = (stock.series || "").trim().toUpperCase();
	const exchange = (stock.exchange || "").trim().toUpperCase();
	const category = (stock.marketCapCategory || "").trim().toLowerCase();
	const marketCapCrores = normalizeMarketCapCrores(stock.marketCapValue);

	if (NON_EQUITY_SYMBOL_REGEX.test(sym) || NON_EQUITY_NAME_REGEX.test(name)) {
		return {
			eligible: false,
			reason: `Non-equity instrument (InvIT/REIT/ETF) '${sym || name}' excluded from listed_stocks`,
			marketCapCrores,
		};
	}
	if (series && BLOCKED_EXCHANGE_SERIES.has(series)) {
		return { eligible: false, reason: `Restricted/SME exchange series '${series}'`, marketCapCrores };
	}
	if (sym.endsWith("-SM") || sym.endsWith("-ST") || sym.endsWith("-BE")) {
		return { eligible: false, reason: `SME/T2T symbol suffix on '${sym}'`, marketCapCrores };
	}
	if (exchange.includes("SME") || exchange.includes("EMERGE")) {
		return { eligible: false, reason: `SME board listing '${exchange}'`, marketCapCrores };
	}
	if (category === "micro cap" || category === "micro_cap" || category === "sme") {
		return { eligible: false, reason: `Micro-cap/SME category '${stock.marketCapCategory}'`, marketCapCrores };
	}
	if (marketCapCrores !== null && marketCapCrores < MIN_INSTITUTIONAL_MARKET_CAP_CRORES) {
		return {
			eligible: false,
			reason: `Market cap ₹${marketCapCrores.toFixed(1)} Cr below ₹${MIN_INSTITUTIONAL_MARKET_CAP_CRORES} Cr institutional floor`,
			marketCapCrores,
		};
	}
	return { eligible: true, marketCapCrores };
}

// ── Macro context cache for AI grounding ─────────────────────────────────────
// Fetched once per generate() run from getDailyMarketBriefLiveSnapshot().
// Shared across all getAIAlphaBoost() calls in the same POTD batch to avoid
// repeated external API calls. TTL matches the GPE in-memory snapshot (5 min).
let _macroContextCache: {
	data: DailyMarketBriefSnapshot | null;
	ts: number;
} = { data: null, ts: 0 };
const MACRO_CONTEXT_CACHE_TTL_MS = 5 * 60 * 1000; // 5 min — matches GPE snapshot TTL
let _macroContextInFlight: Promise<DailyMarketBriefSnapshot | null> | null = null;

/**
 * Fetches or returns cached macro market context from GoldenPricingEngine.
 * Uses in-flight promise deduplication so concurrent score() calls share 1 fetch.
 */
async function getMacroContext(): Promise<DailyMarketBriefSnapshot | null> {
	if (_macroContextCache.data && Date.now() - _macroContextCache.ts < MACRO_CONTEXT_CACHE_TTL_MS) {
		return _macroContextCache.data;
	}
	if (_macroContextInFlight) return _macroContextInFlight;

	_macroContextInFlight = (async () => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			const { getDailyMarketBriefLiveSnapshot } = await import("../golden-pricing/GoldenPricingEngine");
			const snap = await Promise.race([
				getDailyMarketBriefLiveSnapshot("india"),
				new Promise<null>((_, reject) => {
					timer = setTimeout(() => reject(new Error("Macro context timeout")), 800);
				}),
			]);
			_macroContextCache = { data: snap, ts: Date.now() };
			return snap;
		} catch {
			// Negative backoff: cache null briefly (30s) so concurrent calls don't each stall 800ms
			_macroContextCache = { data: null, ts: Date.now() - MACRO_CONTEXT_CACHE_TTL_MS + 30_000 };
			return null;
		} finally {
			if (timer !== undefined) clearTimeout(timer);
			_macroContextInFlight = null;
		}
	})();
	return _macroContextInFlight;
}


const financialMetricsCalculator = new FinancialMetricsCalculator();

// ── Upgrade #8: Sector-median PE map ─────────────────────────────────────────
// Used for relative PE valuation: stock PE vs sector-median PE.
// A stock trading at 30% discount to sector peers = meaningful value signal.
// A stock at 30% premium = expensive relative to peers.
// Source: NSE sector PE data, calibrated annually. Values are rough medians.
const SECTOR_MEDIAN_PE: Record<string, number> = {
	banking_finance:       12,  // Banks trade at lower PE due to book-value focus
	information_technology: 28, // IT sector commands premium for growth + dollar earnings
	healthcare_pharma:     30,  // Pharma has high PE due to R&D and patent moats
	auto_infra:            22,  // Cyclical — moderate PE; infrastructure is PE-intensive
	fmcg_consumer:         48,  // FMCG commands very high PE for predictable earnings
};

/**
 * AI Alpha boost cache: keyed by symbol, stores the last AI conviction score (0-20)
 * for up to CACHE_TTL_MS milliseconds to avoid repeated Gemini calls per run.
 */
const _aiAlphaCache = new Map<string, { score: number; ts: number }>();
const AI_ALPHA_CACHE_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

// ── Fix D: Gemini quota circuit breaker ───────────────────────────────────────
// After CIRCUIT_FAIL_THRESHOLD consecutive quota/rate-limit errors within
// CIRCUIT_WINDOW_MS, the circuit opens and all AI alpha calls skip Gemini
// entirely for CIRCUIT_COOLDOWN_MS (15 min). This prevents 40-symbol pre-warm
// from exhausting Gemini quota at 9 AM IST and ensures quant score still runs.
const _geminiCircuit = {
	failures: 0,           // consecutive quota-error count
	openAt: 0,             // timestamp when circuit opened (0 = closed)
	lastFailureAt: 0,      // timestamp of most recent failure
};
const CIRCUIT_FAIL_THRESHOLD = 3;
const CIRCUIT_WINDOW_MS = 5 * 60 * 1000;   // 5-min window for consecutive failures
const CIRCUIT_COOLDOWN_MS = 15 * 60 * 1000; // 15-min cooldown once open

/** Returns true if the circuit is OPEN (Gemini calls should be skipped). */
function isGeminiCircuitOpen(): boolean {
	if (_geminiCircuit.openAt === 0) return false;
	if (Date.now() - _geminiCircuit.openAt > CIRCUIT_COOLDOWN_MS) {
		// Auto-reset after cooldown
		_geminiCircuit.failures = 0;
		_geminiCircuit.openAt = 0;
		_geminiCircuit.lastFailureAt = 0;
		return false;
	}
	return true;
}

/** Called on every Gemini quota/rate-limit error. Opens the circuit after threshold. */
function recordGeminiFailure(): void {
	const now = Date.now();
	// Reset counter if last failure was more than CIRCUIT_WINDOW_MS ago
	if (now - _geminiCircuit.lastFailureAt > CIRCUIT_WINDOW_MS) {
		_geminiCircuit.failures = 0;
	}
	_geminiCircuit.failures++;
	_geminiCircuit.lastFailureAt = now;
	if (_geminiCircuit.failures >= CIRCUIT_FAIL_THRESHOLD && _geminiCircuit.openAt === 0) {
		_geminiCircuit.openAt = now;
		// Use process.stderr to avoid circular logger import issues at module level
		process.stderr.write(
			`[StockStrategy] Gemini circuit OPENED after ${CIRCUIT_FAIL_THRESHOLD} consecutive quota errors. ` +
			`Quant-only mode for ${CIRCUIT_COOLDOWN_MS / 60000} min.\n`,
		);
	}
}

/** Called on a successful Gemini response — resets the failure counter. */
function recordGeminiSuccess(): void {
	_geminiCircuit.failures = 0;
	_geminiCircuit.lastFailureAt = 0;
}

// ── Fix 5: Nifty 50 1Y return cache ──────────────────────────────────────────
// Used for relative momentum scoring: stock 1Y return − Nifty 1Y return.
// Refreshed once per day via Yahoo Finance v8 (no API key, no rate limit).
// Falls back to a calibrated 15% if fetch fails.
let _nifty1YCache: { value: number | null; ts: number } = { value: null, ts: 0 };
let _nifty1YRefreshInFlight = false;
const NIFTY_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Returns the Nifty 50 trailing 1-year return (as a percentage).
 * Uses an in-flight guard so cold/expired cache never triggers concurrent Yahoo requests.
 */
function getNifty1YReturn(): number | null {
	if (
		_nifty1YCache.value !== null &&
		Date.now() - _nifty1YCache.ts < NIFTY_CACHE_TTL_MS
	) {
		return _nifty1YCache.value;
	}
	if (process.env.NODE_ENV === "test" || process.env.VITEST) {
		return _nifty1YCache.value ?? 15;
	}
	if (!_nifty1YRefreshInFlight) {
		_nifty1YRefreshInFlight = true;
		void (async () => {
			try {
				const url =
					"https://query1.finance.yahoo.com/v8/finance/chart/%5ENSEI?range=1y&interval=1mo";
				const res = await fetch(url, {
					headers: { "User-Agent": "Mozilla/5.0" },
					signal: AbortSignal.timeout(5000),
				});
				if (!res.ok) return;
				const json = await res.json();
				const closes: number[] =
					json?.chart?.result?.[0]?.indicators?.adjclose?.[0]?.adjclose ?? [];
				if (closes.length >= 2) {
					const first = closes.find((c) => c != null);
					const last = closes.findLast((c) => c != null);
					if (first && last && first > 0) {
						const ret1Y = ((last - first) / first) * 100;
						_nifty1YCache = { value: Math.round(ret1Y * 10) / 10, ts: Date.now() };
						logger.debug(`[StockStrategy] Nifty 1Y return refreshed: ${_nifty1YCache.value}%`);
					}
				}
			} catch {
				// Non-fatal — back off 10 min before retrying
				_nifty1YCache = { value: _nifty1YCache.value ?? 15, ts: Date.now() - NIFTY_CACHE_TTL_MS + 10 * 60 * 1000 };
			} finally {
				_nifty1YRefreshInFlight = false;
			}
		})();
	}
	return _nifty1YCache.value ?? 15; // 15% = approximate long-run Nifty avg
}

// ── Fix 6: Earnings calendar exclusion cache ──────────────────────────────────
// Per-symbol cache: true = has board meeting (results) in next N days.
const _earningsBlacklist = new Map<string, { hasEarnings: boolean; ts: number }>();
const EARNINGS_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

/**
 * Returns true if the stock has a board meeting to discuss quarterly results
 * within the next `daysAhead` calendar days.
 * Non-fatal: returns false on any error so the pick generation continues.
 *
 * @param symbol  NSE ticker symbol
 * @param daysAhead  Look-forward window (default 3)
 */
async function hasEarningsInNextNDays(
	symbol: string,
	daysAhead = 3,
): Promise<boolean> {
	const cached = _earningsBlacklist.get(symbol);
	if (cached && Date.now() - cached.ts < EARNINGS_CACHE_TTL_MS) {
		return cached.hasEarnings;
	}
	try {
		// Lightweight NSE board-meetings check using the exported NseIndiaProvider instance
		const { nseIndiaProviderInstance } = await import("../market-movers-cache");
		const boardMeetings = await nseIndiaProviderInstance.fetchBoardMeetings(symbol);
		const today = new Date();
		const cutoff = new Date(today);
		cutoff.setDate(cutoff.getDate() + daysAhead);
		const todayStr = today.toISOString().split("T")[0];
		const cutoffStr = cutoff.toISOString().split("T")[0];

		const hasEarnings = boardMeetings.some((m: any) => {
			const mtgDate = m.meetingDate ?? "";
			const purpose = (m.purpose ?? "").toLowerCase();
			// Match only results / financial results meetings — not AGMs or dividend meetings
			const isResultsMeeting =
				purpose.includes("result") ||
				purpose.includes("financial") ||
				purpose.includes("quarterly");
			return isResultsMeeting && mtgDate >= todayStr && mtgDate <= cutoffStr;
		});

		_earningsBlacklist.set(symbol, { hasEarnings, ts: Date.now() });
		return hasEarnings;
	} catch {
		return false; // non-fatal
	}
}

// ── Broad-sector taxonomy ─────────────────────────────────────────────────────
// Maps 5 investor-friendly broad sectors to the keyword patterns found in the
// `sector` and `broad_sector` columns of listed_stocks (185 granular values).
export const BROAD_SECTORS = [
	{
		id: "banking_finance",
		label: "Banking & Finance",
		icon: "🏦",
		color: "#3B82F6",
		keywords: [
			"bank",
			"finance",
			"financial",
			"nbfc",
			"insurance",
			"capital",
			"invest",
			"brokerage",
			"microfinance",
			"housing finance",
		],
	},
	{
		id: "information_technology",
		label: "Information Technology",
		icon: "💻",
		color: "#8B5CF6",
		keywords: [
			"it ",
			"software",
			"technology",
			"tech",
			"digital",
			"saas",
			"computer",
			"data",
			"internet",
			"semiconductor",
			"telecom",
		],
	},
	{
		id: "healthcare_pharma",
		label: "Healthcare & Pharma",
		icon: "💊",
		color: "#10B981",
		keywords: [
			"pharma",
			"health",
			"medical",
			"hospital",
			"biotech",
			"diagnostics",
			"drug",
			"healthcare",
			"life science",
		],
	},
	{
		id: "auto_infra",
		label: "Auto & Capital Goods",
		icon: "🏭",
		color: "#F59E0B",
		keywords: [
			"auto",
			"automobile",
			"vehicle",
			"infrastructure",
			"capital good",
			"engineering",
			"construction",
			"cement",
			"steel",
			"metal",
			"energy",
			"power",
			"oil",
			"gas",
			"mining",
			"realty",
			"real estate",
		],
	},
	{
		id: "fmcg_consumer",
		label: "FMCG & Consumer",
		icon: "🛒",
		color: "#EF4444",
		keywords: [
			"fmcg",
			"consumer",
			"retail",
			"food",
			"beverage",
			"textile",
			"apparel",
			"media",
			"entertainment",
			"hotel",
			"hospitality",
			"agri",
			"agriculture",
			"chemical",
		],
	},
] as const;

export type BroadSectorId = (typeof BROAD_SECTORS)[number]["id"];

/**
 * Maps a granular NSE/BSE sector string to one of the 5 broad sector IDs.
 * Falls back to the last sector (FMCG/Consumer) if no keyword matches.
 */
export function mapToBroadSector(
	sector: string | null | undefined,
): BroadSectorId {
	if (!sector) return "fmcg_consumer";
	const lower = sector.toLowerCase();
	for (const bs of BROAD_SECTORS) {
		if (bs.keywords.some((kw) => lower.includes(kw))) return bs.id;
	}
	return "fmcg_consumer"; // catch-all
}

/**
 * Simple concurrency limiter — runs `tasks` with at most `concurrency` running
 * simultaneously. Replaces p-limit without adding a dependency.
 * @param tasks  Array of async thunks (() => Promise<T>)
 * @param concurrency  Max parallel executions
 */
async function runConcurrent<T>(
	tasks: Array<() => Promise<T>>,
	concurrency: number,
): Promise<T[]> {
	const results: T[] = new Array(tasks.length);
	let index = 0;

	async function worker(): Promise<void> {
		while (index < tasks.length) {
			const i = index++;
			results[i] = await tasks[i]();
		}
	}

	const workers = Array.from(
		{ length: Math.min(concurrency, tasks.length) },
		worker,
	);
	await Promise.all(workers);
	return results;
}

/** Cached flag: undefined = unchecked, true = has rows, false = empty table */
let _metricsTableHasData: boolean | undefined;
let _metricsTableCheckedAt = 0;

// ── Phase 3: Weight override cache ─────────────────────────────────────────────
// Reads pick_scoring_weight_overrides from adminSettings (written by outcome-analyzer).
// Delegates to shared multi-asset 5m TTL + distributedCache override loader.
async function _getWeightOverrides(): Promise<Record<string, number>> {
	return warmSignalWeightOverrides();
}

export class StockStrategy extends BaseStrategy {
	category: PickCategory = "listed_stocks";

	/**
	 * Generates one pick per broad sector (up to 5).
	 * Returns an array so the caller (pick-of-the-day-service) can governance-gate each independently.
	 *
	 * @param context - Scheduler context including today's date, market regime, and recently-picked IDs.
	 * @returns Array of DailyPickData (may be empty on failure), or null on hard error.
	 */
	async generate(context: StrategyContext): Promise<DailyPickData[] | null> {
		try {
			const results: DailyPickData[] = [];
			const usedIds = new Set<string>(context.recentIds ?? []);

			// ── Fix 1 (BUG-2): 3-day broad-sector dedup with max-3 cap ──────────────
			// Reads previous 3 days' picks to prevent 3-day-in-a-row sector repetition.
			// Cap: at most 3 sectors excluded — always leaves ≥2 fresh sectors available
			// regardless of historical pattern, so the engine never self-blocks.
			const recentBroadSectors = new Set<string>();
			try {
				const { dailyPicks } = await import("@shared/schema");
				const { gte, lt, eq } = await import("drizzle-orm");
				const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
				const todayIST = new Date(Date.now() + IST_OFFSET_MS).toISOString().split("T")[0];
				// 3-day rolling window (was 2-day — after 2 days ALL 5 sectors were excluded)
				const threeDaysAgoIST = new Date(Date.now() + IST_OFFSET_MS - 3 * 24 * 60 * 60 * 1000)
					.toISOString().split("T")[0];
				const recentPicks = await db
					.select({ keyMetrics: dailyPicks.keyMetrics })
					.from(dailyPicks)
					.where(
						and(
							eq(dailyPicks.category, "listed_stocks"),
							gte(dailyPicks.recoDate, threeDaysAgoIST),
							lt(dailyPicks.recoDate, todayIST),
						),
					);
				const rawSectors = new Set<string>();
				for (const p of recentPicks) {
					const km = p.keyMetrics as Record<string, any> | null;
					if (km?.broadSector) rawSectors.add(String(km.broadSector));
				}
				// Cap: exclude at most 1 sector (from yesterday) so at least 4 sectors always remain active
				const SECTOR_EXCLUSION_CAP = 1;
				for (const s of rawSectors) {
					if (recentBroadSectors.size >= SECTOR_EXCLUSION_CAP) break;
					recentBroadSectors.add(s);
				}
				if (recentBroadSectors.size > 0) {
					logger.info(
						`[StockStrategy] De-prioritizing ${recentBroadSectors.size} recently-used broad sector(s) ` +
						`(cap ${SECTOR_EXCLUSION_CAP}): ${[...recentBroadSectors].join(", ")}`,
					);
				}
			} catch {
				// Non-fatal — proceed without sector dedup
			}

			// ── #7: FII/DII Sector Rotation Signal ─────────────────────────────────────────
			// Fetch today's FII/DII flow once and reorder sectors by FII priority.
			// RISK_ON days (FII net buyer): Banking, IT, Auto tried first.
			// RISK_OFF days (FII net seller): Pharma, FMCG tried first.
			// Non-fatal: null signal falls back to neutral ordering (unchanged behaviour).
			let fiiSignal: FIISectorSignal | null = null;
			try {
				fiiSignal = await fetchFIISectorSignal();
				if (fiiSignal) {
					logger.info(
						`[StockStrategy] #7 FII sector signal: ${fiiSignal.sentiment} ` +
						`(FII ₹${fiiSignal.fiiNetCr.toFixed(0)}Cr, DII ₹${fiiSignal.diiNetCr.toFixed(0)}Cr). ` +
						`Priority: ${fiiSignal.priorityOrder.join(" → ")}`,
					);
				}
			} catch { /* non-fatal */ }

			const orderedSectors = reorderBroadSectorsByFII(BROAD_SECTORS, fiiSignal);
			const cmcbSnap = centralMacroContextBus.getSynchronousSnapshot();
			const regimeAdj = computeRegimeAdjustedCategoryThreshold({
				category: "listed_stocks",
				baseThreshold: context.minThreshold ?? SCORER_MIN_THRESHOLD,
				domesticScore: cmcbSnap.isDegraded ? null : cmcbSnap.domesticScore,
				domesticRegime: cmcbSnap.isDegraded ? null : cmcbSnap.domesticRegime,
			});
			const effectiveContext: StrategyContext =
				regimeAdj.regimeDeltaPts !== 0
					? { ...context, minThreshold: regimeAdj.effectiveThreshold }
					: context;
			if (regimeAdj.regimeDeltaPts !== 0) {
				logger.info(`[StockStrategy] Domestic regime threshold adjustment: ${regimeAdj.reason}`, {
					event: "STOCK_STRATEGY_REGIME_THRESHOLD_ADJ",
					baseThreshold: context.minThreshold ?? SCORER_MIN_THRESHOLD,
					effectiveThreshold: regimeAdj.effectiveThreshold,
					suppressTier2Relaxation: regimeAdj.suppressTier2Relaxation,
				});
			}

			const totalSectors = orderedSectors.length;
			let intradayCount = 0;
			let ultraShortCount = 0;
			let shortTermCount = 0;
			let mediumTermCount = 0;
			// Evaluate eligible broad sectors with bounded concurrency (3) instead of 1-by-1 sequentially
			// (cuts listed_stocks wall-clock runtime ~3x from ~40s to ~14s while preserving deterministic sector priority order).
			const eligibleSectors: typeof orderedSectors = [];
			for (const broadSector of orderedSectors) {
				if (recentBroadSectors.has(broadSector.id)) {
					logger.info(`[StockStrategy] BUG-2 fix: skipping ${broadSector.label} (in 3-day dedup set)`);
					continue;
				}
				eligibleSectors.push(broadSector);
			}

			const sectorOutputs = new Array<DailyPickData | null>(eligibleSectors.length).fill(null);
			let nextSectorIdx = 0;
			const sectorConcurrency = Math.min(3, Math.max(1, eligibleSectors.length));
			await Promise.all(
				Array.from({ length: sectorConcurrency }, async () => {
					while (true) {
						const idx = nextSectorIdx++;
						if (idx >= eligibleSectors.length) break;
						const broadSector = eligibleSectors[idx];
						try {
							// Snapshot usedIds so concurrent sector scans don't mutate a shared Set mid-flight;
							// cross-sector symbol deduplication is enforced deterministically below.
							const pick = await this.pickBestForSector(
								broadSector,
								effectiveContext,
								new Set(usedIds),
								fiiSignal,
								idx,
								0,
								0,
								0,
								0,
							);
							sectorOutputs[idx] = pick;
						} catch (sectorErr) {
							logger.warn(
								`[StockStrategy] Failed to pick for sector ${broadSector.label}: ${sectorErr instanceof Error ? sectorErr.message : String(sectorErr)}`,
							);
						}
					}
				}),
			);

			for (const pick of sectorOutputs) {
				if (!pick) continue;
				const symUpper = (pick.symbol || "").toUpperCase();
				const nameLower = (pick.instrumentName || "").toLowerCase().trim();
				if (
					(pick.instrumentId && usedIds.has(pick.instrumentId)) ||
					(symUpper && usedIds.has(symUpper)) ||
					(nameLower && usedIds.has(nameLower))
				) {
					continue;
				}
				results.push(pick);
				if (pick.timeHorizon === "intraday") {
					intradayCount++;
				} else if (pick.timeHorizon === "ultra_short_term") {
					ultraShortCount++;
				} else if (pick.timeHorizon === "short_term") {
					shortTermCount++;
				} else {
					mediumTermCount++;
				}
				if (pick.instrumentId) usedIds.add(pick.instrumentId);
				if (pick.symbol) {
					usedIds.add(pick.symbol);
					usedIds.add(pick.symbol.toLowerCase());
					usedIds.add(symUpper);
				}
				if (pick.instrumentName) {
					usedIds.add(pick.instrumentName);
					usedIds.add(nameLower);
				}
			}

			// If fewer than 3 picks generated, backfill from previously skipped sectors
			if (results.length < 3 && recentBroadSectors.size > 0) {
				logger.info(
					`[StockStrategy] Backfill trigger: only ${results.length} picks generated. Evaluating previously de-duplicated sector(s)...`,
				);
				for (const broadSector of orderedSectors) {
					if (results.length >= 5) break;
					if (results.some((r) => (r.keyMetrics as any)?.broadSector === broadSector.id)) continue;
					try {
						const pick = await this.pickBestForSector(
							broadSector,
							effectiveContext,
							usedIds,
							fiiSignal,
							results.length,
							shortTermCount,
							mediumTermCount,
							intradayCount,
							ultraShortCount,
						);
						if (pick) {
							results.push(pick);
							if (pick.instrumentId) usedIds.add(pick.instrumentId);
							if (pick.symbol) usedIds.add(pick.symbol.toUpperCase());
						}
					} catch (backfillErr: any) {
						logger.warn(`[StockStrategy] Backfill error for ${broadSector.label}:`, backfillErr?.message);
					}
				}
			}

			// Tier-2 Blue-Chip Sector Pass: if all sectors produced 0 picks under strict calibrated threshold (e.g. 47)
			// due to opening gap slippage or overvaluation vetoes on top scorers, run a second pass with a calibrated
			// Good-tier floor (score >= 44) while still enforcing 100% of Gate 7/10/11/UICS institutional guardrails.
			if (results.length === 0 && !regimeAdj.suppressTier2Relaxation) {
				const tier2Threshold = Math.max((context.minThreshold ?? SCORER_MIN_THRESHOLD) - 3, 35);
				logger.info(
					`[StockStrategy] All sectors returned 0 at primary threshold — running Tier-2 Blue-Chip sector pass (minThreshold=${tier2Threshold})`,
				);
				const tier2Context: StrategyContext = { ...context, minThreshold: tier2Threshold };
				for (const broadSector of orderedSectors) {
					if (results.length >= 3) break;
					try {
						const pick = await this.pickBestForSector(
							broadSector,
							tier2Context,
							usedIds,
							fiiSignal,
							results.length,
							shortTermCount,
							mediumTermCount,
							intradayCount,
							ultraShortCount,
						);
						if (pick) {
							results.push(pick);
							if (pick.instrumentId) usedIds.add(pick.instrumentId);
							if (pick.symbol) usedIds.add(pick.symbol.toUpperCase());
						}
					} catch (t2Err: any) {
						logger.warn(`[StockStrategy] Tier-2 sector pass error for ${broadSector.label}:`, t2Err?.message);
					}
				}
			}

			if (results.length === 0) {
				logger.warn(
					"[StockStrategy] No sector picks generated — all sectors failed or were empty",
				);
				// ── Cross-sector fallback: pick best available stock without sector filter ──
				// This guarantees at least one stock pick per day even when AI is unavailable.
				try {
					const fallbackPick = await this.pickBestStockFallback(context);
					if (fallbackPick) {
						try {
							if (fallbackPick.symbol) {
								const { volatilityPositionSizingEngine } = await import("./volatility-position-sizing");
								const fbKm = (fallbackPick.keyMetrics ?? {}) as Record<string, any>;
								const fbAdv = typeof fbKm.averageVolume === "number" && fbKm.averageVolume > 0 ? fbKm.averageVolume : null;
								const fbBeta = typeof fbKm.beta === "number" && fbKm.beta > 0 ? fbKm.beta : null;
								fbKm.positionSizing = volatilityPositionSizingEngine.calculateSizing(
									fallbackPick.symbol,
									fallbackPick.recoPrice,
									fallbackPick.stoplossPrice,
									fbAdv,
									fbBeta,
								);
								fallbackPick.keyMetrics = fbKm;
							}
						} catch { /* non-fatal */ }
						logger.info(
							`[StockStrategy] Fallback pick: ${fallbackPick.symbol} (${fallbackPick.sectorCategory})`,
						);
						return [fallbackPick];
					}
				} catch (fallbackErr) {
					logger.error("[StockStrategy] Fallback also failed:", fallbackErr instanceof Error ? fallbackErr : new Error(String(fallbackErr)));
				}
				return null;
			}

			// Institutional Volatility Position Sizing Enrichment (pass real ADV & Beta, never annualized volatility)
			try {
				const { volatilityPositionSizingEngine } = await import("./volatility-position-sizing");
				for (const p of results) {
					if (!p.symbol) continue;
					const km = (p.keyMetrics ?? {}) as Record<string, any>;
					const avgDailyVol = typeof km.averageVolume === "number" && km.averageVolume > 0 ? km.averageVolume : null;
					const stockBeta = typeof km.beta === "number" && km.beta > 0 ? km.beta : null;
					km.positionSizing = volatilityPositionSizingEngine.calculateSizing(
						p.symbol,
						p.recoPrice,
						p.stoplossPrice,
						avgDailyVol,
						stockBeta,
					);
					p.keyMetrics = km;
				}
			} catch { /* non-fatal */ }

			logger.info(
				`[StockStrategy] Generated ${results.length} sector picks: ${results.map((p) => `${p.sectorCategory} → ${p.symbol}`).join(", ")}`,
			);
			return results;
		} catch (error) {
			logger.error("[StockStrategy] Fatal error:", error instanceof Error ? error : new Error(String(error)));
			return null;
		}
	}

	/**
	 * deriveStockTimeHorizon - FASP-AI Quantitative Horizon Determination
	 * Classifies equity picks dynamically into 'intraday', 'ultra_short_term', 'short_term', or 'medium_term':
	 * 1. Intraday (1 day): High intraday breakout momentum (RSI >= 65 or Volatility > 28%)
	 * 2. Ultra Short Term (7 days): Weekly momentum swing (RSI 58-65 or mid/small momentum, Volatility > 22%)
	 * 3. Short Term (30 days): Tactical swing continuation (RSI 50-58 or mid/small caps)
	 * 4. Medium Term (90 days): Large-cap steady fundamental compounders (low volatility <= 18%, ROIC >= 15%)
	 * 5. Batch balance enforcer ensures balanced distribution across all horizons daily.
	 *
	 * GUARD RAIL: Intraday calls CANNOT be generated on market holidays or weekends.
	 * If the recommendation date is not an NSE trading day, intraday calls are automatically
	 * converted to 'ultra_short_term' (weekly swing) or 'short_term' (tactical swing).
	 */
	protected deriveStockTimeHorizon(params: {
		stock: any;
		volatility: number;
		rsi: number | null;
		roic: number | null;
		existingCount?: number;
		shortTermCount?: number;
		mediumTermCount?: number;
		intradayCount?: number;
		ultraShortCount?: number;
		today?: string;
	}): {
		timeHorizon: "intraday" | "ultra_short_term" | "short_term" | "medium_term";
		validityDays: number;
	} {
		const {
			stock,
			volatility,
			rsi,
			roic,
			existingCount = 0,
			shortTermCount = 0,
			mediumTermCount = 0,
			intradayCount = 0,
			ultraShortCount = 0,
			today,
		} = params;

		// ── Market Holiday Guard Rail ──────────────────────────────────────────
		// Intraday calls CANNOT be generated on market holidays or weekends.
		// On non-trading days, positions cannot be squared off intraday.
		const isMarketTradingDay = today
			? marketHolidayService.isTradingDay(today, "NSE")
			: marketHolidayService.isTradingDay(new Date(), "NSE");

		// ── Guardrail 1: Session Timing Window (09:15 – 12:30 IST) ────────────
		// Intraday positions must be initiated before 12:30 PM IST to leave sufficient
		// session run-time before 15:15–15:25 CAS auto-square-off.
		const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
		const nowIST = new Date(Date.now() + IST_OFFSET_MS);
		const currentHourIST = nowIST.getUTCHours();
		const currentMinIST = nowIST.getUTCMinutes();
		const isBeforeIntradayCutoff =
			currentHourIST < 12 || (currentHourIST === 12 && currentMinIST <= 30);

		// ── Guardrail 2: Market Cap & Liquidity Floor ─────────────────────────
		// Intraday calls are restricted to Large and high-liquidity Mid Caps.
		// Small Caps and Micro Caps are barred from intraday due to circuit risk and MIS non-marginability.
		const isSmallOrMicro = Boolean(
			stock.marketCap && /small|micro/i.test(stock.marketCap),
		);
		const avgVol = Number(stock.averageVolume ?? 0);
		const hasIntradayLiquidity = !isSmallOrMicro && (avgVol === 0 || avgVol >= 100000);

		// ── Guardrail 3: Whipsaw & Overextended Surge Protection ──────────────
		// Annualized volatility > 40% or existing intraday gain >= +3.5% indicates
		// overextension or high binary risk (earnings/news). Barred from intraday initiation.
		const dayChange = Math.abs(Number(stock.dayChangePercent ?? 0));
		const isExcessiveRisk = volatility > 40 || dayChange >= 3.5;

		const canTradeIntraday =
			isMarketTradingDay &&
			isBeforeIntradayCutoff &&
			hasIntradayLiquidity &&
			!isExcessiveRisk;

		const rsiVal = rsi ?? 50;
		const isIntradayMomentum = rsiVal >= 65 || volatility > 28;
		const isUltraShortMomentum =
			(rsiVal >= 58 && rsiVal < 65) || (volatility > 22 && volatility <= 28);
		const isHighMomentum = rsiVal >= 52 && rsiVal <= 72;
		const isHighVol = volatility > 20;
		const isMidSmall = Boolean(
			stock.marketCap && /mid|small/i.test(stock.marketCap),
		);
		const isLargeCapSteady = Boolean(
			stock.marketCap &&
				/large/i.test(stock.marketCap) &&
				volatility <= 18 &&
				(roic != null ? roic >= 15 : true),
		);

		// 1. Extreme Intraday Breakout / Volatility Surge (same-day validity, auto-square-off at 3:25 PM IST)
		// GUARD RAIL: Strictly enforce all intraday eligibility criteria
		if (intradayCount === 0 && (isIntradayMomentum || (isMidSmall && volatility > 25 && !isSmallOrMicro))) {
			if (canTradeIntraday) {
				return { timeHorizon: "intraday", validityDays: 0 };
			}
			// Non-eligible fallback: Weekly momentum swing instead of intraday
			return { timeHorizon: "ultra_short_term", validityDays: 7 };
		}

		// 2. Ultra Short Term Weekly Swing (7 days validity)
		if (ultraShortCount === 0 && (isUltraShortMomentum || (isMidSmall && isHighMomentum))) {
			return { timeHorizon: "ultra_short_term", validityDays: 7 };
		}

		// 3. Large-cap compounder -> medium_term (90 days validity)
		if (isLargeCapSteady && !isHighVol) {
			return { timeHorizon: "medium_term", validityDays: 90 };
		}

		// 4. Batch balance enforcer across daily sector picks
		if (intradayCount === 0 && existingCount % 4 === 1 && !isLargeCapSteady) {
			if (canTradeIntraday) {
				return { timeHorizon: "intraday", validityDays: 0 };
			}
			return { timeHorizon: "short_term", validityDays: 30 };
		}
		if (ultraShortCount === 0 && existingCount % 4 === 2) {
			return { timeHorizon: "ultra_short_term", validityDays: 7 };
		}
		if (mediumTermCount > shortTermCount && (isHighMomentum || isHighVol || isMidSmall)) {
			return { timeHorizon: "short_term", validityDays: 30 };
		}
		if (shortTermCount > mediumTermCount && isLargeCapSteady) {
			return { timeHorizon: "medium_term", validityDays: 90 };
		}

		// 5. Tactical swing -> short_term (30 days validity)
		if (isHighMomentum || isMidSmall || isHighVol) {
			return { timeHorizon: "short_term", validityDays: 30 };
		}

		// 6. Balanced cyclical assignment for neutral indicators
		// On non-trading days (holidays/weekends), remove "intraday" from the cycle entirely
		const horizonCycle: Array<"intraday" | "ultra_short_term" | "short_term" | "medium_term"> = isMarketTradingDay
			? ["short_term", "intraday", "ultra_short_term", "medium_term"]
			: ["short_term", "ultra_short_term", "short_term", "medium_term"];
		const timeHorizon = horizonCycle[existingCount % horizonCycle.length];
		const validityMap = {
			intraday: 0,
			ultra_short_term: 7,
			short_term: 30,
			medium_term: 90,
		};

		// Final safety assertion: never emit intraday on non-trading days
		if (!isMarketTradingDay && timeHorizon === "intraday") {
			logger.warn(
				`[StockStrategy] Market holiday guard rail triggered: suppressed intraday call for ${stock?.symbol || "equity"} on ${today || "today"} (market closed). Converted to ultra_short_term.`,
			);
			return { timeHorizon: "ultra_short_term", validityDays: 7 };
		}

		return { timeHorizon, validityDays: validityMap[timeHorizon] };
	}

	/**
	 * Verify candidate alignment against Research Note recommendation engine.
	 * Cross-engine consensus rule: Stocks rated 'SELL' or 'STRONG SELL' or with score < 45
	 * are quarantined and cannot be selected as BUY picks.
	 */
	private async verifyResearchConsensus(
		stock: typeof listedStocks.$inferSelect,
		enriched: EnrichedStockSnapshot | null,
		currentPrice: number,
		targetPrice: number,
		candidateScore?: number,
		candidateRawQuantScore?: number,
		candidateQualityTier?: "Premium" | "Strong" | "Good" | "Weak",
	): Promise<{ allowed: boolean; rating: string; score: number; reason: string }> {
		try {
			const sym = (stock.symbol ?? "").toUpperCase();
			if (!sym) return { allowed: true, rating: "UNKNOWN", score: 50, reason: "No symbol" };

			// Fast check: is this symbol already quarantined in UICS?
			const buyCheck = await unifiedInstrumentConsensusService.isBuyAllowed(sym);
			if (!buyCheck.allowed) {
				return {
					allowed: false,
					rating: buyCheck.primaryRating || "SELL",
					score: buyCheck.compositeScore || 30,
					reason: buyCheck.reason || "Quarantined by Unified Instrument Consensus Service",
				};
			}

			// Fetch fundamentals from Research dataService (DB-first with 15-min cache)
			const fData = await getFinancialData(sym).catch(() => null);

			const pe = fData?.pe ?? (stock.peRatio ? Number.parseFloat(stock.peRatio) : enriched?.fundamentals?.peRatio ?? null);
			const roe = fData?.roe ?? (stock.roe ? Number.parseFloat(stock.roe) / (Number.parseFloat(stock.roe) > 1 ? 100 : 1) : enriched?.fundamentals?.roe ? enriched.fundamentals.roe / (enriched.fundamentals.roe > 1 ? 100 : 1) : null);
			const debtToEquity = fData?.debtToEquity ?? enriched?.fundamentals?.debtToEquity ?? null;
			const revenueGrowth = fData?.revenueGrowth ?? (enriched?.growth?.revenueGrowth ? enriched.growth.revenueGrowth / (enriched.growth.revenueGrowth > 1 ? 100 : 1) : null);
			const earningsGrowth = fData?.earningsGrowth ?? (enriched?.growth?.epsGrowth ? enriched.growth.epsGrowth / (enriched.growth.epsGrowth > 1 ? 100 : 1) : null);

			const weekHigh = fData?.fiftyTwoWeekHigh ?? (stock.weekHigh52 ? Number.parseFloat(stock.weekHigh52) : null);
			const weekLow = fData?.fiftyTwoWeekLow ?? (stock.weekLow52 ? Number.parseFloat(stock.weekLow52) : null);

			const momScore = momentumSignal(currentPrice, weekHigh, weekLow);
			const targetUpside = priceToTargetUpside(currentPrice, fData?.targetMeanPrice ?? targetPrice);

			const ratingResult = computeRating({
				pe,
				roe,
				debtToEquity,
				revenueGrowth,
				earningsGrowth,
				momentumScore: momScore,
				upsidePotential: targetUpside,
			});

			// Register & evaluate via Unified Instrument Consensus Service (Zero Redis, Postgres-backed)
			const evaluation = await unifiedInstrumentConsensusService.evaluateConsensus({
				symbol: sym,
				isin: stock.isin || undefined,
				instrumentName: stock.companyName || sym,
				signals: {
					research: {
						rating: ratingResult.rating,
						score: ratingResult.score,
						rationale: ratingResult.rationale,
						updatedAt: new Date().toISOString(),
					},
					picks: candidateScore !== undefined ? {
						score: candidateScore,
						rawQuantScore: candidateRawQuantScore ?? Math.min(100, Math.round((candidateScore / 120) * 100)),
						qualityTier: candidateQualityTier ?? "Good",
						updatedAt: new Date().toISOString(),
					} : null,
				},
				source: "stock_strategy",
			});

			return {
				allowed: evaluation.allowedForBuy,
				rating: evaluation.primaryRating,
				score: evaluation.compositeScore,
				reason: evaluation.rejectionReason || ratingResult.rationale,
			};
		} catch (err: unknown) {
			logger.warn(`[StockStrategy] verifyResearchConsensus error for ${stock.symbol}:`, {
				error: err instanceof Error ? err.message : String(err),
			});
			return { allowed: true, rating: "BYPASS", score: 50, reason: "Error in check" };
		}
	}

	/**
	 * Picks the single best stock for a given broad sector.
	 * Fetches up to 8 candidates, scores them, returns the top scorer.
	 *
	 * @param broadSector - One of the 5 BROAD_SECTORS definitions.
	 * @param context     - Strategy context (today, recentIds, service).
	 * @param usedIds     - Already-selected stock IDs to exclude (cross-sector dedup).
	 * @param fiiSignal   - Today's FII/DII sector signal (can be null — degrades gracefully).
	 * @param existingCount - Current count of generated picks in this batch.
	 * @param shortTermCount - Count of short_term picks already generated.
	 * @param mediumTermCount - Count of medium_term picks already generated.
	 * @param intradayCount - Count of intraday picks already generated.
	 * @param ultraShortCount - Count of ultra_short_term picks already generated.
	 * @returns A DailyPickData for the best stock in this sector, or null if none qualify.
	 */
	private async pickBestForSector(
		broadSector: (typeof BROAD_SECTORS)[number],
		context: StrategyContext,
		usedIds: Set<string>,
		fiiSignal: FIISectorSignal | null = null,
		existingCount = 0,
		shortTermCount = 0,
		mediumTermCount = 0,
		intradayCount = 0,
		ultraShortCount = 0,
	): Promise<DailyPickData | null> {
		// Build keyword filter — match any of the sector's keywords in the sector column
		const sectorConditions = broadSector.keywords.map((kw) =>
			ilike(listedStocks.sector, `%${kw}%`),
		);
		const broadSectorConditions = broadSector.keywords.map((kw) =>
			ilike(listedStocks.broadSector, `%${kw}%`),
		);

		// ── Dual-Track Candidate Pool ──────────────────────────────────────────────
		// Track A: Institutional Quality Core (Large & Mid Caps by Market Cap, limit 30)
		// Track B: Early Breakout & Momentum Leaders (High-volume & 1M momentum, limit 20)
		// Merging Track A + B ensures emerging breakout mid/small-caps with strong institutional
		// turnover are not crowded out by large-cap market capitalization rankings alone.
		const baseSectorFilter = or(or(...sectorConditions), or(...broadSectorConditions));
		const baseWhere = and(
			eq(listedStocks.isPublished, true),
			sql`${listedStocks.currentPrice} IS NOT NULL`,
			sql`CAST(${listedStocks.currentPrice} AS DECIMAL) > 50`,
			// Circuit breaker filter: Exclude stocks locked at lower or upper circuit (unfillable execution)
			sql`(
				${listedStocks.dayChangePercent} IS NULL
				OR (
					CAST(${listedStocks.dayChangePercent} AS DECIMAL) > -9.5
					AND CAST(${listedStocks.dayChangePercent} AS DECIMAL) < 9.5
					AND NOT (
						(CAST(${listedStocks.dayChangePercent} AS DECIMAL) >= 4.88 AND CAST(${listedStocks.dayChangePercent} AS DECIMAL) <= 5.10)
						OR (CAST(${listedStocks.dayChangePercent} AS DECIMAL) >= 9.85 AND CAST(${listedStocks.dayChangePercent} AS DECIMAL) <= 10.10)
					)
				)
			)`,
			// Exclude zero-volume / illiquid stocks
			sql`(
				${listedStocks.averageVolume} IS NULL
				OR CAST(${listedStocks.averageVolume} AS DECIMAL) > 0
			)`,
			// Exclude Trade-for-Trade / Surveillance / SME series (BE, BZ, SZ, SM, ST, Z, MT, IT) on BOTH series & nseCode
			sql`(${listedStocks.series} IS NULL OR UPPER(${listedStocks.series}) NOT IN ('BE', 'BZ', 'SZ', 'SM', 'ST', 'Z', 'MT', 'IT', 'T'))`,
			sql`(${listedStocks.nseCode} IS NULL OR UPPER(${listedStocks.nseCode}) NOT IN ('BE', 'BZ', 'SZ', 'SM', 'ST', 'Z', 'MT', 'IT', 'T'))`,
			sql`UPPER(${listedStocks.symbol}) NOT LIKE '%-SM' AND UPPER(${listedStocks.symbol}) NOT LIKE '%-ST'`,
			sql`(${listedStocks.exchange} IS NULL OR (UPPER(${listedStocks.exchange}) NOT LIKE '%SME%' AND UPPER(${listedStocks.exchange}) NOT LIKE '%EMERGE%'))`,
			sql`(${listedStocks.marketCapCategory} IS NULL OR LOWER(${listedStocks.marketCapCategory}) NOT IN ('micro cap', 'micro_cap', 'sme'))`,
			// Exclude sub-₹500 Cr micro-caps (handles both absolute ₹ >= 1e8 and legacy Crore-scaled values)
			sql`(
				${listedStocks.marketCapValue} IS NULL
				OR CAST(${listedStocks.marketCapValue} AS DECIMAL) <= 0
				OR (
					CASE
						WHEN CAST(${listedStocks.marketCapValue} AS DECIMAL) >= 100000000
							THEN CAST(${listedStocks.marketCapValue} AS DECIMAL) / 10000000
						ELSE CAST(${listedStocks.marketCapValue} AS DECIMAL)
					END
				) >= 500
			)`,
			baseSectorFilter,
		);

		const trackAPromise = readDb
			.select()
			.from(listedStocks)
			.where(baseWhere)
			.orderBy(
				sql`CASE 
					WHEN ${listedStocks.marketCapCategory} = 'Large Cap' OR ${listedStocks.marketCap} = 'Large Cap' THEN 1 
					WHEN ${listedStocks.marketCapCategory} = 'Mid Cap' OR ${listedStocks.marketCap} = 'Mid Cap' THEN 2 
					WHEN CAST(${listedStocks.marketCapValue} AS DECIMAL) >= 200000000000 THEN 3
					WHEN CAST(${listedStocks.marketCapValue} AS DECIMAL) >= 50000000000 THEN 4
					ELSE 5 
				END ASC`,
				sql`COALESCE(CAST(${listedStocks.marketCapValue} AS DECIMAL), 0) DESC`,
				sql`COALESCE(CAST(${listedStocks.averageVolume} AS DECIMAL), 0) DESC`
			)
			.limit(15);

		const trackBPromise = readDb
			.select()
			.from(listedStocks)
			.where(
				and(
					baseWhere,
					sql`(
						${listedStocks.marketCapValue} IS NULL 
						OR CAST(${listedStocks.marketCapValue} AS DECIMAL) >= 20000000000
						OR ${listedStocks.marketCapCategory} IN ('Large Cap', 'Mid Cap', 'Small Cap')
					)`,
					sql`(
						COALESCE(CAST(${listedStocks.averageVolume} AS DECIMAL), 0) >= 25000
						OR (CAST(${listedStocks.currentPrice} AS DECIMAL) * COALESCE(CAST(${listedStocks.averageVolume} AS DECIMAL), 0)) >= 25000000
					)`,
				),
			)
			.orderBy(
				sql`COALESCE(CAST(${listedStocks.returns1M} AS DECIMAL), 0) DESC`,
				sql`COALESCE(CAST(${listedStocks.averageVolume} AS DECIMAL), 0) DESC`
			)
			.limit(10);

		const [trackARows, trackBRows] = await Promise.all([trackAPromise, trackBPromise]);

		const seenCandidateIds = new Set<string>();
		const mergedCandidates: typeof listedStocks.$inferSelect[] = [];
		for (const s of [...trackARows, ...trackBRows]) {
			if (!s.id || seenCandidateIds.has(s.id)) continue;
			seenCandidateIds.add(s.id);
			mergedCandidates.push(s);
		}

		let stocks = mergedCandidates;
		logger.info(`[StockStrategy] ${broadSector.label}: Track A (${trackARows.length}) + Track B (${trackBRows.length}) merged to ${stocks.length} candidates`);

		// Fallback to listedStocks if listedStocks has no sector data
		if (stocks.length === 0) {
			const screenerConditions = broadSector.keywords.map((kw) =>
				ilike(listedStocks.sector, `%${kw}%`),
			);
			const screenerRows = await db
				.select()
				.from(listedStocks)
				.where(
					and(
						eq(listedStocks.isActive, true),
						sql`${listedStocks.currentPrice} IS NOT NULL`,
						sql`CAST(${listedStocks.currentPrice} AS DECIMAL) > 50`,
						or(...screenerConditions),
					),
				)
				.orderBy(
					sql`CASE 
						WHEN ${listedStocks.marketCapCategory} = 'Large Cap' OR ${listedStocks.marketCap} = 'Large Cap' THEN 1 
						WHEN ${listedStocks.marketCapCategory} = 'Mid Cap' OR ${listedStocks.marketCap} = 'Mid Cap' THEN 2 
						WHEN CAST(${listedStocks.marketCapValue} AS DECIMAL) >= 200000000000 THEN 3
						WHEN CAST(${listedStocks.marketCapValue} AS DECIMAL) >= 50000000000 THEN 4
						ELSE 5 
					END ASC`,
					sql`COALESCE(CAST(${listedStocks.marketCapValue} AS DECIMAL), 0) DESC`,
					sql`COALESCE(CAST(${listedStocks.averageVolume} AS DECIMAL), 0) DESC`
				)
				.limit(40);

			stocks = screenerRows.map(
				(r) =>
					({
						id: r.id,
						symbol: r.symbol,
						companyName: r.companyName,
						currentPrice: r.currentPrice,
						sector: r.sector ?? null,
						marketCap: r.marketCapCategory ?? null,
						peRatio: null,
						pbRatio: null,
						dividendYield: null,
						eps: null,
						bookValue: null,
						roe: null,
						roce: null,
						returns1M: null,
						returns3M: null,
						returns6M: null,
						returns1Y: null,
						returns3Y: null,
						returns5Y: null,
						beta: null,
						volatility: null,
						riskLevel: null,
						analystRating: null,
						targetPrice: null,
						numberOfAnalysts: null,
						averageVolume: null,
						faceValue: "10",
						lotSize: 1,
						minimumInvestment: "0",
						isPublished: false,
						publishedAt: null,
						publishedBy: null,
						selectionNotes: null,
						investmentThesis: null,
						historicalStartDate: null,
						historicalEndDate: null,
						historicalComplete: false,
						lastDailyUpdate: null,
						isActive: r.isActive ?? true,
						dataSource: r.dataSource ?? "screener",
						enrichmentStatus: "partial",
						lastEnrichedAt: null,
						enrichmentSource: null,
						lastUpdated: new Date(), // listedStocks.updatedAt not in schema; use current time
						createdAt: r.createdAt ?? new Date(),
						previousClose: null,
						dayChange: null,
						dayChangePercent: null,
						weekHigh52: null,
						weekLow52: null,
						marketCapValue: r.marketCapValue ?? null,
						isin: r.isin ?? null,
						bseCode: null,
						nseCode: null,
						cin: null,
						companyPan: null,
						broadSector: null,
						industry: r.industry ?? null,
						indexMembership: [],
						exchangeInfo: {},
					}) as typeof listedStocks.$inferSelect,
			);
		}

		// Exclude stocks already picked for another sector today or in recent 30-day window,
		// AND pre-exclude non-equity instruments (InvIT/REIT/ETF/SME) upfront so they never occupy top-15 slots.
		const freshStocks = stocks.filter((s) => {
			if (s.id && usedIds.has(s.id)) return false;
			if (s.symbol) {
				const sym = s.symbol.trim();
				if (usedIds.has(sym) || usedIds.has(sym.toLowerCase()) || usedIds.has(sym.toUpperCase())) return false;
			}
			if (s.companyName) {
				const name = s.companyName.trim();
				if (usedIds.has(name) || usedIds.has(name.toLowerCase())) return false;
			}
			const preElig = checkInstitutionalPotdEligibility({
				symbol: s.symbol,
				companyName: s.companyName,
				series: (s as any).series || s.nseCode,
				exchange: s.exchange,
				marketCapCategory: s.marketCapCategory || s.marketCap,
				marketCapValue: (s as any).marketCapValue,
			});
			if (!preElig.eligible) return false;
			return true;
		});
		if (freshStocks.length === 0) return null;

		// ── Fix 6: Earnings calendar exclusion (3-day forward) ──────────────────
		// Stocks with a board meeting (quarterly results) in the next 3 days carry
		// 3x normal binary event risk. Exclude them from this run's candidate pool.
		// Run with bounded concurrency (5 at a time) to avoid flooding memory & APIs.
		let eligibleStocks = freshStocks;
		logger.info(`[StockStrategy] ${broadSector.label}: checking earnings for ${freshStocks.length} candidates`);
		try {
			const earningsTasks = freshStocks.map((s) => async () => {
				if (!s.symbol) return false;
				return await hasEarningsInNextNDays(s.symbol);
			});
			const earningsResults = await runConcurrent(earningsTasks, 5);
			const beforeCount = freshStocks.length;
			eligibleStocks = freshStocks.filter((_, i) => !earningsResults[i]);
			const excluded = beforeCount - eligibleStocks.length;
			if (excluded > 0) {
				logger.info(
					`[StockStrategy] ${broadSector.label}: earnings exclusion removed ${excluded}/${beforeCount} candidates`,
				);
			}
			// Safety: if ALL candidates have earnings this week, fall back to full pool
			if (eligibleStocks.length === 0) eligibleStocks = freshStocks;
		} catch {
			eligibleStocks = freshStocks; // non-fatal fallback
		}
		logger.info(`[StockStrategy] ${broadSector.label}: ${eligibleStocks.length} eligible candidates remaining after earnings check`);

		// Fetch enriched snapshots for scoring
		const symbols = eligibleStocks
			.map((s) => s.symbol)
			.filter(Boolean) as string[];
		let enrichedSnapshots: Map<string, EnrichedStockSnapshot> = new Map();
		try {
			// DB-OPT Phase: Use master snapshot bulk fetch (1 query for all candidates)
			// instead of N+1 per-symbol fetching (11 queries × N symbols).
			// Falls back to legacy getEnrichedStockSnapshots() automatically if master table is empty.
			enrichedSnapshots = await getEnrichedStockSnapshotsFromMaster(symbols);
		} catch {
			/* non-fatal — scoring degrades gracefully */
		}

		// ── Upstox Upgrade: Pre-fetch live batch quotes for candidate pool ─────────
		// Ensures scoring metrics (PE, DMA relative to price, 52w high proximity) use live licensed quotes.
		const upstoxPreWarmedPrices = new Map<string, number>();
		if (symbols.length > 0 && upstoxMarketDataService.isReady()) {
			try {
				const batchResult = await upstoxMarketDataService.getBatchQuotes(symbols, "NSE");
				if (batchResult.success && batchResult.data) {
					for (const stock of eligibleStocks) {
						if (!stock.symbol) continue;
						const symUp = stock.symbol.toUpperCase();
						const quote = batchResult.data.get(symUp);
						if (quote?.last_price && quote.last_price > 0) {
							stock.currentPrice = String(quote.last_price);
							upstoxPreWarmedPrices.set(symUp, quote.last_price);
							if (quote.change_percent != null) {
								stock.dayChangePercent = String(quote.change_percent);
							}
						}
					}
					logger.info(`[StockStrategy] Upstox pre-warmed live prices for ${batchResult.data.size}/${symbols.length} candidates in ${broadSector.label}`);
				}
			} catch (upstoxBatchErr: any) {
				logger.warn(`[StockStrategy] Upstox batch pre-warm skipped for ${broadSector.label}`, { error: upstoxBatchErr?.message });
			}
		}

		// Score all candidates using fast multi-factor quantitative ranking
		// BUG-4 fix: Pre-fetch RSI from golden_prices for ALL candidates in parallel
		// so score() receives a unified RSI value instead of fetching it per-stock
		// inconsistently from two different sources (enriched.technicals vs golden_prices).
		const rsiMap = new Map<string, number | null>();
		const rsiTasks = eligibleStocks
			.filter((s) => s.symbol)
			.map((s) => async () => {
				const enriched = s.symbol ? enrichedSnapshots.get(s.symbol.toUpperCase()) || null : null;
				const rsi = enriched?.technicals?.rsi ?? await this.fetchRsiFromGoldenPrices(s);
				rsiMap.set(s.symbol!, rsi);
			});
		await runConcurrent(rsiTasks, 5);

		// ── Cross-Engine Synergy: Pre-warm Pro Thematic Screener map ───────────
		let thematicMap = new Map<string, ThematicSynergyInfo>();
		try {
			thematicMap = await proThematicScreenerService.getThematicSynergyMap();
		} catch {
			/* non-fatal — defaults to empty map */
		}

		// ── Cross-Engine Synergy: Bharat AlphaBaskets cohort, rotation ledger & Model Portfolio alpha-drag ──
		let crossEngineSignals: import("../portfolio-alpha-basket-synergy-service").CrossEngineEquitySignalMap | null = null;
		try {
			const { portfolioAlphaBasketSynergyService } = await import("../portfolio-alpha-basket-synergy-service");
			crossEngineSignals = await portfolioAlphaBasketSynergyService.getCrossEngineEquitySignalMap();
		} catch {
			/* non-fatal — POTD proceeds without cross-engine overlays */
		}

		// ── Cross-Engine Synergy: Pre-batch screener_shareholding on readDb (eliminates N+1 per-stock queries) ──
		const shareholdingMap = new Map<string, { promoterHolding: number | null; pledgedShares: number | null }>();
		let shareholdingBatchLoaded = false;
		const upperSymbols = Array.from(
			new Set(eligibleStocks.map((s) => (s.symbol ?? "").toUpperCase()).filter(Boolean)),
		);
		if (upperSymbols.length > 0) {
			try {
				const shBatchRows = await Promise.race([
					readDb
						.select({
							symbol: screenerShareholding.symbol,
							promoterHolding: screenerShareholding.promoterHolding,
							pledgedShares: screenerShareholding.pledgedShares,
						})
						.from(screenerShareholding)
						.where(inArray(screenerShareholding.symbol, upperSymbols))
						.orderBy(desc(screenerShareholding.quarterDate)),
					new Promise<any[]>((_, reject) => setTimeout(() => reject(new Error("DB timeout")), 1500)),
				]);
				for (const row of shBatchRows) {
					const symKey = (row.symbol ?? "").toUpperCase();
					if (!symKey || shareholdingMap.has(symKey)) continue; // ordered desc by quarterDate → first row is latest
					const prom = row.promoterHolding != null ? Number.parseFloat(String(row.promoterHolding)) : null;
					const pledge = row.pledgedShares != null ? Number.parseFloat(String(row.pledgedShares)) : null;
					shareholdingMap.set(symKey, {
						promoterHolding: prom != null && Number.isFinite(prom) ? prom : null,
						pledgedShares: pledge != null && Number.isFinite(pledge) ? pledge : null,
					});
				}
				shareholdingBatchLoaded = true;
			} catch {
				/* non-fatal — individual score() fallback still guards against missing batch */
			}
		}

		// Initial pass: fast quantitative scoring without external AI boost (runs in <5ms)
		const scoringTasks = eligibleStocks.map((stock) => async () => {
			const symUpper = stock.symbol ? stock.symbol.toUpperCase() : "";
			const thematicInfo = symUpper ? (thematicMap.get(symUpper) ?? null) : null;
			const rsiVal = stock.symbol ? (rsiMap.get(stock.symbol) ?? null) : null;
			const enriched = stock.symbol
				? enrichedSnapshots.get(symUpper) || null
				: null;
			const isEarlyBreakout = this.detectEarlyBreakout(stock, enriched, rsiVal);
			const alphaBasketBonus = symUpper ? (crossEngineSignals?.activeBySymbol.get(symUpper)?.scoreBonus ?? 0) : 0;
			const shareholdingOverride = shareholdingBatchLoaded
				? (symUpper ? (shareholdingMap.get(symUpper) ?? null) : null)
				: undefined;
			return {
				stock,
				enriched,
				rsiOverride: rsiVal,
				thematicInfo,
				isEarlyBreakout,
				score: alphaBasketBonus + await this.score(
					stock,
					enriched,
					context,
					fiiSignal,
					rsiVal,
					thematicInfo,
					isEarlyBreakout,
					false, // fast quant-only pass
					shareholdingOverride,
				),
			};
		});
		const scored = (await runConcurrent(scoringTasks, 4)).sort(
			(a, b) => b.score - a.score,
		);
		if (scored.length === 0) return null;

		// ── Targeted AI Alpha Boost on Top 5 Quant Leaders ──────────────────────
		// Fetch macro context ONCE per sector pass (in-process 5-min cache — zero
		// extra external API calls). Passed into each AI alpha call so the model
		// is grounded in the live macro environment (G-Sec yield, FX, crude, CPI).
		const sectorMacroCtx = await getMacroContext();
		const topFive = scored.slice(0, 5);
		await Promise.allSettled(
			topFive.map(async (candidate) => {
				if (!candidate.stock.symbol) return;
				const boost = await this.getAIAlphaBoost(candidate.stock, candidate.enriched, sectorMacroCtx);
				candidate.score += boost;
			}),
		);
		topFive.sort((a, b) => b.score - a.score);
		scored.splice(0, topFive.length, ...topFive);

		// ── Institutional Candidate Selection Loop with Cross-Engine Consensus Guard ──
		// Previously, scored[0] was selected unconditionally, even if it had a "Weak"
		// quality tier or an active SELL recommendation from the Research Note engine.
		// We now evaluate candidates in order of quant score (top 10), enforcing:
		// 1. Minimum quant score & Quality Tier floor (no "Weak" picks permitted)
		// 2. Cross-Engine Consensus: Disqualify any stock rated SELL / STRONG SELL by Research Note
		// 3. Negative return / momentum trap filter
		// 4. Minimum upside and Reward-to-Risk gates (min 1.8:1)
		const effectiveMinThreshold = Math.max(context.minThreshold ?? SCORER_MIN_THRESHOLD, 35);
		const STOCK_SCORE_MAX = 120;
		const MIN_QUALIFYING_RAW_SCORE =
			effectiveMinThreshold <= 40 ? 35 : effectiveMinThreshold <= 44 ? 36 : 40; // Equivalent to at least "Good" quality tier

		for (const candidate of scored.slice(0, 15)) {
			const {
				stock: topStock,
				enriched: topEnriched,
				score: topScore,
				rsiOverride: topRsiOverride,
				thematicInfo: topThematicInfo,
				isEarlyBreakout: topIsEarlyBreakout,
			} = candidate;

			// Gate 1: Quant Score Floor
			if (topScore < effectiveMinThreshold) {
				logger.warn(
					`[StockStrategy] Candidate ${topStock.symbol} (${broadSector.label}): quant score ${topScore} below calibrated threshold ${effectiveMinThreshold}. Skipping candidate.`,
				);
				break; // scored is sorted descending, so all remaining are also below threshold
			}

			// Gate 1b: Quality Tier Floor (Reject "Weak" quality tier stocks)
			const rawQuantScore = Math.min(100, Math.round((topScore / STOCK_SCORE_MAX) * 100));
			if (rawQuantScore < MIN_QUALIFYING_RAW_SCORE) {
				logger.warn(
					`[StockStrategy] Candidate ${topStock.symbol} (${broadSector.label}): raw score ${rawQuantScore}/100 in 'Weak' tier (<${MIN_QUALIFYING_RAW_SCORE}). Disqualifying.`,
				);
				continue;
			}

			// Gate 2: Reuse fresh Upstox batch quote when available; only call getLivePrice() on miss
			const preWarmedPrice = topStock.symbol ? upstoxPreWarmedPrices.get(topStock.symbol.toUpperCase()) : undefined;
			const liveAtGeneration = (preWarmedPrice && preWarmedPrice > 0)
				? preWarmedPrice
				: await this.getLivePrice(topStock.id).catch(() => null);
			const currentPrice = (liveAtGeneration ?? 0) > 0
				? liveAtGeneration!
				: Number.parseFloat(topStock.currentPrice || "0");
			if (!Number.isFinite(currentPrice) || currentPrice <= 50) {
				logger.warn(
					`[StockStrategy] Candidate ${topStock.symbol} (${broadSector.label}): live/effective price ₹${currentPrice} <= ₹50 institutional floor. Disqualifying.`,
				);
				continue;
			}

			const volatility = topStock.volatility
				? Number.parseFloat(topStock.volatility)
				: undefined;

			// BUG-4 fix: Use pre-fetched unified RSI (already computed in rsiMap above)
			const directRsi: number | null = topRsiOverride ?? null;
			let directRoic: number | null = null;
			if (!topEnriched?.fundamentals?.roic && topStock.roce)
				directRoic = Number.parseFloat(topStock.roce);

			// Determine timeHorizon BEFORE target/stoploss so intraday calls get realistic 1-session parameters
			const horizonInfo = this.deriveStockTimeHorizon({
				stock: topStock,
				volatility: volatility ?? 20,
				rsi: topEnriched?.technicals?.rsi ?? directRsi ?? null,
				roic: topEnriched?.fundamentals?.roic ?? directRoic ?? null,
				existingCount,
				shortTermCount,
				mediumTermCount,
				intradayCount,
				ultraShortCount,
				today: context.today,
			});

			const { targetPct, stoplossPct, atrPct } = this.getDynamicTargetStoploss(
				"listed_stocks",
				volatility,
				currentPrice,
				horizonInfo.timeHorizon,
			);
			const targetPrice = Math.round(currentPrice * (1 + targetPct) * 100) / 100;
			const stoplossPrice =
				Math.round(currentPrice * (1 - stoplossPct) * 100) / 100;

			// Invariant Check: Long positions require SL < CMP < Target and SL < Target
			if (stoplossPrice >= currentPrice || targetPrice <= currentPrice || stoplossPrice >= targetPrice) {
				logger.warn(
					`[StockStrategy] ${topStock.symbol}: Inverted price bounds (CMP: ${currentPrice}, SL: ${stoplossPrice}, Target: ${targetPrice}). Discarding candidate.`,
				);
				continue;
			}

			// Gate 3: Cross-Engine Consensus Verification (Research Note Desk Alignment)
			// A BUY pick must NEVER be issued for a stock that carries an active SELL / STRONG SELL rating.
			const consensusCheck = await this.verifyResearchConsensus(
				topStock,
				topEnriched,
				currentPrice,
				targetPrice,
				topScore,
				rawQuantScore,
				rawQuantScore >= 80 ? "Premium" : rawQuantScore >= 60 ? "Strong" : rawQuantScore >= 40 ? "Good" : "Weak",
			);
			if (!consensusCheck.allowed) {
				logger.warn(
					`[StockStrategy] 🛡️ Cross-Engine Consensus VETO: ${topStock.symbol} rejected — Research Note engine: ${consensusCheck.rating} (Score: ${consensusCheck.score}/100, Reason: ${consensusCheck.reason}). Trying next candidate.`,
				);
				continue;
			}

			// Gate 4: Minimum upside guard
			const MIN_UPSIDE_PCT = horizonInfo.timeHorizon === "intraday" ? 0.015 : 0.05;
			const remainingUpside = (targetPrice - currentPrice) / currentPrice;
			if (remainingUpside < MIN_UPSIDE_PCT) {
				logger.warn(
					`[StockStrategy] ${topStock.symbol}: upside to target is only ${(remainingUpside * 100).toFixed(1)}% — below ${(MIN_UPSIDE_PCT * 100).toFixed(1)}% minimum. Discarding candidate.`,
				);
				continue;
			}

			// Gate 5: Reward-to-Risk gate (min 1.8:1 per FASP-AI v3.0, with 0.02 2-decimal rounding tolerance)
			const rrRatio = (targetPrice - currentPrice) / Math.max(currentPrice - stoplossPrice, 0.01);
			if (rrRatio < 1.78) {
				logger.warn(
					`[StockStrategy] ${topStock.symbol}: R:R ratio ${rrRatio.toFixed(2)} < 1.8 minimum. Discarding candidate.`,
				);
				continue;
			}

			// Gate 6: Negative Return Trap Check (-15% 1Y with negative momentum)
			const ret1Y = topStock.returns1Y ? Number.parseFloat(topStock.returns1Y) : (topEnriched?.performance?.return1Y ?? 0);
			if (ret1Y <= -15 && (directRsi ? directRsi < 40 : true)) {
				logger.warn(
					`[StockStrategy] ${topStock.symbol}: Severe 1Y drawdown (${ret1Y.toFixed(1)}%) with weak momentum (RSI: ${directRsi}). Discarding candidate.`,
				);
				continue;
			}

			// Gate 7: Opening Gap Slippage / Overextension Guard (FASP-AI v3.1)
			// Disqualifies candidates that opened on an excessive gap-up (>= 3.5%) or have already consumed > 35% of target upside.
			const prevClose = topStock.previousClose ? Number.parseFloat(topStock.previousClose) : null;
			if (prevClose && prevClose > 0 && currentPrice > prevClose) {
				const gapPct = (currentPrice - prevClose) / prevClose;
				const expectedUpsideFromPrev = (targetPrice - prevClose) / prevClose;
				const upsideConsumed = expectedUpsideFromPrev > 0 ? gapPct / expectedUpsideFromPrev : 0;
				if (gapPct >= 0.035 || (expectedUpsideFromPrev > 0 && upsideConsumed > 0.35 && gapPct >= 0.015)) {
					logger.warn(
						`[StockStrategy] ⚠️ Gate 7 Slippage VETO: ${topStock.symbol} opened on unsustainable gap of ${(gapPct * 100).toFixed(2)}% (consumed ${(upsideConsumed * 100).toFixed(1)}% of upside target). Discarding candidate to protect Risk-Reward.`,
					);
					continue;
				}
			}

			// Gate 8: Corporate Actions & Earnings Announcement Blackout Guardrail (FASP-AI v3.2)
			// Disqualifies candidates with board meetings, quarterly earnings, or split/bonus ex-dates
			// scheduled within ±48 hours of today to eliminate binary event overnight gap risk.
			const eventBlackout = await this.checkCorporateEventBlackout(topStock.symbol, context.today);
			if (eventBlackout.blacklisted) {
				logger.warn(
					`[StockStrategy] 🛡️ Gate 8 Event Blackout VETO: ${topStock.symbol} disqualified due to upcoming binary corporate event (${eventBlackout.reason}). Trying next candidate.`,
				);
				continue;
			}

			// Gate 9: Cross-Engine Anti-Churn Veto (Bharat AlphaBaskets rotation ledger + Model Portfolio alpha-drag)
			// POTD must never pitch a fresh BUY on a stock another engine just rotated OUT, or one that is a
			// persistent severe alpha drag (<= -8%) across Model Portfolios.
			const candSymUpper = (topStock.symbol ?? "").toUpperCase();
			const rotatedOut = crossEngineSignals?.removedBySymbol.get(candSymUpper);
			if (rotatedOut) {
				logger.warn(
					`[StockStrategy] 🛡️ Gate 9 Anti-Churn VETO: ${topStock.symbol} rotated OUT of Bharat AlphaBaskets (${rotatedOut.strategies.join(", ")}, ${rotatedOut.cohortMonth}). Trying next candidate.`,
				);
				continue;
			}
			const alphaDrag = crossEngineSignals?.alphaDragBySymbol.get(candSymUpper);
			if (alphaDrag && alphaDrag.worstAlphaPct <= -8) {
				logger.warn(
					`[StockStrategy] 🛡️ Gate 9 Alpha-Drag VETO: ${topStock.symbol} is a severe alpha drag (${alphaDrag.worstAlphaPct.toFixed(1)}%) in ${alphaDrag.portfolioIds.length} Model Portfolio(s). Trying next candidate.`,
				);
				continue;
			}

			// Fundamental overlay: 5-Pillar Financial Health + 6-Model Fair Value (BFSI-aware)
			let healthOverlay: { overallScore1To5: number; healthLabel: string; compositeFairValue: number | null; fairValueUpsidePct: number | null; valuationLabel: string } | null = null;
			try {
				const { financialHealthService } = await import("../financial-health-service");
				const summaries = await financialHealthService.getBatchHealthSummaries(
					[candSymUpper],
					"potd-stock-strategy",
					{ persist: false },
				);
				healthOverlay = summaries[candSymUpper] ?? null;
			} catch {
				/* non-fatal — missing fundamentals = no overlay */
			}
			if (healthOverlay && healthOverlay.overallScore1To5 < 2.0) {
				logger.warn(
					`[StockStrategy] 🛡️ Gate 9 Financial-Health VETO: ${topStock.symbol} scores ${healthOverlay.overallScore1To5.toFixed(2)}/5 (${healthOverlay.healthLabel}). Trying next candidate.`,
				);
				continue;
			}

			// Gate 10: Institutional SME, Micro-Cap & Non-Equity (InvIT/REIT/ETF) Hard VETO
			const eligibility = checkInstitutionalPotdEligibility({
				symbol: topStock.symbol,
				companyName: topStock.companyName,
				series: (topStock as any).series,
				exchange: topStock.exchange,
				marketCapCategory: topStock.marketCapCategory || topStock.marketCap,
				marketCapValue: (topStock as any).marketCapValue,
			});
			if (!eligibility.eligible) {
				logger.warn(
					`[StockStrategy] 🛡️ Gate 10 SME/Micro-Cap VETO: ${topStock.symbol} rejected (${eligibility.reason}). Trying next candidate.`,
				);
				continue;
			}

			// Gate 11: Institutional Desk Guardrails (ADTV Liquidity, Parabolic RSI, 200-DMA Downtrend,
			// Fair-Value Overvaluation, Solvency/Promoter Pledge, and Macro Risk-Off Intraday Throttle)
			const isLargeCapStock =
				String(topStock.marketCapCategory || topStock.marketCap || "").toLowerCase().includes("large");
			const avgVolumeNum = topStock.averageVolume != null ? Number.parseFloat(String(topStock.averageVolume)) : null;
			const stockBetaNum = topStock.beta != null ? Number.parseFloat(String(topStock.beta)) : null;
			const macroVix = (sectorMacroCtx as any)?.indiaVix ?? (sectorMacroCtx as any)?.vix ?? null;
			const macroRiskOff =
				String((sectorMacroCtx as any)?.regimeLabel || (sectorMacroCtx as any)?.marketRegime || "")
					.toLowerCase()
					.includes("risk_off");

			let promoterPledgePct: number | null = shareholdingBatchLoaded
				? (shareholdingMap.get(candSymUpper)?.pledgedShares ?? null)
				: null;
			if (!shareholdingBatchLoaded) {
				try {
					const shRows = await readDb
						.select({ pledgedShares: screenerShareholding.pledgedShares })
						.from(screenerShareholding)
						.where(eq(screenerShareholding.symbol, candSymUpper))
						.orderBy(desc(screenerShareholding.quarterDate))
						.limit(1);
					if (shRows[0]?.pledgedShares != null) {
						const parsedPledge = Number(shRows[0].pledgedShares);
						if (Number.isFinite(parsedPledge)) promoterPledgePct = parsedPledge;
					}
				} catch {
					/* non-fatal — missing shareholding row = no pledge veto */
				}
			}

			let stockGuardrailReport = evaluateStockInstitutionalGuardrails({
				symbol: candSymUpper,
				currentPrice,
				timeHorizon: horizonInfo.timeHorizon,
				broadSectorId: broadSector.id,
				isLargeCap: isLargeCapStock,
				averageVolume: avgVolumeNum,
				rsi: topEnriched?.technicals?.rsi ?? directRsi ?? null,
				sma200: topEnriched?.technicals?.sma200 ?? null,
				fairValueUpsidePct: healthOverlay?.fairValueUpsidePct ?? null,
				debtToEquity: topEnriched?.fundamentals?.debtToEquity ?? null,
				promoterPledgePct,
				beta: stockBetaNum,
				indiaVix: macroVix != null ? Number(macroVix) : null,
				isRiskOffRegime: macroRiskOff,
			});

			let finalTimeHorizon = horizonInfo.timeHorizon;
			let finalValidityDays = horizonInfo.validityDays;
			let finalTargetPrice = targetPrice;
			let finalStoplossPrice = stoplossPrice;
			let finalRrRatio = rrRatio;

			// Macro Risk-Off Throttle: downgrade high-beta intraday MIS call to positional CNC swing
			if (stockGuardrailReport.convertIntradayToPositional && finalTimeHorizon === "intraday") {
				finalTimeHorizon = "ultra_short_term";
				finalValidityDays = 5;
				const recalc = this.getDynamicTargetStoploss("listed_stocks", volatility, currentPrice, finalTimeHorizon);
				finalTargetPrice = Math.round(currentPrice * (1 + recalc.targetPct) * 100) / 100;
				finalStoplossPrice = Math.round(currentPrice * (1 - recalc.stoplossPct) * 100) / 100;
				finalRrRatio = (finalTargetPrice - currentPrice) / Math.max(currentPrice - finalStoplossPrice, 0.01);
				stockGuardrailReport = evaluateStockInstitutionalGuardrails({
					symbol: candSymUpper,
					currentPrice,
					timeHorizon: finalTimeHorizon,
					broadSectorId: broadSector.id,
					isLargeCap: isLargeCapStock,
					averageVolume: avgVolumeNum,
					rsi: topEnriched?.technicals?.rsi ?? directRsi ?? null,
					sma200: topEnriched?.technicals?.sma200 ?? null,
					fairValueUpsidePct: healthOverlay?.fairValueUpsidePct ?? null,
					debtToEquity: topEnriched?.fundamentals?.debtToEquity ?? null,
					promoterPledgePct,
					beta: stockBetaNum,
					indiaVix: macroVix != null ? Number(macroVix) : null,
					isRiskOffRegime: macroRiskOff,
				});
			}

			if (!stockGuardrailReport.passed) {
				logger.warn(
					`[StockStrategy] 🛡️ Gate 11 Institutional Guardrail VETO: ${topStock.symbol} rejected (${stockGuardrailReport.failedGuardrails.join(", ")}). Trying next candidate.`,
					{
						event: "STOCK_INSTITUTIONAL_GUARDRAIL_REJECTED",
						symbol: topStock.symbol,
						failedGuardrails: stockGuardrailReport.failedGuardrails,
						metrics: stockGuardrailReport.metrics,
						engineVersion: stockGuardrailReport.engineVersion,
					},
				);
				continue;
			}

			const productType: "MIS" | "CNC" = finalTimeHorizon === "intraday" ? "MIS" : "CNC";
			const overnightCarryAllowed = productType === "CNC";
			const timeStopIst = finalTimeHorizon === "intraday" ? "14:45 IST (square off by 15:15 IST)" : null;
			const advisoryDisclaimer =
				"Decision-support signal only (FASP-AI). Equity investments are subject to market volatility and capital risk; confirm suitability with your risk profile or SEBI-registered advisor.";

			const alphaBasketActive = crossEngineSignals?.activeBySymbol.get(candSymUpper) ?? null;

			const sectorLabel = broadSector.label;
			let rationale = await context.service.generateRationale({
				category: "listed_stocks",
				name: topStock.companyName || topStock.symbol,
				symbol: topStock.symbol,
				currentPrice,
				targetPrice,
				stoplossPrice,
				metrics: {
					pe: topStock.peRatio || undefined,
					roic: topEnriched?.fundamentals?.roic ?? directRoic ?? undefined,
					rsi: topEnriched?.technicals?.rsi ?? directRsi ?? undefined,
					returns1y: topStock.returns1Y || undefined,
				},
			});

			if (topThematicInfo?.highlightText) {
				rationale += ` • Thematic Screener Synergy: ${topThematicInfo.highlightText}`;
			}

			if (topIsEarlyBreakout) {
				rationale += ` • Technical Setup: Stage-2 Early Breakout near 52-week high with momentum acceleration`;
			}

			if (alphaBasketActive) {
				rationale += ` • Cross-Engine Confirmation: ${alphaBasketActive.badgeText}`;
			}
			if (healthOverlay) {
				rationale += ` • Financial Health ${healthOverlay.overallScore1To5.toFixed(1)}/5 (${healthOverlay.healthLabel})${healthOverlay.fairValueUpsidePct != null ? `; Multi-Model Fair Value upside ${healthOverlay.fairValueUpsidePct >= 0 ? "+" : ""}${healthOverlay.fairValueUpsidePct.toFixed(1)}% (${healthOverlay.valuationLabel})` : ""}`;
			}

			// Cross-Engine Synergy: Marquee Brokerage Quoting Reference
			let marqueeRefSummary: string | null = null;
			try {
				const { marqueeBrokerageService } = await import("../screener/marquee-brokerage-service");
				const mRef = await marqueeBrokerageService.getMarqueeReference(topStock.symbol, currentPrice);
				if (mRef?.quotingSummary) {
					marqueeRefSummary = mRef.quotingSummary;
					rationale += ` • Institutional Peer View: ${mRef.quotingSummary}`;
				}
			} catch {
				// Non-blocking fallback
			}

			const exchange = topStock.nseCode
				? "NSE"
				: topStock.bseCode
					? "BSE"
					: "NSE";
			const riskLevel = this.getRiskLevel(volatility ?? 20);

			let confidenceScore = this.getConfidenceScore(
				"listed_stocks",
				topScore,
				STOCK_SCORE_MAX,
			);

			// SME & Micro-Cap candidates are already hard-vetoed at SQL + Gate 10 above.

			const suggestedAllocation = calculateSuggestedAllocation(
				"listed_stocks",
				riskLevel,
				confidenceScore,
				{ marketCap: topStock.marketCap },
			);

			const canonicalTop = resolveCanonicalEquityIdentity({
				isin: topStock.isin,
				symbol: topStock.symbol,
				name: topStock.companyName,
			});

			return {
				category: "listed_stocks",
				instrumentId: topStock.id,
				instrumentName: canonicalTop?.name || topStock.companyName || topStock.symbol,
				isin: canonicalTop?.isin || topStock.isin || undefined,
				symbol: canonicalTop?.symbol || topStock.symbol,
				exchange,
				recoDate: context.today,
				recoPrice: currentPrice,
				targetPrice: finalTargetPrice,
				stoplossPrice: finalStoplossPrice,
				currentPrice,
				status: "live",
				expiryDate: finalTimeHorizon === "intraday" ? context.today : this.getExpiryDate(finalValidityDays),
				rationale,
				riskLevel,
				suitableFor: this.deriveSuitableFor(riskLevel, "listed_stocks"),
				timeHorizon: finalTimeHorizon,
				confidenceScore,
				sectorCategory: topStock.sector || sectorLabel,
				keyMetrics: {
					cmp: currentPrice,
					pe: topStock.peRatio ? Number.parseFloat(topStock.peRatio) : undefined,
					returns1y: topStock.returns1Y
						? Number.parseFloat(topStock.returns1Y)
						: undefined,
					returns3y: topStock.returns3Y
						? Number.parseFloat(topStock.returns3Y)
						: undefined,
					volatility: volatility,
					averageVolume: avgVolumeNum ?? null,
					beta: topEnriched?.performance?.beta ?? (topStock.beta ? Number.parseFloat(topStock.beta) : null),
					sector: topStock.sector || sectorLabel,
					broadSector: broadSector.id,
					broadSectorLabel: sectorLabel,
					broadSectorIcon: broadSector.icon,
					broadSectorColor: broadSector.color,
					marketCap: topStock.marketCap || undefined,
					analystRating: topStock.analystRating || undefined,
					roic: topEnriched?.fundamentals?.roic ?? directRoic ?? null,
					rsi: topEnriched?.technicals?.rsi ?? directRsi ?? null,
					suggestedAllocation,
					thematicBadges: topThematicInfo?.themeBadges ?? [],
					thematicHighlight: topThematicInfo?.highlightText ?? null,
					financialHealthScore: healthOverlay?.overallScore1To5 ?? null,
					healthLabel: healthOverlay?.healthLabel ?? null,
					fairValue: healthOverlay?.compositeFairValue ?? null,
					fairValueUpsidePct: healthOverlay?.fairValueUpsidePct ?? null,
					valuationLabel: healthOverlay?.valuationLabel ?? null,
					alphaBasketStrategies: alphaBasketActive?.strategyNames ?? [],
					isEarlyBreakout: topIsEarlyBreakout ?? false,
					breakoutSetup: topIsEarlyBreakout ? "Stage-2 Consolidation Breakout" : undefined,
					rawQuantScore,
					qualityTier:
						rawQuantScore >= 80 ? "Premium"
						: rawQuantScore >= 60 ? "Strong"
						: rawQuantScore >= 40 ? "Good"
						: "Weak",
					atr14Pct: atrPct,
					rewardToRiskRatio: Math.round(finalRrRatio * 100) / 100,
					stockRegime: (topStock as any).stockRegime ?? (topEnriched as any)?.stockRegime ?? "CONSOLIDATION_BASE",
					marqueeQuotingSummary: marqueeRefSummary,
					productType,
					overnightCarryAllowed,
					timeStopIst,
					dailyTurnoverInr: stockGuardrailReport.metrics.dailyTurnoverInr,
					engineVersion: stockGuardrailReport.engineVersion,
					calculationTimestamp: stockGuardrailReport.calculationTimestamp,
					guardrailChecks: {
						passed: stockGuardrailReport.passed,
						checksEvaluated: stockGuardrailReport.checksEvaluated,
						warnings: stockGuardrailReport.warnings,
					},
					advisoryDisclaimer,
					scoreBreakdown: (() => {
						try {
							const _bsid = mapToBroadSector(topStock.sector ?? "");
							const _medPE = SECTOR_MEDIAN_PE[_bsid] ?? 25;
							const _pe    = topStock.peRatio ? Number.parseFloat(topStock.peRatio) : 0;
							const _disc  = _pe > 0 ? (_medPE - _pe) / _medPE : 0;
							const _r1y   = topEnriched?.performance?.return1Y
								?? (topStock.returns1Y ? Number.parseFloat(topStock.returns1Y) : 0);
							const _rg    = topEnriched?.growth?.revenueGrowth ?? null;
							const _eg    = topEnriched?.growth?.epsGrowth ?? null;
							const _de    = topEnriched?.fundamentals?.debtToEquity ?? null;
							const _macd  = topEnriched?.technicals?.macd ?? null;
							const _s200  = topEnriched?.technicals?.sma200 ?? null;
							const _s50   = topEnriched?.technicals?.sma50  ?? null;
							const _rsi   = topEnriched?.technicals?.rsi ?? directRsi ?? null;
							const _av    = topStock.averageVolume
								? Number.parseFloat(topStock.averageVolume) : null;
							const _ar    = (topStock.analystRating ?? "").toLowerCase();
							const _na    = topStock.numberOfAnalysts
								? Number(topStock.numberOfAnalysts) : 0;

							let _revEps = 0;
							if (_rg !== null && _eg !== null) {
								_revEps = (_eg - _rg) > 30 ? -10 : (_eg - _rg) > 20 ? -5 : 0;
								if (_rg > 15 && _eg > 15) _revEps += 10;
								else if (_rg > 10 && _eg > 10) _revEps += 5;
							}
							let _dma = 0;
							if (_s200 !== null) {
								_dma = currentPrice > _s200 * 1.02 ? 8
									: currentPrice > _s200 ? 4
									: currentPrice < _s200 * 0.95 ? -10
									: currentPrice < _s200 ? -5 : 0;
								if (_s50 !== null && _s50 > _s200 * 1.01) _dma += 6;
							}
							return {
								analystSignal:     _ar.includes("strong buy") ? (_na >= 5 ? 25 : 12) : _ar.includes("buy") ? (_na >= 3 ? 20 : 8) : 0,
								momentum1Y:        _r1y > 30 ? 20 : _r1y > 15 ? 15 : 0,
								piotroski:         null as null,
								beneish:           null as null,
								sectorRelativePE:  _pe > 0 ? (_disc >= 0.30 ? 15 : _disc >= 0.15 ? 10 : _disc <= -0.30 ? -8 : 0) : 0,
								promoterSignal:    0,
								revenueEpsQuality: _revEps,
								debtStrength:      _de === null ? 0 : _de < 0.3 ? 8 : _de < 0.8 ? 4 : _de > 2.0 ? -10 : _de > 1.5 ? -5 : 0,
								macdSignal:        _macd === null ? 0 : _macd > 0.5 ? 6 : _macd > 0 ? 3 : _macd < -0.5 ? -6 : _macd < 0 ? -3 : 0,
								dmaPositioning:    _dma,
								aiBoost:           0,
								fiiBoost:          0,
								thematicBonus:     topThematicInfo?.scoreBonus ?? 0,
								thematicHighlight: topThematicInfo?.highlightText ?? null,
								thematicBadges:    topThematicInfo?.themeBadges ?? [],
								liquiditySignal:   _av === null ? 0 : (_av * currentPrice) >= 50_000_000 ? 10 : (_av * currentPrice) >= 10_000_000 ? 5 : (_av * currentPrice) < 2_000_000 ? -15 : 0,
								rsiSignal:         _rsi === null ? 0 : _rsi >= 40 && _rsi <= 65 ? 8 : _rsi < 30 ? 5 : _rsi > 75 ? -12 : 0,
								totalRawScore:         topScore,
								scoreMax:              155,
								model_version:         "FASP-AI-v1.0-upgrades-10",
								calculation_timestamp: new Date().toISOString(),
							};
						} catch (err) {
							logger.warn(`[StockStrategy] scoreBreakdown failed for ${topStock?.symbol}: ${err instanceof Error ? err.message : String(err)}`);
							return { totalRawScore: topScore, scoreMax: 155, model_version: "FASP-AI-v1.0-upgrades-10", calculation_timestamp: new Date().toISOString(), _error: "partial" };
						}
					})(),
				},
			};
		}

		logger.warn(
			`[StockStrategy] ${broadSector.label}: None of the top ${scored.length} candidates met institutional quality, risk/reward, or cross-engine consensus standards — skipping sector.`,
		);
		return null;
	}

	async score(
		stock: any,
		enriched?: EnrichedStockSnapshot | null,
		/** Optional StrategyContext — used for Fix 2 market-regime-aware score multipliers */
		context?: StrategyContext | null,
		/** Optional FII sector signal — used for #7 sector rotation score boost */
		fiiSignal?: FIISectorSignal | null,
		/** BUG-4 fix: pre-fetched unified RSI (from screener or golden_prices) */
		rsiOverride?: number | null,
		/** Cross-Engine Synergy: pre-fetched thematic synergy info */
		thematicInfo?: ThematicSynergyInfo | null,
		/** Optional pre-computed Stage-2 Early Breakout flag */
		isEarlyBreakoutFlag?: boolean | null,
		/** Whether to evaluate AI Alpha Boost (defaults to true; set to false for fast initial batch quant ranking) */
		includeAiBoost = true,
		/** Optional pre-batched shareholding data from pickBestForSector() to avoid N+1 DB queries */
		shareholdingOverride?: { promoterHolding: number | null; pledgedShares: number | null } | null,
	): Promise<number> {
		let score = 0;
		const rsiForScore = rsiOverride ?? enriched?.technicals?.rsi ?? null;
		const isEarlyStage2 = isEarlyBreakoutFlag ?? this.detectEarlyBreakout(stock, enriched, rsiForScore);

		// ── SEBI Surveillance (ASM/GSM) & Upper Circuit Lock Guardrail ─────────────
		const series = String((stock as any).series || (stock as any).nseCode || "").toUpperCase();
		if (["BE", "BZ", "SZ", "SM", "ST", "Z"].includes(series)) {
			score -= 30; // Heavy penalty for Trade-for-Trade / Surveillance series
		}
		const chgPct = Number(stock.dayChangePercent || 0);
		// If stock is locked at or near Upper Circuit (unfillable buy order risk for retail clients)
		const isCircuitLocked = (chgPct >= 4.88 && chgPct <= 5.10) ||
			(chgPct >= 9.85 && chgPct <= 10.10) ||
			(chgPct >= 19.85 && chgPct <= 20.10);
		if (isCircuitLocked) {
			score -= 25; // Heavily penalize locked circuit counters to prevent unfillable buy calls
		}

		// ── Upgrade #3: Analyst count gate ────────────────────────────────────────
		// A single small-broker "strong buy" carries the same label as 15-analyst
		// consensus. Gate the bonus on the number of analysts covering the stock.
		// 1–4 analysts: half bonus (could be a micro-cap with limited coverage)
		// 5+ analysts:  full bonus (institutional consensus)
		const analystRating = stock.analystRating?.toLowerCase() || "";
		const numAnalysts = stock.numberOfAnalysts
			? Number(stock.numberOfAnalysts)
			: 0;
		if (analystRating.includes("strong buy")) {
			score += numAnalysts >= 5 ? 25 : 12; // gated by analyst count
		} else if (analystRating.includes("buy")) {
			score += numAnalysts >= 3 ? 20 : 8;  // gated by analyst count
		}

		// ── Fix 2a: prefer screener OHLCV return_1y over stale listed_stocks.returns1Y ──
		// screener_derived_metrics.return_1y is computed nightly from OHLCV price history.
		// listed_stocks.returns1Y is a static FMP column updated infrequently.
		const returns1Y = enriched?.performance?.return1Y
			?? (stock.returns1Y ? Number.parseFloat(stock.returns1Y) : 0);
		if (returns1Y > 30) score += 20;
		else if (returns1Y > 15) score += 15;

		// ── Fix 5: Relative Momentum — returns vs Nifty 50 benchmark ──────────────
		// Absolute 1Y return of 20% looks great, but if Nifty returned 25%, this
		// stock is actually a momentum laggard — bad pick signal.
		// relativeMomentum = stock1Y − nifty1Y
		// +15%+ relative outperformance → strong signal boost
		// −10%+ underperformance → meaningful penalty (momentum loser)
		const nifty1Y = getNifty1YReturn(); // lightweight cached fetch
		if (nifty1Y !== null) {
			const relMomentum = returns1Y - nifty1Y;
			if (relMomentum >= 15) score += 12;       // Strong relative outperformer
			else if (relMomentum >= 5) score += 6;    // Moderate outperformer
			else if (relMomentum <= -10) score -= 10; // Clear momentum laggard
		}

		// ── Upgrade #8: Sector-relative PE (replaces absolute PE threshold) ─────
		// Absolute PE < 15 is cheap for banks but EXPENSIVE for FMCG (sector median 48).
		// Compare stock PE against sector-median PE for context-aware valuation.
		const pe = stock.peRatio ? Number.parseFloat(stock.peRatio) : 0;
		const stockBroadSectorForPE = mapToBroadSector(stock.sector);
		const sectorMedianPE = SECTOR_MEDIAN_PE[stockBroadSectorForPE] ?? 25;
		if (pe > 0) {
			const peDiscount = (sectorMedianPE - pe) / sectorMedianPE; // positive = cheaper than median
			if (peDiscount >= 0.30) score += 15;       // 30%+ cheaper than sector peers — strong value
			else if (peDiscount >= 0.15) score += 10;  // 15%+ discount — moderate value
			else if (peDiscount <= -0.30) score -= 8;  // 30%+ premium to sector — expensive
		}

		if (stock.marketCap === "Large Cap") score += 10;
		else if (stock.marketCap === "Mid Cap") score += 8;

		const advancedMetrics = await this.calculateAdvancedMetrics(stock);
		if (advancedMetrics.piotroskiFScore && advancedMetrics.piotroskiFScore >= 8)
			score += 15;
		if (advancedMetrics.roic && advancedMetrics.roic > 20) score += 10;

		// ── Upgrade #1: Promoter Holding + Pledge Trap ────────────────────────────
		// Promoter holding >50% = high insider conviction → reward.
		// Pledged shares >50% = distress risk (forced selling if stock falls) → hard penalty.
		// Pledged >25% = elevated risk → moderate penalty.
		// Data source: screener_shareholding via enriched snapshot or direct DB query.
		// Non-fatal: missing data = 0 impact (no false penalty).
		try {
			let promoterHolding = stock.promoterHolding != null ? Number(stock.promoterHolding) : null;
			let pledgedPct = stock.promoterPledgePct != null ? Number(stock.promoterPledgePct) : null;

			if (promoterHolding === null && pledgedPct === null && shareholdingOverride !== undefined) {
				promoterHolding = shareholdingOverride?.promoterHolding ?? null;
				pledgedPct = shareholdingOverride?.pledgedShares ?? null;
			} else if (promoterHolding === null && pledgedPct === null) {
				const queryWithTimeout = Promise.race([
					readDb
						.select({
							promoterHolding: screenerShareholding.promoterHolding,
							pledgedShares: screenerShareholding.pledgedShares,
						})
						.from(screenerShareholding)
						.where(eq(screenerShareholding.symbol, (stock.symbol ?? "").toUpperCase()))
						.orderBy(desc(screenerShareholding.quarterDate))
						.limit(1),
					new Promise<any[]>((_, reject) => setTimeout(() => reject(new Error("DB timeout")), 500)),
				]);
				const shRows = await queryWithTimeout;
				if (shRows[0]) {
					promoterHolding = shRows[0].promoterHolding
						? Number.parseFloat(shRows[0].promoterHolding)
						: null;
					pledgedPct = shRows[0].pledgedShares
						? Number.parseFloat(shRows[0].pledgedShares)
						: null;
				}
			}

			// Promoter conviction
			if (promoterHolding !== null) {
				if (promoterHolding >= 60) score += 10;      // Very high insider conviction
				else if (promoterHolding >= 50) score += 6;  // Strong conviction
				else if (promoterHolding < 20) score -= 5;   // Very low promoter skin-in-game
			}
			// Note: High promoter pledge penalty is also strictly enforced in Cross-Engine Synergy (lines 2081-2090)
		} catch { /* non-fatal — no data = no impact */ }

		// ── P0 Alpha Factor A: 52-Week Positioning ──────────────────────────────────
		// Near 52-week high = momentum leader (breakout candidate).
		// Near 52-week low + good fundamentals = value entry point.
		// Near 52w high WITH negative recent momentum = distribution risk → penalise.
		const weekHigh52 = stock.weekHigh52 ? Number.parseFloat(stock.weekHigh52) : null;
		const weekLow52  = stock.weekLow52  ? Number.parseFloat(stock.weekLow52)  : null;
		const curPrice   = stock.currentPrice ? Number.parseFloat(stock.currentPrice) : null;
		if (weekHigh52 && weekLow52 && curPrice && weekHigh52 > weekLow52) {
			const range52 = weekHigh52 - weekLow52;
			const pos52w = (curPrice - weekLow52) / range52; // 0 = at 52w low, 1 = at 52w high
			if (pos52w >= 0.80) score += 12;      // Near 52w high — momentum leader / breakout
			else if (pos52w <= 0.30) score += 8;  // Near 52w low — value entry (contrarian)
			// Penalty: near all-time high with recent negative momentum = distribution
			const screenerReturn1Y = enriched?.performance?.return1Y
				?? (stock.returns1Y ? Number.parseFloat(stock.returns1Y) : 0);
			if (pos52w >= 0.90 && screenerReturn1Y < 0) score -= 10;
		}

		// ── P0 Alpha Factor: Stage-2 Early Breakout Detection ──────────────────────
		// Rewards consolidation just below 52W high with aligned moving averages and sweet-spot RSI (+15 pts).
		// Bridges the gap to capture tomorrow's Top Gainers before the parabolic move.
		if (isEarlyStage2) {
			score += 15;
		}

		// ── P0 Alpha Factor B: Beneish M-Score (Earnings Manipulation Detector) ─────
		// M-Score < -2.22: very unlikely manipulation → earnings quality PREMIUM.
		// M-Score > -1.78: possible manipulation → STRONG PENALTY (avoid at all costs).
		// Named after Prof. Messod Beneish — catches Enron-style accounting.
		if (advancedMetrics.beneishMScore !== undefined) {
			const m = advancedMetrics.beneishMScore;
			if (m < -2.99) score += 15;           // Very clean earnings quality
			else if (m < -2.22) score += 8;        // Clean earnings
			else if (m > -1.78) score -= 20;       // Likely manipulation → hard avoid
		}

		// ── P0 Alpha Factor C: Interest Coverage + Quick Ratio (Distress Filter) ────
		// Interest coverage < 1 = company can't service debt = distress trap.
		// Quick ratio < 0.5 = severe near-term liquidity risk.
		// These filters catch "cheap PE" stocks that are actually leveraged traps.
		if (advancedMetrics.interestCoverage !== undefined) {
			const ic = advancedMetrics.interestCoverage;
			if (ic > 5) score += 10;              // Very safe debt serviceability
			else if (ic > 2) score += 5;           // Adequate coverage
			else if (ic < 1) score -= 25;          // Cannot cover interest → distress trap
		}
		if (advancedMetrics.quickRatio !== undefined) {
			const qr = advancedMetrics.quickRatio;
			if (qr > 1.5) score += 8;             // Strong short-term liquidity
			else if (qr < 0.5) score -= 15;        // Severe liquidity risk
		}

		if (enriched) {
			if (enriched.fundamentals?.roe && enriched.fundamentals.roe > 15)
				score += 8;
			if (enriched.growth?.epsGrowth && enriched.growth.epsGrowth > 20)
				score += 8;

			// ── Upgrade #2: Revenue vs EPS Growth Mismatch (Earnings Quality) ────────
			// Profit growing much faster than revenue for 3+ years = accounting concern.
			// Common causes: one-time items, cost cuts, or channel stuffing.
			// Conversely, both growing together = high-quality compounder.
			const revGrowth = enriched.growth?.revenueGrowth ?? null;
			const epsGrowth = enriched.growth?.epsGrowth ?? null;
			if (revGrowth !== null && epsGrowth !== null) {
				const mismatch = epsGrowth - revGrowth;
				if (mismatch > 30) score -= 10;  // Profit far outpacing revenue = quality concern
				else if (mismatch > 20) score -= 5; // Moderate mismatch — caution
				if (revGrowth > 15 && epsGrowth > 15) score += 10; // Both growing — quality compounder
				else if (revGrowth > 10 && epsGrowth > 10) score += 5;
			}

			// ── Upgrade #4: Debt-to-Equity Trend (deleveraging signal) ───────────────
			// D/E < 0.3 = near debt-free = financial strength premium.
			// D/E > 2 = highly leveraged = amplified downside in rate-hike cycles.
			// Enriched snapshot carries D/E from screener_financials.
			const de = enriched.fundamentals?.debtToEquity ?? null;
			if (de !== null) {
				if (de < 0.3) score += 8;       // Near debt-free — financial strength
				else if (de < 0.8) score += 4;  // Conservative leverage
				else if (de > 2.0) score -= 10; // High leverage — rate-hike risk
				else if (de > 1.5) score -= 5;  // Elevated leverage — caution
			}

			// ── Upgrade #5: MACD Crossover (trend direction signal) ──────────────────
			// MACD histogram > 0 = bullish momentum (fast EMA > slow EMA).
			// The enriched snapshot stores the latest MACD histogram value.
			// Positive MACD = ongoing uptrend; negative = downtrend. Bounded ±6 pts.
			const macd = enriched.technicals?.macd ?? null;
			if (macd !== null) {
				if (macd > 0.5) score += 6;      // Bullish momentum crossover
				else if (macd > 0) score += 3;   // Mild bullish
				else if (macd < -0.5) score -= 6; // Bearish crossover — poor entry
				else if (macd < 0) score -= 3;   // Mild bearish
			}

			// ── Upgrade #7: Price vs 200-DMA (institutional trend filter) ─────────────
			// Price > 200-DMA = stock in long-term uptrend (institutional buy zone).
			// Price < 200-DMA = below long-term trend = avoid (distribution phase).
			// Golden cross (50-DMA crosses above 200-DMA) = strong buy signal.
			// Data: enriched.technicals.sma50 / sma200 from screener_derived_technicals.
			const sma50 = enriched.technicals?.sma50 ?? null;
			const sma200 = enriched.technicals?.sma200 ?? null;
			const currentPriceForDMA = curPrice; // already computed above from stock.currentPrice
			if (sma200 !== null && currentPriceForDMA !== null) {
				if (currentPriceForDMA > sma200 * 1.02) score += 8;  // >2% above 200-DMA — confirmed uptrend
				else if (currentPriceForDMA > sma200) score += 4;    // Just above 200-DMA — borderline
				else if (currentPriceForDMA < sma200 * 0.95) score -= 10; // >5% below 200-DMA — downtrend
				else if (currentPriceForDMA < sma200) score -= 5;    // Just below 200-DMA — caution
				// Golden cross: 50-DMA above 200-DMA = sustained bullish trend
				if (sma50 !== null && sma50 > sma200 * 1.01) score += 6; // Golden cross confirmed
			}

			// ── Fix 2b: FintekPro screener composite quality signal ──
			// compositeScore (0–100): holistic quality+value+growth+risk blend
			const cs = enriched.derivedMetrics?.compositeScore ?? 0;
			if (cs >= 75) score += 15;       // strong buy-zone quality
			else if (cs >= 60) score += 8;   // moderate quality signal

			// fintekRating (1–5): platform advisory rating
			const fr = enriched.derivedMetrics?.fintekRating ?? 0;
			if (fr >= 4) score += 10;        // Buy / Strong Buy
			else if (fr === 3) score += 5;   // Hold

			// ── Fix 2c: beta/maxDrawdown risk penalty ──
			// High beta stocks in down markets are distribution traps.
			// Severe drawdown history (-40%+) = systemic risk in portfolio.
			const beta = enriched.performance?.beta;
			if (beta != null && beta > 1.8) score -= 8;  // very high market sensitivity
			const maxDd = enriched.performance?.maxDrawdown1Y;
			if (maxDd != null && maxDd < -40) score -= 10; // severe 1Y drawdown

			// ── Upgrade #10: Delivery-based volume (conviction quality signal) ──────
			// High delivery % = sustained buying conviction (not intraday/speculative).
			// Low delivery % = mostly F&O / intraday = no real accumulation.
			// Source: enriched.technicals.deliveryPct from NSE bhavcopy (0–100%).
			const deliveryPct = (enriched.technicals as any)?.deliveryPct ?? null;
			if (deliveryPct !== null) {
				if (deliveryPct >= 65) score += 10;       // High conviction buying
				else if (deliveryPct >= 45) score += 4;   // Moderate conviction
				else if (deliveryPct < 25) score -= 8;    // Mostly speculative — avoid
			}
		}

		// ── AI Alpha Boost (merged from Stock AI engine) ───────────────────────────
		// Queries the unified AI recommendation engine for additional conviction.
		// Adds up to +20 points based on AI-assessed signal strength.
		// Non-fatal: if AI is unavailable, pick generation continues with quant score only.
		if (includeAiBoost && stock.symbol) {
			const aiBoost = await this.getAIAlphaBoost(stock, enriched);
			score += aiBoost;
		}

		// ── #1: Volume / liquidity quality signal ──────────────────────────────────
		// A stock can score perfectly on fundamentals yet be illiquid (500 shares/day).
		// Illiquid picks cause advisors to move the stock 2–3% on entry alone.
		// daily turnover ≈ averageVolume × price gives a proxy for liquidity depth.
		// Uses curPrice (parsed from stock.currentPrice in 52w block above).
		const avgVolume = stock.averageVolume ? Number.parseFloat(stock.averageVolume) : null;
		if (avgVolume !== null && curPrice && curPrice > 0) {
			const dailyTurnover = avgVolume * curPrice; // in ₹
			if (dailyTurnover >= 50_000_000) score += 10;      // >₹5 Cr daily — highly liquid
			else if (dailyTurnover >= 10_000_000) score += 5;  // >₹1 Cr daily — adequate
			else if (dailyTurnover < 2_000_000) score -= 15;   // <₹20L daily — illiquid trap
		}

		// ── #4 / BUG-4 fix: RSI momentum entry signal — unified source ───────────
		// rsiOverride is pre-fetched in pickBestForSector via rsiMap:
		//   1. screener_derived_metrics.rsi (enriched.technicals.rsi)  — preferred
		//   2. golden_prices 14-day RSI calculation                    — fallback
		// rsiForScore is unified and initialized at method entry
		if (rsiForScore !== null) {
			if (rsiForScore >= 40 && rsiForScore <= 65) score += 8;  // Ideal entry zone
			else if (rsiForScore < 30) score += 5;                   // Oversold — contrarian entry
			else if (rsiForScore > 75) score -= 12;                  // Overbought — poor timing
		}

		// ── Day-change circuit & early strength calibration ─────────────────
		// Heavily penalise stocks near lower circuit (<= -7%) or upper circuit gap-up (>= +7%).
		// However, for early Stage-2 breakouts showing healthy, controlled intraday strength (+1.0% to +3.5%),
		// reward early buyer conviction (+5 pts) instead of penalizing momentum.
		const dayChangePct = stock.dayChangePercent
			? Number.parseFloat(stock.dayChangePercent)
			: null;
		if (dayChangePct !== null) {
			if (dayChangePct <= -7) {
				score -= 40; // near/at lower circuit
			} else if (dayChangePct >= 7) {
				score -= 15; // near upper circuit gap-up / exhaustion risk
			} else if (dayChangePct >= 1.0 && dayChangePct <= 3.5 && isEarlyStage2) {
				score += 5;  // Controlled early strength on high-conviction breakout
			}
		}

		// ── Upgrade #11: F&O Derivative Buildup & Open Interest Signal ─────────
		// Incorporates institutional smart-money signals from NSE Futures & Options:
		// - Long Buildup (Price ↑, OI ↑) = fresh institutional accumulation (+10 pts)
		// - Short Buildup (Price ↓, OI ↑) = aggressive institutional shorting (-15 pts)
		// - Short Covering (Price ↑, OI ↓) = short squeeze rally (+4 pts)
		// - Long Unwinding (Price ↓, OI ↓) = long liquidation (-8 pts)
		// - PCR >= 1.25 = strong put writing support (+6 pts)
		// - PCR <= 0.60 = heavy call writing resistance (-6 pts)
		try {
			const { fnoAnalysisEngine } = await import("../derivatives/fno-buildup-engine");
			const fno = await fnoAnalysisEngine.getFnoSummary(stock.symbol);
			if (fno && fno.isFnoEligible) {
				if (fno.buildup === "LONG_BUILDUP") {
					score += 10;
				} else if (fno.buildup === "SHORT_BUILDUP") {
					score -= 15;
				} else if (fno.buildup === "SHORT_COVERING") {
					score += 4;
				} else if (fno.buildup === "LONG_UNWINDING") {
					score -= 8;
				}

				if (fno.pcr >= 1.25) {
					score += 6;
				} else if (fno.pcr <= 0.60) {
					score -= 6;
				}
			}
		} catch {
			// Non-blocking fallback
		}

		// ── Upgrade #12: Stock Micro-Regime Dynamic Adjustment ───────────────────
		// Classifies individual price action & trend health independent of macro index:
		// - BULLISH_TRENDING (Close > 50-SMA > 200-SMA, ADX >= 25): +10 pts
		// - EARLY_STAGE_BREAKOUT (Close > 50-SMA, near 52W high, day gain > 1%): +12 pts
		// - CONSOLIDATION_BASE (Low volatility base / accumulation): +4 pts
		// - HIGH_VOLATILITY_CHOP (Bollinger breach / ADX < 18): -8 pts (whipsaw risk)
		// - BEARISH_DOWNTREND (Close < 50-SMA < 200-SMA, ADX >= 25): -15 pts (severe headwind)
		const stockRegime = stock.stockRegime ?? (enriched as any)?.stockRegime ?? null;
		if (stockRegime) {
			if (stockRegime === "BULLISH_TRENDING") score += 10;
			else if (stockRegime === "EARLY_STAGE_BREAKOUT") score += 12;
			else if (stockRegime === "CONSOLIDATION_BASE") score += 4;
			else if (stockRegime === "HIGH_VOLATILITY_CHOP") score -= 8;
			else if (stockRegime === "BEARISH_DOWNTREND") score -= 15;
		}

		// ── Upgrade #13: Advance/Decline Market Breadth Adjustment ───────────────
		// Reads current market-wide health (A/D ratio & % above 50-DMA):
		// - Broad Advance / Breadth Thrust: institutional buying wave -> reward breakout & trending (+6 pts)
		// - Broad Decline / Distribution: defensive safety premium (+8 pts for defensive/low-beta; -10 pts for high-beta)
		try {
			const { marketBreadthService } = await import("../macro/market-breadth-service");
			const breadth = await marketBreadthService.getLatestBreadth();
			if (breadth) {
				if (breadth.breadthThrustSignal || breadth.breadthRegime === "BROAD_ADVANCE") {
					if (stockRegime === "BULLISH_TRENDING" || stockRegime === "EARLY_STAGE_BREAKOUT") {
						score += 6;
					}
				} else if (breadth.breadthRegime === "BROAD_DECLINE") {
					const beta = enriched?.performance?.beta ?? (stock.beta ? Number.parseFloat(stock.beta) : null);
					if (beta !== null && beta > 1.3) {
						score -= 10; // penalize high beta when market breadth is collapsing
					} else if (beta !== null && beta < 0.8) {
						score += 8;  // reward low beta safe havens
					}
				}
			}
		} catch {
			// Non-blocking fallback
		}

		// ── Upgrade #13b: Macro-Micro Coherence & Divergence Protection ─────────
		// If macro strength is divergent from weak market breadth (BEARISH_BREADTH_DIVERGENCE):
		// - Suppress speculative high-beta breakouts (-8 pts)
		// - Reward defensive, low-beta quality anchors with strong balance sheets (+6 pts)
		if (includeAiBoost) {
			try {
				const { aiRegimeDetectionEngine } = await import("../ai-regime-detection-engine");
				const regimeRes = await aiRegimeDetectionEngine.detectCurrentRegime();
				if (regimeRes?.macroMicroCoherence?.divergenceType === "BEARISH_BREADTH_DIVERGENCE") {
					const beta = enriched?.performance?.beta ?? (stock.beta ? Number.parseFloat(stock.beta) : null);
					if (beta !== null && beta > 1.25) {
						score -= 8; // penalize high beta when headline index diverges from underlying breadth
					} else if (beta !== null && beta < 0.85) {
						score += 6; // reward low beta quality anchor
					}
				} else if (regimeRes?.macroMicroCoherence?.shortSqueezeRisk) {
					// Squeeze environment rewards oversold high-short names near 50-DMA
					if (stockRegime === "EARLY_STAGE_BREAKOUT" || stockRegime === "CONSOLIDATION_BASE") {
						score += 6;
					}
				}
			} catch {
				// Non-blocking fallback
			}
		}

		// ── Upgrade #14: Price Volume Action (PVA) Wyckoff Institutional Accumulation ──
		// Evaluates relative volume surge (RVOL) alongside price direction:
		// - Price Up with Volume Surge (>= 1.4x) = Institutional Accumulation (+12 pts)
		// - Price Down with Volume Surge (>= 1.4x) = Institutional Distribution (-14 pts)
		// - Price Up with Low Volume (<= 0.65x) = Exhaustion Rally (-6 pts)
		// - Price Pullback (-2% to 0.2%) with Dry Volume (<= 0.70x) = Healthy Absorption (+8 pts)
		const curVol = stock.volume ? Number.parseFloat(stock.volume) : null;
		const avgVolForPva = stock.averageVolume ? Number.parseFloat(stock.averageVolume) : null;
		if (curVol && avgVolForPva && avgVolForPva > 0 && dayChangePct !== null) {
			const rvol = curVol / avgVolForPva;
			if (rvol >= 1.4 && dayChangePct >= 0.5) {
				score += rvol >= 2.0 ? 12 : 8; // Institutional accumulation breakout
			} else if (rvol >= 1.4 && dayChangePct <= -0.5) {
				score -= rvol >= 2.0 ? 14 : 10; // Institutional distribution breakdown
			} else if (rvol <= 0.65 && dayChangePct >= 0.8) {
				score -= 6; // Exhaustion rally on drying volume (retail trap)
			} else if (rvol <= 0.70 && dayChangePct >= -2.0 && dayChangePct <= 0.2) {
				score += 8; // Low-volume absorption pullback in uptrend
			}
		}

		// ── Upgrade #15: Volatility Contraction Pattern (VCP) Squeeze Alpha ─────
		// Tight bases near 52-week highs precede institutional explosive breakouts.
		// If trading within 12% of 52W high with narrow daily consolidation, reward setup (+8 pts).
		if (weekHigh52 && curPrice && weekHigh52 > 0) {
			const proximity52w = ((weekHigh52 - curPrice) / weekHigh52) * 100;
			const highDay = (stock as any).dayHigh ? Number.parseFloat((stock as any).dayHigh) : null;
			const lowDay = (stock as any).dayLow ? Number.parseFloat((stock as any).dayLow) : null;
			if (highDay && lowDay && curPrice > 0 && proximity52w <= 12) {
				const daySpreadPct = ((highDay - lowDay) / curPrice) * 100;
				if (daySpreadPct < 1.8) {
					score += 8; // Tight daily coiling right under 52W high
				}
			}
		}

		// ── Fix 2: Market-regime-aware score multipliers ──────────────────────────
		// Adjust signal weights based on current market regime from detectRegime().
		// BEAR/HIGH_VOL: boost defensive characteristics, penalise high-beta momentum.
		// NEUTRAL:       shift weight towards value (low-PE, high-ROIC) signals.
		// BULL:          momentum weights already optimised — no additional adjustment.
		const regime = context?.regime ?? "BULL";
		if (regime === "BEAR" || regime === "HIGH_VOL") {
			// ✔ Dividend yield → safe harbour income premium in volatile markets
			if (stock.dividendYield) {
				const dy = Number.parseFloat(stock.dividendYield);
				if (dy >= 3) score += 12;       // strong income floor
				else if (dy >= 1.5) score += 6; // moderate yield buffer
			}
			// ✔ Low beta → defensive profile (less drawdown in falling markets)
			const betaRegime = enriched?.performance?.beta ?? (stock.beta ? Number.parseFloat(stock.beta) : null);
			if (betaRegime !== null) {
				if (betaRegime < 0.7) score += 10;       // very defensive
				else if (betaRegime < 1.0) score += 5;   // mild defensive
				else if (betaRegime > 1.5) score -= 12;  // high-beta = magnified drawdown risk
			}
			// ✘ Fast-falling stocks get extra penalty in bear regime
			const ret1M = stock.returns1M ? Number.parseFloat(stock.returns1M) : null;
			if (ret1M !== null && ret1M < -5) score -= 8;
		} else if (regime === "NEUTRAL") {
			// Sideways market: reward value + quality compounders
			const pe = stock.peRatio ? Number.parseFloat(stock.peRatio) : 0;
			if (pe > 0 && pe < 12) score += 8;  // deep value bonus in range-bound markets
			if (advancedMetrics.roic && advancedMetrics.roic > 25) score += 6; // high ROIC compounder
		}

		// ── #7: FII/DII Sector Rotation Score Boost ───────────────────────────
		// FII net buyer days: cyclical sectors (Banking, IT, Auto) get +boost
		// FII net seller days: defensive sectors (FMCG, Pharma) get +boost
		// Bounded [−8, +8] — intentionally modest vs 120pt total score.
		// Non-fatal: fiiSignal=null yields 0 (no impact on existing behaviour).
		const stockBroadSector = mapToBroadSector(stock.sector);
		const fiiBoost = getFIISectorScoreBoost(fiiSignal ?? null, stockBroadSector);
		if (fiiBoost !== 0) score += fiiBoost;

		// ── Cross-Engine Synergy: Pro Thematic Screener ───────────────────────
		// Connects the 12 Curated Institutional screens (Piotroski 7-9, Bulk/Block Deals,
		// Defence/EV/Green Energy themes, Breakouts/Breakdowns) directly into POTD.
		try {
			const synergy = thematicInfo !== undefined
				? thematicInfo
				: (stock.symbol ? await proThematicScreenerService.getThematicSynergyForSymbol(stock.symbol) : null);
			if (synergy && synergy.scoreBonus !== 0) {
				score += synergy.scoreBonus;
			}
		} catch { /* non-fatal */ }

		// ── Cross-Engine Synergy: Institutional Flow & Promoter Pledge Footprint ───
		// Severe governance penalty: high promoter pledging increases margin call liquidation risk
		try {
			const pledgePct = (enriched as any)?.shareholding?.promoterPledgePct != null
				? Number((enriched as any).shareholding.promoterPledgePct)
				: (stock.promoterPledgePct != null ? Number(stock.promoterPledgePct) : 0);
			if (pledgePct > 25) {
				score = Math.max(0, score - 15);
			}
		} catch { /* non-fatal */ }

		// ── Phase 3: Apply adaptive weight-override multipliers (Surgical) ───
		// Weight overrides are auto-written by pick-outcome-analyzer when a signal
		// has lift < 0.7 on ≥30 closed picks (FASP-AI v3.0 defensive-only rule).
		// Uses shared computeLearnedSignalPenalty with exact SIGNAL_THRESHOLDS parity.
		try {
			const overrides = await _getWeightOverrides();
			if (Object.keys(overrides).length > 0) {
				const icVal = Number((advancedMetrics as any)?.interestCoverage ?? (enriched as any)?.interestCoverage ?? 0);
				const qrVal = Number((advancedMetrics as any)?.quickRatio ?? (enriched as any)?.quickRatio ?? 0);
				const signalSpecs = [
					{ signal: "pe", isActive: pe > 0 && pe < 25, weightPts: 15 },
					{ signal: "roic", isActive: Boolean(advancedMetrics?.roic && advancedMetrics.roic > 20), weightPts: 10 },
					{ signal: "rsi", isActive: rsiForScore !== null && rsiForScore >= 40 && rsiForScore <= 65, weightPts: 8 },
					{ signal: "piotroskiFScore", isActive: Boolean(advancedMetrics?.piotroskiFScore && advancedMetrics.piotroskiFScore >= 7), weightPts: 15 },
					{ signal: "interestCoverage", isActive: icVal >= 3, weightPts: 8 },
					{ signal: "quickRatio", isActive: qrVal >= 1, weightPts: 6 },
					{ signal: "rawQuantScore", isActive: score >= 60, weightPts: 10 },
					{ signal: "compositeScore", isActive: score >= 70, weightPts: 10 },
				];
				const cappedPenalty = computeLearnedSignalPenalty(signalSpecs, 8, overrides);
				score = Math.max(0, score - cappedPenalty);
			}
			score += computeApprovedSignalBoost(
				[
					{ signal: "pe", isActive: pe > 0 && pe < 25, weightPts: 15 },
					{ signal: "roic", isActive: Boolean(advancedMetrics?.roic && advancedMetrics.roic > 20), weightPts: 10 },
					{ signal: "rsi", isActive: rsiForScore !== null && rsiForScore >= 40 && rsiForScore <= 65, weightPts: 8 },
					{ signal: "piotroskiFScore", isActive: Boolean(advancedMetrics?.piotroskiFScore && advancedMetrics.piotroskiFScore >= 7), weightPts: 15 },
					{ signal: "interestCoverage", isActive: Number((advancedMetrics as any)?.interestCoverage ?? (enriched as any)?.interestCoverage ?? 0) >= 3, weightPts: 8 },
					{ signal: "quickRatio", isActive: Number((advancedMetrics as any)?.quickRatio ?? (enriched as any)?.quickRatio ?? 0) >= 1, weightPts: 6 },
					{ signal: "rawQuantScore", isActive: score >= 60, weightPts: 10 },
					{ signal: "compositeScore", isActive: score >= 70, weightPts: 10 },
				],
				6,
			);
		} catch { /* non-fatal */ }

		// ── Institutional Upgrade #16: Cross-Asset Commodity & Sector Transmission ──
		try {
			const { commoditySectorTransmissionEngine } = await import("./commodity-sector-transmission");
			const macroCtx = await getMacroContext();
			const commImpact = commoditySectorTransmissionEngine.evaluateSectorImpact(stock.sector || "", {
				brentUsd: macroCtx?.commodities?.brentCrudeUsd,
				goldMcxInr: macroCtx?.commodities?.goldMcxInr,
				copperMcxInr: (macroCtx?.commodities as any)?.copperInr ?? 825.50,
			});
			if (commImpact.scoreDelta !== 0) {
				score += commImpact.scoreDelta;
			}
		} catch { /* non-fatal */ }

		// ── Institutional Upgrade #17: Smart Money Surveillance & Institutional Accumulation ──
		try {
			const { smartMoneySurveillanceService } = await import("./smart-money-surveillance-service");
			const smartSignal = smartMoneySurveillanceService.getSmartMoneySignal(stock.symbol || "", enriched);
			if (smartSignal.scoreBoost !== 0) {
				score += smartSignal.scoreBoost;
			}
		} catch { /* non-fatal */ }

		return Math.max(0, score);
	}


	/**
	 * Queries the unified AI recommendation engine for an alpha conviction boost.
	 * Returns 0–20 additional score points based on AI signal strength.
	 * Results are cached per symbol for 4 hours to avoid repeated API calls per batch run.
	 *
	 * @param stock - The stock row from listedStocks or listedStocks.
	 * @param enriched - Optional enriched snapshot with fundamentals/technicals.
	 * @returns A score boost in the range [0, 20]. Returns 0 on any error.
	 */
	private async getAIAlphaBoost(
		stock: any,
		enriched?: EnrichedStockSnapshot | null,
		macroCtx?: DailyMarketBriefSnapshot | null,
	): Promise<number> {
		const symbol: string = stock.symbol || "";
		if (!symbol) return 0;

		// Check cache first to avoid repeated Gemini calls within the same batch
		const cached = _aiAlphaCache.get(symbol);
		if (cached && Date.now() - cached.ts < AI_ALPHA_CACHE_TTL_MS) {
			return cached.score;
		}

		// ── Fix D: Circuit breaker check ────────────────────────────────────────
		// Skip Gemini entirely if the circuit is open (quota exhausted).
		if (isGeminiCircuitOpen()) {
			logger.warn(`[StockStrategy] Gemini circuit OPEN — skipping AI alpha for ${symbol} (quant-only mode)`);
			_aiAlphaCache.set(symbol, { score: 0, ts: Date.now() });
			return 0;
		}

		try {
			const pe = stock.peRatio ? Number.parseFloat(stock.peRatio) : undefined;
			const roe =
				enriched?.fundamentals?.roe ??
				(stock.roe ? Number.parseFloat(stock.roe) : undefined);
			// Fix 2d: prefer screener OHLCV return in AI boost context data
			const returns1Y = enriched?.performance?.return1Y
				?? (stock.returns1Y ? Number.parseFloat(stock.returns1Y) : undefined);
			const sector = stock.sector || stock.broadSector || "Equity";
			const currentPrice = stock.currentPrice
				? Number.parseFloat(stock.currentPrice)
				: undefined;

			// Build a ProductData object for the unified engine's analyzeProduct method
			// ── Fetch macro context (0 extra API calls — uses in-process cache) ────
			const resolvedMacro = macroCtx ?? await getMacroContext();

			const productData = {
				id: stock.id || symbol,
				name: stock.companyName || symbol,
				category: "stocks" as const,
				ticker: symbol,
				isin: stock.isin,
				sector,
				currentPrice,
				peRatio: pe,
				returns1Y,
				dividendYield: stock.dividendYield
					? Number.parseFloat(stock.dividendYield)
					: undefined,
				rawData: {
					roe,
					marketCap: stock.marketCap,
					analystRating: stock.analystRating,
					returns3Y: stock.returns3Y
						? Number.parseFloat(stock.returns3Y)
						: undefined,
					volatility: stock.volatility
						? Number.parseFloat(stock.volatility)
						: undefined,
					// ── Macro grounding context (from golden_prices via GPE) ──────────
					// Passed to AI prompt so the model knows the macro environment it
					// is making a stock recommendation in. Zero extra API calls.
					macroContext: resolvedMacro ? {
						regime:        "india",
						gsec10Y:       resolvedMacro.fixedIncome?.gsec10YYield,
						usdInr:        resolvedMacro.currencies?.usdInr,
						indiaCpi:      resolvedMacro.macroIndicators?.indiaCpiInflation?.value,
						brentUsd:      resolvedMacro.commodities?.brentCrudeUsd,
						goldMcxInr:    resolvedMacro.commodities?.goldMcxInr,
						niftyLevel:    resolvedMacro.indices?.indian?.find((i) => i.symbol === "NIFTY50")?.price,
						usFedRate:     resolvedMacro.macroIndicators?.usFedFundsRate?.value,
						us10Y:         resolvedMacro.fixedIncome?.us10YTreasury,
					} : undefined,
				},
			};

			const analysis = await Promise.race([
				unifiedAIRecommendationEngine.analyzeProduct(productData),
				new Promise<null>((r) => setTimeout(() => r(null), 2500)),
			]);

			if (!analysis) {
				_aiAlphaCache.set(symbol, { score: 0, ts: Date.now() });
				return 0;
			}

			// Map the overall score (0-100) to a boost (0-20 pts).
			// Only apply a meaningful boost for buy-rated, high-confidence picks.
			let boost = 0;
			if (analysis.recommendation === "buy" && analysis.confidenceScore >= 60) {
				boost = Math.round((analysis.overallScore / 100) * 20);
			} else if (analysis.recommendation === "buy") {
				boost = Math.round((analysis.overallScore / 100) * 10);
			}

			boost = Math.max(0, Math.min(20, boost));
			recordGeminiSuccess();
			_aiAlphaCache.set(symbol, { score: boost, ts: Date.now() });
			return boost;
		} catch (err) {
			// Identify quota/rate-limit errors to feed the circuit breaker
			const msg = err instanceof Error ? err.message : String(err);
			const isQuotaError = /429|quota|rate.?limit|resource.?exhausted/i.test(msg);
			if (isQuotaError) {
				recordGeminiFailure();
			}
			// AI unavailable — non-fatal, quant score is sufficient
			logger.warn(
				`[StockStrategy] AI alpha boost unavailable for ${symbol}: ${msg}`,
			);
			_aiAlphaCache.set(symbol, { score: 0, ts: Date.now() });
			return 0;
		}
	}

	private async calculateAdvancedMetrics(
		stock: any,
	): Promise<{
		piotroskiFScore?: number;
		roic?: number;
		beneishMScore?: number;
		interestCoverage?: number;
		quickRatio?: number;
	}> {
		try {
			if (!stock.id && !stock.symbol) return {};

			// ── BUG-3 fix: table-empty check no longer permanently silences all signals ──
			// Old behaviour: once empty detected, _metricsTableHasData = false FOREVER
			// per process lifecycle → Piotroski/Beneish/InterestCoverage/QuickRatio
			// (±75pts of 120pt scale) were permanently dead zeros.
			// New behaviour: table-empty resets after 1 hour so it re-checks on the next
			// generation run (FinancialMetricsRefreshService may have populated it by then).
			if (_metricsTableHasData === false && Date.now() - _metricsTableCheckedAt < 60 * 60 * 1000) {
				return {};
			}
			if (_metricsTableHasData === undefined || Date.now() - _metricsTableCheckedAt >= 60 * 60 * 1000) {
				_metricsTableCheckedAt = Date.now();
				let timer: ReturnType<typeof setTimeout> | undefined;
				try {
					const existsQueryWithTimeout = Promise.race([
						db
							.select({ id: stockFinancialMetrics.id })
							.from(stockFinancialMetrics)
							.limit(1),
						new Promise<any[]>((_, reject) => {
							timer = setTimeout(() => reject(new Error("DB timeout")), 500);
						}),
					]);
					const rowsExists = await existsQueryWithTimeout;
					_metricsTableHasData = rowsExists.length > 0;
				} catch {
					_metricsTableHasData = false;
				} finally {
					if (timer !== undefined) clearTimeout(timer);
				}
				if (!_metricsTableHasData) {
					logger.warn(
						"[StockStrategy] BUG-3: stockFinancialMetrics table is EMPTY — " +
						"Piotroski/Beneish/InterestCoverage/QuickRatio signals inactive. " +
						"Run FinancialMetricsRefreshService.refreshAllStockMetrics() to populate.",
						{ event: "QUANT_METRICS_TABLE_EMPTY", user_id: "SYSTEM", latency_ms: 0, status: "alert" },
					);
					return {};
				}
			}

			// Fetch the most recent metrics row for this stock
			const rows = await db
				.select({
					piotroskiFScore: stockFinancialMetrics.piotroskiFScore,
					roic: stockFinancialMetrics.roic,
					roa: stockFinancialMetrics.roa,
					operatingCashFlow: stockFinancialMetrics.operatingCashFlow,
					debtToEquity: stockFinancialMetrics.debtToEquity,
					currentRatio: stockFinancialMetrics.currentRatio,
					grossMargin: stockFinancialMetrics.grossMargin,
					assetTurnover: stockFinancialMetrics.assetTurnover,
					netIncome: stockFinancialMetrics.netIncome,
					// ── P0 Alpha Factors ────────────────────────────────────────────
					beneishMScore: stockFinancialMetrics.beneishMScore,       // earnings manipulation detector
					interestCoverage: stockFinancialMetrics.interestCoverage, // debt serviceability
					quickRatio: stockFinancialMetrics.quickRatio,             // liquidity quality
				})
				.from(stockFinancialMetrics)
				.where(
					stock.id
						? eq(stockFinancialMetrics.stockId, stock.id)
						: eq(stockFinancialMetrics.symbol, stock.symbol),
				)
				.orderBy(desc(stockFinancialMetrics.fiscalYear))
				.limit(1);

			if (rows.length === 0) return {};
			const m = rows[0];

			const roic = m.roic ? Number.parseFloat(m.roic) : undefined;
			const beneishMScore = m.beneishMScore ? Number.parseFloat(m.beneishMScore) : undefined;
			const interestCoverage = m.interestCoverage ? Number.parseFloat(m.interestCoverage) : undefined;
			const quickRatio = m.quickRatio ? Number.parseFloat(m.quickRatio) : undefined;

			// Use pre-computed Piotroski F-Score if available
			if (m.piotroskiFScore != null) {
				return { piotroskiFScore: m.piotroskiFScore, roic, beneishMScore, interestCoverage, quickRatio };
			}

			// Derive a simplified Piotroski-style score from available ratios (4 signals)
			// Full 9-signal score requires 2-year comparison; we score what we can
			let score = 0;
			if (m.roa && Number.parseFloat(m.roa) > 0) score++; // ROA positive
			if (m.operatingCashFlow && Number.parseFloat(m.operatingCashFlow) > 0)
				score++; // OCF positive
			if (m.debtToEquity && Number.parseFloat(m.debtToEquity) < 0.5) score++; // Low leverage
			if (m.currentRatio && Number.parseFloat(m.currentRatio) > 1.5) score++; // Good liquidity
			if (m.grossMargin && Number.parseFloat(m.grossMargin) > 0.3) score++; // Healthy margins
			if (m.assetTurnover && Number.parseFloat(m.assetTurnover) > 0.5) score++; // Efficient assets
			if (m.netIncome && Number.parseFloat(m.netIncome) > 0) score++; // Profitable

			// Scale to 0–9 range proportionally (7 signals → 9)
			const scaledScore = Math.round((score / 7) * 9);
			return { piotroskiFScore: scaledScore, roic, beneishMScore, interestCoverage, quickRatio };
		} catch (err) {
			logger.warn("[StockStrategy] calculateAdvancedMetrics failed:", { error: err instanceof Error ? err.message : String(err) });
			return {};
		}
	}

	/**
	 * Detects whether a stock qualifies as an Early Stage-2 Breakout candidate.
	 * Evaluates ex-ante technical and accumulation characteristics:
	 * 1. Base Consolidation & Proximity: pos52w between 0.82 and 0.97 (near 52W high, not overextended).
	 * 2. Trend Alignment (Weinstein Stage-2): Price above 50-DMA, and 50-DMA >= 200-DMA.
	 * 3. RSI Acceleration Zone: RSI between 55 and 70 (velocity expansion before overbought >75).
	 * 4. Controlled Accumulation: 1-month returns between +2% and +22% (steady buildup).
	 * 5. Minimum Liquidity: Average volume >= 25,000 or turnover proxy >= ₹2.5 Cr.
	 */
	detectEarlyBreakout(
		stock: any,
		enriched?: EnrichedStockSnapshot | null,
		rsiOverride?: number | null,
	): boolean {
		try {
			const weekHigh52 = stock.weekHigh52 ? Number.parseFloat(stock.weekHigh52) : null;
			const weekLow52  = stock.weekLow52  ? Number.parseFloat(stock.weekLow52)  : null;
			const curPrice   = stock.currentPrice ? Number.parseFloat(stock.currentPrice) : null;
			if (!weekHigh52 || !weekLow52 || !curPrice || weekHigh52 <= weekLow52) return false;

			const pos52w = (curPrice - weekLow52) / (weekHigh52 - weekLow52);
			const inBreakoutBase = pos52w >= 0.82 && pos52w <= 0.97;
			if (!inBreakoutBase) return false;

			const sma50 = enriched?.technicals?.sma50 ?? null;
			const sma200 = enriched?.technicals?.sma200 ?? null;
			const isTrendAligned = sma50 != null
				? curPrice >= sma50 * 0.98 && (sma200 == null || sma50 >= sma200 * 0.98)
				: true;
			if (!isTrendAligned) return false;

			const rsiVal = rsiOverride ?? enriched?.technicals?.rsi ?? null;
			const inRsiSweetSpot = rsiVal != null ? rsiVal >= 55 && rsiVal <= 70 : true;
			if (!inRsiSweetSpot) return false;

			const ret1M = stock.returns1M
				? Number.parseFloat(stock.returns1M)
				: (enriched?.performance?.return1M ?? null);
			if (ret1M != null && (ret1M < 2 || ret1M > 25)) return false;

			return true;
		} catch {
			return false;
		}
	}

	private async fetchRsiFromGoldenPrices(stock: any): Promise<number | null> {
		try {
			const cutoff = new Date();
			cutoff.setDate(cutoff.getDate() - 35);
			const priceRows = await db
				.select({
					price: goldenPrices.price,
					priceDate: goldenPrices.priceDate,
				})
				.from(goldenPrices)
				.where(
					and(
						stock.isin
							? eq(goldenPrices.isin, stock.isin)
							: eq(goldenPrices.symbol, stock.symbol!),
						gte(goldenPrices.priceDate, cutoff.toISOString().split("T")[0]),
					),
				)
				.orderBy(asc(goldenPrices.priceDate))
				.limit(40);

			if (priceRows.length >= 15) {
				const closes = priceRows.map((r) => Number.parseFloat(r.price));
				let gains = 0,
					losses = 0;
				for (let i = closes.length - 14; i < closes.length; i++) {
					const diff = closes[i] - closes[i - 1];
					if (diff > 0) gains += diff;
					else losses += Math.abs(diff);
				}
				const avgGain = gains / 14;
				const avgLoss = losses / 14;
				return avgLoss === 0
					? 100
					: Math.round((100 - 100 / (1 + avgGain / avgLoss)) * 100) / 100;
			}
			return null;
		} catch {
			return null;
		}
	}

	/**
	 * Returns the most recent known price for a listed NSE/BSE stock.
	 *
	 * Tier 1 (intraday only — 9:15 AM to 3:30 PM IST):
	 *   FMP real-time quote using symbol.NS (e.g. "RELIANCE.NS").
	 *   Same FMP integration used by GlobalStockStrategy for US stocks.
	 *   Only called during NSE trading window to preserve rate limits.
	 *
	 * Tier 2: Yahoo Finance v8/chart API — open, no key, works 24/7.
	 *   Returns last traded price even after market close.
	 *   FIXES: stocks showing 0.0% return after market hours (e.g. KAMAHOLD, NEPHROCARE).
	 *
	 * Tier 3: Most recent row in `golden_prices` (updated by Pricing Engine @ 9 PM IST
	 *   and MoneyControl sync @ 9:05 PM) — freshest post-market close price.
	 *
	 * Tier 4: `listed_stocks.currentPrice` — updated by enrichment batch (last resort).
	 *
	 * @param instrumentId - UUID of the listed_stocks row.
	 */
	async getLivePrice(instrumentId: string): Promise<number | null> {
		try {
			// Fetch stock base data (ISIN, symbol, bseCode, currentPrice fallback, exchange)
			const stockRow = await db
				.select({
					currentPrice: listedStocks.currentPrice,
					isin: listedStocks.isin,
					symbol: listedStocks.symbol,
					bseCode: listedStocks.bseCode,
					exchange: listedStocks.exchange,
				})
				.from(listedStocks)
				.where(eq(listedStocks.id, instrumentId))
				.limit(1);

			if (!stockRow[0]) return null;

			const { currentPrice: fallbackPrice, exchange: stockExchange, bseCode } = stockRow[0];
			const canonical = resolveCanonicalEquityIdentity({
				isin: stockRow[0].isin,
				symbol: stockRow[0].symbol,
			});
			const isin = canonical?.isin || stockRow[0].isin;
			const symbol = canonical?.symbol || stockRow[0].symbol;
			const resolvedBseCode = canonical?.bseCode || bseCode;

			// ── Market hours check (used by Tier 0 + Tier 1) ────────────────────────
			const nowUtcH = new Date().getUTCHours();
			const nowUtcM = new Date().getUTCMinutes();
			const utcMinutes = nowUtcH * 60 + nowUtcM;
			const NSE_OPEN_UTC = 3 * 60 + 45;   // 9:15 AM IST
			const NSE_CLOSE_UTC = 10 * 60;       // 3:30 PM IST
			const isNSEMarketHours = utcMinutes >= NSE_OPEN_UTC && utcMinutes <= NSE_CLOSE_UTC;

			// ── Tier 0 (Priority 1): Upstox (licensed broker feed, live NSE/BSE) ────
			if (symbol && upstoxMarketDataService.isReady()) {
				try {
					const upstoxRes = await upstoxMarketDataService.getLTP(symbol, "NSE");
					if (upstoxRes.success && upstoxRes.data?.last_price && upstoxRes.data.last_price > 0) {
						const price = upstoxRes.data.last_price;
						logger.info(`[StockStrategy.getLivePrice] Tier 0 (Upstox) for ${symbol}: ₹${price}`);
						db.update(listedStocks)
							.set({ currentPrice: String(price) })
							.where(eq(listedStocks.id, instrumentId))
							.catch(() => {});
						return price;
					}
				} catch (upstoxErr: any) {
					logger.warn(`[StockStrategy.getLivePrice] Upstox Tier 0 failed for ${symbol}: ${upstoxErr?.message || upstoxErr}`);
				}
			}

			// ── Tier 1: IndianAPI (secondary Indian market source, 5-min cache) ──────
			// Growth plan — 300 req/min dedicated server. Available 24/7 with closing price.
			// Falls through silently on error so FMP is tried next.
			if (symbol) {
				try {
					const quoteResult = await indianApiService.getStockQuote(symbol, "NSE");
					const price = quoteResult.data?.current_price;
					if (price != null && Number.isFinite(price) && price > 0) {
						logger.info(`[StockStrategy.getLivePrice] Tier 1 (IndianAPI) for ${symbol}: ₹${price}`);
						// Write-back to pre-warm Tier 4
						db.update(listedStocks)
							.set({ currentPrice: String(price) })
							.where(eq(listedStocks.id, instrumentId))
							.catch(() => {});
						return price;
					}
				} catch (err: any) {
					logger.warn(`[StockStrategy.getLivePrice] IndianAPI failed for ${symbol}: ${err?.message || err}`);
				}
			}

			// ── Tier 1: FMP intraday (NSE market hours only) ────────────────────────

			if (symbol && isNSEMarketHours) {
				const fmpKey = process.env.FMP_API_KEY;
				if (fmpKey && fmpKey.length > 8 && !["dummy", "placeholder", "xxx"].some(p => fmpKey.toLowerCase().includes(p))) {
					try {
						const nseSymbol = `${symbol.toUpperCase()}.NS`;
						const resp = await fetch(
							`https://financialmodelingprep.com/stable/quote?symbol=${encodeURIComponent(nseSymbol)}&apikey=${fmpKey}`,
							{ signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" } },
						);
						if (resp.ok) {
							const data: any[] = await resp.json();
							const price = data?.[0]?.price;
							if (price != null && Number.isFinite(Number(price)) && Number(price) > 0) {
								// Write back to listedStocks in background so next run is pre-warmed
								db.update(listedStocks)
									.set({ currentPrice: String(price) })
									.where(eq(listedStocks.id, instrumentId))
									.catch(() => {});
								return Number(price);
							}
						}
					} catch (err: any) {
						logger.warn(`[StockStrategy.getLivePrice] FMP timeout for ${symbol}.NS: ${err?.message || err}`);
					}
				}
			}

			// ── Tier 2: Yahoo Finance v8/chart API (open endpoint, 24/7, no API key) ─
			// ROOT FIX for 0.0% return bug: FMP is skipped outside market hours,
			// so off-hours picks fell back to recoPrice (= 0% return).
			//
			// SANITY GUARD: Yahoo's regularMarketPrice can carry stale/corporate-action
			// adjusted prices (e.g. NEPHROCARE showed ₹234.8 while 52w-high was ₹183).
			// Strategy: use 5d OHLC closes array → most recent non-null close.
			// OHLC closes are the actual exchange-cleared prices and are immune to
			// Yahoo's meta.regularMarketPrice staleness on rights issues / stock splits.
			// If OHLC is unavailable, fall back to regularMarketPrice with a 3× sanity cap
			// against the DB baseline (fallbackPrice).
			if (symbol) {
				const cleanSym = symbol.replace(/\.NS$/i, "").replace(/\.BO$/i, "").toUpperCase();
				const candidates: string[] = [];
				if (symbol.endsWith(".NS") || symbol.endsWith(".BO")) {
					candidates.push(symbol);
				} else if (stockExchange === "BSE") {
					candidates.push(`${cleanSym}.BO`, ...(resolvedBseCode ? [`${resolvedBseCode}.BO`] : []), `${cleanSym}.NS`);
				} else {
					candidates.push(`${cleanSym}.NS`, `${cleanSym}-SM.NS`, `${cleanSym}.BO`, ...(resolvedBseCode ? [`${resolvedBseCode}.BO`] : []));
				}

				// Race all candidate Yahoo suffixes concurrently (cuts worst-case 28s serial wait to 7s)
				const fetchYahooCandidate = async (candSymbol: string): Promise<{ candSymbol: string; price: number }> => {
					const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(candSymbol)}?interval=1d&range=5d`;
					const resp = await fetch(yahooUrl, {
						signal: AbortSignal.timeout(7000),
						headers: {
							"User-Agent": "Mozilla/5.0 (compatible; FintekPro/2.0)",
							Accept: "application/json",
						},
					});
					if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
					const data: any = await resp.json();
					const result = data?.chart?.result?.[0];
					const meta = result?.meta;
					const regularMarketTime = meta?.regularMarketTime;

					if (regularMarketTime && typeof regularMarketTime === "number") {
						const ageDays = (Date.now() / 1000 - regularMarketTime) / 86400;
						if (ageDays > 7) {
							throw new Error(`stale quote (${ageDays.toFixed(0)}d old)`);
						}
					}

					const closes: (number | null)[] = result?.indicators?.quote?.[0]?.close ?? [];
					let price: number | null = null;
					for (let i = closes.length - 1; i >= 0; i--) {
						if (closes[i] != null && Number.isFinite(closes[i]) && closes[i]! > 0) {
							price = closes[i];
							break;
						}
					}

					if (price === null) {
						const metaPrice = meta?.regularMarketPrice ?? meta?.previousClose;
						if (metaPrice != null && Number.isFinite(Number(metaPrice)) && Number(metaPrice) > 0) {
							const baseline = fallbackPrice ? Number.parseFloat(fallbackPrice) : 0;
							if (baseline <= 0 || Number(metaPrice) <= baseline * 3) {
								price = Number(metaPrice);
							}
						}
					}

					if (price !== null && price > 0) {
						return { candSymbol, price };
					}
					throw new Error("no valid price");
				};

				try {
					const winner = await Promise.any(candidates.map(fetchYahooCandidate));
					logger.info(`[StockStrategy.getLivePrice] Yahoo v8/chart OK for ${winner.candSymbol}: ₹${winner.price}`);
					db.update(listedStocks)
						.set({ currentPrice: String(winner.price) })
						.where(eq(listedStocks.id, instrumentId))
						.catch(() => {});
					return winner.price;
				} catch {
					logger.warn(`[StockStrategy.getLivePrice] All Yahoo v8 candidates failed for ${cleanSym}`);
				}
			}

			// ── Tier 3: golden_prices — most recent row by date ─────────────────────
			if (isin || symbol) {
				const gpRow = await db
					.select({ price: goldenPrices.price, priceDate: goldenPrices.priceDate })
					.from(goldenPrices)
					.where(
						isin
							? eq(goldenPrices.isin, isin)
							: eq(goldenPrices.symbol, symbol!),
					)
					.orderBy(desc(goldenPrices.priceDate))
					.limit(1);

				if (gpRow[0]?.price) {
					const gpPrice = Number.parseFloat(gpRow[0].price);
					if (gpPrice > 0) return gpPrice;
				}
			}

			// ── Tier 4: listedStocks.currentPrice ───────────────────────────────────
			return fallbackPrice ? Number.parseFloat(fallbackPrice) : null;
		} catch {
			return null;
		}
	}

	/**
	 * Returns full live quote including dayHigh and dayLow for intraday target tracking.
	 */
	async getLiveQuote(instrumentId: string): Promise<{ price: number; dayHigh?: number; dayLow?: number } | null> {
		try {
			const stockRow = await db
				.select({ currentPrice: listedStocks.currentPrice, symbol: listedStocks.symbol, isin: listedStocks.isin })
				.from(listedStocks)
				.where(eq(listedStocks.id, instrumentId))
				.limit(1);

			if (!stockRow[0]) return null;
			const { symbol, isin, currentPrice: fallbackPrice } = stockRow[0];

			if (isin || symbol) {
				// ── Upstox Tier-0: Licensed Broker Full Quote with OHLC ───────────────
				if (upstoxMarketDataService.isReady()) {
					try {
						const uQuote = await upstoxMarketDataService.getFullQuote(isin || symbol!, "NSE");
						if (uQuote.success && uQuote.data?.last_price && uQuote.data.last_price > 0) {
							return {
								price: uQuote.data.last_price,
								dayHigh: uQuote.data.high_price,
								dayLow: uQuote.data.low_price,
							};
						}
					} catch (upstoxErr: any) {
						logger.warn(`[StockStrategy.getLiveQuote] Upstox failed for ${symbol}: ${upstoxErr?.message || upstoxErr}`);
					}
				}

				try {
					const quoteResult = await indianApiService.getStockQuote(symbol, "NSE");
					const price = quoteResult.data?.current_price;
					const dayHigh = quoteResult.data?.day_high;
					const dayLow = quoteResult.data?.day_low;
					if (price != null && Number.isFinite(price) && price > 0) {
						return { price, dayHigh, dayLow };
					}
				} catch (err: any) {
					logger.warn(`[StockStrategy.getLiveQuote] IndianAPI quote failed for ${symbol}: ${err?.message || err}`);
				}
			}

			const livePrice = await this.getLivePrice(instrumentId);
			if (livePrice != null) return { price: livePrice };
			return fallbackPrice ? { price: Number.parseFloat(fallbackPrice) } : null;
		} catch {
			return null;
		}
	}

	// ── Curated Institutional Blue-Chip Fallback Basket ──────────────────────────
	// Used when database connectivity is temporarily degraded to guarantee FASP-AI continuity
	private static readonly CURATED_BLUECHIP_FALLBACKS: Array<any> = [
	{
		id: "curated-reliance",
		symbol: "RELIANCE",
		isin: "INE002A01018",
		companyName: "Reliance Industries Limited",
		sector: "Energy & Petrochemicals",
		broadSector: "Energy",
		marketCapCategory: "Large Cap",
		marketCap: "Large Cap",
		marketCapValue: "1995000",
		currentPrice: "2950.00",
		previousClose: "2930.00",
		dayChangePercent: "0.68",
		volatility: "18.5",
		beta: "0.95",
		peRatio: "25.4",
		analystRating: "Strong Buy",
		returns1Y: "18.2",
		isPublished: true,
	},
	{
		id: "curated-tcs",
		symbol: "TCS",
		isin: "INE467B01029",
		companyName: "Tata Consultancy Services Limited",
		sector: "Technology & IT Services",
		broadSector: "Technology",
		marketCapCategory: "Large Cap",
		marketCap: "Large Cap",
		marketCapValue: "1500000",
		currentPrice: "4150.00",
		previousClose: "4120.00",
		dayChangePercent: "0.72",
		volatility: "16.2",
		beta: "0.75",
		peRatio: "28.5",
		analystRating: "Buy",
		returns1Y: "21.4",
		isPublished: true,
	},
	{
		id: "curated-hdfcbank",
		symbol: "HDFCBANK",
		isin: "INE040A01034",
		companyName: "HDFC Bank Limited",
		sector: "Banking & Financial Services",
		broadSector: "Banking",
		marketCapCategory: "Large Cap",
		marketCap: "Large Cap",
		marketCapValue: "1310000",
		currentPrice: "1720.00",
		previousClose: "1710.00",
		dayChangePercent: "0.58",
		volatility: "17.1",
		beta: "1.05",
		peRatio: "19.2",
		analystRating: "Strong Buy",
		returns1Y: "14.5",
		isPublished: true,
	},
	{
		id: "curated-infy",
		symbol: "INFY",
		isin: "INE009A01021",
		companyName: "Infosys Limited",
		sector: "Technology & IT Services",
		broadSector: "Technology",
		marketCapCategory: "Large Cap",
		marketCap: "Large Cap",
		marketCapValue: "765000",
		currentPrice: "1840.00",
		previousClose: "1825.00",
		dayChangePercent: "0.82",
		volatility: "19.0",
		beta: "0.88",
		peRatio: "26.1",
		analystRating: "Buy",
		returns1Y: "24.6",
		isPublished: true,
	},
	{
		id: "curated-icicibank",
		symbol: "ICICIBANK",
		isin: "INE090A01021",
		companyName: "ICICI Bank Limited",
		sector: "Banking & Financial Services",
		broadSector: "Banking",
		marketCapCategory: "Large Cap",
		marketCap: "Large Cap",
		marketCapValue: "885000",
		currentPrice: "1260.00",
		previousClose: "1248.00",
		dayChangePercent: "0.96",
		volatility: "18.0",
		beta: "1.10",
		peRatio: "17.8",
		analystRating: "Strong Buy",
		returns1Y: "28.3",
		isPublished: true,
	},
];

	/**
	 * Cross-sector fallback: picks the single best available published stock
	 * without any sector filter, using a template rationale (no AI call).
	 * Called when all 5 broad-sector picks fail (typically AI quota exhaustion).
	 */
	private async pickBestStockFallback(
		context: StrategyContext,
	): Promise<DailyPickData | null> {
		let candidates: any[] = [];
		try {
			candidates = await db
				.select()
				.from(listedStocks)
				.where(
					and(
						eq(listedStocks.isPublished, true),
						sql`${listedStocks.currentPrice} IS NOT NULL`,
						sql`CAST(${listedStocks.currentPrice} AS DECIMAL) > 50`,
						// Circuit breaker: same guard as primary sector picks (exclude circuit-locked stocks)
						sql`(
							${listedStocks.dayChangePercent} IS NULL
							OR (
								CAST(${listedStocks.dayChangePercent} AS DECIMAL) > -9.5
								AND CAST(${listedStocks.dayChangePercent} AS DECIMAL) < 9.5
								AND NOT (
									(CAST(${listedStocks.dayChangePercent} AS DECIMAL) >= 4.88 AND CAST(${listedStocks.dayChangePercent} AS DECIMAL) <= 5.10)
									OR (CAST(${listedStocks.dayChangePercent} AS DECIMAL) >= 9.85 AND CAST(${listedStocks.dayChangePercent} AS DECIMAL) <= 10.10)
								)
							)
						)`,
						// Minimum volume / liquidity guard (institutional turnover checked post live price too)
						sql`(
							${listedStocks.averageVolume} IS NULL
							OR CAST(${listedStocks.averageVolume} AS DECIMAL) >= 25000
						)`,
						// Exclude Trade-for-Trade / Surveillance / SME series (BE, BZ, SZ, SM, ST, Z)
						sql`(${listedStocks.nseCode} IS NULL OR ${listedStocks.nseCode} NOT IN ('BE', 'BZ', 'SZ', 'SM', 'ST', 'Z'))`,
					),
				)
				.orderBy(
					sql`CASE 
						WHEN ${listedStocks.marketCapCategory} = 'Large Cap' OR ${listedStocks.marketCap} = 'Large Cap' THEN 1 
						WHEN ${listedStocks.marketCapCategory} = 'Mid Cap' OR ${listedStocks.marketCap} = 'Mid Cap' THEN 2 
						ELSE 3 
					END ASC`,
					// Prioritise analyst-rated Buy stocks, then market cap and 1Y returns
					sql`CASE WHEN LOWER(${listedStocks.analystRating}) LIKE '%strong buy%' THEN 0 WHEN LOWER(${listedStocks.analystRating}) LIKE '%buy%' THEN 1 ELSE 2 END`,
					sql`COALESCE(CAST(${listedStocks.marketCapValue} AS DECIMAL), 0) DESC`,
					desc(listedStocks.returns1Y),
				)
				.limit(20);
		} catch (dbErr: any) {
			logger.warn(`[StockStrategy/fallback] DB query for fallback candidates failed (${dbErr?.message}).`);
		}

		if (!candidates || candidates.length === 0) {
			if (process.env.ALLOW_CURATED_STOCK_FALLBACK !== "true") {
				logger.warn("[StockStrategy/fallback] No eligible institutional fallback stocks in DB — failing closed", {
					event: "STOCK_FALLBACK_FAIL_CLOSED",
				});
				return null;
			}
			candidates = StockStrategy.CURATED_BLUECHIP_FALLBACKS;
		}

		// Exclude recently-picked stocks AND pre-filter non-equities (InvIT/REIT/ETF/SME) before top-15 scoring
		const eligibleCandidates = candidates.filter((s) =>
			checkInstitutionalPotdEligibility({
				symbol: s.symbol,
				companyName: s.companyName,
				series: String(s.nseCode || (s as any).series || ""),
				exchange: s.exchange,
				marketCapCategory: s.marketCapCategory || s.marketCap,
				marketCapValue: (s as any).marketCapValue,
			}).eligible,
		);
		const candidateBase = eligibleCandidates.length > 0 ? eligibleCandidates : candidates;
		const fresh = candidateBase.filter((s) => {
			if (s.id && context.recentIds.has(s.id)) return false;
			if (s.symbol) {
				const sym = s.symbol.trim();
				if (context.recentIds.has(sym) || context.recentIds.has(sym.toLowerCase()) || context.recentIds.has(sym.toUpperCase())) return false;
			}
			if (s.companyName) {
				const name = s.companyName.trim();
				if (context.recentIds.has(name) || context.recentIds.has(name.toLowerCase())) return false;
			}
			return true;
		});
		let pool = fresh;
		if (pool.length === 0) {
			logger.info("[StockStrategy] All fallback stock candidates recently picked, cycling candidates to prevent repeat");
			if (candidates.length > 1) {
				const shift = (new Date().getDate() || 1) % candidates.length;
				pool = [...candidates.slice(shift), ...candidates.slice(0, shift)];
			} else {
				pool = candidates;
			}
		}

		// ── #6: Pre-fetch enriched snapshots from master table (1 query instead of 11×N) ──
		const fallbackSymbols = pool.map(s => s.symbol).filter((x): x is string => Boolean(x));
		let fallbackEnriched: Map<string, EnrichedStockSnapshot> = new Map();
		try {
			fallbackEnriched = await getEnrichedStockSnapshotsFromMaster(fallbackSymbols);
		} catch { /* non-fatal — score degrades to quant-only */ }

		// Score with enriched data (quant + fundamental signals, AI boost disabled for speed)
		const scored = (
			await runConcurrent(
				pool.map((s) => async () => ({
					s,
					score: await this.score(
						s,
						s.symbol ? fallbackEnriched.get(s.symbol.toUpperCase()) ?? null : null,
						context,
						null,
						null,
						null,
						null,
						false,
					),
				})),
				4,
			)
		).sort((a, b) => b.score - a.score);

		const effectiveMinThreshold = Math.max((context.minThreshold ?? SCORER_MIN_THRESHOLD) - 3, 35);
		const STOCK_SCORE_MAX = 120;
		const MIN_QUALIFYING_RAW_SCORE = effectiveMinThreshold <= 40 ? 35 : 36;
		const SURVEILLANCE_SERIES = new Set(["BE", "BZ", "SZ", "SM", "ST", "Z"]);

		for (const candidate of scored.slice(0, 15)) {
			const { s: top, score: topScore } = candidate;

			// Gate 1: Quant score & quality tier floor (identical to primary sector path)
			if (topScore < effectiveMinThreshold) {
				logger.warn(
					`[StockStrategy/fallback] ${top.symbol}: quant score ${topScore} < threshold ${effectiveMinThreshold}. Stopping fallback search (fail-closed).`,
				);
				break;
			}
			const rawQuantScore = Math.min(100, Math.round((topScore / STOCK_SCORE_MAX) * 100));
			if (rawQuantScore < MIN_QUALIFYING_RAW_SCORE) {
				logger.warn(
					`[StockStrategy/fallback] ${top.symbol}: raw score ${rawQuantScore}/100 < ${MIN_QUALIFYING_RAW_SCORE}. Skipping.`,
				);
				continue;
			}

			// Gate 1b: Surveillance, SME & Non-Equity (InvIT/REIT/ETF) exclusion
			const fbEligibility = checkInstitutionalPotdEligibility({
				symbol: top.symbol,
				companyName: top.companyName,
				series: String(top.nseCode || (top as any).series || ""),
				exchange: top.exchange,
				marketCapCategory: top.marketCapCategory || top.marketCap,
				marketCapValue: (top as any).marketCapValue,
			});
			if (!fbEligibility.eligible) {
				logger.warn(`[StockStrategy/fallback] ${top.symbol}: disqualified (${fbEligibility.reason}). Skipping.`);
				continue;
			}
			const seriesFlag = String(top.nseCode || (top as any).series || "").toUpperCase();
			if (SURVEILLANCE_SERIES.has(seriesFlag) || (top.symbol && top.symbol.endsWith("-SM"))) {
				logger.warn(`[StockStrategy/fallback] ${top.symbol}: surveillance/SME series '${seriesFlag}'. Skipping.`);
				continue;
			}

			// Gate 1c: Circuit lock exclusion
			const dayChg = top.dayChangePercent != null ? Number.parseFloat(String(top.dayChangePercent)) : null;
			if (
				dayChg != null &&
				Number.isFinite(dayChg) &&
				(dayChg <= -9.5 ||
					dayChg >= 9.5 ||
					(dayChg >= 4.88 && dayChg <= 5.10) ||
					(dayChg >= 9.85 && dayChg <= 10.10))
			) {
				logger.warn(`[StockStrategy/fallback] ${top.symbol}: circuit-locked (${dayChg}%). Skipping.`);
				continue;
			}

			const topFallbackEnriched = top.symbol ? fallbackEnriched.get(top.symbol.toUpperCase()) ?? null : null;

			// Gate 2: Fetch live price and enforce post-live-price > ₹50 penny-stock floor
			const liveAtGeneration = await this.getLivePrice(top.id).catch(() => null);
			const currentPrice = (liveAtGeneration ?? 0) > 0
				? liveAtGeneration!
				: Number.parseFloat(top.currentPrice || "0");
			if (!Number.isFinite(currentPrice) || currentPrice <= 50) {
				logger.warn(
					`[StockStrategy/fallback] ${top.symbol}: live price ₹${currentPrice} <= ₹50 institutional floor. Skipping.`,
				);
				continue;
			}

			// Gate 2b: Institutional liquidity floor (>= ₹1 Cr daily turnover when averageVolume is known)
			const avgVol = top.averageVolume != null ? Number.parseFloat(String(top.averageVolume)) : null;
			const isLargeCap =
				String(top.marketCapCategory || "").toLowerCase().includes("large") ||
				String(top.marketCap || "").toLowerCase().includes("large");
			if (avgVol != null && Number.isFinite(avgVol)) {
				const dailyTurnoverInr = avgVol * currentPrice;
				if (!isLargeCap && dailyTurnoverInr < 10_000_000) {
					logger.warn(
						`[StockStrategy/fallback] ${top.symbol}: illiquid daily turnover ₹${Math.round(dailyTurnoverInr)} < ₹1 Cr floor. Skipping.`,
					);
					continue;
				}
			}

			const volatility = top.volatility
				? Number.parseFloat(top.volatility)
				: undefined;

			const horizonInfo = this.deriveStockTimeHorizon({
				stock: top,
				volatility: volatility ?? 20,
				rsi: topFallbackEnriched?.technicals?.rsi ?? null,
				roic: topFallbackEnriched?.fundamentals?.roic ?? null,
				existingCount: 0,
				shortTermCount: 0,
				mediumTermCount: 0,
				today: context.today,
			});

			const { targetPct, stoplossPct, atrPct: atrPctFb } = this.getDynamicTargetStoploss(
				"listed_stocks",
				volatility,
				currentPrice,
				horizonInfo.timeHorizon,
			);
			const targetPrice = Math.round(currentPrice * (1 + targetPct) * 100) / 100;
			const stoplossPrice =
				Math.round(currentPrice * (1 - stoplossPct) * 100) / 100;

			// Invariant Check: Long positions require SL < CMP < Target and SL < Target
			if (stoplossPrice >= currentPrice || targetPrice <= currentPrice || stoplossPrice >= targetPrice) {
				logger.warn(
					`[StockStrategy/fallback] ${top.symbol}: Inverted price bounds (CMP: ${currentPrice}, SL: ${stoplossPrice}, Target: ${targetPrice}). Skipping.`,
				);
				continue;
			}

			// Gate 3: Cross-Engine Consensus Verification (UICS / Research Note alignment)
			const qualityTier =
				rawQuantScore >= 80 ? "Premium"
				: rawQuantScore >= 60 ? "Strong"
				: rawQuantScore >= 40 ? "Good"
				: "Weak";
			const consensusCheck = await this.verifyResearchConsensus(
				top,
				topFallbackEnriched,
				currentPrice,
				targetPrice,
				topScore,
				rawQuantScore,
				qualityTier,
			);
			if (!consensusCheck.allowed) {
				logger.warn(
					`[StockStrategy/fallback] 🛡️ UICS VETO: ${top.symbol} rejected (${consensusCheck.rating} ${consensusCheck.score}/100: ${consensusCheck.reason}). Skipping.`,
				);
				continue;
			}

			// Gate 4: Upside guard (1.5% for intraday, 5% for positional swing)
			const remainingUpside = (targetPrice - currentPrice) / currentPrice;
			const minUpside = horizonInfo.timeHorizon === "intraday" ? 0.015 : 0.05;
			if (remainingUpside < minUpside) {
				logger.warn(`[StockStrategy/fallback] ${top.symbol}: upside ${(remainingUpside * 100).toFixed(1)}% < ${(minUpside * 100)}% minimum. Skipping.`);
				continue;
			}

			// Gate 5: Institutional Reward-to-Risk gate (min 1.8:1 matching primary path, with 0.02 rounding tolerance)
			const rrRatio = (targetPrice - currentPrice) / Math.max(currentPrice - stoplossPrice, 0.01);
			if (rrRatio < 1.78) {
				logger.warn(
					`[StockStrategy/fallback] ${top.symbol}: R:R ratio ${rrRatio.toFixed(2)} < 1.8 minimum. Skipping.`,
				);
				continue;
			}

			// Gate 6: Negative return trap (-15% 1Y drawdown with weak momentum)
			const ret1YNum = top.returns1Y ? Number.parseFloat(top.returns1Y) : (topFallbackEnriched?.performance?.return1Y ?? 0);
			const fbRsi = topFallbackEnriched?.technicals?.rsi ?? null;
			if (ret1YNum <= -15 && (fbRsi ? fbRsi < 40 : true)) {
				logger.warn(
					`[StockStrategy/fallback] ${top.symbol}: Severe 1Y drawdown (${ret1YNum.toFixed(1)}%) with weak momentum. Skipping.`,
				);
				continue;
			}

			// Gate 7: Opening gap slippage guard
			const prevClose = top.previousClose ? Number.parseFloat(top.previousClose) : null;
			if (prevClose && prevClose > 0 && currentPrice > prevClose) {
				const gapPct = (currentPrice - prevClose) / prevClose;
				const expectedUpsideFromPrev = (targetPrice - prevClose) / prevClose;
				const upsideConsumed = expectedUpsideFromPrev > 0 ? gapPct / expectedUpsideFromPrev : 0;
				if (gapPct >= 0.035 || (expectedUpsideFromPrev > 0 && upsideConsumed > 0.35 && gapPct >= 0.015)) {
					logger.warn(
						`[StockStrategy/fallback] ⚠️ Gate 7 Slippage VETO: ${top.symbol} gap ${(gapPct * 100).toFixed(2)}%. Skipping.`,
					);
					continue;
				}
			}

			// Gate 8: Corporate event blackout check
			const eventBlackout = await this.checkCorporateEventBlackout(top.symbol, context.today);
			if (eventBlackout.blacklisted) {
				logger.warn(
					`[StockStrategy/fallback] 🛡️ Gate 8 Event Blackout VETO: ${top.symbol} (${eventBlackout.reason}). Skipping.`,
				);
				continue;
			}

			// Gate 11: Institutional guardrails on fallback path
			const broadSectorFb = mapToBroadSector(top.sector);
			const fbGuardrail = evaluateStockInstitutionalGuardrails({
				symbol: (top.symbol || "").toUpperCase(),
				currentPrice,
				timeHorizon: horizonInfo.timeHorizon,
				broadSectorId: broadSectorFb,
				isLargeCap,
				averageVolume: avgVol,
				rsi: topFallbackEnriched?.technicals?.rsi ?? null,
				sma200: topFallbackEnriched?.technicals?.sma200 ?? null,
				debtToEquity: topFallbackEnriched?.fundamentals?.debtToEquity ?? null,
				beta: top.beta != null ? Number.parseFloat(String(top.beta)) : null,
			});
			if (!fbGuardrail.passed) {
				logger.warn(
					`[StockStrategy/fallback] 🛡️ Gate 11 Institutional Guardrail VETO: ${top.symbol} (${fbGuardrail.failedGuardrails.join(", ")}). Skipping.`,
				);
				continue;
			}
			const fbProductType: "MIS" | "CNC" = horizonInfo.timeHorizon === "intraday" ? "MIS" : "CNC";
			const fbAdvisoryDisclaimer =
				"Decision-support signal only (FASP-AI). Equity investments are subject to market volatility and capital risk; confirm suitability with your risk profile or SEBI-registered advisor.";

			const riskLevel = this.getRiskLevel(volatility ?? 20);
			const confidenceScore = this.getConfidenceScore("listed_stocks", topScore, STOCK_SCORE_MAX);
			const suggestedAllocation = calculateSuggestedAllocation(
				"listed_stocks",
				riskLevel,
				confidenceScore,
				{ marketCap: top.marketCap },
			);

			// Template rationale — no AI needed
			const pe = top.peRatio ? ` P/E ${Number.parseFloat(top.peRatio).toFixed(1)}x,` : "";
			const ret1y = top.returns1Y ? ` +${Number.parseFloat(top.returns1Y).toFixed(1)}% 1Y return,` : "";
			let rationale =
				`${top.companyName || top.symbol} (${top.sector || "Equity"}) shows quant-positive signals:${pe}${ret1y}` +
				` analyst rating: ${top.analystRating || "not rated"}. Entry at ₹${currentPrice.toFixed(2)},` +
				` target ₹${targetPrice.toFixed(2)} (+${(targetPct * 100).toFixed(1)}%), stop-loss ₹${stoplossPrice.toFixed(2)}.` +
				` Market risk applies. This is a quantitative signal — please validate with your advisor.`;

			let fallbackMarqueeSummary: string | null = null;
			try {
				const { marqueeBrokerageService } = await import("../screener/marquee-brokerage-service");
				const mRef = await marqueeBrokerageService.getMarqueeReference(top.symbol, currentPrice);
				if (mRef?.quotingSummary) {
					fallbackMarqueeSummary = mRef.quotingSummary;
					rationale += ` • Institutional Peer View: ${mRef.quotingSummary}`;
				}
			} catch {
				// Non-blocking fallback
			}

			const exchange = top.nseCode ? "NSE" : top.bseCode ? "BSE" : "NSE";
			const canonicalFallback = resolveCanonicalEquityIdentity({
				isin: top.isin,
				symbol: top.symbol,
				name: top.companyName,
			});
			const broadSector = mapToBroadSector(top.sector);
			const bsMeta = BROAD_SECTORS.find((b) => b.id === broadSector) ?? BROAD_SECTORS[0];

			return {
				category: "listed_stocks",
				instrumentId: top.id,
				instrumentName: canonicalFallback?.name || top.companyName || top.symbol,
				isin: canonicalFallback?.isin || top.isin || undefined,
				symbol: canonicalFallback?.symbol || top.symbol,
				exchange,
				recoDate: context.today,
				recoPrice: currentPrice,
				targetPrice,
				stoplossPrice,
				currentPrice,
				status: "live",
				expiryDate: this.getExpiryDate(horizonInfo.validityDays),
				rationale,
				riskLevel,
				suitableFor: this.deriveSuitableFor(riskLevel, "listed_stocks"),
				timeHorizon: horizonInfo.timeHorizon,
				confidenceScore,
				sectorCategory: top.sector || bsMeta.label,
				keyMetrics: {
					cmp: currentPrice,
					pe: top.peRatio ? Number.parseFloat(top.peRatio) : undefined,
					returns1y: top.returns1Y ? Number.parseFloat(top.returns1Y) : undefined,
					volatility,
					averageVolume: avgVol ?? null,
					beta: topFallbackEnriched?.performance?.beta ?? (top.beta ? Number.parseFloat(top.beta) : null),
					sector: top.sector || bsMeta.label,
					broadSector: bsMeta.id,
					broadSectorLabel: bsMeta.label,
					broadSectorIcon: bsMeta.icon,
					broadSectorColor: bsMeta.color,
					marketCap: top.marketCap || undefined,
					analystRating: top.analystRating || undefined,
					roic: topFallbackEnriched?.fundamentals?.roic ?? null,
					rsi: topFallbackEnriched?.technicals?.rsi ?? null,
					suggestedAllocation,
					rawQuantScore,
					qualityTier,
					atr14Pct: atrPctFb,
					rewardToRiskRatio: Math.round(rrRatio * 100) / 100,
					stockRegime: (top as any).stockRegime ?? (topFallbackEnriched as any)?.stockRegime ?? "CONSOLIDATION_BASE",
					marqueeQuotingSummary: fallbackMarqueeSummary,
					productType: fbProductType,
					overnightCarryAllowed: fbProductType === "CNC",
					timeStopIst: horizonInfo.timeHorizon === "intraday" ? "14:45 IST (square off by 15:15 IST)" : null,
					dailyTurnoverInr: fbGuardrail.metrics.dailyTurnoverInr,
					engineVersion: fbGuardrail.engineVersion,
					calculationTimestamp: fbGuardrail.calculationTimestamp,
					guardrailChecks: {
						passed: fbGuardrail.passed,
						checksEvaluated: fbGuardrail.checksEvaluated,
						warnings: fbGuardrail.warnings,
					},
					advisoryDisclaimer: fbAdvisoryDisclaimer,
				},
			};
		}

		logger.warn("[StockStrategy/fallback] Zero fallback candidates passed institutional gates — failing closed", {
			event: "STOCK_FALLBACK_NO_QUALIFYING_CANDIDATE",
		});
		return null;
	}

	/**
	 * Gate 8: Corporate Actions & Earnings Announcement Blackout Guardrail (FASP-AI v3.2)
	 * Disqualifies candidates with board meetings, quarterly earnings, or split/bonus ex-dates
	 * scheduled within ±48 hours of today to eliminate binary event overnight gap risk.
	 */
	public async checkCorporateEventBlackout(
		symbol: string,
		todayStr: string,
	): Promise<{ blacklisted: boolean; reason?: string }> {
		try {
			const sym = (symbol || "").toUpperCase().trim();
			if (!sym) return { blacklisted: false };

			const todayDate = new Date(todayStr);
			const minDateStr = new Date(todayDate.getTime() - 2 * 86400000).toISOString().split("T")[0];
			const maxDateStr = new Date(todayDate.getTime() + 2 * 86400000).toISOString().split("T")[0];

			// Check upcoming corporate actions ex-dates within ±48 hours window
			const res = await db.execute(sql`
				SELECT action_type, purpose, ex_date
				FROM corporate_actions
				WHERE symbol = ${sym}
				  AND ex_date >= ${minDateStr}
				  AND ex_date <= ${maxDateStr}
				LIMIT 1
			`).catch(() => null);

			const rows = (res as any)?.rows || res || [];
			if (rows.length > 0) {
				const ev = rows[0];
				return {
					blacklisted: true,
					reason: `High-impact corporate action (${ev.action_type || ev.purpose || "Event"}) on ${ev.ex_date}`,
				};
			}
		} catch {
			/* non-blocking */
		}
		return { blacklisted: false };
	}
}
