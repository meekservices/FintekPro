/**
 * @module engine-learning-routes
 * @description REST API routes for FintekPro Engine Learning & Self-Improvement System.
 *
 * Endpoints:
 *   GET  /api/engine-learning/status        — Complete learning health, active calibrations, and performance
 *   POST /api/engine-learning/toggle        — Enable/disable learning mode or reconfigure thresholds
 *   POST /api/engine-learning/trigger-cycle — Manually trigger an immediate self-improvement cycle
 *
 * Compliance: GCR v1.0, FASP-AI v3.0
 */

import { Router, Request, Response } from "express";
import { engineLearningOrchestrator, LEARNING_ORCHESTRATOR_VERSION } from "../services/engine-learning-orchestrator";
import {
  approveSignalWeightBoost,
  revokeSignalWeightBoost,
} from "../services/picks/signal-weight-overrides";
import { requireAdmin } from "../middleware/roleMiddleware";
import { logger } from "../logger";

const router = Router();

// ── GET /status ─────────────────────────────────────────────────────────────
router.get("/status", async (_req: Request, res: Response) => {
  try {
    const status = await engineLearningOrchestrator.getStatus();
    res.json({
      success: true,
      data: status,
      meta: {
        timestamp: new Date().toISOString(),
        version: status.orchestratorVersion,
      },
    });
  } catch (err: any) {
    logger.error("[EngineLearningRoutes] Failed to fetch learning status", {
      error: err?.message,
    });
    res.status(500).json({
      success: false,
      error_code: "LEARNING_STATUS_ERROR",
      message: "Failed to retrieve engine learning status",
      retryable: true,
    });
  }
});

// ── POST /toggle ────────────────────────────────────────────────────────────
router.post("/toggle", async (req: Request, res: Response) => {
  try {
    const {
      isLearningModeActive,
      learningModeLevel,
      autoCalibrateScorer,
      autoTuneThematicWeights,
      minSampleSizeForTuning,
      maxDailyThresholdShift,
    } = req.body;
    const clampedMinSample =
      typeof minSampleSizeForTuning === "number" && Number.isFinite(minSampleSizeForTuning)
        ? Math.max(5, Math.min(200, Math.round(minSampleSizeForTuning)))
        : undefined;
    const clampedMaxShift =
      typeof maxDailyThresholdShift === "number" && Number.isFinite(maxDailyThresholdShift)
        ? Math.max(0, Math.min(10, Math.round(maxDailyThresholdShift)))
        : undefined;

    const updatedConfig = await engineLearningOrchestrator.configureLearningMode({
      ...(typeof isLearningModeActive === "boolean" ? { isLearningModeActive } : {}),
      ...(learningModeLevel ? { learningModeLevel } : {}),
      ...(typeof autoCalibrateScorer === "boolean" ? { autoCalibrateScorer } : {}),
      ...(typeof autoTuneThematicWeights === "boolean" ? { autoTuneThematicWeights } : {}),
      ...(clampedMinSample !== undefined ? { minSampleSizeForTuning: clampedMinSample } : {}),
      ...(clampedMaxShift !== undefined ? { maxDailyThresholdShift: clampedMaxShift } : {}),
    });

    res.json({
      success: true,
      message: `Learning mode ${updatedConfig.isLearningModeActive ? "activated" : "deactivated"} (${updatedConfig.learningModeLevel})`,
      data: updatedConfig,
      meta: {
        timestamp: new Date().toISOString(),
        version: "1.0.0",
      },
    });
  } catch (err: any) {
    logger.error("[EngineLearningRoutes] Failed to toggle learning mode", {
      error: err?.message,
    });
    res.status(500).json({
      success: false,
      error_code: "LEARNING_TOGGLE_ERROR",
      message: "Failed to update learning configuration",
      retryable: false,
    });
  }
});

// ── POST /trigger-cycle ─────────────────────────────────────────────────────
router.post("/trigger-cycle", async (_req: Request, res: Response) => {
  try {
    const result = await engineLearningOrchestrator.runSelfImprovementCycle();
    res.json({
      success: result.success,
      message: result.success
        ? "Autonomous self-improvement cycle completed successfully"
        : "Self-improvement cycle skipped (already executing)",
      data: result,
      meta: {
        timestamp: new Date().toISOString(),
        version: result.meta.version,
      },
    });
  } catch (err: any) {
    logger.error("[EngineLearningRoutes] Self-improvement cycle execution failed", {
      error: err?.message,
    });
    res.status(500).json({
      success: false,
      error_code: "LEARNING_CYCLE_FAILED",
      message: err?.message || "Failed to execute self-improvement cycle",
      retryable: true,
    });
  }
});

// ── POST /probe-fleet ────────────────────────────────────────────────────────
router.post("/probe-fleet", async (_req: Request, res: Response) => {
  try {
    const results = await engineLearningOrchestrator.probeFleetQualityLive();
    res.json({
      success: true,
      message: `Live fleet quality probe completed across ${results.probedCount} core engines`,
      data: {
        probedCount: results.probedCount,
        results,
      },
      meta: {
        timestamp: new Date().toISOString(),
        version: "1.0.0",
      },
    });
  } catch (err: any) {
    logger.error("[EngineLearningRoutes] Fleet quality probe failed", {
      error: err?.message,
    });
    res.status(500).json({
      success: false,
      error_code: "PROBE_FLEET_FAILED",
      message: err?.message || "Failed to probe fleet quality live",
      retryable: true,
    });
  }
});

