# FintekPro Regulatory Compliance Policy (RCP v1.2)

**Standard Version**: RCP-1.2.0  
**Effective Date**: December 25, 2026 (Original: October 2026; Updated November & December 2026)  
**Governing Authority**: FintekPro Legal, Regulatory & Compliance Council  
**Statutory Jurisdiction**: SEBI (Securities and Exchange Board of India), RBI (Reserve Bank of India), CBDT / Income Tax Department, DPDP Act 2023, MeitY, FIU-IND (Financial Intelligence Unit / PMLA), IRDAI, PFRDA, AMFI, and CERT-In

---

## 1. Regulatory Scope & Executive Mandate

FintekPro operates as a unified financial technology and advisory platform powering SEBI-registered Investment Advisers (RIAs), Research Analysts (RAs), Chartered Accountants (CAs), and Mutual Fund Distributors (MFDs).

The **FintekPro Regulatory Compliance Policy** establishes enforceable operational, engineering, and data standards to guarantee 100% perpetual audit compliance across all governing authorities:
1. **SEBI (Mutual Funds) Regulations, 1996** and **AMFI Code of Conduct**.
2. **SEBI (Portfolio Managers) Regulations, 2020** (including Regulation 23(2) statutory ₹50L minimums).
3. **SEBI (Alternative Investment Funds) Regulations, 2012** (including Regulation 10(c) statutory ₹1Cr minimums & AI Framework).
4. **SEBI (Investment Advisers) Regulations, 2013** (including 2020 Amendments and Regulation 22 segregation).
5. **SEBI (Research Analysts) Regulations, 2014**.
6. **Income Tax Act, 1961** (Sections 111A, 112, 112A, 55(2)(ac), 206C(1G), and CBDT circulars).
7. **Prevention of Money Laundering Act, 2002 (PMLA)** and FIU-IND circulars.
8. **RBI Foreign Exchange Management Act, 1999 (FEMA)**, Liberalised Remittance Scheme (LRS), and Digital Lending Guidelines (DLG).
9. **Digital Personal Data Protection Act, 2023 (DPDP Act)** and MeitY AI Directives.
10. **CERT-In Cyber Security Directions** and SEBI Cyber Security and Cyber Resilience Framework (CSCRF).

### 1.1 Category-Specific & Multi-Regulator Operating Procedures (SOPs)

Because product classes and regulatory jurisdictions operate under distinct statutory rules, operational execution across FintekPro is governed by dedicated Standard Operating Procedures:

