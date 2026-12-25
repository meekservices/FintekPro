#!/usr/bin/env ts-node
/**
 * Cloud Run Job: fintekpro-youtube-publisher
 *
 * Autonomous Sleep-Proof YouTube Publisher (YT-SOP v3.0.0 — Option 2: invideo Space + Cloud Run Job).
 * Streams queued .mp4 masters directly from signed invideo CloudFront CDN URLs to YouTube Data API v3,
 * schedules peak-hour IST drip publishing (08:00 / 13:15 / 19:30 IST), attaches custom thumbnails &
 * soft .srt captions, and records live YouTube IDs into PostgreSQL `academy_youtube_videos` so
 * `uprank.fintekpro.com` updates automatically with zero code redeploys.
 *
 * Compliance (FintekPro GCR v1.0 + YT-SOP v3.0.0):
 *   - Distributed lock prevents overlapping executions (Rule 4)
 *   - Zero GCP video hosting (streams invideo CDN -> YouTube directly; never persists .mp4 to disk/GCS)
 *   - Enforces <= 6 uploads per rolling 24h window via PostgreSQL telemetry
 *   - >= 8.5s thumbnail API pacing & max-3 exponential backoff retries
 *   - Structured JSON observability logs with latency_ms & status; zero secrets logged
 *
 * @module jobs/youtube-publisher
 */

import { and, asc, count, eq, gt, isNotNull, or, sql } from "drizzle-orm";
import { academyYoutubeVideos } from "@shared/schema";
import { db } from "../server/db";
import { logger } from "../server/logger";
import { withDistributedLock } from "../server/utils/distributed-lock";
import {
	computeAudienceQualityScore,
	type ActiveGreenZoneSopParameters,
} from "../server/core/academy-audience-quality-engine";
import {
	fetchUprankExecutiveTelemetry,
	getActiveSopParameters,
	runCboAudienceEvolutionCycle,
} from "../server/services/executive-sop-governance-service";

const JOB_NAME = "fintekpro-youtube-publisher";
const VERSION = "1.4.0";
const UPRANK_CHANNEL_ID = "UCmYaciIu5DxAZ5w0ydgjomg";
// Separate GCP OAuth project (fintekpro) has 100 video_insert/day + 10,000 general units/day (~500/chapter, 0/short).
// 15/day safely maximizes full Academy quota while respecting YouTube channel upload limits (auto-stops on uploadLimitExceeded).
const MAX_UPLOADS_PER_DAY = Number(process.env.YT_MAX_UPLOADS_PER_DAY || 15);
const THUMB_PACING_MS = 8500;

/**
 * Computes the exact start of the current YouTube Data API v3 daily quota window:
 * midnight (00:00:00) America/Los_Angeles (PST = 13:30 IST, PDT = 12:30 IST).
 * Eliminates rolling-24h drift so nightly 03:15 IST runs never collide with the previous day.
 */
function getYouTubeQuotaWindowStartUtc(now = new Date()): Date {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone: "America/Los_Angeles",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		timeZoneName: "shortOffset",
	}).formatToParts(now);
	const year = parts.find((p) => p.type === "year")?.value || String(now.getUTCFullYear());
	const month = parts.find((p) => p.type === "month")?.value || "01";
	const day = parts.find((p) => p.type === "day")?.value || "01";
	const tzName = parts.find((p) => p.type === "timeZoneName")?.value || "GMT-8";
	const offMatch = /GMT([+-])(\d{1,2})(?::?(\d{2}))?/.exec(tzName);
	const sign = offMatch?.[1] || "-";
	const hh = String(offMatch?.[2] || "8").padStart(2, "0");
	const mm = String(offMatch?.[3] || "0").padStart(2, "0");
	return new Date(`${year}-${month}-${day}T00:00:00${sign}${hh}:${mm}`);
}

/**
 * Ensures the academy_youtube_videos table exists idempotently before querying.
 */
async function ensureQueueTable(): Promise<void> {
	await db.execute(sql`
		CREATE TABLE IF NOT EXISTS academy_youtube_videos (
			id SERIAL PRIMARY KEY,
			pack_id VARCHAR(64) NOT NULL,
			track_slug VARCHAR(48) NOT NULL,
			course_id VARCHAR(64) NOT NULL,
			video_key VARCHAR(96) NOT NULL,
			kind VARCHAR(16) NOT NULL DEFAULT 'main',
			sort_order INTEGER NOT NULL DEFAULT 0,
			badge VARCHAR(48) NOT NULL DEFAULT '2024 REGS',
			duration_label VARCHAR(16) NOT NULL DEFAULT '2:00',
			title VARCHAR(160) NOT NULL,
			description TEXT NOT NULL,
			tags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
			playlist_title VARCHAR(180),
			playlist_description TEXT,
			playlist_id VARCHAR(64),
			invideo_project_url TEXT,
			invideo_sequence_url TEXT,
			media_download_url TEXT,
			media_url_expires_at TIMESTAMPTZ,
			thumbnail_base64 TEXT,
			srt_content TEXT,
			schedule_ist_peak BOOLEAN NOT NULL DEFAULT TRUE,
			status VARCHAR(24) NOT NULL DEFAULT 'queued',
			youtube_video_id VARCHAR(32),
			scheduled_publish_at TIMESTAMPTZ,
			published_at TIMESTAMPTZ,
			invideo_archived BOOLEAN NOT NULL DEFAULT FALSE,
			retry_count INTEGER NOT NULL DEFAULT 0,
			last_error TEXT,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			source VARCHAR(16) NOT NULL DEFAULT 'system'
		)
	`);
}

/**
 * HTTP fetch with max 3 attempts and exponential backoff (GCR v1.0 Self-Healing).
 * Inputs: url, RequestInit, maxAttempts
 * Outputs: Response
 */
async function fetchWithRetry(
	url: string,
	opts: RequestInit,
	maxAttempts = 3,
): Promise<Response> {
	let lastErr: unknown;
	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		try {
			return await fetch(url, opts);
		} catch (err) {
			lastErr = err;
			if (attempt < maxAttempts) {
				await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
			}
		}
	}
	throw lastErr;
}

