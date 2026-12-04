/**
 * @file central-bank-policy-service.test.ts
 * @description Unit tests for the Central Bank Policy Rates Single Source of Truth (CBPR v1.0).
 *
 * Verifies:
 *   1. Authoritative baseline catalog covers RBI, FED, ECB, BOJ, BOE with Dec 4, 2026 actuals
 *   2. getActiveRate / getAllActiveRates return consistent corridor, stance, and bps delta
 *   3. Input validation guards reject out-of-bounds rates and malformed effective dates
 *   4. Admin manual decisions in CBPR take precedence in DMIE over stale scrapes
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import {
  centralBankPolicyService,
  AUTHORITATIVE_POLICY_RATES,
  CBPR_SERVICE_VERSION,
} from "../services/macro/central-bank-policy-service";
import { domesticMarketIntelligenceEngine } from "../services/macro/domestic-market-intelligence-engine";

describe("CentralBankPolicyService (CBPR SSOT v1.0)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exposes version identifier and all 5 major central banks", () => {
    expect(CBPR_SERVICE_VERSION).toBe("CBPR-v1.0.0");
    expect(Object.keys(AUTHORITATIVE_POLICY_RATES)).toEqual(["RBI", "FED", "ECB", "BOJ", "BOE"]);

    // Verify Dec 4, 2026 RBI MPC decision
    expect(AUTHORITATIVE_POLICY_RATES.RBI.policyRatePct).toBe(6.0);
    expect(AUTHORITATIVE_POLICY_RATES.RBI.corridorLowerPct).toBe(5.75);
    expect(AUTHORITATIVE_POLICY_RATES.RBI.corridorUpperPct).toBe(6.25);
    expect(AUTHORITATIVE_POLICY_RATES.RBI.changeBps).toBe(50);
    expect(AUTHORITATIVE_POLICY_RATES.RBI.crrPct).toBe(3.0);
    expect(AUTHORITATIVE_POLICY_RATES.RBI.slrPct).toBe(18.0);
    expect(AUTHORITATIVE_POLICY_RATES.RBI.policyStance).toBe("CALIBRATED_TIGHTENING");

    // Verify US Fed target range midpoint (3.75% - 4.00%)
    expect(AUTHORITATIVE_POLICY_RATES.FED.policyRatePct).toBe(3.875);
    expect(AUTHORITATIVE_POLICY_RATES.FED.corridorLowerPct).toBe(3.75);
    expect(AUTHORITATIVE_POLICY_RATES.FED.corridorUpperPct).toBe(4.0);
  });

  it("returns active rates cleanly via getAllActiveRates and getActiveRate even when offline", async () => {
    const all = await centralBankPolicyService.getAllActiveRates(true);
    expect(all.RBI.policyRatePct).toBe(6.0);
    expect(all.FED.policyRatePct).toBe(3.875);
    expect(all.ECB.policyRatePct).toBe(2.5);
    expect(all.BOJ.policyRatePct).toBe(1.25);
    expect(all.BOE.policyRatePct).toBe(4.0);

    const rbi = await centralBankPolicyService.getActiveRate("RBI");
    expect(rbi.centralBank).toBe("RBI");
    expect(rbi.policyStance).toBe("CALIBRATED_TIGHTENING");
  });

  it("returns paginated rate history with fallback resilience", async () => {
    const history = await centralBankPolicyService.getRateHistory("RBI", 1, 10);
    expect(history.page).toBe(1);
    expect(history.limit).toBe(10);
    expect(history.items.length).toBeGreaterThanOrEqual(1);
    expect(history.items[0].centralBank).toBe("RBI");
  });

  it("rejects invalid central bank codes, out-of-range rates, and bad dates in recordPolicyDecision", async () => {
    await expect(
      centralBankPolicyService.recordPolicyDecision({
        centralBank: "INVALID" as any,
        effectiveDate: "2026-12-04",
        policyRatePct: 6.0,
        policyStance: "NEUTRAL",
      })
    ).rejects.toThrow("Unsupported central bank");

    await expect(
      centralBankPolicyService.recordPolicyDecision({
        centralBank: "RBI",
        effectiveDate: "2026-12-04",
        policyRatePct: 45.0,
        policyStance: "NEUTRAL",
      })
    ).rejects.toThrow("Invalid policyRatePct");

    await expect(
      centralBankPolicyService.recordPolicyDecision({
        centralBank: "FED",
        effectiveDate: "04-12-2026",
        policyRatePct: 4.125,
        policyStance: "CALIBRATED_TIGHTENING",
      })
    ).rejects.toThrow("Invalid effectiveDate");
  });

  it("prioritizes admin_manual SSOT policy decisions inside DMIE macro evaluation", async () => {
    vi.spyOn(centralBankPolicyService, "getActiveRate").mockResolvedValueOnce({
      ...AUTHORITATIVE_POLICY_RATES.RBI,
      effectiveDate: "2027-02-05",
      policyRatePct: 6.25,
      corridorLowerPct: 6.0,
      corridorUpperPct: 6.5,
      previousRatePct: 6.0,
      changeBps: 25,
      policyStance: "CALIBRATED_TIGHTENING",
      updatedBy: "admin-test",
      source: "admin_manual",
    });

    const ledger: any[] = [];
    const macro = await domesticMarketIntelligenceEngine.evaluateDomesticMacro(ledger, true);

    expect(macro.monetaryPolicy.repoRate).toBe(6.25);
    expect(macro.monetaryPolicy.sdfRate).toBe(6.0);
    expect(macro.monetaryPolicy.msfRate).toBe(6.5);
    expect(macro.monetaryPolicy.policyRateChangeBps).toBe(25);
    expect(macro.monetaryPolicy.policyRateSource).toBe("central_bank_ssot");
    expect(ledger.find((f) => f.feedId === "rbi_policy_rates")?.tier).toBe("EOD_SETTLED");
  });
});
