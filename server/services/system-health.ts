import os from "node:os";
import { db, pool } from "../db";
import { sql } from "drizzle-orm";
import { telemetryBus } from "./engine-telemetry-bus";
import { CLOUD_RUN_JOB_SLAS } from "./job-sla-watchdog-service";

interface ServiceHealth {
	name: string;
	status: "healthy" | "degraded" | "down" | "unknown";
	responseTime?: number;
	lastCheck: string;
	message?: string;
	details?: Record<string, any>;
}

interface BackgroundJobHealth {
	name: string;
	status: "running" | "stopped" | "error";
	lastRun?: string;
	nextRun?: string;
	successRate?: number;
	message?: string;
}

interface SystemMetrics {
	uptime: number;
	memoryUsage: {
		used: number;
		total: number;
		percentage: number;
	};
	cpuUsage?: number;
	activeConnections: number;
	requestsPerMinute?: number;
}

export interface SystemHealthReport {
	overallStatus: "healthy" | "degraded" | "critical";
	timestamp: string;
	services: ServiceHealth[];
	backgroundJobs: BackgroundJobHealth[];
	metrics: SystemMetrics;
	alerts: HealthAlert[];
}

interface HealthAlert {
	id: string;
	severity: "info" | "warning" | "critical";
	service: string;
	message: string;
	timestamp: string;
	acknowledged: boolean;
}

const startTime = Date.now();

async function checkDatabaseHealth(): Promise<ServiceHealth> {
	const start = Date.now();
	try {
		await db.execute(sql`SELECT 1`);
		return {
			name: "PostgreSQL Database",
			status: "healthy",
			responseTime: Date.now() - start,
			lastCheck: new Date().toISOString(),
			message: "Connected and responsive",
		};
	} catch (error: any) {
		return {
			name: "PostgreSQL Database",
			status: "down",
			responseTime: Date.now() - start,
			lastCheck: new Date().toISOString(),
			message: error.message || "Connection failed",
		};
	}
}

async function checkExternalAPI(
	name: string,
	testFn: () => Promise<boolean>,
): Promise<ServiceHealth> {
	const start = Date.now();
	try {
		const isHealthy = await testFn();
		return {
			name,
			status: isHealthy ? "healthy" : "degraded",
			responseTime: Date.now() - start,
			lastCheck: new Date().toISOString(),
			message: isHealthy ? "Service available" : "Service responding slowly",
		};
	} catch (error: any) {
		return {
			name,
			status: "down",
			responseTime: Date.now() - start,
			lastCheck: new Date().toISOString(),
			message: error.message || "Service unavailable",
		};
	}
}

/**
 * Purpose: Check email delivery readiness across Google Workspace Gmail DWD and legacy SMTP providers.
 * Inputs: None (reads environment configuration).
 * Outputs: ServiceHealth for Email Delivery.
 * Edge cases: Reports healthy when either DWD service account, SMTP relay, or standard SMTP host is present.
 */
async function checkEmailService(): Promise<ServiceHealth> {
	const dwdConfigured = Boolean(process.env.GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON);
	const relayConfigured = Boolean(process.env.GOOGLE_WORKSPACE_SMTP_RELAY_HOST);
	const smtpConfigured = Boolean(process.env.SMTP_HOST || process.env.EMAIL_HOST);
	const configured = dwdConfigured || relayConfigured || smtpConfigured;
	return {
		name: "Email Service",
		status: configured ? "healthy" : "degraded",
		lastCheck: new Date().toISOString(),
		message: dwdConfigured
			? "Google Workspace Gmail DWD configured"
			: relayConfigured
				? "Google Workspace SMTP relay configured"
				: smtpConfigured
					? "SMTP configured"
					: "No email provider configured",
		details: {
			googleWorkspaceDwd: dwdConfigured,
			googleWorkspaceRelay: relayConfigured,
			smtp: smtpConfigured,
		},
	};
}

/**
 * Purpose: Check SMS and WhatsApp messaging provider readiness.
 * Inputs: None (reads environment configuration).
 * Outputs: ServiceHealth for Messaging (SMS / WhatsApp).
 * Edge cases: Accepts Fast2SMS, Meta WhatsApp Cloud API, or Twilio credentials.
 */