/**
 * Computes the next Growth Cadence IST publishAt UTC ISO timestamp (YT-SOP v3.0.0):
 * - main (16:9 long-form): 1 video/day at 19:30 IST (Evening Study Prime-Time — zero CTR cannibalization)
 * - short (9:16 vertical): 2 Shorts/day at 08:00 IST (Morning Commute) & 13:15 IST (Lunch Break)
 * - marathon (11-22 min one-shot): Sunday 11:00 IST (Weekend Revision Anchor)
 *
 * Inputs: kind ('main' | 'short' | 'marathon'), slotIdx (0-based), minStartUtcMs (optional floor to prevent collisions)
 * Outputs: UTC ISO string
 */
function computeGrowthCadencePublishAt(
	kind: string,
	slotIdx: number,
	minStartUtcMs = Date.now(),
	activeSop?: ActiveGreenZoneSopParameters,
): string {
	const istOffsetMs = 5.5 * 3600 * 1000;
	const floorUtcMs = Math.max(Date.now() + 25 * 60 * 1000, minStartUtcMs + 60 * 60 * 1000);
	const startIst = new Date(floorUtcMs + istOffsetMs);
	const candidates: string[] = [];

	const parseSlot = (hhmm: string, fallbackH: number, fallbackM: number) => {
		const m = /^(\d{2}):(\d{2})$/.exec(hhmm || "");
		return m ? { h: Number(m[1]), m: Number(m[2]) } : { h: fallbackH, m: fallbackM };
	};

	if (kind === "marathon") {
		// Next Sundays at 11:00 IST
		for (let dayOffset = 0; dayOffset <= 45; dayOffset++) {
			const dIst = new Date(
				Date.UTC(
					startIst.getUTCFullYear(),
					startIst.getUTCMonth(),
					startIst.getUTCDate() + dayOffset,
					11,
					0,
					0,
				),
			);
			if (dIst.getUTCDay() !== 0) continue; // Sunday only
			const utcMs = dIst.getTime() - istOffsetMs;
			if (utcMs > floorUtcMs) candidates.push(new Date(utcMs).toISOString());
		}
	} else if (kind === "short") {
		// Dynamic Shorts slots governed by Clara-CBO Green-Zone SOP (default 2/day: 08:00 & 13:15 IST)
		const defaultShortSlots = [
			{ h: 8, m: 0 },
			{ h: 13, m: 15 },
			{ h: 17, m: 30 },
			{ h: 21, m: 0 },
		];
		const configuredSlots =
			activeSop?.peak_short_slots_ist?.length
				? activeSop.peak_short_slots_ist.map((s) => parseSlot(s, 8, 0))
				: defaultShortSlots.slice(0, activeSop?.shorts_per_day ?? 2);
		const targetCount = Math.max(1, Math.min(4, activeSop?.shorts_per_day ?? configuredSlots.length));
		const shortSlots = [...configuredSlots];
		for (const extra of defaultShortSlots) {
			if (shortSlots.length >= targetCount) break;
			if (!shortSlots.some((s) => s.h === extra.h && s.m === extra.m)) {
				shortSlots.push(extra);
			}
		}
		const activeShortSlots = shortSlots.slice(0, targetCount);

		for (let dayOffset = 0; dayOffset <= 20; dayOffset++) {
			for (const s of activeShortSlots) {
				const dIst = new Date(
					Date.UTC(
						startIst.getUTCFullYear(),
						startIst.getUTCMonth(),
						startIst.getUTCDate() + dayOffset,
						s.h,
						s.m,
						0,
					),
				);
				const utcMs = dIst.getTime() - istOffsetMs;
				if (utcMs > floorUtcMs) candidates.push(new Date(utcMs).toISOString());
			}
		}
	} else {
		// 1 Long-Form/day at Clara-CBO governed peak IST slot (default 19:30 IST)
		const mainSlot = parseSlot(activeSop?.peak_main_slot_ist || "19:30", 19, 30);
		for (let dayOffset = 0; dayOffset <= 30; dayOffset++) {
			const dIst = new Date(
				Date.UTC(
					startIst.getUTCFullYear(),
					startIst.getUTCMonth(),
					startIst.getUTCDate() + dayOffset,
					mainSlot.h,
					mainSlot.m,
					0,
				),
			);
			const utcMs = dIst.getTime() - istOffsetMs;
			if (utcMs > floorUtcMs) candidates.push(new Date(utcMs).toISOString());
		}
	}
	return candidates[slotIdx] || candidates[0];
}

