import { and, desc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import {
	campaignRecipients,
	consentAuditLog,
	leadActivities,
	marketingCampaigns,
	users,
} from "@shared/schema";
import {
	DEFAULT_MAX_WEEKLY_PER_CONTACT,
	MARKETING_GUARDRAILS_ENGINE_VERSION,
	type MarketingChannel,
	type SebiLintResult,
	computeEmailHash,
	computePhoneHash,
	evaluateRecipientEligibility,
	getNextIstAllowedWindow,
	isWithinIstQuietHours,
	lintMarketingCopy,
	maskPhoneForLog,
	normalizePhoneLast10,
} from "../core/marketing-guardrails";
import { db } from "../db";
import { logger } from "../logger";

export interface DispatchRecipientInput {
	id?: string | null;
	name?: string | null;
	firstName?: string | null;
	lastName?: string | null;
	email?: string | null;
	phone?: string | null;
	pan?: string | null;
}

export interface CampaignCustomFilters {
	idempotencyKey?: string;
	templateKey?: string;
	brandChannel?: string;
	dispatchHashes?: string[];
	contactHashes?: string[];
	skippedUnreachable?: number;
	skippedOptOuts?: number;
	skippedDuplicates24h?: number;
	skippedFrequencyCap?: number;
	quietHoursDeferred?: boolean;
	progressProcessed?: number;
	progressTotal?: number;
	metaSent?: number;
	irisSent?: number;
	twilioSent?: number;
	pendingBatch?: PreparedBatchItem[];
}

export interface PreparedBatchItem {
	id?: string | null;
	phone?: string | null;
	email?: string | null;
	recipientName: string;
	message: string;
	subject?: string;
	htmlContent?: string;
	mediaUrl?: string;
	templateType?: string;
	metaTemplateName?: string;
	metaTemplateParams?: string[];
	pan?: string;
	agentName?: string;
}

export interface CampaignPreviewRequest {
	channel: MarketingChannel;
	templateKey: string;
	recipients: DispatchRecipientInput[];
	maxWeeklyPerContact?: number;
	forceResend?: boolean;
	message?: string;
	subject?: string;
	isPromotional?: boolean;
}

/**
 * Typed domain error thrown when outbound marketing copy fails blocking SEBI compliance checks.
 */
export class SebiComplianceError extends Error {
	public readonly error_code = "SEBI_COMPLIANCE_VIOLATION";
	public readonly retryable = false;
	public readonly sebiLint: SebiLintResult;

	constructor(sebiLint: SebiLintResult) {
		const summary = sebiLint.violations
			.filter((v) => v.severity === "block")
			.map((v) => `"${v.matchedText}"`)
			.join(", ");
		super(
			`Campaign blocked by SEBI compliance linter (${sebiLint.blockingCount} violation(s)): ${summary || "prohibited phrasing detected"}`,
		);
		this.name = "SebiComplianceError";
		this.sebiLint = sebiLint;
	}
}

export interface CampaignDispatchRequest {
	userId: string;
	name: string;
	channel: MarketingChannel;
	templateKey: string;
	templateName?: string;
	message?: string;
	subject?: string;
	htmlContent?: string;
	mediaUrl?: string;
	recipients: DispatchRecipientInput[];
	preparedItemsBuilder: (
		eligible: DispatchRecipientInput[],
	) => Promise<PreparedBatchItem[]> | PreparedBatchItem[];
	idempotencyKey?: string;
	scheduleType?: "now" | "later";
	scheduledAt?: string | Date | null;
	bypassQuietHours?: boolean;
	forceResend?: boolean;
	brandChannel?: string;
	maxWeeklyPerContact?: number;
}

export interface CampaignDispatchResponse {
	success: boolean;
	campaignId: string;
	name: string;
	type: MarketingChannel;
	status: "sending" | "scheduled" | "sent" | "failed" | "skipped";
	deduplicated?: boolean;
	quietHoursDeferred: boolean;
	scheduledAt?: string;
	totalRecipients: number;
	queuedCount: number;
	skippedUnreachable: number;
	skippedOptOuts: number;
	skippedDuplicates: number;
	skippedFrequencyCap: number;
	meta: {
		timestamp: string;
		version: string;
	};
}

export interface MetaStatusWebhookEvent {
	messageId: string;
	status: string;
	recipient?: string;
	errors?: Array<{ code?: number; title?: string; message?: string }>;
}

const STATUS_RANK: Record<string, number> = {
	pending: 0,
	failed: 1,
	bounced: 1,
	sent: 2,
	delivered: 3,
	opened: 4,
	read: 4,
	clicked: 5,
};

/**
 * Purpose: Safely parse JSONB customFilters from a marketing_campaigns row.
 * Inputs: raw - unknown DB jsonb column value.
 * Outputs: Typed CampaignCustomFilters object (never null).
 * Edge cases: Returns empty object for null/non-object values.
 */
function parseCustomFilters(raw: unknown): CampaignCustomFilters {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return {};
	}
	return raw as CampaignCustomFilters;
}

/**
 * Unified async campaign dispatch, quiet-hours scheduler, opt-out ledger,
 * and Meta webhook status tracking service.
 */
class CampaignDispatchService {
	private schedulerTimer: NodeJS.Timeout | null = null;
	private processingDue = false;

	/**
	 * Purpose: Start the lightweight 5-minute background scheduler for deferred/scheduled campaigns.
	 * Inputs: None.
	 * Outputs: Void.
	 * Edge cases: Idempotent; disabled automatically under NODE_ENV === "test".
	 */
	startScheduler(): void {
		if (process.env.NODE_ENV === "test" || this.schedulerTimer) return;
		this.schedulerTimer = setInterval(
			() => {
				void this.processDueScheduledCampaigns();
			},
			5 * 60 * 1000,
		);
		this.schedulerTimer.unref?.();
	}

