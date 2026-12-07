/**
 * @module engine-envelope
 * @description Institutional GCR v1.0 & FASP-AI v1.0 Engine Execution Envelope.
 *
 * Purpose:
 *   Provides a single, strictly-typed wrapper (`withEngineEnvelope` / `withEngineEnvelopeSync`)
 *   so every financial and advisory engine in FintekPro automatically satisfies:
 *   - Deterministic metadata: `engine_version` and `calculation_timestamp`
 *   - Explainability layer: `inputs_used`, `formula_applied`, `intermediate_steps`
 *   - Observability: structured JSON logs `{ event, user_id, latency_ms, status }`
 *   - Telemetry: non-blocking emission to `engine-telemetry-bus`
 *   - Self-healing: bounded retries with exponential backoff (max 3) for transient errors
 *
 * @version 1.0.0
 */

import { logger } from "../logger";
import { telemetryBus, type EngineCategory } from "./engine-telemetry-bus";

export const ENGINE_ENVELOPE_VERSION = "1.0.0";

export interface EngineExplainability {
  inputs_used: Record<string, unknown>;
  formula_applied: string;
  intermediate_steps: Record<string, unknown>;
}

export interface EngineEnvelopeResult<T> {
  engine_id: string;
  engine_version: string;
  calculation_timestamp: string;
  data: T;
  explainability: EngineExplainability;
  meta: {
    latency_ms: number;
    retry_attempts: number;
    degraded: boolean;
    warnings: string[];
  };
}

export interface EngineEnvelopeOptions<T> {
  engineId: string;
  engineName: string;
  engineVersion: string;
  category: EngineCategory;
  userId?: string;
  /** Inputs captured for GCR v1.0 explainability & audit */
  inputsUsed: Record<string, unknown>;
  /** Human-readable formula or methodology applied */
  formulaApplied: string;
  /** Optional custom timestamp (for deterministic replay/testing) */
  calculationTimestamp?: string;
  /** Number of items processed (defaults to 1) */
  itemsProcessed?: number;
  /** Quality score extractor (0-100, defaults to 95 on success, 50 on degraded fallback) */
  getQualityScore?: (result: T) => number;
  /** Optional intermediate steps extractor */
  getIntermediateSteps?: (result: T) => Record<string, unknown>;
  /** Max retries for transient failures (capped at 3 per GCR v1.0) */
  maxRetries?: number;
  /** Base backoff delay in ms (default 150ms) */
  baseBackoffMs?: number;
  /** Optional fallback producer if all retries fail */
  fallback?: (error: unknown) => T | Promise<T>;
}

function isTransientError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes("timeout") ||
    msg.includes("econnreset") ||
    msg.includes("econnrefused") ||
    msg.includes("429") ||
    msg.includes("503") ||
    msg.includes("temporarily unavailable")
  );
}

/**
 * Executes an asynchronous engine computation inside the GCR v1.0 institutional envelope.
 *
 * @param options - Engine metadata, explainability inputs, retry & fallback config
 * @param fn - Core engine computation function
 * @returns Standardized `EngineEnvelopeResult<T>` with version, timestamp, explainability, and telemetry
 * @edgeCases Retries transient failures up to 3 times with exponential backoff; invokes `fallback` if provided instead of crashing.
 */
export async function withEngineEnvelope<T>(
  options: EngineEnvelopeOptions<T>,
  fn: () => Promise<T>,
): Promise<EngineEnvelopeResult<T>> {
  const start = Date.now();
  const maxRetries = Math.min(3, Math.max(0, options.maxRetries ?? 0));
  const baseBackoffMs = options.baseBackoffMs ?? 150;
  const warnings: string[] = [];
  let attempt = 0;
  let lastError: unknown;

  while (attempt <= maxRetries) {
    try {
      const data = await fn();
      const latencyMs = Date.now() - start;
      const qualityScore = options.getQualityScore ? options.getQualityScore(data) : 95;
      const timestamp = options.calculationTimestamp ?? new Date().toISOString();

      telemetryBus.report({
        engineId: options.engineId,
        engineName: options.engineName,
        category: options.category,
        reportedAt: timestamp,
        latencyMs,
        qualityScore,
        itemsProcessed: options.itemsProcessed ?? 1,
        errorCount: 0,
        meta: {
          engineVersion: options.engineVersion,
          retryAttempts: attempt,
          degraded: false,
        },
      });

      logger.info(`[EngineEnvelope] ${options.engineId} completed`, {
        event: "ENGINE_EXECUTION_COMPLETED",
        engine_id: options.engineId,
        engine_version: options.engineVersion,
        user_id: options.userId ?? "system",
        latency_ms: latencyMs,
        status: "success",
      });

      return {
        engine_id: options.engineId,
        engine_version: options.engineVersion,
        calculation_timestamp: timestamp,
        data,
        explainability: {
          inputs_used: options.inputsUsed,
          formula_applied: options.formulaApplied,
          intermediate_steps: options.getIntermediateSteps ? options.getIntermediateSteps(data) : {},
        },
        meta: {
          latency_ms: latencyMs,
          retry_attempts: attempt,
          degraded: false,
          warnings,
        },
      };
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries && isTransientError(err)) {
        const delayMs = baseBackoffMs * Math.pow(2, attempt);
        warnings.push(`Transient failure on attempt ${attempt + 1}; retrying after ${delayMs}ms`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        attempt++;
        continue;
      }
      break;
    }
  }

  const latencyMs = Date.now() - start;
  const errMsg = lastError instanceof Error ? lastError.message : String(lastError);

  if (options.fallback) {
    const fallbackData = await options.fallback(lastError);
    warnings.push(`Primary execution failed (${errMsg}); returned degraded fallback result`);

    telemetryBus.report({
      engineId: options.engineId,
      engineName: options.engineName,
      category: options.category,
      reportedAt: options.calculationTimestamp ?? new Date().toISOString(),
      latencyMs,
      qualityScore: 55,
      itemsProcessed: options.itemsProcessed ?? 1,
      errorCount: 1,
      meta: {
        engineVersion: options.engineVersion,
        retryAttempts: attempt,
        degraded: true,
        error: errMsg,
      },
    });

    logger.warn(`[EngineEnvelope] ${options.engineId} degraded fallback`, {
      event: "ENGINE_EXECUTION_DEGRADED",
      engine_id: options.engineId,
      engine_version: options.engineVersion,
      user_id: options.userId ?? "system",
      latency_ms: latencyMs,
      status: "degraded",
    });

    return {
      engine_id: options.engineId,
      engine_version: options.engineVersion,
      calculation_timestamp: options.calculationTimestamp ?? new Date().toISOString(),
      data: fallbackData,
      explainability: {
        inputs_used: options.inputsUsed,
        formula_applied: `${options.formulaApplied} [FALLBACK]`,
        intermediate_steps: options.getIntermediateSteps ? options.getIntermediateSteps(fallbackData) : {},
      },
      meta: {
        latency_ms: latencyMs,
        retry_attempts: attempt,
        degraded: true,
        warnings,
      },
    };
  }

  telemetryBus.report({
    engineId: options.engineId,
    engineName: options.engineName,
    category: options.category,
    reportedAt: options.calculationTimestamp ?? new Date().toISOString(),
    latencyMs,
    qualityScore: 0,
    itemsProcessed: 0,
    errorCount: 1,
    meta: {
      engineVersion: options.engineVersion,
      retryAttempts: attempt,
      error: errMsg,
    },
  });

  logger.error(`[EngineEnvelope] ${options.engineId} failed`, {
    event: "ENGINE_EXECUTION_FAILED",
    engine_id: options.engineId,
    engine_version: options.engineVersion,
    user_id: options.userId ?? "system",
    latency_ms: latencyMs,
    status: "error",
  });

  throw lastError;
}