function parseIsoDurationSec(iso: string | undefined): number {
	if (!iso) return 0;
	const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(iso);
	if (!m) return 0;
	return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

function formatDurationLabel(totalSec: number): string {
	const safe = Math.max(1, Math.floor(totalSec));
	const h = Math.floor(safe / 3600);
	const m = Math.floor((safe % 3600) / 60);
	const s = safe % 60;
	if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
	return `${m}:${String(s).padStart(2, "0")}`;
}

function inferTrackSlugFromMetadata(title: string, description: string): string {
	const text = `${title} ${description}`.toLowerCase();
	if (/\b(ce\/cpe|continuing education|cpe|cpd|icai|icsi|icmai|schedule fa|lrs|pmla|cscrf|lodr|gst)\b/.test(text)) {
		return "ce";
	}
	if (/\b(irdai|ic-38|ic38|posp|bqp|insurance)\b/.test(text)) return "irdai";
	if (/\b(cfp|fpsb)\b/.test(text)) return "cfp";
	if (/\b(frm|garp)\b/.test(text)) return "frm";
	if (/\b(cfa)\b/.test(text)) return "cfa";
	if (/\b(jaiib|caiib|iibf)\b/.test(text)) return "jaiib";
	if (/\b(ibbi|insolvency)\b/.test(text)) return "ibbi";
	return "nism";
}

function inferVideoKind(title: string, durationSec: number): "short" | "marathon" | "main" {
	if (durationSec > 0 && durationSec <= 75) return "short";
	if (/#shorts?\b/i.test(title)) return "short";
	if (durationSec >= 600 || /\b(marathon|one[- ]?shot)\b/i.test(title)) return "marathon";
	return "main";
}

/**
 * Discovers active public & scheduled-private uploads on @uprankbyfintekpro and backfills
 * missing rows into `academy_youtube_videos` idempotently so nightly AQS scoring covers
 * 100% of channel videos (including CLI/Studio uploads). Enforces Dual-Channel Firewall.
 */
async function discoverAndBackfillChannelUploads(token: string): Promise<number> {
	const t0 = Date.now();
	try {
		const chRes = await fetchWithRetry(
			"https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true",
			{ headers: { Authorization: `Bearer ${token}` } },
		);
		if (!chRes.ok) {
			logger.warn(`[${JOB_NAME}] Backfill skipped — channels lookup failed (${chRes.status})`, {
				event: "YT_CHANNEL_BACKFILL_SKIP",
				status: "degraded",
			});
			return 0;
		}
		const chData = (await chRes.json()) as {
			items?: Array<{ id?: string; contentDetails?: { relatedPlaylists?: { uploads?: string } } }>;
		};
		const ch = chData.items?.[0];
		if (!ch?.id || ch.id !== UPRANK_CHANNEL_ID) {
			logger.warn(`[${JOB_NAME}] Dual-Channel Firewall blocked backfill for unexpected channel`, {
				event: "YT_DUAL_CHANNEL_FIREWALL_BLOCK",
				expectedChannelId: UPRANK_CHANNEL_ID,
				actualChannelId: ch?.id ?? null,
				status: "blocked",
			});
			return 0;
		}
		const uploadsPlaylistId = ch.contentDetails?.relatedPlaylists?.uploads;
		if (!uploadsPlaylistId) return 0;

		const allIds: string[] = [];
		let pageToken: string | undefined;
		for (let page = 0; page < 6; page++) {
			const pageUrl =
				`https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&playlistId=${encodeURIComponent(uploadsPlaylistId)}&maxResults=50` +
				(pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
			const pRes = await fetchWithRetry(pageUrl, {
				headers: { Authorization: `Bearer ${token}` },
			});
			if (!pRes.ok) break;
			const pJson = (await pRes.json()) as {
				items?: Array<{ contentDetails?: { videoId?: string } }>;
				nextPageToken?: string;
			};
			for (const item of pJson.items || []) {
				const vid = item.contentDetails?.videoId;
				if (vid) allIds.push(vid);
			}
			if (!pJson.nextPageToken) break;
			pageToken = pJson.nextPageToken;
		}

		const existingRows = await db
			.select({ youtubeVideoId: academyYoutubeVideos.youtubeVideoId })
			.from(academyYoutubeVideos)
			.where(isNotNull(academyYoutubeVideos.youtubeVideoId));
		const existingSet = new Set(existingRows.map((r) => r.youtubeVideoId).filter(Boolean));
		const missingIds = [...new Set(allIds)].filter((id) => !existingSet.has(id));

		let insertedCount = 0;
		const now = new Date();
		for (let i = 0; i < missingIds.length; i += 50) {
			const batchIds = missingIds.slice(i, i + 50);
			const vRes = await fetchWithRetry(
				`https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,status,statistics&id=${encodeURIComponent(batchIds.join(","))}`,
				{ headers: { Authorization: `Bearer ${token}` } },
			);
			if (!vRes.ok) continue;
			const vJson = (await vRes.json()) as {
				items?: Array<{
					id: string;
					snippet?: {
						title?: string;
						description?: string;
						tags?: string[];
						publishedAt?: string;
					};
					contentDetails?: { duration?: string };
					status?: { privacyStatus?: string; publishAt?: string };
					statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
				}>;
			};

			for (const v of vJson.items || []) {
				const privacy = v.status?.privacyStatus;
				const scheduledIso = v.status?.publishAt;
				const isActive = privacy === "public" || (privacy === "private" && Boolean(scheduledIso));
				if (!isActive) continue;

				const title = (v.snippet?.title || "UpRank Video").slice(0, 160);
				const description = v.snippet?.description || "";
				const durSec = parseIsoDurationSec(v.contentDetails?.duration);
				const kind = inferVideoKind(title, durSec);
				const trackSlug = inferTrackSlugFromMetadata(title, description);
				const commentsCount = Number(v.statistics?.commentCount || 0);

				await db
					.insert(academyYoutubeVideos)
					.values({
						packId: "channel-backfill",
						trackSlug,
						courseId: `${trackSlug}-channel`,
						videoKey: `yt-${v.id}`,
						kind,
						sortOrder: 900,
						badge: trackSlug.toUpperCase(),
						durationLabel: durSec > 0 ? formatDurationLabel(durSec) : "2:00",
						title,
						description,
						tagsJson: Array.isArray(v.snippet?.tags) ? v.snippet!.tags! : [],
						status: "published",
						youtubeVideoId: v.id,
						scheduledPublishAt: scheduledIso ? new Date(scheduledIso) : null,
						publishedAt: v.snippet?.publishedAt ? new Date(v.snippet.publishedAt) : now,
						viewsCount: Number(v.statistics?.viewCount || 0),
						likesCount: Number(v.statistics?.likeCount || 0),
						commentsCount,
						quizCommentPosted: commentsCount > 0,
						source: "cron",
					})
					.onConflictDoNothing();
				insertedCount++;
			}
		}

		logger.info(`[${JOB_NAME}] @uprankbyfintekpro channel upload discovery & backfill complete`, {
			event: "YT_CHANNEL_BACKFILL_COMPLETE",
			channelId: UPRANK_CHANNEL_ID,
			discoveredTotal: allIds.length,
			missingBeforeBackfill: missingIds.length,
			insertedCount,
			latency_ms: Date.now() - t0,
			status: "ok",
		});
		return insertedCount;
	} catch (err) {
		logger.warn(`[${JOB_NAME}] Channel upload backfill failed (non-fatal)`, {
			event: "YT_CHANNEL_BACKFILL_WARN",
			error: err instanceof Error ? err.message : String(err),
			latency_ms: Date.now() - t0,
			status: "degraded",
		});
		return 0;
	}
}

/**
 * Best-effort YouTube Analytics API fetch for per-video `averageViewPercentage` (AVD %).
 * Returns empty Map cleanly if the OAuth token lacks `yt-analytics.readonly` scope.
 */
async function fetchYouTubeAnalyticsAvdMap(token: string): Promise<Map<string, number>> {
	const avdMap = new Map<string, number>();
	try {
		const endDate = new Date().toISOString().slice(0, 10);
		const url =
			`https://youtubeanalytics.googleapis.com/v2/reports` +
			`?ids=channel==${UPRANK_CHANNEL_ID}` +
			`&startDate=2024-01-01&endDate=${endDate}` +
			`&metrics=views,averageViewPercentage&dimensions=video&maxResults=200&sort=-views`;
		const res = await fetchWithRetry(
			url,
			{ headers: { Authorization: `Bearer ${token}` } },
			2,
		);
		if (!res.ok) return avdMap;
		const json = (await res.json()) as {
			columnHeaders?: Array<{ name?: string }>;
			rows?: Array<Array<string | number>>;
		};
		const headers = (json.columnHeaders || []).map((h) => h.name);
		const vidIdx = headers.indexOf("video");
		const avdIdx = headers.indexOf("averageViewPercentage");
		if (vidIdx === -1 || avdIdx === -1) return avdMap;
		for (const row of json.rows || []) {
			const vid = String(row[vidIdx] || "");
			const avd = Number(row[avdIdx]);
			if (vid && Number.isFinite(avd) && avd >= 0) {
				avdMap.set(vid, Math.min(100, Math.round(avd)));
			}
		}
	} catch {
		// Graceful fallback to deterministic retention proxy
	}
	return avdMap;
}

/**
 * YT-SOP v3.6.0 Post-Publish Autonomous Telemetry, Full-Channel Backfill, Quiz Seeding & Clara-CBO SOP Evolution Pass.
 * Discovers missing @uprankbyfintekpro uploads, syncs live YouTube statistics & optional AVD %,
 * fetches standalone UpRank CAPS/conversion telemetry, computes deterministic AQS scores,
 * seeds 1-Mark Exam Quiz comments on newly live videos (never duplicating), triggers Clara-CBO
 * profit-weighted Green-Zone SOP evolution (gated by Clara-CCO Veto Firewall), and emits runway alerts.
 */
async function runPostPublishTelemetryAndCboEvolution(token: string): Promise<void> {
	const passStart = Date.now();
	const now = new Date();
	try {
		// 0. Discover & backfill any CLI/Studio uploads on @uprankbyfintekpro
		const backfilledCount = await discoverAndBackfillChannelUploads(token);

		const [publishedRows, avdMap, uprankTelemetry] = await Promise.all([
			db
				.select()
				.from(academyYoutubeVideos)
				.where(
					and(
						eq(academyYoutubeVideos.status, "published"),
						isNotNull(academyYoutubeVideos.youtubeVideoId),
					),
				),
			fetchYouTubeAnalyticsAvdMap(token),
			fetchUprankExecutiveTelemetry(),
		]);

		const liveRows = publishedRows.filter(
			(r) => !r.scheduledPublishAt || r.scheduledPublishAt.getTime() <= now.getTime(),
		);

		// 1. Batch sync YouTube statistics (50 IDs per 1-unit API call) & recompute deterministic AQS
		let syncedCount = 0;
		const freshCommentsById = new Map<number, number>();
		for (let i = 0; i < liveRows.length; i += 50) {
			const batch = liveRows.slice(i, i + 50);
			const ids = batch.map((r) => r.youtubeVideoId!).join(",");
			const statsRes = await fetchWithRetry(
				`https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${encodeURIComponent(ids)}`,
				{ headers: { Authorization: `Bearer ${token}` } },
			);
			if (!statsRes.ok) continue;
			const payload = (await statsRes.json()) as {
				items?: Array<{
					id: string;
					statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
				}>;
			};
			const byId = new Map((payload.items || []).map((it) => [it.id, it.statistics]));

			for (const row of batch) {
				const st = byId.get(row.youtubeVideoId!);
				if (!st) continue;
				const viewsCount = Number(st.viewCount || 0);
				const likesCount = Number(st.likeCount || 0);
				const commentsCount = Number(st.commentCount || 0);
				freshCommentsById.set(row.id, commentsCount);
				const liveAt = row.scheduledPublishAt ?? row.publishedAt ?? row.createdAt;
				const hoursSinceLive = Math.max(1, (now.getTime() - liveAt.getTime()) / 3_600_000);
				const resolvedAvgViewPct = avdMap.get(row.youtubeVideoId!) ?? row.avgViewPct;
				const academyConversionRatePct = uprankTelemetry.reachable
					? (uprankTelemetry.trackConversionMap[row.trackSlug] ??
						(uprankTelemetry.revenue.totalOrdersCreated > 0
							? uprankTelemetry.revenue.conversionRatePct
							: null))
					: null;
				const aqs = computeAudienceQualityScore({
					viewsCount,
					likesCount,
					commentsCount,
					avgViewPct: resolvedAvgViewPct,
					ctrPct: typeof row.ctrPct === "number" ? row.ctrPct / 10 : null,
					hoursSinceLive,
					kind: row.kind,
					academyConversionRatePct,
				});

				await db
					.update(academyYoutubeVideos)
					.set({
						viewsCount,
						likesCount,
						commentsCount,
						...(typeof resolvedAvgViewPct === "number" ? { avgViewPct: resolvedAvgViewPct } : {}),
						aqsScore: aqs.aqsScore,
						telemetrySyncedAt: now,
						updatedAt: now,
					})
					.where(eq(academyYoutubeVideos.id, row.id));
				syncedCount++;
			}
		}

		// 2. Auto-seed 1-Mark Exam Quiz comments on up to 3 newly public videos per cycle (using fresh Step-1 counts!)
		let quizSeeded = 0;
		const needQuiz = liveRows
			.filter((r) => {
				const freshComments = freshCommentsById.get(r.id) ?? r.commentsCount ?? 0;
				return !r.quizCommentPosted && freshComments === 0;
			})
			.slice(0, 3);
		for (const row of needQuiz) {
			const trackUrl = `https://uprank.fintekpro.com/tracks/${row.trackSlug}`;
			const commentText =
				`1-Mark Exam Check (${row.badge}): Drop your score & toughest exam trap from "${row.title}" below! ` +
				`Practice 400+ free timed mocks & 1-page formula cheat sheets here: ${trackUrl}`;
			const cRes = await fetchWithRetry(
				"https://www.googleapis.com/youtube/v3/commentThreads?part=snippet",
				{
					method: "POST",
					headers: {
						Authorization: `Bearer ${token}`,
						"Content-Type": "application/json",
					},
					body: JSON.stringify({
						snippet: {
							videoId: row.youtubeVideoId,
							topLevelComment: { snippet: { textOriginal: commentText } },
						},
					}),
				},
			);
			if (cRes.ok) {
				await db
					.update(academyYoutubeVideos)
					.set({ quizCommentPosted: true, updatedAt: now })
					.where(eq(academyYoutubeVideos.id, row.id));
				quizSeeded++;
			}
		}

		// 3. Run Clara-CBO Autonomous SOP Evolution Cycle (gated by Clara-CCO Veto Firewall) & emit runway report
		const evolution = await runCboAudienceEvolutionCycle(`system:${JOB_NAME}`, "cron");
		logger.info(`[${JOB_NAME}] Post-publish AQS telemetry & Executive Desk SOP evolution complete`, {
			event: "YT_QUEUE_RUNWAY_REPORT",
			backfilledCount,
			syncedVideos: syncedCount,
			analyticsAvdRows: avdMap.size,
			uprankReachable: uprankTelemetry.reachable,
			uprankAvgCaps: uprankTelemetry.acceptability.avgCapsScore,
			quizCommentsSeeded: quizSeeded,
			avgAqsScore: evolution.telemetry.avgAqsScore,
			runway: evolution.runway,
			sopAmendmentsApplied: evolution.appliedAmendments.length,
			sopAmendmentsBlocked: evolution.blockedAmendments.length,
			latency_ms: Date.now() - passStart,
			status: "ok",
		});

		if (evolution.runway.runwayLow) {
			logger.warn(`[${JOB_NAME}] Scheduled YouTube queue runway below 5-day YT-SOP v3.6.0 SLA`, {
				event: "YT_QUEUE_RUNWAY_LOW",
				runway: evolution.runway,
				status: "alert",
			});
		}
	} catch (err) {
		logger.warn(`[${JOB_NAME}] Post-publish telemetry/evolution pass degraded (non-fatal)`, {
			event: "YT_POST_PUBLISH_PASS_WARN",
			error: err instanceof Error ? err.message : String(err),
			latency_ms: Date.now() - passStart,
			status: "degraded",
		});
	}
}

/**
 * Refreshes YouTube OAuth2 access token using GCP Secret Manager environment variables.
 * Outputs: Bearer access token string
 */
async function getYouTubeAccessToken(): Promise<string> {
	const clientId = process.env.YOUTUBE_CLIENT_ID;
	const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
	const refreshToken = process.env.YOUTUBE_REFRESH_TOKEN;
	if (!clientId || !clientSecret || !refreshToken) {
		throw new Error(
			"Missing YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET / YOUTUBE_REFRESH_TOKEN secrets",
		);
	}
	const res = await fetchWithRetry("https://oauth2.googleapis.com/token", {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			client_id: clientId,
			client_secret: clientSecret,
			refresh_token: refreshToken,
			grant_type: "refresh_token",
		}),
	});
	const tok = (await res.json()) as { access_token?: string; error?: string };
	if (!tok.access_token) {
		throw new Error(`YouTube OAuth refresh failed: ${tok.error || res.status}`);
	}
	return tok.access_token;
}

/**
 * Creates a public YouTube playlist if none exists yet for a packId.
 */
async function ensurePlaylist(
	token: string,
	packId: string,
	title: string | null,
	description: string | null,
	existingId: string | null,
): Promise<string | null> {
	if (existingId) return existingId;
	if (!title) return null;

	// Check if a sibling row in this pack already created a playlist
	const [sibling] = await db
		.select({ playlistId: academyYoutubeVideos.playlistId })
		.from(academyYoutubeVideos)
		.where(
			and(
				eq(academyYoutubeVideos.packId, packId),
				isNotNull(academyYoutubeVideos.playlistId),
			),
		)
		.limit(1);
	if (sibling?.playlistId) return sibling.playlistId;

	const res = await fetchWithRetry(
		"https://www.googleapis.com/youtube/v3/playlists?part=snippet,status",
		{
			method: "POST",
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				snippet: {
					title,
					description: description || "",
					defaultLanguage: "en-IN",
				},
				status: { privacyStatus: "public" },
			}),
		},
	);
	const pl = (await res.json()) as { id?: string };
	if (!res.ok || !pl.id) {
		logger.warn(`[${JOB_NAME}] Playlist creation failed`, {
			event: "YT_PLAYLIST_WARN",
			packId,
			status: res.status,
		});
		return null;
	}
	await db
		.update(academyYoutubeVideos)
		.set({ playlistId: pl.id, updatedAt: new Date() })
		.where(eq(academyYoutubeVideos.packId, packId));
	await new Promise((r) => setTimeout(r, 3000));
	return pl.id;
}

