# Exchange Empanelment Technical Architecture & Compliance Dossier
## FintekPro Financial Services LLP (`fintekpro.com`) — Retail Algorithmic Trading Provider / Vendor

**Document Code**: `FINTEK-DOSSIER-EXCH-ALGO-2026-01`  
**Version**: `1.0.0`  
**Date**: December 2026  
**Applicant Entity**: FintekPro Financial Services LLP (`fintekpro.com`)  
**Empanelment Track**:
- **Phase 1 (Immediate)**: **White-Box Algo Provider** — NSE (`NSE/INVG/67858` & `NSE/INVG/73992`), mirrored to **BSE** and **MCX**
- **Phase 2 (Post-SEBI RA Activation)**: **Black-Box Algo Provider** upgrade (gated on active SEBI Research Analyst registration & timestamped research reports)

**Primary Statutory & Exchange References**:
1. SEBI Circular `SEBI/HO/MIRSD/MIRSD-PoD/P/CIR/2025/0000013` (dated February 4, 2025) — *Safer Participation of Retail Investors in Algorithmic Trading*
2. NSE Circular `NSE/INVG/67858` (May 5, 2025) & `NSE/INVG/73992` — *Implementation Standards & Empanelment of Algo Providers*
3. BSE & MCX Mirror Implementation Circulars for Retail Algorithmic Trading & Vendor Empanelment
4. SEBI Cybersecurity and Cyber Resilience Framework (CSCRF 2023/2024), Clause 4.3 (Privileged MFA)
5. CERT-In Cyber Security Directions `No. 20(3)/2022-CERT-In` (6-hour incident reporting, NPL/NIC NTP sync, 5–7 year sovereign log retention)
6. Internal FintekPro Governance SOPs:
   - `FINTEK-POL-PRO-ALGO-2026-01` ([POLICY_AND_SOP_PROPRIETARY_ALGO_TRADING.md](POLICY_AND_SOP_PROPRIETARY_ALGO_TRADING.md))
   - `FINTEK-POL-CLI-ALGO-2026-01` ([POLICY_AND_SOP_CLIENT_ALGO_TRADING.md](POLICY_AND_SOP_CLIENT_ALGO_TRADING.md))
   - `FINTEK-SOP-ALGO-RMS-2026-01` ([SOP_ALGORITHMIC_TRADING_AND_RMS.md](SOP_ALGORITHMIC_TRADING_AND_RMS.md))
   - `FINTEK-SOP-CERTIN-CYBER-2026-05` ([SOP_CERTIN_CYBER_INCIDENT_AND_TIME_SYNC.md](SOP_CERTIN_CYBER_INCIDENT_AND_TIME_SYNC.md))

---

## Executive Readiness & Gap Matrix

| Empanelment Pillar | Current FintekPro Status | Evidence / Codebase Control | Action Required Before NSE Submission |
| :--- | :--- | :--- | :--- |
| **Static Outbound IP** | **LIVE (Primary)** | GCP Cloud Run (`asia-south1`, Mumbai) via `fintekpro-vpc-connector` (`--vpc-egress=all-traffic`) → Cloud NAT Static IP **`8.231.118.86`** (`scripts/gcp-deploy.sh`) | Provision redundant **Secondary Static IP** (HA failover) and whitelist both with partner broker(s) |
| **Privileged MFA (CSCRF 4.3)** | **LIVE** | WebAuthn Passkeys + TOTP fallback, 8-hour TTL enforced across 8 privileged roles (`server/middleware/mfa-enforcement.ts`) | Include MFA enforcement screenshots & negative-test logs in VAPT evidence pack |
| **Algo Governance & 10 OPS Guard** | **LIVE** | `validateAlgoDispatchGovernance` enforces static IP, 10 OPS/exchange cap, `algoId` tagging, and `BLACK_BOX_RA_REQUIRED` gate (`server/services/algo-execution-optimizer-service.ts`) | Bind exchange-issued `algoId` per approved White-Box strategy during Mock Trading |
| **Pre-Trade 9-Gate RMS & Kill-Switch** | **LIVE** | 9-Gate RMS, STPM, Tier-1 Client Voluntary 12h Kill-Switch, Tier-3 Global Kill-Switch Beacon (`server/routes/algo-trading-routes.ts`) | Validate `< 300 ms` cancel-all SLA & runaway-loop auto-halt in Saturday Mock Trading |
| **Chinese Wall & Paper Sandbox** | **LIVE** | Dedicated ₹20L Prop Algo Paper Test Centre (`/admin/algo-test-centre`: ₹10L India NSE/BSE + ₹10L US Alpaca), isolated from `CLI` portal (`server/routes/prop-algo-test-centre-routes.ts`) | Maintain strict schema/VPC separation attestation for auditor verification |
| **CERT-In Empanelled VAPT** | **SCOPE READY** | SOW & asset inventory defined in Section 2 below | Engage CERT-In empanelled auditor; remediate Critical/High findings; obtain Clean ATR |
| **ISO/IEC 27001:2022** | **PLANNED** | Controls aligned with CSCRF baseline | Apply under NSE provisional window (submit final ISO 27001:2022 certificate within 3 months of provisional empanelment) |
| **3-Year Cyber Self-Declaration** | **TEMPLATE READY** | Formal LLP letterhead declaration in Section 3 below | Execute by Designated Partner & CISO with LLPIN/PAN details |
| **Saturday Mock Trading** | **CHECKLIST READY** | 14-point conformance test suite in Section 4 below | Run via partner broker UAT/Mock environment; archive signed broker conformance letter |
| **Black-Box RA Upgrade (Phase 2)** | **GATED** | `BLACK_BOX_RA_REQUIRED` hard-blocks non-RA Black-Box dispatch | Activate only after SEBI RA Registration Certificate is granted and intimated to exchanges |

