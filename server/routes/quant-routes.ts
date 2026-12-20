/**
 * @file quant-routes.ts
 * @description Unified API Gateway for FintekPro Quant Alpha Engine & Risk Modeling.
 * 
 * Exposes:
 * 1. Tail-Risk & CVaR Stress-Testing (/api/quant/stress-test, /api/quant/macro-scenarios)
 * 2. Advanced Quant Factor Scoring (/api/quant/factors/vcp, /mansfield, /delivery, /comprehensive)
 * 3. Market Regime Detection (/api/quant/regime)
 * 4. Full Quant Orchestrator Execution (/api/quant/orchestrate)
 * 
 * Complies with FintekPro GCR v1.0 & FASP-AI v1.0.
 */

import { Router, Request, Response } from "express";
import { z } from "zod";
import { logger } from "../logger";
import {
	evaluatePairSignal,
	STAT_ARB_ENGINE_VERSION,
} from "../core/quant/stat-arb-cointegration-engine";
import {
	analyzeVolatilitySurface,
	VOL_SURFACE_ENGINE_VERSION,
} from "../core/quant/volatility-surface-engine";
import {
	evaluatePreTradePortfolioRisk,
	PORTFOLIO_RISK_ENGINE_VERSION,
} from "../core/quant/portfolio-risk-engine";
import {
	computeExecutionTca,
	SOR_ENGINE_VERSION,
} from "../services/execution/smart-order-routing-engine";
import {
	evaluateMultiLegFillRecovery,
	ALGO_OPTIMIZER_VERSION,
} from "../services/algo-execution-optimizer-service";
import { riskEngine } from "../services/compliance/riskEngine";
import { telemetryBus } from "../services/engine-telemetry-bus";
import {
	calculateTailRiskAndStress,
	STANDARD_MACRO_SCENARIOS,
	type PortfolioAssetInput,
} from "../services/quant/tail-risk-stress-engine";
import {
	calculateVcp,
	calculateMansfieldRelativeStrength,
	calculateDeliveryVolumeSpike,
	calculateTrendSmoothness,
	type VcpInput,
	type MansfieldInput,
	type DeliveryVolumeInput,
	type DeliveryConvictionInput,
	type TrendSmoothnessInput,
} from "../services/quant/advanced-quant-factors";
import { detectRegime as detectMarketRegime } from "../services/market-regime-detector";
import { quantOrchestrator } from "../services/quant/quant-orchestrator";
import { optimizeHierarchicalRiskParity } from "../services/quant/hrp-optimizer";
import {
	calculateTwrr,
	calculateModifiedDietz,
	calculateBrinsonFachlerAttribution,
} from "../services/quant/performance-attribution-engine";
import { nightlyFactorScreeningScheduler } from "../services/quant/nightly-factor-screening-scheduler";

const router = Router();

function errorMessage(err: unknown): string {
	if (err instanceof Error) return err.message;
	return String(err);
}

// ── 1. Tail Risk & Macro Crash Stress Testing ─────────────────────────────────

/**
 * GET /api/quant/macro-scenarios
 * Returns the standard historical Indian macro stress scenarios.
 */
router.get("/macro-scenarios", (_req: Request, res: Response) => {
	res.json({
		success: true,
		data: STANDARD_MACRO_SCENARIOS,
		meta: { timestamp: new Date().toISOString() },
	});
});

/**
 * POST /api/quant/stress-test
 * Evaluates Parametric/Historical VaR, Fat-Tailed Expected Shortfall (CVaR @ 95% & 99%),
 * and simulates portfolio drawdowns across historical crises (COVID 2020, GFC 2008, 2013 Taper Tantrum).
 */
