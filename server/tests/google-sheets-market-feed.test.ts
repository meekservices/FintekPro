import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
	fetchGoogleSheetsBenchmarks,
	isGoogleSheetsFeedConfigured,
	GOOGLE_SHEETS_FEED_VERSION,
} from "../services/google-sheets-market-feed";

describe("Google Workspace Sheets Market Data Feed", () => {
	const originalEnv = { ...process.env };

	beforeEach(() => {
		vi.restoreAllMocks();
	});

	afterEach(() => {
		process.env = { ...originalEnv };
	});

	it("reports unconfigured cleanly when FINTEKPRO_BENCHMARKS_SHEET_ID is absent", async () => {
		delete process.env.FINTEKPRO_BENCHMARKS_SHEET_ID;
		expect(isGoogleSheetsFeedConfigured()).toBe(false);
		const snap = await fetchGoogleSheetsBenchmarks(true);
		expect(snap).toBeNull();
	});

	it("parses Live_Quotes and Official_Macro_Rates and rejects out-of-corridor values", async () => {
		process.env.FINTEKPRO_BENCHMARKS_SHEET_ID = "test-sheet-123";
		process.env.GOOGLE_SHEETS_API_KEY = "test-api-key";
		delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;

		const mockPayload = {
			valueRanges: [
				{
					range: "Live_Quotes!A2:L100",
					values: [
						["IDX_NIFTY_50", "NIFTY50", "Nifty 50", "INDEX_INDIA", "INDEXNSE:NIFTY_50", 25658.4, -0.24, 26373.2, 22179.9, "INR", "NSE", "OK"],
						["IDX_SENSEX", "SENSEX", "BSE Sensex", "INDEX_INDIA", "INDEXBOM:SENSEX", 83654.21, -0.22, 85883.5, 71292.88, "INR", "BSE", "OK"],
						["FX_USDINR", "USDINR", "USD / INR", "FX", "CURRENCY:USDINR", 92.5801, 0.12, "", "", "INR", "FX", "OK"],
						// Out-of-corridor USDINR (must be rejected)
						["FX_USDINR", "USDINR", "USD / INR", "FX", "CURRENCY:USDINR", 5000, 0, "", "", "INR", "FX", "OK"],
						["INE002A01018", "RELIANCE", "Reliance Industries", "EQUITY_INDIA", "NSE:RELIANCE", 1278.8, 1.45, 1611.8, 1152.2, "INR", "NSE", "OK"],
					],
				},
				{
					range: "Official_Macro_Rates!A2:J50",
					values: [
						["YIELD_IN_10Y", "IN10Y", "India 10Y G-Sec", "RATES_INDIA", 6.74, "%", -0.02, "2026-12-11", "CCIL"],
						// Missing AsOfDate — must be skipped so unverified rows never enter
						["COMM_BRENT", "BRENT", "Brent Crude", "COMMODITY_GLOBAL", 79.5, "USD/bbl", 0, "", "ICE"],
					],
				},
			],
		};

		vi.spyOn(globalThis, "fetch").mockResolvedValue({
			ok: true,
			status: 200,
			json: async () => mockPayload,
		} as unknown as Response);

		const snap = await fetchGoogleSheetsBenchmarks(true);
		expect(snap).not.toBeNull();
		expect(snap?.engine_version).toBe(GOOGLE_SHEETS_FEED_VERSION);
		expect(snap?.indices.nifty50).toEqual({ price: 25658.4, changePercent: -0.24 });
		expect(snap?.indices.sensex).toEqual({ price: 83654.21, changePercent: -0.22 });
		expect(snap?.forex.usdInr).toBe(92.5801);
		expect(snap?.macro.gsec10Y).toBe(6.74);
		expect(snap?.macro.brentUsd).toBeUndefined();
		expect(snap?.equities.length).toBe(1);
		expect(snap?.rowsRejected).toBe(1);
		expect(snap?.advisoryDisclaimer).toContain("advisory");
	});
});