---

## Section 1: Technical Architecture & Broker-Server Data-Flow Diagrams

### 1.1 Cloud Infrastructure & Sovereign Network Topology (`asia-south1`, Mumbai)

All production workloads, databases, Redis caches, and WORM audit archives reside strictly within Indian sovereign data centers (`asia-south1` Mumbai primary, `asia-south2` Delhi archival/DR). Zero client funds or securities are held or pooled by FintekPro; orders route exclusively to segregated client brokerage accounts via authenticated partner broker APIs over the whitelisted Cloud NAT static egress IP.

```mermaid
flowchart LR
    subgraph Clients["End Users & Admin Operators"]
        Retail["Retail / RIA Client<br/>(Web / Mobile App)<br/>OAuth + 2FA / Biometric"]
        Admin["Privileged Admin / Compliance<br/>(CSCRF 4.3 WebAuthn + TOTP, 8h TTL)"]
    end

    subgraph Edge["Edge & Static Delivery"]
        Hosting["Firebase Hosting / Cloud LB<br/>fintekpro.com & partner.fintekpro.com<br/>TLS 1.3 + WAF / Rate Limiting"]
    end

    subgraph GCP["GCP Project: fintekpro (asia-south1, Mumbai — Indian Sovereign Zone)"]
        subgraph CloudRun["Cloud Run Service: fintekpro-app"]
            MFA["MFA Middleware<br/>(mfa-enforcement.ts)"]
            AlgoAPI["Algo & RMS API Layer<br/>(algo-trading-routes.ts)"]
            RMS["9-Gate Pre-Trade RMS +<br/>10 OPS & AlgoID Guard<br/>(algo-execution-optimizer-service.ts)"]
            KillSwitch["Multi-Tier Kill-Switch Beacon<br/>(Client 12h / Portfolio / Global)"]
            PropSandbox["Prop Algo Test Centre<br/>(/admin/algo-test-centre)<br/>₹20L Paper Sandbox (Isolated)"]
        end

        subgraph PrivateVPC["Private VPC (Zero Public DB/Cache IPs)"]
            VPCConn["VPC Access Connector<br/>fintekpro-vpc-connector<br/>(--vpc-egress=all-traffic)"]
            CloudSQL[("Cloud SQL PostgreSQL<br/>Private IP Only<br/>AES-256 Encrypted")]
            Redis[("Memorystore Redis<br/>Session / 10 OPS Counter /<br/>Kill-Switch State")]
            WORM[("GCS WORM Audit Bucket<br/>Object Retention Lock: 7 Years<br/>asia-south1 / asia-south2")]
            NTP["NPL / NIC NTP Sync<br/>time.nplindia.org / samay1.nic.in<br/>Drift Tolerance ≤ ±50 ms"]
        end

        CloudNAT["Cloud NAT Gateway<br/>Primary Static IP: 8.231.118.86<br/>Secondary Static IP: [TBD HA Failover]"]
    end

    subgraph Brokers["Principal Stock Brokers (SEBI Registered)"]
        Upstox["Partner Broker API Gateway<br/>(e.g., Upstox Pro API v2/v3)<br/>IP Whitelist + Daily OAuth 2FA"]
    end

    subgraph Exchanges["Recognized Stock Exchanges"]
        NSE["NSE<br/>(CM / FO / CD)"]
        BSE["BSE<br/>(CM / FO / CD)"]
        MCX["MCX<br/>(Commodity Derivatives)"]
    end

    Retail -->|HTTPS TLS 1.3| Hosting
    Admin -->|HTTPS TLS 1.3| Hosting
    Hosting --> MFA --> AlgoAPI --> RMS
    AlgoAPI --> KillSwitch
    MFA --> PropSandbox
    RMS --> CloudSQL
    RMS --> Redis
    RMS --> WORM
    NTP -.->|Millisecond Sync| CloudRun
    RMS --> VPCConn --> CloudNAT
    CloudNAT -->|"Whitelisted Static IP<br/>8.231.118.86<br/>TLS 1.3 + algoId Tag"| Upstox
    Upstox --> NSE & BSE & MCX
```

