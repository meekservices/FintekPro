/* eslint-disable no-console */
// Infrastructure file: console is intentional for Cloud Run structured log output.
import dotenv from "dotenv";
dotenv.config();

import { drizzle } from "drizzle-orm/node-postgres";
// pg is a CommonJS module — use default import + destructure for ESM bundle compatibility.
// Named import `import { Pool } from 'pg'` fails at runtime when bundled with esbuild.
import pgPkg, { type PoolConfig } from "pg";
const { Pool } = pgPkg;
import * as schema from "../shared/schema";
// fs is available as named exports in Node ESM — direct named import is fine.
import { existsSync, readdirSync } from "fs";

/**
 * DATABASE CONNECTION LOGIC
 *
 * Production: Uses Google Cloud SQL Unix Sockets via /cloudsql mount.
 * Development: Uses TCP (127.0.0.1:5432).
 */

const isProduction = process.env.NODE_ENV === "production";
const isTest = process.env.NODE_ENV === "test";
const instanceConnectionName =
	process.env.INSTANCE_CONNECTION_NAME || "fintekpro:asia-south1:fintekpro-db";

// Configuration defaults
const user = "postgres";
const password = process.env.DB_PASSWORD || "postgres";
const database = "fintekpro";
const host = "127.0.0.1";
const port = 5432;

/**
 * Purpose: Safely extract the target PostgreSQL database name from a Cloud SQL Unix-socket or TCP URL
 *          without exposing credentials.
 * Inputs:  url - optional PostgreSQL connection string.
 * Outputs: Database name string, or `null` when missing or unparseable.
 * Edge cases: Handles both `postgresql://user:pwd@/dbname?host=/cloudsql/...` and standard TCP URLs.
 */
