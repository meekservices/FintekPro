# FintekPro Global Coding Rules (GCR v1.1 + FASP-AI v1.0)
**Effective Date:** March 2026  
**Audience:** All Engineers, Contributors, CI/CD Pipelines, and AI Agents  
**Authority:** Architectural & Compliance Committee  

---

## 1. Cost & Performance Optimization Mandate (GCR v1.1)

All architectural proposals, infrastructure modifications, and code generated for FintekPro **MUST prioritarily recommend cost- and performance-optimized solutions**. 

Before proposing any new cloud resource, tier upgrade, or external API consumption, every solution must satisfy the **Three-Pillar Optimization Assessment**:

| Pillar | Requirement | Standard |
| :--- | :--- | :--- |
| **1. Performance Optimization** | Sub-50ms engine latencies; <15ms cached lookups | Enforce composite & trigram indexes, stream processing, and pre-computed EOD metrics. |
| **2. Cost Optimization** | Zero-waste infrastructure; minimize cloud & vendor API bills | Exhaust native database capabilities (advisory locks, in-memory TTL caching, connection reuse) before provisioning new paid GCP or third-party services. |
| **3. Regulatory Simplicity** | 100% SEBI, RBI, and CERT-In compliant | Ensure solutions do not introduce unnecessary audit surface areas, external dependencies, or security overhead. |

### Practical Cost-Performance Directives:
1. **Serverless Scale-to-Zero & Ephemeral Jobs**:
   - Heavy batch data ingestion (AMFI NAVs, stock synchronizations, MCA filings) must run on ephemeral Cloud Run Jobs or Cloud Schedulers rather than long-running, over-provisioned web instances.
2. **Third-Party API Billing Protection**:
   - Every external call to billable APIs (Upstox, IRIS KFintech, Cashfree, Probe42, Twilio) must pass through a local deduplication and caching gate to prevent duplicate billable hits.
3. **Database Efficiency Over Raw Hardware**:
   - Resolve query bottlenecks through precise indexing (`pg_trgm`, compound B-Trees) and query optimization before suggesting vertical instance scaling.
4. **Active Redis Architecture (Post-Activation Mode)**:
   - In accordance with `docs/REDIS_ACTIVATION_AND_INFRASTRUCTURE_POLICY.md`, **Google Cloud Memorystore for Redis is ACTIVATED and LIVE in production**.
   - All AI advisory services, recommendation engines, and rate limiters MUST actively leverage the shared Redis tier (`distributedCache`, `getSharedRedis`, `aiResponseCacheService`) as Tier 1 for cross-pod AI inference caching, prompt deduplication, distributed sliding-window rate limiting, and real-time market regime distribution.
   - Statutory compliance is preserved: PostgreSQL remains the immutable system of record for SEBI/RBI audit trails (`ai_advisory_outputs`, `portfolio_ai_decisions`), while Redis provides sub-15ms cross-pod acceleration.
   - Graceful fallback: If Redis times out (>150ms) or is unreachable, the system automatically degrades to in-process memory LRU and PostgreSQL without interrupting user advisory flows.

---

## 2. Core Architecture & Layering

- **Strict Layered Separation**: `/api` (routing & HTTP validation) $\rightarrow$ `/services` (business logic) $\rightarrow$ `/core` (mathematical engines) $\rightarrow$ `/data` (storage adapters) $\rightarrow$ `/utils`.
- **Zero Business Logic in Routes**: API route handlers must only parse/validate input and delegate to service modules.
- **ORM-Only Database Access**: Never access the database directly from controllers; use Drizzle ORM exclusively. No raw SQL mutations.
- **Stateless Operations**: All application pods must remain stateless. Distributed locks and state reside in Cloud SQL or configured distributed backends.
- **Idempotency & Retries**: All write operations (orders, payments, KYC submissions) must require idempotency keys and support safe, idempotent retries.

---

## 3. Financial Logic & Valuation Integrity

- **Deterministic Financial Calculations**: Same input $\rightarrow$ Same output ALWAYS. No hidden randomness or stochastic simulation without a fixed seed.
- **Audit Metadata on Financial Outputs**: Every calculation output must include `engine_version`, `calculation_timestamp`, and an explainability block exposing inputs and formulas applied.
- **Zero-Synthetic Data Mandate**: In production, financial recommendations and pricing must derive strictly from authentic partner feeds (AMFI, NSE, BSE, Upstox, FBIL, CCIL). Fallbacks must never contain speculative future estimates.
- **Zero-Synthetic Calculations Mandate**: Arbitrary scalar multipliers (e.g. `nifty * 1.0016`), proxy factor scaling (`SPY * 10`, `QQQ * 41.5`), fabricated cross currency rates (`usdInr * 1.085`), or heuristic spreads are strictly prohibited. All metrics must bind directly to authentic quotes or canonical peer-reviewed / statutory equations (governed by [SOP-SDCG-01](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/SOP_SYNTHETIC_DATA_AND_CALCULATION_GOVERNANCE.md)).

