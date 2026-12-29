# Standard Operating Procedure (SOP): DPDP Data Privacy & LLM Sanitization Firewall

**Document Code**: `FINTEK-SOP-DPDP-LLM-2026-02`  
**Standard Version**: SOP-DPDP-1.3.0  
**Effective Date**: December 29, 2026  
**Governing Authorities**: Digital Personal Data Protection Act, 2023 (DPDP Act), Data Protection Board of India (DPBI), and Ministry of Electronics and Information Technology (MeitY)  
**Applicability**: Software Engineering, Security Operations, Data Protection Officer (DPO), Customer Support, AI Engineering  

---

## 1. Statutory Mandate & Purpose

Under the **Digital Personal Data Protection Act, 2023 (DPDP Act)**, FintekPro operates as a **Significant Data Fiduciary (SDF)** handling sensitive financial, biometric, and identity information of Indian citizens (Data Principals).

Because FintekPro leverages commercial foundation models (Google Gemini, Groq, Cerebras, Anthropic) for advisory, portfolio synthesis, and query resolution, this SOP establishes the non-negotiable **LLM Pre-Prompt Sanitization Firewall**, customer consent workflows, multilingual notice delivery, and statutory protocols to protect client privacy under Indian law.

---

## 2. Granular Consent & 22 Scheduled Languages Mandate (DPDP Section 5 & 6)

1. **Multilingual Notice Delivery (DPDP Section 5(3))**:
   - The platform provides data processing notices and consent forms in **English or any of the 22 languages specified in the Eighth Schedule to the Constitution of India** (including Hindi, Bengali, Marathi, Telugu, Tamil, Gujarati, Kannada, Odia, Malayalam, Punjabi, etc.).
   - The user can toggle their preferred language on the consent modal at any point.
2. **Itemized, Affirmative Consent (DPDP Section 6)**:
   - Clear, granular, and affirmative itemized consent must be captured before utilizing client portfolio, banking, or tax records for algorithmic analysis.
   - Bundled, pre-checked, or deceptive dark-pattern checkboxes are strictly prohibited.
3. **Purpose Limitation & Training Ban**:
   - Client transaction histories may only be processed for the explicit purpose agreed upon (e.g. *"Generate personalized mutual fund rebalancing proposal"*).
   - Client financial data **must never be used to train, fine-tune, or calibrate public or third-party AI foundation models**.
4. **Intuitive Withdrawal of Consent**:
   - Clients maintain an instant toggle within the portal settings to withdraw consent for AI processing. Upon withdrawal, all automated model evaluations cease immediately.

---

## 3. Data Protection Officer (DPO) & Statutory Penalties

1. **Resident Data Protection Officer (DPO)**:
   - In adherence to DPDP Act Section 10, FintekPro designates an India-based Data Protection Officer responsible for statutory liaison with the Data Protection Board of India (DPBI) and handling Data Principal grievances within **7 business days**.
2. **Statutory Penalties for Non-Compliance**:
   - Platform engineers and security architects must note the statutory penalties enforceable under the DPDP Act Schedule:
     - **Up to ₹250 Crore**: Failure of Data Fiduciary to adopt reasonable security safeguards to prevent personal data breaches.
     - **Up to ₹200 Crore**: Failure to notify the Data Protection Board of India (DPBI) and affected Data Principals of a data breach.
     - **Up to ₹200 Crore**: Breach in observance of additional obligations in relation to children.

---

## 4. The LLM Pre-Prompt Sanitization Firewall

Every external call to a Large Language Model API (Google Gemini, Groq, Anthropic, etc.) must transit through the central middleware [`ai-service.ts`](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/server/services/ai-service.ts) and the **Pre-Prompt Sanitizer**:

```
Client Prompt / Financial Context
             │
             ▼
┌──────────────────────────────────────────────┐
│       PRE-PROMPT SANITIZATION FIREWALL       │
│  • Strip full Aadhaar (12 digits)            │
│  • Mask PAN to format: ABCDE****F            │
│  • Tokenize Bank / Demat Account numbers     │
│  • Pseudonymize Client Name & Address        │
│  • Round granular account balances to bands  │
└──────────────────────┬───────────────────────┘
                       │
                       ▼ Sanitized / Tokenized Payload
┌──────────────────────────────────────────────┐
│     EXTERNAL LLM API (Gemini / Groq / etc.)  │
│     *Enforced Zero Data Retention (ZDR)*     │
└──────────────────────┬───────────────────────┘
                       │
                       ▼ Raw LLM Response
┌──────────────────────────────────────────────┐
│         POST-INFERENCE DETOKENIZER           │
│  • Restore local display entities            │
│  • Enforce canonical math & explainability   │
│  • Attach MeitY AI Watermark Badge           │
└──────────────────────┬───────────────────────┘
                       │
                       ▼
            Client / Advisor Screen
```

