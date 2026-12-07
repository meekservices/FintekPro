import { describe, it, expect } from "vitest";
import {
	getMarketSession,
	isClosingAuctionWindow,
	MARKET_SESSIONS,
	MARKET_SESSION_VERSION,
	CAS_WINDOW_DISCLAIMER,
} from "../services/market-session-service";

function istDate(dateStr: string, hh: number, mm: number): Date {
	const d = new Date(`${dateStr}T00:00:00+05:30`);
	d.setHours(hh, mm, 0, 0);
	return d;
}

describe("Market Session Service — SEBI Revised CAS Framework (Effective Dec 7, 2026)", () => {
	it("applies revised Dec 7, 2026 CAS windows for F&O-eligible cash stocks", () => {
		expect(MARKET_SESSION_VERSION).toContain("CAS-Dec2026");
		expect(CAS_WINDOW_DISCLAIMER).toContain("3:30–3:45 PM IST");
		expect(MARKET_SESSIONS.CAS_REFERENCE_VWAP_WINDOW).toEqual({ startHHMM: "15:15", endHHMM: "15:30" });
		expect(MARKET_SESSIONS.FNO_EXPIRY_SETTLEMENT_VWAP_WINDOW).toEqual({ startHHMM: "15:00", endHHMM: "15:30" });

		// Regular continuous trading now runs uniformly until 15:30
		expect(getMarketSession(true, istDate("2026-12-07", 15, 20))).toBe("continuous");
		expect(isClosingAuctionWindow(istDate("2026-12-07", 15, 20))).toBe(false);

		// 15:30–15:31: CAS Transition
		expect(getMarketSession(true, istDate("2026-12-07", 15, 30))).toBe("cas_transition");
		expect(isClosingAuctionWindow(istDate("2026-12-07", 15, 30))).toBe(true);

		// 15:31–15:36: CAS Order Entry (Limit + Market)
		expect(getMarketSession(true, istDate("2026-12-07", 15, 33))).toBe("cas_order_entry");

		// 15:36–15:40: CAS Limit-Only (random close 15:38–15:40)
		expect(getMarketSession(true, istDate("2026-12-07", 15, 37))).toBe("cas_limit_only");

		// 15:40–15:45: CAS Matching & Confirmation
		expect(getMarketSession(true, istDate("2026-12-07", 15, 42))).toBe("cas_matching");

		// 15:45+: Closed
		expect(getMarketSession(true, istDate("2026-12-07", 15, 45))).toBe("closed");
		expect(isClosingAuctionWindow(istDate("2026-12-07", 15, 45))).toBe(false);
	});

	it("keeps non-F&O cash stocks on 09:15–15:30 continuous trading with close at 15:30", () => {
		expect(getMarketSession(false, istDate("2026-12-07", 15, 29))).toBe("continuous");
		expect(getMarketSession(false, istDate("2026-12-07", 15, 30))).toBe("closed");
	});

	it("preserves historical Aug 3 – Dec 6, 2026 CAS boundaries for backtesting replay", () => {
		expect(getMarketSession(true, istDate("2026-10-15", 15, 16))).toBe("cas_transition");
		expect(getMarketSession(true, istDate("2026-10-15", 15, 22))).toBe("cas_order_entry");
		expect(getMarketSession(true, istDate("2026-10-15", 15, 32))).toBe("cas_matching");
	});
});
