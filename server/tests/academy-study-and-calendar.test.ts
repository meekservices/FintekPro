import { describe, expect, it } from "vitest";
import {
	ACADEMY_CALENDAR_ENGINE_VERSION,
	addDaysToIsoDate,
	buildAcademyIcsContent,
	buildAnnualCpeDeadlineEvents,
	buildCredentialReminderEvents,
	buildGoogleCalendarUrl,
	escapeIcsText,
	formatIcsDate,
} from "@shared/academy-calendar";
import {
	ACADEMY_STUDY_COMPANION_VERSION,
	buildColabStarterIpynb,
	buildNotebookLmStudyBriefMarkdown,
	resolveStudyCompanionForTrack,
} from "@shared/academy-study-companion";
import { academyTracksService } from "../services/academy-tracks-service";

describe("FintekPro Academy Calendar (.ics & Google Calendar) Utility", () => {
	it("formats and offsets ISO dates deterministically in UTC", () => {
		expect(ACADEMY_CALENDAR_ENGINE_VERSION).toBe("academy-cal-v1.0.0");
		expect(formatIcsDate("2026-12-31")).toBe("20261231");
		expect(addDaysToIsoDate("2026-12-31", 1)).toBe("2027-01-01");
		expect(addDaysToIsoDate("2026-03-31", -90)).toBe("2025-12-31");
		// Leap-year UTC check
		expect(addDaysToIsoDate("2028-02-28", 1)).toBe("2028-02-29");
		expect(addDaysToIsoDate("2028-02-29", 1)).toBe("2028-03-01");
	});

	it("throws INVALID_ISO_DATE on malformed or impossible dates", () => {
		expect(() => formatIcsDate("2026-02-30")).toThrow(/INVALID_ISO_DATE/);
		expect(() => formatIcsDate("invalid")).toThrow(/INVALID_ISO_DATE/);
		expect(() => addDaysToIsoDate("2026-13-01", 1)).toThrow(/INVALID_ISO_DATE/);
	});

	it("escapes RFC 5545 text delimiters and newlines safely", () => {
		expect(escapeIcsText("Rule 1, Item; Path\\A\nLine 2\r\nLine 3")).toBe(
			"Rule 1\\, Item\\; Path\\\\A\\nLine 2\\nLine 3",
		);
	});

	it("generates valid CRLF-delimited RFC 5545 .ics with VALARM triggers", () => {
		const ics = buildAcademyIcsContent(
			[
				{
					uid: "nism-xa-2026",
					title: "NISM X-A, Renewal; Reminder",
					description: "Line 1\nLine 2 with, comma; semicolon",
					dateIso: "2026-11-15",
					url: "https://academy.fintekpro.com/tracks/ce-nism-cpe-renewal",
				},
			],
			"2026-01-10T08:30:00.000Z",
		);

		expect(ics).toContain("\r\n");
		expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
		expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
		expect(ics).toContain("VERSION:2.0\r\n");
		expect(ics).toContain("UID:nism-xa-2026@academy.fintekpro.com\r\n");
		expect(ics).toContain("DTSTAMP:20260110T083000Z\r\n");
		expect(ics).toContain("DTSTART;VALUE=DATE:20261115\r\n");
		expect(ics).toContain("DTEND;VALUE=DATE:20261116\r\n");
		expect(ics).toContain("SUMMARY:NISM X-A\\, Renewal\\; Reminder\r\n");
		expect(ics).toContain("Line 1\\nLine 2 with\\, comma\\; semicolon");
		expect(ics).toContain("TRIGGER:-P30D\r\n");
		expect(ics).toContain("TRIGGER:-P7D\r\n");
		expect(ics).toContain("TRIGGER:-P1D\r\n");
		expect(ics).toContain("URL:https://academy.fintekpro.com/tracks/ce-nism-cpe-renewal\r\n");
	});

	it("builds an encoded Google Calendar template URL", () => {
		const url = buildGoogleCalendarUrl({
			uid: "gcal-test",
			title: "ICAI CPE Deadline (40 Hrs)",
			description: "Complete & export CSV transcript.",
			dateIso: "2026-12-31",
			url: "https://academy.fintekpro.com/tracks/ce-new-income-tax-act",
		});

		const parsed = new URL(url);
		expect(parsed.origin).toBe("https://calendar.google.com");
		expect(parsed.pathname).toBe("/calendar/render");
		expect(parsed.searchParams.get("action")).toBe("TEMPLATE");
		expect(parsed.searchParams.get("text")).toBe("ICAI CPE Deadline (40 Hrs)");
		expect(parsed.searchParams.get("dates")).toBe("20261231/20270101");
		expect(parsed.searchParams.get("details")).toContain(
			"https://academy.fintekpro.com/tracks/ce-new-income-tax-act",
		);
	});

	it("creates 90-day prep + expiry events and 4 canonical annual CPE deadlines", () => {
		const credEvents = buildCredentialReminderEvents({
			credentialType: "AMFI_ARN",
			credentialNumber: "ARN-123456",
			issuingBody: "AMFI",
			seriesOrSubtype: "MFD",
			expiryDate: "2026-06-30",
			recommendedTrackSlug: "ce-nism-cpe-renewal",
		});
		expect(credEvents).toHaveLength(2);
		expect(credEvents[0].dateIso).toBe("2026-04-01");
		expect(credEvents[0].reminderDaysBefore).toEqual([14, 3, 1]);
		expect(credEvents[1].dateIso).toBe("2026-06-30");
		expect(credEvents[1].reminderDaysBefore).toEqual([30, 7, 1]);

		const annualEvents = buildAnnualCpeDeadlineEvents(2026);
		expect(annualEvents).toHaveLength(4);
		expect(annualEvents[0].dateIso).toBe("2026-03-31");
		expect(annualEvents[1].dateIso).toBe("2026-12-31");
		expect(annualEvents[2].dateIso).toBe("2026-12-31");
		expect(annualEvents[3].dateIso).toBe("2026-12-31");
	});
});