---

## 4. Security & Data Protection

- **Zero Trust Input Validation**: Validate all inputs using Zod or typed schemas; sanitize all outputs.
- **Zero Secrets in Source Code**: Never hardcode API keys, tokens, or credentials. All secrets resolve through GCP Secret Manager.
- **Masking & Encryption**: PAN, Aadhaar, bank accounts, and personal identifiers must be masked in application logs and encrypted at rest using Cloud KMS.

---

## 5. Observability & Self-Healing

- **Structured Telemetry**: Every engine and service must emit structured logs: `{ event, user_id, latency_ms, status }`.
- **Structured Error Schema**: All errors must follow: `{ error_code, message, retryable }`.
- **Graceful Degradation**: If an external data provider fails, the system must fall back to the next pricing waterfall tier (e.g., Live WS $\rightarrow$ EOD Close) without crashing the user session.

---

## 6. AI Advisory System (FASP-AI v1.0)

- **Decision Support System Only**: AI never autonomously executes trades, investments, or statutory filings. Final action requires user or registered advisor (RIA) authorization.
- **Prohibition on Return Guarantees**: AI must NEVER promise financial returns or use deterministic profit language.
- **Suitability Grounding**: Every recommendation must be strictly grounded in the client's `risk_profile`, `investment_horizon`, and `user_segment`.

---

## 7. Frontend Theme & Design Token Standards (GCR UI v1.0)

- **Zero Hardcoded Palette Shells**: Layout headers, sidebars, cards, and root containers must never use static dark or light classes (`bg-slate-900`, `bg-gray-900`, `bg-black`, static dark gradients). Always use semantic tokens: `bg-background`, `bg-card`, `bg-secondary/30`, `border-border` with reactive `dark:` modifiers.
- **Saturated Badge Contrast Mandate**: Never apply `text-foreground` over saturated colored backgrounds (e.g. `bg-blue-600`, `bg-emerald-600`, `bg-purple-600`). Use explicit `text-white` on solid saturated fills, or theme-tinted pairs (`bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300`).
- **Card Contrast**: Avoid borderless cards (`border-0`). Use `border border-border/80 bg-card text-card-foreground shadow-sm` to maintain clarity and visual hierarchy across both modes.
- **Universal Header Theme Controls**: All portal layouts (`AppLayout`, `AgentLayout`, `TopNavLayout`) must expose `<ThemeToggle />` in the primary top header.
- **Dual-Theme Verification Gate**: All new pages, components, and widgets must be validated in both Light and Dark themes before merge and deployment.

---

## 8. Brand, Trademark & Advertising Compliance (GCR BT-AC v1.0)

FintekPro strictly enforces SEBI Advertising Guidelines (2023 Master Circulars), the Trade Marks Act, 1999, and the Consumer Protection Act, 2019:
- **Zero Third-Party Trademark Appropriation**: Never use protected third-party brand names or trademarks (e.g. `Bloomberg Terminal`, `Reuters Eikon`, `FactSet`, `Robinhood of India`, `Zerodha Kite`) as product badges, page titles, headlines, metadata descriptions, or software claims.
- **Strict Prohibition on Unlicensed Equivalency**: Claiming direct equivalence to proprietary commercial systems (e.g., "The Bloomberg Terminal for Indian Investors", "Indian Bloomberg") is illegal under passing-off and trademark infringement laws, and constitutes deceptive advertising under SEBI regulations.
- **Approved Institutional Terminology**: When conveying sophisticated quantitative or institutional capabilities, use descriptive, non-infringing vocabulary:
  - ✅ *"Wall Street Analytics, Built for Indian Investors"*
  - ✅ *"Institutional-Grade Terminal for Indian Investors"*
  - ✅ *"Institutional Research & Analytics Cockpit"*
  - ✅ *"Multi-Asset Execution & Decision Terminal"*
- **Nominative Fair Use Disclaimers**: If a third-party brand is referenced purely for factual citation or data indexing (e.g., "JP Morgan GBI-EM Index", "MSCI World Index"), it must appear in an explanatory body context with statutory attribution and a clear non-affiliation disclaimer:
  `[Brand]® is a registered trademark of its respective owner. FintekPro is an independent platform and is not affiliated with or endorsed by [Brand].`
- **Ban on Deceptive or Deterministic Marketing Language**: Marketing headers, landing pages, and CTAs must never promise "guaranteed returns", "zero-risk trading", "sure-shot AI profits", or "algorithmic alpha" without certified SEBI disclosures and market risk warnings.

