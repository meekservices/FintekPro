# FintekPro Academy — Phase B2 Broadcast Scripts & Assessment Pack
## NISM Series X-A: Investment Adviser (Level 1) Certification (2026 Edition)

**Document Code**: `FINTEK-ACAD-SCR-XA-2026-01`  
**Governing SOP**: `FINTEK-POL-SOP-YT-2026-01` (`YT-SOP v1.1.0` — Above Institutional Grade & Continuous Regulatory Learning Mode)  
**Regulatory Alignment Verified (Dec 2026)**:
* **SEBI (Investment Advisers) (Second Amendment) Regulations, 2024** (Notified Dec 16, 2024 + 2025 IAASB/BSE Operational Guidelines): Lien-marked deposit slabs (₹1L / ₹2L / ₹5L / ₹10L), Fixed fee cap ₹1.51 lakh/family/year (CII-indexed) vs AUA 2.5% cap, Any-discipline Graduate eligibility, Part-Time IA (max 75 clients), Corporatization trigger (>300 clients or >₹3 crore annual fees).
* **IRDAI (Protection of Policyholders' Interests, Operations and Allied Matters of Insurers) Regulations, 2024**: Uniform **30-day free-look period** across all life & health policies (≥ 1-year term).
* **Finance Act 2024–2026 & PFRDA NPS Norms**: Private-sector employer NPS §80CCD(2) deduction **14%** under New Tax Regime (§115BAC) vs **10%** under Old Tax Regime; combined employer PF+NPS+Superannuation cap ₹7.5 lakh/year; Sec 112A LTCG 12.5% (₹1.25L exemption); Sec 111A STCG 20%.
* **SEBI Managed Asset Ticket Thresholds (2025–2026)**: SIF ₹10 lakh, PMS ₹50 lakh, AIF ₹1 crore.

**Production Spec**: Clean 1080p @ 24 fps, `-14 LUFS`, **ZERO burned-in subtitles** (190px bottom safe zone clear for soft `.srt`), Meera (`nova`) + Arjun (`onyx`), exact per-chapter `NISM SERIES X-A (IA L1)` top header, unobstructed left/right presenter framing.

---

## Modular Reuse Architecture (12 Chapters Total = 4 Reused \$0 + 8 Net-New)

| X-A Ch | Topic | Strategy | Asset / Video ID |
| :---: | :--- | :--- | :--- |
| 1 | Personal Financial Planning & Time Value of Money | **New Render** | `NISM_XA_Ch01_Financial_Planning_TVM_Fisher_16x9_v01` |
| 2 | Indian Financial Markets & Securities Overview | **Reuse (\$0)** | `reuse:nism-vd:1` (`3X4mgYdpuq0`) |
| 3 | Financial Ratios, Cash Flow & Net-Worth Analysis | **New Render** | `NISM_XA_Ch03_Financial_Ratios_CashFlow_NetWorth_16x9_v01` |
| 4 | Insurance Planning & IRDAI 2024 Policyholder Norms | **New Render** | `NISM_XA_Ch04_Insurance_Planning_HLV_IRDAI_16x9_v01` |
| 5 | Retirement Planning, NPS 14% & Annuity Math | **New Render** | `NISM_XA_Ch05_Retirement_Planning_NPS_Annuity_16x9_v01` |
| 6 | Mutual Funds, ETFs & Scheme Categories | **Reuse (\$0)** | `reuse:nism-vd:2` (`nKuwcJIj4gs`) |
| 7 | Risk Profiling, Asset Allocation & Portfolio Math | **Reuse (\$0)** | `reuse:nism-va:11` (`qKMeX6HifJA`) |
| 8 | Direct Equity, Bonds, PMS, AIF, SIF & REITs | **New Render** | `NISM_XA_Ch08_Direct_Equity_Debt_PMS_AIF_SIF_16x9_v01` |
| 9 | Direct Taxation & Estate Planning (Finance Act 2024–26) | **Reuse (\$0)** | `reuse:nism-vd:8` (`M8C4V7dTJXY`) |
| 10 | Behavioural Finance & Advisory Biases | **New Render** | `NISM_XA_Ch10_Behavioural_Finance_Client_Biases_16x9_v01` |
| 11 | SEBI IA Regulations (2024–2026 Amendments & Fee Caps) | **New Render** | `NISM_XA_Ch11_SEBI_IA_Regulations_Fees_Deposits_16x9_v01` |
| 12 | RIA Compliance, Audit, Segregation & SMART ODR | **New Render** | `NISM_XA_Ch12_RIA_Compliance_Audit_SMART_ODR_16x9_v01` |

---

## Chapter 1: Personal Financial Planning & Time Value of Money
**File Stem**: `NISM_XA_Ch01_Financial_Planning_TVM_Fisher_16x9_v01`

* **t01 (Meera — Q1):** Welcome to FintekPro Academy for NISM Series X-A! Arjun, what are the six official steps of personal financial planning, and how does the Time Value of Money power every goal calculation?
* **t02 (Arjun — A1):** Under NISM Series X-A, the six structured steps are: establish the client-adviser relationship, gather financial data and goals, analyze current financial status, develop the financial plan, implement it, and review it periodically. Every goal hinges on Time Value of Money: Future Value equals Present Value times one plus r raised to n, while discounting reverses that to find today's Present Value.
* **t03 (Meera — Q2):** NISM X-A loves testing Nominal versus Effective Annual Rate and the exact Fisher Equation for Real Return. Walk us through the classic exam traps!
* **t04 (Arjun — A2):** Never simply subtract inflation from nominal return in an exam! Exact Real Return equals open bracket one plus nominal return divided by one plus inflation close bracket minus one. For example, at 12 percent nominal return and 6 percent inflation, exact real return is 1.12 divided by 1.06 minus 1, which equals 5.66 percent—not 6 percent! Similarly, Effective Annual Rate for 12 percent compounded quarterly is 1.03 raised to 4 minus 1, or 12.55 percent.
* **t05 (Meera — Q3):** Finally, how should RIAs distinguish between Ordinary Annuity, Annuity Due, NPV, and IRR during client evaluation?
* **t06 (Arjun — A3):** An Ordinary Annuity pays at the end of each period, like loan EMIs, whereas an Annuity Due pays at the beginning—like rent, insurance premiums, or SIPs—making its Future Value higher by a factor of one plus r! For project evaluation, accept positive Net Present Value projects where discounted inflows exceed outflows; Internal Rate of Return is the exact discount rate that makes NPV zero.

**Accredited Exam MCQ (Ch. 1):**  
*Q: If a portfolio delivers a 12% nominal annual return when inflation is 6%, what is the exact inflation-adjusted real rate of return?*  
A) 6.00%  |  **B) 5.66%**  |  C) 5.88%  |  D) 6.36%  
*Rationale: Fisher Equation: `((1 + 0.12) / (1 + 0.06)) - 1 = 0.056603 = 5.66%`.*

