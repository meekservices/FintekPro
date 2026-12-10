/**
 * FintekPro Academy — Original MCQ Question Bank (Wave 5 Expansion)
 *
 * 100% original, FintekPro-authored exam-prep questions across 22 new courses:
 * - Regulatory Officers: SEBI Grade A, RBI Grade B, IFSCA & NABARD Grade A
 * - III Insurance Fellowship: Licentiate, AIII, FIII, IRDAI Surveyor (SLA)
 * - Global Accounting & Tax: US CMA®, US CPA®, ACCA®, GSTP/ITP India
 * - BFSI Compliance & Cyber: CAMS® AML, SEBI CSCRF, DPDP Act 2023
 * - Quant, Algo, Actuarial & FinTech: Algo Trading (SEBI 2025-26), Actuarial ACET/CM1, Indian FinTech (UPI/AA/ONDC)
 * - Retail B2C Funnels: SEBI Investor Certification, ITR-1/2/3 & Capital Gains, Smart Retail Fixed Income
 * - Global Ladder Upgrades: CAIA® Level 2, CMT® Level 2 & 3
 *
 * Trademark Compliance (BRAND-POLICY v1.0):
 * Original instructional items only; zero reproduction of official SEBI, RBI, III, IMA, AICPA,
 * ACCA, ACAMS, IAI, CAIA, or CMT exam items.
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const ACADEMY_WAVE5_QUESTION_BANK: NismPracticeQuestion[] = [
	// =========================================================================
	// REGULATORY OFFICERS: SEBI GRADE A, RBI GRADE B, IFSCA / NABARD
	// =========================================================================
	{
		id: "sebi-ga-101",
		courseId: "sebi-grade-a",
		chapter: 1,
		chapterTitle: "SEBI Act 1992 & Securities Laws",
		topic: "SAT Appeal Timeline (§15T)",
		question:
			"Under Section 15T of the SEBI Act, 1992, within how many days from the receipt of a SEBI adjudication order must an aggrieved person file an appeal before the Securities Appellate Tribunal (SAT)?",
		options: ["15 days", "30 days", "45 days", "90 days"],
		correctIndex: 2,
		explanation:
			"Section 15T prescribes 45 days to appeal to SAT (extendable on sufficient cause), and Section 15Z provides 60 days to appeal from SAT to the Supreme Court on a question of law.",
	},
	{
		id: "sebi-ga-102",
		courseId: "sebi-grade-a",
		chapter: 2,
		chapterTitle: "Costing & Management Accounting",
		topic: "Break-Even Point & Margin of Safety",
		question:
			"A manufacturing firm has Fixed Costs of ₹24 lakh, Selling Price ₹200/unit, and Variable Cost ₹120/unit. If actual sales are 40,000 units, what is its Margin of Safety (in units)?",
		options: ["30,000 units", "10,000 units", "20,000 units", "15,000 units"],
		correctIndex: 1,
		explanation:
			"Contribution/unit = ₹200 − ₹120 = ₹80. Break-Even Point = ₹24,00,000 / ₹80 = 30,000 units. Margin of Safety = Actual (40,000) − BEP (30,000) = 10,000 units.",
	},
	{
		id: "sebi-ga-103",
		courseId: "sebi-grade-a",
		chapter: 3,
		chapterTitle: "Companies Act 2013 (SEBI Grade A Core)",
		topic: "Buy-Back Ceiling (§68)",
		question:
			"Under Section 68 of the Companies Act, 2013, what is the maximum percentage of aggregate paid-up capital and free reserves that a company can buy back in a financial year via a Special Resolution?",
		options: ["10%", "25% (Board resolution alone allows up to 10%)", "40%", "50%"],
		correctIndex: 1,
		explanation:
			"Board resolution permits buy-back up to 10% of paid-up equity + free reserves; Special Resolution permits up to 25%, and post-buyback debt-to-equity cannot exceed 2:1.",
	},
	{
		id: "sebi-ga-104",
		courseId: "sebi-grade-a",
		chapter: 4,
		chapterTitle: "Finance & Financial Markets",
		topic: "Commercial Paper (CP) Maturity",
		question:
			"Under RBI guidelines for Indian money markets, what is the permitted maturity range for issuing Commercial Paper (CP)?",
		options: ["1 day to 14 days", "7 days to 1 year", "91 days to 3 years", "1 year to 5 years"],
		correctIndex: 1,
		explanation:
			"Commercial Paper (unsecured money market promissory note) can be issued for maturities between a minimum of 7 days and a maximum of 1 year in multiples of ₹5 lakh.",
	},
	{
		id: "sebi-ga-105",
		courseId: "sebi-grade-a",
		chapter: 5,
		chapterTitle: "Commerce & Accountancy",
		topic: "Ind AS 115 Revenue Recognition",
		question:
			"Under Ind AS 115 (Revenue from Contracts with Customers), revenue is recognized when (or as) the entity:",
		options: [
			"Receives advance cash from a customer",
			"Satisfies a performance obligation by transferring control of a promised good or service to the customer",
			"Signs a non-binding Memorandum of Understanding",
			"Raises a proforma invoice",
		],
		correctIndex: 1,
		explanation:
			"Ind AS 115 establishes the 5-step model centered on transferring control of goods/services to satisfy distinct performance obligations.",
	},
	{
		id: "sebi-ga-106",
		courseId: "sebi-grade-a",
		chapter: 6,
		chapterTitle: "Management & Corporate Governance",
		topic: "SEBI LODR Independent Directors",
		question:
			"Under SEBI (LODR) Regulations, if the Chairperson of a listed company's Board is an Executive Director (or related to the Promoter), what minimum fraction of the Board must comprise Independent Directors?",
		options: ["One-third (1/3)", "At least One-half (50%)", "Two-thirds (2/3)", "25%"],
		correctIndex: 1,
		explanation:
			"LODR Reg 17(1)(b) mandates at least 50% Independent Directors when the Chairperson is Executive or promoter-linked (versus 1/3rd when Chairperson is a regular Non-Executive Independent Director).",
	},

	{
		id: "rbi-gb-101",
		courseId: "rbi-grade-b",
		chapter: 1,
		chapterTitle: "Monetary Policy & Inflation Targeting",
		topic: "MPC Flexible Inflation Target (§45ZA)",
		question:
			"Under Section 45ZA of the RBI Act, 1934, what is India's statutory CPI headline inflation target and tolerance band set by the Central Government?",
		options: [
			"2% ± 1%",
			"4% with a tolerance band of ±2% (i.e., 2% to 6%)",
			"5% ± 2%",
			"6% ± 1%",
		],
		correctIndex: 1,
		explanation:
			"India's flexible inflation targeting (FIT) framework targets 4% CPI headline inflation with a ±2% tolerance band (2%–6%); breaching this for 3 consecutive quarters constitutes a failure requiring a formal report to Government.",
	},
	{
		id: "rbi-gb-102",
		courseId: "rbi-grade-b",
		chapter: 2,
		chapterTitle: "Economic & Social Issues (ESI)",
		topic: "Gini Coefficient Interpretation",
		question:
			"In macroeconomic inequality measurement, a country whose Lorenz Curve moves closer to the 45-degree Line of Equality experiences:",
		options: [
			"A rise in the Gini Coefficient toward 1 (higher inequality)",
			"A decline in the Gini Coefficient toward 0 (more equal income distribution)",
			"Zero change in Gini Coefficient",
			"Hyperinflation",
		],
		correctIndex: 1,
		explanation:
			"Gini = Area between 45° line and Lorenz curve / Total area under 45° line. 0 represents perfect equality; 1 represents complete inequality.",
	},
	{
		id: "rbi-gb-103",
		courseId: "rbi-grade-b",
		chapter: 3,
		chapterTitle: "Balance of Payments & Exchange Rate",
		topic: "REER vs NEER",
		question:
			"If India's Real Effective Exchange Rate (REER) index rises from 100 to 108 (base 100), what does this indicate about Indian exports' price competitiveness?",
		options: [
			"INR has depreciated in real terms, boosting export competitiveness",
			"INR has appreciated in real terms (inflation-adjusted), making Indian exports relatively more expensive / less competitive",
			"India has zero inflation",
			"Current account surplus is guaranteed",
		],
		correctIndex: 1,
		explanation:
			"REER adjusts the trade-weighted Nominal Effective Exchange Rate (NEER) for relative inflation differentials. REER > 100 indicates real appreciation / overvaluation.",
	},
	{
		id: "rbi-gb-104",
		courseId: "rbi-grade-b",
		chapter: 4,
		chapterTitle: "Fiscal Policy & FRBM Act",
		topic: "Primary Deficit Definition",
		question:
			"In the Union Budget of India, Primary Deficit is mathematically defined as:",
		options: [
			"Revenue Deficit − Capital Expenditure",
			"Fiscal Deficit − Interest Payments on past borrowings",
			"Total Expenditure − Tax Revenue",
			"Fiscal Deficit + Disinvestment Receipts",
		],
		correctIndex: 1,
		explanation:
			"Primary Deficit = Fiscal Deficit − Interest Payments, isolating the current year's fiscal borrowing excluding the legacy debt-servicing burden.",
	},
	{
		id: "rbi-gb-105",
		courseId: "rbi-grade-b",
		chapter: 5,
		chapterTitle: "Financial Risk & Banking Supervision",
		topic: "Prompt Corrective Action (PCA) Triggers",
		question:
			"Under RBI's revised Prompt Corrective Action (PCA) Framework for Scheduled Commercial Banks, which three key risk indicators are tracked?",
		options: [
			"Branch count, ATM uptime, and CSR spend",
			"Capital (CRAR/CET1), Asset Quality (Net NPA Ratio), and Leverage (Tier-1 Leverage Ratio)",
			"Only Net Profit margin",
			"Only Priority Sector Lending",
		],
		correctIndex: 1,
		explanation:
			"RBI's revised PCA framework monitors Capital (CRAR/CET1), Asset Quality (NNPA), and Leverage (Tier-1 Leverage Ratio) across Risk Thresholds 1, 2, and 3.",
	},
	{
		id: "rbi-gb-106",
		courseId: "rbi-grade-b",
		chapter: 6,
		chapterTitle: "Organizational Behavior & Ethics",
		topic: "Herzberg Two-Factor Theory",
		question:
			"According to Herzberg's Two-Factor Theory of Motivation, salary, company policies, and safe working conditions are classified as:",
		options: [
			"Motivators that automatically create high engagement",
			"Hygiene Factors — their absence causes dissatisfaction, but their presence alone does not create lasting intrinsic motivation",
			"Self-actualization needs",
			"Transformational traits",
		],
		correctIndex: 1,
		explanation:
			"Hygiene factors prevent dissatisfaction; true motivators include achievement, recognition, responsibility, and meaningful growth.",
	},

	{
		id: "ifsca-nab-101",
		courseId: "ifsca-nabard-officer",
		chapter: 1,
		chapterTitle: "IFSCA Act 2019 & GIFT City IFSC",
		topic: "Unified Regulator Mandate",
		question:
			"The International Financial Services Centres Authority (IFSCA) at GIFT City, Gandhinagar exercises unified regulatory powers within IFSCs that in domestic India are split across which four regulators?",
		options: [
			"RBI, SEBI, IRDAI, and PFRDA",
			"TRAI, CCI, MCA, and DGFT",
			"RBI and SEBI only",
			"CBDT, CBIC, ED, and FIU-IND",
		],
		correctIndex: 0,
		explanation:
			"IFSCA is India's unified statutory regulator for banking, capital markets, insurance, and pension services inside GIFT IFSC, consolidating RBI/SEBI/IRDAI/PFRDA powers.",
	},
	{
		id: "ifsca-nab-102",
		courseId: "ifsca-nabard-officer",
		chapter: 2,
		chapterTitle: "GIFT City Fund Management & Banking",
		topic: "IFSC Banking Units (IBUs)",
		question:
			"Are IFSC Banking Units (IBUs) operating inside GIFT City subject to domestic RBI CRR (Cash Reserve Ratio) and SLR (Statutory Liquidity Ratio) mandates on their foreign currency liabilities?",
		options: [
			"Yes, identical 4.5% CRR and 18% SLR",
			"No — IBUs are exempt from domestic CRR and SLR, though they must maintain LCR/NSFR prudential norms prescribed by IFSCA",
			"Only SLR applies",
			"IBUs cannot accept foreign currency deposits",
		],
		correctIndex: 1,
		explanation:
			"Exemption from domestic CRR/SLR makes GIFT City IBUs globally competitive with Singapore and Dubai financial centers.",
	},
	{
		id: "ifsca-nab-103",
		courseId: "ifsca-nabard-officer",
		chapter: 3,
		chapterTitle: "NABARD Act 1981 & Rural Refinance",
		topic: "RIDF (Rural Infrastructure Development Fund)",
		question:
			"How is NABARD's Rural Infrastructure Development Fund (RIDF) primarily funded?",
		options: [
			"Through retail fixed deposits from urban citizens",
			"Through mandatory contributions from scheduled commercial banks to the extent of their shortfall in Priority Sector Lending (PSL) targets",
			"Through SEBI penalties",
			"Through IMF loans",
		],
		correctIndex: 1,
		explanation:
			"Banks failing to meet RBI's 40% PSL (or agriculture sub-target) must deposit the shortfall into NABARD's RIDF at concessional interest rates.",
	},
	{
		id: "ifsca-nab-104",
		courseId: "ifsca-nabard-officer",
		chapter: 4,
		chapterTitle: "SHG-Bank Linkage & Microfinance",
		topic: "Kisan Credit Card (KCC) Subvention",
		question:
			"Under the Modified Interest Subvention Scheme (MISS) for short-term crop loans up to ₹3 lakh via Kisan Credit Card (KCC), what is the effective interest rate paid by a prompt-repaying farmer?",
		options: ["9% p.a.", "7% p.a.", "4% p.a. (7% base minus 3% Prompt Repayment Incentive)", "0% p.a."],
		correctIndex: 2,
		explanation:
			"Short-term crop loans up to ₹3L carry 7% interest, and farmers repaying on time receive an additional 3% Prompt Repayment Incentive (PRI), reducing effective cost to 4% p.a.",
	},
	{
		id: "ifsca-nab-105",
		courseId: "ifsca-nabard-officer",
		chapter: 5,
		chapterTitle: "GIFT City Tax Incentives (§80LA)",
		topic: "Section 80LA Tax Holiday",
		question:
			"Under Section 80LA of the Income-tax Act, an eligible IFSC unit in GIFT City enjoys a 100% corporate income tax deduction on business profits for:",
		options: [
			"3 consecutive years out of 5 years",
			"Any 10 consecutive assessment years out of 15 years",
			"5 years strictly",
			"Zero tax holiday",
		],
		correctIndex: 1,
		explanation:
			"Section 80LA grants eligible IFSC units a 100% tax holiday for any 10 consecutive years within a 15-year block.",
	},
	{
		id: "ifsca-nab-106",
		courseId: "ifsca-nabard-officer",
		chapter: 6,
		chapterTitle: "Bullion Exchange & Global Listings",
		topic: "IIBX (India International Bullion Exchange)",
		question:
			"Which institution at GIFT City operates as India's gateway for Qualified Jewellers to import gold directly through an exchange-traded Bullion Depository Receipt (BDR) mechanism?",
		options: ["MCX Mumbai", "IIBX (India International Bullion Exchange)", "NSE Emerge", "CCIL"],
		correctIndex: 1,
		explanation:
			"IIBX at GIFT IFSC, regulated by IFSCA, enables transparent price discovery and direct bullion import by IFSCA-notified Qualified Jewellers.",
	},

	// =========================================================================
	// III LICENTIATE, AIII, FIII & IRDAI SURVEYOR (SLA)
	// =========================================================================
	{
		id: "iii-lic-101",
		courseId: "iii-licentiate",
		chapter: 1,
		chapterTitle: "IC-01: Principles of Insurance",
		topic: "Proximate Cause (Causa Proxima)",
		question:
			"A warehouse insured against Fire (but NOT against Theft) catches fire, and during the firefighting chaos, looters steal undamaged stock from an adjacent unlocked room. Under the Doctrine of Proximate Cause, is the theft loss payable under the Fire policy?",
		options: [
			"Yes, automatically because fire occurred the same day",
			"No — if theft is an independent intervening excluded peril rather than an unbroken direct consequence of fire, the fire policy does not indemnify it",
			"Yes, 50% by compromise",
			"Only if police refuse an FIR",
		],
		correctIndex: 1,
		explanation:
			"Causa Proxima looks to the active, efficient cause setting in motion an unbroken chain of events; an independent excluded peril breaks the chain.",
	},
	{
		id: "iii-lic-102",
		courseId: "iii-licentiate",
		chapter: 2,
		chapterTitle: "IC-02: Practice of Life Insurance",
		topic: "Paid-Up Value Calculation",
		question:
			"A 20-year endowment policy with Sum Assured ₹10,00,000 has premiums paid for 6 full years before becoming paid-up (with ₹1,20,000 vested reversionary bonus). What is its Paid-Up Value?",
		options: ["₹3,00,000", "₹4,20,000 (₹3,00,000 reduced SA + ₹1,20,000 vested bonus)", "₹6,00,000", "₹1,20,000"],
		correctIndex: 1,
		explanation:
			"Paid-Up Sum Assured = (Premiums Paid / Total Premiums Payable) × SA = (6/20) × ₹10L = ₹3,00,000. Adding vested bonus of ₹1,20,000 gives ₹4,20,000.",
	},
	{
		id: "iii-lic-103",
		courseId: "iii-licentiate",
		chapter: 3,
		chapterTitle: "IC-11: Practice of General Insurance",
		topic: "Principle of Indemnity & Average Clause",
		question:
			"A factory worth ₹10 Cr is insured for ₹6 Cr under a Fire policy containing an Average Clause. If a fire causes verified damage of ₹2 Cr, what is the maximum claim payable?",
		options: ["₹2.00 Cr", "₹1.20 Cr", "₹6.00 Cr", "₹0.80 Cr"],
		correctIndex: 1,
		explanation:
			"Average Clause penalizes under-insurance proportionately: Claim = Loss × (Sum Insured / Actual Value) = ₹2 Cr × (6 / 10) = ₹1.20 Cr.",
	},
	{
		id: "iii-lic-104",
		courseId: "iii-licentiate",
		chapter: 4,
		chapterTitle: "Utmost Good Faith & Insurable Interest",
		topic: "Timing of Insurable Interest",
		question:
			"For Life Insurance, Fire Insurance, and Marine Cargo Insurance respectively, when MUST Insurable Interest legally exist?",
		options: [
			"Life: at inception only • Fire: at inception AND time of loss • Marine Cargo: at time of loss only",
			"At inception only for all three",
			"At time of loss only for all three",
			"Insurable interest is optional for Marine",
		],
		correctIndex: 0,
		explanation:
			"Classical insurance law: Life = at inception; Fire/Property = both inception and loss; Marine Cargo = at the time of loss (since goods change hands in transit).",
	},
	{
		id: "iii-lic-105",
		courseId: "iii-licentiate",
		chapter: 5,
		chapterTitle: "Subrogation & Contribution",
		topic: "Doctrine of Contribution",
		question:
			"A commercial building worth ₹10 Cr is insured against fire with Insurer A for ₹6 Cr and Insurer B for ₹4 Cr. If a fire causes a ₹1 Cr loss, how much does each insurer contribute under the Rateable Proportion rule?",
		options: [
			"₹1 Cr each (total ₹2 Cr)",
			"Insurer A pays ₹60 lakh and Insurer B pays ₹40 lakh",
			"Insurer A pays ₹1 Cr and Insurer B pays zero",
			"Both reject the claim",
		],
		correctIndex: 1,
		explanation:
			"Contribution prevents profit from double insurance: A pays (6/10) × ₹1 Cr = ₹60L; B pays (4/10) × ₹1 Cr = ₹40L.",
	},
	{
		id: "iii-lic-106",
		courseId: "iii-licentiate",
		chapter: 6,
		chapterTitle: "Insurance Act & IRDAI Ombudsman",
		topic: "Insurance Ombudsman Award Limit",
		question:
			"What is the maximum pecuniary jurisdiction (claim compensation limit) of the Insurance Ombudsman in India?",
		options: ["₹10 lakh", "₹30 lakh", "₹50 lakh", "₹1 crore"],
		correctIndex: 2,
		explanation:
			"The Insurance Ombudsman Rules were amended to raise the maximum award limit from ₹30 lakh to ₹50 lakh (free of cost for individual policyholders).",
	},

	{
		id: "iii-aiii-101",
		courseId: "iii-associateship",
		chapter: 1,
		chapterTitle: "Reinsurance (Proportional vs Non-Proportional)",
		topic: "Surplus Treaty Reinsurance",
		question:
			"A ceding insurer has a 4-line Surplus Treaty with a Retention (1 line) of ₹5 Cr. What is the maximum automatic treaty capacity (including retention) for a single risk?",
		options: ["₹20 Cr", "₹25 Cr (₹5 Cr retention + 4 × ₹5 Cr surplus cession)", "₹10 Cr", "₹40 Cr"],
		correctIndex: 1,
		explanation:
			"Total automatic capacity = Retention (1 line = ₹5 Cr) + Surplus Treaty (4 lines = ₹20 Cr) = ₹25 Cr.",
	},
	{
		id: "iii-aiii-102",
		courseId: "iii-associateship",
		chapter: 2,
		chapterTitle: "Excess of Loss (XoL) Reinsurance",
		topic: "XoL Layer Payout",
		question:
			"An insurer buys a Catastrophe XoL cover of '₹40 Cr xs ₹10 Cr'. If a cyclone causes an aggregate insured loss of ₹35 Cr, how much does the reinsurer pay?",
		options: ["₹35 Cr", "₹25 Cr (₹35 Cr minus ₹10 Cr deductible/retention)", "₹40 Cr", "₹10 Cr"],
		correctIndex: 1,
		explanation:
			"Under '₹40 Cr xs ₹10 Cr', the cedant bears the first ₹10 Cr and the reinsurer pays losses above ₹10 Cr up to ₹50 Cr. Loss of ₹35 Cr → Reinsurer pays ₹25 Cr.",
	},
	{
		id: "iii-aiii-103",
		courseId: "iii-associateship",
		chapter: 3,
		chapterTitle: "Marine & Cargo Underwriting",
		topic: "General Average (York-Antwerp Rules)",
		question:
			"During a storm, a ship's captain deliberately jettisons ₹2 Cr of Container A's cargo overboard to keep the vessel afloat and save ₹18 Cr of ship + remaining cargo. Under Maritime Law, this sacrifice is:",
		options: [
			"Particular Average borne solely by Container A's owner",
			"General Average — shared proportionately by the shipowner and ALL saved cargo interests",
			"Constructive Total Loss",
			"Uninsured peril",
		],
		correctIndex: 1,
		explanation:
			"General Average is a voluntary, extraordinary sacrifice made for the common safety of the maritime adventure, shared rateably by all surviving interests.",
	},
	{
		id: "iii-aiii-104",
		courseId: "iii-associateship",
		chapter: 4,
		chapterTitle: "Underwriting & Actuarial Ratemaking",
		topic: "Combined Ratio Interpretation",
		question:
			"A general insurer reports an Incurred Claims Ratio of 74% and an Expense + Commission Ratio of 29%. What is its Combined Ratio, and what does it indicate?",
		options: [
			"103% — Underwriting LOSS of 3% before investment income",
			"103% — Underwriting PROFIT of 3%",
			"45% — Strong profit",
			"74% — Breakeven",
		],
		correctIndex: 0,
		explanation:
			"Combined Ratio = Loss Ratio (74%) + Expense Ratio (29%) = 103%. Above 100% indicates an underwriting loss (relying on investment float income for net profit).",
	},
	{
		id: "iii-aiii-105",
		courseId: "iii-associateship",
		chapter: 5,
		chapterTitle: "Liability & Commercial Lines",
		topic: "Claims-Made vs Occurrence Trigger",
		question:
			"Under a Directors & Officers (D&O) or Professional Indemnity policy written on a 'Claims-Made' basis, coverage is triggered when:",
		options: [
			"The claim is first made against the insured AND reported during the active policy period (for wrongful acts on or after the Retroactive Date)",
			"Whenever the act occurred, even 20 years after policy cancellation",
			"Only upon court conviction",
			"Only for bodily injury",
		],
		correctIndex: 0,
		explanation:
			"Claims-Made policies require the claim to be made/reported within the policy period (or Extended Reporting Period) and the wrongful act to occur after the Retroactive Date.",
	},
	{
		id: "iii-aiii-106",
		courseId: "iii-associateship",
		chapter: 6,
		chapterTitle: "Reserving & IBNR",
		topic: "IBNR Reserves",
		question:
			"In general insurance actuarial reserving, 'IBNR' stands for:",
		options: [
			"Indian Bureau of National Reinsurance",
			"Incurred But Not Reported — actuarial reserve for insured events that have already occurred before balance-sheet date but have not yet been intimated to the insurer",
			"Interest-Bearing Net Reserves",
			"Invalid Business Non-Renewal",
		],
		correctIndex: 1,
		explanation:
			"IBNR (and IBNER — Incurred But Not Enough Reported) are mandatory actuarial technical reserves preventing profit overstatement in long-tail liability/motor TP lines.",
	},

	{
		id: "iii-fiii-101",
		courseId: "iii-fellowship",
		chapter: 1,
		chapterTitle: "Solvency Margin & Risk-Based Capital",
		topic: "IRDAI Minimum Solvency Ratio",
		question:
			"What is the minimum Control Level Solvency Ratio (Available Solvency Margin / Required Solvency Margin) mandated by IRDAI for Indian insurers?",
		options: ["1.00 (100%)", "1.50 (150%)", "2.50 (250%)", "0.80 (80%)"],
		correctIndex: 1,
		explanation:
			"IRDAI mandates a minimum Solvency Ratio of 1.50 (150%) at all times, while transitioning progressively toward Risk-Based Capital (RBC) and Ind AS 117 / IFRS 17.",
	},
	{
		id: "iii-fiii-102",
		courseId: "iii-fellowship",
		chapter: 2,
		chapterTitle: "IFRS 17 / Ind AS 117 Insurance Contracts",
		topic: "Contractual Service Margin (CSM)",
		question:
			"Under IFRS 17 (Ind AS 117), what does the Contractual Service Margin (CSM) represent for a profitable group of life insurance contracts?",
		options: [
			"Immediate Day-1 profit recognized in P&L",
			"Unearned future profit deferred on the balance sheet and released systematically to P&L over the coverage period as insurance services are provided",
			"Regulatory penalty reserve",
			"Agent commission pool",
		],
		correctIndex: 1,
		explanation:
			"IFRS 17 prohibits Day-1 profit recognition; unearned profit sits in the CSM liability and amortizes as services are rendered (whereas onerous contracts recognize losses immediately in P&L).",
	},
	{
		id: "iii-fiii-103",
		courseId: "iii-fellowship",
		chapter: 3,
		chapterTitle: "Life Insurance Valuation (Embedded Value)",
		topic: "Value of New Business (VNB) Margin",
		question:
			"In Indian life insurance equity analysis, how is the Value of New Business (VNB) Margin computed?",
		options: [
			"Net Profit / Total Assets",
			"Present Value of future shareholder profits from new policies sold during the year divided by Annualized Premium Equivalent (APE)",
			"Total Claims / Gross Premium",
			"ULIP AUM / Equity",
		],
		correctIndex: 1,
		explanation:
			"VNB Margin = VNB / APE (where APE = 100% of Regular Premium + 10% of Single Premium). Higher protection/non-par mix boosts VNB margin.",
	},
	{
		id: "iii-fiii-104",
		courseId: "iii-fellowship",
		chapter: 4,
		chapterTitle: "Enterprise Risk Management (ERM) & ORSA",
		topic: "ORSA Framework",
		question:
			"Under Solvency II and global IAIS insurance governance standards, what is the purpose of ORSA (Own Risk and Solvency Assessment)?",
		options: [
			"A purely mechanical statutory tax form",
			"A continuous, forward-looking internal assessment by the Board of the insurer's overall solvency needs across its business plan and stress scenarios",
			"An agent recruitment exam",
			"A marketing brochure",
		],
		correctIndex: 1,
		explanation:
			"ORSA links risk appetite, strategic planning, stress testing, and economic capital adequacy directly to Board decision-making.",
	},
	{
		id: "iii-fiii-105",
		courseId: "iii-fellowship",
		chapter: 5,
		chapterTitle: "Expenses of Management (EoM) Regulations",
		topic: "IRDAI 2023–2026 EoM Flexibility",
		question:
			"How did IRDAI's Expenses of Management (EoM) Regulations reform insurer commission caps in India?",
		options: [
			"Fixed rigid product-wise commission caps at 5%",
			"Replaced granular product-level commission caps with an overall company-level Expense of Management (EoM) ceiling (e.g., 30% General, 35% Health), giving Boards flexibility",
			"Eliminated all agent commissions",
			"Allowed unlimited expenses without Board policy",
		],
		correctIndex: 1,
		explanation:
			"IRDAI shifted to principle-based overall EoM caps (30% for General, 35% for Standalone Health, segment-linked for Life), empowering Board-approved commission policies.",
	},
	{
		id: "iii-fiii-106",
		courseId: "iii-fellowship",
		chapter: 6,
		chapterTitle: "Asset-Liability Management (ALM) in Life Insurance",
		topic: "Forward Rate Agreements (FRAs) for Non-Par Guarantees",
		question:
			"Why do Indian life insurers extensively use Bond Forward Rate Agreements (FRAs) with banks for their Non-Par Guaranteed Return policies?",
		options: [
			"To speculate on equity indices",
			"To lock in future G-Sec yields today for future renewal premiums, hedging reinvestment/interest-rate risk on 20–30 year guarantees",
			"To avoid paying GST",
			"To reduce solvency margin",
		],
		correctIndex: 1,
		explanation:
			"Non-par guaranteed products collect premiums over 5–12 years while guaranteeing payouts for 25+ years; Bond FRAs lock in future reinvestment yields.",
	},

	{
		id: "irdai-sla-101",
		courseId: "irdai-sla",
		chapter: 1,
		chapterTitle: "IRDAI Surveyor Regulations & Thresholds",
		topic: "Mandatory Licensed Surveyor Threshold (§64UM)",
		question:
			"Under Section 64UM of the Insurance Act and IRDAI (Insurance Surveyors and Loss Assessors) Regulations, above what claim estimate is appointing a licensed Surveyor mandatory for Fire/Marine/Engineering vs Motor claims?",
		options: [
			"₹10,000 for all classes",
			"₹50,000 for Motor claims and ₹1,00,000 for Other-than-Motor (Fire, Marine, Misc) claims",
			"₹5,00,000 uniformly",
			"₹20,000 uniformly",
		],
		correctIndex: 1,
		explanation:
			"IRDAI revised statutory survey thresholds to ₹50,000 for Motor and ₹1,00,000 for Non-Motor claims.",
	},
	{
		id: "irdai-sla-102",
		courseId: "irdai-sla",
		chapter: 2,
		chapterTitle: "Loss Assessment & Depreciation",
		topic: "Motor IMT Depreciation on Rubber/Plastic Parts",
		question:
			"Under standard Indian Motor Tariff (IMT) Private Car Package Policy (without Zero-Depreciation add-on), what is the fixed depreciation rate deducted on rubber, nylon, plastic parts, tyres, tubes, and batteries?",
		options: ["0%", "30%", "50%", "100%"],
		correctIndex: 2,
		explanation:
			"IMT prescribes 50% flat depreciation on rubber/nylon/plastic parts, tyres, tubes, batteries, and airbags (30% on fibre glass; 0% on glass).",
	},
	{
		id: "irdai-sla-103",
		courseId: "irdai-sla",
		chapter: 3,
		chapterTitle: "Fire & Business Interruption (LOP)",
		topic: "Indemnity Period in Fire LOP",
		question:
			"In a Fire Loss of Profit (Consequential Loss) policy, what does the 'Indemnity Period' specify?",
		options: [
			"The 12-month policy duration",
			"The maximum period (e.g., 6, 12, or 18 months) following the fire during which the business turnover/gross profit is affected and indemnified",
			"The time taken to pay the premium",
			"The age of machinery",
		],
		correctIndex: 1,
		explanation:
			"Indemnity Period begins on the date of damage and runs until the business returns to normal operating capacity (capped at the chosen period), even if it extends past policy expiry.",
	},
	{
		id: "irdai-sla-104",
		courseId: "irdai-sla",
		chapter: 4,
		chapterTitle: "Survey Report Timelines (2024 Regs)",
		topic: "Statutory Submission TAT",
		question:
			"Under IRDAI Policyholder Protection Regulations 2024, within how many days of appointment must a surveyor submit the final survey report for standard claims (without special extension)?",
		options: ["7 days", "15 days (within 30 days max; complex commercial claims extendable with intimation)", "90 days", "180 days"],
		correctIndex: 1,
		explanation:
			"IRDAI 2024 regulations tightened claim TATs: surveyors must submit reports promptly (15 days for standard claims, and insurers must settle within 15 days of receiving the report).",
	},
	{
		id: "irdai-sla-105",
		courseId: "irdai-sla",
		chapter: 5,
		chapterTitle: "Marine & Engineering Surveys",
		topic: "Salvage Handling",
		question:
			"When a surveyor assesses a total loss on damaged industrial machinery and recovers ₹8 lakh by selling the scrap metal, how is this 'Salvage' treated?",
		options: [
			"Kept by the surveyor as bonus fee",
			"Deducted from the gross assessed loss (if retained by insured) or belongs to the insurer upon paying full indemnity",
			"Paid to the broker",
			"Ignored in claim settlement",
		],
		correctIndex: 1,
		explanation:
			"Under the Principle of Indemnity, salvage belongs to the insurer upon total-loss settlement (or its agreed value is deducted if the insured retains the damaged goods).",
	},
	{
		id: "irdai-sla-106",
		courseId: "irdai-sla",
		chapter: 6,
		chapterTitle: "SLA Code of Conduct & IIISLA",
		topic: "IIISLA Membership Mandate",
		question:
			"Which statutory professional body under Section 64UM is mandatory for individual Insurance Surveyors and Loss Assessors to hold membership in?",
		options: ["AMFI", "IIISLA (Indian Institute of Insurance Surveyors and Loss Assessors)", "ICAI", "IBA"],
		correctIndex: 1,
		explanation:
			"IIISLA (promoted by IRDAI) sets professional standards, training, and Fellowship/Associate/Licentiate grades for licensed surveyors in India.",
	},

	// =========================================================================
	// GLOBAL ACCOUNTING & TAX: US CMA®, US CPA®, ACCA®, GSTP/ITP
	// =========================================================================
	{
		id: "us-cma-101",
		courseId: "us-cma",
		chapter: 1,
		chapterTitle: "Part 1: Cost Management & Variance Analysis",
		topic: "Direct Material Price vs Efficiency Variance",
		question:
			"Standard material price is $5.00/kg. A factory purchased 10,000 kg at $4.80/kg and used 9,500 kg to produce output budgeted for 9,000 kg. What is the Direct Material Price Variance (at purchase)?",
		options: ["$2,000 Favorable", "$2,000 Unfavorable", "$2,500 Unfavorable", "$1,900 Favorable"],
		correctIndex: 0,
		explanation:
			"Material Price Variance = AQ_purchased × (SP − AP) = 10,000 × ($5.00 − $4.80) = +$2,000 Favorable. (Usage/Efficiency variance = (9,000 − 9,500) × $5 = $2,500 Unfavorable.)",
	},
	{
		id: "us-cma-102",
		courseId: "us-cma",
		chapter: 2,
		chapterTitle: "Part 1: Budgeting & Performance Management",
		topic: "Balanced Scorecard Perspectives",
		question:
			"In Kaplan & Norton's Balanced Scorecard, which four perspectives align operational metrics with corporate strategy?",
		options: [
			"Financial, Customer, Internal Business Processes, and Learning & Growth",
			"Assets, Liabilities, Equity, and Cash",
			"Sales, Marketing, HR, and Legal",
			"Cost, Volume, Profit, and Tax",
		],
		correctIndex: 0,
		explanation:
			"The Balanced Scorecard integrates lagging Financial indicators with leading drivers across Customer, Internal Processes, and Learning & Growth.",
	},
	{
		id: "us-cma-103",
		courseId: "us-cma",
		chapter: 3,
		chapterTitle: "Part 1: Internal Controls (COSO)",
		topic: "COSO Internal Control Components",
		question:
			"Which of the following is NOT one of the five integrated components of the COSO Internal Control Framework?",
		options: [
			"Control Environment & Risk Assessment",
			"Control Activities & Information/Communication",
			"Monitoring Activities",
			"Profit Maximization Guarantee",
		],
		correctIndex: 3,
		explanation:
			"COSO's 5 components are Control Environment, Risk Assessment, Control Activities, Information & Communication, and Monitoring (remembered as CRIME).",
	},
	{
		id: "us-cma-104",
		courseId: "us-cma",
		chapter: 4,
		chapterTitle: "Part 2: Decision Analysis & Marginal Costing",
		topic: "Special Order Acceptance Rule",
		question:
			"A manufacturer with idle factory capacity receives a one-time special export order at $35/unit (regular price $50/unit). Variable manufacturing cost is $28/unit and allocated fixed overhead is $12/unit. Should the firm accept?",
		options: [
			"Reject — price $35 is below total absorption cost of $40",
			"Accept — because idle capacity exists, fixed overhead is irrelevant; each unit contributes +$7 ($35 − $28) directly to operating profit",
			"Reject — always charge $50",
			"Accept only if fixed overhead drops to zero",
		],
		correctIndex: 1,
		explanation:
			"With excess capacity and no cannibalization of regular sales, any special order price exceeding incremental variable cost (+$7/unit contribution) increases operating income.",
	},
	{
		id: "us-cma-105",
		courseId: "us-cma",
		chapter: 5,
		chapterTitle: "Part 2: Investment Decisions (NPV vs IRR)",
		topic: "Mutually Exclusive Projects Conflict",
		question:
			"When evaluating two mutually exclusive capital projects of different scales where Project A has a higher IRR (24%) and Project B has a higher NPV ($1.8M vs $1.1M) at the firm's WACC, which project should management choose?",
		options: [
			"Project A (higher IRR)",
			"Project B (higher NPV) — because NPV assumes realistic reinvestment at WACC and directly measures dollar shareholder wealth creation",
			"Whichever has the shorter payback period",
			"Reject both",
		],
		correctIndex: 1,
		explanation:
			"NPV is theoretically superior for mutually exclusive projects because IRR implicitly assumes intermediate cash flows reinvest at the IRR rather than WACC.",
	},
	{
		id: "us-cma-106",
		courseId: "us-cma",
		chapter: 6,
		chapterTitle: "Part 2: Corporate Finance & Working Capital",
		topic: "Cash Conversion Cycle (CCC)",
		question:
			"A company has Days Inventory Outstanding (DIO) = 45 days, Days Sales Outstanding (DSO) = 35 days, and Days Payables Outstanding (DPO) = 50 days. What is its Cash Conversion Cycle?",
		options: ["130 days", "30 days", "60 days", "−20 days"],
		correctIndex: 1,
		explanation:
			"CCC = DIO + DSO − DPO = 45 + 35 − 50 = 30 days.",
	},

	{
		id: "us-cpa-101",
		courseId: "us-cpa",
		chapter: 1,
		chapterTitle: "FAR: Financial Accounting & Reporting (US GAAP)",
		topic: "LIFO vs FIFO Under US GAAP & IFRS",
		question:
			"During a period of rising inventory prices, how does LIFO (permitted under US GAAP, prohibited under IFRS) compare to FIFO?",
		options: [
			"LIFO produces higher Ending Inventory and higher Net Income",
			"LIFO produces higher COGS, lower Taxable Income (tax savings), and lower Ending Inventory",
			"LIFO and FIFO produce identical COGS",
			"IFRS mandates LIFO for all retailers",
		],
		correctIndex: 1,
		explanation:
			"In inflation, Last-In-First-Out charges the newest (highest) costs to COGS, reducing taxable income and leaving older (lower) costs in ending inventory.",
	},
	{
		id: "us-cpa-102",
		courseId: "us-cpa",
		chapter: 2,
		chapterTitle: "FAR: Deferred Taxes (ASC 740)",
		topic: "Deferred Tax Liability (DTL)",
		question:
			"A corporation uses MACRS accelerated depreciation for IRS tax returns and Straight-Line depreciation for US GAAP financial statements. In the early years of an asset's life, this temporary difference creates a:",
		options: [
			"Deferred Tax Asset (DTA)",
			"Deferred Tax Liability (DTL) because current taxable income is lower than GAAP pre-tax income, reversing into higher future taxes",
			"Permanent difference with no deferred tax",
			"Prior period adjustment",
		],
		correctIndex: 1,
		explanation:
			"Higher tax depreciation now means lower tax paid today and higher tax payable in future reversal years → Deferred Tax Liability (DTL).",
	},
	{
		id: "us-cpa-103",
		courseId: "us-cpa",
		chapter: 3,
		chapterTitle: "AUD: Auditing & Attestation",
		topic: "Audit Risk Model",
		question:
			"In the Audit Risk Model (AR = IR × CR × DR), if an auditor assesses Inherent Risk (IR) and Control Risk (CR) as HIGH, what must the auditor do to maintain an acceptably low overall Audit Risk (AR)?",
		options: [
			"Increase Detection Risk (DR) and perform less testing",
			"Set Detection Risk (DR) LOW by performing more extensive, persuasive substantive testing closer to year-end",
			"Skip substantive procedures entirely",
			"Issue an unmodified opinion automatically",
		],
		correctIndex: 1,
		explanation:
			"DR = AR / (IR × CR). High IR and CR require lowering Detection Risk through larger sample sizes and stronger substantive audit evidence.",
	},
	{
		id: "us-cpa-104",
		courseId: "us-cpa",
		chapter: 4,
		chapterTitle: "REG: US Federal Taxation & Business Law",
		topic: "C-Corp vs S-Corp Taxation",
		question:
			"What is the primary US federal income tax advantage of electing S-Corporation status over a standard C-Corporation?",
		options: [
			"Unlimited foreign institutional shareholders",
			"Single-level pass-through taxation (profits flow through to shareholders' Form 1040 via Schedule K-1, avoiding C-Corp double taxation on dividends)",
			"Zero payroll tax for active officers",
			"Ability to issue multiple classes of stock",
		],
		correctIndex: 1,
		explanation:
			"S-Corps avoid corporate-level double taxation by passing income/losses directly to shareholders (capped at 100 eligible US individual/trust shareholders and one class of stock).",
	},
	{
		id: "us-cpa-105",
		courseId: "us-cpa",
		chapter: 5,
		chapterTitle: "BAR / ISC / TCP Discipline Sections",
		topic: "CPA Evolution 2024–2026 Structure",
		question:
			"Under the AICPA CPA Evolution model, every candidate must pass 3 Core sections (FAR, AUD, REG) PLUS how many Discipline sections chosen from BAR, ISC, or TCP?",
		options: ["All 3 Disciplines", "1 Discipline section (total 4 exam sections)", "2 Discipline sections", "0 Discipline sections"],
		correctIndex: 1,
		explanation:
			"CPA Evolution uses a Core + Discipline model: 3 Core exams (FAR, AUD, REG) + 1 chosen Discipline (Business Analysis & Reporting, Information Systems & Controls, or Tax Compliance & Planning).",
	},
	{
		id: "us-cpa-106",
		courseId: "us-cpa",
		chapter: 6,
		chapterTitle: "FAR: Leases (ASC 842)",
		topic: "Finance vs Operating Lease Balance Sheet",
		question:
			"Under US GAAP ASC 842, how are Operating Leases (term > 12 months) reported on a lessee's Balance Sheet?",
		options: [
			"Off-balance-sheet in footnotes only",
			"On-balance-sheet as a Right-of-Use (ROU) Asset and a corresponding Lease Liability",
			"Expensed upfront on Day 1",
			"Classified as Common Equity",
		],
		correctIndex: 1,
		explanation:
			"ASC 842 (like IFRS 16 / Ind AS 116) requires capitalizing both Finance and Operating leases >12 months on the balance sheet as ROU Asset and Lease Liability.",
	},

	{
		id: "acca-gl-101",
		courseId: "acca-global",
		chapter: 1,
		chapterTitle: "SBR / FR: IFRS Impairment (IAS 36)",
		topic: "Recoverable Amount Definition",
		question:
			"Under IAS 36 (Impairment of Assets), an asset is impaired when its carrying amount exceeds its Recoverable Amount. How is Recoverable Amount defined?",
		options: [
			"The LOWER of Fair Value less Costs of Disposal and Value in Use",
			"The HIGHER of Fair Value less Costs of Disposal (FVLCD) and Value in Use (VIU)",
			"Original historical cost minus accumulated depreciation",
			"Replacement cost only",
		],
		correctIndex: 1,
		explanation:
			"A rational entity either sells an asset (FVLCD) or keeps using it (VIU), whichever yields more — hence Recoverable Amount = max(FVLCD, VIU).",
	},
	{
		id: "acca-gl-102",
		courseId: "acca-global",
		chapter: 2,
		chapterTitle: "FM / AFM: Financial Management",
		topic: "Modigliani-Miller (With Corporate Tax)",
		question:
			"According to Modigliani & Miller (1963) WITH corporate taxes (and ignoring financial distress costs), what happens to a firm's value and WACC as it increases debt financing?",
		options: [
			"Firm value stays unchanged and WACC stays constant",
			"Firm value INCREASES by the PV of the Interest Tax Shield (V_L = V_U + T × D) and WACC declines",
			"Firm value falls immediately to zero",
			"Cost of Equity falls as leverage rises",
		],
		correctIndex: 1,
		explanation:
			"Tax deductibility of interest creates a tax shield worth T × D, raising levered firm value and lowering WACC (until distress costs offset it in Trade-Off Theory).",
	},
	{
		id: "acca-gl-103",
		courseId: "acca-global",
		chapter: 3,
		chapterTitle: "SBR: Financial Instruments (IFRS 9)",
		topic: "Expected Credit Loss (ECL) 3-Stage Model",
		question:
			"Under IFRS 9's 3-stage Expected Credit Loss (ECL) impairment model, when a loan experiences a 'Significant Increase in Credit Risk' (Stage 2) since origination, loss allowance shifts from:",
		options: [
			"Zero to 12-month ECL",
			"12-month ECL (Stage 1) to Lifetime Expected Credit Losses (Stage 2)",
			"Lifetime ECL to Incurred Loss",
			"Direct write-off only",
		],
		correctIndex: 1,
		explanation:
			"Stage 1 = 12-month ECL; Stage 2 (significant credit deterioration) = Lifetime ECL (interest still on gross carrying amount); Stage 3 (credit-impaired) = Lifetime ECL (interest on net amortized cost).",
	},
	{
		id: "acca-gl-104",
		courseId: "acca-global",
		chapter: 4,
		chapterTitle: "AFM: Adjusted Present Value (APV)",
		topic: "When to Use APV Over WACC",
		question:
			"In ACCA Advanced Financial Management (AFM), when is Adjusted Present Value (APV = Base-Case Unlevered NPV + PV of Financing Side Effects) preferred over standard WACC?",
		options: [
			"When capital structure remains strictly constant forever",
			"When a project involves a significant change in capital structure, subsidized government loans, or complex issue costs",
			"When a firm has zero debt",
			"Only for 1-year treasury bills",
		],
		correctIndex: 1,
		explanation:
			"WACC assumes constant capital structure and business risk; APV cleanly separates operating value (discounted at ungeared Ke) from financing effects (tax shields, subsidized debt, issue costs).",
	},
	{
		id: "acca-gl-105",
		courseId: "acca-global",
		chapter: 5,
		chapterTitle: "SBL: Strategic Business Leader",
		topic: "Porter's Five Forces",
		question:
			"In Porter's Five Forces industry analysis, high switching costs for customers and strong proprietary network effects primarily REDUCE which force?",
		options: [
			"Bargaining Power of Buyers and Threat of New Entrants / Substitutes",
			"Government taxation",
			"Interest rate risk",
			"Supplier cost of capital",
		],
		correctIndex: 0,
		explanation:
			"High switching costs lock in buyers (lowering buyer power) and erect steep barriers against new entrants and substitutes.",
	},
	{
		id: "acca-gl-106",
		courseId: "acca-global",
		chapter: 6,
		chapterTitle: "AA / AAA: Audit & Ethics",
		topic: "Self-Review Threat",
		question:
			"An audit firm prepares the entire financial statements and valuation models for a listed public-interest audit client and then audits those same numbers. Which fundamental ethical threat arises?",
		options: ["Intimidation threat", "Self-Review threat (strictly prohibited for PIEs)", "Familiarity threat only", "Advocacy threat only"],
		correctIndex: 1,
		explanation:
			"Evaluating one's own prior work compromises objectivity and independence — strictly banned for Public Interest Entities (PIEs) under IESBA Code.",
	},

	{
		id: "gstp-in-101",
		courseId: "gstp-itp-india",
		chapter: 1,
		chapterTitle: "GST Registration & Composition Scheme",
		topic: "Aggregate Turnover Threshold",
		question:
			"Under CGST Act 2017, what is the normal threshold limit of Aggregate Turnover for mandatory GST registration for a supplier engaged EXCLUSIVELY in intra-state supply of GOODS (in normal category states) vs SERVICES?",
		options: [
			"₹40 lakh for exclusive goods; ₹20 lakh for services",
			"₹20 lakh for both uniformly",
			"₹1.5 Crore for all businesses",
			"₹10 lakh uniformly",
		],
		correctIndex: 0,
		explanation:
			"Notification 10/2019 raised the threshold to ₹40 lakh for exclusive intra-state supply of goods (₹20L in specified states), while service providers remain at ₹20 lakh (₹10L in special states).",
	},
	{
		id: "gstp-in-102",
		courseId: "gstp-itp-india",
		chapter: 2,
		chapterTitle: "Input Tax Credit (ITC) & §17(5) Blocked Credits",
		topic: "ITC Utilization Order (§49B)",
		question:
			"Under Section 49B and Rule 88A of CGST Rules, which Input Tax Credit balance MUST be completely exhausted FIRST before utilizing CGST or SGST credit?",
		options: ["CGST credit", "SGST credit", "IGST credit (first against IGST, then CGST/SGST in any order)", "Cess credit"],
		correctIndex: 2,
		explanation:
			"IGST ITC must be exhausted in full (against IGST first, then CGST/SGST in any proportion) before touching CGST or SGST credits; CGST and SGST can NEVER be cross-utilized against each other.",
	},
	{
		id: "gstp-in-103",
		courseId: "gstp-itp-india",
		chapter: 3,
		chapterTitle: "GST Returns, GSTR-2B & E-Invoicing",
		topic: "E-Invoicing Turnover Mandate",
		question:
			"In India, mandatory B2B E-Invoicing (IRN generation on IRP) applies to registered taxpayers whose aggregate turnover in ANY preceding financial year from 2017–18 onwards exceeded:",
		options: ["₹500 Crore", "₹50 Crore", "₹5 Crore", "₹20 Lakh"],
		correctIndex: 2,
		explanation:
			"CBIC progressively lowered the mandatory B2B E-Invoicing threshold to ₹5 Crore aggregate turnover.",
	},
	{
		id: "gstp-in-104",
		courseId: "gstp-itp-india",
		chapter: 4,
		chapterTitle: "Reverse Charge Mechanism (RCM)",
		topic: "GTA & Legal Services under RCM",
		question:
			"When a business entity registered under GST avails legal representation services from an individual Advocate or Partnership Firm of Advocates, who is liable to pay GST?",
		options: [
			"The Advocate under Forward Charge",
			"The recipient business entity under Reverse Charge Mechanism (RCM §9(3))",
			"Exempt for all businesses regardless of turnover",
			"50% split between Advocate and Client",
		],
		correctIndex: 1,
		explanation:
			"Legal services provided by an advocate/firm of advocates to a business entity (turnover above registration threshold) attract GST under Reverse Charge (RCM).",
	},
	{
		id: "gstp-in-105",
		courseId: "gstp-itp-india",
		chapter: 5,
		chapterTitle: "Income Tax Practitioner (ITP §288)",
		topic: "Tax Audit Threshold (§44AB)",
		question:
			"Under Section 44AB of the Income-tax Act, a business whose cash receipts AND cash payments are each ≤ 5% of total receipts/payments enjoys an enhanced Tax Audit turnover threshold of:",
		options: ["₹1 Crore", "₹2 Crore", "₹10 Crore", "₹50 Lakh"],
		correctIndex: 2,
		explanation:
			"To promote digital transactions, §44AB raises the business tax audit threshold from ₹1 Crore to ₹10 Crore where aggregate cash receipts and cash payments do not exceed 5%.",
	},
	{
		id: "gstp-in-106",
		courseId: "gstp-itp-india",
		chapter: 6,
		chapterTitle: "Presumptive Taxation (§44AD & §44ADA)",
		topic: "Professionals Presumptive Limit (§44ADA)",
		question:
			"Under Section 44ADA (where cash receipts ≤ 5% of gross receipts), eligible specified professionals (CAs, Doctors, Lawyers, Technical Consultants) can declare 50% presumptive profit up to annual gross receipts of:",
		options: ["₹50 lakh", "₹75 lakh", "₹2 Crore", "₹3 Crore"],
		correctIndex: 1,
		explanation:
			"Finance Act raised §44ADA presumptive limit from ₹50L to ₹75L (and §44AD business limit from ₹2Cr to ₹3Cr) when cash receipts are ≤ 5%.",
	},

	// =========================================================================
	// BFSI COMPLIANCE: CAMS® AML, SEBI CSCRF, DPDP ACT 2023
	// =========================================================================
	{
		id: "cams-aml-101",
		courseId: "cams-aml",
		chapter: 1,
		chapterTitle: "3 Stages of Money Laundering",
		topic: "Placement, Layering & Integration",
		question:
			"Breaking down ₹48 lakh of illicit cash into 50 smaller deposits just under ₹1 lakh across multiple mule accounts (smurfing) represents which stage of money laundering?",
		options: ["Placement (introducing illicit cash into the financial system while evading CTR thresholds)", "Integration", "Forfeiture", "Sanctions screening"],
		correctIndex: 0,
		explanation:
			"Structuring/smurfing cash deposits into banks is classic Placement; moving funds across shell entities/wires is Layering; buying luxury real estate/legitimate businesses is Integration.",
	},
	{
		id: "cams-aml-102",
		courseId: "cams-aml",
		chapter: 2,
		chapterTitle: "PMLA 2002 & FIU-IND Reporting",
		topic: "CTR Threshold & Filing Deadline",
		question:
			"Under India's PMLA Maintenance of Records Rules, banks and intermediaries must report Cash Transaction Reports (CTRs) to FIU-IND by the 15th of the succeeding month for all single or integrally connected cash transactions exceeding:",
		options: ["₹50,000", "₹5 lakh", "₹10 lakh (or foreign currency equivalent)", "₹50 lakh"],
		correctIndex: 2,
		explanation:
			"CTR threshold in India is ₹10 lakh (single or series of integrally connected transactions within a month), filed by the 15th of the following month.",
	},
	{
		id: "cams-aml-103",
		courseId: "cams-aml",
		chapter: 3,
		chapterTitle: "Trade-Based Money Laundering (TBML)",
		topic: "Over- and Under-Invoicing",
		question:
			"An exporter ships low-grade scrap worth $50,000 to a colluding overseas shell buyer but invoices it for $500,000 to repatriate illicit funds disguised as legitimate export proceeds. This technique is:",
		options: [
			"Trade-Based Money Laundering via Over-Invoicing of Exports",
			"Standard export factoring",
			"Covered interest arbitrage",
			"Documentary collection",
		],
		correctIndex: 0,
		explanation:
			"Over-invoicing exports transfers illicit value INTO the exporting country under the guise of legitimate trade revenue.",
	},
	{
		id: "cams-aml-104",
		courseId: "cams-aml",
		chapter: 4,
		chapterTitle: "FATF 40 Recommendations & PEPs",
		topic: "Enhanced Due Diligence (EDD) for PEPs",
		question:
			"Under FATF Recommendation 12 and RBI/SEBI KYC Master Directions, onboarding a foreign or high-risk Politically Exposed Person (PEP) requires:",
		options: [
			"Simplified KYC with no source-of-wealth check",
			"Senior Management approval, establishing Source of Wealth & Source of Funds, and enhanced ongoing transaction monitoring",
			"Automatic rejection of all PEPs",
			"Only PAN verification",
		],
		correctIndex: 1,
		explanation:
			"PEPs are not automatically banned, but require Senior Management sign-off, Source of Wealth/Funds verification, and heightened ongoing monitoring.",
	},
	{
		id: "cams-aml-105",
		courseId: "cams-aml",
		chapter: 5,
		chapterTitle: "Sanctions & Wire Stripping",
		topic: "OFAC / UNSC Wire Stripping",
		question:
			"Altering or deleting originator/beneficiary names from a SWIFT MT103/ISO 20022 wire message to evade automated OFAC or UNSC sanctions filters is known as:",
		options: ["Netting", "Wire Stripping (severe sanctions evasion violation)", "Correspondent pooling", "Batch settlement"],
		correctIndex: 1,
		explanation:
			"Wire stripping deliberately conceals sanctioned parties from intermediary banks' screening engines and has led to multi-billion-dollar global enforcement penalties.",
	},
	{
		id: "cams-aml-106",
		courseId: "cams-aml",
		chapter: 6,
		chapterTitle: "Anti-Tipping-Off & Record Retention",
		topic: "PMLA Record Retention Period",
		question:
			"Under Section 12 of PMLA 2002, for how many years must reporting entities maintain transaction records and client KYC identity records after the transaction or closure of the business relationship?",
		options: ["2 years", "3 years", "5 years", "1 year"],
		correctIndex: 2,
		explanation:
			"PMLA §12 mandates retaining transaction and KYC records for at least 5 years from the date of transaction / termination of business relationship.",
	},

	{
		id: "sebi-cscrf-101",
		courseId: "sebi-cscrf",
		chapter: 1,
		chapterTitle: "SEBI CSCRF 5-Tier RE Classification",
		topic: "Market-SOC (M-SOC) Onboarding",
		question:
			"Under SEBI's Cybersecurity and Cyber Resilience Framework (CSCRF 2024–2026), why did SEBI mandate exchanges/depositories (NSE/BSE/CDSL/NSDL) to establish a Market-SOC (M-SOC)?",
		options: [
			"To trade stocks on behalf of retail investors",
			"To provide affordable, continuous 24×7 Security Operations Centre monitoring for small and mid-size Regulated Entities (REs) that cannot build an in-house SOC",
			"To replace CISO appointments for large MIIs",
			"To host broker websites",
		],
		correctIndex: 1,
		explanation:
			"M-SOC bridges the capability gap so small/mid-size brokers, AMCs, and intermediaries get institutional 24×7 threat telemetry and incident response.",
	},
	{
		id: "sebi-cscrf-102",
		courseId: "sebi-cscrf",
		chapter: 2,
		chapterTitle: "Incident Reporting & CERT-In Alignment",
		topic: "6-Hour Cyber Incident Reporting Window",
		question:
			"When a SEBI Regulated Entity detects a reportable cybersecurity incident (such as ransomware, data breach, or unauthorized system intrusion), within how many hours must it report to CERT-In and SEBI/MIIs?",
		options: ["Within 6 hours of noticing or being brought to notice of the incident", "Within 72 hours", "Within 7 days", "At the end of the quarter"],
		correctIndex: 0,
		explanation:
			"CSCRF aligns strictly with CERT-In's mandatory 6-hour incident reporting timeline, followed by Root Cause Analysis (RCA).",
	},
	{
		id: "sebi-cscrf-103",
		courseId: "sebi-cscrf",
		chapter: 3,
		chapterTitle: "VAPT, Red Teaming & S-BOM",
		topic: "Software Bill of Materials (S-BOM)",
		question:
			"Under SEBI CSCRF, why must Regulated Entities obtain and maintain a Software Bill of Materials (S-BOM) for critical applications?",
		options: [
			"To calculate GST on software licenses",
			"To maintain a transparent inventory of all third-party/open-source libraries and dependencies so zero-day vulnerabilities (like Log4j) can be patched rapidly",
			"To publish proprietary source code publicly",
			"To eliminate VAPT audits",
		],
		correctIndex: 1,
		explanation:
			"S-BOM gives security teams instant visibility into nested open-source/vendor components to mitigate supply-chain cyber risks.",
	},
	{
		id: "sebi-cscrf-104",
		courseId: "sebi-cscrf",
		chapter: 4,
		chapterTitle: "Zero Trust & Access Governance",
		topic: "Principle of Least Privilege & MFA",
		question:
			"Under CSCRF Access Control standards, privileged access to production trading/client databases MUST enforce:",
		options: [
			"Shared generic admin passwords across the IT team",
			"Multi-Factor Authentication (MFA), Privileged Access Management (PAM), session recording, and zero shared/generic admin accounts",
			"Password-only login without rotation",
			"Open public SSH access",
		],
		correctIndex: 1,
		explanation:
			"CSCRF bans shared privileged accounts and mandates MFA, PAM, time-bound elevation, and tamper-evident audit logs.",
	},
	{
		id: "sebi-cscrf-105",
		courseId: "sebi-cscrf",
		chapter: 5,
		chapterTitle: "BCP, DR & Immutable Backups",
		topic: "RTO & RPO Objectives",
		question:
			"In CSCRF Disaster Recovery (DR) testing, Recovery Point Objective (RPO) measures:",
		options: [
			"The maximum tolerable duration of system downtime",
			"The maximum tolerable age of data loss (time gap between last backup/sync and outage)",
			"The annual IT budget",
			"The number of customer complaints",
		],
		correctIndex: 1,
		explanation:
			"RPO = maximum acceptable data loss window; RTO (Recovery Time Objective) = maximum acceptable downtime to restore operations.",
	},
	{
		id: "sebi-cscrf-106",
		courseId: "sebi-cscrf",
		chapter: 6,
		chapterTitle: "Cyber Capability Index (CCI)",
		topic: "CCI Scoring Mandate",
		question:
			"Which categories of SEBI Regulated Entities must undergo periodic Cyber Capability Index (CCI) assessment under CSCRF?",
		options: [
			"Market Infrastructure Institutions (MIIs) and Qualified REs (large brokers, AMCs, KRAs, depositories)",
			"Only individual retail investors",
			"Only mutual fund distributors with 1 client",
			"None — CCI is abolished",
		],
		correctIndex: 0,
		explanation:
			"MIIs and Qualified REs are scored against the Cyber Capability Index (CCI) to benchmark operational cyber resilience.",
	},

	{
		id: "dpdp-bfsi-101",
		courseId: "dpdp-bfsi",
		chapter: 1,
		chapterTitle: "DPDP Act 2023 Core Roles & Scope",
		topic: "Data Fiduciary vs Data Principal",
		question:
			"Under India's Digital Personal Data Protection (DPDP) Act, 2023, when a bank or wealth-tech app collects a customer's PAN and mobile number for onboarding, the customer is the ______ and the bank/platform is the ______:",
		options: [
			"Data Processor; Data Principal",
			"Data Principal; Data Fiduciary",
			"Consent Manager; Data Regulator",
			"Data Controller; Data Subject",
		],
		correctIndex: 1,
		explanation:
			"DPDP Act terminology: Data Principal = individual to whom personal data relates; Data Fiduciary = entity determining purpose and means of processing.",
	},
	{
		id: "dpdp-bfsi-102",
		courseId: "dpdp-bfsi",
		chapter: 2,
		chapterTitle: "Consent Standards & Notice",
		topic: "Valid Consent Criteria (§6)",
		question:
			"Under Section 6 of the DPDP Act 2023, consent obtained from a Data Principal must be:",
		options: [
			"Pre-ticked by default in a 40-page fine print",
			"Free, specific, informed, unconditional, and unambiguous with a clear affirmative action — and as easy to withdraw as it was to give",
			"Irrevocable for 10 years",
			"Bundled with unrelated marketing spam",
		],
		correctIndex: 1,
		explanation:
			"DPDP §6 mandates granular, unbundled, affirmative consent preceded by a clear notice in English or any 8th-Schedule Indian language, with effortless withdrawal.",
	},
	{
		id: "dpdp-bfsi-103",
		courseId: "dpdp-bfsi",
		chapter: 3,
		chapterTitle: "Significant Data Fiduciaries (SDFs)",
		topic: "Additional SDF Obligations (§10)",
		question:
			"A large bank or FinTech platform notified by the Central Government as a Significant Data Fiduciary (SDF) MUST additionally:",
		options: [
			"Appoint a Data Protection Officer (DPO) based in India, appoint an Independent Data Auditor, and conduct periodic Data Protection Impact Assessments (DPIAs)",
			"Delete all customer KYC records every 24 hours",
			"Stop using cloud encryption",
			"Publish all client data publicly",
		],
		correctIndex: 0,
		explanation:
			"Section 10 requires SDFs to appoint an India-based DPO accountable to the Board, engage an independent data auditor, and run DPIAs.",
	},
	{
		id: "dpdp-bfsi-104",
		courseId: "dpdp-bfsi",
		chapter: 4,
		chapterTitle: "Penalties & Data Protection Board",
		topic: "Maximum Statutory Penalty",
		question:
			"What is the maximum financial penalty that the Data Protection Board of India (DPBI) can impose under the DPDP Act 2023 for failing to take reasonable security safeguards to prevent a personal data breach?",
		options: ["₹5 Crore", "₹50 Crore", "Up to ₹250 Crore per instance", "₹10 lakh"],
		correctIndex: 2,
		explanation:
			"The Schedule to DPDP Act prescribes penalties up to ₹250 Crore for security safeguard failures leading to a personal data breach, and up to ₹200 Crore for failing to notify breaches or violating children's data rules.",
	},
	{
		id: "dpdp-bfsi-105",
		courseId: "dpdp-bfsi",
		chapter: 5,
		chapterTitle: "Children's Data & Verifiable Parental Consent",
		topic: "Minors Under Age 18 (§9)",
		question:
			"Under Section 9 of the DPDP Act 2023, before processing personal data of a child (under 18 years of age), a Data Fiduciary must obtain verifiable parental consent and is strictly barred from:",
		options: [
			"Opening a minor's NPS Vatsalya or bank account with guardian consent",
			"Tracking, behavioral monitoring, or targeted advertising directed at children",
			"Storing date of birth",
			"Encrypting minor records",
		],
		correctIndex: 1,
		explanation:
			"DPDP §9 prohibits behavioral tracking, profiling, and targeted advertising aimed at minors under 18.",
	},
	{
		id: "dpdp-bfsi-106",
		courseId: "dpdp-bfsi",
		chapter: 6,
		chapterTitle: "Breach Notification & Statutory Retention",
		topic: "DPDP vs PMLA/SEBI Retention Conflict",
		question:
			"If a customer withdraws DPDP consent and requests data erasure from a SEBI-registered broker, how does the broker balance DPDP erasure with PMLA's mandatory 5-year KYC retention law?",
		options: [
			"Delete all PMLA KYC records immediately",
			"Cease active marketing/non-essential processing immediately, while retaining statutory KYC/transaction records strictly as required by PMLA/SEBI law (lawful retention exemption)",
			"Ignore the customer's withdrawal request completely",
			"Transfer the data to a third-party advertiser",
		],
		correctIndex: 1,
		explanation:
			"DPDP §8(7) explicitly allows retaining personal data where retention is necessary for compliance with any other law in force (such as PMLA 2002 / SEBI / RBI norms).",
	},

	// =========================================================================
	// QUANT, ALGO TRADING, ACTUARIAL & FINTECH ARCHITECTURE
	// =========================================================================
	{
		id: "algo-26-101",
		courseId: "algo-sebi-2026",
		chapter: 1,
		chapterTitle: "SEBI 2025–2026 Retail Algorithmic Trading Framework",
		topic: "Algo ID Tagging & Static IP",
		question:
			"Under SEBI's 2025–2026 Retail Algorithmic Trading framework, what mandatory identifiers must accompany every retail API/algo order routed to Indian stock exchanges?",
		options: [
			"No identification is needed for retail APIs",
			"A unique exchange-assigned Algo ID tagged to every order (for orders above threshold/white-box/black-box algos) and whitelisted static IP / broker OAuth controls",
			"Only the trader's email address",
			"A physical stamp paper",
		],
		correctIndex: 1,
		explanation:
			"SEBI's retail algo circular mandates unique exchange Algo ID tagging for auditability, static IP whitelisting, and broker-level order-per-second (OPS) risk checks.",
	},
	{
		id: "algo-26-102",
		courseId: "algo-sebi-2026",
		chapter: 2,
		chapterTitle: "Backtesting Pitfalls & Statistical Rigor",
		topic: "Look-Ahead & Overfitting Bias",
		question:
			"A Python backtest uses a company's FY2025 audited EPS (published in May 2025) to generate buy signals on April 1, 2025. What fatal backtesting flaw is this?",
		options: [
			"Slippage underestimation",
			"Look-Ahead Bias (using future information unavailable at the historical decision timestamp)",
			"Survivorship bias only",
			"Execution latency",
		],
		correctIndex: 1,
		explanation:
			"Look-ahead bias leaks future data into historical decisions, creating impossibly high backtest Sharpe ratios that collapse in live trading.",
	},
	{
		id: "algo-26-103",
		courseId: "algo-sebi-2026",
		chapter: 3,
		chapterTitle: "Options Greeks & Delta-Neutral Automation",
		topic: "Gamma-Theta Tradeoff",
		question:
			"A systematic options desk runs a delta-neutral short strangle on Nifty 50. Which risk profile accurately describes this position?",
		options: [
			"Positive Gamma, Negative Theta",
			"Negative Gamma, Positive Theta (earns daily time decay in range-bound markets, but suffers accelerating losses on sharp directional gap moves)",
			"Zero Vega and Zero Gamma",
			"Guaranteed risk-free arbitrage",
		],
		correctIndex: 1,
		explanation:
			"Short options collect Positive Theta (time decay) in exchange for bearing Negative Gamma (convexity loss on large moves) and Negative Vega (IV spike risk).",
	},
	{
		id: "algo-26-104",
		courseId: "algo-sebi-2026",
		chapter: 4,
		chapterTitle: "Execution, Slippage & Transaction Costs",
		topic: "Budget 2026 F&O STT Impact on High-Frequency Strategies",
		question:
			"Why do high-frequency intraday Nifty Futures scalping strategies require re-optimization after Budget 2026 raised sell-side Equity Futures STT from 0.02% to 0.05%?",
		options: [
			"Because higher per-trade friction erodes thin gross edge per trade, requiring higher average profit-per-trade or lower turnover",
			"Because STT applies only to delivery trades",
			"Because STT is refunded at year-end",
			"Because Futures margins dropped to zero",
		],
		correctIndex: 0,
		explanation:
			"A 3 bps jump in Futures STT (plus exchange fees, stamp duty, and bid-ask slippage) directly increases break-even alpha per round-trip trade.",
	},
	{
		id: "algo-26-105",
		courseId: "algo-sebi-2026",
		chapter: 5,
		chapterTitle: "Risk Controls & Kill-Switch Architecture",
		topic: "Pre-Trade Risk Checks",
		question:
			"Which automated pre-trade risk controls are essential in a production institutional or retail algo execution engine?",
		options: [
			"Max order value cap, fat-finger price collar, max orders-per-second throttle, daily MTM max-loss kill switch, and position limit check",
			"Disabling all stop-losses",
			"Unlimited leverage on API disconnect",
			"Manual Excel check at 3:30 PM",
		],
		correctIndex: 0,
		explanation:
			"Automated pre-trade collars and an automated daily MTM kill-switch prevent runaway loops or fat-finger errors from wiping out capital.",
	},
	{
		id: "algo-26-106",
		courseId: "algo-sebi-2026",
		chapter: 6,
		chapterTitle: "Walk-Forward Validation & Kelly Criterion",
		topic: "Half-Kelly Sizing",
		question:
			"Why do quantitative portfolio managers typically trade Fractional Kelly (e.g., Half-Kelly) rather than Full Kelly sizing?",
		options: [
			"Full Kelly maximizes long-term geometric growth but produces extreme drawdowns and is highly sensitive to parameter estimation error; Half-Kelly captures ~75% of growth with ~50% of the volatility",
			"Full Kelly always produces negative returns",
			"Half-Kelly guarantees zero drawdowns",
			"SEBI mandates Half-Kelly",
		],
		correctIndex: 0,
		explanation:
			"Over-betting past the true Kelly fraction reduces compound growth and spikes ruin risk; Half-Kelly offers a vastly superior risk-adjusted equity curve.",
	},

	{
		id: "act-acet-101",
		courseId: "actuarial-acet",
		chapter: 1,
		chapterTitle: "Financial Mathematics (CM1 — Force of Interest)",
		topic: "Force of Interest (δ)",
		question:
			"If the effective annual interest rate is i = 8%, what is the equivalent constant annual Force of Interest (δ = ln(1 + i))?",
		options: ["8.00%", "7.696%", "8.329%", "7.400%"],
		correctIndex: 1,
		explanation:
			"δ = ln(1.08) = 0.076961 (≈ 7.696%). Continuous compounding at 7.696% equals annual compounding at 8.00%.",
	},
	{
		id: "act-acet-102",
		courseId: "actuarial-acet",
		chapter: 2,
		chapterTitle: "Survival Models & Life Tables",
		topic: "Conditional Survival Probability",
		question:
			"In standard actuarial notation, if the probability of a life aged 40 surviving 10 years is ₁₀p₄₀ = 0.95 and the probability of a life aged 50 surviving 5 years is ₅p₅₀ = 0.96, what is ₁₅p₄₀?",
		options: ["0.9120", "0.9550", "0.0480", "1.9100"],
		correctIndex: 0,
		explanation:
			"By the multiplication rule of survival probabilities: ₁₅p₄₀ = ₁₀p₄₀ × ₅p₅₀ = 0.95 × 0.96 = 0.9120.",
	},
	{
		id: "act-acet-103",
		courseId: "actuarial-acet",
		chapter: 3,
		chapterTitle: "Probability & Distributions (CS1)",
		topic: "Poisson Claim Frequency",
		question:
			"Claims on a motor portfolio follow a Poisson distribution with mean λ = 4 claims per day. What is the variance of the daily claim count?",
		options: ["2", "4 (for Poisson, Variance = Mean = λ)", "16", "1"],
		correctIndex: 1,
		explanation:
			"A defining property of the Poisson distribution is that E[N] = Var(N) = λ = 4.",
	},
	{
		id: "act-acet-104",
		courseId: "actuarial-acet",
		chapter: 4,
		chapterTitle: "Annuities & Perpetuities",
		topic: "Present Value of Immediate Perpetuity",
		question:
			"What is the Present Value of a level perpetuity paying ₹50,000 at the END of every year forever, discounted at an effective annual rate of 6.25%?",
		options: ["₹6,25,000", "₹8,00,000", "₹8,50,000", "₹10,00,000"],
		correctIndex: 1,
		explanation:
			"PV(perpetuity-immediate) = PMT / i = ₹50,000 / 0.0625 = ₹8,00,000.",
	},
	{
		id: "act-acet-105",
		courseId: "actuarial-acet",
		chapter: 5,
		chapterTitle: "Bayesian Credibility & Bayes Theorem",
		topic: "Posterior Probability",
		question:
			"In actuarial credibility theory (Bühlmann model), as the number of observed policy-years (n) for a corporate group increases toward infinity, the credibility factor Z = n / (n + k) approaches:",
		options: ["0 (100% weight on manual/collective rate)", "1 (100% weight on the group's own historical claims experience)", "0.50", "Infinity"],
		correctIndex: 1,
		explanation:
			"Credibility Premium = Z × Own Experience + (1 − Z) × Collective Manual Rate. As n → ∞, Z → 1.",
	},
	{
		id: "act-acet-106",
		courseId: "actuarial-acet",
		chapter: 6,
		chapterTitle: "Actuarial Control Cycle & Equivalence Principle",
		topic: "Net Premium Equivalence Principle",
		question:
			"Under the Actuarial Equivalence Principle for pricing a life insurance contract, the Net Premium is set such that at policy inception (t = 0):",
		options: [
			"Expected Present Value (EPV) of Future Premiums = EPV of Future Benefits (Expected Present Value of Net Loss = 0)",
			"Total undiscounted premiums equal Sum Assured",
			"Expenses are doubled",
			"Surrender value equals 100% of premium",
		],
		correctIndex: 0,
		explanation:
			"Equivalence Principle sets E[L_0] = EPV(Benefits) − EPV(Net Premiums) = 0 (Gross Premium adds EPV of expenses and profit margin).",
	},

	{
		id: "fintech-in-101",
		courseId: "fintech-india-arch",
		chapter: 1,
		chapterTitle: "Account Aggregator (AA) Ecosystem",
		topic: "FIP, FIU & Data-Blind Architecture",
		question:
			"In RBI's Account Aggregator (AA) framework (Sahamati / ReBIT specs), what does 'Data-Blind' mean for the Account Aggregator (NBFC-AA)?",
		options: [
			"The AA stores customer bank statements permanently in plain text",
			"Data flows end-to-end encrypted from Financial Information Provider (FIP) to Financial Information User (FIU) based on explicit customer consent — the AA CANNOT read or store the financial data",
			"Customers cannot see their own data",
			"AAs can lend money directly",
		],
		correctIndex: 1,
		explanation:
			"NBFC-AAs are strictly consent brokers; end-to-end encryption ensures AAs remain completely data-blind and cannot read, store, or monetize financial data.",
	},
	{
		id: "fintech-in-102",
		courseId: "fintech-india-arch",
		chapter: 2,
		chapterTitle: "RBI Digital Lending Guidelines",
		topic: "Direct Bank-to-Borrower Disbursal & FLDG Cap",
		question:
			"Under RBI's Digital Lending Guidelines (2022–2025), how must loan disbursements and repayments flow, and what is the maximum First Loss Default Guarantee (FLDG / DLG) cap a Lending Service Provider (LSP) can offer?",
		options: [
			"Disbursal & repayment MUST flow directly between the Regulated Entity (Bank/NBFC) and borrower's bank account (no LSP pool account); DLG capped at 5% of loan portfolio",
			"LSPs can route funds via their own wallet with 100% FLDG",
			"DLG capped at 25%",
			"Borrowers repay into the app's corporate account",
		],
		correctIndex: 0,
		explanation:
			"RBI banned LSP pass-through pool accounts (requiring direct RE ↔ Borrower fund flow) and capped Default Loss Guarantee (DLG) at 5% of the loan portfolio.",
	},
	{
		id: "fintech-in-103",
		courseId: "fintech-india-arch",
		chapter: 3,
		chapterTitle: "UPI, NPCI & Payment Aggregators",
		topic: "UPI Credit Line & AutoPay",
		question:
			"Which NPCI rail enables regulated Indian banks to offer pre-sanctioned revolving credit lines directly linked to a customer's UPI handle for merchant QR payments?",
		options: ["IMPS only", "Credit Line on UPI", "NEFT batch", "CTS Cheque Truncation"],
		correctIndex: 1,
		explanation:
			"RBI & NPCI launched Credit Line on UPI so customers can draw pre-sanctioned bank credit lines seamlessly at millions of UPI merchant QRs.",
	},
	{
		id: "fintech-in-104",
		courseId: "fintech-india-arch",
		chapter: 4,
		chapterTitle: "ONDC Financial Services & OCEN",
		topic: "Open Network Architecture",
		question:
			"In ONDC Financial Services (using Beckn protocol), how do Buyer Apps (distribution platforms) connect with Seller Apps (Lenders / Insurers / AMCs)?",
		options: [
			"Via bespoke one-to-one proprietary APIs for each lender",
			"Through standardized open-protocol discovery, search, select, init, and confirm APIs enabling interoperable multi-lender/insurer distribution without bilateral lock-in",
			"Via physical paper applications",
			"Only through a single monopoly aggregator",
		],
		correctIndex: 1,
		explanation:
			"ONDC unbundles financial distribution using open Beckn APIs so any compliant Buyer App can interoperate with all onboarded Lenders, Insurers, and AMCs.",
	},
	{
		id: "fintech-in-105",
		courseId: "fintech-india-arch",
		chapter: 5,
		chapterTitle: "RBI Payment Aggregator (PA) & Escrow",
		topic: "PA Net Worth & Escrow Mandate",
		question:
			"Under RBI's Payment Aggregator (PA) Guidelines, merchant settlement funds collected by a non-bank PA MUST be held in:",
		options: [
			"The PA's operating current account",
			"A dedicated Escrow Account maintained with a Scheduled Commercial Bank, strictly segregated from the PA's own working capital",
			"Liquid equity mutual funds",
			"A cryptocurrency wallet",
		],
		correctIndex: 1,
		explanation:
			"Non-bank PAs must ring-fence merchant funds in an RBI-mandated Escrow Account with a Scheduled Commercial Bank and maintain ₹15 Cr (rising to ₹25 Cr) minimum net worth.",
	},
	{
		id: "fintech-in-106",
		courseId: "fintech-india-arch",
		chapter: 6,
		chapterTitle: "Central Bank Digital Currency (e₹)",
		topic: "Wholesale vs Retail CBDC",
		question:
			"In RBI's Central Bank Digital Currency (e₹ / Digital Rupee) architecture, what is the key distinction between e₹-R (Retail) and e₹-W (Wholesale)?",
		options: [
			"e₹-R is a direct sovereign liability of RBI for P2P/P2M retail transactions (programmable, offline-capable), whereas e₹-W is restricted to interbank G-Sec / call-money settlement",
			"e₹-R is issued by private startups",
			"e₹-W is for grocery shopping",
			"Both pay 8% interest",
		],
		correctIndex: 0,
		explanation:
			"e₹-R is legal tender for retail citizens/merchants distributed via banks/non-banks, while e₹-W streamlines interbank wholesale settlement.",
	},

	// =========================================================================
	// RETAIL B2C FUNNELS: SEBI INVESTOR, ITR & CAPITAL GAINS, RETAIL FIXED INCOME
	// =========================================================================
	{
		id: "sebi-inv-101",
		courseId: "sebi-investor-cert",
		chapter: 1,
		chapterTitle: "Financial Goal Setting & Compounding",
		topic: "Rule of 72",
		question:
			"Using the Rule of 72, approximately how many years does it take for an investment earning 12% p.a. compounded annually to double in value?",
		options: ["4 years", "6 years", "8 years", "12 years"],
		correctIndex: 1,
		explanation:
			"Years to double ≈ 72 / Return(%) = 72 / 12 = 6 years.",
	},
	{
		id: "sebi-inv-102",
		courseId: "sebi-investor-cert",
		chapter: 2,
		chapterTitle: "Safe Investing & Fraud Prevention",
		topic: "Verifying SEBI Registration",
		question:
			"Before paying advisory fees or transferring money to an investment adviser or stock broker discovered on social media, what is the FIRST safety check a retail investor must perform?",
		options: [
			"Check their Instagram follower count",
			"Verify their SEBI Registration Number on sebi.gov.in AND verify payment goes only to a registered entity / CeFCoM / valid '@valid' SEBI UPI handle",
			"Transfer money to a personal savings account for fast returns",
			"Trust screenshots of past profits",
		],
		correctIndex: 1,
		explanation:
			"Always verify SEBI registration on sebi.gov.in and never transfer investment funds to unregistered personal accounts or assured-return Telegram groups.",
	},
	{
		id: "sebi-inv-103",
		courseId: "sebi-investor-cert",
		chapter: 3,
		chapterTitle: "Demat, ASBA & IPO Investing",
		topic: "ASBA Mechanism in IPOs",
		question:
			"How does ASBA (Application Supported by Blocked Amount) protect retail investors applying for an IPO?",
		options: [
			"Money is debited immediately to the broker's account",
			"Application funds remain blocked in the investor's own bank account (continuing to earn savings interest) and are debited ONLY to the extent shares are actually allotted",
			"ASBA guarantees 100% IPO allotment",
			"ASBA eliminates capital gains tax",
		],
		correctIndex: 1,
		explanation:
			"ASBA (via bank netbanking or UPI mandate) keeps money safely in the investor's own bank account until allotment, preventing refund delays or misuse.",
	},
	{
		id: "sebi-inv-104",
		courseId: "sebi-investor-cert",
		chapter: 4,
		chapterTitle: "Mutual Funds & Riskometer",
		topic: "SEBI Riskometer 6 Levels",
		question:
			"SEBI's mandatory Mutual Fund Riskometer displays scheme risk across how many standardized levels (from Low to Very High)?",
		options: ["3 levels", "6 levels (Low, Low to Moderate, Moderate, Moderately High, High, Very High)", "10 levels", "2 levels"],
		correctIndex: 1,
		explanation:
			"SEBI's 6-level Riskometer is reviewed monthly and printed on every SID, KIM, and factsheet so investors can match scheme risk to their risk appetite.",
	},
	{
		id: "sebi-inv-105",
		courseId: "sebi-investor-cert",
		chapter: 5,
		chapterTitle: "Investor Grievance Redressal",
		topic: "SCORES 2.0 & SMART ODR",
		question:
			"If a retail investor has an unresolved complaint against a listed company, broker, or AMC, which official SEBI portal should they lodge it on?",
		options: ["SCORES 2.0 (followed by SMART ODR if unsatisfied)", "Personal email to NSE CEO", "Social media poll", "Local municipality"],
		correctIndex: 0,
		explanation:
			"SCORES 2.0 (SEBI Complaints Redress System) provides automated routing and time-bound tracking, escalating to SMART ODR if needed.",
	},
	{
		id: "sebi-inv-106",
		courseId: "sebi-investor-cert",
		chapter: 6,
		chapterTitle: "Diversification & Asset Allocation",
		topic: "Why Diversification Works",
		question:
			"Combining imperfectly correlated asset classes (such as Indian Equities, G-Sec/Debt Funds, and Gold ETFs) primarily reduces:",
		options: [
			"Unsystematic (company/sector-specific) risk and overall portfolio drawdown volatility",
			"Inflation to zero",
			"Expense ratios to zero",
			"All systematic market risk completely",
		],
		correctIndex: 0,
		explanation:
			"Diversification eliminates unsystematic risk and smooths drawdowns when correlations are below +1, though systematic macro risk cannot be diversified away completely.",
	},

	{
		id: "itr-cg-101",
		courseId: "itr-capital-gains",
		chapter: 1,
		chapterTitle: "Choosing the Right ITR Form (ITR-1, ITR-2, ITR-3)",
		topic: "ITR Form Selection for Equity & F&O",
		question:
			"A salaried individual earned ₹18 lakh salary, ₹2.5 lakh equity LTCG from mutual funds, AND traded NSE Nifty Options (F&O) during the financial year. Which ITR form MUST they file?",
		options: ["ITR-1 (Sahaj)", "ITR-2", "ITR-3 (mandatory whenever Non-Speculative Business Income like F&O is present)", "ITR-4 (Sugam)"],
		correctIndex: 2,
		explanation:
			"ITR-1 allows only limited §112A LTCG up to ₹1.25L (with no loss carry-forward); ITR-2 covers capital gains without business income; ITR-3 is mandatory for F&O / intraday trading business income.",
	},
	{
		id: "itr-cg-102",
		courseId: "itr-capital-gains",
		chapter: 2,
		chapterTitle: "AIS, TIS & Form 26AS Reconciliation",
		topic: "Annual Information Statement (AIS)",
		question:
			"Before submitting an Income Tax Return on incometax.gov.in, why must taxpayers reconcile broker P&L statements against AIS (Annual Information Statement)?",
		options: [
			"AIS is optional and ignored by CPC",
			"Because depositories, RTAs, banks, and brokers report dividends, SFT equity/MF sales, and interest directly to AIS — mismatches trigger automated §143(1) defective/demand notices",
			"AIS automatically pays your tax",
			"AIS shows only salary",
		],
		correctIndex: 1,
		explanation:
			"CPC Bengaluru cross-validates ITR disclosures against AIS/TIS/26AS; reconciling dividends, savings/FD interest, and SFT securities sales prevents automated tax notices.",
	},
	{
		id: "itr-cg-103",
		courseId: "itr-capital-gains",
		chapter: 3,
		chapterTitle: "Advance Tax & Interest (§234B / §234C)",
		topic: "Advance Tax Threshold & Capital Gains Relief",
		question:
			"When does a taxpayer become liable to pay quarterly Advance Tax (15%/45%/75%/100% by Jun 15, Sep 15, Dec 15, Mar 15)?",
		options: [
			"When estimated net tax payable (after TDS) for the FY is ₹10,000 or more (senior citizens ≥60 without business income are exempt)",
			"Only if income exceeds ₹1 Crore",
			"Only for corporate companies",
			"Never for capital gains",
		],
		correctIndex: 0,
		explanation:
			"Under §208, net tax liability ≥ ₹10,000 triggers Advance Tax; under §234C proviso, unanticipated capital gains can be paid in the remaining installments after the gain occurs without retroactive interest.",
	},
	{
		id: "itr-cg-104",
		courseId: "itr-capital-gains",
		chapter: 4,
		chapterTitle: "Carry Forward of Losses & Due Date (§139(1))",
		topic: "Belated Return Loss Forfeiture (§80)",
		question:
			"An investor incurs a ₹3 lakh Short-Term Capital Loss in FY 2026–27 but misses the July 31 original due date and files a Belated Return on October 15. Can they carry forward this ₹3 lakh capital loss for 8 years?",
		options: [
			"Yes, without restriction",
			"No — under Sections 80 & 139(3), capital losses and business/F&O losses CANNOT be carried forward if the ITR is filed after the §139(1) due date (only House Property loss & unabsorbed depreciation can)",
			"Yes, by paying a ₹1,000 late fee",
			"Only 50% can be carried forward",
		],
		correctIndex: 1,
		explanation:
			"Filing on or before the §139(1) due date is strictly mandatory to carry forward Capital Losses and F&O/Business Losses.",
	},
	{
		id: "itr-cg-105",
		courseId: "itr-capital-gains",
		chapter: 5,
		chapterTitle: "Foreign Assets (Schedule FA) & US Stocks",
		topic: "Schedule FA Black Money Act Penalty",
		question:
			"An Indian Resident (ROR) holds ₹2 lakh worth of Apple/Microsoft shares (or employer RSUs/ESPP) in a US brokerage account. What is mandatory in their ITR?",
		options: [
			"Nothing, if no shares were sold during the year",
			"Mandatory disclosure in Schedule FA (Foreign Assets) and Schedule FSI — non-disclosure attracts a steep ₹10 lakh penalty under the Black Money Act",
			"Disclose only if holdings exceed ₹1 Crore",
			"File ITR-1 only",
		],
		correctIndex: 1,
		explanation:
			"Every Resident and Ordinarily Resident (ROR) holding foreign stocks, RSUs, or bank accounts must file ITR-2/3 and report them in Schedule FA (calendar year basis), even with zero sales.",
	},
	{
		id: "itr-cg-106",
		courseId: "itr-capital-gains",
		chapter: 6,
		chapterTitle: "Grandfathering (§112A) & FIFO Rule",
		topic: "FIFO Cost Basis for Demat Shares",
		question:
			"When an investor buys 100 shares of a company in 2022, 100 more in 2025, and sells 100 shares in 2026 from the same demat account, which lot is deemed sold first under Section 45(2A)?",
		options: [
			"LIFO (2025 lot)",
			"FIFO (First-In, First-Out — the 2022 lot is deemed sold first)",
			"Weighted Average Cost",
			"Investor can pick either lot",
		],
		correctIndex: 1,
		explanation:
			"Under §45(2A) and CBDT Circular 768, dematerialized securities strictly follow the FIFO method per demat account.",
	},

	{
		id: "ret-fi-101",
		courseId: "retail-fixed-income",
		chapter: 1,
		chapterTitle: "Direct Bonds & OBPP Platforms",
		topic: "SEBI OBPP Minimum Face Value (₹10,000)",
		question:
			"To boost retail participation in corporate bonds through SEBI-registered Online Bond Platform Providers (OBPPs), SEBI reduced the minimum face value of privately placed listed NCDs from ₹1 lakh to:",
		options: ["₹1,000", "₹10,000 (where an issuer appoints a Merchant Banker)", "₹50,000", "₹10 lakh"],
		correctIndex: 1,
		explanation:
			"SEBI's 2024 reform lowered minimum NCD ticket size from ₹1 lakh to ₹10,000 (with Merchant Banker oversight), opening high-grade corporate bonds to retail investors.",
	},
	{
		id: "ret-fi-102",
		courseId: "retail-fixed-income",
		chapter: 2,
		chapterTitle: "RBI Retail Direct & G-Secs",
		topic: "Zero-Commission G-Sec Investing",
		question:
			"Through the RBI Retail Direct portal, retail investors can invest directly in Government of India Treasury Bills, G-Secs, SDLs, and Floating Rate Savings Bonds with:",
		options: [
			"2% annual management fee",
			"Zero account opening fee, zero brokerage, and sovereign credit backing",
			"Minimum ₹10 lakh ticket size",
			"Mandatory equity demat linkage",
		],
		correctIndex: 1,
		explanation:
			"RBI Retail Direct gives individual investors direct, zero-fee access to primary auctions and NDS-OM secondary markets for sovereign securities (minimum ₹10,000).",
	},
	{
		id: "ret-fi-103",
		courseId: "retail-fixed-income",
		chapter: 3,
		chapterTitle: "Credit Rating & Senior Secured vs Unsecured",
		topic: "Yield Spread vs Credit Risk",
		question:
			"A 3-year AAA PSU bond yields 7.35% while a 3-year BBB+ NBFC unsecured bond yields 11.20%. What does the 385 bps yield spread primarily compensate the investor for?",
		options: [
			"Higher probability of default, lower recovery rate (unsecured), and lower secondary market liquidity",
			"Guaranteed risk-free extra return",
			"Tax-free status",
			"Higher sovereign guarantee",
		],
		correctIndex: 0,
		explanation:
			"Credit spread compensates for default risk, subordination (unsecured vs senior secured), and illiquidity — never chase headline yield without evaluating credit quality.",
	},
	{
		id: "ret-fi-104",
		courseId: "retail-fixed-income",
		chapter: 4,
		chapterTitle: "Sovereign Gold Bonds (SGBs) & Gold ETFs",
		topic: "SGB Maturity Tax Exemption",
		question:
			"What unique tax advantage do Sovereign Gold Bonds (SGBs) held by an individual until final 8-year redemption with RBI enjoy?",
		options: [
			"Annual 2.5% interest is tax-free",
			"Capital gains on redemption at maturity are 100% EXEMPT from tax under Section 47(viic) (while the 2.5% semi-annual interest is taxable at slab)",
			"100% deduction under §80C",
			"Zero GST on jewelry",
		],
		correctIndex: 1,
		explanation:
			"SGB redemption gain at maturity (including secondary-market purchases held to maturity) is fully tax-exempt for individuals, though the 2.5% coupon is taxable.",
	},
	{
		id: "ret-fi-105",
		courseId: "retail-fixed-income",
		chapter: 5,
		chapterTitle: "REITs, InvITs & Yield Taxation",
		topic: "REIT Distribution Components",
		question:
			"Cash distributions paid by Indian REITs and InvITs to unitholders are typically split into Interest, Dividend, and Repayment of SPV Debt (Amortization). Which component is generally TAX-FREE in the hands of unitholders if the SPV did NOT opt for the §115BAA concessional regime?",
		options: ["Interest income", "Dividend component (from non-§115BAA SPVs)", "Short-term trading profit", "All interest is tax-free"],
		correctIndex: 1,
		explanation:
			"Interest from REITs/InvITs is taxable at slab; dividends from SPVs that haven't opted for §115BAA are tax-exempt to unitholders; debt repayment reduces cost basis under §56(2)(xii).",
	},
	{
		id: "ret-fi-106",
		courseId: "retail-fixed-income",
		chapter: 6,
		chapterTitle: "Bond Laddering & Reinvestment Risk",
		topic: "Bond Ladder Strategy",
		question:
			"How does building a 5-year Bond Ladder (maturities staggered equally across Years 1, 2, 3, 4, and 5) help a retired income investor?",
		options: [
			"It eliminates all credit risk",
			"It balances interest-rate risk and reinvestment risk while providing predictable annual liquidity as each rung matures",
			"It doubles the coupon rate",
			"It avoids TDS completely",
		],
		correctIndex: 1,
		explanation:
			"Bond laddering averages out interest-rate cycles: if rates rise, maturing rungs reinvest higher; if rates fall, longer rungs lock in higher coupons.",
	},

	// =========================================================================
	// GLOBAL LADDER UPGRADES: CAIA® LEVEL 2 & CMT® LEVEL 2/3
	// =========================================================================
	{
		id: "caia-l2-101",
		courseId: "caia-l2",
		chapter: 1,
		chapterTitle: "Institutional Asset Allocation & Endowment Model",
		topic: "Swensen / Yale Endowment Model",
		question:
			"What is the defining investment philosophy of the Yale / Endowment Model for perpetual institutional portfolios?",
		options: [
			"Holding 80% in short-term Treasury Bills",
			"Heavy allocation to illiquid alternative assets (Private Equity, VC, Real Assets, Absolute Return) to harvest the long-horizon Illiquidity Premium and active manager dispersion",
			"100% passive S&P 500 indexing",
			"Zero equity exposure",
		],
		correctIndex: 1,
		explanation:
			"Endowments with infinite horizons can tolerate illiquidity to capture higher alpha dispersion and illiquidity premia in private markets.",
	},
	{
		id: "caia-l2-102",
		courseId: "caia-l2",
		chapter: 2,
		chapterTitle: "Private Markets Due Diligence & Co-Investing",
		topic: "Public Market Equivalent (PME)",
		question:
			"Why do Limited Partners use Kaplan-Schoar Public Market Equivalent (KS-PME) alongside IRR when benchmarking a Private Equity fund?",
		options: [
			"Because IRR is sensitive to early cash-flow timing and subscription credit lines, whereas KS-PME > 1.0 directly shows whether PE cash flows outperformed an equivalent investment in a public index",
			"Because IRR cannot be computed in Excel",
			"Because KS-PME ignores capital calls",
			"Because PME is always higher than IRR",
		],
		correctIndex: 0,
		explanation:
			"KS-PME discounts PE distributions and calls by public index returns; PME > 1.0 confirms true net outperformance over public equities.",
	},
	{
		id: "caia-l2-103",
		courseId: "caia-l2",
		chapter: 3,
		chapterTitle: "Volatility, Tail Risk & Portable Alpha",
		topic: "Portable Alpha Construction",
		question:
			"To build a Portable Alpha strategy delivering S&P 500 / Nifty 50 beta plus market-neutral hedge fund alpha, an institution combines:",
		options: [
			"100% cash deposits only",
			"Index Futures (requiring small margin for 100% equity beta exposure) + Market-Neutral Alpha sleeve funded by the remaining collateral",
			"Long-only small-cap stocks",
			"Short index futures + short bonds",
		],
		correctIndex: 1,
		explanation:
			"Portable alpha separates beta (obtained cheaply via index futures/swaps) from uncorrelated alpha (market-neutral hedge fund), transporting alpha onto the desired benchmark.",
	},
	{
		id: "caia-l2-104",
		courseId: "caia-l2",
		chapter: 4,
		chapterTitle: "Operational Due Diligence (ODD)",
		topic: "Independent Fund Administrator",
		question:
			"In Hedge Fund Operational Due Diligence (ODD), which governance red flag poses the highest risk of Madoff-style fraud?",
		options: [
			"Use of a Tier-1 independent Fund Administrator and Big-4 auditor",
			"Self-custody / related-party broker-dealer acting as custodian with no independent third-party NAV verification",
			"Monthly investor letters",
			"High-water mark fee structure",
		],
		correctIndex: 1,
		explanation:
			"Independent custody and third-party Fund Administration (verifying cash & positions directly with prime brokers) are non-negotiable ODD safeguards.",
	},
	{
		id: "caia-l2-105",
		courseId: "caia-l2",
		chapter: 5,
		chapterTitle: "Risk Parity & Factor Investing",
		topic: "Equal Risk Contribution (Risk Parity)",
		question:
			"Why does a traditional 60/40 Equity/Bond portfolio fail Risk Parity, and how does a Risk Parity fund correct it?",
		options: [
			"Equities drive ~90% of 60/40 total risk; Risk Parity equalizes marginal risk contribution across asset classes by modestly levering lower-volatility bonds/inflation assets",
			"Bonds drive 95% of 60/40 risk",
			"Risk Parity holds 100% equities",
			"Risk Parity prohibits leverage",
		],
		correctIndex: 0,
		explanation:
			"Because equity volatility is ~3× bond volatility, 60/40 is equity-risk concentrated; Risk Parity balances risk budgets across growth, inflation, and rate regimes.",
	},
	{
		id: "caia-l2-106",
		courseId: "caia-l2",
		chapter: 6,
		chapterTitle: "Private Credit & Direct Lending",
		topic: "Floating-Rate Senior Secured Advantage",
		question:
			"Why did institutional Private Credit (Senior Secured Direct Lending) outperform long-duration investment-grade bonds during the 2022–2024 global interest rate hiking cycle?",
		options: [
			"Because direct loans are predominantly floating-rate (SOFR/benchmark + spread), so coupon income rose automatically with policy rates while keeping duration near zero",
			"Because private credit has zero default risk",
			"Because private credit is 30-year fixed rate",
			"Because central banks guaranteed all private loans",
		],
		correctIndex: 0,
		explanation:
			"Floating-rate senior secured loans carry minimal duration risk and pass rate hikes directly through to investor yield.",
	},

	{
		id: "cmt-l2-101",
		courseId: "cmt-l2",
		chapter: 1,
		chapterTitle: "System Design & Statistical Testing (CMT L2)",
		topic: "Walk-Forward Optimization",
		question:
			"In CMT Level 2 systematic trading design, what is the primary advantage of Walk-Forward Analysis over a single in-sample parameter optimization?",
		options: [
			"It guarantees 100% winning trades",
			"It repeatedly optimizes on rolling historical windows and tests on unseen out-of-sample data, exposing curve-fitting and regime decay",
			"It eliminates brokerage fees",
			"It removes the need for stop-losses",
		],
		correctIndex: 1,
		explanation:
			"Walk-forward validation tests whether optimized rules actually generalize to unseen future regimes rather than memorizing past noise.",
	},
	{
		id: "cmt-l2-102",
		courseId: "cmt-l2",
		chapter: 2,
		chapterTitle: "Intermarket Analysis (Murphy Framework)",
		topic: "Bonds → Equities → Commodities Sequence",
		question:
			"In John Murphy's classical Intermarket business-cycle sequence, which asset class typically peaks and turns DOWN first as late-cycle inflation accelerates?",
		options: [
			"Commodities",
			"Bond Prices (as yields rise on inflation fears), followed later by Equities, and finally Commodities",
			"Gold",
			"Cash",
		],
		correctIndex: 1,
		explanation:
			"Rising inflation pushes yields up (Bond prices top first), tightening financial conditions until Equities peak, and Commodities peak last as recession cools demand.",
	},
	{
		id: "cmt-l2-103",
		courseId: "cmt-l2",
		chapter: 3,
		chapterTitle: "Volatility & Implied vs Realized Vol",
		topic: "Volatility Risk Premium (VRP)",
		question:
			"Empirically, Implied Volatility (e.g., India VIX) trades ABOVE subsequent Realized Volatility approximately 80% of the time. This persistent spread is known as:",
		options: [
			"Put-Call Parity violation",
			"Volatility Risk Premium (compensation demanded by option sellers for bearing jump/tail crash risk)",
			"Zero-beta anomaly",
			"Dividend yield spread",
		],
		correctIndex: 1,
		explanation:
			"Institutional hedgers pay up for downside crash insurance, keeping Implied Volatility systematically above average Realized Volatility.",
	},
	{
		id: "cmt-l2-104",
		courseId: "cmt-l2",
		chapter: 4,
		chapterTitle: "Portfolio Risk & Drawdown Control (CMT L3)",
		topic: "Calmar Ratio",
		question:
			"A trend-following CTA strategy delivers 18% CAGR with a Maximum Peak-to-Trough Drawdown of 12%. What is its Calmar Ratio?",
		options: ["0.67", "1.50 (CAGR 18% / Max Drawdown 12%)", "6.00", "2.16"],
		correctIndex: 1,
		explanation:
			"Calmar Ratio = Compound Annualized Return / |Maximum Drawdown| = 18% / 12% = 1.50.",
	},
	{
		id: "cmt-l2-105",
		courseId: "cmt-l2",
		chapter: 5,
		chapterTitle: "Behavioral Finance & Adaptive Markets",
		topic: "Momentum Crash Dynamics",
		question:
			"When do cross-sectional equity Momentum strategies historically suffer their sharpest drawdowns ('Momentum Crashes')?",
		options: [
			"During steady bull markets",
			"During sharp V-shaped bear-market reversals when previously beaten-down high-beta losers rebound violently while defensive prior winners lag",
			"When volatility is near zero",
			"During low-volume holidays",
		],
		correctIndex: 1,
		explanation:
			"At bear-market bottoms, momentum portfolios are long low-beta defensives and short high-beta cyclicals, causing violent whipsaw losses on sudden V-shaped rebounds.",
	},
	{
		id: "cmt-l2-106",
		courseId: "cmt-l2",
		chapter: 6,
		chapterTitle: "Point & Figure and Relative Rotation Graphs (RRG)",
		topic: "RRG 4-Quadrant Clockwise Rotation",
		question:
			"On Julius de Kempenaer's Relative Rotation Graph (RRG), sectors typically rotate clockwise through which sequence of quadrants?",
		options: [
			"Leading → Weakening → Lagging → Improving → Leading",
			"Leading → Lagging → Improving → Weakening",
			"Randomly with no momentum axis",
			"Improving → Lagging → Leading",
		],
		correctIndex: 0,
		explanation:
			"RRG plots JdK RS-Ratio (trend) vs JdK RS-Momentum: sectors naturally rotate clockwise from Leading → Weakening → Lagging → Improving.",
	},
];
