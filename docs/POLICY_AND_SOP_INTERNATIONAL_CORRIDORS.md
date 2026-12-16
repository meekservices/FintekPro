# Policy & SOP: International Corridors Governance (US, UK, EU, Singapore, UAE)

**Document ID:** `FINTEKPRO-POL-INTL-001`  
**Version:** `1.0.0`  
**Covered Jurisdictions:** `US` · `GB` · `EU` · `SG` · `AE` (complementing India `docs/COMPLIANCE_POLICY.md` and GIFT City `docs/POLICY_AND_SOP_GIFT_CITY_IFSC_INBOUND_OUTBOUND.md`)  
**Compliance Standard:** FintekPro GCR v1.0 · FASP-AI v1.0 · SOC 2 Type II · ISO 27001  

---

## 1. Unified Global Governance Principles

All international operations on FintekPro are governed by **executable Country Policy Bundles** (`server/core/governance/country-policy-engine.ts`) and **3-Tier Autonomous SOPs** (`server/core/governance/autonomous-sop-runner.ts`):
- **Tier 0 (Autonomous):** FX/market failover, reconciliation, WORM audit verification, incident SLA timers, country kill-switches.
- **Tier 1 (Maker-Checker 4-Eyes):** Regulatory amendments, policy bundle promotions, AML SAR/STR filings, high-value settlements.
- **Tier 2 (Human Required):** Real-money client trade execution, statutory tax filings, client asset disbursement.

---

## 2. United States (`US`) — SEC · FINRA · FinCEN · IRS

### 2.1 Policy Controls
- **Advisory Standard (SEC Reg BI & Form ADV):** Every investment recommendation must satisfy Best Interest suitability (`risk_profile`, `investment_horizon`, `user_segment`) with transparent fee/conflict disclosure and zero deterministic return promises.
- **KYC / AML / Sanctions:** FinCEN Customer Identification Program (CIP), mandatory W-9 (US persons) or W-8BEN / W-8BEN-E (non-US persons), and fail-closed **OFAC SDN + FinCEN** screening.
- **Tax & Reporting:** 30-day IRS **Wash-Sale Rule** tracking in tax-loss harvesting, Form 1099-B/DIV/INT generation, FATCA Form 8938, and FBAR (FinCEN 114) decision support.
- **Custody & Rails:** SIPC-insured partner broker custody (e.g., Alpaca Broker / IBKR), ACH / FedNow / Wire funding via Plaid.
- **Incident SLA:** SEC Form 8-K materiality (4 business days / 96h) and SEC Reg S-P customer breach notification (≤ 30 days).
- **Data Residency & Retention:** `us-east1` / `us-central1`; 7-year immutable WORM retention (SEC Rule 17a-4).

---

## 3. United Kingdom (`GB`) — FCA · HMT OFSI · ICO

### 3.1 Policy Controls
- **FCA Consumer Duty:** Mandatory fair-value assessment, target-market definition, clear risk warnings ("Capital at risk"), and anti-sludge frictionless cancellation/redemption flows.
- **Client Money Safeguarding (CASS):** Strict segregation of client funds in FCA-authorized custodian/safeguarding accounts backed by daily Double-Entry Ledger reconciliation.
- **KYC / AML / Sanctions:** FCA Money Laundering Regulations (MLR), PEP/EDD checks, and fail-closed **HMT OFSI + UN + OFAC** sanctions screening.
- **Tax & Rails:** UK Capital Gains Tax (CGT) & ISA wrapper awareness; Faster Payments (FPS), CHAPS, SWIFT, Stripe/Wise rails.
- **Incident SLA:** UK GDPR / ICO **72-hour** personal data breach reporting + FCA Principle 11 material operational incident notification.
- **Data Residency & Retention:** `europe-west2` (London); 7-year immutable retention.

---

## 4. European Union (`EU`) — ESMA (MiFID II) · EBA · DORA · GDPR

