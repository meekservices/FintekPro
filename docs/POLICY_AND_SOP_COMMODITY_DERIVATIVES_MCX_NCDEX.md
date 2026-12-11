# FintekPro Policy & Standard Operating Procedure: Commodity Derivatives Trading & Analytics (MCX & NCDEX)

**Document ID**: `FINTEK-POL-SOP-COMM-DERIV-2026-01`  
**Effective Date**: December 10, 2026  
**Owner**: Chief Compliance Officer & Commodities Risk Desk (FintekPro Financial Services LLP)  
**Statutory Jurisdiction**: Securities and Exchange Board of India (SEBI — Commodity Derivatives Segment Master Circular, Staggered Delivery & Tender Period Norms, Client Position Limits, Essential Commodities Suspension Directives), Multi Commodity Exchange of India (MCX), National Commodity & Derivatives Exchange (NCDEX), Finance Act (CTT & Income Tax Act §43(5)(e)), PMLA 2002, and NISM Series-XVI (Commodity Derivatives)

---

## 1. Purpose & Exchange Scope Segregation

This Policy and Standard Operating Procedure (SOP) governs all analytics, advisory, risk controls, and order routing on FintekPro across India's two recognized commodity exchanges, with **strict operational segregation** between execution-enabled and analytics-only segments:

| Exchange | Segment Code | Broker / Feed Gateway | Current FintekPro Scope | Covered Commodity Classes |
| :--- | :--- | :--- | :--- | :--- |
| **MCX** | `MCX_FO` | Upstox API v3 (`upstoxAdapter`) | **Analytics, POTD Advisory & Execution** (via client's Upstox MCX segment) | Non-Agri Bullion (Gold, Silver), Base Metals (Copper, Zinc, Aluminium, Lead), Energy (Crude Oil, Natural Gas), MCX Indices |
| **NCDEX** | `ncx_fo` | Angel One SmartAPI | **Read-Only Market Data, Inflation Benchmarking & Basis Analytics** (execution disabled unless explicitly enabled via SEBI-whitelisted Static IP & Compliance sign-off) | Agricultural Commodities (Jeera, Turmeric, Guar Seed, Guar Gum, Cotton Seed Oilcake / Cocudakl, Dhaniya, Castor Seed, Chana — subject to SEBI active-trading list) |

---

## 2. Trading Hours, Contract Specs & Taxation

- **Trading Sessions (IST)**:
  - **MCX Non-Agri (Bullion, Metals, Energy)**: `09:00 AM – 11:30 PM IST` (extended to `11:55 PM IST` during US Daylight Saving Time winter schedule).
  - **MCX / NCDEX Agri Commodities**: `09:00 AM – 05:00 PM IST` (internationally linked agri contracts up to `09:00 PM IST` per exchange circulars).
- **Commodities Transaction Tax (CTT) & Income Tax**:
  - **Non-Agri Commodity Futures (MCX)**: `0.01%` CTT on sell side; **Non-Agri Options**: `0.05%` on option premium (sell) / `0.0001%` on exercise (purchaser).
  - **Agricultural Commodity Derivatives (NCDEX / MCX Agri)**: **Exempt from CTT (0%)**.
  - **Tax Treatment**: Exchange-traded commodity derivatives are treated as **Non-Speculative Business Income** under Income Tax Act §43(5)(e).

---

## 3. Mandatory Pre-Trade Compliance & SOP Gates (MCX Execution)

Every MCX Commodity Derivatives order routed through FintekPro must clear **all 6 gates**:

1. **Gate 1 — Enhanced KYC (Level 2) & Risk Profiling**: Client must hold verified Level 2 KYC and an **Aggressive** risk profile suitable for leveraged commodity derivatives.
2. **Gate 2 — Broker Segment Activation**: Verify active `MCX_FO` segment on the client's executing broker profile (Upstox) before order routing.
3. **Gate 3 — Tender Period & Compulsory Physical Delivery Avoidance (CRITICAL)**:
   - Most MCX bullion/metal/agri contracts carry **compulsory physical delivery** upon expiry with progressive **staggered delivery margins** (typically starting `T−5` working days before expiry, escalating up to 25%–100%).
   - **Mandatory FintekPro Rule**: Retail/non-commercial clients **must square off or roll over all open MCX positions at least 5 trading days prior to the tender period start date** (enforced in POTD regulatory enrichment and pre-trade expiry warnings).
   - Opening fresh positions in contracts entering the tender period is **blocked** for non-commercial retail clients to prevent involuntary physical delivery / eNWR obligations and exchange delivery-default penalties.
4. **Gate 4 — SEBI Client-Level Position Limits & Contract Integrity**:
   - Order quantity must be a positive integer multiple of the exchange contract lot size and must not breach SEBI client-level Open Interest limits (numerical limit or 1%–5% of market-wide OI per commodity category).
   - Orders must respect exchange Daily Price Limits (DPL / initial & enhanced slab limits) and tick sizes.
5. **Gate 5 — Pre-Trade Margin & Volatility Disclosure**:
   - Deterministic Initial Margin (SPAN), Extreme Loss Margin (ELM), Additional/Special Margin, and CTT/brokerage estimates must be displayed prior to confirmation.
6. **Gate 6 — Immutable Audit & FASP-AI Non-Autonomy**:
   - All commodity POTD picks and advisory notes are strictly **Decision Support**; autonomous execution is prohibited. All order events are logged to `orderAuditHook` with 7-year WORM retention.

---

## 4. NCDEX Agricultural Derivatives Controls & Static IP Mandate

1. **Read-Only Analytics Scope**: Per `SOP_PARTNER_BROKER_AND_API_INTEGRATIONS.md` (§3.5 & §6.6), Angel One SmartAPI (`ncx_fo`) is provisioned strictly for agricultural inflation benchmarking, spot-futures basis tracking, and research analytics. Any future transition to live NCDEX order routing requires prior CCO sign-off, client commercial/hedger verification, and **eNWR (Electronic Negotiable Warehouse Receipt)** delivery readiness.
2. **SEBI Static Public IP Whitelisting**: All programmatic API sessions with Angel One SmartAPI / NCDEX gateways must originate exclusively from pre-registered, whitelisted static public IP addresses.
3. **SEBI Suspended Agri-Commodity Filter**: Contracts suspended by SEBI under Essential Commodities directives (e.g., periodic suspensions on specific pulses, oilseeds, or wheat/paddy) must be automatically excluded from advisory, POTD, and order workflows.

---

## 5. Advisory, Pricing & Incident Escalation

- **Advisor Certification**: Advisors issuing or explaining MCX/NCDEX commodity derivatives recommendations must hold valid **NISM Series-XVI: Commodity Derivatives** certification.
- **Zero-Synthetic Pricing**: Commodity futures/options pricing must bind directly to live Upstox `MCX_FO` or Angel One `ncx_fo` feeds; theoretical option chains must be clearly labeled indicative.
- **Delivery-Default / Margin-Call Escalation**: Any client position approaching tender period within `T−3` days triggers automated high-priority alerts and escalation to the Risk Management Desk.
- **Suspicious Activity**: Circular trading, synchronized trades in illiquid commodity contracts, or sudden OI concentration must be escalated to the Principal Officer under `SOP_AML_PMLA_AND_SANCTIONS_SCREENING.md`.