	/**
	 * Purpose: Record a permanent WhatsApp marketing opt-out across users and consent_audit_log.
	 * Inputs: rawPhone - sender phone from verified Meta webhook; reason - opt-out trigger string.
	 * Outputs: Promise<boolean> indicating whether the opt-out was recorded.
	 * Edge cases: Stores only SHA-256 phone hash in consent_audit_log (zero raw PII).
	 */
	async recordOptOut(
		rawPhone: string,
		reason = "stop_promotions",
	): Promise<boolean> {
		const t0 = Date.now();
		const phoneHash = computePhoneHash(rawPhone);
		if (!phoneHash) return false;

		try {
			const { whatsAppMarketingService } = await import(
				"./whatsapp-marketing-service"
			);
			await whatsAppMarketingService.recordOptOutByPhone(rawPhone);

			// Check if already revoked to keep opt-out log clean & idempotent
			const existing = await db
				.select({ id: consentAuditLog.id })
				.from(consentAuditLog)
				.where(
					and(
						eq(consentAuditLog.consentType, "whatsapp_marketing"),
						eq(consentAuditLog.action, "revoked"),
						eq(consentAuditLog.consentText, phoneHash),
					),
				)
				.limit(1);

			if (existing.length === 0) {
				await db.insert(consentAuditLog).values({
					consentType: "whatsapp_marketing",
					action: "revoked",
					version: "1.0",
					sourceScreen: "meta_webhook",
					sourceComponent: "stop_promotions_button",
					consentText: phoneHash,
					additionalData: {
						phoneHash,
						reason,
						recordedAt: new Date().toISOString(),
					},
				});

				// Best-effort increment of unsubscribedCount on latest matching campaign
				const recentCampaigns = await db
					.select({
						id: marketingCampaigns.id,
						unsubscribedCount: marketingCampaigns.unsubscribedCount,
						customFilters: marketingCampaigns.customFilters,
					})
					.from(marketingCampaigns)
					.where(eq(marketingCampaigns.campaignType, "whatsapp"))
					.orderBy(desc(marketingCampaigns.createdAt))
					.limit(20);

				const matched = recentCampaigns.find((c) =>
					parseCustomFilters(c.customFilters).contactHashes?.includes(
						phoneHash,
					),
				);
				if (matched) {
					await db
						.update(marketingCampaigns)
						.set({
							unsubscribedCount: (matched.unsubscribedCount ?? 0) + 1,
							updatedAt: new Date(),
						})
						.where(eq(marketingCampaigns.id, matched.id));
				}
			}

			logger.info("[CampaignDispatch] Opt-out persisted", {
				event: "CAMPAIGN_OPTOUT_RECORDED",
				mobile: maskPhoneForLog(rawPhone),
				reason,
				latency_ms: Date.now() - t0,
				status: "success",
			});
			return true;
		} catch (err: unknown) {
			logger.error("[CampaignDispatch] Failed to persist opt-out", {
				event: "CAMPAIGN_OPTOUT_ERROR",
				mobile: maskPhoneForLog(rawPhone),
				error: err instanceof Error ? err.message : String(err),
				latency_ms: Date.now() - t0,
				status: "error",
			});
			return false;
		}
	}

	/**
	 * Purpose: Load all explicitly revoked marketing contact hashes from consent_audit_log.
	 * Inputs: channel - optional channel filter (currently whatsapp/sms share phone opt-out).
	 * Outputs: Set<string> of SHA-256 contact hashes.
	 * Edge cases: Returns empty set on query error rather than crashing campaign preview/send.
	 */
	async loadOptedOutHashes(
		channel: MarketingChannel = "whatsapp",
	): Promise<Set<string>> {
		const result = new Set<string>();
		try {
			const consentType =
				channel === "email" ? "email_marketing" : "whatsapp_marketing";
			const rows = await db
				.select({ consentText: consentAuditLog.consentText })
				.from(consentAuditLog)
				.where(
					and(
						eq(consentAuditLog.consentType, consentType),
						eq(consentAuditLog.action, "revoked"),
					),
				)
				.limit(5000);

			for (const row of rows) {
				if (row.consentText) result.add(row.consentText);
			}
		} catch (err: unknown) {
			logger.warn("[CampaignDispatch] Failed to load opt-out hashes", {
				event: "CAMPAIGN_OPTOUT_LOAD_WARN",
				error: err instanceof Error ? err.message : String(err),
				status: "fallback",
			});
		}
		return result;
	}

	/**
	 * Purpose: Load recent 24h dispatch hashes and 7d per-contact send counts for guardrail checks.
	 * Inputs: channel - marketing channel; lookbackDays - rolling frequency window (default 7).
	 * Outputs: { recent24hDispatchHashes, recent7dContactSendCounts }.
	 * Edge cases: Gracefully returns empty collections if DB query fails.
	 */
	async loadRecentGuardrailState(
		channel: MarketingChannel,
		lookbackDays = 7,
	): Promise<{
		recent24hDispatchHashes: Set<string>;
		recent7dContactSendCounts: Map<string, number>;
	}> {
		const recent24hDispatchHashes = new Set<string>();
		const recent7dContactSendCounts = new Map<string, number>();

		try {
			const now = Date.now();
			const sevenDaysAgo = new Date(now - lookbackDays * 24 * 60 * 60 * 1000);
			const twentyFourHoursAgo = now - 24 * 60 * 60 * 1000;

			const rows = await db
				.select({
					id: marketingCampaigns.id,
					customFilters: marketingCampaigns.customFilters,
					createdAt: marketingCampaigns.createdAt,
				})
				.from(marketingCampaigns)
				.where(
					and(
						eq(marketingCampaigns.campaignType, channel),
						inArray(marketingCampaigns.status, ["sending", "sent", "scheduled"]),
						gte(marketingCampaigns.createdAt, sevenDaysAgo),
					),
				)
				.orderBy(desc(marketingCampaigns.createdAt))
				.limit(200);

			for (const row of rows) {
				const filters = parseCustomFilters(row.customFilters);
				const createdMs = row.createdAt ? row.createdAt.getTime() : 0;

				if (
					createdMs >= twentyFourHoursAgo &&
					Array.isArray(filters.dispatchHashes)
				) {
					for (const dh of filters.dispatchHashes) {
						if (dh) recent24hDispatchHashes.add(dh);
					}
				}

				if (Array.isArray(filters.contactHashes)) {
					for (const ch of filters.contactHashes) {
						if (!ch) continue;
						recent7dContactSendCounts.set(
							ch,
							(recent7dContactSendCounts.get(ch) ?? 0) + 1,
						);
					}
				}
			}
		} catch (err: unknown) {
			logger.warn("[CampaignDispatch] Failed to load recent guardrail state", {
				event: "CAMPAIGN_GUARDRAIL_LOAD_WARN",
				channel,
				error: err instanceof Error ? err.message : String(err),
				status: "fallback",
			});
		}

		return { recent24hDispatchHashes, recent7dContactSendCounts };
	}

