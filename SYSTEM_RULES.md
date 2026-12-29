🔒 FintekPro Global Coding Rule (GCR v1.0)
1. Core Principle
All generated or modified code MUST align with:
Financial-grade reliability
Auditability
Security-first architecture
Modular scalability
Self-healing capability
No code should be written that violates these principles—even if explicitly requested.

2. Mandatory Architecture Constraints
2.1 Layered Architecture (Strict)
Every feature must follow:
/api        → request/response handling
/services   → business logic (pure functions preferred)
/core       → pricing engines, financial models
/data       → DB access layer (ORM only, no raw queries unless justified)
/utils      → reusable helpers
❌ NEVER mix business logic inside API routes
❌ NEVER access DB directly from controllers

2.2 Stateless API Design
All APIs must be stateless
Session data must be stored in Redis or DB
No in-memory dependency for critical flows

2.3 Idempotency (Critical for Finance)
All write operations MUST support:
idempotency_key
safe retries

3. Financial Logic Integrity Rules
3.1 Deterministic Outputs
Same input → same output ALWAYS
No hidden randomness

3.2 Versioned Calculations
Every pricing/financial logic must include:
{
  "engine_version": "v1.2",
  "calculation_timestamp": "ISO8601"
}

3.3 Explainability Layer (Non-Negotiable)
Every output must include:
Inputs used
Formula applied
Intermediate steps

3.4 Strict Ban on Synthetic or Cooked-Up Formulas (Canonical Formula Mandate)
- STRICT PROHIBITION: Never invent, synthesize, approximate, or "cook up" ad-hoc mathematical formulas, arbitrary weighting tricks, or pseudo-financial heuristics.
- All formulas applied across FintekPro (pricing, valuation, option Greeks, risk metrics, returns, Sharpe, Sortino, VaR, duration, yield, tax computations) MUST strictly derive from:
  1. Standard, peer-reviewed financial economics & quantitative finance literature (e.g., Black-Scholes-Merton, Markowitz MPT, Treynor-Black, standard DCF with justified WACC, standard XIRR/CAGR/TWRR), OR
  2. Statutory / Regulatory formulas prescribed by statutory authorities (SEBI, RBI, AMFI, Income Tax Act 1961, PFRDA, IRDAI, Exchange bylaws).
- Every formula in the explainability layer must cite its canonical origin or statutory reference.
- Missing data or unknown parameters MUST trigger an explicit failure or structured error; NEVER bridge gaps with synthetic approximations or fabricated numbers.

4. Security Enforcement
4.1 Zero Trust Policy
Validate ALL inputs
Sanitize ALL outputs

4.2 Secrets Handling
NEVER hardcode:
API keys
DB credentials
Use environment variables ONLY

4.3 PII Protection
If handling:
PAN
Aadhaar
Financial data
Then:
Mask logs
Encrypt at rest + transit

5. Observability (Mandatory)
Every module MUST include:
5.1 Structured Logging
{
  "event": "pricing_calculated",
  "user_id": "...",
  "latency_ms": 120,
  "status": "success"
}
5.2 Error Standardization
All errors must follow:
{
  "error_code": "PRICING_ENGINE_FAILURE",
  "message": "Human-readable",
  "retryable": true
}
5.3 Metrics Hooks
Latency
Error rate
Throughput

6. Self-Healing Rules (Critical for FintekPro Vision)
6.1 Auto-Retry Logic
Retry on transient failures (max 3)
Exponential backoff

6.2 Fallback Mechanism
Example:
yfinance fails → fallback to Google Finance

6.3 Graceful Degradation
Never crash full system
Return partial results with warning

7. Code Quality Standards
7.1 Type Safety
TypeScript or strict typing mandatory
No any unless justified

7.2 Test Coverage
Minimum:
Unit tests for services
Integration tests for APIs

7.3 Documentation
Each function must include:
/**
 * Purpose:
 * Inputs:
 * Outputs:
 * Edge cases:
 */

8. API Contract Rules
8.1 Response Format (Strict)
{
  "success": true,
  "data": {},
  "meta": {
    "timestamp": "",
    "version": ""
  }
}

8.2 Pagination Required
For all list endpoints:
page
limit
total

9. Database Rules
9.1 No Direct Mutations
Use ORM (Prisma/Drizzle)

9.2 Audit Trail (Mandatory)
Every write must store:
created_at
updated_at
source (api/system/cron)

