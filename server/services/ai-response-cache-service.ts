/**
 * AI Response Cache Service
 *
 * Caches AI (Gemini) recommendations to reduce API costs and improve response times.
 * Uses content-based hashing to identify similar requests.
 *
 * Features:
 * - Hash-based caching for identical/similar prompts
 * - Configurable TTL per recommendation type
 * - Memory-efficient LRU eviction
 * - Metrics tracking for cost savings
 */

import crypto from "crypto";
import { distributedCache } from "../utils/distributed-cache";
import { logger } from "../logger";

interface CachedResponse {
	response: any;
	timestamp: number;
	hitCount: number;
	inputHash: string;
	type: string;
}

interface CacheConfig {
	maxEntries: number;
	defaultTtlMs: number;
	ttlByType: Record<string, number>;
}

interface CacheMetrics {
	totalRequests: number;
	cacheHits: number;
	cacheMisses: number;
	estimatedApiCallsSaved: number;
	estimatedCostSavingsUSD: number;
}

const DEFAULT_CONFIG: CacheConfig = {
	maxEntries: 500,
	defaultTtlMs: 60 * 60 * 1000, // 1 hour default
	ttlByType: {
		mf_recommendation: 2 * 60 * 60 * 1000, // 2 hours for MF recommendations
		stock_recommendation: 30 * 60 * 1000, // 30 min for stock recommendations (more volatile)
		bond_recommendation: 4 * 60 * 60 * 1000, // 4 hours for bond recommendations
		portfolio_analysis: 60 * 60 * 1000, // 1 hour for portfolio analysis
		risk_assessment: 4 * 60 * 60 * 1000, // 4 hours for risk assessments
		investment_proposal: 60 * 60 * 1000, // 1 hour for investment proposals
		market_insight: 15 * 60 * 1000, // 15 min for market insights
		rebalancing: 2 * 60 * 60 * 1000, // 2 hours for rebalancing suggestions
	},
};

const GEMINI_COST_PER_1K_TOKENS = 0.00025; // Approximate cost
const AVG_TOKENS_PER_REQUEST = 2000;

class AIResponseCacheService {
	private cache: Map<string, CachedResponse> = new Map();
	private accessOrder: string[] = [];
	private config: CacheConfig;
	private cachedEpoch: { value: string; expiresAt: number } | null = null;
	private metrics: CacheMetrics = {
		totalRequests: 0,
		cacheHits: 0,
		cacheMisses: 0,
		estimatedApiCallsSaved: 0,
		estimatedCostSavingsUSD: 0,
	};

	constructor(config: Partial<CacheConfig> = {}) {
		this.config = { ...DEFAULT_CONFIG, ...config };
		logger.info("AI Response Cache Service initialized", { event: "AI_CACHE_INIT", status: "success" });
	}

	/**
	 * Generate a hash key from the input parameters
	 * Normalizes and sorts object keys for consistent hashing
	 */
	private generateHash(type: string, input: any): string {
		const normalized = this.normalizeInput(input);
		const content = `${type}:${JSON.stringify(normalized)}`;
		return crypto
			.createHash("sha256")
			.update(content)
			.digest("hex")
			.substring(0, 16);
	}

	/**
	 * Normalize input for consistent hashing
	 * - Sort object keys
	 * - Round numbers to reduce precision variations
	 * - Trim strings
	 */
	private normalizeInput(obj: any): any {
		if (obj === null || obj === undefined) {
			return null;
		}

		if (Array.isArray(obj)) {
			return obj.map((item) => this.normalizeInput(item));
		}

		if (typeof obj === "object") {
			const sorted: any = {};
			const keys = Object.keys(obj).sort();
			for (const key of keys) {
				sorted[key] = this.normalizeInput(obj[key]);
			}
			return sorted;
		}

		if (typeof obj === "number") {
			return Math.round(obj * 100) / 100;
		}

		if (typeof obj === "string") {
			return obj.trim().toLowerCase();
		}

		return obj;
	}

	/**
	 * Get TTL for a specific recommendation type
	 */
	private getTtl(type: string): number {
		return this.config.ttlByType[type] || this.config.defaultTtlMs;
	}

	/**
	 * Check if a cached response is still valid
	 */
	private isValid(entry: CachedResponse, type: string): boolean {
		const ttl = this.getTtl(type);
		const age = Date.now() - entry.timestamp;
		return age < ttl;
	}