---

## Chapter 3: Financial Ratios, Cash Flow & Net-Worth Analysis
**File Stem**: `NISM_XA_Ch03_Financial_Ratios_CashFlow_NetWorth_16x9_v01`

* **t01 (Meera — Q1):** Arjun, before recommending any product, an RIA must diagnose a household's balance sheet. How do we construct a Personal Net-Worth Statement and Liquidity Ratio?
* **t02 (Arjun — A1):** Net Worth equals Total Market Value of Assets minus Total Outstanding Liabilities—never use historical purchase cost! The Liquidity Ratio divides Liquid Assets like cash, savings, and liquid mutual funds by Monthly Mandatory Expenses. An above-institutional-grade benchmark is at least 3 to 6 months of expenses; if a client holds 4.5 lakh rupees in liquid assets and spends 75,000 rupees monthly, their Liquidity Ratio is exactly 6 months.
* **t03 (Meera — Q2):** What are the exact NISM formulas and safe zones for Savings Ratio, Debt-to-Income Ratio, and Debt-to-Asset Ratio?
* **t04 (Arjun — A2):** Savings Ratio equals Monthly Savings divided by Gross Monthly Income—higher is better, ideally 20 to 30 percent plus. Debt-to-Income, or EMI-to-Income Ratio, divides Total Monthly Debt Obligations by Gross Monthly Income and should remain below 35 to 40 percent to avoid debt distress. Solvency Ratio equals Net Worth divided by Total Assets, while Debt-to-Asset equals Total Liabilities divided by Total Assets—notice they always sum to 100 percent!
* **t05 (Meera — Q3):** How do RIAs distinguish Good Debt from Bad Debt and handle Emergency Fund structuring during budgeting?
* **t06 (Arjun — A3):** Good debt finances appreciating or income-generating assets with lower interest cost, such as a reasonable home loan or education loan. Bad debt funds depreciating consumption at punitive rates—like revolving credit card balances at 36 to 42 percent APR! Always prioritize retiring high-cost unsecured debt and funding an instant-liquidity emergency reserve before allocating surplus cash flows into volatile equity portfolios.