router.post(
	"/stress-test",
	async (
		req: Request<any, any, { assets: PortfolioAssetInput[] }>,
		res: Response
	): Promise<void> => {
		const t0 = Date.now();
		try {
			const { assets } = req.body;
			if (!assets || !Array.isArray(assets) || assets.length === 0) {
				res.status(400).json({
					success: false,
					error: "Missing required 'assets' array in request body.",
				});
				return;
			}

			const result = calculateTailRiskAndStress(assets);

			logger.info("[QuantRoutes] Tail-risk stress test evaluated", {
				event: "QUANT_STRESS_TEST_COMPLETED",
				assetsCount: assets.length,
				robustnessScore: result.portfolioRobustnessScore,
				latency_ms: Date.now() - t0,
			});

			res.json({
				success: true,
				data: result,
				meta: {
					timestamp: new Date().toISOString(),
					version: result.engine_version,
					latency_ms: Date.now() - t0,
				},
			});
		} catch (error: unknown) {
			logger.error("[QuantRoutes] Error running stress test:", errorMessage(error));
			res.status(500).json({ success: false, error: errorMessage(error) });
		}
	}
);

// ── 2. Advanced Quant Factor Scoring ──────────────────────────────────────────

/**
 * POST /api/quant/factors/vcp
 * Calculates Minervini Volatility Contraction Pattern (VCP) and ATR compression ratio.
 */
router.post(
	"/factors/vcp",
	async (req: Request<any, any, VcpInput>, res: Response): Promise<void> => {
		try {
			const input = req.body;
			if (!input || !input.symbol || !input.highs || !input.lows || !input.closes) {
				res.status(400).json({
					success: false,
					error: "Missing required VCP inputs (symbol, highs, lows, closes).",
				});
				return;
			}

			const result = calculateVcp(input);
			res.json({ success: true, data: result });
		} catch (error: unknown) {
			logger.error("[QuantRoutes] Error computing VCP factor:", errorMessage(error));
			res.status(500).json({ success: false, error: errorMessage(error) });
		}
	}
);

/**
 * POST /api/quant/factors/mansfield
 * Calculates Mansfield Relative Strength (MRS) against Benchmark (Nifty 50).
 */
router.post(
	"/factors/mansfield",
	async (req: Request<any, any, MansfieldInput>, res: Response): Promise<void> => {
		try {
			const input = req.body;
			if (!input || !input.symbol || !input.stockCloses || !input.benchmarkCloses) {
				res.status(400).json({
					success: false,
					error: "Missing required Mansfield inputs (symbol, stockCloses, benchmarkCloses).",
				});
				return;
			}

			const result = calculateMansfieldRelativeStrength(input);
			res.json({ success: true, data: result });
		} catch (error: unknown) {
			logger.error("[QuantRoutes] Error computing Mansfield Relative Strength:", errorMessage(error));
			res.status(500).json({ success: false, error: errorMessage(error) });
		}
	}
);

/**
 * POST /api/quant/factors/delivery
 * Calculates Institutional Delivery Volume Spike Factor from Bhavcopy series.
 */
router.post(
	"/factors/delivery",
	async (req: Request<any, any, DeliveryConvictionInput>, res: Response): Promise<void> => {
		try {
			const input = req.body;
			if (
				!input ||
				!input.symbol ||
				input.currentDeliveryQty === undefined ||
				input.currentTotalVolume === undefined ||
				!input.historicalDeliveryQtys
			) {
				res.status(400).json({
					success: false,
					error: "Missing required Delivery Volume inputs (symbol, currentDeliveryQty, currentTotalVolume, historicalDeliveryQtys).",
				});
				return;
			}

			const result = calculateDeliveryVolumeSpike(input);
			res.json({ success: true, data: result });
		} catch (error: unknown) {
			logger.error("[QuantRoutes] Error computing Delivery Volume factor:", errorMessage(error));
			res.status(500).json({ success: false, error: errorMessage(error) });
		}
	}
);

/**
 * POST /api/quant/factors/trend-smoothness
 * Calculates Trend Smoothness (R^2 of Log Prices) and persistence.
 */
router.post(
	"/factors/trend-smoothness",
	async (req: Request<any, any, TrendSmoothnessInput>, res: Response): Promise<void> => {
		try {
			const input = req.body;
			if (!input || !input.symbol || !input.closes) {
				res.status(400).json({
					success: false,
					error: "Missing required Trend Smoothness inputs (symbol, closes).",
				});
				return;
			}

			const result = calculateTrendSmoothness(input);
			res.json({ success: true, data: result });
		} catch (error: unknown) {
			logger.error("[QuantRoutes] Error computing Trend Smoothness factor:", errorMessage(error));
			res.status(500).json({ success: false, error: errorMessage(error) });
		}
	}
);

