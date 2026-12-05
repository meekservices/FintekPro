# FintekPro Academy — Phase B1 Broadcast Scripts, Visual Cards & Pinned MCQs: NISM Series I (Currency Derivatives) & Series XIII (Module 3)

**Document Code**: `FINTEK-ACAD-SCRIPTS-NISMI-2026-01`  
**Governing SOP**: `FINTEK-POL-SOP-YT-2026-01` (`YT-SOP v1.1.0` — Above Institutional Grade)  
**Regulatory Alignment**: RBI FEMA (Foreign Exchange Derivative Contracts) Directions, SEBI CDS Circulars, FBIL Reference Rate Framework, Income Tax Act §43(5) / §44AB, & `FINTEK-POL-SOP-CDS-2026-01`  

> [!IMPORTANT]
> **Anti-Double-Caption Production Rule (`YT-SOP v1.1.0` §4.2):**  
> Render all 8 `.mp4` videos **100% CLEAN without burned-in subtitles**. All 8 QA-validated soft `.srt` caption files are already staged in `exports/NISM_I_Ch01..Ch08_*_16x9_v01.srt` and upload automatically via `scripts/upload-nism-phaseB1-youtube.mjs`.

---

## Chapter 1 — Currency Markets & FX Quotations
* **File Stem**: `NISM_I_Ch01_Currency_Markets_FX_Basics_16x9_v01` (`.mp4` + `.srt` + `.png`)
* **Chapters (`00:00` / `00:30` / `00:58`)**: `1.1 Base vs Quote` • `1.2 Cross Rates & Value Dates` • `1.3 Macro Drivers & RBI Managed Float`
* **On-Screen Visual Callout Cards**:
  1. `00:14` — **Direct Quote Card**: `USDINR 84.50 / 84.52` → Base = `1 USD` | Quote = `INR` | Bank Buys @ `84.50` (Bid) | Bank Sells @ `84.52` (Ask) | Spread = `₹0.02`.
  2. `00:39` — **Cross-Rate & Value Date Matrix**: `EURINR = EURUSD (1.0800) × USDINR (84.50) = ₹91.26` | `Cash (T+0)` • `Tom (T+1)` • `Spot (T+2)` • `Forward (>T+2)`.
  3. `01:07` — **INR Macro Drivers**: Inflation Differential • RBI vs Fed Rates • CAD • Crude Oil • FPI Flows • **RBI Managed Float** (volatility dampening, no fixed peg).
* **Pinned Comment / Community Quiz MCQ**:
  > **Q (NISM Series I / XIII — Ch. 1):** If `EURUSD = 1.0800` and `USDINR = 84.50`, what is the approximate cross-currency rate for `EURINR`, and on what business day does a standard **Spot** FX transaction settle?  
  > A) ₹78.24; T+1  
  > **B) ₹91.26; T+2** *(Correct — `1.0800 × 84.50 = ₹91.26`; Spot settles on T+2, Tom on T+1, Cash on T+0.)*  
  > C) ₹91.26; T+0  
  > D) ₹85.58; T+3

---

## Chapter 2 — FX Forwards & Currency Futures (IRP Pricing)
* **File Stem**: `NISM_I_Ch02_FX_Derivatives_Forwards_Futures_16x9_v01`
* **Chapters (`00:00` / `00:30` / `00:58`)**: `2.1 OTC Forwards vs ETCD Futures` • `2.2 Covered IRP Formula` • `2.3 Basis Convergence & Arbitrage`
* **On-Screen Visual Callout Cards**:
  1. `00:13` — **OTC vs Exchange Table**: Bilateral Credit Risk & Physical Delivery vs Standardized NSE/BSE CDS, Clearing Corp Novation, INR Cash Settlement, Daily MTM.
  2. `00:39` — **Covered IRP Formula Box**: `F = S × (1 + r_INR × t) / (1 + r_USD × t)` → `84.00 × (1.07 / 1.05) = ₹85.60`. **EXAM TRAP**: Higher-interest currency (`INR`) ALWAYS trades at a **forward discount** (`USD` at a **forward premium**).
  3. `01:07` — **Basis Convergence**: `Basis = F − S → 0` at expiry (`FBIL Spot Rate`). Cash-and-Carry arbitrage locks riskless carry when `F_market > F_IRP`.
