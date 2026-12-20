/**
 * @module performance-attribution-engine
 * @description GIPS-Compliant Performance Measurement & Brinson-Fachler Attribution Engine.
 *
 * Purpose:
 *   Provides institutional-grade portfolio performance analytics for SEBI-regulated
 *   RIA / PMS / AIF reporting:
 *   1. True Time-Weighted Rate of Return (TWRR) via geometric sub-period linking
 *   2. Modified Dietz Return for intra-period external cash flows
 *   3. Brinson-Fachler Active Return Attribution (Allocation, Selection, Interaction)
 *
 * GCR v1.0 Compliance:
 *   - 100% deterministic (zero randomness)
 *   - Every output exposes `engine_version`, `calculation_timestamp`, `explainability`,
 *     and reports latency & quality to `engine-telemetry-bus`.
 *
 * @version 1.0.0
 */

import { withEngineEnvelopeSync, type EngineEnvelopeResult } from "../engine-envelope";

export const PERFORMANCE_ATTRIBUTION_VERSION = "1.0.0";

export interface ValuationSubPeriod {
  /** Period identifier (e.g. "2026-Q1" or ISO date) */
  periodId: string;
  /** Portfolio market value at start of sub-period (after any start-of-day cash flow) */
  startValue: number;
  /** Portfolio market value at end of sub-period (before any end-of-day withdrawal) */
  endValue: number;
  /** Net external cash flow occurring at start of period (positive = inflow, negative = outflow) */
  netCashFlow?: number;
}

export interface TwrrResult {
  cumulativeTwrrPct: number;
  annualizedTwrrPct: number | null;
  subPeriodReturnsPct: Array<{ periodId: string; returnPct: number }>;
  periodsCount: number;
}

export interface ModifiedDietzCashFlow {
  /** Amount (positive = inflow, negative = outflow) */
  amount: number;
  /** Day index within the period (0 = start of period, totalDays = end of period) */
  dayOfPeriod: number;
}

export interface ModifiedDietzResult {
  returnPct: number;
  netCashFlow: number;
  weightedAverageCapital: number;
  gainAmount: number;
}

export interface AttributionSectorInput {
  sector: string;
  /** Portfolio weight as decimal (e.g. 0.25 for 25%); all sectors should sum to 1.0 */
  portfolioWeight: number;
  /** Benchmark weight as decimal (e.g. 0.20 for 20%); all sectors should sum to 1.0 */
  benchmarkWeight: number;
  /** Portfolio sector return as decimal (e.g. 0.14 for +14%) */
  portfolioReturn: number;
  /** Benchmark sector return as decimal (e.g. 0.10 for +10%) */
  benchmarkReturn: number;
}

export interface SectorAttributionDetail {
  sector: string;
  portfolioWeightPct: number;
  benchmarkWeightPct: number;
  activeWeightPct: number;
  portfolioReturnPct: number;
  benchmarkReturnPct: number;
  allocationEffectPct: number;
  selectionEffectPct: number;
  interactionEffectPct: number;
  totalActiveEffectPct: number;
}

export interface BrinsonFachlerResult {
  portfolioReturnPct: number;
  benchmarkReturnPct: number;
  totalActiveReturnPct: number;
  totalAllocationEffectPct: number;
  totalSelectionEffectPct: number;
  totalInteractionEffectPct: number;
  /** Residual difference between active return and sum of effects (should be ~0.00%) */
  reconciliationErrorPct: number;
  sectors: SectorAttributionDetail[];
}

/**
 * Computes GIPS-compliant Time-Weighted Rate of Return (TWRR) by geometrically linking sub-period returns.
 *
 * Formula: TWRR = prod_{t=1..N} (1 + r_t) - 1, where r_t = (V_end - (V_start + CF_t)) / (V_start + CF_t).
 *
 * @param subPeriods - Ordered array of valuation sub-periods
 * @param totalDays - Optional total calendar days across all sub-periods (computes annualized TWRR if >= 365)
 * @param calculationTimestamp - Optional deterministic ISO timestamp
 * @returns GCR v1.0 enveloped TWRR result
 * @edgeCases Skips zero-capital sub-periods safely; returns 0% for empty input.
 */