/**
 * POST /api/quant/factors/comprehensive
 * Computes all 4 institutional quant factors for a security in a single payload.
 */
router.post(
	"/factors/comprehensive",
	async (
		req: Request<
			any,
			any,
			{
				symbol: string;
				highs: number[];
				lows: number[];
				closes: number[];
				volumes?: number[];
				currentDeliveryQty?: number;
				currentTotalVolume?: number;
				historicalDeliveryQtys?: number[];
				historicalTotalVolumes?: number[];
				benchmarkCloses?: number[];
				weekHigh52?: number;
			}
		>,
		res: Response
	): Promise<void> => {
		const t0 = Date.now();
		try {
			const {
				symbol,
				highs,
				lows,
				closes,
				volumes = [],
				currentDeliveryQty,
				currentTotalVolume,
				historicalDeliveryQtys = [],
				historicalTotalVolumes = [],
				benchmarkCloses = [],
				weekHigh52,
			} = req.body;

			if (!symbol || !highs || !lows || !closes) {
				res.status(400).json({
					success: false,
					error: "Missing required fields (symbol, highs, lows, closes).",
				});
				return;
			}

			const vcp = calculateVcp({ symbol, highs, lows, closes, volumes, weekHigh52 });
			const trend = calculateTrendSmoothness({ symbol, closes });

			const mansfield =
				benchmarkCloses.length >= 10
					? calculateMansfieldRelativeStrength({
							symbol,
							stockCloses: closes,
							benchmarkCloses,
						})
					: null;

			const delivery =
				currentDeliveryQty !== undefined && currentTotalVolume !== undefined && historicalDeliveryQtys.length >= 5
					? calculateDeliveryVolumeSpike({
							symbol,
							currentDeliveryQty,
							currentTotalVolume,
							historicalDeliveryQtys,
							historicalTotalVolumes,
						})
					: null;

			// Composite Institutional Alpha Score (0 - 100)
			let compositeScore = Math.round(vcp.vcpScore * 0.4 + trend.momentumQualityScore * 0.35);
			if (mansfield) compositeScore += Math.round(mansfield.currentRsScore > 0 ? 15 : -10);
			if (delivery && delivery.isInstitutionalAccumulation) compositeScore += 10;
			compositeScore = Math.max(5, Math.min(98, compositeScore));

			res.json({
				success: true,
				data: {
					symbol,
					compositeScore,
					vcp,
					trendSmoothness: trend,
					mansfieldRelativeStrength: mansfield,
					deliveryVolumeSpike: delivery,
				},
				meta: {
					timestamp: new Date().toISOString(),
					latency_ms: Date.now() - t0,
				},
			});
		} catch (error: unknown) {
			logger.error("[QuantRoutes] Error computing comprehensive factors:", errorMessage(error));
			res.status(500).json({ success: false, error: errorMessage(error) });
		}
	}
);

// ── 3. Market Regime Detection ────────────────────────────────────────────────

/**
 * GET /api/quant/regime
 * Returns current Indian market volatility regime, breadth, and Black Swan status.
 */
router.get("/regime", async (_req: Request, res: Response): Promise<void> => {
	const t0 = Date.now();
	try {
		const regime = await detectMarketRegime();
		res.json({
			success: true,
			data: regime,
			meta: {
				timestamp: new Date().toISOString(),
				latency_ms: Date.now() - t0,
			},
		});
	} catch (error: unknown) {
		logger.error("[QuantRoutes] Error detecting market regime:", errorMessage(error));
		res.status(500).json({ success: false, error: errorMessage(error) });
	}
});

// ── 4. Quant Orchestration Engine ─────────────────────────────────────────────

/**
 * POST /api/quant/orchestrate
 * Executes the full Quant Orchestrator (MVO + Black-Litterman + Preemptive Drift Prediction).
 */
