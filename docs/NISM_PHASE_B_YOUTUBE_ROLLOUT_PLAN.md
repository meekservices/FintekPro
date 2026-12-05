# FintekPro Academy — NISM Phase B YouTube Rollout Blueprint (Above Institutional Grade)

**Document Code**: `FINTEK-ACAD-YT-PHASEB-2026-01`  
**Governing SOP**: `FINTEK-POL-SOP-YT-2026-01` (`YT-SOP v1.1.0` — Above Institutional Grade & Continuous Regulatory Learning Mode)  
**Effective Date**: December 5, 2026  
**Cost Architecture**: **\$0 Local Deterministic Thumbnails** (`scripts/generate-nism-thumbnails.swift`) + **Maximum Cross-Series Video Reuse** (`server/services/nism-all-youtube-ids.json`)  

---

## 1. Strategic Architecture: Maximum Certification Coverage at Minimum Render Cost

By treating FintekPro's NISM library as a **modular graph of reusable regulatory chapters** rather than siloed courses, we unlock **8 complete NISM certification tracks** while rendering only net-new delta chapters:

| Phase | Target NISM Track(s) | Total Chapters | Reused from Existing Videos | Net-New Renders Required | Question Bank Readiness |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **Phase 0 (Live / Completing Tonight)** | **Series V-D (MF-SIF)** + Partner Tutorial | 23 + 1 | 0 | 3 left (`Ch. 20–22`) + Tutorial | **306 Qs** |
| **Phase A (Queued Dec 5–6)** | **Series V-A (MFD)**, **Series VIII (Equity F&O)**, **Series IV (IRD)** | 32 | **20 reused** (63%) | **12 delta MP4s** *(already rendered)* | **758 Qs** |
| **Priority 0 (Live Today — \$0)** | **Series V-B (MF Foundation)** + **CPE MF Refresher** | 20 | **20 reused (100%)** | **0** | **24 Qs** |
| **Phase B1 (Next Render Sprint)** | **Series I (Currency Derivatives)** → unlocks **Series XIII (Common Derivatives)** | 8 (Series I) + 28 (Series XIII) | **20 reused** (100% of VIII + IV) | **8 delta chapters** *(unlocks BOTH Series I & XIII!)* | **38 Qs** *(expand to 100+)* |
| **Phase B2 (High-LTV RIA Funnel)** | **Series X-A: Investment Adviser (Level 1)** | 12 | **4 reused** (~33%) | **8 net-new RIA chapters** | **100 Qs** *(ready)* |
| **Phase B3 (High-Search RA Funnel)** | **Series XV: Research Analyst (RA)** | 12 | **2 reused** (~17%) | **10 net-new RA chapters** | **100 Qs** *(ready)* |

---

## 2. Phase B1 Detailed Blueprint: NISM Series I (Currency Derivatives) + Series XIII (Common Derivatives)

