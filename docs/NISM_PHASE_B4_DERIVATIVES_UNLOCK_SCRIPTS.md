# FintekPro Academy — Phase B4 Institutional Scripts & Worked Numerics
## 3-Course Derivatives Unlock: NISM Series VIII (Ch 10) + NISM Series IV (Ch 2, 3, 4, 7, 10) → Completes Series VIII (10/10), Series IV (10/10) & Series XIII Common Derivatives (28/28)

**Governance Standard:** `YT-SOP v1.1.0` (`FINTEK-POL-SOP-YT-2026-01`, Above Institutional Grade — Continuous Regulatory Learning Mode)  
**Verified Statutory & Regulatory Baseline (Audited Dec 6, 2026):**
- **Union Budget 2026 F&O STT (eff. Apr 1, 2026):** Futures sell-side **0.05%** (up from 0.02%), Options sell-side premium **0.15%** (up from 0.10%), Options exercise **0.15%** (up from 0.125%).
- **RBI (Rupee Interest Rate Derivatives) Directions, 2025 (eff. Mar 1, 2026)** + **RBI Sept 2026 OTC Novation Directions** + mandatory **CCIL Trade Repository** reporting.
- **FBIL Secured Overnight Rupee Rate (SORR, Jul 7, 2025)** (first 3 hours of Basket Repo & TREPS) & **FIMMDA SORR-OIS Conventions (Dec 2025)**.
- **RBI (Forward Contracts in Government Securities) Directions, 2025 (eff. May 2, 2025)** — OTC G-Sec Bond Forwards (physical or cash settled; SCBs ex-SFB/PB/LAB/RRB & Standalone PDs as Market Makers; Insurers, MFs, Pension Funds, AIFIs, ₹500 Cr+ net-worth Corporates as Users).
- **SEBI NSE/BSE G-Sec IRF Contract & Position Limits:** Lot size **₹2 Lakh** (2,000 units of ₹100 par), tick **₹0.0025** (₹5/tick), expiry **last Thursday**, FSP = weighted-average **NDS-OM** last 2 hours (fallback **FIMMDA/FBIL** if < 5 trades); Client limit = higher of **3% OI or ₹200 Cr** (**₹400 Cr** for 8–11 yr benchmark bucket); TM/FPI/AMC/Insurer = higher of **10% OI or ₹600 Cr** (**₹1,200 Cr** for 8–11 yr bucket).
- **SEBI Investor Protection:** Risk Disclosure Document (**RDD**), SCORES 2.0 (21-day TAT), **SMART ODR** (conciliation → arbitration), **DDPI** (4-purpose), Investor Protection Fund (**IPF**).

---

## 1. NISM Series VIII — Chapter 10: F&O Sec 43(5) Tax, Budget 2026 STT & Sales Practices
- **Stem:** `NISM_VIII_Ch10_Accounting_Tax_Sales_16x9_v01`
- **Target:** Completes Series VIII (`10/10`) and unlocks Series XIII `Ch 10` (`reuse:nism-viii:10`).
- **Regulatory Drift Patched:** Replaces legacy Dec 3 render that quoted obsolete pre-April 2026 STT (`0.02%` / `0.10%`).