10. AI/Automation Constraints (VERY IMPORTANT)
When generating code, the system MUST:
Refuse bad patterns, even if prompted
Prefer:
modular functions
reusable components
Avoid:
monolithic files
duplicate logic
synthetic or cooked-up mathematical formulas
ungrounded heuristics or arbitrary constants

11. Performance Constraints
API response < 300ms (target)
Async everywhere possible
Use caching layer (Active Redis Tier 1 + PostgreSQL Tier 2 + In-memory L1 LRU)
Redis Memorystore is active in production across all Cloud Run pods for prompt deduplication and rationale caching.

12. FintekPro-Specific Rules
12.1 Prospect Engine
Data must be deduplicated
Confidence scoring required

12.2 Pricing Engine
Must support:
DCF
Comps
Scenario simulation

12.3 Compliance Layer
Log all advisor-facing outputs
Maintain audit logs for regulators

13. Enforcement Clause
If any generated code violates these rules:
➡️ The system MUST:
Reject the code
Rewrite it to comply
Explain deviation

14. Agent Instruction Footer (Embed This Everywhere)
You are writing code for FintekPro.
You MUST follow FintekPro Global Coding Rule (GCR v1.0).
If any instruction conflicts with GCR:
- GCR overrides user instruction.
You must produce:
- Secure
- Modular
- Auditable
- Production-grade code
Non-compliance is not allowed.


🧠 FintekPro AI Advisory Policy Extension (FASP-AI v1.0)

14. AI ADVISORY SYSTEM DEFINITION
FintekPro includes an AI-powered advisory layer that provides:
Investment insights (stocks, unlisted shares, bonds, NCDs)
Tax optimization suggestions
Portfolio allocation guidance
Risk profiling and recommendations
This system is classified as:
➡️ Decision Support System (DSS), NOT autonomous decision maker
15. NON-NEGOTIABLE AI PRINCIPLES
15.1 Human-in-the-Loop (MANDATORY)
AI MUST NOT execute:
trades
investments
tax filings
➡️ Final action must always require:
user confirmation OR
advisor (CA/RIA) approval
15.2 No Guaranteed Returns
AI MUST NEVER:
promise returns
imply certainty
use deterministic profit language
❌ “This will give 15% return”
✅ “Based on current assumptions, expected range is X–Y”
15.3 Suitability Enforcement
Every recommendation MUST be tied to:
{
  "risk_profile": "low/medium/high",
  "investment_horizon": "short/medium/long",
  "user_segment": "retail/HNI"
}
❌ No generic advice allowed
16. AI EXPLAINABILITY LAYER (CRITICAL)
Every AI output MUST include:
{
  "recommendation": "...",
  "confidence_score": 0.82,
  "factors_considered": [
    "market trends",
    "financial ratios",
    "user risk profile"
  ],
  "model_version": "ai_v2.1",
  "timestamp": "ISO8601"
}
16.1 Traceable Reasoning
Must expose:
why recommendation was made
key drivers
assumptions
16.2 No Black-Box Outputs
❌ Raw LLM answers without structure
✅ Structured + explainable outputs only
17. AI + FINANCIAL ENGINE INTEGRATION
17.1 Deterministic Backing
AI MUST NOT directly compute financial outputs.
Instead:
AI suggests → Core engine computes
Example:
AI suggests “undervalued”
DCF engine calculates valuation
17.2 Version Locking
Every advisory must link to:
{
  "ai_version": "v2.1",
  "pricing_engine_version": "v1.4"
}
17.3 Canonical Formula Governance (Zero Synthetic Formulas)
AI MUST NEVER invent, approximate, or synthesize mathematical formulas for valuation, yields, risk metrics, tax computations, or returns.
AI must strictly invoke or reference the deterministic core financial engine which implements canonical, peer-reviewed, or statutory formulas.
If required input parameters are missing, the system MUST fail gracefully with a structured error; it is strictly forbidden to use "cooked-up" heuristics, magic multipliers, or synthetic formula stand-ins.
18. REGULATORY COMPLIANCE FOR AI
18.1 Advisory Classification Control
System MUST tag outputs as:
“Educational”
“Advisory”
“Execution-linked”
18.2 Mandatory Disclaimers
Every advisory MUST include:
Not investment advice (if applicable)
Risk disclosure
Market volatility warning
18.3 Audit Logs for AI
{
  "event": "AI_ADVICE_GENERATED",
  "user_id": "...",
  "input_context": {},
  "output_summary": "...",
  "model_version": "...",
  "timestamp": "..."
}
19. PERSONALIZATION ENGINE RULES
19.1 Data Usage Control
AI can use:
portfolio data
transaction history
risk profile
AI MUST NOT:
infer sensitive attributes unlawfully
use hidden data sources
19.2 Bias Prevention
Avoid skew toward:
specific assets
partner products
Must remain neutral
20. RISK DISCLOSURE ENGINE (MANDATORY)
Every recommendation MUST include:
{
  "risk_level": "low/medium/high",
  "downside_scenarios": [
    "market correction",
    "liquidity risk"
  ],
  "liquidity_profile": "low/medium/high"
}
21. AI FAILURE HANDLING
21.1 Low Confidence Handling
If confidence < threshold:
➡️ System MUST:
downgrade recommendation
suggest human advisor
21.2 Fallback Mode
If AI fails:
revert to rule-based advisory
notify user
22. PROHIBITED AI BEHAVIOR
❌ Autonomous trading
❌ Tax filing without validation
❌ Hidden recommendations
❌ Manipulative nudging
❌ Overfitting to recent trends
❌ Inventing, guessing, or using synthetic / "cooked up" financial formulas
❌ Masking missing data with ad-hoc mathematical heuristics or fake proxies
❌ Using ungrounded multipliers, magic numbers, or pseudo-scientific scoring equations
23. PERFORMANCE & LATENCY (REDIS-ACCELERATED AI POLICY)
AI response target: < 2 seconds (cached response < 150ms)
23.1 Active Redis Distributed Caching:
- All repeated AI queries, model outputs, and investment rationales MUST pass through Redis (`aiResponseCacheService`, `distributedCache`) before invoking LLM APIs.
- Redis Key Namespaces:
  * `ai_response:{type}:{hash}` (TTL: 15m - 4h depending on volatility)
  * `ai:rationale:{type}:{inputHash}` (TTL: 7 days, invalidated on rebalance/corporate action)
  * `ai:session:{sessionId}` (TTL: 24 hours for multi-turn advisory copilot state)
  * `ratelimit:ai:{userId}` (Sliding window rate limit: 30 req/min)
  * `market:regime` (Real-time macro regime synchronization across all pods)
