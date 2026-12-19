/**
 * @file server/routes/prop-algo-test-centre-routes.ts
 * @description Admin API endpoints for the FintekPro Proprietary Algo Paper Trading Test Centre.
 *              Base path: /api/admin/algo-test-centre
 *
 * Compliance (GCR v1.0):
 *   - Thin route handlers delegating all business logic to propAlgoPaperEngine
 *   - Strict requireAdmin middleware + Zod input validation
 *   - Uniform response envelope: { success, data, meta: { timestamp, version } }
 *   - Paginated list endpoint (/trades) supporting page, limit, total
 */

import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../middleware/roleMiddleware";
import { logger } from "../logger";
import {
	PROP_PAPER_ENGINE_VERSION,
	propAlgoPaperEngine,
	type MarketRegionFilter,
} from "../services/prop-algo-paper-engine";
import { propTradeOutcomeLearner } from "../services/prop-trade-outcome-learner";
import { algoPolicySopService } from "../services/algo-policy-sop-service";

const router = Router();
router.use(requireAdmin);

const marketSchema = z.enum(["all", "india", "us"]).default("all");

const tradesQuerySchema = z.object({
	engineId: z.string().max(80).optional(),
	market: marketSchema,
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(25),
});

const engineParamSchema = z.object({
	engineId: z.string().min(2).max(80),
});

function meta() {
	return {
		timestamp: new Date().toISOString(),
		version: PROP_PAPER_ENGINE_VERSION,
	};
}

/**
 * GET /api/admin/algo-test-centre/overview
 * Returns ₹10L consolidated paper desk metrics and all engine accounts with graduation checklists.
 */
router.get("/overview", async (req: Request, res: Response) => {
	const start = Date.now();
	const marketParsed = marketSchema.safeParse(req.query.market);
	const market: MarketRegionFilter = marketParsed.success ? marketParsed.data : "all";
	try {
		const data = await propAlgoPaperEngine.getOverview(market);
		logger.info("[AlgoTestCentre] Overview fetched", {
			event: "ALGO_TEST_CENTRE_OVERVIEW",
			user_id: req.user?.id,
			latency_ms: Date.now() - start,
			status: "success",
		});
		res.json({ success: true, data, meta: meta() });
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : "Failed to load paper trading overview";
		logger.error("[AlgoTestCentre] Overview error", {
			event: "ALGO_TEST_CENTRE_OVERVIEW_ERROR",
			user_id: req.user?.id,
			latency_ms: Date.now() - start,
			status: "error",
			error: message,
		});
		res.status(500).json({
			success: false,
			error_code: "ALGO_TEST_CENTRE_OVERVIEW_FAILED",
			message,
			retryable: true,
		});
	}
});

/**
 * GET /api/admin/algo-test-centre/positions
 * Returns open virtual paper positions marked to live exchange LTP.
 */
router.get("/positions", async (req: Request, res: Response) => {
	const start = Date.now();
	const marketParsed = marketSchema.safeParse(req.query.market);
	const market: MarketRegionFilter = marketParsed.success ? marketParsed.data : "all";
	try {
		const engineId =
			typeof req.query.engineId === "string" && req.query.engineId.trim()
				? req.query.engineId.trim()
				: undefined;
		const positions = await propAlgoPaperEngine.getPositions(engineId, market);
		res.json({ success: true, data: positions, meta: meta() });
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : "Failed to fetch paper positions";
		logger.error("[AlgoTestCentre] Positions error", {
			event: "ALGO_TEST_CENTRE_POSITIONS_ERROR",
			user_id: req.user?.id,
			latency_ms: Date.now() - start,
			status: "error",
			error: message,
		});
		res.status(500).json({
			success: false,
			error_code: "ALGO_TEST_CENTRE_POSITIONS_FAILED",
			message,
			retryable: true,
		});
	}
});

/**
 * GET /api/admin/algo-test-centre/trades
 * Returns paginated immutable shadow trade blotter with statutory tax & slippage breakdown.
 */