router.post(
	"/orchestrate",
	async (req: Request<any, any, any>, res: Response): Promise<void> => {
		const t0 = Date.now();
		try {
			const input = req.body;
			if (!input || !input.assetsData || !input.riskProfile) {
				res.status(400).json({
					success: false,
					error: "Missing required inputs (assetsData, riskProfile).",
				});
				return;
			}

			const result = await quantOrchestrator.run(input);

			res.json({
				success: true,
				data: result,
				meta: {
					timestamp: new Date().toISOString(),
					latency_ms: Date.now() - t0,
				},
			});
		} catch (error: unknown) {
			logger.error("[QuantRoutes] Error orchestrating quant run:", errorMessage(error));
			res.status(500).json({ success: false, error: errorMessage(error) });
		}
	}
);

// ── 5. Automated Overnight Factor Screener ────────────────────────────────────

/**
 * GET /api/quant/screener/results
 * Returns the latest screened stocks sorted by Composite Alpha Score.
 */
router.get("/screener/results", async (_req: Request, res: Response): Promise<void> => {
	try {
		let data = nightlyFactorScreeningScheduler.getScreenedPicks();
		// If empty, trigger a fast on-demand run
		if (data.results.length === 0) {
			const run = await nightlyFactorScreeningScheduler.runScreeningCycle();
			data = {
				lastRunTimestamp: new Date().toISOString(),
				results: run.results,
			};
		}
		res.json({
			success: true,
			data: data.results,
			meta: {
				lastRunTimestamp: data.lastRunTimestamp,
				totalCount: data.results.length,
				timestamp: new Date().toISOString(),
			},
		});
	} catch (error: unknown) {
		logger.error("[QuantRoutes] Error fetching screened factors:", errorMessage(error));
		res.status(500).json({ success: false, error: errorMessage(error) });
	}
});

/**
 * POST /api/quant/screener/run
 * Manually triggers an immediate factor screening cycle.
 */
router.post("/screener/run", async (_req: Request, res: Response): Promise<void> => {
	try {
		const result = await nightlyFactorScreeningScheduler.runScreeningCycle();
		res.json({
			success: true,
			message: `Screened ${result.totalScanned} securities. Found ${result.priorityPicksCount} priority alpha setups.`,
			data: result,
			meta: { timestamp: new Date().toISOString() },
		});
	} catch (error: unknown) {
		logger.error("[QuantRoutes] Error triggering factor screening:", errorMessage(error));
		res.status(500).json({ success: false, error: errorMessage(error) });
	}
});

// ── 6. Institutional Quant & Execution Desk Endpoints (Quadeye / Da Vinci / IMC Grade) ──

const statArbSchema = z.object({
	symbolY: z.string().min(1).max(30),
	symbolX: z.string().min(1).max(30),
	seriesY: z.array(z.number().positive()).min(5),
	seriesX: z.array(z.number().positive()).min(5),
});

/**
 * POST /api/quant/stat-arb/evaluate
 * Evaluates OLS hedge ratio, Ornstein-Uhlenbeck half-life, ADF stationarity, and live Z-score.
 */
router.post("/stat-arb/evaluate", (req: Request, res: Response): void => {
	const t0 = Date.now();
	const parsed = statArbSchema.safeParse(req.body);
	if (!parsed.success) {
		res.status(400).json({
			success: false,
			error_code: "INVALID_STAT_ARB_INPUT",
			message: parsed.error.issues.map((i) => i.message).join("; "),
			retryable: false,
		});
		return;
	}
	try {
		const data = evaluatePairSignal(parsed.data);
		const latencyMs = Date.now() - t0;
		telemetryBus.report({
			engineId: "stat-arb-cointegration",
			engineName: "Stat-Arb Cointegration Engine",
			category: "Quant",
			reportedAt: data.calculation_timestamp,
			latencyMs,
			qualityScore: data.isTradeable ? data.confidenceScore : 80,
			itemsProcessed: 1,
			errorCount: 0,
			meta: { pairName: data.pairName, signal: data.signal, isTradeable: data.isTradeable },
		});
		logger.info("[QuantRoutes] Stat-Arb pair evaluated", {
			event: "QUANT_STAT_ARB_EVALUATED",
			pairName: data.pairName,
			isTradeable: data.isTradeable,
			latency_ms: latencyMs,
			status: "success",
		});
		res.json({
			success: true,
			data,
			meta: { timestamp: data.calculation_timestamp, version: STAT_ARB_ENGINE_VERSION },
		});
	} catch (err: unknown) {
		res.status(500).json({
			success: false,
			error_code: "STAT_ARB_EVAL_FAILED",
			message: errorMessage(err),
			retryable: true,
		});
	}
});

