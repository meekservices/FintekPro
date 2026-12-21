// @ts-nocheck
/**
 * mailAgent.ts — Google Workspace Gmail Intelligence Agent (Phase 2 — LIVE)
 * Fetches unread emails via Google Workspace Gmail API (DWD), classifies with Gemini,
 * and creates DRAFT replies in Gmail (and DB).
 * GUARDRAIL: Never sends emails. All drafts require Admin approval.
 *
 * Purpose : Read -> Classify -> Extract -> Draft (DRAFT status only)
 * Inputs  : mailboxEmail (or legacy connectionId), accountId, adminUserId
 * Outputs : AiEmailClassification[] stored to DB + real Gmail draft + audit logged
 * Edge    : Gmail API failure -> partial result with warning; DB failure -> throws
 */

import { db } from "../../db";
import { eq } from "drizzle-orm";
import { aiEmailClassifications } from "@shared/schema/admin-copilot";
import {
	googleWorkspaceAuth,
	WORKSPACE_SCOPES,
} from "../google-workspace-auth";
import { callGemini } from "../../gemini-service";
import { auditLog, logCopilotEvent } from "../../logger";
import { randomUUID } from "crypto";

// ── Email Categories ───────────────────────────────────────────────────────
type EmailCategory =
	| "investor_enquiry"
	| "kyc_issue"
	| "complaint"
	| "partner_enquiry"
	| "loan_enquiry"
	| "mf_enquiry"
	| "pms_aif_enquiry"
	| "reit_invit"
	| "compliance"
	| "support"
	| "other";

type Urgency = "critical" | "high" | "medium" | "low";

interface WorkspaceMailMessage {
	messageId: string;
	threadId?: string;
	subject: string;
	fromAddress: string;
	fromName?: string;
	receivedTime: number;
	folderId: string;
	summary?: string;
	content?: string;
}

interface EmailClassificationResult {
	category: EmailCategory;
	urgency: Urgency;
	intent: string;
	clientName: string | null;
	productInterest: string | null;
	actionRequired: string;
	draftReply: string;
	confidence: number;
}

function parseFromHeader(rawFrom: string): { name?: string; address: string } {
	const match = rawFrom.match(/^(?:"?([^"]*)"?\s)?<?([^<>@\s]+@[^<>@\s]+)>?$/);
	if (match) {
		return {
			name: match[1]?.trim() || undefined,
			address: match[2].trim().toLowerCase(),
		};
	}
	return { address: rawFrom.trim().toLowerCase() };
}

function decodeBase64Url(data?: string): string {
	if (!data) return "";
	const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
	return Buffer.from(normalized, "base64").toString("utf8");
}

function extractBodyFromPayload(payload: any): string {
	if (!payload) return "";
	if (payload.body?.data) {
		return decodeBase64Url(payload.body.data);
	}
	if (Array.isArray(payload.parts)) {
		const plain = payload.parts.find((p: any) => p.mimeType === "text/plain");
		if (plain?.body?.data) return decodeBase64Url(plain.body.data);
		const html = payload.parts.find((p: any) => p.mimeType === "text/html");
		if (html?.body?.data) {
			return decodeBase64Url(html.body.data).replace(/<[^>]+>/g, " ");
		}
	}
	return "";
}

// ── Fetch unread emails from Google Workspace Gmail API ──────────────────────
async function fetchGmailUnreadMessages(
	accessToken: string,
	limit = 50,
): Promise<WorkspaceMailMessage[]> {
	const listUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent("is:unread in:inbox")}&maxResults=${Math.min(limit, 100)}`;
	const listResp = await fetch(listUrl, {
		headers: { Authorization: `Bearer ${accessToken}` },
	});
	if (!listResp.ok) {
		throw new Error(`Gmail API list failed with HTTP ${listResp.status}`);
	}
	const listData = (await listResp.json()) as {
		messages?: Array<{ id: string; threadId?: string }>;
	};
	const stubs = listData.messages || [];
	const messages: WorkspaceMailMessage[] = [];

	for (const stub of stubs) {
		try {
			const msgResp = await fetch(
				`https://gmail.googleapis.com/gmail/v1/users/me/messages/${stub.id}?format=full`,
				{ headers: { Authorization: `Bearer ${accessToken}` } },
			);
			if (!msgResp.ok) continue;
			const msgData = (await msgResp.json()) as any;
			const headers: Array<{ name: string; value: string }> =
				msgData.payload?.headers || [];
			const getHeader = (name: string) =>
				headers.find((h) => h.name.toLowerCase() === name.toLowerCase())
					?.value || "";

			const fromParsed = parseFromHeader(getHeader("From"));
			messages.push({
				messageId: msgData.id,
				threadId: msgData.threadId,
				subject: getHeader("Subject") || "(No Subject)",
				fromAddress: fromParsed.address,
				fromName: fromParsed.name,
				receivedTime: Number(msgData.internalDate) || Date.now(),
				folderId: "INBOX",
				summary: msgData.snippet || "",
				content: extractBodyFromPayload(msgData.payload),
			});
		} catch {
			// Skip unreadable message without failing entire batch
		}
	}

	return messages;
}

