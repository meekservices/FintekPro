/* eslint-disable no-console */
/**
 * Google Chat Operations & Human-in-the-Loop Approval Service (Phase 3)
 *
 * Purpose:
 *   Delivers real-time operational alerts (premarket watchdog, KYC escalations,
 *   SEBI compliance alerts) and FASP-AI v1.0 human-in-the-loop approval cards
 *   to dedicated Google Workspace Chat Spaces.
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0 + FASP-AI v1.0):
 * - Zero hardcoded webhook URLs (env vars only)
 * - Exponential backoff retry (max 3) on transient failures
 * - Structured logs: { event, user_id, latency_ms, status }
 * - Advisory cards always require human RIA/Admin approval (never auto-execute)
 */

export type GoogleChatSpace = "ops" | "kyc" | "approvals" | "compliance";

export interface GoogleChatAlertInput {
	space: GoogleChatSpace;
	title: string;
	subtitle?: string;
	severity?: "info" | "warning" | "critical";
	message: string;
	fields?: Array<{ label: string; value: string }>;
	actionUrl?: string;
	actionLabel?: string;
	userId?: string;
}

export interface AdvisoryApprovalCardInput {
	entityId: string;
	entityType: "email_draft" | "meeting_invite" | "ai_recommendation" | "compliance_alert";
	title: string;
	summary: string;
	confidenceScore: number;
	modelVersion: string;
	reviewUrl: string;
	requestedBy?: string;
}

const MAX_RETRIES = 3;

class GoogleChatService {
	/**
	 * Purpose: Resolves the configured Google Chat Space incoming webhook URL.
	 * Inputs: space ("ops" | "kyc" | "approvals" | "compliance").
	 * Outputs: Webhook URL string or null if unconfigured.
	 */
	private resolveWebhookUrl(space: GoogleChatSpace): string | null {
		const map: Record<GoogleChatSpace, string | undefined> = {
			ops:
				process.env.GOOGLE_CHAT_WEBHOOK_OPS ||
				process.env.GOOGLE_CHAT_WEBHOOK_ALERTS,
			kyc:
				process.env.GOOGLE_CHAT_WEBHOOK_KYC ||
				process.env.GOOGLE_CHAT_WEBHOOK_ALERTS,
			approvals:
				process.env.GOOGLE_CHAT_WEBHOOK_APPROVALS ||
				process.env.GOOGLE_CHAT_WEBHOOK_ALERTS,
			compliance:
				process.env.GOOGLE_CHAT_WEBHOOK_COMPLIANCE ||
				process.env.GOOGLE_CHAT_WEBHOOK_ALERTS,
		};
		return map[space]?.trim() || null;
	}

	/**
	 * Purpose: Checks if at least one Google Chat webhook is configured.
	 */
	public isConfigured(space?: GoogleChatSpace): boolean {
		if (space) return Boolean(this.resolveWebhookUrl(space));
		return Boolean(
			this.resolveWebhookUrl("ops") ||
				this.resolveWebhookUrl("kyc") ||
				this.resolveWebhookUrl("approvals") ||
				this.resolveWebhookUrl("compliance"),
		);
	}