### 1.2 Retail White-Box Order Lifecycle & Broker-Server Sequence Diagram

This sequence illustrates the Principal-Agent execution flow mandated by SEBI Circular `SEBI/HO/MIRSD/MIRSD-PoD/P/CIR/2025/0000013` and `NSE/INVG/67858`. No perpetual broker credentials are stored; every retail order requires a live daily broker OAuth 2FA session, explicit non-discretionary user confirmation (Track A), 9-Gate RMS validation, 10 OPS throttling, and unique `algoId` tagging.

```mermaid
sequenceDiagram
    autonumber
    participant Client as Retail Client (Browser/App)
    participant FP as FintekPro Algo Engine (Cloud Run)
    participant RMS as 9-Gate RMS & Governance Guard
    participant WORM as WORM Audit Log (PostgreSQL + GCS)
    participant Broker as Partner Broker API (Principal)
    participant Exch as Exchange (NSE / BSE / MCX)

    Note over Client,Broker: Start-of-Day Session Binding (Expires 15:30 / 17:00 IST)
    Client->>Broker: Daily OAuth 2FA Login (TOTP / Biometric)
    Broker-->>FP: Short-lived Session Access Token (Encrypted in Memory/Redis)

    Note over Client,Exch: White-Box Strategy Signal & Non-Discretionary Confirmation
    FP->>Client: Push White-Box Strategy Signal + Explainability Pack (Inputs, Formula, Risk Warning)
    Client->>FP: Explicit 1-Click Biometric / TOTP / Slide-to-Execute Approval (15-min TTL)

    FP->>RMS: Submit Order Intent + Idempotency Key
    RMS->>RMS: Check Tier 1/2/3 Kill-Switch & MWCB Status
    RMS->>RMS: validateAlgoDispatchGovernance()<br/>(Static IP = 8.231.118.86, WHITE_BOX, ≤10 OPS, algoId)
    RMS->>RMS: Run 9-Gate Pre-Trade RMS<br/>(Price Band, ≤30 bps Slippage, ≤1% ADTV, ≤3.5% DD, Stock/Sector Caps, ELM, Integer Qty)
    RMS->>RMS: sequenceOptionBasketLegs() & sliceOrderByFreezeLimit()

    alt Any Gate Breached or Kill-Switch Active
        RMS->>WORM: Log Hard Rejection (NPL/NIC Timestamp, Error Code)
        RMS-->>Client: Reject with Structured Reason (No Broker Dispatch)
    else All Gates Passed
        RMS->>WORM: Log Pre-Trade Immutable Snapshot (Signal, Params, algoId)
        RMS->>Broker: Dispatch Adaptive Limit Order via Static IP 8.231.118.86<br/>(OAuth Token + Exchange algoId Tag)
        Broker->>Broker: Broker-Side RMS, Static IP Verification & Margin Check
        Broker->>Exch: Route Tagged Algo Order (CTCL / NNF with Unique Algo ID)
        Exch-->>Broker: Order Ack / Fill / Reject (Exchange Order ID & Timestamp)
        Broker-->>FP: Execution Webhook / Order Status Response
        FP->>WORM: Log Execution Lifecycle Event (7-Year WORM Retention)
        FP-->>Client: Real-Time Fill Confirmation & Slippage Telemetry
    end
```

### 1.3 Architectural Chinese Wall & Multi-Tier Kill-Switch Matrix

