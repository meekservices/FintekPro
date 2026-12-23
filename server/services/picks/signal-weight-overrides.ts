/**
 * @module signal-weight-overrides
 * @description Shared multi-asset learned signal weight-override loader and penalty calculator.
 *
 * Purpose:
 *   Reads defensive signal weight overrides (`pick_scoring_weight_overrides`) written by
 *   PickOutcomeAnalyzer when a signal shows statistical lift < 0.7 on >= 30 closed picks
 *   (FASP-AI v3.0 defensive-only rule). Caches in-process (5m TTL) + distributedCache
 *   (Redis/L2 PostgreSQL, 300s TTL) so all 7 scoring strategies share a single low-latency cache.
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v3.0
 */

import { eq } from "drizzle-orm";
import { adminSettings } from "@shared/schema";
import { readDb, db } from "../../db";
import { distributedCache } from "../../utils/distributed-cache";
import { appendEngineCalibrationAuditLog } from "../../utils/calibration-audit-logger";

export const WEIGHT_OVERRIDES_DB_KEY = "pick_scoring_weight_overrides";
export const WEIGHT_OVERRIDES_CACHE_KEY = "picks:weight_overrides";
export const WEIGHT_BOOSTS_DB_KEY = "pick_approved_weight_boosts";
export const WEIGHT_BOOSTS_CACHE_KEY = "picks:approved_weight_boosts";
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const CACHE_TTL_SECONDS = 300;
const DB_TIMEOUT_MS = 800;

export interface ActiveSignalSpec {
	/** Signal key matching SIGNAL_THRESHOLDS in pick-outcome-analyzer.ts */
	signal: string;
	/** Whether the instrument currently exhibits the "good" bucket for this signal */
	isActive: boolean;
	/** Nominal scoring weight (points) attributed to this signal */
	weightPts: number;
}

export interface ApprovedSignalBoostEntry {
	/** Strictly bounded offensive multiplier in (1.0, 1.25] approved by human governance */
	multiplier: number;
	approvedBy: string;
	approvedAt: string;
	reason: string;
	liftAtApproval?: number;
	sampleSizeAtApproval?: number;
}

let _cache: { data: Record<string, number>; ts: number } | null = null;
let _inFlight: Promise<Record<string, number>> | null = null;
let _boostsCache: { data: Record<string, ApprovedSignalBoostEntry>; ts: number } | null = null;
let _boostsInFlight: Promise<Record<string, ApprovedSignalBoostEntry>> | null = null;

function sanitizeOverrides(raw: unknown): Record<string, number> {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return {};
	}
	const out: Record<string, number> = {};
	for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
		if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1) {
			out[k] = v;
		}
	}
	return out;
}

/**
 * Purpose: Warm and return the latest learned signal weight overrides map.
 * Inputs: None.
 * Outputs: Record<string, number> mapping signal keys to attenuation multipliers in [0, 1].
 * Edge cases: Deduplicates concurrent loads, times out DB reads at 800ms, and backs off 60s on failure.
 */
export async function warmSignalWeightOverrides(): Promise<Record<string, number>> {
	// Concurrently hydrate HITL-approved offensive signal boosts (isolated cache & governance key)
	void warmApprovedSignalBoosts().catch(() => ({}));
	if (_cache !== null && Date.now() - _cache.ts < CACHE_TTL_MS) {
		return _cache.data;
	}
	if (_inFlight) {
		return _inFlight;
	}

	_inFlight = (async () => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			// Tier 2: Distributed cache (Redis or L2 PostgreSQL cluster_cache)
			const cached = await distributedCache.getJson<Record<string, number>>(
				WEIGHT_OVERRIDES_CACHE_KEY,
			);
			if (cached && typeof cached === "object" && !Array.isArray(cached)) {
				const clean = sanitizeOverrides(cached);
				_cache = { data: clean, ts: Date.now() };
				return clean;
			}

			// Tier 3: Read replica lookup with strict timeout guard
			const rows = await Promise.race([
				readDb
					.select({ value: adminSettings.value })
					.from(adminSettings)
					.where(eq(adminSettings.key, WEIGHT_OVERRIDES_DB_KEY))
					.limit(1),
				new Promise<never>((_, reject) => {
					timer = setTimeout(() => reject(new Error("DB timeout")), DB_TIMEOUT_MS);
				}),
			]);

			const data = sanitizeOverrides(rows[0]?.value);
			_cache = { data, ts: Date.now() };
			distributedCache
				.setJson(WEIGHT_OVERRIDES_CACHE_KEY, data, CACHE_TTL_SECONDS)
				.catch(() => {});
			return data;
		} catch {
			// Brief negative backoff (60s) to avoid repeated stalls under DB stress
			_cache = { data: {}, ts: Date.now() - CACHE_TTL_MS + 60_000 };
			return {};
		} finally {
			if (timer !== undefined) clearTimeout(timer);
			_inFlight = null;
		}
	})();

	return _inFlight;
}