/**
 * GUARDRAIL: Creates a DRAFT in Gmail only — never sends!
 */
async function createGmailDraftReply(
	accessToken: string,
	original: WorkspaceMailMessage,
	draftBody: string,
): Promise<string | null> {
	try {
		const rawMime = [
			`To: ${original.fromAddress}`,
			`Subject: Re: ${original.subject}`,
			"MIME-Version: 1.0",
			'Content-Type: text/plain; charset="UTF-8"',
			"",
			draftBody,
		].join("\r\n");

		const encoded = Buffer.from(rawMime, "utf8")
			.toString("base64")
			.replace(/\+/g, "-")
			.replace(/\//g, "_")
			.replace(/=+$/, "");

		const resp = await fetch(
			"https://gmail.googleapis.com/gmail/v1/users/me/drafts",
			{
				method: "POST",
				headers: {
					Authorization: `Bearer ${accessToken}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					message: {
						raw: encoded,
						...(original.threadId ? { threadId: original.threadId } : {}),
					},
				}),
			},
		);
		if (!resp.ok) return null;
		const data = (await resp.json()) as { id?: string };
		return data.id || null;
	} catch {
		return null;
	}
}

// ── AI classification prompt ──────────────────────────────────────────────────
const CLASSIFY_SYSTEM = `
You are an expert email classifier for FintekPro, a SEBI-regulated investment advisory platform.

Classify each email and return a strict JSON object with these exact fields:
{
  "category": one of [investor_enquiry|kyc_issue|complaint|partner_enquiry|loan_enquiry|mf_enquiry|pms_aif_enquiry|reit_invit|compliance|support|other],
  "urgency": one of [critical|high|medium|low],
  "intent": "One sentence — what does the sender want?",
  "clientName": "Extracted client name or null",
  "productInterest": "Extracted product interest or null",
  "actionRequired": "What the admin must do next — be specific",
  "draftReply": "Professional, compliant draft reply (150–300 words). MUST end with: 'This is an AI-generated draft. Please review before sending.' NEVER promise returns or give specific investment advice.",
  "confidence": 0.0–1.0
}

SEBI compliance: Never promise returns. Never give personalized advice without risk profiling. Flag complaints immediately as high or critical urgency.
`.trim();

// ── Main function: sync + classify ────────────────────────────────────────────
export async function syncAndClassifyEmails(
	connectionId: string,
	accountId: string,
	adminUserId: string,
	limit = 50,
): Promise<{
	classified: number;
	errors: number;
	results: Array<{ id: string }>;
}> {
	const startMs = Date.now();
	let classified = 0;
	let errors = 0;
	const results: Array<{ id: string }> = [];

	const mailboxEmail = accountId?.includes("@")
		? accountId
		: googleWorkspaceAuth.getDefaultSubjectEmail();

	const accessToken = await googleWorkspaceAuth.getDelegatedAccessToken(
		[WORKSPACE_SCOPES.GMAIL_MODIFY, WORKSPACE_SCOPES.GMAIL_COMPOSE],
		mailboxEmail,
	);

	let messages: WorkspaceMailMessage[] = [];
	try {
		messages = await fetchGmailUnreadMessages(accessToken, limit);
	} catch (err: any) {
		await auditLog({
			userId: adminUserId,
			agentType: "mail",
			agentAction: "fetch_emails",
			status: "failure",
			errorMessage: err.message,
			retryable: true,
			externalApiCalled: true,
			externalService: "google_workspace_gmail",
		});
		throw err;
	}

	for (const msg of messages) {
		try {
			const content = msg.content || msg.summary || "";

			const userPrompt = `
Subject: ${msg.subject}
From: ${msg.fromName ?? ""} <${msg.fromAddress}>
Body preview: ${content.slice(0, 1500)}
`.trim();

			const { data, meta } = await callGemini<EmailClassificationResult>(
				CLASSIFY_SYSTEM,
				userPrompt,
			);

			// Create a real DRAFT reply in Google Workspace Gmail (NEVER sent automatically)
			if (data?.draftReply) {
				await createGmailDraftReply(accessToken, msg, data.draftReply);
			}

			const auditId = randomUUID();

			const [record] = await db
				.insert(aiEmailClassifications)
				.values({
					zohoMailId: msg.messageId,
					zohoFolderId: msg.folderId,
					connectionId,
					senderEmail: msg.fromAddress,
					senderName: msg.fromName,
					subject: msg.subject,
					receivedAt: msg.receivedTime
						? new Date(msg.receivedTime)
						: new Date(),
					category: data.category ?? "other",
					urgency: data.urgency ?? "medium",
					intent: data.intent,
					clientName: data.clientName,
					productInterest: data.productInterest,
					actionRequired: data.actionRequired,
					draftReply: data.draftReply,
					draftReplyStatus: "draft",
					confidenceScore: meta.confidence_score,
					modelVersion: meta.model_version,
					auditId,
					approvalStatus: "draft",
					source: "ai",
				})
				.returning({ id: aiEmailClassifications.id });

			// High-risk: create compliance alert for complaints
			if (
				data.category === "complaint" &&
				(data.urgency === "critical" || data.urgency === "high")
			) {
				await auditLog({
					userId: adminUserId,
					agentType: "mail",
					agentAction: "complaint_flagged",
					entityId: record.id,
					entityType: "ai_email_classifications",
					outputSummary: `Complaint flagged: ${data.intent}`,
					confidenceScore: meta.confidence_score,
					approvalStatus: "draft",
					externalApiCalled: true,
					externalService: "google_workspace_gmail",
					externalCallStatus: "success",
				});
			}

			await auditLog({
				userId: adminUserId,
				agentType: "mail",
				agentAction: "email_classified",
				entityId: record.id,
				entityType: "ai_email_classifications",
				inputContext: { subject: msg.subject, from: msg.fromAddress },
				outputSummary: `${data.category} | ${data.urgency} | ${data.intent}`,
				confidenceScore: meta.confidence_score,
				approvalStatus: "draft",
				approvingAdmin: undefined,
				externalApiCalled: true,
				externalService: "google_workspace_gmail",
				externalCallStatus: "success",
				latencyMs: Date.now() - startMs,
			});

			results.push({ id: record.id });
			classified++;
		} catch (err: any) {
			errors++;
			console.error(
				"[MailAgent] Failed to classify email",
				msg.messageId,
				err.message,
			);
		}
	}

	logCopilotEvent(
		"MAIL_AGENT_SYNC",
		adminUserId,
		Date.now() - startMs,
		"success",
		{
			classified,
			errors,
			total: messages.length,
		},
	);

	return { classified, errors, results };
}

/**
 * Draft a reply for a specific email classification record.
 * Returns updated draft — Admin must approve before sending.
 */
export async function redraftReply(
	classificationId: string,
	adminUserId: string,
	extraContext?: string,
): Promise<string> {
	const [record] = await db
		.select()
		.from(aiEmailClassifications)
		.where(eq(aiEmailClassifications.id, classificationId))
		.limit(1);

	if (!record) throw new Error("Classification record not found");

	const userPrompt = `
Original email:
Subject: ${record.subject}
From: ${record.senderEmail}
Category: ${record.category}
Intent: ${record.intent}
Action required: ${record.actionRequired}
${extraContext ? `\nAdmin context: ${extraContext}` : ""}

Please generate a professional, SEBI-compliant draft reply.
`.trim();

	const { data } = await callGemini<{ draftReply: string }>(
		CLASSIFY_SYSTEM,
		userPrompt,
	);

	await db
		.update(aiEmailClassifications)
		.set({
			draftReply: data.draftReply,
			draftReplyStatus: "draft",
			updatedAt: new Date(),
		})
		.where(eq(aiEmailClassifications.id, classificationId));

	await auditLog({
		userId: adminUserId,
		agentType: "mail",
		agentAction: "draft_reply_regenerated",
		entityId: classificationId,
		entityType: "ai_email_classifications",
		approvalStatus: "draft",
	});

	return data.draftReply ?? "";
}

function maskEmail(email: string): string {
	const [local, domain] = email.split("@");
	if (!domain) return "***";
	const visible = local.slice(0, 2);
	return `${visible}***@${domain}`;
}

/**
 * Purpose: Dispatches an Admin-approved email reply via Google Workspace Gmail API (DWD).
 * Inputs: classificationId, adminUserId, optional editedBody and mailboxEmail override.
 * Outputs: { gmailMessageId, sentAt, recipientMasked, engine_version, calculation_timestamp }
 * Edge cases:
 *  - Guardrail: Rejects if record is not approved or already sent (idempotent).
 *  - Retries transient 5xx/429 Gmail API errors up to 3 times with exponential backoff.
 */
export async function sendApprovedEmailReply(
	classificationId: string,
	adminUserId: string,
	options?: { editedBody?: string; mailboxEmail?: string },
): Promise<{
	gmailMessageId: string;
	sentAt: string;
	recipientMasked: string;
	engine_version: string;
	calculation_timestamp: string;
}> {
	const startMs = Date.now();
	const [record] = await db
		.select()
		.from(aiEmailClassifications)
		.where(eq(aiEmailClassifications.id, classificationId))
		.limit(1);

	if (!record) {
		throw new Error("Email classification record not found");
	}
	if (record.draftReplyStatus === "sent" && record.sentAt) {
		throw new Error("Reply has already been sent for this email");
	}
	if (record.approvalStatus !== "approved") {
		throw new Error(
			"FASP-AI Guardrail: Email reply must be approved by an Admin before sending",
		);
	}

	const bodyToSend = (options?.editedBody ?? record.draftReply ?? "")
		.replace(/This is an AI-generated draft\. Please review before sending\./gi, "")
		.trim();

	if (!bodyToSend) {
		throw new Error("Draft reply body is empty");
	}

	const mailboxEmail = options?.mailboxEmail?.includes("@")
		? options.mailboxEmail
		: googleWorkspaceAuth.getDefaultSubjectEmail();

	const accessToken = await googleWorkspaceAuth.getDelegatedAccessToken(
		[WORKSPACE_SCOPES.GMAIL_SEND, WORKSPACE_SCOPES.GMAIL_MODIFY],
		mailboxEmail,
	);

	const subjectLine = record.subject?.toLowerCase().startsWith("re:")
		? record.subject
		: `Re: ${record.subject || "Your enquiry with FintekPro"}`;

	const rawMime = [
		`To: ${record.senderEmail}`,
		`From: ${mailboxEmail}`,
		`Subject: ${subjectLine}`,
		"MIME-Version: 1.0",
		'Content-Type: text/plain; charset="UTF-8"',
		"",
		bodyToSend,
	].join("\r\n");

	const encoded = Buffer.from(rawMime, "utf8")
		.toString("base64")
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");

	let gmailMessageId = "";
	let lastErr: Error | null = null;
	for (let attempt = 1; attempt <= 3; attempt++) {
		try {
			const resp = await fetch(
				"https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
				{
					method: "POST",
					headers: {
						Authorization: `Bearer ${accessToken}`,
						"Content-Type": "application/json",
					},
					body: JSON.stringify({ raw: encoded }),
				},
			);
			if (resp.ok) {
				const data = (await resp.json()) as { id?: string };
				gmailMessageId = data.id || `gmail_${randomUUID()}`;
				lastErr = null;
				break;
			}
			const errText = await resp.text().catch(() => "");
			lastErr = new Error(
				`Gmail API send failed (HTTP ${resp.status}): ${errText.slice(0, 200)}`,
			);
			if (resp.status < 500 && resp.status !== 429) break;
		} catch (err: any) {
			lastErr = err instanceof Error ? err : new Error(String(err));
		}
		if (attempt < 3) {
			await new Promise((r) => setTimeout(r, 300 * 2 ** (attempt - 1)));
		}
	}

	if (lastErr) {
		await auditLog({
			userId: adminUserId,
			userRole: "admin",
			agentType: "mail",
			agentAction: "send_approved_reply",
			entityId: classificationId,
			entityType: "ai_email_classifications",
			status: "failure",
			errorMessage: lastErr.message,
			retryable: true,
			externalApiCalled: true,
			externalService: "google_workspace_gmail",
			latencyMs: Date.now() - startMs,
		});
		throw lastErr;
	}

	const sentAt = new Date();
	await db
		.update(aiEmailClassifications)
		.set({
			draftReply: bodyToSend,
			draftReplyStatus: "sent",
			sentAt,
			updatedAt: sentAt,
		})
		.where(eq(aiEmailClassifications.id, classificationId));

	const recipientMasked = maskEmail(record.senderEmail);

	await auditLog({
		userId: adminUserId,
		userRole: "admin",
		agentType: "mail",
		agentAction: "send_approved_reply",
		entityId: classificationId,
		entityType: "ai_email_classifications",
		outputSummary: `Approved reply sent via Gmail DWD to ${recipientMasked} (msgId=${gmailMessageId})`,
		approvalStatus: "approved",
		approvingAdmin: adminUserId,
		externalApiCalled: true,
		externalService: "google_workspace_gmail",
		externalCallStatus: "success",
		latencyMs: Date.now() - startMs,
		status: "success",
	});

	logCopilotEvent(
		"MAIL_AGENT_SEND_APPROVED",
		adminUserId,
		Date.now() - startMs,
		"success",
		{
			classificationId,
			recipientMasked,
			gmailMessageId,
		},
	);

	return {
		gmailMessageId,
		sentAt: sentAt.toISOString(),
		recipientMasked,
		engine_version: "clara-ea-mail@1.0",
		calculation_timestamp: sentAt.toISOString(),
	};
}