export function calculateTwrr(
  subPeriods: ValuationSubPeriod[],
  totalDays?: number,
  calculationTimestamp?: string,
): EngineEnvelopeResult<TwrrResult> {
  return withEngineEnvelopeSync<TwrrResult>(
    {
      engineId: "performance-attribution-engine",
      engineName: "GIPS Performance & Attribution Engine",
      engineVersion: PERFORMANCE_ATTRIBUTION_VERSION,
      category: "Portfolio",
      inputsUsed: { periodsCount: subPeriods.length, totalDays: totalDays ?? null },
      formulaApplied: "GIPS TWRR = prod_t (1 + (V_end,t - (V_start,t + CF_t)) / (V_start,t + CF_t)) - 1",
      calculationTimestamp,
      itemsProcessed: subPeriods.length,
      getIntermediateSteps: (d) => ({
        linkedPeriods: d.periodsCount,
        cumulativeTwrrPct: d.cumulativeTwrrPct,
        annualizedTwrrPct: d.annualizedTwrrPct,
      }),
    },
    () => {
      if (subPeriods.length === 0) {
        return {
          cumulativeTwrrPct: 0,
          annualizedTwrrPct: null,
          subPeriodReturnsPct: [],
          periodsCount: 0,
        };
      }

      let compounded = 1;
      const subPeriodReturnsPct: Array<{ periodId: string; returnPct: number }> = [];

      for (const p of subPeriods) {
        const baseCapital = p.startValue + (p.netCashFlow ?? 0);
        const r = baseCapital > 0 ? (p.endValue - baseCapital) / baseCapital : 0;
        compounded *= 1 + r;
        subPeriodReturnsPct.push({
          periodId: p.periodId,
          returnPct: +(r * 100).toFixed(4),
        });
      }

      const cumulativeDecimal = compounded - 1;
      const annualizedTwrrPct =
        totalDays && totalDays >= 365
          ? +((Math.pow(1 + cumulativeDecimal, 365 / totalDays) - 1) * 100).toFixed(4)
          : null;

      return {
        cumulativeTwrrPct: +(cumulativeDecimal * 100).toFixed(4),
        annualizedTwrrPct,
        subPeriodReturnsPct,
        periodsCount: subPeriods.length,
      };
    },
  );
}

/**
 * Computes Modified Dietz Return for portfolios with intra-period external cash flows.
 *
 * Formula: R_MD = (V_end - V_start - sum(CF_i)) / (V_start + sum(w_i * CF_i)),
 * where w_i = (totalDays - day_i) / totalDays.
 *
 * @param startValue - Beginning market value
 * @param endValue - Ending market value
 * @param totalDays - Total days in the measurement period (must be > 0)
 * @param cashFlows - Intra-period external cash flows
 * @param calculationTimestamp - Optional deterministic ISO timestamp
 * @returns GCR v1.0 enveloped Modified Dietz result
 * @edgeCases Throws if `totalDays <= 0`; returns 0% if weighted average capital <= 0.
 */
export function calculateModifiedDietz(
  startValue: number,
  endValue: number,
  totalDays: number,
  cashFlows: ModifiedDietzCashFlow[],
  calculationTimestamp?: string,
): EngineEnvelopeResult<ModifiedDietzResult> {
  if (!Number.isFinite(totalDays) || totalDays <= 0) {
    throw new Error("totalDays must be a positive finite number for Modified Dietz calculation");
  }

  return withEngineEnvelopeSync<ModifiedDietzResult>(
    {
      engineId: "performance-attribution-engine",
      engineName: "GIPS Performance & Attribution Engine",
      engineVersion: PERFORMANCE_ATTRIBUTION_VERSION,
      category: "Portfolio",
      inputsUsed: { startValue, endValue, totalDays, cashFlowsCount: cashFlows.length },
      formulaApplied: "R_MD = (V_end - V_start - sum(CF_i)) / (V_start + sum(((D - d_i)/D) * CF_i))",
      calculationTimestamp,
      itemsProcessed: Math.max(1, cashFlows.length),
      getIntermediateSteps: (d) => ({
        gainAmount: d.gainAmount,
        weightedAverageCapital: d.weightedAverageCapital,
      }),
    },
    () => {
      let netCashFlow = 0;
      let weightedCashFlow = 0;

      for (const cf of cashFlows) {
        const clampedDay = Math.max(0, Math.min(totalDays, cf.dayOfPeriod));
        const timeWeight = (totalDays - clampedDay) / totalDays;
        netCashFlow += cf.amount;
        weightedCashFlow += timeWeight * cf.amount;
      }

      const gainAmount = endValue - startValue - netCashFlow;
      const weightedAverageCapital = startValue + weightedCashFlow;
      const returnPct =
        weightedAverageCapital > 0 ? +((gainAmount / weightedAverageCapital) * 100).toFixed(4) : 0;

      return {
        returnPct,
        netCashFlow: +netCashFlow.toFixed(2),
        weightedAverageCapital: +weightedAverageCapital.toFixed(2),
        gainAmount: +gainAmount.toFixed(2),
      };
    },
  );
}