/**
 * Purpose: Synchronous accessor for `score()` methods after `warmSignalWeightOverrides()` runs in `generate()`.
 * Inputs: None.
 * Outputs: Cached override map (empty object when cold).
 * Edge cases: Never triggers I/O; safe inside tight synchronous candidate loops.
 */
export function getSignalWeightOverridesSync(): Record<string, number> {
	if (_cache !== null && Date.now() - _cache.ts < CACHE_TTL_MS) {
		return _cache.data;
	}
	return {};
}

/**
 * Purpose: Seed the in-process override cache directly (primarily for unit tests).
 * Inputs: overrides - map of signal keys to multipliers in [0, 1].
 * Outputs: void.
 * Edge cases: Sanitizes non-numeric or out-of-range values to preserve defensive bounds.
 */
export function seedSignalWeightOverridesForCache(
	overrides: Record<string, number>,
): void {
	_cache = { data: sanitizeOverrides(overrides), ts: Date.now() };
}

/**
 * Purpose: Clear in-process and distributed caches immediately after PickOutcomeAnalyzer writes or clears overrides.
 * Inputs: None.
 * Outputs: void.
 * Edge cases: Distributed cache deletion is fire-and-forget so callers never fail if Redis is down.
 */
export function invalidateSignalWeightOverridesCache(): void {
	_cache = null;
	distributedCache.del(WEIGHT_OVERRIDES_CACHE_KEY).catch(() => {});
}

/**
 * Purpose: Compute a bounded surgical score attenuation from active learned weak-signal overrides.
 * Inputs: activeSignals - signals triggered by the candidate and their nominal weights,
 *         maxCapPts - maximum total deduction allowed (prevents candidate starvation),
 *         overrides - optional override map (defaults to synchronous L1 cache).
 * Outputs: Non-negative integer penalty bounded by [0, maxCapPts].
 * Edge cases: Ignores multipliers >= 1 (FASP-AI v3.0: only defensive decreases are automated).
 */
export function computeLearnedSignalPenalty(
	activeSignals: ReadonlyArray<ActiveSignalSpec>,
	maxCapPts = 8,
	overrides: Record<string, number> = getSignalWeightOverridesSync(),
): number {
	if (!overrides || Object.keys(overrides).length === 0) {
		return 0;
	}
	let totalPenalty = 0;
	for (const item of activeSignals) {
		if (!item.isActive) continue;
		const mult = overrides[item.signal];
		if (typeof mult === "number" && Number.isFinite(mult) && mult >= 0 && mult < 1) {
			totalPenalty += Math.round(item.weightPts * (1 - mult));
		}
	}
	return Math.min(maxCapPts, Math.max(0, totalPenalty));
}

/**
 * Purpose: Deterministically filter sorted, scored POTD candidates by a calibrated minimum threshold.
 * Inputs: scored - ordered candidate list, getScore - numeric score accessor,
 *         minThreshold - optional calibrated threshold (undefined/non-finite disables gating),
 *         baselineScaleFloor - lowest allowed floor for the strategy's score scale (default 35).
 * Outputs: Subset of candidates meeting `score >= clamp(round(minThreshold), baselineScaleFloor, 80)`,
 *          or a shallow copy of `scored` when `minThreshold` is omitted.
 * Edge cases: Preserves original candidate order; returns an empty array if no candidate qualifies
 *             so callers can log a structured warning and fail closed cleanly.
 */
