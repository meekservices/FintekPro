/* eslint-disable no-console */
/**
 * Production-Grade Structured Logger
 *
 * Provides consistent, structured logging across the application
 * with support for different log levels, context, and metadata.
 *
 * In production, logs are JSON-formatted for easy parsing by log aggregators.
 * In development, logs are human-readable for better developer experience.
 *
 * PII GUARDRAIL (production only): console.* is overridden to mask
 * PAN, Aadhaar, Indian phone numbers, and email addresses before any
 * string reaches Cloud Logging.
 *
 * NOTE: console.* is intentionally used here — this IS the logger transport.
 * The no-console ESLint rule is disabled at file scope for this reason.
 */

import { db } from "./db";
import { aiGovernanceAuditLogs } from "../shared/schema/ai";
import { aiAuditLogs } from "../shared/schema/admin-copilot";
import { v4 as uuidv4 } from "uuid";
import { randomUUID } from "crypto";
import {
	GovernanceInput,
	GovernanceOutput,
} from "./services/ai-governance/types";

export interface AuditEntry {
	userId?: string;
	userRole?: string;
	agentType: string;
	agentAction: string;
	entityId?: string;
	entityType?: string;
	inputContext?: Record<string, unknown>;
	outputSummary?: string;
	confidenceScore?: number;
	modelVersion?: string;
	approvalStatus?: string;
	approvingAdmin?: string;
	externalApiCalled?: boolean;
	externalService?: string;
	externalCallStatus?: string;
	externalCallMs?: number;
	latencyMs?: number;
	status?: string;
	errorCode?: string;
	errorMessage?: string;
	retryable?: boolean;
	source?: string;
}

export class AIGovernanceAuditLogger {
	async logGovernanceDecision(
		input: GovernanceInput,
		output: GovernanceOutput,
		traceId?: string,
	): Promise<string> {
		const auditId = uuidv4();

		// We do not await this insertion, it fires in the background (fire-and-forget) to minimize latency overhead < 300ms
		db.insert(aiGovernanceAuditLogs)
			.values({
				auditId,
				userId: input.user_id,
				inputQuery: input.query,
				aiRawOutput: input.ai_output || {},
				finalOutput: output.final_output,
				decision: output.decision,
				violations: output.violations,
				riskFlags: output.risk_flags || [],
				modelVersion: input.ai_output?.model_version || "unknown-version",
				traceId: traceId || input.trace_id || auditId,
			})
			.execute()
			.catch((err) => {
				console.error(
					`[AAGE Critical Failure] Failed to append AI Governance Log: ${err.message}`,
				);
			});

		return auditId;
	}
}

export const aiGovernanceAuditLogger = new AIGovernanceAuditLogger();

export async function auditLog(entry: AuditEntry): Promise<string> {
	const auditId = randomUUID();

	try {
		await db.insert(aiAuditLogs).values({
			...entry,
			id: auditId,
			modelVersion: entry.modelVersion ?? "gemini-2.5-flash",
			source: entry.source ?? "api",
			status: entry.status ?? "success",
		});
	} catch (dbErr: any) {
		// Fallback: emit to Cloud Logging — never fail the caller
		console.error("[AuditLogger] DB insert failed — fallback to console log", {
			auditId,
			agentType: entry.agentType,
			agentAction: entry.agentAction,
			error: dbErr?.message,
		});
		console.log("[AUDIT_FALLBACK]", JSON.stringify({ auditId, ...entry }));
	}

	return auditId;
}

export function logCopilotEvent(
	event: string,
	userId: string | undefined,
	latencyMs: number,
	status: "success" | "failure" | "partial",
	extra?: Record<string, unknown>,
): void {
	console.log(
		JSON.stringify({
			event,
			user_id: userId,
			latency_ms: latencyMs,
			status,
			...extra,
			timestamp: new Date().toISOString(),
		}),
	);
}

// ─────────────────────────────────────────────────────────────────────────────
// PII Scrubber — production console override
// ─────────────────────────────────────────────────────────────────────────────

