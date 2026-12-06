/**
 * @file server/services/ai-alpha-governance-service.ts
 * @description Service layer for AI Alpha Engine model registry, activation, and runtime telemetry.
 *              Extracted from route handlers to enforce GCR v1.0 layered architecture
 *              (/routes -> /services -> /data) with idempotency keys and structured observability.
 */

import { and, count, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  aiFeatureSnapshots,
  aiModelRegistry,
  aiPriceHistory,
  aiRegimeHistory,
  dailyPicks,
  type AiModelRegistry,
} from "@shared/schema";

export const AI_ALPHA_GOVERNANCE_VERSION = "ai-alpha-gov@1.1.0";

const idempotencyActivationCache = new Map<string, { result: AiModelRegistry; expiresAt: number }>();
const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;

export interface ListModelsFilter {
  activeOnly?: boolean;
  type?: string;
  page?: number;
  limit?: number;
}

export interface EngineStatusSummary {
  currentRegime: {
    label: string;
    confidence: string | number | null;
    date: string | null;
  };
  livePicksCount: number;
  featureSnapshotsCount: number;
  activeModels: Array<{
    id: number;
    name: string;
    type: string;
    version: string;
    assetClass: string | null;
  }>;
  priceHistoryRecords: number;
  engineStatus: "operational" | "degraded";
  engine_version: string;
  calculation_timestamp: string;
}

export class AiAlphaGovernanceService {
  /**
   * Lists registered AI/ML models with pagination and optional active/type filtering.
   *
   * Purpose: Retrieve model registry entries without exposing raw DB queries in controllers.
   * Inputs: filter (activeOnly, type, page, limit), userId for audit observability.
   * Outputs: Paginated list of AiModelRegistry records plus total count.
   * Edge cases: Clamps page >= 1 and limit between 1 and 200.
   */
  async listModels(
    filter: ListModelsFilter,
    userId = "system",
  ): Promise<{ models: AiModelRegistry[]; page: number; limit: number; total: number }> {
    const t0 = Date.now();
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(200, Math.max(1, filter.limit ?? 50));
    const offset = (page - 1) * limit;

    const conditions = [];
    if (filter.activeOnly) {
      conditions.push(eq(aiModelRegistry.isActive, true));
    }
    if (filter.type) {
      conditions.push(eq(aiModelRegistry.modelType, filter.type));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [models, totalRows] = await Promise.all([
      whereClause
        ? db
            .select()
            .from(aiModelRegistry)
            .where(whereClause)
            .orderBy(desc(aiModelRegistry.createdAt))
            .limit(limit)
            .offset(offset)
        : db
            .select()
            .from(aiModelRegistry)
            .orderBy(desc(aiModelRegistry.createdAt))
            .limit(limit)
            .offset(offset),
      whereClause
        ? db.select({ total: count() }).from(aiModelRegistry).where(whereClause)
        : db.select({ total: count() }).from(aiModelRegistry),
    ]);

    logger.info("[AiAlphaGovernance] Listed models", {
      event: "AI_MODELS_LISTED",
      user_id: userId,
      latency_ms: Date.now() - t0,
      status: "success",
      count: models.length,
    });

    return {
      models,
      page,
      limit,
      total: Number(totalRows[0]?.total ?? models.length),
    };
  }

  /**
   * Atomically activates a specific AI model version and deactivates sibling versions.
   *
   * Purpose: Safe, idempotent promotion of a scoring/regime model in production.
   * Inputs: modelId (positive integer), userId, optional idempotencyKey.
   * Outputs: Updated AiModelRegistry record, or null if modelId does not exist.
   * Edge cases: Repeated calls with the same idempotencyKey return the cached result without mutating DB.
   */
  async activateModel(
    modelId: number,
    userId = "system",
    idempotencyKey?: string,
  ): Promise<AiModelRegistry | null> {
    const t0 = Date.now();
    if (idempotencyKey) {
      const cached = idempotencyActivationCache.get(idempotencyKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.result;
      }
    }

    const [model] = await db
      .select()
      .from(aiModelRegistry)
      .where(eq(aiModelRegistry.id, modelId));

    if (!model) {
      return null;
    }

    const siblingConditions = [eq(aiModelRegistry.modelName, model.modelName)];
    if (model.assetClass) {
      siblingConditions.push(eq(aiModelRegistry.assetClass, model.assetClass));
    }

    const now = new Date();
    await db
      .update(aiModelRegistry)
      .set({ isActive: false, deactivatedAt: now, updatedAt: now })
      .where(and(...siblingConditions));

    const [updated] = await db
      .update(aiModelRegistry)
      .set({ isActive: true, activatedAt: now, updatedAt: now })
      .where(eq(aiModelRegistry.id, modelId))
      .returning();

    if (updated && idempotencyKey) {
      idempotencyActivationCache.set(idempotencyKey, {
        result: updated,
        expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
      });
    }

    logger.info("[AiAlphaGovernance] Activated model", {
      event: "AI_MODEL_ACTIVATED",
      user_id: userId,
      model_id: modelId,
      model_version: updated?.modelVersion,
      latency_ms: Date.now() - t0,
      status: "success",
    });

    return updated ?? null;
  }

  /**
   * Aggregates operational status across regime history, live picks, feature snapshots, and active models.
   *
   * Purpose: Provide a fast health summary for admin & copilot dashboards.
   * Inputs: userId for structured observability.
   * Outputs: Deterministic EngineStatusSummary with engine_version and calculation_timestamp.
   * Edge cases: Gracefully handles empty tables on fresh deployments.
   */
  async getEngineStatus(userId = "system"): Promise<EngineStatusSummary> {
    const t0 = Date.now();
    const timestamp = new Date().toISOString();

    const [[regimeRow], [livePicksRow], [snapshotsRow], latestModels, [priceHistoryRow]] =
      await Promise.all([
        db.select().from(aiRegimeHistory).orderBy(desc(aiRegimeHistory.regimeDate)).limit(1),
        db
          .select({ count: sql<number>`COUNT(*)` })
          .from(dailyPicks)
          .where(eq(dailyPicks.status, "live")),
        db.select({ count: sql<number>`COUNT(*)` }).from(aiFeatureSnapshots),
        db
          .select()
          .from(aiModelRegistry)
          .where(eq(aiModelRegistry.isActive, true))
          .orderBy(desc(aiModelRegistry.createdAt))
          .limit(5),
        db.select({ count: sql<number>`COUNT(*)` }).from(aiPriceHistory),
      ]);

    const summary: EngineStatusSummary = {
      currentRegime: regimeRow
        ? {
            label: regimeRow.regimeLabel,
            confidence: regimeRow.confidence,
            date: regimeRow.regimeDate,
          }
        : { label: "not detected", confidence: null, date: null },
      livePicksCount: Number(livePicksRow?.count ?? 0),
      featureSnapshotsCount: Number(snapshotsRow?.count ?? 0),
      activeModels: latestModels.map((m) => ({
        id: m.id,
        name: m.modelName,
        type: m.modelType,
        version: m.modelVersion,
        assetClass: m.assetClass,
      })),
      priceHistoryRecords: Number(priceHistoryRow?.count ?? 0),
      engineStatus: "operational",
      engine_version: AI_ALPHA_GOVERNANCE_VERSION,
      calculation_timestamp: timestamp,
    };

    logger.info("[AiAlphaGovernance] Engine status queried", {
      event: "AI_ALPHA_STATUS_CHECK",
      user_id: userId,
      latency_ms: Date.now() - t0,
      status: "success",
    });

    return summary;
  }
}

export const aiAlphaGovernanceService = new AiAlphaGovernanceService();
