/* eslint-disable no-console */
import { Request, Response, NextFunction } from "express";
import { v4 as uuidv4 } from "uuid";
import crypto from "crypto";
import * as globalAdvisoryService from "../services/global-advisory-service";
import { surveillanceIncidentEngine } from "../services/surveillance-incident-engine";

interface IdempotencyRecord {
	timestamp: number;
	result: any;
	payloadHash?: string;
}

const processedIdempotencyKeys = new Map<string, IdempotencyRecord>();
const inFlightIdempotencyKeys = new Set<string>();
const recentSubmissions = new Map<string, number>();

const IDEMPOTENCY_KEY_TTL = 24 * 60 * 60 * 1000;
const DEBOUNCE_WINDOW_MS = 3000;

setInterval(
	() => {
		const now = Date.now();
		const entries = Array.from(processedIdempotencyKeys.entries());
		for (const [key, value] of entries) {
			if (now - value.timestamp > IDEMPOTENCY_KEY_TTL) {
				processedIdempotencyKeys.delete(key);
			}
		}
		// Clean up recent submission fingerprints (>30s)
		for (const [key, ts] of recentSubmissions.entries()) {
			if (now - ts > 30000) {
				recentSubmissions.delete(key);
			}
		}
	},
	60 * 60 * 1000,
).unref();

/**
 * Recursively canonicalizes values with sorted object keys for deterministic hashing.
 */
export function canonicalJsonStringify(value: unknown): string {
	if (value === null || typeof value !== "object") {
		return JSON.stringify(value);
	}
	if (Array.isArray(value)) {
		return `[${value.map((item) => canonicalJsonStringify(item)).join(",")}]`;
	}
	const keys = Object.keys(value as Record<string, unknown>).sort();
	return `{${keys
		.map(
			(k) =>
				`${JSON.stringify(k)}:${canonicalJsonStringify((value as Record<string, unknown>)[k])}`,
		)
		.join(",")}}`;
}

/**
 * Computes a deterministic short SHA-256 fingerprint of the request payload
 * independent of JSON property insertion order.
 */
export function computePayloadHash(body: any): string {
	if (!body || (typeof body === "object" && Object.keys(body).length === 0)) {
		return "empty";
	}
	try {
		return crypto
			.createHash("sha256")
			.update(canonicalJsonStringify(body))
			.digest("hex")
			.slice(0, 32);
	} catch {
		return "unhashable";
	}
}

/**
 * Scopes idempotency keys strictly by (tenant/user, HTTP method, path, key)
 * to eliminate cross-user response leakage and cross-endpoint collisions.
 */
export function buildScopedIdempotencyKey(
	userId: string | undefined,
	method: string,
	reqPath: string,
	idempotencyKey: string,
): string {
	const principal = userId ? `u:${userId}` : "anon";
	const normalizedPath = reqPath.replace(/\/+$/, "") || "/";
	return `${principal}:${method.toUpperCase()}:${normalizedPath}:${idempotencyKey}`;
}

/**
 * Atomic Lua compare-and-delete script for safe Redis lock release.
 * Guarantees a slow request cannot delete a newer concurrent request's lock.
 */
export const REDIS_LOCK_RELEASE_LUA =
	'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

/**
 * Scans payload for malicious or invalid inputs (prototype pollution, null bytes).
 */
function validatePayloadSanity(obj: any, depth = 0): { valid: boolean; reason?: string } {
	if (!obj || typeof obj !== "object") return { valid: true };
	if (depth > 12) return { valid: false, reason: "Payload nesting depth exceeds limit" };

	for (const key of Object.keys(obj)) {
		if (key === "__proto__" || key === "constructor" || key === "prototype") {
			return { valid: false, reason: `Forbidden prototype property '${key}'` };
		}
		const val = obj[key];
		if (typeof val === "string" && val.includes("\0")) {
			return { valid: false, reason: `Null byte detected in field '${key}'` };
		}
		if (typeof val === "number" && (Number.isNaN(val) || !Number.isFinite(val))) {
			return { valid: false, reason: `Invalid numeric value (NaN/Infinity) in field '${key}'` };
		}
		if (typeof val === "object" && val !== null) {
			const nested = validatePayloadSanity(val, depth + 1);
			if (!nested.valid) return nested;
		}
	}
	return { valid: true };
}

