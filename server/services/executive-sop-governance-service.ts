/**
 * Executive Desk SOP Governance & Audience Quality Service (YT-SOP v3.5.0)
 * Strict /services layer using Drizzle ORM only (GCR v1.0 + FASP-AI v1.0).
 */

import crypto from "node:crypto";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { academySopAmendments, academyYoutubeVideos } from "@shared/schema";
import { aiAuditLogs } from "@shared/schema/admin-copilot";
import { db } from "../db";
import { logger } from "../logger";
import {
	AQS_ENGINE_VERSION,
	CURRENT_SOP_VERSION,
	DEFAULT_GREEN_ZONE_SOP,
	computeAudienceQualityScore,
	evaluateSopAmendmentCompliance,
	recommendExecutiveSopEvolutions,
	type ActiveGreenZoneSopParameters,
	type ChannelTelemetrySummary,
	type SopAmendmentProposal,
} from "../core/academy-audience-quality-engine";

export interface RunwaySummary {
	queuedTotal: number;
	shortsRunwayDays: number;
	mainRunwayDays: number;
	marathonRunwayWeeks: number;
	runwayLow: boolean;
}

export interface GurukulFederatedTelemetry {
	reachable: boolean;
	service: string;
	domain: string;
	sop_version: string;
	health: {
		dbStatus: string;
		aiMode: string;
		workspaceMailMode?: string;
		paymentGateways?: {
			cashfree?: boolean | { configured?: boolean; environment?: string };
			phonepe?: boolean | { configured?: boolean; environment?: string };
			recommendedPrimary?: string;
		};
	};
	dpdpChildSafety: {
		zeroChildPiiLeaked: boolean;
		socraticOnlyAi: boolean;
		zeroAdTracking: boolean;
		madeForKidsVideos: number;
		complianceScorePct: number;
	};
	queue: {
		totalRows: number;
		queuedCount: number;
		publishedOrScheduledCount: number;
		failedCount: number;
		runwayDays: number;
		runwayLow: boolean;
	};
	audience: {
		scoredVideos: number;
		avgAqsScore: number;
		totalViews: number;
		avgShortViews: number;
		avgChapterViews: number;
	};
	engagement: {
		learnersCount: number;
		quizAttemptsCount: number;
		mockAttemptsCount: number;
		certificatesIssued: number;
		guruSessionsCount: number;
		conceptCacheHits: number;
		conceptCacheHitRatePct: number;
		paywallHitsCount: number;
	};
	revenue: {
		totalOrdersCreated: number;
		paidOrdersCount: number;
		failedOrdersCount: number;
		grossRevenueInr: number;
		netTaxableRevenueInr: number;
		gstCollectedInr: number;
		discountTotalInr: number;
		conversionRatePct: number;
		couponsRedeemed: number;
		planBreakdown: Record<string, { paidOrders: number; grossInr: number }>;
		gatewayBreakdown: {
			cashfreePaid: number;
			phonepePaid: number;
			failoverCount: number;
		};
	};
	b2bSchools: {
		totalSchools: number;
		activePilots: number;
		pilotsExpiringSoon: number;
		paidCampuses: number;
		totalEnrolledSeats: number;
		estimatedPilotArrPipelineInr: number;
		leadPipeline?: {
			totalLeads: number;
			odishaLeads: number;
			invitedLeads: number;
			pilotActiveLeads: number;
			paidAnnualLeads: number;
			optedOutLeads: number;
			totalEstimatedSeats: number;
		};
	};
	acceptability: {
		engine_version: string;
		avgGapsScore: number;
		flagshipStagesCount: number;
		optimizeStagesCount: number;
		repositionStagesCount: number;
		stageGapsMap: Record<string, number>;
		stageConversionMap: Record<string, number>;
		topStagesByGaps: Array<{
			stageId: string;
			gapsScore: number;
			tier: string;
			conversionRatePct: number;
		}>;
		stagesNeedingOptimization: Array<{
			stageId: string;
			gapsScore: number;
			tier: string;
			conversionRatePct: number;
		}>;
	};
	activeGreenSop: Record<string, unknown>;
	commercialPolicy?: {
		featuredPromoCode: string;
		sprintPassBannerEnabled: boolean;
		freeDailyGuruLimit: number;
		freeWeeklyChapterLimit: number;
		freeDailyMockLimit: number;
		freeDailyStudioLimit: number;
		freeDailyVivaLimit: number;
		b2bOutreachPromoCode: string;
		updatedBy?: string;
		updatedAt?: string;
	};
	recentSopAmendments: Array<{
		id: number;
		parameterKey: string;
		previousValue: unknown;
		proposedValue: unknown;
		rationale: string;
		zone: string;
		status: string;
		ccoVetoPassed: boolean;
		appliedAt: string | null;
		createdAt: string;
	}>;
}

export interface UprankFederatedTelemetry {
	reachable: boolean;
	engine_version: string;
	asset: string;
	domain: string;
	youtubeChannel: string;
	dbStatus: string;
	paymentGateways?: {
		phonepe?: { configured?: boolean; environment?: string };
		cashfree?: { configured?: boolean; environment?: string };
		recommendedPrimary?: string;
	};
	catalog: {
		totalTracks: number;
		totalQuestions: number;
		totalYoutubeVideos: number;
	};
	engagement: {
		learnersCount: number;
		quizAttemptsCount: number;
		certificatesIssued: number;
		waitlistLeadsCount: number;
	};
	revenue: {
		totalOrdersCreated: number;
		paidOrdersCount: number;
		failedOrdersCount: number;
		grossRevenueInr: number;
		netTaxableRevenueInr: number;
		gstCollectedInr: number;
		discountTotalInr: number;
		conversionRatePct: number;
		partner5CrCouponsCreated: number;
		partner5CrCouponsRedeemed: number;
		promoCouponsRedeemed: number;
	};
	acceptability: {
		avgCapsScore: number;
		flagshipTracksCount: number;
		optimizeTracksCount: number;
		repositionTracksCount: number;
		topTracksByCaps: Array<{
			trackSlug: string;
			category: string;
			capsScore: number;
			tier: string;
			conversionRatePct: number;
		}>;
		tracksNeedingOptimization: Array<{
			trackSlug: string;
			category: string;
			capsScore: number;
			tier: string;
			conversionRatePct: number;
		}>;
		trackCapsMap: Record<string, number>;
	};
	trackConversionMap: Record<string, number>;
	compliance: {
		compliancePerimeter: string;
		fintekproSsoDisabled: boolean;
		sebiAdvisoryRingFenced: boolean;
		zeroGcpVideoHosting: boolean;
		trademarkDisclaimersActive: boolean;
		gstCategory: string;
	};
}

