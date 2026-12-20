import { logger } from "../logger";
// GCR-compliant: strict typing enforced — @ts-nocheck removed per audit fix #2
import {
	assetAllocationOptimizer,
	ASSET_CLASSES,
	EQUITY_TYPES,
	DEBT_TYPES,
	ALTERNATIVE_TYPES,
	LIQUID_TYPES,
	OptimizationInput,
} from "./asset-allocation-optimizer";
import { callPython } from "../clients/python-client";
import {
	unifiedAIRecommendationEngine,
	type ProductData,
	type ClientProfile,
	type ProductCategory,
} from "./unified-ai-recommendation-engine";
import { selectTopFundsByAlphaScore } from "./model-portfolio-metrics-service"; // L-E4: static import (was dynamic in hot path)
import {
	getEnrichedStockSnapshot,
	getEnrichedStockSnapshots,
} from "./screener/enriched-stock-data";
import { telemetryBus } from "./engine-telemetry-bus";
import { centralMacroContextBus } from "./macro/central-macro-context-bus";
import { aiGovernanceEngine } from "./ai-governance";
import { faspAiGuardrailService } from "./fasp-ai-guardrail-service";
import { resolveCanonicalEquityIdentity } from "./instrument-lifecycle-manager";
import { readDb } from "../db";
import { algoSignals } from "@shared/schema";
import { and, desc, eq, gte } from "drizzle-orm";
import { unifiedInstrumentConsensusService } from "./unified-instrument-consensus-service";

export type RebalanceReason =
	| "DRIFT_THRESHOLD_EXCEEDED"
	| "RISK_PROFILE_CHANGED"
	| "GOAL_TIMELINE_CHANGED"
	| "MARKET_CONDITIONS_SHIFT"
	| "TAX_LOSS_HARVESTING"
	| "CASH_INFLOW"
	| "CASH_OUTFLOW"
	| "REBALANCE_SCHEDULE"
	| "CONSTRAINT_VIOLATION"
	| "CONCENTRATION_RISK";

export type TradeAction = "buy" | "sell" | "hold";

export interface RebalanceTrade {
	assetType: string;
	assetName: string;
	action: TradeAction;
	currentAllocation: number;
	targetAllocation: number;
	allocationDiff: number;
	currentValue: number;
	targetValue: number;
	tradeValue: number;
	priority: number;
	/** Institutional OMS sequencing: Phase 1 = SELL/Redeem (release cash), Phase 2 = BUY/Deploy */
	executionPhase?: 1 | 2;
	reasonCodes: RebalanceReason[];
	taxImpact: TaxImpact;
	rationale: string;
}

export interface TaxImpact {
	shortTermGains: number;
	longTermGains: number;
	taxableAmount: number;
	estimatedTax: number;
	exitLoadInr?: number;
	nearLtcgCliff?: boolean;
	taxEfficiency: "high" | "medium" | "low";
}

/** GCR FASP-AI: bump when rebalancing algorithm, drift thresholds, or urgency rules change */
export const REBALANCING_ENGINE_VERSION = "1.0.0-FASP";

export const INSTITUTIONAL_REBALANCE_CONFIG = {
	/** Minimum trade value (INR) below which trades are suppressed as de minimis */
	MIN_TRADE_VALUE_INR: 2_500,
	/** Maximum routine single-rebalance turnover (%) unless hard constraint violated */
	MAX_ROUTINE_TURNOVER_PCT: 25,
	/** Standard Indian equity MF exit load (1%) for redemptions held < 12 months */
	EQUITY_MF_EXIT_LOAD_RATE: 0.01,
	/** Holding period (months) at or above which non-urgent equity sells defer for LTCG/zero-exit-load cliff */
	LTCG_CLIFF_DEFERRAL_MONTHS: 10.5,
} as const;

export interface RebalanceAnalysis {
	needsRebalance: boolean;
	urgency: "immediate" | "recommended" | "optional" | "none";
	driftAnalysis: DriftAnalysis;
	trades: RebalanceTrade[];
	summary: RebalanceSummary;
	constraints: ConstraintAnalysis;
	recommendations: string[];
	/** GCR FASP-AI Financial Logic Integrity + Advisory traceability */
	engine_version: string;
	calculation_timestamp: string;
}

export interface DriftAnalysis {
	maxDrift: number;
	averageDrift: number;
	assetDrifts: {
		assetType: string;
		drift: number;
		direction: "over" | "under" | "neutral";
	}[];
	equityDrift: number;
	debtDrift: number;
	portfolioRiskDrift: number;
	/** Ex-ante Tracking Error (%) vs target allocation: sqrt((w - w*)^T Sigma (w - w*)) */
	exAnteTrackingErrorPct?: number;
}

export interface RebalanceSummary {
	totalBuyValue: number;
	totalSellValue: number;
	netCashFlow: number;
	numberOfTrades: number;
	estimatedTotalTax: number;
	grossEstimatedTax?: number;
	ltcgExemptionApplied?: number;
	estimatedExitLoad?: number;
	portfolioTurnover: number;
	turnoverCapApplied?: boolean;
	cashFlowFirstApplied?: boolean;
	deferredTaxCliffAssets?: string[];
}

export interface ConstraintAnalysis {
	equityRange: {
		min: number;
		max: number;
		current: number;
		target: number;
		inRange: boolean;
	};
	debtRange: {
		min: number;
		max: number;
		current: number;
		target: number;
		inRange: boolean;
	};
	liquidityRange: {
		min: number;
		max: number;
		current: number;
		target: number;
		inRange: boolean;
	};
	singleAssetLimit: { max: number; violations: string[] };
}

export interface RebalanceInput {
	currentAllocations: { [assetType: string]: number };
	currentValues: { [assetType: string]: number };
	totalPortfolioValue: number;
	riskScore: number;
	segment: string;
	investmentHorizon: number;
	goalType?: string;
	driftThreshold?: number;
	taxBracket?: number;
	holdingPeriods?: { [assetType: string]: number };
	cashInflow?: number;
	cashOutflow?: number;
	/** When true (default when cashInflow > 0 & non-urgent), deploys inflow into underweight assets without taxable sells */
	preferCashFlowRebalance?: boolean;
	/** Equity LTCG (s.112A) already realized this financial year (INR) to compute remaining ₹1.25L exemption */
	ltcgUsedThisFy?: number;
	/** Override de minimis trade floor (INR, default ₹2,500) */
	minTradeValueInr?: number;
	rebalanceReason?: RebalanceReason;
	targetAllocations?: { [assetType: string]: number };
	/**
	 * Individual stock positions within the EQUITY_IN bucket.
	 * When provided, the rebalancer runs per-stock DCF / ROIC / RSI / analyst signals
	 * via getEnrichedRebalanceReasons() and surfaces SELL recommendations.
	 * Weight = position value / totalPortfolioValue * 100.
	 */
	stockPositions?: { symbol: string; value: number; weight: number }[];
}

/**
 * Budget 2024 Tax Rates — Finance Act 2024, effective 23 July 2024
 *
 * Equity:
 *   STCG (held < 12m):  20% flat (s.111A, amended from 15%)
 *   LTCG (held ≥ 12m):  12.5% flat (s.112A, amended from 10%); ₹1.25L exemption p.a.
 *
 * Debt / Others:
 *   STCG (held < 36m):  Slab rate (income-tax bracket)
 *   LTCG (held ≥ 36m):  12.5% flat, no indexation (s.112, amended from 20% + indexation)
 *
 * Gold / REIT / InvIT:
 *   STCG (held < 24m):  Slab rate
 *   LTCG (held ≥ 24m):  12.5% flat, no indexation
 *
 * @see Finance (No.2) Act 2024, Clauses 2, 3 (effective AY 2025-26 onwards)
 */
const EQUITY_STCG_RATE = 0.20;          // 20% (was 15% pre-Jul 2024)
const EQUITY_LTCG_RATE = 0.125;         // 12.5% (was 10% pre-Jul 2024)
const EQUITY_LTCG_EXEMPTION = 125_000;  // ₹1.25L p.a. — applied at portfolio level
const DEBT_LTCG_RATE = 0.125;           // 12.5% no indexation (was 20% + indexation)
const GOLD_REIT_LTCG_RATE = 0.125;      // 12.5% for Gold ETF, REIT, InvIT

/** Slab rate table for debt STCG — keyed by approximate bracket */
const SLAB_RATE: { [bracket: string]: number } = {
	"10": 0.10,
	"20": 0.20,
	"30": 0.30,
	default: 0.30,
};

/** @deprecated pre-Budget-2024 constants — kept for safe fallback only */
const _LEGACY_SHORT_TERM_TAX_RATE = SLAB_RATE;
const _LEGACY_LONG_TERM_TAX_RATE = { equity: EQUITY_LTCG_RATE, debt: DEBT_LTCG_RATE, others: DEBT_LTCG_RATE };

class RebalancingEngine {
	private readonly DEFAULT_DRIFT_THRESHOLD = 5;
	private readonly URGENT_DRIFT_THRESHOLD = 10;
	private readonly CONCENTRATION_THRESHOLD = 30;