### 2.1 Regulatory & Above-Institutional-Grade Content Anchors
Aligned directly with [POLICY_AND_SOP_CURRENCY_DERIVATIVES.md](file:///Users/sangrammohanty/Documents/GitHub/FintekPro/docs/POLICY_AND_SOP_CURRENCY_DERIVATIVES.md) (`FINTEK-POL-SOP-CDS-2026-01`):
* **RBI FEMA Underlying FX Exposure Mandate (April 2024 ETCD Directions)**: Residents trading INR pairs (`USDINR`, `EURINR`, `GBPINR`, `JPYINR`) require contracted/prospective underlying FX exposure; cumulative open exposure **> USD 100 Million** triggers mandatory documentary proof.
* **Contract Specifications & FBIL Settlement**: Tick `₹0.0025`, lot unit `1,000` USD/EUR/GBP (`1,00,000` JPY), trading hours **`09:00 AM – 05:00 PM IST`**, cash-settled in INR against **FBIL 12:30 PM reference rate** on **T-2 working days**.
* **Client Position Limits**: **6% of Open Interest or USD 10 Million** (whichever is higher) per exchange for `USDINR`; **USD 5 Million** equivalent for `EURINR`/`GBPINR`/`JPYINR`.
* **Pricing & Tax Determinism**: Covered Interest Rate Parity (IRP), **Black-76** currency option pricing & Greeks, SPAN + ELM margins, daily MTM, and **Income Tax §43(5)** non-speculative business income & audit turnover rules.

### 2.2 The 8 Net-New Phase B1 Chapters (All 8 Thumbnails Already Generated at \$0)
| Ch | Export File Stem (`exports/<stem>.mp4` + `.srt`) | Custom Thumbnail (`assets/youtube/thumbnails/`) | Mandatory Worked Numeric / Exam Trap |
| :---: | :--- | :--- | :--- |
| 1 | `NISM_I_Ch01_Currency_Markets_FX_Basics_16x9_v01` | `NISM_I_Ch01_Currency_Markets_FX_Basics_16x9_v01.png` | Cross-rate chain rule (`EURINR = EURUSD × USDINR`) & Bid-Ask inversion |
| 2 | `NISM_I_Ch02_FX_Derivatives_Forwards_Futures_16x9_v01` | `NISM_I_Ch02_FX_Derivatives_Forwards_Futures_16x9_v01.png` | Forward Price via IRP: `F = S × (1 + r_INR × t) / (1 + r_USD × t)` |
| 3 | `NISM_I_Ch03_ETCD_Contract_Specs_FBIL_16x9_v01` | `NISM_I_Ch03_ETCD_Contract_Specs_FBIL_16x9_v01.png` | 1 tick (`₹0.0025 × 1,000 = ₹2.50/lot`) & T-2 FBIL 12:30 PM settlement trap |
| 4 | `NISM_I_Ch04_Currency_Options_Black76_16x9_v01` | `NISM_I_Ch04_Currency_Options_Black76_16x9_v01.png` | European-only exercise rule & Black-76 Delta/Vega intuition |
| 5 | `NISM_I_Ch05_FX_Hedging_Trading_Strategies_16x9_v01` | `NISM_I_Ch05_FX_Hedging_Trading_Strategies_16x9_v01.png` | Exporter short USDINR hedge vs Importer long hedge + zero-cost collar |
| 6 | `NISM_I_Ch06_CDS_Trading_Clearing_Margins_16x9_v01` | `NISM_I_Ch06_CDS_Trading_Clearing_Margins_16x9_v01.png` | 5:00 PM close vs Equity 3:30 PM trap + SPAN/ELM + T+2 final settlement |
| 7 | `NISM_I_Ch07_RBI_FEMA_ETCD_Underlying_Rules_16x9_v01` | `NISM_I_Ch07_RBI_FEMA_ETCD_Underlying_Rules_16x9_v01.png` | RBI FEMA underlying exposure rule + USD 100M proof + 6%/USD 10M limit |
| 8 | `NISM_I_Ch08_CDS_Accounting_Tax_Code_Conduct_16x9_v01` | `NISM_I_Ch08_CDS_Accounting_Tax_Code_Conduct_16x9_v01.png` | §43(5) non-speculative tax + absolute-sum turnover for §44AB tax audit |

* **Production Standard (`YT-SOP v1.1.0`)**: Export all 8 `.mp4` files **CLEAN (zero burned-in subtitles)** + QA-checked `.srt`, then upload via `node scripts/upload-nism-phaseB1-youtube.mjs`.
* **Automatic Series XIII Unlock**: `server/services/nism-all-youtube-ids.json` already maps all **28 chapters** of `nism-xiii` (`Ch. 1–10` from Series VIII/V-D + `Ch. 11–20` from Series IV/V-D + `Ch. 21–28` from Series I). Running `node scripts/sync-nism-reuse-playlists.mjs --only=nism-xiii` publishes the full 28-video Common Derivatives playlist at **\$0 cost**.

---

## 3. Phase B2 Detailed Blueprint: NISM Series X-A — Investment Adviser (Level 1)

**Target Audience**: SEBI Registered Investment Advisers (RIAs), Wealth Managers, Fee-Only Planners (highest-LTV `partner.fintekpro.com` partners). **100 accredited MCQs already live in `nism-question-bank.ts`.**

| X-A Ch | Topic | Source Strategy | Key Regulatory / Quantitative Standard |
| :---: | :--- | :--- | :--- |
| 1 | Personal Financial Planning Process & Time Value of Money | **New Render** | PV/FV, NPV, IRR, EMI, real return Fisher equation `(1+r)/(1+i)-1` |
| 2 | Indian Financial Markets & Securities Overview | **Reuse (`nism-vd:1`)** | Asset classes, equity/debt/gold risk-return spectrum |
| 3 | Financial Planning Mathematics & Cash Flow Analysis | **New Render** | Savings ratio, liquidity ratio, debt-to-income, net-worth statement |
| 4 | Insurance Planning & Risk Management (IRDAI Norms) | **New Render** | HLV & Need-based methods, term vs ULIP, IRDAI free-look & claim rules |
| 5 | Retirement Planning & Pension Products (PFRDA / EPFO) | **New Render** | Inflation-adjusted corpus, NPS Tier I/II, §80CCD(1B)/(2), annuity math |
| 6 | Mutual Funds, ETFs & Managed Portfolios | **Reuse (`nism-vd:2` & `12`)** | SEBI 36 scheme categories, Direct vs Regular TER compounding |
| 7 | Portfolio Construction, Risk Profiling & Asset Allocation | **Reuse (`nism-va:11`)** | Strategic vs tactical allocation, rebalancing bands, Sharpe/Treynor/Alpha |
| 8 | Direct Equity, Debt & Alternative Investments (PMS/AIF/REITs) | **New Render** | Min tickets (PMS ₹50L, AIF ₹1Cr, SIF ₹10L), yield-to-call, REIT/InvIT |
| 9 | Direct Taxation & Estate Planning (Finance Act 2024/2025) | **Reuse (`nism-vd:8`)** + Delta | Post-Budget 2024 §112A (12.5%), §111A (20%), §115BAC, Wills/Trusts/HUF |
| 10 | Behavioural Finance & Client Relationship Management | **New Render** | Anchoring, loss aversion, confirmation bias, suitability profiling |
| 11 | SEBI (Investment Advisers) Regulations, 2013 & Latest Amendments | **New Render** | **Mandatory Regulatory Learning Check**: fee caps (AUA 2.5% vs fixed ₹1.51L+ inflation-linked), qualification/deposit updates, part-time IA, segregation of advisory vs distribution, BASL/IAASB |
| 12 | Compliance, Audit, Record Keeping & Redressal (SCORES / SMART ODR) | **New Render** | 5-year record retention, annual compliance audit, SMART ODR portal |

---

## 4. Phase B3 Blueprint: NISM Series XV — Research Analyst (RA)

**Target Audience**: SEBI Research Analysts, Equity Analysts, Finfluencers transitioning to registered RAs (funnels directly into FintekPro Institutional Screener, Tear-Sheets & Research Notes). **100 accredited MCQs already live in `nism-question-bank.ts`.**

* **Reuse (~2 chapters)**: Indian Securities Market & Risk/Return Foundations (`nism-vd:1`, `nism-vd:10`).
* **Net-New RA Chapters (~10)**: Macroeconomic & Industry Analysis (Porter's 5 Forces, PESTLE), Financial Statement Analysis (Ind AS, Cash Flow quality, DuPont ROE), Equity Valuation Models (DCF, DDM, EV/EBITDA, P/E, P/B, PEG), Debt Valuation, Quantitative Ratio Analysis, Report Writing Standards, **SEBI (Research Analysts) Regulations, 2014 & Latest Finfluencer/AI-Tool Amendments**, Conflict-of-Interest Disclosures, and SCORES/SMART ODR.

---

## 5. Execution Commands (Zero-Cost Automation)

```bash
# 1. Regenerate all 43 custom 1280x720 thumbnails locally ($0)
swift -module-cache-path /tmp/swiftcache scripts/generate-nism-thumbnails.swift

# 2. Sync live $0 reuse playlists (Series V-B, CPE MF Refresher, Series XIII)
node scripts/sync-nism-reuse-playlists.mjs --only=nism-vb,nism-cpe-mf

# 3. Dry-run & upload Phase B1 Currency Derivatives once MP4s are rendered clean
node scripts/upload-nism-phaseB1-youtube.mjs --dry-run
node scripts/upload-nism-phaseB1-youtube.mjs

# 4. Sync FintekPro Academy multi-course LMS manifests
node scripts/link-nism-all-youtube-chapters.mjs
```