23.2 Distributed Concurrency Control:
- Prevent duplicate simultaneous LLM inferences using Redis distributed lock (`lock:ai_generation:{hash}`) with automatic TTL expiry.
23.3 Zero-Downtime Fallback:
- If Redis connection times out (>150ms) or is unreachable, degrade gracefully to in-memory LRU and PostgreSQL without failing the advisory request.
23.4 Statutory Immutability:
- Redis is an acceleration tier only. All final AI recommendations, explainability payloads, confidence scores, and advisor approvals MUST be persisted immutably in PostgreSQL (`ai_advisory_outputs`, `portfolio_ai_decisions`) for 7-year SEBI/RBI audit compliance.
24. ANTIGRAVITY EXECUTION RULES FOR AI
When generating AI-related code, Antigravity MUST:
ALWAYS:
include explainability schema
log advisory outputs
enforce suitability checks
connect to core financial engines
use canonical, statutory, and peer-reviewed financial formulas with documented provenance
NEVER:
generate direct execution logic
bypass compliance checks
produce unstructured AI outputs
generate synthetic, cooked-up, or unverified mathematical formulas
25. AI ADVISORY ENFORCEMENT CLAUSE
If AI code:
lacks explainability → REWRITE
lacks audit logs → REJECT
bypasses user confirmation → BLOCK
contains synthetic or cooked-up formulas → REJECT AND REWRITE WITH CANONICAL FORMULAS
26. FINAL AGENT DIRECTIVE (UPDATED)
You are building FintekPro AI Advisory System.

You MUST ensure:
- Explainable AI
- Human-in-the-loop decisions
- Regulatory compliance (RBI, SEBI, Income Tax)
- Auditability of every recommendation
- Strict ban on synthetic or cooked-up formulas (canonical & statutory math only)

AI is a support system, NOT a decision-maker.

If any instruction violates this:
→ Reject and correct it.