### Spoken Script (6 Turns)
- **T1 (Meera):** Arjun, wrapping up NISM Series VIII for ten exam marks — why does Section 43(5) treat exchange-traded F&O as non-speculative business income instead of capital gains?
- **T2 (Arjun):** Section 43(5) explicitly excludes recognized exchange-traded equity derivatives from speculative transactions, classifying profits and losses as Non-Speculative Business Income under PGBP! That means F&O business losses can set off against Rent, Business, or Capital Gains in the same year — though NEVER against Salary — and unabsorbed losses carry forward for up to 8 assessment years if your ITR is filed before the Section 139(1) due date!
- **T3 (Meera):** How do traders calculate F&O Turnover for Section 44AB tax audit, and what are the hiked Union Budget 2026 STT rates effective April 1, 2026?
- **T4 (Arjun):** Never use contract notional value for F&O tax turnover! Under ICAI guidelines, turnover equals the sum of absolute values of positive AND negative trade differences plus option sale premiums — triggering Section 44AB tax audit above ₹10 Crore when digital payments exceed 95 percent. And lock in Union Budget 2026 STT effective April 1, 2026: sell-side Futures STT jumped to 0.05 percent, while Options sale premium and Options exercise STT both rose to 0.15 percent!
- **T5 (Meera):** Finally, which mandatory sales practices, disclosures, and dispute channels govern F&O brokers under SEBI's investor protection framework?
- **T6 (Arjun):** Brokers must obtain mandatory acknowledgement of SEBI's Risk Disclosure Document, display the empirical retail F&O loss warning on login, strictly prohibit churning or guaranteed-return claims, and enforce PMLA KYC and anti-money laundering checks. Unresolved disputes escalate through SEBI SCORES 2.0 with a 21-day turnaround and binding SMART ODR conciliation and arbitration! Educational Series VIII prep only — equity derivatives carry substantial leverage and market risk.

### Accredited Practice MCQ (Pinned Comment)
**Q:** Effective April 1, 2026 (Union Budget 2026), a trader sells Nifty Futures worth ₹20,00,000 and sells Nifty Options collecting ₹1,00,000 premium. What is the total STT payable on these two sell legs?  
A) ₹500 | B) ₹1,000 | C) ₹1,150 | D) ₹1,250  
**Answer:** **C (₹1,150)** — Futures sell STT = `0.05% × ₹20,00,000 = ₹1,000`; Options sell premium STT = `0.15% × ₹1,00,000 = ₹150`; Total = `₹1,150`.

---

## 2. NISM Series IV — Chapter 2: Money Markets, Worked T-Bill Yield & FBIL SORR (2026)
- **Stem:** `NISM_IV_Ch02_Money_Market_Rates_16x9_v01`
- **Target:** Series IV `Ch 2` + Series XIII `Ch 12`.

### Spoken Script (6 Turns)
- **T1 (Meera):** Arjun, launching into NISM Series IV Interest Rate Derivatives — which core money market instruments anchor India's short-term yield curve and day-count rules?
- **T2 (Arjun):** RBI auctions sovereign Treasury Bills in strictly three tenors: 91-day, 182-day, and 364-day zero-coupon discount instruments priced on an Actual over 365 day-count basis! Corporates issue Commercial Paper and banks issue Certificates of Deposit in ₹5 lakh minimum denominations, while interbank funding clears across Call Money for 1 day, Notice Money for 2 to 14 days, Term Money beyond 14 days, and CCIL TREPS!
- **T3 (Meera):** Let's solve an exam numeric: if a 91-day T-Bill with ₹100 par trades at ₹98.35, how do desks calculate its annualized money market yield?
- **T4 (Arjun):** Take Par ₹100 minus Purchase Price ₹98.35, giving ₹1.65 discount gain, divide by Purchase Price ₹98.35, and annualize by 365 divided by 91 days! That yields exactly 6.73 percent per annum! Remember the golden inverse rule: higher yields always push T-Bill prices lower because the entire return comes strictly from buying below ₹100 face value!
- **T5 (Meera):** How do yield curve shifts work, and what changed with FBIL's new Secured Overnight Rupee Rate, SORR, in 2025 and 2026?
- **T6 (Arjun):** Upward yield curves reflect liquidity preference and rate-hike expectations, whereas inverted curves price in RBI cuts — remember Bear Flattening when short yields jump fastest, and Bull Steepening when short yields drop fastest! Crucially for 2026 exams: FBIL launched the Secured Overnight Rupee Rate, SORR, in July 2025 from the first three hours of Basket Repo and TREPS trades, backed by FIMMDA SORR-OIS conventions alongside MIBOR! Educational Series IV prep only — fixed income carries rate risk.