describe("FintekPro Academy Study Companion (NotebookLM & Colab) Utility", () => {
	it("builds a deterministic NotebookLM Markdown study brief", () => {
		const md = buildNotebookLmStudyBriefMarkdown({
			trackSlug: "ce-icsi-lodr-rpt-pit",
			trackName: "ICSI LODR, RPT & SDD Refresher",
			governingBody: "ICSI (India)",
			circularEdition: "SEBI LODR 2026",
			ceHours: 3,
			syllabusModules: [
				{ code: "MOD-1", title: "Reg 23 Material RPT", weightPct: 50 },
				{ code: "MOD-2", title: "PIT & SDD Controls", weightPct: 50 },
			],
			formulas: [
				{
					label: "Material RPT Threshold",
					formula: "min(₹1,000 Cr, 10% consolidated turnover)",
					workedExample: "₹600 Cr cap if turnover is ₹6,000 Cr",
				},
			],
			examTraps: ["Board approval alone does not replace shareholder vote for material RPTs."],
		});

		expect(md).toContain("# FintekPro Academy Study Brief: ICSI LODR, RPT & SDD Refresher");
		expect(md).toContain(ACADEMY_STUDY_COMPANION_VERSION);
		expect(md).toContain("MOD-1 (50%)");
		expect(md).toContain("Material RPT Threshold");
		expect(md).toContain("## High-Frequency Exam & Compliance Traps");
		expect(md).toContain("## Suggested Google NotebookLM Prompts");
	});

	it("generates a valid nbformat 4.5 Google Colab .ipynb notebook JSON", () => {
		const raw = buildColabStarterIpynb({
			trackName: "Portfolio Tax Harvesting CE",
			labTitle: "§112A Harvesting Lab",
			subtitle: "Pure-Python simulator",
			pythonCode: "x = 125000\nprint(x * 0.125)",
			trackSlug: "ce-portfolio-tax-harvesting",
		});

		const parsed = JSON.parse(raw);
		expect(parsed.nbformat).toBe(4);
		expect(parsed.nbformat_minor).toBe(5);
		expect(parsed.metadata.kernelspec.name).toBe("python3");
		expect(parsed.cells).toHaveLength(2);
		expect(parsed.cells[0].cell_type).toBe("markdown");
		expect(parsed.cells[1].cell_type).toBe("code");
		expect(parsed.cells[1].source.join("")).toContain("print(x * 0.125)");
	});

	it("resolves tailored Colab labs for quant/tax tracks and exposes studyCompanion via getTrackBySlug", async () => {
		const taxTrack = await academyTracksService.getTrackBySlug("ce-portfolio-tax-harvesting");
		expect(taxTrack).not.toBeNull();
		expect(taxTrack?.studyCompanion?.colabLab).toBeDefined();
		expect(taxTrack?.studyCompanion?.colabLab?.title).toContain("§112A");
		expect(taxTrack?.studyCompanion?.notebookLmPrompts).toHaveLength(3);

		const icsiTrack = await academyTracksService.getTrackBySlug("ce-icsi-lodr-rpt-pit");
		expect(icsiTrack).not.toBeNull();
		expect(icsiTrack?.studyCompanion?.notebookLmPrompts).toHaveLength(3);
		expect(icsiTrack?.studyCompanion?.colabLab).toBeUndefined();

		const frmCompanion = resolveStudyCompanionForTrack({
			slug: "frm",
			name: "FRM Part 1",
			category: "global_certification",
			governingBody: "GARP",
		});
		expect(frmCompanion.colabLab?.title).toContain("ECL");
	});
});