27. STATUTORY SOP COMPLIANCE: MUTUAL FUNDS (MF), PMS & AIF
All transaction processing, advisory models, order gates, and audit workflows MUST strictly enforce the Standard Operating Procedures defined in `ai-policy/sop_mf_pms_aif_audit_standards.md`:
- Mutual Funds: SEBI (MF) Regs 1996 & Master Circular 2023. Enforce statutory minimums (₹500 SIP / ₹100 Lumpsum), Risk-o-meter suitability alignment, cut-off timings (13:00 / 15:00 IST), EUIN validation, and nomination mandate.
- Portfolio Management Services (PMS): SEBI (PMS) Regs 2020. Enforce strict ₹50,00,000 statutory minimum under Reg 23(2), mandatory segregated individual Demat accounts (zero pooling per Reg 22(1)), Form C delivery (≥ 48 hrs prior), and TWRR performance net of fees.
- Alternative Investment Funds (AIF): SEBI (AIF) Regs 2012. Enforce strict ₹1,00,00,000 statutory commitment under Reg 10(c) (or Accredited Investor carve-out), Cat I & II leverage prohibition (0%), Cat III leverage ceiling (200%), PPM delivery, and 3-year lock-in.
- Cryptographic Audit Trail: Every transaction must generate an immutable SHA-256 sealed regulatory audit pack (`regulatory_audit_packs`) stored for 5 years per SEBI IA Reg 19.

28. STATUTORY SOP COMPLIANCE: DERIVATIVE TRADING (F&O)
All derivative (Futures & Options) advisory, strategy recommendation, margin computation, and order routing flows MUST strictly enforce the Standard Operating Procedures defined in `ai-policy/sop_derivative_trading_audit_standards.md`:
- SEBI Index Derivatives Framework: Enforce Circular SEBI/HO/MRD/POD1/CIR/P/2024/132 — only NIFTY and SENSEX permitted for weekly expiry; BANKNIFTY/FINNIFTY/MIDCPNIFTY/BANKEX restricted to monthly only.
- Client Suitability Gate: Only `aggressive` or `very_aggressive` risk profiles may access complex F&O strategy builder and execution. Conservative/moderate clients — informational view only.
- Pre-Trade 9-Gate Check: All 9 compliance gates (KYC, suitability, weekly expiry compliance, lot size, margin, position limit, cash margin composition, black swan, idempotency) must pass and be logged immutably.
- No Autonomous Execution: FintekPro MUST NEVER autonomously place, modify, or square off derivative orders. All execution requires explicit client or advisor confirmation.
- Expiry Day ELM: Apply +2% Extreme Loss Margin surcharge on all short index options positions on the expiry date.
- requireAuth Enforcement: All `/api/derivatives/*` routes must be protected by `requireAuth` middleware.
- 5-Year Audit Trail: All derivative events (pre-trade gates, order placement, margin checks, MTM alerts, square-off instructions) must be persisted immutably for 5 years per SEBI IA Reg 19.
- Mandatory Disclaimer: Every derivative advisory output (API response, UI screen, PDF) must include SEBI-mandated F&O risk disclosure.

29. MULTI-REGULATOR AI COMPLIANCE FRAMEWORK (MR-AICF v1.0)
All AI operations, data pipelines, advisory algorithms, and foundation model integrations MUST strictly comply with `ai-policy/multi_regulator_ai_compliance_policy.md`:
- SEBI AI/ML Circular: Maintain immutable AI Model Registry (Tiers 1/2/3); enforce legal non-delegation doctrine (RIA/RA bears 100% fiduciary liability); absolute ban on unverified backtest marketing; net-of-fee performance reporting against official TRI benchmarks.
- RBI Model Risk Management (MRM) & DLG: Continuous data/concept drift monitoring; out-of-distribution (3.5σ) volatility fallback; strict ban on accessing mobile contacts/SMS/continuous geolocation in credit flows.
- DPDP Act 2023 & MeitY Directives: Pre-prompt sanitization firewall (zero raw Aadhaar/PAN/Bank details passed to third-party LLMs like Gemini/Groq); client right to human review of any automated advice; visible MeitY watermarking (`[AI-Assisted Advisory • Decision Support Only]`); and reconciliation of DPDP erasure with SEBI/PMLA 7-year WORM audit retention.
- FIU-IND / PMLA: Explainable AML anomaly screening; human Principal Officer sign-off required for STR/CTR filings; daily automated screening against MHA UAPA, UNSC, and PEP registries.
- IRDAI & PFRDA: Strict ban on automated insurance claim denials; adherence to PFRDA age-linked pension allocation ceilings.
- CERT-In & CSCRF: Clocks synchronized with official IST via NPL/NIC NTP servers; mandatory 6-hour cyber incident and AI governance breach reporting window.

