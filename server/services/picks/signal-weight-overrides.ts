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
import { readDb } from "../../db";
import { distributedCache } from "../../utils/distributed-cache";

export const WEIGHT_OVERRIDES_DB_KEY = "pick_scoring_weight_overrides";
export const WEIGHT_OVERRIDES_CACHE_KEY = "picks:weight_overrides";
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

let _cache: { data: Record<string, number>; ts: number } | null = null;
let _inFlight: Promise<Record<string, number>> | null = null;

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
