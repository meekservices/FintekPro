# Policy & SOP: GIFT City (IFSC) Inbound & Outbound Investment Operations

**Document ID:** `FINTEKPRO-POL-GIFT-001`  
**Version:** `2.0.0` (Finance Act 2025 & IFSCA Compliant)  
**Jurisdiction Code:** `IN-IFSC` (Gujarat International Finance Tec-City — International Financial Services Centre)  
**Governing Regulators:** IFSCA · RBI (FEMA / LRS / OI Rules 2022) · CBDT (Income Tax Act, 1961) · FIU-IND (PMLA)  
**Compliance Standard:** FintekPro GCR v1.0 · FASP-AI v1.0 · IFSCA (AML, CFT and KYC) Guidelines, 2022  

---

## 1. Purpose & Scope

This Policy and Standard Operating Procedure (SOP) governs **all cross-border investment, custody, FX settlement, and advisory flows** routed through GIFT City IFSC on FintekPro across two distinct regulatory corridors:

1. **INBOUND Corridor (Offshore → India via IFSC):** Non-Resident Indians (NRIs), Overseas Citizens of India (OCIs), Foreign Portfolio Investors (FPIs), Foreign HNIs, Family Offices, and Sovereign Wealth Funds investing in Indian assets or IFSC-domiciled Category I/II/III AIFs, Specified Funds, and USD/FCY deposits/bonds.
2. **OUTBOUND Corridor (India → Global Markets via IFSC):**
   - **Resident Individuals:** Investing in global equities, ETFs, bonds, and IFSC feeder funds under the **RBI Liberalised Remittance Scheme (LRS)** (\$250,000 USD annual cap per financial year).
   - **Indian Corporates / LLPs / Registered Partnerships:** Investing under **FEMA (Overseas Investment) Rules, 2022** — Overseas Portfolio Investment (**OPI**, capped at 50% of net worth) and Overseas Direct Investment (**ODI**).

---

## 2. INBOUND Corridor Policy & SOP (Foreign / NRI → India via IFSC)

### 2.1 Eligibility & KYC / AML / Sanctions Controls (Fail-Closed)
Every inbound investor MUST pass the following automated compliance gates before onboarding or capital acceptance:
1. **IFSCA (AML, CFT and KYC) Guidelines, 2022:**
   - Identity & address verification (Passport / National ID + overseas proof of address).
   - **Ultimate Beneficial Ownership (UBO):** Mandatory identification and KYC for all natural persons holding **> 10% ownership/control** in corporate/trust/family-office entities.
   - **FATCA & CRS Self-Certification:** Mandatory Tax Identification Number (TIN), country of tax residency, and W-8BEN / W-8BEN-E capture prior to account activation.
2. **Fail-Closed Sanctions & PEP Screening:**
   - Mandatory screening against **OFAC, UN, EU, HMT, and UAPA** lists via a live licensed provider (zero mock fallback in production).
   - Exact/high-confidence sanctions match → **Immediate Tier-0 block + Tier-1 Compliance Officer escalation & FIU-IND STR review**.
3. **Income Tax Rule 114AAB (PAN Exemption) & Section 10(4D) Verification:**
   - Eligible non-residents investing **exclusively in an IFSC Category III Specified Fund** (earning no other taxable Indian income) may avail PAN & ITR filing exemption under **Rule 114AAB** once the fund verifies TIN, tax residency certificate, and address proof.
   - All capital gains/income exemptions under **Section 10(4D)** are logged with documentary evidence; FintekPro never guarantees tax outcomes and includes mandatory tax-advisor disclaimers.

### 2.2 Inbound Settlement, Custody & Repatriation SOP
1. **Currency & Rail:** Inbound capital is received strictly in freely convertible foreign currency (**USD, EUR, GBP, SGD, AED, JPY**) into a segregated **IFSC Banking Unit (IBU)** client escrow/custody account via SWIFT / ISO 20022 (`pacs.008`). No domestic INR pooling is permitted.
2. **Double-Entry Ledger Booking:** Every settled inbound receipt and redemption posts a balanced multi-currency journal in `ledger_journals` / `ledger_entries` tagged with `corridor=IN-IFSC-INBOUND`, zero-STT/CTT, and zero-GST on eligible IFSC fund management fees.
3. **Free Repatriation:** Principal and realized gains are freely repatriable in foreign currency back to the verified originating overseas bank account after AML velocity verification.

---

## 3. OUTBOUND Corridor Policy & SOP (Resident Indian / Corporate → Global via IFSC)

