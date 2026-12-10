/**
 * FintekPro Academy — Original Global Designation LOS Question Bank
 *
 * 100% original, FintekPro-authored conceptual & numerical exam-prep questions aligned
 * to publicly published Learning Outcome Statements (LOS) and Indian regulatory context:
 * - CFP® India (cfp-india): 24 original MCQs across all 4 FPSB India specialist pathways
 * - FRM® Part 1 (frm-part1): 24 original MCQs across all 4 GARP Part 1 books
 * - CFA® Level 1 (cfa-l1): 10 original preview MCQs across top-weighted Level 1 topics
 *
 * Trademark Compliance (BRAND-POLICY v1.0):
 * Original instructional items only; zero reproduction of official FPSB, GARP, or CFA Institute items.
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const ACADEMY_GLOBAL_QUESTION_BANK: NismPracticeQuestion[] = [
	// =========================================================================
	// CFP® INDIA (cfp-india) — 24 Original MCQs across Modules 1–4
	// =========================================================================
	{
		id: "cfp-in-101",
		courseId: "cfp-india",
		chapter: 1,
		chapterTitle: "CFP-1: Investment Planning Specialist",
		topic: "Fisher Exact Real Return",
		question:
			"An Indian equity portfolio earns a nominal return of 13.40% p.a. while CPI inflation averages 5.00% p.a. Using the exact Fisher equation, what is the portfolio's real rate of return?",
		options: ["8.40%", "8.00%", "7.85%", "8.82%"],
		correctIndex: 1,
		explanation:
			"Exact Fisher Equation: r_real = (1 + r_nom)/(1 + i) − 1 = 1.1340 / 1.0500 − 1 = 1.0800 − 1 = 8.00%. The simple subtraction (8.40%) overstates real return by 40 bps.",
	},
	{
		id: "cfp-in-102",
		courseId: "cfp-india",
		chapter: 1,
		chapterTitle: "CFP-1: Investment Planning Specialist",
		topic: "CAPM & Jensen's Alpha",
		question:
			"A large-cap fund delivers 15.6% return with β = 1.20. If the 10-year G-Sec risk-free rate is 7.0% and Nifty 50 returned 13.5%, what is the fund's Jensen's Alpha?",
		options: ["+0.80%", "+2.10%", "−0.40%", "+1.20%"],
		correctIndex: 0,
		explanation:
			"CAPM E(R) = Rf + β(Rm − Rf) = 7.0% + 1.20 × (13.5% − 7.0%) = 7.0% + 7.8% = 14.8%. Jensen's Alpha = Actual 15.6% − 14.8% = +0.80%.",
	},
	{
		id: "cfp-in-103",
		courseId: "cfp-india",
		chapter: 1,
		chapterTitle: "CFP-1: Investment Planning Specialist",
		topic: "SIP Goal Funding (Annuity Due vs Ordinary)",
		question:
			"Why does investing ₹25,000 at the BEGINNING of every month (Annuity Due) accumulate a larger corpus over 15 years at 12% p.a. than investing at the END of every month (Ordinary Annuity)?",
		options: [
			"Because Annuity Due avoids Securities Transaction Tax (STT)",
			"Because every installment compounds for one additional monthly period (factor multiplied by 1 + r)",
			"Because Ordinary Annuity deducts exit load on every installment",
			"Because SEBI mandates higher NAV for month-start SIPs",
		],
		correctIndex: 1,
		explanation:
			"In an Annuity Due, each cash flow occurs at the start of the period rather than the end, earning one extra compounding period: FV_due = FV_ordinary × (1 + r).",
	},
	{
		id: "cfp-in-104",
		courseId: "cfp-india",
		chapter: 1,
		chapterTitle: "CFP-1: Investment Planning Specialist",
		topic: "Two-Asset Portfolio Variance",
		question:
			"A client allocates 60% to Indian Equities (σ = 18%) and 40% to Short-Duration Debt (σ = 4%). If the correlation coefficient ρ between them is 0.00, what is the portfolio standard deviation?",
		options: ["12.40%", "10.92%", "11.55%", "14.00%"],
		correctIndex: 1,
		explanation:
			"When ρ = 0, σ_p = √[(0.60 × 18%)² + (0.40 × 4%)²] = √[116.64 + 2.56] = √119.20 = 10.918% ≈ 10.92%, demonstrating pure diversification benefit below the 12.40% weighted average.",
	},
	{
		id: "cfp-in-105",
		courseId: "cfp-india",
		chapter: 1,
		chapterTitle: "CFP-1: Investment Planning Specialist",
		topic: "SEBI MF-SIF Minimum Investment",
		question:
			"Under SEBI's Specialized Investment Fund (SIF) framework covered in 2026 wealth advisory, what is the minimum PAN-level investment threshold for a non-accredited HNI investor?",
		options: ["₹5 lakh", "₹10 lakh", "₹50 lakh", "₹1 crore"],
		correctIndex: 1,
		explanation:
			"SEBI SIF requires a minimum investment of ₹10 lakh at the investor PAN level across SIF strategies (exempt for Accredited Investors), sitting neatly between Mutual Funds and ₹50 lakh PMS.",
	},
	{
		id: "cfp-in-106",
		courseId: "cfp-india",
		chapter: 1,
		chapterTitle: "CFP-1: Investment Planning Specialist",
		topic: "Sharpe vs Treynor Ratio",
		question:
			"When evaluating a client's ONLY equity fund that constitutes their entire investable wealth (not yet well-diversified), which risk-adjusted metric is most appropriate?",
		options: [
			"Treynor Ratio, because it isolates systematic risk (β)",
			"Sharpe Ratio, because it penalizes total risk (σ) including unsystematic risk",
			"R-squared alone",
			"Price-to-Book ratio",
		],
		correctIndex: 1,
		explanation:
			"Sharpe Ratio = (Rp − Rf)/σp evaluates return per unit of TOTAL risk (systematic + unsystematic), making it the right metric for concentrated or stand-alone portfolios.",
	},
	{
		id: "cfp-in-201",
		courseId: "cfp-india",
		chapter: 2,
		chapterTitle: "CFP-2: Retirement & Tax Planning (Budget 2026)",
		topic: "New Tax Regime Rebate (§87A)",
		question:
			"Under the revised New Tax Regime slabs effective FY 2025–26 / 2026–27, a salaried resident individual earning ₹12.75 lakh normal salary income (claiming ₹75,000 standard deduction) pays how much regular income tax?",
		options: ["₹60,000 + cess", "₹0 (full §87A rebate on ₹12 lakh taxable normal income)", "₹30,000 + cess", "₹90,000 + cess"],
		correctIndex: 1,
		explanation:
			"With ₹75,000 standard deduction, taxable normal salary is ₹12.00 lakh, qualifying for the expanded §87A rebate (normal income up to ₹12 lakh yields zero regular tax; special-rate capital gains remain excluded from §87A rebate).",
	},
	{
		id: "cfp-in-202",
		courseId: "cfp-india",
		chapter: 2,
		chapterTitle: "CFP-2: Retirement & Tax Planning (Budget 2026)",
		topic: "Equity LTCG (§112A)",
		question:
			"An investor redeems listed Indian equity mutual funds held for 18 months realizing ₹3,25,000 in LTCG during FY 2026–27. Ignoring surcharge and cess, what is the §112A tax payable?",
		options: ["₹20,000", "₹25,000", "₹40,625", "₹32,500"],
		correctIndex: 1,
		explanation:
			"Under §112A (post-Finance Act 2024 & continuing in 2026), equity LTCG above ₹1,25,000 is taxed at 12.5%: 12.5% × (₹3,25,000 − ₹1,25,000) = 12.5% × ₹2,00,000 = ₹25,000 (+4% cess).",
	},
	{
		id: "cfp-in-203",
		courseId: "cfp-india",
		chapter: 2,
		chapterTitle: "CFP-2: Retirement & Tax Planning (Budget 2026)",
		topic: "NPS Employer Contribution (§80CCD(2))",
		question:
			"Under the New Tax Regime in FY 2025–26 / 2026–27, what is the maximum employer NPS contribution deductible under Section 80CCD(2) for a private-sector corporate employee?",
		options: [
			"10% of Basic + DA",
			"14% of Basic + DA",
			"12% of Gross Salary",
			"Zero — disallowed under New Tax Regime",
		],
		correctIndex: 1,
		explanation:
			"The deduction cap under §80CCD(2) for private-sector employees opting for the New Tax Regime was enhanced from 10% to 14% of salary (Basic + DA), making Corporate NPS one of the highest-impact tax-planning levers.",
	},
	{
		id: "cfp-in-204",
		courseId: "cfp-india",
		chapter: 2,
		chapterTitle: "CFP-2: Retirement & Tax Planning (Budget 2026)",
		topic: "Section 50AA Specified Mutual Funds",
		question:
			"How are capital gains from a domestic debt mutual fund investing 80% in corporate bonds and G-Secs (purchased in 2025 and sold after 40 months) taxed under Section 50AA?",
		options: [
			"12.5% LTCG without indexation",
			"20% LTCG with CII indexation",
			"Always Short-Term Capital Gain taxed at the investor's slab rate",
			"Exempt up to ₹1.25 lakh",
		],
		correctIndex: 2,
		explanation:
			"Under amended §50AA, mutual funds investing >65% in debt and money-market instruments are deemed short-term capital assets regardless of holding period and taxed at slab rates.",
	},
	{
		id: "cfp-in-205",
		courseId: "cfp-india",
		chapter: 2,
		chapterTitle: "CFP-2: Retirement & Tax Planning (Budget 2026)",
		topic: "Retirement Corpus Inflation-Adjusted PV",
		question:
			"A 35-year-old spends ₹12 lakh/year today and plans to retire at age 60 (25 years away). Assuming 6% annual inflation, what will be their required FIRST-YEAR retirement expense at age 60?",
		options: ["₹30.00 lakh", "₹51.50 lakh", "₹42.00 lakh", "₹65.20 lakh"],
		correctIndex: 1,
		explanation:
			"Future annual expense = ₹12L × (1.06)^25 = ₹12L × 4.29187 = ₹51.50 lakh/year. Always inflate current lifestyle expenses before computing the retirement annuity corpus.",
	},
	{
		id: "cfp-in-206",
		courseId: "cfp-india",
		chapter: 2,
		chapterTitle: "CFP-2: Retirement & Tax Planning (Budget 2026)",
		topic: "Budget 2026 F&O STT Revision",
		question:
			"For active HNI derivatives traders in FY 2026–27 (eff. April 1, 2026), what are the revised Securities Transaction Tax (STT) rates on sell-side Equity Futures and Options Premium?",
		options: [
			"Futures 0.02% • Options Premium 0.10%",
			"Futures 0.05% • Options Premium 0.15%",
			"Futures 0.0125% • Options Premium 0.0625%",
			"Futures 0.10% • Options Premium 0.25%",
		],
		correctIndex: 1,
		explanation:
			"Finance Act / Budget 2026 raised sell-side Equity Futures STT from 0.02% to 0.05% and Equity Options Premium STT from 0.10% to 0.15% (Exercise also 0.15%).",
	},
	{
		id: "cfp-in-301",
		courseId: "cfp-india",
		chapter: 3,
		chapterTitle: "CFP-3: Risk & Estate Planning Specialist",
		topic: "IRDAI 2024 Free-Look Period",
		question:
			"Under IRDAI (Protection of Policyholders' Interests) Regulations, 2024, what is the uniform free-look cancellation period across all new life and health insurance policies (electronic or physical)?",
		options: ["15 days", "30 days", "45 days", "7 days"],
		correctIndex: 1,
		explanation:
			"IRDAI 2024 harmonized the free-look period to a uniform 30 days from receipt of policy document across all distribution channels (offline, online, and distance mode).",
	},
	{
		id: "cfp-in-302",
		courseId: "cfp-india",
		chapter: 3,
		chapterTitle: "CFP-3: Risk & Estate Planning Specialist",
		topic: "Section 45 Indisputability Clause",
		question:
			"Under Section 45 of the Insurance Act, 1938 (as amended), after how many years from policy issuance/revival can a life insurer NOT call a policy into question on any ground whatsoever (including fraud)?",
		options: ["2 years", "3 years", "5 years", "7 years"],
		correctIndex: 1,
		explanation:
			"Section 45 establishes an absolute 3-year indisputability shield for life insurance policies from the date of issuance, commencement of risk, revival, or rider addition.",
	},
	{
		id: "cfp-in-303",
		courseId: "cfp-india",
		chapter: 3,
		chapterTitle: "CFP-3: Risk & Estate Planning Specialist",
		topic: "Married Women's Property (MWP) Act §6",
		question:
			"A business owner with high commercial bank guarantees buys a ₹5 crore pure term life plan endorsed under Section 6 of the MWP Act, 1874. What key estate protection does this create?",
		options: [
			"It eliminates income tax on business profits",
			"It creates an irrevocable statutory trust protecting death proceeds exclusively for wife/children from business creditors",
			"It allows the policyholder to surrender the term plan anytime for cash",
			"It transfers business loans to the nominee",
		],
		correctIndex: 1,
		explanation:
			"An MWP Act §6 endorsement creates a statutory trust at inception; creditors and court attachments against the insured's estate cannot claim the term insurance death benefit.",
	},
	{
		id: "cfp-in-304",
		courseId: "cfp-india",
		chapter: 3,
		chapterTitle: "CFP-3: Risk & Estate Planning Specialist",
		topic: "Indian Succession Act §63 — Valid Will",
		question:
			"Which requirement is MANDATORY under Section 63 of the Indian Succession Act, 1925 for an unprivileged Will executed by a Hindu/Christian/Parsi testator to be legally valid?",
		options: [
			"Mandatory registration with the Sub-Registrar on ₹500 stamp paper",
			"Signature of the testator attested by at least two witnesses who saw the testator sign or received personal acknowledgement",
			"Notarization by a Gazette Officer",
			"Drafting strictly by a High Court Advocate",
		],
		correctIndex: 1,
		explanation:
			"Under §63, registration and stamp paper are optional (though helpful). Attestation by at least TWO competent witnesses (preferably non-beneficiaries) is legally mandatory.",
	},
	{
		id: "cfp-in-305",
		courseId: "cfp-india",
		chapter: 3,
		chapterTitle: "CFP-3: Risk & Estate Planning Specialist",
		topic: "Nominee vs Legal Heir",
		question:
			"A mutual fund investor names their brother as nominee in their folio, but leaves a valid registered Will bequeathing all mutual funds to their spouse. Who holds ultimate beneficial ownership?",
		options: [
			"The brother permanently, because AMC nomination overrides Wills",
			"The spouse (beneficiary under the valid Will); the nominee acts only as a temporary trustee/custodian",
			"Split 50/50 automatically",
			"The AMC retains the units in IEPF",
		],
		correctIndex: 1,
		explanation:
			"Under settled Supreme Court jurisprudence in India, a financial nominee is merely a custodian to receive discharge from the institution and must hand over assets to legal heirs/Will beneficiaries (exception: beneficial nominee rules under Insurance Act §39 for spouse/parents/children).",
	},
	{
		id: "cfp-in-306",
		courseId: "cfp-india",
		chapter: 3,
		chapterTitle: "CFP-3: Risk & Estate Planning Specialist",
		topic: "Human Life Value (HLV) Insurance Sizing",
		question:
			"A 35-year-old earns ₹24 lakh/year net of tax, spends ₹6 lakh/year on personal consumption, and wants to replace family income for 25 years using a 3% real discount rate (PVIFA ≈ 17.413). What is the approximate HLV insurance cover needed?",
		options: ["₹1.80 crore", "₹3.13 crore", "₹4.18 crore", "₹2.40 crore"],
		correctIndex: 1,
		explanation:
			"Surplus available to family = ₹24L − ₹6L = ₹18L/year. HLV = ₹18L × PVIFA(3%, 25) = ₹18L × 17.413 = ₹3.134 crore (less existing liquid financial assets, plus liabilities).",
	},
	{
		id: "cfp-in-401",
		courseId: "cfp-india",
		chapter: 4,
		chapterTitle: "CFP-4: Integrated Financial Plan & Ethics",
		topic: "Emergency Fund Ratio",
		question:
			"A dual-income household has ₹1.20 lakh/month in mandatory expenses (including EMIs) and ₹4.80 lakh in liquid funds + savings account. How does a CFP® practitioner assess their Liquidity Ratio?",
		options: [
			"4.0 months — adequate baseline (3–6 months), though single-income or variable-bonus households should target 6–9 months",
			"Excessive liquidity — must immediately move all ₹4.80L into small-cap equity",
			"Non-compliant with SEBI minimum liquidity law",
			"Liquidity ratio is calculated using gross annual CTC divided by net worth",
		],
		correctIndex: 0,
		explanation:
			"Emergency Liquidity Ratio = Liquid Assets / Monthly Mandatory Expenses = ₹4.80L / ₹1.20L = 4.0 months — inside the standard 3–6 month band for dual-income households.",
	},
	{
		id: "cfp-in-402",
		courseId: "cfp-india",
		chapter: 4,
		chapterTitle: "CFP-4: Integrated Financial Plan & Ethics",
		topic: "Debt-to-Income (EMI) Guardrail",
		question:
			"A client earns ₹2.00 lakh/month net take-home pay and currently services ₹92,000/month across home, car, and personal loan EMIs (46% EMI ratio). What should the financial planner prioritize first?",
		options: [
			"Borrow a margin trading facility (MTF) loan to buy equities",
			"Restructure/prepay high-interest personal debt to bring total EMIs within the prudent 35%–40% threshold before adding illiquid commitments",
			"Cancel term life insurance to save ₹1,500/month",
			"Invest 100% of surplus in a 15-year locked endowment policy",
		],
		correctIndex: 1,
		explanation:
			"Total debt servicing exceeding 40% of net monthly income elevates solvency risk. Debt optimization (avalanche repayment of highest-APR unsecured debt) takes priority over leveraged investing.",
	},
	{
		id: "cfp-in-403",
		courseId: "cfp-india",
		chapter: 4,
		chapterTitle: "CFP-4: Integrated Financial Plan & Ethics",
		topic: "Fiduciary Duty & Conflict Disclosure",
		question:
			"Under both FPSB's Code of Ethics and SEBI IA Regulations, when a conflict of interest exists in recommending a financial structure, what is the practitioner's mandatory obligation?",
		options: [
			"Keep it confidential unless the client specifically asks in writing",
			"Place the client's interest first, disclose all material conflicts clearly in writing prior to implementation, and obtain informed consent",
			"Disclose it only in the annual newsletter",
			"Delegate disclosure to the product manufacturer",
		],
		correctIndex: 1,
		explanation:
			"Fiduciary standard requires putting client interests paramount, full upfront written disclosure of material conflicts/compensation, and informed client consent.",
	},
	{
		id: "cfp-in-404",
		courseId: "cfp-india",
		chapter: 4,
		chapterTitle: "CFP-4: Integrated Financial Plan & Ethics",
		topic: "Behavioural Finance — Loss Aversion",
		question:
			"During a 12% Nifty correction, a client insists on selling all equity funds to move into FDs despite a 14-year retirement horizon, stating 'losing ₹1 lakh hurts twice as much as gaining ₹1 lakh feels good.' Which bias is this?",
		options: [
			"Availability heuristic",
			"Loss aversion (Prospect Theory)",
			"Hindsight bias",
			"Anchoring to IPO price",
		],
		correctIndex: 1,
		explanation:
			"Kahneman & Tversky's Prospect Theory identifies Loss Aversion — the psychological pain of losses is roughly 2× the pleasure of equivalent gains, leading to panic selling at bottoms.",
	},
	{
		id: "cfp-in-405",
		courseId: "cfp-india",
		chapter: 4,
		chapterTitle: "CFP-4: Integrated Financial Plan & Ethics",
		topic: "Risk Capacity vs Risk Tolerance",
		question:
			"A 62-year-old retiree scores 'Aggressive' on a psychometric risk questionnaire, but depends on their ₹1.5 crore corpus for 100% of monthly household expenses with zero pension. How must the IPS resolve this?",
		options: [
			"Allocate 90% to small-cap equities because risk tolerance is Aggressive",
			"Constrain equity allocation by the LOWER of Risk Tolerance and Risk Capacity (objective financial ability to absorb drawdown)",
			"Ignore both and put 100% in overnight funds",
			"Average the two by putting 50% in cryptocurrency",
		],
		correctIndex: 1,
		explanation:
			"In fiduciary IPS construction, objective Risk Capacity (liquidity needs, horizon, income floor) always caps subjective Risk Tolerance so a market crash cannot derail essential living expenses.",
	},
	{
		id: "cfp-in-406",
		courseId: "cfp-india",
		chapter: 4,
		chapterTitle: "CFP-4: Integrated Financial Plan & Ethics",
		topic: "Glide-Path Rebalancing Near Goal",
		question:
			"A client's child starts college in 18 months and the equity goal corpus has already reached 105% of target. What is the optimal integrated plan action?",
		options: [
			"Stay 100% in mid-cap equity to chase extra upside",
			"Systematically shift the achieved goal corpus via STP into liquid/ultra-short debt instruments to eliminate sequence-of-returns risk",
			"Stop reviewing the portfolio until admission day",
			"Pledge the equity units for an education loan at 11%",
		],
		correctIndex: 1,
		explanation:
			"When a near-term non-negotiable goal (<2 years away) is already funded, de-risking into high-grade liquid/short-duration debt protects against sudden equity drawdown right before withdrawal.",
	},

	// =========================================================================
	// FRM® PART 1 (frm-part1) — 24 Original MCQs across Books 1–4
	// =========================================================================
	{
		id: "frm-p1-101",
		courseId: "frm-part1",
		chapter: 1,
		chapterTitle: "Book 1: Foundations of Risk Management",
		topic: "CAPM Security Market Line (SML)",
		question:
			"A stock has β = 1.40 and an analyst forecasts an expected return of 16.0%. If Rf = 4.0% and E(Rm) = 11.0%, where does the stock plot relative to the Security Market Line (SML)?",
		options: [
			"Above the SML (undervalued) with positive alpha of +2.20%",
			"Below the SML (overvalued) with negative alpha of −2.20%",
			"Directly on the SML with zero alpha",
			"Above the SML with positive alpha of +5.00%",
		],
		correctIndex: 0,
		explanation:
			"Required CAPM return = 4.0% + 1.40 × (11.0% − 4.0%) = 13.80%. Forecast 16.0% > 13.80% → plots ABOVE the SML (undervalued) by Jensen's Alpha = +2.20%.",
	},
	{
		id: "frm-p1-102",
		courseId: "frm-part1",
		chapter: 1,
		chapterTitle: "Book 1: Foundations of Risk Management",
		topic: "Information Ratio & Active Risk",
		question:
			"An active equity desk generates 12.6% return against a 10.2% benchmark return, with a tracking error (standard deviation of active returns) of 3.2%. What is the desk's Information Ratio?",
		options: ["0.75", "1.25", "0.50", "0.94"],
		correctIndex: 0,
		explanation:
			"Information Ratio = (Rp − Rb) / Tracking Error = (12.6% − 10.2%) / 3.2% = 2.4% / 3.2% = 0.75.",
	},
	{
		id: "frm-p1-103",
		courseId: "frm-part1",
		chapter: 1,
		chapterTitle: "Book 1: Foundations of Risk Management",
		topic: "Financial Disasters — Metallgesellschaft",
		question:
			"What primary risk-management failure triggered massive liquidity losses in the classic 1993 Metallgesellschaft (MGRM) stack-and-roll crude oil hedge?",
		options: [
			"Counterparty default on listed NYMEX futures",
			"Maturity/cash-flow mismatch: daily mark-to-market margin calls on short-dated futures during oil price drops + negative roll yield when the curve shifted from backwardation to contango",
			"Rogue trader hiding equity option tickets",
			"Sovereign default on German Bunds",
		],
		correctIndex: 1,
		explanation:
			"MGRM hedged 5–10 year fixed-price supply contracts using rolled short-term futures. Falling spot prices triggered immediate futures margin outflows while long-term contract gains were unrealized, compounded by contango roll losses.",
	},
	{
		id: "frm-p1-104",
		courseId: "frm-part1",
		chapter: 1,
		chapterTitle: "Book 1: Foundations of Risk Management",
		topic: "APT Multi-Factor Model",
		question:
			"In a 2-factor Arbitrage Pricing Theory (APT) model with Rf = 5%, λ_GDP = 4% (β_GDP = 1.2) and λ_INF = −2% (β_INF = 0.5), what is the no-arbitrage expected return of a well-diversified portfolio?",
		options: ["8.80%", "10.80%", "7.80%", "9.80%"],
		correctIndex: 0,
		explanation:
			"E(Rp) = Rf + β_GDP·λ_GDP + β_INF·λ_INF = 5% + (1.2 × 4%) + (0.5 × −2%) = 5% + 4.8% − 1.0% = 8.80%.",
	},
	{
		id: "frm-p1-105",
		courseId: "frm-part1",
		chapter: 1,
		chapterTitle: "Book 1: Foundations of Risk Management",
		topic: "Three Lines of Defense (Risk Governance)",
		question:
			"In an institutional bank's Three Lines of Defense governance model, which function serves as the SECOND line of defense?",
		options: [
			"Front-office trading & origination desks",
			"Independent Risk Management (CRO) & Compliance oversight functions",
			"Internal Audit reporting to the Audit Committee",
			"External statutory auditors",
		],
		correctIndex: 1,
		explanation:
			"1st Line = Business/Front-office risk owners; 2nd Line = Independent Risk Management & Compliance setting limits/frameworks; 3rd Line = Internal Audit providing independent assurance.",
	},
	{
		id: "frm-p1-106",
		courseId: "frm-part1",
		chapter: 1,
		chapterTitle: "Book 1: Foundations of Risk Management",
		topic: "CML vs SML Risk Measure",
		question:
			"Which statement correctly distinguishes the Capital Market Line (CML) from the Security Market Line (SML)?",
		options: [
			"CML uses Beta (β) on the x-axis and applies to all individual stocks",
			"CML uses Total Volatility (σ) on the x-axis and applies ONLY to efficient portfolios; SML uses Beta (β) and applies to all individual securities and portfolios",
			"SML slope equals the Sharpe Ratio of the market portfolio",
			"Both lines only apply to risk-free bonds",
		],
		correctIndex: 1,
		explanation:
			"CML plots E(R) vs total risk (σ) for efficient portfolios (slope = market Sharpe ratio); SML plots E(R) vs systematic risk (β) for any individual security or portfolio (slope = Rm − Rf).",
	},
	{
		id: "frm-p1-201",
		courseId: "frm-part1",
		chapter: 2,
		chapterTitle: "Book 2: Quantitative Analysis",
		topic: "Bayes' Theorem — Default Screening",
		question:
			"In a credit portfolio, 2% of borrowers default (P(D)=0.02). An early-warning model flags 85% of true defaulters (P(F|D)=0.85) and falsely flags 10% of non-defaulters (P(F|ND)=0.10). Given a borrower is flagged, what is P(D|F)?",
		options: ["14.78%", "85.00%", "17.00%", "8.50%"],
		correctIndex: 0,
		explanation:
			"P(F) = P(F|D)P(D) + P(F|ND)P(ND) = (0.85 × 0.02) + (0.10 × 0.98) = 0.017 + 0.098 = 0.115. By Bayes' Theorem: P(D|F) = 0.017 / 0.115 = 14.78%.",
	},
	{
		id: "frm-p1-202",
		courseId: "frm-part1",
		chapter: 2,
		chapterTitle: "Book 2: Quantitative Analysis",
		topic: "GARCH(1,1) Long-Run Variance",
		question:
			"A daily GARCH(1,1) volatility model is estimated as σ²_t = 0.000004 + 0.08 u²_{t−1} + 0.90 σ²_{t−1}. What is the model's unconditional long-run daily volatility (σ_L)?",
		options: ["1.414%", "2.000%", "0.020%", "4.000%"],
		correctIndex: 0,
		explanation:
			"Long-run variance V_L = ω / (1 − α − β) = 0.000004 / (1 − 0.08 − 0.90) = 0.000004 / 0.02 = 0.0002. Therefore daily long-run volatility σ_L = √0.0002 = 0.014142 = 1.414%.",
	},
	{
		id: "frm-p1-203",
		courseId: "frm-part1",
		chapter: 2,
		chapterTitle: "Book 2: Quantitative Analysis",
		topic: "EWMA Volatility Update",
		question:
			"Under RiskMetrics EWMA with decay factor λ = 0.94, yesterday's daily volatility was 1.50% and yesterday's return was −3.00%. What is today's updated EWMA variance?",
		options: ["0.0002655 (σ ≈ 1.63%)", "0.0002250 (σ ≈ 1.50%)", "0.0009000 (σ ≈ 3.00%)", "0.0005625 (σ ≈ 2.37%)"],
		correctIndex: 0,
		explanation:
			"σ²_t = λ·σ²_{t−1} + (1−λ)·r²_{t−1} = 0.94 × (0.015)² + 0.06 × (−0.03)² = 0.94(0.000225) + 0.06(0.0009) = 0.0002115 + 0.0000540 = 0.0002655 → σ = 1.629%.",
	},
	{
		id: "frm-p1-204",
		courseId: "frm-part1",
		chapter: 2,
		chapterTitle: "Book 2: Quantitative Analysis",
		topic: "OLS Hypothesis Testing (t-statistic)",
		question:
			"An OLS regression of fund excess return on market excess return (N = 62 observations) yields β̂ = 1.24 with standard error SE(β̂) = 0.12. What is the t-statistic for testing H0: β = 1.00?",
		options: ["10.33", "2.00", "1.24", "0.24"],
		correctIndex: 1,
		explanation:
			"t-stat = (β̂ − β_0) / SE(β̂) = (1.24 − 1.00) / 0.12 = 0.24 / 0.12 = 2.00 (with df = 60, two-tailed 5% critical value ≈ 2.00).",
	},
	{
		id: "frm-p1-205",
		courseId: "frm-part1",
		chapter: 2,
		chapterTitle: "Book 2: Quantitative Analysis",
		topic: "Skewness & Leptokurtic Fat Tails",
		question:
			"Compared to a Normal distribution (kurtosis = 3), an equity return series displaying negative skewness and excess kurtosis of +4.5 implies what for risk managers?",
		options: [
			"Extreme left-tail crashes occur MORE frequently than a Normal VaR model predicts",
			"Extreme losses are impossible beyond 2 standard deviations",
			"The distribution is perfectly symmetric with thin tails",
			"Mean return strictly exceeds median return",
		],
		correctIndex: 0,
		explanation:
			"Excess kurtosis > 0 (leptokurtic, total kurtosis = 7.5) means fatter tails and higher peak, and negative skewness concentrates extreme outliers in the left (loss) tail, causing Normal VaR to underestimate crash risk.",
	},
	{
		id: "frm-p1-206",
		courseId: "frm-part1",
		chapter: 2,
		chapterTitle: "Book 2: Quantitative Analysis",
		topic: "Stationarity & AR(1) Process",
		question:
			"An AR(1) time-series model Y_t = 0.4 + φ·Y_{t−1} + ε_t is covariance-stationary if and only if:",
		options: ["φ = 1 (random walk)", "|φ| < 1", "φ > 1", "φ = 0 exclusively"],
		correctIndex: 1,
		explanation:
			"An AR(1) process is covariance-stationary iff |φ| < 1, ensuring mean-reversion to μ = c / (1 − φ) and finite constant variance. When φ = 1, the series has a unit root (non-stationary).",
	},
	{
		id: "frm-p1-301",
		courseId: "frm-part1",
		chapter: 3,
		chapterTitle: "Book 3: Financial Markets & Products",
		topic: "Minimum-Variance Hedge Ratio",
		question:
			"An airline wants to hedge jet fuel purchases using heating oil futures. If σ_spot = 0.045, σ_futures = 0.050, and correlation ρ = 0.80, what is the optimal minimum-variance hedge ratio (h*)?",
		options: ["0.72", "0.89", "0.80", "0.64"],
		correctIndex: 0,
		explanation:
			"Optimal hedge ratio h* = ρ × (σ_S / σ_F) = 0.80 × (0.045 / 0.050) = 0.80 × 0.90 = 0.72.",
	},
	{
		id: "frm-p1-302",
		courseId: "frm-part1",
		chapter: 3,
		chapterTitle: "Book 3: Financial Markets & Products",
		topic: "Put-Call Parity Arbitrage",
		question:
			"A non-dividend-paying stock trades at $100. A 1-year European call with K = $100 trades at $10.50, and PV(K) = $95.12 (r = 5% continuous). By Put-Call Parity, what is the no-arbitrage price of the matching 1-year European put?",
		options: ["$5.62", "$15.38", "$10.50", "$4.88"],
		correctIndex: 0,
		explanation:
			"Put-Call Parity: c + PV(K) = p + S0 → p = c + PV(K) − S0 = 10.50 + 95.12 − 100.00 = $5.62.",
	},
	{
		id: "frm-p1-303",
		courseId: "frm-part1",
		chapter: 3,
		chapterTitle: "Book 3: Financial Markets & Products",
		topic: "Covered Interest Rate Parity (FX Forward)",
		question:
			"Spot USD/INR is 84.00. 1-year INR interest rate is 7.00% and 1-year USD interest rate is 4.50% (annual compounding). What is the no-arbitrage 1-year USD/INR forward rate?",
		options: ["86.01", "82.04", "84.00", "87.50"],
		correctIndex: 0,
		explanation:
			"F = S × (1 + r_INR) / (1 + r_USD) = 84.00 × (1.0700 / 1.0450) = 84.00 × 1.023923 = 86.01. Higher-rate currency (INR) trades at a forward discount.",
	},
	{
		id: "frm-p1-304",
		courseId: "frm-part1",
		chapter: 3,
		chapterTitle: "Book 3: Financial Markets & Products",
		topic: "Central Counterparties (CCPs) — Novation",
		question:
			"When an OTC interest-rate swap is cleared through a Central Counterparty (CCP), what legal mechanism replaces the bilateral contract with two separate contracts (buyer-to-CCP and CCP-to-seller)?",
		options: ["Hypothecation", "Novation", "Securitization", "Subrogation"],
		correctIndex: 1,
		explanation:
			"Novation interposes the CCP as buyer to every seller and seller to every buyer, enabling multilateral netting and daily variation margining (while concentrating systemic risk in the CCP).",
	},
	{
		id: "frm-p1-305",
		courseId: "frm-part1",
		chapter: 3,
		chapterTitle: "Book 3: Financial Markets & Products",
		topic: "Equity Index Futures Duration/Beta Adjustment",
		question:
			"A $20 million equity portfolio has β = 1.25. Index futures trade at 5,000 with a $50 multiplier ($250,000/contract). How many futures contracts must be SHORTED to reduce portfolio beta to 0.75?",
		options: ["Short 40 contracts", "Short 100 contracts", "Long 40 contracts", "Short 60 contracts"],
		correctIndex: 0,
		explanation:
			"N* = (β_target − β_current) × (V_p / V_f) = (0.75 − 1.25) × ($20,000,000 / $250,000) = −0.50 × 80 = −40 (Short 40 contracts).",
	},
	{
		id: "frm-p1-306",
		courseId: "frm-part1",
		chapter: 3,
		chapterTitle: "Book 3: Financial Markets & Products",
		topic: "Interest Rate Swap Valuation",
		question:
			"A bank is the fixed-rate PAYER in a 5-year plain-vanilla interest rate swap (paying 6.0% fixed, receiving SOFR floating). If market swap rates suddenly RISE by 75 bps, what happens to the value of the bank's position?",
		options: [
			"Increases (positive mark-to-market gain)",
			"Decreases (mark-to-market loss)",
			"Remains strictly zero until maturity",
			"Depends only on equity volatility",
		],
		correctIndex: 0,
		explanation:
			"A pay-fixed swap is economically equivalent to being LONG a floating-rate bond and SHORT a fixed-rate bond. Rising rates reduce the value of the fixed-rate liability, increasing the pay-fixed party's MTM value.",
	},
	{
		id: "frm-p1-401",
		courseId: "frm-part1",
		chapter: 4,
		chapterTitle: "Book 4: Valuation & Risk Models",
		topic: "Parametric 10-Day 99% VaR",
		question:
			"A $10 million portfolio has a 1-day standard deviation of 1.20% and zero mean return. Assuming i.i.d. Normal returns (z_99% = 2.326), what is the 10-day 99% VaR?",
		options: ["$882,660", "$279,120", "$2,791,200", "$624,180"],
		correctIndex: 0,
		explanation:
			"1-day 99% VaR = $10M × 0.012 × 2.326 = $279,120. Scaling by √10 (≈ 3.16228): 10-day VaR = $279,120 × 3.16228 = $882,655 ≈ $882,660.",
	},
	{
		id: "frm-p1-402",
		courseId: "frm-part1",
		chapter: 4,
		chapterTitle: "Book 4: Valuation & Risk Models",
		topic: "Coherent Risk Measures — Subadditivity",
		question:
			"Why does Expected Shortfall (ES) satisfy Artzner et al.'s coherent risk measure axioms whereas Value-at-Risk (VaR) can fail them?",
		options: [
			"VaR fails Monotonicity for government bonds",
			"VaR can violate Subadditivity (ρ(X+Y) ≤ ρ(X)+ρ(Y)) for non-elliptical/skewed portfolios (like short options or defaultable bonds), whereas ES is always subadditive and coherent",
			"ES ignores losses beyond the 99% threshold",
			"VaR is always strictly larger than ES",
		],
		correctIndex: 1,
		explanation:
			"VaR fails Subadditivity on skewed/binary credit or option payoffs (combining two portfolios can yield higher VaR than the sum of individual VaRs). Expected Shortfall satisfies all 4 axioms (monotonicity, subadditivity, positive homogeneity, translation invariance).",
	},
	{
		id: "frm-p1-403",
		courseId: "frm-part1",
		chapter: 4,
		chapterTitle: "Book 4: Valuation & Risk Models",
		topic: "Bond Duration + Convexity Taylor Approximation",
		question:
			"A bond priced at $100 has Modified Duration = 7.0 and Convexity = 60. If yields INCREASE by 100 bps (+1.00%), what is the approximate percentage price change using Duration + Convexity?",
		options: ["−7.00%", "−6.70%", "−7.30%", "+6.70%"],
		correctIndex: 1,
		explanation:
			"ΔP/P ≈ −ModDur·Δy + 0.5·Convexity·(Δy)² = −7.0(0.01) + 0.5(60)(0.01)² = −0.0700 + 0.0030 = −0.0670 = −6.70%. Positive convexity cushions the price drop!",
	},
	{
		id: "frm-p1-404",
		courseId: "frm-part1",
		chapter: 4,
		chapterTitle: "Book 4: Valuation & Risk Models",
		topic: "Black-Scholes-Merton Greeks — Gamma & Theta",
		question:
			"For a delta-neutral portfolio that is LONG at-the-money European options (positive Gamma), which relationship holds for Theta (time decay) under Black-Scholes?",
		options: [
			"Positive Gamma is typically paired with NEGATIVE Theta (paying daily time decay in exchange for convexity gains from big moves)",
			"Positive Gamma always produces Positive Theta",
			"Gamma is highest for deep out-of-the-money options",
			"Vega is strictly negative for long calls",
		],
		correctIndex: 0,
		explanation:
			"In the BSM PDE, for a delta-neutral position Θ + ½σ²S²Γ ≈ rΠ. Thus Long Gamma (+Γ) comes at the cost of Negative Theta (−Θ) — the classic volatility-trading trade-off.",
	},
	{
		id: "frm-p1-405",
		courseId: "frm-part1",
		chapter: 4,
		chapterTitle: "Book 4: Valuation & Risk Models",
		topic: "Expected Credit Loss (EL = PD × LGD × EAD)",
		question:
			"A corporate loan has Exposure at Default (EAD) = ₹50 crore, 1-year Probability of Default (PD) = 1.5%, and Recovery Rate = 60%. What is the 1-year Expected Loss (EL)?",
		options: ["₹30 lakh", "₹45 lakh", "₹75 lakh", "₹1.50 crore"],
		correctIndex: 0,
		explanation:
			"LGD = 1 − Recovery Rate = 1 − 0.60 = 40%. Expected Loss = PD × LGD × EAD = 0.015 × 0.40 × ₹50 Cr = 0.006 × ₹50 Cr = ₹0.30 Cr = ₹30 lakh.",
	},
	{
		id: "frm-p1-406",
		courseId: "frm-part1",
		chapter: 4,
		chapterTitle: "Book 4: Valuation & Risk Models",
		topic: "Delta-Hedging Short Call Option",
		question:
			"A market maker sells (shorts) 10,000 European call options on a stock, each having Δ = +0.55. To make the position immediately Delta-Neutral, what stock trade is required?",
		options: [
			"Buy 5,500 shares of the underlying stock",
			"Short 5,500 shares of the underlying stock",
			"Buy 10,000 shares of the underlying stock",
			"Short 4,500 shares of the underlying stock",
		],
		correctIndex: 0,
		explanation:
			"Position Delta = −10,000 × (+0.55) = −5,500. To neutralize Delta to 0, the dealer must BUY +5,500 shares (each share has Δ = +1).",
	},

	// =========================================================================
	// CFA® LEVEL 1 PREVIEW (cfa-l1) — 10 Original LOS Preview MCQs
	// =========================================================================
	{
		id: "cfa-l1-101",
		courseId: "cfa-l1",
		chapter: 1,
		chapterTitle: "ETH: Ethical & Professional Standards",
		topic: "Mosaic Theory (Standard II(A))",
		question:
			"An analyst combines public company filings with non-material, non-public operational insights gleaned from industry suppliers to reach a material investment conclusion. Under Standard II(A) Material Nonpublic Information, trading on this conclusion is:",
		options: [
			"A violation because any non-public input is prohibited",
			"Permitted under the Mosaic Theory, provided no single non-public piece is material and no breach of fiduciary duty occurred",
			"Permitted only after waiting 30 trading days",
			"A violation unless the issuer approves the report",
		],
		correctIndex: 1,
		explanation:
			"The Mosaic Theory allows analysts to combine public information with non-material non-public information through perceptive analysis without violating Standard II(A).",
	},
	{
		id: "cfa-l1-102",
		courseId: "cfa-l1",
		chapter: 1,
		chapterTitle: "ETH: Ethical & Professional Standards",
		topic: "GIPS Compliance Claim",
		question:
			"Can an asset management firm claim GIPS® compliance exclusively for its top-performing Large-Cap Equity Composite while excluding underperforming mandates?",
		options: [
			"Yes, if clearly footnoted",
			"No — GIPS compliance must be claimed on a FIRM-WIDE basis covering all actual, fee-paying, discretionary portfolios",
			"Yes, for composites with at least 5 years of history",
			"Yes, if verified by a CPA",
		],
		correctIndex: 1,
		explanation:
			"GIPS standards require firm-wide compliance and inclusion of every actual, fee-paying, discretionary portfolio in at least one composite to prevent cherry-picking.",
	},
	{
		id: "cfa-l1-201",
		courseId: "cfa-l1",
		chapter: 2,
		chapterTitle: "FSA: Financial Statement Analysis",
		topic: "DuPont Decomposition of ROE",
		question:
			"A company reports Net Profit Margin = 10%, Asset Turnover = 1.50×, and Financial Leverage (Assets/Equity) = 2.00×. Using the 3-step DuPont identity, what is its Return on Equity (ROE)?",
		options: ["15.0%", "20.0%", "30.0%", "25.0%"],
		correctIndex: 2,
		explanation:
			"DuPont ROE = Net Profit Margin × Asset Turnover × Financial Leverage = 10% × 1.50 × 2.00 = 30.0%.",
	},
	{
		id: "cfa-l1-202",
		courseId: "cfa-l1",
		chapter: 2,
		chapterTitle: "FSA: Financial Statement Analysis",
		topic: "IFRS vs US GAAP — Inventory Reversal",
		question:
			"After writing down inventory to Net Realizable Value (NRV) in Year 1, market values recover in Year 2. How is an inventory write-down reversal treated under IFRS vs US GAAP?",
		options: [
			"Prohibited under both IFRS and US GAAP",
			"Permitted under IFRS (up to original cost, reducing COGS), but PROHIBITED under US GAAP",
			"Permitted under US GAAP, prohibited under IFRS",
			"Credited directly to Retained Earnings under both",
		],
		correctIndex: 1,
		explanation:
			"IFRS permits reversal of prior inventory write-downs up to the original historical cost (recognized as a reduction in COGS), whereas US GAAP prohibits write-down reversals.",
	},
	{
		id: "cfa-l1-301",
		courseId: "cfa-l1",
		chapter: 3,
		chapterTitle: "EQ: Equity Investments",
		topic: "Gordon Growth Model (DDM)",
		question:
			"A mature utility company just paid a dividend D0 = $4.00. Dividends are expected to grow forever at g = 5%, and required return on equity r = 10%. What is the intrinsic value per share?",
		options: ["$80.00", "$84.00", "$42.00", "$88.20"],
		correctIndex: 1,
		explanation:
			"Classic exam trap: use NEXT year's dividend D1 = D0(1+g) = $4.00 × 1.05 = $4.20. V0 = D1 / (r − g) = $4.20 / (0.10 − 0.05) = $84.00.",
	},
	{
		id: "cfa-l1-401",
		courseId: "cfa-l1",
		chapter: 4,
		chapterTitle: "FI: Fixed Income",
		topic: "Callable Bond Effective Convexity",
		question:
			"When market interest rates fall significantly below a callable bond's coupon rate, what happens to the bond's convexity?",
		options: [
			"It becomes increasingly positive",
			"It turns NEGATIVE (price upside is capped near the call price as call risk rises)",
			"It remains identical to an option-free bond",
			"Duration approaches infinity",
		],
		correctIndex: 1,
		explanation:
			"Because the issuer holds the embedded call option, price appreciation compresses near the call price at low yields, producing negative convexity.",
	},
	{
		id: "cfa-l1-501",
		courseId: "cfa-l1",
		chapter: 5,
		chapterTitle: "PM: Portfolio Management",
		topic: "TWRR vs MWRR (IRR)",
		question:
			"Which return metric is preferred for evaluating an investment manager's skill when the client controls the timing and size of external cash inflows and outflows?",
		options: [
			"Money-Weighted Rate of Return (MWRR / IRR)",
			"Time-Weighted Rate of Return (TWRR), because it eliminates distortion from client-directed cash flows",
			"Simple arithmetic price return",
			"Dividend yield",
		],
		correctIndex: 1,
		explanation:
			"TWRR geometrically links sub-period returns between cash flows, isolating manager performance from external deposit/withdrawal timing.",
	},
	{
		id: "cfa-l1-601",
		courseId: "cfa-l1",
		chapter: 6,
		chapterTitle: "AI: Alternative Investments",
		topic: "Hedge Fund High-Water Mark (HWM)",
		question:
			"A hedge fund starts at $100M NAV, rises to $120M in Year 1 (HWM set at $120M), falls to $105M in Year 2, and recovers to $118M in Year 3. On what gain is the Year 3 incentive fee charged?",
		options: ["$13M", "$18M", "$0 (NAV $118M is still below the $120M High-Water Mark)", "$20M"],
		correctIndex: 2,
		explanation:
			"A High-Water Mark protects LPs from paying incentive fees twice on the same recovery; no performance fee is earned until NAV strictly exceeds $120M.",
	},
	{
		id: "cfa-l1-701",
		courseId: "cfa-l1",
		chapter: 7,
		chapterTitle: "QM: Quantitative Methods",
		topic: "Effective Annual Rate (EAR)",
		question:
			"A corporate deposit quotes a stated annual interest rate of 8.00% compounded quarterly. What is the Effective Annual Rate (EAR)?",
		options: ["8.00%", "8.16%", "8.243%", "8.33%"],
		correctIndex: 2,
		explanation:
			"EAR = (1 + r/m)^m − 1 = (1 + 0.08/4)^4 − 1 = (1.02)^4 − 1 = 1.082432 − 1 = 8.243%.",
	},
	{
		id: "cfa-l1-801",
		courseId: "cfa-l1",
		chapter: 8,
		chapterTitle: "CI: Corporate Issuers",
		topic: "Weighted Average Cost of Capital (WACC)",
		question:
			"A firm's target capital structure is 60% equity (cost of equity = 12%) and 40% debt (pre-tax cost of debt = 8%). With a 25% marginal corporate tax rate, what is the firm's WACC?",
		options: ["10.40%", "9.60%", "8.80%", "10.00%"],
		correctIndex: 1,
		explanation:
			"After-tax cost of debt = 8% × (1 − 0.25) = 6.0%. WACC = 0.60(12%) + 0.40(6%) = 7.2% + 2.4% = 9.60%.",
	},
];
