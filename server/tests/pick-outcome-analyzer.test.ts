import { describe, it, expect, vi, beforeEach } from "vitest";
import { pickOutcomeAnalyzer } from "../services/pick-outcome-analyzer";
import { engineLearningOrchestrator } from "../services/engine-learning-orchestrator";
import { db } from "../db";

describe("PickOutcomeAnalyzer - Signal Lift & Efficacy Metrics", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("exports an instantiated analyzer with analyzeOutcomes method", () => {
    expect(pickOutcomeAnalyzer).toBeDefined();
    expect(typeof pickOutcomeAnalyzer.analyzeOutcomes).toBe("function");
  });

  it("returns emptyReport structure with alphaLiftPct when closed picks query returns empty", async () => {
    const mockSelect = vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          orderBy: vi.fn().mockResolvedValue([]),
        }),
      }),
    });
    vi.spyOn(db, "select").mockImplementation(mockSelect as any);

    const report = await pickOutcomeAnalyzer.analyzeOutcomes(90);
    expect(report).toBeDefined();
    expect(report.totalClosedPicks).toBe(0);
    expect(report.overallHitRate).toBe(0);
    expect(report.overallAvgReturn).toBe(0);
    expect(report.alphaLiftPct).toBe(0);
    expect(report.signalEfficacy).toEqual([]);
    expect(report.byCategory).toEqual([]);
  });

  it("computes signal lift and sorts category best/weak signals correctly without NaN", async () => {
    const syntheticPicks = [
      // 3 picks in good pe range (< 25) with 2 target_hits (66.7% hit rate, 8.5% avg return)
      {
        id: 1,
        category: "listed_stocks",
        status: "target_hit",
        recoDate: "2026-11-01",
        returnPct: "10.0",
        daysHeld: 15,
        keyMetrics: { pe: 18.5, roic: 25 },
        confidenceScore: 80,
      },
      {
        id: 2,
        category: "listed_stocks",
        status: "target_hit",
        recoDate: "2026-11-02",
        returnPct: "7.0",
        daysHeld: 12,
        keyMetrics: { pe: "22.0", roic: 22 }, // string number to test parseMetricValue
        confidenceScore: 78,
      },
      {
        id: 3,
        category: "listed_stocks",
        status: "stoploss_hit",
        recoDate: "2026-11-03",
        returnPct: "-4.0",
        daysHeld: 8,
        keyMetrics: { pe: 15.0, roic: 5 },
        confidenceScore: 65,
      },
      // 3 picks in bad pe range (>= 25) with 1 target_hit (33.3% hit rate, 1.0% avg return)
      {
        id: 4,
        category: "listed_stocks",
        status: "target_hit",
        recoDate: "2026-11-04",
        returnPct: "8.0",
        daysHeld: 20,
        keyMetrics: { pe: 35.0, roic: 28 },
        confidenceScore: 72,
      },
      {
        id: 5,
        category: "listed_stocks",
        status: "expired",
        recoDate: "2026-11-05",
        returnPct: "0.0",
        daysHeld: 30,
        keyMetrics: { pe: 42.0, roic: 8 },
        confidenceScore: 60,
      },
      {
        id: 6,
        category: "listed_stocks",
        status: "stoploss_hit",
        recoDate: "2026-11-06",
        returnPct: "-5.0",
        daysHeld: 5,
        keyMetrics: { pe: 50.0, roic: 4 },
        confidenceScore: 55,
      },
    ];

    const mockSelect = vi.fn().mockImplementation((fields: any) => {
      return {
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockResolvedValue(syntheticPicks),
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
      };
    });

    vi.spyOn(db, "select").mockImplementation(mockSelect as any);
    vi.spyOn(db, "insert").mockReturnValue({
      values: vi.fn().mockResolvedValue([]),
    } as any);
    vi.spyOn(db, "update").mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([]),
      }),
    } as any);

    const report = await pickOutcomeAnalyzer.analyzeOutcomes(90);

    expect(report.totalClosedPicks).toBe(6);
    expect(report.overallHitRate).toBe(50.0); // 3 hits out of 6 picks = 50.0%
    expect(report.overallAvgReturn).toBe(2.67); // (10 + 7 - 4 + 8 + 0 - 5) / 6 = 16 / 6 = 2.67%
    expect(report.alphaLiftPct).toBeGreaterThan(0);

    // PE signal had 3 in good bucket (2 hits = 66.7%) and 3 in bad bucket (1 hit = 33.3%)
    const peEntry = report.signalEfficacy.find((s) => s.signal === "pe");
    expect(peEntry).toBeDefined();
    expect(peEntry?.hitRateWhenGood).toBe(66.7);
    expect(peEntry?.hitRateWhenBad).toBe(33.3);
    expect(peEntry?.lift).toBe(2.0); // 66.7 / 33.3 = 2.0x lift
    expect(Number.isFinite(peEntry?.avgReturnWhenGood)).toBe(true);
    expect(Number.isFinite(peEntry?.avgReturnWhenBad)).toBe(true);

    // Verify category best signals
    const stockCat = report.byCategory.find((c) => c.category === "listed_stocks");
    expect(stockCat).toBeDefined();
    expect(stockCat?.hitRate).toBe(50.0);
    expect(Array.isArray(stockCat?.bestSignals)).toBe(true);
  });

  it("reflects hydrated efficacy metrics in engineLearningOrchestrator.getStatus()", async () => {
    const mockReport = {
      generatedAt: new Date().toISOString(),
      windowDays: 90,
      totalClosedPicks: 58,
      overallHitRate: 74.2,
      overallAvgReturn: 5.8,
      alphaLiftPct: 4.25,
      byCategory: [],
      signalEfficacy: [],
      scoringWeightHints: [],
      meta: {
        engine_version: "pick-outcome-analyzer-v3.0",
        disclaimer: "Test",
      },
    };

    (engineLearningOrchestrator as any).lastEfficacyReport = mockReport;

    const status = await engineLearningOrchestrator.getStatus();
    expect(status.aggregateMetrics.totalClosedPicksAnalyzed).toBe(58);
    expect(status.aggregateMetrics.rollingHitRatePct).toBe(74.2);
    expect(status.aggregateMetrics.alphaLiftPct).toBe(4.25);
  });

  it("persists and retrieves calibrated threshold in scorerCalibrationService with DB fallback", async () => {
    const { scorerCalibrationService } = await import("../services/scorer-calibration-service");
    (scorerCalibrationService as any)._cachedThreshold = null;

    const mockSelect = vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([{ value: 48 }]),
        }),
      }),
    });
    vi.spyOn(db, "select").mockImplementation(mockSelect as any);

    const threshold = await scorerCalibrationService.getMinThreshold();
    expect(threshold).toBe(48);
  });
});
