/* eslint-disable no-console */
/**
 * Google Workspace Automated Sync Scheduler
 *
 * Purpose:
 *   1. Weekly (Monday 7:00 AM IST): Syncs upcoming CA/SEBI statutory compliance
 *      deadlines from CAComplianceCalendarService to the shared Google Workspace
 *      Compliance Calendar.
 *   2. Every 6 days (4:00 AM IST): Renews the Gmail API Pub/Sub `users.watch`
 *      subscription before its 7-day expiration window.
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Safe graceful skip when Workspace DWD or target IDs are not configured
 * - Structured logs: { event, user_id, latency_ms, status }
 */

import cron, { type ScheduledTask } from "node-cron";
import { googleWorkspaceAuth } from "./google-workspace-auth";
import { googleWorkspaceDriveService } from "./google-workspace-drive-service";
import { gmailWatchService } from "./gmail-watch-service";
import { CAComplianceCalendarService } from "./ca-compliance-calendar-service";

let complianceCalendarTask: ScheduledTask | null = null;
let gmailWatchRenewalTask: ScheduledTask | null = null;

const caComplianceCalendarService = new CAComplianceCalendarService();

/**
 * Purpose: Syncs the current month's CA/SEBI compliance deadlines to the shared
 *          Google Workspace Compliance Calendar.
 * Inputs: Optional year, month, and calendarId override.
 * Outputs: Summary of synced vs failed events.
 */
export async function syncCurrentMonthComplianceDeadlines(options?: {
	year?: number;
	month?: number;
	calendarId?: string;
}): Promise<{ synced: number; failed: number; eventIds: string[] }> {
	const deadlines = caComplianceCalendarService.getDeadlines(
		options?.year,
		options?.month,
	);
	const events = deadlines.map((d) => ({
		title: `${d.title} (${d.formOrChallan})`,
		description: [
			`Regime: ${d.regime}`,
			`Statutory Section: ${d.statutorySection}`,
			`Period: ${d.period}`,
			`Applicability: ${d.applicability}`,
			`Penalty: ${d.penaltyConsequence}`,
		].join("\n"),
		dueDate: new Date(`${d.dueDate}T09:00:00+05:30`),
		category: d.regime,
	}));

	return googleWorkspaceDriveService.syncComplianceEventsToCalendar(
		events,
		options?.calendarId,
	);
}

/**
 * Purpose: Starts the Google Workspace background schedulers (Compliance Calendar + Gmail Watch).
 */
export function startWorkspaceSyncScheduler(): void {
	if (!googleWorkspaceAuth.isDwdConfigured()) {
		console.log(
			"[WorkspaceSyncScheduler] Skipped — GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON (DWD) not configured",
		);
		return;
	}

	// 1. Weekly Compliance Calendar Sync — Mondays 7:00 AM IST
	if (process.env.GOOGLE_WORKSPACE_COMPLIANCE_CALENDAR_ID) {
		complianceCalendarTask = cron.schedule(
			"0 7 * * 1",
			async () => {
				const startMs = Date.now();
				try {
					const res = await syncCurrentMonthComplianceDeadlines();
					console.log(
						JSON.stringify({
							event: "WORKSPACE_COMPLIANCE_CALENDAR_SYNCED",
							user_id: "system_cron",
							latency_ms: Date.now() - startMs,
							status: "SUCCESS",
							synced: res.synced,
							failed: res.failed,
						}),
					);
				} catch (err: unknown) {
					console.error(
						JSON.stringify({
							event: "WORKSPACE_COMPLIANCE_CALENDAR_SYNC_FAILED",
							user_id: "system_cron",
							latency_ms: Date.now() - startMs,
							status: "ERROR",
							error: err instanceof Error ? err.message : String(err),
						}),
					);
				}
			},
			{ timezone: "Asia/Kolkata" },
		);
	}

	// 2. Gmail Pub/Sub Watch Renewal — Every 6 days at 4:00 AM IST
	if (process.env.GOOGLE_WORKSPACE_GMAIL_PUBSUB_TOPIC) {
		gmailWatchRenewalTask = cron.schedule(
			"0 4 */6 * *",
			async () => {
				try {
					await gmailWatchService.registerWatch();
				} catch (err: unknown) {
					console.error(
						"[WorkspaceSyncScheduler] Gmail watch renewal failed:",
						err instanceof Error ? err.message : String(err),
					);
				}
			},
			{ timezone: "Asia/Kolkata" },
		);
	}

	console.log(
		"[WorkspaceSyncScheduler] Started (Compliance Calendar Mondays 7:00 AM IST, Gmail Watch renewal every 6 days)",
	);
}

/**
 * Purpose: Stops all Google Workspace background schedulers gracefully.
 */
export function stopWorkspaceSyncScheduler(): void {
	if (complianceCalendarTask) {
		complianceCalendarTask.stop();
		complianceCalendarTask = null;
	}
	if (gmailWatchRenewalTask) {
		gmailWatchRenewalTask.stop();
		gmailWatchRenewalTask = null;
	}
}