// ── GET /weight-boosts (Admin HITL Governance Summary) ──────────────────────
router.get("/weight-boosts", requireAdmin, async (_req: Request, res: Response) => {
  try {
    const summary = await engineLearningOrchestrator.getGovernanceSummary();
    res.json({
      success: true,
      data: summary,
      meta: {
        timestamp: new Date().toISOString(),
        version: LEARNING_ORCHESTRATOR_VERSION,
      },
    });
  } catch (err: unknown) {
    logger.error("[EngineLearningRoutes] Failed to fetch weight-boost governance summary", {
      error: err instanceof Error ? err.message : String(err),
    });
    res.status(500).json({
      success: false,
      error_code: "WEIGHT_BOOSTS_FETCH_ERROR",
      message: "Failed to load HITL signal weight-boost governance summary",
      retryable: true,
    });
  }
});

// ── POST /weight-boosts/approve (Admin HITL Offensive Signal Boost) ─────────
router.post("/weight-boosts/approve", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { signal, multiplier, reason, liftAtApproval, sampleSizeAtApproval } = req.body ?? {};
    if (typeof signal !== "string" || signal.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error_code: "INVALID_SIGNAL",
        message: "A valid non-empty signal identifier is required.",
        retryable: false,
      });
    }
    if (
      typeof multiplier !== "number" ||
      !Number.isFinite(multiplier) ||
      multiplier <= 1.0 ||
      multiplier > 1.25
    ) {
      return res.status(400).json({
        success: false,
        error_code: "INVALID_MULTIPLIER",
        message: "Boost multiplier must be strictly within (1.0, 1.25].",
        retryable: false,
      });
    }
    if (typeof reason !== "string" || reason.trim().length < 5) {
      return res.status(400).json({
        success: false,
        error_code: "REASON_REQUIRED",
        message: "A substantive approval reason (at least 5 characters) is required.",
        retryable: false,
      });
    }

    const adminUser = (req as Request & { user?: { id?: string; email?: string } }).user;
    const approvedBy = adminUser?.email || adminUser?.id || "admin";
    const result = await approveSignalWeightBoost({
      signal: signal.trim(),
      multiplier,
      approvedBy,
      reason: reason.trim(),
      ...(typeof liftAtApproval === "number" ? { liftAtApproval } : {}),
      ...(typeof sampleSizeAtApproval === "number" ? { sampleSizeAtApproval } : {}),
    });
    const checkpoint = await engineLearningOrchestrator.openBoostCheckpoint(signal.trim(), approvedBy);

    res.json({
      success: true,
      data: { ...result, checkpoint },
      meta: {
        timestamp: new Date().toISOString(),
        version: LEARNING_ORCHESTRATOR_VERSION,
      },
    });
  } catch (err: unknown) {
    logger.error("[EngineLearningRoutes] Failed to approve signal weight boost", {
      error: err instanceof Error ? err.message : String(err),
    });
    res.status(500).json({
      success: false,
      error_code: "WEIGHT_BOOST_APPROVE_ERROR",
      message: err instanceof Error ? err.message : "Failed to approve signal weight boost",
      retryable: false,
    });
  }
});

// ── POST /weight-boosts/revoke (Admin HITL Revoke Boost) ────────────────────
router.post("/weight-boosts/revoke", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { signal, reason } = req.body ?? {};
    if (typeof signal !== "string" || signal.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error_code: "INVALID_SIGNAL",
        message: "A valid non-empty signal identifier is required.",
        retryable: false,
      });
    }
    const adminUser = (req as Request & { user?: { id?: string; email?: string } }).user;
    const revokedBy = adminUser?.email || adminUser?.id || "admin";
    const result = await revokeSignalWeightBoost({
      signal: signal.trim(),
      revokedBy,
      reason: typeof reason === "string" && reason.trim().length > 0 ? reason.trim() : "Admin revocation",
    });

    res.json({
      success: true,
      data: result,
      meta: {
        timestamp: new Date().toISOString(),
        version: LEARNING_ORCHESTRATOR_VERSION,
      },
    });
  } catch (err: unknown) {
    logger.error("[EngineLearningRoutes] Failed to revoke signal weight boost", {
      error: err instanceof Error ? err.message : String(err),
    });
    res.status(500).json({
      success: false,
      error_code: "WEIGHT_BOOST_REVOKE_ERROR",
      message: err instanceof Error ? err.message : "Failed to revoke signal weight boost",
      retryable: false,
    });
  }
});

// ── POST /champion-challenger/rollback (Admin Manual Rollback) ──────────────
router.post("/champion-challenger/rollback", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { reason } = req.body ?? {};
    if (typeof reason !== "string" || reason.trim().length < 5) {
      return res.status(400).json({
        success: false,
        error_code: "REASON_REQUIRED",
        message: "A substantive rollback reason (at least 5 characters) is required.",
        retryable: false,
      });
    }
    const adminUser = (req as Request & { user?: { id?: string; email?: string } }).user;
    const adminId = adminUser?.email || adminUser?.id || "admin";
    const result = await engineLearningOrchestrator.forceRollbackToChampion(adminId, reason.trim());

    res.json({
      success: true,
      data: result,
      meta: {
        timestamp: new Date().toISOString(),
        version: LEARNING_ORCHESTRATOR_VERSION,
      },
    });
  } catch (err: unknown) {
    logger.error("[EngineLearningRoutes] Manual champion rollback failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    res.status(400).json({
      success: false,
      error_code: "CHAMPION_ROLLBACK_ERROR",
      message: err instanceof Error ? err.message : "Failed to execute champion rollback",
      retryable: false,
    });
  }
});

export default router;
