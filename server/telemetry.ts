/**
 * @file telemetry.ts
 * @description FintekPro Institutional Distributed Tracing & W3C Trace Context.
 *
 * Adheres strictly to FintekPro Institutional Tier-1 Architecture:
 * - W3C Trace Context propagation (traceparent header: 00-trace_id-parent_id-flags)
 * - Distributed request correlation across Cloud Run pods and external Broker gateways
 * - High-precision span timing for database queries and external HTTP calls
 */

import { randomBytes } from "crypto";
import type { Request, Response, NextFunction } from "express";
import { logger } from "./logger";
import {
	traceContextStorage,
	getCurrentTraceContext,
	type TraceContext,
} from "./utils/trace-context";

export { traceContextStorage, getCurrentTraceContext, type TraceContext };

// Strict W3C Trace Context v00 regex (32 lowercase hex trace-id, 16 hex parent-id, 2 hex flags)
const W3C_TRACEPARENT_RE =
	/^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ALL_ZERO_TRACE_ID = "0".repeat(32);
const ALL_ZERO_SPAN_ID = "0".repeat(16);

export class TelemetryTracer {
	/**
	 * Generates a standard W3C 128-bit trace ID (32 hex characters)
	 */
	static generateTraceId(): string {
		return randomBytes(16).toString("hex");
	}

	/**
	 * Generates a standard W3C 64-bit span ID (16 hex characters)
	 */
	static generateSpanId(): string {
		return randomBytes(8).toString("hex");
	}

	/**
	 * Parse incoming W3C traceparent header or generate a new root trace
	 * Format: version-trace_id-parent_id-trace_flags (e.g. 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01)
	 */
	static extractOrStartTrace(header?: string): TraceContext {
		if (header && typeof header === "string") {
			const match = W3C_TRACEPARENT_RE.exec(header.trim().toLowerCase());
			if (match) {
				const [, traceId, parentSpanId, traceFlags] = match;
				if (traceId !== ALL_ZERO_TRACE_ID && parentSpanId !== ALL_ZERO_SPAN_ID) {
					return {
						traceId,
						parentSpanId,
						spanId: TelemetryTracer.generateSpanId(),
						traceFlags,
					};
				}
			}
		}

		return {
			traceId: TelemetryTracer.generateTraceId(),
			spanId: TelemetryTracer.generateSpanId(),
			traceFlags: "01", // sampled
		};
	}

	/**
	 * Serialize TraceContext into W3C traceparent string
	 */
	static formatTraceParent(context: TraceContext): string {
		return `00-${context.traceId}-${context.spanId}-${context.traceFlags}`;
	}
}

/**
 * Express Middleware for W3C Distributed Tracing
 */
export function distributedTracingMiddleware(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	const rawHeader = req.headers["traceparent"] as string | undefined;
	const traceContext = TelemetryTracer.extractOrStartTrace(rawHeader);

	// Attach trace properties to request and res.locals (for unified error correlation)
	(req as any).traceContext = traceContext;
	(req as any).traceId = traceContext.traceId;
	if (!res.locals) {
		(res as any).locals = {};
	}
	res.locals.traceId = traceContext.traceId;

	// Stamp outgoing response headers
	res.setHeader("x-trace-id", traceContext.traceId);
	res.setHeader("traceparent", TelemetryTracer.formatTraceParent(traceContext));

	const startTime = Date.now();
	res.on("finish", () => {
		const durationMs = Date.now() - startTime;
		if (durationMs > 500) {
			logger.warn("[Tracing] High latency transaction detected", {
				traceId: traceContext.traceId,
				path: req.originalUrl,
				method: req.method,
				statusCode: res.statusCode,
				durationMs,
			});
		}
	});

	traceContextStorage.run(traceContext, () => next());
}

/**
 * Executes an async operation within a W3C trace span for background tasks and crons.
 */
export async function withTraceSpan<T>(
	operationName: string,
	fn: (context: TraceContext) => Promise<T>,
	parentTraceId?: string,
): Promise<T> {
	const context: TraceContext = {
		traceId: parentTraceId || TelemetryTracer.generateTraceId(),
		spanId: TelemetryTracer.generateSpanId(),
		traceFlags: "01",
	};

	const startTime = Date.now();
	return traceContextStorage.run(context, async () => {
		try {
			const result = await fn(context);
			const durationMs = Date.now() - startTime;
			if (durationMs > 2000) {
				logger.info(`[Tracing] Background operation completed`, {
					event: "BACKGROUND_SPAN_COMPLETE",
					operation: operationName,
					traceId: context.traceId,
					spanId: context.spanId,
					durationMs,
				});
			}
			return result;
		} catch (error: any) {
			const durationMs = Date.now() - startTime;
			logger.error(`[Tracing] Background operation failed`, {
				event: "BACKGROUND_SPAN_FAILED",
				operation: operationName,
				traceId: context.traceId,
				spanId: context.spanId,
				durationMs,
				error: error.message || String(error),
			});
			throw error;
		}
	});
}

