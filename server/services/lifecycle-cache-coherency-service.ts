/**
 * LifecycleCacheCoherencyService — P2 Cross-Pod Redis Pub/Sub Cache Invalidation
 *
 * Ensures process-local caches (`isin_registry`, `multi_vendor_instrument_master`,
 * `upstox_market_data`, `golden_pricing`, `_runtimeRenameCache`) are invalidated across
 * all autoscaled Cloud Run pods within sub-second latency on renames, ISIN changes,
 * delistings, or corporate actions.
 *
 * Operates gracefully in Zero-Redis mode when `REDIS_URL` is absent.
 */

import { getSharedRedis } from "../utils/redis-client";
import { logger } from "../logger";

export const LIFECYCLE_CACHE_CHANNEL = "fintekpro:lifecycle:cache-invalidate";

export interface LifecycleInvalidationMessage {
  eventType: "RENAME" | "ISIN_CHANGE" | "CORP_ACTION" | "DELISTING" | "MATURITY" | "MF_LIFECYCLE" | "FULL_CLEAR";
  isin?: string | null;
  oldIsin?: string | null;
  symbol?: string | null;
  oldSymbol?: string | null;
  sourcePod?: string;
  timestamp: string;
}

class LifecycleCacheCoherencyService {
  private subscriberClient: any = null;
  private isSubscribed = false;
  private readonly podId = `pod-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

  /**
   * Initializes the Redis Pub/Sub listener for cross-pod cache invalidation.
   * Safe and idempotent to call at startup; degrades cleanly when Redis is disabled.
   */
  public async initSubscription(): Promise<{ subscribed: boolean; mode: "redis_pubsub" | "local_only" }> {
    if (this.isSubscribed) {
      return { subscribed: true, mode: "redis_pubsub" };
    }

    const baseRedis = await getSharedRedis();
    if (!baseRedis || typeof baseRedis.duplicate !== "function") {
      return { subscribed: false, mode: "local_only" };
    }

    try {
      const sub = baseRedis.duplicate();
      sub.on("error", (err: any) => {
        logger.warn("[LifecycleCoherency] Subscriber error (non-fatal)", {
          event: "LIFECYCLE_COHERENCY_SUB_ERROR",
          error: err?.message,
        });
      });
      await sub.connect();
      await sub.subscribe(LIFECYCLE_CACHE_CHANNEL, async (rawMsg: string) => {
        try {
          const msg = JSON.parse(rawMsg) as LifecycleInvalidationMessage;
          // Local pod already invalidated locally before publishing, but safe to handle cleanly
          await this.applyLocalInvalidation(msg);
        } catch {
          // Ignore malformed message
        }
      });

      this.subscriberClient = sub;
      this.isSubscribed = true;
      logger.info("[LifecycleCoherency] Cross-pod Redis Pub/Sub invalidation active", {
        event: "LIFECYCLE_COHERENCY_SUBSCRIBED",
        channel: LIFECYCLE_CACHE_CHANNEL,
      });
      return { subscribed: true, mode: "redis_pubsub" };
    } catch (err: any) {
      logger.warn("[LifecycleCoherency] Falling back to local-only invalidation", {
        event: "LIFECYCLE_COHERENCY_FALLBACK",
        error: err?.message,
      });
      return { subscribed: false, mode: "local_only" };
    }
  }

  /**
   * Invalidates all in-memory security master & pricing caches locally and broadcasts
   * the invalidation signal to peer Cloud Run pods via Redis Pub/Sub.
   */
  public async broadcastInvalidation(
    params: Omit<LifecycleInvalidationMessage, "sourcePod" | "timestamp">,
  ): Promise<void> {
    const payload: LifecycleInvalidationMessage = {
      ...params,
      sourcePod: this.podId,
      timestamp: new Date().toISOString(),
    };

    await this.applyLocalInvalidation(payload);

    try {
      const redis = await getSharedRedis();
      if (redis && typeof redis.publish === "function") {
        await redis.publish(LIFECYCLE_CACHE_CHANNEL, JSON.stringify(payload));
      }
    } catch {
      // Non-fatal in Zero-Redis / degraded Redis mode
    }
  }

  /**
   * Applies invalidation across all process-local instrument/pricing caches.
   */
  public async applyLocalInvalidation(msg: LifecycleInvalidationMessage): Promise<void> {
    const keys = [msg.isin, msg.oldIsin, msg.symbol, msg.oldSymbol].filter(
      (k): k is string => Boolean(k && k.trim()),
    );

    try {
      const { invalidateISINCache } = await import("./isin-registry-service");
      invalidateISINCache();
    } catch {
      // Non-fatal
    }

    try {
      const { multiVendorInstrumentMasterService } = await import("./multi-vendor-instrument-master-service");
      multiVendorInstrumentMasterService.clearCache();
    } catch {
      // Non-fatal
    }

    try {
      const { upstoxMarketDataService } = await import("./upstox-market-data-service");
      upstoxMarketDataService.clearCaches(keys.length > 0 ? keys : undefined);
    } catch {
      // Non-fatal
    }

    try {
      const { goldenPricingEngine } = await import("./golden-pricing/GoldenPricingEngine");
      for (const key of keys) {
        goldenPricingEngine.invalidateCache(key);
      }
    } catch {
      // Non-fatal
    }

    try {
      const { dataSufficiencyEngine } = await import("./data-sufficiency-engine");
      dataSufficiencyEngine.clearCache();
    } catch {
      // Non-fatal
    }

    if (msg.eventType === "RENAME" || msg.eventType === "FULL_CLEAR") {
      try {
        const { instrumentLifecycleManager } = await import("./instrument-lifecycle-manager");
        await instrumentLifecycleManager.syncRenameCacheFromDb();
      } catch {
        // Non-fatal
      }
    }
  }

  /**
   * Closes the dedicated subscriber connection cleanly on shutdown.
   */
  public async close(): Promise<void> {
    if (this.subscriberClient && typeof this.subscriberClient.quit === "function") {
      try {
        await this.subscriberClient.quit();
      } catch {
        // Non-fatal
      }
      this.subscriberClient = null;
      this.isSubscribed = false;
    }
  }
}

export const lifecycleCacheCoherencyService = new LifecycleCacheCoherencyService();