#### A. Product & Asset Class Operational SOPs
- **Financial Product Distribution Master Policy**: [`DISTRIBUTION_POLICY.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/DISTRIBUTION_POLICY.md) (Commercial distribution of Regular Plans, corporate bonds/OBPP, insurance, fixed deposits; SEBI IA Reg 22 Chinese wall, 100% trail payouts, pre-trade TER disclosures, zero-rebating, zero-commission-bias AI).
- **Financial Product Distribution Desk SOP**: [`SOP_FINANCIAL_PRODUCT_DISTRIBUTION.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/SOP_FINANCIAL_PRODUCT_DISTRIBUTION.md) (Partner & sub-broker NISM-V-A onboarding, AMFI active ARN checks, advisory vs distribution segregation pre-trade gate, trail reconciliation, TDS 194H, SCORES redressal).
- **Mutual Funds & SIF Operating Policy**: [`SOP_MUTUAL_FUNDS.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/SOP_MUTUAL_FUNDS.md) (Pooled AMC trust units, universal fund realization NAV cut-offs, SEBI SIF ₹10L framework, liquidity stress testing, EOP Category 1/2 governance, anti-cash drag guardrails).
- **Universal Model Portfolio Performance & Alpha Monitoring Policy**: [`SOP_MODEL_PORTFOLIO_MONITORING.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/SOP_MODEL_PORTFOLIO_MONITORING.md) (Universal daily performance and alpha monitoring across all 40 model portfolios [Equity, Debt, Hybrid, Thematic, SIF, PMS, AIF], blended and TRI benchmark deviation alerts, SEBI categorization compliance, Sharpe/drawdown breach detection, `monitorAllModelPortfolios()` cron enforcement).
- **PMS Operating Policy**: [`SOP_PMS_OPERATIONS.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/SOP_PMS_OPERATIONS.md) (Statutory ₹50 Lakhs floor, segregated client demat custody via Upstox, APMI standardized TWRR audits, mandatory 48-hr Form C disclosure delivery, High-Water Mark performance fees, ADTV slippage limits).
- **AIF Operating Policy**: [`SOP_AIF_OPERATIONS.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/SOP_AIF_OPERATIONS.md) (Statutory ₹1 Crore floor, Accredited Investor certification, mandatory NSDL/CDSL unit dematerialization, leverage ceilings [0% Cat I/II, 200% Cat III], direct plan fee unbundling, 4-tier distribution waterfall).
- **Equity Cash, Delivery, Intraday & MTF Trading Policy & SOP (NSE & BSE)**: [`POLICY_AND_SOP_EQUITY_CASH_NSE_BSE.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/POLICY_AND_SOP_EQUITY_CASH_NSE_BSE.md) (FINTEK-POL-SOP-EQ-2026-01: NSE/BSE `NSE_EQ`/`BSE_EQ` T+1/optional T+0 settlement, 7 pre-trade gates, ASM/GSM/ESM & T2T guardrails, DDPI/eDIS sell auth, MTF pledge rules, Budget 2026 STT & §§111A/112A).
- **Derivative Trading Compliance SOP (NSE/BSE Equity F&O)**: [`sop_derivative_trading_audit_standards.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/ai-policy/sop_derivative_trading_audit_standards.md) (SEBI index derivatives framework, weekly expiry restrictions, +2% expiry day ELM surcharge, 9-gate pre-trade compliance, canonical Black-76 Greeks).
- **Commodity Derivatives Trading & Analytics Policy & SOP (MCX & NCDEX)**: [`POLICY_AND_SOP_COMMODITY_DERIVATIVES_MCX_NCDEX.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/POLICY_AND_SOP_COMMODITY_DERIVATIVES_MCX_NCDEX.md) (FINTEK-POL-SOP-COMM-DERIV-2026-01: MCX `MCX_FO` Upstox execution vs. NCDEX `ncx_fo` Angel One read-only analytics, T−5 tender-period square-off & physical delivery avoidance, CTT rules, SEBI static IP & suspended-agri filters, NISM Series-XVI advisor gate).
- **Exchange-Traded Currency Derivatives (CDS / ETCD) Policy & SOP**: [`POLICY_AND_SOP_CURRENCY_DERIVATIVES.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/POLICY_AND_SOP_CURRENCY_DERIVATIVES.md) (FINTEK-POL-SOP-CDS-2026-01: RBI Oct/Dec 2026 & SEBI Nov 2026 ETCD rules, USD 5M combined unhedged/documentary-proof threshold, ban on rebooking cancelled INR contracts, 20% FERR with MSE exemption, FBIL reference rate binding, 09:00–17:00 IST trading hours, NISM Series-I advisor gate).
- **Interest Rate Derivatives (IRD / IRF) Policy & SOP**: [`POLICY_AND_SOP_INTEREST_RATE_DERIVATIVES.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/POLICY_AND_SOP_INTEREST_RATE_DERIVATIVES.md) (FINTEK-POL-SOP-IRD-2026-01: RBI Rupee IRD & SEBI IRF framework, FX exposure exemption, ₹200 Cr client position limit, clean-price YTM & DV01 hedge governance, ₹2,00,000 face-value lot rules).
- **Currency Spot & Retail Foreign Exchange Controls Policy & SOP**: [`POLICY_AND_SOP_CURRENCY_SPOT.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/POLICY_AND_SOP_CURRENCY_SPOT.md) (FINTEK-POL-SOP-FX-SPOT-2026-01: FEMA §3(a)/§13 prohibition on retail spot/OTC/CFD forex, RBI Alert List screening, LRS Schedule III margin-FX ban, read-only display FX vs. AD Cat-I bank-routed LRS boundaries).
- **Proprietary Algorithmic Trading Policy (Self-Account)**: [`POLICY_AND_SOP_PROPRIETARY_ALGO_TRADING.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/POLICY_AND_SOP_PROPRIETARY_ALGO_TRADING.md) (FINTEK-POL-PRO-ALGO-2026-01: Proprietary trading on balance sheet capital of FintekPro Financial Services LLP, strict Chinese Wall / information barrier, anti-front-running restricted lists, Order-to-Trade Ratio limits, VaR & MTM loss boundaries, Exchange Strategy Algo IDs, annual CISA audit).
- **Client-Facing Algorithmic Trading Policy (Portal Users)**: [`POLICY_AND_SOP_CLIENT_ALGO_TRADING.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/POLICY_AND_SOP_CLIENT_ALGO_TRADING.md) (FINTEK-POL-CLI-ALGO-2026-01: Extending algo facilities to portal users, SEBI anti-pooling in client segregated demat accounts via broker APIs, Track A non-discretionary 1-click biometric rebalance for Retail/RIA vs Track B discretionary sweeps for PMS $\ge$ ₹50L, 9-gate pre-trade RMS, voluntary 12-hr cooling-off kill switch, 7-year WORM audit).

