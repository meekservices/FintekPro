# FintekPro Policy & Standard Operating Procedure: Interest Rate Derivatives (IRD / IRF)

**Document ID**: `FINTEK-POL-SOP-IRD-2026-01`  
**Effective Date**: November 30, 2026  
**Owner**: Chief Compliance Officer & Fixed-Income Risk Desk (FintekPro Financial Services LLP)  
**Statutory Jurisdiction**: Reserve Bank of India (RBI — Rupee Interest Rate Derivatives Directions), SEBI (Interest Rate Futures & Options Framework), Clearing Corporation Norms (NCL / ICCL), and NISM Series-I / Fixed-Income Suitability Standards

---

## 1. Purpose & Regulatory Scope

This Policy and Standard Operating Procedure (SOP) governs all advisory, duration-hedging analytics, order routing, and risk-monitoring operations on FintekPro for **Exchange-Traded Interest Rate Derivatives (IRD / IRF)** on **NSE CDS (`NCD_FO`)** and **BSE CDS (`BCD_FO`)**, routed via **Upstox** (`upstoxAdapter`).

This policy is **strictly separate** from Currency Derivatives (`FINTEK-POL-SOP-CDS-2026-01`) because Rupee Interest Rate Derivatives are **NOT subject to RBI FEMA FX underlying exposure declarations**. Separating them ensures bond, G-Sec, and debt-portfolio hedgers are not erroneously blocked by FX compliance gates.

---

## 2. Covered Instruments & Contract Specifications

- **10-Year / Benchmark G-Sec Interest Rate Futures (`FUTIRT`)**: e.g., `654GS2032` (Notional ₹2,00,000 face value per lot; quoted in clean price ₹ per ₹100 face value; tick size `₹0.0025`).
- **91-Day Government of India Treasury Bill Futures (`91DTB`)**: Notional ₹2,00,000 face value per lot; cash-settled against RBI T-Bill cut-off yield.
- **Interest Rate Options (`OPTIRT`) & MIBOR/OIS Linked Contracts**: Where listed on `NCD_FO` / `BCD_FO`.
- **Trading Hours**: `09:00 AM – 05:00 PM IST` on exchange business days.
- **Settlement**: Cash-settled (or exchange-notified physical delivery where applicable for G-Sec contracts) against FBIL / CCIL / RBI benchmark prices on the last Thursday of the expiry month.

---

## 3. Mandatory Pre-Trade Compliance & SOP Gates

Every Interest Rate Derivatives order (`POST /api/currency-derivatives/orders` with `assetClass: "INTEREST_RATE_DERIVATIVES"`) must pass **all 5 gates**:

1. **Gate 1 — Enhanced KYC (Level 2)**: Client must hold verified Level 2 KYC (`requireLevel2` middleware).
2. **Gate 2 — Exemption from FX Exposure Declaration**: IRD orders bypass `EXPOSURE_DECLARATION_REQUIRED` (no FEMA FX attestation required).
3. **Gate 3 — Broker Segment Activation**: `upstoxAdapter.verifyCdsSegmentEnabled` verifies `NCD_FO` / `BCD_FO` segment activation on the client's Upstox profile.
4. **Gate 4 — Contract Master & Lot-Size Integrity**: Order quantity must be a positive integer multiple of `derivative_contracts.lot_size` (`validateCdsLotSize`).
5. **Gate 5 — Client-Level Position & Concentration Limits**:
   - Client-level open interest in G-Sec / T-Bill IRF must not exceed **SEBI limits: 3% of total Open Interest or ₹200 Crore** (whichever is higher) per underlying, enforced pre-trade by `validateCdsComplianceRules`.
   - Every order is logged immutably via `orderAuditHook` with 7-year WORM retention.

---

## 4. Valuation, Yield (YTM) & DV01 Hedging Governance

- **Deterministic Yield & DV01 Engine (`CDS_IRD_ENGINE_v1.0.0`)**:
  - `calculateIrdHedge` converts G-Sec clean price to **Implied Yield (YTM %)** via canonical Newton-Raphson semi-annual bond pricing (or annualized discount yield for `91DTB`), computes **Portfolio DV01** and **1-Lot IRF DV01** (₹2,00,000 face value), and outputs `recommendedShortLots` with `engine_version`, `calculation_timestamp`, `inputs_used`, `formula_applied`, and `intermediate_steps`.
- **Suitability & Risk Disclosure**:
  - Clients using IRD for bond/debt portfolio hedging must be shown basis risk (yield-curve non-parallel shifts) and MTM liquidity risk disclosures.
  - Advisors/agents recommending IRD strategies must hold valid **NISM Series-I** or Debt/Fixed-Income advisory accreditation.
- **FASP-AI Non-Autonomy**: AI Pick of the Day (`CurrencyIrdStrategy`) and DV01 hedge recommendations are strictly decision-support; final order submission always requires explicit user confirmation.

---

## 5. Exception Handling & Reconciliation

- **Market Hours Outside 09:00–17:00 IST**: Reject non-AMO orders or flag `isAmo: true` per exchange session rules.
- **Position Limit Breach**: Reject with `IRD_POSITION_LIMIT_EXCEEDED` and log to Compliance audit trail.
- **Daily MTM Reconciliation**: Open IRF positions are synced via `GET /api/currency-derivatives/positions` and reconciled against Upstox daily MTM.