**Accredited Exam MCQ (Ch. 3):**  
*Q: A household has Total Assets of ₹1.20 crore and Total Liabilities of ₹36 lakh. What is its Solvency Ratio?*  
A) 30%  |  **B) 70%**  |  C) 42.8%  |  D) 65%  
*Rationale: Net Worth = ₹120L − ₹36L = ₹84L. Solvency Ratio = Net Worth / Total Assets = 84 / 120 = 70%.*

---

## Chapter 4: Insurance Planning & IRDAI 2024 Policyholder Norms
**File Stem**: `NISM_XA_Ch04_Insurance_Planning_HLV_IRDAI_16x9_v01`

* **t01 (Meera — Q1):** Arjun, risk management comes before wealth creation. How do RIAs calculate optimal life cover using Human Life Value versus the Need-Based Approach?
* **t02 (Arjun — A1):** Human Life Value, or HLV, calculates the Present Value of all future net earnings—gross income minus personal expenses and taxes—that the breadwinner would contribute until retirement. The Need-Based Approach is even more granular: sum all outstanding liabilities, family living-expense corpus, and major goals like children's education, then subtract existing liquid investments and current life insurance cover to get the exact insurance gap!
* **t03 (Meera — Q2):** What are the core principles of insurance contracts, and why do RIAs strongly separate pure Term Insurance from Endowment or ULIP policies?
* **t04 (Arjun — A2):** Every policy rests on Utmost Good Faith—Uberrimae Fidei—Insurable Interest, Proximate Cause, and Indemnity for non-life policies, meaning you can only be restored to your pre-loss position, never profit from a claim. Pure Term Insurance delivers maximum death benefit per rupee of premium without investment drag, whereas traditional endowment plans and ULIPs bundle low-yield savings or high mortality and allocation charges with inadequate life cover.
* **t05 (Meera — Q3):** What major IRDAI 2024 regulatory update on the Free-Look Period and Claim Settlement must every NISM X-A candidate memorize?
* **t06 (Arjun — A3):** Watch this huge regulatory update! Under the IRDAI Protection of Policyholders' Interests Regulations 2024, the Free-Look Period was standardized to a uniform 30 days from policy receipt across ALL life and health policies with a term of one year or more—replacing the old 15-day rule! Also remember Section 45 of the Insurance Act: no life policy can be called into question on any ground—even fraud—after 3 years from issuance or revival.

**Accredited Exam MCQ (Ch. 4):**  
*Q: Under the IRDAI (Protection of Policyholders' Interests) Regulations, 2024, what is the uniform free-look period for life and health insurance policies (term ≥ 1 year)?*  
A) 15 days  |  **B) 30 days**  |  C) 45 days  |  D) 7 days  
*Rationale: IRDAI PoPI Regulations 2024 harmonized the free-look window to 30 days for all physical and electronic life/health policies.*

---

## Chapter 5: Retirement Planning, NPS 14% & Annuity Math
**File Stem**: `NISM_XA_Ch05_Retirement_Planning_NPS_Annuity_16x9_v01`