async function checkSMSService(): Promise<ServiceHealth> {
	const fast2sms = Boolean(process.env.FAST2SMS_API_KEY);
	const whatsapp = Boolean(process.env.META_WHATSAPP_ACCESS_TOKEN);
	const twilio = Boolean(
		process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN,
	);
	const providers: string[] = [];
	if (fast2sms) providers.push("Fast2SMS");
	if (whatsapp) providers.push("Meta WhatsApp");
	if (twilio) providers.push("Twilio");
	const configured = providers.length > 0;
	return {
		name: "SMS & Messaging",
		status: configured ? "healthy" : "degraded",
		lastCheck: new Date().toISOString(),
		message: configured
			? `${providers.join(", ")} configured`
			: "No SMS/WhatsApp credentials configured",
		details: { fast2sms, whatsapp, twilio },
	};
}

/**
 * Purpose: Check cache backend configuration (Redis vs Zero-Redis PostgreSQL fallback).
 * Inputs: None (reads REDIS_URL environment variable).
 * Outputs: ServiceHealth for Cache Layer.
 * Edge cases: Treats unset REDIS_URL as healthy Zero-Redis PostgreSQL mode.
 */
async function checkCacheService(): Promise<ServiceHealth> {
	const redisConfigured = Boolean(process.env.REDIS_URL);
	return {
		name: "Cache Layer",
		status: "healthy",
		lastCheck: new Date().toISOString(),
		message: redisConfigured
			? "Redis configured"
			: "Zero-Redis PostgreSQL mode",
		details: { redisConfigured },
	};
}

async function checkPaymentGateway(): Promise<ServiceHealth> {
	const cashfreeConfigured = !!(
		(process.env.CASHFREE_PG_APP_ID || process.env.CASHFREE_APP_ID) &&
		(process.env.CASHFREE_PG_SECRET_KEY || process.env.CASHFREE_SECRET_KEY)
	);
	return {
		name: "Payment Gateway (Cashfree)",
		status: cashfreeConfigured ? "healthy" : "degraded",
		lastCheck: new Date().toISOString(),
		message: cashfreeConfigured
			? "Cashfree PG configured"
			: "Cashfree PG credentials missing (CASHFREE_PG_APP_ID / CASHFREE_PG_SECRET_KEY)",
	};
}

async function checkAIService(): Promise<ServiceHealth> {
	const geminiConfigured = !!process.env.GEMINI_API_KEY;
	const openaiConfigured = !!process.env.OPENAI_API_KEY;
	const anyConfigured = geminiConfigured || openaiConfigured;
	return {
		name: "AI Service (Gemini/OpenAI)",
		status: anyConfigured ? "healthy" : "degraded",
		lastCheck: new Date().toISOString(),
		message: geminiConfigured
			? "Gemini API configured"
			: openaiConfigured
				? "OpenAI configured"
				: "No AI API key configured",
		details: { gemini: geminiConfigured, openai: openaiConfigured },
	};
}

async function checkVerificationAPIs(): Promise<ServiceHealth> {
	const sandboxConfigured = !!process.env.SANDBOX_API_KEY;
	const cashfreeVerify = !!(
		process.env.CASHFREE_SECUREID_APP_ID ||
		process.env.CASHFREE_VERIFICATION_APP_ID ||
		process.env.CASHFREE_PG_APP_ID ||
		process.env.CASHFREE_APP_ID
	);
	return {
		name: "KYC Verification APIs",
		status: sandboxConfigured || cashfreeVerify ? "healthy" : "degraded",
		lastCheck: new Date().toISOString(),
		message: sandboxConfigured
			? "Sandbox.co.in configured"
			: cashfreeVerify
				? "Cashfree verification ready"
				: "No verification API configured",
		details: { sandbox: sandboxConfigured, cashfree: cashfreeVerify },
	};
}

/**
 * Purpose: Derive background Cloud Run job health from real telemetryBus entries rather than synthetic timestamps.
 * Inputs: None.
 * Outputs: Array of BackgroundJobHealth mapped from CLOUD_RUN_JOB_SLAS.
 * Edge cases: Jobs that execute in separate Cloud Run Job containers show no fabricated lastRun/successRate on web pods.
 */
function getBackgroundJobs(): BackgroundJobHealth[] {
	const statuses = telemetryBus.getAllStatuses();
	const byId = new Map(statuses.map((s) => [s.engineId, s]));

	return CLOUD_RUN_JOB_SLAS.map((def) => {
		const eng = byId.get(def.jobName);
		if (eng && eng.reportCount > 0) {
			const status: BackgroundJobHealth["status"] =
				eng.health === "critical" ? "error" : "running";
			return {
				name: def.jobName,
				status,
				lastRun: eng.lastReportedAt ?? undefined,
				successRate: Math.round((1 - eng.errorRate) * 1000) / 10,
				message: def.description,
			};
		}
		return {
			name: def.jobName,
			status: "running",
			lastRun: undefined,
			message: `Managed by Cloud Scheduler — ${def.description} (no local run recorded on this pod)`,
		};
	});
}