const volSurfaceSchema = z.object({
	symbol: z.string().min(1).max(30),
	spotPrice: z.number().positive(),
	dte: z.number().int().min(0),
	nextExpiryAtmIv: z.number().positive().nullable().optional(),
	quotes: z.array(
		z.object({
			strikePrice: z.number().positive(),
			optionType: z.enum(["CE", "PE"]),
			impliedVolatility: z.number().positive(),
			delta: z.number().optional(),
		}),
	).min(1),
});

/**
 * POST /api/quant/vol-surface/analyze
 * Computes 25-delta Risk Reversal (Skew), 25-delta Butterfly (Wing Kurtosis), and Term Structure.
 */
router.post("/vol-surface/analyze", (req: Request, res: Response): void => {
	const t0 = Date.now();
	const parsed = volSurfaceSchema.safeParse(req.body);
	if (!parsed.success) {
		res.status(400).json({
			success: false,
			error_code: "INVALID_VOL_SURFACE_INPUT",
			message: parsed.error.issues.map((i) => i.message).join("; "),
			retryable: false,
		});
		return;
	}
	const data = analyzeVolatilitySurface(parsed.data);
	telemetryBus.report({
		engineId: "volatility-surface",
		engineName: "Volatility Surface & Skew Engine",
		category: "Quant",
		reportedAt: data.calculation_timestamp,
		latencyMs: Date.now() - t0,
		qualityScore: 95,
		itemsProcessed: parsed.data.quotes.length,
		errorCount: 0,
		meta: { symbol: data.symbol, regime: data.termStructureRegime, recommendation: data.deskRecommendation },
	});
	res.json({
		success: true,
		data,
		meta: { timestamp: data.calculation_timestamp, version: VOL_SURFACE_ENGINE_VERSION },
	});
});

const preTradeRiskSchema = z.object({
	tradingCapitalInr: z.number().positive(),
	dailyMtmPnlInr: z.number(),
	existingPositions: z.array(
		z.object({
			symbol: z.string().min(1),
			underlying: z.string().min(1),
			quantity: z.number(),
			spotPrice: z.number().positive(),
			betaToNifty: z.number().optional(),
			delta: z.number().optional(),
			gamma: z.number().optional(),
			theta: z.number().optional(),
			vega: z.number().optional(),
		}),
	).default([]),
	proposedOrder: z.object({
		symbol: z.string().min(1),
		underlying: z.string().min(1),
		side: z.enum(["BUY", "SELL"]),
		quantity: z.number().positive(),
		limitPrice: z.number().positive(),
		referenceLtp: z.number().positive(),
		betaToNifty: z.number().optional(),
		delta: z.number().optional(),
		gamma: z.number().optional(),
		theta: z.number().optional(),
		vega: z.number().optional(),
	}),
});

/**
 * POST /api/quant/portfolio-risk/pre-trade
 * Executes real-time portfolio Greek aggregation, fat-finger validation, and drawdown circuit breaker.
 */
router.post("/portfolio-risk/pre-trade", (req: Request, res: Response): void => {
	const t0 = Date.now();
	const parsed = preTradeRiskSchema.safeParse(req.body);
	if (!parsed.success) {
		res.status(400).json({
			success: false,
			error_code: "INVALID_PRE_TRADE_RISK_INPUT",
			message: parsed.error.issues.map((i) => i.message).join("; "),
			retryable: false,
		});
		return;
	}
	const killSwitch = riskEngine.getGlobalKillSwitchStatus();
	const data = evaluatePreTradePortfolioRisk(parsed.data);
	telemetryBus.report({
		engineId: "portfolio-pre-trade-risk",
		engineName: "Portfolio Greeks & Pre-Trade Risk Engine",
		category: "Risk",
		reportedAt: data.calculation_timestamp,
		latencyMs: Date.now() - t0,
		qualityScore: data.approved ? 100 : 85,
		itemsProcessed: parsed.data.existingPositions.length + 1,
		errorCount: 0,
		meta: { approved: data.approved, tripKillSwitch: data.tripKillSwitch, breachedCount: data.breachedLimits.length },
	});
	res.json({
		success: true,
		data: {
			...data,
			globalKillSwitchActive: killSwitch.active,
		},
		meta: { timestamp: data.calculation_timestamp, version: PORTFOLIO_RISK_ENGINE_VERSION },
	});
});