	async analyzeAndRebalance(input: RebalanceInput): Promise<RebalanceAnalysis> {
		const t0 = Date.now();
		const macroCtx = centralMacroContextBus.getSynchronousSnapshot();
		const bandMultiplier = Math.max(0.8, Math.min(1.5, macroCtx.fleetDirectives?.rebalancingBandMultiplier ?? 1));
		const driftThreshold = input.driftThreshold ?? +(this.DEFAULT_DRIFT_THRESHOLD * bandMultiplier).toFixed(2);

		let targetAllocations = input.targetAllocations;
		if (!targetAllocations) {
			// Python MVO primary path (scipy SLSQP — superior to TS gradient descent)
			let pyAllocations: Record<string, number> | null = null;
			try {
				const pyResult = await callPython<any>(
					"/api/quant/asset-allocation",
					"POST",
					{
						riskScore: input.riskScore ?? 50,
						segment: input.segment ?? "retail",
						investableAmount:
							input.totalPortfolioValue +
							(input.cashInflow ?? 0) -
							(input.cashOutflow ?? 0),
						investmentHorizon: input.investmentHorizon ?? 5,
						goalType: input.goalType ?? "balanced",
						liquidityNeeds: "medium",
						taxBracket: "medium",
					},
				);
				if (pyResult?.allocations?.length > 0) {
					pyAllocations = {};
					for (const alloc of pyResult.allocations) {
						pyAllocations[alloc.assetType] = alloc.allocation;
					}
				}
			} catch (rebErr: unknown) {
				// BUG-REB-1 FIX: Log when Python MVO is unavailable so ops can detect degradation.
				// Previously a silent catch — could persist for days undetected.
				logger.warn("[RebalancingEngine] Python MVO optimizer unavailable, falling back to TS optimizer", {
					error: rebErr instanceof Error ? rebErr.message : String(rebErr),
					fallback: "asset-allocation-optimizer",
				});
			}

			if (pyAllocations) {
				targetAllocations = pyAllocations;
			} else {
				const optimizationResult = await assetAllocationOptimizer.optimize({

					riskScore: input.riskScore,
					segment: input.segment as
						| "retail"
						| "hni"
						| "shni"
						| "bhni"
						| "corporate",
					investableAmount:
						input.totalPortfolioValue +
						(input.cashInflow ?? 0) -
						(input.cashOutflow ?? 0),
					investmentHorizon: input.investmentHorizon,
					goalType: input.goalType as
						| "growth"
						| "income"
						| "preservation"
						| "balanced"
						| undefined,
				});
				targetAllocations = {};
				for (const alloc of optimizationResult.allocations) {
					targetAllocations[alloc.assetType] = alloc.allocation;
				}
			}
		}

		const constraints = assetAllocationOptimizer.getConstraints(
			input.riskScore,
			input.segment,
		);
		const driftAnalysis = this.analyzeDrift(
			input.currentAllocations,
			targetAllocations,
			constraints,
		);
		const constraintAnalysis = this.analyzeConstraints(
			input.currentAllocations,
			targetAllocations,
			constraints,
		);
		const needsRebalance = this.determineRebalanceNeed(
			driftAnalysis,
			constraintAnalysis,
			driftThreshold,
		);
		const urgency = this.determineUrgency(driftAnalysis, constraintAnalysis);
		const tradeGen = this.generateTradesWithMetadata(
			input,
			targetAllocations,
			driftAnalysis,
			constraints,
			urgency,
		);
		const trades = tradeGen.trades;
		const summary = this.calculateSummary(
			trades,
			input.totalPortfolioValue,
			input.ltcgUsedThisFy ?? 0,
			{
				turnoverCapApplied: tradeGen.turnoverCapApplied,
				cashFlowFirstApplied: tradeGen.cashFlowFirstApplied,
				deferredTaxCliffAssets: tradeGen.deferredTaxCliffAssets,
			},
		);
		const recommendations = this.generateRecommendations(
			driftAnalysis,
			constraintAnalysis,
			trades,
			input,
			tradeGen.deferredTaxCliffAssets,
			tradeGen.cashFlowFirstApplied,
		);

		// ── Alpha Upgrade Check ────────────────────────────────────────────────────
		// After drift fix, check if the instruments within each asset class
		// should be upgraded to better-alpha alternatives using the alpha engine.
		const alphaUpgradeRecs: string[] = [];
		try {
			// L-E4: selectTopFundsByAlphaScore is now statically imported at file top
			const { db } = await import("../db");
			const { modelPortfolioHoldings } = await import("@shared/schema");
			const { isNull } = await import("drizzle-orm");
			const activeHoldings = await db
				.select()
				.from(modelPortfolioHoldings)
				.where(isNull(modelPortfolioHoldings.removedAt));

			// Check each asset class present in current allocations (case-insensitive)
			const assetClassesSeen = new Set<string>();
			for (const [assetType, weight] of Object.entries(input.currentAllocations)) {
				if ((weight as number) < 1) continue;
				const lowerType = assetType.toLowerCase();
				const ac = lowerType.includes("equity") ? "equity"
					: lowerType.includes("bond") || lowerType.includes("debt") ? "debt"
					: lowerType === "gold" ? "gold"
					: lowerType.includes("international") ? "international" : null;
				if (!ac || assetClassesSeen.has(ac)) continue;
				assetClassesSeen.add(ac);

				const rp = input.riskScore >= 70 ? "aggressive" : input.riskScore >= 40 ? "moderate" : "conservative";
				const topFunds = await selectTopFundsByAlphaScore(ac, ac, rp, 1);
				if (!topFunds.length) continue;
				const best = topFunds[0];

				// Find the current holding for this asset class (if tracked in model_portfolio_holdings)
				const currentHolding = activeHoldings.find((h) => h.assetClass === ac);
				const currentScore = currentHolding ? Number(currentHolding.alphaScore ?? 0) : 0;
				const bestScore = best.alphaScore ?? 0;

				if (bestScore - currentScore >= 15) {
					alphaUpgradeRecs.push(
						`📈 Alpha Upgrade [${ac}]: ${best.instrumentName} scores ${bestScore.toFixed(1)} ` +
						`vs current ${currentScore.toFixed(1)} (+${(bestScore - currentScore).toFixed(1)} pts). ` +
						`1Y CAGR: ${best.returns1y?.toFixed(1)}%, ER: ${best.expenseRatio?.toFixed(2)}%. ` +
						`ISIN: ${best.isin}. Advisor approval required before switching.`,
					);
				}
			}
		} catch { /* non-fatal — alpha check is best-effort */ }

		// ── Per-Stock Fundamental Signals (Fix 2) ─────────────────────────────────
		// For each EQUITY_IN holding, run getEnrichedRebalanceReasons() to surface
		// DCF overvaluation, low ROIC, overbought RSI, analyst downgrades, EPS decline.
		// Runs in parallel via Promise.allSettled — never blocks full rebalance on one slow call.
		// SEBI/GCR: all signals are Decision Support only — advisor approval required.
		const stockSignalRecs: string[] = [];
		try {
			const equityHoldings = Object.entries(input.currentAllocations)
				.filter(([type, w]) => type === "EQUITY_IN" && (w as number) >= 1);

			if (equityHoldings.length > 0 && input.currentValues) {
				// Get individual stock positions if available on the input
				const stockPositions: { symbol: string; value: number; weight: number }[] =
					(input as { stockPositions?: { symbol: string; value: number; weight: number }[] })
						.stockPositions ?? [];

				const results = await Promise.allSettled(
					stockPositions
						.filter((p) => p.weight >= 1) // only positions ≥1% of portfolio
						.slice(0, 10)                  // cap at 10 to avoid API overload
						.map(async (pos) => {
							const canonical = resolveCanonicalEquityIdentity({ symbol: pos.symbol });
							const canonicalSym = canonical?.symbol || pos.symbol;
							const reasons = await getEnrichedRebalanceReasons(canonicalSym);
							return { symbol: canonicalSym, weight: pos.weight, reasons };
						}),
				);

				for (const r of results) {
					if (r.status === "fulfilled" && r.value.reasons.length > 0) {
						const { symbol, weight, reasons } = r.value;
						stockSignalRecs.push(
							`⚠️ SELL SIGNAL [${symbol}] (${weight.toFixed(1)}% of portfolio): ` +
							reasons.join("; ") +
							". Review with advisor before any action.",
						);
					}
				}
			}
		} catch { /* non-fatal — stock signal check is best-effort */ }

		const rawRecommendations = [
			...recommendations,
			...alphaUpgradeRecs,
			...stockSignalRecs,
		];

		const riskTier: "low" | "medium" | "high" =
			(input.riskScore ?? 50) <= 35 ? "low" : (input.riskScore ?? 50) >= 70 ? "high" : "medium";
		const mappedHorizon: "short" | "medium" | "long" =
			(input.investmentHorizon ?? 5) <= 2 ? "short" : (input.investmentHorizon ?? 5) >= 5 ? "long" : "medium";

		const effectiveUserId = (input as any).userId || "anonymous-rebalance";
		const effectiveKycStatus: "verified" | "pending" | "rejected" | "none" =
			(input as any).kycStatus === "verified" ||
			(input as any).kycStatus === "pending" ||
			(input as any).kycStatus === "rejected" ||
			(input as any).kycStatus === "none"
				? (input as any).kycStatus
				: (input as any).userId
					? "pending"
					: "none";

		const allRecommendations = rawRecommendations.map((rec) =>
			faspAiGuardrailService.auditOutbound(rec, {
				userId: effectiveUserId,
				riskProfile: riskTier,
				factorsConsidered: ["Drift Analysis", "Tax Impact", "Concentration Guardrail", macroCtx.macroRegime],
				confidenceScore: 85,
				modelVersion: REBALANCING_ENGINE_VERSION,
			}).scrubbedText,
		);

		const aageCheck = await aiGovernanceEngine.validateAndResolve({
			user_id: effectiveUserId,
			query: `Portfolio rebalancing analysis (${input.segment || "retail"})`,
			ai_output: {
				recommendation: allRecommendations.join(" | ") || "Portfolio allocation within target bands.",
				confidence_score: 0.85,
				factors_considered: ["Drift", "Tax Efficiency", "Concentration Risk", macroCtx.macroRegime],
				model_version: REBALANCING_ENGINE_VERSION,
			},
			user_profile: {
				risk_profile: riskTier,
				investment_horizon: mappedHorizon,
				kyc_status: effectiveKycStatus,
				user_segment:
					input.segment === "retail" || input.segment === "hni" || input.segment === "corporate"
						? input.segment
						: "unknown",
			},
		});

		const effectiveNeedsRebalance = aageCheck.decision === "BLOCK" ? false : needsRebalance;
		const effectiveUrgency = aageCheck.decision === "BLOCK" ? "none" : urgency;
		const effectiveTrades = aageCheck.decision === "BLOCK" ? [] : trades;
		const finalRecommendations =
			aageCheck.decision === "BLOCK"
				? ["AAGE Governance Block: Rebalance halted pending policy/suitability review."]
				: allRecommendations;

		const result: RebalanceAnalysis = {
			needsRebalance: effectiveNeedsRebalance,
			urgency: effectiveUrgency,
			driftAnalysis,
			trades: effectiveTrades,
			summary,
			constraints: constraintAnalysis,
			recommendations: finalRecommendations,
			engine_version: REBALANCING_ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		};

		telemetryBus.report({
			engineId: "rebalancing-engine",
			engineName: "Rebalancing Engine",
			category: "Execution & Rebalancing",
			reportedAt: result.calculation_timestamp,
			latencyMs: Date.now() - t0,
			qualityScore: aageCheck.decision === "BLOCK" ? 70 : 95,
			itemsProcessed: effectiveTrades.length,
			errorCount: 0,
			meta: {
				macroRegime: macroCtx.macroRegime,
				governanceDecision: aageCheck.decision,
				needsRebalance: effectiveNeedsRebalance,
				urgency: effectiveUrgency,
			},
		});

		// PM-REB-1 FIX: Emit structured log for rebalance audit trail.
		// FASP-AI v1.0: every advisory output must be logged.
		logger.info("[RebalancingEngine] REBALANCE_ANALYSIS_COMPLETED", {
			event: "REBALANCE_ANALYSIS_COMPLETED",
			engine_version: REBALANCING_ENGINE_VERSION,
			needs_rebalance: effectiveNeedsRebalance,
			urgency: effectiveUrgency,
			trade_count: effectiveTrades.length,
			total_buy_value: summary.totalBuyValue,
			total_sell_value: summary.totalSellValue,
			estimated_total_tax: summary.estimatedTotalTax,
			risk_score: input.riskScore,
			segment: input.segment,
			macro_regime: macroCtx.macroRegime,
			governance_decision: aageCheck.decision,
			calculation_timestamp: result.calculation_timestamp,
		});

		return result;
	}