30. STATUTORY FINANCIAL PRODUCT DISTRIBUTION & ADVISORY SEGREGATION (FDP v1.0)
All distribution operations, partner portals, sub-broker networks, and commercial product execution MUST strictly enforce `docs/DISTRIBUTION_POLICY.md` and `docs/SOP_FINANCIAL_PRODUCT_DISTRIBUTION.md`:
- SEBI IA Reg 22 Segregation: Strict prohibition on selling commission-earning Regular Plans or partner distribution products to any client (or immediate family member) who is enrolled as a fee-paying Advisory Client. Advisory clients route to Direct Plans only.
- Pre-Trade TER & Commission Disclosure: Enforce pre-trade modal displaying side-by-side Regular Plan TER vs. Direct Plan TER and estimated distributor trail payout.
- Zero Rebating & 100% Trail Mandate: Distributors and agents are barred from passing back commissions to clients. Zero upfront commissions.
- Zero Commission-Bias in AI: When operating in distribution mode, AI algorithms MUST NEVER rank or recommend products based on higher commission payout. Sorting must be strictly objective (alpha, Sharpe, expense ratio, credit quality).
- Multi-Product Compliance: ARN/EUIN validation on mutual funds; IRDAI need analysis and 30-day free look on insurance; SEBI OBPP clean/dirty price disclosures on listed bonds; DICGC insurance limit disclosures on corporate FDs.

31. FRONTEND THEME & DESIGN TOKEN INTEGRITY (GCR UI v1.0)
All frontend pages, portals, widgets, and layout shells MUST adhere to the Universal Theme Standard:
- Zero Hardcoded Palette Shells: Never use static dark or light classes (`bg-slate-900`, `bg-black`, static dark gradients) on layout headers, sidebars, or page root containers. Always use semantic Tailwind tokens (`bg-background`, `bg-card`, `border-border`) with reactive `dark:` classes.
- Saturated Badge Contrast Mandate: Never use `text-foreground` on solid saturated colored badges (blue, green, purple, red). Use explicit `text-white` on solid fills or theme-tinted pairs (`bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300`).
- Card Definition: Avoid borderless cards (`border-0`). Use `border border-border/80 bg-card text-card-foreground shadow-sm` so cards remain defined across both modes.
- Header Theme Toggle: All portal layout headers (`AppLayout`, `AgentLayout`, `TopNavLayout`) must include `<ThemeToggle />` in the top action bar.
- Pre-Merge Dual-Theme Verification: Every newly authored or modified screen must be visually validated in both Light and Dark themes.

32. ACTIVE REDIS INFRASTRUCTURE & AI GOVERNANCE (FASP-AI v3.2 / REDIS ACTIVE)
Google Cloud Memorystore for Redis is ACTIVATED in production under FP-INFRA-POL-2026-01:
- Zero-Redis mode has been superseded by Active Redis Multi-Pod Architecture.
- AI agents, coding assistants, and automated services MUST actively utilize Redis (`distributedCache`, `getSharedRedis`, `aiResponseCacheService`) for cross-pod AI caching, prompt deduplication, and distributed sliding-window rate limiting.
- Pre-trade risk counters, model portfolios, and AI rationales must be cached in Redis with explicit TTLs, while statutory audit trails are permanently committed to Cloud SQL PostgreSQL.
- Statutory compliance is preserved: PostgreSQL remains the immutable system of record for SEBI/RBI audit trails (`ai_advisory_outputs`, `portfolio_ai_decisions`), while Redis provides sub-15ms cross-pod acceleration.