---

## 9. Website Fee Collection, Commercial Checkout & Anti-Dark-Pattern Rules (GCR WFC v1.0)

All commercial fee checkout, subscription engines, pricing tables, and payment gateway interactions are governed by [`POLICY_AND_SOP_WEBSITE_COMMERCIAL_FEE_COLLECTION.md`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/POLICY_AND_SOP_WEBSITE_COMMERCIAL_FEE_COLLECTION.md) under a **100% Adherence, Zero Exception** policy:
- **Zero Drip Pricing**: Pricing tables and checkout interfaces must explicitly show total cost including 18% GST and any statutory breakdown. No surprise convenience or payment fees on final steps.
- **Zero Forced Continuity**: Checkboxes for auto-renewals, recurring billing, or optional modules must never default to pre-checked (`checked={false}`).
- **RBI Card Tokenization (CoFT)**: Cardholder PANs and CVVs must NEVER touch application servers, memory, or logs. Use client-side hosted SDKs of RBI-authorized Payment Aggregators (Razorpay/Cashfree).
- **24-Hour Pre-Debit Alert**: Every recurring subscription deduction must have an automated SMS/email alert sent at $T-24$ hours with an immediate 1-click cancellation link.
- **SEBI Fee Cap Verification Gate**: In advisory/research workflows, [`fee-calculator-service.ts`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/server/services/fee-calculator-service.ts) must programmatically verify that cumulative client family fees do not exceed statutory limits (₹1.25L fixed or 2.5% AUA; max 6-month advance) and offer CeFCoM.
- **GST Invoicing**: Successful transactions must automatically generate a compliant GST Tax Invoice with SAC 9971/9983, GSTIN, and place of supply breakdown.

---

## 10. Independent Satellite Platform Policy & SOP Demarcation (GCR SAT-GOV v1.0)

FintekPro's `GCR v1.0`, `FASP-AI v1.0`, and retail SEBI/RBI/AMFI policies apply strictly to `FintekPro` (`fintekpro-app`, `fintekpro.com`, `partner.fintekpro.com`, `admin.fintekpro.com`).
- **TaxLegal by FintekPro (`FintekPro-TaxLegal` / `taxlegal.fintekpro.com`)** is an independently governed B2B Statutory & Legal Practice SaaS platform operating under **`TAXLEGAL-POL-SOP-2026-01 v2.0.0`** (`SOP-TL-01`–`SOP-TL-07`), `TL-AI v1.0`, `TL-GOV v2.0`, `TL-INFRA v1.0`, and `scripts/enforce-taxlegal-policy.mjs` (`taxlegal-app`, `taxlegal_db`, `__session`, Cloud KMS `taxlegal-vault/vault-kek`). Cross-perimeter interaction is restricted exclusively to the optional HMAC-SHA256 `TLCG-` / `TLSSO-` bridge (`TAXLEGAL_BRIDGE_SIGNING_SECRET`).
- **UpRank by FintekPro (`FintekPro-Academy` / `uprank.fintekpro.com`)** is an independently governed Continuing Education & certification-prep platform operating under **`UPRANK-POL-SOP-2026-01 v1.0.0`** (`academy-app`, `academy_db`, `academy-fintekpro`, `ACADEMY_SESSION_SECRET`, `youtube-nocookie.com` embeds only, zero GCP/Firebase MP4 hosting). Legacy `academy.fintekpro.com` is `301`-redirected. Only permitted bridge: offline HMAC-SHA256 zero-PII `UPR5CR-` partner coupons (`UPRANK_COUPON_SIGNING_SECRET`) and read-only federated telemetry (`CAPS`/`AQS`).
- **Gurukul by FintekPro (`Gurukul` / `gurukul.fintekpro.com`)** is an independently governed K-12 & Beyond-12 academic platform operating under **`GURUKUL-OPS-SOP v1.0`**, **`PRIVACY_AND_DPDP_POLICY.md`** (DPDP Act 2023 Sec. 9 verifiable parental consent, zero behavioral tracking/ads, zero PAN/Aadhaar/bank credentials), **`TERMS_AND_REFUND_POLICY.md`** (Cashfree primary + PhonePe failover, `GRK_` orders, 7-day refund), and **`AI_SAFETY_AND_INTEGRITY_POLICY.md`** (`AI Guru` Socratic pedagogy, `gurukul-mastery-v1.0.0`) on isolated `gurukul-app`, `gurukul-youtube-publisher` (`@fintekprogurukul`), `gurukul_db` (`gurukul_user`), and `gurukul-fintekpro`. Only permitted bridges: zero-PII federated telemetry (`GURUKUL_PUBLISHER_API_KEY`) and stateless zero-PII `GRKREF-` referral coupons.