	/**
	 * Evict least recently used entries if cache is full
	 */
	private evictIfNeeded(): void {
		while (
			this.cache.size >= this.config.maxEntries &&
			this.accessOrder.length > 0
		) {
			const oldestKey = this.accessOrder.shift();
			if (oldestKey) {
				this.cache.delete(oldestKey);
			}
		}
	}

	/**
	 * Update access order for LRU tracking
	 */
	private touchEntry(hash: string): void {
		const index = this.accessOrder.indexOf(hash);
		if (index > -1) {
			this.accessOrder.splice(index, 1);
		}
		this.accessOrder.push(hash);
	}

	/**
	 * Get a cached AI response if available
	 * Returns null if not cached or expired
	 */
	get<T>(type: string, input: any): T | null {
		this.metrics.totalRequests++;

		const hash = this.generateHash(type, input);
		const entry = this.cache.get(hash);

		if (!entry) {
			this.metrics.cacheMisses++;
			return null;
		}

		if (!this.isValid(entry, type)) {
			this.cache.delete(hash);
			this.metrics.cacheMisses++;
			return null;
		}

		entry.hitCount++;
		this.touchEntry(hash);
		this.metrics.cacheHits++;
		this.metrics.estimatedApiCallsSaved++;
		this.metrics.estimatedCostSavingsUSD +=
			(GEMINI_COST_PER_1K_TOKENS * AVG_TOKENS_PER_REQUEST) / 1000;

		logger.debug(`[AICache] Cache HIT for ${type}`, {
			event: "AI_CACHE_HIT",
			type,
			hash,
			hits: entry.hitCount,
		});

		return entry.response as T;
	}

	/**
	 * Get a cached AI response asynchronously (Tier 1: L1 Memory -> Tier 2: Redis)
	 * Returns null if not cached or expired
	 */
	async getAsync<T>(type: string, input: any): Promise<T | null> {
		const l1 = this.get<T>(type, input);
		if (l1 !== null) return l1;

		const hash = this.generateHash(type, input);
		const redisKey = `ai_response:${type}:${hash}`;
		try {
			const redisEntry = await distributedCache.getJson<CachedResponse>(redisKey);
			if (redisEntry && this.isValid(redisEntry, type)) {
				redisEntry.hitCount = (redisEntry.hitCount || 0) + 1;
				this.cache.set(hash, redisEntry);
				this.touchEntry(hash);
				this.metrics.cacheHits++;
				this.metrics.estimatedApiCallsSaved++;
				this.metrics.estimatedCostSavingsUSD +=
					(GEMINI_COST_PER_1K_TOKENS * AVG_TOKENS_PER_REQUEST) / 1000;
				logger.debug(`[AICache] Redis Tier Cache HIT for ${type}`, {
					event: "AI_CACHE_REDIS_HIT",
					type,
					hash,
					hits: redisEntry.hitCount,
				});
				return redisEntry.response as T;
			}
		} catch {
			/* Redis read error fallback */
		}

		return null;
	}

	/**
	 * Store an AI response in the cache (L1 Memory + Tier 2 Redis)
	 */
	set(type: string, input: any, response: any): void {
		const hash = this.generateHash(type, input);

		this.evictIfNeeded();

		const entry: CachedResponse = {
			response,
			timestamp: Date.now(),
			hitCount: 0,
			inputHash: hash,
			type,
		};

		this.cache.set(hash, entry);
		this.touchEntry(hash);

		// Multi-Pod Redis write-through with configured TTL
		const ttlMs = this.getTtl(type);
		const ttlSeconds = Math.max(10, Math.floor(ttlMs / 1000));
		const redisKey = `ai_response:${type}:${hash}`;
		distributedCache.setJson(redisKey, entry, ttlSeconds).catch(() => {});

		logger.debug(`[AICache] Cached ${type} response`, {
			event: "AI_CACHE_SET",
			type,
			hash,
			ttlSeconds,
		});
	}

	/**
	 * Get or compute - checks L1 cache, then Redis, then calls fetcher if miss
	 * This is the primary method for integrating with AI services
	 */
	async getOrCompute<T>(
		type: string,
		input: any,
		fetcher: () => Promise<T>,
	): Promise<T> {
		const cached = await this.getAsync<T>(type, input);

		if (cached !== null) {
			return cached;
		}

		const result = await fetcher();
		this.set(type, input, result);

		return result;
	}