* **t01 (Meera — Q1):** Arjun, retirement is the one financial goal you cannot borrow for! How do we compute an inflation-adjusted retirement corpus in two deterministic steps?
* **t02 (Arjun — A1):** Step one is the Accumulation Phase: inflate current annual household expenses to retirement age using Future Value equals Current Expense times one plus inflation raised to years left. For example, 6 lakh rupees today at 6 percent inflation over 20 years jumps to 19.24 lakh rupees in Year 1 of retirement! Step two is the Distribution Phase: compute the Present Value of an Inflation-Adjusted Annuity Due over post-retirement life expectancy using the exact Fisher Real Return!
* **t03 (Meera — Q2):** What are the exact PFRDA National Pension System structures—Tier I versus Tier II—and the latest 2024 to 2026 Section 80CCD tax deduction rules?
* **t04 (Arjun — A2):** NPS Tier I is the locked-in retirement account; Tier II is a voluntary liquid account with no Section 80C lock-in for private citizens. Memorize this high-frequency Budget update: under Section 80CCD(2), private-sector employer NPS contribution deduction is 14 percent of Basic plus DA under the New Tax Regime Section 115BAC, versus 10 percent under the Old Tax Regime! Under Old Regime only, Section 80CCD(1B) adds an extra 50,000 rupees deduction above 80C.
* **t05 (Meera — Q3):** What are the exact NPS exit rules at age 60, and how does the 7.5 lakh rupee perquisite cap apply to employer retirement contributions?
* **t06 (Arjun — A3):** At age 60 superannuation, up to 60 percent of the NPS Tier I corpus can be withdrawn tax-free as a lump sum, while at least 40 percent must purchase a PFRDA-empaneled annuity—whose periodic pension is taxable at slab rates. If total corpus is 5 lakh rupees or less, 100 percent lump-sum exit is allowed. Also remember: combined employer contributions to EPF, NPS, and Superannuation exceeding 7.5 lakh rupees per year are taxed as perquisite under Section 17(2)(vii)!

**Accredited Exam MCQ (Ch. 5):**  
*Q: Under the New Tax Regime (§115BAC), what is the maximum employer NPS contribution deductible under Section 80CCD(2) for a private-sector employee?*  
A) 10% of Basic + DA  |  **B) 14% of Basic + DA**  |  C) 12% of Gross Salary  |  D) ₹50,000 flat  
*Rationale: Finance Act 2024 enhanced the private-sector §80CCD(2) employer deduction from 10% to 14% under the New Tax Regime.*

---

## Chapter 8: Direct Equity, Bonds, PMS, AIF, SIF & REITs
**File Stem**: `NISM_XA_Ch08_Direct_Equity_Debt_PMS_AIF_SIF_16x9_v01`

* **t01 (Meera — Q1):** Arjun, HNI and affluent clients regularly ask RIAs about PMS, AIFs, and SEBI's new Specialized Investment Funds. What are the exact regulatory minimum ticket sizes?
* **t02 (Arjun — A1):** Memorize this exact SEBI investment ladder! Mutual Funds start at 100 to 500 rupees for retail investors. SEBI's Specialized Investment Funds—SIFs, bridging mutual funds and PMS—require a 10 lakh rupee minimum across strategies. Portfolio Management Services, or PMS, mandate a 50 lakh rupee minimum ticket with direct demat ownership. Alternative Investment Funds—Category I, II, and III AIFs—require a 1 crore rupee minimum commitment, or 25 lakh for employees and directors!
* **t03 (Meera — Q2):** For direct fixed-income and equity advisory, what are the key bond duration and valuation formulas tested in NISM Series X-A?
* **t04 (Arjun — A2):** Bond prices move inversely to market yields! Yield to Maturity—YTM—assumes coupons are reinvested at the same YTM until maturity. Modified Duration measures percentage price sensitivity for a 1 percent shift in yield: a bond with Modified Duration of 6 years drops roughly 6 percent if yields rise 100 basis points! For direct equity, P/E compares price to Earnings Per Share, while Enterprise Value to EBITDA neutralizes capital-structure differences across peers.
* **t05 (Meera — Q3):** How do SEBI-regulated REITs, InvITs, and Sovereign Gold Bonds fit into diversified HNI asset allocation?
* **t06 (Arjun — A3):** Real Estate Investment Trusts—REITs—and Infrastructure Investment Trusts—InvITs—must distribute at least 90 percent of Net Distributable Cash Flows to unitholders, providing liquid, fractional real-asset yield without physical property illiquidity. Sovereign Gold Bonds—or Gold ETFs in secondary markets—offer inflation and INR-depreciation hedging with zero making charges, while SGBs held to 8-year maturity enjoy full capital gains tax exemption for individuals under Section 47!