* **Pinned Comment / Community Quiz MCQ**:
  > **Q (NISM Series I / XIII — Ch. 2):** If INR 1-year interest rate is `7%` and USD 1-year interest rate is `5%` with Spot `USDINR = 84.00`, what is the 1-year Covered IRP Fair Forward rate?  
  > A) ₹82.43  
  > B) ₹84.00  
  > **C) ₹85.60** *(Correct — `84.00 × (1.07 / 1.05) = ₹85.60`; higher-interest INR trades at a forward discount.)*  
  > D) ₹87.36

---

## Chapter 3 — ETCD Contract Specifications & FBIL Settlement
* **File Stem**: `NISM_I_Ch03_ETCD_Contract_Specs_FBIL_16x9_v01`
* **Chapters (`00:00` / `00:30` / `00:58`)**: `3.1 INR & Cross Pairs / Lot Sizes` • `3.2 Tick Size ₹0.0025 P&L` • `3.3 T-2 Expiry & FBIL 12:30 PM Rate`
* **On-Screen Visual Callout Cards**:
  1. `00:13` — **NSE/BSE CDS Pairs**: `USDINR`, `EURINR`, `GBPINR` (`1,000` units/lot) | **EXAM TRAP**: `JPYINR = 1,00,000 JPY` (quoted per `100 JPY`) | Cross pairs: `EURUSD`, `GBPUSD`, `USDJPY`.
  2. `00:39` — **Deterministic P&L Card**: Tick = `₹0.0025` → `1 tick/lot = ₹2.50` | Long `10` lots USDINR `84.5000 → 84.7500` (`+₹0.25`) = `0.25 × 1,000 × 10 = ₹2,500`.
  3. `01:07` — **Expiry & Settlement**: Up to `12` serial monthly contracts | Expiry = **`T-2` working days at 12:30 PM IST** | Settlement = **INR Cash vs FBIL 12:30 PM Reference Rate**.
* **Pinned Comment / Community Quiz MCQ**:
  > **Q (NISM Series I / XIII — Ch. 3):** What is the contract lot size of `JPYINR` currency futures on NSE/BSE CDS, and what is the rupee value of a 1-tick (`₹0.0025`) move on 1 lot of `USDINR`?  
  > A) 1,000 JPY; ₹0.25  
  > **B) 1,00,000 JPY (quoted per 100 JPY); ₹2.50** *(Correct — USD/EUR/GBP = 1,000 units, JPY = 1,00,000 units; `₹0.0025 × 1,000 = ₹2.50`.)*  
  > C) 10,000 JPY; ₹25.00  
  > D) 1,00,000 JPY; ₹0.25

---

## Chapter 4 — Currency Options & Black-76 Greeks
* **File Stem**: `NISM_I_Ch04_Currency_Options_Black76_16x9_v01`
* **Chapters (`00:00` / `00:30` / `00:58`)**: `4.1 European Options & Moneyness` • `4.2 Black-76 & Put-Call Parity` • `4.3 Delta, Gamma, Vega & Theta`
* **On-Screen Visual Callout Cards**:
  1. `00:13` — **Option Specs**: **European-style ONLY** (exercise at expiry), INR cash-settled, `₹0.25` strike intervals | Call BE = `K + P` | Put BE = `K − P`.
  2. `00:39` — **Black-76 & Parity**: Foreign rate `r_f` acts like continuous dividend yield | `C − P = PV(F − K)`.
  3. `01:07` — **Greeks Cheat Sheet**: `Delta` (~`+0.50` ATM Call / `-0.50` ATM Put) • `Gamma` (peaks ATM near expiry) • `Vega` (`+` for buyers) • `Theta` (time decay against buyers).
