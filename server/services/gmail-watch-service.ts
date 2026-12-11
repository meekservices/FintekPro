/* eslint-disable no-console */
/**
 * Gmail Push Notification Watch & Pub/Sub Handler Service
 *
 * Purpose:
 *   Registers Gmail `users.watch` against a Google Cloud Pub/Sub topic so incoming
 *   client emails, KYC escalations, and SEBI notices trigger real-time AI classification
 *   (DRAFT-only) and Google Chat Space alerts instead of polling.
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0 + FASP-AI v1.0):
 * - Domain-Wide Delegation via googleWorkspaceAuth
 * - Never auto-sends replies; creates Gmail drafts only
 * - Structured logs: { event, user_id, latency_ms, status }
 * - Self-healing exponential backoff retries (max 3)
 */

import {
	googleWorkspaceAuth,
	WORKSPACE_SCOPES,
} from "./google-workspace-auth";
import { googleChatService } from "./google-chat-service";
import { syncAndClassifyEmails } from "./admin-copilot/mailAgent";

export interface GmailWatchResult {
	emailAddress: string;
	historyId: string;
	expiration: string;
	topicName: string;
}

export interface GmailPubSubPayload {
	emailAddress: string;
	historyId: string;
}

interface WatchState {
	lastRegisteredAt: string | null;
	expiration: string | null;
	historyId: string | null;
	emailAddress: string | null;
}

const MAX_RETRIES = 3;

class GmailWatchService {
	private state: WatchState = {
		lastRegisteredAt: null,
		expiration: null,
		historyId: null,
		emailAddress: null,
	};

	/**
	 * Purpose: Returns current Gmail watch metadata for admin health dashboards.
	 */
	public getStatus(): WatchState & { topicConfigured: boolean } {
		return {
			...this.state,
			topicConfigured: Boolean(
				process.env.GOOGLE_WORKSPACE_GMAIL_PUBSUB_TOPIC,
			),
		};
	}

	/**
	 * Purpose: Registers or renews a Gmail `users.watch` subscription for a Workspace mailbox.
	 * Inputs: Optional mailboxEmail (defaults to GOOGLE_WORKSPACE_SENDER_EMAIL).
	 * Outputs: Promise<GmailWatchResult>.
	 * Edge cases: Throws if DWD or GOOGLE_WORKSPACE_GMAIL_PUBSUB_TOPIC is not configured.
	 */
	public async registerWatch(mailboxEmail?: string): Promise<GmailWatchResult> {
		const startMs = Date.now();
		const topicName = process.env.GOOGLE_WORKSPACE_GMAIL_PUBSUB_TOPIC;
		if (!topicName) {
			throw new Error(
				"GOOGLE_WORKSPACE_GMAIL_PUBSUB_TOPIC is not configured.",
			);
		}

		const subject = googleWorkspaceAuth.getDefaultSubjectEmail(mailboxEmail);
		let lastErr: unknown;

		for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
			try {
				const token = await googleWorkspaceAuth.getDelegatedAccessToken(
					[WORKSPACE_SCOPES.GMAIL_MODIFY],
					subject,
				);

				const resp = await fetch(
					"https://gmail.googleapis.com/gmail/v1/users/me/watch",
					{
						method: "POST",
						headers: {
							Authorization: `Bearer ${token}`,
							"Content-Type": "application/json",
						},
						body: JSON.stringify({
							topicName,
							labelIds: ["INBOX"],
							labelFilterBehavior: "INCLUDE",
						}),
					},
				);

				if (resp.ok) {
					const data = (await resp.json()) as {
						historyId: string;
						expiration: string;
					};
					const expirationIso = new Date(
						Number(data.expiration),
					).toISOString();

					this.state = {
						lastRegisteredAt: new Date().toISOString(),
						expiration: expirationIso,
						historyId: data.historyId,
						emailAddress: subject,
					};

					console.log(
						JSON.stringify({
							event: "GMAIL_WATCH_REGISTERED",
							user_id: subject,
							latency_ms: Date.now() - startMs,
							status: "SUCCESS",
							history_id: data.historyId,
							expiration: expirationIso,
						}),
					);

					return {
						emailAddress: subject,
						historyId: data.historyId,
						expiration: expirationIso,
						topicName,
					};
				}

				if ((resp.status === 429 || resp.status >= 500) && attempt < MAX_RETRIES) {
					await new Promise((r) => setTimeout(r, 500 * 2 ** (attempt - 1)));
					continue;
				}
				const errText = await resp.text();
				throw new Error(
					`Gmail watch registration failed (${resp.status}): ${errText.slice(0, 200)}`,
				);
			} catch (err) {
				lastErr = err;
				if (attempt < MAX_RETRIES) {
					await new Promise((r) => setTimeout(r, 500 * 2 ** (attempt - 1)));
				}
			}
		}