const tcaSchema = z.object({
	symbol: z.string().min(1),
	segment: z.enum(["EQUITY_DELIVERY", "EQUITY_INTRADAY", "FNO_FUTURES", "FNO_OPTIONS"]),
	side: z.enum(["BUY", "SELL"]),
	quantity: z.number().positive(),
	arrivalPrice: z.number().positive(),
	executedVwap: z.number().positive(),
	brokerageInr: z.number().min(0).optional(),
});

/**
 * POST /api/quant/tca/evaluate
 * Computes post-trade Implementation Shortfall and exact NSE 2026 statutory charges.
 */
router.post("/tca/evaluate", (req: Request, res: Response): void => {
	const t0 = Date.now();
	const parsed = tcaSchema.safeParse(req.body);
	if (!parsed.success) {
		res.status(400).json({
			success: false,
			error_code: "INVALID_TCA_INPUT",
			message: parsed.error.issues.map((i) => i.message).join("; "),
			retryable: false,
		});
		return;
	}
	const data = computeExecutionTca(parsed.data);
	telemetryBus.report({
		engineId: "execution-tca",
		engineName: "Post-Trade Execution TCA Engine",
		category: "Transaction",
		reportedAt: data.calculation_timestamp,
		latencyMs: Date.now() - t0,
		qualityScore: Math.abs(data.implementationShortfallBps) <= 25 ? 100 : 80,
		itemsProcessed: 1,
		errorCount: 0,
		meta: { symbol: data.symbol, segment: data.segment, allInCostBps: data.allInCostBps },
	});
	res.json({
		success: true,
		data,
		meta: { timestamp: data.calculation_timestamp, version: SOR_ENGINE_VERSION },
	});
});

const legRecoverySchema = z.object({
	basketId: z.string().min(1),
	phase1Status: z.enum(["FILLED", "PARTIAL", "REJECTED", "TIMEOUT"]),
	phase2Status: z.enum(["FILLED", "PARTIAL", "REJECTED", "TIMEOUT", "PENDING"]),
	phase2Side: z.enum(["buy", "sell"]),
	phase2TargetPrice: z.number().positive(),
	phase2CurrentMarketPrice: z.number().positive(),
	retryAttempt: z.number().int().min(0),
	maxRetries: z.number().int().min(1).optional(),
	maxChaseSlippageBps: z.number().positive().optional(),
	tickSize: z.number().positive().optional(),
});

/**
 * POST /api/quant/execution/leg-recovery
 * Evaluates deterministic Phase 1 / Phase 2 multi-leg partial-fill recovery decision.
 */
router.post("/execution/leg-recovery", (req: Request, res: Response): void => {
	const t0 = Date.now();
	const parsed = legRecoverySchema.safeParse(req.body);
	if (!parsed.success) {
		res.status(400).json({
			success: false,
			error_code: "INVALID_LEG_RECOVERY_INPUT",
			message: parsed.error.issues.map((i) => i.message).join("; "),
			retryable: false,
		});
		return;
	}
	const data = evaluateMultiLegFillRecovery(parsed.data);
	telemetryBus.report({
		engineId: "multi-leg-fill-recovery",
		engineName: "Multi-Leg Fill Recovery State Machine",
		category: "Transaction",
		reportedAt: data.calculation_timestamp,
		latencyMs: Date.now() - t0,
		qualityScore: data.action === "COMPLETE" ? 100 : 85,
		itemsProcessed: 1,
		errorCount: 0,
		meta: { basketId: data.basketId, action: data.action, chaseSlippageBps: data.chaseSlippageBps },
	});
	res.json({
		success: true,
		data,
		meta: { timestamp: data.calculation_timestamp, version: ALGO_OPTIMIZER_VERSION },
	});
});