### Accredited Practice MCQ
**Q:** A 91-day Government of India Treasury Bill (Face Value ₹100) is purchased at ₹98.35. Using India's Actual/365 money market convention, what is its annualized yield?  
A) 6.62% | B) 6.73% | C) 6.80% | D) 7.12%  
**Answer:** **B (6.73%)** — `[(100 − 98.35) / 98.35] × (365 / 91) = 0.016777 × 4.01099 = 6.73%`.

---

## 3. NISM Series IV — Chapter 3: Bond Valuation, Clean/Dirty Price & 2025 Bond Forwards
- **Stem:** `NISM_IV_Ch03_Bond_Valuation_Pricing_16x9_v01`
- **Target:** Series IV `Ch 3` + Series XIII `Ch 13`.

### Spoken Script (6 Turns)
- **T1 (Meera):** Arjun, why do G-Sec desks quote Clean Price instead of Dirty Price, and how do you solve an Accrued Interest numeric under India's 30 over 360 convention?
- **T2 (Arjun):** Clean Price strips out accrued coupon so quotes reflect pure yield moves without artificial drops on coupon dates, while buyers always settle at Dirty Price equals Clean Price plus Accrued Interest! Worked numeric: take a 7 percent semi-annual G-Sec at ₹101.20 Clean Price with 60 elapsed days on India's 30 over 360 basis. Accrued Interest is ₹3.50 times 60 over 180, equaling ₹1.1667 — so exact Dirty Price is ₹102.3667!
- **T3 (Meera):** How do Current Yield, Yield-to-Maturity, and Yield-to-Call differ when valuing premium or callable institutional bonds?
- **T4 (Arjun):** Current Yield divides annual coupon by Clean Price, ignoring any capital gain or loss at maturity, whereas YTM equates all coupons plus ₹100 par to market price while unrealistically assuming every coupon reinvests at YTM itself! For a callable bond trading above par, institutions always quote Yield-to-Call conservatively because falling interest rates trigger early issuer redemption!
- **T5 (Meera):** Why do desks bootstrap Spot Zero Rates for pricing, and what did RBI's 2025 Bond Forwards Directions open up?
- **T6 (Arjun):** Arbitrage-free pricing strips each coupon and discounts Year 1 by the 1-year Spot Zero Rate and Year 2 by the 2-year Spot Rate — deriving exact implied Forward Rates for FRAs and Swaps! And note RBI's Forward Contracts in Government Securities Directions effective May 2, 2025: scheduled banks and standalone primary dealers now make markets in physical or cash-settled OTC G-Sec Bond Forwards for insurers, mutual funds, pension funds, and ₹500 Crore net-worth corporates! Fixed income carries rate risk.

### Accredited Practice MCQ
**Q:** A 7.00% semi-annual GoI bond (₹100 par) trades at a Clean Price of ₹101.20 with 60 days elapsed since the last coupon (30/360 convention). What is the settlement Dirty Price?  
A) ₹101.7833 | B) ₹102.3507 | C) ₹102.3667 | D) ₹104.7000  
**Answer:** **C (₹102.3667)** — Semi-annual coupon = `₹3.50`; Accrued Interest = `3.50 × (60 / 180) = ₹1.1667`; Dirty Price = `101.20 + 1.1667 = ₹102.3667`.

---

## 4. NISM Series IV — Chapter 4: Macaulay/Modified Duration, PVBP & Convexity Math
- **Stem:** `NISM_IV_Ch04_Duration_Convexity_16x9_v01`
- **Target:** Series IV `Ch 4` + Series XIII `Ch 14`.

