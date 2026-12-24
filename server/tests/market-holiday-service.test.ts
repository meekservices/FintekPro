import { describe, it, expect } from "vitest";
import {
	generateUsMarketHolidaysForYear,
	marketHolidayService,
	parseUpstoxHolidaysPayload,
} from "../services/market-holiday-service";

describe("Market Holiday Service - Special Sessions & Weekend Precedence", () => {
	it("correctly recognizes special sessions (Muhurat Trading) on partial holidays even if on a weekend", () => {
		// 2026-11-08 is Diwali Laxmi Pujan (Sunday) with Muhurat Trading 18:15 to 19:15
		expect(marketHolidayService.hasSpecialSession("2026-11-08", "NSE")).toBe(true);
		expect(marketHolidayService.isMarketSessionDay("2026-11-08", "NSE")).toBe(true);

		const special = marketHolidayService.getSpecialSession("2026-11-08", "NSE");
		expect(special).toBeDefined();
		expect(special?.name).toBe("Muhurat Trading");
		expect(special?.startTime).toBe("18:15");
		expect(special?.endTime).toBe("19:15");
	});

	it("prioritizes partial holiday special session metadata over default weekend closure in getMarketStatus", () => {
		// Mock date during Muhurat Trading session: 2026-11-08 18:30 IST
		const status = marketHolidayService.getMarketStatus("NSE", "2026-11-08T13:00:00Z"); // 18:30 IST
		expect(status.isHoliday).toBe(true);
		expect(status.holidayName).toBe("Diwali (Laxmi Pujan)");
		expect(status.specialSession).toBeDefined();
		expect(status.specialSession?.name).toBe("Muhurat Trading");
		expect(status.tradingHours?.open).toBe("18:15");
		expect(status.tradingHours?.close).toBe("19:15");
		expect(status.reason).toContain("Muhurat Trading");
	});

	it("correctly identifies 2026-11-10 as Diwali Balipratipada full trading holiday (NSE & BSE closed)", () => {
		const holiday = marketHolidayService.getHoliday("2026-11-10", "NSE");
		expect(holiday).toBeDefined();
		expect(holiday?.name).toBe("Diwali Balipratipada");
		expect(holiday?.type).toBe("full");

		expect(marketHolidayService.isTradingDay("2026-11-10", "NSE")).toBe(false);
		expect(marketHolidayService.isTradingDay("2026-11-10", "BSE")).toBe(false);
		expect(marketHolidayService.hasSpecialSession("2026-11-10", "NSE")).toBe(false);
		expect(marketHolidayService.isMarketSessionDay("2026-11-10", "NSE")).toBe(false);

		const status = marketHolidayService.getMarketStatus("NSE", "2026-11-10T04:30:00Z"); // 10:00 AM IST
		expect(status.isOpen).toBe(false);
		expect(status.isHoliday).toBe(true);
		expect(status.holidayName).toBe("Diwali Balipratipada");
		expect(status.reason).toBe("Holiday - Diwali Balipratipada");
	});

	it("enforces all official NSE 2026 trading holidays per Circular Ref 172/2025", () => {
		const officialHolidays2026 = [
			{ date: "2026-01-26", name: "Republic Day" },
			{ date: "2026-03-03", name: "Holi" },
			{ date: "2026-03-26", name: "Shri Ram Navami" },
			{ date: "2026-03-31", name: "Shri Mahavir Jayanti" },
			{ date: "2026-04-03", name: "Good Friday" },
			{ date: "2026-04-14", name: "Dr. Baba Saheb Ambedkar Jayanti" },
			{ date: "2026-05-01", name: "Maharashtra Day" },
			{ date: "2026-05-28", name: "Bakri Id" },
			{ date: "2026-06-26", name: "Muharram" },
			{ date: "2026-09-14", name: "Ganesh Chaturthi" },
			{ date: "2026-10-02", name: "Mahatma Gandhi Jayanti" },
			{ date: "2026-10-20", name: "Dussehra" },
			{ date: "2026-11-10", name: "Diwali Balipratipada" },
			{ date: "2026-11-24", name: "Prakash Gurpurb Sri Guru Nanak Dev" },
			{ date: "2026-12-25", name: "Christmas" },
		];

		for (const h of officialHolidays2026) {
			const hol = marketHolidayService.getHoliday(h.date, "NSE");
			expect(hol, `Holiday for ${h.date} should exist`).toBeDefined();
			expect(hol?.type).toBe("full");
			expect(marketHolidayService.isTradingDay(h.date, "NSE")).toBe(false);
		}
	});

	it("correctly marks normal non-holiday weekends as closed", () => {
		// 2026-11-15 is a regular Sunday without any holiday or special session
		expect(marketHolidayService.isWeekendDay("2026-11-15")).toBe(true);
		expect(marketHolidayService.isTradingDay("2026-11-15", "NSE")).toBe(false);
		expect(marketHolidayService.hasSpecialSession("2026-11-15", "NSE")).toBe(false);
		expect(marketHolidayService.isMarketSessionDay("2026-11-15", "NSE")).toBe(false);
	});

	it("correctly marks full holidays as non-trading days without special sessions", () => {
		// 2026-01-26 is Republic Day (full holiday)
		const holiday = marketHolidayService.getHoliday("2026-01-26", "NSE");
		expect(holiday).toBeDefined();
		expect(holiday?.type).toBe("full");
		expect(marketHolidayService.isTradingDay("2026-01-26", "NSE")).toBe(false);
		expect(marketHolidayService.hasSpecialSession("2026-01-26", "NSE")).toBe(false);
	});
});