export interface ExecutiveAcademySopSnapshot {
	engine_version: string;
	sop_version: string;
	calculation_timestamp: string;
	activeParameters: ActiveGreenZoneSopParameters;
	telemetry: ChannelTelemetrySummary;
	runway: RunwaySummary;
	gurukul: GurukulFederatedTelemetry;
	uprank: UprankFederatedTelemetry;
	recentAmendments: Array<{
		id: number;
		sopVersion: string;
		parameterKey: string;
		previousValue: unknown;
		proposedValue: unknown;
		rationale: string;
		aqsScore: number | null;
		zone: string;
		proposedByDesk: string;
		ccoVetoPassed: boolean;
		ccoVetoReason: string | null;
		status: string;
		appliedAt: string | null;
		createdAt: string;
	}>;
}

/**
 * Purpose: Read the live active Green-Zone SOP parameters by layering all applied Executive Desk amendments on top of DEFAULT_GREEN_ZONE_SOP.
 * Inputs: None.
 * Outputs: ActiveGreenZoneSopParameters.
 * Edge cases: Gracefully falls back to DEFAULT_GREEN_ZONE_SOP if the table is temporarily unreachable.
 */
export async function getActiveSopParameters(): Promise<ActiveGreenZoneSopParameters> {
	const merged: ActiveGreenZoneSopParameters = {
		...DEFAULT_GREEN_ZONE_SOP,
		peak_short_slots_ist: [...DEFAULT_GREEN_ZONE_SOP.peak_short_slots_ist],
		priority_exam_tracks: [...DEFAULT_GREEN_ZONE_SOP.priority_exam_tracks],
	};

	try {
		const applied = await db
			.select()
			.from(academySopAmendments)
			.where(inArray(academySopAmendments.status, ["auto_applied", "approved"]))
			.orderBy(asc(academySopAmendments.appliedAt), asc(academySopAmendments.id));

		for (const row of applied) {
			const key = row.parameterKey as keyof ActiveGreenZoneSopParameters;
			if (key in merged) {
				(merged as unknown as Record<string, unknown>)[key] = row.proposedValue;
			}
		}
	} catch (err) {
		logger.warn("[ExecutiveSopGovernance] Falling back to default Green-Zone SOP parameters", {
			event: "EXECUTIVE_SOP_PARAMS_FALLBACK",
			error: err instanceof Error ? err.message : String(err),
			status: "degraded",
		});
	}

	return merged;
}

/**
 * Purpose: Poll Gurukul's zero-PII aggregate executive telemetry endpoint over HTTPS without breaking the Dual-Channel DB Firewall.
 * Inputs: Reads `process.env.GURUKUL_TELEMETRY_URL` (defaults to https://gurukul.fintekpro.com/api/gurukul/queue/executive-telemetry).
 * Outputs: GurukulFederatedTelemetry with graceful self-healing fallback on network timeout.
 * Edge cases: Hard 3.5-second abort timeout so Executive Desk latency is never degraded.
 */