* **Pinned Comment / Community Quiz MCQ**:
  > **Q (NISM Series I / XIII — Ch. 4):** Exchange-traded `USDINR` options on NSE/BSE CDS follow which exercise style and strike price interval?  
  > A) American-style; ₹0.50 interval  
  > B) European-style; ₹1.00 interval  
  > **C) European-style (cash-settled in INR); ₹0.25 interval** *(Correct — all Indian ETCD options are European-style and cash-settled against FBIL.)*  
  > D) Bermudan-style; ₹0.10 interval

---

## Chapter 5 — FX Hedging & Arbitrage Strategies
* **File Stem**: `NISM_I_Ch05_FX_Hedging_Trading_Strategies_16x9_v01`
* **Chapters (`00:00` / `00:30` / `00:58`)**: `5.1 Exporter vs Importer Hedge` • `5.2 Protective Options & Zero-Cost Collar` • `5.3 Calendar Spreads & Arbitrage`
* **On-Screen Visual Callout Cards**:
  1. `00:13` — **Corporate Hedge Direction**: Exporter receiving `$100K` (fears `USDINR ↓`) → **SHORT 100 lots** | Importer paying `$100K` (fears `USDINR ↑`) → **LONG 100 lots**.
  2. `00:39` — **Zero-Cost Collar (Exporter)**: Buy OTM USDINR Put (floor) + Sell OTM USDINR Call (cap financed by premium).
  3. `01:07` — **Calendar Spread & Arbitrage**: Long near-month + Short far-month (reduced SPAN spread margin) • OTC Forward vs Exchange Futures carry arbitrage.
* **Pinned Comment / Community Quiz MCQ**:
  > **Q (NISM Series I / XIII — Ch. 5):** An Indian IT exporter expecting to receive **USD 50,000** in 2 months wants to lock in the exchange rate using `USDINR` futures (`1,000` USD/lot). What position should the exporter take?  
  > A) Go Long 50 lots of USDINR Futures  
  > **B) Go Short 50 lots of USDINR Futures** *(Correct — an exporter fears INR appreciation / falling USDINR, so shorting 50 lots locks in the INR realization.)*  
  > C) Go Short 500 lots of USDINR Futures  
  > D) Buy 50 lots of USDINR Call Options

---

## Chapter 6 — CDS Trading, Clearing, SPAN Margins & MTM Settlement
* **File Stem**: `NISM_I_Ch06_CDS_Trading_Clearing_Margins_16x9_v01`
* **Chapters (`00:00` / `00:30` / `00:58`)**: `6.1 CDS Hours (9 AM–5 PM) & Matching` • `6.2 Novation, SPAN & ELM` • `6.3 Daily T+1 MTM & T+2 Final Settlement`
* **On-Screen Visual Callout Cards**:
  1. `00:13` — **EXAM TRAP — Market Hours**: NSE/BSE CDS = **`09:00 AM – 05:00 PM IST`** (vs Equity F&O `09:15 AM – 03:30 PM`) | Price-Time Priority.
  2. `00:39` — **Margin Architecture**: NCL / ICCL Novation | `Upfront Margin = SPAN (99% VaR) + ELM` | Option Buyers pay **Premium Only**.
  3. `01:07` — **Settlement Timelines**: Daily MTM Cash Settlement = **`T+1` morning** | Final Expiry Cash Settlement (FBIL Rate) = **`T+2`** (zero physical FX delivery).
* **Pinned Comment / Community Quiz MCQ**:
  > **Q (NISM Series I / XIII — Ch. 6):** What are the official trading hours for Exchange-Traded Currency Derivatives (CDS) on NSE and BSE in India?  
  > A) 09:15 AM to 03:30 PM IST  
  > **B) 09:00 AM to 05:00 PM IST** *(Correct — CDS trades 09:00 AM–05:00 PM IST on business days; expiry contracts cease trading at 12:30 PM on T-2.)*  
  > C) 09:00 AM to 11:30 PM IST  
  > D) 10:00 AM to 04:00 PM IST

---