/**
 * Executes a synchronous deterministic engine computation inside the GCR v1.0 envelope.
 *
 * @param options - Engine metadata and explainability inputs
 * @param fn - Synchronous deterministic calculation
 * @returns Standardized `EngineEnvelopeResult<T>`
 * @edgeCases Records error telemetry and rethrows if `fn` throws and no synchronous `fallback` is supplied.
 */
export function withEngineEnvelopeSync<T>(
  options: Omit<EngineEnvelopeOptions<T>, "maxRetries" | "baseBackoffMs" | "fallback"> & {
    fallback?: (error: unknown) => T;
  },
  fn: () => T,
): EngineEnvelopeResult<T> {
  const start = Date.now();
  try {
    const data = fn();
    const latencyMs = Date.now() - start;
    const qualityScore = options.getQualityScore ? options.getQualityScore(data) : 95;

    telemetryBus.report({
      engineId: options.engineId,
      engineName: options.engineName,
      category: options.category,
      reportedAt: options.calculationTimestamp ?? new Date().toISOString(),
      latencyMs,
      qualityScore,
      itemsProcessed: options.itemsProcessed ?? 1,
      errorCount: 0,
      meta: { engineVersion: options.engineVersion, degraded: false },
    });

    return {
      engine_id: options.engineId,
      engine_version: options.engineVersion,
      calculation_timestamp: options.calculationTimestamp ?? new Date().toISOString(),
      data,
      explainability: {
        inputs_used: options.inputsUsed,
        formula_applied: options.formulaApplied,
        intermediate_steps: options.getIntermediateSteps ? options.getIntermediateSteps(data) : {},
      },
      meta: {
        latency_ms: latencyMs,
        retry_attempts: 0,
        degraded: false,
        warnings: [],
      },
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const errMsg = err instanceof Error ? err.message : String(err);

    if (options.fallback) {
      const fallbackData = options.fallback(err);
      telemetryBus.report({
        engineId: options.engineId,
        engineName: options.engineName,
        category: options.category,
        reportedAt: options.calculationTimestamp ?? new Date().toISOString(),
        latencyMs,
        qualityScore: 55,
        itemsProcessed: options.itemsProcessed ?? 1,
        errorCount: 1,
        meta: { engineVersion: options.engineVersion, degraded: true, error: errMsg },
      });

      return {
        engine_id: options.engineId,
        engine_version: options.engineVersion,
        calculation_timestamp: options.calculationTimestamp ?? new Date().toISOString(),
        data: fallbackData,
        explainability: {
          inputs_used: options.inputsUsed,
          formula_applied: `${options.formulaApplied} [FALLBACK]`,
          intermediate_steps: options.getIntermediateSteps ? options.getIntermediateSteps(fallbackData) : {},
        },
        meta: {
          latency_ms: latencyMs,
          retry_attempts: 0,
          degraded: true,
          warnings: [`Primary execution failed (${errMsg}); returned degraded fallback result`],
        },
      };
    }

    telemetryBus.report({
      engineId: options.engineId,
      engineName: options.engineName,
      category: options.category,
      reportedAt: options.calculationTimestamp ?? new Date().toISOString(),
      latencyMs,
      qualityScore: 0,
      itemsProcessed: 0,
      errorCount: 1,
      meta: { engineVersion: options.engineVersion, error: errMsg },
    });

    throw err;
  }
}