interface StagedQueueItem {
	packId: string;
	trackSlug: string;
	courseId: string;
	videoKey: string;
	kind?: "main" | "short" | "marathon";
	sortOrder?: number;
	badge?: string;
	durationLabel?: string;
	title: string;
	description: string;
	tags?: string[];
	playlistTitle?: string | null;
	playlistDescription?: string | null;
	invideoProjectUrl?: string | null;
	invideoSequenceUrl?: string | null;
	mediaDownloadUrl: string;
	thumbnailUrl?: string | null;
	srtContent?: string | null;
	scheduleIstPeak?: boolean;
}

/**
 * Ingests any queued batch manifest provided via GCP Secret Manager `YOUTUBE_STAGE_QUEUE_JSON`
 * into PostgreSQL `academy_youtube_videos` idempotently (zero Cloud SQL proxy needed from Mac).
 */
async function ingestStagedManifestFromEnv(): Promise<number> {
	const raw = process.env.YOUTUBE_STAGE_QUEUE_JSON;
	if (!raw || raw.trim().length < 2) return 0;
	let parsed: StagedQueueItem[];
	try {
		const obj = JSON.parse(raw) as StagedQueueItem[] | { items?: StagedQueueItem[] };
		parsed = Array.isArray(obj) ? obj : (obj.items ?? []);
	} catch (err) {
		logger.warn(`[${JOB_NAME}] Failed parsing YOUTUBE_STAGE_QUEUE_JSON`, {
			event: "YT_STAGE_PARSE_WARN",
			error: err instanceof Error ? err.message : String(err),
		});
		return 0;
	}
	let upserted = 0;
	for (let i = 0; i < parsed.length; i++) {
		const it = parsed[i];
		if (!it?.videoKey || !it?.mediaDownloadUrl) continue;
		const expMatch = /[?&]Expires=(\d+)/.exec(it.mediaDownloadUrl);
		const expiresAt = expMatch
			? new Date(Number(expMatch[1]) * 1000)
			: new Date(Date.now() + 23 * 3600 * 1000);
		await db
			.insert(academyYoutubeVideos)
			.values({
				packId: it.packId,
				trackSlug: it.trackSlug,
				courseId: it.courseId,
				videoKey: it.videoKey,
				kind: it.kind || "main",
				sortOrder: it.sortOrder ?? i + 1,
				badge: it.badge || "2024 REGS",
				durationLabel: it.durationLabel || "2:00",
				title: it.title,
				description: it.description,
				tagsJson: it.tags ?? [],
				playlistTitle: it.playlistTitle ?? null,
				playlistDescription: it.playlistDescription ?? null,
				invideoProjectUrl: it.invideoProjectUrl ?? null,
				invideoSequenceUrl: it.invideoSequenceUrl ?? null,
				mediaDownloadUrl: it.mediaDownloadUrl,
				mediaUrlExpiresAt: expiresAt,
				thumbnailBase64: it.thumbnailUrl ?? null, // stores HTTPS URL or base64 cleanly
				srtContent: it.srtContent ?? null,
				scheduleIstPeak: it.scheduleIstPeak ?? true,
				status: "queued",
				source: "system",
			})
			.onConflictDoUpdate({
				target: [academyYoutubeVideos.videoKey, academyYoutubeVideos.kind],
				set: {
					invideoProjectUrl: it.invideoProjectUrl ?? null,
					invideoSequenceUrl: it.invideoSequenceUrl ?? null,
					mediaDownloadUrl: it.mediaDownloadUrl,
					mediaUrlExpiresAt: expiresAt,
					thumbnailBase64: it.thumbnailUrl ?? null,
					srtContent: it.srtContent ?? null,
					status: sql`CASE WHEN ${academyYoutubeVideos.status} = 'published' THEN 'published' ELSE 'queued' END`,
					updatedAt: new Date(),
				},
			});
		upserted++;
	}
	if (upserted > 0) {
		logger.info(`[${JOB_NAME}] Ingested staged YouTube queue manifest into PostgreSQL`, {
			event: "YT_STAGE_INGESTED",
			upserted,
			status: "ok",
		});
	}
	return upserted;
}

