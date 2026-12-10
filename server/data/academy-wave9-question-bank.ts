/**
 * FintekPro Academy — Original MCQ Question Bank (Wave 9: Student Growth & Placement Pack)
 *
 * 100% original, FintekPro-authored exam-prep & interview-prep questions across 12 student courses (6 tracks):
 * 1. IB, Equity Research & Big 4 Placement Bootcamp:
 *    - student-ib-valuation-prep
 *    - student-big4-fdd-audit
 *    - student-equity-pitch-lab
 * 2. Banking & Insurance Govt Exams:
 *    - govt-sbi-ibps-po
 *    - govt-nabard-lic-aao
 * 3. CA / CS / CMA Finance & Tax Companion:
 *    - student-ca-inter-fm-tax
 *    - student-cs-cma-corp-law
 * 4. Excel, SQL, Power BI & Python for Finance Students:
 *    - student-excel-sql-finance
 *    - student-python-market-data
 * 5. FinTech, UPI, Account Aggregator & Payments Product Track:
 *    - student-upi-aa-fintech
 * 6. Student Personal Finance, First Salary & IPO DRHP Lab:
 *    - student-first-salary-tax
 *    - student-ipo-drhp-101
 *
 * Trademark Compliance (BRAND-POLICY v1.0):
 * Original instructional items only; zero reproduction of official IBPS, SBI, NABARD, LIC, ICAI, ICSI, or ICMAI exam items.
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const ACADEMY_WAVE9_QUESTION_BANK: NismPracticeQuestion[] = [
	// =========================================================================
	// 1A. INVESTMENT BANKING & VALUATION INTERVIEW PREP
	// =========================================================================
	{
		id: "stu-ib-101",
		courseId: "student-ib-valuation-prep",
		chapter: 1,
		chapterTitle: "3-Statement Accounting Linkages",
		topic: "Depreciation Impact Across 3 Statements",
		question:
			"In a classic Investment Banking interview, if Depreciation increases by ₹10 crore and the corporate tax rate is 25%, what is the net impact on Ending Cash on the Balance Sheet?",
		options: [
			"Cash decreases by ₹10 crore",
			"Cash decreases by ₹7.5 crore",
			"Cash increases by ₹2.5 crore (the depreciation tax shield)",
			"Cash is completely unchanged",
		],
		correctIndex: 2,
		explanation:
			"EBIT drops by ₹10 Cr, taxes fall by ₹2.5 Cr, so Net Income drops by ₹7.5 Cr. On the Cash Flow Statement, adding back ₹10 Cr non-cash depreciation yields a net +₹2.5 Cr cash increase (tax shield = D × T).",
	},
	{
		id: "stu-ib-102",
		courseId: "student-ib-valuation-prep",
		chapter: 2,
		chapterTitle: "Enterprise Value vs Equity Value Bridge",
		topic: "EV Formula & Non-Controlling Interest",
		question:
			"Why is Non-Controlling Interest (Minority Interest) ADDED when moving from Equity Value to Enterprise Value (EV)?",
		options: [
			"Because minority shareholders own only cash and no operating assets",
			"Because consolidated EBITDA/Revenue includes 100% of the subsidiary's operations, so EV must include 100% of the capital claims (including the minority stake) to keep numerator and denominator consistent",
			"Because Ind AS prohibits consolidating subsidiaries",
			"Because EV excludes all debt",
		],
		correctIndex: 1,
		explanation:
			"Apples-to-apples valuation requires matching the consolidated 100% EBITDA denominator with 100% of the subsidiary's capital structure in EV: EV = Market Cap + Total Debt + Preferred Stock + NCI − Cash & Marketable Securities.",
	},
	{
		id: "stu-ib-103",
		courseId: "student-ib-valuation-prep",
		chapter: 3,
		chapterTitle: "DCF Valuation & WACC",
		topic: "Unlevered Free Cash Flow (FCFF)",
		question:
			"Which formula correctly computes Unlevered Free Cash Flow (FCFF) for a DCF discounted at WACC?",
		options: [
			"Net Income + Dividends − CapEx",
			"EBIT × (1 − Tax Rate) + D&A − CapEx − Increase in Net Working Capital",
			"EBITDA − Interest Expense − Principal Repayment",
			"Revenue − COGS − Cash Balance",
		],
		correctIndex: 1,
		explanation:
			"FCFF represents cash flow available to all capital providers (debt + equity) before interest payments: NOPAT [EBIT(1−t)] + non-cash D&A − CapEx − ΔNWC.",
	},
	{
		id: "stu-ib-104",
		courseId: "student-ib-valuation-prep",
		chapter: 4,
		chapterTitle: "M&A Accretion / Dilution",
		topic: "All-Stock Acquisition Rule of Thumb",
		question:
			"In an all-stock M&A acquisition with zero synergies, when is the transaction immediately EPS-accretive to the acquirer?",
		options: [
			"When the acquirer's P/E multiple is HIGHER than the target's offer P/E multiple",
			"When the acquirer's P/E multiple is LOWER than the target's offer P/E multiple",
			"Whenever the target has more employees",
			"All-stock deals are always dilutive",
		],
		correctIndex: 0,
		explanation:
			"In an all-stock deal with no synergies, buying a lower-P/E target using higher-P/E stock currency means the acquirer's earnings yield (E/P) is lower than the target's earnings yield, making the deal immediately EPS-accretive.",
	},
	{
		id: "stu-ib-105",
		courseId: "student-ib-valuation-prep",
		chapter: 5,
		chapterTitle: "LBO Modeling Intuition",
		topic: "Primary Value Drivers in an LBO",
		question:
			"Which three levers drive the Private Equity sponsor's Equity IRR in a Leveraged Buyout (LBO)?",
		options: [
			"Dividend payout ratio, share splits, and bonus issues",
			"EBITDA growth, Debt paydown (deleveraging via free cash flow), and Exit Multiple expansion",
			"Increasing inventory days, cutting R&D to zero, and issuing preference shares",
			"Repo rate cuts only",
		],
		correctIndex: 1,
		explanation:
			"LBO returns decompose into three pillars: operational EBITDA expansion, cash-flow debt paydown increasing equity ownership share, and exit EV/EBITDA multiple expansion.",
	},
	{
		id: "stu-ib-106",
		courseId: "student-ib-valuation-prep",
		chapter: 6,
		chapterTitle: "Trading Comps & Precedent Transactions",
		topic: "Why Precedent Transactions Yield Higher Multiples",
		question:
			"Why do Precedent Transaction multiples typically produce a higher valuation range than Public Trading Comparables?",
		options: [
			"Because public markets ignore EBITDA",
			"Because M&A acquirers pay a Control Premium and price in expected strategic synergies",
			"Because precedent transactions exclude debt from Enterprise Value",
			"Because trading comps always use historical book value",
		],
		correctIndex: 1,
		explanation:
			"Acquiring control of a company requires paying a control premium over the unaffected share price, plus strategic buyers often share part of their synergy value with target shareholders.",
	},

	// =========================================================================
	// 1B. BIG 4 AUDIT, TAX & DEAL ADVISORY (FDD)
	// =========================================================================
	{
		id: "stu-big4-101",
		courseId: "student-big4-fdd-audit",
		chapter: 1,
		chapterTitle: "Financial Due Diligence (FDD) & Quality of Earnings",
		topic: "Normalized EBITDA Adjustments",
		question:
			"During a Big 4 Buy-Side Financial Due Diligence (FDD), which item should be DEDUCTED from reported EBITDA to arrive at Normalized (Adjusted) EBITDA?",
		options: [
			"One-time litigation settlement expense paid by the seller",
			"A non-recurring ₹15 crore gain from selling surplus factory land included in Other Operating Income",
			"Uninsured fire damage loss at a warehouse",
			"Recurring annual SaaS subscription revenue",
		],
		correctIndex: 1,
		explanation:
			"Quality of Earnings (QoE) strips out non-recurring gains (deducted) and non-recurring expenses (added back) so the buyer values only sustainable, recurring operating cash earnings.",
	},
	{
		id: "stu-big4-102",
		courseId: "student-big4-fdd-audit",
		chapter: 2,
		chapterTitle: "Working Capital Peg & Debt-Like Items",
		topic: "Debt-Like Items in FDD",
		question:
			"In a cash-free, debt-free M&A transaction, why does a Big 4 Deal Advisory team classify overdue statutory dues (unpaid GST/PF) and unfunded gratuity liability as 'Debt-Like Items'?",
		options: [
			"Because they increase the seller's purchase price",
			"Because they represent unavoidable future cash outflows inherited by the buyer and should reduce the equity purchase price just like financial debt",
			"Because Ind AS 116 treats gratuity as revenue",
			"Because they are always waived after acquisition",
		],
		correctIndex: 1,
		explanation:
			"Debt-like items (unfunded gratuity, overdue tax/statutory liabilities, deferred CapEx, customer advances without matching cash) are deducted in the EV-to-Equity bridge so the buyer doesn't overpay.",
	},
	{
		id: "stu-big4-103",
		courseId: "student-big4-fdd-audit",
		chapter: 3,
		chapterTitle: "Statutory Audit Assertions & Materiality",
		topic: "Existence vs Completeness Assertions",
		question:
			"When auditing Trade Receivables for risk of OVERSTATEMENT, which assertion is the primary audit focus, and what is the strongest substantive procedure?",
		options: [
			"Completeness; tracing shipping documents to sales ledger",
			"Existence & Valuation; external direct confirmations from debtors and subsequent cash-receipt testing",
			"Presentation; checking font size of footnotes",
			"Cut-off only on fixed assets",
		],
		correctIndex: 1,
		explanation:
			"Asset overstatement is tested via the Existence assertion (direct third-party balance confirmations) and Valuation (aging analysis and ECL provisioning under Ind AS 109).",
	},
	{
		id: "stu-big4-104",
		courseId: "student-big4-fdd-audit",
		chapter: 4,
		chapterTitle: "Ind AS Key Standards for Interviews",
		topic: "Ind AS 116 Lease Accounting Impact",
		question:
			"Under Ind AS 116 (Leases), how does capitalizing an operating lease affect a lessee's EBITDA and Debt-to-Equity ratio compared to older straight-line rent expense?",
		options: [
			"EBITDA decreases and Debt decreases",
			"EBITDA INCREASES (rent is replaced by D&A and Interest below EBITDA) and reported Lease Debt INCREASES",
			"Both EBITDA and Debt remain completely unchanged",
			"Revenue increases by the lease liability amount",
		],
		correctIndex: 1,
		explanation:
			"Ind AS 116 recognizes a Right-of-Use (ROU) asset and Lease Liability on the balance sheet; lease cost shifts from operating rent (above EBITDA) to depreciation and finance cost (below EBITDA).",
	},
	{
		id: "stu-big4-105",
		courseId: "student-big4-fdd-audit",
		chapter: 5,
		chapterTitle: "Transfer Pricing & International Tax",
		topic: "Arm's Length Principle (ALP)",
		question:
			"Under Section 92 of the Indian Income-tax Act, international transactions between Associated Enterprises (AEs) must be priced at the 'Arm's Length Price'. Which method is most commonly used by Indian IT/GCC captives billing their foreign parent on a cost-plus markup?",
		options: [
			"Comparable Uncontrolled Price (CUP) only",
			"Transactional Net Margin Method (TNMM) using Operating Profit / Operating Cost (OP/OC) as the Profit Level Indicator",
			"Dividend Discount Method",
			"FIFO Inventory Method",
		],
		correctIndex: 1,
		explanation:
			"Indian GCCs and captive IT/ITeS service providers predominantly use TNMM with OP/OC (Cost-Plus markup) benchmarked against comparable independent Indian companies.",
	},
	{
		id: "stu-big4-106",
		courseId: "student-big4-fdd-audit",
		chapter: 6,
		chapterTitle: "GST Reconciliation & Input Tax Credit",
		topic: "GSTR-2B Matching Rule",
		question:
			"Under Indian GST compliance audited by Big 4 tax teams, what is the primary condition under Section 16(2)(aa) for a business to validly claim Input Tax Credit (ITC)?",
		options: [
			"The invoice must only exist in the buyer's internal Excel sheet",
			"The supplier's invoice must be furnished in GSTR-1 and auto-populated in the recipient's GSTR-2B statement",
			"The buyer must have paid income tax in advance",
			"ITC can be claimed on all personal employee club memberships",
		],
		correctIndex: 1,
		explanation:
			"Section 16(2)(aa) mandates strict invoice matching against GSTR-2B (along with receipt of goods/services, valid tax invoice, and supplier tax payment) before claiming ITC.",
	},

	// =========================================================================
	// 1C. EQUITY RESEARCH, ANNUAL REPORT FORENSICS & STOCK PITCH LAB
	// =========================================================================
	{
		id: "stu-eq-101",
		courseId: "student-equity-pitch-lab",
		chapter: 1,
		chapterTitle: "Cash Flow Conversion & Earnings Quality",
		topic: "CFO / EBITDA Red Flag",
		question:
			"An Indian mid-cap manufacturing company reports 28% EBITDA growth for 4 consecutive years, but its cumulative Cash Flow from Operations (CFO) / EBITDA ratio is only 22% while Trade Receivables grew 3x faster than Revenue. What is the primary forensic red flag?",
		options: [
			"The company has too much surplus cash",
			"Potential aggressive revenue recognition / channel stuffing or uncollectible fictitious receivables",
			"Strong pricing power and negative working capital",
			"Excessive dividend payout",
		],
		correctIndex: 1,
		explanation:
			"Healthy businesses typically convert 65%–90%+ of pre-tax EBITDA into operating cash flow. Persistent divergence between reported profit and CFO paired with ballooning receivable days signals aggressive booking or poor collection quality.",
	},
	{
		id: "stu-eq-102",
		courseId: "student-equity-pitch-lab",
		chapter: 2,
		chapterTitle: "DuPont ROE Decomposition",
		topic: "Quality of High ROE",
		question:
			"Two peer companies both report a 24% Return on Equity (ROE). Company A achieves it via high Net Profit Margin and Asset Turnover with 1.1x Equity Multiplier; Company B achieves it via thin 2% margins and a 6.0x Equity Multiplier. Which company has higher-quality ROE?",
		options: [
			"Company B because leverage is always free",
			"Company A because its ROE is driven by operating efficiency and moat rather than high financial leverage risk",
			"Both have identical financial risk",
			"Neither, because ROE ignores net income",
		],
		correctIndex: 1,
		explanation:
			"DuPont breaks ROE = Net Margin × Asset Turnover × Financial Leverage. High ROE driven by operational moat (ROCE) is durable, whereas leverage-juiced ROE collapses during downturns.",
	},
	{
		id: "stu-eq-103",
		courseId: "student-equity-pitch-lab",
		chapter: 3,
		chapterTitle: "Annual Report Governance & RPT Forensics",
		topic: "Related Party Transactions & Promoter Pledging",
		question:
			"When screening an Indian Annual Report (Notes to Accounts & Shareholding Pattern), which combination represents the HIGHEST corporate governance red flag?",
		options: [
			"Zero promoter pledge, Big 4 auditor, and high dividend payout",
			"Rising promoter share pledging (>50%), frequent auditor resignations mid-term, and large unsecured loans to promoter-owned private entities",
			"High R&D spending funded from internal accruals",
			"Consistent ESOP grants approved by shareholders",
		],
		correctIndex: 1,
		explanation:
			"High promoter pledges risk forced margin-call selling, mid-term auditor resignations often signal accounting disagreements, and loans to promoter entities indicate cash siphoning.",
	},
	{
		id: "stu-eq-104",
		courseId: "student-equity-pitch-lab",
		chapter: 4,
		chapterTitle: "ROIC vs WACC Value Creation",
		topic: "Growth That Destroys Value",
		question:
			"When does top-line revenue growth actually DESTROY intrinsic shareholder value?",
		options: [
			"When the company's Return on Invested Capital (ROIC) is strictly LOWER than its Cost of Capital (WACC)",
			"When ROIC exceeds WACC by 10%",
			"Whenever the company pays corporate tax",
			"Revenue growth always creates value regardless of capital cost",
		],
		correctIndex: 0,
		explanation:
			"Value is created only when incremental ROIC > WACC. Reinvesting capital into projects earning below WACC generates negative NPV and destroys intrinsic value even if revenue grows.",
	},
	{
		id: "stu-eq-105",
		courseId: "student-equity-pitch-lab",
		chapter: 5,
		chapterTitle: "Structuring a Winning 5-Minute Stock Pitch",
		topic: "Variant Perception",
		question:
			"In an institutional Equity Research or Buy-Side interview stock pitch, what does 'Variant Perception' mean?",
		options: [
			"Repeating the broker consensus target price verbatim",
			"A clearly articulated, evidence-backed view on why the market's current embedded expectations are wrong and what specific catalyst will close the valuation gap",
			"Picking the stock with the lowest absolute share price in rupees",
			"Ignoring downside risks during the presentation",
		],
		correctIndex: 1,
		explanation:
			"A standout pitch states: (1) Thesis & Variant Perception vs consensus, (2) 2–3 measurable catalysts, (3) Valuation & target price, and (4) Key risks & pre-mortem thesis breakers.",
	},
	{
		id: "stu-eq-106",
		courseId: "student-equity-pitch-lab",
		chapter: 6,
		chapterTitle: "Sector Multiples Selection",
		topic: "Why Banks Use P/B Instead of EV/EBITDA",
		question:
			"Why do equity research analysts value Indian banks and NBFCs using Price-to-Book (P/B) and RoA/RoE rather than EV/EBITDA?",
		options: [
			"Because banks do not pay taxes",
			"Because for banks, debt (deposits & borrowings) is the raw material of their business and interest is an operating item, making Enterprise Value and EBITDA meaningless",
			"Because SEBI bans EV/EBITDA for financial stocks",
			"Because banks have no tangible book value",
		],
		correctIndex: 1,
		explanation:
			"In financial institutions, money is inventory; Net Interest Income (NII), Credit Cost, RoA, RoE, and P/ABV (Price to Adjusted Book Value net of NNPA) are the right valuation metrics.",
	},

	// =========================================================================
	// 2A. SBI & IBPS PO BANKING & FINANCIAL AWARENESS
	// =========================================================================
	{
		id: "govt-po-101",
		courseId: "govt-sbi-ibps-po",
		chapter: 1,
		chapterTitle: "RBI Monetary Policy & Liquidity Tools",
		topic: "Repo Rate vs Standing Deposit Facility (SDF)",
		question:
			"In the RBI's Liquidity Adjustment Facility (LAF) corridor, which tool serves as the FLOOR of the corridor without requiring RBI to provide government securities as collateral to banks?",
		options: [
			"Marginal Standing Facility (MSF)",
			"Standing Deposit Facility (SDF)",
			"Cash Reserve Ratio (CRR)",
			"Bank Rate",
		],
		correctIndex: 1,
		explanation:
			"Introduced in April 2022, the Standing Deposit Facility (SDF) absorbs excess liquidity from banks without collateral and acts as the floor of the LAF corridor (typically 25 bps below Repo Rate), while MSF is the ceiling.",
	},
	{
		id: "govt-po-102",
		courseId: "govt-sbi-ibps-po",
		chapter: 2,
		chapterTitle: "Statutory Reserve Ratios (CRR & SLR)",
		topic: "CRR vs SLR Maintenance",
		question:
			"Which statement accurately contrasts Cash Reserve Ratio (CRR) and Statutory Liquidity Ratio (SLR) for Indian Scheduled Commercial Banks?",
		options: [
			"CRR is kept in cash with RBI (earning zero interest), whereas SLR is maintained by the bank itself in liquid assets like cash, gold, and approved G-Secs",
			"SLR is deposited in cash with SEBI",
			"Banks earn 8% interest on CRR balances with RBI",
			"CRR applies only to mutual funds",
		],
		correctIndex: 0,
		explanation:
			"Under Section 42 of the RBI Act 1934, CRR is held as zero-interest cash balances with RBI; under Section 24 of the Banking Regulation Act 1949, SLR is held by banks in liquid cash, gold, or unencumbered G-Secs.",
	},
	{
		id: "govt-po-103",
		courseId: "govt-sbi-ibps-po",
		chapter: 3,
		chapterTitle: "Priority Sector Lending (PSL) & Financial Inclusion",
		topic: "PSL Target for Domestic Commercial Banks",
		question:
			"Under RBI Priority Sector Lending (PSL) norms, what is the overall PSL target for domestic scheduled commercial banks (excluding RRBs and SFBs) as a percentage of Adjusted Net Bank Credit (ANBC) or CEOBE?",
		options: ["20%", "40%", "60%", "75%"],
		correctIndex: 1,
		explanation:
			"Domestic commercial banks must lend at least 40% of ANBC/CEOBE to priority sectors (including 18% to Agriculture and 12% to Weaker Sections), whereas RRBs and SFBs have higher 75% targets.",
	},
	{
		id: "govt-po-104",
		courseId: "govt-sbi-ibps-po",
		chapter: 4,
		chapterTitle: "Asset Classification & NPA Norms",
		topic: "90-Day Overdue Rule & Sub-Standard Asset",
		question:
			"Under RBI IRACP norms, a term loan becomes a Non-Performing Asset (NPA) when interest and/or principal remains overdue for more than ______, and remains a 'Sub-Standard Asset' for up to ______:",
		options: [
			"30 days; 6 months",
			"90 days; 12 months",
			"180 days; 36 months",
			"365 days; 24 months",
		],
		correctIndex: 1,
		explanation:
			"A standard term loan turns NPA after >90 days overdue. It is classified as Sub-Standard for a period ≤ 12 months, after which it migrates to the Doubtful category.",
	},
	{
		id: "govt-po-105",
		courseId: "govt-sbi-ibps-po",
		chapter: 5,
		chapterTitle: "Payment Systems, DICGC & Banking Ombudsman",
		topic: "DICGC Deposit Insurance Limit",
		question:
			"What is the maximum deposit insurance coverage provided by DICGC (Deposit Insurance and Credit Guarantee Corporation) per depositor, per insured bank (in the same right and capacity)?",
		options: ["₹1,00,000", "₹2,50,000", "₹5,00,000", "₹10,00,000"],
		correctIndex: 2,
		explanation:
			"DICGC insures principal plus interest up to ₹5,00,000 per depositor per bank across savings, fixed, current, and recurring deposits.",
	},
	{
		id: "govt-po-106",
		courseId: "govt-sbi-ibps-po",
		chapter: 6,
		chapterTitle: "Negotiable Instruments & Basel III",
		topic: "Cheque Validity & Section 138 NI Act",
		question:
			"In India, what is the standard validity period of a bank cheque from the date written on it, and which section of the Negotiable Instruments Act, 1881 governs criminal liability for cheque dishonour due to insufficient funds?",
		options: [
			"6 months; Section 10",
			"3 months; Section 138",
			"12 months; Section 45",
			"1 month; Section 80",
		],
		correctIndex: 1,
		explanation:
			"Since RBI's 2012 directive, cheques/DDs are valid for 3 months from the date of issue; Section 138 of the NI Act 1881 penalizes dishonour of cheques for insufficiency of funds.",
	},

	// =========================================================================
	// 2B. NABARD GRADE A (ESI/ARD) & LIC AAO INSURANCE AWARENESS
	// =========================================================================
	{
		id: "govt-nab-101",
		courseId: "govt-nabard-lic-aao",
		chapter: 1,
		chapterTitle: "NABARD Genesis, RIDF & Refinance",
		topic: "NABARD Foundation & Committee",
		question:
			"NABARD was established on 12 July 1982 based on the recommendations of which landmark committee, and which fund does it manage using commercial banks' PSL shortfalls to finance rural infrastructure?",
		options: [
			"Narasimham Committee; PM-CARES",
			"B. Sivaraman Committee (CRAFICARD); Rural Infrastructure Development Fund (RIDF)",
			"Urjit Patel Committee; Sovereign Gold Fund",
			"Kelkar Committee; Investor Protection Fund",
		],
		correctIndex: 1,
		explanation:
			"NABARD was set up under the NABARD Act 1981 on the B. Sivaraman Committee's recommendation, and administers RIDF (established 1995–96) funded by domestic banks' Priority Sector Lending shortfalls.",
	},
	{
		id: "govt-nab-102",
		courseId: "govt-nabard-lic-aao",
		chapter: 2,
		chapterTitle: "Agriculture & Rural Development (ARD)",
		topic: "Kisan Credit Card (KCC) & Interest Subvention",
		question:
			"Under the Modified Interest Subvention Scheme (MISS) for short-term crop loans via Kisan Credit Card (KCC) up to ₹3 lakh, what is the effective interest rate paid by farmers who repay promptly on time?",
		options: ["9% p.a.", "7% p.a.", "4% p.a.", "0% p.a."],
		correctIndex: 2,
		explanation:
			"Short-term crop loans up to ₹3 lakh are provided at a concessional 7% p.a. with an additional 3% Prompt Repayment Incentive (PRI), lowering the effective rate to 4% p.a.",
	},
	{
		id: "govt-nab-103",
		courseId: "govt-nabard-lic-aao",
		chapter: 3,
		chapterTitle: "Economic & Social Issues (ESI)",
		topic: "Gini Coefficient & Lorenz Curve",
		question:
			"In Economic & Social Issues (NABARD Grade A), what does a Gini Coefficient value moving closer to 1.0 indicate?",
		options: [
			"Perfect income equality across all citizens",
			"Higher income or wealth inequality",
			"Zero inflation in the economy",
			"100% agricultural GDP share",
		],
		correctIndex: 1,
		explanation:
			"The Gini Coefficient ranges from 0 (perfect equality, where the Lorenz curve matches the 45° line) to 1 (maximum inequality).",
	},
	{
		id: "govt-nab-104",
		courseId: "govt-nabard-lic-aao",
		chapter: 4,
		chapterTitle: "LIC AAO — Core Principles of Insurance",
		topic: "Uberrimae Fidei & Insurable Interest",
		question:
			"In Life Insurance (LIC AAO exam), at what point in time MUST 'Insurable Interest' exist for a life insurance contract to be legally valid?",
		options: [
			"Only at the time of death claim",
			"At the time of taking out (inception of) the policy",
			"Only when the policy matures",
			"Insurable interest is not required in life insurance",
		],
		correctIndex: 1,
		explanation:
			"Unlike Marine insurance (required at loss) or Fire insurance (required at both inception and loss), Life Insurance requires Insurable Interest at the time of policy inception.",
	},
	{
		id: "govt-nab-105",
		courseId: "govt-nabard-lic-aao",
		chapter: 5,
		chapterTitle: "Insurance Act 1938 & IRDAI Solvency",
		topic: "Section 45 Indisputability & Solvency Margin",
		question:
			"Under Section 45 of the Insurance Act 1938 (as amended), after how many years from issuance/revival can a life insurer NOT call a policy in question on any ground (even fraud), and what is IRDAI's minimum required Solvency Ratio?",
		options: [
			"1 year; 1.00",
			"3 years; 1.50 (150%)",
			"5 years; 2.50",
			"10 years; 0.75",
		],
		correctIndex: 1,
		explanation:
			"Section 45 grants a strict 3-year indisputability window for life policies, and IRDAI mandates a minimum Solvency Ratio (ASM/RSM) of 1.50.",
	},
	{
		id: "govt-nab-106",
		courseId: "govt-nabard-lic-aao",
		chapter: 6,
		chapterTitle: "Reinsurance, Free-Look & Crop Insurance",
		topic: "PMFBY Farmer Premium Caps",
		question:
			"Under the Pradhan Mantri Fasal Bima Yojana (PMFBY), what are the maximum uniform premium rates payable by farmers for Kharif food/oilseed crops, Rabi crops, and Annual Commercial/Horticultural crops respectively?",
		options: [
			"5%, 5%, and 10%",
			"2%, 1.5%, and 5%",
			"1%, 1%, and 2%",
			"10%, 8%, and 15%",
		],
		correctIndex: 1,
		explanation:
			"PMFBY caps farmer premiums at 2% for Kharif, 1.5% for Rabi, and 5% for annual commercial/horticultural crops, with the balance actuarial premium subsidized by Central and State governments.",
	},

	// =========================================================================
	// 3A. CA INTER FINANCIAL MANAGEMENT, COSTING & BUDGET 2026 TAX BRIDGE
	// =========================================================================
	{
		id: "stu-ca-101",
		courseId: "student-ca-inter-fm-tax",
		chapter: 1,
		chapterTitle: "Operating, Financial & Combined Leverage",
		topic: "Degree of Combined Leverage (DCL)",
		question:
			"A company has a Degree of Operating Leverage (DOL) of 2.5 and a Degree of Financial Leverage (DFL) of 1.6. If sales volume increases by 10%, what is the expected percentage increase in Earnings Per Share (EPS)?",
		options: ["16%", "25%", "40%", "41%"],
		correctIndex: 2,
		explanation:
			"DCL = DOL × DFL = 2.5 × 1.6 = 4.0. Therefore, a 10% increase in sales produces a 4.0 × 10% = 40% increase in EPS.",
	},
	{
		id: "stu-ca-102",
		courseId: "student-ca-inter-fm-tax",
		chapter: 2,
		chapterTitle: "Cost of Capital & Capital Budgeting",
		topic: "NPV vs IRR Conflict in Mutually Exclusive Projects",
		question:
			"When evaluating two mutually exclusive projects of different sizes or cash-flow timings, NPV ranks Project A higher while IRR ranks Project B higher. Which criterion should a CA Inter FM candidate recommend and why?",
		options: [
			"IRR, because it ignores the cost of capital",
			"NPV, because NPV directly measures absolute rupee wealth added and assumes realistic reinvestment at WACC rather than at the project's own IRR",
			"Payback Period, because it ignores cash flows after payback",
			"Accounting Rate of Return (ARR)",
		],
		correctIndex: 1,
		explanation:
			"NPV is theoretically superior for mutually exclusive decisions because it measures absolute shareholder wealth creation and assumes interim cash flows are reinvested at the firm's cost of capital (WACC).",
	},
	{
		id: "stu-ca-103",
		courseId: "student-ca-inter-fm-tax",
		chapter: 3,
		chapterTitle: "Working Capital & Cash Conversion Cycle",
		topic: "Operating Cycle Calculation",
		question:
			"If a manufacturer has Raw Material + WIP + Finished Goods Inventory Days = 65 days, Receivable Days = 40 days, and Payable Days = 30 days, what is its Net Cash Conversion Cycle (CCC)?",
		options: ["135 days", "75 days", "55 days", "95 days"],
		correctIndex: 1,
		explanation:
			"Cash Conversion Cycle = DIO (65) + DSO (40) − DPO (30) = 75 days of working capital that must be funded.",
	},
	{
		id: "stu-ca-104",
		courseId: "student-ca-inter-fm-tax",
		chapter: 4,
		chapterTitle: "Direct Tax — Budget 2026 Capital Gains & Rebate",
		topic: "LTCG §112A & STCG §111A Rates",
		question:
			"Under India's post-Finance Act 2024 / Budget 2026 equity taxation rules, what are the tax rates on STT-paid listed equity Short-Term Capital Gains (§111A) and Long-Term Capital Gains (§112A above ₹1.25 lakh exemption)?",
		options: [
			"15% STCG and 10% LTCG",
			"20% STCG and 12.5% LTCG (without indexation)",
			"30% STCG and 20% LTCG with indexation",
			"10% STCG and 0% LTCG",
		],
		correctIndex: 1,
		explanation:
			"STT-paid listed equity STCG (§111A) is taxed at 20%, and LTCG (§112A) is taxed at 12.5% on gains exceeding ₹1.25 lakh per financial year.",
	},
	{
		id: "stu-ca-105",
		courseId: "student-ca-inter-fm-tax",
		chapter: 5,
		chapterTitle: "Marginal Costing & Break-Even Analysis",
		topic: "Break-Even Sales & Margin of Safety",
		question:
			"A firm has Fixed Costs of ₹12,00,000, Selling Price of ₹200/unit, and Variable Cost of ₹120/unit. What is its Break-Even Point in rupees?",
		options: ["₹15,00,000", "₹20,00,000", "₹30,00,000", "₹40,00,000"],
		correctIndex: 2,
		explanation:
			"Contribution per unit = ₹200 − ₹120 = ₹80, so P/V Ratio = 80/200 = 40%. Break-Even Sales = Fixed Cost / P/V Ratio = ₹12,00,000 / 0.40 = ₹30,00,000 (15,000 units).",
	},
	{
		id: "stu-ca-106",
		courseId: "student-ca-inter-fm-tax",
		chapter: 6,
		chapterTitle: "GST Supply, Composition & Reverse Charge",
		topic: "Reverse Charge Mechanism (RCM)",
		question:
			"Under GST Reverse Charge Mechanism (Section 9(3) of CGST Act), who is legally liable to pay GST to the government?",
		options: [
			"The unregistered supplier",
			"The recipient of the notified goods or services (e.g., corporate recipient of GTA or legal services from an advocate)",
			"The e-commerce logistics courier only",
			"No GST is payable under RCM",
		],
		correctIndex: 1,
		explanation:
			"Under RCM, the statutory liability to deposit GST shifts from the supplier to the registered recipient, who must pay it in cash (cannot use ITC ledger to discharge RCM liability).",
	},

	// =========================================================================
	// 3B. CS EXECUTIVE & CMA SECURITIES LAW, COMPANIES ACT & COSTING
	// =========================================================================
	{
		id: "stu-cs-101",
		courseId: "student-cs-cma-corp-law",
		chapter: 1,
		chapterTitle: "Companies Act 2013 — Board & CSR",
		topic: "Section 135 CSR Applicability Thresholds",
		question:
			"Under Section 135 of the Companies Act, 2013, Corporate Social Responsibility (CSR) spending of at least 2% of average net profits of the preceding 3 financial years is mandatory if a company crosses ANY of which thresholds in the preceding FY?",
		options: [
			"Net Worth ≥ ₹50 Cr OR Turnover ≥ ₹100 Cr OR Net Profit ≥ ₹1 Cr",
			"Net Worth ≥ ₹500 Cr OR Turnover ≥ ₹1,000 Cr OR Net Profit ≥ ₹5 Cr",
			"Paid-up Capital ≥ ₹10 Cr only",
			"Only PSU companies are covered under Section 135",
		],
		correctIndex: 1,
		explanation:
			"Section 135 triggers CSR compliance when Net Worth ≥ ₹500 Cr, OR Turnover ≥ ₹1,000 Cr, OR Net Profit ≥ ₹5 Cr in the immediately preceding financial year.",
	},
	{
		id: "stu-cs-102",
		courseId: "student-cs-cma-corp-law",
		chapter: 2,
		chapterTitle: "SEBI LODR Corporate Governance",
		topic: "Independent Director Composition",
		question:
			"Under Regulation 17 of SEBI (LODR) Regulations, if the Chairperson of a listed company's Board is an Executive Director or a Promoter, what minimum proportion of the Board must consist of Independent Directors?",
		options: ["One-third (33.3%)", "At least Half (50%)", "10%", "75%"],
		correctIndex: 1,
		explanation:
			"Where the Chairperson is an executive director or related to a promoter, at least 50% of the Board must be Independent Directors (versus one-third if the Chairperson is a regular non-executive non-promoter director).",
	},
	{
		id: "stu-cs-103",
		courseId: "student-cs-cma-corp-law",
		chapter: 3,
		chapterTitle: "SEBI SAST (Takeover Code) & PIT Regulations",
		topic: "Mandatory Open Offer Trigger",
		question:
			"Under SEBI (SAST) Regulations 2011, acquiring shares/voting rights that entitle the acquirer (with PACs) to exercise ______ or more voting rights in a listed target company triggers a mandatory Open Offer for at least ______ of the target's voting share capital:",
		options: [
			"10%; 10%",
			"25%; 26%",
			"51%; 49%",
			"15%; 20%",
		],
		correctIndex: 1,
		explanation:
			"Crossing the 25% voting rights threshold (or creeping acquisition >5% in a FY between 25% and 75%) triggers a mandatory public Open Offer for at least 26% of total shares.",
	},
	{
		id: "stu-cs-104",
		courseId: "student-cs-cma-corp-law",
		chapter: 4,
		chapterTitle: "SEBI PIT — Unpublished Price Sensitive Information",
		topic: "Trading Window Closure",
		question:
			"Under SEBI (Prohibition of Insider Trading) Regulations, when does the mandatory Trading Window closure begin for Designated Persons ahead of quarterly financial results?",
		options: [
			"24 hours before the Board meeting",
			"From the end of every quarter until 48 hours after the declaration of financial results",
			"Only after the Annual General Meeting",
			"Trading windows are voluntary",
		],
		correctIndex: 1,
		explanation:
			"Schedule B of SEBI PIT Regulations requires closing the trading window from the end of each quarter until 48 hours after the financial results become generally available.",
	},
	{
		id: "stu-cs-105",
		courseId: "student-cs-cma-corp-law",
		chapter: 5,
		chapterTitle: "CMA Strategic Cost Management",
		topic: "Activity-Based Costing (ABC) vs Traditional Costing",
		question:
			"In CMA Strategic Costing, why does Activity-Based Costing (ABC) produce more accurate product costs than traditional volume-based overhead absorption?",
		options: [
			"Because ABC allocates all overheads using direct labour hours only",
			"Because ABC traces indirect overheads to specific cost pools and allocates them using true cause-and-effect Cost Drivers (such as machine setups, inspections, and purchase orders)",
			"Because ABC ignores fixed overheads completely",
			"Because ABC is mandated for GST invoices",
		],
		correctIndex: 1,
		explanation:
			"Traditional volume-based allocation over-costs high-volume simple products and under-costs low-volume complex products; ABC corrects this via activity cost drivers.",
	},
	{
		id: "stu-cs-106",
		courseId: "student-cs-cma-corp-law",
		chapter: 6,
		chapterTitle: "Standard Costing & Variance Analysis",
		topic: "Material Price vs Usage Variance",
		question:
			"A factory's standard cost is 4 kg of steel at ₹100/kg per unit. To produce 100 units, it actually used 420 kg purchased at ₹95/kg. What are the Material Price Variance (MPV) and Material Usage Variance (MUV)?",
		options: [
			"MPV = ₹2,100 Favourable; MUV = ₹2,000 Adverse",
			"MPV = ₹2,000 Adverse; MUV = ₹2,100 Favourable",
			"MPV = ₹100 Favourable; MUV = ₹0",
			"MPV = ₹2,100 Adverse; MUV = ₹2,000 Favourable",
		],
		correctIndex: 0,
		explanation:
			"MPV = (SP − AP) × AQ = (100 − 95) × 420 = ₹2,100 (F). MUV = (SQ − AQ) × SP = (400 − 420) × 100 = −₹2,000 (A). Net Material Cost Variance = ₹100 (F).",
	},

	// =========================================================================
	// 4A. EXCEL, SQL & POWER BI FOR FINANCE STUDENTS
	// =========================================================================
	{
		id: "stu-xls-101",
		courseId: "student-excel-sql-finance",
		chapter: 1,
		chapterTitle: "Modern Excel Lookup & Dynamic Modeling",
		topic: "XLOOKUP / INDEX-MATCH vs VLOOKUP",
		question:
			"Why do financial modeling analysts strongly prefer `INDEX/MATCH` or `XLOOKUP` over legacy `VLOOKUP` in dynamic 3-statement models?",
		options: [
			"VLOOKUP cannot work with numbers",
			"XLOOKUP and INDEX/MATCH can look left, default to exact match (XLOOKUP), and do not break when columns are inserted or reordered",
			"VLOOKUP only works on Mondays",
			"XLOOKUP automatically files GST returns",
		],
		correctIndex: 1,
		explanation:
			"VLOOKUP hardcodes a column index number that breaks when columns are inserted and can only search left-to-right; XLOOKUP / INDEX-MATCH stay resilient in live models.",
	},
	{
		id: "stu-xls-102",
		courseId: "student-excel-sql-finance",
		chapter: 2,
		chapterTitle: "Financial Functions & Cash Flow Dates",
		topic: "XIRR vs IRR and XNPV vs NPV",
		question:
			"When evaluating a Private Equity fund or SIP with irregular cash-flow dates in Excel, why must you use `XIRR` instead of `IRR`?",
		options: [
			"IRR assumes equally spaced periods (e.g., exactly annual/monthly), whereas XIRR discounts each cash flow using its exact calendar date",
			"XIRR ignores negative cash flows",
			"IRR only works for bonds",
			"XIRR returns a percentage divided by 12",
		],
		correctIndex: 0,
		explanation:
			"Standard IRR/NPV assume uniform period intervals; real-world investments and SIPs occur on irregular calendar dates, requiring XIRR/XNPV with an explicit date vector.",
	},
	{
		id: "stu-xls-103",
		courseId: "student-excel-sql-finance",
		chapter: 3,
		chapterTitle: "Financial Modeling Hygiene & Color Coding",
		topic: "Wall Street Font Color Convention",
		question:
			"In standard institutional financial modeling (Wall Street / IB convention), what do Blue, Black, and Green font colors represent?",
		options: [
			"Blue = Hardcoded inputs; Black = Same-sheet formulas; Green = Cross-sheet links",
			"Blue = Errors; Black = Inputs; Green = Profits only",
			"Green = Hardcoded inputs; Blue = Same-sheet formulas; Black = Links",
			"Colors are purely decorative with no convention",
		],
		correctIndex: 0,
		explanation:
			"Universal modeling discipline uses Blue for hardcoded assumptions/historical inputs, Black for same-sheet calculations, and Green for links pulled from other tabs.",
	},
	{
		id: "stu-xls-104",
		courseId: "student-excel-sql-finance",
		chapter: 4,
		chapterTitle: "SQL for Financial Analysts",
		topic: "WHERE vs HAVING in Ledger Queries",
		question:
			"When querying a `transactions` ledger table in SQL to find customers whose TOTAL monthly spend exceeds ₹1,00,000 (excluding cancelled orders), how should `WHERE` and `HAVING` be used?",
		options: [
			"Filter `status != 'CANCELLED'` in `WHERE` before grouping, and filter `SUM(amount) > 100000` in `HAVING` after `GROUP BY customer_id`",
			"Put `SUM(amount) > 100000` inside `WHERE`",
			"Use `HAVING` without `GROUP BY` for row-level status filtering",
			"SQL cannot filter aggregated sums",
		],
		correctIndex: 0,
		explanation:
			"`WHERE` filters raw rows before aggregation, while `HAVING` filters grouped aggregate results (like `SUM(amount) > 100000`) after `GROUP BY`.",
	},
	{
		id: "stu-xls-105",
		courseId: "student-excel-sql-finance",
		chapter: 5,
		chapterTitle: "SQL Window Functions for Finance",
		topic: "Running Total & LAG() Growth",
		question:
			"Which SQL Window Function cleanly computes Quarter-over-Quarter (QoQ) revenue growth without collapsing rows into a single summary?",
		options: [
			"COUNT(*) GROUP BY quarter",
			"`LAG(revenue) OVER (PARTITION BY company_id ORDER BY quarter)`",
			"DELETE FROM revenue",
			"INNER JOIN on primary key only",
		],
		correctIndex: 1,
		explanation:
			"`LAG()` accesses the prior period's value within each company partition ordered by quarter, enabling clean `(revenue - prev_revenue) / prev_revenue` calculations in one pass.",
	},
	{
		id: "stu-xls-106",
		courseId: "student-excel-sql-finance",
		chapter: 6,
		chapterTitle: "Power BI Star Schema & DAX",
		topic: "Star Schema & CALCULATE() in Power BI",
		question:
			"In a CFO Power BI dashboard, why is a Star Schema (central Fact Ledger table linked to Date/Account/Region Dimension tables) preferred over one giant flat Excel table?",
		options: [
			"Star Schemas disable all filters",
			"Star Schemas reduce model memory bloat, prevent ambiguous many-to-many filter propagation, and make DAX time-intelligence (`TOTALYTD`, `SAMEPERIODLASTYEAR`) fast and reliable",
			"Power BI refuses to load flat tables",
			"Star Schemas only work with pie charts",
		],
		correctIndex: 1,
		explanation:
			"A clean Star Schema with a dedicated Date dimension table ensures unambiguous one-to-many filtering and optimal VertiPaq compression in Power BI.",
	},

	// =========================================================================
	// 4B. PYTHON FOR FINANCE, PORTFOLIO ANALYTICS & BACKTESTING
	// =========================================================================
	{
		id: "stu-py-101",
		courseId: "student-python-market-data",
		chapter: 1,
		chapterTitle: "Pandas Returns & Log Returns",
		topic: "Simple vs Log Returns & Annualization",
		question:
			"Given daily equity returns in a Pandas Series `r` (252 trading days/year), how do you correctly compute Annualized Volatility in Python?",
		options: [
			"`r.std() * 252`",
			"`r.std() * np.sqrt(252)`",
			"`r.mean() / 252`",
			"`r.var() * np.sqrt(252)`",
		],
		correctIndex: 1,
		explanation:
			"Under i.i.d. return assumptions, variance scales linearly with time (252) so standard deviation (volatility) scales with the square root of time: `std * sqrt(252)`.",
	},
	{
		id: "stu-py-102",
		courseId: "student-python-market-data",
		chapter: 2,
		chapterTitle: "Risk-Adjusted Performance Metrics",
		topic: "Sharpe vs Sortino Ratio",
		question:
			"How does the Sortino Ratio improve upon the Sharpe Ratio when evaluating asymmetric or high-growth Indian equity portfolios in Python?",
		options: [
			"Sortino ignores the risk-free rate",
			"Sortino penalizes only DOWNSIDE deviation (returns below the Minimum Acceptable Return), rather than penalizing upside volatility spikes",
			"Sortino multiplies returns by beta",
			"Sortino requires intraday tick data",
		],
		correctIndex: 1,
		explanation:
			"Sharpe penalizes upside and downside volatility equally; Sortino replaces total standard deviation with downside deviation so positive upside surges aren't penalized.",
	},
	{
		id: "stu-py-103",
		courseId: "student-python-market-data",
		chapter: 3,
		chapterTitle: "Maximum Drawdown Computation",
		topic: "Vectorized Peak-to-Trough Drawdown",
		question:
			"In Pandas, given a cumulative wealth curve `equity_curve = (1 + returns).cumprod()`, which expression computes the exact Maximum Drawdown?",
		options: [
			"`(equity_curve / equity_curve.cummax() - 1).min()`",
			"`equity_curve.max() - equity_curve.min()`",
			"`returns.min() * 252`",
			"`equity_curve.mean()`",
		],
		correctIndex: 0,
		explanation:
			"Dividing the equity curve by its running peak (`cummax()`) minus 1 gives the drawdown series at every point in time; `.min()` extracts the worst peak-to-trough drop.",
	},
	{
		id: "stu-py-104",
		courseId: "student-python-market-data",
		chapter: 4,
		chapterTitle: "Backtesting Pitfalls (Look-Ahead & Survivorship)",
		topic: "Preventing Look-Ahead Bias in Signals",
		question:
			"When backtesting a moving-average crossover strategy on daily NSE close prices, why MUST you apply `.shift(1)` to your signal before multiplying by next-day returns?",
		options: [
			"To double the leverage",
			"To avoid Look-Ahead Bias — a signal generated using Day T's closing price can only be executed from Day T+1 onwards, not retroactively on Day T's return",
			"Because Pandas cannot multiply aligned indexes",
			"To remove transaction costs",
		],
		correctIndex: 1,
		explanation:
			"Multiplying Day T's signal by Day T's return uses future information (closing price) before it was known; `.shift(1)` enforces realistic causal execution.",
	},
	{
		id: "stu-py-105",
		courseId: "student-python-market-data",
		chapter: 5,
		chapterTitle: "Markowitz Portfolio Optimization",
		topic: "Portfolio Variance Matrix Formula",
		question:
			"In NumPy/SciPy portfolio optimization with weight vector `w` and covariance matrix `Sigma`, which matrix expression computes Portfolio Variance?",
		options: [
			"`w.T @ Sigma @ w`",
			"`w @ w.T`",
			"`np.sum(Sigma)`",
			"`w / np.diag(Sigma)`",
		],
		correctIndex: 0,
		explanation:
			"Portfolio variance is the quadratic form $w^\\top \\Sigma w$ (`w.T @ Sigma @ w`), capturing both individual asset variances and pairwise covariances.",
	},
	{
		id: "stu-py-106",
		courseId: "student-python-market-data",
		chapter: 6,
		chapterTitle: "Realistic Indian Market Slippage & Taxes",
		topic: "Survivorship Bias in Nifty 500 Backtests",
		question:
			"If a student backtests a 10-year momentum strategy using ONLY today's Nifty 500 constituents (ignoring delisted or demoted stocks from 2016–2025), what distortion inflates the backtest CAGR?",
		options: [
			"Currency risk",
			"Survivorship Bias — excluding historical failures and delisted companies artificially overstates strategy returns",
			"Dividend withholding error",
			"Sampling latency",
		],
		correctIndex: 1,
		explanation:
			"Point-in-time constituent histories (including delisted/demoted stocks) are essential to prevent survivorship bias from overstating backtest alpha.",
	},

	// =========================================================================
	// 5. FINTECH, UPI, ACCOUNT AGGREGATOR & PAYMENTS PRODUCT TRACK
	// =========================================================================
	{
		id: "stu-ft-101",
		courseId: "student-upi-aa-fintech",
		chapter: 1,
		chapterTitle: "UPI & NPCI 4-Party Architecture",
		topic: "TPAP vs PSP Bank Role in UPI",
		question:
			"In NPCI's UPI ecosystem, apps like PhonePe, Google Pay, and CRED operate as TPAPs (Third-Party Application Providers). Why must every TPAP partner with one or more PSP (Payment Service Provider) Banks?",
		options: [
			"TPAPs cannot connect directly to NPCI's UPI switch; regulated PSP Banks provide the VPA handle, banking API rail, and settlement connectivity to NPCI",
			"Because TPAPs are not allowed to have mobile apps",
			"Because PSP Banks own the user's smartphone",
			"Only to print physical passbooks",
		],
		correctIndex: 0,
		explanation:
			"Under NPCI guidelines, only regulated banks connect directly to the UPI switch; TPAPs build the consumer UX and partner with sponsor PSP Banks (multi-bank model) for routing and compliance.",
	},
	{
		id: "stu-ft-102",
		courseId: "student-upi-aa-fintech",
		chapter: 2,
		chapterTitle: "Account Aggregator (AA) Framework",
		topic: "FIP, FIU & Consent-Driven Data Blindness",
		question:
			"In RBI's Account Aggregator (NBFC-AA) framework, what are the roles of FIP and FIU, and can the Account Aggregator read the user's bank statement data in transit?",
		options: [
			"FIP = Financial Information Provider (e.g., Bank); FIU = Financial Information User (e.g., Lender/RIA); the AA is strictly DATA-BLIND and only passes end-to-end encrypted data upon explicit user consent",
			"AA stores and sells unencrypted bank statements to marketers",
			"FIU is always RBI and FIP is always the customer",
			"AA works without any user consent",
		],
		correctIndex: 0,
		explanation:
			"The AA ecosystem (Sahamati / ReBIT specs) separates FIPs (data holders) from FIUs (data consumers) with the NBFC-AA acting as a data-blind consent manager unable to decrypt payloads.",
	},
	{
		id: "stu-ft-103",
		courseId: "student-upi-aa-fintech",
		chapter: 3,
		chapterTitle: "RBI Payment Aggregator (PA) & Escrow Norms",
		topic: "PA Net-Worth & Nodal/Escrow Account",
		question:
			"Under RBI Payment Aggregator (PA) regulations, where must a non-bank PA (like Razorpay or Cashfree) park merchant settlement funds collected from customers before settling to merchants?",
		options: [
			"In the PA's general corporate operating account to earn FD interest",
			"In a dedicated Escrow account with a Scheduled Commercial Bank, strictly segregated from the PA's own business funds",
			"In equity mutual funds",
			"In overseas crypto wallets",
		],
		correctIndex: 1,
		explanation:
			"RBI PA guidelines mandate a ring-fenced Escrow account with a scheduled commercial bank (and ₹25 Cr ongoing net worth) so merchant funds are never commingled with company operating cash.",
	},
	{
		id: "stu-ft-104",
		courseId: "student-upi-aa-fintech",
		chapter: 4,
		chapterTitle: "Card Rails, Interchange & Tokenization",
		topic: "RBI Card-on-File Tokenization (CoFT)",
		question:
			"Why did RBI mandate Card-on-File Tokenization (CoFT) for Indian e-commerce merchants and payment aggregators?",
		options: [
			"To increase MDR to 5%",
			"To replace stored 16-digit PAN card numbers with merchant-specific cryptographic tokens so a merchant database breach cannot expose usable card credentials",
			"To eliminate OTP authentication",
			"To ban RuPay cards online",
		],
		correctIndex: 1,
		explanation:
			"CoFT restricts merchants from storing actual card numbers; instead, card networks/issuers generate domain-bound tokens, drastically reducing card-not-present fraud.",
	},
	{
		id: "stu-ft-105",
		courseId: "student-upi-aa-fintech",
		chapter: 5,
		chapterTitle: "UPI Innovation — Credit Line, AutoPay & UPI Lite",
		topic: "UPI Lite vs UPI Credit Line",
		question:
			"What is the primary engineering purpose of 'UPI Lite' (on-device small-value wallet) compared to standard UPI?",
		options: [
			"To enable ₹5 lakh real-estate transfers",
			"To offload high-frequency small-ticket payments (up to ₹500–₹1,000 per txn) from core bank CBS switches, delivering near-zero failure rates and uncluttered bank passbooks",
			"To convert INR into USD",
			"To bypass NPCI completely",
		],
		correctIndex: 1,
		explanation:
			"UPI Lite pre-loads a small balance (up to ₹2,000–₹5,000) allowing PIN-less, ultra-fast low-value payments that bypass core banking system congestion.",
	},
	{
		id: "stu-ft-106",
		courseId: "student-upi-aa-fintech",
		chapter: 6,
		chapterTitle: "Digital Lending Guidelines & KFS",
		topic: "RBI Direct Bank-to-Borrower Disbursal & KFS",
		question:
			"Under RBI's Digital Lending Guidelines, how must loan disbursals and repayments flow when a customer borrows through a FinTech Lending Service Provider (LSP) app?",
		options: [
			"Funds must pass through the FinTech LSP's pool account first",
			"Directly between the Regulated Entity (Bank/NBFC) and the borrower's bank account without any pass-through/pool account of the LSP, accompanied by a standardized Key Fact Statement (KFS) disclosing APR",
			"In physical cash via delivery agents",
			"Only via credit card swipe",
		],
		correctIndex: 1,
		explanation:
			"RBI's Digital Lending norms prohibit LSP pool accounts, mandate direct RE-to-borrower fund flows, require explicit KFS with all-in APR, and enforce a cooling-off/look-up period.",
	},

	// =========================================================================
	// 6A. STUDENT PERSONAL FINANCE, FIRST SALARY & TAX STARTER
	// =========================================================================
	{
		id: "stu-mon-101",
		courseId: "student-first-salary-tax",
		chapter: 1,
		chapterTitle: "Decoding Your First CTC vs In-Hand Salary",
		topic: "Why CTC Exceeds Monthly Take-Home",
		question:
			"A fresher receives an offer with ₹12,00,000 CTC (Cost to Company), yet their monthly in-hand bank credit is ~₹82,000 (₹9.84 lakh/year). Which components typically explain the gap between CTC and take-home?",
		options: [
			"Employer EPF contribution, Gratuity accrual, performance variable bonus, employee EPF deduction, Professional Tax, and TDS",
			"SEBI brokerage fees deducted by HR",
			"GST charged on monthly salary",
			"HR always keeps 20% as security deposit",
		],
		correctIndex: 0,
		explanation:
			"CTC includes non-take-home employer benefits (employer EPF, gratuity, group insurance, variable pay/ESOPs) while employee EPF, PT, and TDS are deducted before net bank credit.",
	},
	{
		id: "stu-mon-102",
		courseId: "student-first-salary-tax",
		chapter: 2,
		chapterTitle: "New vs Old Income Tax Regime (Budget 2025/2026)",
		topic: "Standard Deduction & Section 87A Rebate",
		question:
			"Under India's default New Tax Regime (Section 115BAC as updated in Budget 2025/2026), what is the Standard Deduction for salaried individuals, and up to what taxable income does the enhanced Section 87A rebate result in ZERO income tax on normal slab income?",
		options: [
			"₹50,000 standard deduction; ₹5 lakh rebate limit",
			"₹75,000 standard deduction; ₹12,00,000 taxable income (effectively ₹12.75 lakh gross salary tax-free for normal slab income)",
			"₹0 standard deduction; ₹3 lakh rebate limit",
			"₹2,00,000 standard deduction; ₹20 lakh rebate limit",
		],
		correctIndex: 1,
		explanation:
			"Salaried taxpayers under the New Tax Regime receive a ₹75,000 standard deduction plus Section 87A rebate making normal slab taxable income up to ₹12 lakh (₹12.75 lakh gross salary) effectively zero-tax.",
	},
	{
		id: "stu-mon-103",
		courseId: "student-first-salary-tax",
		chapter: 3,
		chapterTitle: "Emergency Fund & Insurance Before Investing",
		topic: "Order of Personal Finance Operations",
		question:
			"Before starting aggressive equity SIPs or F&O trading from their first salary, what foundational safety net should a young earner build first?",
		options: [
			"Buy a high-commission endowment ULIP",
			"Build a liquid Emergency Fund (6 months of essential expenses in a liquid fund/sweep FD), secure personal Health Insurance (beyond employer cover), and buy pure Term Life only if they have financial dependents",
			"Max out credit card limits to boost CIBIL",
			"Invest 100% in intraday options",
		],
		correctIndex: 1,
		explanation:
			"An emergency corpus prevents forced selling of investments during job loss or medical shocks; standalone health cover protects against job-switch gaps; term insurance is needed only when dependents rely on your income.",
	},
	{
		id: "stu-mon-104",
		courseId: "student-first-salary-tax",
		chapter: 4,
		chapterTitle: "Power of Early SIP Compounding",
		topic: "Starting at Age 23 vs Age 33",
		question:
			"Why does starting a ₹5,000/month equity index SIP at age 23 instead of age 33 (retiring at 55 at 12% p.a. CAGR) create dramatically more wealth even though you only contribute ₹6 lakh extra?",
		options: [
			"Because mutual funds pay higher interest to 23-year-olds",
			"Because compounding is exponential in time — those extra 10 years allow the entire corpus to double more than three additional times (Rule of 72: ~6 years per doubling at 12%)",
			"Because SIPs have zero market risk before age 30",
			"Because SEBI waives LTCG for investors under 25",
		],
		correctIndex: 1,
		explanation:
			"Time in the market dominates contribution size: at 12% p.a., money doubles roughly every 6 years, so an extra 10-year head start multiplies final wealth by ~3.1x.",
	},
	{
		id: "stu-mon-105",
		courseId: "student-first-salary-tax",
		chapter: 5,
		chapterTitle: "Credit Score (CIBIL) & Avoiding Debt Traps",
		topic: "Credit Card Minimum Due Trap",
		question:
			"A student pays only the 'Minimum Amount Due' (5%) on a ₹40,000 credit card bill. What actually happens?",
		options: [
			"The remaining 95% is interest-free for 6 months",
			"The interest-free grace period is forfeited on both the unpaid balance AND all new purchases, attracting 36%–45% p.a. compounding finance charges + 18% GST",
			"CIBIL score rises to 900 immediately",
			"The bank writes off the balance",
		],
		correctIndex: 1,
		explanation:
			"Paying only Minimum Due avoids a late-payment default tag but triggers revolving interest (~3%–3.75%/month = 36%–45% p.a.) from transaction date and kills the interest-free period on fresh swipes.",
	},
	{
		id: "stu-mon-106",
		courseId: "student-first-salary-tax",
		chapter: 6,
		chapterTitle: "Direct vs Regular Mutual Funds",
		topic: "Expense Ratio Drag Over 20 Years",
		question:
			"What is the structural difference between a 'Direct Plan' and a 'Regular Plan' of the exact same Mutual Fund scheme?",
		options: [
			"They hold completely different stocks",
			"Same portfolio and fund manager, but the Regular Plan embeds distributor trail commission in a higher Expense Ratio (0.5%–1.2% higher p.a.), whereas Direct Plans have lower TER for DIY or fee-only RIA investors",
			"Direct plans are guaranteed by RBI",
			"Regular plans have zero exit load",
		],
		correctIndex: 1,
		explanation:
			"Both plans invest in the identical underlying portfolio; the sole difference is distributor commission embedded in the Regular Plan's TER (which compounds significantly over 15–20 years).",
	},

	// =========================================================================
	// 6B. STOCK MARKET 101 & HOW TO READ AN INDIAN IPO DRHP
	// =========================================================================
	{
		id: "stu-ipo-101",
		courseId: "student-ipo-drhp-101",
		chapter: 1,
		chapterTitle: "Primary Market & IPO Mechanics",
		topic: "Fresh Issue vs Offer for Sale (OFS)",
		question:
			"In an Indian IPO Red Herring Prospectus (RHP), what is the key difference between a 'Fresh Issue' and an 'Offer for Sale (OFS)'?",
		options: [
			"Fresh Issue proceeds go into the company's balance sheet (for CapEx/debt repayment/working capital), whereas OFS proceeds go directly to exiting promoters/PE investors and NOT to the company",
			"OFS is always cheaper than Fresh Issue",
			"Fresh Issue is only for foreign investors",
			"OFS dilutes equity while Fresh Issue does not",
		],
		correctIndex: 0,
		explanation:
			"A 100% OFS IPO brings zero new growth capital into the company — it is purely an exit for existing shareholders, whereas a Fresh Issue strengthens the company's balance sheet.",
	},
	{
		id: "stu-ipo-102",
		courseId: "student-ipo-drhp-101",
		chapter: 2,
		chapterTitle: "Retail Allotment, ASBA & Oversubscription",
		topic: "Retail Category Limit & Lottery Allotment",
		question:
			"In a SEBI mainboard IPO, what is the maximum investment limit for a Retail Individual Investor (RII), and if the retail portion is oversubscribed 10x, how are shares allotted?",
		options: [
			"₹10 lakh; proportional to bid size",
			"₹2,00,000; computerized lottery awarding 1 minimum lot each to randomly selected valid applicants (bidding multiple lots in an oversubscribed retail category does NOT improve allotment odds)",
			"₹50,000; first-come-first-served",
			"No limit; allotted by the promoter",
		],
		correctIndex: 1,
		explanation:
			"SEBI caps RII bids at ₹2 lakh; when oversubscribed, every valid applicant is treated equally for 1 minimum lot via lottery, so applying for 1 lot at Cut-Off price maximizes capital efficiency.",
	},
	{
		id: "stu-ipo-103",
		courseId: "student-ipo-drhp-101",
		chapter: 3,
		chapterTitle: "Reading the DRHP — Key Red Flags",
		topic: "Objects of the Issue & Pre-IPO Profit Spike",
		question:
			"Which pattern in a company's DRHP financial summary should make a student investor extra cautious before applying?",
		options: [
			"Steady 5-year CFO matching PAT and clear peer valuation discount",
			"A sudden unexplained 3x jump in profit margin in the single pre-IPO fiscal year driven by Other Income or sharp cuts in marketing/R&D, alongside high litigation and 90% OFS",
			"Low debt-to-equity ratio and diversified customer base",
			"Strong anchor book led by long-only domestic mutual funds",
		],
		correctIndex: 1,
		explanation:
			"Window-dressing pre-IPO earnings (margin spikes right before filing, sudden drop in expenses, or non-operating gains) combined with heavy OFS is a classic IPO trap.",
	},
	{
		id: "stu-ipo-104",
		courseId: "student-ipo-drhp-101",
		chapter: 4,
		chapterTitle: "Anchor Investors & Post-Listing Lock-In",
		topic: "Anchor Lock-In Expiry Supply Shock",
		question:
			"Under SEBI ICDR regulations, what is the mandatory lock-in schedule for Anchor Investors after IPO allotment?",
		options: [
			"Zero lock-in — they can sell on listing morning",
			"50% of anchor shares are locked in for 30 days and the remaining 50% for 90 days from the date of allotment",
			"100% locked in for 5 years",
			"Locked in for 7 days only",
		],
		correctIndex: 1,
		explanation:
			"SEBI mandates a staggered 30-day (50%) and 90-day (50%) lock-in for Anchor Investors; post-listing volatility often spikes around Day 30 and Day 90 lock-in expiries.",
	},
	{
		id: "stu-ipo-105",
		courseId: "student-ipo-drhp-101",
		chapter: 5,
		chapterTitle: "Core Equity Ratios for Beginners",
		topic: "P/E vs Market Cap vs Share Price",
		question:
			"Stock X trades at ₹50 per share (P/E = 60x) and Stock Y trades at ₹5,000 per share (P/E = 18x) in the same sector with similar growth. Which statement is TRUE?",
		options: [
			"Stock X is 100x cheaper than Stock Y because ₹50 < ₹5,000",
			"Absolute share price means nothing without share count and earnings; on an earnings valuation basis, Stock Y (18x P/E) is significantly cheaper than Stock X (60x P/E)",
			"Stock Y cannot grow further because its price is above ₹1,000",
			"P/E is always equal to share price",
		],
		correctIndex: 1,
		explanation:
			"A low rupee share price does NOT mean a stock is cheap — valuation depends on Market Cap / Enterprise Value relative to earnings, cash flows, and growth (P/E, EV/EBITDA, PEG).",
	},
	{
		id: "stu-ipo-106",
		courseId: "student-ipo-drhp-101",
		chapter: 6,
		chapterTitle: "SEBI Settlement, Demat & Market Orders",
		topic: "Limit Order vs Market Order & T+1 Settlement",
		question:
			"When buying a mid-cap or small-cap stock on NSE/BSE, why should a beginner prefer a 'Limit Order' over a 'Market Order', and what is India's standard equity settlement cycle?",
		options: [
			"Limit orders guarantee the highest price; T+5 settlement",
			"Limit orders cap the maximum execution price to protect against illiquid bid-ask slippage; India settles equities on T+1 (with optional T+0)",
			"Market orders have zero brokerage; T+3 settlement",
			"Limit orders can only be placed after 3:30 PM",
		],
		correctIndex: 1,
		explanation:
			"Market orders execute at whatever ask price is available (risking severe slippage in illiquid stocks), whereas Limit orders enforce price discipline. India operates on T+1 settlement (and optional T+0).",
	},
];
