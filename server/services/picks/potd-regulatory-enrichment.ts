/**
 * @file potd-regulatory-enrichment.ts
 * @description Deterministic SEBI RA / IA, RBI, AMFI, OBPP, and ICDR regulatory
 *              enrichment for all 13 Pick-of-the-Day instrument categories.
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0
 */

import type { DailyPickData, PickCategory } from "../pick-of-the-day-service";

export const POTD_REGULATORY_VERSION = "POTD_REG_ENRICH_v1.0.0";

export interface RegulatoryBadgeMetadata {
  badgeLabel: string;
  regulator: "SEBI" | "RBI" | "AMFI" | "SEBI/RBI";
  circularRef: string;
  disclosureNote: string;
  entryRange: { low: number; high: number };
  mitcRequired: boolean;
  engine_version: string;
}

interface CategoryRule {
  badgeLabel: string;
  regulator: "SEBI" | "RBI" | "AMFI" | "SEBI/RBI";
  circularRef: string;
  disclosureNote: string;
  bandPct: number;
}

const CATEGORY_RULES: Record<PickCategory, CategoryRule> = {
  listed_stocks: {
    badgeLabel: "SEBI RA Screened • Entry Band",
    regulator: "SEBI",
    circularRef: "SEBI (Research Analysts) Regs 2014 / 2025",
    disclosureNote: "Decision-support research pick with MITC & conflict-of-interest disclosure.",
    bandPct: 0.005,
  },
  mutual_funds: {
    badgeLabel: "Direct Plan • Risk-o-Meter & TRI",
    regulator: "AMFI",
    circularRef: "SEBI MF Categorization & Risk-o-Meter Circular",
    disclosureNote: "Direct Plan evaluation against Category TRI benchmark; subject to market risks.",
    bandPct: 0,
  },
  etfs: {
    badgeLabel: "iNAV Parity • Tracking Error < 2%",
    regulator: "SEBI",
    circularRef: "SEBI Passive Funds Framework",
    disclosureNote: "Verified for iNAV spread & ADTV liquidity prior to selection.",
    bandPct: 0.004,
  },
  bonds: {
    badgeLabel: "SEBI OBPP • Rating & G-Sec Spread",
    regulator: "SEBI",
    circularRef: "SEBI OBPP Framework (Debt Securities)",
    disclosureNote: "Subject to credit, interest-rate & liquidity risk; verify clean vs dirty price.",
    bandPct: 0.0025,
  },
  sgb: {
    badgeLabel: "RBI Sovereign • 8Y / 5Y Exit",
    regulator: "RBI",
    circularRef: "RBI Sovereign Gold Bond Scheme",
    disclosureNote: "2.50% p.a. coupon; capital gains tax exemption applies on maturity redemption.",
    bandPct: 0.003,
  },
  fixed_deposits: {
    badgeLabel: "DICGC ₹5L / NBFC Rating",
    regulator: "RBI",
    circularRef: "RBI Deposit & DICGC Norms",
    disclosureNote: "Scheduled bank deposits insured up to ₹5,00,000 per depositor under DICGC.",
    bandPct: 0,
  },
  reits_invits: {
    badgeLabel: "SEBI REIT/InvIT • Debt ≤ 49%",
    regulator: "SEBI",
    circularRef: "SEBI (REITs) & (InvITs) Regulations",
    disclosureNote: "Distribution comprises taxable interest, dividend & debt repayment components.",
    bandPct: 0.004,
  },
  derivatives: {
    badgeLabel: "Hedged F&O • +2% Expiry ELM",
    regulator: "SEBI",
    circularRef: "SEBI/HO/MRD/POD1/CIR/P/2024/132",
    disclosureNote: "Multi-leg hedged strategy only; naked short options prohibited. 9/10 F&O traders incur losses.",
    bandPct: 0.005,
  },
  commodities: {
    badgeLabel: "MCX • T-5 Tender Period Guard",
    regulator: "SEBI",
    circularRef: "SEBI Commodity Derivatives Framework",
    disclosureNote: "Square off or roll 5 days prior to MCX tender period to avoid physical delivery margin.",
    bandPct: 0.005,
  },
  currency_derivatives: {
    badgeLabel: "RBI/SEBI CDS & IRD • 17:00 Close",
    regulator: "SEBI/RBI",
    circularRef: "FINTEK-POL-SOP-CDS-2026-01 / IRD-2026-01",
    disclosureNote: "INR currency pairs require RBI/FEMA FX exposure declaration; IRD is FX-exempt.",
    bandPct: 0.002,
  },
  global_stocks: {
    badgeLabel: "RBI LRS $250K • 20% TCS Norm",
    regulator: "RBI",
    circularRef: "RBI Master Direction — LRS & FEMA",
    disclosureNote: "Subject to $250,000 annual LRS cap, 20% TCS above ₹10L, and W-8BEN withholding.",
    bandPct: 0.005,
  },
  unlisted: {
    badgeLabel: "Illiquid • Zero Exchange Recourse",
    regulator: "SEBI",
    circularRef: "SEBI Unlisted & Private Placement Norms",
    disclosureNote: "High illiquidity risk; no exchange price discovery or counterparty clearing guarantee.",
    bandPct: 0.01,
  },
  pre_ipo: {
    badgeLabel: "6-Mo Post-IPO Lock-In (ICDR)",
    regulator: "SEBI",
    circularRef: "SEBI (ICDR) Regulations — Pre-IPO Lock-In",
    disclosureNote: "Pre-IPO shares carry mandatory 6-month lock-in from date of exchange listing.",
    bandPct: 0.01,
  },
};

/**
 * Enriches a DailyPickData object deterministically with category-specific regulatory
 * metadata and entry price range inside `keyMetrics`.
 */
export function enrichPickWithRegulatoryMetadata(pick: DailyPickData): DailyPickData {
  const rule = CATEGORY_RULES[pick.category] || CATEGORY_RULES.listed_stocks;
  const price = Math.max(0.01, Number(pick.recoPrice) || 0.01);
  const decimals = pick.category === "currency_derivatives" ? 4 : 2;
  const low = Number((price * (1 - rule.bandPct)).toFixed(decimals));
  const high = Number((price * (1 + rule.bandPct)).toFixed(decimals));

  const isIrd = Boolean((pick.keyMetrics as any)?.isInterestRateDerivative);
  const badgeLabel =
    pick.category === "currency_derivatives"
      ? isIrd
        ? "SEBI IRF • FX-Exempt • 17:00 Close"
        : "RBI FEMA ETCD • Exposure Req."
      : rule.badgeLabel;

  const regulatoryMetadata: RegulatoryBadgeMetadata = {
    badgeLabel,
    regulator: rule.regulator,
    circularRef: rule.circularRef,
    disclosureNote: rule.disclosureNote,
    entryRange: { low, high },
    mitcRequired: true,
    engine_version: POTD_REGULATORY_VERSION,
  };

  return {
    ...pick,
    keyMetrics: {
      ...(pick.keyMetrics || {}),
      entryRange: regulatoryMetadata.entryRange,
      regulatoryMetadata,
    },
  };
}