### Spoken Script (6 Turns)
- **T1 (Meera):** Arjun, Chapter 4 tests fixed-income risk math heavily! How do Macaulay Duration and Modified Duration connect in a worked semi-annual G-Sec calculation?
- **T2 (Arjun):** Macaulay Duration measures the present-value weighted average time in years until cash flows arrive — equal strictly to Maturity for zero-coupon bonds, and lower for higher-coupon bonds! Dividing Macaulay Duration by one plus periodic yield gives Modified Duration. Worked numeric: if Macaulay Duration is 6.21 years on a 7 percent semi-annual G-Sec where periodic yield is 3.5 percent, Modified Duration equals 6.21 divided by 1.035 — exactly 6.00!
- **T3 (Meera):** How do treasury desks turn Modified Duration into Rupee PVBP — Price Value of a Basis Point — across a live ₹10 Crore portfolio?
- **T4 (Arjun):** Portfolio PVBP, or Rupee DV01, equals Market Value times Modified Duration times 0.0001 — measuring exact rupee profit or loss per 1 basis point yield shift! On a ₹10 Crore G-Sec book at Modified Duration 6.00, PVBP equals ₹10 Crore times 6 times 0.0001, or ₹60,000 per basis point! A sudden 100 basis point rate hike implies a linear 6 percent drop — ₹60 lakh!
- **T5 (Meera):** Why does Duration alone misstate large 100 basis point moves, and how does Positive Convexity adjust that exact ₹10 Crore loss?
- **T6 (Arjun):** Duration is a straight tangent line that underestimates gains when yields fall and overestimates losses when yields rise! Adding Convexity adjustment — plus half times Convexity times delta-yield squared — fixes the curve: with Convexity 50 on a plus 100 basis point hike, add 0.5 times 50 times 0.01 squared, giving plus 0.25 percent cushion, so the true loss narrows from minus 6 percent to minus 5.75 percent! Watch out: callable bonds flip to Negative Convexity near call prices! Bonds carry rate risk.

### Accredited Practice MCQ
**Q:** A ₹10 Crore G-Sec portfolio has Modified Duration 6.00 and Convexity 50. Using the Duration + Convexity formula, what is the approximate percentage price change for a +100 bps (+1.00%) parallel yield increase?  
A) −6.25% | B) −6.00% | C) −5.75% | D) −5.50%  
**Answer:** **C (−5.75%)** — `−6.00 × 0.01 + 0.5 × 50 × (0.01)² = −6.00% + 0.25% = −5.75%`.

---

## 5. NISM Series IV — Chapter 7: IRF Contract Specs, Conversion Factor, CTD & Fair Value
- **Stem:** `NISM_IV_Ch07_IRF_Pricing_CTD_16x9_v01`
- **Target:** Series IV `Ch 7` + Series XIII `Ch 17`.

### Spoken Script (6 Turns)
- **T1 (Meera):** Arjun, Chapter 7 is the highest-weightage quant hub of Series IV! What are NSE's G-Sec IRF contract specs, and how does Conversion Factor set Invoice Price?
- **T2 (Arjun):** On NSE and BSE, each G-Sec Interest Rate Futures lot represents ₹2 Lakh face value — 2,000 bonds of ₹100 par — with a ₹0.0025 tick worth ₹5 per lot, expiring on the last Thursday of the contract month! For deliverable baskets, Conversion Factor equals the clean price of ₹1 par discounted at a fixed 6 percent notional yield, and Buyer pays Invoice Price equal to Futures Settlement Price times Conversion Factor plus Accrued Interest!
- **T3 (Meera):** Across a basket of deliverable G-Secs, how does a short futures trader pinpoint the Cheapest-to-Deliver, CTD, bond?
- **T4 (Arjun):** Because the short holds the delivery option, they rationally deliver the bond maximizing Invoice Price minus Spot Cost — equivalently the bond with the LOWEST Net Basis and HIGHEST Implied Repo Rate, IRR! Memorize this classic NISM exam rule: whenever market yields sit ABOVE the 6 percent notional coupon, high-duration low-coupon bonds become CTD; when yields fall BELOW 6 percent, low-duration high-coupon bonds dominate!
- **T5 (Meera):** Let's run a Cost-of-Carry numeric: how do you compute Fair IRF Price and spot Cash-and-Carry Arbitrage?
- **T6 (Arjun):** Fair Futures Price equals Spot Clean Price plus Financing Cost minus Accrued Coupon Carry! Worked numeric: a G-Sec trades at ₹100.00 spot, 90-day Repo financing costs 6.20 percent or ₹1.53, while the 7.20 percent coupon earns ₹1.78 carry — yielding Fair IRF Price of exactly ₹99.75! Positive carry makes futures trade below spot; if market IRF trades above ₹99.75 so Implied Repo beats actual Repo, buy Spot funded in Repo and short IRF! Interest rate derivatives carry market risk.