const EXECUTION_ENDPOINTS = [
	"/api/orders",
	"/api/trade",
	"/api/execute",
	"/api/payment",
	"/api/payments",
	"/api/consent",
	"/api/submit",
	"/api/transactions",
	"/api/kyc/submit",
	"/api/bonds/order",
	"/api/bonds/orders",
	"/api/mutual-funds/order",
	"/api/mutual-funds/orders",
	"/api/mf/orders",
	"/api/stocks/order",
	"/api/stocks/orders",
	"/api/us-trading/order",
	"/api/cart/checkout",
	"/api/loans",
	"/api/pms",
	"/api/aif",
	"/api/unlisted",
	"/api/commissions",
	"/api/payouts",
	"/api/wallet",
	"/api/rebalance",
	"/api/sip",
	"/api/tax",
	"/api/itr",
	"/api/iris",
	"/api/upstox",
	"/api/razorpay",
	"/api/cashfree",
	"/api/phonepe",
];

export function isExecutionEndpoint(path: string): boolean {
	return EXECUTION_ENDPOINTS.some((endpoint) => path.startsWith(endpoint));
}

export interface ExecutionGuardOptions {
	requireNetworkHeader?: boolean;
	logExecution?: boolean;
	blockOfflineExecution?: boolean;
}

export function executionGuard(options: ExecutionGuardOptions = {}) {
	const {
		requireNetworkHeader = true,
		logExecution = true,
		blockOfflineExecution = true,
	} = options;

	return async (req: Request, res: Response, next: NextFunction) => {
		if (
			req.method === "GET" ||
			req.method === "HEAD" ||
			req.method === "OPTIONS"
		) {
			return next();
		}

		if (!isExecutionEndpoint(req.path)) {
			return next();
		}

		// Surveillance Guardrail 0: Verify if Trade/Execution Kill Switch is active
		if (surveillanceIncidentEngine.isKillSwitchActive("orders")) {
			console.warn(`[EXECUTION_GUARD] BLOCKED execution - Kill Switch active for path: ${req.path}`);
			return res.status(503).json({
				success: false,
				error: "EXECUTION_KILL_SWITCH_ACTIVE",
				message: "Trading and execution operations are temporarily suspended by the Real-Time Surveillance Engine. Immediate action is underway.",
				code: "KILL_SWITCH_ENGAGED",
				retryable: false,
			});
		}

		const networkState = req.headers["x-network-state"] as string;
		const idempotencyKey = req.headers["x-idempotency-key"] as string;
		const queuedAt = req.headers["x-queued-at"] as string;

		const executionId = uuidv4();
		(req as any).executionId = executionId;

		if (logExecution) {
			console.log(`[EXECUTION_GUARD] ${req.method} ${req.path}`, {
				executionId,
				userId: (req as any).user?.id,
				networkState: networkState || "unknown",
				idempotencyKey: idempotencyKey || "none",
				queuedAt: queuedAt || "immediate",
				ip: req.ip,
				userAgent: req.headers["user-agent"],
				timestamp: new Date().toISOString(),
			});
		}

		if (
			blockOfflineExecution &&
			(networkState === "offline" || networkState === "slow")
		) {
			const isOffline = networkState === "offline";
			console.warn(
				`[EXECUTION_GUARD] BLOCKED ${networkState} execution: ${req.path}`,
				{
					executionId,
					userId: (req as any).user?.id,
					networkState,
				},
			);

			return res.status(400).json({
				success: false,
				error: isOffline
					? "OFFLINE_EXECUTION_BLOCKED"
					: "SLOW_NETWORK_EXECUTION_BLOCKED",
				message: isOffline
					? "This action cannot be executed offline. Please ensure you have an active internet connection."
					: "This action cannot be executed on a slow network. Please wait for a stable connection to ensure transaction integrity.",
				executionId,
				code: "NETWORK_REQUIRED",
				networkState,
			});
		}

		// Guardrail 1: Input payload sanity validation (anti-poisoning & anti-tampering)
		const sanityCheck = validatePayloadSanity(req.body);
		if (!sanityCheck.valid) {
			console.warn(`[EXECUTION_GUARD] Rejected malformed payload on ${req.path}: ${sanityCheck.reason}`);
			void surveillanceIncidentEngine.reportIncident({
				domain: "process_flow_error",
				errorCode: "MALFORMED_PAYLOAD_BLOCKED",
				severity: "high",
				source: `execution-guard:${req.path}`,
				message: `Malformed or poisoned payload: ${sanityCheck.reason}`,
				context: {
					url: req.path,
					httpMethod: req.method,
					ipAddress: req.ip,
					userAgent: req.headers["user-agent"],
					userId: (req as any).user?.id,
					metadata: { reason: sanityCheck.reason, executionId },
				},
				requiresImmediateHalt: true,
			});
			return res.status(400).json({
				success: false,
				error: "MALFORMED_PAYLOAD_BLOCKED",
				message: `Invalid request payload: ${sanityCheck.reason}`,
				executionId,
			});
		}

		const currentPayloadHash = computePayloadHash(req.body);

		// Guardrail 2: Explicit Idempotency Key Handling with Scoped Keys, Safe CAS Locking & Durable PG Fallback
		if (idempotencyKey) {
			const callerUserId = (req as any).user?.id
				? String((req as any).user.id)
				: undefined;
			const scopedKey = buildScopedIdempotencyKey(
				callerUserId,
				req.method,
				req.path,
				idempotencyKey,
			);
			const dbScopedKey = `${req.method.toUpperCase()}:${req.path}:${idempotencyKey}`.slice(
				0,
				250,
			);

			// Tier 1: In-memory L1 cache (strictly scoped)
			let existing = processedIdempotencyKeys.get(scopedKey);

			// Tier 2: Distributed L2 Redis cache (multi-pod Cloud Run idempotency)
			if (!existing) {
				try {
					const { getSharedRedis } = await import("../utils/redis-client");
					const redis = await getSharedRedis();
					if (redis?.isOpen) {
						const raw = await redis.get(`idempotency:${scopedKey}`);
						if (raw) {
							existing = JSON.parse(raw);
							if (existing) {
								processedIdempotencyKeys.set(scopedKey, existing);
							}
						}
					}
				} catch {
					// Fall through to Tier 3 PostgreSQL lookup
				}
			}

			// Tier 3: Durable PostgreSQL fallback (multi-pod Zero-Redis idempotency)
			if (!existing && callerUserId) {
				try {
					const { db } = await import("../db");
					const { paymentIdempotencyKeys } = await import("@shared/schema");
					const { and, eq, gt } = await import("drizzle-orm");
					const [pgRow] = await db
						.select()
						.from(paymentIdempotencyKeys)
						.where(
							and(
								eq(paymentIdempotencyKeys.userId, callerUserId),
								eq(paymentIdempotencyKeys.idempotencyKey, dbScopedKey),
								gt(paymentIdempotencyKeys.expiresAt, new Date()),
							),
						)
						.limit(1);
					if (pgRow && pgRow.responsePayload) {
						const payloadObj = pgRow.responsePayload as Record<string, any>;
						existing = {
							timestamp: new Date(pgRow.createdAt).getTime(),
							result: payloadObj.result ?? payloadObj,
							payloadHash: payloadObj.payloadHash,
						};
						processedIdempotencyKeys.set(scopedKey, existing);
					}
				} catch {
					// Proceed without crashing if DB table check fails
				}
			}

			if (existing) {
				// Guardrail 2a: Verify that payload matches the original submission
				if (existing.payloadHash && existing.payloadHash !== "empty" && existing.payloadHash !== currentPayloadHash) {
					console.warn(
						`[EXECUTION_GUARD] Idempotency payload mismatch for scoped key`,
						{ originalHash: existing.payloadHash, newHash: currentPayloadHash }
					);
					void surveillanceIncidentEngine.reportIncident({
						domain: "process_flow_error",
						errorCode: "IDEMPOTENCY_PAYLOAD_MISMATCH",
						severity: "high",
						source: `execution-guard:${req.path}`,
						message: `Reused idempotency key with conflicting payload: ${idempotencyKey}`,
						context: {
							url: req.path,
							httpMethod: req.method,
							ipAddress: req.ip,
							idempotencyKey,
							userId: (req as any).user?.id,
							metadata: { originalHash: existing.payloadHash, newHash: currentPayloadHash, executionId },
						},
						requiresImmediateHalt: true,
					});
					return res.status(422).json({
						success: false,
						error: "IDEMPOTENCY_PAYLOAD_MISMATCH",
						message: "An idempotency key cannot be reused with a different request payload.",
						executionId,
						idempotencyKey,
					});
				}

				console.log(
					`[EXECUTION_GUARD] Duplicate idempotency key detected`,
					{
						executionId,
						originalTimestamp: new Date(existing.timestamp).toISOString(),
					},
				);

				return res.status(200).json({
					...existing.result,
					idempotent: true,
					originalExecutionTime: new Date(existing.timestamp).toISOString(),
				});
			}

			// Guardrail 2b: In-Flight Lock (Mutual Exclusion) with owner token
			const redisLockKey = `idempotency:lock:${scopedKey}`;
			let redisLockAcquired = false;
			try {
				const { getSharedRedis } = await import("../utils/redis-client");
				const redis = await getSharedRedis();
				if (redis?.isOpen) {
					// Redis distributed lock with 60-second automatic lease expiration
					const lockResult = await redis.set(redisLockKey, executionId, {
						NX: true,
						EX: 60,
					});
					redisLockAcquired = lockResult === "OK";
				} else {
					redisLockAcquired = !inFlightIdempotencyKeys.has(scopedKey);
				}
			} catch {
				redisLockAcquired = !inFlightIdempotencyKeys.has(scopedKey);
			}

			if (!redisLockAcquired || inFlightIdempotencyKeys.has(scopedKey)) {
				console.warn(`[EXECUTION_GUARD] Concurrent request in-flight for scoped key`);
				void surveillanceIncidentEngine.reportIncident({
					domain: "process_flow_error",
					errorCode: "CONCURRENT_REQUEST_IN_FLIGHT",
					severity: "medium",
					source: `execution-guard:${req.path}`,
					message: `Concurrent race-condition clash on idempotency key: ${idempotencyKey}`,
					context: {
						url: req.path,
						httpMethod: req.method,
						ipAddress: req.ip,
						idempotencyKey,
						userId: (req as any).user?.id,
					},
				});
				return res.status(409).json({
					success: false,
					error: "CONCURRENT_REQUEST_IN_FLIGHT",
					message: "A transaction with this idempotency key is currently being processed. Please wait.",
					executionId,
					idempotencyKey,
				});
			}

			// Acquire L1 in-flight marker
			inFlightIdempotencyKeys.add(scopedKey);

			// Safe CAS lock release: only delete Redis lock if value still equals our executionId
			let lockReleased = false;
			const releaseInFlightLock = async () => {
				if (lockReleased) return;
				lockReleased = true;
				inFlightIdempotencyKeys.delete(scopedKey);
				try {
					const { getSharedRedis } = await import("../utils/redis-client");
					const redis = await getSharedRedis();
					if (redis?.isOpen) {
						await (redis as any).eval(REDIS_LOCK_RELEASE_LUA, {
							keys: [redisLockKey],
							arguments: [executionId],
						});
					}
				} catch {}
			};

			const originalJson = res.json.bind(res);
			res.json = (body: any) => {
				if (res.statusCode >= 200 && res.statusCode < 300) {
					const record: IdempotencyRecord = {
						timestamp: Date.now(),
						result: body,
						payloadHash: currentPayloadHash,
					};
					processedIdempotencyKeys.set(scopedKey, record);

					// Persist to Redis L2 (24h TTL)
					import("../utils/redis-client")
						.then(({ getSharedRedis }) => getSharedRedis())
						.then((redis) => {
							if (redis?.isOpen) {
								return redis.setEx(
									`idempotency:${scopedKey}`,
									86400,
									JSON.stringify(record),
								);
							}
						})
						.catch(() => {});

					// Persist to PostgreSQL L3 durable store for Zero-Redis / restart safety
					if (callerUserId) {
						Promise.all([import("../db"), import("@shared/schema")])
							.then(([{ db }, { paymentIdempotencyKeys }]) =>
								db
									.insert(paymentIdempotencyKeys)
									.values({
										idempotencyKey: dbScopedKey,
										userId: callerUserId,
										orderId: String(
											body?.orderId || body?.data?.orderId || executionId,
										),
										gateway: "execution_guard",
										responsePayload: {
											result: body,
											payloadHash: currentPayloadHash,
										},
										expiresAt: new Date(Date.now() + IDEMPOTENCY_KEY_TTL),
									})
									.onConflictDoUpdate({
										target: [
											paymentIdempotencyKeys.userId,
											paymentIdempotencyKeys.idempotencyKey,
										],
										set: {
											responsePayload: {
												result: body,
												payloadHash: currentPayloadHash,
											},
											expiresAt: new Date(Date.now() + IDEMPOTENCY_KEY_TTL),
										},
									}),
							)
							.catch(() => {});
					}
				}
				void releaseInFlightLock();
				return originalJson(body);
			};

			res.on("close", () => {
				void releaseInFlightLock();
			});
		} else {
			// Guardrail 3: Double-Click / Rapid Multi-Submission Debounce Guard
			// Applied to mutating financial execution endpoints without explicit idempotency key
			const userId = (req as any).user?.id || req.ip;
			const submissionFingerprint = `${userId}:${req.method}:${req.path}:${currentPayloadHash}`;
			const lastSeen = recentSubmissions.get(submissionFingerprint);
			const now = Date.now();

			if (lastSeen && now - lastSeen < DEBOUNCE_WINDOW_MS) {
				console.warn(`[EXECUTION_GUARD] Blocked duplicate rapid submission: ${submissionFingerprint}`);
				void surveillanceIncidentEngine.reportIncident({
					domain: "process_flow_error",
					errorCode: "DUPLICATE_SUBMISSION_BLOCKED",
					severity: "medium",
					source: `execution-guard:${req.path}`,
					message: `Rapid duplicate submission within ${DEBOUNCE_WINDOW_MS}ms window`,
					context: {
						url: req.path,
						httpMethod: req.method,
						ipAddress: req.ip,
						userId: (req as any).user?.id,
						metadata: { fingerprint: submissionFingerprint },
					},
				});
				return res.status(429).json({
					success: false,
					error: "DUPLICATE_SUBMISSION_BLOCKED",
					message: "Duplicate transaction submission detected. Please do not double-click or resubmit identical requests within 3 seconds.",
					code: "DUPLICATE_REQUEST",
					executionId,
				});
			}

			recentSubmissions.set(submissionFingerprint, now);
		}

		res.on("finish", () => {
			if (logExecution) {
				console.log(`[EXECUTION_GUARD] Completed ${req.method} ${req.path}`, {
					executionId,
					statusCode: res.statusCode,
					userId: (req as any).user?.id,
				});
			}
		});

		next();
	};
}