#### B. Regulatory & Technological Infrastructure SOPs
- **Commercial Website Operations, Fee Collection & Multi-Regulator Billing Policy & SOP**: [`POLICY_AND_SOP_WEBSITE_COMMERCIAL_FEE_COLLECTION.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/POLICY_AND_SOP_WEBSITE_COMMERCIAL_FEE_COLLECTION.md) (FINTEK-POL-SOP-COMM-FEES-2026-01: 100% adherence zero-exception mandate across SEBI fee caps, CeFCoM mechanism, RBI PA/PG and 24-hr pre-debit e-mandates, CCPA Dark Patterns 2023 anti-drip pricing, E-Commerce 2020 footer disclosures, DPDP Act 2023, and 18% GST tax invoicing).
- **Multi-Regulator AI Compliance Framework**: [`multi_regulator_ai_compliance_policy.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/ai-policy/multi_regulator_ai_compliance_policy.md) (Master compliance standard harmonizing SEBI, RBI, CBDT, DPDP Act 2023, MeitY, FIU-IND, IRDAI, PFRDA, AMFI, and CERT-In).
- **AI Advisory Governance & Model Risk SOP**: [`SOP_AI_ADVISORY_AND_MODEL_GOVERNANCE.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/SOP_AI_ADVISORY_AND_MODEL_GOVERNANCE.md) (SEBI AI/ML intermediary circular, model inventory Tiers 1–3, legal non-delegation, retail backtest marketing ban, 3.5σ drift fallback, Global Kill-Switch SOP).
- **Income Tax Statutory Amendment Ingestion SOP**: [`SOP_TAX_AMENDMENT_MANAGEMENT_AND_PATCHING.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/SOP_TAX_AMENDMENT_MANAGEMENT_AND_PATCHING.md) (Statutory tax rate resolution, grandfathering under Section 55(2)(ac), Section 111A/112A capital gains, dual authorization, CA portal sync).
- **DPDP Data Privacy & LLM Sanitization SOP**: [`SOP_DPDP_DATA_PRIVACY_AND_LLM_FIREWALL.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/SOP_DPDP_DATA_PRIVACY_AND_LLM_FIREWALL.md) (DPDP Act 2023, pre-prompt PII firewall stripping Aadhaar/PAN/Bank details before external LLMs, Zero Data Retention, client right to human review, MeitY AI watermarking).
- **RBI Digital Lending & MRM SOP**: [`SOP_RBI_DIGITAL_LENDING_AND_MRM.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/SOP_RBI_DIGITAL_LENDING_AND_MRM.md) (RBI Digital Lending Guidelines, strict device privacy banning contact/SMS harvesting, KFS generation, 3-day cooling-off window, direct borrower-to-RE loan disbursals, statutory LTV caps).
- **AML, PMLA & Sanctions Screening SOP**: [`SOP_AML_PMLA_AND_SANCTIONS_SCREENING.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/SOP_AML_PMLA_AND_SANCTIONS_SCREENING.md) (FIU-IND, automated AML anomaly detection, daily MHA UAPA / UNSC / PEP screening, human Principal Officer review before STR/CTR filings).
- **CERT-In Cyber Incident & Time Sync SOP**: [`SOP_CERTIN_CYBER_INCIDENT_AND_TIME_SYNC.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/SOP_CERTIN_CYBER_INCIDENT_AND_TIME_SYNC.md) (Mandatory 6-hour incident reporting window to CERT-In and SEBI, NPL/NIC NTP server time sync within ±50ms, 5–7 year sovereign in-country log retention).
- **Redis Infrastructure & Scalable Architecture Policy**: [`REDIS_ACTIVATION_AND_INFRASTRUCTURE_POLICY.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/REDIS_ACTIVATION_AND_INFRASTRUCTURE_POLICY.md) (Operational Tier 1 Redis acceleration with PostgreSQL 7-year WORM audit store for multi-pod Cloud Run consistency).
- **Third-Party Partner & Broker API Governance SOP**: [`SOP_PARTNER_BROKER_AND_API_INTEGRATIONS.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/SOP_PARTNER_BROKER_AND_API_INTEGRATIONS.md) (Standard operating procedures for Upstox API v2/v3, KFintech IRIS Hub, Alpaca Broker API, Smallcase Gateway, and Angel One SmartAPI NCDEX: token lifecycles, circuit breakers, self-healing fallbacks, FEMA LRS cash accounts, and CERT-In/SEBI audit logging).
- **Smallcase Gateway & Publisher Platform Policy & SOP**: [`POLICY_AND_SOP_SMALLCASE_GATEWAY_AND_PUBLISHER.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/POLICY_AND_SOP_SMALLCASE_GATEWAY_AND_PUBLISHER.md) (POL-SOP-SC-2026-01: Governed through CLARA AI copilot; multi-broker basket execution across 16+ brokers, RIA/RA publisher model rebalancing, Demat LAS lending guardrails, non-autonomous FASP-AI rules, and DPDP Act compliance).

> **Out-of-Perimeter Ring-Fenced Educational Platforms (Non-Regulated Scope)**:  
> Educational platforms **UpRank by FintekPro** (`https://uprank.fintekpro.com` — Continuing Education CE/CPE/CPD & professional certifications; standalone policy [`POLICY_AND_SOP_UPRANK_CONTINUING_EDUCATION.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro-Academy/docs/POLICY_AND_SOP_UPRANK_CONTINUING_EDUCATION.md)) and **Gurukul by FintekPro** (`https://gurukul.fintekpro.com` — K-12 & Beyond-12 academic platform under DPDP child-safety isolation) are **structurally ring-fenced outside FintekPro's regulated compliance perimeter** (see Section 9 below).

---

## 2. SEBI Investment Advisory Governance (IA Regulations 2013)

### 2.1 Fiduciary Duty & Segregation of Advisory vs. Distribution (Reg 15 & 22)
- **Fiduciary Primacy**: In all client engagements, the RIA operates strictly as a fiduciary. Recommendations must be driven purely by client suitability, not by product-level commercial incentives.
- **Direct Code / Zero Commission**: Advice rendered by fee-only RIAs must recommend **Direct Plans** for mutual funds and institutional share classes. Accepting commissions, kickbacks, or volume-based broker brokerage-sharing for advisory accounts is **strictly prohibited**.
- **Transparent Fee Schedules**: Advisory fees must comply with SEBI fee caps (either fixed cap $\le ₹1,25,000$ per annum per family or $\le 2.5\%$ AUA per annum). All fees must be billed via traceable banking channels.

### 2.2 Client Suitability & Annual Recertification (Reg 17)
- **Mandatory Assessment**: No investment proposal or model portfolio recommendation may be issued without a completed, verified Risk Profile recorded in [`risk-suitability-engine.ts`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/server/services/risk-suitability-engine.ts).
- **Hard Suitability Interceptor**: Any transaction where product risk level exceeds client risk profile is automatically blocked by [`suitability-gate.ts`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/server/middleware/suitability-gate.ts) with an HTTP 403 `SUITABILITY_BREACH`.
- **Annual Validity Limit**: Risk profiles automatically expire after **365 days**. The platform halts new advisory allocations until a fresh assessment is submitted.

### 2.3 Regulatory Disclosures & Conflict of Interest (Reg 19)
- **Mandatory Disclosure Header**: Every advisory dossier, proposal, and research note must disclose:
  - Affiliations with brokers, AMCs, custodians, or depository participants.
  - Personal material interest or holdings in recommended securities.
  - Mandatory disclaimer: *"Investment in securities market are subject to market risks. Read all scheme related documents carefully."*

---

## 3. Anti-Money Laundering (PMLA) & KYC/CKYC Standards

Implemented via [`sebi-compliance-service.ts`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/server/services/sebi-compliance-service.ts) and [`kyc-compliance-checker.ts`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/server/kyc-compliance-checker.ts):

1. **Identity Verification & Central KYC (CKYC)**:
   - Mandatory PAN authentication against NSDL / Income Tax database.
   - CKYC identifier retrieval and KYC Registration Agency (KRA) status verification (CVL, NDML, DOTEX, CAMS, Karvy).
2. **PEP & Sanctions Screening**:
   - Automated screening against Politically Exposed Persons (PEP) lists and OFAC / UNSC sanctions regimes.
   - High-risk / PEP clients require enhanced due diligence (EDD) and Compliance Officer sign-off.
3. **Suspicious Activity Monitoring (FIU-IND)**:
   - Transactions exhibiting sudden volume spikes ($> 5\times$ historical profile), uncharacteristic structuring, or third-party bank funding trigger automated Suspicious Transaction Reporting (STR) flags for internal compliance review.

---

## 4. FEMA & Cross-Border Investing Guidelines (RBI LRS)

Implemented via [`fema-compliance-service.ts`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/server/services/fema-compliance-service.ts):

1. **Overseas OTC CFD Prohibition**:
   - Under RBI FEMA Master Directions, remitting funds abroad under the Liberalised Remittance Scheme (LRS) for margin trading, forex speculation, or offshore Contracts for Difference (CFDs) is **illegal**.
   - FintekPro strictly prohibits and blocks any integration with unauthorized offshore forex/CFD broker portals.
2. **Permitted Foreign Equity Investment**:
   - Outbound investments in US equities (via the Alpaca Hub / Vested integration) are restricted to permissible equity assets under the $250,000 USD annual LRS ceiling.
   - Real-time tracking of Form A2, Tax Collected at Source (TCS at 20% beyond ₹7 Lakhs), and FEMA compliance documentation.

---

## 5. Data Privacy, PII Masking & 7-Year Audit Trail (DPDP Act 2023)

Implemented via [`audit-trail.ts`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/server/middleware/audit-trail.ts) and [`sebi-audit-service.ts`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/server/services/sebi-audit-service.ts):

1. **PII Masking in Transit and Logs**:
   - **Aadhaar**: First 8 digits must be masked (`XXXX-XXXX-1234`). Full Aadhaar numbers are **never** stored in plain text or emitted to logs.
   - **PAN**: Masked in application logs (`ABCDE****F`).
   - **Bank Account & Demat**: Masked to last 4 digits on all UI views and client exports.
2. **Cryptographic Standards**:
   - Data at rest encrypted using **AES-256-GCM**.
   - Data in transit enforced via **TLS 1.3**.
3. **Statutory 7-Year Retention & WORM Logging**:
   - SEBI regulations mandate that all advisory communication, risk assessments, proposals, and trade orders be preserved for a minimum of **7 years** in an immutable Write-Once-Read-Many (WORM) audit ledger.

---

## 6. AI Advisory System Governance (FASP-AI v1.0 & Multi-Regulator Framework)

Operates under the master **FintekPro Multi-Regulator AI Compliance Framework (MR-AICF v1.0)** ([`multi_regulator_ai_compliance_policy.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/ai-policy/multi_regulator_ai_compliance_policy.md)):

1. **AI as Decision Support System (DSS) Only (SEBI & RBI Mandate)**:
   - AI algorithms are decision-support tools. AI **never executes transactions autonomously**.
   - Fiduciary legal accountability cannot be outsourced to AI models. All trade triggers, portfolio allocations, and tax rebalances require human confirmation (client OTP or RIA digital approval).
2. **Explainability & Canonical Math Layer**:
   - Every algorithmic recommendation must expose: inputs utilized, quantitative models applied, and intermediate factors considered.
   - **Zero Synthetic Formulas**: Banned from using "cooked-up" or ad-hoc mathematical heuristics. All equations must derive from peer-reviewed literature or statutory circulars.
3. **No Deterministic Profit Claims & Algorithmic Marketing Compliance**:
   - AI outputs must never promise returns (*"guaranteed 12%"*, *"risk-free investment"*).
   - Strict ban on advertising simulated or backtested AI win-rates to retail clients; all performance must be net of fees and benchmarked against official TRI indices.
4. **Model Versioning, Registry & Audit Immutability**:
   - Every AI-generated report must carry `model_version`, `engine_version`, and UTC `calculation_timestamp`.
   - Mandatory AI Model Registry categorized into regulatory risk tiers (Tier 1 Advisory, Tier 2 Analytical, Tier 3 Operational).
5. **DPDP Act 2023 & LLM Privacy Boundary**:
   - Zero raw PII (Aadhaar, PAN, Bank/Demat numbers) transmitted in prompts to third-party foundation models (Gemini, Groq, Anthropic).
   - Right of clients to contest automated advice and request human advisor review.
   - MeitY standardized visual watermarking on all AI-generated reports: `[AI-Assisted Advisory • Decision Support Only]`.
6. **Income Tax Act 1961 & CBDT Standards**:
   - All tax recommendations, capital gain calculations, and harvest simulations must strictly enforce canonical statutory rules (Section 111A, 112, 112A, and 55(2)(ac) grandfathering). Filing of ITR or tax challan submission requires explicit client/CA validation.
7. **IRDAI & PFRDA Distribution Boundaries**:
   - Insurance distribution requires documented Need Analysis and 30-day Free-Look disclosure; zero automated claim rejections. NPS distribution strictly obeys PFRDA age-linked lifecycle equity caps.
8. **CERT-In Time Synchronization**:
   - Clocks synchronized with official IST (NPL/NIC NTP servers); 6-hour mandatory reporting window for cyber incidents or AI governance bypasses.
9. **Active Redis Operational Acceleration & Audit Primacy**:
   - Google Cloud Memorystore (Redis) is active in production as the Tier 1 distributed cache for sub-150ms inference retrieval, prompt deduplication, and sliding-window rate limiting.
   - To guarantee SEBI and PMLA compliance, PostgreSQL remains the immutable 7-year WORM audit store (`ai_advisory_outputs`, `portfolio_ai_decisions`, `regulatory_audit_packs`). Zero-downtime fallback to local memory LRU is enforced if Redis is unreachable.

---

## 7. Commercial Website Operations & Multi-Regulator Fee Collection (Zero-Exception Mandate)

Governed under [`POLICY_AND_SOP_WEBSITE_COMMERCIAL_FEE_COLLECTION.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/POLICY_AND_SOP_WEBSITE_COMMERCIAL_FEE_COLLECTION.md) (FINTEK-POL-SOP-COMM-FEES-2026-01):

1. **SEBI IA Fee Caps & CeFCoM**:
   - Fixed fee cap $\le ₹1,25,000$ per annum per client family; AUA fee cap $\le 2.5\%$ p.a.
   - Advance fee collections cannot exceed **2 quarters (6 months)**.
   - Centralized Fee Collection Mechanism (CeFCoM - Circular Sept 13, 2024) must be offered on all advisory/research billing portals alongside verified banking channels. Cash payments are illegal.
   - Advisory clients paying advisory fees are strictly segregated from distribution commissions (Reg 22).
2. **RBI Payment Aggregator & e-Mandate Framework**:
   - Collections must route exclusively through RBI-authorized Payment Aggregators (Razorpay/Cashfree/etc.). Unlicensed pool or proprietary transit escrow accounts are prohibited.
   - Recurring subscriptions require initial AFA registration, mandatory **24-hour pre-debit alerts** (SMS/Email), and immediate 1-click self-service cancellation.
   - Card-on-File Tokenization (CoFT): Raw card PANs and CVVs must never be stored on application databases or logs.
3. **CCPA Dark Patterns Prevention 2023 & Consumer Disclosures**:
   - Zero drip pricing: All fee amounts shown must be clear and all-inclusive of 18% GST prior to checkout initiation.
   - Zero forced continuity: Pre-checked checkboxes for auto-renewals or add-on packages are strictly banned.
   - Mandatory footer disclosures: Legal entity name, CIN, registered office, Grievance Officer details, Terms, and Privacy Policy.
4. **August 2024 SEBI Finfluencer Ban**:
   - Absolute prohibition on paying referral commissions, lead-generation bounties, or revenue-sharing to unregistered financial influencers or tipsters.
5. **Enforcement Standard**: **100% Perpetual Adherence — Strictly Zero Exception**. Any violation triggers automatic service disconnection and immediate Compliance Officer escalation.

---

## 8. Compliance Verification & Escalation Cadence

```mermaid
flowchart LR
    A[Pre-Deploy Gate<br/>Lint & Code Quality] --> B[Runtime Middleware<br/>Suitability & PII Masking]
    B --> C[Nightly Cron<br/>Audit & Expiry Check]
    C --> D[Weekly Review<br/>Compliance Council]
```

- **Runtime Enforcement**: Express middleware (`suitability-gate.ts`, `audit-trail.ts`, `kyc-compliance-checker.ts`).
- **Nightly Verification**: Scheduled jobs run every 24 hours to identify expired KYC/risk profiles and flag compliance anomalies.
- **Critical Violation Alerts**: Severe non-compliance events (suitability bypass attempts, PII leakage, unauthorized margin trades) immediately dispatch alerts via `opsAlertService` to the Compliance Officer.

---

## 9. Structural Ring-Fencing of Out-of-Perimeter Educational Platforms (`UpRank by FintekPro` — `uprank.fintekpro.com`)

To preserve strict regulatory clarity and prevent educational workloads from imposing compliance, security, or compute load on FintekPro's regulated financial-intermediary stack, **UpRank by FintekPro (`https://uprank.fintekpro.com`)** operates **outside FintekPro's SEBI/RBI/IRDAI/PMLA/DPDP financial-intermediary perimeter** under the following mandatory architectural invariants:

1. **Exclusive Educational Scope (Zero Financial Advice or Execution)**:
   - UpRank operates solely as an independent **Continuing Education (CE/CPE/CPD)** and professional certification preparation platform (**34 tracks**: **14 CE/CPE/CPD tracks** leading the catalog + **20 certification tracks** covering NISM, IRDAI, CFP, CFA, FRM, IIBF, IBBI, Regulatory Officers, and BFSI Compliance).
   - Zero investment, tax, or legal advice; zero trade/order execution; zero access to FintekPro client KYC, PAN, Aadhaar, bank, demat, or portfolio PII.
2. **Infrastructure & Data Isolation**:
   - Standalone source repository (`/Users/sangrammohanty/Documents/GitHub/FintekPro-Academy`), standalone Cloud Run service (`academy-app`), separate PostgreSQL database (`academy_db`), separate Firebase Hosting site (`academy-fintekpro`), and separate session signing secret (`ACADEMY_SESSION_SECRET`).
   - Legacy `academy.fintekpro.com` is retired as a regulated portal and issues `301` redirects to `https://uprank.fintekpro.com`.
3. **Zero Identity, CORS, or WebAuthn Coupling**:
   - `POST /api/academy/auth/fintekpro-sso` and `FINTEKPRO_SSO_SHARED_SECRET` are **permanently abolished**. Zero shared cookies, session tokens, or cross-origin authentication between FintekPro and UpRank.
   - `https://uprank.fintekpro.com` and legacy `https://academy.fintekpro.com` are explicitly **excluded** ahead of FintekPro's `*.fintekpro.com` CORS wildcard in `server/startup/preboot-middleware.ts` and `services/insurance/src/middleware/cors.ts`, and removed from WebAuthn `EXPECTED_ORIGIN` in `server/services/webauthn-service.ts`.
4. **FintekPro Load-Shedding**:
   - Regulated `fintekpro-app` serves stateless `301` redirects on `academy.fintekpro.com`, `/academy*`, and `/nism*` to `https://uprank.fintekpro.com` and lazy-loads legacy route chunks via `createLazyRouter` so question banks and curriculum modules are shed from `fintekpro-app` startup memory and primary bundle.
5. **Zero-PII Cryptographic ₹5 Cr AUM Partner Coupon Bridge**:
   - Verified FintekPro Partners with **verified managed AUM ≥ ₹5,00,00,000 (`50,000,000` INR)** may mint stateless HMAC-SHA256 40% discount tokens (`UPR5CR-40-<YYYYMMDD>-<NONCE4>-<SIG10>`) signed with `UPRANK_COUPON_SIGNING_SECRET` via `/api/partner/uprank-coupon/issue`.
   - Tokens carry **zero PII** (no partner ID, PAN, email, name, or AUM figure) and are verified completely **offline** by UpRank using constant-time HMAC comparison with **zero runtime API or database calls back to FintekPro**.

---

## 10. Structural Ring-Fencing of B2B Statutory & Legal Practice Platform (`TaxLegal by FintekPro` — `taxlegal.fintekpro.com`)

To ensure **Chartered Accountants (ICAI)**, **Company Secretaries (ICSI)**, and **Advocates (BCI)** operate strictly under their own statutory ethics codes without retail securities-intermediary interference, **TaxLegal by FintekPro (`https://taxlegal.fintekpro.com`)** operates as a **standalone, independently governed B2B Statutory & Legal Practice SaaS platform** outside FintekPro's retail SEBI/AMFI/IRDAI compliance perimeter (`TAXLEGAL-POL-SOP-2026-01 v2.0.0`, `SOP-TL-01`–`SOP-TL-07`, `TAXLEGAL-SOP-CORPUS-2026-01 v2.0.0`, `TAXLEGAL-SOP-OPS-2026-02 v1.0.0`, `TAXLEGAL-SOP-SEC-2026-03 v1.0.0`, `TL-AI v1.0`, `TL-GOV v2.0`, `TL-INFRA v1.0`):

- **Policy Independence**: FintekPro's retail `COMPLIANCE_POLICY.md`, `FASP-AI v1.0`, and wealth SOPs **do NOT apply** inside `FintekPro-TaxLegal`, which enforces its own standalone pre-commit and pre-deploy guardrail enforcer (`scripts/enforce-taxlegal-policy.mjs`).

1. **Tri-Regulator Professional Governance (`ICAI` · `ICSI` · `BCI`)**:
   - Technology-enabler positioning only — **not** a CA firm (*CA Act, 1949*), CS firm (*CS Act, 1980*), Law Firm (*Advocates Act, 1961*), or ERI.
   - Enforces **zero fee-splitting** (ICAI First Schedule Part I Cl. 2), **zero solicitation / ranking directories** (BCI Rule 36; ICAI Cl. 6 & 7), **ICAI/ICSI UDIN & eCSin** validation, **BSA 2023 Sec. 132–134 Advocate-Client Privilege**, and hard exclusion of `overruled` precedents from automated legal strategy memos.
   - **Explicitly exempt** from retail SEBI IA/RA fee caps, CeFCoM, AMFI ARN/EUIN, SCORES 2.0, SMART ODR, and `"Investments in securities are subject to market risks"` notices.
2. **DPDP Act, 2023 Role Segregation & Cloud KMS Vault Isolation**:
   - On TaxLegal, the **CA / CS / Law Firm is the Data Fiduciary**, and **TaxLegal acts strictly as a Contracted B2B Data Processor** (unlike `fintekpro.com`, where FintekPro is the Data Fiduciary / SDF).
   - Zero wealth/distribution access to client rosters, working papers, privileged legal briefs, or Google Cloud KMS envelope-encrypted ITD/GSTN/TRACES/MCA portal credentials (`projects/fintekpro/locations/asia-south1/keyRings/taxlegal-vault/cryptoKeys/vault-kek`, per-credential AES-256-GCM DEK).
3. **Infrastructure, Session & CORS Isolation**:
   - Standalone source repository (`FintekPro-TaxLegal`), Cloud Run service (`taxlegal-app`), isolated PostgreSQL database (`taxlegal_db`), Firebase Hosting site (`taxlegal-fintekpro`), and host-only **`__session`** cookie (`HttpOnly; Secure; SameSite=Lax`, `/api` `Cache-Control: private, no-store, no-cache, must-revalidate` + `Vary: Cookie`, `TAXLEGAL_SESSION_SECRET`).
   - Strict CORS allowlist (zero `*.fintekpro.com` wildcard). Regulated `fintekpro-app` lazy-loads and `301`-offloads `/api/ca`, `/api/tax-law`, and `/api/legal-library`.
4. **Only Permitted Cross-Perimeter Channel (Optional Signed Consent Bridge)**:
   - HMAC-SHA256 signed, client-consented, zero-raw-PAN `TLCG-` (24h read-only Capital Gains) and `TLSSO-` (60s practitioner ticket) tokens via `TAXLEGAL_BRIDGE_SIGNING_SECRET`. Zero shared DB connections or session cookies. The bridge is **optional** and degrades gracefully to 100% standalone TaxLegal operation when absent or unreachable.

---

## 11. Structural Ring-Fencing of Independent K-12 & Beyond-12 Academic Platform (`Gurukul by FintekPro` — `gurukul.fintekpro.com`)

To protect minors under the **DPDP Act, 2023 (Section 9)** and keep K-12/academic operations strictly decoupled from FintekPro's regulated wealth, broking, advisory, and distribution stack, **Gurukul by FintekPro (`https://gurukul.fintekpro.com`)** operates as a **standalone, independently governed academic education platform** outside FintekPro's SEBI/RBI/IRDAI/PMLA compliance perimeter (`GURUKUL-OPS-SOP v1.0`, `GURUKUL_YT_SOP`, `GURUKUL_CURRICULUM_SOP`, `GURUKUL_AV_QUALITY_SOP`, `PRIVACY_AND_DPDP_POLICY.md`, `TERMS_AND_REFUND_POLICY.md`, `AI_SAFETY_AND_INTEGRITY_POLICY.md`):

1. **Exclusive Academic Scope & Zero Financial Advisory / Execution**:
   - Dedicated exclusively to Bal Vatika (Preschool), Classes 1–12 (NCERT/CBSE/ICSE/State Board alignment), and Vishwavidyalaya (Beyond Class 12) academic education.
   - Zero investment, tax, legal, or medical advice; zero securities recommendations or trade execution; zero cross-selling of FintekPro wealth/distribution products.
2. **DPDP Act, 2023 Section 9 Child-Safety & Zero Behavioral Tracking**:
   - Learners under 18 years of age require **verifiable parent or legal guardian consent**.
   - **Zero** third-party ad trackers, behavioral profiling, or targeted advertising on any learner account; **zero** collection or storage of PAN, Aadhaar, or bank credentials.
   - Parental access, correction, and deletion requests honored within **7 working days** (`privacy@fintekpro.com`), governed independently under `PRIVACY_AND_DPDP_POLICY.md`.
3. **Infrastructure, Media Publisher & Billing Isolation**:
   - Standalone source repository (`/Users/sangrammohanty/Documents/GitHub/Gurukul`), Cloud Run service (`gurukul-app`), dedicated PostgreSQL database (`gurukul_db` with dedicated role `gurukul_user`), Firebase Hosting site (`gurukul-fintekpro`), and isolated `GURUKUL_SESSION_SECRET`.
   - Isolated Cloud Run Job (`gurukul-youtube-publisher`) and dedicated YouTube channel (`@fintekprogurukul`, `madeForKids` child-safety posture) with separate OAuth secrets (`GURUKUL_YT_*`).
   - Independent billing on `gurukul_db` (`GRK_` order IDs, Cashfree PG primary + PhonePe PG failover, Plans: Free / Plus Monthly ₹299 / Plus Annual ₹2,999 / Family Annual ₹4,999 inclusive of 18% GST, 7-day no-questions-asked refund for first-time paid subscribers under `TERMS_AND_REFUND_POLICY.md`).
4. **AI Guru Safety & Academic Integrity Governance**:
   - `AI Guru` operates strictly as a Socratic academic study aid with deterministic mastery scoring (`gurukul-mastery-v1.0.0`), age-appropriate guardrails, and ad-free minor learning under `AI_SAFETY_AND_INTEGRITY_POLICY.md` (zero medical, legal, or investment advice).
5. **Only Permitted Cross-Perimeter Channels**:
   - Read-only **zero-PII federated telemetry** (`GURUKUL_PUBLISHER_API_KEY`) surfaced in FintekPro's Executive Desk (`GAPS` / child-safety compliance score / aggregate revenue) and stateless zero-PII referral coupon minting (`GRKREF-`). Zero shared databases, SSO, cookies, CORS, or WebAuthn origins with `fintekpro-app`.

---

## Addendum (RCP v1.5.0 — December 29, 2026): Unified Tri-Satellite Operational Independence (`Gurukul` · `UpRank` · `TaxLegal`)

- **Three Fully Separated Satellite Platforms**: All three former internal modules — **Gurukul by FintekPro** (`gurukul.fintekpro.com`, `gurukul_db`, `gurukul-app`, `GURUKUL-OPS-SOP v1.0`), **UpRank by FintekPro** (`uprank.fintekpro.com`, `academy_db`, `academy-app`, `UPRANK-POL-SOP-2026-01 v1.0.0`), and **TaxLegal by FintekPro** (`taxlegal.fintekpro.com`, `taxlegal_db`, `taxlegal-app`, `TAXLEGAL-POL-SOP-2026-01 v2.0.0`) — operate independently under their own standalone Governance Charters, Policies, SOPs, databases, Cloud Run services, Firebase Hosting sites, and session secrets.
- **Strict FintekPro Perimeter Scope**: FintekPro's regulated wealth, broking, IA/RA/AMFI/PMS/AIF/lending policies apply exclusively to `fintekpro.com`, `partner.fintekpro.com`, and `admin.fintekpro.com`. Cross-perimeter interaction is restricted exclusively to explicit, authenticated, zero-PII / client-consented bridges (`GRKREF-` & `GURUKUL_PUBLISHER_API_KEY`, offline `UPR5CR-`, and optional `TLCG-`/`TLSSO-`).

## Addendum (RCP v1.4.0 — December 29, 2026): TaxLegal Independent v2.0 Policy & SOP Charter Synchronization

- **Independent `v2.0.0` Charter (`TAXLEGAL-POL-SOP-2026-01 v2.0.0`)**: TaxLegal now maintains its own standalone 4-document Policy & SOP suite (`SOP-TL-01`–`SOP-TL-07`), workspace agent rules (`TL-GOV v2.0`, `TL-INFRA v1.0`), automated policy enforcer (`scripts/enforce-taxlegal-policy.mjs`), live JSON registry (`/api/system/policy-sop`), and in-app Charter dialog.
- **Session & KMS Vault Hardening**: Reflects Firebase Hosting's required host-only **`__session`** cookie (`SameSite=Lax`, `/api` `private, no-store`) and hardware-backed Cloud KMS keyring **`taxlegal-vault/vault-kek`**.
- **Website Legal Page Alignment**: FintekPro's public website pages (`/terms`, `/privacy`, `/refund-policy`, `/disclaimer`, and global footer) explicitly demarcate the independent TaxLegal, UpRank, and Gurukul perimeters.

## Addendum (RCP v1.3.0 — December 2026): Updated Statutory SOP Registry, TaxLegal & UpRank Perimeter Separation

1. **Separated Algorithmic Trading Governance (`v1.2.0`)**:
   - **Proprietary Desk (`admin.fintekpro.com`)**: `FINTEK-POL-PRO-ALGO-2026-01` (`POL-PRO-ALGO-1.2.0`), enforced behind `requireAdmin` + CSCRF 4.3 TOTP MFA, ₹20L paper incubation desk (`prop-paper-v1.5.0`), and isolated Alpaca Trading API secrets.
   - **Client Portal (`fintekpro.com`)**: `FINTEK-POL-CLI-ALGO-2026-01` (`POL-CLI-ALGO-1.2.0`), published publicly at `/algo-trading-policy`, enforcing Track A (1-click 15-min TTL) vs. Track B (PMS ≥ ₹50L), 9-gate RMS, and US LRS/FATCA/W-8BEN controls.
2. **UpRank by FintekPro (`uprank.fintekpro.com`) Spin-Out & Continuing Education Perimeter Separation (`RCP v1.2.0`)**:
   - Legacy "FintekPro Academy" (`academy.fintekpro.com`) is spun out into standalone **UpRank by FintekPro (`https://uprank.fintekpro.com`)** outside FintekPro's regulated compliance perimeter (34 tracks led by 14 CE/CPE/CPD tracks + 20 NISM/IRDAI/CFP/CFA/FRM/IIBF/IBBI certification tracks).
   - Enforces zero SSO, CORS/WebAuthn exclusion, `301` load-shedding redirects on `fintekpro-app`, and zero-PII offline HMAC-SHA256 partner coupon verification (≥ ₹5 Cr verified managed AUM) governed by `UPRANK-POL-SOP-2026-01`, `WFC-1.2.0`, `BRAND-POLICY v1.0 (Addendum v1.1)`, and `YT-SOP v3.6.0` (zero GCP/Firebase MP4 hosting; exclusive `youtube-nocookie.com` LMS embeds).
3. **TaxLegal by FintekPro (`taxlegal.fintekpro.com`) Spin-Out & Tri-Regulator Perimeter Separation (`RCP v1.3.0`)**:
   - Practice workflows for Chartered Accountants (**ICAI**), Company Secretaries (**ICSI**), and Advocates (**BCI**) are spun out into standalone **TaxLegal by FintekPro** (`FintekPro-TaxLegal`, `taxlegal-app`, `taxlegal_db`, `taxlegal-fintekpro`), governed by `TAXLEGAL-POL-SOP-2026-01`, `TAXLEGAL-SOP-CORPUS-2026-01`, `TL-AI v1.0`, `TL-GOV v1.0`, `WFC-1.3.0` (`SOP-FEES-09`), and `BRAND-POLICY v1.0 (Updated v1.2)`.
   - Removes retail SEBI IA/RA/AMFI/CeFCoM/`FASP-AI` constraints while enforcing zero fee-splitting, BCI Rule 36 / ICAI / ICSI anti-solicitation, BSA 2023 Sec. 132 privilege isolation, DPDP Data Processor role, and the signed HMAC-SHA256 `TLCG-`/`TLSSO-` consent bridge.
4. **100% GCP Cloud Run Sovereign Operations**:
   - All production workloads run exclusively on Google Cloud Platform (`asia-south1`: `fintekpro-app`, isolated satellite services `taxlegal-app`, `academy-app`, and `gurukul-app`, scheduled Cloud Run Jobs, Cloud SQL, Secret Manager, Firebase Hosting); legacy Railway/Replit deployment pathways are permanently retired.

---

*FintekPro Legal, Regulatory & Compliance Council*  
*SEBI Registered Advisory Platform Architecture*
