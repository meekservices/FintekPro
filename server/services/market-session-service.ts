/**
 * Market Session Service
 *
 * Authoritative source for NSE/BSE trading session windows.
 * Implements the revised Closing Auction Session (CAS) framework per
 * SEBI Circular dated October 15, 2026 (effective December 7, 2026),
 * superseding the initial August 3, 2026 CAS schedule.
 *
 * Exchange / Regulatory Circulars:
 *   SEBI: Revised Closing Auction Session (CAS) Framework (Oct 15, 2026; eff. Dec 7, 2026)
 *   SEBI: Pre-Open Two-Phase Restructure & Gold/Silver ETFs (Sep 7, 2026)
 *
 * GCR-compliant: structured logs, engine_version, no autonomous trade execution.
 */

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

export const MARKET_SESSION_VERSION = "market-session-v3.0-CAS-Dec2026-PreOpen-Sep2026";


// ---------------------------------------------------------------------------
// Session timing constants (all times in IST, 24-hour)
// ---------------------------------------------------------------------------

/**
 * NSE/BSE market session boundaries effective December 7, 2026
 * (SEBI Circular dated October 15, 2026).
 *
 * For F&O-ELIGIBLE cash stocks (eff. Dec 7, 2026):
 *   Pre-open:          09:00 – 09:15
 *   Continuous (CTS):  09:15 – 15:30  (unified across all cash stocks)
 *   CAS Transition:    15:30 – 15:31  (reference price = 15:15–15:30 VWAP, no orders)
 *   CAS Order Entry:   15:31 – 15:36  (limit + market orders)
 *   CAS Limit-Only:    15:36 – 15:40  (limit orders only; random close 15:38–15:40)
 *   CAS Matching:      15:40 – 15:45  (equilibrium closing price matching & confirmation)
 *   Post-Close:        15:50 – 16:00
 *
 * For NON-F&O cash stocks (unchanged):
 *   Continuous (CTS):  09:15 – 15:30
 *   VWAP Close:        15:30 (based on last 30-min VWAP, 15:00–15:30)
 *   Closed:            after 15:30
 *
 * Derivatives (F&O) rules (eff. Dec 7, 2026):
 *   - Non-expiring index derivatives & all stock derivatives trade until 15:45 IST.
 *   - Expiring index derivatives stop trading at 15:30 IST on expiry day.
 *   - Final expiry settlement price is delinked from CAS and uses 15:00–15:30 VWAP.
 *
 * CAS Price Band: ±3% from reference price (VWAP of 15:15–15:30 trades).
 * Stop-loss, IOC, and disclosed-quantity orders are NOT permitted in CAS.
 */
export const MARKET_SESSIONS = {
	PRE_OPEN: { startHHMM: "09:00", endHHMM: "09:15" },

	// For F&O-eligible cash stocks (eff. Dec 7, 2026)
	CONTINUOUS_FNO: { startHHMM: "09:15", endHHMM: "15:30" },
	CAS_TRANSITION: { startHHMM: "15:30", endHHMM: "15:31" },  // 1-min reference price calc (15:15–15:30 VWAP)
	CAS_ORDER_ENTRY: { startHHMM: "15:31", endHHMM: "15:36" }, // Limit + market
	CAS_LIMIT_ONLY: { startHHMM: "15:36", endHHMM: "15:40" },  // Limit only; random close 15:38–15:40
	CAS_MATCHING: { startHHMM: "15:40", endHHMM: "15:45" },    // Equilibrium matching & confirmation
	FNO_EXTENDED: { startHHMM: "15:30", endHHMM: "15:45" },    // Non-expiring index & all stock F&O until 15:45
	POST_CLOSE: { startHHMM: "15:50", endHHMM: "16:00" },

	// For non-F&O stocks (unchanged)
	CONTINUOUS_NON_FNO: { startHHMM: "09:15", endHHMM: "15:30" },

	// Expiry settlement & F&O cutoff rules (eff. Dec 7, 2026)
	FNO_EXPIRY_INDEX_CLOSE_HHMM: "15:30",
	FNO_REGULAR_CLOSE_HHMM: "15:45",
	FNO_EXPIRY_SETTLEMENT_VWAP_WINDOW: { startHHMM: "15:00", endHHMM: "15:30" },
	CAS_REFERENCE_VWAP_WINDOW: { startHHMM: "15:15", endHHMM: "15:30" },

	/**
	 * Initial CAS launch date (Aug 3, 2026) and revised CAS effective date (Dec 7, 2026).
	 */
	CAS_EFFECTIVE_DATE: new Date("2026-08-03T00:00:00+05:30"),
	CAS_REVISED_EFFECTIVE_DATE: new Date("2026-12-07T00:00:00+05:30"),

	/**
	 * CAS price band: ±3% from reference VWAP (15:15–15:30)
	 */
	CAS_PRICE_BAND_PCT: 3,

	/**
	 * Order types NOT permitted during CAS window
	 */
	CAS_PROHIBITED_ORDER_TYPES: ["stop_loss", "ioc", "disclosed_quantity"] as const,
} as const;

