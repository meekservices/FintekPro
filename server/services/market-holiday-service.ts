import {
	format,
	addDays,
	parseISO,
	getDay,
} from "date-fns";
import { logger } from "../logger";

// Supported exchanges across regions
type IndianExchange = "NSE" | "BSE" | "MCX" | "NCDEX";
type USExchange = "NYSE" | "NASDAQ" | "CME";
type EUExchange = "LSE" | "EURONEXT" | "XETRA" | "SIX";
type APACExchange = "SGX" | "HKEX" | "TSE" | "ASX";
type Exchange = IndianExchange | USExchange | EUExchange | APACExchange;

// Regions for bank and trading holidays
type Region =
	| "IN"
	| "IN-MH"
	| "IN-KA"
	| "IN-DL"
	| "IN-TN"
	| "IN-GJ"
	| "IN-WB"
	| "IN-KL"
	| "US"
	| "UK"
	| "EU"
	| "SG"
	| "HK"
	| "JP"
	| "AU";

interface MarketHoliday {
	date: string;
	name: string;
	description?: string;
	exchanges: Exchange[];
	type: "full" | "partial";
	region?: Region;
	specialSession?: {
		name: string;
		startTime: string;
		endTime: string;
	};
}

interface BankHoliday {
	date: string;
	name: string;
	description?: string;
	regions: Region[];
	type: "national" | "state" | "restricted";
	applicableTo?: string[];
}

interface MarketStatus {
	isOpen: boolean;
	isHoliday: boolean;
	isWeekend: boolean;
	holidayName?: string;
	reason: string;
	nextTradingDay: string;
	nextTradingDayName: string;
	specialSession?: {
		name: string;
		startTime: string;
		endTime: string;
	};
	tradingHours?: {
		open: string;
		close: string;
	};
}

interface TradingCalendarDay {
	date: string;
	dayOfWeek: string;
	isTrading: boolean;
	isHoliday: boolean;
	isWeekend: boolean;
	holidayName?: string;
	specialSession?: string;
}

interface UsEarlyClose {
	date: string;
	name: string;
	closeTimeEt: string;
	exchanges: USExchange[];
}

interface CalendarAuditStatus {
	checkedAt: string;
	currentYear: number;
	nextYear: number;
	indiaCurrentYearCount: number;
	indiaNextYearCount: number;
	usCurrentYearCount: number;
	usNextYearCount: number;
	nextYearReady: boolean;
	lastAnnualSyncAt: string | null;
	lastSyncTrigger: string | null;
}

interface AnnualHolidaySyncReport {
	trigger: string;
	syncedAt: string;
	latencyMs: number;
	upstoxFetched: number;
	upstoxMergedYears: number[];
	upstoxWarning?: string;
	persistedToDb: boolean;
	alertsFired: string[];
	audit: CalendarAuditStatus;
}

interface PersistedHolidayPayload {
	version: string;
	lastAnnualSyncAt: string;
	lastSyncTrigger: string;
	indiaHolidaysByYear: Record<string, MarketHoliday[]>;
	internationalHolidaysByYear: Record<string, MarketHoliday[]>;
	usEarlyClosesByYear: Record<string, UsEarlyClose[]>;
}

const INDIAN_EXCHANGES: ReadonlySet<Exchange> = new Set([
	"NSE",
	"BSE",
	"MCX",
	"NCDEX",
]);
const US_EXCHANGES: ReadonlySet<Exchange> = new Set(["NYSE", "NASDAQ", "CME"]);
const HOLIDAY_SETTINGS_KEY = "market_holiday_calendar_v1";
const UPSTOX_HOLIDAYS_URL = "https://api.upstox.com/v2/market/holidays";
const HOLIDAY_ENGINE_VERSION = "2.0.0";
const DB_HYDRATION_TTL_MS = 6 * 60 * 60 * 1000;

const EXPLICIT_2026_US_EARLY_CLOSES: UsEarlyClose[] = [
	{
		date: "2026-11-27",
		name: "Day After Thanksgiving (Early Close)",
		closeTimeEt: "13:00",
		exchanges: ["NYSE", "NASDAQ"],
	},
	{
		date: "2026-12-24",
		name: "Christmas Eve (Early Close)",
		closeTimeEt: "13:00",
		exchanges: ["NYSE", "NASDAQ"],
	},
];

function formatUtcDate(year: number, monthIndex0: number, day: number): string {
	return new Date(Date.UTC(year, monthIndex0, day)).toISOString().slice(0, 10);
}

function getNthWeekdayOfMonthUtc(
	year: number,
	monthIndex0: number,
	targetWeekday: number,
	n: number,
): number {
	const firstDayWeekday = new Date(Date.UTC(year, monthIndex0, 1)).getUTCDay();
	const offset = (targetWeekday - firstDayWeekday + 7) % 7;
	return 1 + offset + (n - 1) * 7;
}

function getLastWeekdayOfMonthUtc(
	year: number,
	monthIndex0: number,
	targetWeekday: number,
): number {
	const lastDayDate = new Date(Date.UTC(year, monthIndex0 + 1, 0));
	const lastDay = lastDayDate.getUTCDate();
	const lastWeekday = lastDayDate.getUTCDay();
	const offset = (lastWeekday - targetWeekday + 7) % 7;
	return lastDay - offset;
}

function computeEasterSundayUtc(year: number): {
	monthIndex0: number;
	day: number;
} {
	// Anonymous Gregorian algorithm (Meeus/Jones/Butcher)
	const a = year % 19;
	const b = Math.floor(year / 100);
	const c = year % 100;
	const d = Math.floor(b / 4);
	const e = b % 4;
	const f = Math.floor((b + 8) / 25);
	const g = Math.floor((b - f + 1) / 3);
	const h = (19 * a + b - d - g + 15) % 30;
	const i = Math.floor(c / 4);
	const k = c % 4;
	const l = (32 + 2 * e + 2 * i - h - k) % 7;
	const m = Math.floor((a + 11 * h + 22 * l) / 451);
	const month = Math.floor((h + l - 7 * m + 114) / 31); // 3=March, 4=April
	const day = ((h + l - 7 * m + 114) % 31) + 1;
	return { monthIndex0: month - 1, day };
}

function applyStandardUsObservedDate(
	year: number,
	monthIndex0: number,
	day: number,
): { date: string; observed: boolean } {
	const dt = new Date(Date.UTC(year, monthIndex0, day));
	const dow = dt.getUTCDay();
	if (dow === 6) {
		const fri = new Date(Date.UTC(year, monthIndex0, day - 1));
		return { date: fri.toISOString().slice(0, 10), observed: true };
	}
	if (dow === 0) {
		const mon = new Date(Date.UTC(year, monthIndex0, day + 1));
		return { date: mon.toISOString().slice(0, 10), observed: true };
	}
	return { date: dt.toISOString().slice(0, 10), observed: false };
}

/**
 * Generates deterministic US exchange holidays (NYSE, NASDAQ, CME) and 13:00 ET early closes
 * following NYSE Rule 7.2 for any calendar year.
 *
 * Purpose   : Guarantees US holiday & early-close calendars never go stale at year rollover.
 * Inputs    : year - 4-digit calendar year (e.g. 2027, 2028)
 * Outputs   : { holidays, earlyCloses } sorted chronologically by YYYY-MM-DD
 * Edge cases: When Jan 1 falls on Saturday, NYSE Rule 7.2 omits the prior-Dec-31 closure.
 *             Good Friday applies to NYSE/NASDAQ only (CME remains open/special schedule).
 */