**Accredited Exam MCQ (Ch. 8):**  
*Q: Which sequence correctly lists SEBI's minimum investment thresholds for SIF, PMS, and AIF (non-employee investor) respectively?*  
A) ₹25 lakh, ₹50 lakh, ₹1 crore  |  **B) ₹10 lakh, ₹50 lakh, ₹1 crore**  |  C) ₹10 lakh, ₹25 lakh, ₹50 lakh  |  D) ₹5 lakh, ₹50 lakh, ₹2 crore  
*Rationale: SEBI mandates ₹10 lakh for Specialized Investment Funds (SIF), ₹50 lakh for PMS, and ₹1 crore for AIFs.*

---

## Chapter 10: Behavioural Finance & Advisory Biases
**File Stem**: `NISM_XA_Ch10_Behavioural_Finance_Client_Biases_16x9_v01`

* **t01 (Meera — Q1):** Arjun, even a mathematically optimal portfolio fails if a client panics during a drawdown. How does Behavioural Finance differ from Traditional Finance, and what is Prospect Theory?
* **t02 (Arjun — A1):** Traditional Finance assumes investors are strictly rational utility maximizers in efficient markets. Behavioural Finance—pioneered by Kahneman and Tversky's Prospect Theory—proves investors exhibit Loss Aversion: the psychological pain of losing 1 lakh rupees feels roughly twice as intense as the pleasure of gaining 1 lakh! This causes the Disposition Effect: selling winning stocks too early to lock gains while stubbornly holding losing stocks hoping to break even.
* **t03 (Meera — Q2):** NISM Series X-A frequently tests Cognitive versus Emotional Biases. Walk us through Anchoring, Mental Accounting, Confirmation Bias, and Recency Bias!
* **t04 (Arjun — A2):** Cognitive biases stem from faulty reasoning and can be moderated with education: Anchoring fixates on an irrelevant reference price like a stock's 52-week high; Mental Accounting wrongly treats bonus money or dividends differently from salary despite all rupees being fungible; Confirmation Bias seeks only news supporting existing views; and Recency Bias extrapolates last year's hot sector forever—leading investors to buy high at market peaks!
* **t05 (Meera — Q3):** How does a fiduciary RIA systematically neutralize behavioural biases in client relationship management?
* **t06 (Arjun — A3):** Three institutional safeguards! First, anchor every client to a written Investment Policy Statement—IPS—defining asset allocation bands and rebalancing triggers before volatility strikes. Second, automate discipline via SIPs, STPs, and pre-committed annual rebalancing to remove emotional timing decisions. Third, conduct structured periodic reviews focused on goal funding ratio rather than short-term index noise—documenting every behavioural override in client logs.

**Accredited Exam MCQ (Ch. 10):**  
*Q: An investor refuses to sell a fundamentally deteriorating stock bought at ₹500 until it recovers to ₹500, while quickly booking a 10% gain on a strong compounder. Which behavioural bias is primarily displayed?*  
A) Recency Bias  |  **B) Disposition Effect (driven by Loss Aversion & Anchoring)**  |  C) Gambler's Fallacy  |  D) Hindsight Bias  
*Rationale: Prospect Theory's Loss Aversion and Anchoring to purchase price drive the Disposition Effect—selling winners prematurely and riding losers.*

---

## Chapter 11: SEBI IA Regulations (2024–2026 Amendments & Fee Caps)
**File Stem**: `NISM_XA_Ch11_SEBI_IA_Regulations_Fees_Deposits_16x9_v01`