	private analyzeDrift(
		current: { [type: string]: number },
		target: { [type: string]: number },
		constraints: {
			minEquity: number;
			maxEquity: number;
			minDebt: number;
			maxDebt: number;
		},
	): DriftAnalysis {
		const allTypes = Array.from(
			new Set([...Object.keys(current), ...Object.keys(target)]),
		);
		const assetDrifts: {
			assetType: string;
			drift: number;
			direction: "over" | "under" | "neutral";
		}[] = [];
		let totalDrift = 0;
		let maxDrift = 0;

		for (const type of allTypes) {
			const currentVal = current[type] ?? 0;
			const targetVal = target[type] ?? 0;
			const drift = currentVal - targetVal;

			assetDrifts.push({
				assetType: type,
				drift: Math.round(drift * 100) / 100,
				direction: drift > 0.5 ? "over" : drift < -0.5 ? "under" : "neutral",
			});

			totalDrift += Math.abs(drift);
			maxDrift = Math.max(maxDrift, Math.abs(drift));
		}

		const currentEquity = this.getGroupSum(current, EQUITY_TYPES);
		const targetEquity = this.getGroupSum(target, EQUITY_TYPES);
		const currentDebt = this.getGroupSum(current, DEBT_TYPES);
		const targetDebt = this.getGroupSum(target, DEBT_TYPES);

		const equityDrift = currentEquity - targetEquity;
		const debtDrift = currentDebt - targetDebt;

		const portfolioRiskDrift = this.calculatePortfolioRiskDrift(
			current,
			target,
		);
		const exAnteTrackingErrorPct = this.calculateExAnteTrackingError(
			current,
			target,
		);

		return {
			maxDrift: Math.round(maxDrift * 100) / 100,
			averageDrift: Math.round((totalDrift / allTypes.length) * 100) / 100,
			assetDrifts: assetDrifts.filter((d) => Math.abs(d.drift) > 0.1),
			equityDrift: Math.round(equityDrift * 100) / 100,
			debtDrift: Math.round(debtDrift * 100) / 100,
			portfolioRiskDrift: Math.round(portfolioRiskDrift * 100) / 100,
			exAnteTrackingErrorPct: Math.round(exAnteTrackingErrorPct * 100) / 100,
		};
	}

	/**
	 * Computes ex-ante Tracking Error (%) between current and target weights:
	 *   TE = sqrt((w - w*)^T * Sigma * (w - w*))
	 */
	private calculateExAnteTrackingError(
		current: { [type: string]: number },
		target: { [type: string]: number },
	): number {
		let teVariance = 0;
		for (let i = 0; i < ASSET_CLASSES.length; i++) {
			const a = ASSET_CLASSES[i];
			const di = ((current[a.type] ?? 0) - (target[a.type] ?? 0)) / 100;
			if (Math.abs(di) < 1e-6) continue;
			for (let j = 0; j < ASSET_CLASSES.length; j++) {
				const b = ASSET_CLASSES[j];
				const dj = ((current[b.type] ?? 0) - (target[b.type] ?? 0)) / 100;
				if (Math.abs(dj) < 1e-6) continue;
				const sameBucket =
					(EQUITY_TYPES.includes(a.type) && EQUITY_TYPES.includes(b.type)) ||
					(DEBT_TYPES.includes(a.type) && DEBT_TYPES.includes(b.type));
				const rho = i === j ? 1.0 : sameBucket ? 0.55 : 0.15;
				teVariance += di * dj * a.volatility * b.volatility * rho;
			}
		}
		return Math.sqrt(Math.max(0, teVariance));
	}

	private calculatePortfolioRiskDrift(
		current: { [type: string]: number },
		target: { [type: string]: number },
	): number {
		// Covariance-adjusted portfolio volatility (intra-equity rho=0.55, cross-class rho=0.15)
		const calcVol = (alloc: { [type: string]: number }) => {
			let variance = 0;
			for (let i = 0; i < ASSET_CLASSES.length; i++) {
				const a = ASSET_CLASSES[i];
				const wi = (alloc[a.type] ?? 0) / 100;
				if (wi <= 0) continue;
				for (let j = 0; j < ASSET_CLASSES.length; j++) {
					const b = ASSET_CLASSES[j];
					const wj = (alloc[b.type] ?? 0) / 100;
					if (wj <= 0) continue;
					const sameBucket =
						(EQUITY_TYPES.includes(a.type) && EQUITY_TYPES.includes(b.type)) ||
						(DEBT_TYPES.includes(a.type) && DEBT_TYPES.includes(b.type));
					const rho = i === j ? 1.0 : sameBucket ? 0.55 : 0.15;
					variance += wi * wj * a.volatility * b.volatility * rho;
				}
			}
			return Math.sqrt(Math.max(0, variance));
		};

		return calcVol(current) - calcVol(target);
	}