```mermaid
flowchart TB
    subgraph Wall["Information Barrier (Chinese Wall — Zero Cross-Ingestion)"]
        direction LR
        subgraph PRO["Proprietary Desk (LLP Balance Sheet / Paper Sandbox)"]
            PRO1["Account: PRO Designated / Virtual Sandbox"]
            PRO2["Route: /admin/algo-test-centre (₹20L Sandbox)"]
            PRO3["Access: Superadmin + CSCRF 4.3 MFA Only"]
            PRO4["Controls: STPM Anti-Wash Trade, OTR ≤ 50:1, Restricted Watchlist (≥24h Freeze)"]
        end

        subgraph CLI["Client Portal (Multi-Tenant Retail / RIA / PMS)"]
            CLI1["Account: 100% Segregated Client Demat (Zero Pooling)"]
            CLI2["Route: /api/algo-trading/* & /api/derivatives/*"]
            CLI3["Access: Client Daily Broker OAuth 2FA + IRP Suitability"]
            CLI4["Controls: 9-Gate RMS, 15-min Consent TTL, Voluntary 12h Kill-Switch"]
        end
    end

    subgraph KS["Three-Tier Emergency Kill-Switch Hierarchy"]
        T1["Tier 1: Client Voluntary Kill-Switch<br/>POST /api/algo-trading/kill-switch/user<br/>Immutable 12-Hour Cooling-Off Lock"]
        T2["Tier 2: Portfolio / Advisor Override<br/>POST /api/model-portfolios/:id/algo-trading/disable<br/>Immediate Strategy Freeze"]
        T3["Tier 3: Platform Global Kill-Switch Beacon<br/>POST /api/algo-trading/kill-switch/activate<br/>Cancel All Open Orders < 300 ms + MWCB Auto-Halt < 500 ms"]
    end

    PRO -.-|"STRICTLY BLOCKED<br/>No Client Order Flow Read"| CLI
    T1 --> CLI
    T2 --> CLI
    T3 --> CLI & PRO
```

### 1.4 Codebase-to-Compliance Traceability Table

| Regulatory Control | FintekPro Implementation File | Key Functions / Endpoints |
| :--- | :--- | :--- |
| **CSCRF 4.3 Privileged MFA** | `server/middleware/mfa-enforcement.ts`, `server/routes/webauthn-routes.ts` | `requireMFA`, `MFA_REQUIRED_ROLES`, 8h `MFA_TTL_MS`, `/api/auth/webauthn/*`, `/api/mfa/verify-totp` |
| **Static IP, 10 OPS & White/Black-Box Guard** | `server/services/algo-execution-optimizer-service.ts` | `validateAlgoDispatchGovernance`, `sequenceOptionBasketLegs`, `sliceOrderByFreezeLimit` |
| **Kill-Switch & Compliance Manifest** | `server/routes/algo-trading-routes.ts` | `/kill-switch/user`, `/kill-switch/activate`, `/kill-switch/deactivate`, `/compliance/audit-manifest`, `/backtest/audit-pack` |
| **Prop Algo Paper Test Centre (₹20L)** | `server/routes/prop-algo-test-centre-routes.ts`, `server/services/prop-algo-paper-engine.ts` | `/api/admin/algo-test-centre/{overview,positions,trades,equity-curve,run-cycle,promote}` |
| **Cloud NAT Static IP Deployment** | `scripts/gcp-deploy.sh` | `--vpc-connector=fintekpro-vpc-connector --vpc-egress=all-traffic` → `8.231.118.86` |
| **9-Gate Client RMS & Rebalancing** | `server/services/model-portfolio-algo-service.ts` | `checkDrawdownCircuitBreaker`, `model-portfolio-share-sizing.ts` |

---

## Section 2: CERT-In Empanelled VAPT Scope & Statement of Work (SOW)

To satisfy NSE (`NSE/INVG/67858`, `NSE/INVG/73992`), BSE, MCX, and SEBI CSCRF mandates, FintekPro must submit a Vulnerability Assessment and Penetration Testing (VAPT) report executed by a **CERT-In empanelled security auditing organization**, accompanied by a clean **Action Taken Report (ATR)** closing all Critical and High observations.

### 2.1 Audit Engagement Metadata
- **Auditee**: FintekPro Financial Services LLP (`fintekpro.com`)
- **Audit Standard**: OWASP ASVS Level 2 / OWASP API Security Top 10 (2023) / CIS GCP Benchmark / SEBI CSCRF 2023–2024 / NSE Algo Provider Security Baseline
- **Testing Methodology**: Grey-Box (authenticated multi-role testing + unauthenticated external perimeter testing) + Configuration Review
- **Target Environment**: Staging / Pre-Prod mirror + Production Passive Perimeter Verification (no live market order injection during pentest)

### 2.2 In-Scope Asset Inventory

