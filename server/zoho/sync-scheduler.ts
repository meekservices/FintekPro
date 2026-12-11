/* eslint-disable no-console */
import cron, { type ScheduledTask } from "node-cron";

/**
 * Zoho Books Webhook Scheduler
 * Processes queued Zoho Books webhook events (invoices, bills, payments).
 * Non-Books Zoho sync jobs (CRM/Desk) have been removed.
 */
let webhookTask: ScheduledTask | null = null;

function isSyncEnabled(): boolean {
	if (process.env.ZOHO_SYNC_ENABLED === "true") return true;
	if (process.env.ZOHO_SYNC_ENABLED === "false") return false;
	if (!process.env.ZOHO_CLIENT_ID) return false;
	return process.env.NODE_ENV === "production";
}

export function startZohoSyncScheduler(): void {
	if (!isSyncEnabled()) {
		console.log(
			"[ZohoBooksScheduler] Skipped - sync not enabled (set ZOHO_SYNC_ENABLED=true or run in production)",
		);
		return;
	}

	console.log("[ZohoBooksScheduler] Starting Zoho Books webhook scheduler...");

	webhookTask = cron.schedule(
		"*/2 * * * *",
		async () => {
			try {
				const { ZohoWebhookProcessor } = await import(
					"./services/webhook-processor"
				);
				const processor = await ZohoWebhookProcessor.create();
				if (!processor) return;
				const result = await processor.processPendingEvents(50);
				if (result.processed > 0) {
					console.log(
						`[ZohoBooksScheduler] Webhook processing: ${result.succeeded} ok, ${result.failed} failed, ${result.deadLettered} dead-lettered`,
					);
				}
			} catch (error: unknown) {
				const msg = error instanceof Error ? error.message : String(error);
				console.error("[ZohoBooksScheduler] Webhook processing failed:", msg);
			}
		},
		{ timezone: "Asia/Kolkata" },
	);

	console.log(
		"[ZohoBooksScheduler] Scheduled: Zoho Books webhook processing every 2min (IST)",
	);
}

export function stopZohoSyncScheduler(): void {
	if (webhookTask) {
		webhookTask.stop();
		webhookTask = null;
	}
}
