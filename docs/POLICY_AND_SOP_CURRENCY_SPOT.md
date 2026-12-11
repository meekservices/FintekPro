# FintekPro Policy & Standard Operating Procedure: Currency Spot & Retail Foreign Exchange Controls (FEMA / RBI)

**Document ID**: `FINTEK-POL-SOP-FX-SPOT-2026-01`  
**Effective Date**: December 10, 2026  
**Owner**: Chief Compliance Officer & Risk Management Desk (FintekPro Financial Services LLP)  
**Statutory Jurisdiction**: Foreign Exchange Management Act, 1999 (FEMA — Sections 3(a), 10, & 13), Reserve Bank of India (RBI Alert List of Unauthorized Forex Entities & ETPs, Master Direction — Liberalised Remittance Scheme (LRS), Master Direction — Risk Management and Inter-Bank Dealings), SEBI, and PMLA 2002

---

## 1. Purpose & Regulatory Stance

This Policy and Standard Operating Procedure (SOP) establishes FintekPro's **zero-tolerance prohibition on retail spot, Over-the-Counter (OTC), and offshore CFD foreign exchange trading** for Indian residents, and defines the strict compliance boundaries for all non-derivative currency features on the platform.

This policy is **strictly separate** from:
- **Exchange-Traded Currency Derivatives (`FINTEK-POL-SOP-CDS-2026-01`)** — legally permitted on recognized domestic exchanges (`NCD_FO` / `BCD_FO`) subject to RBI/SEBI underlying exposure rules.
- **Interest Rate Derivatives (`FINTEK-POL-SOP-IRD-2026-01`)** — legally permitted Rupee G-Sec / T-Bill derivatives on `NCD_FO` / `BCD_FO`.

---

## 2. Strictly Prohibited Activities (FEMA §3(a) & §13)

FintekPro, its registered advisors/agents, APIs, and AI systems (**including POTD and AI Advisory**) are **strictly prohibited** from:

1. **No Retail Spot / OTC / Margin Forex Execution**: Offering, routing, facilitating, or recommending retail spot FX, rolling spot FX, binary FX options, or offshore CFD/margin currency trading for Indian residents.
2. **No Unauthorized Electronic Trading Platforms (ETPs)**: Integrating with, linking to, or referring clients to any foreign or domestic forex broker/ETP not explicitly authorized by the RBI under FEMA (including, without limitation, all entities listed on the **RBI Alert List** — noting that the Alert List is non-exhaustive).
3. **No LRS Misuse for Speculative FX**: Facilitating or advising Liberalised Remittance Scheme (LRS) remittances for margin trading, leveraged FX, or overseas forex brokerage funding (expressly prohibited under FEMA Current Account Transactions Rules, Schedule III).
4. **No Third-Party / P2P / Mule-Account FX Funding**: Facilitating INR UPI, IMPS, NEFT, or P2P transfers to domestic intermediary/mule accounts to fund offshore forex wallets.

---

## 3. Permitted Currency & Cross-Border Boundaries on FintekPro

The following strictly bounded currency capabilities are permitted:

1. **Informational Multi-Currency Display (`currency-exchange-service.ts`)**:
   - Displaying indicative FX conversion rates for portfolio reporting, global equity valuation, or educational/NISM training purposes is permitted **only as read-only reference data**.
   - Indicative display rates must never be presented as executable spot FX dealing quotes.
2. **AD Cat-I Bank-Routed LRS Remittances (Global Equities)**:
   - Cross-border remittances for permitted capital-account investments (such as global listed equities) must be routed exclusively through RBI-authorized **Authorised Dealer Category-I (AD Cat-I) banks**, subject to the **USD 250,000 per financial year LRS cap**, applicable **20% TCS** (above ₹10 lakh threshold), and PAN/Form A2 verification.
3. **Regulated Domestic Hedging Alternative**:
   - Clients seeking legal INR currency risk management must be directed exclusively to **Exchange-Traded Currency Derivatives (`NCD_FO` / `BCD_FO`)** governed by `FINTEK-POL-SOP-CDS-2026-01` or to their **AD Cat-I bank** for OTC contracted-exposure forwards/swaps.

---

## 4. Mandatory Technical, Advisory & AI Controls

1. **POTD & AI Advisory Firewall (FASP-AI v1.0)**:
   - The Pick of the Day (POTD) engine (`CurrencyIrdStrategy`) is restricted exclusively to verified `NCD_FO` and `BCD_FO` exchange-traded contracts (`FUTCUR`, `OPTCUR`, `FUTIRT`, `OPTIRT`).
   - AI advisory prompts and educational modules must refuse requests to recommend offshore forex brokers, spot FX pairs on unauthorized apps, or bypass methods for FEMA restrictions.
2. **RBI Alert List & Partner Vetting**:
   - Before onboarding any financial data, broker, or remittance partner, Compliance must verify authorization against the **RBI Directory of Authorised Persons / Authorised ETPs** and screen against the latest **RBI Alert List**.
3. **Marketing & Brand Compliance**:
   - Per `BRAND_AND_MARKETING_COMPLIANCE_POLICY.md`, no FintekPro campaign, NISM Academy video, or agent communication may promote "24×7 Forex Trading", "Zero-Brokerage Offshore FX", or guaranteed FX returns.

---

## 5. Exception Handling & Incident Escalation

- **Client Inquiry on Offshore Forex Apps**: Advisors/support must issue a standardized FEMA §3(a) risk advisory citing the RBI Alert List and decline facilitation.
- **Detected Unauthorized FX Remittance / Mule Pattern**: Freeze associated advisory workflows and escalate immediately to the Principal Officer under `SOP_AML_PMLA_AND_SANCTIONS_SCREENING.md` for STR evaluation.
- **Regulatory Circular Updates**: Compliance shall review RBI Alert List updates and FEMA Master Directions quarterly (or immediately upon circular issuance) and update platform guardrails within 5 business days.