	/**
	 * Purpose: Run a zero-side-effect dry-run eligibility & quiet-hours preview for a campaign.
	 * Inputs: req - channel, templateKey, recipients, optional weekly cap / forceResend.
	 * Outputs: Exact reachable/skipped counts + IST quiet-hours status + engine_version + timestamp.
	 * Edge cases: Never dispatches messages or writes to the database.
	 */
	async previewCampaign(req: CampaignPreviewRequest) {
		const [optedOutHashes, guardrailState] = await Promise.all([
			this.loadOptedOutHashes(req.channel),
			this.loadRecentGuardrailState(req.channel),
		]);

		const evaluation = evaluateRecipientEligibility({
			channel: req.channel,
			templateKey: req.templateKey,
			recipients: req.recipients,
			optedOutHashes,
			recent24hDispatchHashes: guardrailState.recent24hDispatchHashes,
			recent7dContactSendCounts: guardrailState.recent7dContactSendCounts,
			maxWeeklyPerContact:
				req.maxWeeklyPerContact ?? DEFAULT_MAX_WEEKLY_PER_CONTACT,
			forceResend: req.forceResend ?? false,
		});

		const quietHoursActive =
			(req.channel === "whatsapp" || req.channel === "sms") &&
			isWithinIstQuietHours();
		const nextAllowedWindowIst = quietHoursActive
			? getNextIstAllowedWindow().toISOString()
			: null;

		const sebiLint = lintMarketingCopy({
			subject: req.subject,
			body: req.message || "",
			channel: req.channel,
			isPromotional: req.isPromotional,
		});

		return {
			totalRecipients: req.recipients.length,
			eligibleCount: evaluation.eligible.length,
			skippedUnreachable: evaluation.skippedUnreachable,
			skippedOptOuts: evaluation.skippedOptOuts,
			skippedDuplicates24h: evaluation.skippedDuplicates24h,
			skippedFrequencyCap: evaluation.skippedFrequencyCap,
			quietHoursActive,
			nextAllowedWindowIst,
			sebiLint,
			engine_version: evaluation.engine_version,
			calculation_timestamp: evaluation.calculation_timestamp,
		};
	}