const hrpRequestSchema = z.object({
	assets: z.array(z.string().min(1)).min(1),
	covarianceMatrix: z.array(z.array(z.number().finite())).min(1),
	maxWeight: z.number().min(0.01).max(1).optional(),
	calculationTimestamp: z.string().optional(),
});

/**
 * POST /api/quant/hrp
 * Computes deterministic López de Prado Hierarchical Risk Parity (HRP) portfolio weights.
 */
router.post("/hrp", (req: Request, res: Response): void => {
	const parsed = hrpRequestSchema.safeParse(req.body);
	if (!parsed.success) {
		res.status(400).json({
			success: false,
			error_code: "INVALID_HRP_INPUT",
			message: parsed.error.issues.map((i) => i.message).join("; "),
			retryable: false,
		});
		return;
	}
	try {
		const envResult = optimizeHierarchicalRiskParity(parsed.data);
		res.json({
			success: true,
			data: envResult,
			meta: {
				timestamp: envResult.calculation_timestamp,
				version: envResult.engine_version,
			},
		});
	} catch (err: unknown) {
		res.status(400).json({
			success: false,
			error_code: "HRP_COMPUTATION_ERROR",
			message: errorMessage(err),
			retryable: false,
		});
	}
});

const attributionRequestSchema = z.object({
	subPeriods: z
		.array(
			z.object({
				periodId: z.string().min(1),
				startValue: z.number().finite(),
				endValue: z.number().finite(),
				netCashFlow: z.number().finite().optional(),
			}),
		)
		.optional(),
	totalDays: z.number().finite().positive().optional(),
	dietzInput: z
		.object({
			startValue: z.number().finite(),
			endValue: z.number().finite(),
			totalDays: z.number().finite().positive(),
			cashFlows: z.array(
				z.object({
					amount: z.number().finite(),
					dayOfPeriod: z.number().finite().min(0),
				}),
			),
		})
		.optional(),
	sectors: z
		.array(
			z.object({
				sector: z.string().min(1),
				portfolioWeight: z.number().finite(),
				benchmarkWeight: z.number().finite(),
				portfolioReturn: z.number().finite(),
				benchmarkReturn: z.number().finite(),
			}),
		)
		.optional(),
	calculationTimestamp: z.string().optional(),
});

/**
 * POST /api/quant/attribution
 * Computes GIPS-compliant TWRR, Modified Dietz return, and/or Brinson-Fachler sector attribution.
 */
router.post("/attribution", (req: Request, res: Response): void => {
	const parsed = attributionRequestSchema.safeParse(req.body);
	if (!parsed.success) {
		res.status(400).json({
			success: false,
			error_code: "INVALID_ATTRIBUTION_INPUT",
			message: parsed.error.issues.map((i) => i.message).join("; "),
			retryable: false,
		});
		return;
	}
	const { subPeriods, totalDays, dietzInput, sectors, calculationTimestamp } = parsed.data;
	if (!subPeriods && !dietzInput && !sectors) {
		res.status(400).json({
			success: false,
			error_code: "EMPTY_ATTRIBUTION_REQUEST",
			message: "Provide at least one of subPeriods, dietzInput, or sectors.",
			retryable: false,
		});
		return;
	}

	const ts = calculationTimestamp ?? new Date().toISOString();
	const data: Record<string, unknown> = {};
	if (subPeriods) data.twrr = calculateTwrr(subPeriods, totalDays, ts);
	if (dietzInput) {
		data.modifiedDietz = calculateModifiedDietz(
			dietzInput.startValue,
			dietzInput.endValue,
			dietzInput.totalDays,
			dietzInput.cashFlows,
			ts,
		);
	}
	if (sectors) data.brinsonFachler = calculateBrinsonFachlerAttribution(sectors, ts);

	res.json({
		success: true,
		data,
		meta: { timestamp: ts, version: "1.0.0" },
	});
});

export default router;