	private analyzeConstraints(
		current: { [type: string]: number },
		target: { [type: string]: number },
		constraints: {
			minEquity: number;
			maxEquity: number;
			minDebt: number;
			maxDebt: number;
			minLiquidity: number;
			maxSingleAsset: number;
		},
	): ConstraintAnalysis {
		const currentEquity = this.getGroupSum(current, EQUITY_TYPES);
		const targetEquity = this.getGroupSum(target, EQUITY_TYPES);
		const currentDebt = this.getGroupSum(current, DEBT_TYPES);
		const targetDebt = this.getGroupSum(target, DEBT_TYPES);
		const currentLiquidity = this.getGroupSum(current, LIQUID_TYPES);
		const targetLiquidity = this.getGroupSum(target, LIQUID_TYPES);

		const violations: string[] = [];
		for (const [type, allocation] of Object.entries(current)) {
			if (allocation > constraints.maxSingleAsset) {
				violations.push(type);
			}
		}

		return {
			equityRange: {
				min: constraints.minEquity,
				max: constraints.maxEquity,
				current: Math.round(currentEquity * 100) / 100,
				target: Math.round(targetEquity * 100) / 100,
				inRange:
					currentEquity >= constraints.minEquity - 0.5 &&
					currentEquity <= constraints.maxEquity + 0.5,
			},
			debtRange: {
				min: constraints.minDebt,
				max: constraints.maxDebt,
				current: Math.round(currentDebt * 100) / 100,
				target: Math.round(targetDebt * 100) / 100,
				inRange:
					currentDebt >= constraints.minDebt - 0.5 &&
					currentDebt <= constraints.maxDebt + 0.5,
			},
			liquidityRange: {
				min: constraints.minLiquidity,
				max: 100,
				current: Math.round(currentLiquidity * 100) / 100,
				target: Math.round(targetLiquidity * 100) / 100,
				inRange: currentLiquidity >= constraints.minLiquidity - 0.5,
			},
			singleAssetLimit: {
				max: constraints.maxSingleAsset,
				violations,
			},
		};
	}

	private determineRebalanceNeed(
		drift: DriftAnalysis,
		constraints: ConstraintAnalysis,
		threshold: number,
	): boolean {
		if (drift.maxDrift >= threshold) return true;
		if (!constraints.equityRange.inRange) return true;
		if (!constraints.debtRange.inRange) return true;
		if (!constraints.liquidityRange.inRange) return true;
		if (constraints.singleAssetLimit.violations.length > 0) return true;
		if (Math.abs(drift.portfolioRiskDrift) > 2) return true;
		return false;
	}

	private determineUrgency(
		drift: DriftAnalysis,
		constraints: ConstraintAnalysis,
	): "immediate" | "recommended" | "optional" | "none" {
		if (!constraints.equityRange.inRange || !constraints.debtRange.inRange)
			return "immediate";
		if (constraints.singleAssetLimit.violations.length > 0) return "immediate";
		if (drift.maxDrift >= this.URGENT_DRIFT_THRESHOLD) return "immediate";
		if (drift.maxDrift >= this.DEFAULT_DRIFT_THRESHOLD) return "recommended";
		if (drift.maxDrift >= 2) return "optional";
		return "none";
	}

	private generateTradesWithMetadata(
		input: RebalanceInput,
		targetAllocations: { [type: string]: number },
		drift: DriftAnalysis,
		constraints: {
			minEquity: number;
			maxEquity: number;
			minDebt: number;
			maxDebt: number;
			minLiquidity: number;
			maxSingleAsset: number;
		},
		urgency: "immediate" | "recommended" | "optional" | "none",
	): {
		trades: RebalanceTrade[];
		turnoverCapApplied: boolean;
		cashFlowFirstApplied: boolean;
		deferredTaxCliffAssets: string[];
	} {
		const trades: RebalanceTrade[] = [];
		const deferredTaxCliffAssets: string[] = [];
		const allTypes = Array.from(
			new Set([
				...Object.keys(input.currentAllocations),
				...Object.keys(targetAllocations),
			]),
		);
		const cashInflow = Math.max(0, input.cashInflow ?? 0);
		const cashOutflow = Math.max(0, input.cashOutflow ?? 0);
		const effectiveValue = input.totalPortfolioValue + cashInflow - cashOutflow;
		const minTradeValue = input.minTradeValueInr ?? INSTITUTIONAL_REBALANCE_CONFIG.MIN_TRADE_VALUE_INR;

		// Cash-Flow-First ("Zero-Tax") mode: when fresh cash inflow is supplied and no immediate
		// constraint violation exists, deploy inflow proportionally into underweight buckets without selling.
		const cashFlowFirstApplied =
			cashInflow > 0 &&
			cashOutflow === 0 &&
			urgency !== "immediate" &&
			input.preferCashFlowRebalance !== false;

		if (cashFlowFirstApplied) {
			const deficits: Array<{ type: string; currentAlloc: number; targetAlloc: number; diff: number; currentValue: number; targetValue: number; deficitValue: number }> = [];
			let totalDeficitValue = 0;
			for (const type of allTypes) {
				const currentAlloc = input.currentAllocations[type] ?? 0;
				const targetAlloc = targetAllocations[type] ?? 0;
				const currentValue = input.currentValues[type] ?? (input.totalPortfolioValue * currentAlloc) / 100;
				const targetValue = (effectiveValue * targetAlloc) / 100;
				const deficitValue = targetValue - currentValue;
				if (deficitValue >= minTradeValue) {
					deficits.push({ type, currentAlloc, targetAlloc, diff: targetAlloc - currentAlloc, currentValue, targetValue, deficitValue });
					totalDeficitValue += deficitValue;
				}
			}

			if (totalDeficitValue > 0) {
				for (const d of deficits) {
					const allocatedBuy = Math.min(d.deficitValue, cashInflow * (d.deficitValue / totalDeficitValue));
					if (allocatedBuy < minTradeValue) continue;
					const reasonCodes = this.determineReasonCodes(d.type, d.currentAlloc, d.targetAlloc, drift, constraints, input);
					const priority = this.calculateTradePriority(d.type, "buy", d.diff, reasonCodes, constraints);
					const assetInfo = ASSET_CLASSES.find((a) => a.type === d.type);
					trades.push({
						assetType: d.type,
						assetName: assetInfo?.name ?? d.type,
						action: "buy",
						currentAllocation: Math.round(d.currentAlloc * 100) / 100,
						targetAllocation: Math.round(d.targetAlloc * 100) / 100,
						allocationDiff: Math.round(d.diff * 100) / 100,
						currentValue: Math.round(d.currentValue),
						targetValue: Math.round(d.targetValue),
						tradeValue: Math.round(allocatedBuy),
						priority,
						executionPhase: 2,
						reasonCodes,
						taxImpact: {
							shortTermGains: 0,
							longTermGains: 0,
							taxableAmount: 0,
							estimatedTax: 0,
							exitLoadInr: 0,
							nearLtcgCliff: false,
							taxEfficiency: "high",
						},
						rationale: `Cash-Flow-First Buy: Deploy ₹${Math.round(allocatedBuy).toLocaleString("en-IN")} of fresh inflow into underweight ${assetInfo?.name ?? d.type} without triggering capital gains tax.`,
					});
				}
				return {
					trades: trades.sort((a, b) => b.priority - a.priority),
					turnoverCapApplied: false,
					cashFlowFirstApplied: true,
					deferredTaxCliffAssets,
				};
			}
		}

		for (const type of allTypes) {
			const currentAlloc = input.currentAllocations[type] ?? 0;
			const targetAlloc = targetAllocations[type] ?? 0;
			const diff = targetAlloc - currentAlloc;

			if (Math.abs(diff) < 0.5) continue;

			const currentValue =
				input.currentValues[type] ??
				(input.totalPortfolioValue * currentAlloc) / 100;
			const targetValue = (effectiveValue * targetAlloc) / 100;
			const tradeValue = Math.abs(targetValue - currentValue);

			// De minimis filter: suppress tiny dust trades where brokerage/statutory costs erode alpha
			if (tradeValue < minTradeValue) continue;

			const action: TradeAction = diff > 0 ? "buy" : diff < 0 ? "sell" : "hold";
			const reasonCodes = this.determineReasonCodes(
				type,
				currentAlloc,
				targetAlloc,
				drift,
				constraints,
				input,
			);
			const priority = this.calculateTradePriority(
				type,
				action,
				diff,
				reasonCodes,
				constraints,
			);
			const holdingMonths = input.holdingPeriods?.[type];
			const taxImpact =
				action === "sell"
					? this.calculateTaxImpact(
							type,
							tradeValue,
							holdingMonths,
							input.taxBracket,
						)
					: {
							shortTermGains: 0,
							longTermGains: 0,
							taxableAmount: 0,
							estimatedTax: 0,
							exitLoadInr: 0,
							nearLtcgCliff: false,
							taxEfficiency: "high" as const,
						};

			// Exit-Load & STCG Cliff Guardrail: defer non-urgent equity sells held 10.5–11.9 months
			if (
				action === "sell" &&
				taxImpact.nearLtcgCliff &&
				urgency !== "immediate" &&
				!reasonCodes.includes("CONSTRAINT_VIOLATION") &&
				!reasonCodes.includes("CONCENTRATION_RISK")
			) {
				deferredTaxCliffAssets.push(type);
				continue;
			}

			const assetInfo = ASSET_CLASSES.find((a) => a.type === type);

			trades.push({
				assetType: type,
				assetName: assetInfo?.name ?? type,
				action,
				currentAllocation: Math.round(currentAlloc * 100) / 100,
				targetAllocation: Math.round(targetAlloc * 100) / 100,
				allocationDiff: Math.round(diff * 100) / 100,
				currentValue: Math.round(currentValue),
				targetValue: Math.round(targetValue),
				tradeValue: Math.round(tradeValue),
				priority,
				executionPhase: action === "sell" ? 1 : 2,
				reasonCodes,
				taxImpact,
				rationale: this.generateTradeRationale(type, action, diff, reasonCodes),
			});
		}

		// Routine Turnover Cap: scale down non-urgent rebalances exceeding 25% portfolio turnover
		let turnoverCapApplied = false;
		if (urgency !== "immediate" && input.totalPortfolioValue > 0 && trades.length > 0) {
			const grossTurnover =
				trades.reduce((s, t) => s + t.tradeValue, 0) / 2 / input.totalPortfolioValue * 100;
			if (grossTurnover > INSTITUTIONAL_REBALANCE_CONFIG.MAX_ROUTINE_TURNOVER_PCT) {
				const scale = INSTITUTIONAL_REBALANCE_CONFIG.MAX_ROUTINE_TURNOVER_PCT / grossTurnover;
				turnoverCapApplied = true;
				for (const t of trades) {
					t.tradeValue = Math.round(t.tradeValue * scale);
					if (t.action === "sell") {
						t.taxImpact = this.calculateTaxImpact(
							t.assetType,
							t.tradeValue,
							input.holdingPeriods?.[t.assetType],
							input.taxBracket,
						);
					}
				}
			}
		}

		// Strict OMS Sequencing: Phase 1 (SELL/Redeem to release cash) BEFORE Phase 2 (BUY/Deploy)
		trades.sort((a, b) => {
			const phaseDiff = (a.executionPhase ?? 2) - (b.executionPhase ?? 2);
			if (phaseDiff !== 0) return phaseDiff;
			return b.priority - a.priority;
		});

		return {
			trades,
			turnoverCapApplied,
			cashFlowFirstApplied: false,
			deferredTaxCliffAssets,
		};
	}

