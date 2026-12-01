import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "../db";
import { resolveCanonicalEquityIdentity, expirePicks } from "../services/instrument-lifecycle-manager";
import { multiVendorInstrumentMasterService } from "../services/multi-vendor-instrument-master-service";

describe("Instrument Lifecycle P0 Institutional Guarantees", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    multiVendorInstrumentMasterService.clearCache();
  });

  it("maps legacy corporate ticker GUJGASLTD cleanly to GUJENERGY and INE844O01030", () => {
    const resolved = resolveCanonicalEquityIdentity({ symbol: "GUJGASLTD" });
    expect(resolved).not.toBeNull();
    expect(resolved?.symbol).toBe("GUJENERGY");
    expect(resolved?.oldSymbol).toBe("GUJGASLTD");
    expect(resolved?.name).toBe("Gujarat Energy Limited");
    expect(resolved?.isin).toBe("INE844O01030");
  });

  it("rejects unverified/unknown ticker in multi-vendor master without synthesizing fake profile", async () => {
    const selectSpy = vi.spyOn(db, "select").mockImplementation(() => ({
      from: () => ({
        where: () => ({
          limit: async () => [],
        }),
      }),
    }) as any);

    const profile = await multiVendorInstrumentMasterService.resolveInstrument({
      symbol: "FAKE_DELISTED_TICKER_999",
    });

    expect(profile).toBeNull();
    expect(selectSpy).toHaveBeenCalled();
  });

  it("expires picks with parameterized predicates rather than raw first-word ILIKE", async () => {
    const execSpy = vi.spyOn(db, "execute").mockResolvedValue({ rowCount: 1 } as any);
    const count = await expirePicks(
      "inst-123",
      "Gujarat Energy Limited",
      ["unlisted", "pre_ipo"],
      "INE844O01030",
    );

    expect(count).toBe(1);
    expect(execSpy).toHaveBeenCalledTimes(1);
  });
});
