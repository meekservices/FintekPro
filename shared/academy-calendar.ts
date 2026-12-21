/**
 * FintekPro Academy — RFC 5545 Calendar (.ics) & Google Calendar URL Utility
 *
 * Pure, zero-dependency, browser- and Node-safe helpers for exporting license
 * renewal alerts, annual statutory CPE/CEP deadlines, and B2B firm compliance
 * due dates into Google Calendar, Apple Calendar, and Microsoft Outlook.
 *
 * Complies with FintekPro GCR v1.0:
 * - Deterministic pure functions with explicit engine_version
 * - Strict UTC date arithmetic (zero local timezone off-by-one drift)
 * - No Node-only imports (safe for Vite client bundle & Vitest)
 */

export const ACADEMY_CALENDAR_ENGINE_VERSION = "academy-cal-v1.0.0";

const DEFAULT_LOCATION = "FintekPro Academy (academy.fintekpro.com)";
const DEFAULT_REMINDER_DAYS = [30, 7, 1];
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface AcademyCalendarEventInput {
	uid: string;
	title: string;
	description: string;
	dateIso: string;
	reminderDaysBefore?: number[];
	url?: string;
	location?: string;
}

/**
 * Parses and strictly validates a YYYY-MM-DD calendar date in UTC.
 *
 * Purpose: Reject malformed or impossible dates (e.g. 2026-02-30) before generating .ics or Calendar URLs.
 * Inputs: dateIso string in YYYY-MM-DD format.
 * Outputs: UTC Date object positioned at 00:00:00.000Z of that date.
 * Edge cases: Throws Error("INVALID_ISO_DATE: ...") for non-matching format or rollover dates.
 */
function parseStrictUtcDate(dateIso: string): Date {
	const trimmed = String(dateIso || "").trim();
	const match = ISO_DATE_REGEX.exec(trimmed);
	if (!match) {
		throw new Error(`INVALID_ISO_DATE: Expected YYYY-MM-DD, received '${trimmed}'.`);
	}
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const utc = new Date(Date.UTC(year, month - 1, day));
	if (
		utc.getUTCFullYear() !== year ||
		utc.getUTCMonth() !== month - 1 ||
		utc.getUTCDate() !== day
	) {
		throw new Error(`INVALID_ISO_DATE: Non-existent calendar date '${trimmed}'.`);
	}
	return utc;
}

/**
 * Formats a UTC Date object into YYYY-MM-DD.
 *
 * Purpose: Canonical ISO calendar date formatting without timezone shift.
 * Inputs: UTC Date object.
 * Outputs: YYYY-MM-DD string.
 * Edge cases: Always uses getUTC* methods.
 */