/**
 * YT-SOP v3.1.0 Section 10.6 Automated Pre-Publish Regulatory & Brand Compliance Gate.
 * Deterministically blocks prohibited return promises, unmasked PAN/Aadhaar PII, or missing disclaimers.
 * Inputs: title, description, srtContent, kind
 * Outputs: null if compliant, or rejection reason string
 */
function validateComplianceGate(
	title: string,
	description: string,
	srtContent: string | null,
	kind: string,
): string | null {
	const corpus = `${title}\n${description}\n${srtContent || ""}`;
	const prohibitedClaims =
		/\b(guaranteed\s+returns?|sure[- ]?shot\s+profit|100%\s+risk[- ]?free|bloomberg\s+of\s+india|robinhood\s+of\s+india)\b/i;
	if (prohibitedClaims.test(corpus)) {
		return "COMPLIANCE_GATE_BLOCK: Prohibited return claim or competitor trademark detected";
	}
	// Unmasked Indian PAN (excluding instructional placeholders like ABCDE1234F)
	const panMatch = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/.exec(corpus);
	if (panMatch && !/^(ABCDE1234F|AAAAA0000A|XXXXX0000X)$/.test(panMatch[0])) {
		return "COMPLIANCE_GATE_BLOCK: Potential unmasked PAN detected in metadata/captions";
	}
	if (kind !== "short") {
		if (!/(educational|not affiliated|disclaimer|sebi|irdai|fpsb)/i.test(description)) {
			return "COMPLIANCE_GATE_BLOCK: Missing mandatory educational/regulatory disclaimer";
		}
		if (!/\b00:00\b/.test(description)) {
			return "COMPLIANCE_GATE_BLOCK: Missing 00:00 chapter anchor on long-form video";
		}
	}
	return null;
}