	/**
	 * Purpose: Resolve the active scorer calibration epoch from distributed cache (60s in-process TTL)
	 * so AI recommendation cache keys invalidate in O(1) across pods when calibration shifts.
	 * Inputs: None.
	 * Outputs: Epoch string (defaults to "epoch-0" when unavailable).
	 * Edge cases: Fails open to "epoch-0" on Redis/DB read errors without crashing callers.
	 */
	async getCalibrationEpochAsync(): Promise<string> {
		if (this.cachedEpoch && Date.now() < this.cachedEpoch.expiresAt) {
			return this.cachedEpoch.value;
		}
		try {
			const val = await distributedCache.get("scorer:calibration_epoch");
			const epoch = val && val.trim().length > 0 ? val.trim() : "epoch-0";
			this.cachedEpoch = { value: epoch, expiresAt: Date.now() + 60_000 };
			return epoch;
		} catch {
			return "epoch-0";
		}
	}

	/**
	 * Purpose: Immediately clear the in-process cached calibration epoch on same-pod mutations or tests.
	 * Inputs: None.
	 * Outputs: void.
	 * Edge cases: Safe to call repeatedly when cache is already empty.
	 */
	invalidateCalibrationEpochCache(): void {
		this.cachedEpoch = null;
	}

	/**
	 * Purpose: Get or compute an AI response scoped to the active scorer calibration epoch.
	 * Inputs: type - cache bucket name, input - request parameters, fetcher - compute function,
	 *         shouldCache - optional predicate to skip caching empty/degraded results.
	 * Outputs: Cached or freshly computed value of type T.
	 * Edge cases: When calibration epoch advances, old entries are naturally bypassed in O(1).
	 */
	async getOrComputeWithEpoch<T>(
		type: string,
		input: unknown,
		fetcher: () => Promise<T>,
		shouldCache?: (result: T) => boolean,
	): Promise<T> {
		const epoch = await this.getCalibrationEpochAsync();
		const scopedInput = {
			payload: input ?? {},
			__calibrationEpoch: epoch,
		};
		const cached = await this.getAsync<T>(type, scopedInput);
		if (cached !== null) {
			return cached;
		}
		const result = await fetcher();
		if (!shouldCache || shouldCache(result)) {
			this.set(type, scopedInput, result);
		}
		return result;
	}

	/**
	 * Invalidate a specific cache entry (L1 Memory + Redis)
	 */
	invalidate(type: string, input: any): boolean {
		const hash = this.generateHash(type, input);
		const deleted = this.cache.delete(hash);

		if (deleted) {
			const index = this.accessOrder.indexOf(hash);
			if (index > -1) {
				this.accessOrder.splice(index, 1);
			}
		}

		const redisKey = `ai_response:${type}:${hash}`;
		distributedCache.del(redisKey).catch(() => {});

		return deleted;
	}

	/**
	 * Invalidate all entries of a specific type
	 */
	invalidateType(type: string): number {
		let count = 0;
		const hashesToDelete: string[] = [];

		for (const [hash, entry] of this.cache.entries()) {
			if (entry.type === type) {
				hashesToDelete.push(hash);
			}
		}

		for (const hash of hashesToDelete) {
			this.cache.delete(hash);
			const index = this.accessOrder.indexOf(hash);
			if (index > -1) {
				this.accessOrder.splice(index, 1);
			}
			count++;
		}

		return count;
	}

	/**
	 * Clear all cached entries
	 */
	clear(): void {
		this.cache.clear();
		this.accessOrder = [];
	}

	/**
	 * Get cache metrics and statistics
	 */
	getMetrics(): CacheMetrics & {
		cacheSize: number;
		hitRate: string;
		topCachedTypes: { type: string; count: number }[];
	} {
		const hitRate =
			this.metrics.totalRequests > 0
				? ((this.metrics.cacheHits / this.metrics.totalRequests) * 100).toFixed(
						2,
					)
				: "0.00";

		const typeCounts = new Map<string, number>();
		for (const entry of this.cache.values()) {
			typeCounts.set(entry.type, (typeCounts.get(entry.type) || 0) + 1);
		}

		const topCachedTypes = Array.from(typeCounts.entries())
			.map(([type, count]) => ({ type, count }))
			.sort((a, b) => b.count - a.count);

		return {
			...this.metrics,
			cacheSize: this.cache.size,
			hitRate: `${hitRate}%`,
			topCachedTypes,
			estimatedCostSavingsUSD:
				Math.round(this.metrics.estimatedCostSavingsUSD * 1000) / 1000,
		};
	}

	/**
	 * Reset metrics
	 */
	resetMetrics(): void {
		this.metrics = {
			totalRequests: 0,
			cacheHits: 0,
			cacheMisses: 0,
			estimatedApiCallsSaved: 0,
			estimatedCostSavingsUSD: 0,
		};
	}
}

export const aiResponseCacheService = new AIResponseCacheService();