| Asset Category | Target Identifier / Endpoint | Hosting / Location | Priority |
| :--- | :--- | :--- | :--- |
| **Primary Web Application** | `https://fintekpro.com`, `https://partner.fintekpro.com` | Firebase Hosting + GCP Cloud Run (`asia-south1`) | Critical |
| **Algo Trading & RMS APIs** | `/api/algo-trading/*`, `/api/derivatives/*`, `/api/currency-derivatives/*`, `/api/model-portfolios/*` | Cloud Run `fintekpro-app` | Critical |
| **Admin & Prop Sandbox APIs** | `/api/admin/algo-test-centre/*`, `/api/pro-trading/*` | Cloud Run `fintekpro-app` | Critical |
| **Authentication & MFA Layer** | `/api/login/*`, `/api/auth/webauthn/*`, `/api/mfa/*`, `/api/sessions/*` | Cloud Run `fintekpro-app` | Critical |
| **Network Egress & Perimeter** | Cloud NAT Static IP `8.231.118.86` (+ Secondary HA IP), `fintekpro-vpc-connector` | GCP `asia-south1` | Critical |
| **Data & Secret Stores** | Cloud SQL PostgreSQL (private VPC), Memorystore Redis, GCS WORM Buckets, GCP Secret Manager | GCP `asia-south1` / `asia-south2` | High |
| **External Webhook Bridge** | Signed HMAC Webhook Ingestion Endpoint (TradingView / Signal Bridge) | Cloud Run `fintekpro-app` | High |

### 2.3 Algo-Specific Security Test Cases (Mandatory in Auditor SOW)

1. **CSCRF Clause 4.3 MFA Enforcement Verification**:
   - Attempt to access `/api/admin/algo-test-centre/*` and `/api/algo-trading/kill-switch/activate` as `superadmin`, `admin`, `compliance_officer`, and `tech_head` without a valid `mfaVerifiedAt` assertion (verify `403 MFA_REQUIRED`).
   - Verify 8-hour `MFA_TTL_MS` expiration enforcement and audit `MFA_EXEMPT_PATHS` for path-traversal or prefix-bypass flaws.
2. **Static IP Whitelisting & Egress Integrity**:
   - Confirm 100% of outbound broker API traffic routes through `8.231.118.86` (`--vpc-egress=all-traffic`) with zero split-tunnel leaks.
   - Test for SSRF vulnerabilities that could abuse the whitelisted static IP to probe internal VPC metadata (`169.254.169.254`) or unauthorized external hosts.
3. **10 OPS Throttling, Concurrency & Runaway-Loop Protection**:
   - Execute concurrent burst requests (`> 10` orders/sec) to verify `ALGO_OPS_LIMIT_EXCEEDED` enforcement without race conditions in Redis/in-memory counters.
   - Verify idempotency key deduplication against replay attacks and double-order submission.
4. **Algo ID Tagging & White-Box / Black-Box Boundary Integrity**:
   - Attempt parameter tampering to inject `strategyType: "BLACK_BOX"` without a valid SEBI RA number (verify `BLACK_BOX_RA_REQUIRED` hard block).
   - Attempt to strip or forge `exchangeAlgoId` / `algoTag` in order payloads.
5. **Kill-Switch Resilience & 12-Hour Lock Tamper Resistance**:
   - Activate Tier-1 Client Voluntary Kill-Switch and attempt to place orders or prematurely unlock via API manipulation before 12 hours elapse (verify `USER_KILL_SWITCH_ACTIVE`).
   - Verify Tier-3 Global Kill-Switch authorization (restricted strictly to MFA-verified privileged roles) and confirm immediate propagation across all Cloud Run container instances via Redis.
6. **Chinese Wall & Multi-Tenant Isolation (IDOR / BOLA)**:
   - Verify a `CLI` user cannot read `/admin/algo-test-centre` or another client's portfolio/orders, and verify `PRO` routines have zero read grants on client order tables.
7. **Broker OAuth Token Security & PII Protection**:
   - Verify broker OAuth tokens are never logged in plaintext, expire at session close (`15:30` / `17:00 IST`), and PAN/Aadhaar/financial fields are masked in structured logs and encrypted at rest.
8. **NTP Time-Sync & WORM Log Tamper Check**:
   - Verify system clock drift $\le \pm 50\text{ ms}$ against NPL/NIC sources and confirm GCS WORM retention lock prevents deletion/modification of audit logs.

### 2.4 Required Auditor Deliverables & Remediation SLAs
- **Deliverable 1**: Executive Summary & CERT-In Empanelment Certificate Validity Proof.
- **Deliverable 2**: Detailed Technical VAPT Report (NSE/SEBI prescribed format: Asset IP/URL, CVE/CWE, CVSS v3.1 score, PoC, Remediation).
- **Deliverable 3**: Confirmatory Re-Test & **Action Taken Report (ATR)** with **zero open Critical/High vulnerabilities** (Remediation SLAs: Critical $\le 24\text{h}$, High $\le 7\text{d}$, Medium $\le 30\text{d}$).

---

## Section 3: 3-Year Cyber Security & Adverse Incident Self-Declaration

> **Instructions**: Print on official **FintekPro Financial Services LLP** letterhead, fill in bracketed entity/signatory fields, execute by Designated Partner and CISO, and attach to the NSE (`NSE/INVG`), BSE, and MCX empanelment application packets.