	private determineReasonCodes(
		assetType: string,
		current: number,
		target: number,
		drift: DriftAnalysis,
		constraints: {
			minEquity: number;
			maxEquity: number;
			minDebt: number;
			maxDebt: number;
			maxSingleAsset: number;
		},
		input: RebalanceInput,
	): RebalanceReason[] {
		const reasons: RebalanceReason[] = [];

		if (
			Math.abs(current - target) >=
			(input.driftThreshold ?? this.DEFAULT_DRIFT_THRESHOLD)
		) {
			reasons.push("DRIFT_THRESHOLD_EXCEEDED");
		}

		if (input.rebalanceReason) {
			reasons.push(input.rebalanceReason);
		}

		if (current > constraints.maxSingleAsset) {
			reasons.push("CONCENTRATION_RISK");
		}

		if (EQUITY_TYPES.includes(assetType)) {
			const currentEquity = this.getGroupSum(
				input.currentAllocations,
				EQUITY_TYPES,
			);
			if (
				currentEquity < constraints.minEquity - 0.5 ||
				currentEquity > constraints.maxEquity + 0.5
			) {
				reasons.push("CONSTRAINT_VIOLATION");
			}
		}

		if (DEBT_TYPES.includes(assetType)) {
			const currentDebt = this.getGroupSum(
				input.currentAllocations,
				DEBT_TYPES,
			);
			if (
				currentDebt < constraints.minDebt - 0.5 ||
				currentDebt > constraints.maxDebt + 0.5
			) {
				reasons.push("CONSTRAINT_VIOLATION");
			}
		}

		if (input.cashInflow && input.cashInflow > 0) {
			reasons.push("CASH_INFLOW");
		}

		if (input.cashOutflow && input.cashOutflow > 0) {
			reasons.push("CASH_OUTFLOW");
		}

		if (reasons.length === 0) {
			reasons.push("REBALANCE_SCHEDULE");
		}

		return reasons;
	}

	private calculateTradePriority(
		assetType: string,
		action: TradeAction,
		diff: number,
		reasons: RebalanceReason[],
		constraints: { maxSingleAsset: number },
	): number {
		let priority = 0;

		priority += Math.abs(diff) * 2;

		if (reasons.includes("CONSTRAINT_VIOLATION")) priority += 30;
		if (reasons.includes("CONCENTRATION_RISK")) priority += 25;
		if (reasons.includes("DRIFT_THRESHOLD_EXCEEDED")) priority += 15;
		if (reasons.includes("TAX_LOSS_HARVESTING")) priority += 10;
		if (reasons.includes("CASH_INFLOW")) priority += 5;
		if (reasons.includes("CASH_OUTFLOW")) priority += 5;

		if (LIQUID_TYPES.includes(assetType) && action === "sell") {
			priority += 10;
		}

		if (ALTERNATIVE_TYPES.includes(assetType) && action === "buy") {
			priority -= 5;
		}

		return Math.round(priority);
	}

	/**
	 * Computes tax impact of a sell trade using Finance Act 2024 rates.
	 *
	 * Phase 2 improvement: uses actual unrealized gain (from holdingLotsV2 enrichment)
	 * when available. Falls back to conservative 15% proxy when lot data is absent.
	 *
	 * @param assetType           - Asset class string (from EQUITY_TYPES, DEBT_TYPES, etc.)
	 * @param tradeValue          - Sell value in ₹
	 * @param holdingPeriodMonths - Months held; defaults to 6 (conservative — short-term)
	 * @param taxBracket          - Slab bracket (10/20/30); used for debt STCG only
	 * @param actualUnrealizedGain - Actual gain in ₹ from holdingLotsV2 (optional).
	 *                               When provided, replaces the 15% flat proxy.
	 * @returns TaxImpact          - Breakdown per Finance Act 2024
	 *
	 * @version Budget-2024 (effective 23 Jul 2024)
	 */
	private calculateTaxImpact(
		assetType: string,
		tradeValue: number,
		holdingPeriodMonths?: number,
		taxBracket?: number,
		actualUnrealizedGain?: number | null,
	): TaxImpact {
		// Phase 2: use actual unrealized gain when available.
		// Phase 1 fallback: 15% of trade value (conservative average for rebalance guidance).
		const assumedGainPercentage = 0.15; // still used as fallback proxy
		const taxableAmount = actualUnrealizedGain != null
			? Math.max(0, actualUnrealizedGain)          // actual gain (never negative)
			: tradeValue * assumedGainPercentage;         // fallback proxy

		const isEquity = EQUITY_TYPES.includes(assetType);
		const isGoldOrReit = ["gold", "reit", "invit", "sgb"].includes(assetType.toLowerCase());
		const holdingPeriod = holdingPeriodMonths ?? 6; // default: short-term

		// Holding period thresholds (Finance Act 2024 harmonization)
		// Listed Equity: 12 months | Unlisted shares / Debt / Gold / REIT: 24 months (36m abolished)
		const longTermThreshold = isEquity ? 12 : 24;
		const isLongTerm = holdingPeriod >= longTermThreshold;

		let shortTermGains = 0;
		let longTermGains = 0;
		let estimatedTax = 0;

		if (isEquity) {
			if (isLongTerm) {
				// LTCG equity: 12.5% with ₹1.25L exemption (applied at portfolio level — we flag it)
				longTermGains = taxableAmount;
				// ₹1.25L exemption: for a single trade we show gross tax; adviser adjusts for portfolio
				estimatedTax = taxableAmount * EQUITY_LTCG_RATE;
			} else {
				// STCG equity: 20% flat (Finance Act 2024)
				shortTermGains = taxableAmount;
				estimatedTax = taxableAmount * EQUITY_STCG_RATE;
			}
		} else if (isGoldOrReit) {
			if (isLongTerm) {
				longTermGains = taxableAmount;
				estimatedTax = taxableAmount * GOLD_REIT_LTCG_RATE;
			} else {
				// STCG gold/REIT: slab rate
				shortTermGains = taxableAmount;
				const slabRate = SLAB_RATE[String(taxBracket)] ?? SLAB_RATE.default;
				estimatedTax = taxableAmount * slabRate;
			}
		} else {
			// Debt instruments: Finance Act 2023 Sec 50AA — Specified debt mutual funds acquired >= Apr 1, 2023
			// are deemed short-term and taxed at marginal slab rate regardless of holding period.
			const isSec50aaSpecifiedDebt =
				assetType.toLowerCase().includes("debt") ||
				assetType.toLowerCase().includes("liquid") ||
				assetType.toLowerCase().includes("short");
			if (isLongTerm && !isSec50aaSpecifiedDebt) {
				// Non-Sec-50AA debt (e.g., listed bonds/debentures held >= 24m): 12.5% LTCG (Finance Act 2024)
				longTermGains = taxableAmount;
				estimatedTax = taxableAmount * DEBT_LTCG_RATE;
			} else {
				// STCG debt / Sec 50AA debt MFs: marginal slab rate
				shortTermGains = taxableAmount;
				const slabRate = SLAB_RATE[String(taxBracket)] ?? SLAB_RATE.default;
				estimatedTax = taxableAmount * slabRate;
			}
		}

		// Apply statutory 4% Health & Education Cess
		estimatedTax = Math.round(estimatedTax * 1.04 * 100) / 100;

		// Equity MF exit load (1% if redeemed < 12m) & LTCG/exit-load cliff detection (10.5–11.9m)
		const exitLoadInr =
			isEquity && !isLongTerm
				? Math.round(tradeValue * INSTITUTIONAL_REBALANCE_CONFIG.EQUITY_MF_EXIT_LOAD_RATE)
				: 0;
		const nearLtcgCliff =
			isEquity &&
			holdingPeriod >= INSTITUTIONAL_REBALANCE_CONFIG.LTCG_CLIFF_DEFERRAL_MONTHS &&
			holdingPeriod < longTermThreshold;

		const totalFriction = estimatedTax + exitLoadInr;
		const taxEfficiency: "high" | "medium" | "low" =
			totalFriction === 0
				? "high"
				: totalFriction / Math.max(tradeValue, 1) < 0.02
					? "high"
					: totalFriction / Math.max(tradeValue, 1) < 0.05
						? "medium"
						: "low";

		return {
			shortTermGains: Math.round(shortTermGains),
			longTermGains: Math.round(longTermGains),
			taxableAmount: Math.round(taxableAmount),
			estimatedTax: Math.round(estimatedTax),
			exitLoadInr,
			nearLtcgCliff,
			taxEfficiency,
		};
	}