/**
 * Executes one unattended nightly publishing cycle within YT-SOP v3.0.0 rolling quota caps.
 *
 * Purpose: Drains queued YouTube Academy videos within daily quota caps and runs post-publish telemetry.
 * Inputs: None (reads queue from PostgreSQL and credentials from env/Secret Manager).
 * Outputs: Process exit code (0 on success/skip, 1 on fatal failure).
 * Edge cases: Quota cap reached or empty queue returns 0 without calling process.exit().
 */
async function runJobBody(): Promise<number> {
	const startedAt = Date.now();
	await ensureQueueTable();
	await ingestStagedManifestFromEnv();

	const quotaWindowStart = getYouTubeQuotaWindowStartUtc();
	const [recentRow] = await db
		.select({ cnt: count() })
		.from(academyYoutubeVideos)
		.where(
			and(
				eq(academyYoutubeVideos.status, "published"),
				gt(academyYoutubeVideos.publishedAt, quotaWindowStart),
			),
		);
	const publishedThisQuotaDay = Number(recentRow?.cnt ?? 0);
	const remainingSlots = Math.max(0, MAX_UPLOADS_PER_DAY - publishedThisQuotaDay);

	if (remainingSlots <= 0) {
		logger.info(`[${JOB_NAME}] Daily YouTube quota cap reached — skipping cleanly`, {
			event: "YT_JOB_QUOTA_COOLDOWN",
			quotaWindowStart: quotaWindowStart.toISOString(),
			publishedThisQuotaDay,
			maxPerDay: MAX_UPLOADS_PER_DAY,
			latency_ms: Date.now() - startedAt,
			status: "skipped",
		});
		return 0;
	}

	const expiryBuffer = new Date(Date.now() + 5 * 60 * 1000);
	const queued = await db
		.select()
		.from(academyYoutubeVideos)
		.where(
			and(
				eq(academyYoutubeVideos.status, "queued"),
				isNotNull(academyYoutubeVideos.mediaDownloadUrl),
				or(
					sql`${academyYoutubeVideos.mediaUrlExpiresAt} IS NULL`,
					gt(academyYoutubeVideos.mediaUrlExpiresAt, expiryBuffer),
				),
			),
		)
		.orderBy(asc(academyYoutubeVideos.sortOrder), asc(academyYoutubeVideos.id))
		.limit(remainingSlots);

	if (queued.length === 0) {
		logger.info(`[${JOB_NAME}] No active queued videos with valid download URLs`, {
			event: "YT_JOB_QUEUE_EMPTY",
			remainingSlots,
			latency_ms: Date.now() - startedAt,
			status: "idle",
		});
		try {
			const tokenForTelemetry = await getYouTubeAccessToken();
			await runPostPublishTelemetryAndCboEvolution(tokenForTelemetry);
		} catch {
			// Non-fatal if token unavailable during idle cycle
		}
		return 0;
	}

	// Load active Clara-CBO governed Green-Zone SOP parameters (YT-SOP v3.5.0)
	const activeSop = await getActiveSopParameters();

	// Query existing future scheduled publish slots per kind to prevent cross-wave collisions
	const futureScheduled = await db
		.select({
			kind: academyYoutubeVideos.kind,
			scheduledPublishAt: academyYoutubeVideos.scheduledPublishAt,
		})
		.from(academyYoutubeVideos)
		.where(
			and(
				eq(academyYoutubeVideos.status, "published"),
				gt(academyYoutubeVideos.scheduledPublishAt, new Date()),
			),
		);
	const maxScheduledByKind: Record<string, number> = {};
	for (const row of futureScheduled) {
		if (!row.scheduledPublishAt) continue;
		const ms = row.scheduledPublishAt.getTime();
		if (!maxScheduledByKind[row.kind] || ms > maxScheduledByKind[row.kind]) {
			maxScheduledByKind[row.kind] = ms;
		}
	}

	const token = await getYouTubeAccessToken();
	let publishedCount = 0;
	let failedCount = 0;
	const slotIdxByKind: Record<string, number> = { main: 0, short: 0, marathon: 0 };

	for (const item of queued) {
		const itemStart = Date.now();
		try {
			// 0. YT-SOP v3.1.0 Section 10.6 Pre-Publish Regulatory & Brand Compliance Gate
			const complianceError = validateComplianceGate(
				item.title,
				item.description,
				item.srtContent,
				item.kind,
			);
			if (complianceError) {
				await db
					.update(academyYoutubeVideos)
					.set({
						status: "compliance_blocked",
						lastError: complianceError,
						updatedAt: new Date(),
					})
					.where(eq(academyYoutubeVideos.id, item.id));
				logger.warn(`[${JOB_NAME}] Video blocked by Pre-Publish Compliance Gate`, {
					event: "YT_COMPLIANCE_GATE_BLOCK",
					videoKey: item.videoKey,
					reason: complianceError,
					status: "blocked",
				});
				continue;
			}

			await db
				.update(academyYoutubeVideos)
				.set({ status: "publishing", updatedAt: new Date() })
				.where(eq(academyYoutubeVideos.id, item.id));

			// 1. Probe Content-Length via HEAD so large Marathons (400+ MB) stream zero-copy without RAM spikes
			const headRes = await fetchWithRetry(item.mediaDownloadUrl!, { method: "HEAD" });
			if (!headRes.ok) {
				throw new Error(`invideo CDN HEAD failed (${headRes.status})`);
			}
			const contentLength = Number(headRes.headers.get("content-length") || "0");
			let bufferedBytes: Buffer | null = null;
			let uploadSize = contentLength;
			if (!Number.isFinite(uploadSize) || uploadSize < 50_000) {
				const dlFallback = await fetchWithRetry(item.mediaDownloadUrl!, { method: "GET" });
				if (!dlFallback.ok) {
					throw new Error(`invideo CDN download failed (${dlFallback.status})`);
				}
				bufferedBytes = Buffer.from(await dlFallback.arrayBuffer());
				uploadSize = bufferedBytes.byteLength;
			}
			if (uploadSize < 50_000) {
				throw new Error(`Downloaded MP4 too small (${uploadSize} bytes)`);
			}

			// 2. Ensure playlist for non-short videos
			const plId =
				item.kind !== "short"
					? await ensurePlaylist(
							token,
							item.packId,
							item.playlistTitle,
							item.playlistDescription,
							item.playlistId,
						)
					: null;

			const kindKey = item.kind || "main";
			const publishAtIso = item.scheduleIstPeak
				? computeGrowthCadencePublishAt(
						kindKey,
						slotIdxByKind[kindKey] ?? 0,
						maxScheduledByKind[kindKey] ?? Date.now(),
						activeSop,
					)
				: null;
			if (publishAtIso) {
				slotIdxByKind[kindKey] = (slotIdxByKind[kindKey] ?? 0) + 1;
			}

			const statusPayload = publishAtIso
				? {
						privacyStatus: "private",
						publishAt: publishAtIso,
						selfDeclaredMadeForKids: false,
					}
				: { privacyStatus: "public", selfDeclaredMadeForKids: false };

			// 3. Resumable YouTube upload init + direct streaming PUT (zero-RAM-spike for 400+ MB Marathons)
			const initRes = await fetchWithRetry(
				"https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
				{
					method: "POST",
					headers: {
						Authorization: `Bearer ${token}`,
						"Content-Type": "application/json; charset=UTF-8",
						"X-Upload-Content-Length": String(uploadSize),
						"X-Upload-Content-Type": "video/mp4",
					},
					body: JSON.stringify({
						snippet: {
							title: item.title.replace(/[<>]/g, "").slice(0, 100),
							description: item.description.replace(/[<>]/g, "").slice(0, 4950),
							tags: Array.isArray(item.tagsJson) ? item.tagsJson : [],
							categoryId: "27",
							defaultLanguage: "en-IN",
							defaultAudioLanguage: "en-IN",
						},
						status: statusPayload,
					}),
				},
			);
			if (!initRes.ok) {
				throw new Error(`YouTube init failed (${initRes.status}): ${(await initRes.text()).slice(0, 220)}`);
			}
			const uploadUrl = initRes.headers.get("location");
			if (!uploadUrl) throw new Error("Missing resumable Location header");

			let putRes: Response;
			if (bufferedBytes) {
				putRes = await fetchWithRetry(uploadUrl, {
					method: "PUT",
					headers: {
						"Content-Type": "video/mp4",
						"Content-Length": String(uploadSize),
					},
					body: bufferedBytes,
				});
			} else {
				const streamRes = await fetchWithRetry(item.mediaDownloadUrl!, { method: "GET" });
				if (!streamRes.ok || !streamRes.body) {
					throw new Error(`invideo CDN stream GET failed (${streamRes.status})`);
				}
				putRes = await fetch(uploadUrl, {
					method: "PUT",
					headers: {
						"Content-Type": "video/mp4",
						"Content-Length": String(uploadSize),
					},
					body: streamRes.body,
					// @ts-expect-error Node undici streaming upload requires duplex: half
					duplex: "half",
				});
			}
			const uploaded = (await putRes.json()) as { id?: string; error?: unknown };
			if (!putRes.ok || !uploaded.id) {
				throw new Error(`YouTube upload PUT failed (${putRes.status}): ${JSON.stringify(uploaded).slice(0, 220)}`);
			}

			// 4. Add to Public Playlist
			if (plId) {
				await fetchWithRetry(
					"https://www.googleapis.com/youtube/v3/playlistItems?part=snippet",
					{
						method: "POST",
						headers: {
							Authorization: `Bearer ${token}`,
							"Content-Type": "application/json",
						},
						body: JSON.stringify({
							snippet: {
								playlistId: plId,
								resourceId: { kind: "youtube#video", videoId: uploaded.id },
							},
						}),
					},
				);
			}

			// 5. Upload custom 1280x720 thumbnail with >=8.5s pacing (non-Shorts)
			if (item.thumbnailBase64 && item.kind !== "short") {
				await new Promise((r) => setTimeout(r, THUMB_PACING_MS));
				let thumbBuf: Buffer | null = null;
				if (/^https?:\/\//i.test(item.thumbnailBase64)) {
					const tDl = await fetchWithRetry(item.thumbnailBase64, { method: "GET" });
					if (tDl.ok) thumbBuf = Buffer.from(await tDl.arrayBuffer());
				} else {
					thumbBuf = Buffer.from(item.thumbnailBase64, "base64");
				}
				if (thumbBuf && thumbBuf.byteLength > 1024) {
					const tRes = await fetchWithRetry(
						`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${uploaded.id}&uploadType=media`,
						{
							method: "POST",
							headers: {
								Authorization: `Bearer ${token}`,
								"Content-Type": "image/png",
							},
							body: thumbBuf,
						},
					);
					if (!tRes.ok) {
						logger.warn(`[${JOB_NAME}] Thumbnail upload warning`, {
							event: "YT_THUMB_WARN",
							videoKey: item.videoKey,
							status: tRes.status,
						});
					}
				}
			}

			// 6. Upload clean soft .srt captions (Anti-Double-Caption rule)
			if (item.srtContent && item.kind !== "short") {
				const capInit = await fetchWithRetry(
					"https://www.googleapis.com/upload/youtube/v3/captions?uploadType=resumable&part=snippet",
					{
						method: "POST",
						headers: {
							Authorization: `Bearer ${token}`,
							"Content-Type": "application/json; charset=UTF-8",
						},
						body: JSON.stringify({
							snippet: {
								videoId: uploaded.id,
								language: "en",
								name: "English (FintekPro Academy)",
								isDraft: false,
							},
						}),
					},
				);
				const capLoc = capInit.headers.get("location");
				if (capInit.ok && capLoc) {
					await fetchWithRetry(capLoc, {
						method: "PUT",
						headers: {
							Authorization: `Bearer ${token}`,
							"Content-Type": "application/octet-stream",
						},
						body: Buffer.from(item.srtContent, "utf8"),
					});
				}
			}

			// 7. Persist live YouTube ID & prune temporary binary/URL columns cleanly
			await db
				.update(academyYoutubeVideos)
				.set({
					status: "published",
					youtubeVideoId: uploaded.id,
					playlistId: plId ?? item.playlistId,
					scheduledPublishAt: publishAtIso ? new Date(publishAtIso) : null,
					publishedAt: new Date(),
					mediaDownloadUrl: null,
					thumbnailBase64: null,
					lastError: null,
					updatedAt: new Date(),
					source: "cron",
				})
				.where(eq(academyYoutubeVideos.id, item.id));

			publishedCount++;
			logger.info(`[${JOB_NAME}] Published Academy video to YouTube`, {
				event: "YT_CLOUD_VIDEO_PUBLISHED",
				videoKey: item.videoKey,
				kind: item.kind,
				youtubeVideoId: uploaded.id,
				publishAtIso,
				latency_ms: Date.now() - itemStart,
				status: "ok",
			});

			await new Promise((r) => setTimeout(r, THUMB_PACING_MS));
		} catch (err) {
			failedCount++;
			const errMsg = err instanceof Error ? err.message : String(err);
			const nextRetries = (item.retryCount ?? 0) + 1;
			await db
				.update(academyYoutubeVideos)
				.set({
					status: nextRetries >= 3 ? "failed" : "queued",
					retryCount: nextRetries,
					lastError: errMsg.slice(0, 500),
					updatedAt: new Date(),
				})
				.where(eq(academyYoutubeVideos.id, item.id));

			logger.error(`[${JOB_NAME}] Failed publishing queued video`, {
				event: "YT_CLOUD_VIDEO_FAILED",
				videoKey: item.videoKey,
				retryCount: nextRetries,
				error: errMsg,
				latency_ms: Date.now() - itemStart,
				status: "error",
			});

			if (/quotaExceeded|uploadLimitExceeded/i.test(errMsg)) {
				break;
			}
		}
	}

	// YT-SOP v3.5.0: Run live YouTube stats sync, AQS scoring, quiz seeding & Clara-CBO SOP auto-evolution
	await runPostPublishTelemetryAndCboEvolution(token);

	logger.info(`[${JOB_NAME}] Autonomous YouTube publisher cycle complete`, {
		event: "YT_JOB_COMPLETE",
		version: VERSION,
		publishedCount,
		failedCount,
		latency_ms: Date.now() - startedAt,
		status: failedCount === 0 ? "ok" : "partial",
	});
	return 0;
}

/**
 * Job entrypoint with distributed lock and clean PostgreSQL pool teardown.
 *
 * Purpose: Acquires distributed lock, invokes runJobBody(), closes DB pool, and exits cleanly.
 * Inputs: None.
 * Outputs: Never returns (exits process with runJobBody exit code).
 * Edge cases: Skips cleanly with exit 0 if another instance holds the distributed lock.
 */
async function run(): Promise<void> {
	const lockResult = await withDistributedLock(
		JOB_NAME,
		30 * 60, // 30-min lease for up to 15 full-quota Academy uploads including Marathons
		async () => runJobBody(),
	);
	if (!lockResult.executed) {
		logger.info(`[${JOB_NAME}] Skipped — distributed lock held by another execution`);
	}
	try {
		const { closePool } = await import("../server/db");
		await closePool();
	} catch {}
	process.exit(
		lockResult.executed && typeof lockResult.result === "number"
			? lockResult.result
			: 0,
	);
}

run().catch((err) => {
	logger.error(`[${JOB_NAME}] Fatal unhandled error`, {
		event: "YT_JOB_FATAL",
		error: err instanceof Error ? err.message : String(err),
		status: "error",
	});
	process.exit(1);
});