---

**[ON THE LETTERHEAD OF FINTEKPRO FINANCIAL SERVICES LLP]**

**Date**: `[DD/MM/YYYY]`  
**Place**: `[City, State, India]`

**To,**  
**The Investigation / Member Compliance Department,**  
National Stock Exchange of India Limited (NSE) / BSE Limited / Multi Commodity Exchange of India Limited (MCX)  
*[Submit separately to each Exchange]*

**Subject**: Self-Declaration Regarding Cyber Security Incidents, Adverse Technical Events (Preceding 3 Years), and Compliance with SEBI Circular `SEBI/HO/MIRSD/MIRSD-PoD/P/CIR/2025/0000013` for Empanelment as an Algo Provider (White-Box)

Dear Sir / Madam,

We, **FintekPro Financial Services LLP** (LLPIN: `[INSERT LLPIN]`, PAN: `[INSERT LLP PAN]`, Registered Office: `[INSERT REGISTERED ADDRESS]`, Domain: `https://fintekpro.com`), hereby apply for empanelment as a **White-Box Algo Provider / Vendor** in accordance with SEBI Circular No. `SEBI/HO/MIRSD/MIRSD-PoD/P/CIR/2025/0000013` dated February 4, 2025, NSE Circulars `NSE/INVG/67858` and `NSE/INVG/73992`, and corresponding Exchange implementation standards.

We solemnly affirm and declare as follows:

1. **Three-Year Cyber Security & Adverse Technical Incident Track Record**:
   - During the preceding **three (3) financial/calendar years** up to the date of this declaration, FintekPro Financial Services LLP (including its platform `fintekpro.com`, API gateways, cloud infrastructure, and promoters/designated partners) has **NOT experienced any material cyber security incident, data breach, unauthorized client account access, ransomware attack, unauthorized algorithmic order execution, or adverse technical glitch** resulting in investor loss or regulatory action.
   - *(Note: If any minor/resolved operational incident occurred, disclose full RCA and remediation in Annexure-A; otherwise state "NIL" in Annexure-A.)*

2. **Regulatory Standing & Clean Track Record**:
   - Neither FintekPro Financial Services LLP nor any of its Designated Partners / Key Managerial Personnel have been debarred, suspended, or penalized by SEBI, RBI, any recognized Stock Exchange, or any other financial sector regulator in India or abroad.

3. **White-Box Classification Undertaking (Phase 1)**:
   - Under this empanelment, FintekPro shall exclusively offer **White-Box (transparent, rule-based, replicable) algorithmic execution tools and strategies** where the underlying logic and parameters are fully disclosed to the end investor.
   - FintekPro undertakes that it shall **NOT offer any Black-Box (proprietary/non-disclosed logic) algorithms** to retail investors unless and until it obtains an active **SEBI Research Analyst (RA) registration**, maintains timestamped research reports for every Black-Box strategy, and receives prior written approval from the Exchange.

4. **Principal-Agent Architecture, Anti-Pooling & Static IP Governance**:
   - FintekPro operates strictly as a technology provider (Agent) integrating exclusively with SEBI-registered Stock Brokers (Principals) via OAuth + 2FA daily-expiring sessions.
   - FintekPro **does not hold, pool, or take custody of client funds or securities**.
   - All algorithmic order traffic originates exclusively from Exchange/Broker-whitelisted static outbound IP addresses hosted within Indian sovereign cloud infrastructure (`asia-south1`, Mumbai; Primary Static IP: `8.231.118.86`).

5. **CERT-In, SEBI CSCRF & Audit Trail Compliance**:
   - FintekPro enforces SEBI CSCRF Clause 4.3 Multi-Factor Authentication (WebAuthn + TOTP, 8-hour TTL) on all privileged administrative and risk-control endpoints.
   - All servers synchronize clocks to NPL/NIC NTP sources ($\le \pm 50\text{ ms}$ drift), preserve immutable WORM transaction/system logs within India for **7 years**, and maintain a formal **6-hour CERT-In & SEBI cyber incident reporting SOP** (`FINTEK-SOP-CERTIN-CYBER-2026-05`).
   - FintekPro commits to undergoing periodic **CERT-In empanelled VAPT audits** and completing/maintaining **ISO/IEC 27001:2022 certification** within Exchange-stipulated timelines.

6. **Accuracy & Continuing Obligation**:
   - We undertake to immediately notify the Exchange(s) and our partner Stock Broker(s) within prescribed statutory timelines in the event of any future cyber incident, material architectural change, static IP modification, or change in shareholding/management.

For **FintekPro Financial Services LLP**

