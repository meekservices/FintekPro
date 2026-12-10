/**
 * FintekPro Academy — Original MCQ Question Bank (Waves 3 & 4 Expansion)
 *
 * 100% original, FintekPro-authored exam-prep & practitioner questions:
 * - Wave 3: CFA® Level 2, CFA® Level 3, CFA® ESG, CWM® India, QPFP® India,
 *           CMT® Level 1, NCFM (Capital Market, Derivatives, Technical Analysis, Financial Modeling)
 * - Wave 4: SEBI RIA/RA Compliance Bootcamp, Indian HNI Tax/Estate/NRI Bootcamp,
 *           Credit & Loan DSA Underwriting Bootcamp, Financial Modeling & Valuation Bootcamp,
 *           Campus-to-Capital-Markets B2B Placement Track
 *
 * Trademark Compliance (BRAND-POLICY v1.0):
 * Original instructional items only; zero reproduction of official CFA Institute, AAFM,
 * CMT Association, or NSE Academy exam items.
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const ACADEMY_WAVES34_QUESTION_BANK: NismPracticeQuestion[] = [
	// =========================================================================
	// CFA® LEVEL 2 (cfa-l2)
	// =========================================================================
	{
		id: "cfa-l2-101",
		courseId: "cfa-l2",
		chapter: 1,
		chapterTitle: "Equity Valuation (Residual Income & Free Cash Flow)",
		topic: "Residual Income Valuation",
		question:
			"A firm has Book Value per share of ₹200, expected ROE of 16%, and Cost of Equity of 11%. If the firm maintains a constant 16% ROE and pays out 100% of earnings indefinitely, what is its intrinsic value per share under the Residual Income model?",
		options: ["₹200.00", "₹290.91", "₹250.00", "₹320.00"],
		correctIndex: 1,
		explanation:
			"RI_1 = (ROE − Ke) × B_0 = (0.16 − 0.11) × 200 = ₹10. With zero growth (100% payout), V_0 = B_0 + RI_1 / Ke = 200 + 10 / 0.11 = ₹290.91.",
	},
	{
		id: "cfa-l2-102",
		courseId: "cfa-l2",
		chapter: 2,
		chapterTitle: "Financial Statement Analysis (Multinational Operations)",
		topic: "Current Rate vs Temporal Method",
		question:
			"Under IFRS / US GAAP, when a foreign subsidiary's functional currency is its LOCAL currency (Current Rate Method), where are translation gains and losses reported?",
		options: [
			"Directly in Net Income on the Income Statement",
			"In Other Comprehensive Income (OCI) as Cumulative Translation Adjustment (CTA) within Equity",
			"As an operating cash flow adjustment",
			"Offset against Goodwill",
		],
		correctIndex: 1,
		explanation:
			"Under the Current Rate Method, translation adjustments bypass the Income Statement and flow into OCI (CTA). Under the Temporal Method (parent functional currency), remeasurement gains/losses flow into Net Income.",
	},
	{
		id: "cfa-l2-103",
		courseId: "cfa-l2",
		chapter: 3,
		chapterTitle: "Fixed Income (Term Structure & OAS)",
		topic: "Callable Bond & Option-Adjusted Spread (OAS)",
		question:
			"If interest rate volatility INCREASES while benchmark yields remain unchanged, what happens to the value of a callable bond and its Option-Adjusted Spread (OAS)?",
		options: [
			"Call option value rises → Callable bond price FALLS; Z-spread widens relative to OAS",
			"Callable bond price RISES because higher volatility benefits the bondholder",
			"OAS must always exceed Z-spread for a callable bond",
			"Effective duration increases sharply",
		],
		correctIndex: 0,
		explanation:
			"Callable Bond = Straight Bond − Call Option (sold by investor). Higher volatility increases the embedded call option value, reducing the callable bond's price. Z-spread = OAS + Option Cost.",
	},
	{
		id: "cfa-l2-104",
		courseId: "cfa-l2",
		chapter: 4,
		chapterTitle: "Derivatives (Pricing & Valuation of Swaps)",
		topic: "Forward Rate Agreement (FRA) Payoff",
		question:
			"A corporate treasurer is long a 3×6 FRA (notional ₹10 Cr) at a fixed rate of 6.50%. At settlement (3 months), the 3-month MRR fixes at 7.10%. Using 90/360 day count, what is the discounted settlement payoff to the long?",
		options: ["₹1,50,000", "₹1,47,384", "−₹1,50,000", "₹6,00,000"],
		correctIndex: 1,
		explanation:
			"Undiscounted payoff = ₹10 Cr × (0.0710 − 0.0650) × (90/360) = ₹1,50,000. Because FRAs settle at the START of the 90-day period, discount back: 1,50,000 / [1 + 0.0710 × (90/360)] = ₹1,47,384.",
	},
	{
		id: "cfa-l2-105",
		courseId: "cfa-l2",
		chapter: 5,
		chapterTitle: "Quantitative Methods (Multiple Regression & Time Series)",
		topic: "Unit Root & Random Walk",
		question:
			"When a financial time series exhibits a unit root (b_1 = 1 in an AR(1) model), how must the analyst transform the series before running standard OLS regression?",
		options: [
			"Take the first difference (Δy_t = y_t − y_{t-1}) to achieve covariance stationarity",
			"Multiply all values by 100",
			"Add more lagged independent variables",
			"Ignore the unit root because R² will be high",
		],
		correctIndex: 0,
		explanation:
			"A random walk has an undefined mean-reverting level and infinite variance (non-stationary), causing spurious regressions. First-differencing restores covariance stationarity.",
	},
	{
		id: "cfa-l2-106",
		courseId: "cfa-l2",
		chapter: 6,
		chapterTitle: "Portfolio Management (Active Risk & Information Ratio)",
		topic: "Fundamental Law of Active Management",
		question:
			"Under Grinold & Kahn's Fundamental Law of Active Management (E(R_A) = TC × IC × √BR × σ_A), which lever increases expected active return most reliably WITHOUT changing manager skill (IC)?",
		options: [
			"Increasing Breadth (BR — number of truly independent active bets per year) and Transfer Coefficient (TC — reducing portfolio constraints)",
			"Reducing Breadth to 1 concentrated bet",
			"Increasing cash holdings to 50%",
			"Eliminating benchmark tracking",
		],
		correctIndex: 0,
		explanation:
			"Expected active return scales with Transfer Coefficient (TC), Information Coefficient (IC), and square root of independent Breadth (√BR).",
	},

	// =========================================================================
	// CFA® LEVEL 3 (cfa-l3)
	// =========================================================================
	{
		id: "cfa-l3-101",
		courseId: "cfa-l3",
		chapter: 1,
		chapterTitle: "Asset Allocation & Liability-Driven Investing",
		topic: "Immunization of a Single Liability",
		question:
			"To immunize a single fixed liability due in 7 years against parallel yield curve shifts using a bond portfolio, which three conditions must be satisfied?",
		options: [
			"PV(Assets) ≥ PV(Liability), Macaulay Duration(Assets) = 7 years, and MINIMIZE portfolio convexity (dispersion of cash flows around horizon)",
			"Maximize portfolio convexity and set duration to 10 years",
			"Match coupon rate to the liability amount only",
			"Hold 100% floating-rate notes",
		],
		correctIndex: 0,
		explanation:
			"Single-liability immunization requires PV(A) ≥ PV(L), MacDur(A) = horizon, and minimizing convexity (dispersion) to reduce structural risk from non-parallel curve twists.",
	},
	{
		id: "cfa-l3-102",
		courseId: "cfa-l3",
		chapter: 2,
		chapterTitle: "Private Wealth Management & Behavioral Finance",
		topic: "Concentrated Stock Hedging (Zero-Cost Collar)",
		question:
			"A promoter holds ₹50 Cr of low-basis listed stock and wants downside protection without triggering an immediate capital gains tax sale or paying net upfront option premium. Which strategy fits best?",
		options: [
			"Sell 100% of shares in the open market",
			"Zero-Cost Collar (buy OTM protective put financed by selling OTM covered call)",
			"Buy an ATM straddle",
			"Short naked calls only",
		],
		correctIndex: 1,
		explanation:
			"A zero-cost collar caps upside (short OTM call) to finance a floor on downside (long OTM put) without immediate sale/tax realization.",
	},
	{
		id: "cfa-l3-103",
		courseId: "cfa-l3",
		chapter: 3,
		chapterTitle: "Performance Evaluation & Attribution",
		topic: "Brinson-Hood-Beebower Attribution",
		question:
			"In Brinson-Fachler equity attribution, if a portfolio manager OVERWEIGHTS the IT sector (w_p > w_b) and the IT sector UNDERPERFORMS the overall benchmark (R_b,IT < R_b,total), the Allocation Effect for IT is:",
		options: ["Positive", "Negative", "Zero", "Equal to the Selection Effect"],
		correctIndex: 1,
		explanation:
			"Brinson-Fachler Allocation Effect = (w_p − w_b) × (R_b,i − R_b). Positive overweight × negative sector excess return = Negative Allocation Effect.",
	},
	{
		id: "cfa-l3-104",
		courseId: "cfa-l3",
		chapter: 4,
		chapterTitle: "Derivatives & Currency Management",
		topic: "Minimum-Variance Hedge Ratio",
		question:
			"An Indian institutional investor holds US equities (S&P 500) whose USD returns have a positive correlation with USD/INR depreciation (i.e., when US equities fall, USD strengthens vs INR). What does the minimum-variance hedge ratio suggest?",
		options: [
			"Hedge >100% of USD exposure",
			"Under-hedge (<100% hedge ratio) because USD acts as a natural risk-off shock absorber during equity sell-offs",
			"Always hedge exactly 100%",
			"Short additional US equities",
		],
		correctIndex: 1,
		explanation:
			"When foreign currency return is negatively correlated with foreign asset return (natural hedge), the optimal minimum-variance hedge ratio h* = 1 + ρ(R_asset, R_FX) × (σ_asset / σ_FX) is less than 1.0.",
	},
	{
		id: "cfa-l3-105",
		courseId: "cfa-l3",
		chapter: 5,
		chapterTitle: "Trading & Execution (Implementation Shortfall)",
		topic: "Perold Implementation Shortfall",
		question:
			"Implementation Shortfall decomposes total trading cost into Explicit Costs, Delay Cost, Market Impact (Realized Profit/Loss), and:",
		options: [
			"Opportunity Cost (missed gains on the unexecuted portion of an order)",
			"Custodian audit fee",
			"Dividend withholding tax",
			"Management fee",
		],
		correctIndex: 0,
		explanation:
			"Implementation Shortfall compares the actual portfolio return against a paper portfolio executed instantaneously at the decision price, explicitly capturing Opportunity Cost on unfilled shares.",
	},
	{
		id: "cfa-l3-106",
		courseId: "cfa-l3",
		chapter: 6,
		chapterTitle: "GIPS® Standards & Fiduciary Governance",
		topic: "GIPS Composite Construction",
		question:
			"Under Global Investment Performance Standards (GIPS®), a firm MUST include in at least one composite:",
		options: [
			"Only its top-performing flagship accounts",
			"All actual, fee-paying, discretionary portfolios managed by the firm (with no cherry-picking)",
			"Simulated backtested model portfolios",
			"Non-discretionary advisory accounts",
		],
		correctIndex: 1,
		explanation:
			"GIPS requires every actual, fee-paying, discretionary portfolio to be included in at least one composite to prevent survivorship and cherry-picking bias.",
	},

	// =========================================================================
	// CFA® CERTIFICATE IN ESG INVESTING (cfa-esg)
	// =========================================================================
	{
		id: "cfa-esg-101",
		courseId: "cfa-esg",
		chapter: 1,
		chapterTitle: "Environmental Factors & Climate Risk",
		topic: "GHG Protocol Scope 1, 2 & 3 Emissions",
		question:
			"Under the Greenhouse Gas (GHG) Protocol, emissions from purchased electricity consumed by a company's manufacturing plant are classified as:",
		options: ["Scope 1 (Direct)", "Scope 2 (Indirect — purchased energy)", "Scope 3 (Upstream/Downstream value chain)", "Non-reportable emissions"],
		correctIndex: 1,
		explanation:
			"Scope 1 = direct owned emissions; Scope 2 = indirect emissions from purchased electricity/steam/heating; Scope 3 = all other upstream/downstream value-chain emissions (suppliers, product use).",
	},
	{
		id: "cfa-esg-102",
		courseId: "cfa-esg",
		chapter: 2,
		chapterTitle: "Indian BRSR & Global Reporting (ISSB / TCFD)",
		topic: "SEBI BRSR Core",
		question:
			"In India, SEBI's Business Responsibility and Sustainability Reporting (BRSR) Core framework requires top listed entities to obtain reasonable assurance on:",
		options: [
			"Only CSR spend receipts",
			"9 standardized ESG KPIs (GHG footprint, water, energy, circularity, employee well-being, gender diversity, etc.) and progressive value-chain disclosures",
			"Only executive compensation",
			"Quarterly revenue guidance",
		],
		correctIndex: 1,
		explanation:
			"SEBI's BRSR Core establishes 9 key quantitative ESG attributes with mandatory reasonable assurance for top listed companies and phased value-chain reporting.",
	},
	{
		id: "cfa-esg-103",
		courseId: "cfa-esg",
		chapter: 3,
		chapterTitle: "ESG Integration & Stewardship",
		topic: "Best-in-Class vs Negative Screening",
		question:
			"An ESG equity fund invests across all Nifty 500 sectors (including energy and materials) but selects only the top 30% ESG-scoring companies within each sector. This approach is called:",
		options: ["Exclusionary / Negative Screening", "Best-in-Class (Positive Screening)", "Impact-only venture investing", "Passive market-cap indexing"],
		correctIndex: 1,
		explanation:
			"Best-in-Class screening selects ESG leaders within every industry peer group, preserving sector diversification while rewarding transition leaders.",
	},
	{
		id: "cfa-esg-104",
		courseId: "cfa-esg",
		chapter: 4,
		chapterTitle: "Corporate Governance & Proxy Voting",
		topic: "Dual-Class Shares & Minority Rights",
		question:
			"From an institutional ESG governance perspective, why are dual-class share structures with superior voting rights (SR shares) scrutinized closely?",
		options: [
			"They violate the 'one share, one vote' principle, potentially entrenching management and weakening minority shareholder accountability",
			"They always pay lower dividends",
			"They are banned globally",
			"They eliminate audit committees",
		],
		correctIndex: 0,
		explanation:
			"Unequal voting rights decouple economic ownership from voting control, increasing agency risk for minority investors unless paired with sunset clauses.",
	},
	{
		id: "cfa-esg-105",
		courseId: "cfa-esg",
		chapter: 5,
		chapterTitle: "Sustainable Fixed Income",
		topic: "Green Bonds vs Sustainability-Linked Bonds (SLBs)",
		question:
			"What is the key structural difference between a Use-of-Proceeds Green Bond and a Sustainability-Linked Bond (SLB)?",
		options: [
			"Green Bond proceeds are ring-fenced for eligible green projects, whereas SLB proceeds are for general corporate purposes with a coupon step-up/step-down tied to entity-level SPTs",
			"SLBs can only be issued by sovereign governments",
			"Green Bonds have no reporting requirements",
			"SLBs have zero credit risk",
		],
		correctIndex: 0,
		explanation:
			"Green Bonds restrict use of proceeds to eligible environmental assets; SLBs are general-purpose bonds whose financial terms (e.g., +25 bps coupon step-up) depend on meeting Sustainability Performance Targets (SPTs).",
	},
	{
		id: "cfa-esg-106",
		courseId: "cfa-esg",
		chapter: 6,
		chapterTitle: "Materiality & Greenwashing Risk",
		topic: "Double Materiality",
		question:
			"In European CSRD / ESG standards, 'Double Materiality' requires a company to assess BOTH:",
		options: [
			"Financial materiality (how sustainability issues affect company cash flows) AND Impact materiality (how the company's operations affect society and the environment)",
			"Equity and debt returns simultaneously",
			"Short-term and long-term P/E ratios",
			"Domestic and export revenues",
		],
		correctIndex: 0,
		explanation:
			"Double materiality looks both outside-in (financial risk to the firm) and inside-out (environmental/social impact caused by the firm).",
	},

	// =========================================================================
	// CWM® CHARTERED WEALTH MANAGER — INDIA (cwm-india)
	// =========================================================================
	{
		id: "cwm-in-101",
		courseId: "cwm-india",
		chapter: 1,
		chapterTitle: "Private Wealth & Family Office Architecture",
		topic: "Core-Satellite Portfolio Construction",
		question:
			"In an UHNI family office portfolio using a Core-Satellite strategy, what is the primary purpose of the 'Core' allocation (typically 65%–75%)?",
		options: [
			"High-frequency intraday options trading",
			"Low-cost, tax-efficient, diversified beta capture aligned to long-term strategic asset allocation",
			"Concentrated single-stock leveraged bets",
			"100% illiquid venture capital",
		],
		correctIndex: 1,
		explanation:
			"The Core delivers disciplined strategic beta at low cost/turnover, while Satellite sleeves (PMS, Cat-II/III AIFs, tactical themes) seek alpha and diversification.",
	},
	{
		id: "cwm-in-102",
		courseId: "cwm-india",
		chapter: 2,
		chapterTitle: "Wealth Taxation & Succession (India)",
		topic: "Private Irrevocable Discretionary Trust",
		question:
			"Why do Indian business promoters frequently use an Irrevocable Discretionary Private Family Trust for inter-generational succession planning?",
		options: [
			"To avoid filing PAN altogether",
			"To ring-fence family assets from business creditor claims, avoid probate delays, and ensure controlled staged distribution to heirs",
			"To pay 0% tax on all equity gains",
			"Because Wills are not legally valid in India",
		],
		correctIndex: 1,
		explanation:
			"An irrevocable trust created bonafide (outside insolvency look-back) provides asset ring-fencing, continuity without probate litigation, and structured governance across generations.",
	},
	{
		id: "cwm-in-103",
		courseId: "cwm-india",
		chapter: 3,
		chapterTitle: "Alternative Investments & PMS/AIF",
		topic: "High-Water Mark (HWM) in PMS",
		question:
			"A PMS portfolio starts at ₹100 Lakh, rises to ₹120 Lakh in Year 1 (performance fee paid), drops to ₹105 Lakh in Year 2, and recovers to ₹118 Lakh in Year 3. Under SEBI's High-Water Mark principle, how much performance fee is chargeable in Year 3?",
		options: ["20% on ₹13 Lakh recovery", "Zero — because ₹118 Lakh is still below the ₹120 Lakh High-Water Mark", "20% on ₹18 Lakh", "10% flat fee"],
		correctIndex: 1,
		explanation:
			"Under SEBI PMS Regulations, performance fees can ONLY be charged on incremental gains above the highest previous NAV/value (₹120 Lakh HWM) on which fees were paid.",
	},
	{
		id: "cwm-in-104",
		courseId: "cwm-india",
		chapter: 4,
		chapterTitle: "Cross-Border Wealth & LRS / FEMA",
		topic: "RBI LRS Annual Cap",
		question:
			"Under RBI's Liberalised Remittance Scheme (LRS), what is the maximum amount a resident individual can remit abroad per financial year for permissible capital and current account transactions (including global equities)?",
		options: ["USD 1,00,000", "USD 2,50,000 per financial year per resident individual", "USD 5,00,000", "USD 10,00,000"],
		correctIndex: 1,
		explanation:
			"LRS permits resident individuals (including minors) to remit up to USD 250,000 per financial year, subject to applicable TCS provisions under §206C(1G).",
	},
	{
		id: "cwm-in-105",
		courseId: "cwm-india",
		chapter: 5,
		chapterTitle: "Behavioral Wealth Management",
		topic: "Disposition Effect",
		question:
			"An HNI client insists on immediately booking profits on a winning stock up +20% while refusing to sell a fundamentally broken stock down −45% 'until it comes back to cost'. Which behavioral bias is this?",
		options: ["Availability bias", "Disposition Effect (rooted in Loss Aversion)", "Recency bias", "Confirmation bias"],
		correctIndex: 1,
		explanation:
			"The Disposition Effect causes investors to sell winners too early and hold losers too long because realizing a loss triggers disproportionate psychological pain.",
	},
	{
		id: "cwm-in-106",
		courseId: "cwm-india",
		chapter: 6,
		chapterTitle: "Fixed Income & Real Estate Wealth",
		topic: "REIT Distribution Requirement (SEBI)",
		question:
			"Under SEBI REIT Regulations, what minimum percentage of Net Distributable Cash Flows (NDCF) must an Indian REIT distribute to its unitholders at least semi-annually?",
		options: ["50%", "75%", "90%", "100%"],
		correctIndex: 2,
		explanation:
			"SEBI mandates that REITs and InvITs distribute at least 90% of their Net Distributable Cash Flows (NDCF) to unitholders.",
	},

	// =========================================================================
	// QPFP® QUALIFIED PERSONAL FINANCE PROFESSIONAL (qpfp-india)
	// =========================================================================
	{
		id: "qpfp-in-101",
		courseId: "qpfp-india",
		chapter: 1,
		chapterTitle: "Personal Financial Ratios & Budgeting",
		topic: "Emergency Fund Sizing",
		question:
			"For a dual-income household with ₹1.20 lakh monthly mandatory living expenses (including EMIs), what is the standard personal finance benchmark for a liquid emergency fund?",
		options: [
			"1 month of expenses in equity mid-cap funds",
			"6 months of mandatory expenses (₹7.20 lakh) in liquid funds / sweep-in FDs",
			"24 months of expenses in real estate",
			"Zero emergency fund if they own credit cards",
		],
		correctIndex: 1,
		explanation:
			"Standard financial planning prescribes 3–6 months of mandatory expenses (6–12 months for single-income/business households) parked in instant-liquidity, low-volatility instruments.",
	},
	{
		id: "qpfp-in-102",
		courseId: "qpfp-india",
		chapter: 2,
		chapterTitle: "Risk Management & Insurance Planning",
		topic: "Term Insurance vs Endowment",
		question:
			"A 32-year-old primary earner with ₹24 lakh annual income, ₹80 lakh home loan, and two young children needs ₹2.5 Cr life cover on a tight budget. Which product is most appropriate?",
		options: [
			"Pure Term Life Insurance Plan (high sum assured at low premium)",
			"Money-back endowment plan with ₹10 lakh cover",
			"Single-premium ULIP",
			"Child savings plan only",
		],
		correctIndex: 0,
		explanation:
			"Pure Term Insurance separates protection from investment, providing high risk cover (10–15× annual income + liabilities) at a fraction of endowment premiums.",
	},
	{
		id: "qpfp-in-103",
		courseId: "qpfp-india",
		chapter: 3,
		chapterTitle: "Goal-Based Mutual Fund Investing",
		topic: "Glide Path Near Goal Maturity",
		question:
			"A parent has been running an equity SIP for 12 years for their daughter's college tuition due in 18 months. What is the most prudent portfolio action now?",
		options: [
			"Shift 100% into small-cap funds for final acceleration",
			"Systematically transfer (STP) accumulated corpus into Arbitrage / Liquid / Short-Duration Debt funds to protect against sequence-of-returns risk",
			"Stop monitoring until the admission date",
			"Leverage the portfolio with margin funding",
		],
		correctIndex: 1,
		explanation:
			"De-risking via a glide path 18–24 months before a non-negotiable goal prevents a sudden equity drawdown from derailing the goal.",
	},
	{
		id: "qpfp-in-104",
		courseId: "qpfp-india",
		chapter: 4,
		chapterTitle: "Retirement Corpus & Inflation",
		topic: "Inflation-Adjusted Retirement Expense",
		question:
			"A 35-year-old spends ₹10 lakh/year today and plans to retire at age 60 (25 years away). Assuming 6% annual inflation, what will their annual expense be in Year 1 of retirement?",
		options: ["₹25.00 lakh", "₹42.92 lakh", "₹32.07 lakh", "₹16.00 lakh"],
		correctIndex: 1,
		explanation:
			"FV = ₹10L × (1.06)^25 = ₹10L × 4.29187 ≈ ₹42.92 lakh/year.",
	},
	{
		id: "qpfp-in-105",
		courseId: "qpfp-india",
		chapter: 5,
		chapterTitle: "Debt Management & Credit Score",
		topic: "Avalanche vs Snowball Method",
		question:
			"Between the Debt Avalanche and Debt Snowball payoff methods, which minimizes total interest paid over time?",
		options: [
			"Debt Avalanche — paying minimums on all debts while directing surplus cash to the HIGHEST interest rate debt first (e.g., 36%–42% credit card)",
			"Debt Snowball — paying the smallest balance first regardless of interest rate",
			"Paying equal amounts across all loans",
			"Closing the oldest credit card immediately",
		],
		correctIndex: 0,
		explanation:
			"Debt Avalanche is mathematically optimal for minimizing interest cost, while Debt Snowball optimizes behavioral momentum.",
	},
	{
		id: "qpfp-in-106",
		courseId: "qpfp-india",
		chapter: 6,
		chapterTitle: "Nomination vs Will & Estate Basics",
		topic: "Nominee Legal Status",
		question:
			"In Indian law (outside Section 39 Beneficial Nominee for life insurance), what is the legal status of a nominee on a bank account or mutual fund folio?",
		options: [
			"Absolute owner overriding a valid Will",
			"Custodian/trustee who receives proceeds for smooth discharge by the institution and must distribute them to legal heirs as per the Will or succession law",
			"Immune from legal heir claims",
			"Taxed at 30% gift tax",
		],
		correctIndex: 1,
		explanation:
			"Except for Beneficial Nominees under §39 of the Insurance Act (spouse/parents/children), a nominee acts as a custodian; ownership passes per the Will or applicable Succession Act.",
	},

	// =========================================================================
	// CMT® LEVEL 1 (cmt-l1)
	// =========================================================================
	{
		id: "cmt-l1-101",
		courseId: "cmt-l1",
		chapter: 1,
		chapterTitle: "Dow Theory & Market Trends",
		topic: "Volume Confirmation Principle",
		question:
			"According to classical Dow Theory, in a healthy primary uptrend, how should trading volume behave?",
		options: [
			"Volume should expand during rallies (in the direction of the primary trend) and contract during secondary pullbacks",
			"Volume should surge during every pullback and dry up on breakouts",
			"Volume is irrelevant in Dow Theory",
			"Volume must remain flat across all sessions",
		],
		correctIndex: 0,
		explanation:
			"Dow Theory states 'volume must confirm the trend' — rising participation on rallies and lighter volume on corrections signals institutional accumulation.",
	},
	{
		id: "cmt-l1-102",
		courseId: "cmt-l1",
		chapter: 2,
		chapterTitle: "Momentum Oscillators (RSI & MACD)",
		topic: "Bearish Divergence",
		question:
			"Nifty 50 prints a higher price high at 26,200, while its 14-period RSI prints a LOWER peak (64 vs prior 74). Technical analysts interpret this pattern as:",
		options: [
			"Bullish breakout confirmation",
			"Negative (Bearish) Divergence warning of waning upward momentum and potential reversal/consolidation",
			"Golden Cross",
			"Oversold capitulation",
		],
		correctIndex: 1,
		explanation:
			"Bearish divergence occurs when price makes higher highs but momentum (RSI/MACD) makes lower highs, signaling weakening buying thrust.",
	},
	{
		id: "cmt-l1-103",
		courseId: "cmt-l1",
		chapter: 3,
		chapterTitle: "Chart Patterns & Measured Moves",
		topic: "Head & Shoulders Price Target",
		question:
			"A stock forms a Head & Shoulders top with the Head at ₹600 and a horizontal Neckline at ₹520. Upon a high-volume breakdown below ₹520, what is the classical measured-move downside target?",
		options: ["₹480", "₹440", "₹500", "₹400"],
		correctIndex: 1,
		explanation:
			"Pattern height = Head (₹600) − Neckline (₹520) = ₹80. Measured-move target = Neckline − Height = ₹520 − ₹80 = ₹440.",
	},
	{
		id: "cmt-l1-104",
		courseId: "cmt-l1",
		chapter: 4,
		chapterTitle: "Moving Averages & Volatility",
		topic: "Bollinger Band Squeeze",
		question:
			"When Bollinger Bands (±2σ around 20-period SMA) narrow sharply to multi-month lows (a 'Bollinger Squeeze'), what does it signal?",
		options: [
			"Volatility contraction that typically precedes a sharp directional volatility expansion (breakout)",
			"Guaranteed upward rally",
			"Permanent sideways market forever",
			"Zero trading volume",
		],
		correctIndex: 0,
		explanation:
			"Volatility is mean-reverting; extreme compression (squeeze) warns of an impending high-momentum expansion, though direction is confirmed by the breakout.",
	},
	{
		id: "cmt-l1-105",
		courseId: "cmt-l1",
		chapter: 5,
		chapterTitle: "Market Breadth & Sentiment",
		topic: "Advance-Decline Line & India VIX",
		question:
			"When a benchmark index hits new highs while the cumulative Advance-Decline (A-D) Line trends downward, this indicates:",
		options: [
			"Broad-based bull market participation",
			"Narrowing market breadth (only a few mega-caps lifting the index), a classic late-cycle warning",
			"Low systemic risk",
			"Rising small-cap outperformance",
		],
		correctIndex: 1,
		explanation:
			"A diverging A-D Line reveals internal deterioration beneath the headline index, often preceding broader market corrections.",
	},
	{
		id: "cmt-l1-106",
		courseId: "cmt-l1",
		chapter: 6,
		chapterTitle: "Relative Strength & Intermarket Analysis",
		topic: "Ratio Chart (Relative Strength)",
		question:
			"An analyst plots the price ratio of Nifty Bank divided by Nifty 50 (Nifty Bank / Nifty 50) and observes a sustained uptrend. This means:",
		options: [
			"Nifty Bank is outperforming Nifty 50 on a relative basis (even if both are rising or falling)",
			"Nifty Bank must be positive in absolute terms",
			"Nifty 50 is outperforming Nifty Bank",
			"Interest rates are zero",
		],
		correctIndex: 0,
		explanation:
			"A rising ratio chart (A/B) measures relative outperformance of asset A over benchmark B, independent of absolute market direction.",
	},

	// =========================================================================
	// NCFM MODULES (ncfm-capital-market, ncfm-derivatives, ncfm-technical-analysis, ncfm-financial-modeling)
	// =========================================================================
	{
		id: "ncfm-cm-101",
		courseId: "ncfm-capital-market",
		chapter: 1,
		chapterTitle: "NSE NEAT Trading & Order Matching",
		topic: "Price-Time Priority",
		question:
			"On NSE's electronic limit order book (NEAT), passive limit orders are matched strictly according to:",
		options: [
			"Order Size-Time priority (largest order first)",
			"Price-Time priority (best price first; at the same price, earliest timestamp first)",
			"Broker net-worth priority",
			"Random lottery",
		],
		correctIndex: 1,
		explanation:
			"NSE's continuous market matches orders using strict Price-Time priority: highest bid and lowest ask first, breaking ties by earliest entry timestamp.",
	},
	{
		id: "ncfm-cm-102",
		courseId: "ncfm-capital-market",
		chapter: 2,
		chapterTitle: "Pre-Open Call Auction & Circuit Filters",
		topic: "Index-Based Market-Wide Circuit Breakers",
		question:
			"Under SEBI's market-wide circuit breaker system (triggered at 10%, 15%, and 20% index movement), what happens if Nifty 50 or Sensex moves by 20% at any time during the trading day?",
		options: [
			"15-minute trading halt",
			"45-minute trading halt",
			"Trading is halted for the remainder of the day",
			"Only F&O trading stops while cash continues",
		],
		correctIndex: 2,
		explanation:
			"A 20% market-wide index move triggers an immediate trading halt for the remainder of the trading day across equity and equity derivatives markets.",
	},
	{
		id: "ncfm-cm-103",
		courseId: "ncfm-capital-market",
		chapter: 3,
		chapterTitle: "Clearing, Settlement & Auctions",
		topic: "Short Delivery Auction",
		question:
			"If a seller fails to deliver shares on T+1 pay-in, how does NCL (NSE Clearing Limited) resolve the short delivery?",
		options: [
			"Cancels the buyer's trade without compensation",
			"Conducts a buy-in auction on the exchange to procure shares (or closes out at prescribed close-out price) at the defaulting seller's cost",
			"Gives the seller 30 extra days",
			"Debits the buyer's account",
		],
		correctIndex: 1,
		explanation:
			"NCL conducts an auction market buy-in to deliver shares to the buyer, recovering any price differential and penalty from the defaulting seller.",
	},
	{
		id: "ncfm-cm-104",
		courseId: "ncfm-capital-market",
		chapter: 4,
		chapterTitle: "Margins & Risk Management",
		topic: "VaR + ELM Margin",
		question:
			"In the equity cash segment, upfront margins collected by Clearing Corporations from trading members consist primarily of:",
		options: [
			"Only Stamp Duty",
			"VaR Margin + Extreme Loss Margin (ELM) + Mark-to-Market (MTM) losses",
			"100% cash for all trades",
			"Only STT",
		],
		correctIndex: 1,
		explanation:
			"Cash market risk management combines 99% VaR margin, Extreme Loss Margin (ELM) for tail events, and daily MTM settlement.",
	},
	{
		id: "ncfm-cm-105",
		courseId: "ncfm-capital-market",
		chapter: 5,
		chapterTitle: "Indices & Free-Float Methodology",
		topic: "Nifty 50 Weighting",
		question:
			"How are constituent weights calculated in the Nifty 50 index?",
		options: [
			"Equal-weighted (2% each)",
			"Price-weighted (like Dow Jones)",
			"Free-Float Market Capitalization weighted (excluding promoter/locked-in shares)",
			"Revenue-weighted",
		],
		correctIndex: 2,
		explanation:
			"Nifty 50 uses Free-Float Market Capitalization weighting so index weights reflect readily tradable public float.",
	},
	{
		id: "ncfm-cm-106",
		courseId: "ncfm-capital-market",
		chapter: 6,
		chapterTitle: "Surveillance & GSM/ASM",
		topic: "Additional Surveillance Measure (ASM)",
		question:
			"Why do Indian stock exchanges place certain stocks under the Additional Surveillance Measure (ASM) framework?",
		options: [
			"To guarantee higher returns for retail investors",
			"To alert investors and curb excessive price/volume volatility, high client concentration, or sudden valuation spikes through tighter margins and trade-to-trade settlement",
			"To delist the company automatically",
			"To waive brokerage fees",
		],
		correctIndex: 1,
		explanation:
			"ASM is a preventive market integrity measure applying higher margins (up to 100%) and 5% price bands on stocks showing abnormal volatility or concentration.",
	},

	{
		id: "ncfm-der-101",
		courseId: "ncfm-derivatives",
		chapter: 1,
		chapterTitle: "Futures Pricing & Cost of Carry",
		topic: "Fair Value of Equity Futures",
		question:
			"Spot Nifty is 24,000, risk-free rate is 6% p.a., and dividend yield is 1% p.a. What is the approximate 1-month (T = 1/12) theoretical fair value of Nifty Futures using continuous compounding?",
		options: ["24,000", "24,100", "24,250", "23,900"],
		correctIndex: 1,
		explanation:
			"F = S × e^((r − q)T) ≈ 24,000 × (1 + (0.06 − 0.01)/12) = 24,000 × 1.004167 ≈ 24,100.",
	},
	{
		id: "ncfm-der-102",
		courseId: "ncfm-derivatives",
		chapter: 2,
		chapterTitle: "Option Strategies & Payoffs",
		topic: "Long Straddle Breakevens",
		question:
			"A trader buys a Nifty 24,000 Call at ₹220 and a Nifty 24,000 Put at ₹180 (same expiry). What are the upper and lower breakeven points at expiry?",
		options: [
			"24,220 and 23,820",
			"24,400 and 23,600",
			"24,040 and 23,960",
			"24,180 and 23,780",
		],
		correctIndex: 1,
		explanation:
			"Total premium paid = ₹220 + ₹180 = ₹400. Upper BE = 24,000 + 400 = 24,400; Lower BE = 24,000 − 400 = 23,600.",
	},
	{
		id: "ncfm-der-103",
		courseId: "ncfm-derivatives",
		chapter: 3,
		chapterTitle: "Delta Hedging & Gamma",
		topic: "ATM Option Delta",
		question:
			"For an At-The-Money (ATM) European Call option with moderate time to expiry, the Delta is approximately:",
		options: ["0.00", "+0.50", "+1.00", "−0.50"],
		correctIndex: 1,
		explanation:
			"ATM Call delta is close to +0.50 (ATM Put delta ≈ −0.50), moving toward +1.00 deep ITM and 0 deep OTM.",
	},
	{
		id: "ncfm-der-104",
		courseId: "ncfm-derivatives",
		chapter: 4,
		chapterTitle: "Settlement & Physical Delivery",
		topic: "Stock vs Index Derivatives Settlement",
		question:
			"On NSE F&O segment, how are Index Futures/Options settled at expiry versus Single-Stock Futures/Options?",
		options: [
			"Both are physically settled",
			"Index derivatives are Cash-Settled, whereas Single-Stock F&O contracts are compulsorily Physically Settled upon expiry",
			"Both are cash-settled",
			"Index derivatives are physically settled",
		],
		correctIndex: 1,
		explanation:
			"SEBI mandated physical delivery settlement for all single-stock F&O contracts to curb expiry-day manipulation, while index contracts remain cash-settled.",
	},
	{
		id: "ncfm-der-105",
		courseId: "ncfm-derivatives",
		chapter: 5,
		chapterTitle: "SPAN & Exposure Margins",
		topic: "Option Buyer vs Seller Margin",
		question:
			"Why is an option BUYER not required to post SPAN initial margin, whereas an option WRITER (seller) must post full SPAN + Exposure margin?",
		options: [
			"Option buyer's maximum loss is strictly capped at the upfront premium already paid, while option seller faces potentially large/unlimited loss",
			"Option buyers never lose money",
			"SEBI waives margins for all retail traders",
			"Option sellers receive guaranteed profit",
		],
		correctIndex: 0,
		explanation:
			"An option buyer's risk is limited to the premium paid upfront; the option writer carries asymmetric downside obligation requiring SPAN + Exposure margin.",
	},
	{
		id: "ncfm-der-106",
		courseId: "ncfm-derivatives",
		chapter: 6,
		chapterTitle: "Open Interest & PCR Analysis",
		topic: "Short Covering Signal",
		question:
			"If a stock's futures price RISES sharply while Open Interest (OI) FALLS significantly, derivatives desks interpret this as:",
		options: [
			"Long build-up",
			"Short covering (existing short sellers buying back contracts to close positions)",
			"Short build-up",
			"Long unwinding",
		],
		correctIndex: 1,
		explanation:
			"Price ↑ + OI ↓ = Short Covering; Price ↑ + OI ↑ = Long Build-Up; Price ↓ + OI ↑ = Short Build-Up; Price ↓ + OI ↓ = Long Unwinding.",
	},

	{
		id: "ncfm-ta-101",
		courseId: "ncfm-technical-analysis",
		chapter: 1,
		chapterTitle: "Candlestick Reversal Patterns",
		topic: "Bullish Engulfing",
		question:
			"After a prolonged downtrend, a small red candle is completely engulfed by a large green candle opening below the prior close and closing above the prior open. This pattern is:",
		options: ["Hanging Man", "Bullish Engulfing reversal pattern", "Dark Cloud Cover", "Evening Star"],
		correctIndex: 1,
		explanation:
			"A Bullish Engulfing candle at the bottom of a downtrend signals decisive buyer takeover, especially when confirmed by above-average volume.",
	},
	{
		id: "ncfm-ta-102",
		courseId: "ncfm-technical-analysis",
		chapter: 2,
		chapterTitle: "Support, Resistance & Role Reversal",
		topic: "Polarity Principle",
		question:
			"According to the Technical Analysis 'Polarity Principle', once a major multi-month resistance level at ₹1,000 is decisively broken on the upside:",
		options: [
			"The ₹1,000 zone often flips to act as a future Support level on pullbacks",
			"₹1,000 becomes irrelevant forever",
			"The stock must fall back to ₹500",
			"Volume must drop to zero",
		],
		correctIndex: 0,
		explanation:
			"Former resistance becomes new support (and vice versa) due to trader memory, trapped shorts covering at breakeven, and missed buyers entering on retests.",
	},
	{
		id: "ncfm-ta-103",
		courseId: "ncfm-technical-analysis",
		chapter: 3,
		chapterTitle: "Trend Indicators (EMA & ADX)",
		topic: "ADX Interpretation",
		question:
			"What does a rising Average Directional Index (ADX) reading above 30 indicate?",
		options: [
			"A strong trending market (either strongly UP or strongly DOWN — ADX measures trend strength, not direction)",
			"Strictly a bullish market",
			"A choppy range-bound market",
			"Imminent market crash",
		],
		correctIndex: 0,
		explanation:
			"ADX quantifies trend strength irrespective of direction; +DI vs −DI indicates whether the strong trend is bullish or bearish.",
	},
	{
		id: "ncfm-ta-104",
		courseId: "ncfm-technical-analysis",
		chapter: 4,
		chapterTitle: "Fibonacci Retracements",
		topic: "Key Fibonacci Levels",
		question:
			"A stock rallies from ₹200 to ₹400. At what price level does the classical 61.8% Fibonacci retracement sit?",
		options: ["₹323.60", "₹300.00", "₹276.40", "₹240.00"],
		correctIndex: 2,
		explanation:
			"Rally height = ₹200. 61.8% retracement = ₹400 − (0.618 × ₹200) = ₹400 − ₹123.60 = ₹276.40.",
	},
	{
		id: "ncfm-ta-105",
		courseId: "ncfm-technical-analysis",
		chapter: 5,
		chapterTitle: "Risk Management & Position Sizing",
		topic: "Fixed-Fractional Position Sizing",
		question:
			"A trader has ₹10,00,000 capital and caps risk at 1% (₹10,000) per trade. If entry is ₹500 and stop-loss is ₹475 (₹25 risk/share), how many shares should they buy?",
		options: ["200 shares", "400 shares", "1,000 shares", "2,000 shares"],
		correctIndex: 1,
		explanation:
			"Position Size = Max Risk (₹10,000) / Stop-Loss Distance (₹25) = 400 shares.",
	},
	{
		id: "ncfm-ta-106",
		courseId: "ncfm-technical-analysis",
		chapter: 6,
		chapterTitle: "Gaps & Breakouts",
		topic: "Breakaway vs Exhaustion Gap",
		question:
			"A price gap that occurs on massive volume at the END of a steep parabolic uptrend and gets filled quickly within a few sessions is most likely an:",
		options: ["Common Gap", "Breakaway Gap", "Runaway Gap", "Exhaustion Gap"],
		correctIndex: 3,
		explanation:
			"Exhaustion gaps appear near trend blow-offs when late buyers capitulate in, and rapid gap-fill confirms trend reversal.",
	},

	{
		id: "ncfm-fm-101",
		courseId: "ncfm-financial-modeling",
		chapter: 1,
		chapterTitle: "3-Statement Model Linkages",
		topic: "Depreciation Impact Across Statements",
		question:
			"In a linked 3-statement financial model, if Depreciation increases by ₹10 Cr (tax rate 25%), what is the net impact on Ending Cash on the Balance Sheet?",
		options: [
			"Cash decreases by ₹10 Cr",
			"Cash INCREASES by ₹2.5 Cr (the depreciation tax shield)",
			"Cash decreases by ₹7.5 Cr",
			"Zero impact on Cash",
		],
		correctIndex: 1,
		explanation:
			"EBIT falls by ₹10 Cr → Taxes fall by ₹2.5 Cr → Net Income falls by ₹7.5 Cr. On Cash Flow Statement, add back +₹10 Cr non-cash depreciation → Net Cash increases by +₹2.5 Cr.",
	},
	{
		id: "ncfm-fm-102",
		courseId: "ncfm-financial-modeling",
		chapter: 2,
		chapterTitle: "Working Capital & Cash Conversion Cycle",
		topic: "Increase in Accounts Receivable",
		question:
			"In a Cash Flow Statement, an increase in Accounts Receivable (Trade Debtors) of ₹15 Cr during the year represents a:",
		options: [
			"Cash inflow of ₹15 Cr",
			"Cash outflow (use of cash) of ₹15 Cr",
			"Non-cash financing item",
			"Increase in EBITDA",
		],
		correctIndex: 1,
		explanation:
			"An increase in an operating current asset (Receivables or Inventory) ties up cash and is subtracted in Operating Cash Flow.",
	},
	{
		id: "ncfm-fm-103",
		courseId: "ncfm-financial-modeling",
		chapter: 3,
		chapterTitle: "DCF & Terminal Value",
		topic: "Gordon Growth Terminal Value Formula",
		question:
			"Year-5 projected FCFF is ₹100 Cr, WACC is 11%, and perpetual terminal growth rate is 5%. What is the Terminal Value at the end of Year 5?",
		options: ["₹1,666.67 Cr", "₹1,750.00 Cr", "₹2,000.00 Cr", "₹909.09 Cr"],
		correctIndex: 1,
		explanation:
			"TV_5 = FCFF_5 × (1 + g) / (WACC − g) = 100 × 1.05 / (0.11 − 0.05) = 105 / 0.06 = ₹1,750.00 Cr.",
	},
	{
		id: "ncfm-fm-104",
		courseId: "ncfm-financial-modeling",
		chapter: 4,
		chapterTitle: "Enterprise Value to Equity Value Bridge",
		topic: "Minority Interest & Cash Adjustment",
		question:
			"To move from Enterprise Value (EV) to Implied Equity Value, an analyst must:",
		options: [
			"Add Debt and subtract Cash",
			"Subtract Total Debt, Preferred Stock & Minority Interest, and ADD Cash & Marketable Securities",
			"Divide by EBITDA",
			"Subtract Working Capital",
		],
		correctIndex: 1,
		explanation:
			"EV = Equity + Debt + Preferred + Minority Interest − Cash ⇒ Equity Value = EV − Debt − Preferred − Minority Interest + Cash.",
	},
	{
		id: "ncfm-fm-105",
		courseId: "ncfm-financial-modeling",
		chapter: 5,
		chapterTitle: "Excel Best Practices & Sensitivity",
		topic: "Two-Way Data Table",
		question:
			"Which Excel tool is standard for displaying how DCF Implied Share Price changes simultaneously across a grid of WACC (rows) and Terminal Growth Rate (columns)?",
		options: ["Goal Seek", "Two-Variable Data Table (What-If Analysis)", "Pivot Chart", "VLOOKUP"],
		correctIndex: 1,
		explanation:
			"A Two-Variable Data Table dynamically computes output sensitivity across any two input assumptions (e.g., WACC vs terminal growth or exit multiple).",
	},
	{
		id: "ncfm-fm-106",
		courseId: "ncfm-financial-modeling",
		chapter: 6,
		chapterTitle: "Credit & Coverage Ratios",
		topic: "Interest Coverage Ratio",
		question:
			"A company reports EBITDA of ₹60 Cr, Depreciation of ₹15 Cr, and Interest Expense of ₹9 Cr. What is its EBIT Interest Coverage Ratio?",
		options: ["6.67x", "5.00x", "4.00x", "8.33x"],
		correctIndex: 1,
		explanation:
			"EBIT = EBITDA − D&A = ₹60 Cr − ₹15 Cr = ₹45 Cr. EBIT Interest Coverage = ₹45 Cr / ₹9 Cr = 5.00x.",
	},

	// =========================================================================
	// WAVE 4: PRACTITIONER BOOTCAMPS & CAMPUS B2B
	// =========================================================================
	{
		id: "prac-ria-101",
		courseId: "prac-ria-compliance",
		chapter: 1,
		chapterTitle: "IAASB / RAASB Registration & Deposits",
		topic: "SEBI IA Regulations 2024–2026 Deposit",
		question:
			"Under SEBI's revised Investment Advisers Regulations (2024–2026), net-worth requirements were replaced with a lien-marked deposit based on client count. What is the deposit required for an IA serving up to 150 clients?",
		options: ["₹1 lakh", "₹2 lakh", "₹5 lakh", "₹10 lakh"],
		correctIndex: 0,
		explanation:
			"SEBI replaced net-worth with tiered lien-marked deposits: up to 150 clients = ₹1 lakh; 151–300 = ₹2 lakh; 301–1,000 = ₹5 lakh; >1,000 = ₹10 lakh.",
	},
	{
		id: "prac-ria-102",
		courseId: "prac-ria-compliance",
		chapter: 2,
		chapterTitle: "CeFCoM & Fee Caps",
		topic: "Fixed vs AUA Fee Limits",
		question:
			"Under SEBI IA Regulations, what are the maximum annual advisory fee caps for individual/HUF clients under Fixed Fee vs AUA mode (subject to periodic CII inflation adjustment)?",
		options: [
			"₹1,51,000 Fixed Fee (CII-adjusted) OR 2.5% of AUA per annum per family",
			"₹5,00,000 Fixed Fee OR 5% of AUA",
			"No cap if client signs consent",
			"1% of AUA only",
		],
		correctIndex: 0,
		explanation:
			"SEBI permits RIAs to charge either up to 2.5% of AUA or ₹1,51,000 (CII-indexed from ₹1,25,000) per family per annum, with optional advance collection up to 1 year.",
	},
	{
		id: "prac-ria-103",
		courseId: "prac-ria-compliance",
		chapter: 3,
		chapterTitle: "Client Risk Profiling & Segregation",
		topic: "Advisory vs Distribution Segregation",
		question:
			"Can a SEBI-registered Individual Investment Adviser (RIA) simultaneously earn mutual fund trail commissions (ARN) from the SAME client family?",
		options: [
			"Yes, if disclosed on invoice",
			"No — strict client-level segregation bars charging both advisory fees and distribution commissions from the same client/family",
			"Yes, for debt funds only",
			"Yes, if AUM exceeds ₹50 lakh",
		],
		correctIndex: 1,
		explanation:
			"SEBI mandates strict segregation: an individual RIA cannot offer distribution services at all; non-individual RIAs must maintain separate departments with zero client-level overlap.",
	},
	{
		id: "prac-ria-104",
		courseId: "prac-ria-compliance",
		chapter: 4,
		chapterTitle: "AI/ML Disclosures & FASP-AI Governance",
		topic: "SEBI AI Tool Responsibility",
		question:
			"When a SEBI-registered RIA or RA uses AI tools for portfolio analytics or research drafting, who bears sole regulatory responsibility for data privacy, accuracy, and compliance?",
		options: [
			"The third-party AI software vendor",
			"The SEBI-registered RIA / RA itself, along with mandatory upfront disclosure of AI usage to clients",
			"No one — AI outputs are exempt from SEBI audit",
			"Only the client",
		],
		correctIndex: 1,
		explanation:
			"SEBI's 2024–2025 AI circular places 100% legal accountability on the registered intermediary for any AI-assisted output, mandating client disclosure and human advisor sign-off.",
	},
	{
		id: "prac-ria-105",
		courseId: "prac-ria-compliance",
		chapter: 5,
		chapterTitle: "Annual Compliance Audit & SMART ODR",
		topic: "SMART ODR Escalation",
		question:
			"If an investor is dissatisfied with a SEBI intermediary's resolution on SCORES 2.0, what is SEBI's mandatory online dispute resolution portal?",
		options: ["Lok Adalat only", "SMART ODR (Online Conciliation and Arbitration)", "NCLT", "Consumer Forum only"],
		correctIndex: 1,
		explanation:
			"SEBI's SMART ODR platform provides time-bound online conciliation and arbitration for securities market disputes.",
	},
	{
		id: "prac-ria-106",
		courseId: "prac-ria-compliance",
		chapter: 6,
		chapterTitle: "Advertisement Code & Performance Claims",
		topic: "Past Performance Validation (PaRRVA)",
		question:
			"Under SEBI's Advertisement Code for RIAs and RAs, which of the following is STRICTLY prohibited in social media or website marketing?",
		options: [
			"Displaying SEBI registration number and standard risk disclaimers",
			"Promising assured/guaranteed returns, using superlatives ('best/guaranteed multibagger'), or showcasing unverified past performance claims",
			"Publishing educational explainers on asset allocation",
			"Linking to official NISM/SEBI investor charters",
		],
		correctIndex: 1,
		explanation:
			"SEBI strictly prohibits assured-return language, exaggerated claims, and unverified performance testimonials; past performance can only be displayed via SEBI-recognized validation agencies (PaRRVA).",
	},

	{
		id: "prac-hni-101",
		courseId: "prac-hni-tax-nri",
		chapter: 1,
		chapterTitle: "Tax-Loss & Tax-Gain Harvesting",
		topic: "Annual ₹1.25L §112A Tax-Gain Harvesting",
		question:
			"How does annual Tax-Gain Harvesting under Section 112A benefit a long-term Indian equity investor?",
		options: [
			"It eliminates STT",
			"By realizing up to ₹1,25,000 of tax-free equity LTCG every financial year and repurchasing, stepping up the cost basis to reduce future tax",
			"It converts equity into tax-free debt",
			"It lets investors claim ₹1.25L against salary income",
		],
		correctIndex: 1,
		explanation:
			"Since India has no wash-sale rule for equity LTCG harvesting, booking up to ₹1.25L LTCG annually steps up acquisition cost tax-free (saving ₹15,625+ per year per family PAN).",
	},
	{
		id: "prac-hni-102",
		courseId: "prac-hni-tax-nri",
		chapter: 2,
		chapterTitle: "NRI / FEMA & Repatriation",
		topic: "NRE vs NRO Account Taxation & Repatriation",
		question:
			"Which statement accurately compares NRE (Non-Resident External) and NRO (Non-Resident Ordinary) bank accounts for an NRI under FEMA?",
		options: [
			"NRE interest is tax-free in India and freely repatriable; NRO interest is taxable (30% + cess TDS, subject to DTAA) with repatriation capped at USD 1 million/FY",
			"Both NRE and NRO interest are 100% tax-free",
			"NRO funds are freely repatriable without any CA certificate (Form 15CA/15CB)",
			"NRE accounts can freely receive Indian rental income",
		],
		correctIndex: 0,
		explanation:
			"NRE holds foreign-source income (tax-free interest, full repatriability); NRO holds Indian-source income like rent/dividends (taxable, USD 1M/FY repatriation cap via Form 15CA/15CB).",
	},
	{
		id: "prac-hni-103",
		courseId: "prac-hni-tax-nri",
		chapter: 3,
		chapterTitle: "HUF & Private Family Trusts",
		topic: "Clubbing Provisions (§64)",
		question:
			"An HNI transfers ₹50 lakh of listed shares as a gift to his spouse without adequate consideration, and the spouse earns ₹6 lakh dividend and ₹4 lakh capital gain. Who is taxed on this income?",
		options: [
			"The spouse exclusively",
			"Clubbed in the hands of the HNI transferor under Section 64(1)(iv) (though second-generation income earned by reinvesting that ₹10L is taxed in the spouse's hands)",
			"Completely exempt as family gift",
			"Taxed in the hands of the HUF",
		],
		correctIndex: 1,
		explanation:
			"Section 64(1)(iv) clubs direct income from assets transferred to a spouse without consideration, but income earned on reinvested clubbed income is taxed to the spouse.",
	},
	{
		id: "prac-hni-104",
		courseId: "prac-hni-tax-nri",
		chapter: 4,
		chapterTitle: "GIFT City (IFSCA) & Global Diversification",
		topic: "GIFT City Inbound/Outbound Funds",
		question:
			"What is a major structural advantage for NRIs investing in Indian equities via GIFT City (IFSCA) Category III AIFs or Inbound Funds?",
		options: [
			"Zero KYC requirements",
			"USD-denominated investments with simplified tax regime (no Indian ITR filing needed if income is exclusively specified exempt/withheld fund income under §10(4D)/§115A)",
			"Guaranteed 15% USD returns",
			"No SEBI or IFSCA regulation",
		],
		correctIndex: 1,
		explanation:
			"IFSCA GIFT City funds allow NRIs to invest in USD with streamlined tax compliance and exemption from filing Indian ITR under specified conditions.",
	},
	{
		id: "prac-hni-105",
		courseId: "prac-hni-tax-nri",
		chapter: 5,
		chapterTitle: "Residential Status & RNOR Window",
		topic: "Returning NRI (RNOR) Tax Shield",
		question:
			"When an NRI returns permanently to India after 10 years abroad, for how many financial years can they typically qualify as RNOR (Resident but Not Ordinarily Resident), keeping foreign-sourced income tax-free in India?",
		options: ["0 years", "Up to 2–3 financial years", "10 years", "Permanently"],
		correctIndex: 1,
		explanation:
			"Returning NRIs who were non-resident in 9 of the preceding 10 FYs (or stayed ≤729 days in preceding 7 FYs) enjoy 2–3 years of RNOR status to restructure global assets tax-efficiently.",
	},
	{
		id: "prac-hni-106",
		courseId: "prac-hni-tax-nri",
		chapter: 6,
		chapterTitle: "Surcharge Caps & Estate Execution",
		topic: "Maximum Surcharge on Equity Capital Gains",
		question:
			"Even for an UHNI earning over ₹5 Crore annual income, what is the MAXIMUM surcharge rate applicable on equity LTCG (§112A), equity STCG (§111A), and dividend income?",
		options: ["37%", "25%", "15% statutory cap", "10%"],
		correctIndex: 2,
		explanation:
			"Income-tax Act caps surcharge on §111A, §112A, §112, and dividends at 15% (vs 25% under New Regime / 37% under Old Regime on ordinary slab income).",
	},

	{
		id: "prac-dsa-101",
		courseId: "prac-credit-dsa",
		chapter: 1,
		chapterTitle: "Retail Credit Underwriting (FOIR & LTV)",
		topic: "RBI Home Loan LTV Caps",
		question:
			"Under RBI guidelines for housing loans exceeding ₹75 lakh, what is the maximum permissible Loan-to-Value (LTV) ratio a bank or HFC can sanction?",
		options: ["90%", "80%", "75%", "65%"],
		correctIndex: 2,
		explanation:
			"RBI LTV slabs for home loans: ≤₹30L = up to 90%; ₹30L–₹75L = up to 80%; >₹75L = up to 75% (requiring at least 25% borrower own contribution).",
	},
	{
		id: "prac-dsa-102",
		courseId: "prac-credit-dsa",
		chapter: 2,
		chapterTitle: "SME Cash-Flow & DSCR Reading",
		topic: "Minimum Acceptable DSCR",
		question:
			"An SME applying for a ₹2 Cr Loan Against Property (LAP) has Annual Net Operating Cash Flow (PAT + Depreciation + Interest) of ₹42 lakh and total annual debt obligations (existing + proposed EMI) of ₹30 lakh. What is the DSCR, and how do lenders view it?",
		options: [
			"0.71x — Reject",
			"1.40x — Acceptable (comfortably above typical 1.25x lender floor)",
			"2.50x — Exceptional",
			"1.00x — Breakeven",
		],
		correctIndex: 1,
		explanation:
			"DSCR = ₹42L / ₹30L = 1.40x. Most banks/NBFCs require DSCR ≥ 1.25x (ideally ≥ 1.50x) for SME term loans and LAP.",
	},
	{
		id: "prac-dsa-103",
		courseId: "prac-credit-dsa",
		chapter: 3,
		chapterTitle: "Bureau & CIBIL Scrubbing",
		topic: "Credit Utilization & Enquiries",
		question:
			"Which two factors in a borrower's CIBIL / Experian bureau report most severely depress credit score even before a 90-day NPA occurs?",
		options: [
			"Holding a savings account with zero FD",
			"30+ DPD (Days Past Due) payment delays, 'Settled/Written-Off' status, high credit card utilization (>70%), and excessive recent hard enquiries",
			"Checking one's own credit score (soft enquiry)",
			"Paying EMIs early",
		],
		correctIndex: 1,
		explanation:
			"Repayment history (DPD / settled flags) and revolving credit utilization carry the highest weight in bureau scoring; soft self-checks never hurt the score.",
	},
	{
		id: "prac-dsa-104",
		courseId: "prac-credit-dsa",
		chapter: 4,
		chapterTitle: "Banking Surrogate & GST Analysis",
		topic: "ABB (Average Bank Balance) & Bounces",
		question:
			"During a Business Loan banking-surrogate underwriting check, what is a major red flag in a 12-month current account statement?",
		options: [
			"Consistent monthly GST-matched credits",
			"Frequent inward cheque/ECS/NACH returns due to 'Insufficient Funds' (technical vs financial bounces) and circular round-figure transfers",
			"Regular vendor NEFT payments",
			"Maintaining steady positive Average Bank Balance",
		],
		correctIndex: 1,
		explanation:
			"Financial bounces (insufficient funds) on EMI/NACH mandates signal severe cash-flow stress and typically trigger automatic credit decline.",
	},
	{
		id: "prac-dsa-105",
		courseId: "prac-credit-dsa",
		chapter: 5,
		chapterTitle: "Balance Transfer & Foreclosure Math",
		topic: "RBI Floating-Rate Foreclosure Waiver",
		question:
			"Under RBI regulations, can a bank or NBFC charge a foreclosure / prepayment penalty on a floating-rate home loan sanctioned to an individual borrower (for non-business purposes)?",
		options: [
			"Yes, up to 4% of outstanding principal",
			"No — RBI mandates ZERO foreclosure/prepayment penalty on floating-rate term loans to individual borrowers",
			"Yes, if refinanced through another bank",
			"Only during the first 5 years",
		],
		correctIndex: 1,
		explanation:
			"RBI prohibits foreclosure/prepayment penalties on floating-rate term loans sanctioned to individual borrowers (and extended similar relief to MSEs under 2025 draft/final norms).",
	},
	{
		id: "prac-dsa-106",
		courseId: "prac-credit-dsa",
		chapter: 6,
		chapterTitle: "DSA Compliance & RBI Digital Lending",
		topic: "Key Fact Statement (KFS)",
		question:
			"Under RBI's Key Fact Statement (KFS) mandate for all retail and MSME loans, which standardized metric MUST lenders disclose upfront so borrowers can compare true all-in borrowing cost?",
		options: [
			"Flat monthly interest rate only",
			"Annual Percentage Rate (APR) incorporating interest rate, processing fee, and all upfront charges",
			"Only the base MCLR",
			"Estimated DSA commission",
		],
		correctIndex: 1,
		explanation:
			"RBI mandates a standardized KFS disclosing the all-in Annual Percentage Rate (APR) and full amortization schedule prior to loan execution.",
	},

	{
		id: "prac-fm-101",
		courseId: "prac-fin-modeling",
		chapter: 1,
		chapterTitle: "Reading Indian Annual Reports (Ind AS)",
		topic: "CFO / EBITDA Cash Conversion",
		question:
			"An NSE-listed company reports rapid 30% EBITDA growth for 3 consecutive years, yet Cash Flow from Operations (CFO) / EBITDA averages only 22% while Trade Receivables double. What should a valuation analyst investigate first?",
		options: [
			"Aggressive revenue recognition / channel stuffing or deteriorating collection quality",
			"Excessive cash hoarding",
			"Understated profits",
			"Higher dividend payout",
		],
		correctIndex: 0,
		explanation:
			"Persistent divergence between reported profit/EBITDA and Operating Cash Flow (CFO/EBITDA < 60%–70% for non-financials) is a classic forensic red flag for receivables bloat or aggressive accounting.",
	},
	{
		id: "prac-fm-102",
		courseId: "prac-fin-modeling",
		chapter: 2,
		chapterTitle: "ROIC & Value Creation",
		topic: "ROIC vs WACC Spread",
		question:
			"When does high top-line revenue growth actually DESTROY intrinsic shareholder value?",
		options: [
			"Whenever Return on Invested Capital (ROIC) is consistently BELOW Weighted Average Cost of Capital (WACC)",
			"Whenever ROIC exceeds WACC by 5%",
			"Whenever the company has zero debt",
			"Whenever EBITDA margin exceeds 20%",
		],
		correctIndex: 0,
		explanation:
			"Growth creates value only when incremental ROIC > WACC. Investing new capital at ROIC < WACC generates negative NPV and destroys value.",
	},
	{
		id: "prac-fm-103",
		courseId: "prac-fin-modeling",
		chapter: 3,
		chapterTitle: "Bank & NBFC Valuation (P/B vs ROE)",
		topic: "Why DCF/FCFF Fails for Banks",
		question:
			"Why do equity analysts value Indian banks and NBFCs using Price-to-Book (P/B vs ROE) or Excess Return / DDM models rather than EV/EBITDA or FCFF?",
		options: [
			"Because debt is the raw material of a bank (interest is operating income/expense, not financing), making Enterprise Value and Working Capital meaningless",
			"Because Indian banks do not publish balance sheets",
			"Because banks have zero equity",
			"Because RBI bans DCF",
		],
		correctIndex: 0,
		explanation:
			"For financial institutions, deposits and borrowings are operating inputs; equity-side valuation (P/B justified by ROE − g / Ke − g, Residual Income, DDM) is standard.",
	},
	{
		id: "prac-fm-104",
		courseId: "prac-fin-modeling",
		chapter: 4,
		chapterTitle: "Ind AS 116 Lease Adjustments",
		topic: "Lease Liabilities in Enterprise Value",
		question:
			"Under Ind AS 116, operating leases are capitalized as Right-of-Use (ROU) Assets and Lease Liabilities, boosting reported EBITDA. For a consistent EV/EBITDA multiple, an analyst must:",
		options: [
			"Exclude Lease Liabilities from EV while using post-Ind AS 116 EBITDA",
			"Include Lease Liabilities in Net Debt / EV to match the higher post-Ind AS 116 EBITDA",
			"Add rent back twice",
			"Ignore Ind AS 116 completely",
		],
		correctIndex: 1,
		explanation:
			"Numerator-denominator consistency requires including Lease Liabilities in EV if using post-Ind AS 116 EBITDA (which excludes lease rent expense).",
	},
	{
		id: "prac-fm-105",
		courseId: "prac-fin-modeling",
		chapter: 5,
		chapterTitle: "Promoter Pledge & Governance Forensics",
		topic: "Related Party Transactions (RPTs)",
		question:
			"In forensic analysis of an Indian mid-cap company, which combination of governance indicators warrants applying a higher Cost of Equity (or rejecting the stock)?",
		options: [
			"Zero promoter pledge and Big-4 statutory auditor",
			"High promoter share pledge (>50%), frequent unexplained auditor resignations, and large unsecured loans to promoter-owned private entities",
			"Consistent 40% dividend payout",
			"High institutional FPI/DII ownership",
		],
		correctIndex: 1,
		explanation:
			"High promoter pledges create forced-liquidation risk, while auditor exits and loans to related parties signal severe governance and tunneling risk.",
	},
	{
		id: "prac-fm-106",
		courseId: "prac-fin-modeling",
		chapter: 6,
		chapterTitle: "LBO & M&A Accretion/Dilution",
		topic: "All-Stock M&A Accretion Rule",
		question:
			"In an all-stock acquisition (ignoring synergies), the deal is immediately EPS-accretive for the acquirer if:",
		options: [
			"The acquirer's P/E multiple is HIGHER than the target's acquisition P/E multiple (acquirer's earnings yield < target's earnings yield)",
			"The target's P/E is double the acquirer's P/E",
			"The target has higher revenue",
			"The acquirer has higher debt",
		],
		correctIndex: 0,
		explanation:
			"Issuing higher-P/E stock to buy lower-P/E earnings yields more incremental earnings per share issued, making the transaction immediately EPS-accretive.",
	},

	{
		id: "campus-cm-101",
		courseId: "campus-capital-markets",
		chapter: 1,
		chapterTitle: "Indian Capital Markets Ecosystem",
		topic: "Primary vs Secondary Market",
		question:
			"When a company raises ₹1,500 Cr fresh growth capital via an Initial Public Offering (IPO) on NSE/BSE, which market segment is this, and who regulates the issue?",
		options: [
			"Secondary Market regulated by RBI",
			"Primary Market regulated by SEBI under ICDR Regulations",
			"Money Market regulated by IRDAI",
			"Commodity Market regulated by PFRDA",
		],
		correctIndex: 1,
		explanation:
			"IPOs and FPOs occur in the Primary Market where issuers raise capital directly from investors under SEBI (ICDR) Regulations.",
	},
	{
		id: "campus-cm-102",
		courseId: "campus-capital-markets",
		chapter: 2,
		chapterTitle: "Mutual Funds & Wealth Management",
		topic: "Direct vs Regular Plan Expense Ratio",
		question:
			"Why does the Direct Plan of an Indian mutual fund scheme always have a higher NAV than its Regular Plan over time?",
		options: [
			"Direct Plans invest in different stocks",
			"Direct Plans have a lower Total Expense Ratio (TER) because no distributor commission is charged",
			"Regular Plans pay higher STT",
			"Direct Plans have zero exit load",
		],
		correctIndex: 1,
		explanation:
			"Both plans hold the exact same underlying portfolio; Direct Plans exclude distributor trail commissions, lowering TER and compounding to a higher NAV.",
	},
	{
		id: "campus-cm-103",
		courseId: "campus-capital-markets",
		chapter: 3,
		chapterTitle: "Derivatives & Hedging Basics",
		topic: "Portfolio Beta Hedging with Index Futures",
		question:
			"An equity fund holds a ₹10 Cr portfolio with β = 1.20. If 1 Nifty Futures lot has a contract value of ₹15 lakh, how many Nifty Futures lots must the fund SHORT to fully hedge market risk?",
		options: ["67 lots", "80 lots", "120 lots", "50 lots"],
		correctIndex: 1,
		explanation:
			"Hedge Value = Portfolio Value × β = ₹10 Cr × 1.20 = ₹12 Cr (₹1,200 lakh). Lots = ₹1,200L / ₹15L = 80 lots short.",
	},
	{
		id: "campus-cm-104",
		courseId: "campus-capital-markets",
		chapter: 4,
		chapterTitle: "Equity Research & Financial Ratios",
		topic: "DuPont ROE Decomposition",
		question:
			"In the 3-factor DuPont framework, Return on Equity (ROE) is decomposed as:",
		options: [
			"Net Profit Margin × Asset Turnover × Equity Multiplier (Financial Leverage)",
			"Gross Margin × Current Ratio × P/E",
			"EBITDA Margin × Debt-to-Equity",
			"Dividend Yield + Capital Gain Yield",
		],
		correctIndex: 0,
		explanation:
			"ROE = (Net Income / Sales) × (Sales / Assets) × (Assets / Equity) — isolating profitability, operational efficiency, and leverage.",
	},
	{
		id: "campus-cm-105",
		courseId: "campus-capital-markets",
		chapter: 5,
		chapterTitle: "Fixed Income & Macro",
		topic: "Yield Curve & Interest Rate Risk",
		question:
			"If RBI unexpectedly hikes the Repo Rate by 50 bps, which mutual fund category will typically experience the LARGEST immediate mark-to-market NAV drop?",
		options: ["Overnight Fund", "Liquid Fund", "Long-Duration Gilt Fund (ModDur ~8–10 yrs)", "Arbitrage Fund"],
		correctIndex: 2,
		explanation:
			"Bond price sensitivity is proportional to Modified Duration (ΔP/P ≈ −ModDur × Δy); long-duration gilt funds suffer the largest MTM impact when yields spike.",
	},
	{
		id: "campus-cm-106",
		courseId: "campus-capital-markets",
		chapter: 6,
		chapterTitle: "Interview & Career Readiness",
		topic: "Buy-Side vs Sell-Side Roles",
		question:
			"What is the primary functional difference between Sell-Side Equity Research and Buy-Side Equity Research?",
		options: [
			"Sell-side publishes research reports and investment ideas for institutional/retail brokerage clients; Buy-side conducts proprietary research internally to manage capital directly at AMCs, PMS, AIFs, or hedge funds",
			"Sell-side only issues 'Sell' ratings",
			"Buy-side cannot invest in bonds",
			"Sell-side manages mutual fund pools directly",
		],
		correctIndex: 0,
		explanation:
			"Sell-side (brokerages/investment banks) distributes research and execution to clients; Buy-side (AMCs, PMS, AIFs, pension funds) invests fiduciary capital directly.",
	},
];