export function auditLog(
	action: string,
	details: Record<string, any>,
	req: Request,
) {
	const logEntry = {
		timestamp: new Date().toISOString(),
		action,
		executionId: (req as any).executionId,
		userId: (req as any).user?.id,
		userRole: (req as any).user?.role,
		ip: req.ip,
		userAgent: req.headers["user-agent"],
		networkState: req.headers["x-network-state"] || "unknown",
		...details,
	};

	console.log("[AUDIT]", JSON.stringify(logEntry));

	return logEntry;
}

export function requireOnline(req: Request, res: Response, next: NextFunction) {
	const networkState = req.headers["x-network-state"] as string;

	if (networkState === "offline") {
		return res.status(400).json({
			success: false,
			error: "NETWORK_REQUIRED",
			message: "This action requires an active internet connection.",
		});
	}

	next();
}

export function requireIdempotencyKey(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	if (
		req.method === "GET" ||
		req.method === "HEAD" ||
		req.method === "OPTIONS"
	) {
		return next();
	}

	const idempotencyKey = req.headers["x-idempotency-key"] as string;

	if (!idempotencyKey) {
		return res.status(400).json({
			success: false,
			error: "IDEMPOTENCY_KEY_REQUIRED",
			message: "An idempotency key is required for this operation.",
		});
	}

	next();
}