| Designated Partner / Principal Officer | Chief Information Security Officer (CISO) / Tech Head |
| :--- | :--- |
| **Signature**: ___________________________ | **Signature**: ___________________________ |
| **Name**: `[INSERT FULL NAME]` | **Name**: `[INSERT FULL NAME]` |
| **DIN / DPIN**: `[INSERT DPIN]` | **Designation**: `[CISO / CTO]` |
| **Date**: `[DD/MM/YYYY]` | **Date**: `[DD/MM/YYYY]` |
| **Official Stamp / Seal**: | |

---

## Section 4: Saturday Exchange Mock Trading Conformance Checklist (NSE / BSE / MCX)

Per SEBI Circulars and `NSE/INVG` implementation standards, every White-Box algorithmic execution flow must complete at least **one full Saturday Exchange Mock Trading Session** coordinated through a partner Stock Broker before live production enablement.

### 4.1 Pre-Mock Readiness (T-3 to T-1 Days)

- [ ] **PM-01 — Partner Broker Mock Credentials**: Obtain Saturday Mock UAT/Mock API keys, client test UCC, and broker mock gateway endpoint from partner broker (e.g., Upstox Pro / designated clearing broker).
- [ ] **PM-02 — Static IP Whitelist Confirmation**: Confirm broker has whitelisted Cloud NAT Static IP **`8.231.118.86`** (and Secondary HA IP, if provisioned) in the Mock environment.
- [ ] **PM-03 — NTP Clock Sync Verification**: Verify Cloud Run / host clock drift against `time.nplindia.org` / `samay1.nic.in` is $\le \pm 50\text{ ms}$ and capture timestamped screenshot/log.
- [ ] **PM-04 — Privileged MFA Verification**: Confirm operator and Compliance Officer sessions are authenticated via CSCRF 4.3 WebAuthn/TOTP (`mfaVerifiedAt` active, 8h TTL).
- [ ] **PM-05 — Exchange Strategy / Algo ID Mapping**: Load provisional/mock `exchangeAlgoId` per White-Box strategy into staging configuration.
- [ ] **PM-06 — WORM Logging & Telemetry Active**: Confirm structured logs (`{ event, user_id, latency_ms, status }`) and WORM audit tables are streaming cleanly.

### 4.2 Live Saturday Mock Conformance Test Suite

| Test ID | Test Category | Execution Procedure | Expected Pass Criteria | Status | Evidence Ref |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **TC-01** | **Static IP Enforcement** | Route test order from `8.231.118.86`; then simulate dispatch with `staticIpWhitelisted: false`. | Whitelisted order accepted by broker mock; non-whitelisted order hard-blocked with `STATIC_IP_NOT_WHITELISTED`. | ☐ | |
| **TC-02** | **Daily OAuth 2FA & Session Expiry** | Authenticate client test UCC via broker OAuth + 2FA; test order with expired/revoked token. | Active token routes cleanly; expired token rejected immediately with zero retry loop. | ☐ | |
| **TC-03** | **Unique `algoId` Tagging** | Submit White-Box equity & F&O orders across NSE CM / FO (and mirror on BSE/MCX). | Broker order book & exchange mock trade file reflect exact assigned `algoId` on 100% of legs. | ☐ | |
| **TC-04** | **10 OPS Rate Throttling** | Fire burst of 15 orders in `< 1 second` without high-OPS exchange registration. | Orders 1–10 processed; orders 11–15 blocked/throttled with `ALGO_OPS_LIMIT_EXCEEDED`; zero exchange throttle breach. | ☐ | |
| **TC-05** | **Runaway-Loop Auto-Halt** | Inject simulated infinite signal loop (rapid repeat orders on same symbol). | Runaway guard / OTR limiter (`≤ 50:1`, throttle at `40:1`) automatically halts strategy and alerts Ops. | ☐ | |
| **TC-06** | **9-Gate Pre-Trade RMS (Negative Tests)** | Submit orders breaching: (a) within 0.5% of UC/LC, (b) >30 bps slippage, (c) >1% ADTV, (d) >10% single-stock cap, (e) naked short option. | Every breaching order is hard-rejected pre-broker with structured error code & WORM audit entry; zero naked market orders sent. | ☐ | |
| **TC-07** | **Multi-Leg Sequencing & Freeze Slicing** | Submit multi-leg option spread (e.g., NIFTY Iron Condor) + oversized NIFTY order (`> 1800` qty). | `BUY` hedge legs dispatch in Phase 1 before `SELL` legs; oversized order auto-sliced into compliant child orders (`slice: true`). | ☐ | |
| **TC-08** | **Self-Trade Prevention (STPM)** | Place resting BUY and crossing SELL on same symbol under same PAN in PRO test mode. | STPM cancels resting order or rejects crossing leg; zero internal wash-trade executed. | ☐ | |
| **TC-09** | **Tier-1 Client Voluntary Kill-Switch (12h Lock)** | Trigger `POST /api/algo-trading/kill-switch/user`; attempt immediate order dispatch and premature unlock. | Subsequent orders rejected with `USER_KILL_SWITCH_ACTIVE`; unlock blocked for full 12-hour cooling-off window. | ☐ | |
| **TC-10** | **Tier-3 Global Kill-Switch Beacon** | Place 5 resting limit orders across symbols; trigger `POST /api/algo-trading/kill-switch/activate` (MFA-authenticated). | All 5 resting orders cancelled at broker/exchange within **`< 300 ms`**; all sweeps halted immediately. | ☐ | |
| **TC-11** | **Market-Wide Circuit Breaker (MWCB)** | Inject simulated `HALTED` market-status event (10%/15%/20% index halt). | All open client limit orders cancelled in **`< 500 ms`**; background schedulers paused until `NORMAL` broadcast. | ☐ | |
| **TC-12** | **Network / API Timeout Recovery** | Simulate 3 consecutive broker API timeouts (`> 500 ms` latency / HTTP 504) with same idempotency key. | Strategy auto-halts after 3 timeouts; idempotency key prevents duplicate order creation upon reconnect. | ☐ | |
| **TC-13** | **Black-Box Gate Negative Test** | Submit order with `strategyType: "BLACK_BOX"` and empty `sebiRaRegistrationNo`. | Hard-blocked with `BLACK_BOX_RA_REQUIRED`; confirms Phase-1 White-Box-only boundary. | ☐ | |
| **TC-14** | **WORM Audit & Timestamp Reconciliation** | Export FintekPro WORM audit logs and compare against Partner Broker Mock Trade File. | 100% order-ID, price, qty, `algoId`, and millisecond timestamp reconciliation ($\le \pm 50\text{ ms}$ skew). | ☐ | |