/**
 * Purpose: Collect real Node.js heap/memory, uptime, and PostgreSQL pool utilization metrics using ESM `node:os`.
 * Inputs: None.
 * Outputs: SystemMetrics snapshot.
 * Edge cases: Safely defaults pool counts to 0 if pool introspection fields are unavailable.
 */
function getSystemMetrics(): SystemMetrics {
	const memUsage = process.memoryUsage();
	const totalHostMem = os.totalmem();
	const totalCount = typeof (pool as any)?.totalCount === "number" ? (pool as any).totalCount : 0;
	const idleCount = typeof (pool as any)?.idleCount === "number" ? (pool as any).idleCount : 0;
	const activeConnections = Math.max(0, totalCount - idleCount);

	return {
		uptime: Math.floor((Date.now() - startTime) / 1000),
		memoryUsage: {
			used: memUsage.heapUsed,
			total: totalHostMem || memUsage.heapTotal,
			percentage:
				memUsage.heapTotal > 0
					? Math.round((memUsage.heapUsed / memUsage.heapTotal) * 100)
					: 0,
		},
		activeConnections,
	};
}

function generateAlerts(
	services: ServiceHealth[],
	jobs: BackgroundJobHealth[],
): HealthAlert[] {
	const alerts: HealthAlert[] = [];

	services.forEach((service) => {
		if (service.status === "down") {
			alerts.push({
				id: `service-${service.name}-${Date.now()}`,
				severity: "critical",
				service: service.name,
				message: `${service.name} is down: ${service.message}`,
				timestamp: new Date().toISOString(),
				acknowledged: false,
			});
		} else if (service.status === "degraded") {
			alerts.push({
				id: `service-${service.name}-${Date.now()}`,
				severity: "warning",
				service: service.name,
				message: `${service.name} is degraded: ${service.message}`,
				timestamp: new Date().toISOString(),
				acknowledged: false,
			});
		}
	});

	jobs.forEach((job) => {
		if (job.status === "error") {
			alerts.push({
				id: `job-${job.name}-${Date.now()}`,
				severity: "critical",
				service: job.name,
				message: `Background job ${job.name} has errors`,
				timestamp: new Date().toISOString(),
				acknowledged: false,
			});
		}
	});

	return alerts;
}

export async function getSystemHealth(): Promise<SystemHealthReport> {
	const services = await Promise.all([
		checkDatabaseHealth(),
		checkEmailService(),
		checkSMSService(),
		checkPaymentGateway(),
		checkAIService(),
		checkVerificationAPIs(),
		checkCacheService(),
	]);

	const backgroundJobs = getBackgroundJobs();
	const metrics = getSystemMetrics();
	const alerts = generateAlerts(services, backgroundJobs);

	const criticalCount = services.filter((s) => s.status === "down").length;
	const degradedCount = services.filter((s) => s.status === "degraded").length;

	let overallStatus: "healthy" | "degraded" | "critical" = "healthy";
	if (criticalCount > 0) {
		overallStatus = "critical";
	} else if (degradedCount > 2) {
		overallStatus = "degraded";
	}

	return {
		overallStatus,
		timestamp: new Date().toISOString(),
		services,
		backgroundJobs,
		metrics,
		alerts,
	};
}

/**
 * Purpose: Perform real lightweight dependency probes (DB query latency and engine telemetry bus count).
 * Inputs: None.
 * Outputs: Probe summaries with real measured latency and status.
 * Edge cases: Returns status "error" with measured latency if DB ping fails.
 */
export async function getEndpointHealth(): Promise<
	{ endpoint: string; status: string; latency: number }[]
> {
	const dbStart = Date.now();
	let dbStatus = "healthy";
	try {
		await db.execute(sql`SELECT 1`);
	} catch {
		dbStatus = "error";
	}
	const dbLatency = Date.now() - dbStart;

	const busStart = Date.now();
	let busStatus = "healthy";
	try {
		const engineCount = telemetryBus.getAllStatuses().length;
		if (engineCount === 0) busStatus = "degraded";
	} catch {
		busStatus = "error";
	}
	const busLatency = Date.now() - busStart;

	return [
		{ endpoint: "postgresql://select-1", status: dbStatus, latency: dbLatency },
		{ endpoint: "telemetry-bus://registered-engines", status: busStatus, latency: busLatency },
	];
}