	/**
	 * Purpose: Validate, deduplicate, defer for quiet hours if needed, persist, and asynchronously dispatch a campaign.
	 * Inputs: req - CampaignDispatchRequest including idempotencyKey, recipients, and payload builder.
	 * Outputs: Immediate response (<200ms) with campaignId, status ("sending"|"scheduled"|"skipped"), and skip counts.
	 * Edge cases: Duplicate idempotencyKey (10m) or identical send (60s) returns existing campaign without re-sending.
	 */
	async enqueueAndDispatchCampaign(
		req: CampaignDispatchRequest,
	): Promise<CampaignDispatchResponse> {
		const t0 = Date.now();
		const now = new Date();
		const nowIso = now.toISOString();

		// 1. Idempotency replay protection (explicit key within 10m OR identical payload within 60s)
		const existing = await this.findIdempotentCampaign(req);
		if (existing) {
			const ef = parseCustomFilters(existing.customFilters);
			logger.info("[CampaignDispatch] Idempotent replay prevented double send", {
				event: "CAMPAIGN_IDEMPOTENT_REPLAY",
				user_id: req.userId,
				campaignId: existing.id,
				channel: req.channel,
				latency_ms: Date.now() - t0,
				status: "success",
			});
			return {
				success: true,
				campaignId: existing.id,
				name: existing.name,
				type: req.channel,
				status:
					(existing.status as CampaignDispatchResponse["status"]) || "sending",
				deduplicated: true,
				quietHoursDeferred: !!ef.quietHoursDeferred,
				scheduledAt: existing.scheduledAt?.toISOString(),
				totalRecipients: req.recipients.length,
				queuedCount: existing.recipientCount ?? 0,
				skippedUnreachable: ef.skippedUnreachable ?? 0,
				skippedOptOuts: ef.skippedOptOuts ?? 0,
				skippedDuplicates: ef.skippedDuplicates24h ?? 0,
				skippedFrequencyCap: ef.skippedFrequencyCap ?? 0,
				meta: {
					timestamp: nowIso,
					version: MARKETING_GUARDRAILS_ENGINE_VERSION,
				},
			};
		}

		// 2. Load opt-out & rolling frequency guardrails
		const [optedOutHashes, guardrailState] = await Promise.all([
			this.loadOptedOutHashes(req.channel),
			this.loadRecentGuardrailState(req.channel),
		]);

		const evaluation = evaluateRecipientEligibility({
			channel: req.channel,
			templateKey: req.templateKey,
			recipients: req.recipients,
			optedOutHashes,
			recent24hDispatchHashes: guardrailState.recent24hDispatchHashes,
			recent7dContactSendCounts: guardrailState.recent7dContactSendCounts,
			maxWeeklyPerContact:
				req.maxWeeklyPerContact ?? DEFAULT_MAX_WEEKLY_PER_CONTACT,
			forceResend: req.forceResend ?? false,
		});

		const campaignId = `${req.channel}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

		if (evaluation.eligible.length === 0) {
			return {
				success: true,
				campaignId,
				name: req.name,
				type: req.channel,
				status: "skipped",
				quietHoursDeferred: false,
				totalRecipients: req.recipients.length,
				queuedCount: 0,
				skippedUnreachable: evaluation.skippedUnreachable,
				skippedOptOuts: evaluation.skippedOptOuts,
				skippedDuplicates: evaluation.skippedDuplicates24h,
				skippedFrequencyCap: evaluation.skippedFrequencyCap,
				meta: {
					timestamp: nowIso,
					version: MARKETING_GUARDRAILS_ENGINE_VERSION,
				},
			};
		}

		const preparedItems = await req.preparedItemsBuilder(evaluation.eligible);
		const isPromotionalPush =
			req.channel === "whatsapp" || req.channel === "sms";
		const requestedFutureDate =
			req.scheduleType === "later" && req.scheduledAt
				? new Date(req.scheduledAt)
				: null;
		const isFutureSchedule =
			!!requestedFutureDate &&
			!Number.isNaN(requestedFutureDate.getTime()) &&
			requestedFutureDate.getTime() > now.getTime() + 60_000;

		const quietHoursDeferred =
			isPromotionalPush &&
			!isFutureSchedule &&
			!req.bypassQuietHours &&
			isWithinIstQuietHours(now);

		const shouldSchedule = isFutureSchedule || quietHoursDeferred;
		const scheduledFor = isFutureSchedule
			? requestedFutureDate!
			: quietHoursDeferred
				? getNextIstAllowedWindow(now)
				: null;

		const sampleMessage =
			preparedItems[0]?.message || req.message || `${req.name}: ${req.templateKey}`;

		// Enforce deterministic SEBI pre-send phrasing linter before persisting or dispatching
		const sebiLint = lintMarketingCopy({
			subject: req.subject,
			body: req.channel === "email" ? req.htmlContent || sampleMessage : sampleMessage,
			channel: req.channel,
			isPromotional: true,
		});
		if (!sebiLint.passed) {
			logger.warn("[CampaignDispatch] Blocked campaign due to SEBI linter violations", {
				event: "CAMPAIGN_BLOCKED_SEBI_LINTER",
				user_id: req.userId,
				channel: req.channel,
				blockingCount: sebiLint.blockingCount,
				warningCount: sebiLint.warningCount,
				latency_ms: Date.now() - t0,
				status: "rejected",
			});
			throw new SebiComplianceError(sebiLint);
		}

		const customFilters: CampaignCustomFilters = {
			idempotencyKey: req.idempotencyKey,
			templateKey: req.templateKey,
			brandChannel: req.brandChannel || "fintekpro",
			dispatchHashes: evaluation.acceptedDispatchHashes,
			contactHashes: evaluation.acceptedContactHashes,
			skippedUnreachable: evaluation.skippedUnreachable,
			skippedOptOuts: evaluation.skippedOptOuts,
			skippedDuplicates24h: evaluation.skippedDuplicates24h,
			skippedFrequencyCap: evaluation.skippedFrequencyCap,
			quietHoursDeferred,
			progressProcessed: 0,
			progressTotal: preparedItems.length,
			metaSent: 0,
			irisSent: 0,
			twilioSent: 0,
			...(shouldSchedule ? { pendingBatch: preparedItems } : {}),
		};

		await db.insert(marketingCampaigns).values({
			id: campaignId,
			name: req.name,
			campaignType: req.channel,
			description: `${req.channel.toUpperCase()}: ${req.templateName || req.templateKey}`,
			emailSubject: req.subject || null,
			emailHtmlContent: req.htmlContent || null,
			whatsappTemplateName:
				req.channel === "whatsapp" ? req.templateName || req.templateKey : null,
			whatsappMessage:
				req.channel === "whatsapp" || req.channel === "sms"
					? sampleMessage
					: null,
			whatsappMediaUrl: req.mediaUrl || null,
			status: shouldSchedule ? "scheduled" : "sending",
			scheduledAt: scheduledFor,
			sendAt: shouldSchedule ? null : now,
			recipientCount: preparedItems.length,
			sentCount: 0,
			deliveredCount: 0,
			openedCount: 0,
			bouncedCount: 0,
			unsubscribedCount: 0,
			customFilters,
			createdBy: req.userId,
			createdAt: now,
			updatedAt: now,
		});

		logger.info("[CampaignDispatch] Campaign enqueued", {
			event: shouldSchedule ? "CAMPAIGN_SCHEDULED" : "CAMPAIGN_QUEUED",
			user_id: req.userId,
			campaignId,
			channel: req.channel,
			queuedCount: preparedItems.length,
			skippedDuplicates24h: evaluation.skippedDuplicates24h,
			skippedOptOuts: evaluation.skippedOptOuts,
			skippedFrequencyCap: evaluation.skippedFrequencyCap,
			quietHoursDeferred,
			scheduledAt: scheduledFor?.toISOString() ?? null,
			latency_ms: Date.now() - t0,
			status: "success",
		});

		if (!shouldSchedule) {
			setImmediate(() => {
				void this.runBatchInBackground({
					campaignId,
					userId: req.userId,
					campaignName: req.name,
					channel: req.channel,
					templateKey: req.templateKey,
					items: preparedItems,
					baseFilters: customFilters,
				});
			});
		}

		return {
			success: true,
			campaignId,
			name: req.name,
			type: req.channel,
			status: shouldSchedule ? "scheduled" : "sending",
			quietHoursDeferred,
			scheduledAt: scheduledFor?.toISOString(),
			totalRecipients: req.recipients.length,
			queuedCount: preparedItems.length,
			skippedUnreachable: evaluation.skippedUnreachable,
			skippedOptOuts: evaluation.skippedOptOuts,
			skippedDuplicates: evaluation.skippedDuplicates24h,
			skippedFrequencyCap: evaluation.skippedFrequencyCap,
			meta: {
				timestamp: nowIso,
				version: MARKETING_GUARDRAILS_ENGINE_VERSION,
			},
		};
	}

	/**
	 * Purpose: Lookup an existing campaign created with the same idempotencyKey (10m) or identical send payload (60s).
	 * Inputs: req - CampaignDispatchRequest.
	 * Outputs: Matching marketingCampaigns row or null.
	 * Edge cases: Gracefully returns null if DB lookup fails.
	 */
	private async findIdempotentCampaign(req: CampaignDispatchRequest) {
		try {
			const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
			const sixtySecondsAgo = Date.now() - 60 * 1000;

			const recent = await db
				.select({
					id: marketingCampaigns.id,
					name: marketingCampaigns.name,
					status: marketingCampaigns.status,
					recipientCount: marketingCampaigns.recipientCount,
					scheduledAt: marketingCampaigns.scheduledAt,
					customFilters: marketingCampaigns.customFilters,
					createdAt: marketingCampaigns.createdAt,
				})
				.from(marketingCampaigns)
				.where(
					and(
						eq(marketingCampaigns.createdBy, req.userId),
						eq(marketingCampaigns.campaignType, req.channel),
						gte(marketingCampaigns.createdAt, tenMinutesAgo),
					),
				)
				.orderBy(desc(marketingCampaigns.createdAt))
				.limit(20);

			for (const row of recent) {
				const filters = parseCustomFilters(row.customFilters);
				if (
					req.idempotencyKey &&
					filters.idempotencyKey === req.idempotencyKey
				) {
					return row;
				}
				const createdMs = row.createdAt ? row.createdAt.getTime() : 0;
				if (
					createdMs >= sixtySecondsAgo &&
					row.name === req.name &&
					filters.templateKey === req.templateKey
				) {
					return row;
				}
			}
		} catch (_err) {
			// Non-fatal: proceed normally
		}
		return null;
	}

	/**
	 * Purpose: Execute a queued campaign batch asynchronously in paced chunks with per-recipient ledger inserts.
	 * Inputs: campaignId, userId, campaignName, channel, templateKey, items, baseFilters.
	 * Outputs: Void (updates marketing_campaigns & campaign_recipients rows in PostgreSQL).
	 * Edge cases: Validates users.id FK before writing campaign_recipients.userId; never throws unhandled rejections.
	 */
	private async runBatchInBackground(params: {
		campaignId: string;
		userId: string;
		campaignName: string;
		channel: MarketingChannel;
		templateKey: string;
		items: PreparedBatchItem[];
		baseFilters: CampaignCustomFilters;
	}): Promise<void> {
		const t0 = Date.now();
		const {
			campaignId,
			userId,
			campaignName,
			channel,
			templateKey,
			items,
			baseFilters,
		} = params;

		let sentCount = 0;
		let failedCount = 0;
		let metaSent = 0;
		let irisSent = 0;
		let twilioSent = 0;
		let processed = 0;

		try {
			// Resolve which candidate IDs exist in `users` so FK on campaign_recipients.user_id is never violated
			const candidateIds = Array.from(
				new Set(items.map((i) => i.id).filter((id): id is string => !!id)),
			);
			const validUserIds = new Set<string>();
			if (candidateIds.length > 0) {
				try {
					const userRows = await db
						.select({ id: users.id })
						.from(users)
						.where(inArray(users.id, candidateIds));
					for (const u of userRows) validUserIds.add(u.id);
				} catch (_fkErr) {
					// Fallback safely to userId = null on recipient ledger rows
				}
			}

			const [{ whatsappDispatcher }, { emailService }, { smsService }] =
				await Promise.all([
					import("./whatsapp-dispatcher"),
					import("../email-service"),
					import("./sms-service"),
				]);

			const chunkSize = 3;
			for (let idx = 0; idx < items.length; idx += chunkSize) {
				const chunk = items.slice(idx, idx + chunkSize);

				await Promise.all(
					chunk.map(async (item) => {
						let success = false;
						let externalMessageId: string | null = null;
						let errorCode: string | null = null;
						let errorMessage: string | null = null;

						try {
							if (channel === "whatsapp" && item.phone) {
								let result = await whatsappDispatcher.send({
									mobile: item.phone,
									message: item.message,
									mediaUrl: item.mediaUrl,
									category: "AGENT_CAMPAIGN",
									templateType: item.templateType || templateKey,
									metaTemplateName: item.metaTemplateName,
									metaTemplateParams: item.metaTemplateParams,
									pan: item.pan,
									agentName: item.agentName,
								});

								// Self-healing 1-retry fallback if a newly registered Meta template is still PENDING (132001/132000)
								const approvedFestival =
									process.env.META_WHATSAPP_FESTIVAL_TEMPLATE?.trim() ||
									"fintekpro_festival_greeting";
								const approvedTransaction =
									process.env.META_WHATSAPP_TRANSACTION_TEMPLATE?.trim() ||
									"fintekpro_transaction_alert";
								const isNewTemplate =
									item.metaTemplateName === "fintekpro_intro_followup" ||
									item.metaTemplateName === "fintekpro_portfolio_review" ||
									item.metaTemplateName === "fintekpro_kyc_document_reminder" ||
									item.metaTemplateName === "fintekpro_webinar_event_invite";
								const templateUnavailable =
									result.metaErrorCode === "META_GRAPH_132001" ||
									result.metaErrorCode === "META_GRAPH_132000";

								if (!result.success && isNewTemplate && templateUnavailable) {
									const isUtilityFallback =
										item.metaTemplateName === "fintekpro_kyc_document_reminder";
									const fallbackName = isUtilityFallback
										? approvedTransaction
										: approvedFestival;
									const params = item.metaTemplateParams || [];
									const fallbackParams = isUtilityFallback
										? [
												params[2] || "KYC-PENDING",
												`${params[0] || item.recipientName}: ${params[1] || "Pending verification"}`,
											]
										: [
												params[0] || item.recipientName,
												params[1] || campaignName,
												params[2] || item.message.slice(0, 380),
											];
									result = await whatsappDispatcher.send({
										mobile: item.phone,
										message: item.message,
										mediaUrl: item.mediaUrl,
										category: "AGENT_CAMPAIGN",
										templateType: item.templateType || templateKey,
										metaTemplateName: fallbackName,
										metaTemplateParams: fallbackParams,
										pan: item.pan,
										agentName: item.agentName,
									});
								}

								success = result.success;
								externalMessageId =
									result.messageId || result.messageSid || null;
								if (result.provider === "meta") metaSent += 1;
								else if (result.provider === "iris") irisSent += 1;
								else if (result.provider === "twilio") twilioSent += 1;
								if (!result.success) {
									errorCode =
										result.metaErrorCode ||
										result.irisErrorCode ||
										"WA_DISPATCH_FAILED";
									errorMessage = result.error || "WhatsApp delivery failed";
								}
							} else if (channel === "email" && item.email) {
								const ok = await emailService.sendEmail({
									to: item.email,
									subject: item.subject || campaignName,
									html: item.htmlContent || item.message,
								});
								success = Boolean(ok);
								if (!success) {
									errorCode = "EMAIL_DISPATCH_FAILED";
									errorMessage = "Email provider returned false";
								}
							} else if (channel === "sms" && item.phone) {
								const sent = await (
									smsService as unknown as {
										sendMessage: (
											mobile: string,
											msg: string,
										) => Promise<boolean>;
									}
								).sendMessage(item.phone, item.message);
								success = Boolean(sent);
								if (!success) {
									errorCode = "SMS_DISPATCH_FAILED";
									errorMessage = "SMS provider returned false";
								}
							} else {
								errorCode = "MISSING_CONTACT";
								errorMessage = `No valid ${channel} destination`;
							}
						} catch (sendErr: unknown) {
							success = false;
							errorCode = "DISPATCH_EXCEPTION";
							errorMessage =
								sendErr instanceof Error ? sendErr.message : String(sendErr);
						}

						if (success) sentCount += 1;
						else failedCount += 1;
						processed += 1;

						await this.insertRecipientLedgerRow({
							campaignId,
							userId: item.id && validUserIds.has(item.id) ? item.id : null,
							status: success ? "sent" : "failed",
							externalMessageId,
							errorCode,
							errorMessage,
						});

						if (item.id) {
							void db
								.insert(leadActivities)
								.values({
									leadId: String(item.id),
									activityType: channel,
									subject: `Campaign: ${campaignName} (${templateKey})`,
									description: (item.message || campaignName).slice(0, 200),
									outcome: success ? "successful" : "no_response",
									performedBy: userId,
								})
								.catch(() => {});
						}
					}),
				);

				// Persist incremental progress after every chunk
				await db
					.update(marketingCampaigns)
					.set({
						sentCount,
						bouncedCount: failedCount,
						customFilters: {
							...baseFilters,
							pendingBatch: undefined,
							progressProcessed: processed,
							progressTotal: items.length,
							metaSent,
							irisSent,
							twilioSent,
						},
						updatedAt: new Date(),
					})
					.where(eq(marketingCampaigns.id, campaignId));

				if (idx + chunkSize < items.length) {
					await new Promise((r) => setTimeout(r, 150));
				}
			}

			const finalStatus =
				items.length > 0 && failedCount === items.length ? "failed" : "sent";
			await db
				.update(marketingCampaigns)
				.set({
					status: finalStatus,
					sentCount,
					bouncedCount: failedCount,
					completedAt: new Date(),
					updatedAt: new Date(),
					customFilters: {
						...baseFilters,
						pendingBatch: undefined,
						progressProcessed: processed,
						progressTotal: items.length,
						metaSent,
						irisSent,
						twilioSent,
					},
				})
				.where(eq(marketingCampaigns.id, campaignId));

			logger.info("[CampaignDispatch] Background dispatch complete", {
				event: "CAMPAIGN_DISPATCH_COMPLETE",
				user_id: userId,
				campaignId,
				channel,
				sentCount,
				failedCount,
				metaSent,
				irisSent,
				twilioSent,
				latency_ms: Date.now() - t0,
				status: finalStatus === "failed" ? "error" : "success",
			});
		} catch (fatalErr: unknown) {
			logger.error("[CampaignDispatch] Background worker crashed", {
				event: "CAMPAIGN_DISPATCH_ERROR",
				user_id: userId,
				campaignId,
				error: fatalErr instanceof Error ? fatalErr.message : String(fatalErr),
				latency_ms: Date.now() - t0,
				status: "error",
			});
			await db
				.update(marketingCampaigns)
				.set({
					status: sentCount > 0 ? "sent" : "failed",
					sentCount,
					bouncedCount: failedCount,
					completedAt: new Date(),
					updatedAt: new Date(),
				})
				.where(eq(marketingCampaigns.id, campaignId))
				.catch(() => {});
		}
	}

	/**
	 * Purpose: Insert a single per-recipient delivery ledger row into campaign_recipients.
	 * Inputs: campaignId, nullable valid userId, status, externalMessageId, errorCode, errorMessage.
	 * Outputs: Void (non-fatal on DB write warning).
	 * Edge cases: Truncates long error messages safely to avoid oversized rows.
	 */
	async insertRecipientLedgerRow(params: {
		campaignId: string;
		userId: string | null;
		status: string;
		externalMessageId?: string | null;
		errorCode?: string | null;
		errorMessage?: string | null;
	}): Promise<void> {
		try {
			await db.insert(campaignRecipients).values({
				campaignId: params.campaignId,
				userId: params.userId,
				status: params.status,
				externalMessageId: params.externalMessageId ?? null,
				errorCode: params.errorCode ?? null,
				errorMessage: params.errorMessage
					? params.errorMessage.slice(0, 500)
					: null,
				createdAt: new Date(),
			});
		} catch (err: unknown) {
			logger.warn("[CampaignDispatch] Failed inserting recipient ledger row", {
				event: "CAMPAIGN_RECIPIENT_LEDGER_WARN",
				campaignId: params.campaignId,
				error: err instanceof Error ? err.message : String(err),
				status: "fallback",
			});
		}
	}

	/**
	 * Purpose: Update campaign_recipients and aggregate marketing_campaigns counters from a verified Meta webhook status event.
	 * Inputs: event - { messageId, status, recipient, errors }.
	 * Outputs: Promise<boolean> indicating whether a matching recipient row was updated.
	 * Edge cases: Enforces monotonic status progression (sent -> delivered -> opened) so out-of-order webhooks never downgrade state.
	 */
	async recordMetaDeliveryStatus(
		event: MetaStatusWebhookEvent,
	): Promise<boolean> {
		if (!event.messageId || !event.status) return false;
		const normalizedIncoming =
			event.status === "read" ? "opened" : event.status.toLowerCase();

		try {
			const [recipientRow] = await db
				.select({
					id: campaignRecipients.id,
					campaignId: campaignRecipients.campaignId,
					status: campaignRecipients.status,
				})
				.from(campaignRecipients)
				.where(eq(campaignRecipients.externalMessageId, event.messageId))
				.limit(1);

			if (!recipientRow) return false;

			const currentRank = STATUS_RANK[recipientRow.status || "pending"] ?? 0;
			const incomingRank = STATUS_RANK[normalizedIncoming] ?? 0;

			if (normalizedIncoming !== "failed" && incomingRank < currentRank) {
				return false;
			}

			const firstError = event.errors?.[0];
			const now = new Date();
			const updateFields: Record<string, unknown> = {
				status: normalizedIncoming,
			};
			if (normalizedIncoming === "delivered") {
				updateFields.deliveredAt = now;
			} else if (normalizedIncoming === "opened") {
				updateFields.openedAt = now;
			} else if (normalizedIncoming === "failed") {
				updateFields.errorCode = firstError?.code
					? `META_${firstError.code}`
					: "META_DELIVERY_FAILED";
				updateFields.errorMessage =
					firstError?.title || firstError?.message || "Meta delivery failed";
			}

			await db
				.update(campaignRecipients)
				.set(updateFields)
				.where(eq(campaignRecipients.id, recipientRow.id));

			await this.syncCampaignAnalytics(recipientRow.campaignId);
			return true;
		} catch (err: unknown) {
			logger.warn("[CampaignDispatch] Meta status webhook ledger sync failed", {
				event: "CAMPAIGN_STATUS_WEBHOOK_WARN",
				messageId: event.messageId,
				error: err instanceof Error ? err.message : String(err),
				status: "fallback",
			});
			return false;
		}
	}

	/**
	 * Purpose: Recount real per-recipient delivery stats from campaign_recipients and update marketing_campaigns.
	 * Inputs: campaignId - target campaign ID.
	 * Outputs: Updated aggregate counts object, or null if campaign not found.
	 * Edge cases: Preserves existing sentCount if campaign has no per-recipient rows yet (legacy pre-ledger campaigns).
	 */
	async syncCampaignAnalytics(campaignId: string) {
		const [campaign] = await db
			.select({
				id: marketingCampaigns.id,
				sentCount: marketingCampaigns.sentCount,
				deliveredCount: marketingCampaigns.deliveredCount,
				openedCount: marketingCampaigns.openedCount,
				bouncedCount: marketingCampaigns.bouncedCount,
				unsubscribedCount: marketingCampaigns.unsubscribedCount,
			})
			.from(marketingCampaigns)
			.where(eq(marketingCampaigns.id, campaignId))
			.limit(1);

		if (!campaign) return null;

		const rows = await db
			.select({
				status: campaignRecipients.status,
				cnt: sql<number>`count(*)::int`,
			})
			.from(campaignRecipients)
			.where(eq(campaignRecipients.campaignId, campaignId))
			.groupBy(campaignRecipients.status);

		if (rows.length === 0) {
			return {
				campaignId,
				sentCount: campaign.sentCount ?? 0,
				deliveredCount: campaign.deliveredCount ?? 0,
				openedCount: campaign.openedCount ?? 0,
				failedCount: campaign.bouncedCount ?? 0,
				unsubscribedCount: campaign.unsubscribedCount ?? 0,
				syncedAt: new Date().toISOString(),
			};
		}

		const countMap = new Map(rows.map((r) => [r.status || "pending", r.cnt]));
		const openedCount =
			(countMap.get("opened") ?? 0) +
			(countMap.get("read") ?? 0) +
			(countMap.get("clicked") ?? 0);
		const deliveredCount = (countMap.get("delivered") ?? 0) + openedCount;
		const sentCount = (countMap.get("sent") ?? 0) + deliveredCount;
		const failedCount =
			(countMap.get("failed") ?? 0) + (countMap.get("bounced") ?? 0);

		await db
			.update(marketingCampaigns)
			.set({
				sentCount,
				deliveredCount,
				openedCount,
				bouncedCount: failedCount,
				updatedAt: new Date(),
			})
			.where(eq(marketingCampaigns.id, campaignId));

		return {
			campaignId,
			sentCount,
			deliveredCount,
			openedCount,
			failedCount,
			unsubscribedCount: campaign.unsubscribedCount ?? 0,
			syncedAt: new Date().toISOString(),
		};
	}

	/**
	 * Purpose: Return live status, progress counters, and guardrail skip stats for a campaign.
	 * Inputs: campaignId - target campaign ID; userId - requesting user ID.
	 * Outputs: Formatted status snapshot or null if not found.
	 * Edge cases: Allows creator or legacy rows with null createdBy.
	 */
	async getCampaignStatus(campaignId: string, userId: string) {
		const [c] = await db
			.select({
				id: marketingCampaigns.id,
				name: marketingCampaigns.name,
				campaignType: marketingCampaigns.campaignType,
				status: marketingCampaigns.status,
				recipientCount: marketingCampaigns.recipientCount,
				sentCount: marketingCampaigns.sentCount,
				deliveredCount: marketingCampaigns.deliveredCount,
				openedCount: marketingCampaigns.openedCount,
				bouncedCount: marketingCampaigns.bouncedCount,
				unsubscribedCount: marketingCampaigns.unsubscribedCount,
				scheduledAt: marketingCampaigns.scheduledAt,
				sendAt: marketingCampaigns.sendAt,
				completedAt: marketingCampaigns.completedAt,
				customFilters: marketingCampaigns.customFilters,
				createdBy: marketingCampaigns.createdBy,
				createdAt: marketingCampaigns.createdAt,
			})
			.from(marketingCampaigns)
			.where(
				and(
					eq(marketingCampaigns.id, campaignId),
					or(
						eq(marketingCampaigns.createdBy, userId),
						sql`${marketingCampaigns.createdBy} IS NULL`,
					),
				),
			)
			.limit(1);

		if (!c) return null;
		const cf = parseCustomFilters(c.customFilters);

		return {
			id: c.id,
			name: c.name,
			channel: c.campaignType,
			status: c.status,
			recipientCount: c.recipientCount ?? 0,
			sentCount: c.sentCount ?? 0,
			deliveredCount: c.deliveredCount ?? 0,
			readCount: c.openedCount ?? 0,
			openedCount: c.openedCount ?? 0,
			failedCount: c.bouncedCount ?? 0,
			unsubscribedCount: c.unsubscribedCount ?? 0,
			progressProcessed: cf.progressProcessed ?? c.sentCount ?? 0,
			progressTotal: cf.progressTotal ?? c.recipientCount ?? 0,
			skippedDuplicates: cf.skippedDuplicates24h ?? 0,
			skippedOptOuts: cf.skippedOptOuts ?? 0,
			skippedFrequencyCap: cf.skippedFrequencyCap ?? 0,
			quietHoursDeferred: !!cf.quietHoursDeferred,
			scheduledAt: c.scheduledAt?.toISOString() ?? null,
			sentAt: c.sendAt?.toISOString() ?? null,
			completedAt: c.completedAt?.toISOString() ?? null,
			createdAt: c.createdAt?.toISOString() ?? null,
		};
	}

	/**
	 * Purpose: Atomically claim and dispatch scheduled campaigns whose scheduledAt window has arrived (outside quiet hours).
	 * Inputs: None.
	 * Outputs: Promise<number> count of campaigns started.
	 * Edge cases: Guarded by in-memory lock and conditional DB UPDATE (status = 'scheduled') to prevent double-execution across restarts/replicas.
	 */
	async processDueScheduledCampaigns(): Promise<number> {
		if (this.processingDue || isWithinIstQuietHours()) return 0;
		this.processingDue = true;
		let started = 0;

		try {
			const now = new Date();
			const due = await db
				.select({
					id: marketingCampaigns.id,
					name: marketingCampaigns.name,
					campaignType: marketingCampaigns.campaignType,
					createdBy: marketingCampaigns.createdBy,
					customFilters: marketingCampaigns.customFilters,
				})
				.from(marketingCampaigns)
				.where(
					and(
						eq(marketingCampaigns.status, "scheduled"),
						lte(marketingCampaigns.scheduledAt, now),
					),
				)
				.limit(10);

			for (const row of due) {
				const filters = parseCustomFilters(row.customFilters);
				const batch = Array.isArray(filters.pendingBatch)
					? filters.pendingBatch
					: [];
				if (batch.length === 0) continue;

				// Atomic claim so two Cloud Run instances never send the same scheduled batch
				const claimed = await db
					.update(marketingCampaigns)
					.set({ status: "sending", sendAt: now, updatedAt: now })
					.where(
						and(
							eq(marketingCampaigns.id, row.id),
							eq(marketingCampaigns.status, "scheduled"),
						),
					)
					.returning({ id: marketingCampaigns.id });

				if (claimed.length === 0) continue;
				started += 1;

				void this.runBatchInBackground({
					campaignId: row.id,
					userId: row.createdBy || "system",
					campaignName: row.name,
					channel: (row.campaignType as MarketingChannel) || "whatsapp",
					templateKey: filters.templateKey || "scheduled",
					items: batch,
					baseFilters: filters,
				});
			}
		} catch (err: unknown) {
			logger.warn("[CampaignDispatch] Scheduled campaign poll warning", {
				event: "CAMPAIGN_SCHEDULER_WARN",
				error: err instanceof Error ? err.message : String(err),
				status: "fallback",
			});
		} finally {
			this.processingDue = false;
		}
		return started;
	}

	/**
	 * Purpose: Create a ledger campaign record and recipient rows for Festival Greeting sends so Meta webhooks track deliveries/reads.
	 * Inputs: userId, festivalId, festivalName, channel, results array with contact phone/email and wamid.
	 * Outputs: Promise<string | null> created campaign ID or null on error.
	 * Edge cases: Stores only SHA-256 hashes in customFilters (zero raw PII).
	 */
	async recordGreetingLedger(params: {
		userId: string;
		festivalId: string;
		festivalName: string;
		channel: string;
		sentCount: number;
		failedCount: number;
		recipientResults: Array<{
			userId?: string | null;
			phone?: string | null;
			email?: string | null;
			success: boolean;
			externalMessageId?: string | null;
			errorCode?: string | null;
			errorMessage?: string | null;
		}>;
	}): Promise<string | null> {
		try {
			const campaignId = `greeting-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
			const now = new Date();
			const contactHashes = params.recipientResults
				.map((r) =>
					r.phone ? computePhoneHash(r.phone) : computeEmailHash(r.email),
				)
				.filter(Boolean);

			const candidateUserIds = Array.from(
				new Set(
					params.recipientResults
						.map((r) => r.userId)
						.filter((id): id is string => !!id),
				),
			);
			const validUserIds = new Set<string>();
			if (candidateUserIds.length > 0) {
				const uRows = await db
					.select({ id: users.id })
					.from(users)
					.where(inArray(users.id, candidateUserIds));
				for (const u of uRows) validUserIds.add(u.id);
			}

			await db.insert(marketingCampaigns).values({
				id: campaignId,
				name: `${params.festivalName} Greeting`,
				campaignType: params.channel === "both" ? "whatsapp" : params.channel,
				whatsappTemplateName:
					process.env.META_WHATSAPP_FESTIVAL_TEMPLATE?.trim() ||
					"fintekpro_festival_greeting",
				description: `Festival Greeting: ${params.festivalId}`,
				status:
					params.recipientResults.length > 0 &&
					params.failedCount === params.recipientResults.length
						? "failed"
						: "sent",
				recipientCount: params.recipientResults.length,
				sentCount: params.sentCount,
				deliveredCount: 0,
				openedCount: 0,
				bouncedCount: params.failedCount,
				sendAt: now,
				completedAt: now,
				createdBy: params.userId,
				createdAt: now,
				updatedAt: now,
				customFilters: {
					templateKey: params.festivalId,
					brandChannel: "fintekpro",
					contactHashes,
				},
			});

			for (const r of params.recipientResults) {
				await this.insertRecipientLedgerRow({
					campaignId,
					userId: r.userId && validUserIds.has(r.userId) ? r.userId : null,
					status: r.success ? "sent" : "failed",
					externalMessageId: r.externalMessageId ?? null,
					errorCode: r.errorCode ?? null,
					errorMessage: r.errorMessage ?? null,
				});
			}

			return campaignId;
		} catch (err: unknown) {
			logger.warn("[CampaignDispatch] Failed recording greeting ledger", {
				event: "GREETING_LEDGER_WARN",
				user_id: params.userId,
				error: err instanceof Error ? err.message : String(err),
				status: "fallback",
			});
			return null;
		}
	}

	/**
	 * Purpose: Normalize a raw phone string check for greeting opt-out filtering.
	 * Inputs: phone - raw phone string; optedOutHashes - Set<string>.
	 * Outputs: true if phone matches an explicit opt-out hash.
	 * Edge cases: Returns false if phone is empty/masked.
	 */
	isPhoneOptedOut(
		phone: string | null | undefined,
		optedOutHashes: Set<string>,
	): boolean {
		const last10 = normalizePhoneLast10(phone);
		if (!last10) return false;
		const hash = computePhoneHash(last10);
		return !!hash && optedOutHashes.has(hash);
	}
}

export const campaignDispatchService = new CampaignDispatchService();
campaignDispatchService.startScheduler();