* **t01 (Meera — Q1):** Arjun, this is the single highest-weightage regulatory chapter in NISM X-A! What landmark changes did SEBI's December 2024 Investment Advisers Amendment Regulations introduce on qualification, deposits, and part-time IAs?
* **t02 (Arjun — A1):** Huge exam alerts! First, SEBI relaxed eligibility so Graduates from ANY discipline—not just finance postgraduates—can register as IAs after clearing NISM Series X-A and X-B. Second, old 5 lakh and 50 lakh net-worth mandates were abolished and replaced by tiered deposits lien-marked to IAASB—BSE: 1 lakh up to 150 clients, 2 lakh for 151 to 300, 5 lakh for 301 to 1,000, and 10 lakh above 1,000 clients! Third, Part-Time IAs are now permitted, capped strictly at 75 clients!
* **t03 (Meera — Q2):** What are the exact SEBI RIA fee caps for individual and HUF clients, and when is an individual RIA legally required to corporatize?
* **t04 (Arjun — A2):** For Individual and HUF clients, RIAs must pick strictly ONE fee mode per client family—never mix both! Under Assets Under Advice mode, the cap is 2.5 percent per annum per family. Under Fixed Fee mode, the CII-revised cap is 1.51 lakh rupees per annum per family—updated from the older 1.25 lakh figure! Advance fees cannot exceed two quarters. And if an individual RIA crosses 300 clients OR 3 crore rupees in annual fees, they must transition to a non-individual entity within 3 plus 3 months!
* **t05 (Meera — Q3):** What is SEBI's strict Client-Level Segregation rule between Investment Advisory and Distribution, and who is exempt from IA registration?
* **t06 (Arjun — A3):** Under Regulation 22, an individual RIA CANNOT offer distribution or earn commissions from ANY client—zero trail commissions! A non-individual IA must maintain an arm's-length segregated department so the same client family PAN never receives both advisory and distribution services from the group. Registered insurance agents, MFDs, brokers, CAs, and lawyers are exempt ONLY when advice is strictly incidental to their primary profession and without separate advisory fees!

**Accredited Exam MCQ (Ch. 11):**  
*Q: Under the SEBI (Investment Advisers) (Second Amendment) Regulations, 2024, what lien-marked deposit must an Investment Adviser maintain with IAASB if servicing 220 clients?*  
A) ₹1 lakh  |  **B) ₹2 lakh**  |  C) ₹5 lakh  |  D) ₹5 lakh Net Worth  
*Rationale: Dec 2024 SEBI IA Amendments replaced net worth with client-tiered deposits lien-marked to IAASB: ≤150 clients = ₹1L; 151–300 = ₹2L; 301–1,000 = ₹5L; 1,001+ = ₹10L.*

---

## Chapter 12: RIA Compliance, Audit, Segregation & SMART ODR
**File Stem**: `NISM_XA_Ch12_RIA_Compliance_Audit_SMART_ODR_16x9_v01`

* **t01 (Meera — Q1):** Arjun, once an RIA is registered with SEBI and IAASB, what are the mandatory client onboarding, risk profiling, and record-keeping requirements under Regulations 16, 17, and 19?
* **t02 (Arjun — A1):** Before giving a single recommendation, an RIA must execute a written Investment Advisory Agreement with mandatory terms, complete KYC, conduct a documented Risk Profiling assessment—and communicate that risk score back to the client! Suitability under Regulation 17 mandates matching every product to risk profile and objectives. All KYC, agreements, risk profiles, advice rationales, and fee logs must be preserved for a minimum of 5 years in physical or electronic form!
* **t03 (Meera — Q2):** What are SEBI's rules on Annual Compliance Audit, Advertisement Code, AI-tool disclosures, and handling client funds?
* **t04 (Arjun — A2):** First, an RIA can NEVER accept, hold, or execute trades using client funds or securities—zero power of attorney over client money! Second, every RIA must complete an Annual Compliance Audit by a member of ICAI, ICSI, or ICMAI within 6 months of financial year-end and submit adverse findings with an Action Taken Report to IAASB. Third, all public advertisements require prior IAASB approval, prohibit assured returns, and disclose any AI tools used in advisory workflows!
* **t05 (Meera — Q3):** Finally, how does SEBI's SCORES 2.0 and SMART ODR dispute resolution escalation framework work for RIA clients?
* **t06 (Arjun — A3):** Clients must first lodge grievances directly with the RIA, who must resolve them within 21 calendar days. Unresolved complaints escalate on SEBI SCORES 2.0—with automated routing to IAASB for first-level review and SEBI for second-level review. If still dissatisfied, investors invoke SMART ODR—Securities Market Approach for Resolution through Online Dispute Resolution—providing time-bound online conciliation and arbitration. Practice all 100 Series X-A mock questions on partner.fintekpro.com!

**Accredited Exam MCQ (Ch. 12):**  
*Q: For how many minimum years must a SEBI Registered Investment Adviser maintain records of KYC, risk profiling, suitability assessment, and investment advice rendered?*  
A) 3 years  |  **B) 5 years**  |  C) 7 years  |  D) 8 years  
*Rationale: Regulation 19 of SEBI (Investment Advisers) Regulations, 2013 mandates a minimum 5-year record retention period (extended if an enforcement dispute is pending).*