### 4.1 Sanitization Rules Matrix
| Data Attribute | Incoming Format | Sanitized Format Sent to LLM | Action |
| :--- | :--- | :--- | :--- |
| **Aadhaar Number** | `1234 5678 9012` | `[REDACTED_AADHAAR]` | Completely stripped |
| **PAN Card** | `ABCDE1234F` | `ABCDE****F` | Last 4 characters masked |
| **Bank Account** | `918237491823` | `[BANK_ACCT_END_1823]` | Replaced with token |
| **Demat BO ID** | `1208160012345678` | `[DEMAT_END_5678]` | Replaced with token |
| **Investor Name** | `Sangram Mohanty` | `Investor_Client_Alpha` | Pseudonymized |
| **Portfolio Value** | `₹48,27,914.32` | `₹48 Lakhs (HNI Tier)` | Binned to brackets |

### 4.2 Zero Data Retention (ZDR) Verification
- All enterprise API agreements with foundation model providers must guarantee **Zero Data Retention (ZDR)**. Prompts and completions cannot be logged, cached, or reviewed by third-party vendor human evaluators.

---

## 5. Contestability & Right to Human Advisor Review (DPDP Section 12)

1. **Statutory Right to Challenge**:
   - Any client who receives an automated risk classification, loan eligibility rating, or model portfolio proposal has the statutory right to contest the decision.
2. **One-Click Human Review Trigger**:
   - The UI surfaces a prominent `Request Certified Human Review` button.
   - Routes the complete advisory dossier to a certified SEBI-registered RIA or Chartered Accountant within the internal compliance dashboard.
   - The human advisor must deliver an independent review report within **48 business hours**.

---

## 6. Reconciling DPDP Erasure with SEBI & PMLA Statutory Retention

FintekPro resolves the regulatory interaction between **DPDP Section 12 (Right to Erasure)** and **SEBI / PMLA Statutory Record Retention (7 Years)** as follows:

```mermaid
flowchart TD
    A[Client Submits Erasure Request] --> B{Data Category Verification}
    B -->|Marketing & Behavioral Profile| C[Immediate & Permanent Purge<br/>Zero Trace in DB/Cache within 72h]
    B -->|Statutory KYC, Audit Logs, Trade Receipts| D[Cryptographic Quarantine Vault]
    D --> E[Redact Non-Essential PII]
    E --> F[Retain Immutable WORM Hash for 7 Years<br/>Per SEBI IA Reg 19 & PMLA 2002]
    F --> G[Purge Upon 7-Year Expiry]
```

1. **Immediate Erasure (within 72 hours)**:
   - Marketing email lists, behavioral browsing cookies, unsubmitted draft proposals, and app engagement telemetry are permanently erased.
2. **Mandatory 7-Year Statutory Retention**:
   - KYC identity verification packs, signed RIA advisory agreements, risk profile logs, order execution receipts, and audit trail hashes **must be retained for 7 years** per SEBI (Investment Advisers) Regulations, 2013 (Reg 19) and PMLA 2002.
   - Such data is severed from live search indices and moved to a cold, encrypted, append-only WORM compliance vault accessible only upon court or regulatory subpoena.

---

## 7. MeitY AI Advisory & Watermarking Standards

1. **Visual Watermarking Badge**:
   - Every client-facing screen, exported PDF, or email containing AI-generated advisory narratives must feature the mandatory MeitY badge:
     ```
     🤖 AI-Assisted Advisory • Decision Support System Only • Subject to Certified Human Review
     ```
2. **Cryptographic Metadata Header**:
   - Exported PDFs and API responses embed an immutable header:
     ```json
     {
       "x_fintek_ai_governance": {
         "generated_by": "FintekPro AI Core",
         "model_engine": "gemini-2.5-flash@2026",
         "prompt_template_version": "portfolio_review@1.2",
         "fasp_compliance_status": "VERIFIED_CANONICAL",
         "timestamp": "2026-11-05T09:30:00Z"
       }
     }
     ```

