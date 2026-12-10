/**
 * FintekPro Academy — Dedicated Paper-by-Paper IIBF JAIIB & CAIIB Question Bank
 *
 * Covers all 4 JAIIB papers + 4 CAIIB compulsory papers + 5 CAIIB electives (13 dedicated papers):
 * - JAIIB: IE&IFS, PPB, AFM (Numerical Focus), RBWM
 * - CAIIB Compulsory: ABM, BFM (Forex/ALM/Basel III Numericals), ABFM, BRBL
 * - CAIIB Electives: Risk Management, IT & Digital Banking, Rural Banking, Central Banking, HRM
 *
 * Trademark Compliance (BRAND-POLICY v1.0):
 * 100% original FintekPro-authored exam-prep items; zero reproduction of official IIBF items.
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const IIBF_PAPERS_QUESTION_BANK: NismPracticeQuestion[] = [
	// JAIIB PAPER 1: IE&IFS (iibf-jaiib-ieifs)
	{
		id: "jaiib-ieifs-101",
		courseId: "iibf-jaiib-ieifs",
		chapter: 1,
		chapterTitle: "National Income & Macro Aggregates",
		topic: "GDP vs GNP & GVA",
		question:
			"In India's national income accounting (NSO), how is Gross Domestic Product (GDP at Market Prices) derived from Gross Value Added (GVA at Basic Prices)?",
		options: [
			"GDP = GVA + Product Taxes − Product Subsidies",
			"GDP = GVA − Depreciation",
			"GDP = GVA + Net Factor Income from Abroad",
			"GDP = GVA − Product Taxes + Product Subsidies",
		],
		correctIndex: 0,
		explanation:
			"GDP at Market Prices = GVA at Basic Prices + Product Taxes (GST/Excise) − Product Subsidies.",
	},
	{
		id: "jaiib-ieifs-102",
		courseId: "iibf-jaiib-ieifs",
		chapter: 2,
		chapterTitle: "Money Supply Measures (M1, M3)",
		topic: "Broad Money (M3) Formula",
		question:
			"In RBI's monetary aggregates, Broad Money (M3) is equal to Narrow Money (M1) PLUS:",
		options: [
			"Post Office savings deposits only",
			"Net Time Deposits (Fixed/Recurring Deposits) with the banking system",
			"Currency held in bank vaults",
			"Foreign Exchange Reserves",
		],
		correctIndex: 1,
		explanation:
			"M1 = Currency with public + Demand deposits + Other deposits with RBI. M3 = M1 + Net Time Deposits with banks.",
	},
	{
		id: "jaiib-ieifs-103",
		courseId: "iibf-jaiib-ieifs",
		chapter: 3,
		chapterTitle: "Financial Markets & Call Money",
		topic: "Call vs Notice vs Term Money",
		question:
			"In India's interbank money market, funds lent for 1 day (overnight) are called Call Money, whereas funds lent for 2 days to 14 days are called:",
		options: ["Term Money", "Notice Money", "Treasury Bills", "Commercial Paper"],
		correctIndex: 1,
		explanation:
			"Call Money = 1 day; Notice Money = 2 to 14 days; Term Money = 15 days to 1 year.",
	},

	// JAIIB PAPER 2: PPB (iibf-jaiib-ppb)
	{
		id: "jaiib-ppb-101",
		courseId: "iibf-jaiib-ppb",
		chapter: 1,
		chapterTitle: "Garnishee Order & Attachment Order",
		topic: "Garnishee Order Applicability",
		question:
			"A court serves a Garnishee Order Nisi attaching ₹2 lakh on a customer's savings account holding ₹1.5 lakh credit balance. If the customer deposits ₹1 lakh AFTER the bank receives the Garnishee Order, is that subsequent ₹1 lakh attached?",
		options: [
			"Yes, automatically",
			"No — a Garnishee Order attaches ONLY balances existing at the exact time of receipt, NOT subsequent deposits (unlike an Income Tax Attachment Order under §226(3) which attaches future deposits too)",
			"Only 50% is attached",
			"The bank must freeze all family accounts",
		],
		correctIndex: 1,
		explanation:
			"Garnishee Order applies strictly to credit balances existing at the moment of service; IT Attachment Order (§226(3)) covers both existing and future credits.",
	},
	{
		id: "jaiib-ppb-102",
		courseId: "iibf-jaiib-ppb",
		chapter: 2,
		chapterTitle: "KYC, AML & PMLA",
		topic: "Periodic KYC Updation Cycle",
		question:
			"Under RBI's KYC Master Direction, what is the mandatory periodic Re-KYC updation interval for High-Risk, Medium-Risk, and Low-Risk customers respectively?",
		options: [
			"Every 1 yr, 3 yrs, 5 yrs",
			"Every 2 years (High Risk), every 8 years (Medium Risk), and every 10 years (Low Risk)",
			"Every 5 years uniformly",
			"Never required once opened",
		],
		correctIndex: 1,
		explanation:
			"RBI KYC Master Direction mandates Re-KYC every 2 years (High), 8 years (Medium), and 10 years (Low risk).",
	},
	{
		id: "jaiib-ppb-103",
		courseId: "iibf-jaiib-ppb",
		chapter: 3,
		chapterTitle: "Banker's Right of Lien & Set-Off",
		topic: "General Lien (§171 Indian Contract Act)",
		question:
			"Can a bank exercise its statutory Right of General Lien under Section 171 of the Indian Contract Act over gold jewelry specifically deposited in a Safe Deposit Locker or left for safe custody?",
		options: [
			"Yes, over all locker contents",
			"No — Safe custody / Safe Deposit Lockers create a Bailee/Lessor relationship for a specific purpose, excluding Banker's General Lien",
			"Yes, if the loan is overdue 1 day",
			"Only for PSU banks",
		],
		correctIndex: 1,
		explanation:
			"Banker's General Lien applies to goods/securities coming into the bank's hands in the ordinary course of banking, NOT safe-custody items or locker contents.",
	},

	// JAIIB PAPER 3: AFM (iibf-jaiib-afm) — NUMERICAL HEAVY
	{
		id: "jaiib-afm-101",
		courseId: "iibf-jaiib-afm",
		chapter: 1,
		chapterTitle: "Depreciation Methods (SLM vs WDV)",
		topic: "Written Down Value (WDV) Calculation",
		question:
			"A bank purchases ATM hardware for ₹10,00,000 and depreciates it at 20% p.a. under the Written Down Value (WDV) method. What is the depreciation expense in Year 2 and Book Value at the end of Year 2?",
		options: [
			"₹2,00,000 depreciation; ₹6,00,000 Book Value",
			"₹1,60,000 depreciation; ₹6,40,000 Book Value",
			"₹1,80,000 depreciation; ₹6,20,000 Book Value",
			"₹1,28,000 depreciation; ₹5,12,000 Book Value",
		],
		correctIndex: 1,
		explanation:
			"Year 1 Depr = 20% × ₹10L = ₹2L → Ending Yr 1 WDV = ₹8L. Year 2 Depr = 20% × ₹8L = ₹1.60L → Ending Yr 2 Book Value = ₹8L − ₹1.60L = ₹6,40,000.",
	},
	{
		id: "jaiib-afm-102",
		courseId: "iibf-jaiib-afm",
		chapter: 2,
		chapterTitle: "Bank Reconciliation Statement (BRS)",
		topic: "Passbook vs Cash Book Overdraft",
		question:
			"A firm's Cash Book shows a favorable debit balance of ₹85,000. Cheques of ₹20,000 were issued but not yet presented for payment, and bank charges of ₹1,500 were debited in the Passbook only. What is the balance as per Bank Passbook?",
		options: ["₹63,500", "₹1,03,500", "₹1,06,500", "₹66,500"],
		correctIndex: 1,
		explanation:
			"Start ₹85,000 + ₹20,000 (cheques issued not presented) − ₹1,500 (bank charges debited) = ₹1,03,500 credit balance as per Passbook.",
	},
	{
		id: "jaiib-afm-103",
		courseId: "iibf-jaiib-afm",
		chapter: 3,
		chapterTitle: "Financial Ratios & Capital Budgeting",
		topic: "Quick Ratio (Acid-Test)",
		question:
			"A borrower has Current Assets ₹120 lakh (including Inventory ₹40 lakh and Prepaid Expenses ₹5 lakh) and Current Liabilities ₹50 lakh. What is the Quick (Acid-Test) Ratio?",
		options: ["2.40x", "1.60x", "1.50x", "1.20x"],
		correctIndex: 2,
		explanation:
			"Quick Assets = Current Assets − Inventory − Prepaid Expenses = 120 − 40 − 5 = ₹75 lakh. Quick Ratio = 75 / 50 = 1.50x.",
	},

	// JAIIB PAPER 4: RBWM (iibf-jaiib-rbwm)
	{
		id: "jaiib-rbwm-101",
		courseId: "iibf-jaiib-rbwm",
		chapter: 1,
		chapterTitle: "Home Loans & EBLR Reset",
		topic: "External Benchmark Lending Rate (EBLR)",
		question:
			"Under RBI guidelines for floating-rate retail loans (Home/Auto/Personal) linked to External Benchmark (Repo Rate), how frequently must banks reset the interest rate?",
		options: [
			"Once every 3 years",
			"At least once in 3 months (quarterly reset)",
			"Only when the borrower visits the branch",
			"Annually only",
		],
		correctIndex: 1,
		explanation:
			"RBI mandates resetting EBLR-linked retail and MSE floating-rate loans at least once every 3 months to ensure faster monetary policy transmission.",
	},
	{
		id: "jaiib-rbwm-102",
		courseId: "iibf-jaiib-rbwm",
		chapter: 2,
		chapterTitle: "Reverse Mortgage Loan (Senior Citizens)",
		topic: "Reverse Mortgage Eligibility",
		question:
			"Under NHB's Reverse Mortgage Loan scheme for Indian senior citizens (aged ≥60 years) owning a self-occupied residential property, how are the periodic payouts received by the senior citizen taxed under Section 10(43)?",
		options: [
			"Taxed as Rental Income",
			"100% EXEMPT from income tax under Section 10(43) because reverse mortgage disbursements are treated as a loan, not income",
			"Taxed at 20% LTCG",
			"Subject to 10% TDS",
		],
		correctIndex: 1,
		explanation:
			"Section 10(43) fully exempts reverse mortgage loan payouts from tax, and mortgaging the house is not a 'transfer' under §47(xvi).",
	},
	{
		id: "jaiib-rbwm-103",
		courseId: "iibf-jaiib-rbwm",
		chapter: 3,
		chapterTitle: "RBI Integrated Ombudsman Scheme (RB-IOS 2021)",
		topic: "Ombudsman Compensation Limit",
		question:
			"Under the Reserve Bank – Integrated Ombudsman Scheme (RB-IOS 2021), what is the maximum award for consequential loss PLUS mental agony/harassment compensation?",
		options: [
			"₹1 lakh total",
			"Up to ₹20 lakh for actual consequential loss PLUS up to ₹1 lakh for loss of time/mental agony/harassment",
			"₹50 lakh",
			"₹5 lakh total",
		],
		correctIndex: 1,
		explanation:
			"RB-IOS empowers the RBI Ombudsman to award up to ₹20 lakh for actual loss plus up to ₹1 lakh for mental agony and harassment.",
	},

	// CAIIB PAPER 1: ABM (iibf-caiib-abm)
	{
		id: "caiib-abm-101",
		courseId: "iibf-caiib-abm",
		chapter: 1,
		chapterTitle: "Quantitative Sampling & Central Limit Theorem",
		topic: "95% Confidence Interval",
		question:
			"A sample of 64 retail loans has mean balance ₹4,00,000 and standard deviation ₹80,000. Using z = 1.96, what is the 95% confidence interval for the population mean?",
		options: [
			"₹3,80,400 to ₹4,19,600",
			"₹3,20,000 to ₹4,80,000",
			"₹3,90,000 to ₹4,10,000",
			"₹3,60,800 to ₹4,39,200",
		],
		correctIndex: 0,
		explanation:
			"SE = 80,000 / √64 = ₹10,000. Margin of Error = 1.96 × ₹10,000 = ₹19,600. 95% CI = ₹4,00,000 ± ₹19,600 = [₹3,80,400, ₹4,19,600].",
	},
	{
		id: "caiib-abm-102",
		courseId: "iibf-caiib-abm",
		chapter: 2,
		chapterTitle: "Linear Programming & Simulation",
		topic: "Correlation Coefficient Bounds",
		question:
			"If the Coefficient of Determination (R²) between GDP growth and corporate credit growth is 0.64 and the slope is positive, what is the Pearson Correlation Coefficient (r)?",
		options: ["0.32", "+0.80", "−0.80", "0.64"],
		correctIndex: 1,
		explanation:
			"r = +√(R²) = +√0.64 = +0.80 (sign matches the positive regression slope).",
	},
	{
		id: "caiib-abm-103",
		courseId: "iibf-caiib-abm",
		chapter: 3,
		chapterTitle: "Credit Management & Altman Z-Score",
		topic: "Credit Risk Rating Migration",
		question:
			"In corporate credit underwriting (ABM), what is the primary financial difference between Fund-Based limits (CC/Term Loan) and Non-Fund-Based limits (LC/Bank Guarantee)?",
		options: [
			"Non-fund limits involve NO immediate cash outlay by the bank unless the LC devolves or the Bank Guarantee is invoked (contingent off-balance-sheet liability carrying Credit Conversion Factors)",
			"Non-fund limits require zero Basel III capital",
			"Fund-based limits carry zero interest",
			"Both are identical on the balance sheet",
		],
		correctIndex: 0,
		explanation:
			"Non-fund limits are contingent liabilities converted to credit-equivalent RWA via Basel III Credit Conversion Factors (CCFs: 20%/50%/100%).",
	},

	// CAIIB PAPER 2: BFM (iibf-caiib-bfm) — NUMERICAL HEAVY
	{
		id: "caiib-bfm-101",
		courseId: "iibf-caiib-bfm",
		chapter: 1,
		chapterTitle: "Forex Arithmetic & TT Buying/Selling",
		topic: "TT Buying Rate with Exchange Margin",
		question:
			"Interbank USD/INR spot is quoted at 84.20 / 84.25. If a bank applies a 0.10% exchange margin on an inward export TT remittance of $100,000, what rate will the bank quote to the exporter (TT Buying Rate)?",
		options: ["₹84.2842", "₹84.1158 (84.20 − 0.10% margin)", "₹84.3343", "₹84.2500"],
		correctIndex: 1,
		explanation:
			"Rule 'Buy Low, Sell High': Bank buys USD at Interbank Bid (84.20) MINUS 0.10% margin (0.0842) = ₹84.1158.",
	},
	{
		id: "caiib-bfm-102",
		courseId: "iibf-caiib-bfm",
		chapter: 2,
		chapterTitle: "Basel III Capital & Risk-Weighted Assets (RWA)",
		topic: "Computing CRAR from RWA",
		question:
			"A bank holds CET1 Capital of ₹900 Cr, AT1 of ₹100 Cr, Tier-2 Capital of ₹200 Cr, and Total Risk-Weighted Assets (Credit + Market + Operational) of ₹10,000 Cr. What is its Total CRAR?",
		options: ["9.0%", "10.0%", "12.0% (above RBI's 11.5% CRAR+CCB floor)", "11.0%"],
		correctIndex: 2,
		explanation:
			"Total Regulatory Capital = 900 + 100 + 200 = ₹1,200 Cr. CRAR = 1,200 / 10,000 = 12.0% (CET1 = 9.0% > 8.0% min with CCB).",
	},
	{
		id: "caiib-bfm-103",
		courseId: "iibf-caiib-bfm",
		chapter: 3,
		chapterTitle: "ALM Gap & Net Interest Income (NII) Sensitivity",
		topic: "Positive Rate-Sensitive Gap (RSA > RSL)",
		question:
			"In a 1-year ALM maturity bucket, a bank has Rate-Sensitive Assets (RSA) of ₹5,000 Cr and Rate-Sensitive Liabilities (RSL) of ₹3,800 Cr. If interest rates RISE by 100 bps (+1%), what is the impact on annual Net Interest Income (NII)?",
		options: [
			"NII decreases by ₹12 Cr",
			"NII INCREASES by ₹12 Cr (Gap = +₹1,200 Cr × +1% = +₹12 Cr)",
			"NII increases by ₹50 Cr",
			"Zero impact on NII",
		],
		correctIndex: 1,
		explanation:
			"ΔNII = (RSA − RSL) × Δr = (+₹1,200 Cr) × (+0.01) = +₹12 Crore.",
	},

	// CAIIB PAPER 3: ABFM (iibf-caiib-abfm)
	{
		id: "caiib-abfm-101",
		courseId: "iibf-caiib-abfm",
		chapter: 1,
		chapterTitle: "Capital Budgeting (NPV, PI & IRR)",
		topic: "Profitability Index (PI)",
		question:
			"A project requires ₹50 lakh initial outlay and generates PV of future cash inflows of ₹62.5 lakh at 12% WACC. What is its Profitability Index (PI)?",
		options: ["0.80", "1.25 (Accept — PI > 1.0)", "1.12", "0.25"],
		correctIndex: 1,
		explanation:
			"PI = PV of Inflows / Initial Outlay = ₹62.5L / ₹50L = 1.25 (NPV = +₹12.5L).",
	},
	{
		id: "caiib-abfm-102",
		courseId: "iibf-caiib-abfm",
		chapter: 2,
		chapterTitle: "Capital Structure & Indifference EBIT",
		topic: "EBIT–EPS Indifference Point",
		question:
			"When a company's expected EBIT is ABOVE the EBIT–EPS Indifference Point between a Debt plan and an Equity plan, which financing option delivers HIGHER Earnings Per Share (EPS)?",
		options: [
			"All-Equity financing",
			"Debt financing (due to positive financial leverage when ROCE exceeds pre-tax cost of debt)",
			"Both give identical EPS",
			"Preference shares only",
		],
		correctIndex: 1,
		explanation:
			"Above the EBIT–EPS indifference point, fixed-cost debt magnifies EPS faster than issuing new equity shares.",
	},
	{
		id: "caiib-abfm-103",
		courseId: "iibf-caiib-abfm",
		chapter: 3,
		chapterTitle: "SPACs, PE/VC & Hybrid Finance",
		topic: "Mezzanine Finance Characteristics",
		question:
			"In corporate finance (ABFM), Mezzanine Financing sits between Senior Debt and Common Equity and typically combines:",
		options: [
			"Zero-interest demand deposits",
			"Subordinated debt/preferred stock with equity kickers (warrants or conversion rights) targeting 15%–20% blended returns",
			"Sovereign Treasury bills",
			"Short-term trade payables",
		],
		correctIndex: 1,
		explanation:
			"Mezzanine capital fills the funding gap in buyouts/growth expansions via subordinated debt + equity upside warrants.",
	},

	// CAIIB PAPER 4: BRBL (iibf-caiib-brbl)
	{
		id: "caiib-brbl-101",
		courseId: "iibf-caiib-brbl",
		chapter: 1,
		chapterTitle: "Banking Regulation Act, 1949",
		topic: "Section 22 Licensing & Section 17 Reserve Fund",
		question:
			"Under Section 17 of the Banking Regulation Act, 1949 (and RBI guidelines), what minimum percentage of annual net profit must a domestic commercial bank transfer to its Statutory Reserve Fund BEFORE declaring dividends?",
		options: ["10%", "20% (RBI prescribes 25% of disclosed profit)", "50%", "5%"],
		correctIndex: 1,
		explanation:
			"Section 17 prescribes at least 20% statutorily, and RBI circular guidelines require domestic scheduled commercial banks to transfer at least 25% of net profit to the Statutory Reserve.",
	},
	{
		id: "caiib-brbl-102",
		courseId: "iibf-caiib-brbl",
		chapter: 2,
		chapterTitle: "Limitation Act 1963 & Debt Recovery",
		topic: "Limitation Period for Demand Promissory Note vs Mortgage",
		question:
			"Under the Limitation Act, 1963, what is the statutory limitation period for filing a recovery suit on a Demand Promissory Note (DPN) versus enforcing a Mortgage over immovable property?",
		options: [
			"3 years for DPN; 12 years for Mortgage",
			"1 year for DPN; 3 years for Mortgage",
			"12 years for both",
			"30 years for DPN",
		],
		correctIndex: 0,
		explanation:
			"DPN / standard loan agreements expire in 3 years (extended by written Acknowledgment of Debt under §18 before expiry); Mortgage enforcement has a 12-year limitation.",
	},
	{
		id: "caiib-brbl-103",
		courseId: "iibf-caiib-brbl",
		chapter: 3,
		chapterTitle: "SARFAESI & CERSAI Registration",
		topic: "Mandatory CERSAI Charge Filing (§26D)",
		question:
			"Under Section 26D of the SARFAESI Act, 2002, can a bank exercise SARFAESI enforcement powers (without court intervention) over a mortgaged property if the security interest was NOT registered with CERSAI?",
		options: [
			"Yes, CERSAI is optional",
			"No — registration of the security interest with CERSAI is a mandatory statutory precondition to exercising SARFAESI enforcement rights",
			"Only for loans above ₹10 Cr",
			"Only for PSU banks",
		],
		correctIndex: 1,
		explanation:
			"Section 26D bars any secured creditor from enforcing SARFAESI security unless the charge is registered with CERSAI (preventing multiple-mortgage fraud).",
	},

	// CAIIB ELECTIVE 1: RISK MANAGEMENT (iibf-caiib-risk)
	{
		id: "caiib-risk-101",
		courseId: "iibf-caiib-risk",
		chapter: 1,
		chapterTitle: "Credit Risk IRB & Expected Loss",
		topic: "Expected Loss Formula (EL = PD × LGD × EAD)",
		question:
			"A corporate loan has Exposure at Default (EAD) = ₹50 Cr, Probability of Default (PD) = 2%, and Recovery Rate = 60% (so LGD = 40%). What is the 1-year Expected Loss (EL)?",
		options: ["₹1.00 Cr", "₹0.40 Cr (₹40 lakh)", "₹0.60 Cr", "₹2.00 Cr"],
		correctIndex: 1,
		explanation:
			"EL = PD × LGD × EAD = 0.02 × 0.40 × ₹50 Cr = ₹0.40 Cr (₹40 lakh). Provisions cover Expected Loss; Regulatory Capital covers Unexpected Loss (UL).",
	},
	{
		id: "caiib-risk-102",
		courseId: "iibf-caiib-risk",
		chapter: 2,
		chapterTitle: "ICAAP & Pillar 2 Supervisory Review",
		topic: "Basel III Pillar 2 (ICAAP & SREP)",
		question:
			"Under Basel III Pillar 2, ICAAP (Internal Capital Adequacy Assessment Process) captures material risks NOT fully covered under Pillar 1 — such as:",
		options: [
			"IRRBB (Interest Rate Risk in the Banking Book), Credit Concentration Risk, Strategic Risk, and Liquidity Risk",
			"Only Credit Risk",
			"Only Branch Rent",
			"Only Cash in ATM",
		],
		correctIndex: 0,
		explanation:
			"Pillar 1 covers Credit, Market, and Operational risk; Pillar 2 (ICAAP/SREP) captures IRRBB, Concentration, Reputation, and Stress-Test capital add-ons.",
	},
	{
		id: "caiib-risk-103",
		courseId: "iibf-caiib-risk",
		chapter: 3,
		chapterTitle: "RAROC & Economic Capital",
		topic: "RAROC Decision Rule",
		question:
			"A bank evaluates a loan desk generating Risk-Adjusted Net Return of ₹18 Cr on ₹100 Cr of Economic Capital (RAROC = 18%). If the bank's Hurdle Rate (Cost of Equity) is 14%, the desk is:",
		options: [
			"Destroying shareholder value",
			"Creating shareholder value (+4% excess spread above hurdle rate)",
			"Breakeven",
			"Insolvent",
		],
		correctIndex: 1,
		explanation:
			"RAROC = (Revenue − Costs − Expected Loss) / Economic Capital. RAROC > Cost of Equity creates Economic Value Added (EVA).",
	},

	// CAIIB ELECTIVE 2: IT & DIGITAL BANKING (iibf-caiib-itdb)
	{
		id: "caiib-itdb-101",
		courseId: "iibf-caiib-itdb",
		chapter: 1,
		chapterTitle: "Core Banking (CBS), UPI & NPCI Rails",
		topic: "NEFT vs RTGS vs IMPS",
		question:
			"Which Indian payment system settles high-value transactions (minimum ₹2 lakh) instantaneously on a gross, transaction-by-transaction basis 24×7×365?",
		options: ["NEFT (half-hourly batch)", "RTGS (Real-Time Gross Settlement)", "NACH", "CTS"],
		correctIndex: 1,
		explanation:
			"RTGS settles ≥₹2 lakh individually in real time 24×7; NEFT settles in 48 half-hourly batches 24×7 with no minimum; IMPS settles up to ₹5 lakh instantly.",
	},
	{
		id: "caiib-itdb-102",
		courseId: "iibf-caiib-itdb",
		chapter: 2,
		chapterTitle: "Cybersecurity, Cryptography & PKI",
		topic: "Asymmetric Digital Signatures",
		question:
			"In Public Key Infrastructure (PKI) used for bank RTGS/SFMS messages, a sender signs a message using their ______ key, and the receiving bank verifies authenticity using the sender's ______ key:",
		options: [
			"Public; Private",
			"Private; Public",
			"Symmetric; Shared",
			"Admin; Guest",
		],
		correctIndex: 1,
		explanation:
			"Signing with the sender's Private Key ensures non-repudiation; verifying with the sender's Public Key confirms authenticity and integrity.",
	},
	{
		id: "caiib-itdb-103",
		courseId: "iibf-caiib-itdb",
		chapter: 3,
		chapterTitle: "RBI Zero-Liability Customer Protection",
		topic: "3-Working-Day Unauthorized Transaction Reporting",
		question:
			"Under RBI's Customer Protection Circular on Unauthorized Electronic Banking Transactions, if a third-party breach occurs (neither bank nor customer at fault) and the customer notifies the bank within 3 working days, what is the customer's liability?",
		options: ["100% of loss", "ZERO liability (bank must shadow-credit within 10 working days)", "₹25,000 flat", "50% of loss"],
		correctIndex: 1,
		explanation:
			"Reporting third-party fraud within 3 working days grants Zero Liability; 4–7 working days caps liability at ₹5k–₹25k depending on account type.",
	},

	// CAIIB ELECTIVE 3: RURAL BANKING (iibf-caiib-rural)
	{
		id: "caiib-rural-101",
		courseId: "iibf-caiib-rural",
		chapter: 1,
		chapterTitle: "RRBs & Multi-Agency Rural Credit",
		topic: "RRB Shareholding Pattern",
		question:
			"Under the Regional Rural Banks (RRB) Act, 1976, what is the statutory equity shareholding split among the Central Government, Sponsor Bank, and State Government?",
		options: ["50% Central Govt : 35% Sponsor Bank : 15% State Govt", "33% : 33% : 33%", "51% State : 49% Sponsor", "100% NABARD"],
		correctIndex: 0,
		explanation:
			"RRBs are jointly owned 50% by GoI, 35% by the Sponsor Bank, and 15% by the respective State Government.",
	},
	{
		id: "caiib-rural-102",
		courseId: "iibf-caiib-rural",
		chapter: 2,
		chapterTitle: "PSL Agriculture & Small/Marginal Farmers",
		topic: "Small & Marginal Farmer Sub-Target",
		question:
			"Within India's 18% Agriculture Priority Sector Lending (PSL) target for domestic banks, what minimum percentage of ANBC must go specifically to Small and Marginal Farmers (landholding ≤ 2 hectares)?",
		options: ["2%", "5%", "10% of ANBC", "18% of ANBC"],
		correctIndex: 2,
		explanation:
			"RBI stepped up the Small & Marginal Farmers (SMF) sub-target to 10% of ANBC within the 18% Agriculture PSL mandate.",
	},
	{
		id: "caiib-rural-103",
		courseId: "iibf-caiib-rural",
		chapter: 3,
		chapterTitle: "SHG-Bank Linkage & DAY-NRLM",
		topic: "Panchasutra of Self-Help Groups",
		question:
			"Which five core discipline principles ('Panchasutra') govern credit-linkage grading of Women's Self-Help Groups (SHGs) under DAY-NRLM?",
		options: [
			"Regular Meetings, Regular Savings, Regular Internal Lending, Regular Repayment, and Regular Bookkeeping",
			"Collateral mortgage only",
			"Stock market investing",
			"Corporate guarantees",
		],
		correctIndex: 0,
		explanation:
			"Adherence to the 5 Panchasutra norms qualifies SHGs for collateral-free bank cash-credit limits up to ₹20 lakh under DAY-NRLM.",
	},

	// CAIIB ELECTIVE 4: CENTRAL BANKING (iibf-caiib-cb)
	{
		id: "caiib-cb-101",
		courseId: "iibf-caiib-cb",
		chapter: 1,
		chapterTitle: "Monetary Policy Transmission & Impossible Trinity",
		topic: "Mundell-Fleming Impossible Trinity (Trilemma)",
		question:
			"According to the Mundell-Fleming 'Impossible Trinity' in central banking, a country CANNOT simultaneously maintain all three of:",
		options: [
			"Fixed Exchange Rate, Free Capital Mobility, and Independent Monetary Policy",
			"Low Inflation, High Exports, and Positive GDP",
			"CRR, SLR, and Repo Rate",
			"Fiscal Surplus, High Tax, and Low Debt",
		],
		correctIndex: 0,
		explanation:
			"A central bank can pick at most two of the three corners; India operates a managed-float exchange rate with partial capital controls to retain independent domestic monetary policy.",
	},
	{
		id: "caiib-cb-102",
		courseId: "iibf-caiib-cb",
		chapter: 2,
		chapterTitle: "Lender of Last Resort (Bagehot's Dictum)",
		topic: "Bagehot's Classical Rule",
		question:
			"Under Walter Bagehot's classical 'Lender of Last Resort' doctrine during a systemic banking liquidity panic, a central bank should lend:",
		options: [
			"Freely to solvent-but-illiquid banks, against good collateral, at a penalty interest rate",
			"Zero-interest unsecured bailouts to insolvent banks",
			"Only after banks close permanently",
			"Only to equity hedge funds",
		],
		correctIndex: 0,
		explanation:
			"Lending freely against good collateral at a penalty rate halts liquidity runs while discouraging moral hazard.",
	},
	{
		id: "caiib-cb-103",
		courseId: "iibf-caiib-cb",
		chapter: 3,
		chapterTitle: "RBI Economic Capital Framework (Bimal Jalan Committee)",
		topic: "Contingent Risk Buffer (CRB)",
		question:
			"Under RBI's Economic Capital Framework (Bimal Jalan Committee), what is the mandated target range for the Contingent Risk Buffer (CRB) as a percentage of RBI's balance sheet before transferring surplus to the Central Government?",
		options: ["1% to 2%", "5.5% to 6.5% of RBI's balance sheet (raised to 6.5% in FY24)", "20% to 25%", "0%"],
		correctIndex: 1,
		explanation:
			"The ECF sets CRB between 5.5% and 6.5% of RBI's balance sheet to absorb monetary/financial stability shocks prior to GoI surplus transfer.",
	},

	// CAIIB ELECTIVE 5: HRM (iibf-caiib-hrm)
	{
		id: "caiib-hrm-101",
		courseId: "iibf-caiib-hrm",
		chapter: 1,
		chapterTitle: "Performance Appraisal & 360-Degree Feedback",
		topic: "Halo Effect vs Horns Effect",
		question:
			"During annual bank branch appraisals, a manager rates an officer 'Outstanding' across all 10 competencies solely because the officer exceeded one deposit target. Which appraisal bias is this?",
		options: ["Central Tendency Bias", "Halo Effect (letting one standout positive trait bias all other ratings)", "Recency Bias only", "Contrast Effect"],
		correctIndex: 1,
		explanation:
			"Halo Effect over-generalizes one positive trait (Horns Effect over-generalizes one negative trait); BARS and 360-degree appraisals mitigate rating biases.",
	},
	{
		id: "caiib-hrm-102",
		courseId: "iibf-caiib-hrm",
		chapter: 2,
		chapterTitle: "Training Evaluation (Kirkpatrick 4 Levels)",
		topic: "Kirkpatrick Model Hierarchy",
		question:
			"In Donald Kirkpatrick's 4-Level Training Evaluation Model used by bank staff colleges, what is the correct ascending sequence from Level 1 to Level 4?",
		options: [
			"Reaction → Learning → Behavior (Job Transfer) → Results (Business Impact)",
			"Results → Reaction → Cost → Attendance",
			"Hiring → Firing → Training → Audit",
			"Learning → Salary → Promotion → Exit",
		],
		correctIndex: 0,
		explanation:
			"Level 1 Reaction (feedback), Level 2 Learning (exam/test), Level 3 Behavior (on-the-job application), Level 4 Results (NPA reduction / fee growth).",
	},
	{
		id: "caiib-hrm-103",
		courseId: "iibf-caiib-hrm",
		chapter: 3,
		chapterTitle: "Industrial Relations & POSH Act 2013",
		topic: "Internal Complaints Committee (ICC) Mandate",
		question:
			"Under the Sexual Harassment of Women at Workplace (Prevention, Prohibition and Redressal — POSH) Act, 2013, every bank branch/workplace with how many employees MUST constitute an Internal Complaints Committee (ICC) headed by a senior woman employee?",
		options: ["10 or more employees", "100 or more employees", "500 or more employees", "Only head offices"],
		correctIndex: 0,
		explanation:
			"Every workplace with ≥10 employees must establish an ICC chaired by a senior woman officer with at least 50% women members and 1 external NGO/legal member.",
	},
];