export async function fetchGurukulExecutiveTelemetry(): Promise<GurukulFederatedTelemetry> {
	const url =
		process.env.GURUKUL_TELEMETRY_URL?.trim() ||
		"https://gurukul.fintekpro.com/api/gurukul/queue/executive-telemetry";
	const fallback: GurukulFederatedTelemetry = {
		reachable: false,
		service: "gurukul-app",
		domain: "gurukul.fintekpro.com",
		sop_version: "GURUKUL-YT-SOP v2.1.0",
		health: { dbStatus: "unknown", aiMode: "unknown" },
		dpdpChildSafety: {
			zeroChildPiiLeaked: true,
			socraticOnlyAi: true,
			zeroAdTracking: true,
			madeForKidsVideos: 0,
			complianceScorePct: 100,
		},
		queue: {
			totalRows: 0,
			queuedCount: 0,
			publishedOrScheduledCount: 0,
			failedCount: 0,
			runwayDays: 0,
			runwayLow: false,
		},
		audience: {
			scoredVideos: 0,
			avgAqsScore: 0,
			totalViews: 0,
			avgShortViews: 0,
			avgChapterViews: 0,
		},
		engagement: {
			learnersCount: 0,
			quizAttemptsCount: 0,
			mockAttemptsCount: 0,
			certificatesIssued: 0,
			guruSessionsCount: 0,
			conceptCacheHits: 0,
			conceptCacheHitRatePct: 0,
			paywallHitsCount: 0,
		},
		revenue: {
			totalOrdersCreated: 0,
			paidOrdersCount: 0,
			failedOrdersCount: 0,
			grossRevenueInr: 0,
			netTaxableRevenueInr: 0,
			gstCollectedInr: 0,
			discountTotalInr: 0,
			conversionRatePct: 0,
			couponsRedeemed: 0,
			planBreakdown: {},
			gatewayBreakdown: { cashfreePaid: 0, phonepePaid: 0, failoverCount: 0 },
		},
		b2bSchools: {
			totalSchools: 0,
			activePilots: 0,
			pilotsExpiringSoon: 0,
			paidCampuses: 0,
			totalEnrolledSeats: 0,
			estimatedPilotArrPipelineInr: 0,
		},
		acceptability: {
			engine_version: "gurukul-gaps-v1.0.0",
			avgGapsScore: 0,
			flagshipStagesCount: 0,
			optimizeStagesCount: 0,
			repositionStagesCount: 0,
			stageGapsMap: {},
			stageConversionMap: {},
			topStagesByGaps: [],
			stagesNeedingOptimization: [],
		},
		activeGreenSop: {},
		recentSopAmendments: [],
	};

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 3500);
	try {
		const res = await fetch(url, { signal: controller.signal });
		if (!res.ok) return fallback;
		const json = (await res.json()) as { success?: boolean; data?: Partial<GurukulFederatedTelemetry> };
		if (!json.success || !json.data) return fallback;
		return {
			...fallback,
			...json.data,
			reachable: true,
			health: { ...fallback.health, ...(json.data.health ?? {}) },
			dpdpChildSafety: { ...fallback.dpdpChildSafety, ...(json.data.dpdpChildSafety ?? {}) },
			queue: { ...fallback.queue, ...(json.data.queue ?? {}) },
			audience: { ...fallback.audience, ...(json.data.audience ?? {}) },
			engagement: { ...fallback.engagement, ...(json.data.engagement ?? {}) },
			revenue: {
				...fallback.revenue,
				...(json.data.revenue ?? {}),
				planBreakdown: json.data.revenue?.planBreakdown ?? {},
				gatewayBreakdown: {
					...fallback.revenue.gatewayBreakdown,
					...(json.data.revenue?.gatewayBreakdown ?? {}),
				},
			},
			b2bSchools: { ...fallback.b2bSchools, ...(json.data.b2bSchools ?? {}) },
			acceptability: {
				...fallback.acceptability,
				...(json.data.acceptability ?? {}),
				stageGapsMap: json.data.acceptability?.stageGapsMap ?? {},
				stageConversionMap: json.data.acceptability?.stageConversionMap ?? {},
				topStagesByGaps: json.data.acceptability?.topStagesByGaps ?? [],
				stagesNeedingOptimization: json.data.acceptability?.stagesNeedingOptimization ?? [],
			},
			activeGreenSop: json.data.activeGreenSop ?? {},
			recentSopAmendments: json.data.recentSopAmendments ?? [],
		};
	} catch {
		return fallback;
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Purpose: Safely normalize Gurukul/UpRank gateway readiness whether serialized as boolean or `{ configured, environment }`.
 * Inputs: Raw gateway status field.
 * Outputs: Boolean readiness flag.
 * Edge cases: Returns `false` for `null`/`undefined`/unknown objects.
 */
export function isFederatedGatewayConfigured(
	value: boolean | { configured?: boolean; environment?: string } | undefined | null,
): boolean {
	if (typeof value === "boolean") return value;
	if (value && typeof value === "object") return Boolean(value.configured);
	return false;
}

function getGurukulApiBaseUrl(): string {
	const telemetryUrl = process.env.GURUKUL_TELEMETRY_URL?.trim();
	if (telemetryUrl) {
		return telemetryUrl.replace(/\/api\/gurukul\/.*$/, "");
	}
	return (process.env.GURUKUL_BASE_URL?.trim() || "https://gurukul.fintekpro.com").replace(/\/$/, "");
}

/**
 * Purpose: Trigger profit-weighted Gurukul Child-Safe SOP Evolution (or explicit parameter override) from FintekPro Executive Desk.
 * Inputs: `actorId` string, optional `{ parameterKey, proposedValue, rationale }`.
 * Outputs: `{ ok, data?, reason? }`.
 * Edge cases: Gracefully returns `{ ok: false, reason }` if `GURUKUL_PUBLISHER_API_KEY` is missing or Gurukul is unreachable; logs audit record.
 */
export async function triggerGurukulExecutiveSopEvolution(
	actorId = "clara-cbo-executive",
	override?: { parameterKey: string; proposedValue: unknown; rationale: string },
): Promise<{ ok: boolean; data?: unknown; reason?: string }> {
	const apiKey = process.env.GURUKUL_PUBLISHER_API_KEY?.trim();
	if (!apiKey) {
		return {
			ok: false,
			reason: "GURUKUL_PUBLISHER_API_KEY is not configured in FintekPro environment.",
		};
	}

	const endpoint = `${getGurukulApiBaseUrl()}/api/gurukul/queue/executive-sop/evolve`;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 8000);

	try {
		const res = await fetch(endpoint, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"X-Gurukul-Publisher-Key": apiKey,
			},
			body: JSON.stringify(override ?? {}),
			signal: controller.signal,
		});
		const json = (await res.json().catch(() => ({}))) as {
			success?: boolean;
			data?: { appliedAmendments?: unknown[]; blockedAmendments?: unknown[] };
			error?: { message?: string };
		};
		if (!res.ok || !json.success) {
			return {
				ok: false,
				reason: json.error?.message || `Gurukul returned HTTP ${res.status}`,
			};
		}

		try {
			await db.insert(aiAuditLogs).values({
				agentType: "clara_cbo_agent",
				agentAction: "gurukul_sop_evolution_triggered",
				userId: actorId,
				entityType: "gurukul_sop_amendment",
				entityId: override?.parameterKey || "auto_cycle",
				inputContext: override ? { override } : { mode: "auto_gaps_aqs_evolution" },
				outputSummary: `Triggered Gurukul SOP Evolution (applied=${json.data?.appliedAmendments?.length ?? 0}, blocked=${json.data?.blockedAmendments?.length ?? 0}).`,
				approvalStatus: "approved",
				confidenceScore: 0.96,
				modelVersion: AQS_ENGINE_VERSION,
				status: "success",
			});
		} catch {
			// Non-fatal
		}

		return { ok: true, data: json.data };
	} catch (err) {
		return {
			ok: false,
			reason: err instanceof Error ? err.message : "Failed to reach Gurukul SOP endpoint",
		};
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Purpose: Update Gurukul's runtime commercial campaign & bounded free-tier soft-paywall quotas via authenticated Executive Desk proxy.
 * Inputs: Partial commercial policy patch, `actorId` string.
 * Outputs: `{ ok, data?, reason? }`.
 * Edge cases: Gracefully returns `{ ok: false, reason }` if `GURUKUL_PUBLISHER_API_KEY` is missing or Gurukul is unreachable; emits immutable `aiAuditLogs`.
 */
export async function updateFederatedGurukulCommercialPolicy(
	patch: {
		featuredPromoCode?: "NONE" | "GURUKUL15" | "BOARD20" | "FAMILY25" | "TEACHER20";
		sprintPassBannerEnabled?: boolean;
		freeDailyGuruLimit?: number;
		freeWeeklyChapterLimit?: number;
		freeDailyMockLimit?: number;
		freeDailyStudioLimit?: number;
		freeDailyVivaLimit?: number;
		b2bOutreachPromoCode?: "TEACHER20" | "GURUKUL15";
	},
	actorId = "clara-cbo-executive",
): Promise<{ ok: boolean; data?: unknown; reason?: string }> {
	const apiKey = process.env.GURUKUL_PUBLISHER_API_KEY?.trim();
	if (!apiKey) {
		return {
			ok: false,
			reason: "GURUKUL_PUBLISHER_API_KEY is not configured in FintekPro environment.",
		};
	}
	const endpoint = `${getGurukulApiBaseUrl()}/api/gurukul/queue/executive-commercial`;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 8000);
	try {
		const res = await fetch(endpoint, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"X-Gurukul-Publisher-Key": apiKey,
			},
			body: JSON.stringify(patch),
			signal: controller.signal,
		});
		const json = (await res.json().catch(() => ({}))) as {
			success?: boolean;
			data?: unknown;
			error?: { message?: string };
		};
		if (!res.ok || !json.success) {
			return {
				ok: false,
				reason: json.error?.message || `Gurukul commercial update returned HTTP ${res.status}`,
			};
		}

		try {
			await db.insert(aiAuditLogs).values({
				agentType: "clara_cbo_agent",
				agentAction: "gurukul_commercial_policy_updated",
				userId: actorId,
				entityType: "gurukul_commercial_policy",
				entityId: "active",
				inputContext: patch,
				outputSummary: `Updated Gurukul live commercial policy: ${JSON.stringify(patch)}`,
				approvalStatus: "approved",
				confidenceScore: 1.0,
				modelVersion: AQS_ENGINE_VERSION,
				status: "success",
			});
		} catch {
			// Non-fatal
		}
		return { ok: true, data: json.data };
	} catch (err) {
		return {
			ok: false,
			reason: err instanceof Error ? err.message : "Failed to reach Gurukul commercial endpoint",
		};
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Purpose: Trigger a zero-PII B2B CBSE principal outreach batch inside `gurukul-app` from FintekPro's Clara-CBO Executive Desk without crossing any PII boundary.
 * Inputs: `{ regionFilter?, batchSize?, couponCode?, dryRun?, idempotencyKey? }`, `actorId` string.
 * Outputs: `{ ok, data?, reason? }` containing only aggregate counts, quoted ARR, and statutory public CBSE affiliation codes.
 * Edge cases: Fails closed if `GURUKUL_PUBLISHER_API_KEY` is missing; retries transient 5xx/network errors once; defaults `dryRun` to `true`.
 */
export async function triggerFederatedGurukulB2bCampaignBatch(
	params: {
		regionFilter?: "all" | "odisha_only" | "metro_only";
		batchSize?: number;
		couponCode?: "TEACHER20" | "GURUKUL15";
		dryRun?: boolean;
		idempotencyKey?: string;
	},
	actorId = "clara-cbo-executive",
): Promise<{ ok: boolean; data?: Record<string, unknown>; reason?: string }> {
	const apiKey = process.env.GURUKUL_PUBLISHER_API_KEY?.trim();
	if (!apiKey) {
		return {
			ok: false,
			reason: "GURUKUL_PUBLISHER_API_KEY is not configured in FintekPro environment.",
		};
	}
	const endpoint = `${getGurukulApiBaseUrl()}/api/gurukul/schools/leads/campaign-batch`;
	const payload = {
		regionFilter: params.regionFilter ?? "odisha_only",
		batchSize: Math.max(1, Math.min(10, Math.floor(params.batchSize ?? 5))),
		couponCode: params.couponCode ?? "TEACHER20",
		dryRun: params.dryRun !== false,
	};
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
		"X-Gurukul-Publisher-Key": apiKey,
	};
	if (params.idempotencyKey?.trim()) {
		headers["Idempotency-Key"] = params.idempotencyKey.trim();
	}

	let lastErr = "Failed to reach Gurukul B2B campaign endpoint";
	for (let attempt = 1; attempt <= 2; attempt++) {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 15000);
		try {
			const res = await fetch(endpoint, {
				method: "POST",
				headers,
				body: JSON.stringify(payload),
				signal: controller.signal,
			});
			const json = (await res.json().catch(() => ({}))) as {
				success?: boolean;
				data?: Record<string, unknown>;
				error?: { message?: string };
			};
			if (res.ok && json.success && json.data) {
				try {
					await db.insert(aiAuditLogs).values({
						agentType: "clara_cbo_agent",
						agentAction: payload.dryRun
							? "gurukul_b2b_campaign_previewed"
							: "gurukul_b2b_campaign_dispatched",
						userId: actorId,
						entityType: "gurukul_b2b_campaign",
						entityId: payload.regionFilter,
						inputContext: payload,
						outputSummary: `Processed ${String(json.data.processedCount ?? 0)} CBSE leads (dryRun=${String(payload.dryRun)}, emailsSent=${String(json.data.emailSentCount ?? 0)}).`,
						approvalStatus: "approved",
						confidenceScore: 1.0,
						modelVersion: String(json.data.engine_version ?? AQS_ENGINE_VERSION),
						status: "success",
					});
				} catch {
					// Non-fatal audit log write
				}
				return { ok: true, data: json.data };
			}
			lastErr = json.error?.message || `Gurukul campaign batch returned HTTP ${res.status}`;
			if (res.status < 500 || attempt === 2) {
				return { ok: false, reason: lastErr };
			}
		} catch (err) {
			lastErr = err instanceof Error ? err.message : lastErr;
			if (attempt === 2) {
				return { ok: false, reason: lastErr };
			}
		} finally {
			clearTimeout(timer);
		}
	}
	return { ok: false, reason: lastErr };
}