export function selectThresholdQualifiedCandidates<T>(
	scored: ReadonlyArray<T>,
	getScore: (item: T) => number,
	minThreshold?: number,
	baselineScaleFloor = 35,
): T[] {
	if (typeof minThreshold !== "number" || !Number.isFinite(minThreshold)) {
		return [...scored];
	}
	const effectiveFloor = Math.max(baselineScaleFloor, Math.min(80, Math.round(minThreshold)));
	return scored.filter((item) => {
		const s = getScore(item);
		return typeof s === "number" && Number.isFinite(s) && s >= effectiveFloor;
	});
}

// ── FASP-AI v3.0 HITL-Approved Offensive Signal Weight Boosts ─────────────────

function sanitizeBoosts(raw: unknown): Record<string, ApprovedSignalBoostEntry> {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return {};
	}
	const out: Record<string, ApprovedSignalBoostEntry> = {};
	for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
		if (!v || typeof v !== "object" || Array.isArray(v)) continue;
		const entry = v as Partial<ApprovedSignalBoostEntry>;
		if (
			typeof entry.multiplier === "number" &&
			Number.isFinite(entry.multiplier) &&
			entry.multiplier > 1.0 &&
			entry.multiplier <= 1.25 &&
			typeof entry.approvedBy === "string" &&
			typeof entry.approvedAt === "string" &&
			typeof entry.reason === "string"
		) {
			out[k] = {
				multiplier: entry.multiplier,
				approvedBy: entry.approvedBy,
				approvedAt: entry.approvedAt,
				reason: entry.reason,
				...(typeof entry.liftAtApproval === "number" ? { liftAtApproval: entry.liftAtApproval } : {}),
				...(typeof entry.sampleSizeAtApproval === "number" ? { sampleSizeAtApproval: entry.sampleSizeAtApproval } : {}),
			};
		}
	}
	return out;
}

/**
 * Purpose: Warm and return human-approved offensive signal weight boosts from cache or DB.
 * Inputs: None.
 * Outputs: Record<string, ApprovedSignalBoostEntry> with multipliers strictly in (1.0, 1.25].
 * Edge cases: Deduplicates concurrent loads, times out DB reads at 800ms, and backs off 60s on failure.
 */
export async function warmApprovedSignalBoosts(): Promise<Record<string, ApprovedSignalBoostEntry>> {
	if (_boostsCache !== null && Date.now() - _boostsCache.ts < CACHE_TTL_MS) {
		return _boostsCache.data;
	}
	if (_boostsInFlight) {
		return _boostsInFlight;
	}

	_boostsInFlight = (async () => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			const cached = await distributedCache.getJson<Record<string, ApprovedSignalBoostEntry>>(
				WEIGHT_BOOSTS_CACHE_KEY,
			);
			if (cached && typeof cached === "object" && !Array.isArray(cached)) {
				const clean = sanitizeBoosts(cached);
				_boostsCache = { data: clean, ts: Date.now() };
				return clean;
			}

			const rows = await Promise.race([
				readDb
					.select({ value: adminSettings.value })
					.from(adminSettings)
					.where(eq(adminSettings.key, WEIGHT_BOOSTS_DB_KEY))
					.limit(1),
				new Promise<never>((_, reject) => {
					timer = setTimeout(() => reject(new Error("DB timeout")), DB_TIMEOUT_MS);
				}),
			]);

			const data = sanitizeBoosts(rows[0]?.value);
			_boostsCache = { data, ts: Date.now() };
			distributedCache
				.setJson(WEIGHT_BOOSTS_CACHE_KEY, data, CACHE_TTL_SECONDS)
				.catch(() => {});
			return data;
		} catch {
			_boostsCache = { data: {}, ts: Date.now() - CACHE_TTL_MS + 60_000 };
			return {};
		} finally {
			if (timer !== undefined) clearTimeout(timer);
			_boostsInFlight = null;
		}
	})();

	return _boostsInFlight;
}