router.get("/trades", async (req: Request, res: Response) => {
	const start = Date.now();
	const parsed = tradesQuerySchema.safeParse(req.query);
	if (!parsed.success) {
		res.status(400).json({
			success: false,
			error_code: "INVALID_QUERY_PARAMS",
			message: parsed.error.issues.map((i) => i.message).join("; "),
			retryable: false,
		});
		return;
	}

	try {
		const { engineId, market, page, limit } = parsed.data;
		const { items, total } = await propAlgoPaperEngine.getTrades({
			engineId,
			market,
			page,
			limit,
		});
		res.json({
			success: true,
			data: { items, page, limit, total },
			meta: meta(),
		});
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : "Failed to fetch shadow trade blotter";
		logger.error("[AlgoTestCentre] Trades error", {
			event: "ALGO_TEST_CENTRE_TRADES_ERROR",
			user_id: req.user?.id,
			latency_ms: Date.now() - start,
			status: "error",
			error: message,
		});
		res.status(500).json({
			success: false,
			error_code: "ALGO_TEST_CENTRE_TRADES_FAILED",
			message,
			retryable: true,
		});
	}
});

/**
 * GET /api/admin/algo-test-centre/equity-curve
 * Returns daily aggregated paper NAV snapshots for the equity curve chart.
 */
router.get("/equity-curve", async (req: Request, res: Response) => {
	const marketParsed = marketSchema.safeParse(req.query.market);
	const market: MarketRegionFilter = marketParsed.success ? marketParsed.data : "all";
	try {
		const series = await propAlgoPaperEngine.getEquityCurve(market);
		res.json({ success: true, data: series, meta: meta() });
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : "Failed to fetch equity curve";
		res.status(500).json({
			success: false,
			error_code: "ALGO_TEST_CENTRE_EQUITY_CURVE_FAILED",
			message,
			retryable: true,
		});
	}
});

/**
 * POST /api/admin/algo-test-centre/run-cycle
 * Runs a live-market paper trading evaluation cycle across all active engines.
 */
router.post("/run-cycle", async (req: Request, res: Response) => {
	const start = Date.now();
	try {
		const result = await propAlgoPaperEngine.runPaperEvaluationCycle("api");
		logger.info("[AlgoTestCentre] Manual paper cycle executed", {
			event: "ALGO_TEST_CENTRE_RUN_CYCLE",
			user_id: req.user?.id,
			latency_ms: Date.now() - start,
			status: "success",
		});
		res.json({ success: true, data: result, meta: meta() });
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : "Paper evaluation cycle failed";
		res.status(500).json({
			success: false,
			error_code: "ALGO_TEST_CENTRE_CYCLE_FAILED",
			message,
			retryable: true,
		});
	}
});

/**
 * POST /api/admin/algo-test-centre/engines/:engineId/toggle-pause
 */
router.post("/engines/:engineId/toggle-pause", async (req: Request, res: Response) => {
	const parsed = engineParamSchema.safeParse(req.params);
	if (!parsed.success) {
		res.status(400).json({
			success: false,
			error_code: "INVALID_ENGINE_ID",
			message: "Invalid engineId",
			retryable: false,
		});
		return;
	}
	try {
		const updated = await propAlgoPaperEngine.togglePause(parsed.data.engineId);
		if (!updated) {
			res.status(404).json({
				success: false,
				error_code: "ENGINE_NOT_FOUND",
				message: "Algo engine not found",
				retryable: false,
			});
			return;
		}
		res.json({ success: true, data: updated, meta: meta() });
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : "Failed to toggle engine status";
		res.status(500).json({
			success: false,
			error_code: "ENGINE_TOGGLE_FAILED",
			message,
			retryable: true,
		});
	}
});

/**
 * POST /api/admin/algo-test-centre/engines/:engineId/reset
 */
router.post("/engines/:engineId/reset", async (req: Request, res: Response) => {
	const parsed = engineParamSchema.safeParse(req.params);
	if (!parsed.success) {
		res.status(400).json({
			success: false,
			error_code: "INVALID_ENGINE_ID",
			message: "Invalid engineId",
			retryable: false,
		});
		return;
	}
	try {
		const updated = await propAlgoPaperEngine.resetEngine(parsed.data.engineId);
		if (!updated) {
			res.status(404).json({
				success: false,
				error_code: "ENGINE_NOT_FOUND",
				message: "Algo engine not found",
				retryable: false,
			});
			return;
		}
		logger.info("[AlgoTestCentre] Paper engine reset", {
			event: "ALGO_TEST_CENTRE_RESET",
			user_id: req.user?.id,
			engineId: parsed.data.engineId,
			status: "success",
		});
		res.json({ success: true, data: updated, meta: meta() });
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : "Failed to reset paper engine";
		res.status(500).json({
			success: false,
			error_code: "ENGINE_RESET_FAILED",
			message,
			retryable: true,
		});
	}
});

