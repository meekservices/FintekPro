import { describe, it, expect, vi, beforeEach } from "vitest";
import { classifyReconciliationBreak } from "../services/ibor-reconciliation-service";
import { lifecycleGovernanceService } from "../services/lifecycle-governance-service";
import { lifecycleCacheCoherencyService } from "../services/lifecycle-cache-coherency-service";
import { db } from "../db";

describe("P2 Governance, IBOR Reconciliation & Cross-Pod Coherency", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("classifies IBOR vs depository external breaks accurately", () => {
    expect(classifyReconciliationBreak({ internalQty: 100, externalQty: 100 })).toBeNull();

    const bonusBreak = classifyReconciliationBreak({ internalQty: 100, externalQty: 200 });
    expect(bonusBreak?.breakType).toBe("unrecorded_corp_action_credit");
    expect(bonusBreak?.deltaQty).toBe(100);
    expect(bonusBreak?.suspectedRatio).toBe(2);

    const oddBreak = classifyReconciliationBreak({ internalQty: 100, externalQty: 107 });
    expect(oddBreak?.breakType).toBe("quantity_mismatch");
    expect(oddBreak?.deltaQty).toBe(7);

    const missingInternal = classifyReconciliationBreak({ internalQty: 0, externalQty: 50 });
    expect(missingInternal?.breakType).toBe("missing_internal_holding");
    expect(missingInternal?.deltaQty).toBe(50);

    const missingExternal = classifyReconciliationBreak({ internalQty: 25, externalQty: 0 });
    expect(missingExternal?.breakType).toBe("missing_external_custody");
    expect(missingExternal?.deltaQty).toBe(-25);

    const isinMismatch = classifyReconciliationBreak({
      internalQty: 100,
      externalQty: 100,
      internalIsin: "INE002A01018",
      externalIsin: "INE002A01026",
    });
    expect(isinMismatch?.breakType).toBe("isin_mismatch");
  });

  it("enforces dual-source flag & strict Maker !== Checker four-eyes separation", async () => {
    const execSpy = vi.spyOn(db, "execute").mockResolvedValueOnce({
      rows: [{ id: "gov-1" }],
    } as any);

    const proposed = await lifecycleGovernanceService.proposeAction({
      eventType: "ISIN_CHANGE",
      isin: "INE844O01030",
      symbol: "GUJENERGY",
      primarySource: "bse_api",
      secondarySource: "upstox_bod",
      payload: { oldIsin: "INE844O01022", newIsin: "INE844O01030" },
      makerId: "admin-maker-1",
    });

    expect(proposed.id).toBe("gov-1");
    expect(proposed.dualVerified).toBe(true);
    expect(proposed.status).toBe("pending_checker");

    // Attempt self-approval -> blocked with four-eyes conflict
    execSpy.mockResolvedValueOnce({
      rows: [
        {
          id: "gov-1",
          event_type: "ISIN_CHANGE",
          isin: "INE844O01030",
          symbol: "GUJENERGY",
          instrument_name: "Gujarat Energy Limited",
          payload: {},
          status: "pending_checker",
          maker_id: "admin-maker-1",
        },
      ],
    } as any);

    const selfDecision = await lifecycleGovernanceService.decideAction({
      id: "gov-1",
      checkerId: "admin-maker-1",
      decision: "approved",
    });

    expect(selfDecision.success).toBe(false);
    expect(selfDecision.status).toBe("conflict");
    expect(selfDecision.message).toContain("Checker cannot be the same user as Maker");
  });

  it("executes approved ISIN_CHANGE & DELISTING actions via InstrumentLifecycleManager when Checker approves", async () => {
    const { instrumentLifecycleManager } = await import("../services/instrument-lifecycle-manager");
    const isinSpy = vi
      .spyOn(instrumentLifecycleManager, "executeApprovedIsinMigration")
      .mockResolvedValueOnce(undefined);
    const delistSpy = vi
      .spyOn(instrumentLifecycleManager, "executeApprovedDelisting")
      .mockResolvedValueOnce(undefined);

    vi.spyOn(db, "transaction").mockImplementation(async (fn: any) =>
      fn({ execute: vi.fn().mockResolvedValue({ rows: [] }) }),
    );
    const execSpy = vi.spyOn(db, "execute").mockResolvedValueOnce({
      rows: [
        {
          id: "gov-isin-1",
          event_type: "ISIN_CHANGE",
          isin: "INE844O01022",
          symbol: "OLDCO",
          instrument_name: "Old Co Ltd",
          payload: { oldIsin: "INE844O01022", newIsin: "INE844O01030" },
          status: "pending_checker",
          maker_id: "maker-1",
        },
      ],
    } as any);

    const isinRes = await lifecycleGovernanceService.decideAction({
      id: "gov-isin-1",
      checkerId: "checker-2",
      decision: "approved",
    });
    expect(isinRes.success).toBe(true);
    expect(isinRes.status).toBe("approved");
    expect(isinSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        oldIsin: "INE844O01022",
        newIsin: "INE844O01030",
        source: "governance:checker-2",
      }),
    );

    execSpy.mockResolvedValueOnce({
      rows: [
        {
          id: "gov-delist-1",
          event_type: "DELISTING",
          isin: "INE111X01011",
          symbol: "DELISTCO",
          instrument_name: "Delist Co Ltd",
          payload: { stockId: "stk-9", companyName: "Delist Co Ltd" },
          status: "pending_checker",
          maker_id: "maker-1",
        },
      ],
    } as any);

    const delistRes = await lifecycleGovernanceService.decideAction({
      id: "gov-delist-1",
      checkerId: "checker-2",
      decision: "approved",
    });
    expect(delistRes.success).toBe(true);
    expect(delistSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        stockId: "stk-9",
        isin: "INE111X01011",
        detectedBy: "governance:checker-2",
      }),
    );
  }, 25000);

  it("aggregates console summary, resolves quarantined corporate actions, and retries outbox DLQ events", async () => {
    const { instrumentLifecycleOutboxService } = await import("../services/instrument-lifecycle-outbox-service");

    const execSpy = vi.spyOn(db, "execute");
    // 7 parallel queries in getLifecycleConsoleSummary
    execSpy
      .mockResolvedValueOnce({ rows: [{ pending_cnt: 3, approved_cnt: 11, rejected_cnt: 1 }] } as any)
      .mockResolvedValueOnce({ rows: [{ cnt: 2 }] } as any)
      .mockResolvedValueOnce({ rows: [{ cnt: 1 }] } as any)
      .mockResolvedValueOnce({ rows: [{ pending_cnt: 0, dlq_cnt: 2, completed_cnt: 45 }] } as any)
      .mockResolvedValueOnce({ rows: [{ cnt: 9 }] } as any)
      .mockResolvedValueOnce({ rows: [{ cnt: 4 }] } as any)
      .mockResolvedValueOnce({ rows: [{ cnt: 128 }] } as any);

    const summary = await lifecycleGovernanceService.getLifecycleConsoleSummary();
    expect(summary.pendingGovernance).toBe(3);
    expect(summary.quarantinedActions).toBe(2);
    expect(summary.openIborBreaks).toBe(1);
    expect(summary.outboxFailedOrQuarantined).toBe(2);
    expect(summary.totalRenames).toBe(9);
    expect(summary.totalLifecycleEvents).toBe(128);

    // resolveQuarantinedAction
    execSpy.mockResolvedValueOnce({
      rows: [{ id: 42, symbol: "TESTCORP", action_type: "BONUS" }],
    } as any);
    const resolved = await lifecycleGovernanceService.resolveQuarantinedAction({
      id: 42,
      resolvedBy: "admin-checker",
      action: "resolved",
      notes: "Verified 1:2 bonus ratio via BSE notice",
    });
    expect(resolved.success).toBe(true);
    expect(resolved.message).toContain("TESTCORP");

    // retryOutboxEvent
    execSpy.mockResolvedValueOnce({ rows: [{ id: "ob-dlq-1" }] } as any);
    const drainSpy = vi
      .spyOn(instrumentLifecycleOutboxService, "processPendingOutboxEvents")
      .mockResolvedValueOnce({ processed: 1, succeeded: 1, failed: 0, quarantined: 0 });
    const retried = await instrumentLifecycleOutboxService.retryOutboxEvent("ob-dlq-1");
    expect(retried.retried).toBe(true);
    expect(retried.drainSummary.succeeded).toBe(1);
    expect(drainSpy).toHaveBeenCalledWith(25);
  });

  it("degrades cleanly in Zero-Redis mode while invalidating local caches", async () => {
    const subStatus = await lifecycleCacheCoherencyService.initSubscription();
    expect(["redis_pubsub", "local_only"]).toContain(subStatus.mode);

    await expect(
      lifecycleCacheCoherencyService.broadcastInvalidation({
        eventType: "CORP_ACTION",
        isin: "INE844O01030",
        symbol: "GUJENERGY",
      }),
    ).resolves.toBeUndefined();
  });
});