		throw lastErr instanceof Error
			? lastErr
			: new Error("Failed to register Gmail watch");
	}

	/**
	 * Purpose: Decodes a Google Cloud Pub/Sub push message body into a GmailPubSubPayload.
	 * Inputs: Raw Pub/Sub HTTP request body.
	 * Outputs: Decoded GmailPubSubPayload or null if invalid.
	 * Edge cases: Handles missing message.data or malformed JSON safely without throwing.
	 */
	public decodePubSubPushBody(body: unknown): GmailPubSubPayload | null {
		if (!body || typeof body !== "object") return null;
		const message = (body as { message?: { data?: string } }).message;
		if (!message?.data || typeof message.data !== "string") return null;

		try {
			const jsonStr = Buffer.from(message.data, "base64").toString("utf8");
			const parsed = JSON.parse(jsonStr) as {
				emailAddress?: string;
				historyId?: string | number;
			};
			if (!parsed.emailAddress || parsed.historyId === undefined) {
				return null;
			}
			return {
				emailAddress: parsed.emailAddress.toLowerCase(),
				historyId: String(parsed.historyId),
			};
		} catch {
			return null;
		}
	}

	/**
	 * Purpose: Handles an incoming Gmail Pub/Sub notification by classifying recent unread
	 *          emails via mailAgent (DRAFT-only) and alerting Google Chat on urgent items.
	 * Inputs: GmailPubSubPayload.
	 * Outputs: Summary of classified emails and errors.
	 * Edge cases: Never throws on non-critical notification failures so Pub/Sub acks cleanly.
	 */
	public async handlePushNotification(
		payload: GmailPubSubPayload,
	): Promise<{ classified: number; errors: number; emailAddress: string }> {
		const startMs = Date.now();
		this.state.historyId = payload.historyId;
		this.state.emailAddress = payload.emailAddress;

		const result = await syncAndClassifyEmails(
			"google_workspace_dwd",
			payload.emailAddress,
			"system_gmail_pubsub",
			10,
		);

		if (result.classified > 0 && googleChatService.isConfigured()) {
			await googleChatService.sendAlert({
				space: "ops",
				severity: "info",
				title: `New Workspace Emails Triaged (${result.classified})`,
				subtitle: `Gmail Push • ${payload.emailAddress}`,
				message: `Gemini classified ${result.classified} unread email(s) and saved DRAFT replies in Gmail. Review and approve before sending.`,
				fields: [
					{ label: "Mailbox", value: payload.emailAddress },
					{ label: "History ID", value: payload.historyId },
					{ label: "Errors", value: String(result.errors) },
				],
				actionUrl: `${process.env.APP_URL || "https://fintekpro.com"}/admin/copilot`,
				actionLabel: "Review Drafts in Admin Copilot",
				userId: "system_gmail_pubsub",
			});
		}

		console.log(
			JSON.stringify({
				event: "GMAIL_PUBSUB_PROCESSED",
				user_id: payload.emailAddress,
				latency_ms: Date.now() - startMs,
				status: "SUCCESS",
				classified: result.classified,
				errors: result.errors,
			}),
		);

		return {
			classified: result.classified,
			errors: result.errors,
			emailAddress: payload.emailAddress,
		};
	}
}

export const gmailWatchService = new GmailWatchService();