/**
 * Computes Brinson-Fachler Performance Attribution decomposing active return (R_p - R_b)
 * into Allocation, Selection, and Interaction effects across sectors/asset classes.
 *
 * Formulas (Brinson & Fachler 1985):
 *   - Allocation_i  = (w_p,i - w_b,i) * (R_b,i - R_b)
 *   - Selection_i   = w_b,i * (R_p,i - R_b,i)
 *   - Interaction_i = (w_p,i - w_b,i) * (R_p,i - R_b,i)
 *   - Identity: sum_i (Allocation_i + Selection_i + Interaction_i) == R_p - R_b
 *
 * @param sectors - Sector weights and returns for both portfolio and benchmark
 * @param calculationTimestamp - Optional deterministic ISO timestamp
 * @returns GCR v1.0 enveloped Brinson-Fachler attribution breakdown
 * @edgeCases Normalizes weights if they sum to ~100 instead of ~1.0; empty input returns 0% attribution.
 */
export function calculateBrinsonFachlerAttribution(
  sectors: AttributionSectorInput[],
  calculationTimestamp?: string,
): EngineEnvelopeResult<BrinsonFachlerResult> {
  return withEngineEnvelopeSync<BrinsonFachlerResult>(
    {
      engineId: "performance-attribution-engine",
      engineName: "GIPS Performance & Attribution Engine",
      engineVersion: PERFORMANCE_ATTRIBUTION_VERSION,
      category: "Portfolio",
      inputsUsed: { sectorsCount: sectors.length },
      formulaApplied:
        "Brinson-Fachler: Alloc_i=(w_p,i-w_b,i)*(R_b,i-R_b); Select_i=w_b,i*(R_p,i-R_b,i); Interact_i=(w_p,i-w_b,i)*(R_p,i-R_b,i)",
      calculationTimestamp,
      itemsProcessed: sectors.length,
      getIntermediateSteps: (d) => ({
        portfolioReturnPct: d.portfolioReturnPct,
        benchmarkReturnPct: d.benchmarkReturnPct,
        totalActiveReturnPct: d.totalActiveReturnPct,
        reconciliationErrorPct: d.reconciliationErrorPct,
      }),
    },
    () => {
      if (sectors.length === 0) {
        return {
          portfolioReturnPct: 0,
          benchmarkReturnPct: 0,
          totalActiveReturnPct: 0,
          totalAllocationEffectPct: 0,
          totalSelectionEffectPct: 0,
          totalInteractionEffectPct: 0,
          reconciliationErrorPct: 0,
          sectors: [],
        };
      }

      const sumWp = sectors.reduce((s, x) => s + x.portfolioWeight, 0);
      const sumWb = sectors.reduce((s, x) => s + x.benchmarkWeight, 0);
      const wpScale = sumWp > 0 && Math.abs(sumWp - 1) > 1e-6 ? 1 / sumWp : 1;
      const wbScale = sumWb > 0 && Math.abs(sumWb - 1) > 1e-6 ? 1 / sumWb : 1;

      const normalized = sectors.map((x) => ({
        sector: x.sector,
        wp: x.portfolioWeight * wpScale,
        wb: x.benchmarkWeight * wbScale,
        rp: x.portfolioReturn,
        rb: x.benchmarkReturn,
      }));

      const totalRp = normalized.reduce((s, x) => s + x.wp * x.rp, 0);
      const totalRb = normalized.reduce((s, x) => s + x.wb * x.rb, 0);

      let totalAlloc = 0;
      let totalSelect = 0;
      let totalInteract = 0;

      const details: SectorAttributionDetail[] = normalized.map((x) => {
        const alloc = (x.wp - x.wb) * (x.rb - totalRb);
        const select = x.wb * (x.rp - x.rb);
        const interact = (x.wp - x.wb) * (x.rp - x.rb);
        totalAlloc += alloc;
        totalSelect += select;
        totalInteract += interact;

        return {
          sector: x.sector,
          portfolioWeightPct: +(x.wp * 100).toFixed(2),
          benchmarkWeightPct: +(x.wb * 100).toFixed(2),
          activeWeightPct: +((x.wp - x.wb) * 100).toFixed(2),
          portfolioReturnPct: +(x.rp * 100).toFixed(4),
          benchmarkReturnPct: +(x.rb * 100).toFixed(4),
          allocationEffectPct: +(alloc * 100).toFixed(4),
          selectionEffectPct: +(select * 100).toFixed(4),
          interactionEffectPct: +(interact * 100).toFixed(4),
          totalActiveEffectPct: +((alloc + select + interact) * 100).toFixed(4),
        };
      });

      const activeReturn = totalRp - totalRb;
      const reconciledSum = totalAlloc + totalSelect + totalInteract;

      return {
        portfolioReturnPct: +(totalRp * 100).toFixed(4),
        benchmarkReturnPct: +(totalRb * 100).toFixed(4),
        totalActiveReturnPct: +(activeReturn * 100).toFixed(4),
        totalAllocationEffectPct: +(totalAlloc * 100).toFixed(4),
        totalSelectionEffectPct: +(totalSelect * 100).toFixed(4),
        totalInteractionEffectPct: +(totalInteract * 100).toFixed(4),
        reconciliationErrorPct: +((activeReturn - reconciledSum) * 100).toFixed(6),
        sectors: details,
      };
    },
  );
}