// ---------------------------------------------------------------------------
// Pre-open Call Auction Session Phases (effective September 7, 2026)
// ---------------------------------------------------------------------------
// Per NSE Circular (Sep 2026) — two-phase restructure to reduce price distortion
// from late-arriving market orders.
//
// Phase 1: 09:00–09:05 — Market AND limit orders accepted
// Phase 2: 09:05–09:10 — Limit orders ONLY
// Matching:  09:10–09:15 — Matching & price determination (no new orders)
//
// ALSO new (Sep 7, 2026): Gold & Silver ETFs now participate in pre-open
// call auction (SEBI/HO/47/11/11(1)2026-MRD-POD3/I/13804/2026)
// ---------------------------------------------------------------------------

export const PRE_OPEN_SESSIONS = {
	PHASE_1: { startHHMM: "09:00", endHHMM: "09:05", ordersAllowed: ["market", "limit"] as const },
	PHASE_2: { startHHMM: "09:05", endHHMM: "09:10", ordersAllowed: ["limit"] as const },
	MATCHING: { startHHMM: "09:10", endHHMM: "09:15", ordersAllowed: [] as const },
	/** Effective date of pre-open two-phase restructure */
	EFFECTIVE_DATE: new Date("2026-09-07T00:00:00+05:30"),
} as const;

export type PreOpenPhase = "phase1" | "phase2" | "matching" | null;


export type MarketSession =
	| "pre_open"
	| "continuous"
	| "cas_transition"
	| "cas_order_entry"
	| "cas_limit_only"
	| "cas_matching"
	| "fno_extended"
	| "closed";


// ---------------------------------------------------------------------------
// Time helper: convert HH:MM string to minutes-since-midnight
// ---------------------------------------------------------------------------
function toMinutes(hhmm: string): number {
	const [hh, mm] = hhmm.split(":").map(Number);
	return hh * 60 + mm;
}

function nowISTMinutes(): number {
	const now = new Date();
	// IST = UTC + 5:30 = UTC + 330 minutes
	const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
	return (utcMinutes + 330) % (24 * 60);
}

// ---------------------------------------------------------------------------
// Core API
// ---------------------------------------------------------------------------

/**
 * Determine the current NSE/BSE market session for a given stock.
 *
 * @param isFnoEligible - Whether the stock has active F&O contracts
 * @param nowIST        - Optional: override current time (for testing)
 * @returns MarketSession
 *
 * GCR: This function is purely informational — it NEVER executes trades.
 */