/**
 * Purpose: Deterministically mint a signed, expiry-bound `GRKREF-...` referral/partner coupon verified offline by Gurukul.
 * Inputs: `{ discountPct, validDays, partnerLabel?, nonce?, nowMs?, secretOverride?, actorId? }`.
 * Outputs: `{ ok, couponCode?, discountPct?, expiresOn?, partnerLabel?, reason? }`.
 * Edge cases: Uses `GURUKUL_COUPON_SIGNING_SECRET` or domain-separated HMAC derived from `GURUKUL_PUBLISHER_API_KEY`; fails closed if neither is set.
 */
export async function issueFederatedGurukulReferralCoupon(params: {
	discountPct: number;
	validDays: number;
	partnerLabel?: string;
	nonce?: string;
	nowMs?: number;
	secretOverride?: string;
	actorId?: string;
}): Promise<{
	ok: boolean;
	couponCode?: string;
	discountPct?: number;
	expiresOn?: string;
	partnerLabel?: string;
	reason?: string;
}> {
	const explicit = (params.secretOverride ?? process.env.GURUKUL_COUPON_SIGNING_SECRET)?.trim();
	const publisherKey = process.env.GURUKUL_PUBLISHER_API_KEY?.trim();
	const secret =
		explicit ||
		(publisherKey
			? crypto.createHmac("sha256", publisherKey).update("gurukul-referral-coupon-v1").digest("hex")
			: "");
	if (!secret) {
		return {
			ok: false,
			reason: "Neither GURUKUL_COUPON_SIGNING_SECRET nor GURUKUL_PUBLISHER_API_KEY is configured.",
		};
	}

	const safePct = Math.max(5, Math.min(40, Math.round(params.discountPct)));
	const safeDays = Math.max(1, Math.min(180, Math.round(params.validDays)));
	const nowMs = params.nowMs ?? Date.now();
	const expDate = new Date(nowMs + safeDays * 86_400_000);
	const yyyy = expDate.getUTCFullYear();
	const mm = String(expDate.getUTCMonth() + 1).padStart(2, "0");
	const dd = String(expDate.getUTCDate()).padStart(2, "0");
	const expYyyymmdd = `${yyyy}${mm}${dd}`;
	const cleanNonce = (params.nonce ?? crypto.randomBytes(2).toString("hex"))
		.toUpperCase()
		.replace(/[^A-Z0-9]/g, "")
		.padEnd(4, "X")
		.slice(0, 4);
	const discountStr = String(safePct).padStart(2, "0");
	const payload = `GRKREF-${discountStr}-${expYyyymmdd}-${cleanNonce}`;
	const sigHex = crypto
		.createHmac("sha256", secret)
		.update(payload)
		.digest("hex")
		.slice(0, 10)
		.toUpperCase();
	const couponCode = `${payload}-${sigHex}`;
	const expiresOn = `${yyyy}-${mm}-${dd}`;
	const partnerLabel = (params.partnerLabel ?? "Executive Partner").trim().slice(0, 80);

	if (!params.secretOverride) {
		try {
			await db.insert(aiAuditLogs).values({
				agentType: "clara_cbo_agent",
				agentAction: "gurukul_referral_coupon_issued",
				userId: params.actorId ?? "clara-cbo-executive",
				entityType: "gurukul_coupon",
				entityId: couponCode,
				inputContext: { discountPct: safePct, validDays: safeDays, partnerLabel },
				outputSummary: `Minted signed Gurukul referral coupon ${couponCode} (${safePct}% OFF until ${expiresOn}) for "${partnerLabel}".`,
				approvalStatus: "approved",
				confidenceScore: 1.0,
				modelVersion: AQS_ENGINE_VERSION,
				status: "success",
			});
		} catch {
			// Non-fatal
		}
	}

	return { ok: true, couponCode, discountPct: safePct, expiresOn, partnerLabel };
}

