# FintekPro Policy & Standard Operating Procedure: Equity Cash, Delivery, Intraday & MTF Trading (NSE & BSE)

**Document ID**: `FINTEK-POL-SOP-EQ-2026-01`  
**Effective Date**: December 10, 2026  
**Owner**: Chief Compliance Officer & Equity Risk Desk (FintekPro Financial Services LLP)  
**Statutory Jurisdiction**: Securities and Exchange Board of India (SEBI — Stock Brokers Regulations, T+1 / Optional T+0 Settlement Framework, Peak Margin & Upfront Margin Norms, Margin Trading Facility (MTF) Circulars, ASM/GSM/ESM Surveillance Directions, DDPI/eDIS Rules), NSE & BSE Capital Market Segment Bye-Laws, Income Tax Act 1961 (Budget 2026 STT & §§111A/112A), PMLA 2002, and NISM Series-X-A/X-B / XV

---

## 1. Purpose & Regulatory Scope

This Policy and Standard Operating Procedure (SOP) governs all advisory, research, basket rebalancing, order routing, and post-trade risk controls on FintekPro for **Listed Equity Cash, ETFs, REITs, InvITs, and Sovereign Gold Bonds (SGBs)** traded on **NSE (`NSE_EQ`)** and **BSE (`BSE_EQ`)**, routed through licensed partner brokers (**Upstox API v3**, **Smallcase Gateway**, and empanelled execution brokers).

This policy complements:
- **Equity Derivatives (F&O)**: `ai-policy/sop_derivative_trading_audit_standards.md`
- **Client & Proprietary Algo Trading**: `POLICY_AND_SOP_CLIENT_ALGO_TRADING.md` & `POLICY_AND_SOP_PROPRIETARY_ALGO_TRADING.md`
- **Partner Broker & API Governance**: `SOP_PARTNER_BROKER_AND_API_INTEGRATIONS.md`

---

## 2. Covered Instruments, Sessions & Settlement

- **Instruments**: NSE/BSE Listed Equity Shares (EQ / BE / T2T), ETFs, REITs, InvITs, and listed SGBs.
- **Trading Sessions (IST)**:
  - Pre-Open Call Auction: `09:00 – 09:15 AM`
  - Normal Continuous Market: `09:15 AM – 03:30 PM`
  - Closing Session: `03:40 – 04:00 PM` (orders outside hours require explicit AMO handling).
- **Settlement Cycle**:
  - Standard **T+1 rolling settlement** via NCL / ICCL directly into the client's segregated NSDL/CDSL demat account (strict SEBI anti-pooling — FintekPro never holds client funds or securities).
  - **Optional T+0 Settlement** (`09:15 AM – 01:30 PM IST`) where enabled by exchange and executing broker on eligible scrips.
- **Statutory Tax & Levies (2026)**:
  - **STT**: Delivery Equity `0.1%` (both buy & sell); Intraday Equity `0.025%` (sell side).
  - **Capital Gains**: STCG (§111A, ≤12 months) `20%`; LTCG (§112A, >12 months) `12.5%` above ₹1,25,000 annual exemption.

---

## 3. Mandatory Pre-Trade Compliance & SOP Gates

Every NSE/BSE Equity Cash order routed via FintekPro must clear **all 7 gates**:

1. **Gate 1 — KYC & Demat Verification**: Verified KYC and active linked client demat account (NSDL/CDSL) with broker-side segment activation (`NSE_EQ` / `BSE_EQ`).
2. **Gate 2 — Upfront & Peak Margin Compliance**:
   - Delivery orders require 100% upfront cash/collateral (minimum 20% VaR+ELM upfront per SEBI peak-margin norms).
   - Intraday (`I` / MIS) orders are restricted to approved liquid scrips and automatically squared off prior to broker cut-off (`~03:15 PM IST`).
3. **Gate 3 — Surveillance & Trade-to-Trade (T2T) Guardrails**:
   - Scrips under **ASM (Additional Surveillance Measure)**, **GSM (Graded Surveillance Measure)**, **ESM (Enhanced Surveillance Measure)**, or **T2T (`BE` / `T` series)** must surface prominent risk warnings, block intraday leverage, and require 100% delivery margin.
   - Orders breaching exchange Upper/Lower Circuit (UC/LC) price bands or tick-size increments (`₹0.05` / exchange-notified `₹0.01` sub-₹250 bands) are rejected pre-trade.
4. **Gate 4 — Market Price Protection (MPP) & Fat-Finger Checks**:
   - Naked market orders on illiquid/low-ADTV scrips are blocked or converted to MPP-protected limit orders (`Upstox v3` MPP).
   - Single-order value and quantity checks enforce client risk-profile caps and ADTV slippage thresholds.
5. **Gate 5 — Sell Authorization (DDPI / CDSL TPIN eDIS)**:
   - Delivery sell orders require valid **DDPI (Demat Debit and Pledge Instruction)** or active **CDSL/NSDL eDIS TPIN** authorization at the executing broker; unauthorized short-selling of non-SLBM delivery holdings is blocked.
6. **Gate 6 — Margin Trading Facility (MTF) & Pledge Governance**:
   - MTF orders are permitted only on SEBI Group-1 eligible scrips via broker-native MTF pledge (OTP-authenticated CDSL/NSDL pledge) with mandatory upfront disclosure of interest rate, maintenance margin, and auto-square-off triggers.
7. **Gate 7 — Immutable Audit & FASP-AI Non-Autonomy**:
   - AI Pick of the Day (POTD) and Model Portfolio rebalance recommendations are strictly **Decision Support** — final execution requires explicit user confirmation (or RIA/PMS mandate under Track B).
   - Every order lifecycle event is recorded in `orderAuditHook` with 7-year WORM retention and structured logging.

---

## 4. Advisory, Pricing & Data Governance

- **Live Exchange Data Mandate**: Per `DATA_CORRECTNESS_POLICY.md`, equity quotes, corporate actions, and circuit bands must bind to licensed NSE/BSE feeds (Upstox API v3 / verified bhavcopy fallback). Synthetic prices are prohibited.
- **Advisor Qualification**: Equity advisory and research recommendations must be overseen by SEBI-registered RIAs (NISM Series-X-A & X-B) or RAs (NISM Series-XV), with mandatory conflict-of-interest and market-volatility disclosures.
- **Corporate Action Adjustments**: Pre-market corporate actions (splits, bonuses, dividends, mergers, delistings) must be synced prior to `09:00 AM IST` before POTD or portfolio rebalancing runs.

---

## 5. Exception Handling & Incident Escalation

- **Broker / Exchange Outage**: Trigger circuit breaker and graceful degradation (fail closed on execution; retain read-only portfolio view with timestamped stale-data banner).
- **Short Delivery / Auction Risk**: Alert client immediately on intraday-to-delivery shortfall or T2T/auction exposure.
- **Unusual Order / Wash-Trade / Spoofing Pattern**: Escalate to the Principal Officer under `SOP_AML_PMLA_AND_SANCTIONS_SCREENING.md` and `RISK_POLICY.md`.