export function generateUsMarketHolidaysForYear(year: number): {
	holidays: MarketHoliday[];
	earlyCloses: UsEarlyClose[];
} {
	const allUsExchanges: Exchange[] = ["NYSE", "NASDAQ", "CME"];
	const holidays: MarketHoliday[] = [];
	const earlyCloses: UsEarlyClose[] = [];

	// New Year's Day (Jan 1): if Sunday -> Mon Jan 2; if Saturday -> omitted per NYSE Rule 7.2
	const nyDow = new Date(Date.UTC(year, 0, 1)).getUTCDay();
	if (nyDow === 0) {
		holidays.push({
			date: formatUtcDate(year, 0, 2),
			name: "New Year's Day (Observed)",
			exchanges: allUsExchanges,
			type: "full",
			region: "US",
		});
	} else if (nyDow !== 6) {
		holidays.push({
			date: formatUtcDate(year, 0, 1),
			name: "New Year's Day",
			exchanges: allUsExchanges,
			type: "full",
			region: "US",
		});
	}

	// Martin Luther King Jr. Day: 3rd Monday of January
	const mlkDay = getNthWeekdayOfMonthUtc(year, 0, 1, 3);
	holidays.push({
		date: formatUtcDate(year, 0, mlkDay),
		name: "Martin Luther King Jr. Day",
		exchanges: allUsExchanges,
		type: "full",
		region: "US",
	});

	// Presidents' Day (Washington's Birthday): 3rd Monday of February
	const presDay = getNthWeekdayOfMonthUtc(year, 1, 1, 3);
	holidays.push({
		date: formatUtcDate(year, 1, presDay),
		name: "Presidents' Day",
		exchanges: allUsExchanges,
		type: "full",
		region: "US",
	});

	// Good Friday: 2 days before Easter Sunday (NYSE & NASDAQ closed; CME excluded)
	const easter = computeEasterSundayUtc(year);
	const goodFriday = new Date(
		Date.UTC(year, easter.monthIndex0, easter.day - 2),
	);
	holidays.push({
		date: goodFriday.toISOString().slice(0, 10),
		name: "Good Friday",
		exchanges: ["NYSE", "NASDAQ"],
		type: "full",
		region: "US",
	});

	// Memorial Day: last Monday of May
	const memorialDay = getLastWeekdayOfMonthUtc(year, 4, 1);
	holidays.push({
		date: formatUtcDate(year, 4, memorialDay),
		name: "Memorial Day",
		exchanges: allUsExchanges,
		type: "full",
		region: "US",
	});

	// Juneteenth National Independence Day: June 19 (observed)
	const juneteenth = applyStandardUsObservedDate(year, 5, 19);
	holidays.push({
		date: juneteenth.date,
		name: juneteenth.observed ? "Juneteenth (Observed)" : "Juneteenth",
		exchanges: allUsExchanges,
		type: "full",
		region: "US",
	});

	// Independence Day: July 4 (observed)
	const july4 = applyStandardUsObservedDate(year, 6, 4);
	holidays.push({
		date: july4.date,
		name: july4.observed
			? "Independence Day (Observed)"
			: "Independence Day",
		exchanges: allUsExchanges,
		type: "full",
		region: "US",
	});

	// Early close: July 3 if Mon-Thu
	const july3Dow = new Date(Date.UTC(year, 6, 3)).getUTCDay();
	if (july3Dow >= 1 && july3Dow <= 4) {
		earlyCloses.push({
			date: formatUtcDate(year, 6, 3),
			name: "Day Before Independence Day (Early Close)",
			closeTimeEt: "13:00",
			exchanges: ["NYSE", "NASDAQ"],
		});
	}

	// Labor Day: 1st Monday of September
	const laborDay = getNthWeekdayOfMonthUtc(year, 8, 1, 1);
	holidays.push({
		date: formatUtcDate(year, 8, laborDay),
		name: "Labor Day",
		exchanges: allUsExchanges,
		type: "full",
		region: "US",
	});

	// Thanksgiving Day: 4th Thursday of November
	const thanksgivingDay = getNthWeekdayOfMonthUtc(year, 10, 4, 4);
	holidays.push({
		date: formatUtcDate(year, 10, thanksgivingDay),
		name: "Thanksgiving Day",
		exchanges: allUsExchanges,
		type: "full",
		region: "US",
	});

	// Early close: Day After Thanksgiving (Friday)
	earlyCloses.push({
		date: formatUtcDate(year, 10, thanksgivingDay + 1),
		name: "Day After Thanksgiving (Early Close)",
		closeTimeEt: "13:00",
		exchanges: ["NYSE", "NASDAQ"],
	});

	// Christmas Day: Dec 25 (observed)
	const christmas = applyStandardUsObservedDate(year, 11, 25);
	holidays.push({
		date: christmas.date,
		name: christmas.observed ? "Christmas Day (Observed)" : "Christmas Day",
		exchanges: allUsExchanges,
		type: "full",
		region: "US",
	});

	// Early close: Dec 24 if Mon-Thu
	const dec24Dow = new Date(Date.UTC(year, 11, 24)).getUTCDay();
	if (dec24Dow >= 1 && dec24Dow <= 4) {
		earlyCloses.push({
			date: formatUtcDate(year, 11, 24),
			name: "Christmas Eve (Early Close)",
			closeTimeEt: "13:00",
			exchanges: ["NYSE", "NASDAQ"],
		});
	}

	holidays.sort((a, b) => a.date.localeCompare(b.date));
	earlyCloses.sort((a, b) => a.date.localeCompare(b.date));

	return { holidays, earlyCloses };
}

function formatMsToIstHHmm(ms: unknown): string | null {
	if (typeof ms !== "number" || !Number.isFinite(ms)) return null;
	const ist = new Date(ms + 5.5 * 60 * 60 * 1000);
	const hh = String(ist.getUTCHours()).padStart(2, "0");
	const mm = String(ist.getUTCMinutes()).padStart(2, "0");
	return `${hh}:${mm}`;
}

function mapUpstoxExchangeCode(code: string): IndianExchange | null {
	const upper = code.trim().toUpperCase();
	if (upper === "NSE" || upper === "NFO" || upper === "CDS") return "NSE";
	if (upper === "BSE" || upper === "BFO" || upper === "BCD") return "BSE";
	if (upper === "MCX") return "MCX";
	if (upper === "NCDEX") return "NCDEX";
	return null;
}

/**
 * Parses the public Upstox `/v2/market/holidays` API payload into FintekPro `MarketHoliday` records.
 *
 * Purpose   : Normalizes official Indian exchange trading holidays & special sessions (Muhurat)
 *             without requiring broker auth tokens.
 * Inputs    : payload - raw JSON response body from Upstox holidays endpoint
 * Outputs   : Array of normalized `MarketHoliday` entries
 * Edge cases: Skips settlement-only rows (no closed exchanges and no special timing session).
 */
export function parseUpstoxHolidaysPayload(payload: unknown): MarketHoliday[] {
	if (!payload || typeof payload !== "object") return [];
	const root = payload as { status?: unknown; data?: unknown };
	if (!Array.isArray(root.data)) return [];

	const parsed: MarketHoliday[] = [];

	for (const rawItem of root.data) {
		if (!rawItem || typeof rawItem !== "object") continue;
		const item = rawItem as {
			date?: unknown;
			description?: unknown;
			holiday_type?: unknown;
			closed_exchanges?: unknown;
			open_exchanges?: unknown;
		};

		if (typeof item.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
			continue;
		}

		const holidayType =
			typeof item.holiday_type === "string"
				? item.holiday_type.toUpperCase()
				: "";
		const name =
			typeof item.description === "string" && item.description.trim()
				? item.description.trim()
				: "Exchange Holiday";

		const closedExchanges = Array.isArray(item.closed_exchanges)
			? item.closed_exchanges
					.filter((c): c is string => typeof c === "string")
					.map(mapUpstoxExchangeCode)
					.filter((c): c is IndianExchange => c !== null)
			: [];

		const openEntries = Array.isArray(item.open_exchanges)
			? item.open_exchanges
					.filter((o): o is Record<string, unknown> => Boolean(o && typeof o === "object"))
			: [];

		const isSpecialTiming =
			holidayType === "SPECIAL_TIMING" ||
			(name.toLowerCase().includes("muhurat") || name.toLowerCase().includes("laxmi pujan")) &&
				openEntries.some(
					(o) => typeof o.start_time === "number" && typeof o.end_time === "number",
				);

		const mappedOpenExchanges = openEntries
			.map((o) =>
				typeof o.exchange === "string" ? mapUpstoxExchangeCode(o.exchange) : null,
			)
			.filter((c): c is IndianExchange => c !== null);

		const uniqueExchanges = Array.from(
			new Set<Exchange>([...closedExchanges, ...(isSpecialTiming ? mappedOpenExchanges : [])]),
		);

		// Skip settlement-only holidays where no trading exchange is closed and no special timing applies
		if (uniqueExchanges.length === 0) continue;
		if (holidayType === "SETTLEMENT_HOLIDAY" && !isSpecialTiming) continue;

		if (isSpecialTiming) {
			const timedEntry = openEntries.find(
				(o) => typeof o.start_time === "number" && typeof o.end_time === "number",
			);
			const startTime =
				(timedEntry ? formatMsToIstHHmm(timedEntry.start_time) : null) ?? "18:15";
			const endTime =
				(timedEntry ? formatMsToIstHHmm(timedEntry.end_time) : null) ?? "19:15";

			parsed.push({
				date: item.date,
				name,
				exchanges: uniqueExchanges,
				type: "partial",
				region: "IN",
				specialSession: {
					name: name.toLowerCase().includes("diwali") || name.toLowerCase().includes("laxmi")
						? "Muhurat Trading"
						: "Special Trading Session",
					startTime,
					endTime,
				},
			});
			continue;
		}

		parsed.push({
			date: item.date,
			name,
			exchanges: uniqueExchanges,
			type: "full",
			region: "IN",
		});
	}

	return parsed.sort((a, b) => a.date.localeCompare(b.date));
}

function getIstDateParts(date: Date): {
	year: number;
	month: number;
	day: number;
	dateStr: string;
} {
	const ist = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
	const year = ist.getUTCFullYear();
	const month = ist.getUTCMonth() + 1;
	const day = ist.getUTCDate();
	return {
		year,
		month,
		day,
		dateStr: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
	};
}

class MarketHolidayService {
	private holidays: Map<string, MarketHoliday[]> = new Map();
	private bankHolidays: Map<string, BankHoliday[]> = new Map();
	private internationalHolidays: Map<string, MarketHoliday[]> = new Map();
	private usEarlyCloses: Map<string, UsEarlyClose[]> = new Map();
	private lastHydratedAtMs = 0;
	private lastAnnualSyncAt: string | null = null;
	private lastSyncTrigger: string | null = null;

	constructor() {
		this.initializeHolidays();
		this.initializeBankHolidays();
		this.initializeInternationalHolidays();
	}