// ============================================================================
// GLOBAL ADVISORY EXECUTION GUARDS
// Prevent execution of orders/trades outside of India (SEBI compliance)
// ============================================================================

export async function requireExecutionAllowedForMarket(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	try {
		const marketCode =
			req.body?.marketCode ||
			req.query?.marketCode ||
			req.params?.marketCode ||
			"IN";

		const result = await globalAdvisoryService.canExecuteInMarket(marketCode);

		if (!result.canExecute) {
			await globalAdvisoryService.logAuditEvent(
				(req as any).user?.id || null,
				"execution_blocked",
				"guardrail_triggered",
				{
					marketCode,
					reason: result.reason,
					endpoint: req.path,
					method: req.method,
				},
				{
					marketCode,
					ipAddress: req.ip,
					userAgent: req.get("User-Agent"),
					requestPath: req.path,
					advisoryClassification: "ANALYTICS_ONLY",
				},
			);

			return res.status(403).json({
				success: false,
				error: "EXECUTION_NOT_ALLOWED",
				message: result.reason || "Execution is not permitted for this market",
				marketCode,
				advisoryLevel: "ANALYTICS_ONLY",
				recommendation:
					"Please execute trades through your licensed broker for this market",
			});
		}

		next();
	} catch (error: any) {
		console.error("[ExecutionGuard:Market] Error:", error.message);
		return res.status(500).json({
			success: false,
			error: "EXECUTION_CHECK_FAILED",
			message: "Failed to verify execution permissions",
		});
	}
}