/**
 * POST /api/admin/algo-test-centre/engines/:engineId/promote
 * Hard-gated promotion check: refuses unless 100% of FINTEK-POL-PRO-ALGO-2026-01 gates pass.
 */
router.post("/engines/:engineId/promote", async (req: Request, res: Response) => {
	const parsed = engineParamSchema.safeParse(req.params);
	if (!parsed.success) {
		res.status(400).json({
			success: false,
			error_code: "INVALID_ENGINE_ID",
			message: "Invalid engineId",
			retryable: false,
		});
		return;
	}
	try {
		const adminId = String(req.user?.id || "admin");
		const result = await propAlgoPaperEngine.promoteEngine(parsed.data.engineId, adminId);
		if (!result.promoted) {
			res.status(409).json({
				success: false,
				error_code: "GRADUATION_GATES_UNMET",
				message: result.reason,
				retryable: false,
				data: result.account,
			});
			return;
		}
		res.json({ success: true, data: result, meta: meta() });
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : "Failed to evaluate promotion";
		res.status(500).json({
			success: false,
			error_code: "ENGINE_PROMOTE_FAILED",
			message,
			retryable: true,
		});
	}
});

/**
 * GET /api/admin/algo-test-centre/learnings
 * Returns closed-loop trade outcome attribution & bounded adaptive multipliers across all prop pods.
 */
router.get("/learnings", async (req: Request, res: Response) => {
	const start = Date.now();
	try {
		const report = await propTradeOutcomeLearner.evaluateAndPersist(60);
		logger.info("[AlgoTestCentre] Prop closed-loop learnings fetched", {
			event: "ALGO_TEST_CENTRE_LEARNINGS",
			user_id: req.user?.id,
			latency_ms: Date.now() - start,
			status: "success",
		});
		res.json({ success: true, data: report, meta: meta() });
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : "Failed to evaluate prop desk learnings";
		res.status(500).json({
			success: false,
			error_code: "ALGO_TEST_CENTRE_LEARNINGS_FAILED",
			message,
			retryable: true,
		});
	}
});

/**
 * POST /api/admin/algo-test-centre/reconcile-ledger
 * Reconciles prop paper account balances, signed SHORT liabilities, and historical peak drawdowns from immutable trade blotter.
 */
router.post("/reconcile-ledger", async (req: Request, res: Response) => {
	const start = Date.now();
	const dryRun = req.body?.dryRun === true || req.query.dryRun === "true";
	try {
		const result = await propAlgoPaperEngine.reconcileAndHealPaperLedger({ dryRun });
		logger.info("[AlgoTestCentre] Prop paper ledger reconciled", {
			event: "ALGO_TEST_CENTRE_RECONCILE_LEDGER",
			user_id: req.user?.id,
			dryRun,
			latency_ms: Date.now() - start,
			status: "success",
		});
		res.json({ success: true, data: result, meta: meta() });
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : "Failed to reconcile paper ledger";
		res.status(500).json({
			success: false,
			error_code: "ALGO_TEST_CENTRE_RECONCILE_FAILED",
			message,
			retryable: true,
		});
	}
});

/**
 * GET /api/admin/algo-test-centre/policy-sop
 * Returns the canonical Proprietary Algorithmic Trading Policy & SOP (FINTEK-POL-PRO-ALGO-2026-01).
 * Admin-only (requireAdmin enforced on router) — strictly isolated from client portal.
 */
router.get("/policy-sop", (req: Request, res: Response) => {
	const start = Date.now();
	try {
		const doc = algoPolicySopService.getProprietaryPolicySop();
		logger.info("[AlgoTestCentre] Proprietary Policy & SOP fetched", {
			event: "PRO_ALGO_POLICY_SOP_FETCHED",
			user_id: req.user?.id,
			documentCode: doc.documentCode,
			latency_ms: Date.now() - start,
			status: "success",
		});
		res.json({ success: true, data: doc, meta: meta() });
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : "Failed to load proprietary algo SOP";
		logger.error("[AlgoTestCentre] Proprietary Policy & SOP error", {
			event: "PRO_ALGO_POLICY_SOP_ERROR",
			user_id: req.user?.id,
			latency_ms: Date.now() - start,
			status: "error",
			error: message,
		});
		res.status(500).json({
			success: false,
			error_code: "PRO_ALGO_SOP_UNAVAILABLE",
			message,
			retryable: true,
		});
	}
});

export default router;
