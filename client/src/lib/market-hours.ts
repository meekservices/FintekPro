/**
 * Shared market-session awareness helpers for TanStack Query polling.
 * Uses wall-clock IST (`Asia/Kolkata`) and ET (`America/New_York`) via Intl so
 * frontend widgets automatically slow polling outside trading hours and on weekends.
 */

export type MarketVenue = "nse" | "mcx" | "global";

interface WallClockParts {
	weekday: string;
	minutesSinceMidnight: number;
}

/**
 * Purpose: Extract weekday and minutes-since-midnight in a target IANA timezone.
 * Inputs: now (Date), timeZone (IANA string).
 * Outputs: WallClockParts with short weekday ("Mon".."Sun") and integer minute offset.
 * Edge cases: Returns Sunday 00:00 if Intl formatting throws in restricted runtimes.
 */
function getWallClockParts(now: Date, timeZone: string): WallClockParts {
	try {
		const parts = new Intl.DateTimeFormat("en-US", {
			timeZone,
			weekday: "short",
			hour: "numeric",
			minute: "numeric",
			hour12: false,
		}).formatToParts(now);

		const weekday = parts.find((p) => p.type === "weekday")?.value ?? "Sun";
		const rawHour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
		const hour = rawHour === 24 ? 0 : rawHour;
		const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
		return { weekday, minutesSinceMidnight: hour * 60 + minute };
	} catch {
		return { weekday: "Sun", minutesSinceMidnight: 0 };
	}
}

/**
 * Purpose: Determine whether NSE/BSE Indian equity cash & F&O markets are in active session (Mon–Fri 09:00–15:45 IST).
 * Inputs: optional Date timestamp (defaults to current time).
 * Outputs: true during weekday Indian equity market hours (including pre-open/post-close buffer).
 * Edge cases: Weekends return false; exchange holidays are still governed server-side.
 */
export function isIndianEquityMarketOpen(now: Date = new Date()): boolean {
	const { weekday, minutesSinceMidnight } = getWallClockParts(now, "Asia/Kolkata");
	if (weekday === "Sat" || weekday === "Sun") return false;
	return minutesSinceMidnight >= 9 * 60 && minutesSinceMidnight <= 15 * 60 + 45;
}

/**
 * Purpose: Determine whether MCX commodity markets are in active session (Mon–Fri 09:00–23:55 IST).
 * Inputs: optional Date timestamp (defaults to current time).
 * Outputs: true during weekday MCX trading hours.
 * Edge cases: Weekends return false.
 */
export function isMcxMarketOpen(now: Date = new Date()): boolean {
	const { weekday, minutesSinceMidnight } = getWallClockParts(now, "Asia/Kolkata");
	if (weekday === "Sat" || weekday === "Sun") return false;
	return minutesSinceMidnight >= 9 * 60 && minutesSinceMidnight <= 23 * 60 + 55;
}

/**
 * Purpose: Determine whether either NSE/BSE (IST) or US equity extended/regular sessions (04:00–20:00 ET) are active.
 * Inputs: optional Date timestamp (defaults to current time).
 * Outputs: true when any primary Indian or US ticker venue is live.
 * Edge cases: Weekends return false for both venues.
 */
export function isGlobalTickerActive(now: Date = new Date()): boolean {
	if (isIndianEquityMarketOpen(now)) return true;
	const { weekday, minutesSinceMidnight } = getWallClockParts(now, "America/New_York");
	if (weekday === "Sat" || weekday === "Sun") return false;
	return minutesSinceMidnight >= 4 * 60 && minutesSinceMidnight < 20 * 60;
}

/**
 * Purpose: Check if a given venue key is currently inside its active trading session.
 * Inputs: venue ("nse" | "mcx" | "global"), optional Date timestamp.
 * Outputs: boolean indicating active session.
 * Edge cases: Defaults to "nse" checks.
 */
export function isVenueActive(venue: MarketVenue = "nse", now: Date = new Date()): boolean {
	if (venue === "mcx") return isMcxMarketOpen(now);
	if (venue === "global") return isGlobalTickerActive(now);
	return isIndianEquityMarketOpen(now);
}

/**
 * Purpose: Build a dynamic TanStack Query `refetchInterval` callback that polls faster during
 *          active market hours and slows down outside trading hours / weekends.
 * Inputs: activeMs (ms during market hours), offHoursMs (default 5m), venue ("nse" | "mcx" | "global").
 * Outputs: Callback returning the millisecond polling interval for the current wall-clock time.
 * Edge cases: Guarantees returned interval is always >= 1000ms.
 */
export function getMarketAwareRefetchInterval(
	activeMs: number,
	offHoursMs = 5 * 60_000,
	venue: MarketVenue = "nse",
): () => number {
	const safeActive = Math.max(1000, activeMs);
	const safeOffHours = Math.max(safeActive, offHoursMs);
	return () => (isVenueActive(venue) ? safeActive : safeOffHours);
}
