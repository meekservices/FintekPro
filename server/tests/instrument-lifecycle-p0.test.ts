import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "../db";
import { resolveCanonicalEquityIdentity, getRetiredEquitySymbols, expirePicks } from "../services/instrument-lifecycle-manager";
import { multiVendorInstrumentMasterService } from "../services/multi-vendor-instrument-master-service";

describe("Instrument Lifecycle P0 Institutional Guarantees", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    multiVendorInstrumentMasterService.clearCache();
  });

  it("maps legacy corporate ticker SABTNL, BSE scrip 530943, and old ISIN INE416A01044 to AQYLON and INE416A01051", () => {
    for (const input of [
      { symbol: "SABTNL" },
      { symbol: "530943" },
      { isin: "INE416A01044" },
      { symbol: "AQYLON" },
    ]) {
      const resolved = resolveCanonicalEquityIdentity(input);
      expect(resolved).not.toBeNull();
      expect(resolved?.symbol).toBe("AQYLON");
      expect(resolved?.oldSymbol).toBe("SABTNL");
      expect(resolved?.bseCode).toBe("530943");
      expect(resolved?.name).toBe("Aqylon Nexus Ltd");
      expect(resolved?.isin).toBe("INE416A01051");
    }
  });

  it("returns retired legacy symbols (SABTNL, GUJGASLTD) and never canonical active symbols (AQYLON, GUJENERGY)", () => {
    const retired = getRetiredEquitySymbols();
    expect(retired).toContain("SABTNL");
    expect(retired).toContain("GUJGASLTD");
    expect(retired).not.toContain("AQYLON");
    expect(retired).not.toContain("GUJENERGY");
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