---

## 8. Perimeter Carve-Outs: Independent Satellite Platforms (`TaxLegal` · `UpRank` · `Gurukul`)

This SOP (`SOP-DPDP-1.3.0`, SDF / `FASP-AI`) governs **`fintekpro.com`**, **`partner.fintekpro.com`**, and **`admin.fintekpro.com`** exclusively. The three separated satellite platforms operate under their own independent DPDP privacy and AI firewall policies:

### 8.1 TaxLegal Data Processor & `TL-AI v1.0` Firewall (`TAXLEGAL-SOP-SEC-2026-03`)
Standalone **`taxlegal.fintekpro.com`** (`FintekPro-TaxLegal`, `taxlegal-app`, `taxlegal_db`) operates independently under **`TAXLEGAL-POL-SOP-2026-01 v2.0.0`** and **`TAXLEGAL-SOP-SEC-2026-03`** (`SOP-TL-04` & `SOP-TL-06`):
1. **DPDP Role Reversal**: The **CA Firm, CS Firm, or Advocate Chamber** is the **Data Fiduciary** (and privileged counsel under **BSA 2023 Sec. 132–134**); TaxLegal acts strictly as a **Contracted B2B Data Processor**.
2. **Cloud KMS Hardware Vault**: Client ITD/GSTN/TRACES/MCA portal credentials are envelope-encrypted using per-credential AES-256-GCM DEKs wrapped by Google Cloud KMS (`projects/fintekpro/locations/asia-south1/keyRings/taxlegal-vault/cryptoKeys/vault-kek`), with **8-year SA 230 / IT Act Sec. 149 WORM retention** on working papers and immediate credential purge on mandate termination.
3. **`TL-AI v1.0` Practice-Safe Firewall**: Masks **PAN**, **Aadhaar**, and **account-context Bank Account numbers** while preserving **ITD DINs**, **GSTN ARNs**, **MCA SRNs**, **IFSC codes**, and verbatim legal/contractual clauses (zero `FASP-AI` phrase-scrubbing).

### 8.2 UpRank Independent Learner Privacy (`UPRANK-POL-SOP-2026-01 v1.0.0`)
Standalone **`uprank.fintekpro.com`** (`FintekPro-Academy`, `academy-app`, `academy_db`) operates strictly outside FintekPro's regulated SDF/KYC perimeter:
1. **Minimal Non-KYC Data**: Stores learner email/account, exam progress, `UPR-` certificates (legacy `FPA-` continuity), and billing metadata only — **zero** PAN, Aadhaar, demat, bank, or portfolio PII.
2. **Zero Shared Identity**: No FintekPro SSO, cookies, CORS, or WebAuthn; partner ₹5 Cr AUM 40% coupons (`UPR5CR-`) carry **zero PII** and are verified offline via HMAC-SHA256 (`UPRANK_COUPON_SIGNING_SECRET`).

### 8.3 Gurukul DPDP Act 2023 Section 9 Child-Safety Privacy (`PRIVACY_AND_DPDP_POLICY.md`)
Standalone **`gurukul.fintekpro.com`** (`Gurukul`, `gurukul-app`, `gurukul_db` / `gurukul_user` hosted in `asia-south1`) enforces dedicated minor-protection rules under **DPDP Act, 2023 Section 9**:
1. **Verifiable Parental Consent (<18)**: Learners under 18 (Bal Vatika, Primary, Middle, Secondary) require parent or legal guardian consent.
2. **Zero Behavioral Tracking & Zero Sensitive KYC**: Zero third-party ad trackers, behavioral profiling, or targeted ads; zero collection/storage of PAN, Aadhaar, or bank credentials; `scrypt` salted password hashing and `HttpOnly; Secure; SameSite=Lax` cookies.
3. **Parental Rights & Zero-PII Bridges**: Verified parental deletion requests (`privacy@fintekpro.com`) are honored within **7 working days**. Cross-perimeter communication with FintekPro is strictly limited to **zero-PII federated telemetry** (`GURUKUL_PUBLISHER_API_KEY`) and stateless `GRKREF-` referral tokens.
