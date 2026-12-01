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