	/**
	 * LTCG Exemption Harvester — identifies sell+rebuy opportunities that crystallize
	 * notional profit tax-free within the ₹1.25L annual LTCG exemption (s.112A).
	 *
	 * Logic:
	 *   1. Compute remaining exemption = ₹1,25,000 − ltcgGainsSoFarThisFY
	 *   2. Find equity holdings in LTCG territory (held ≥ 12 months) with unrealized
	 *      LTCG gains that fit within the remaining exemption.
	 *   3. Return a "harvest" action for each: sell → rebuy at current market price.
	 *      This resets the cost basis without triggering a tax liability.
	 *
	 * This is tax-neutral today but saves tax on future gains (higher cost basis).
	 *
	 * FASP-AI compliance: harvest actions are NEVER auto-executed.
	 * They are surfaced as advisor-confirmed recommendations only.
	 *
	 * @param portfolioHoldings   - Holdings with unrealizedGain and holdingPeriodDays
	 * @param ltcgGainsSoFarThisFY - LTCG gains already booked this financial year (₹)
	 * @returns Array of harvest candidates sorted by gain (largest first)
	 */
	public harvestLtcgExemption(
		portfolioHoldings: Array<{
			asset: string;
			assetType: string;
			unrealizedGain: number;
			holdingPeriodDays: number;
			currentValue: number;
		}>,
		ltcgGainsSoFarThisFY: number,
	): Array<{
		asset: string;
		harvestableGain: number;
		taxSaved: number;
		action: "sell_and_rebuy";
		reasoning: string;
	}> {
		const exemptionRemaining = Math.max(0, EQUITY_LTCG_EXEMPTION - ltcgGainsSoFarThisFY);
		if (exemptionRemaining <= 0) return []; // Exemption fully used

		const candidates = portfolioHoldings
			.filter(h =>
				EQUITY_TYPES.includes(h.assetType) &&  // equity LTCG only (s.112A)
				h.holdingPeriodDays > 365 &&             // strictly > 12 months statutory LTCG threshold
				h.unrealizedGain > 0,                    // must have positive gain to harvest
			)
			.sort((a, b) => b.unrealizedGain - a.unrealizedGain); // largest gain first

		const harvests: Array<{
			asset: string;
			harvestableGain: number;
			taxSaved: number;
			action: "sell_and_rebuy";
			reasoning: string;
		}> = [];

		let remainingExemption = exemptionRemaining;

		for (const h of candidates) {
			if (remainingExemption <= 0) break;
			const harvestableGain = Math.min(h.unrealizedGain, remainingExemption);
			const taxSaved = harvestableGain * EQUITY_LTCG_RATE * 1.04; // 12.5% + 4% statutory cess saved

			harvests.push({
				asset:           h.asset,
				harvestableGain: Math.round(harvestableGain),
				taxSaved:        Math.round(taxSaved),
				action:          "sell_and_rebuy",
				reasoning: `Harvest ₹${Math.round(harvestableGain).toLocaleString("en-IN")} LTCG gain tax-free within ₹1.25L Sec 112A exemption. ` +
						   `Sell and rebuy on T+1 settlement day (avoid same-day rebuy to prevent speculative intraday reclassification) to reset cost basis. ` +
						   `Saves ₹${Math.round(taxSaved).toLocaleString("en-IN")} (incl. 4% cess) in future tax. Requires advisor confirmation — not auto-executed.`,
			});

			remainingExemption -= harvestableGain;
		}

		return harvests;
	}

	private generateTradeRationale(
		assetType: string,
		action: TradeAction,
		diff: number,
		reasons: RebalanceReason[],
	): string {
		const assetInfo = ASSET_CLASSES.find((a) => a.type === assetType);
		const assetName = assetInfo?.name ?? assetType;
		const absChange = Math.abs(diff).toFixed(1);

		const reasonDescriptions: { [key in RebalanceReason]: string } = {
			DRIFT_THRESHOLD_EXCEEDED:
				"allocation has drifted beyond acceptable threshold",
			RISK_PROFILE_CHANGED: "your risk profile has changed",
			GOAL_TIMELINE_CHANGED: "your investment timeline has changed",
			MARKET_CONDITIONS_SHIFT: "market conditions warrant adjustment",
			TAX_LOSS_HARVESTING: "opportunity for tax-loss harvesting",
			CASH_INFLOW: "new cash available for investment",
			CASH_OUTFLOW: "cash withdrawal required",
			REBALANCE_SCHEDULE: "scheduled periodic rebalancing",
			CONSTRAINT_VIOLATION: "portfolio constraints are violated",
			CONCENTRATION_RISK: "position exceeds concentration limits",
		};

		const primaryReason = reasons[0];
		const reasonText = reasonDescriptions[primaryReason];

		if (action === "buy") {
			return `Increase ${assetName} by ${absChange}% because ${reasonText}.`;
		}
		if (action === "sell") {
			return `Reduce ${assetName} by ${absChange}% because ${reasonText}.`;
		}
		return `Maintain ${assetName} position.`;
	}

	private calculateSummary(
		trades: RebalanceTrade[],
		totalValue: number,
		ltcgUsedThisFy = 0,
		meta?: {
			turnoverCapApplied?: boolean;
			cashFlowFirstApplied?: boolean;
			deferredTaxCliffAssets?: string[];
		},
	): RebalanceSummary {
		let totalBuyValue = 0;
		let totalSellValue = 0;
		let grossEstimatedTax = 0;
		let estimatedExitLoad = 0;
		let totalEquityLtcgGains = 0;

		for (const trade of trades) {
			if (trade.action === "buy") {
				totalBuyValue += trade.tradeValue;
			} else if (trade.action === "sell") {
				totalSellValue += trade.tradeValue;
				grossEstimatedTax += trade.taxImpact.estimatedTax;
				estimatedExitLoad += trade.taxImpact.exitLoadInr ?? 0;
				if (EQUITY_TYPES.includes(trade.assetType) && trade.taxImpact.longTermGains > 0) {
					totalEquityLtcgGains += trade.taxImpact.longTermGains;
				}
			}
		}

		// Apply portfolio-level ₹1.25L annual s.112A equity LTCG exemption (plus 4% cess savings)
		const remainingExemption = Math.max(0, EQUITY_LTCG_EXEMPTION - Math.max(0, ltcgUsedThisFy));
		const ltcgExemptionApplied = Math.min(totalEquityLtcgGains, remainingExemption);
		const ltcgTaxCredit = Math.round(ltcgExemptionApplied * EQUITY_LTCG_RATE * 1.04);
		const estimatedTotalTax = Math.max(0, Math.round(grossEstimatedTax - ltcgTaxCredit));

		const numberOfTrades = trades.filter((t) => t.action !== "hold").length;
		const portfolioTurnover =
			totalValue > 0 ? ((totalBuyValue + totalSellValue) / 2 / totalValue) * 100 : 0;

		return {
			totalBuyValue: Math.round(totalBuyValue),
			totalSellValue: Math.round(totalSellValue),
			netCashFlow: Math.round(totalSellValue - totalBuyValue),
			numberOfTrades,
			estimatedTotalTax,
			grossEstimatedTax: Math.round(grossEstimatedTax),
			ltcgExemptionApplied: Math.round(ltcgExemptionApplied),
			estimatedExitLoad: Math.round(estimatedExitLoad),
			portfolioTurnover: Math.round(portfolioTurnover * 100) / 100,
			turnoverCapApplied: meta?.turnoverCapApplied ?? false,
			cashFlowFirstApplied: meta?.cashFlowFirstApplied ?? false,
			deferredTaxCliffAssets: meta?.deferredTaxCliffAssets ?? [],
		};
	}