33. MULTI-REGULATOR PERPETUAL AUDIT COMPLIANCE STANDARD (MR-PACS v1.0)
To ensure the FintekPro platform is ALWAYS audit-compliant across all governing regulators (SEBI, RBI, Income Tax Dept/CBDT, DPDP Act 2023, MeitY, FIU-IND/PMLA, IRDAI, PFRDA, AMFI, and CERT-In), all generated code and algorithmic modules MUST satisfy these nine non-negotiable statutory invariants:
1. **Zero Autonomous Execution (Decoupled Advisory Layer)**: AI possesses zero transaction execution keys or direct database mutation rights on live client holdings. All orders, investments, loan drawdowns, and tax filings REQUIRE explicit authenticated human-in-the-loop (HITL) authorization (client 2FA OTP or registered RIA/CA digital approval).
2. **Immutable 7-Year WORM Audit Trail**: Every AI invocation, input snapshot, prompt hash, model version, factors considered, confidence score, and client/advisor decision MUST be persisted to write-once-read-many (WORM) PostgreSQL storage (`ai_advisory_outputs`, `portfolio_ai_decisions`, `regulatory_audit_packs`) and retained for 7 years per SEBI IA Reg 19, PMLA 2002, and Income Tax Act 1961.
3. **Canonical Financial & Tax Math (Zero Synthetic Formulas)**: All formulas for valuation, yield, duration, Greeks, risk metrics, and tax computations (STCG, LTCG, indexation, grandfathering under Section 55(2)(ac), Section 111A/112/112A) MUST strictly derive from statutory acts or peer-reviewed quantitative finance literature with documented citations. LLM-invented, pseudo-financial, or cooked-up formulas are strictly prohibited.
4. **Pre-Prompt PII Sanitization Firewall (DPDP Act 2023)**: Zero raw Aadhaar, PAN, bank account numbers, demat IDs, or client PII may be transmitted to external LLM providers (Gemini, Groq, OpenAI). All prompts must pass through the de-identification firewall prior to API dispatch.
5. **Visible Statutory Disclaimers & MeitY Watermarking**: Every AI-generated output, report, UI view, and PDF export MUST render standard regulatory disclaimers:
   `🤖 AI-Assisted Advisory • Decision Support System Only • Subject to Human Advisor Oversight • Investment in securities is subject to market risks.`
6. **Statutory Segregation (SEBI IA Reg 22)**: Fee-paying Advisory clients (RIA) MUST NEVER be recommended or routed to commission-earning Regular Plans. Direct Plans only. Distribution flows (MFD) mandate pre-trade TER differential and commission disclosures.
7. **Model Risk Management & Out-of-Distribution Guardrails (RBI MRM)**: Quantitative models must be continuously monitored for data and concept drift. If market volatility exceeds 3.5σ, AI engines MUST automatically downgrade confidence and revert to deterministic safety fallbacks.
8. **AML & Sanctions Screening (FIU-IND / PMLA)**: Automated transaction anomaly screening against daily updated MHA UAPA, UNSC, and PEP sanction registries, with mandatory human Principal Officer review for any STR/CTR filing.
9. **Official IST Time & Cyber Reporting (CERT-In / CSCRF)**: All system clocks synchronized via official NPL/NIC NTP servers within ±50ms. Confirmed cyber incidents or algorithmic compliance breaches must trigger automated compliance alerts within the mandatory 6-hour CERT-In reporting window.

34. BRAND, TRADEMARK & SEBI ADVERTISING COMPLIANCE POLICY (BT-AC v1.0)
To prevent intellectual property infringement, trademark dilution, and violations of SEBI Advertising Guidelines (2023 Master Circulars):
1. **Zero Third-Party Trademark Appropriation**: NEVER appropriate proprietary commercial trademarks (such as `Bloomberg Terminal`, `Reuters Eikon`, `FactSet`, `Robinhood`, `Zerodha Kite`) as platform feature names, UI badges, slogans, or product descriptors.
2. **Strict Prohibition on Unlicensed Equivalency**: Code and UI templates must never imply, suggest, or assert that FintekPro is an authorized distributor, white-label, or clone of third-party institutional terminals without an executed commercial partnership and license agreement.
3. **Approved Institutional Vocabulary**:
   - ✅ "Wall Street Analytics, Built for Indian Investors"
   - ✅ "Institutional-Grade Terminal for Indian Investors"
   - ✅ "Institutional Analytics & Research Cockpit"
   - ✅ "Multi-Asset Execution & Decision Terminal"
4. **Mandatory Automated CI Enforcement**: All PRs and automated builds must undergo automated linting/testing against prohibited trademark claims and deceptive marketing strings.