/**
 * Purpose: Synchronous accessor for HITL-approved signal boosts inside tight `score()` loops.
 * Inputs: None.
 * Outputs: Cached boosts map (empty object when cold).
 * Edge cases: Never performs I/O.
 */
export function getApprovedSignalBoostsSync(): Record<string, ApprovedSignalBoostEntry> {
	if (_boostsCache !== null && Date.now() - _boostsCache.ts < CACHE_TTL_MS) {
		return _boostsCache.data;
	}
	return {};
}

/**
 * Purpose: Seed the in-process approved boosts cache directly (primarily for unit tests).
 * Inputs: boosts - map of signal keys to ApprovedSignalBoostEntry objects.
 * Outputs: void.
 * Edge cases: Sanitizes out any entry outside (1.0, 1.25].
 */
export function seedApprovedSignalBoostsForCache(
	boosts: Record<string, ApprovedSignalBoostEntry>,
): void {
	_boostsCache = { data: sanitizeBoosts(boosts), ts: Date.now() };
}

/**
 * Purpose: Invalidate in-process and distributed caches for approved signal boosts.
 * Inputs: None.
 * Outputs: void.
 * Edge cases: Distributed cache deletion is fire-and-forget.
 */
export function invalidateApprovedSignalBoostsCache(): void {
	_boostsCache = null;
	distributedCache.del(WEIGHT_BOOSTS_CACHE_KEY).catch(() => {});
}

/**
 * Purpose: Compute a bounded offensive score bonus from HITL-approved signal boosts.
 * Inputs: activeSignals - signals triggered by candidate, maxBonusPts - cap (default 6),
 *         boosts - optional boosts map (defaults to L1 cache).
 * Outputs: Non-negative integer bonus bounded by [0, maxBonusPts].
 * Edge cases: Strictly ignores multipliers <= 1.0 or > 1.25.
 */
export function computeApprovedSignalBoost(
	activeSignals: ReadonlyArray<ActiveSignalSpec>,
	maxBonusPts = 6,
	boosts: Record<string, ApprovedSignalBoostEntry> = getApprovedSignalBoostsSync(),
): number {
	if (!boosts || Object.keys(boosts).length === 0) {
		return 0;
	}
	let totalBonus = 0;
	for (const item of activeSignals) {
		if (!item.isActive) continue;
		const entry = boosts[item.signal];
		if (
			entry &&
			typeof entry.multiplier === "number" &&
			Number.isFinite(entry.multiplier) &&
			entry.multiplier > 1.0 &&
			entry.multiplier <= 1.25
		) {
			totalBonus += Math.round(item.weightPts * (entry.multiplier - 1));
		}
	}
	return Math.min(maxBonusPts, Math.max(0, totalBonus));
}

/**
 * Purpose: Persist a human-approved offensive signal weight boost with WORM governance audit logging.
 * Inputs: signal, multiplier (clamped [1.01, 1.25]), approvedBy, reason (>=5 chars), optional lift/sample metadata.
 * Outputs: Updated ApprovedSignalBoostEntry and full persisted boosts map.
 * Edge cases: Throws descriptive error if signal is empty or reason is shorter than 5 characters.
 */