	private initializeHolidays() {
		const allHolidays: MarketHoliday[] = [
			// 2024 NSE/BSE Holidays
			{
				date: "2024-01-26",
				name: "Republic Day",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2024-03-08",
				name: "Mahashivratri",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2024-03-25",
				name: "Holi",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2024-03-26",
				name: "Holi (Dhuleti)",
				exchanges: ["MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2024-03-29",
				name: "Good Friday",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2024-04-11",
				name: "Id-Ul-Fitr (Ramadan Eid)",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2024-04-14",
				name: "Dr. Ambedkar Jayanti",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2024-04-17",
				name: "Ram Navami",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2024-04-21",
				name: "Mahavir Jayanti",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2024-05-01",
				name: "Maharashtra Day",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2024-05-23",
				name: "Buddha Purnima",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2024-06-17",
				name: "Bakrid / Eid ul-Adha",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2024-07-17",
				name: "Muharram",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2024-08-15",
				name: "Independence Day",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2024-10-02",
				name: "Mahatma Gandhi Jayanti",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2024-10-12",
				name: "Dussehra",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2024-11-01",
				name: "Diwali (Laxmi Pujan)",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "partial",
				specialSession: {
					name: "Muhurat Trading",
					startTime: "18:15",
					endTime: "19:15",
				},
			},
			{
				date: "2024-11-02",
				name: "Diwali Balipratipada",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2024-11-15",
				name: "Guru Nanak Jayanti",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2024-12-25",
				name: "Christmas",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},

			// 2025 NSE/BSE Holidays
			{
				date: "2025-01-26",
				name: "Republic Day",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2025-02-26",
				name: "Mahashivratri",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2025-03-14",
				name: "Holi",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2025-03-31",
				name: "Id-Ul-Fitr (Ramadan Eid)",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2025-04-10",
				name: "Mahavir Jayanti",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2025-04-14",
				name: "Dr. Ambedkar Jayanti",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2025-04-18",
				name: "Good Friday",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2025-05-01",
				name: "Maharashtra Day",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2025-05-12",
				name: "Buddha Purnima",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2025-06-07",
				name: "Bakrid / Eid ul-Adha",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2025-07-06",
				name: "Muharram",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2025-08-15",
				name: "Independence Day",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2025-08-16",
				name: "Parsi New Year",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2025-08-27",
				name: "Janmashtami",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2025-10-02",
				name: "Mahatma Gandhi Jayanti / Dussehra",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2025-10-21",
				name: "Diwali (Laxmi Pujan)",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "partial",
				specialSession: {
					name: "Muhurat Trading",
					startTime: "18:15",
					endTime: "19:15",
				},
			},
			{
				date: "2025-10-22",
				name: "Diwali Balipratipada",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2025-11-05",
				name: "Guru Nanak Jayanti",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2025-12-25",
				name: "Christmas",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},

			// 2026 Official NSE/BSE Trading Holidays (NSE Circular Ref: 172/2025, Ref No: NSE/CMTR/71775)
			{
				date: "2026-01-26",
				name: "Republic Day",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2026-03-03",
				name: "Holi",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2026-03-26",
				name: "Shri Ram Navami",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2026-03-31",
				name: "Shri Mahavir Jayanti",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2026-04-03",
				name: "Good Friday",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2026-04-14",
				name: "Dr. Baba Saheb Ambedkar Jayanti",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2026-05-01",
				name: "Maharashtra Day",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2026-05-28",
				name: "Bakri Id",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2026-06-26",
				name: "Muharram",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2026-09-14",
				name: "Ganesh Chaturthi",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2026-10-02",
				name: "Mahatma Gandhi Jayanti",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2026-10-20",
				name: "Dussehra",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2026-11-08",
				name: "Diwali (Laxmi Pujan)",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "partial",
				specialSession: {
					name: "Muhurat Trading",
					startTime: "18:15",
					endTime: "19:15",
				},
			},
			{
				date: "2026-11-10",
				name: "Diwali Balipratipada",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2026-11-24",
				name: "Prakash Gurpurb Sri Guru Nanak Dev",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2026-12-25",
				name: "Christmas",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},

			// 2027 Official NSE/BSE Trading Holidays (NSE Circular Ref: 179/2026, Download Ref: NSE/FAOP/78112)
			{
				date: "2027-01-26",
				name: "Republic Day",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2027-03-10",
				name: "Id-Ul-Fitr (Ramadan Eid)",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2027-03-22",
				name: "Holi",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2027-03-26",
				name: "Good Friday",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2027-04-14",
				name: "Dr. Baba Saheb Ambedkar Jayanti",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2027-04-15",
				name: "Shri Ram Navami",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2027-04-19",
				name: "Shri Mahavir Jayanti",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2027-05-17",
				name: "Bakri Id",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "full",
			},
			{
				date: "2027-06-16",
				name: "Muharram",
				exchanges: ["NSE", "BSE"],
				type: "full",
			},
			{
				date: "2027-10-29",
				name: "Diwali (Laxmi Pujan)",
				exchanges: ["NSE", "BSE", "MCX", "NCDEX"],
				type: "partial",
				specialSession: {
					name: "Muhurat Trading",
					startTime: "18:15",
					endTime: "19:15",
				},
			},
		];

		for (const holiday of allHolidays) {
			const year = holiday.date.substring(0, 4);
			if (!this.holidays.has(year)) {
				this.holidays.set(year, []);
			}
			this.holidays.get(year)!.push(holiday);
		}

		// eslint-disable-next-line no-console
		console.log(
			"📅 Market Holiday Service initialized with",
			allHolidays.length,
			"holidays",
		);
	}

	private initializeBankHolidays() {
		const allBankHolidays: BankHoliday[] = [
			// 2025 RBI National Holidays (applicable across all India)
			{
				date: "2025-01-26",
				name: "Republic Day",
				regions: ["IN"],
				type: "national",
			},
			{ date: "2025-03-14", name: "Holi", regions: ["IN"], type: "national" },
			{
				date: "2025-04-14",
				name: "Dr. Ambedkar Jayanti",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2025-04-18",
				name: "Good Friday",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2025-08-15",
				name: "Independence Day",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2025-10-02",
				name: "Gandhi Jayanti",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2025-11-05",
				name: "Guru Nanak Jayanti",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2025-12-25",
				name: "Christmas",
				regions: ["IN"],
				type: "national",
			},

			// 2025 Maharashtra State Bank Holidays
			{
				date: "2025-01-14",
				name: "Makar Sankranti",
				regions: ["IN-MH", "IN-GJ"],
				type: "state",
			},
			{
				date: "2025-02-19",
				name: "Shivaji Jayanti",
				regions: ["IN-MH"],
				type: "state",
			},
			{
				date: "2025-05-01",
				name: "Maharashtra Day",
				regions: ["IN-MH"],
				type: "state",
			},
			{
				date: "2025-08-27",
				name: "Ganesh Chaturthi",
				regions: ["IN-MH"],
				type: "state",
			},

			// 2025 Karnataka State Bank Holidays
			{
				date: "2025-11-01",
				name: "Karnataka Rajyotsava",
				regions: ["IN-KA"],
				type: "state",
			},
			{
				date: "2025-04-10",
				name: "Ugadi",
				regions: ["IN-KA", "IN-TN"],
				type: "state",
			},

			// 2025 Gujarat State Bank Holidays
			{
				date: "2025-01-14",
				name: "Uttarayan",
				regions: ["IN-GJ"],
				type: "state",
			},
			{
				date: "2025-10-24",
				name: "Bhai Dooj",
				regions: ["IN-GJ"],
				type: "state",
			},

			// 2025 West Bengal State Bank Holidays
			{
				date: "2025-01-23",
				name: "Netaji Subhas Chandra Bose Jayanti",
				regions: ["IN-WB"],
				type: "state",
			},
			{
				date: "2025-05-09",
				name: "Rabindra Jayanti",
				regions: ["IN-WB"],
				type: "state",
			},

			// 2025 Tamil Nadu State Bank Holidays
			{ date: "2025-01-15", name: "Pongal", regions: ["IN-TN"], type: "state" },
			{
				date: "2025-01-16",
				name: "Thiruvalluvar Day",
				regions: ["IN-TN"],
				type: "state",
			},

			// 2025 Kerala State Bank Holidays
			{ date: "2025-08-28", name: "Onam", regions: ["IN-KL"], type: "state" },
			{
				date: "2025-09-02",
				name: "Thiruvonam",
				regions: ["IN-KL"],
				type: "state",
			},

			// 2025 Delhi Bank Holidays
			{
				date: "2025-10-20",
				name: "Dussehra",
				regions: ["IN-DL"],
				type: "state",
			},

			// 2026 RBI National Holidays
			{
				date: "2026-01-26",
				name: "Republic Day",
				regions: ["IN"],
				type: "national",
			},
			{ date: "2026-03-03", name: "Holi", regions: ["IN"], type: "national" },
			{
				date: "2026-03-26",
				name: "Shri Ram Navami",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2026-03-31",
				name: "Shri Mahavir Jayanti",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2026-04-03",
				name: "Good Friday",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2026-04-14",
				name: "Dr. Ambedkar Jayanti",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2026-05-01",
				name: "Maharashtra Day",
				regions: ["IN"],
				type: "state",
			},
			{
				date: "2026-05-28",
				name: "Bakri Id",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2026-06-26",
				name: "Muharram",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2026-08-15",
				name: "Independence Day",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2026-09-14",
				name: "Ganesh Chaturthi",
				regions: ["IN"],
				type: "state",
			},
			{
				date: "2026-10-02",
				name: "Gandhi Jayanti",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2026-10-20",
				name: "Dussehra",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2026-11-10",
				name: "Diwali Balipratipada",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2026-11-24",
				name: "Guru Nanak Jayanti",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2026-12-25",
				name: "Christmas",
				regions: ["IN"],
				type: "national",
			},

			// 2027 India National Bank Holidays
			{
				date: "2027-01-26",
				name: "Republic Day",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2027-03-10",
				name: "Id-Ul-Fitr (Ramadan Eid)",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2027-03-22",
				name: "Holi",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2027-03-26",
				name: "Good Friday",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2027-04-14",
				name: "Dr. Baba Saheb Ambedkar Jayanti",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2027-04-15",
				name: "Shri Ram Navami",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2027-04-19",
				name: "Shri Mahavir Jayanti",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2027-05-17",
				name: "Bakri Id",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2027-06-16",
				name: "Muharram",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2027-08-15",
				name: "Independence Day",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2027-10-02",
				name: "Mahatma Gandhi Jayanti",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2027-10-29",
				name: "Diwali (Laxmi Pujan)",
				regions: ["IN"],
				type: "national",
			},
			{
				date: "2027-12-25",
				name: "Christmas",
				regions: ["IN"],
				type: "national",
			},
		];

		for (const holiday of allBankHolidays) {
			const year = holiday.date.substring(0, 4);
			if (!this.bankHolidays.has(year)) {
				this.bankHolidays.set(year, []);
			}
			this.bankHolidays.get(year)!.push(holiday);
		}

		logger.info(
			`🏦 Bank Holiday Service initialized with ${allBankHolidays.length} holidays`,
		);
	}

	private initializeInternationalHolidays() {
		const allInternationalHolidays: MarketHoliday[] = [
			// 2025 US Holidays (NYSE, NASDAQ, CME)
			{
				date: "2025-01-01",
				name: "New Year's Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2025-01-20",
				name: "Martin Luther King Jr. Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2025-02-17",
				name: "Presidents' Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2025-04-18",
				name: "Good Friday",
				exchanges: ["NYSE", "NASDAQ"],
				type: "full",
				region: "US",
			},
			{
				date: "2025-05-26",
				name: "Memorial Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2025-06-19",
				name: "Juneteenth",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2025-07-04",
				name: "Independence Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2025-09-01",
				name: "Labor Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2025-11-27",
				name: "Thanksgiving Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2025-12-25",
				name: "Christmas Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},

			// 2025 UK Holidays (LSE)
			{
				date: "2025-01-01",
				name: "New Year's Day",
				exchanges: ["LSE"],
				type: "full",
				region: "UK",
			},
			{
				date: "2025-04-18",
				name: "Good Friday",
				exchanges: ["LSE", "EURONEXT"],
				type: "full",
				region: "UK",
			},
			{
				date: "2025-04-21",
				name: "Easter Monday",
				exchanges: ["LSE", "EURONEXT", "XETRA"],
				type: "full",
				region: "UK",
			},
			{
				date: "2025-05-05",
				name: "Early May Bank Holiday",
				exchanges: ["LSE"],
				type: "full",
				region: "UK",
			},
			{
				date: "2025-05-26",
				name: "Spring Bank Holiday",
				exchanges: ["LSE"],
				type: "full",
				region: "UK",
			},
			{
				date: "2025-08-25",
				name: "Summer Bank Holiday",
				exchanges: ["LSE"],
				type: "full",
				region: "UK",
			},
			{
				date: "2025-12-25",
				name: "Christmas Day",
				exchanges: ["LSE", "EURONEXT", "XETRA", "SIX"],
				type: "full",
				region: "UK",
			},
			{
				date: "2025-12-26",
				name: "Boxing Day",
				exchanges: ["LSE"],
				type: "full",
				region: "UK",
			},

			// 2025 EU Holidays (EURONEXT, XETRA, SIX)
			{
				date: "2025-01-01",
				name: "New Year's Day",
				exchanges: ["EURONEXT", "XETRA", "SIX"],
				type: "full",
				region: "EU",
			},
			{
				date: "2025-05-01",
				name: "Labour Day",
				exchanges: ["EURONEXT", "XETRA"],
				type: "full",
				region: "EU",
			},
			{
				date: "2025-12-26",
				name: "St. Stephen's Day",
				exchanges: ["EURONEXT", "XETRA", "SIX"],
				type: "full",
				region: "EU",
			},

			// 2025 Singapore Holidays (SGX)
			{
				date: "2025-01-01",
				name: "New Year's Day",
				exchanges: ["SGX"],
				type: "full",
				region: "SG",
			},
			{
				date: "2025-01-29",
				name: "Chinese New Year",
				exchanges: ["SGX", "HKEX"],
				type: "full",
				region: "SG",
			},
			{
				date: "2025-01-30",
				name: "Chinese New Year Day 2",
				exchanges: ["SGX", "HKEX"],
				type: "full",
				region: "SG",
			},
			{
				date: "2025-04-18",
				name: "Good Friday",
				exchanges: ["SGX"],
				type: "full",
				region: "SG",
			},
			{
				date: "2025-05-01",
				name: "Labour Day",
				exchanges: ["SGX"],
				type: "full",
				region: "SG",
			},
			{
				date: "2025-05-12",
				name: "Vesak Day",
				exchanges: ["SGX"],
				type: "full",
				region: "SG",
			},
			{
				date: "2025-08-09",
				name: "National Day",
				exchanges: ["SGX"],
				type: "full",
				region: "SG",
			},
			{
				date: "2025-10-20",
				name: "Deepavali",
				exchanges: ["SGX"],
				type: "full",
				region: "SG",
			},
			{
				date: "2025-12-25",
				name: "Christmas Day",
				exchanges: ["SGX"],
				type: "full",
				region: "SG",
			},

			// 2025 Hong Kong Holidays (HKEX)
			{
				date: "2025-01-01",
				name: "New Year's Day",
				exchanges: ["HKEX"],
				type: "full",
				region: "HK",
			},
			{
				date: "2025-04-04",
				name: "Ching Ming Festival",
				exchanges: ["HKEX"],
				type: "full",
				region: "HK",
			},
			{
				date: "2025-05-05",
				name: "Buddha's Birthday",
				exchanges: ["HKEX"],
				type: "full",
				region: "HK",
			},
			{
				date: "2025-06-02",
				name: "Tuen Ng Festival",
				exchanges: ["HKEX"],
				type: "full",
				region: "HK",
			},
			{
				date: "2025-07-01",
				name: "Hong Kong SAR Establishment Day",
				exchanges: ["HKEX"],
				type: "full",
				region: "HK",
			},
			{
				date: "2025-10-01",
				name: "National Day",
				exchanges: ["HKEX"],
				type: "full",
				region: "HK",
			},
			{
				date: "2025-10-07",
				name: "Day after Mid-Autumn Festival",
				exchanges: ["HKEX"],
				type: "full",
				region: "HK",
			},
			{
				date: "2025-10-29",
				name: "Chung Yeung Festival",
				exchanges: ["HKEX"],
				type: "full",
				region: "HK",
			},
			{
				date: "2025-12-25",
				name: "Christmas Day",
				exchanges: ["HKEX"],
				type: "full",
				region: "HK",
			},
			{
				date: "2025-12-26",
				name: "Boxing Day",
				exchanges: ["HKEX"],
				type: "full",
				region: "HK",
			},

			// 2025 Japan Holidays (TSE)
			{
				date: "2025-01-01",
				name: "New Year's Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-01-02",
				name: "Bank Holiday",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-01-03",
				name: "Bank Holiday",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-01-13",
				name: "Coming of Age Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-02-11",
				name: "National Foundation Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-02-24",
				name: "Emperor's Birthday",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-03-20",
				name: "Vernal Equinox Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-04-29",
				name: "Showa Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-05-03",
				name: "Constitution Memorial Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-05-04",
				name: "Greenery Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-05-05",
				name: "Children's Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-07-21",
				name: "Marine Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-08-11",
				name: "Mountain Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-09-15",
				name: "Respect for the Aged Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-09-23",
				name: "Autumnal Equinox Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-10-13",
				name: "Sports Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-11-03",
				name: "Culture Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-11-24",
				name: "Labour Thanksgiving Day",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},
			{
				date: "2025-12-31",
				name: "Bank Holiday",
				exchanges: ["TSE"],
				type: "full",
				region: "JP",
			},

			// 2025 Australia Holidays (ASX)
			{
				date: "2025-01-01",
				name: "New Year's Day",
				exchanges: ["ASX"],
				type: "full",
				region: "AU",
			},
			{
				date: "2025-01-27",
				name: "Australia Day",
				exchanges: ["ASX"],
				type: "full",
				region: "AU",
			},
			{
				date: "2025-04-18",
				name: "Good Friday",
				exchanges: ["ASX"],
				type: "full",
				region: "AU",
			},
			{
				date: "2025-04-21",
				name: "Easter Monday",
				exchanges: ["ASX"],
				type: "full",
				region: "AU",
			},
			{
				date: "2025-04-25",
				name: "Anzac Day",
				exchanges: ["ASX"],
				type: "full",
				region: "AU",
			},
			{
				date: "2025-06-09",
				name: "Queen's Birthday",
				exchanges: ["ASX"],
				type: "full",
				region: "AU",
			},
			{
				date: "2025-12-25",
				name: "Christmas Day",
				exchanges: ["ASX"],
				type: "full",
				region: "AU",
			},
			{
				date: "2025-12-26",
				name: "Boxing Day",
				exchanges: ["ASX"],
				type: "full",
				region: "AU",
			},

			// 2026 US Holidays
			{
				date: "2026-01-01",
				name: "New Year's Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2026-01-19",
				name: "Martin Luther King Jr. Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2026-02-16",
				name: "Presidents' Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2026-04-03",
				name: "Good Friday",
				exchanges: ["NYSE", "NASDAQ"],
				type: "full",
				region: "US",
			},
			{
				date: "2026-05-25",
				name: "Memorial Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2026-06-19",
				name: "Juneteenth",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2026-07-03",
				name: "Independence Day (Observed)",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2026-09-07",
				name: "Labor Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2026-11-26",
				name: "Thanksgiving Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
			{
				date: "2026-12-25",
				name: "Christmas Day",
				exchanges: ["NYSE", "NASDAQ", "CME"],
				type: "full",
				region: "US",
			},
		];

		for (const holiday of allInternationalHolidays) {
			const year = holiday.date.substring(0, 4);
			if (!this.internationalHolidays.has(year)) {
				this.internationalHolidays.set(year, []);
			}
			this.internationalHolidays.get(year)!.push(holiday);
		}

		// Seed explicit 2026 US early closes (13:00 ET)
		this.usEarlyCloses.set("2026", [...EXPLICIT_2026_US_EARLY_CLOSES]);

		// Seed 2027 US holidays & early closes deterministically (NYSE Rule 7.2)
		this.ensureUsYearPopulated(2027);

		logger.info(
			`🌍 International Holiday Service initialized with ${allInternationalHolidays.length} base holidays (+2027 US rule calendar)`,
		);
	}

	private ensureUsYearPopulated(year: number): void {
		if (year < 2027 || !Number.isInteger(year)) return;
		const yearStr = String(year);
		const existingIntl = this.internationalHolidays.get(yearStr) || [];
		const hasUsHolidays = existingIntl.some((h) => h.region === "US");
		const hasEarlyCloses = this.usEarlyCloses.has(yearStr);

		if (hasUsHolidays && hasEarlyCloses) return;

		const generated = generateUsMarketHolidaysForYear(year);
		if (!hasUsHolidays) {
			this.internationalHolidays.set(yearStr, [
				...existingIntl,
				...generated.holidays,
			]);
		}
		if (!hasEarlyCloses) {
			this.usEarlyCloses.set(yearStr, generated.earlyCloses);
		}
	}

	private getYearHolidaysForExchange(
		year: string,
		exchange?: Exchange,
	): MarketHoliday[] {
		if (!exchange) {
			return this.holidays.get(year) || [];
		}

		if (INDIAN_EXCHANGES.has(exchange)) {
			const yearHolidays = this.holidays.get(year) || [];
			return yearHolidays.filter((h) => h.exchanges.includes(exchange));
		}

		const numericYear = Number.parseInt(year, 10);
		if (US_EXCHANGES.has(exchange) && numericYear >= 2027) {
			this.ensureUsYearPopulated(numericYear);
		}

		const intlHolidays = this.internationalHolidays.get(year) || [];
		return intlHolidays.filter((h) => h.exchanges.includes(exchange));
	}

	/**
	 * Returns the US early-close time in America/New_York HH:mm format (e.g. "13:00"),
	 * or null if the date is a standard full session or not an early-close date.
	 */
	getUsEarlyCloseTimeEt(
		date: Date | string,
		exchange: USExchange = "NYSE",
	): string | null {
		const dateStr =
			typeof date === "string" ? date.slice(0, 10) : format(date, "yyyy-MM-dd");
		const yearStr = dateStr.substring(0, 4);
		const numericYear = Number.parseInt(yearStr, 10);
		if (numericYear >= 2027) {
			this.ensureUsYearPopulated(numericYear);
		}
		const closes = this.usEarlyCloses.get(yearStr) || [];
		const match = closes.find(
			(ec) => ec.date === dateStr && ec.exchanges.includes(exchange),
		);
		return match ? match.closeTimeEt : null;
	}

	/**
	 * Synchronizes Indian exchange holidays from the public Upstox `/v2/market/holidays` endpoint.
	 * Uses max 3 retries with exponential backoff and non-destructive year-merge.
	 */
	async syncFromUpstoxHolidays(options?: {
		timeoutMs?: number;
	}): Promise<{
		fetched: number;
		mergedYears: number[];
		source: string;
		warning?: string;
	}> {
		const timeoutMs = options?.timeoutMs ?? 12_000;
		const maxAttempts = 3;
		let lastError: string | undefined;

		for (let attempt = 1; attempt <= maxAttempts; attempt++) {
			const controller = new AbortController();
			const timer = setTimeout(() => controller.abort(), timeoutMs);
			try {
				const resp = await fetch(UPSTOX_HOLIDAYS_URL, {
					method: "GET",
					headers: { Accept: "application/json" },
					signal: controller.signal,
				});
				clearTimeout(timer);

				if (!resp.ok) {
					throw new Error(`Upstox holidays HTTP ${resp.status}`);
				}
				const json: unknown = await resp.json();
				const parsed = parseUpstoxHolidaysPayload(json);
				if (parsed.length === 0) {
					return {
						fetched: 0,
						mergedYears: [],
						source: "upstox_public_api",
						warning: "Upstox returned 0 trading holidays; kept existing calendar",
					};
				}

				const yearsTouched = new Set<number>();
				const byYear = new Map<string, MarketHoliday[]>();
				for (const entry of parsed) {
					const yr = entry.date.substring(0, 4);
					yearsTouched.add(Number.parseInt(yr, 10));
					if (!byYear.has(yr)) byYear.set(yr, []);
					byYear.get(yr)!.push(entry);
				}

				for (const [yr, remoteList] of Array.from(byYear.entries())) {
					const existing = this.holidays.get(yr) || [];
					const mergedByDate = new Map<string, MarketHoliday>();
					for (const h of existing) {
						mergedByDate.set(h.date, h);
					}
					for (const h of remoteList) {
						const prev = mergedByDate.get(h.date);
						if (!prev) {
							mergedByDate.set(h.date, h);
						} else {
							const mergedExchanges = Array.from(
								new Set<Exchange>([...prev.exchanges, ...h.exchanges]),
							);
							mergedByDate.set(h.date, {
								...prev,
								...h,
								exchanges: mergedExchanges,
								specialSession: h.specialSession ?? prev.specialSession,
							});
						}
					}
					const sorted = Array.from(mergedByDate.values()).sort((a, b) =>
						a.date.localeCompare(b.date),
					);
					this.holidays.set(yr, sorted);
				}

				return {
					fetched: parsed.length,
					mergedYears: Array.from(yearsTouched).sort((a, b) => a - b),
					source: "upstox_public_api",
				};
			} catch (err: unknown) {
				clearTimeout(timer);
				lastError = err instanceof Error ? err.message : String(err);
				if (attempt < maxAttempts) {
					const backoffMs = 500 * Math.pow(2, attempt - 1);
					await new Promise((resolve) => setTimeout(resolve, backoffMs));
				}
			}
		}

		return {
			fetched: 0,
			mergedYears: [],
			source: "upstox_public_api",
			warning: `Upstox holidays fetch failed after ${maxAttempts} attempts: ${lastError ?? "unknown error"}`,
		};
	}

	/**
	 * Hydrates persisted holiday calendar overrides from PostgreSQL `admin_settings`.
	 * Non-fatal when database is unavailable (e.g. unit tests or isolated environments).
	 */
	async hydrateFromDatabase(options?: {
		force?: boolean;
	}): Promise<{ hydrated: boolean; lastAnnualSyncAt: string | null }> {
		const nowMs = Date.now();
		if (
			!options?.force &&
			this.lastHydratedAtMs > 0 &&
			nowMs - this.lastHydratedAtMs < DB_HYDRATION_TTL_MS
		) {
			return { hydrated: false, lastAnnualSyncAt: this.lastAnnualSyncAt };
		}

		try {
			const [{ db }, { adminSettings }, { eq }] = await Promise.all([
				import("../db"),
				import("@shared/schema"),
				import("drizzle-orm"),
			]);

			const rows = await db
				.select({ value: adminSettings.value })
				.from(adminSettings)
				.where(eq(adminSettings.key, HOLIDAY_SETTINGS_KEY))
				.limit(1);

			this.lastHydratedAtMs = nowMs;
			const raw = rows[0]?.value as Partial<PersistedHolidayPayload> | undefined;
			if (!raw || typeof raw !== "object") {
				return { hydrated: false, lastAnnualSyncAt: this.lastAnnualSyncAt };
			}

			if (raw.indiaHolidaysByYear && typeof raw.indiaHolidaysByYear === "object") {
				for (const [yr, list] of Object.entries(raw.indiaHolidaysByYear)) {
					if (!Array.isArray(list) || list.length === 0) continue;
					const existing = this.holidays.get(yr) || [];
					const merged = new Map<string, MarketHoliday>();
					for (const h of existing) merged.set(h.date, h);
					for (const h of list) {
						if (h && typeof h.date === "string") merged.set(h.date, h);
					}
					this.holidays.set(
						yr,
						Array.from(merged.values()).sort((a, b) =>
							a.date.localeCompare(b.date),
						),
					);
				}
			}

			if (
				raw.internationalHolidaysByYear &&
				typeof raw.internationalHolidaysByYear === "object"
			) {
				for (const [yr, list] of Object.entries(raw.internationalHolidaysByYear)) {
					if (!Array.isArray(list) || list.length === 0) continue;
					const existing = this.internationalHolidays.get(yr) || [];
					const merged = new Map<string, MarketHoliday>();
					for (const h of existing) merged.set(`${h.date}:${h.region ?? ""}`, h);
					for (const h of list) {
						if (h && typeof h.date === "string") {
							merged.set(`${h.date}:${h.region ?? ""}`, h);
						}
					}
					this.internationalHolidays.set(
						yr,
						Array.from(merged.values()).sort((a, b) =>
							a.date.localeCompare(b.date),
						),
					);
				}
			}

			if (raw.usEarlyClosesByYear && typeof raw.usEarlyClosesByYear === "object") {
				for (const [yr, list] of Object.entries(raw.usEarlyClosesByYear)) {
					if (!Array.isArray(list) || list.length === 0) continue;
					this.usEarlyCloses.set(yr, list);
				}
			}

			if (typeof raw.lastAnnualSyncAt === "string") {
				this.lastAnnualSyncAt = raw.lastAnnualSyncAt;
			}
			if (typeof raw.lastSyncTrigger === "string") {
				this.lastSyncTrigger = raw.lastSyncTrigger;
			}

			return { hydrated: true, lastAnnualSyncAt: this.lastAnnualSyncAt };
		} catch (err: unknown) {
			logger.debug("[MarketHoliday] DB hydration skipped (non-fatal)", {
				event: "HOLIDAY_DB_HYDRATE_SKIPPED",
				status: "skipped",
				error: err instanceof Error ? err.message : String(err),
			});
			return { hydrated: false, lastAnnualSyncAt: this.lastAnnualSyncAt };
		}
	}

	/**
	 * Audits current-year and next-year coverage across India (NSE) and US (NYSE) holiday calendars.
	 */
	getCalendarAuditStatus(referenceDate: Date = new Date()): CalendarAuditStatus {
		const { year: currentYear } = getIstDateParts(referenceDate);
		const nextYear = currentYear + 1;

		this.ensureUsYearPopulated(currentYear);
		this.ensureUsYearPopulated(nextYear);

		const indiaCurrentYearCount = this.getHolidaysForYear(
			currentYear,
			"NSE",
		).length;
		const indiaNextYearCount = this.getHolidaysForYear(nextYear, "NSE").length;
		const usCurrentYearCount = this.getHolidaysForYear(
			currentYear,
			"NYSE",
		).length;
		const usNextYearCount = this.getHolidaysForYear(nextYear, "NYSE").length;

		return {
			checkedAt: referenceDate.toISOString(),
			currentYear,
			nextYear,
			indiaCurrentYearCount,
			indiaNextYearCount,
			usCurrentYearCount,
			usNextYearCount,
			nextYearReady: indiaNextYearCount >= 8 && usNextYearCount >= 8,
			lastAnnualSyncAt: this.lastAnnualSyncAt,
			lastSyncTrigger: this.lastSyncTrigger,
		};
	}

	/**
	 * Executes the periodic yearly exchange holiday calendar sync & readiness audit:
	 * 1. Hydrates DB overrides
	 * 2. Generates US NYSE/NASDAQ/CME holidays & early closes for current..current+2 years
	 * 3. Fetches & merges Upstox Indian exchange holidays (with retries)
	 * 4. Persists merged calendar to PostgreSQL `admin_settings`
	 * 5. Fires `opsAlertService` warnings if next-year holidays are missing in Nov/Dec
	 */
	async runAnnualCalendarRefresh(options?: {
		trigger?: "annual_cron" | "data_maintenance" | "startup" | "admin_api";
		referenceDate?: Date;
		skipRemoteFetch?: boolean;
		skipDbPersist?: boolean;
		skipAlerts?: boolean;
	}): Promise<AnnualHolidaySyncReport> {
		const startedAt = Date.now();
		const trigger = options?.trigger ?? "annual_cron";
		const referenceDate = options?.referenceDate ?? new Date();
		const ist = getIstDateParts(referenceDate);
		const alertsFired: string[] = [];

		if (!options?.skipDbPersist) {
			await this.hydrateFromDatabase({ force: true });
		}

		// Ensure deterministic US calendars exist for currentYear, nextYear, currentYear + 2
		for (const yr of [ist.year, ist.year + 1, ist.year + 2]) {
			this.ensureUsYearPopulated(yr);
		}

		let upstoxResult: {
			fetched: number;
			mergedYears: number[];
			source: string;
			warning?: string;
		} = {
			fetched: 0,
			mergedYears: [],
			source: "skipped",
		};

		if (!options?.skipRemoteFetch) {
			upstoxResult = await this.syncFromUpstoxHolidays();
		}

		const syncedAt = new Date().toISOString();
		this.lastAnnualSyncAt = syncedAt;
		this.lastSyncTrigger = trigger;

		const audit = this.getCalendarAuditStatus(referenceDate);
		let persistedToDb = false;

		if (!options?.skipDbPersist) {
			try {
				const [{ db }, { adminSettings }] = await Promise.all([
					import("../db"),
					import("@shared/schema"),
				]);

				const payload: PersistedHolidayPayload = {
					version: HOLIDAY_ENGINE_VERSION,
					lastAnnualSyncAt: syncedAt,
					lastSyncTrigger: trigger,
					indiaHolidaysByYear: Object.fromEntries(this.holidays.entries()),
					internationalHolidaysByYear: Object.fromEntries(
						this.internationalHolidays.entries(),
					),
					usEarlyClosesByYear: Object.fromEntries(this.usEarlyCloses.entries()),
				};

				await db
					.insert(adminSettings)
					.values({
						key: HOLIDAY_SETTINGS_KEY,
						value: payload,
						description:
							"Synced multi-exchange trading holiday calendar (India NSE/BSE/MCX/NCDEX + US NYSE/NASDAQ/CME + early closes)",
						updatedAt: new Date(),
					})
					.onConflictDoUpdate({
						target: adminSettings.key,
						set: {
							value: payload,
							description:
								"Synced multi-exchange trading holiday calendar (India NSE/BSE/MCX/NCDEX + US NYSE/NASDAQ/CME + early closes)",
							updatedAt: new Date(),
						},
					});
				persistedToDb = true;
			} catch (persistErr: unknown) {
				logger.warn("[MarketHoliday] Failed to persist calendar to admin_settings", {
					event: "ANNUAL_HOLIDAY_PERSIST_WARN",
					status: "degraded",
					error:
						persistErr instanceof Error ? persistErr.message : String(persistErr),
				});
			}
		}

		if (!options?.skipAlerts) {
			try {
				const { opsAlertService } = await import("./ops-alert-service");

				if (audit.indiaCurrentYearCount < 8) {
					const code = "EXCHANGE_HOLIDAY_CALENDAR_CURRENT_YEAR_INCOMPLETE";
					await opsAlertService.fire({
						code,
						severity: "CRITICAL",
						title: `India Exchange Holiday Calendar Incomplete for ${audit.currentYear}`,
						message: `Only ${audit.indiaCurrentYearCount} NSE holidays loaded for ${audit.currentYear} (expected >= 8).`,
						action:
							"Verify Upstox /v2/market/holidays sync and update server/services/market-holiday-service.ts with the official NSE circular.",
					});
					alertsFired.push(code);
				}

				if (ist.month >= 11 && !audit.nextYearReady) {
					const code = "EXCHANGE_HOLIDAY_CALENDAR_NEXT_YEAR_MISSING";
					const isCritical = ist.month === 12 && ist.day >= 15;
					await opsAlertService.fire({
						code,
						severity: isCritical ? "CRITICAL" : "WARNING",
						title: `Next-Year (${audit.nextYear}) Exchange Holiday Calendar Incomplete`,
						message: `Loaded counts for ${audit.nextYear}: India NSE=${audit.indiaNextYearCount}, US NYSE=${audit.usNextYearCount} (expected >= 8 each).`,
						action:
							"Run POST /api/market/holidays/annual-sync or add the official NSE circular dates to server/services/market-holiday-service.ts.",
					});
					alertsFired.push(code);
				}
			} catch (alertErr: unknown) {
				logger.warn("[MarketHoliday] Ops alert dispatch failed (non-fatal)", {
					event: "ANNUAL_HOLIDAY_ALERT_WARN",
					status: "warning",
					error: alertErr instanceof Error ? alertErr.message : String(alertErr),
				});
			}
		}

		const latencyMs = Date.now() - startedAt;
		logger.info("[MarketHoliday] Annual holiday calendar sync completed", {
			event: "ANNUAL_HOLIDAY_CALENDAR_SYNC",
			status: audit.nextYearReady ? "success" : "warning",
			trigger,
			latency_ms: latencyMs,
			upstox_fetched: upstoxResult.fetched,
			upstox_merged_years: upstoxResult.mergedYears,
			persisted_to_db: persistedToDb,
			india_current_year: audit.indiaCurrentYearCount,
			india_next_year: audit.indiaNextYearCount,
			us_current_year: audit.usCurrentYearCount,
			us_next_year: audit.usNextYearCount,
			next_year_ready: audit.nextYearReady,
			alerts_fired: alertsFired,
			engine_version: HOLIDAY_ENGINE_VERSION,
		});

		return {
			trigger,
			syncedAt,
			latencyMs,
			upstoxFetched: upstoxResult.fetched,
			upstoxMergedYears: upstoxResult.mergedYears,
			upstoxWarning: upstoxResult.warning,
			persistedToDb,
			alertsFired,
			audit,
		};
	}

	isHoliday(date: Date | string, exchange: Exchange = "NSE"): boolean {
		const dateStr =
			typeof date === "string" ? date.slice(0, 10) : format(date, "yyyy-MM-dd");
		const year = dateStr.substring(0, 4);
		const yearHolidays = this.getYearHolidaysForExchange(year, exchange);

		return yearHolidays.some(
			(h) => h.date === dateStr && h.type === "full",
		);
	}

	getHoliday(
		date: Date | string,
		exchange: Exchange = "NSE",
	): MarketHoliday | null {
		const dateStr =
			typeof date === "string" ? date.slice(0, 10) : format(date, "yyyy-MM-dd");
		const year = dateStr.substring(0, 4);
		const yearHolidays = this.getYearHolidaysForExchange(year, exchange);

		return yearHolidays.find((h) => h.date === dateStr) || null;
	}

	getSpecialSession(
		date: Date | string,
		exchange: Exchange = "NSE",
	): MarketHoliday["specialSession"] | null {
		const holiday = this.getHoliday(date, exchange);
		if (holiday && holiday.type === "partial" && holiday.specialSession) {
			return holiday.specialSession;
		}
		return null;
	}

	hasSpecialSession(
		date: Date | string,
		exchange: Exchange = "NSE",
	): boolean {
		return !!this.getSpecialSession(date, exchange);
	}

	isMarketSessionDay(
		date: Date | string,
		exchange: Exchange = "NSE",
	): boolean {
		return this.isTradingDay(date, exchange) || this.hasSpecialSession(date, exchange);
	}

	isWeekendDay(date: Date | string): boolean {
		const d = typeof date === "string" ? parseISO(date) : date;
		const day = getDay(d);
		return day === 0 || day === 6; // Sunday = 0, Saturday = 6
	}

	isTradingDay(
		date: Date | string,
		exchange: Exchange = "NSE",
	): boolean {
		const d = typeof date === "string" ? parseISO(date) : date;

		if (this.isWeekendDay(d)) {
			return false;
		}

		const holiday = this.getHoliday(d, exchange);
		if (holiday) {
			// Both full and partial holidays are not regular trading days
			// Partial holidays have special sessions (like Muhurat trading) but normal trading is closed
			return false;
		}

		return true;
	}

	getNextTradingDay(
		date: Date | string,
		exchange: Exchange = "NSE",
	): Date {
		let nextDay = typeof date === "string" ? parseISO(date) : new Date(date);
		nextDay = addDays(nextDay, 1);

		let maxIterations = 30;
		while (!this.isTradingDay(nextDay, exchange) && maxIterations > 0) {
			nextDay = addDays(nextDay, 1);
			maxIterations--;
		}

		return nextDay;
	}

	getPreviousTradingDay(
		date: Date | string,
		exchange: Exchange = "NSE",
	): Date {
		let prevDay = typeof date === "string" ? parseISO(date) : new Date(date);
		prevDay = addDays(prevDay, -1);

		let maxIterations = 30;
		while (!this.isTradingDay(prevDay, exchange) && maxIterations > 0) {
			prevDay = addDays(prevDay, -1);
			maxIterations--;
		}

		return prevDay;
	}

	/**
	 * Returns the most recent settled trade date (YYYY-MM-DD in Asia/Kolkata).
	 * If today is an active trading day and it's post-market settlement (>= 17:30 IST), returns today's date.
	 * Otherwise returns the most recent preceding trading day.
	 */
	getLatestSettledTradingDate(
		exchange: Exchange = "NSE",
		asOf?: Date | string,
	): string {
		const now = asOf
			? typeof asOf === "string"
				? new Date(asOf.includes("T") ? asOf : `${asOf}T10:00:00Z`)
				: asOf
			: new Date();
		const istTime = new Date(
			now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }),
		);
		const todayStr = format(istTime, "yyyy-MM-dd");
		const hours = istTime.getHours();
		const minutes = istTime.getMinutes();
		const currentTimeMinutes = hours * 60 + minutes;

		// Post-market settlement window: NSE FII/DII and exchange settlement reports are finalized after 17:30 IST (1050 mins)
		const isTradingToday = this.isTradingDay(istTime, exchange);
		if (isTradingToday && currentTimeMinutes >= 1050) {
			return todayStr;
		}

		const prevDay = this.getPreviousTradingDay(istTime, exchange);
		return format(prevDay, "yyyy-MM-dd");
	}

	getMarketStatus(
		exchange: Exchange = "NSE",
		asOf?: Date | string,
	): MarketStatus {
		const now = asOf
			? typeof asOf === "string"
				? new Date(asOf.includes("T") ? asOf : `${asOf}T10:00:00Z`)
				: asOf
			: new Date();
		const tz = US_EXCHANGES.has(exchange) ? "America/New_York" : "Asia/Kolkata";
		const localTime = new Date(
			now.toLocaleString("en-US", { timeZone: tz }),
		);
		const todayStr = format(localTime, "yyyy-MM-dd");
		const hours = localTime.getHours();
		const minutes = localTime.getMinutes();
		const currentTime = hours * 60 + minutes;

		const baseHours = this.getTradingHours(exchange);
		const earlyClose = US_EXCHANGES.has(exchange)
			? this.getUsEarlyCloseTimeEt(todayStr, exchange as USExchange)
			: null;
		const tradingHours = earlyClose
			? { open: baseHours.open, close: earlyClose }
			: baseHours;
		const holiday = this.getHoliday(todayStr, exchange);
		const isWeekendToday = this.isWeekendDay(localTime);
		const nextTradingDay = this.getNextTradingDay(localTime, exchange);
		const nextTradingDayStr = format(nextTradingDay, "yyyy-MM-dd");
		const dayNames = [
			"Sunday",
			"Monday",
			"Tuesday",
			"Wednesday",
			"Thursday",
			"Friday",
			"Saturday",
		];
		const nextTradingDayName = dayNames[getDay(nextTradingDay)];

		// 1. Partial holidays with special sessions take precedence over weekend closure
		// (e.g. Diwali Muhurat Trading often falls on Sunday or Saturday)
		if (holiday && holiday.type === "partial" && holiday.specialSession) {
			const sessionStart = this.parseTime(holiday.specialSession.startTime);
			const sessionEnd = this.parseTime(holiday.specialSession.endTime);
			const isInSession =
				currentTime >= sessionStart && currentTime <= sessionEnd;

			return {
				isOpen: isInSession,
				isHoliday: true,
				isWeekend: isWeekendToday,
				holidayName: holiday.name,
				reason: isInSession
					? `${holiday.specialSession.name} in Progress`
					: `${holiday.specialSession.name} - ${holiday.specialSession.startTime} to ${holiday.specialSession.endTime}`,
				nextTradingDay: nextTradingDayStr,
				nextTradingDayName,
				specialSession: holiday.specialSession,
				tradingHours: {
					open: holiday.specialSession.startTime,
					close: holiday.specialSession.endTime,
				},
			};
		}

		if (isWeekendToday) {
			return {
				isOpen: false,
				isHoliday: false,
				isWeekend: true,
				reason: "Weekend - Market Closed",
				nextTradingDay: nextTradingDayStr,
				nextTradingDayName,
				tradingHours,
			};
		}

		if (holiday && holiday.type === "full") {
			return {
				isOpen: false,
				isHoliday: true,
				isWeekend: false,
				holidayName: holiday.name,
				reason: `Holiday - ${holiday.name}`,
				nextTradingDay: nextTradingDayStr,
				nextTradingDayName,
				tradingHours,
			};
		}

		const openTime = this.parseTime(tradingHours.open);
		const closeTime = this.parseTime(tradingHours.close);
		const isWithinTradingHours =
			currentTime >= openTime && currentTime <= closeTime;

		return {
			isOpen: isWithinTradingHours,
			isHoliday: false,
			isWeekend: false,
			reason: isWithinTradingHours
				? earlyClose
					? `Market Open (Early Close ${earlyClose} ET)`
					: "Market Open"
				: "Outside Trading Hours",
			nextTradingDay: isWithinTradingHours ? todayStr : nextTradingDayStr,
			nextTradingDayName: isWithinTradingHours
				? dayNames[getDay(localTime)]
				: nextTradingDayName,
			tradingHours,
		};
	}

	private getTradingHours(exchange: Exchange): {
		open: string;
		close: string;
	} {
		switch (exchange) {
			case "MCX":
				return { open: "09:00", close: "23:30" };
			case "NCDEX":
				return { open: "10:00", close: "17:00" };
			case "NYSE":
			case "NASDAQ":
				return { open: "09:30", close: "16:00" };
			case "CME":
				return { open: "09:30", close: "17:00" };
			default:
				return { open: "09:15", close: "15:30" };
		}
	}

	private parseTime(time: string): number {
		const [hours, minutes] = time.split(":").map(Number);
		return hours * 60 + minutes;
	}

	getHolidaysForYear(year: number, exchange?: Exchange): MarketHoliday[] {
		return this.getYearHolidaysForExchange(year.toString(), exchange);
	}

	getUpcomingHolidays(
		count: number = 10,
		exchange: Exchange = "NSE",
	): MarketHoliday[] {
		const now = new Date();
		const todayStr = format(now, "yyyy-MM-dd");
		const currentYear = now.getFullYear();

		const allHolidays: MarketHoliday[] = [];

		for (let year = currentYear; year <= currentYear + 2; year++) {
			const yearHolidays = this.getHolidaysForYear(year, exchange);
			allHolidays.push(...yearHolidays);
		}

		return allHolidays
			.filter((h) => h.date >= todayStr)
			.sort((a, b) => a.date.localeCompare(b.date))
			.slice(0, count);
	}

	getTradingCalendar(
		startDate: string,
		endDate: string,
		exchange: Exchange = "NSE",
	): TradingCalendarDay[] {
		const calendar: TradingCalendarDay[] = [];
		const dayNames = [
			"Sunday",
			"Monday",
			"Tuesday",
			"Wednesday",
			"Thursday",
			"Friday",
			"Saturday",
		];

		let currentDate = parseISO(startDate);
		const end = parseISO(endDate);

		while (currentDate <= end) {
			const dateStr = format(currentDate, "yyyy-MM-dd");
			const isWeekendDay = this.isWeekendDay(currentDate);
			const holiday = this.getHoliday(dateStr, exchange);
			const isHolidayDay = holiday?.type === "full";

			calendar.push({
				date: dateStr,
				dayOfWeek: dayNames[getDay(currentDate)],
				isTrading: !isWeekendDay && !isHolidayDay,
				isHoliday: !!holiday,
				isWeekend: isWeekendDay,
				holidayName: holiday?.name,
				specialSession: holiday?.specialSession?.name,
			});

			currentDate = addDays(currentDate, 1);
		}

		return calendar;
	}

	getTradingDaysCount(
		startDate: string,
		endDate: string,
		exchange: Exchange = "NSE",
	): number {
		const calendar = this.getTradingCalendar(startDate, endDate, exchange);
		return calendar.filter((day) => day.isTrading).length;
	}

	getScheduledOrderDate(
		preferredDate: Date | string,
		exchange: Exchange = "NSE",
	): string {
		const date =
			typeof preferredDate === "string"
				? parseISO(preferredDate)
				: preferredDate;

		if (this.isTradingDay(date, exchange)) {
			return format(date, "yyyy-MM-dd");
		}

		const nextTrading = this.getNextTradingDay(date, exchange);
		return format(nextTrading, "yyyy-MM-dd");
	}

	// =====================================================
	// BANK HOLIDAY METHODS
	// =====================================================

	getBankHoliday(
		date: Date | string,
		region: Region = "IN",
	): BankHoliday | null {
		const dateStr =
			typeof date === "string" ? date : format(date, "yyyy-MM-dd");
		const year = dateStr.substring(0, 4);
		const yearHolidays = this.bankHolidays.get(year) || [];

		return (
			yearHolidays.find(
				(h) =>
					h.date === dateStr &&
					(h.regions.includes(region) ||
						(region.startsWith("IN-") && h.regions.includes("IN"))),
			) || null
		);
	}

	isBankHoliday(date: Date | string, region: Region = "IN"): boolean {
		return this.getBankHoliday(date, region) !== null;
	}

	getBankHolidaysForYear(year: number, region?: Region): BankHoliday[] {
		const yearHolidays = this.bankHolidays.get(year.toString()) || [];

		if (!region) {
			return yearHolidays;
		}

		return yearHolidays.filter(
			(h) =>
				h.regions.includes(region) ||
				(region.startsWith("IN-") && h.regions.includes("IN")),
		);
	}

	getUpcomingBankHolidays(
		count: number = 10,
		region: Region = "IN",
	): BankHoliday[] {
		const now = new Date();
		const todayStr = format(now, "yyyy-MM-dd");
		const currentYear = now.getFullYear();

		const allHolidays: BankHoliday[] = [];

		for (let year = currentYear; year <= currentYear + 2; year++) {
			const yearHolidays = this.getBankHolidaysForYear(year, region);
			allHolidays.push(...yearHolidays);
		}

		return allHolidays
			.filter((h) => h.date >= todayStr)
			.sort((a, b) => a.date.localeCompare(b.date))
			.slice(0, count);
	}

	// =====================================================
	// INTERNATIONAL TRADING HOLIDAY METHODS
	// =====================================================

	getInternationalHoliday(
		date: Date | string,
		exchange: Exchange,
	): MarketHoliday | null {
		const dateStr =
			typeof date === "string" ? date : format(date, "yyyy-MM-dd");
		const year = dateStr.substring(0, 4);
		const yearHolidays = this.internationalHolidays.get(year) || [];

		return (
			yearHolidays.find(
				(h) => h.date === dateStr && h.exchanges.includes(exchange),
			) || null
		);
	}

	isInternationalHoliday(date: Date | string, exchange: Exchange): boolean {
		return this.getInternationalHoliday(date, exchange) !== null;
	}

	getInternationalHolidaysForYear(
		year: number,
		region?: Region,
	): MarketHoliday[] {
		const yearHolidays = this.internationalHolidays.get(year.toString()) || [];

		if (!region) {
			return yearHolidays;
		}

		return yearHolidays.filter((h) => h.region === region);
	}

	getUpcomingInternationalHolidays(
		count: number = 10,
		region?: Region,
	): MarketHoliday[] {
		const now = new Date();
		const todayStr = format(now, "yyyy-MM-dd");
		const currentYear = now.getFullYear();

		const allHolidays: MarketHoliday[] = [];

		for (let year = currentYear; year <= currentYear + 2; year++) {
			const yearHolidays = this.getInternationalHolidaysForYear(year, region);
			allHolidays.push(...yearHolidays);
		}

		return allHolidays
			.filter((h) => h.date >= todayStr)
			.sort((a, b) => a.date.localeCompare(b.date))
			.slice(0, count);
	}

	// =====================================================
	// COMBINED CALENDAR METHODS
	// =====================================================

	getAllHolidaysForMonth(
		year: number,
		month: number,
		options?: {
			includeTrading?: boolean;
			includeBank?: boolean;
			includeInternational?: boolean;
			region?: Region;
		},
	): Array<{
		date: string;
		name: string;
		type: string;
		category: string;
		region?: Region;
	}> {
		const {
			includeTrading = true,
			includeBank = true,
			includeInternational = true,
			region,
		} = options || {};

		const holidays: Array<{
			date: string;
			name: string;
			type: string;
			category: string;
			region?: Region;
		}> = [];
		const monthStr = month.toString().padStart(2, "0");
		const startDate = `${year}-${monthStr}-01`;
		const endDate = `${year}-${monthStr}-31`;

		if (includeTrading) {
			const yearHolidays = this.holidays.get(year.toString()) || [];
			yearHolidays
				.filter((h) => h.date >= startDate && h.date <= endDate)
				.forEach((h) => {
					holidays.push({
						date: h.date,
						name: h.name,
						type: h.type,
						category: "trading",
						region: "IN",
					});
				});
		}

		if (includeBank) {
			const bankYearHolidays = this.getBankHolidaysForYear(year, region);
			bankYearHolidays
				.filter((h) => h.date >= startDate && h.date <= endDate)
				.forEach((h) => {
					holidays.push({
						date: h.date,
						name: h.name,
						type: h.type,
						category: "bank",
						region: h.regions[0],
					});
				});
		}

		if (includeInternational) {
			const intlHolidays = this.getInternationalHolidaysForYear(year, region);
			intlHolidays
				.filter((h) => h.date >= startDate && h.date <= endDate)
				.forEach((h) => {
					holidays.push({
						date: h.date,
						name: h.name,
						type: h.type,
						category: "international",
						region: h.region,
					});
				});
		}

		return holidays.sort((a, b) => a.date.localeCompare(b.date));
	}

	getRegions(): { code: Region; name: string; type: "country" | "state" }[] {
		return [
			{ code: "IN", name: "India (National)", type: "country" },
			{ code: "IN-MH", name: "Maharashtra", type: "state" },
			{ code: "IN-KA", name: "Karnataka", type: "state" },
			{ code: "IN-DL", name: "Delhi", type: "state" },
			{ code: "IN-TN", name: "Tamil Nadu", type: "state" },
			{ code: "IN-GJ", name: "Gujarat", type: "state" },
			{ code: "IN-WB", name: "West Bengal", type: "state" },
			{ code: "IN-KL", name: "Kerala", type: "state" },
			{ code: "US", name: "United States", type: "country" },
			{ code: "UK", name: "United Kingdom", type: "country" },
			{ code: "EU", name: "European Union", type: "country" },
			{ code: "SG", name: "Singapore", type: "country" },
			{ code: "HK", name: "Hong Kong", type: "country" },
			{ code: "JP", name: "Japan", type: "country" },
			{ code: "AU", name: "Australia", type: "country" },
		];
	}

	getExchangesByRegion(region: Region): Exchange[] {
		const exchangeMap: Record<Region, Exchange[]> = {
			IN: ["NSE", "BSE", "MCX", "NCDEX"],
			"IN-MH": ["NSE", "BSE", "MCX", "NCDEX"],
			"IN-KA": ["NSE", "BSE"],
			"IN-DL": ["NSE", "BSE"],
			"IN-TN": ["NSE", "BSE"],
			"IN-GJ": ["NSE", "BSE"],
			"IN-WB": ["NSE", "BSE"],
			"IN-KL": ["NSE", "BSE"],
			US: ["NYSE", "NASDAQ", "CME"],
			UK: ["LSE"],
			EU: ["EURONEXT", "XETRA", "SIX"],
			SG: ["SGX"],
			HK: ["HKEX"],
			JP: ["TSE"],
			AU: ["ASX"],
		};
		return exchangeMap[region] || [];
	}
}

export const marketHolidayService = new MarketHolidayService();
export type {
	MarketHoliday,
	BankHoliday,
	MarketStatus,
	TradingCalendarDay,
	UsEarlyClose,
	CalendarAuditStatus,
	AnnualHolidaySyncReport,
	Region,
	Exchange,
};
