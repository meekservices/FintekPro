import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  computeSplitOrBonusLotAdjustment,
  computeMergerOrDemergerLotAdjustment,
  instrumentLifecycleOutboxService,
} from "../services/instrument-lifecycle-outbox-service";
import { listingTransitionService } from "../services/listing-transition-service";
import { instrumentLifecycleManager } from "../services/instrument-lifecycle-manager";
import { iborReconciliationService } from "../services/ibor-reconciliation-service";
import { db } from "../db";

describe("P1 Institutional Security Master & IBOR Tax Continuity", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("computes Split FIFO lot scaling while keeping total cost basis invariant", () => {
    // 10:1 split (factor = 0.1): 100 shares @ Rs 1000 -> 1000 shares @ Rs 100 (total cost stays Rs 100,000)
    const res = computeSplitOrBonusLotAdjustment({
      actionType: "SPLIT",
      factor: 0.1,
      units: 100,
      remainingUnits: 80,
      costPerUnit: 1000,
      allotmentDate: "2026-07-01",
    });

    expect(res.newUnits).toBe(1000);
    expect(res.newRemainingUnits).toBe(800);
    expect(res.newCostPerUnit).toBe(100);
    expect(res.newTotalCost).toBe(100000);
    expect(res.bonusUnitsToCreate).toBeUndefined();
  });

  it("creates zero-cost Bonus FIFO lots with statutory allotment date (s.55(2)(aa))", () => {
    // 1:1 bonus (factor = 0.5): original 100 shares keep Rs 1000 cost; 100 new bonus units at Rs 0 cost
    const res = computeSplitOrBonusLotAdjustment({
      actionType: "BONUS",
      factor: 0.5,
      units: 100,
      remainingUnits: 100,
      costPerUnit: 1000,
      bonusShares: 1,
      existingShares: 1,
      allotmentDate: "2026-08-15",
    });

    expect(res.newUnits).toBe(100);
    expect(res.newCostPerUnit).toBe(1000);
    expect(res.bonusUnitsToCreate).toBe(100);
    expect(res.bonusCostPerUnit).toBe(0);
    expect(res.bonusPurchaseDate).toBe("2026-08-15");
  });

  it("apportions Merger swap and Demerger COA while preserving original acquisition purchaseDate", () => {
    // Merger: 1.5 new shares per old share
    const mergerRes = computeMergerOrDemergerLotAdjustment({
      mode: "MERGER",
      units: 100,
      remainingUnits: 100,
      costPerUnit: 300,
      purchaseDate: "2022-04-10",
      swapRatio: 1.5,
      childIsin: "INE999A01011",
    });

    expect(mergerRes.parentNewUnits).toBe(150);
    expect(mergerRes.parentNewCostPerUnit).toBe(200);
    expect(mergerRes.preservedPurchaseDate).toBe("2022-04-10");

    // Demerger: 25% COA apportionment, 1:1 child allotment
    const demergerRes = computeMergerOrDemergerLotAdjustment({
      mode: "DEMERGER",
      units: 100,
      remainingUnits: 100,
      costPerUnit: 1000,
      purchaseDate: "2021-03-01",
      childIsin: "INE888B01022",
      coaApportionmentRatio: 0.25,
      allotmentRatio: 1,
    });

    expect(demergerRes.parentNewCostPerUnit).toBe(750);
    expect(demergerRes.parentNewTotalCost).toBe(75000);
    expect(demergerRes.childUnits).toBe(100);
    expect(demergerRes.childCostPerUnit).toBe(250);
    expect(demergerRes.childTotalCost).toBe(25000);
    expect(demergerRes.preservedPurchaseDate).toBe("2021-03-01");
  });

  it("formats deterministic immutable surrogate instrument_uid strings", () => {
    expect(instrumentLifecycleOutboxService.formatInstrumentUid("ine844o01030")).toBe(
      "UID_INE844O01030",
    );
  });

  it("returns validation errors cleanly from ListingTransitionService without validation.issues crash", async () => {
    vi.spyOn(db, "select").mockImplementation(() => ({
      from: () => ({
        where: async () => [
          {
            id: "comp-1",
            name: "Sample Unlisted Ltd",
            listingStage: "unlisted",
            status: "active",
          },
        ],
      }),
    }) as any);

    const res = await listingTransitionService.executeTransition({
      companyId: "comp-1",
      targetStage: "listed", // Invalid direct unlisted -> listed without pre_ipo/ipo_open
      initiatedBy: "admin-1",
    });

    expect(res.success).toBe(false);
    expect(res.errors.length).toBeGreaterThan(0);
    expect(res.errors.some((e) => e.includes("Invalid transition"))).toBe(true);
  });

  it("wires cross-asset and outbox sweeps into runFullSweep return signature", async () => {
    vi.spyOn(instrumentLifecycleManager, "promoteToPreIpo").mockResolvedValue([]);
    vi.spyOn(instrumentLifecycleManager, "sweepPreIpoListings").mockResolvedValue([]);
    vi.spyOn(instrumentLifecycleManager, "reconcileNameChanges").mockResolvedValue([]);
    vi.spyOn(instrumentLifecycleManager, "reconcileIsinChanges").mockResolvedValue([]);
    vi.spyOn(instrumentLifecycleManager, "sweepExpiredDerivatives").mockResolvedValue({
      deactivatedCount: 2,
      t2RolloverCount: 1,
    });
    vi.spyOn(instrumentLifecycleManager, "sweepMaturedBondsAndFds").mockResolvedValue({
      maturedCount: 1,
      upcomingT7Count: 3,
    });
    vi.spyOn(instrumentLifecycleManager, "sweepMutualFundLifecycle").mockResolvedValue({
      renamesPropagated: 4,
      staleRetired: 2,
    });
    vi.spyOn(instrumentLifecycleManager, "sweepDelistedEquities").mockResolvedValue({
      quarantinedOrDelistedCount: 1,
    });
    vi.spyOn(instrumentLifecycleOutboxService, "processPendingOutboxEvents").mockResolvedValue({
      processed: 5,
      succeeded: 5,
      failed: 0,
      quarantined: 0,
    });
    vi.spyOn(iborReconciliationService, "runDailyReconciliation").mockResolvedValue({
      positionsCompared: 10,
      breaksDetected: 1,
      unrecordedCorpActionCandidates: 1,
      durationMs: 2,
    });

    const summary = await instrumentLifecycleManager.runFullSweep();
    expect(summary.derivatives).toEqual({ deactivatedCount: 2, t2RolloverCount: 1 });
    expect(summary.fixedIncome).toEqual({ maturedCount: 1, upcomingT7Count: 3 });
    expect(summary.mutualFunds).toEqual({ renamesPropagated: 4, staleRetired: 2 });
    expect(summary.delistings).toEqual({ quarantinedOrDelistedCount: 1 });
    expect(summary.outbox.succeeded).toBe(5);
    expect(summary.iborReconciliation.breaksDetected).toBe(1);
  });

  it("scales Reverse Split / Share Consolidation FIFO lots (factor > 1.0) while preserving cost basis", () => {
    // 1:5 reverse split / consolidation (factor = 5): 1000 shares @ Rs 20 -> 200 shares @ Rs 100
    const revRes = computeSplitOrBonusLotAdjustment({
      actionType: "SPLIT",
      factor: 5,
      units: 1000,
      remainingUnits: 500,
      costPerUnit: 20,
    });

    expect(revRes.newUnits).toBe(200);
    expect(revRes.newRemainingUnits).toBe(100);
    expect(revRes.newCostPerUnit).toBe(100);
    expect(revRes.newTotalCost).toBe(20000);
  });

  it("throws explicitly when DEMERGER lacks a statutory COA apportionment ratio in (0, 1)", () => {
    expect(() =>
      computeMergerOrDemergerLotAdjustment({
        mode: "DEMERGER",
        units: 100,
        remainingUnits: 100,
        costPerUnit: 1000,
        purchaseDate: "2021-03-01",
        childIsin: "INE888B01022",
      }),
    ).toThrow(/coaApportionmentRatio/i);
  });
});