### 4.3 Post-Mock Evidence Pack & Sign-Off
Archive the following in the Exchange Submission Folder:
1. Partner Broker Mock Trade File & Order Log (showing Static IP `8.231.118.86` and `algoId`).
2. FintekPro WORM Audit Export (`order_lifecycle_events`, `portfolio_ai_decisions`) + Kill-Switch latency logs.
3. Partner Broker Conformance Confirmation Email / Letter.

| Role | Name | Date | Signature |
| :--- | :--- | :--- | :--- |
| **Lead Quant / Tech Head** | `[INSERT NAME]` | `[DD/MM/YYYY]` | _______________________ |
| **Compliance Officer** | `[INSERT NAME]` | `[DD/MM/YYYY]` | _______________________ |
| **Partner Broker Tech SPOC** | `[INSERT NAME]` | `[DD/MM/YYYY]` | _______________________ |

---

## Section 5: Multi-Exchange Empanelment & Black-Box Roadmap

| Phase | Target Exchange / Scope | Key Milestones & Dependencies | Target Status |
| :--- | :--- | :--- | :--- |
| **Phase 1A** | **NSE White-Box Empanelment** (`NSE/INVG/67858` & `NSE/INVG/73992`) | 1. Provision Secondary HA Static IP<br/>2. Complete CERT-In VAPT & Clean ATR<br/>3. Execute 3-Year Cyber Self-Declaration & Corporate KYC/Experience Annexures<br/>4. Complete Saturday Mock Trading via Partner Broker<br/>5. Submit application on NSE portal → Obtain Provisional Empanelment | **Active Priority** |
| **Phase 1B** | **ISO/IEC 27001:2022 Certification** | Complete Stage 1 & Stage 2 ISO 27001:2022 audit and submit certificate within 3-month provisional window to convert to Final Empanelment. | **Parallel Track** |
| **Phase 1C** | **BSE & MCX Mirror Empanelment** | Reuse the identical CERT-In VAPT ATR, ISO 27001:2022 certificate, 3-Year Cyber Self-Declaration, and Architecture Dossier; run BSE (`CM/FO/CD`) and MCX (`Commodity`) Saturday Mock Trading sessions and submit mirror applications. | **Immediately Post-NSE** |
| **Phase 2** | **Black-Box Algo Provider Upgrade** | 1. Obtain active **SEBI Research Analyst (RA)** Registration Certificate<br/>2. Enable timestamped Research Report archival per Black-Box strategy<br/>3. Populate `sebiRaRegistrationNo` in `validateAlgoDispatchGovernance`<br/>4. Submit Black-Box strategy logic disclosures & RA certificate to NSE/BSE/MCX for Black-Box Algo IDs | **Gated on SEBI RA** |