### 4.1 Policy Controls
- **MiFID II & PRIIPs:** Mandatory suitability & appropriateness questionnaires before product access, Key Information Document (PRIIPs KID) delivery prior to order confirmation, and ex-ante/ex-post cost & charges disclosure (including FX spread in bps).
- **DORA (Digital Operational Resilience Act):**
  - Continuous ICT third-party concentration risk tracking, automated circuit breakers, quarterly DR failover drills (**RPO < 5 min / RTO < 15 min**).
  - Major ICT incident classification and initial regulatory notification within **24 hours** (intermediate report 72h, final report 1 month).
- **GDPR & Strict LLM Data Residency:**
  - Storage and AI/LLM inference strictly pinned to EU regions (`europe-west4` / `europe-west3`) — enforced programmatically by `CountryPolicyEngine` (`LLM_RESIDENCY_VIOLATION` hard-block).
  - **72-hour** supervisory authority breach reporting SLA.
  - Automated DSAR export and right-to-erasure anonymization balancing GDPR Art. 17 against AMLD6 7-year statutory retention.
- **Sanctions & Rails:** Fail-closed **EU Financial Sanctions Database (FSD) + UN + OFAC**; SEPA / SEPA Instant / SWIFT rails.

---

## 5. Singapore (`SG`) — MAS · PDPC

### 5.1 Policy Controls
- **MAS Technology Risk Management (TRM) Guidelines:** Mandatory MFA/WebAuthn for privileged and trading access, Cloud KMS envelope encryption with 90-day key rotation, WORM hash-chained audit logs, and annual penetration testing.
- **MAS Notice 626 (AML/CFT) & Accredited Investor Regime:** Mandatory opt-in verification for Accredited Investor status (net personal assets > SGD 2M or annual income > SGD 300k), UBO verification, and fail-closed **MAS + UN + OFAC** sanctions screening.
- **Privacy & Incident SLA:** PDPC **72-hour** notifiable data breach reporting + MAS **1-hour** initial notice for severe system/cyber incidents affecting critical financial services.
- **Data Residency & Rails:** `asia-southeast1` (Singapore); FAST, PayNow, SWIFT, Wise rails; 7-year retention.

---

## 6. United Arab Emirates (`AE`) — DFSA · ADGM FSRA · SCA · UAE EOCN

### 6.1 Policy Controls
- **Client Classification:** Mandatory DFSA / ADGM FSRA classification (`Retail Client` vs `Professional Client` vs `Market Counterparty`) prior to structured/alternative product access.
- **Language & RTL Parity:** Full Arabic (`ar-AE`) right-to-left (`dir="rtl"`) UI and risk-disclosure parity enforced via `LocaleCurrencyContext` and `JurisdictionRegistry`.
- **Sanctions & Optional Sharia Screening:** Fail-closed **UAE Executive Office for Control & Non-Proliferation (EOCN) + UN + OFAC + EU** screening; optional AAOIFI Sharia-compliance portfolio screening filter.
- **Privacy & Incident SLA:** UAE PDPL / DFSA **72-hour** data breach notification SLA.
- **Data Residency & Rails:** `me-central1` / `me-central2`; UAEFTS, SWIFT, Stripe/Wise rails; 7-year retention.

---

## 7. Autonomous Country Kill-Switch & Audit Evidence SOP

1. **Continuous Self-Audit:** `CountryComplianceAuditor` evaluates all 7 corridors across 8 mandatory controls (Policy Hash, Operational Mode, Fail-Closed Sanctions, WORM Chain, RLS Isolation, Envelope KMS, Dedicated SOP Pack, Incident SLA) and produces a SHA-256 hash-sealed Audit Evidence Pack.
2. **Automatic Degradation:** If any Tier-0 critical control fails for a jurisdiction (e.g., sanctions provider outage, overdue critical regulatory patch, or reconciliation break), `AutonomousSopRunner` downgrades *only that jurisdiction* to `ADVISORY_ONLY` without interrupting other countries.