	private generateRecommendations(
		drift: DriftAnalysis,
		constraints: ConstraintAnalysis,
		trades: RebalanceTrade[],
		input: RebalanceInput,
		deferredTaxCliffAssets: string[] = [],
		cashFlowFirstApplied = false,
	): string[] {
		const recommendations: string[] = [];

		if (cashFlowFirstApplied) {
			recommendations.push(
				`Zero-Tax Cash-Flow Rebalancing applied: fresh inflow deployed into underweight allocations without triggering taxable redemptions.`,
			);
		}
		if (deferredTaxCliffAssets.length > 0) {
			recommendations.push(
				`Tax & Exit-Load Cliff Deferral: deferred non-urgent sells in ${deferredTaxCliffAssets.join(", ")} (held 10.5–12m) to qualify for 12.5% LTCG + ₹1.25L s.112A exemption and avoid 1% exit load.`,
			);
		}

		if (!constraints.equityRange.inRange) {
			if (constraints.equityRange.current < constraints.equityRange.min) {
				recommendations.push(
					`Equity allocation (${constraints.equityRange.current}%) is below minimum (${constraints.equityRange.min}%). Consider increasing equity exposure to match your risk profile.`,
				);
			} else {
				recommendations.push(
					`Equity allocation (${constraints.equityRange.current}%) exceeds maximum (${constraints.equityRange.max}%). Consider reducing equity exposure to manage risk.`,
				);
			}
		}

		if (!constraints.debtRange.inRange) {
			if (constraints.debtRange.current < constraints.debtRange.min) {
				recommendations.push(
					`Debt allocation (${constraints.debtRange.current}%) is below minimum (${constraints.debtRange.min}%). Consider adding fixed income for stability.`,
				);
			} else {
				recommendations.push(
					`Debt allocation (${constraints.debtRange.current}%) exceeds maximum (${constraints.debtRange.max}%). Consider reducing fixed income to improve returns.`,
				);
			}
		}

		if (constraints.singleAssetLimit.violations.length > 0) {
			const violators = constraints.singleAssetLimit.violations.join(", ");
			recommendations.push(
				`Concentration risk detected in: ${violators}. Diversify to reduce single-asset exposure.`,
			);
		}

		if (drift.maxDrift > 10) {
			recommendations.push(
				`Significant portfolio drift detected (max ${drift.maxDrift}%). Immediate rebalancing recommended.`,
			);
		}

		const highTaxTrades = trades.filter(
			(t) => t.taxImpact.taxEfficiency === "low",
		);
		if (highTaxTrades.length > 0) {
			recommendations.push(
				`Some trades have high tax impact. Consider timing trades to minimize tax liability or using tax-advantaged accounts.`,
			);
		}

		if (input.cashInflow && input.cashInflow > 0) {
			recommendations.push(
				`Deploy new cash across underweight positions to minimize selling and associated taxes.`,
			);
		}

		if (recommendations.length === 0) {
			recommendations.push(
				`Portfolio is well-balanced. Continue periodic monitoring.`,
			);
		}

		return recommendations;
	}

	private getGroupSum(
		allocations: { [type: string]: number },
		types: string[],
	): number {
		return types.reduce((sum, type) => sum + (allocations[type] ?? 0), 0);
	}

	async simulateRebalance(
		input: RebalanceInput,
		executeTrades: boolean = false,
	): Promise<{
		beforeMetrics: PortfolioMetrics;
		afterMetrics: PortfolioMetrics;
		improvement: PortfolioMetrics;
	}> {
		const analysis = await this.analyzeAndRebalance(input);

		const beforeMetrics = this.calculatePortfolioMetrics(
			input.currentAllocations,
		);

		const afterAllocations: { [type: string]: number } = {
			...input.currentAllocations,
		};
		for (const trade of analysis.trades) {
			afterAllocations[trade.assetType] = trade.targetAllocation;
		}

		const afterMetrics = this.calculatePortfolioMetrics(afterAllocations);

		return {
			beforeMetrics,
			afterMetrics,
			improvement: {
				expectedReturn:
					afterMetrics.expectedReturn - beforeMetrics.expectedReturn,
				volatility: afterMetrics.volatility - beforeMetrics.volatility,
				sharpeRatio: afterMetrics.sharpeRatio - beforeMetrics.sharpeRatio,
			},
		};
	}

	private calculatePortfolioMetrics(allocations: {
		[type: string]: number;
	}): PortfolioMetrics {
		let expectedReturn = 0;
		let volatility = 0;

		const weightedAssets: Array<{ w: number; vol: number }> = [];
		for (const [type, weight] of Object.entries(allocations)) {
			const asset = ASSET_CLASSES.find((a) => a.type === type);
			if (asset && weight > 0) {
				const w = weight / 100;
				expectedReturn += w * asset.expectedReturn;
				weightedAssets.push({ w, vol: asset.volatility });
			}
		}

		// Variance-covariance portfolio volatility with cross-asset correlation (rho = 0.35)
		let portfolioVariance = 0;
		const defaultCrossCorr = 0.35;
		for (let i = 0; i < weightedAssets.length; i++) {
			for (let j = 0; j < weightedAssets.length; j++) {
				const corr = i === j ? 1 : defaultCrossCorr;
				portfolioVariance += weightedAssets[i].w * weightedAssets[j].w * weightedAssets[i].vol * weightedAssets[j].vol * corr;
			}
		}
		volatility = Math.sqrt(Math.max(0, portfolioVariance));

		const riskFreeRate = 6.0; // Aligned with RBI Policy Repo Rate SSOT (6.00%)
		const sharpeRatio =
			volatility > 0 ? (expectedReturn - riskFreeRate) / volatility : 0;

		return {
			expectedReturn: Math.round(expectedReturn * 100) / 100,
			volatility: Math.round(volatility * 100) / 100,
			sharpeRatio: Math.round(sharpeRatio * 100) / 100,
		};
	}
}

interface PortfolioMetrics {
	expectedReturn: number;
	volatility: number;
	sharpeRatio: number;
}

// ============================================================================
// AI-ENHANCED REBALANCING INTERFACE
// ============================================================================

export interface AIEnhancedRebalanceResult extends RebalanceAnalysis {
	aiEnhanced: boolean;
	aiRecommendations: {
		assetType: string;
		action: "buy" | "sell" | "hold";
		rationale: string;
		confidence: number;
		suggestedProducts?: {
			productId: string;
			productName: string;
			score: number;
			suitabilityScore: number;
		}[];
	}[];
	marketInsights: string[];
}

/**
 * AI-Enhanced Rebalancing Service
 * Wraps the rule-based rebalancing engine with AI-powered insights
 */
class AIEnhancedRebalancingService {
	/**
	 * Get AI-enhanced rebalancing recommendations
	 * Combines rule-based analysis with AI product recommendations
	 */
	async analyzeWithAI(
		input: RebalanceInput,
		clientProfile?: ClientProfile,
		availableProducts?: ProductData[],
	): Promise<AIEnhancedRebalanceResult> {
		// Start with rule-based analysis
		const baseAnalysis = await rebalancingEngine.analyzeAndRebalance(input);

		const aiRecommendations: AIEnhancedRebalanceResult["aiRecommendations"] =
			[];
		const marketInsights: string[] = [];

		// Get AI insights for each trade
		for (const trade of baseAnalysis.trades) {
			const aiRec: AIEnhancedRebalanceResult["aiRecommendations"][0] = {
				assetType: trade.assetType,
				action: trade.action,
				rationale: trade.rationale,
				confidence: 75,
				suggestedProducts: [],
			};

			// If products are available, find best matches for buy trades
			if (trade.action === "buy" && availableProducts && clientProfile) {
				const categoryMap: Record<string, ProductCategory> = {
					EQUITY_LARGECAP: "stocks",
					EQUITY_MIDCAP: "stocks",
					EQUITY_SMALLCAP: "stocks",
					EQUITY_FLEXI: "mutual_funds",
					DEBT_GOVT: "bonds",
					DEBT_CORP: "bonds",
					DEBT_SHORT: "bonds",
					DEBT_LIQUID: "mutual_funds",
					ALTERNATIVES_GOLD: "commodities",
					ALTERNATIVES_REITS: "reits",
					ALTERNATIVES_AIF: "aif",
					ALTERNATIVES_PMS: "pms",
				};

				const targetCategory = categoryMap[trade.assetType];
				if (targetCategory) {
					const categoryProducts = availableProducts.filter(
						(p) => p.category === targetCategory,
					);

					if (categoryProducts.length > 0) {
						try {
							const ranked = await unifiedAIRecommendationEngine.rankProducts(
								categoryProducts.slice(0, 10),
								clientProfile,
								{ prioritizeReturns: true, limit: 3 },
							);

							aiRec.suggestedProducts = ranked.map((r) => ({
								productId: r.product.id,
								productName: r.product.name,
								score: r.analysis.overallScore,
								suitabilityScore: r.analysis.suitabilityScore,
							}));

							// Update confidence based on AI analysis
							if (ranked.length > 0) {
								aiRec.confidence = Math.round(
									ranked.reduce(
										(sum, r) => sum + r.analysis.confidenceScore,
										0,
									) / ranked.length,
								);
								aiRec.rationale =
									ranked[0]?.analysis.selectionRationale || trade.rationale;
							}
						} catch (error) {
							logger.error(`[AI Rebalancing] Failed to get AI recommendations for ${trade.assetType}:`, { message: String(error) });
						}
					}
				}
			}

			// FASP-AI mandatory outbound guardrail scrub & low-confidence downgrade
			const userId = clientProfile?.id || (input as any).userId || "anonymous-rebalance";
			const scrubbed = faspAiGuardrailService.auditOutbound(aiRec.rationale, {
				userId,
				riskProfile:
					clientProfile?.riskProfile === "conservative"
						? "low"
						: clientProfile?.riskProfile === "aggressive" || clientProfile?.riskProfile === "very_aggressive"
							? "high"
							: "medium",
				factorsConsidered: ["Drift Analysis", "Product Suitability", "Tax Efficiency"],
				confidenceScore: aiRec.confidence,
				modelVersion: REBALANCING_ENGINE_VERSION,
			});
			aiRec.rationale = scrubbed.scrubbedText;
			if (aiRec.confidence < 60 && aiRec.action !== "hold") {
				aiRec.action = "hold";
				aiRec.rationale = `Low confidence (${aiRec.confidence}%): downgraded to HOLD pending human RIA review. ${aiRec.rationale}`;
			}

			aiRecommendations.push(aiRec);
		}

		// Generate market insights
		if (baseAnalysis.driftAnalysis.maxDrift > 10) {
			marketInsights.push(
				"Significant portfolio drift detected. Market conditions may have shifted substantially.",
			);
		}
		if (baseAnalysis.driftAnalysis.equityDrift > 5) {
			marketInsights.push(
				"Equity allocation has drifted. Consider market timing and valuations before rebalancing.",
			);
		}
		if (baseAnalysis.trades.some((t) => t.taxImpact.taxEfficiency === "low")) {
			marketInsights.push(
				"Some rebalancing trades have high tax implications. Consider tax-loss harvesting opportunities.",
			);
		}

		const aiStatus = unifiedAIRecommendationEngine.getStatus();
		logger.info("[AI Rebalancing] AI-enhanced advisory generated", {
			event: "AI_ADVICE_GENERATED",
			user_id: clientProfile?.id || (input as any).userId || "anonymous-rebalance",
			input_context: { totalValue: input.totalPortfolioValue, tradesCount: baseAnalysis.trades.length },
			output_summary: { recommendationsCount: aiRecommendations.length, needsRebalance: baseAnalysis.needsRebalance },
			model_version: REBALANCING_ENGINE_VERSION,
			timestamp: new Date().toISOString(),
		});

		return {
			...baseAnalysis,
			aiEnhanced: aiStatus.gemini || aiStatus.openai,
			aiRecommendations,
			marketInsights,
		};
	}