import { getCurrentTraceContext } from "./utils/trace-context";

/**
 * Regex patterns for sensitive Indian financial data.
 * Applied in order — more specific patterns first.
 * Scoped to avoid corrupting Unix millisecond timestamps or numeric telemetry IDs.
 */
const PII_PATTERNS: [RegExp, string][] = [
	// PAN: 5 letters + 4 digits + 1 letter (e.g. ABCDE1234F)
	[/\b[A-Z]{5}[0-9]{4}[A-Z]\b/g, "[PAN-REDACTED]"],
	// Aadhaar: 4-4-4 formatted (starts with 2-9 per UIDAI spec) or labeled 12-digit Aadhaar
	[/\b[2-9]\d{3}[ -]\d{4}[ -]\d{4}\b/g, "[AADHAAR-REDACTED]"],
	[/\b(aadhaar|uidai)(["'\s:=]{1,6})[2-9]\d{11}\b/gi, "$1$2[AADHAAR-REDACTED]"],
	// Indian mobile: optional +91/91/0 prefix, then 10-digit starting 6-9 (not inside longer numbers)
	[/(?<!\d)(?:\+91|91|0)?[6-9]\d{9}(?!\d)/g, "[PHONE-REDACTED]"],
	// Email address
	[/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g, "[EMAIL-REDACTED]"],
	// IFSC code (4 letters + 0 + 6 alphanumeric)
	[/\b[A-Z]{4}0[A-Z0-9]{6}\b/g, "[IFSC-REDACTED]"],
	// Bank account numbers (9-18 digits only in bank/account context — preserves Unix ms timestamps & IDs)
	[/\b(account|acct|a\/c|bank)(?:[\s_-]*(?:no\.?|number|#))?(["'\s:=]{1,6})\d{9,18}\b/gi, "$1$2[ACCOUNT-REDACTED]"],
	// Sensitive auth keys in logs (otp, password, token, secret, authorization)
	[/("(?:otp|password|loginPin|pin|token|secret|apiKey|accessToken|refreshToken)"\s*:\s*")[^"]*(")/gi, "$1[SECRET-REDACTED]$2"],
	[/\b(otp|password|pin|token|secret)\s*=\s*[^\s,;]+/gi, "$1=[SECRET-REDACTED]"],
];

function scrubPii(raw: string): string {
	let out = raw;
	for (const [pattern, replacement] of PII_PATTERNS) {
		out = out.replace(pattern, replacement);
	}
	return out;
}

function safeJson(arg: unknown): string {
	const seen = new WeakSet();
	return (
		JSON.stringify(arg, (_key, value) => {
			if (typeof value === "object" && value !== null) {
				if (seen.has(value)) return "[Circular]";
				seen.add(value);
			}
			return value;
		}) ?? String(arg)
	);
}

function serializeArg(arg: unknown): string {
	if (arg === null) return "null";
	if (arg === undefined) return "undefined";
	if (typeof arg === "string") return arg;
	if (arg instanceof Error)
		return `${arg.name}: ${arg.message}${arg.stack ? "\n" + arg.stack : ""}`;
	if (Array.isArray(arg)) return safeJson(arg);
	if (typeof arg === "object") return safeJson(arg);
	return String(arg);
}

/**
 * Overrides console.log/warn/error/info/debug in production to scrub PII
 * before any string reaches Cloud Logging / stdout.
 *
 * Call order: caller → scrubPii → original console method.
 * No-op in development.
 *
 * @purpose  Prevent PAN, Aadhaar, phone, email from leaking into Cloud Logging
 * @inputs   NODE_ENV
 * @outputs  Mutates global console (production only)
 * @edge     Large objects are JSON.stringify'd — circular refs are caught
 */
function installPiiScrubber(): void {
	if (process.env.NODE_ENV !== "production") return;

	const methods = ["log", "warn", "error", "info", "debug"] as const;

	for (const method of methods) {
		const original = console[method].bind(console);
		console[method] = (...args: unknown[]) => {
			const scrubbed = args.map((a) => scrubPii(serializeArg(a)));
			original(...scrubbed);
		};
	}
}

// Install immediately at module load (before any other logger usage)
installPiiScrubber();

type LogLevel = "debug" | "info" | "warn" | "error" | "fatal";

interface LogContext {
	[key: string]: any;
}

interface LogEntry {
	timestamp: string;
	severity: "DEBUG" | "INFO" | "WARNING" | "ERROR" | "CRITICAL";
	level: LogLevel;
	message: string;
	trace_id?: string;
	span_id?: string;
	context?: LogContext;
	error?: {
		message: string;
		stack?: string;
		name?: string;
	};
}

const GCP_SEVERITY_MAP: Record<LogLevel, LogEntry["severity"]> = {
	debug: "DEBUG",
	info: "INFO",
	warn: "WARNING",
	error: "ERROR",
	fatal: "CRITICAL",
};

const LOG_LEVELS: Record<LogLevel, number> = {
	debug: 0,
	info: 1,
	warn: 2,
	error: 3,
	fatal: 4,
};

class Logger {
	private minLevel: LogLevel;
	private isProduction: boolean;

	constructor() {
		this.isProduction = process.env.NODE_ENV === "production";
		this.minLevel =
			(process.env.LOG_LEVEL as LogLevel) ||
			(this.isProduction ? "info" : "debug");
	}

	private shouldLog(level: LogLevel): boolean {
		return LOG_LEVELS[level] >= LOG_LEVELS[this.minLevel];
	}

	private formatLog(entry: LogEntry): string {
		if (this.isProduction) {
			// JSON format for production (easy to parse by log aggregators)
			return JSON.stringify(entry);
		}
		// Human-readable format for development
		const emoji = {
			debug: "🐛",
			info: "ℹ️",
			warn: "⚠️",
			error: "❌",
			fatal: "💀",
		}[entry.level];

		let output = `${emoji} [${entry.level.toUpperCase()}] ${entry.message}`;

		if (entry.context && Object.keys(entry.context).length > 0) {
			output += ` | ${JSON.stringify(entry.context)}`;
		}

		if (entry.error) {
			output += `\n  Error: ${entry.error.message}`;
			if (entry.error.stack) {
				output += `\n  Stack: ${entry.error.stack}`;
			}
		}

		return output;
	}

	private log(
		level: LogLevel,
		message: string,
		context?: LogContext,
		error?: Error,
	): void {
		if (!this.shouldLog(level)) return;

		const traceCtx = getCurrentTraceContext();
		const entry: LogEntry = {
			timestamp: new Date().toISOString(),
			severity: GCP_SEVERITY_MAP[level],
			level,
			message,
			...(traceCtx ? { trace_id: traceCtx.traceId, span_id: traceCtx.spanId } : {}),
			context,
		};

		if (error) {
			entry.error = {
				message: error.message,
				stack: error.stack,
				name: error.name,
			};
		}

		const formatted = this.formatLog(entry);

		// Output to appropriate stream
		if (level === "error" || level === "fatal") {
			console.error(formatted);
		} else if (level === "warn") {
			console.warn(formatted);
		} else {
			console.log(formatted);
		}
	}

	debug(message: string, context?: LogContext): void {
		this.log("debug", message, context);
	}

	info(message: string, context?: LogContext): void {
		this.log("info", message, context);
	}

	warn(message: string, context?: LogContext): void {
		this.log("warn", message, context);
	}

	error(
		message: string,
		contextOrError?: LogContext | Error | unknown,
		error?: Error,
	): void {
		if (contextOrError instanceof Error) {
			this.log("error", message, undefined, contextOrError);
		} else if (contextOrError && typeof contextOrError === "object") {
			this.log("error", message, contextOrError as LogContext, error);
		} else if (contextOrError !== undefined) {
			this.log("error", message, undefined, new Error(String(contextOrError)));
		} else {
			this.log("error", message, undefined, error);
		}
	}

	fatal(
		message: string,
		contextOrError?: LogContext | Error | unknown,
		error?: Error,
	): void {
		if (contextOrError instanceof Error) {
			this.log("fatal", message, undefined, contextOrError);
		} else if (contextOrError && typeof contextOrError === "object") {
			this.log("fatal", message, contextOrError as LogContext, error);
		} else if (contextOrError !== undefined) {
			this.log("fatal", message, undefined, new Error(String(contextOrError)));
		} else {
			this.log("fatal", message, undefined, error);
		}
	}

	// Convenience methods for common patterns
	http(
		method: string,
		path: string,
		statusCode: number,
		duration: number,
		context?: LogContext,
	): void {
		this.info(`${method} ${path} ${statusCode} in ${duration}ms`, context);
	}

	service(serviceName: string, message: string, context?: LogContext): void {
		this.info(`[${serviceName}] ${message}`, context);
	}

	serviceError(
		serviceName: string,
		message: string,
		error?: Error,
		context?: LogContext,
	): void {
		this.error(`[${serviceName}] ${message}`, context, error);
	}
}

// Export singleton instance
export const logger = new Logger();

// Export the scrubber for testing
export { scrubPii };

// Export convenience functions for backward compatibility
export const log = {
	debug: (msg: string, ctx?: LogContext) => logger.debug(msg, ctx),
	info: (msg: string, ctx?: LogContext) => logger.info(msg, ctx),
	warn: (msg: string, ctx?: LogContext) => logger.warn(msg, ctx),
	error: (msg: string, errOrCtx?: Error | LogContext | unknown, err?: Error) =>
		logger.error(msg, errOrCtx, err),
	fatal: (msg: string, errOrCtx?: Error | LogContext | unknown, err?: Error) =>
		logger.fatal(msg, errOrCtx, err),
	http: (
		method: string,
		path: string,
		status: number,
		duration: number,
		ctx?: LogContext,
	) => logger.http(method, path, status, duration, ctx),
	service: (name: string, msg: string, ctx?: LogContext) =>
		logger.service(name, msg, ctx),
	serviceError: (name: string, msg: string, err?: Error, ctx?: LogContext) =>
		logger.serviceError(name, msg, err, ctx),
};

// ─────────────────────────────────────────────────────────────────────────────
// Cron Job Structured Logger Helper
// GCR Rule: "Every module must emit structured logs: { event, latency_ms, status }"
// ─────────────────────────────────────────────────────────────────────────────

export interface CronJobResult {
	/** Records inserted / updated / processed */
	recordsProcessed?: number;
	/** Optional details map for additional context */
	details?: Record<string, unknown>;
}

/**
 * Emits a GCR-compliant structured log entry for a cron job execution.
 *
 * @param jobName - Human-readable job identifier (e.g. "daily-error-digest")
 * @param startMs - Date.now() captured at the start of the job
 * @param status  - "success" | "failure" | "skipped"
 * @param result  - Optional counts and details
 * @param err     - Optional error (logged at error level if provided)
 *
 * @example
 * const t0 = Date.now();
 * try {
 *   const n = await runJob();
 *   logCronJob("my-job", t0, "success", { recordsProcessed: n });
 * } catch (e) {
 *   logCronJob("my-job", t0, "failure", {}, e as Error);
 * }
 */
export function logCronJob(
	jobName: string,
	startMs: number,
	status: "success" | "failure" | "skipped",
	result: CronJobResult = {},
	err?: Error,
): void {
	const latency_ms = Date.now() - startMs;
	const entry = {
		event: "CRON_JOB_COMPLETE",
		job_name: jobName,
		status,
		latency_ms,
		records_processed: result.recordsProcessed ?? 0,
		...result.details,
		timestamp: new Date().toISOString(),
	};

	if (status === "failure" && err) {
		logger.error(`[CRON:${jobName}] Job failed`, { ...entry }, err);
	} else if (status === "skipped") {
		logger.info(`[CRON:${jobName}] Job skipped`, entry);
	} else {
		logger.info(`[CRON:${jobName}] Job complete`, entry);
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// GCR v1.0 §5 / FASP-AI v1.0 — Domain-Specific Structured Log Helpers
//
// These typed wrappers standardise the log shape for rebalancing, Black Swan,
// and model-upgrade events. Using helpers instead of ad-hoc logger.info() calls
// guarantees every event has the mandatory { engine_version, latency_ms } fields.
// ─────────────────────────────────────────────────────────────────────────────

export interface RebalanceEventPayload {
	portfolio_id: string;
	event:
		| "REBALANCE_QUEUED_FOR_APPROVAL"
		| "AUTO_REBALANCE_APPLIED"
		| "REBALANCE_SCAN_COMPLETE"
		| "REBALANCE_NO_ACTION"
		| "CALENDAR_REBALANCE_RUN_START"
		| "CALENDAR_REBALANCE_RUN_COMPLETE";
	triggers?: string[];
	swaps_applied?: number;
	swaps_queued?: number;
	engine_version: string;
	model_version?: string;
	latency_ms: number;
	status: "success" | "skipped" | "error" | "suspended";
	[key: string]: unknown;
}

/**
 * Emits a GCR-compliant structured log event for rebalancing operations.
 *
 * @param payload - Rebalance event data including portfolio_id, event name, and audit fields.
 *
 * @example
 * logRebalanceEvent({
 *   portfolio_id: pid,
 *   event: "AUTO_REBALANCE_APPLIED",
 *   triggers: ["alpha_breach"],
 *   swaps_applied: 2,
 *   engine_version: MODEL_VERSION,
 *   latency_ms: Date.now() - t0,
 *   status: "success",
 * });
 */
export function logRebalanceEvent(payload: RebalanceEventPayload): void {
	logger.info(`[Rebalance] ${payload.event}`, {
		...payload,
		user_id: payload.user_id ?? "system",
		timestamp: new Date().toISOString(),
	});
}

/**
 * Emits a REBALANCE_SUSPENDED_BLACK_SWAN log event — FASP-AI §24.1.
 * Used whenever the 10σ Black Swan gate fires and suspends all auto-rebalancing.
 *
 * @param callerFn - The function name that was suspended (for tracing).
 * @param volatilitySigma - Current measured volatility level in σ units.
 * @param engineVersion - Model/engine version string for audit trail.
 */
export function logBlackSwanTrigger(
	callerFn: string,
	volatilitySigma: number,
	engineVersion: string,
): void {
	logger.warn(`[BlackSwan] Auto-rebalancing suspended by 10σ gate — ${callerFn}`, {
		event: "REBALANCE_SUSPENDED_BLACK_SWAN",
		user_id: "system",
		caller: callerFn,
		volatility_sigma: volatilitySigma,
		sigma_threshold: 10,
		engine_version: engineVersion,
		latency_ms: 0,
		status: "suspended",
		timestamp: new Date().toISOString(),
	});
}

export interface ModelUpgradeEventPayload {
	model_name: string;
	old_version: string;
	new_version: string;
	upgrade_reason: string;
	engine_version: string;
	latency_ms?: number;
	[key: string]: unknown;
}

/**
 * Emits a MODEL_VERSION_UPGRADED structured log event.
 * Required by GCR §3.2 whenever model algorithm or thresholds change.
 *
 * @param payload - Model upgrade metadata including old/new versions and reason.
 */
export function logModelUpgradeEvent(payload: ModelUpgradeEventPayload): void {
	logger.info(`[ModelGovernance] Model upgraded: ${payload.model_name}`, {
		...payload,
		event: "MODEL_VERSION_UPGRADED",
		user_id: "system",
		timestamp: new Date().toISOString(),
		latency_ms: payload.latency_ms ?? 0,
		status: "success",
	});
}
