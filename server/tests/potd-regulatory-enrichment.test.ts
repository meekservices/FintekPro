import { describe, it, expect } from "vitest";
import {
  enrichPickWithRegulatoryMetadata,
  POTD_REGULATORY_VERSION,
} from "../services/picks/potd-regulatory-enrichment";
import type { PickCategory } from "../services/pick-of-the-day-service";

describe("POTD Regulatory Enrichment across all 13 instrument categories", () => {
  const categories: PickCategory[] = [
    "listed_stocks",
    "mutual_funds",
    "etfs",
    "bonds",
    "sgb",
    "fixed_deposits",
    "reits_invits",
    "derivatives",
    "commodities",
    "currency_derivatives",
    "global_stocks",
    "unlisted",
    "pre_ipo",
  ];

  it("enriches every POTD category deterministically with regulatoryMetadata and entryRange", () => {
    for (const category of categories) {
      const enriched = enrichPickWithRegulatoryMetadata({
        category,
        instrumentName: `Sample ${category}`,
        recoDate: "2026-11-30",
        recoPrice: 100,
        targetPrice: 112,
        stoplossPrice: 94,
        status: "live",
        timeHorizon: "medium_term",
        confidenceScore: 78,
        riskLevel: "moderate",
        rationale: "Deterministic test rationale",
      });

      const km = enriched.keyMetrics as any;
      expect(km.regulatoryMetadata).toBeDefined();
      expect(km.regulatoryMetadata.badgeLabel).toBeTruthy();
      expect(km.regulatoryMetadata.engine_version).toBe(POTD_REGULATORY_VERSION);
      expect(km.entryRange.low).toBeLessThanOrEqual(100);
      expect(km.entryRange.high).toBeGreaterThanOrEqual(100);
    }
  });

  it("distinguishes RBI FEMA ETCD vs SEBI IRF badges inside currency_derivatives", () => {
    const cds = enrichPickWithRegulatoryMetadata({
      category: "currency_derivatives",
      instrumentName: "USDINR",
      recoDate: "2026-11-30",
      recoPrice: 84.45,
      targetPrice: 85.46,
      stoplossPrice: 83.94,
      status: "live",
      keyMetrics: { isInterestRateDerivative: false },
    });
    expect((cds.keyMetrics as any).regulatoryMetadata.badgeLabel).toContain("RBI FEMA ETCD");

    const ird = enrichPickWithRegulatoryMetadata({
      category: "currency_derivatives",
      instrumentName: "654GS2032",
      recoDate: "2026-11-30",
      recoPrice: 99.85,
      targetPrice: 101.35,
      stoplossPrice: 99.05,
      status: "live",
      keyMetrics: { isInterestRateDerivative: true },
    });
    expect((ird.keyMetrics as any).regulatoryMetadata.badgeLabel).toContain("FX-Exempt");
  });
});