/**
 * Purpose: 1-click Executive Desk rollback of a Gurukul SOP amendment via authenticated proxy call.
 * Inputs: `amendmentId` numeric ID, `adminUserId` string.
 * Outputs: `{ ok, data?, reason? }`.
 * Edge cases: Gracefully reports missing key or HTTP failures without throwing.
 */
export async function rollbackGurukulExecutiveSopAmendment(
	amendmentId: number,
	adminUserId = "admin",
): Promise<{ ok: boolean; data?: unknown; reason?: string }> {
	const apiKey = process.env.GURUKUL_PUBLISHER_API_KEY?.trim();
	if (!apiKey) {
		return {
			ok: false,
			reason: "GURUKUL_PUBLISHER_API_KEY is not configured in FintekPro environment.",
		};
	}
	const endpoint = `${getGurukulApiBaseUrl()}/api/gurukul/queue/executive-sop/rollback/${amendmentId}`;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 8000);
	try {
		const res = await fetch(endpoint, {
			method: "POST",
			headers: { "X-Gurukul-Publisher-Key": apiKey },
			signal: controller.signal,
		});
		const json = (await res.json().catch(() => ({}))) as {
			success?: boolean;
			data?: unknown;
			error?: { message?: string };
		};
		if (!res.ok || !json.success) {
			return {
				ok: false,
				reason: json.error?.message || `Gurukul rollback returned HTTP ${res.status}`,
			};
		}

		try {
			await db.insert(aiAuditLogs).values({
				agentType: "clara_cbo_agent",
				agentAction: "gurukul_sop_amendment_rolled_back",
				userId: adminUserId,
				entityType: "gurukul_sop_amendment",
				entityId: String(amendmentId),
				inputContext: { amendmentId },
				outputSummary: `Rolled back Gurukul SOP amendment #${amendmentId} by ${adminUserId}.`,
				approvalStatus: "rejected",
				approvingAdmin: adminUserId,
				confidenceScore: 1.0,
				modelVersion: AQS_ENGINE_VERSION,
				status: "success",
			});
		} catch {
			// Non-fatal
		}
		return { ok: true, data: json.data };
	} catch (err) {
		return {
			ok: false,
			reason: err instanceof Error ? err.message : "Failed to reach Gurukul rollback endpoint",
		};
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Purpose: Poll standalone UpRank's zero-PII aggregate executive telemetry endpoint over HTTPS without breaking the compliance ring-fence.
 * Inputs: Reads `process.env.UPRANK_TELEMETRY_URL` (defaults to https://uprank.fintekpro.com/api/academy/executive-telemetry).
 * Outputs: UprankFederatedTelemetry with graceful self-healing fallback on network timeout.
 * Edge cases: Hard 3.5-second abort timeout so Executive Desk latency is never degraded; zero PII transferred.
 */
export async function fetchUprankExecutiveTelemetry(): Promise<UprankFederatedTelemetry> {
	const url =
		process.env.UPRANK_TELEMETRY_URL?.trim() ||
		"https://uprank.fintekpro.com/api/academy/executive-telemetry";
	const fallback: UprankFederatedTelemetry = {
		reachable: false,
		engine_version: "uprank-caps-v1.0.0",
		asset: "uprank-ce",
		domain: "uprank.fintekpro.com",
		youtubeChannel: "@uprankbyfintekpro",
		dbStatus: "unknown",
		catalog: {
			totalTracks: 0,
			totalQuestions: 0,
			totalYoutubeVideos: 0,
		},
		engagement: {
			learnersCount: 0,
			quizAttemptsCount: 0,
			certificatesIssued: 0,
			waitlistLeadsCount: 0,
		},
		revenue: {
			totalOrdersCreated: 0,
			paidOrdersCount: 0,
			failedOrdersCount: 0,
			grossRevenueInr: 0,
			netTaxableRevenueInr: 0,
			gstCollectedInr: 0,
			discountTotalInr: 0,
			conversionRatePct: 0,
			partner5CrCouponsCreated: 0,
			partner5CrCouponsRedeemed: 0,
			promoCouponsRedeemed: 0,
		},
		acceptability: {
			avgCapsScore: 0,
			flagshipTracksCount: 0,
			optimizeTracksCount: 0,
			repositionTracksCount: 0,
			topTracksByCaps: [],
			tracksNeedingOptimization: [],
			trackCapsMap: {},
		},
		trackConversionMap: {},
		compliance: {
			compliancePerimeter: "independent_non_regulated_ce",
			fintekproSsoDisabled: true,
			sebiAdvisoryRingFenced: true,
			zeroGcpVideoHosting: true,
			trademarkDisclaimersActive: true,
			gstCategory: "18% EdTech SaaS",
		},
	};

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 3500);
	try {
		const res = await fetch(url, { signal: controller.signal });
		if (!res.ok) return fallback;
		const json = (await res.json()) as { success?: boolean; data?: Partial<UprankFederatedTelemetry> };
		if (!json.success || !json.data) return fallback;
		return {
			...fallback,
			...json.data,
			reachable: true,
			catalog: { ...fallback.catalog, ...(json.data.catalog ?? {}) },
			engagement: { ...fallback.engagement, ...(json.data.engagement ?? {}) },
			revenue: { ...fallback.revenue, ...(json.data.revenue ?? {}) },
			acceptability: {
				...fallback.acceptability,
				...(json.data.acceptability ?? {}),
				trackCapsMap: json.data.acceptability?.trackCapsMap ?? {},
				topTracksByCaps: json.data.acceptability?.topTracksByCaps ?? [],
				tracksNeedingOptimization: json.data.acceptability?.tracksNeedingOptimization ?? [],
			},
			trackConversionMap: json.data.trackConversionMap ?? {},
			compliance: { ...fallback.compliance, ...(json.data.compliance ?? {}) },
		};
	} catch {
		return fallback;
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Purpose: Aggregate live YouTube audience telemetry, queue runway days, and recent Executive Desk SOP amendments.
 * Inputs: None.
 * Outputs: ExecutiveAcademySopSnapshot with deterministic AQS telemetry and runway flags.
 * Edge cases: Returns clean zero-state telemetry if academy_youtube_videos has no rows yet.
 */
export async function getAudienceQualitySnapshot(): Promise<ExecutiveAcademySopSnapshot> {
	const t0 = Date.now();
	const now = new Date();
	const activeParameters = await getActiveSopParameters();
	const [gurukul, uprank] = await Promise.all([
		fetchGurukulExecutiveTelemetry(),
		fetchUprankExecutiveTelemetry(),
	]);

	let allVideos: Array<typeof academyYoutubeVideos.$inferSelect> = [];
	let recentRows: Array<typeof academySopAmendments.$inferSelect> = [];

	try {
		allVideos = await db.select().from(academyYoutubeVideos);
		recentRows = await db
			.select()
			.from(academySopAmendments)
			.orderBy(desc(academySopAmendments.createdAt))
			.limit(15);
	} catch (err) {
		logger.warn("[ExecutiveSopGovernance] Failed reading YouTube/SOP tables, returning safe defaults", {
			event: "EXECUTIVE_SOP_SNAPSHOT_FALLBACK",
			error: err instanceof Error ? err.message : String(err),
			status: "degraded",
		});
	}

	const published = allVideos.filter((v) => v.status === "published");
	const queued = allVideos.filter((v) => v.status === "queued");

	// Compute scheduled runway per tier from future scheduledPublishAt timestamps
	const maxScheduleFor = (kind: string): number => {
		const futureMs = published
			.filter((v) => v.kind === kind && v.scheduledPublishAt && v.scheduledPublishAt.getTime() > now.getTime())
			.map((v) => v.scheduledPublishAt!.getTime());
		if (futureMs.length === 0) return 0;
		return Math.max(0, Math.round((Math.max(...futureMs) - now.getTime()) / 86_400_000));
	};

	const shortsRunwayDays = maxScheduleFor("short");
	const mainRunwayDays = maxScheduleFor("main");
	const marathonRunwayWeeks = Math.round(maxScheduleFor("marathon") / 7);
	const runwayLow = (shortsRunwayDays < 5 || mainRunwayDays < 5) && queued.length === 0;

	// Live public videos (either no future scheduledPublishAt or already past scheduledPublishAt)
	const liveVideos = published.filter(
		(v) => !v.scheduledPublishAt || v.scheduledPublishAt.getTime() <= now.getTime(),
	);

	let aqsSum = 0;
	let aqsCount = 0;
	let mainViewSum = 0;
	let mainVpdSum = 0;
	let mainCount = 0;
	let shortViewSum = 0;
	let shortVpdSum = 0;
	let shortCount = 0;
	let practiceAqsSum = 0;
	let practiceCount = 0;
	let conceptAqsSum = 0;
	let conceptCount = 0;
	let ctrSum = 0;
	let ctrCount = 0;
	let avdSum = 0;
	let avdCount = 0;
	const trackSums: Record<string, { sum: number; count: number }> = {};

	for (const v of liveVideos) {
		const liveAt = v.scheduledPublishAt ?? v.publishedAt ?? v.createdAt;
		const hoursSinceLive = Math.max(1, (now.getTime() - liveAt.getTime()) / 3_600_000);
		const computed =
			typeof v.aqsScore === "number"
				? v.aqsScore
				: computeAudienceQualityScore({
						viewsCount: v.viewsCount ?? 0,
						likesCount: v.likesCount ?? 0,
						commentsCount: v.commentsCount ?? 0,
						avgViewPct: v.avgViewPct,
						ctrPct: typeof v.ctrPct === "number" ? v.ctrPct / 10 : null,
						hoursSinceLive,
						kind: v.kind,
						academyConversionRatePct: uprank.reachable
							? (uprank.trackConversionMap[v.trackSlug] ??
								(uprank.revenue.totalOrdersCreated > 0 ? uprank.revenue.conversionRatePct : null))
							: null,
					}).aqsScore;

		aqsSum += computed;
		aqsCount++;

		const viewsPerDay = (v.viewsCount ?? 0) / Math.max(0.25, hoursSinceLive / 24);
		if (v.kind === "short") {
			shortViewSum += v.viewsCount ?? 0;
			shortVpdSum += viewsPerDay;
			shortCount++;
		} else if (v.kind === "main") {
			mainViewSum += v.viewsCount ?? 0;
			mainVpdSum += viewsPerDay;
			mainCount++;
			if (/practice/i.test(v.videoKey) || /practice with me/i.test(v.title)) {
				practiceAqsSum += computed;
				practiceCount++;
			} else {
				conceptAqsSum += computed;
				conceptCount++;
			}
		}

		if (typeof v.ctrPct === "number") {
			ctrSum += v.ctrPct / 10;
			ctrCount++;
		}
		if (typeof v.avgViewPct === "number") {
			avdSum += v.avgViewPct;
			avdCount++;
		}
		if (!trackSums[v.trackSlug]) {
			trackSums[v.trackSlug] = { sum: 0, count: 0 };
		}
		trackSums[v.trackSlug].sum += computed;
		trackSums[v.trackSlug].count += 1;
	}

	const trackAvgAqs: Record<string, number> = {};
	let topTrackSlug: string | null = null;
	let topTrackScore = -1;
	for (const [slug, stats] of Object.entries(trackSums)) {
		const avg = Math.round(stats.sum / Math.max(1, stats.count));
		trackAvgAqs[slug] = avg;
		if (avg > topTrackScore) {
			topTrackScore = avg;
			topTrackSlug = slug;
		}
	}

	const telemetry: ChannelTelemetrySummary = {
		totalPublished: published.length,
		scoredVideos: aqsCount,
		avgAqsScore: aqsCount > 0 ? Math.round(aqsSum / aqsCount) : 0,
		avgMainViews: mainCount > 0 ? Math.round(mainViewSum / mainCount) : 0,
		avgShortViews: shortCount > 0 ? Math.round(shortViewSum / shortCount) : 0,
		avgMainViewsPerDay: mainCount > 0 ? Number((mainVpdSum / mainCount).toFixed(2)) : 0,
		avgShortViewsPerDay: shortCount > 0 ? Number((shortVpdSum / shortCount).toFixed(2)) : 0,
		avgPracticeAqs: practiceCount > 0 ? Math.round(practiceAqsSum / practiceCount) : null,
		avgConceptAqs: conceptCount > 0 ? Math.round(conceptAqsSum / conceptCount) : null,
		avgCtrPct: ctrCount > 0 ? Number((ctrSum / ctrCount).toFixed(2)) : null,
		avgViewPct: avdCount > 0 ? Math.round(avdSum / avdCount) : null,
		topTrackSlug,
		trackAvgAqs,
		trackCapsScores:
			uprank.reachable && Object.keys(uprank.acceptability.trackCapsMap).length > 0
				? uprank.acceptability.trackCapsMap
				: undefined,
	};

	logger.info("[ExecutiveSopGovernance] Audience quality snapshot built", {
		event: "EXECUTIVE_SOP_SNAPSHOT_BUILT",
		latency_ms: Date.now() - t0,
		scoredVideos: aqsCount,
		avgAqsScore: telemetry.avgAqsScore,
		runwayLow,
		status: "ok",
	});

	return {
		engine_version: AQS_ENGINE_VERSION,
		sop_version: CURRENT_SOP_VERSION,
		calculation_timestamp: now.toISOString(),
		activeParameters,
		telemetry,
		runway: {
			queuedTotal: queued.length,
			shortsRunwayDays,
			mainRunwayDays,
			marathonRunwayWeeks,
			runwayLow,
		},
		gurukul,
		uprank,
		recentAmendments: recentRows.map((r) => ({
			id: r.id,
			sopVersion: r.sopVersion,
			parameterKey: r.parameterKey,
			previousValue: r.previousValue,
			proposedValue: r.proposedValue,
			rationale: r.rationale,
			aqsScore: r.aqsScore,
			zone: r.zone,
			proposedByDesk: r.proposedByDesk,
			ccoVetoPassed: r.ccoVetoPassed,
			ccoVetoReason: r.ccoVetoReason,
			status: r.status,
			appliedAt: r.appliedAt ? r.appliedAt.toISOString() : null,
			createdAt: r.createdAt.toISOString(),
		})),
	};
}

/**
 * Purpose: Validate a proposed SOP amendment via the Clara-CCO Veto Firewall, persist it in PostgreSQL, and auto-apply if Green-Zone compliant.
 * Inputs: SopAmendmentProposal, actorId string, source ('api' | 'system' | 'cron').
 * Outputs: Persisted amendment record plus CCO veto evaluation result.
 * Edge cases: Hard-vetoes Red-Zone violations and records them in audit logs without applying.
 */
export async function applyExecutiveSopAmendment(
	proposal: SopAmendmentProposal,
	actorId = "clara-cbo-autonomous",
	source: "api" | "system" | "cron" = "system",
) {
	const t0 = Date.now();
	const ccoCheck = evaluateSopAmendmentCompliance(proposal);
	const now = new Date();

	const [inserted] = await db
		.insert(academySopAmendments)
		.values({
			sopVersion: CURRENT_SOP_VERSION,
			parameterKey: proposal.parameterKey,
			previousValue: proposal.previousValue,
			proposedValue: proposal.proposedValue,
			rationale: proposal.rationale,
			evidenceMetricsJson: proposal.evidenceMetrics ?? {},
			aqsScore: proposal.aqsScore ?? null,
			zone: ccoCheck.zone,
			proposedByDesk: proposal.proposedByDesk,
			ccoVetoPassed: ccoCheck.allowed,
			ccoVetoReason: ccoCheck.vetoReason,
			status: ccoCheck.status,
			appliedAt: ccoCheck.allowed ? now : null,
			createdAt: now,
			updatedAt: now,
			source,
		})
		.returning();

	try {
		await db.insert(aiAuditLogs).values({
			agentType: `clara_${proposal.proposedByDesk}_agent`,
			agentAction: ccoCheck.allowed ? "sop_amendment_auto_applied" : `sop_amendment_${ccoCheck.status}`,
			userId: actorId,
			entityType: "academy_sop_amendment",
			entityId: String(inserted.id),
			inputContext: {
				parameterKey: proposal.parameterKey,
				previousValue: proposal.previousValue,
				proposedValue: proposal.proposedValue,
				evidenceMetrics: proposal.evidenceMetrics ?? {},
			},
			outputSummary: ccoCheck.allowed
				? `Clara-${proposal.proposedByDesk.toUpperCase()} autonomously modified Green-Zone SOP "${proposal.parameterKey}" -> ${JSON.stringify(proposal.proposedValue)} (Clara-CCO Veto Gate PASSED). Rationale: ${proposal.rationale}`
				: `Blocked SOP modification "${proposal.parameterKey}": ${ccoCheck.vetoReason}`,
			approvalStatus: ccoCheck.allowed ? "approved" : ccoCheck.status === "vetoed" ? "rejected" : "pending",
			confidenceScore: 0.96,
			modelVersion: AQS_ENGINE_VERSION,
			status: ccoCheck.allowed ? "success" : "blocked",
		});
	} catch {
		// Non-fatal if audit table is temporarily busy
	}

	logger.info("[ExecutiveSopGovernance] Processed Executive Desk SOP amendment", {
		event: "EXECUTIVE_SOP_AMENDMENT_PROCESSED",
		amendmentId: inserted.id,
		parameterKey: proposal.parameterKey,
		zone: ccoCheck.zone,
		status: ccoCheck.status,
		ccoVetoPassed: ccoCheck.allowed,
		latency_ms: Date.now() - t0,
	});

	return {
		amendment: inserted,
		ccoEvaluation: ccoCheck,
	};
}

/**
 * Purpose: Run Clara-CBO's autonomous audience-taste evaluation cycle and auto-apply any Green-Zone SOP upgrades cleared by Clara-CCO.
 * Inputs: `triggeredBy` actor string and `source` ('api' | 'system' | 'cron').
 * Outputs: Summary of evaluated metrics, applied amendments, and any CCO vetoes.
 * Edge cases: Skips cleanly if insufficient scored videos (<3) or if all parameters are already optimal.
 */
export async function runCboAudienceEvolutionCycle(
	triggeredBy = "system:cbo-evolution",
	source: "api" | "system" | "cron" = "system",
) {
	const snapshot = await getAudienceQualitySnapshot();
	const proposals = recommendExecutiveSopEvolutions(snapshot.telemetry, snapshot.activeParameters);

	const applied: Array<{ id: number; parameterKey: string; proposedValue: unknown; rationale: string }> = [];
	const blocked: Array<{ id: number; parameterKey: string; reason: string | null }> = [];

	for (const p of proposals) {
		const res = await applyExecutiveSopAmendment(p, triggeredBy, source);
		if (res.ccoEvaluation.allowed) {
			applied.push({
				id: res.amendment.id,
				parameterKey: p.parameterKey,
				proposedValue: p.proposedValue,
				rationale: p.rationale,
			});
		} else {
			blocked.push({
				id: res.amendment.id,
				parameterKey: p.parameterKey,
				reason: res.ccoEvaluation.vetoReason,
			});
		}
	}

	return {
		engine_version: AQS_ENGINE_VERSION,
		sop_version: CURRENT_SOP_VERSION,
		calculation_timestamp: new Date().toISOString(),
		telemetry: snapshot.telemetry,
		runway: snapshot.runway,
		evaluatedProposals: proposals.length,
		appliedAmendments: applied,
		blockedAmendments: blocked,
	};
}

/**
 * Purpose: 1-click Executive Desk rollback of a previously applied SOP amendment.
 * Inputs: `amendmentId` number and `adminUserId` string.
 * Outputs: Updated amendment row or null if not found.
 * Edge cases: Idempotent if already rolled back.
 */
export async function rollbackSopAmendment(amendmentId: number, adminUserId: string) {
	const now = new Date();
	const [updated] = await db
		.update(academySopAmendments)
		.set({
			status: "rolled_back",
			rolledBackAt: now,
			rolledBackBy: adminUserId,
			updatedAt: now,
		})
		.where(eq(academySopAmendments.id, amendmentId))
		.returning();

	if (!updated) return null;

	try {
		await db.insert(aiAuditLogs).values({
			agentType: "clara_cbo_agent",
			agentAction: "sop_amendment_rolled_back",
			userId: adminUserId,
			entityType: "academy_sop_amendment",
			entityId: String(amendmentId),
			inputContext: { amendmentId, parameterKey: updated.parameterKey },
			outputSummary: `Rolled back SOP amendment #${amendmentId} (${updated.parameterKey}) by ${adminUserId}.`,
			approvalStatus: "rejected",
			approvingAdmin: adminUserId,
			confidenceScore: 1.0,
			modelVersion: AQS_ENGINE_VERSION,
			status: "success",
		});
	} catch {
		// Non-fatal
	}

	return updated;
}