function toIsoDateString(utcDate: Date): string {
	const y = String(utcDate.getUTCFullYear()).padStart(4, "0");
	const m = String(utcDate.getUTCMonth() + 1).padStart(2, "0");
	const d = String(utcDate.getUTCDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

/**
 * Escapes arbitrary text values per RFC 5545 Section 3.3.11.
 *
 * Purpose: Prevent .ics parsing breakage or property injection from commas, semicolons, backslashes, or newlines.
 * Inputs: Raw text string.
 * Outputs: RFC 5545 escaped text string.
 * Edge cases: Strips ASCII control chars (except \r/\n which normalize to literal \\n).
 */
function stripControlChars(input: string): string {
	let out = "";
	for (let i = 0; i < input.length; i++) {
		const code = input.charCodeAt(i);
		// Preserve LF (\n = 10) for subsequent RFC 5545 escaping; drop other ASCII control chars
		if (code === 10 || (code >= 32 && code !== 127)) {
			out += input[i];
		}
	}
	return out;
}

export function escapeIcsText(value: string): string {
	return stripControlChars(
		String(value ?? "")
			.replace(/\r\n/g, "\n")
			.replace(/\r/g, "\n"),
	)
		.replace(/\\/g, "\\\\")
		.replace(/;/g, "\\;")
		.replace(/,/g, "\\,")
		.replace(/\n/g, "\\n");
}

/**
 * Converts a validated YYYY-MM-DD string into RFC 5545 DATE format (YYYYMMDD).
 *
 * Purpose: Format all-day DTSTART/DTEND and Google Calendar template dates safely.
 * Inputs: dateIso string (YYYY-MM-DD).
 * Outputs: Compact YYYYMMDD string.
 * Edge cases: Throws INVALID_ISO_DATE on invalid or impossible dates.
 */
export function formatIcsDate(dateIso: string): string {
	const utc = parseStrictUtcDate(dateIso);
	return toIsoDateString(utc).replace(/-/g, "");
}

/**
 * Adds a signed integer number of calendar days to an ISO date using pure UTC math.
 *
 * Purpose: Compute exclusive RFC 5545 DTEND (+1 day) and renewal prep milestones (-90 days) deterministically.
 * Inputs: dateIso (YYYY-MM-DD) and deltaDays integer.
 * Outputs: Resulting YYYY-MM-DD string.
 * Edge cases: Throws INVALID_ISO_DATE for invalid input date; handles leap years and year boundaries cleanly.
 */
export function addDaysToIsoDate(dateIso: string, deltaDays: number): string {
	const utc = parseStrictUtcDate(dateIso);
	utc.setUTCDate(utc.getUTCDate() + Math.trunc(deltaDays));
	return toIsoDateString(utc);
}

/**
 * Formats an ISO timestamp into RFC 5545 UTC DTSTAMP format (YYYYMMDDTHHMMSSZ).
 *
 * Purpose: Produce deterministic DTSTAMP headers for reproducible .ics exports and unit tests.
 * Inputs: Optional ISO timestamp string; defaults to current UTC time.
 * Outputs: YYYYMMDDTHHMMSSZ string.
 * Edge cases: Falls back to epoch-safe current time if omitted or unparseable.
 */
function formatDtstampUtc(generatedAtIso?: string): string {
	const dt = generatedAtIso ? new Date(generatedAtIso) : new Date();
	const safe = Number.isNaN(dt.getTime()) ? new Date() : dt;
	const y = String(safe.getUTCFullYear()).padStart(4, "0");
	const m = String(safe.getUTCMonth() + 1).padStart(2, "0");
	const d = String(safe.getUTCDate()).padStart(2, "0");
	const hh = String(safe.getUTCHours()).padStart(2, "0");
	const mm = String(safe.getUTCMinutes()).padStart(2, "0");
	const ss = String(safe.getUTCSeconds()).padStart(2, "0");
	return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

/**
 * Sanitizes an event UID and guarantees domain scoping under @academy.fintekpro.com.
 *
 * Purpose: Ensure RFC 5545 global uniqueness and safe header formatting.
 * Inputs: Raw uid string.
 * Outputs: Clean UID string ending with @academy.fintekpro.com when no domain is supplied.
 * Edge cases: Replaces whitespace and disallowed punctuation with hyphens.
 */
function normalizeEventUid(uid: string): string {
	const cleaned = String(uid || "event")
		.trim()
		.replace(/\s+/g, "-")
		.replace(/[^a-zA-Z0-9._@-]/g, "-");
	return cleaned.includes("@") ? cleaned : `${cleaned}@academy.fintekpro.com`;
}

/**
 * Generates an RFC 5545 compliant .ics calendar document for one or more all-day events.
 *
 * Purpose: Export renewal alerts, annual CPE deadlines, and B2B assignment due dates with native VALARM reminders.
 * Inputs: events array of AcademyCalendarEventInput, optional deterministic generatedAtIso.
 * Outputs: CRLF-delimited VCALENDAR string ready for text/calendar download.
 * Edge cases: Filters out non-positive or duplicate reminderDaysBefore; appends event URL to description as well as URL property.
 */
export function buildAcademyIcsContent(
	events: AcademyCalendarEventInput[],
	generatedAtIso?: string,
): string {
	const dtstamp = formatDtstampUtc(generatedAtIso);
	const lines: string[] = [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//FintekPro Academy//CE Renewal Radar v1.0//EN",
		"CALSCALE:GREGORIAN",
		"METHOD:PUBLISH",
		"X-WR-CALNAME:FintekPro Academy CE & Renewal Radar",
		`X-FINTEKPRO-ENGINE-VERSION:${ACADEMY_CALENDAR_ENGINE_VERSION}`,
	];

	for (const ev of events) {
		const start = formatIcsDate(ev.dateIso);
		const end = formatIcsDate(addDaysToIsoDate(ev.dateIso, 1));
		const location = ev.location?.trim() || DEFAULT_LOCATION;
		const fullDescription = ev.url
			? `${ev.description}\n\nOpen in FintekPro Academy: ${ev.url}`
			: ev.description;

		lines.push("BEGIN:VEVENT");
		lines.push(`UID:${normalizeEventUid(ev.uid)}`);
		lines.push(`DTSTAMP:${dtstamp}`);
		lines.push(`DTSTART;VALUE=DATE:${start}`);
		lines.push(`DTEND;VALUE=DATE:${end}`);
		lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
		lines.push(`DESCRIPTION:${escapeIcsText(fullDescription)}`);
		lines.push(`LOCATION:${escapeIcsText(location)}`);
		if (ev.url) {
			lines.push(`URL:${ev.url.trim()}`);
		}

		const rawReminders = ev.reminderDaysBefore ?? DEFAULT_REMINDER_DAYS;
		const uniqueReminders = Array.from(
			new Set(
				rawReminders
					.map((n) => Math.trunc(Number(n)))
					.filter((n) => Number.isFinite(n) && n > 0),
			),
		).sort((a, b) => b - a);

		for (const days of uniqueReminders) {
			lines.push("BEGIN:VALARM");
			lines.push("ACTION:DISPLAY");
			lines.push(`TRIGGER:-P${days}D`);
			lines.push(`DESCRIPTION:${escapeIcsText(`Reminder: ${ev.title} (${days}d before)`)}`);
			lines.push("END:VALARM");
		}

		lines.push("END:VEVENT");
	}

	lines.push("END:VCALENDAR");
	return `${lines.join("\r\n")}\r\n`;
}

/**
 * Builds a 1-click "Add to Google Calendar" template URL for an all-day event.
 *
 * Purpose: Let learners save expiry dates and mandatory assignments directly to Google Calendar without OAuth.
 * Inputs: AcademyCalendarEventInput.
 * Outputs: Encoded https://calendar.google.com/calendar/render?... URL.
 * Edge cases: Throws INVALID_ISO_DATE if event.dateIso is invalid; appends event.url inside details.
 */
export function buildGoogleCalendarUrl(event: AcademyCalendarEventInput): string {
	const start = formatIcsDate(event.dateIso);
	const end = formatIcsDate(addDaysToIsoDate(event.dateIso, 1));
	const details = event.url
		? `${event.description}\n\nOpen in FintekPro Academy: ${event.url}`
		: event.description;

	const params = new URLSearchParams({
		action: "TEMPLATE",
		text: event.title,
		dates: `${start}/${end}`,
		details,
		location: event.location?.trim() || DEFAULT_LOCATION,
	});

	return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * Constructs deterministic renewal prep (T-90d) and expiry deadline events for a tracked credential.
 *
 * Purpose: Populate the Renewal Radar Calendar export and per-license .ics / Google Calendar buttons.
 * Inputs: Credential metadata including expiryDate (YYYY-MM-DD) and optional recommendedTrackSlug.
 * Outputs: Array of 2 AcademyCalendarEventInput items (90-day prep milestone + expiry deadline).
 * Edge cases: Throws INVALID_ISO_DATE if expiryDate is invalid; falls back to "ce-nism-cpe-renewal".
 */
export function buildCredentialReminderEvents(params: {
	credentialType: string;
	credentialNumber: string;
	issuingBody: string;
	seriesOrSubtype?: string | null;
	expiryDate: string;
	recommendedTrackSlug?: string;
}): AcademyCalendarEventInput[] {
	const trackSlug = params.recommendedTrackSlug?.trim() || "ce-nism-cpe-renewal";
	const trackUrl = `https://academy.fintekpro.com/tracks/${trackSlug}`;
	const label = params.seriesOrSubtype
		? `${params.credentialType} (${params.seriesOrSubtype})`
		: params.credentialType;
	const slugKey = `${params.credentialType}-${params.credentialNumber}`
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-");
	const prepDateIso = addDaysToIsoDate(params.expiryDate, -90);

	return [
		{
			uid: `cred-prep-${slugKey}-${params.expiryDate}`,
			title: `[FintekPro] 90-Day Renewal Prep: ${label}`,
			description: `Begin CPE/CE renewal prep for ${label} #${params.credentialNumber} (${params.issuingBody}). Official expiry date: ${params.expiryDate}. Complete CE modules & verify seat-time before expiry.`,
			dateIso: prepDateIso,
			reminderDaysBefore: [14, 3, 1],
			url: trackUrl,
		},
		{
			uid: `cred-expiry-${slugKey}-${params.expiryDate}`,
			title: `[FintekPro] License Expiry Deadline: ${label}`,
			description: `Final renewal/expiry date for ${label} #${params.credentialNumber} (${params.issuingBody}). Ensure official regulatory renewal & CPE filings are completed before end of day.`,
			dateIso: params.expiryDate,
			reminderDaysBefore: [30, 7, 1],
			url: trackUrl,
		},
	];
}

/**
 * Returns the 4 canonical annual statutory/professional CE deadlines for a given cycle year.
 *
 * Purpose: Provide proactive calendar alerts for Indian & global licensed professionals in Renewal Radar.
 * Inputs: cycleYear integer (e.g. 2026).
 * Outputs: Array of 4 deterministic AcademyCalendarEventInput events.
 * Edge cases: Truncates year to integer; includes direct track URLs on academy.fintekpro.com.
 */
export function buildAnnualCpeDeadlineEvents(cycleYear: number): AcademyCalendarEventInput[] {
	const yr = Math.trunc(Number(cycleYear)) || new Date().getUTCFullYear();
	return [
		{
			uid: `cpe-icsi-icmai-${yr}-03-31`,
			title: `ICSI CS & ICMAI CMA Annual FY CPE/CEP Deadline (FY ${yr})`,
			description:
				"Financial year-end deadline for ICSI Company Secretaries (20 annual credits; structured + unstructured) and ICMAI Cost Accountants (15 CEP hrs). Verify official POU/Chapter logs and self-declared unstructured hours.",
			dateIso: `${yr}-03-31`,
			reminderDaysBefore: [30, 7, 1],
			url: "https://academy.fintekpro.com/tracks/ce-icsi-lodr-rpt-pit",
		},
		{
			uid: `cpe-icai-${yr}-12-31`,
			title: `ICAI CA Annual Calendar-Year CPE Deadline (40 Hrs — ${yr})`,
			description:
				"Calendar year-end deadline for ICAI Chartered Accountants in Practice (40 CPE hrs/yr including structured + up to 20 unstructured self-declared hrs). Export your FintekPro CE Transcript CSV for records.",
			dateIso: `${yr}-12-31`,
			reminderDaysBefore: [30, 7, 1],
			url: "https://academy.fintekpro.com/tracks/ce-new-income-tax-act",
		},
		{
			uid: `cpe-sebi-pmla-cscrf-${yr}-12-31`,
			title: `SEBI Annual PMLA/AML & CSCRF Staff Training Deadline (${yr})`,
			description:
				"Annual mandatory intermediary staff refresher covering PMLA/AML Master Circulars, FATF/STR red flags, and SEBI CSCRF cybersecurity readiness. Export SHA-256 sealed audit pack if applicable.",
			dateIso: `${yr}-12-31`,
			reminderDaysBefore: [30, 7, 1],
			url: "https://academy.fintekpro.com/tracks/ce-pmla-aml-cscrf",
		},
		{
			uid: `cpe-cfp-cfa-ethics-${yr}-12-31`,
			title: `FPSB CFP® & CFA® PL Annual CE + Ethics Reporting Deadline (${yr})`,
			description:
				"Annual continuing education & ethics sub-quota reminder for FPSB CFP® professionals and CFA Institute Professional Learning (PL) credit logging (incl. 2 Ethics/SER hrs).",
			dateIso: `${yr}-12-31`,
			reminderDaysBefore: [30, 7, 1],
			url: "https://academy.fintekpro.com/tracks/ce-fiduciary-ethics-practice",
		},
	];
}