export function extractPgDatabaseName(url?: string | null): string | null {
	if (!url || typeof url !== "string") return null;
	const trimmed = url.trim();
	if (!trimmed) return null;
	const match = trimmed.match(/^(?:postgres(?:ql)?):\/\/[^/]*\/([^?#]+)/i);
	const rawName = match?.[1]?.trim();
	return rawName ? decodeURIComponent(rawName) : null;
}

/**
 * Purpose: Detect configuration drift when `PRODUCTION_DATABASE_URL` and fallback `DATABASE_URL`
 *          point to different PostgreSQL databases.
 * Inputs:  prodUrl - `PRODUCTION_DATABASE_URL`, fallbackUrl - `DATABASE_URL`.
 * Outputs: `{ mismatch, prodDbName, fallbackDbName }` (never includes credentials).
 * Edge cases: Returns `mismatch: false` if either URL is unset or unparseable.
 */
export function detectDatabaseUrlMismatch(
	prodUrl?: string | null,
	fallbackUrl?: string | null,
): { mismatch: boolean; prodDbName: string | null; fallbackDbName: string | null } {
	const prodDbName = extractPgDatabaseName(prodUrl);
	const fallbackDbName = extractPgDatabaseName(fallbackUrl);
	return {
		mismatch: Boolean(prodDbName && fallbackDbName && prodDbName !== fallbackDbName),
		prodDbName,
		fallbackDbName,
	};
}

// 1. Initial Load of DATABASE_URL
const dbUrl = process.env.PRODUCTION_DATABASE_URL || process.env.DATABASE_URL;
if (!isTest) {
	const dbMismatch = detectDatabaseUrlMismatch(
		process.env.PRODUCTION_DATABASE_URL,
		process.env.DATABASE_URL,
	);
	if (dbMismatch.mismatch) {
		console.warn(
			`[DB] ⚠️ DATABASE_URL mismatch detected: PRODUCTION_DATABASE_URL targets "${dbMismatch.prodDbName}" while DATABASE_URL targets "${dbMismatch.fallbackDbName}". Using PRODUCTION_DATABASE_URL.`,
		);
	}
}

// Sizing scaled for Cloud SQL db-custom-2-7680 (200 max connections total, Regional HA).
// max: 10 per web pod (8 max pods = 80 connections) + 6 per worker/job — leaves ample headroom for Cloud Run Jobs & Read Replica.
const defaultMax =
	process.env.IS_WORKER === "true" ||
	process.env.SERVICE_NAME?.includes("enrichment")
		? 6
		: 10;

const POOL_CONFIG: PoolConfig & {
	statement_timeout?: number;
	idle_in_transaction_session_timeout?: number;
} = {
	max: process.env.DB_POOL_MAX
		? parseInt(process.env.DB_POOL_MAX, 10)
		: defaultMax,
	min: 0,
	idleTimeoutMillis: 10_000,
	connectionTimeoutMillis: isTest ? 1_000 : 10_000,
	allowExitOnIdle: true, // immediate idle drain on SIGTERM — prevents deploy hang
	statement_timeout: 30_000, // 30s server-side query cap
	query_timeout: 30_000, // 30s client-side query cap
	idle_in_transaction_session_timeout: 15_000, // terminate abandoned transactions after 15s
};

/**
 * Purpose: Parse a PostgreSQL or Cloud SQL Unix-socket URL into node-postgres PoolConfig fields.
 * Inputs: url (connection string), baseConfig (PoolConfig defaults), defaultInstanceName (optional Cloud SQL instance).
 * Outputs: PoolConfig with explicit host/port/user/password/database for Unix sockets or connectionString for TCP.
 * Edge cases: Strips `?host=/cloudsql/...` from connectionString because `pg` ignores/rejects it; falls back to TCP proxy host/port when running outside Cloud Run without `/cloudsql`.
 */
export function parsePgUrlIntoPoolConfig(
	url: string,
	baseConfig: PoolConfig,
	defaultInstanceName?: string,
): PoolConfig {
	const cfg: PoolConfig = { ...baseConfig };
	const cloudSqlMatch = url.match(
		/^(?:postgres(?:ql)?):\/\/([^:@]+)?(?::([^@]*))?@\/([^?]+)(?:\?host=(.+))?$/,
	);
	if (cloudSqlMatch?.[4]?.startsWith("/")) {
		cfg.user = cloudSqlMatch[1] || "postgres";
		cfg.password = cloudSqlMatch[2] || undefined;
		cfg.database = cloudSqlMatch[3] || "fintekpro";
		if (existsSync(cloudSqlMatch[4])) {
			cfg.host = cloudSqlMatch[4];
			cfg.port = undefined;
		} else {
			cfg.host = process.env.DB_HOST || "127.0.0.1";
			cfg.port = process.env.DB_PORT ? parseInt(process.env.DB_PORT, 10) : 5432;
		}
		delete cfg.connectionString;
	} else {
		cfg.connectionString = url;
		if (isProduction && defaultInstanceName) {
			const socketPath = `/cloudsql/${defaultInstanceName}`;
			if (existsSync(socketPath)) {
				cfg.host = socketPath;
				cfg.port = undefined;
				delete cfg.connectionString;
			}
		}
	}
	return cfg;
}

// The `pg` library does NOT support `?host=` as a URL query parameter.
// The Cloud SQL URL format `postgresql://user:pass@/db?host=/cloudsql/...` is also
// non-standard and causes `new URL()` to throw. Use regex parsing instead.
if (dbUrl) {
	Object.assign(
		POOL_CONFIG,
		parsePgUrlIntoPoolConfig(dbUrl, POOL_CONFIG, instanceConnectionName),
	);
	if (POOL_CONFIG.host?.startsWith("/cloudsql/")) {
		console.log(
			`[DB] 🔧 Cloud SQL socket mode: user=${POOL_CONFIG.user} db=${POOL_CONFIG.database} socket=${POOL_CONFIG.host}`,
		);
	} else if (!POOL_CONFIG.connectionString) {
		console.log(
			`[DB] 📡 Local Cloud SQL Proxy mode: user=${POOL_CONFIG.user} db=${POOL_CONFIG.database} host=${POOL_CONFIG.host}:${POOL_CONFIG.port}`,
		);
	}
} else {
	POOL_CONFIG.user = user;
	POOL_CONFIG.password = password;
	POOL_CONFIG.database = database;
	POOL_CONFIG.host = host;
	POOL_CONFIG.port = port;
}

// 4. Unix Socket Override — if /cloudsql socket exists and no socket set yet
if (isProduction) {
	try {
		const rootDir = "/cloudsql";
		const socketPath = `/cloudsql/${instanceConnectionName}`;

		if (existsSync(rootDir)) {
			const contents = readdirSync(rootDir);
			console.log(`[DB] ✅ ${rootDir} exists. Found: ${contents.join(", ")}`);
		} else {
			console.warn(
				`[DB] ⚠️ ${rootDir} directory does NOT exist. This usually means the Cloud SQL instance is not attached to the Cloud Run service.`,
			);
		}

		if (POOL_CONFIG.host?.startsWith("/")) {
			console.log(
				`[DB] 🚀 Unix socket already configured: ${POOL_CONFIG.host}`,
			);
		} else if (existsSync(socketPath)) {
			console.log(`[DB] 🔧 Injecting Unix Socket host override: ${socketPath}`);
			POOL_CONFIG.host = socketPath;
			POOL_CONFIG.port = undefined;
			POOL_CONFIG.connectionString = undefined; // Prefer explicit host if socket is found
		} else {
			console.warn(
				`[DB] ⚠️ No socket found at ${socketPath}. Attempting to proceed with current configuration...`,
			);

			// Fallback: If no socket, and we have a connection string, check if it's usable
			if (!dbUrl) {
				console.error(
					`[DB] ❌ CRITICAL: No DATABASE_URL and no Unix Socket found. Connection will likely fail.`,
				);
			}
		}
	} catch (err) {
		console.error(
			`[DB] ❌ Error in socket diagnostic: ${err instanceof Error ? err.message : String(err)}`,
		);
	}
}

// Initialize the Pool
export const pool = new Pool(POOL_CONFIG);

// Error handling for the pool
pool.on("error", (err) => {
	console.error("[DB] ❌ Unexpected error on idle client", err);
});

// Initialize Drizzle
export const db = drizzle(pool, { schema });

// ── Read Replica Routing ──────────────────────────────────────────────────────
// High-read workloads (screener, AI portfolio analytics, backtesting) can route
// to a dedicated Cloud SQL Read Replica via READ_DATABASE_URL or REPLICA_DATABASE_URL.
// If no replica is configured, transparently falls back to the primary pool/db.
const replicaUrl = process.env.READ_DATABASE_URL || process.env.REPLICA_DATABASE_URL;
let replicaPoolInstance: InstanceType<typeof Pool> | null = null;
let replicaDbInstance: ReturnType<typeof drizzle> | null = null;

if (replicaUrl) {
	const replicaInstanceName =
		process.env.REPLICA_INSTANCE_CONNECTION_NAME ||
		"fintekpro:asia-south1:fintekpro-db-replica";
	const replicaPoolConfig = parsePgUrlIntoPoolConfig(
		replicaUrl,
		{
			max: process.env.DB_READ_POOL_MAX
				? parseInt(process.env.DB_READ_POOL_MAX, 10)
				: 10,
			min: 0,
			idleTimeoutMillis: 10_000,
			connectionTimeoutMillis: isTest ? 1_000 : 10_000,
			allowExitOnIdle: true,
			statement_timeout: 30_000,
			query_timeout: 30_000,
			idle_in_transaction_session_timeout: 15_000,
		},
		replicaInstanceName,
	);
	replicaPoolInstance = new Pool(replicaPoolConfig);
	replicaPoolInstance.on("error", (err) => {
		console.warn("[DB] ⚠️ Read-replica pool error (auto-recovering):", err?.message || err);
	});
	replicaDbInstance = drizzle(replicaPoolInstance, { schema });
	console.log(
		`[DB] 📖 Dedicated Read-Replica DB initialized via READ_DATABASE_URL (${replicaPoolConfig.host?.startsWith("/cloudsql/") ? `socket=${replicaPoolConfig.host}` : "tcp"})`,
	);
}

export const readDb = replicaDbInstance || db;
export const readPool = replicaPoolInstance || pool;

// Export connection tester
export const testConnection = async () => {
	const client = await pool.connect();
	try {
		const res = await client.query("SELECT NOW()");
		return { success: true, timestamp: res.rows[0].now };
	} finally {
		client.release();
	}
};

let _poolClosing = false;

export function isPoolClosed(): boolean {
	return _poolClosing;
}

export async function closePool(): Promise<void> {
	_poolClosing = true;
	try {
		await pool.end();
		if (replicaPoolInstance) {
			await replicaPoolInstance.end();
		}
		if (prodPool && prodPool !== pool) {
			await prodPool.end();
		}
		console.log("[DB Pool] Pool closed gracefully");
	} catch (err) {
		if (!((err as Error)?.message || "").includes("end on the pool")) {
			console.error("[DB Pool] Error closing pool", err);
		}
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// PRODUCTION DB ENRICHMENT UTILITIES (Merged from db-production.ts)
// ─────────────────────────────────────────────────────────────────────────────

let prodPool: InstanceType<typeof Pool> | null = null;
let prodDb: ReturnType<typeof drizzle> | null = null;

export function getProductionDb() {
	if (prodDb) return prodDb;

	const prodUrl = process.env.PRODUCTION_DATABASE_URL;
	if (!prodUrl) {
		throw new Error(
			"[ProductionDB] PRODUCTION_DATABASE_URL not set. Enrichment runs on production only.",
		);
	}

	// Reuse primary pool when PRODUCTION_DATABASE_URL is identical to primary dbUrl
	// (prevents leaking 30-40 unmanaged Cloud SQL connections across autoscaled pods)
	if (dbUrl && prodUrl === dbUrl) {
		prodPool = pool;
		prodDb = db;
		return prodDb;
	}

	const isRailwayInternal = prodUrl.includes(".railway.internal");
	const needsSsl =
		!isRailwayInternal &&
		(prodUrl.includes("neon.tech") ||
			prodUrl.includes(".neon.") ||
			prodUrl.includes("neon.database") ||
			prodUrl.includes("rlwy.net") ||
			prodUrl.includes("railway.app"));

	prodPool = new Pool({
		connectionString: prodUrl,
		max: 5,
		idleTimeoutMillis: 10_000,
		connectionTimeoutMillis: 20_000,
		allowExitOnIdle: true,
		statement_timeout: 30_000,
		ssl: !!needsSsl,
	});

	prodPool.on("error", (err) => {
		console.warn(
			`[ProductionDB] Pool error (auto-recovering): ${err?.message || err}`,
		);
	});

	prodDb = drizzle(prodPool, { schema });
	console.log(
		"[ProductionDB] Production database connection initialized for enrichment",
	);
	return prodDb;
}

export function hasProductionDb(): boolean {
	return !!process.env.PRODUCTION_DATABASE_URL;
}

export function getEnrichmentWriteDb() {
	if (!hasProductionDb()) {
		throw new Error(
			"[ProductionDB] PRODUCTION_DATABASE_URL not set. Enrichment writes require production DB.",
		);
	}
	return getProductionDb();
}

export function getEnrichmentReadDb(devDb: any) {
	return hasProductionDb() ? getProductionDb() : devDb;
}

export function requireProductionDb(serviceName: string): boolean {
	if (!hasProductionDb()) {
		console.error(
			`[${serviceName}] ❌ PRODUCTION_DATABASE_URL not set. Enrichment runs on production only. Aborting.`,
		);
		return false;
	}
	console.log(`[${serviceName}] ✅ Connected to PRODUCTION database`);
	return true;
}

export async function closeProductionPool(): Promise<void> {
	if (prodPool) {
		try {
			await prodPool.end();
			prodPool = null;
			prodDb = null;
			console.log("[ProductionDB] Pool closed");
		} catch (err: any) {
			console.error("[ProductionDB] Error closing pool:", err?.message || err);
		}
	}
}