export function getMarketSession(
	isFnoEligible: boolean,
	nowIST?: Date,
): MarketSession {
	const now = nowIST ?? new Date();

	// CAS session rules only apply after August 3, 2026; revised Dec 7, 2026 schedule applies thereafter
	const casActive = now >= MARKET_SESSIONS.CAS_EFFECTIVE_DATE;
	const revisedCasActive = now >= MARKET_SESSIONS.CAS_REVISED_EFFECTIVE_DATE;

	const mins = nowIST
		? nowIST.getHours() * 60 + nowIST.getMinutes()
		: nowISTMinutes();

	const PRE_OPEN_START = toMinutes(MARKET_SESSIONS.PRE_OPEN.startHHMM);
	const PRE_OPEN_END = toMinutes(MARKET_SESSIONS.PRE_OPEN.endHHMM);
	const sessionEndMins = revisedCasActive ? toMinutes("15:45") : toMinutes("15:40");

	if (mins < PRE_OPEN_START || mins >= sessionEndMins) {
		return "closed";
	}
	if (mins < PRE_OPEN_END) return "pre_open";

	if (!isFnoEligible || !casActive) {
		// Non-F&O stocks: continuous until 15:30, then closed
		return mins < toMinutes("15:30") ? "continuous" : "closed";
	}

	if (revisedCasActive) {
		// Revised SEBI Circular (Oct 15, 2026; effective Dec 7, 2026)
		if (mins < toMinutes("15:30")) return "continuous";
		if (mins < toMinutes("15:31")) return "cas_transition";
		if (mins < toMinutes("15:36")) return "cas_order_entry";
		if (mins < toMinutes("15:40")) return "cas_limit_only";
		if (mins < toMinutes("15:45")) return "cas_matching";
		return "closed";
	}

	// Historical Aug 3 – Dec 6, 2026 CAS schedule
	if (mins < toMinutes("15:15")) return "continuous";
	if (mins < toMinutes("15:20")) return "cas_transition";
	if (mins < toMinutes("15:25")) return "cas_order_entry";
	if (mins < toMinutes("15:30")) return "cas_limit_only";
	if (mins < toMinutes("15:35")) return "cas_matching";
	if (mins < toMinutes("15:40")) return "fno_extended";
	return "closed";
}

/**
 * Returns true if the current time falls within any phase of the CAS window
 * (transition, order entry, limit-only, or matching) for F&O stocks.
 *
 * Use this to apply caution flags on signals/picks for F&O-eligible stocks.
 */
export function isClosingAuctionWindow(nowIST?: Date): boolean {
	const session = getMarketSession(true, nowIST);
	return (
		session === "cas_transition" ||
		session === "cas_order_entry" ||
		session === "cas_limit_only" ||
		session === "cas_matching"
	);
}

/**
 * Check whether a stock is eligible for the Closing Auction Session
 * by looking up the `has_fno_contract` flag in the `listed_stocks` table.
 *
 * Caches per request — no global in-memory cache (Cloud Run stateless).
 *
 * @param symbol - NSE/BSE stock symbol
 */
export async function isStockCASEligible(symbol: string): Promise<boolean> {
	try {
		const rows = await db.execute(
			sql`SELECT has_fno_contract FROM listed_stocks WHERE symbol = ${symbol} AND is_active = true LIMIT 1`,
		);
		// Cast through unknown first to satisfy TS strict overlap check (TS2352)
		const row = (rows as unknown as { rows: { has_fno_contract: boolean }[] }).rows?.[0];
		return row?.has_fno_contract === true;
	} catch (err: unknown) {
		// Non-fatal: default to false (conservative — don't block anything)
		logger.warn("[MarketSessionService] Failed to check has_fno_contract", {
			symbol,
			error: err instanceof Error ? err.message : String(err),
		});
		return false;
	}
}

/**
 * Returns a human-readable description of the current market session
 * for display in UI/adviser dashboards.
 */
export function describeMarketSession(session: MarketSession): string {
	const descriptions: Record<MarketSession, string> = {
		pre_open: "Pre-open session (09:00–09:15 IST)",
		continuous: "Continuous trading session",
		cas_transition:
			"Closing Auction transition (15:30–15:31 IST) — reference price calculation (15:15–15:30 VWAP), no orders",
		cas_order_entry:
			"Closing Auction — order entry open (15:31–15:36 IST), limit & market orders allowed",
		cas_limit_only:
			"Closing Auction — limit orders only (15:36–15:40 IST), random system closure between 15:38–15:40",
		cas_matching:
			"Closing Auction — order matching & equilibrium closing price confirmation (15:40–15:45 IST)",
		fno_extended:
			"F&O session (15:30–15:45 IST) — non-expiring index & stock derivatives (expiring index F&O closes at 15:30)",
		closed: "Market closed",
	};
	return descriptions[session];
}

