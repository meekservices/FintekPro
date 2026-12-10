/**
 * FintekPro Academy — Original MCQ Question Bank (Wave 10: CBSE/ICSE Commerce, CUET-UG & B.Tech Quant/FinTech)
 *
 * 100% original, FintekPro-authored exam-prep & interview-prep questions across 8 courses (4 tracks):
 * 1. CBSE / ICSE Class 11–12 Accountancy, Economics & Applied Math:
 *    - school-cbse-accountancy-eco
 *    - school-cbse-applied-math-fmm
 * 2. CUET-UG Commerce, Economics & Business Studies:
 *    - cuet-ug-accountancy-bst
 *    - cuet-ug-economics
 * 3. B.Tech Quant, Probability & Strats Interview Prep:
 *    - btech-quant-probability
 *    - btech-stochastic-lin-alg
 * 4. FinTech Systems Engineering & ML for Finance (B.Tech/CS):
 *    - btech-fintech-systems
 *    - btech-ml-credit-rag
 *
 * Trademark Compliance (BRAND-POLICY v1.0):
 * Original instructional items only; zero reproduction of official CBSE, CISCE/ICSE, NTA CUET, or GATE exam items.
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const ACADEMY_WAVE10_QUESTION_BANK: NismPracticeQuestion[] = [
	// =========================================================================
	// 1A. CBSE / ICSE CLASS 11-12 ACCOUNTANCY & MACROECONOMICS
	// =========================================================================
	{
		id: "sch-acc-101",
		courseId: "school-cbse-accountancy-eco",
		chapter: 1,
		chapterTitle: "Cash Flow Statement (AS 3 / Ind AS 7)",
		topic: "Operating vs Investing vs Financing Activities",
		question:
			"For a non-financial manufacturing company preparing a Cash Flow Statement under AS 3 (CBSE/ICSE Class 12), how are 'Dividend Paid to Shareholders' and 'Interest Received on Investments' classified respectively?",
		options: [
			"Financing Activity; Investing Activity",
			"Operating Activity; Financing Activity",
			"Investing Activity; Operating Activity",
			"Both are Operating Activities",
		],
		correctIndex: 0,
		explanation:
			"For a non-financial enterprise, dividend paid to shareholders is always a Financing outflow (cost of raising equity), while interest/dividend received on investments is an Investing inflow.",
	},
	{
		id: "sch-acc-102",
		courseId: "school-cbse-accountancy-eco",
		chapter: 2,
		chapterTitle: "Accounting Ratios & Liquidity",
		topic: "Current Ratio vs Quick (Liquid) Ratio",
		question:
			"A company has Current Assets of ₹6,00,000 (including Inventory of ₹1,80,000 and Prepaid Expenses of ₹20,000) and Current Liabilities of ₹2,50,000. What is its Quick (Acid-Test) Ratio?",
		options: ["2.4 : 1", "1.6 : 1", "1.68 : 1", "1.2 : 1"],
		correctIndex: 1,
		explanation:
			"Quick Assets = Current Assets − Inventory − Prepaid Expenses = ₹6,00,000 − ₹1,80,000 − ₹20,000 = ₹4,00,000. Quick Ratio = ₹4,00,000 / ₹2,50,000 = 1.6 : 1.",
	},
	{
		id: "sch-acc-103",
		courseId: "school-cbse-accountancy-eco",
		chapter: 3,
		chapterTitle: "Company Accounts — Debentures & Shares",
		topic: "Securities Premium Reserve Utilization (§52)",
		question:
			"Under Section 52(2) of the Companies Act 2013 (CBSE/ICSE Company Accounts), which of the following is a VALID permitted use of Securities Premium Reserve?",
		options: [
			"Paying cash equity dividends to shareholders",
			"Issuing fully paid bonus shares to members or writing off preliminary expenses / premium on redemption of debentures",
			"Paying staff Diwali bonuses",
			"Funding routine electricity bills",
		],
		correctIndex: 1,
		explanation:
			"Section 52(2) strictly restricts Securities Premium to capital purposes: issuing fully paid bonus shares, writing off preliminary expenses/issue commission, providing premium on redemption, or buy-back under §68.",
	},
	{
		id: "sch-acc-104",
		courseId: "school-cbse-accountancy-eco",
		chapter: 4,
		chapterTitle: "Macroeconomics — Money Creation & Banking",
		topic: "Money Multiplier Formula",
		question:
			"If the Legal Reserve Ratio (LRR) in a banking system is 20% and commercial banks receive an initial primary deposit of ₹10,000 crore, what is the maximum total deposit creation possible?",
		options: ["₹20,000 crore", "₹50,000 crore", "₹1,00,000 crore", "₹2,000 crore"],
		correctIndex: 1,
		explanation:
			"Money Multiplier = 1 / LRR = 1 / 0.20 = 5. Total deposits created = ₹10,000 Cr × 5 = ₹50,000 crore.",
	},
	{
		id: "sch-acc-105",
		courseId: "school-cbse-accountancy-eco",
		chapter: 5,
		chapterTitle: "Government Budget & Deficits",
		topic: "Fiscal Deficit vs Primary Deficit",
		question:
			"In Indian Macroeconomics (Government Budget), if a government's Fiscal Deficit is ₹16 lakh crore and its Interest Payments on past borrowings are ₹11 lakh crore, what is its Primary Deficit?",
		options: ["₹27 lakh crore", "₹5 lakh crore", "₹11 lakh crore", "₹1.45 lakh crore"],
		correctIndex: 1,
		explanation:
			"Primary Deficit = Fiscal Deficit − Interest Payments = ₹16L Cr − ₹11L Cr = ₹5L Cr, measuring current-year borrowing needs excluding legacy debt servicing.",
	},
	{
		id: "sch-acc-106",
		courseId: "school-cbse-accountancy-eco",
		chapter: 6,
		chapterTitle: "Balance of Payments & Foreign Exchange",
		topic: "Current Account vs Capital Account",
		question:
			"In India's Balance of Payments (BoP), where are Software Services Exports and Foreign Direct Investment (FDI) inflows recorded respectively?",
		options: [
			"Current Account (Invisibles); Capital Account",
			"Capital Account; Current Account",
			"Both in Current Account",
			"Both in Official Reserve Transactions only",
		],
		correctIndex: 0,
		explanation:
			"Exports of goods/services and unilateral transfers sit in the Current Account (affecting income/output), while FDI, FPI, and external borrowings alter asset/liability claims and sit in the Capital Account.",
	},

	// =========================================================================
	// 1B. CBSE APPLIED MATHEMATICS (241), FMM & NFLAT FINANCIAL LITERACY
	// =========================================================================
	{
		id: "sch-math-101",
		courseId: "school-cbse-applied-math-fmm",
		chapter: 1,
		chapterTitle: "Perpetuities & Present Value (CBSE Applied Math 241)",
		topic: "Present Value of a Perpetual Scholarship Fund",
		question:
			"An alumnus wants to endow a perpetual annual scholarship of ₹1,20,000 starting one year from today. If the endowment earns 8% p.a. compounded annually, how much lump sum must be deposited today?",
		options: ["₹9,60,000", "₹12,00,000", "₹15,00,000", "₹18,00,000"],
		correctIndex: 2,
		explanation:
			"Present Value of an ordinary perpetuity = R / i = ₹1,20,000 / 0.08 = ₹15,00,000.",
	},
	{
		id: "sch-math-102",
		courseId: "school-cbse-applied-math-fmm",
		chapter: 2,
		chapterTitle: "Sinking Fund & Compounding (CBSE Applied Math 241)",
		topic: "Purpose of a Sinking Fund",
		question:
			"In Financial Mathematics (CBSE Code 241), what is a 'Sinking Fund'?",
		options: [
			"A fund created by making regular periodic deposits that earn compound interest to accumulate a known future target amount (such as replacing machinery or redeeming bonds)",
			"A bankrupt company's loss account",
			"A loan with zero interest",
			"An intraday trading margin account",
		],
		correctIndex: 0,
		explanation:
			"A sinking fund uses the Future Value of an Annuity formula $FV = R \\cdot \\frac{(1+i)^n - 1}{i}$ to systematically accumulate a future lump sum.",
	},
	{
		id: "sch-math-103",
		courseId: "school-cbse-applied-math-fmm",
		chapter: 3,
		chapterTitle: "EMI — Flat Rate vs Reducing Balance Method",
		topic: "Why Flat-Rate Loans Cost Nearly Double",
		question:
			"A consumer durable loan advertises '10% p.a. Flat Rate' vs a bank offering '10% p.a. Reducing Balance' for 3 years. Why is the Flat Rate loan significantly more expensive?",
		options: [
			"Flat rate charges 10% on the ENTIRE original principal throughout all 3 years even as you repay principal each month (~17.9% effective APR), whereas Reducing Balance charges interest only on the remaining unpaid principal",
			"Reducing balance charges GST on principal",
			"Flat rate loans are always shorter",
			"Both have identical total interest",
		],
		correctIndex: 0,
		explanation:
			"Under Flat Rate, interest never declines as principal is repaid, making the effective annual interest rate roughly 1.8x the quoted flat rate.",
	},
	{
		id: "sch-math-104",
		courseId: "school-cbse-applied-math-fmm",
		chapter: 4,
		chapterTitle: "Compound Annual Growth Rate (CAGR)",
		topic: "Computing 2-Year CAGR",
		question:
			"An investment grows from ₹1,00,000 to ₹1,44,000 over exactly 2 years. What is its Compound Annual Growth Rate (CAGR)?",
		options: ["22%", "20%", "44%", "18%"],
		correctIndex: 1,
		explanation:
			"CAGR = (1,44,000 / 1,00,000)^(1/2) − 1 = √1.44 − 1 = 1.20 − 1 = 20% p.a.",
	},
	{
		id: "sch-math-105",
		courseId: "school-cbse-applied-math-fmm",
		chapter: 5,
		chapterTitle: "CBSE Financial Markets Management (FMM)",
		topic: "Primary Market vs Secondary Market",
		question:
			"In CBSE Financial Markets Management (FMM), what distinguishes the Primary Market from the Secondary Market?",
		options: [
			"Primary Market is where new securities are issued directly by companies to raise capital (IPO/FPO), whereas Secondary Market (NSE/BSE) is where existing investors trade already-issued securities with each other",
			"Secondary Market is only for government bonds",
			"Primary Market operates only on weekends",
			"SEBI regulates only the Primary Market",
		],
		correctIndex: 0,
		explanation:
			"Companies raise fresh capital in the Primary Market; the Secondary Market (stock exchanges) provides continuous liquidity and price discovery among investors.",
	},
	{
		id: "sch-math-106",
		courseId: "school-cbse-applied-math-fmm",
		chapter: 6,
		chapterTitle: "NCFE NFLAT — Inflation & Real Return",
		topic: "Purchasing Power Erosion",
		question:
			"In the NCFE NFLAT Financial Literacy Olympiad, if your savings account pays 3.5% p.a. while consumer inflation (CPI) is 6.0% p.a., what happens to the real purchasing power of your money?",
		options: [
			"It increases by 9.5% per year",
			"It erodes (negative real return of ~−2.36% p.a.) because prices are rising faster than your interest earned",
			"It stays unchanged because the rupee balance went up",
			"Inflation does not affect bank deposits",
		],
		correctIndex: 1,
		explanation:
			"Exact Real Return = (1.035 / 1.06) − 1 ≈ −2.36%. Holding long-term wealth below inflation steadily destroys purchasing power.",
	},

	// =========================================================================
	// 2A. CUET-UG ACCOUNTANCY & BUSINESS STUDIES
	// =========================================================================
	{
		id: "cuet-acc-101",
		courseId: "cuet-ug-accountancy-bst",
		chapter: 1,
		chapterTitle: "Partnership Admission — Sacrificing Ratio",
		topic: "Goodwill Distribution Among Existing Partners",
		question:
			"In CUET-UG Accountancy, when a new partner brings cash for their share of Goodwill at the time of admission, in which ratio is that premium for goodwill credited to the existing partners' Capital Accounts?",
		options: [
			"New Profit-Sharing Ratio",
			"Sacrificing Ratio (Old Ratio − New Ratio)",
			"Capital Balance Ratio always",
			"Equal Ratio regardless of sacrifice",
		],
		correctIndex: 1,
		explanation:
			"Goodwill premium compensates existing partners strictly in proportion to the profit share they surrender — their Sacrificing Ratio.",
	},
	{
		id: "cuet-acc-102",
		courseId: "cuet-ug-accountancy-bst",
		chapter: 2,
		chapterTitle: "Partnership Dissolution — Realisation Account",
		topic: "Order of Payment Under Section 48 Partnership Act",
		question:
			"Upon dissolution of a partnership firm (Indian Partnership Act §48), what is the correct statutory order of settling liabilities from realised assets?",
		options: [
			"Partners' Capitals → Partners' Loans → Third-Party Debts",
			"Third-Party (Outside) Debts → Partners' Loans → Partners' Capitals → Residue in Profit-Sharing Ratio",
			"Partners' Loans → Third-Party Debts → Partners' Capitals",
			"Equal split among all creditors and partners",
		],
		correctIndex: 1,
		explanation:
			"Section 48 mandates paying outside creditors first, then loans advanced by partners, then partners' capital balances, and finally distributing any surplus in the profit-sharing ratio.",
	},
	{
		id: "cuet-acc-103",
		courseId: "cuet-ug-accountancy-bst",
		chapter: 3,
		chapterTitle: "Forfeiture & Reissue of Shares",
		topic: "Capital Reserve Transfer on Reissue",
		question:
			"A company forfeits 100 equity shares of ₹10 each on which ₹7 per share was paid (₹3 final call unpaid). All 100 shares are reissued as fully paid at ₹8 per share. What amount is transferred to Capital Reserve?",
		options: ["₹700", "₹500", "₹200", "₹800"],
		correctIndex: 1,
		explanation:
			"Forfeited amount = 100 × ₹7 = ₹700. Discount allowed on reissue = 100 × (₹10 − ₹8) = ₹200. Net capital profit transferred to Capital Reserve = ₹700 − ₹200 = ₹500.",
	},
	{
		id: "cuet-acc-104",
		courseId: "cuet-ug-accountancy-bst",
		chapter: 4,
		chapterTitle: "Business Studies — Trading on Equity",
		topic: "Favourable Financial Leverage Condition",
		question:
			"In CUET-UG Business Studies (Financial Management), when does 'Trading on Equity' (adding debt to the capital structure) INCREASE Earnings Per Share (EPS) for equity shareholders?",
		options: [
			"When Return on Investment (ROI) is strictly GREATER than the after-tax Cost of Debt",
			"When ROI is lower than the interest rate on debt",
			"Only when the company has zero profits",
			"Debt always decreases EPS",
		],
		correctIndex: 0,
		explanation:
			"Favourable financial leverage works only when ROI > Cost of Debt; if ROI falls below interest cost, leverage magnifies losses and reduces EPS.",
	},
	{
		id: "cuet-acc-105",
		courseId: "cuet-ug-accountancy-bst",
		chapter: 5,
		chapterTitle: "Financial Markets & SEBI Functions",
		topic: "Protective, Regulatory & Developmental Functions of SEBI",
		question:
			"Prohibiting insider trading, preventing fraudulent/unfair trade practices, and promoting investor education fall under which category of SEBI's statutory functions?",
		options: [
			"Protective Functions",
			"Fiscal Policy Functions",
			"Commercial Banking Functions",
			"Foreign Trade Tariff Functions",
		],
		correctIndex: 0,
		explanation:
			"SEBI's three pillars are Protective (stopping fraud/insider trading, investor education), Regulatory (registering brokers/MFs, audits), and Developmental (T+1, online trading, demat).",
	},
	{
		id: "cuet-acc-106",
		courseId: "cuet-ug-accountancy-bst",
		chapter: 6,
		chapterTitle: "Money Market Instruments",
		topic: "Treasury Bills vs Commercial Paper",
		question:
			"Which money market instrument is issued by RBI on behalf of the Government of India as a zero-coupon (discounted) instrument in 91-day, 182-day, and 364-day tenors?",
		options: [
			"Commercial Paper (CP)",
			"Treasury Bill (T-Bill)",
			"Equity Share",
			"Corporate Debenture",
		],
		correctIndex: 1,
		explanation:
			"T-Bills are sovereign short-term zero-coupon instruments issued at a discount and redeemed at face value (91/182/364 days), whereas CPs are unsecured promissory notes issued by creditworthy corporates.",
	},

	// =========================================================================
	// 2B. CUET-UG ECONOMICS (MICRO, MACRO & INDIAN ECONOMIC DEVELOPMENT)
	// =========================================================================
	{
		id: "cuet-eco-101",
		courseId: "cuet-ug-economics",
		chapter: 1,
		chapterTitle: "Microeconomics — Price Elasticity of Demand",
		topic: "Total Expenditure & Elastic Demand",
		question:
			"If the price elasticity of demand ($|e_d|$) for a smartphone model is 1.8 (elastic) and the manufacturer cuts its price by 10%, what happens to the firm's Total Revenue?",
		options: [
			"Total Revenue INCREASES because quantity demanded rises by 18% (more than offsetting the 10% price cut)",
			"Total Revenue decreases by 10%",
			"Total Revenue remains unchanged",
			"Quantity demanded falls by 18%",
		],
		correctIndex: 0,
		explanation:
			"When demand is elastic ($|e_d| > 1$), price and total revenue move in opposite directions — a price cut raises total revenue.",
	},
	{
		id: "cuet-eco-102",
		courseId: "cuet-ug-economics",
		chapter: 2,
		chapterTitle: "National Income & GDP Deflator",
		topic: "Real GDP vs Nominal GDP",
		question:
			"If an economy's Nominal GDP is ₹330 lakh crore and the GDP Deflator is 110 (Base Year = 100), what is its Real GDP?",
		options: ["₹363 lakh crore", "₹300 lakh crore", "₹220 lakh crore", "₹330 lakh crore"],
		correctIndex: 1,
		explanation:
			"Real GDP = (Nominal GDP / GDP Deflator) × 100 = (₹330 / 110) × 100 = ₹300 lakh crore.",
	},
	{
		id: "cuet-eco-103",
		courseId: "cuet-ug-economics",
		chapter: 3,
		chapterTitle: "Keynesian Income Determination & Multiplier",
		topic: "Investment Multiplier (k) from MPC",
		question:
			"In a simple two-sector Keynesian economy where Marginal Propensity to Consume (MPC) is 0.75, an autonomous investment boost of ₹400 crore will raise equilibrium national income by:",
		options: ["₹300 crore", "₹1,200 crore", "₹1,600 crore", "₹4,000 crore"],
		correctIndex: 2,
		explanation:
			"Investment Multiplier $k = 1 / (1 - MPC) = 1 / 0.25 = 4$. Therefore $\\Delta Y = 4 \\times ₹400\\text{ Cr} = ₹1,600\\text{ crore}$.",
	},
	{
		id: "cuet-eco-104",
		courseId: "cuet-ug-economics",
		chapter: 4,
		chapterTitle: "RBI Monetary Control of Inflation",
		topic: "Open Market Operations (OMO) During Excess Demand",
		question:
			"To curb inflationary Excess Demand in the Indian economy, what Open Market Operation (OMO) action does RBI take?",
		options: [
			"RBI SELLS government securities to banks and the public to absorb excess liquidity and reduce credit creation",
			"RBI buys government securities to inject cash",
			"RBI lowers CRR to 0%",
			"RBI prints currency to fund subsidies",
		],
		correctIndex: 0,
		explanation:
			"Selling G-Secs drains bank reserves and shrinks money supply, cooling aggregate demand and inflation.",
	},
	{
		id: "cuet-eco-105",
		courseId: "cuet-ug-economics",
		chapter: 5,
		chapterTitle: "Indian Economic Development — 1991 LPG Reforms",
		topic: "Stabilization vs Structural Reform Measures",
		question:
			"Under India's 1991 New Economic Policy (LPG Reforms), which pairing correctly distinguishes short-term Stabilization Measures from long-term Structural Reform Measures?",
		options: [
			"Stabilization: correcting BoP crisis & taming inflation; Structural Reforms: industrial delicensing, trade liberalization, PSU disinvestment & financial sector deregulation",
			"Stabilization: abolishing all banks; Structural: printing notes",
			"Both meant re-introducing the License Raj",
			"1991 reforms applied only to agriculture",
		],
		correctIndex: 0,
		explanation:
			"Stabilization addressed immediate macroeconomic BoP/inflation imbalances, while Structural Reforms boosted long-term productivity and global competitiveness.",
	},
	{
		id: "cuet-eco-106",
		courseId: "cuet-ug-economics",
		chapter: 6,
		chapterTitle: "Human Capital, Unemployment & Sustainable Development",
		topic: "Disguised Unemployment in Indian Agriculture",
		question:
			"What defines 'Disguised Unemployment' commonly observed in Indian agriculture?",
		options: [
			"Workers who voluntarily retire at age 60",
			"More workers are engaged on a farm than needed, so the Marginal Productivity of the extra workers is ZERO (removing them does not reduce total output)",
			"Unemployed software engineers",
			"Temporary shutdown during festival holidays",
		],
		correctIndex: 1,
		explanation:
			"Disguised unemployment exists when people appear visibly employed, yet their marginal product is zero.",
	},

	// =========================================================================
	// 3A. B.TECH QUANT, PROBABILITY & STRATS INTERVIEW PREP
	// =========================================================================
	{
		id: "bt-qnt-101",
		courseId: "btech-quant-probability",
		chapter: 1,
		chapterTitle: "Expected Value & Stopping-Time Brainteasers",
		topic: "Expected Tosses to Get Two Consecutive Heads (HH)",
		question:
			"Classic Quant/HFT Interview Question: What is the expected number of tosses of a fair coin required to observe two consecutive Heads (`HH`) for the first time?",
		options: ["4 tosses", "6 tosses", "8 tosses", "3 tosses"],
		correctIndex: 1,
		explanation:
			"Let $E$ be expected tosses from start: $E = 0.5(1 + E) + 0.25(2 + E) + 0.25(2) \\implies 0.25E = 1.5 \\implies E = 6$ tosses. (Contrast: `HT` takes only 4 tosses!)",
	},
	{
		id: "bt-qnt-102",
		courseId: "btech-quant-probability",
		chapter: 2,
		chapterTitle: "Conditional Probability & Bayes Theorem",
		topic: "Biased Coin Identification (Posterior Probability)",
		question:
			"A bag has 2 fair coins and 1 double-headed coin. You pick a coin at random and flip it twice, getting Heads BOTH times (`HH`). What is the posterior probability that you picked the double-headed coin?",
		options: ["1/3", "1/2", "2/3", "3/4"],
		correctIndex: 2,
		explanation:
			"By Bayes: $P(HH|DH) = 1$, $P(HH|Fair) = 1/4$. $P(DH|HH) = \\frac{(1/3)(1)}{(1/3)(1) + (2/3)(1/4)} = \\frac{1/3}{1/3 + 1/6} = \\frac{2}{3}$.",
	},
	{
		id: "bt-qnt-103",
		courseId: "btech-quant-probability",
		chapter: 3,
		chapterTitle: "Kelly Criterion & Optimal Position Sizing",
		topic: "Kelly Fraction for Favourable Bet",
		question:
			"You find a repeatable trading edge that wins +100% (1:1 odds) with probability $p = 0.60$ and loses −100% with probability $q = 0.40$. What is the Full Kelly optimal capital fraction $f^*$ to maximize long-term geometric wealth growth?",
		options: ["10%", "20%", "40%", "60%"],
		correctIndex: 1,
		explanation:
			"For even-money (1:1) payoff, $f^* = p - q = 0.60 - 0.40 = 0.20$ (20%). Most quant desks run Half-Kelly (10%) to dramatically cut drawdown variance.",
	},
	{
		id: "bt-qnt-104",
		courseId: "btech-quant-probability",
		chapter: 4,
		chapterTitle: "Gambler's Ruin & Symmetric Random Walks",
		topic: "Absorption Probability in Fair Game",
		question:
			"A quant trader starts with ₹30 lakh and plays a fair (±₹1L, $p=0.5$) martingale game until reaching either ₹100 lakh or going broke (₹0). What is the probability of hitting ₹100 lakh before ₹0?",
		options: ["50%", "30%", "70%", "15%"],
		correctIndex: 1,
		explanation:
			"By the Optional Stopping Theorem for a fair martingale, $E[X_T] = X_0 \\implies 100\\cdot p + 0\\cdot(1-p) = 30 \\implies p = 30/100 = 30\\%$.",
	},
	{
		id: "bt-qnt-105",
		courseId: "btech-quant-probability",
		chapter: 5,
		chapterTitle: "Order Statistics & Uniform Distributions",
		topic: "Expected Maximum of n i.i.d. Uniform(0,1)",
		question:
			"If $U_1, U_2, \\dots, U_n$ are i.i.d. $\\text{Uniform}(0, 1)$ random variables, what is the expected value of their maximum $E[\\max(U_1, \\dots, U_n)]$?",
		options: ["$1/2$", "$n / (n + 1)$", "$1 / (n + 1)$", "$(n - 1) / n$"],
		correctIndex: 1,
		explanation:
			"The CDF of the maximum is $F(x) = x^n$, so PDF is $n x^{n-1}$ and $E[M] = \\int_0^1 n x^n dx = n / (n + 1)$.",
	},
	{
		id: "bt-qnt-106",
		courseId: "btech-quant-probability",
		chapter: 6,
		chapterTitle: "Market Making & Adverse Selection",
		topic: "Bid-Ask Spread vs Informed Order Flow",
		question:
			"In Quantitative Market Making (Glosten-Milgrom intuition), why does a market maker widen the Bid-Ask Spread right before a major RBI policy announcement or earnings release?",
		options: [
			"To compensate for elevated Adverse Selection risk (trading against informed participants who know directional alpha) and jump-inventory risk",
			"Because stock exchanges freeze spreads",
			"Because volatility drops to zero during news",
			"To increase retail brokerage commission",
		],
		correctIndex: 0,
		explanation:
			"Market makers earn the spread from uninformed flow but lose to informed traders; higher probability of informed trading (PIN) forces wider spreads.",
	},

	// =========================================================================
	// 3B. FINANCIAL LINEAR ALGEBRA, OPTIMIZATION & STOCHASTIC INTUITION
	// =========================================================================
	{
		id: "bt-alg-101",
		courseId: "btech-stochastic-lin-alg",
		chapter: 1,
		chapterTitle: "Covariance Matrices & Positive Semi-Definiteness",
		topic: "Why Covariance Matrices Must Be PSD",
		question:
			"In portfolio optimization, why MUST a valid asset covariance matrix $\\Sigma$ be Symmetric and Positive Semi-Definite (all eigenvalues $\\ge 0$)?",
		options: [
			"Because for any portfolio weight vector $w$, portfolio variance $w^\\top \\Sigma w$ must be non-negative ($\\ge 0$)",
			"Because eigenvalues represent dividend yields",
			"Because matrices with negative eigenvalues have faster matrix inversion",
			"Only to make determinant equal to 1",
		],
		correctIndex: 0,
		explanation:
			"If $\\Sigma$ had a negative eigenvalue $\\lambda < 0$, its eigenvector portfolio $w$ would imply impossible negative variance $w^\\top \\Sigma w < 0$.",
	},
	{
		id: "bt-alg-102",
		courseId: "btech-stochastic-lin-alg",
		chapter: 2,
		chapterTitle: "Principal Component Analysis (PCA) in Fixed Income",
		topic: "First Three Principal Components of the Yield Curve",
		question:
			"When quant teams run PCA on Indian G-Sec or US Treasury yield curve movements, what economic factors do the first three Principal Components (~98%+ of total variance) almost universally correspond to?",
		options: [
			"Level (parallel shift), Slope (steepening/flattening), and Curvature (butterfly twist)",
			"Inflation, Gold, and Crude Oil",
			"P/E, P/B, and ROE",
			"Repo, CRR, and SLR",
		],
		correctIndex: 0,
		explanation:
			"Litterman-Scheinkman PCA decomposition shows ~85–90% of yield-curve variance is Level shift, ~8–10% is Slope, and ~2–4% is Curvature.",
	},
	{
		id: "bt-alg-103",
		courseId: "btech-stochastic-lin-alg",
		chapter: 3,
		chapterTitle: "Brownian Motion & Itô's Lemma Intuition",
		topic: "Quadratic Variation $(dW_t)^2 = dt$",
		question:
			"In Stochastic Calculus (Geometric Brownian Motion $dS_t = \\mu S_t dt + \\sigma S_t dW_t$), why does applying Itô's Lemma to $\\ln(S_t)$ subtract the extra volatility drag term $-\\frac{1}{2}\\sigma^2 dt$?",
		options: [
			"Because Brownian motion has non-zero quadratic variation $(dW_t)^2 = dt$, so the second-order Taylor term $\\frac{1}{2} f''(S) (dS)^2$ survives and creates the $-\\frac{1}{2}\\sigma^2 dt$ convexity/volatility drag",
			"Because drift $\\mu$ is always negative",
			"Because options expire on Thursdays",
			"It is an arbitrary broker fee adjustment",
		],
		correctIndex: 0,
		explanation:
			"In ordinary calculus $(dx)^2 \\to 0$, but for Brownian motion $(dW_t)^2 = dt$, yielding $d(\\ln S_t) = (\\mu - \\frac{1}{2}\\sigma^2)dt + \\sigma dW_t$ (explaining why volatility erodes geometric compounding).",
	},
	{
		id: "bt-alg-104",
		courseId: "btech-stochastic-lin-alg",
		chapter: 4,
		chapterTitle: "Risk-Neutral Pricing & Black-Scholes",
		topic: "Why Stock Expected Return $\\mu$ Disappears from Black-Scholes",
		question:
			"In the Black-Scholes option pricing formula, why does the stock's real-world expected return $\\mu$ NOT appear anywhere in the option price?",
		options: [
			"Because continuous delta-hedging eliminates directional stock risk, creating a risk-free portfolio that must earn the risk-free rate $r$ by no-arbitrage",
			"Because stocks never have expected returns",
			"Because Black-Scholes assumes volatility is zero",
			"Because $\\mu$ is replaced by P/E ratio",
		],
		correctIndex: 0,
		explanation:
			"Dynamic replication/delta-hedging removes exposure to the underlying's drift $\\mu$; option value depends on $S, K, T, r, \\sigma$ under the risk-neutral measure $\\mathbb{Q}$.",
	},
	{
		id: "bt-alg-105",
		courseId: "btech-stochastic-lin-alg",
		chapter: 5,
		chapterTitle: "Monte Carlo Simulation & Variance Reduction",
		topic: "Antithetic Variates & Convergence Rate",
		question:
			"Standard Monte Carlo pricing error shrinks at rate $O(1/\\sqrt{N})$. To cut Monte Carlo standard error in HALF (by 2x), how many times more simulation paths $N$ are needed, and how do 'Antithetic Variates' help?",
		options: [
			"4x more paths; pairing each Gaussian draw $Z$ with $-Z$ introduces negative correlation that reduces estimator variance",
			"2x more paths; deleting all negative paths",
			"100x more paths; increasing time step to 1 year",
			"Error shrinks linearly as $O(1/N)$",
		],
		correctIndex: 0,
		explanation:
			"Because error $\\propto 1/\\sqrt{N}$, halving error requires $2^2 = 4\\times$ paths; antithetic variates $(Z, -Z)$ reduce variance cleanly at minimal compute cost.",
	},
	{
		id: "bt-alg-106",
		courseId: "btech-stochastic-lin-alg",
		chapter: 6,
		chapterTitle: "Regularization & Covariance Shrinkage",
		topic: "Ledoit-Wolf Shrinkage for High-Dimensional Portfolios",
		question:
			"When optimizing a 500-stock portfolio using only 252 daily returns ($p > n$), the sample covariance matrix is singular (non-invertible) and noisy. What is the standard quant fix?",
		options: [
			"Shrinkage (e.g., Ledoit-Wolf shrinkage toward a structured target or factor model covariance) to restore invertibility and cut estimation error",
			"Set all correlations to +1.0",
			"Drop all stocks with positive returns",
			"Use unregularized inverse directly",
		],
		correctIndex: 0,
		explanation:
			"When assets exceed observations ($p > n$), sample $\\Sigma$ is rank-deficient; shrinkage or multi-factor covariance models stabilize weights and out-of-sample Sharpe.",
	},

	// =========================================================================
	// 4A. FINTECH BACKEND, LEDGER & PAYMENT SYSTEMS DESIGN
	// =========================================================================
	{
		id: "bt-sys-101",
		courseId: "btech-fintech-systems",
		chapter: 1,
		chapterTitle: "Idempotency Keys & Safe Retries",
		topic: "Preventing Double-Charges on Network Timeouts",
		question:
			"A user taps 'Pay ₹10,000' on a FinTech checkout screen, the mobile network drops before the HTTP response arrives, and the client retries the POST request. How does a production payment API guarantee the customer is NOT charged twice?",
		options: [
			"By requiring a client-generated `Idempotency-Key` stored with a unique DB constraint alongside the payment state, returning the cached outcome on replay instead of creating a second debit",
			"By disabling retries completely",
			"By using HTTP GET for payments",
			"By sleeping 10 seconds before debiting",
		],
		correctIndex: 0,
		explanation:
			"Idempotency keys bound to an atomic DB unique constraint guarantee at-most-once financial mutation even across client/gateway retries.",
	},
	{
		id: "bt-sys-102",
		courseId: "btech-fintech-systems",
		chapter: 2,
		chapterTitle: "Double-Entry Immutable Ledger Design",
		topic: "Append-Only Ledger vs Mutable Balance Column",
		question:
			"Why do production banking and FinTech core ledgers record immutable append-only double-entry journal rows (Debits = Credits = 0) instead of simply running `UPDATE accounts SET balance = balance - 500`?",
		options: [
			"Append-only double-entry ledgers provide a cryptographic/auditable trail, prevent silent drift, enforce conservation of money across accounts, and support deterministic point-in-time reconciliation",
			"Because SQL does not support the UPDATE keyword",
			"Because mutable columns cannot store rupees",
			"To avoid using primary keys",
		],
		correctIndex: 0,
		explanation:
			"In financial engineering, every rupee debited from Account A must be credited to Account B (or Fees/Escrow) in an immutable ledger — errors are fixed via compensating reversal entries, never by overwriting history.",
	},
	{
		id: "bt-sys-103",
		courseId: "btech-fintech-systems",
		chapter: 3,
		chapterTitle: "Numeric Precision & Floating-Point Traps",
		topic: "Why IEEE-754 Floats Break Money Math",
		question:
			"In FinTech backend systems, why must monetary amounts NEVER be stored in binary floating-point (`float`/`double`) columns, and what is the correct storage representation?",
		options: [
			"Binary floats suffer representation drift (e.g., `0.1 + 0.2 === 0.30000000000000004`); store money as exact integer minor units (`BIGINT` paise) or fixed-precision `NUMERIC/DECIMAL`",
			"Floats cannot store numbers larger than 100",
			"Strings without validation are preferred",
			"Floats are banned by HTTP/2",
		],
		correctIndex: 0,
		explanation:
			"Exact integer paise (`BIGINT`) or `DECIMAL(18,4)` eliminates binary rounding drift during reconciliation and GST/interest computations.",
	},
	{
		id: "bt-sys-104",
		courseId: "btech-fintech-systems",
		chapter: 4,
		chapterTitle: "Transactional Outbox & Distributed Consistency",
		topic: "Atomic DB Write + Event Publishing",
		question:
			"When a payment service commits a ledger debit in PostgreSQL and must also publish a `PAYMENT_CAPTURED` Kafka event to trigger order fulfillment, how does the 'Transactional Outbox Pattern' prevent lost events if Kafka is briefly down?",
		options: [
			"Write both the ledger entry and the outbox event row inside the SAME ACID PostgreSQL transaction, then let a separate relay worker asynchronously publish unpublished outbox rows to Kafka with at-least-once delivery",
			"Publish to Kafka first and ignore DB rollbacks",
			"Store events only in browser localStorage",
			"Disable PostgreSQL transactions",
		],
		correctIndex: 0,
		explanation:
			"The Transactional Outbox guarantees atomicity between database state and event emission without brittle two-phase commits (2PC).",
	},
	{
		id: "bt-sys-105",
		courseId: "btech-fintech-systems",
		chapter: 5,
		chapterTitle: "3-Way Settlement Reconciliation",
		topic: "Internal Ledger vs Payment Gateway vs Bank Statement",
		question:
			"In Indian payment operations, what are the three legs of daily '3-Way Reconciliation'?",
		options: [
			"1) Internal Platform Order/Ledger DB, 2) Payment Gateway/NPCI Settlement Report (UTR), and 3) Actual Bank Escrow/Nodal Statement credits",
			"Frontend CSS, Backend API, and DNS logs",
			"Marketing spend, HR payroll, and office rent",
			"Three different mobile apps",
		],
		correctIndex: 0,
		explanation:
			"3-way reconciliation catches dropped webhooks, gateway fee discrepancies, pending refunds, and T+1 settlement mismatches before money leaks.",
	},
	{
		id: "bt-sys-106",
		courseId: "btech-fintech-systems",
		chapter: 6,
		chapterTitle: "Concurrency Control & Race Conditions",
		topic: "Preventing Double-Spend on Concurrent Withdrawals",
		question:
			"Two concurrent ₹10,000 withdrawal requests arrive within 2 milliseconds for a wallet holding ₹12,000. Which database concurrency control cleanly prevents a negative-balance double-spend?",
		options: [
			"Pessimistic row-level locking (`SELECT ... FOR UPDATE`) or Optimistic Concurrency Control (atomic `UPDATE ... WHERE balance >= 10000 AND version = v`) inside a transaction",
			"Checking balance in Node.js memory without a DB lock",
			"Using `READ UNCOMMITTED` isolation",
			"Letting both succeed and hoping the user deposits later",
		],
		correctIndex: 0,
		explanation:
			"Serializing updates to the same account row via `FOR UPDATE` or atomic guarded updates prevents classic Time-of-Check-to-Time-of-Use (TOCTOU) double-spends.",
	},

	// =========================================================================
	// 4B. ML CREDIT RISK, FRAUD DETECTION & FINANCIAL RAG SYSTEMS
	// =========================================================================
	{
		id: "bt-ml-101",
		courseId: "btech-ml-credit-rag",
		chapter: 1,
		chapterTitle: "Credit Risk Scorecard Metrics",
		topic: "KS Statistic, Gini & Weight of Evidence (WOE/IV)",
		question:
			"In retail bank Credit Risk ML (PD scorecards), what does the Kolmogorov-Smirnov (KS) statistic measure, and what is Information Value (IV) used for?",
		options: [
			"KS measures the maximum separation between cumulative Good vs Bad (Default) borrower distributions; IV ranks each feature's predictive power during WOE binning",
			"KS measures GPU temperature; IV measures interest rate",
			"Both measure stock market dividend yield",
			"KS is only for image classification",
		],
		correctIndex: 0,
		explanation:
			"Banks validate PD models using KS (strong retail models typically score 35–55+), Gini = 2×AUC − 1, and IV (0.1–0.5 indicates medium-to-strong predictive features; >0.5 is checked for target leakage).",
	},
	{
		id: "bt-ml-102",
		courseId: "btech-ml-credit-rag",
		chapter: 2,
		chapterTitle: "Imbalanced Fraud Detection Evaluation",
		topic: "Why Accuracy Fails & PR-AUC Wins in Fraud ML",
		question:
			"In a UPI fraud dataset where only 0.1% of transactions are fraudulent, a naive model predicting 'Not Fraud' for every transaction achieves 99.9% Accuracy. Which evaluation metric is best for comparing fraud models?",
		options: [
			"Raw Accuracy",
			"Precision-Recall AUC (PR-AUC) and Recall at a fixed False Positive Rate (e.g., Recall @ 0.5% FPR) tied to Rupee fraud-loss vs customer-friction cost",
			"Mean Squared Error (MSE)",
			"R-Squared",
		],
		correctIndex: 1,
		explanation:
			"Under extreme class imbalance, PR-AUC and business-calibrated Recall@FPR directly measure how much fraud is caught without blocking genuine customers.",
	},
	{
		id: "bt-ml-103",
		courseId: "btech-ml-credit-rag",
		chapter: 3,
		chapterTitle: "Financial Time-Series Cross-Validation",
		topic: "Why Standard Random K-Fold Leaks Future Data",
		question:
			"Why MUST you NEVER use standard random K-Fold Cross-Validation when training an equity return or credit default forecasting model on financial time series?",
		options: [
			"Random shuffling places future market regimes in the training fold and past dates in the validation fold (Temporal Leakage), inflating backtest scores; use Walk-Forward or Purged/Embargoed Time-Series Splits instead",
			"Because scikit-learn does not have KFold",
			"Because random splits take too little RAM",
			"Time series always have zero autocorrelation",
		],
		correctIndex: 0,
		explanation:
			"Temporal leakage allows models to peek at future volatility regimes and macro shocks; Walk-Forward / Purged K-Fold (López de Prado) preserves strict causality.",
	},
	{
		id: "bt-ml-104",
		courseId: "btech-ml-credit-rag",
		chapter: 4,
		chapterTitle: "Model Drift & Production Monitoring",
		topic: "Population Stability Index (PSI)",
		question:
			"In banking ML governance (SR 11-7 / RBI Model Risk), what does a Population Stability Index (PSI) exceeding 0.25 between training and live production score distributions signal?",
		options: [
			"Zero drift — the model needs no review",
			"Significant distribution shift (feature or population drift), triggering model investigation, recalibration, or retraining",
			"The model achieved 100% accuracy",
			"Database storage is full",
		],
		correctIndex: 1,
		explanation:
			"Standard PSI thresholds: <0.10 = stable, 0.10–0.25 = moderate shift (monitor closely), >0.25 = major population shift requiring intervention.",
	},
	{
		id: "bt-ml-105",
		courseId: "btech-ml-credit-rag",
		chapter: 5,
		chapterTitle: "Financial RAG & Anti-Hallucination Guardrails",
		topic: "Deterministic Math Offloading + Citation Grounding",
		question:
			"When building an LLM/RAG assistant over SEBI circulars and 300-page Annual Reports, what is the safest architecture to prevent hallucinated financial ratios or fabricated regulatory limits?",
		options: [
			"Hybrid retrieval (BM25 + Dense Embeddings) with table-aware chunking, mandatory inline page/section citations, AND offloading all arithmetic/tax/DCF calculations to deterministic code tools instead of LLM token prediction",
			"Let the LLM memorize all numbers from pretraining with temperature = 1.5",
			"Strip all financial tables before indexing",
			"Skip retrieval and rely on prompt politeness",
		],
		correctIndex: 0,
		explanation:
			"LLMs excel at semantic retrieval and synthesis but can hallucinate numbers; grounding in hybrid table-aware RAG + deterministic calculation engines ensures audit-grade accuracy.",
	},
	{
		id: "bt-ml-106",
		courseId: "btech-ml-credit-rag",
		chapter: 6,
		chapterTitle: "Explainable AI (SHAP) in Lending",
		topic: "Adverse Action Reasons & Regulatory Explainability",
		question:
			"Why do Indian banks and NBFCs pair Gradient Boosted Trees (XGBoost/LightGBM) with SHAP (SHapley Additive exPlanations) values for loan underwriting?",
		options: [
			"To generate per-applicant feature attributions (e.g., high FOIR, recent DPD, short credit history) required for auditability, bias checks, and transparent borrower rejection/adverse-action explanations",
			"To hide how the model makes decisions",
			"To replace KYC verification",
			"SHAP doubles the interest rate automatically",
		],
		correctIndex: 0,
		explanation:
			"SHAP decomposes each individual credit score into additive feature contributions, bridging high-accuracy tree ensembles with regulatory explainability.",
	},
];
