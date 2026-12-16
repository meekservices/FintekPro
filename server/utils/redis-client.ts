/**
 * Shared Redis client with non-blocking background reconnect and exponential-backoff circuit breaker.
 *
 * Problem: REDIS_URL may point to an unreachable host. Awaiting `client.connect()` inline on an
 * HTTP request path adds up to 2.5s of dead latency every time the circuit-breaker cooldown expires.
 *
 * Solution:
 *  1. Fast path: if already connected and open, return the client immediately (0ms).
 *  2. Non-blocking reconnect: when disconnected, trigger a single background connect with a
 *     2.5s hard timeout and return `null` immediately so HTTP requests never block on Redis.
 *  3. Exponential-backoff circuit breaker: 60s -> 120s -> 240s -> 300s max cooldown on failures.
 *
 * Usage:
 *   import { getSharedRedis } from "../utils/redis-client";
 *   const redis = await getSharedRedis();   // returns null immediately if unavailable
 *   if (redis) await redis.get("key");
 */

import { logger } from "../logger";

const CONNECT_TIMEOUT_MS   = 2000;
const RACE_TIMEOUT_MS      = 2500;
const BASE_COOLDOWN_MS     = 60_000;  // 60s initial circuit-breaker cooldown
const MAX_COOLDOWN_MS      = 300_000; // 5m max circuit-breaker cooldown

let _client: any             = null;
let _lastFailedAt: number    = 0;   // epoch ms of last connect failure
let _consecutiveFailures     = 0;
let _connecting              = false;

/**
 * Purpose: Compute current circuit-breaker cooldown using capped exponential backoff.
 * Inputs: None (reads module failure counter).
 * Outputs: Cooldown duration in milliseconds (60s..300s).
 * Edge cases: Zero failures returns BASE_COOLDOWN_MS.
 */
function getCurrentCooldownMs(): number {
  const exponent = Math.max(0, Math.min(_consecutiveFailures - 1, 4));
  return Math.min(MAX_COOLDOWN_MS, BASE_COOLDOWN_MS * Math.pow(2, exponent));
}

/**
 * Purpose: Attempt to establish the shared Redis connection asynchronously in the background.
 * Inputs: None (reads process.env.REDIS_URL).
 * Outputs: Promise<void> (updates module _client or trips circuit breaker).
 * Edge cases: Cleans up timeout timer in finally and never throws unhandled rejections.
 */
async function connectInBackground(): Promise<void> {
  if (_connecting) return;
  _connecting = true;
  let raceTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { createClient } = await import("redis");
    const c = createClient({
      url: process.env.REDIS_URL,
      socket: {
        connectTimeout: CONNECT_TIMEOUT_MS,
        reconnectStrategy: false, // manual reconnect via circuit breaker
      },
    });
    c.on("error", () => {
      logger.warn("[Redis] Connection error — closing client");
      _client = null;
    });

    await Promise.race([
      c.connect(),
      new Promise<void>((_, reject) => {
        raceTimer = setTimeout(
          () => reject(new Error("Redis connect timeout")),
          RACE_TIMEOUT_MS,
        );
      }),
    ]);

    logger.info("[Redis] Connected successfully", {
      url: process.env.REDIS_URL?.replace(/\/\/.*@/, "//***@"),
    });
    _client = c;
    _lastFailedAt = 0;
    _consecutiveFailures = 0;
  } catch (err: any) {
    _client = null;
    _lastFailedAt = Date.now();
    _consecutiveFailures += 1;
    const cooldownSec = Math.round(getCurrentCooldownMs() / 1000);
    logger.warn(`[Redis] Connect failed — circuit breaker tripped for ${cooldownSec}s`, {
      error: err?.message,
      consecutiveFailures: _consecutiveFailures,
    });
  } finally {
    if (raceTimer) clearTimeout(raceTimer);
    _connecting = false;
  }
}

/**
 * Purpose: Return the open shared Redis client if available, or null immediately without blocking.
 * Inputs: None.
 * Outputs: Promise<any | null> — open Redis client or null.
 * Edge cases: If REDIS_URL is unset or Redis is down, returns null in <1ms and reconnects asynchronously.
 */
export async function getSharedRedis(): Promise<any> {
  // Fast path: if no REDIS_URL is configured, immediately return null with zero overhead
  if (!process.env.REDIS_URL) return null;

  // Already connected and open
  if (_client?.isOpen) return _client;

  // Circuit breaker: skip if we failed recently
  if (_lastFailedAt && Date.now() - _lastFailedAt < getCurrentCooldownMs()) {
    return null;
  }

  // Trigger non-blocking background reconnect so HTTP requests never wait on connect timeout
  if (!_connecting) {
    void connectInBackground();
  }
  return null;
}

/** Force-reset the circuit breaker (for testing or after manual fix) */
export function resetRedisCircuitBreaker(): void {
  _client              = null;
  _lastFailedAt        = 0;
  _consecutiveFailures = 0;
  _connecting          = false;
}