/**
 * CAS caution disclaimer for signals/picks generated during the auction window.
 * Must be surfaced to advisers and investors per FASP-AI v1.0 disclosure rules.
 */
export const CAS_WINDOW_DISCLAIMER =
	"⚠️ This stock is in the NSE/BSE Closing Auction Session (3:30–3:45 PM IST). " +
	"The final closing price is being determined via competitive equilibrium auction (±3% of 3:15–3:30 PM VWAP) and may differ " +
	"from the continuous session price. Expiring F&O contracts settle on 3:00–3:30 PM VWAP. " +
	"Stop-loss, IOC, and disclosed-quantity orders are not permitted during this window. " +
	"(SEBI Circular Oct 15, 2026 — effective December 7, 2026)";

// ---------------------------------------------------------------------------
// Pre-Open Phase API (Sep 7, 2026 two-phase restructure)
// ---------------------------------------------------------------------------

/**
 * Returns the current pre-open session phase for NSE/BSE.
 *
 * Phases (effective Sep 7, 2026):
 *   phase1  — 09:00–09:05 IST: market + limit orders accepted
 *   phase2  — 09:05–09:10 IST: limit orders only
 *   matching — 09:10–09:15 IST: matching & price determination, no new orders
 *   null    — not in pre-open window (or framework not yet effective)
 *
 * @param nowIST - Optional time override for testing
 * GCR: Informational only — never executes orders.
 */
export function getPreOpenPhase(nowIST?: Date): PreOpenPhase {
	const now = nowIST ?? new Date();

	// Only apply two-phase structure from Sep 7, 2026 onwards
	if (now < PRE_OPEN_SESSIONS.EFFECTIVE_DATE) return null;

	const mins = nowIST
		? nowIST.getHours() * 60 + nowIST.getMinutes()
		: nowISTMinutes();

	const PHASE1_START = toMinutes(PRE_OPEN_SESSIONS.PHASE_1.startHHMM); // 540 (09:00)
	const PHASE1_END   = toMinutes(PRE_OPEN_SESSIONS.PHASE_1.endHHMM);   // 545 (09:05)
	const PHASE2_END   = toMinutes(PRE_OPEN_SESSIONS.PHASE_2.endHHMM);   // 550 (09:10)
	const MATCH_END    = toMinutes(PRE_OPEN_SESSIONS.MATCHING.endHHMM);  // 555 (09:15)

	if (mins < PHASE1_START || mins >= MATCH_END) return null;
	if (mins < PHASE1_END)  return "phase1";
	if (mins < PHASE2_END)  return "phase2";
	return "matching";
}

/**
 * Human-readable description of the current pre-open phase.
 * Returns null when not in pre-open.
 */
export function describePreOpenPhase(phase: PreOpenPhase): string | null {
	if (!phase) return null;
	const descriptions: Record<NonNullable<PreOpenPhase>, string> = {
		phase1:   "Pre-open Phase 1 (09:00–09:05 IST) — Market & limit orders accepted",
		phase2:   "Pre-open Phase 2 (09:05–09:10 IST) — Limit orders only",
		matching: "Pre-open Matching (09:10–09:15 IST) — Price determination, no new orders",
	};
	return descriptions[phase];
}

export const PRE_OPEN_PHASE_DISCLAIMER =
	"ℹ️ The pre-open session is now two-phase (NSE/BSE, effective Sep 7, 2026): " +
	"Phase 1 (09:00–09:05): market + limit orders. " +
	"Phase 2 (09:05–09:10): limit orders only. " +
	"Matching (09:10–09:15): price determination — no new orders accepted.";