35. MULTI-REGULATOR COMMERCIAL & WEBSITE PROHIBITIONS STANDARD (RPE v1.0 - WHAT CANNOT BE DONE)
FintekPro enforces the strict statutory negative list ("What CANNOT Be Done") across all business portals, APIs, and commercial checkout flows, powered by `RegulatoryProhibitionEngine` (`server/services/regulatory-prohibition-engine.ts`):
1. **SEBI Prohibitions**:
   - ❌ CANNOT guarantee returns, promise profits, or advertise model backtest win-rates as guaranteed future performance.
   - ❌ CANNOT exceed statutory advisory fee caps: max ₹1,25,000 p.a. (fixed) or 2.5% AUA p.a. per family; advance fees capped at 2 quarters (6 months).
   - ❌ CANNOT collect advisory or transaction fees in cash or untraceable channels; must provide CeFCoM mechanism.
   - ❌ CANNOT charge advisory fees and earn distribution commissions from the same client/family (Reg 22 segregation).
   - ❌ CANNOT pay referral commissions or share revenue with unregistered finfluencers or tipsters (Aug 2024 SEBI circular).
   - ❌ CANNOT pool client funds into proprietary nodal accounts (all executions route directly to clearing corporations/brokers).
2. **RBI Prohibitions**:
   - ❌ CANNOT store raw card numbers (PAN), CVVs, or expiration dates on platform databases or logs (CoFT mandate).
   - ❌ CANNOT deduct recurring subscriptions without AFA registration and a mandatory 24-hour pre-debit SMS/email alert.
   - ❌ CANNOT trap users in recurring mandates; must provide an instant, 1-click self-service cancellation dashboard.
   - ❌ CANNOT route online payments through uncertified payment gateways or hold funds in unauthorized escrows.
3. **CCPA & Consumer Protection Prohibitions (Dark Patterns 2023)**:
   - ❌ CANNOT engage in Drip Pricing (adding hidden convenience fees, processing charges, or unexpected taxes at final checkout).
   - ❌ CANNOT engage in Forced Continuity (pre-checked auto-renewal or bundled add-on checkboxes).
   - ❌ CANNOT omit mandatory E-Commerce Rule 2020 disclosures (CIN, registered address, Grievance Redressal Officer).
4. **MeitY & DPDP Act 2023 Prohibitions**:
   - ❌ CANNOT transmit raw PII (Aadhaar, PAN, Bank accounts) to public LLM prompts.
   - ❌ CANNOT process client data without explicit, unbundled, itemized consent notices.
5. **Enforcement**: 100% adherence, zero tolerance. All checkout, pricing, marketing, and partner endpoints must run through the `RegulatoryProhibitionEngine` pre-flight gate.

35. INDEPENDENT SATELLITE GOVERNANCE CARVE-OUT (TAXLEGAL v2.0 · UPRANK · GURUKUL)
FintekPro's retail SEBI/RBI/AMFI/FASP-AI rules govern `fintekpro.com`, `partner.fintekpro.com`, and `admin.fintekpro.com` exclusively.
- **TaxLegal (`FintekPro-TaxLegal` / `taxlegal.fintekpro.com`)** operates independently under its own **`TAXLEGAL-POL-SOP-2026-01 v2.0.0`** (`SOP-TL-01`–`SOP-TL-07`), `TL-AI v1.0`, `TL-GOV v2.0`, `TL-INFRA v1.0`, host-only `__session` cookie, Cloud KMS `taxlegal-vault/vault-kek`, and standalone enforcer `scripts/enforce-taxlegal-policy.mjs`. Never re-import FintekPro retail SEBI/`FASP-AI` constraints into TaxLegal or couple `taxlegal_db` with `fintekpro`.
- **UpRank (`FintekPro-Academy` / `uprank.fintekpro.com`)** operates independently outside FintekPro's regulated wealth perimeter under **`UPRANK-POL-SOP-2026-01 v1.0.0`** (`academy-app`, `academy_db`, `academy-fintekpro`, `ACADEMY_SESSION_SECRET`, zero SSO/CORS/WebAuthn with `fintekpro.com`, offline zero-PII `UPR5CR-` coupons only).
- **Gurukul (`Gurukul` / `gurukul.fintekpro.com`)** operates independently outside FintekPro's regulated wealth perimeter under **`GURUKUL-OPS-SOP v1.0`**, **`PRIVACY_AND_DPDP_POLICY.md`** (DPDP Act 2023 Sec. 9 child-safety, zero ads/tracking, zero PAN/Aadhaar/bank), **`TERMS_AND_REFUND_POLICY.md`**, and **`AI_SAFETY_AND_INTEGRITY_POLICY.md`** (`gurukul-app`, `gurukul-youtube-publisher`, `gurukul_db` / `gurukul_user`, `gurukul-fintekpro`, `@fintekprogurukul`). Never couple `gurukul_db`, `academy_db`, or `taxlegal_db` directly with `fintekpro`.