### 3.1 Individual Resident Outbound (RBI LRS + Finance Act 2025)
1. **Annual LRS Ceiling:** Strictly enforce the **\$250,000 USD per Financial Year (April 1 – March 31)** cumulative ceiling across all Authorised Dealer (AD) Cat-I banks and IFSC remittances.
2. **Section 206C(1G) TCS Calculation (Finance Act 2025):**
   - **Exemption Threshold:** **₹10,00,000 (₹10 Lakhs)** cumulative per financial year (effective April 1, 2025).
   - **TCS Rate:** **20%** on outbound investment remittances exceeding ₹10,00,000 in a financial year (0% up to ₹10,00,000).
   - Exact `Decimal.js` calculation using live FX rates from `CurrencyExchangeService` (never hardcoded FX rates).
3. **Permissible Purpose Codes vs. FEMA Schedule III Hard-Block:**
   - **Permitted Purpose Codes:** `S0001` (Indian investment abroad in equity shares / listed securities / AIFs), `S0023` (Remittances made to IFSC under LRS for financial services/products).
   - **HARD-BLOCKED (FEMA Schedule III Prohibited Flows):** Margin trading, CFDs, leveraged/speculative forex trading, cryptocurrencies/VDAs, lottery/gambling, and overseas real estate via LRS. Any attempt is **programmatically rejected** prior to Form A2 generation.
4. **Mandatory RBI Form A2 & AD Cat-I Rail:** Every outbound remittance requires a signed Form A2 declaration, PAN verification, and transfer strictly through an AD Category-I bank to the segregated IBU / IFSC Foreign Currency Account (FCA).
5. **IFSCA Accredited Investor Verification (Fund Management Regs, 2022):**
   - **Individual:** Liquid/investable net worth ≥ **\$1,000,000 USD** (excl. primary residence) OR gross annual income ≥ **\$200,000 USD** for the last 3 financial years.
   - **Entity / Trust / Family Office:** Net worth ≥ **\$5,000,000 USD** (QIB).

### 3.2 Autonomous 180-Day Unutilized FCA Repatriation SOP (Tier-0)
Under RBI LRS-IFSC directives, **uninvested funds remaining idle in an IFSC Foreign Currency Account (FCA) beyond 180 calendar days** from the date of remittance must be repatriated back to the investor's domestic Indian bank account:
- **Day 150:** Autonomous Tier-0 warning dispatched to investor & relationship manager.
- **Day 170:** High-priority escalation + pre-filled repatriation instruction staged.
- **Day 180:** Mandatory compliance flag + automated repatriation initiation workflow (Tier-1 4-eyes sign-off) with WORM audit entry.

### 3.3 Corporate / Entity Outbound (FEMA Overseas Investment Rules, 2022)
- Indian corporates, LLPs, and registered partnerships are **not eligible for LRS**.
- Outbound portfolio investments via GIFT City must be routed under **OPI** (capped at **50% of audited net worth** as of the last balance sheet) or **ODI** (requiring Form FC filing with the AD bank and board resolution).

---

## 4. Autonomous Governance Tiers & Country Kill-Switch (`IN-IFSC`)

| SOP / Control | Autonomy Tier | Automated Behavior |
| :--- | :--- | :--- |
| **FEMA Schedule III Prohibited Flow Block** | `TIER_0_AUTONOMOUS` | Hard-rejects margin/CFD/crypto/prohibited purpose codes before Form A2 generation. |
| **180-Day Unutilized FCA Countdown** | `TIER_0_AUTONOMOUS` | Tracks days idle from credit date; alerts at Day 150 & Day 170; flags breach at Day 180. |
| **IFSC Provider Degradation Kill-Switch** | `TIER_0_AUTONOMOUS` | Downgrades `IN-IFSC` to `ADVISORY_ONLY` in `CountryPolicyEngine` if IBU/AML/FX feed fails. |
| **Regulatory Circular Amendment (IFSCA / RBI)** | `TIER_1_MAKER_CHECKER` | Auto-ingests circular, stages diff, runs Vitest regression, requires independent 4-eyes sign-off. |
| **Real-Money Inbound / Outbound Execution** | `TIER_2_HUMAN_REQUIRED` | Hard-blocked from AI autonomy; requires explicit client confirmation + 2FA + Form A2/FATCA sign-off. |

---

## 5. Marketing, Disclosures & FASP-AI v1.0 Compliance
- **No Return Promises:** Indicative or target IRR bands (e.g., `"18-25% IRR"`) MUST NOT be advertised on public or retail product cards. Only audited historical performance (with standard disclaimers) or qualified-investor private placement memoranda (PPMs) may be shown post-accreditation.
- **Mandatory Statutory Disclosure:** Every GIFT City quote, proposal, and product page must display IFSCA regulatory risk, currency fluctuation risk, and cross-border tax disclaimer notices.