describe("Market Holiday Service - International Exchanges, 2027 Calendars & Annual Sync", () => {
	it("marks 2026-12-25 (Christmas Day) closed across all India and US exchanges", () => {
		for (const ex of ["NSE", "BSE", "MCX", "NCDEX", "NYSE", "NASDAQ", "CME"] as const) {
			expect(marketHolidayService.isTradingDay("2026-12-25", ex), `${ex} must be closed`).toBe(false);
			expect(marketHolidayService.isHoliday("2026-12-25", ex), `${ex} must be holiday`).toBe(true);
			const hol = marketHolidayService.getHoliday("2026-12-25", ex);
			expect(hol?.name).toContain("Christmas");
		}
		const nyseStatus = marketHolidayService.getMarketStatus("NYSE", "2026-12-25T16:00:00Z");
		expect(nyseStatus.isOpen).toBe(false);
		expect(nyseStatus.isHoliday).toBe(true);
	});

	it("marks 2027-01-01 closed for US exchanges and open for NSE", () => {
		for (const ex of ["NYSE", "NASDAQ", "CME"] as const) {
			expect(marketHolidayService.isTradingDay("2027-01-01", ex)).toBe(false);
		}
		expect(marketHolidayService.isTradingDay("2027-01-01", "NSE")).toBe(true);
	});

	it("enforces all 10 official 2027 NSE holidays (NSE/FAOP/78112) including Diwali Muhurat partial session", () => {
		const fullHolidays2027 = [
			"2027-01-26",
			"2027-03-10",
			"2027-03-22",
			"2027-03-26",
			"2027-04-14",
			"2027-04-15",
			"2027-04-19",
			"2027-05-17",
			"2027-06-16",
		];
		for (const d of fullHolidays2027) {
			const hol = marketHolidayService.getHoliday(d, "NSE");
			expect(hol, `Missing NSE holiday ${d}`).toBeDefined();
			expect(hol?.type).toBe("full");
			expect(marketHolidayService.isTradingDay(d, "NSE")).toBe(false);
		}
		const diwali = marketHolidayService.getHoliday("2027-10-29", "NSE");
		expect(diwali?.type).toBe("partial");
		expect(marketHolidayService.hasSpecialSession("2027-10-29", "NSE")).toBe(true);
		expect(marketHolidayService.isTradingDay("2027-10-29", "NSE")).toBe(false);
		expect(marketHolidayService.isMarketSessionDay("2027-10-29", "NSE")).toBe(true);
		expect(marketHolidayService.getHolidaysForYear(2027, "NSE").length).toBe(10);
	});

	it("enforces all 10 official 2027 NYSE/NASDAQ holidays and Good Friday CME exception", () => {
		const nyse2027 = [
			"2027-01-01",
			"2027-01-18",
			"2027-02-15",
			"2027-03-26",
			"2027-05-31",
			"2027-06-18",
			"2027-07-05",
			"2027-09-06",
			"2027-11-25",
			"2027-12-24",
		];
		for (const d of nyse2027) {
			expect(marketHolidayService.isTradingDay(d, "NYSE"), `NYSE ${d}`).toBe(false);
			expect(marketHolidayService.isTradingDay(d, "NASDAQ"), `NASDAQ ${d}`).toBe(false);
		}
		// Good Friday 2027-03-26: closed on NYSE/NASDAQ, not in CME holiday list
		expect(marketHolidayService.isHoliday("2027-03-26", "CME")).toBe(false);
		// Christmas Observed 2027-12-24: full closure on NYSE/NASDAQ/CME
		expect(marketHolidayService.isHoliday("2027-12-24", "CME")).toBe(true);
	});

	it("deterministically generates future US exchange calendars per NYSE Rule 7.2", () => {
		const y2028 = generateUsMarketHolidaysForYear(2028);
		// 2028-01-01 is Saturday -> omitted per NYSE Rule 7.2
		expect(y2028.holidays.some((h) => h.date === "2028-01-01")).toBe(false);
		expect(y2028.holidays.some((h) => h.date === "2027-12-31")).toBe(false);
		// 2028-07-03 is Monday -> early close 13:00 ET
		expect(y2028.earlyCloses.some((ec) => ec.date === "2028-07-03" && ec.closeTimeEt === "13:00")).toBe(true);
		const y2029 = generateUsMarketHolidaysForYear(2029);
		expect(y2029.holidays.length).toBe(10);
		const y2030 = generateUsMarketHolidaysForYear(2030);
		expect(y2030.holidays.length).toBe(10);
	});

	it("returns accurate US 13:00 ET early close times", () => {
		expect(marketHolidayService.getUsEarlyCloseTimeEt("2026-11-27", "NYSE")).toBe("13:00");
		expect(marketHolidayService.getUsEarlyCloseTimeEt("2026-12-24", "NYSE")).toBe("13:00");
		expect(marketHolidayService.getUsEarlyCloseTimeEt("2027-11-26", "NYSE")).toBe("13:00");
		expect(marketHolidayService.getUsEarlyCloseTimeEt("2026-12-16", "NYSE")).toBeNull();
		// 2027-12-24 is a full observed Christmas closure, not an early close
		expect(marketHolidayService.getUsEarlyCloseTimeEt("2027-12-24", "NYSE")).toBeNull();
	});

	it("parses Upstox /v2/market/holidays payload including special Muhurat session and skips settlement-only", () => {
		const muhuratStartUtc = Date.UTC(2027, 9, 29, 12, 45); // 18:15 IST
		const muhuratEndUtc = Date.UTC(2027, 9, 29, 13, 45); // 19:15 IST
		const parsed = parseUpstoxHolidaysPayload({
			status: "success",
			data: [
				{
					date: "2027-01-26",
					description: "Republic Day",
					holiday_type: "TRADING_HOLIDAY",
					closed_exchanges: ["NSE", "NFO", "BSE", "MCX"],
					open_exchanges: [],
				},
				{
					date: "2027-04-01",
					description: "Annual Bank Closing",
					holiday_type: "SETTLEMENT_HOLIDAY",
					closed_exchanges: [],
					open_exchanges: [{ exchange: "NSE" }],
				},
				{
					date: "2027-10-29",
					description: "Diwali Laxmi Pujan",
					holiday_type: "SPECIAL_TIMING",
					closed_exchanges: [],
					open_exchanges: [
						{ exchange: "NSE", start_time: muhuratStartUtc, end_time: muhuratEndUtc },
						{ exchange: "BSE", start_time: muhuratStartUtc, end_time: muhuratEndUtc },
					],
				},
			],
		});

		expect(parsed).toHaveLength(2);
		expect(parsed[0].date).toBe("2027-01-26");
		expect(parsed[0].type).toBe("full");
		expect(parsed[0].exchanges).toEqual(["NSE", "BSE", "MCX"]);
		expect(parsed[1].date).toBe("2027-10-29");
		expect(parsed[1].type).toBe("partial");
		expect(parsed[1].specialSession).toEqual({
			name: "Muhurat Trading",
			startTime: "18:15",
			endTime: "19:15",
		});
	});

	it("audits next-year readiness accurately in annual refresh", async () => {
		const report2026 = await marketHolidayService.runAnnualCalendarRefresh({
			trigger: "annual_cron",
			referenceDate: new Date("2026-12-24T10:00:00Z"),
			skipRemoteFetch: true,
			skipDbPersist: true,
			skipAlerts: true,
		});
		expect(report2026.audit.currentYear).toBe(2026);
		expect(report2026.audit.nextYear).toBe(2027);
		expect(report2026.audit.nextYearReady).toBe(true);

		const audit2030 = marketHolidayService.getCalendarAuditStatus(
			new Date("2030-12-15T10:00:00Z"),
		);
		expect(audit2030.currentYear).toBe(2030);
		expect(audit2030.nextYear).toBe(2031);
		expect(audit2030.indiaNextYearCount).toBe(0);
		expect(audit2030.usNextYearCount).toBeGreaterThanOrEqual(8);
		expect(audit2030.nextYearReady).toBe(false);
	});
});