export async function approveSignalWeightBoost(params: {
	signal: string;
	multiplier: number;
	approvedBy: string;
	reason: string;
	liftAtApproval?: number;
	sampleSizeAtApproval?: number;
}): Promise<{ entry: ApprovedSignalBoostEntry; boosts: Record<string, ApprovedSignalBoostEntry> }> {
	const signalKey = params.signal.trim();
	const reason = params.reason.trim();
	if (!signalKey) {
		throw new Error("Signal name is required to approve a weight boost.");
	}
	if (reason.length < 5) {
		throw new Error("A substantive approval reason (at least 5 characters) is required (FASP-AI v3.0).");
	}
	const boundedMult = Math.round(Math.min(1.25, Math.max(1.01, params.multiplier)) * 1000) / 1000;
	const entry: ApprovedSignalBoostEntry = {
		multiplier: boundedMult,
		approvedBy: params.approvedBy || "admin",
		approvedAt: new Date().toISOString(),
		reason,
		...(typeof params.liftAtApproval === "number" ? { liftAtApproval: params.liftAtApproval } : {}),
		...(typeof params.sampleSizeAtApproval === "number" ? { sampleSizeAtApproval: params.sampleSizeAtApproval } : {}),
	};

	const existingRows = await db
		.select({ id: adminSettings.id, value: adminSettings.value })
		.from(adminSettings)
		.where(eq(adminSettings.key, WEIGHT_BOOSTS_DB_KEY))
		.limit(1);
	const prev = sanitizeBoosts(existingRows[0]?.value);
	const next: Record<string, ApprovedSignalBoostEntry> = { ...prev, [signalKey]: entry };

	if (existingRows.length > 0) {
		await db
			.update(adminSettings)
			.set({ value: next as unknown as Record<string, unknown>, updatedAt: new Date() })
			.where(eq(adminSettings.key, WEIGHT_BOOSTS_DB_KEY));
	} else {
		await db.insert(adminSettings).values({
			key: WEIGHT_BOOSTS_DB_KEY,
			value: next as unknown as Record<string, unknown>,
			description: "HITL-approved offensive POTD signal weight boosts (FASP-AI v3.0, bounded (1.0, 1.25])",
		});
	}

	_boostsCache = { data: next, ts: Date.now() };
	distributedCache.setJson(WEIGHT_BOOSTS_CACHE_KEY, next, CACHE_TTL_SECONDS).catch(() => {});

	await appendEngineCalibrationAuditLog({
		action: "SIGNAL_WEIGHT_BOOST_APPROVED",
		entityType: "engine_calibration",
		entityId: WEIGHT_BOOSTS_DB_KEY,
		previousState: prev[signalKey] ?? null,
		newState: entry,
		metadata: { signal: signalKey, approvedBy: entry.approvedBy, reason },
	});

	return { entry, boosts: next };
}

/**
 * Purpose: Revoke a previously approved offensive signal weight boost with WORM audit logging.
 * Inputs: signal, revokedBy, reason.
 * Outputs: Updated persisted boosts map and boolean indicating whether an entry was removed.
 * Edge cases: No-op returning removed=false if the signal had no active boost.
 */
export async function revokeSignalWeightBoost(params: {
	signal: string;
	revokedBy: string;
	reason: string;
}): Promise<{ removed: boolean; boosts: Record<string, ApprovedSignalBoostEntry> }> {
	const signalKey = params.signal.trim();
	const reason = params.reason.trim() || "Revoked by admin governance review";
	const existingRows = await db
		.select({ id: adminSettings.id, value: adminSettings.value })
		.from(adminSettings)
		.where(eq(adminSettings.key, WEIGHT_BOOSTS_DB_KEY))
		.limit(1);
	const prev = sanitizeBoosts(existingRows[0]?.value);
	if (!(signalKey in prev)) {
		return { removed: false, boosts: prev };
	}

	const removedEntry = prev[signalKey];
	const next = { ...prev };
	delete next[signalKey];

	await db
		.update(adminSettings)
		.set({ value: next as unknown as Record<string, unknown>, updatedAt: new Date() })
		.where(eq(adminSettings.key, WEIGHT_BOOSTS_DB_KEY));

	_boostsCache = { data: next, ts: Date.now() };
	distributedCache.setJson(WEIGHT_BOOSTS_CACHE_KEY, next, CACHE_TTL_SECONDS).catch(() => {});

	await appendEngineCalibrationAuditLog({
		action: "SIGNAL_WEIGHT_BOOST_REVOKED",
		entityType: "engine_calibration",
		entityId: WEIGHT_BOOSTS_DB_KEY,
		previousState: removedEntry,
		newState: null,
		metadata: { signal: signalKey, revokedBy: params.revokedBy || "admin", reason },
	});

	return { removed: true, boosts: next };
}