	/**
	 * Purpose: Sends a structured Google Chat Card v2 alert to a Workspace Space.
	 * Inputs: GoogleChatAlertInput.
	 * Outputs: Promise<{ sent: boolean; space: GoogleChatSpace; simulated?: boolean }>.
	 * Edge cases: Gracefully degrades to structured log when webhook URL is not configured.
	 */
	public async sendAlert(
		input: GoogleChatAlertInput,
	): Promise<{ sent: boolean; space: GoogleChatSpace; simulated?: boolean }> {
		const startMs = Date.now();
		const webhookUrl = this.resolveWebhookUrl(input.space);

		if (!webhookUrl) {
			console.log(
				JSON.stringify({
					event: "GOOGLE_CHAT_ALERT_SIMULATED",
					user_id: input.userId || "system",
					latency_ms: Date.now() - startMs,
					status: "SIMULATED",
					space: input.space,
					title: input.title,
				}),
			);
			return { sent: false, space: input.space, simulated: true };
		}

		const severityIcon =
			input.severity === "critical"
				? "🚨"
				: input.severity === "warning"
					? "⚠️"
					: "ℹ️";

		const widgets: unknown[] = [
			{
				textParagraph: {
					text: input.message,
				},
			},
		];

		if (input.fields && input.fields.length > 0) {
			for (const f of input.fields) {
				widgets.push({
					decoratedText: {
						topLabel: f.label,
						text: f.value,
					},
				});
			}
		}

		if (input.actionUrl) {
			widgets.push({
				buttonList: {
					buttons: [
						{
							text: input.actionLabel || "Open in FintekPro",
							onClick: {
								openLink: { url: input.actionUrl },
							},
						},
					],
				},
			});
		}

		const payload = {
			cardsV2: [
				{
					cardId: `fintekpro-${input.space}-${Date.now()}`,
					card: {
						header: {
							title: `${severityIcon} ${input.title}`,
							subtitle:
								input.subtitle ||
								`FintekPro • ${input.space.toUpperCase()} Space`,
						},
						sections: [{ widgets }],
					},
				},
			],
		};

		for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
			try {
				const resp = await fetch(webhookUrl, {
					method: "POST",
					headers: { "Content-Type": "application/json; charset=UTF-8" },
					body: JSON.stringify(payload),
				});

				if (resp.ok) {
					console.log(
						JSON.stringify({
							event: "GOOGLE_CHAT_ALERT_SENT",
							user_id: input.userId || "system",
							latency_ms: Date.now() - startMs,
							status: "SUCCESS",
							space: input.space,
						}),
					);
					return { sent: true, space: input.space };
				}

				if ((resp.status === 429 || resp.status >= 500) && attempt < MAX_RETRIES) {
					await new Promise((r) => setTimeout(r, 500 * 2 ** (attempt - 1)));
					continue;
				}
				break;
			} catch {
				if (attempt < MAX_RETRIES) {
					await new Promise((r) => setTimeout(r, 500 * 2 ** (attempt - 1)));
					continue;
				}
			}
		}

		console.warn(
			JSON.stringify({
				event: "GOOGLE_CHAT_ALERT_FAILED",
				user_id: input.userId || "system",
				latency_ms: Date.now() - startMs,
				status: "ERROR",
				space: input.space,
			}),
		);
		return { sent: false, space: input.space };
	}

	/**
	 * Purpose: Sends a FASP-AI v1.0 human-in-the-loop approval card to the Approvals Space.
	 * Inputs: AdvisoryApprovalCardInput.
	 * Outputs: Promise<{ sent: boolean; space: GoogleChatSpace; simulated?: boolean }>.
	 * Edge cases: Always includes mandatory SEBI/FASP-AI human-review disclaimer.
	 */
	public async sendAdvisoryApprovalCard(
		input: AdvisoryApprovalCardInput,
	): Promise<{ sent: boolean; space: GoogleChatSpace; simulated?: boolean }> {
		return this.sendAlert({
			space: "approvals",
			severity: input.confidenceScore < 0.7 ? "warning" : "info",
			title: `Approval Required: ${input.title}`,
			subtitle: `FASP-AI Decision Support • ${input.entityType}`,
			message: `${input.summary}\n\n<i>Disclaimer: AI output is for decision support only and requires human RIA/Admin approval before any client action.</i>`,
			fields: [
				{ label: "Entity ID", value: input.entityId },
				{
					label: "AI Confidence",
					value: `${Math.round(input.confidenceScore * 100)}% (${input.modelVersion})`,
				},
				{ label: "Requested By", value: input.requestedBy || "Admin Copilot" },
			],
			actionUrl: input.reviewUrl,
			actionLabel: "Review & Approve in FintekPro",
			userId: input.requestedBy,
		});
	}
}

export const googleChatService = new GoogleChatService();