## Chapter 7 — RBI FEMA ETCD Rules & Client Position Limits (High-Weightage)
* **File Stem**: `NISM_I_Ch07_RBI_FEMA_ETCD_Underlying_Rules_16x9_v01`
* **Chapters (`00:00` / `00:30` / `00:58`)**: `7.1 RBI-SEBI Dual Governance & Underlying FX Exposure` • `7.2 USD 100M Documentary Proof` • `7.3 6% OI / USD 10M Client Limits`
* **On-Screen Visual Callout Cards**:
  1. `00:13` — **RBI FEMA ETCD Mandate**: RBI (FEMA 1999) + SEBI (SCRA) | Residents trading INR pairs (`USDINR`, `EURINR`, `GBPINR`, `JPYINR`) MUST hold valid **contracted or prospective underlying FX exposure**.
  2. `00:39` — **Documentary Proof Threshold**: `≤ USD 100M` cumulative across exchanges → **Self-Declaration** | `> USD 100M` → **Authorized Dealer (AD) Bank + Documentary Proof** (invoices / ECB schedules).
  3. `01:07` — **SEBI Client Position Limits**: `USDINR` = **6% of Open Interest OR USD 10 Million** (whichever is **HIGHER**) | `EURINR`/`GBPINR`/`JPYINR` = **6% of OI OR USD 5 Million** (whichever is higher).
* **Pinned Comment / Community Quiz MCQ**:
  > **Q (NISM Series I / XIII — Ch. 7):** Under SEBI/Exchange norms, what is the client-level gross open position limit for `USDINR` contracts on a recognized stock exchange?  
  > A) 1% of Open Interest or USD 1 Million, whichever is lower  
  > B) 5% of Open Interest or USD 5 Million, whichever is lower  
  > **C) 6% of total Open Interest or USD 10 Million, whichever is higher** *(Correct — and USD 5 Million or 6% OI for EURINR/GBPINR/JPYINR; RBI FEMA underlying exposure is mandatory for residents.)*  
  > D) 10% of total Open Interest or USD 25 Million, whichever is higher

---

## Chapter 8 — FX Accounting, §43(5) Tax & SEBI Code of Conduct
* **File Stem**: `NISM_I_Ch08_CDS_Accounting_Tax_Code_Conduct_16x9_v01`
* **Chapters (`00:00` / `00:30` / `00:58`)**: `8.1 Margin & Ind AS 109 Accounting` • `8.2 Sec 43(5) Tax & Audit Turnover` • `8.3 Code of Conduct & SCORES / SMART ODR`
* **On-Screen Visual Callout Cards**:
  1. `00:13` — **Accounting Treatment**: Initial SPAN/ELM = **Current Asset** (not expense) | Ind AS 109 / ICAI Guidance: Non-hedge MTM → P&L | Effective Cash-Flow Hedge → OCI.
  2. `00:39` — **Tax & Audit Trap**: **§43(5) = Non-Speculative Business Income** (loss carry-forward **8 AYs**) | **ZERO STT** on Currency Derivatives | §44AB Turnover = `∑|Profit| + ∑|Loss|` (never notional).
  3. `01:07` — **Compliance & Redressal**: KYC + Risk Disclosure Document (RDD) + RBI FEMA Declaration + Client Fund Segregation | Escalation: **SEBI SCORES 2.0** & **SMART ODR**.
* **Pinned Comment / Community Quiz MCQ**:
  > **Q (NISM Series I / XIII — Ch. 8):** How are profits/losses from Exchange-Traded Currency Derivatives classified under the Income Tax Act, and does Securities Transaction Tax (STT) apply?  
  > A) Speculative business income; STT applies at 0.02%  
  > B) Short-Term Capital Gains; STT applies at 0.1%  
  > **C) Non-speculative business income under Section 43(5); NO STT applies** *(Correct — losses can be carried forward up to 8 AYs, and tax audit turnover is the sum of absolute profits plus absolute losses.)*  
  > D) Income from Other Sources; STT applies at 0.0125%