export function blockNonIndiaExecution(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	const marketCode =
		req.body?.marketCode || req.query?.marketCode || req.params?.marketCode;

	if (marketCode && marketCode !== "IN") {
		console.warn(
			`[ExecutionGuard] BLOCKED non-India execution attempt: ${req.path}`,
			{
				marketCode,
				userId: (req as any).user?.id,
				ip: req.ip,
			},
		);

		return res.status(403).json({
			success: false,
			error: "EXECUTION_NOT_ALLOWED",
			message:
				"Order execution is only available for Indian markets. For international markets, please execute trades through your licensed broker.",
			marketCode,
			advisoryLevel: "ANALYTICS_ONLY",
		});
	}

	next();
}

export async function setGlobalAdvisoryHeaders(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	try {
		const marketCode =
			req.body?.marketCode ||
			req.query?.marketCode ||
			req.params?.marketCode ||
			"IN";

		if (marketCode !== "IN") {
			const market = await globalAdvisoryService.getMarketByCode(marketCode);

			if (market) {
				res.setHeader("X-Advisory-Level", market.advisoryLevel);
				res.setHeader(
					"X-Execution-Allowed",
					(market.executionAllowed ?? false).toString(),
				);
				res.setHeader("X-Market-Code", marketCode);
				res.setHeader("X-Market-Name", market.marketName);
			}
		}

		next();
	} catch (error) {
		next();
	}
}
