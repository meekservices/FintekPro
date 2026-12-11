# FintekPro Policy & Standard Operating Procedure: Exchange-Traded Currency Derivatives (CDS / ETCD)

**Document ID**: `FINTEK-POL-SOP-CDS-2026-01`  
**Effective Date**: November 30, 2026 (Revised December 10, 2026)  
**Owner**: Chief Compliance Officer & Risk Management Desk (FintekPro Financial Services LLP)  
**Statutory Jurisdiction**: Reserve Bank of India (RBI — Foreign Exchange Management (Foreign Exchange Derivative Contracts) Directions, A.P. (DIR Series) Circular No. 25 dated Oct 10, 2026 & Circular No. 30 dated Dec 3, 2026), SEBI (Circular `HO/(561)2026-MRD-POD2/I/25177/2026` dated Nov 5, 2026 & Currency Derivatives Segment Framework), FEMA 1999, PMLA 2002, and NISM Series-I (Currency Derivatives)

---

## 1. Purpose & Regulatory Scope

This Policy and Standard Operating Procedure (SOP) governs all advisory, analytics, order routing, and risk-monitoring operations on FintekPro for **Exchange-Traded Currency Derivatives (ETCD)** on **NSE CDS (`NCD_FO`)** and **BSE CDS (`BCD_FO`)**, routed via **Upstox** (`upstoxAdapter`).

This policy is **strictly separate** from:
- **Interest Rate Derivatives (`FINTEK-POL-SOP-IRD-2026-01`)** — Rupee IRDs are not governed by RBI FEMA FX underlying exposure mandates.
- **Currency Spot / Retail Forex (`FINTEK-POL-SOP-FX-SPOT-2026-01`)** — Retail spot/OTC/CFD forex trading via unauthorized platforms is strictly prohibited under FEMA §3(a).

---

## 2. Covered Instruments & Contract Specifications

- **Currency Futures (`FUTCUR`) & Options (`OPTCUR`)**:
  - **INR Pairs**: `USDINR`, `EURINR`, `GBPINR`, `JPYINR` (tick size `₹0.0025`, lot unit `1,000` USD/EUR/GBP or `1,00,000` JPY).
  - **Cross-Currency Pairs**: `EURUSD`, `GBPUSD`, `USDJPY` (where enabled by exchange/broker).
- **Trading Hours**: `09:00 AM – 05:00 PM IST` on exchange business days (separate from Equity F&O 3:30 PM close). Orders submitted outside market hours must be flagged `isAmo: true` or blocked unless AMO is supported.
- **Final Settlement**: Cash-settled in INR against the **Financial Benchmarks India Pvt. Ltd. (FBIL)** 12:30 PM reference rate on the last working day of the expiry month (T-2 working days).

---

## 3. Mandatory Pre-Trade Compliance & SOP Gates

Every Currency Derivatives order (`POST /api/currency-derivatives/orders`) must pass **all 6 gates** before routing to Upstox:

1. **Gate 1 — Enhanced KYC (Level 2)**: Client must hold verified Level 2 KYC (`requireLevel2` middleware).
2. **Gate 2 — RBI / FEMA Underlying FX Exposure Declaration (INR Pairs)**:
   - Under RBI's ETCD framework, residents trading INR-paired currency derivatives (`USDINR`, `EURINR`, `GBPINR`, `JPYINR`) must maintain a valid **contracted or prospective underlying FX exposure** (or permitted hedging exemption).
   - FintekPro records the client's signed attestation (`CONTRACTED`, `PROSPECTIVE`, or `HEDGING_EXEMPT`), purpose, and declared USD limit in `sebiRiskAuditLogs` (`action: "RBI_FEMA_EXPOSURE_DECLARATION"`).
   - Orders for `CURRENCY_DERIVATIVES` are **blocked** with `EXPOSURE_DECLARATION_REQUIRED` until an active declaration is on file.
   - **Documentary Proof Threshold (Oct/Nov 2026 RBI–SEBI Circulars)**: Per RBI A.P. (DIR Series) Circular No. 25 (Oct 10, 2026) and SEBI Circular `HO/(561)2026-MRD-POD2/I/25177/2026` (Nov 5, 2026), the unhedged/no-documentary-proof combined limit across **all INR currency pairs and all recognized stock exchanges** is **USD 5 Million equivalent** (slashed from USD 100 Million). Positions above USD 5 Million require substantiated `CONTRACTED` or `HEDGING_EXEMPT` underlying exposure with documentary proof (import/export invoices, ECB/loan schedules, or eligible FPI debt/equity holdings) verified by Compliance; otherwise orders are blocked with `DOCUMENTARY_EXPOSURE_PROOF_REQUIRED`.
   - **Ban on Rebooking Cancelled Contracts & FERR**: Users are prohibited from rebooking cancelled INR FX derivative contracts (normal rollovers upon maturity remain permitted). For OTC/AD-bank hedges of current-account FX purchases, RBI's **20% Foreign Exchange Risk Reserve (FERR)** applies to ADs across all notional amounts for non-MSE users, with **Micro & Small Enterprises (MSEs) exempt** per RBI A.P. (DIR Series) Circular No. 30 (Dec 3, 2026).
3. **Gate 3 — Broker Segment Activation**: `upstoxAdapter.verifyCdsSegmentEnabled` verifies `NCD_FO` / `BCD_FO` activation on the client's Upstox profile (`/user/profile`).
4. **Gate 4 — Contract Master & Lot-Size Integrity**: Order quantity must be an exact positive integer multiple of `derivative_contracts.lot_size` (`validateCdsLotSize`).
5. **Gate 5 — Client-Level Position & Notional Limit**:
   - Single-order / open client position must not breach SEBI/Exchange client-level limits (**6% of total Open Interest or USD 10 Million**, whichever is higher, per exchange for `USDINR`; **USD 5 Million** equivalent for `EURINR`/`GBPINR`/`JPYINR`), enforced pre-trade by `validateCdsIrdComplianceRules` (which converts non-USD pairs to USD equivalent via the live `USDINR` benchmark).
6. **Gate 6 — Pre-Trade Margin & Immutable Audit**:
   - Deterministic SPAN + Exposure + Statutory Charges estimate (`CDS_IRD_ENGINE_v1.0.0`) must be surfaced to the client before confirmation.
   - Every order event is logged immutably via `orderAuditHook` with 7-year WORM retention.

---

## 4. Advisory, Pricing & Data Governance

- **Advisor Certification**: Only advisors/agents holding a valid **NISM Series-I: Currency Derivatives** certification may issue or explain Currency Derivatives recommendations.
- **Zero-Synthetic Rate Rule**: Per `DATA_CORRECTNESS_POLICY.md`, spot/reference rates must bind directly to live Upstox `NCD_FO`/`BCD_FO` feeds and official **FBIL** reference rates. Arbitrary cross-rate multipliers are prohibited.
- **Option Chain & Greeks**: Theoretical option pricing and Greeks (`Delta`, `Gamma`, `Theta`, `Vega`) use canonical **Black-76** (`computeBlack76Greeks`) and must label indicative chains clearly when live `OPTCUR` ticks are unavailable.
- **FASP-AI Non-Autonomy**: AI Pick of the Day (`CurrencyIrdStrategy`) is strictly decision-support; autonomous execution is prohibited.

---

## 5. Exception Handling & Incident Escalation

- **CDS Segment Disabled**: Reject immediately with `CDS_SEGMENT_NOT_ENABLED` and instruct user to activate NSE/BSE CDS on Upstox.
- **Missing Exposure Declaration**: Reject with `EXPOSURE_DECLARATION_REQUIRED` and present the RBI/FEMA declaration modal.
- **Suspicious Structuring / Limit Breach**: Escalate to the Principal Officer under `SOP_AML_PMLA_AND_SANCTIONS_SCREENING.md`.
