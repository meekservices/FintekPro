import { describe, it, expect } from "vitest";
import { MonteCarloGoalSimulator } from "../services/monte-carlo-goal-simulator";
import { monteCarloEngine } from "../core/monte-carlo";
import { assetAllocationOptimizer } from "../services/asset-allocation-optimizer";

describe("Phase 2 Financial Determinism & Explainability", () => {
  it("MonteCarloGoalSimulator produces identical outputs for identical inputs (and honors seed)", () => {
    const sim = MonteCarloGoalSimulator.getInstance();
    const input = {
      targetAmount: 10_000_000,
      currentSavings: 500_000,
      monthlySip: 25_000,
      monthsRemaining: 120,
      expectedReturnRate: 12,
      volatilityRate: 15,
      inflationRate: 6,
      iterations: 1000,
    };

    const run1 = sim.simulateGoal(input);
    const run2 = sim.simulateGoal(input);
    expect(run1.successProbability).toBe(run2.successProbability);
    expect(run1.terminalCorpus).toEqual(run2.terminalCorpus);
    expect(run1.maxSimulatedDrawdownPct).toBe(run2.maxSimulatedDrawdownPct);

    const seededA = sim.simulateGoal({ ...input, seed: 42 });
    const seededB = sim.simulateGoal({ ...input, seed: 42 });
    const seededC = sim.simulateGoal({ ...input, seed: 99 });
    expect(seededA.terminalCorpus).toEqual(seededB.terminalCorpus);
    expect(seededA.terminalCorpus).not.toEqual(seededC.terminalCorpus);
  });

  it("core MonteCarloSimulator produces identical outputs for identical config", () => {
    const cfg = {
      portfolioVolatility: 0.18,
      expectedAnnualReturn: 0.12,
      timeHorizonYears: 3,
    };
    const r1 = monteCarloEngine.simulatePortfolio(cfg);
    const r2 = monteCarloEngine.simulatePortfolio(cfg);
    expect(r1).toEqual(r2);
  });

  it("AssetAllocationOptimizer produces identical allocations for identical inputs", async () => {
    const input = {
      riskScore: 60,
      segment: "retail" as const,
      investableAmount: 1_000_000,
      investmentHorizon: 7,
      goalType: "balanced" as const,
      liquidityNeeds: "medium" as const,
    };
    const r1 = await assetAllocationOptimizer.optimize(input);
    const r2 = await assetAllocationOptimizer.optimize(input);
    expect(r1.allocations).toEqual(r2.allocations);
    expect(r1.efficientFrontier).toEqual(r2.efficientFrontier);
    expect(r1.expectedReturn).toBe(r2.expectedReturn);
  });
});
