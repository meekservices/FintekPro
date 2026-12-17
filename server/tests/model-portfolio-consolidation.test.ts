/**
 * @file model-portfolio-consolidation.test.ts
 * @description Vitest regression suite verifying model portfolio consolidation,
 *              100.0% weight normalization, SEBI statutory tiers, and alias resolution.
 *
 * Framework: FASP-AI v3.1 / GCR v1.0
 */

import { describe, it, expect } from "vitest";
import {
  ALL_CANONICAL_PORTFOLIOS,
  PORTFOLIO_ID_ALIASES,
  DEPRECATED_PORTFOLIO_IDS,
  resolveCanonicalPortfolio,
} from "../data/canonical-model-portfolios";
import { SEBI_TIER_CONFIGS } from "../services/model-portfolio-tier-service";

describe("Model Portfolio Consolidation & Strategy Modernization Suite", () => {
  it("maintains exactly 18 non-overlapping flagship canonical model portfolios across 4 SEBI tiers", () => {
    expect(ALL_CANONICAL_PORTFOLIOS.length).toBe(18);
    expect(ALL_CANONICAL_PORTFOLIOS.filter((p) => p.portfolioTier === "retail_mf").length).toBe(10);
    expect(ALL_CANONICAL_PORTFOLIOS.filter((p) => p.portfolioTier === "affluent_sif").length).toBe(3);
    expect(ALL_CANONICAL_PORTFOLIOS.filter((p) => p.portfolioTier === "hni_pms").length).toBe(3);
    expect(ALL_CANONICAL_PORTFOLIOS.filter((p) => p.portfolioTier === "uhni_aif").length).toBe(2);
  });

  it("mathematically verifies that EVERY canonical portfolio sums to exactly 100.00% holding weight", () => {
    for (const p of ALL_CANONICAL_PORTFOLIOS) {
      const sum = p.holdings.reduce((acc, h) => acc + (h.weight || 0), 0);
      expect(Math.abs(sum - 100)).toBeLessThan(0.001);
      expect(p.holdings.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("verifies clean consecutive ranks (1..N) sorted by weight descending in all holdings", () => {
    for (const p of ALL_CANONICAL_PORTFOLIOS) {
      for (let i = 0; i < p.holdings.length; i++) {
        expect(p.holdings[i].rank).toBe(i + 1);
        if (i > 0) {
          expect(p.holdings[i - 1].weight).toBeGreaterThanOrEqual(p.holdings[i].weight);
        }
      }
    }
  });

  it("strictly enforces SEBI statutory tier minimums across all vehicles", () => {
    for (const p of ALL_CANONICAL_PORTFOLIOS) {
      if (p.portfolioTier === "retail_mf") {
        expect(p.statutoryMinInvestment).toBeLessThan(5000000); // Retail strictly < ₹50L PMS floor
        expect(p.vehicleType).toBe("MUTUAL_FUND");
      } else if (p.portfolioTier === "affluent_sif") {
        expect(p.statutoryMinInvestment).toBe(1000000); // ₹10 Lakhs SEBI SIF
        expect(p.vehicleType).toBe("SIF_NEW_ASSET_CLASS");
      } else if (p.portfolioTier === "hni_pms") {
        expect(p.statutoryMinInvestment).toBe(5000000); // ₹50 Lakhs SEBI PMS Reg 23(2)
        expect(p.vehicleType).toBe("PMS_MULTI_ASSET");
      } else if (p.portfolioTier === "uhni_aif") {
        expect(p.statutoryMinInvestment).toBe(10000000); // ₹1 Crore SEBI AIF Reg 10(c)
        expect(p.vehicleType).toBe("AIF_MULTI_ASSET");
      }
    }
  });

  it("verifies unique portfolio codes across all portfolios", () => {
    const codes = ALL_CANONICAL_PORTFOLIOS.map((p) => p.portfolioCode);
    const uniqueCodes = new Set(codes);
    expect(uniqueCodes.size).toBe(codes.length);
  });

  it("resolves all legacy and consolidated slugs in 1 hop to flagship canonical targets via PORTFOLIO_ID_ALIASES", () => {
    // Every alias target MUST be an active flagship portfolio
    for (const [legacySlug, targetId] of Object.entries(PORTFOLIO_ID_ALIASES)) {
      const resolved = resolveCanonicalPortfolio(legacySlug);
      expect(resolved, `Alias ${legacySlug} -> ${targetId} failed to resolve`).toBeDefined();
      expect(resolved?.id).toBe(targetId);
    }

    // Goal-based aliases → Flagship Core
    expect(resolveCanonicalPortfolio("childrens-education")?.id).toBe("flexicap-allcap");
    expect(resolveCanonicalPortfolio("emergency-fund")?.id).toBe("corp-treasury-overnight");
    expect(resolveCanonicalPortfolio("retirement-builder")?.id).toBe("all-weather-india");
    expect(resolveCanonicalPortfolio("wedding-milestone")?.id).toBe("debt-corporate-bond");
    expect(resolveCanonicalPortfolio("home-purchase")?.id).toBe("debt-corporate-bond");
    expect(resolveCanonicalPortfolio("senior-citizen-income")?.id).toBe("debt-corporate-bond");
    expect(resolveCanonicalPortfolio("first-time-investor")?.id).toBe("flexicap-allcap");

    // Thematic aliases → 2 Flagship Thematic Baskets
    expect(resolveCanonicalPortfolio("banking-bfsi")?.id).toBe("new-age-digital-mf");
    expect(resolveCanonicalPortfolio("healthcare-pharma")?.id).toBe("new-age-digital-mf");
    expect(resolveCanonicalPortfolio("psu-defence-atmanirbhar")?.id).toBe("thematic-defence");
    expect(resolveCanonicalPortfolio("consumption-rural")?.id).toBe("new-age-digital-mf");
    expect(resolveCanonicalPortfolio("digital-india-tech")?.id).toBe("new-age-digital-mf");
    expect(resolveCanonicalPortfolio("thematic-clean-energy")?.id).toBe("thematic-defence");
    expect(resolveCanonicalPortfolio("thematic-auto-mobility")?.id).toBe("thematic-defence");

    // Tax saver & Dividend
    expect(resolveCanonicalPortfolio("tax-saver-portfolio")?.id).toBe("tax-saver-elss");
    expect(resolveCanonicalPortfolio("dividend-harvest")?.id).toBe("blue-chip-growth");

    // Debt & Treasury
    expect(resolveCanonicalPortfolio("corporate-treasury")?.id).toBe("corp-treasury-overnight");
    expect(resolveCanonicalPortfolio("pure-debt-portfolio")?.id).toBe("debt-corporate-bond");
    expect(resolveCanonicalPortfolio("debt-ladder")?.id).toBe("debt-corporate-bond");
    expect(resolveCanonicalPortfolio("debt-target-maturity-2030")?.id).toBe("debt-corporate-bond");

    // Equity Cap
    expect(resolveCanonicalPortfolio("passive-index")?.id).toBe("blue-chip-growth");
    expect(resolveCanonicalPortfolio("india-growth")?.id).toBe("blue-chip-growth");
    expect(resolveCanonicalPortfolio("small-cap-alpha")?.id).toBe("midcap-momentum");
    expect(resolveCanonicalPortfolio("emerging-leaders")?.id).toBe("midcap-momentum");

    // SIF / HNI PMS / UHNI AIF
    expect(resolveCanonicalPortfolio("sif-inverse-hedged-alpha")?.id).toBe("sif-long-short-equity");
    expect(resolveCanonicalPortfolio("hni-small-mid-compounders-pms")?.id).toBe("hni-focused-leaders-pms");
    expect(resolveCanonicalPortfolio("hni-wealth-compounder")?.id).toBe("hni-focused-leaders-pms");
    expect(resolveCanonicalPortfolio("uhni-private-tech-disruptors-aif")?.id).toBe("uhni-global-opportunities-aif");
    expect(resolveCanonicalPortfolio("family-office")?.id).toBe("uhni-global-opportunities-aif");
  });

  it("verifies all 18 flagship strategies are present in the catalogue", () => {
    const ids = new Set(ALL_CANONICAL_PORTFOLIOS.map((p) => p.id));
    expect(ids.has("all-weather-india")).toBe(true);
    expect(ids.has("blue-chip-growth")).toBe(true);
    expect(ids.has("flexicap-allcap")).toBe(true);
    expect(ids.has("midcap-momentum")).toBe(true);
    expect(ids.has("tax-saver-elss")).toBe(true);
    expect(ids.has("thematic-defence")).toBe(true);
    expect(ids.has("new-age-digital-mf")).toBe(true);
    expect(ids.has("debt-corporate-bond")).toBe(true);
    expect(ids.has("corp-treasury-overnight")).toBe(true);
    expect(ids.has("digital-gold-accumulator")).toBe(true);
    expect(ids.has("sif-long-short-equity")).toBe(true);
    expect(ids.has("sif-dynamic-factor-arbitrage")).toBe(true);
    expect(ids.has("potd-tactical-alpha")).toBe(true);
    expect(ids.has("hni-focused-leaders-pms")).toBe(true);
    expect(ids.has("hni-multi-asset-alpha-pms")).toBe(true);
    expect(ids.has("hni-dividend-aristocrats-pms")).toBe(true);
    expect(ids.has("uhni-global-opportunities-aif")).toBe(true);
    expect(ids.has("uhni-structured-credit-aif")).toBe(true);
  });

  it("verifies DEPRECATED_PORTFOLIO_IDS contains all mapped legacy slugs", () => {
    expect(DEPRECATED_PORTFOLIO_IDS.length).toBeGreaterThanOrEqual(30);
    for (const legacyId of Object.keys(PORTFOLIO_ID_ALIASES)) {
      expect(DEPRECATED_PORTFOLIO_IDS).toContain(legacyId);
    }
  });
});