	/**
	 * Get product recommendations for a specific asset class
	 */
	async getProductsForAssetClass(
		assetType: string,
		tradeValue: number,
		clientProfile: ClientProfile,
		availableProducts: ProductData[],
	) {
		const categoryMap: Record<string, ProductCategory> = {
			EQUITY_LARGECAP: "stocks",
			EQUITY_MIDCAP: "stocks",
			EQUITY_SMALLCAP: "stocks",
			EQUITY_FLEXI: "mutual_funds",
			DEBT_GOVT: "bonds",
			DEBT_CORP: "bonds",
			DEBT_SHORT: "bonds",
			ALTERNATIVES_AIF: "aif",
			ALTERNATIVES_PMS: "pms",
			ALTERNATIVES_REITS: "reits",
			ALTERNATIVES_GOLD: "commodities",
		};

		const targetCategory = categoryMap[assetType];
		if (!targetCategory) {
			return {
				products: [],
				message: `No product mapping for asset type: ${assetType}`,
			};
		}

		const categoryProducts = availableProducts.filter(
			(p) => p.category === targetCategory,
		);

		if (categoryProducts.length === 0) {
			return {
				products: [],
				message: `No products available for category: ${targetCategory}`,
			};
		}

		const recommendations =
			await unifiedAIRecommendationEngine.generateRecommendation(
				clientProfile,
				categoryProducts,
				{ maxRecommendations: 5, categories: [targetCategory] },
			);

		return {
			products: recommendations.recommendations,
			summary: recommendations.summary,
			trackingId: recommendations.trackingId,
		};
	}
}

/**
 * Purpose: Builds enriched cross-engine SELL/rebalance reasons for a symbol by combining
 *   fundamental/technical snapshots with UICS adverse quarantines and high-conviction Algo SELL signals.
 * Inputs: symbol (equity ticker).
 * Outputs: Array of human-readable reason strings.
 * Edge cases: Surfaces UICS/Algo alerts even if the fundamental snapshot is missing; non-fatal on DB errors.
 */
export async function getEnrichedRebalanceReasons(
	symbol: string,
): Promise<string[]> {
	const reasons: string[] = [];
	const upperSymbol = symbol.trim().toUpperCase();

	try {
		const cutoff48h = new Date(Date.now() - 48 * 3600 * 1000);
		const [snapshotResult, consensusResult, algoSellResult] = await Promise.allSettled([
			getEnrichedStockSnapshot(upperSymbol),
			unifiedInstrumentConsensusService.getConsensus(upperSymbol),
			readDb
				.select({
					strategy: algoSignals.strategy,
					confidenceScore: algoSignals.confidenceScore,
				})
				.from(algoSignals)
				.where(
					and(
						eq(algoSignals.symbol, upperSymbol),
						eq(algoSignals.status, "pending"),
						eq(algoSignals.signal, "sell"),
						gte(algoSignals.confidenceScore, 70),
						gte(algoSignals.createdAt, cutoff48h),
					),
				)
				.orderBy(desc(algoSignals.confidenceScore))
				.limit(1),
		]);

		// Cross-engine UICS quarantine / adverse consensus signal
		if (consensusResult.status === "fulfilled" && consensusResult.value) {
			const consensus = consensusResult.value;
			if (
				consensus.consensusStatus === "quarantined" ||
				consensus.primaryRating === "SELL" ||
				consensus.primaryRating === "STRONG SELL"
			) {
				reasons.push(
					`Cross-Engine UICS Alert - ${consensus.primaryRating}${consensus.quarantineReason ? ` (${consensus.quarantineReason})` : ""}`,
				);
			}
		}

		// Cross-engine high-conviction Algo SELL signal
		if (algoSellResult.status === "fulfilled" && algoSellResult.value.length > 0) {
			const algoSell = algoSellResult.value[0];
			reasons.push(
				`Algo Signal Engine SELL - ${algoSell.strategy} strategy (${algoSell.confidenceScore}% confidence)`,
			);
		}

		const snapshot = snapshotResult.status === "fulfilled" ? snapshotResult.value : null;
		if (snapshot) {
			if (
				snapshot.dcf?.upsidePercent != null &&
				snapshot.dcf.upsidePercent < -20
			) {
				reasons.push(
					`Overvalued - DCF shows ${Math.abs(snapshot.dcf.upsidePercent).toFixed(1)}% downside`,
				);
			}

			if (snapshot.fundamentals?.roic != null && snapshot.fundamentals.roic < 5) {
				reasons.push(
					`Low capital efficiency - ROIC at ${snapshot.fundamentals.roic.toFixed(1)}%`,
				);
			}

			if (snapshot.technicals?.rsi != null && snapshot.technicals.rsi > 70) {
				reasons.push(
					`Technically overbought - RSI at ${snapshot.technicals.rsi.toFixed(1)}`,
				);
			}

			if (snapshot.analystGrades?.latestGrades?.length) {
				const downgrade = snapshot.analystGrades.latestGrades.find(
					(g) =>
						g.action?.toLowerCase() === "downgrade" ||
						g.action?.toLowerCase() === "down",
				);
				if (downgrade) {
					reasons.push(
						`Recent analyst downgrade from ${downgrade.previousGrade || "N/A"} to ${downgrade.newGrade || "N/A"}`,
					);
				}
			}

			if (snapshot.growth?.epsGrowth != null && snapshot.growth.epsGrowth < 0) {
				reasons.push(
					`Declining earnings - EPS growth at ${(snapshot.growth.epsGrowth * 100).toFixed(1)}%`,
				);
			}

			// ── Fix 3: screener_derived_metrics risk signals ──────────────────────────
			// All sourced from OHLCV-computed screener_derived_metrics, not synthetic estimates.
			const perf = snapshot.performance;

			if (perf?.beta != null && perf.beta > 1.8) {
				reasons.push(
					`High market sensitivity - Beta ${perf.beta.toFixed(2)} (>1.8 amplifies drawdowns in corrections)`,
				);
			}

			if (perf?.return1Y != null && perf.return1Y < 0) {
				reasons.push(
					`Sustained underperformance - 1Y return ${perf.return1Y.toFixed(1)}% (negative OHLCV-verified)`,
				);
			}

			if (perf?.maxDrawdown1Y != null && perf.maxDrawdown1Y < -35) {
				reasons.push(
					`Severe capital risk - Max 1Y drawdown ${perf.maxDrawdown1Y.toFixed(1)}% (systemic loss pattern)`,
				);
			}

			if (perf?.returnVsNifty1Y != null && perf.returnVsNifty1Y < -15) {
				reasons.push(
					`Alpha deficit - ${perf.returnVsNifty1Y.toFixed(1)}% vs Nifty over 1Y (persistent underperformance vs benchmark)`,
				);
			}
		}
	} catch (error: any) {
		logger.error(
			`[RebalancingEngine] Error fetching enriched rebalance reasons for ${upperSymbol}:`,
			error.message,
		);
	}

	return reasons;
}

export const aiEnhancedRebalancingService = new AIEnhancedRebalancingService();
export const rebalancingEngine = new RebalancingEngine();