### Accredited Practice MCQ
**Q:** A G-Sec trades at ₹100.00 clean spot. Over 90 days to IRF expiry, Repo financing cost is ₹1.53 while coupon carry accrued is ₹1.78. What is the theoretical Fair Futures Price?  
A) ₹99.75 | B) ₹100.00 | C) ₹100.25 | D) ₹103.31  
**Answer:** **A (₹99.75)** — `F_fair = Spot (100.00) + Financing (1.53) − Coupon Carry (1.78) = ₹99.75` (positive carry = futures discount to spot).

---

## 6. NISM Series IV — Chapter 10: IRD Clearing, SPAN/ELM, Limits & RBI 2026 Directions
- **Stem:** `NISM_IV_Ch10_Clearing_Margins_Regs_16x9_v01`
- **Target:** Completes Series IV (`10/10`) and completes Series XIII Common Derivatives (`28/28`)!

### Spoken Script (6 Turns)
- **T1 (Meera):** Arjun, finishing Series IV and unlocking all 28 chapters of Series XIII! How do RBI and SEBI split authority under the new RBI Rupee IRD Directions effective March 1, 2026?
- **T2 (Arjun):** Under the consolidated RBI Rupee Interest Rate Derivatives Directions 2025, effective March 1, 2026, RBI governs underlying G-Secs, money markets, OTC IRDs, retail versus non-retail user classification, mandatory CCIL Trade Repository reporting, and September 2026 OTC novation norms! Meanwhile SEBI regulates exchange-traded IRFs and IROs, member surveillance, and clearing corporations — with both regulators coordinating via the RBI-SEBI Standing Technical Committee!
- **T3 (Meera):** What exact margin waterfall and SEBI maturity-bucket Open Interest limits control systemic risk in exchange-traded IRF contracts?
- **T4 (Arjun):** Clearing Corporations guarantee trades via legal novation, collecting 16-scenario SPAN Initial Margin at 99 percent VaR plus Extreme Loss Margin, ELM, with daily T+1 cash Mark-to-Market settlement! Lock in SEBI's bucket position limits: Clients are capped at the higher of 3 percent of Open Interest or ₹200 Crore — rising to ₹400 Crore in the 8 to 11 year benchmark bucket — while Trading Members, FPIs, and AMCs get 10 percent of OI or ₹600 Crore, and ₹1,200 Crore in the 8 to 11 year bucket!
- **T5 (Meera):** How is the expiry-day Final Settlement Price fixed on NSE, and what investor protection safeguards bind IRD intermediaries?
- **T6 (Arjun):** On expiry Thursday, cash-settled G-Sec IRFs settle against the weighted-average NDS-OM price over the final two trading hours — falling back to FIMMDA or FBIL valuation if fewer than five trades occur! Intermediaries must enforce strict KYC, client fund segregation, 4-purpose DDPI instead of blanket PoA, SEBI SCORES 2.0, and SMART ODR dispute resolution! Educational Series IV and XIII prep only — derivatives carry market and interest rate risk.

### Accredited Practice MCQ
**Q:** Under SEBI's G-Sec IRF position limits, what is the maximum client-level open position allowed in the benchmark 8–11 year residual maturity bucket?  
A) Higher of 3% of OI or ₹200 Crore | B) Higher of 3% of OI or ₹400 Crore | C) Higher of 10% of OI or ₹600 Crore | D) Higher of 10% of OI or ₹1,200 Crore  
**Answer:** **B (Higher of 3% of OI or ₹400 Crore)** — Other maturity buckets carry 3% of OI or ₹200 Crore for clients, while the 8–11 year benchmark bucket carries 3% of OI or ₹400 Crore (and 10% / ₹1,200 Crore for TMs/institutions).
