/**
 * FintekPro Academy — Original MCQ Question Bank (Waves 1 & 2 Expansion)
 *
 * 100% original, FintekPro-authored exam-prep questions aligned to 2025–2026 Indian & global syllabi:
 * - Wave 1: NISM XX (Taxation), NISM XI (Equity Sales), NISM XIV (Internal Auditors),
 *           IRDAI IMF-FSE, IRDAI Corporate Agent (SP), CAIA® Level 1, FRM® Part 2
 * - Wave 2: IIBF JAIIB, CAIIB, CCP, CTP, DRA; IBBI Registered Valuer (SFA) & LIE; PFRDA PoP-SP
 *
 * Trademark Compliance (BRAND-POLICY v1.0):
 * Original instructional items only; zero reproduction of official NISM, IRDAI, IIBF, IBBI, PFRDA,
 * CAIA Association, or GARP exam items.
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const ACADEMY_WAVES12_QUESTION_BANK: NismPracticeQuestion[] = [
	// =========================================================================
	// NISM-SERIES-XX: TAXATION IN SECURITIES MARKETS (nism-xx)
	// =========================================================================
	{
		id: "nism-xx-101",
		courseId: "nism-xx",
		chapter: 1,
		chapterTitle: "Equity Capital Gains (§111A & §112A)",
		topic: "Budget 2026 LTCG Exemption & Rate",
		question:
			"An Indian resident sells listed equity shares held for 18 months on NSE (STT paid) and realizes a long-term capital gain of ₹3,25,000 in FY 2026–27. Under Section 112A, what is the base LTCG tax (excluding surcharge and cess)?",
		options: ["₹20,000", "₹25,000", "₹32,500", "₹40,625"],
		correctIndex: 1,
		explanation:
			"Under §112A, listed equity LTCG exceeding ₹1,25,000 is taxed at 12.5% without indexation. Taxable LTCG = ₹3,25,000 − ₹1,25,000 = ₹2,00,000. Tax = 12.5% × ₹2,00,000 = ₹25,000.",
	},
	{
		id: "nism-xx-102",
		courseId: "nism-xx",
		chapter: 1,
		chapterTitle: "Equity Capital Gains (§111A & §112A)",
		topic: "Equity STCG Rate",
		question:
			"What is the applicable tax rate under Section 111A on short-term capital gains arising from the sale of listed equity shares or equity-oriented mutual funds held for 12 months or less (with STT paid)?",
		options: ["15%", "20%", "12.5%", "Investor's slab rate"],
		correctIndex: 1,
		explanation:
			"Finance Act amendments raised §111A equity STCG rate from 15% to 20% (plus applicable surcharge and 4% health & education cess).",
	},
	{
		id: "nism-xx-103",
		courseId: "nism-xx",
		chapter: 2,
		chapterTitle: "Debt Funds, Gold ETFs & §50AA",
		topic: "Specified Mutual Fund Definition",
		question:
			"Under Section 50AA of the Income-tax Act (effective FY 2025–26 onwards), a 'Specified Mutual Fund' whose gains are always taxed as short-term capital gains at slab rates is defined as a fund investing:",
		options: [
			"More than 65% of its total proceeds in debt and money market instruments",
			"Less than 35% of its total proceeds in domestic equity shares",
			"Any percentage in Gold ETFs or international equity FoFs",
			"More than 50% in arbitrage instruments",
		],
		correctIndex: 0,
		explanation:
			"Post-amendment, §50AA applies to mutual funds investing >65% in debt and money market instruments (or FoFs investing >65% in such funds). Gold ETFs and overseas equity FoFs are excluded and qualify for 12.5% LTCG.",
	},
	{
		id: "nism-xx-104",
		courseId: "nism-xx",
		chapter: 3,
		chapterTitle: "Derivatives, F&O & STT",
		topic: "F&O Income Classification",
		question:
			"Profits and losses from trading in exchange-traded equity futures and options (F&O) on recognized Indian stock exchanges (NSE/BSE) are classified under the Income-tax Act as:",
		options: [
			"Speculative Business Income under Section 43(5)",
			"Non-Speculative Business Income under Section 43(5)(d)",
			"Short-Term Capital Gains under Section 111A",
			"Income from Other Sources under Section 56",
		],
		correctIndex: 1,
		explanation:
			"Under §43(5)(d), eligible derivative transactions carried out on a recognized stock exchange are explicitly excluded from speculative transactions and treated as Non-Speculative Business Income.",
	},
	{
		id: "nism-xx-105",
		courseId: "nism-xx",
		chapter: 4,
		chapterTitle: "AIF, PMS & Dividend Taxation",
		topic: "AIF Category I & II Pass-Through",
		question:
			"Under Section 115UB, how is income (other than business income) earned by a SEBI-registered Category I or Category II Alternative Investment Fund (AIF) taxed?",
		options: [
			"Taxed exclusively at the AIF level at Maximum Marginal Rate (MMR)",
			"Accorded tax pass-through status — taxed directly in the hands of investors in the same nature and proportion",
			"Completely exempt from income tax under Section 10(23FB)",
			"Taxed at a flat 10% withholding tax as final liability",
		],
		correctIndex: 1,
		explanation:
			"Section 115UB grants pass-through status to non-business income (capital gains, interest, dividends) of Category I & II AIFs; business income is taxed at the fund level.",
	},
	{
		id: "nism-xx-106",
		courseId: "nism-xx",
		chapter: 5,
		chapterTitle: "Set-Off, Carry Forward & Dividend Stripping",
		topic: "Capital Loss Set-Off Rules",
		question:
			"Which of the following set-off combinations is permitted under Sections 70 and 71 of the Income-tax Act?",
		options: [
			"Long-Term Capital Loss against Short-Term Capital Gain",
			"Short-Term Capital Loss against Long-Term Capital Gain",
			"Long-Term Capital Loss against Salary Income",
			"Speculative Intraday Equity Loss against Non-Speculative F&O Profit",
		],
		correctIndex: 1,
		explanation:
			"Short-Term Capital Loss (STCL) can be set off against both STCG and LTCG. Long-Term Capital Loss (LTCL) can ONLY be set off against LTCG, never against STCG or salary.",
	},

	// =========================================================================
	// NISM-SERIES-XI: EQUITY SALES CERTIFICATION (nism-xi)
	// =========================================================================
	{
		id: "nism-xi-101",
		courseId: "nism-xi",
		chapter: 1,
		chapterTitle: "Institutional & Retail Equity Sales",
		topic: "Order Types & Execution",
		question:
			"An institutional client instructs an equity sales desk to buy 50,000 shares of a mid-cap stock while minimizing market impact by spreading execution in line with intraday market volume. Which execution algorithm is most appropriate?",
		options: ["IOC Market Order", "VWAP (Volume-Weighted Average Price)", "Stop-Loss Market Order", "Disclosed Quantity = 100%"],
		correctIndex: 1,
		explanation:
			"VWAP slices a large parent order across the trading day proportional to historical/intraday volume profiles to track the volume-weighted average price and reduce impact cost.",
	},
	{
		id: "nism-xi-102",
		courseId: "nism-xi",
		chapter: 2,
		chapterTitle: "Client Suitability & Risk Profiling",
		topic: "KYC & Risk Disclosure",
		question:
			"Before executing a client's first equity or F&O order, a SEBI-registered stock broker must ensure delivery and acknowledgement of:",
		options: [
			"Only a verbal confirmation over phone",
			"Rights & Obligations document, Risk Disclosure Document (RDD), and Tariff Sheet",
			"A guaranteed return certificate signed by the sub-broker",
			"Only the client's bank passbook copy",
		],
		correctIndex: 1,
		explanation:
			"SEBI uniform KYC norms require brokers to provide the Rights & Obligations, Risk Disclosure Document (RDD), Policies & Procedures, and Tariff Sheet before onboarding.",
	},
	{
		id: "nism-xi-103",
		courseId: "nism-xi",
		chapter: 3,
		chapterTitle: "Equity Valuation & Pitching",
		topic: "PEG Ratio Interpretation",
		question:
			"Stock A trades at a P/E of 30x with expected 3-year EPS CAGR of 25%, while Stock B trades at a P/E of 18x with expected EPS CAGR of 10%. On a PEG ratio basis, which stock appears relatively more attractive?",
		options: [
			"Stock A (PEG = 1.20) vs Stock B (PEG = 1.80)",
			"Stock B (PEG = 1.80) vs Stock A (PEG = 1.20)",
			"Both are identical because P/E alone determines value",
			"Neither can be compared using PEG",
		],
		correctIndex: 0,
		explanation:
			"PEG = (P/E) / EPS Growth Rate (%). Stock A PEG = 30 / 25 = 1.20; Stock B PEG = 18 / 10 = 1.80. Lower PEG indicates cheaper valuation per unit of growth.",
	},
	{
		id: "nism-xi-104",
		courseId: "nism-xi",
		chapter: 4,
		chapterTitle: "Settlement, Margins & T+1",
		topic: "T+1 Rolling Settlement",
		question:
			"Under India's T+1 rolling settlement cycle for equity cash markets, funds and securities pay-in/pay-out for a trade executed on Tuesday (assuming no holidays) completes on:",
		options: ["Tuesday evening (T+0)", "Wednesday (T+1)", "Thursday (T+2)", "Friday (T+3)"],
		correctIndex: 1,
		explanation:
			"Under T+1 rolling settlement implemented across Indian equity markets, settlement completes on the very next working day (Wednesday).",
	},
	{
		id: "nism-xi-105",
		courseId: "nism-xi",
		chapter: 5,
		chapterTitle: "Code of Conduct & Unfair Trade Practices",
		topic: "Front-Running Prohibition",
		question:
			"An equity sales dealer learns that a large FPI client is about to place a ₹200 Cr buy order in XYZ Ltd and buys shares of XYZ Ltd in a relative's account beforehand. This violates SEBI PFUTP Regulations as:",
		options: ["Wash trading", "Front-running", "Arbitrage", "Market making"],
		correctIndex: 1,
		explanation:
			"Trading ahead of a known impending large client order using non-public order-flow information is illegal front-running under SEBI (PFUTP) Regulations.",
	},
	{
		id: "nism-xi-106",
		courseId: "nism-xi",
		chapter: 6,
		chapterTitle: "Corporate Actions & Market Microstructure",
		topic: "Impact Cost Definition",
		question:
			"In NSE's market microstructure terminology, 'Impact Cost' measures:",
		options: [
			"Brokerage plus GST charged by the stock broker",
			"The percentage cost of executing a transaction of a given order size relative to the ideal mid-price (average of best bid and ask)",
			"The Securities Transaction Tax (STT) levied by the government",
			"The annual depository maintenance charge",
		],
		correctIndex: 1,
		explanation:
			"Impact cost quantifies liquidity by measuring the slippage of executing a specified order size against the order book relative to the ideal mid-price.",
	},

	// =========================================================================
	// NISM-SERIES-XIV: INTERNAL AUDITORS FOR STOCK BROKERS (nism-xiv)
	// =========================================================================
	{
		id: "nism-xiv-101",
		courseId: "nism-xiv",
		chapter: 1,
		chapterTitle: "Internal Audit Framework & Frequency",
		topic: "Mandatory Audit Cycle",
		question:
			"As mandated by SEBI and Indian stock exchanges (NSE/BSE), how frequently must a registered stock broker undergo a statutory Internal Audit by an independent qualified auditor (CA/CS/CMA)?",
		options: ["Once every 3 years", "Annually", "Half-yearly (every 6 months)", "Monthly"],
		correctIndex: 2,
		explanation:
			"SEBI mandates half-yearly internal audits for all active stock brokers (for periods ending September 30 and March 31) with reports submitted to exchanges within stipulated timelines.",
	},
	{
		id: "nism-xiv-102",
		courseId: "nism-xiv",
		chapter: 2,
		chapterTitle: "Client Funds & Upstreaming",
		topic: "SEBI Upstreaming of Client Funds",
		question:
			"Under SEBI's Upstreaming of Client Funds framework, stock brokers are required to upstream all clear credit balances of clients to Clearing Corporations:",
		options: [
			"At the end of every quarter",
			"On an End-of-Day (EOD) basis via FDRs, Bank Guarantees (now restricted), or Overnight MF units in prescribed form",
			"Only when a client requests withdrawal",
			"Within 30 days of receipt",
		],
		correctIndex: 1,
		explanation:
			"SEBI mandates daily EOD upstreaming of client funds to Clearing Corporations so that no idle client funds remain parked overnight with brokers/clearing members.",
	},
	{
		id: "nism-xiv-103",
		courseId: "nism-xiv",
		chapter: 3,
		chapterTitle: "Running Account Settlement & Margin",
		topic: "Quarterly/Monthly Settlement",
		question:
			"When a client has opted for a Running Account Authorization, the broker must settle unutilized client funds on the first Friday of the quarter/month (as opted) and MUST also settle accounts with no trading activity for:",
		options: ["7 consecutive days", "30 consecutive calendar days", "90 consecutive days", "180 consecutive days"],
		correctIndex: 1,
		explanation:
			"SEBI mandates that if a client has not traded for 30 continuous calendar days, their credit balance must be returned within the next 3 working days regardless of the quarterly cycle.",
	},
	{
		id: "nism-xiv-104",
		courseId: "nism-xiv",
		chapter: 4,
		chapterTitle: "Client Securities & DDPI/Pledge",
		topic: "Margin Pledge System",
		question:
			"During an internal audit, the auditor discovers a broker transferred client shares from a client's demat account to the broker's pool/collateral account via off-market transfer for margin purposes. How should the auditor classify this?",
		options: [
			"Compliant standard practice",
			"Serious non-compliance — client securities for margin can ONLY be accepted via depository Margin Pledge / Re-pledge",
			"Permitted if the client signed a blank DIS slip",
			"Minor clerical observation with no reporting needed",
		],
		correctIndex: 1,
		explanation:
			"SEBI abolished title transfer of client securities to broker collateral accounts. Margin securities must stay in the client's demat account under a Margin Pledge marked in favor of the TM/CM.",
	},
	{
		id: "nism-xiv-105",
		courseId: "nism-xiv",
		chapter: 5,
		chapterTitle: "PMLA, AML & Cyber Security",
		topic: "STR Reporting Authority",
		question:
			"If a stock broker's Principal Officer detects a suspicious transaction (e.g., synchronized circular trading inconsistent with client income), to which statutory authority must the Suspicious Transaction Report (STR) be filed within 7 days?",
		options: ["SEBI Chairman directly", "FIU-IND (Financial Intelligence Unit – India)", "Income Tax Assessing Officer", "Reserve Bank of India"],
		correctIndex: 1,
		explanation:
			"Under PMLA 2002, all intermediaries must file STRs with FIU-IND within 7 days of arriving at a conclusion that a transaction is suspicious, while maintaining strict anti-tipping-off confidentiality.",
	},
	{
		id: "nism-xiv-106",
		courseId: "nism-xiv",
		chapter: 6,
		chapterTitle: "Order Placement Evidence & Call Recording",
		topic: "Pre-Trade Order Confirmation",
		question:
			"What is the internal auditor's primary check regarding telephone orders placed by clients with a stock broker's dealing desk?",
		options: [
			"Verifying that the dealer sent an SMS after market close",
			"Verifying mandatory verifiable evidence of order placement (e.g., recorded telephone lines, email, or logged electronic audit trail) prior to trade execution",
			"Checking only the contract note dispatch",
			"Ensuring orders were taken only on personal WhatsApp",
		],
		correctIndex: 1,
		explanation:
			"SEBI mandates brokers to maintain verifiable evidence of client order placement (dedicated call recordings, logged emails, or electronic trails) to prevent unauthorized trading disputes.",
	},

	// =========================================================================
	// IRDAI IMF — FINANCIAL SERVICE EXECUTIVE (irdai-imf-fse)
	// =========================================================================
	{
		id: "irdai-imf-101",
		courseId: "irdai-imf-fse",
		chapter: 1,
		chapterTitle: "IRDAI IMF Regulations & Structure",
		topic: "Insurer Tie-Up Ceiling",
		question:
			"Under IRDAI (Registration of Insurance Marketing Firm) Regulations, how many insurers can an Insurance Marketing Firm (IMF) tie up with in each line of business (Life, General, and Health)?",
		options: [
			"1 Life, 1 General, 1 Health only",
			"Up to 6 Life, 6 General, and 6 Health insurers",
			"Unlimited insurers across all categories",
			"Up to 2 Life and 2 General only",
		],
		correctIndex: 1,
		explanation:
			"IRDAI expanded the IMF tie-up cap to up to 6 Life, 6 General, and 6 Health insurers (compared to earlier 2 per category), enabling wider open-architecture choice.",
	},
	{
		id: "irdai-imf-102",
		courseId: "irdai-imf-fse",
		chapter: 1,
		chapterTitle: "IRDAI IMF Regulations & Structure",
		topic: "Minimum Net Worth Requirement",
		question:
			"What is the minimum net worth required to register an Insurance Marketing Firm (IMF) operating in a single aspirational district versus all other districts in India?",
		options: [
			"₹5 lakh (aspirational district) / ₹10 lakh (all other areas)",
			"₹75 lakh (all areas)",
			"₹1 lakh (aspirational) / ₹5 lakh (metro)",
			"₹50 lakh uniformly",
		],
		correctIndex: 0,
		explanation:
			"Under IRDAI IMF Regulations, the minimum net worth is ₹5 lakh if the IMF opts to operate in only one aspirational district, and ₹10 lakh in all other cases.",
	},
	{
		id: "irdai-imf-103",
		courseId: "irdai-imf-fse",
		chapter: 2,
		chapterTitle: "ISP & FSE Roles",
		topic: "ISP vs FSE Distinction",
		question:
			"Within an Insurance Marketing Firm (IMF), what is the key regulatory difference between an Insurance Sales Person (ISP) and a Financial Service Executive (FSE)?",
		options: [
			"ISPs solicit insurance products, whereas FSEs market other regulated financial products (Mutual Funds, NPS, Banking, Post Office) subject to respective regulator licenses",
			"FSEs sell only motor insurance while ISPs sell only life insurance",
			"ISPs do not require any exam while FSEs take IC-38",
			"There is no difference; both terms are synonymous",
		],
		correctIndex: 0,
		explanation:
			"An IMF can distribute both insurance (through IRDAI-certified ISPs) and other financial products like MF/NPS/Banking (through FSEs holding respective SEBI/PFRDA/RBI licenses).",
	},
	{
		id: "irdai-imf-104",
		courseId: "irdai-imf-fse",
		chapter: 3,
		chapterTitle: "Principal Officer & Compliance",
		topic: "IMF Registration Validity",
		question:
			"For how many years is a Certificate of Registration granted by IRDAI to an Insurance Marketing Firm (IMF) valid before renewal?",
		options: ["1 year", "3 years", "5 years", "Perpetual without renewal"],
		correctIndex: 1,
		explanation:
			"An IRDAI IMF Certificate of Registration is valid for 3 years from the date of issue and must be renewed prior to expiry.",
	},
	{
		id: "irdai-imf-105",
		courseId: "irdai-imf-fse",
		chapter: 4,
		chapterTitle: "Policyholder Protection 2024",
		topic: "Free-Look Period (2024 Regs)",
		question:
			"Under IRDAI (Protection of Policyholders' Interests) Regulations 2024, what is the uniform free-look cancellation period for life and health policies (with term ≥ 1 year) across both electronic and physical modes?",
		options: ["15 days", "30 days from receipt of policy document", "45 days", "7 days"],
		correctIndex: 1,
		explanation:
			"IRDAI's 2024 Master Regulations standardized the free-look period to 30 days across all modes (electronic and physical) for eligible life and health policies.",
	},
	{
		id: "irdai-imf-106",
		courseId: "irdai-imf-fse",
		chapter: 5,
		chapterTitle: "Remuneration & Code of Conduct",
		topic: "Rebating Prohibition (§41)",
		question:
			"An IMF's ISP offers to refund 50% of their commission to a corporate client to win a group health mandate. Under Section 41 of the Insurance Act, 1938, this act is:",
		options: [
			"Permitted for policies above ₹5 lakh premium",
			"Strictly illegal rebating punishable with a penalty up to ₹10 lakh",
			"Allowed if disclosed on the proposal form",
			"Permitted only for General Insurance",
		],
		correctIndex: 1,
		explanation:
			"Section 41 of the Insurance Act strictly prohibits offering or accepting any rebate of commission or premium not published in the insurer's prospectus, carrying penalties up to ₹10 lakh.",
	},

	// =========================================================================
	// IRDAI CORPORATE AGENT / SPECIFIED PERSON (irdai-corporate-agent)
	// =========================================================================
	{
		id: "irdai-ca-101",
		courseId: "irdai-corporate-agent",
		chapter: 1,
		chapterTitle: "Corporate Agent Regulations",
		topic: "Insurer Tie-Up Limit for Corporate Agents",
		question:
			"Under IRDAI (Registration of Corporate Agents) Regulations (as amended), up to how many insurers can a Corporate Agent (Composite) tie up with in each category — Life, General, and Health?",
		options: ["3 per category", "6 per category", "9 per category", "Unlimited"],
		correctIndex: 2,
		explanation:
			"IRDAI raised the Corporate Agent tie-up ceiling from 3 to 9 insurers per category (up to 9 Life, 9 General, and 9 Health insurers) to boost open-architecture bancassurance and distribution.",
	},
	{
		id: "irdai-ca-102",
		courseId: "irdai-corporate-agent",
		chapter: 2,
		chapterTitle: "Specified Person (SP) Qualification",
		topic: "Role of Specified Person",
		question:
			"In a bank or NBFC registered as a Corporate Agent, who is legally authorized to solicit and procure insurance business on behalf of the Corporate Agent?",
		options: [
			"Any bank teller or branch employee",
			"Only a Certified Specified Person (SP) who has completed prescribed training, passed the III examination, and holds a valid SP certificate",
			"Only the Managing Director of the bank",
			"Any third-party freelance agent",
		],
		correctIndex: 1,
		explanation:
			"Under IRDAI Corporate Agent Regulations, only certified Specified Persons (SPs) or the Principal Officer (PO) are authorized to solicit and procure insurance policies.",
	},
	{
		id: "irdai-ca-103",
		courseId: "irdai-corporate-agent",
		chapter: 3,
		chapterTitle: "Anti-Bundling & Forced Selling",
		topic: "Bancassurance Mis-selling Prohibition",
		question:
			"A bank branch manager tells a home loan applicant that loan disbursement will be withheld unless the borrower buys a specific insurer's credit-life policy through the bank. Under IRDAI norms, this is:",
		options: [
			"Mandatory for all housing loans",
			"A violation of IRDAI's prohibition on forced bundling / coercive selling — borrowers have full freedom to choose any insurer",
			"Permitted if the loan exceeds ₹50 lakh",
			"Allowed under RBI Priority Sector rules",
		],
		correctIndex: 1,
		explanation:
			"IRDAI strictly prohibits forcing customers to buy insurance from a Corporate Agent as a precondition for availing banking/loan services.",
	},
	{
		id: "irdai-ca-104",
		courseId: "irdai-corporate-agent",
		chapter: 4,
		chapterTitle: "Net Worth & Registration",
		topic: "Minimum Capital/Net Worth",
		question:
			"What is the minimum equity share capital / net worth requirement for an entity applying for a Corporate Agent registration exclusively for insurance intermediation?",
		options: ["₹10 lakh", "₹50 lakh", "₹75 lakh", "₹2 crore"],
		correctIndex: 1,
		explanation:
			"Entities applying exclusively for Corporate Agent registration must maintain a minimum net worth of ₹50 lakh at all times.",
	},
	{
		id: "irdai-ca-105",
		courseId: "irdai-corporate-agent",
		chapter: 5,
		chapterTitle: "Health & Life 2024 Master Circulars",
		topic: "Health Insurance Moratorium",
		question:
			"Under IRDAI's May 2024 Health Insurance Master Circular, after how many years of continuous coverage does the Moratorium Period kick in, barring insurers from contesting claims on non-disclosure (except proven fraud)?",
		options: ["3 years (36 months)", "5 years (60 months)", "8 years (96 months)", "2 years (24 months)"],
		correctIndex: 1,
		explanation:
			"IRDAI reduced the health insurance moratorium period from 8 years (96 months) to 5 years (60 months) of continuous coverage, and capped Pre-Existing Disease (PED) waiting period at 36 months.",
	},
	{
		id: "irdai-ca-106",
		courseId: "irdai-corporate-agent",
		chapter: 6,
		chapterTitle: "Claims Assistance & Disclosures",
		topic: "Multi-Insurer Disclosure",
		question:
			"When a Corporate Agent has tie-ups with multiple insurers, what must the Specified Person disclose to the prospect before policy issuance?",
		options: [
			"Only the insurer paying the highest commission",
			"The list of all insurers with whom the Corporate Agent has arrangements, product features, and commission scale if requested",
			"Only the bank's own subsidiary insurer",
			"No disclosure is required for bancassurance",
		],
		correctIndex: 1,
		explanation:
			"IRDAI mandates transparent disclosure of all tied-up insurers and objective product comparison so the policyholder makes an informed choice.",
	},

	// =========================================================================
	// CAIA® LEVEL 1 (caia-l1)
	// =========================================================================
	{
		id: "caia-l1-101",
		courseId: "caia-l1",
		chapter: 1,
		chapterTitle: "Introduction to Alternative Investments",
		topic: "Return Smoothing & Autocorrelation",
		question:
			"Appraisal-based valuation of illiquid private equity and real estate assets typically causes reported periodic returns to exhibit positive serial correlation (return smoothing). What is the resulting bias in reported risk metrics?",
		options: [
			"Overstated volatility and understated Sharpe ratio",
			"Understated volatility, understated beta/correlation to equities, and overstated Sharpe ratio",
			"Zero impact on volatility or correlation",
			"Overstated maximum drawdown",
		],
		correctIndex: 1,
		explanation:
			"Appraisal smoothing dampens observed variance, artificially lowering measured standard deviation and equity beta while inflating the apparent Sharpe ratio.",
	},
	{
		id: "caia-l1-102",
		courseId: "caia-l1",
		chapter: 2,
		chapterTitle: "Private Equity & Venture Capital",
		topic: "J-Curve & Distribution Waterfall",
		question:
			"In a European-style (whole-fund) private equity distribution waterfall with an 8% hurdle rate and 20% carry, when does the General Partner (GP) begin receiving carried interest?",
		options: [
			"On the very first profitable deal exit regardless of unrealized losses",
			"Only after Limited Partners (LPs) have received 100% of their total drawn capital plus the 8% preferred return across the entire fund",
			"Immediately upon closing the fund commitments",
			"Before management fees are deducted",
		],
		correctIndex: 1,
		explanation:
			"A European (whole-fund) waterfall protects LPs by requiring full return of contributed capital plus the preferred hurdle across the entire fund before GP carry is distributed (unlike deal-by-deal American waterfalls).",
	},
	{
		id: "caia-l1-103",
		courseId: "caia-l1",
		chapter: 3,
		chapterTitle: "Hedge Funds & Trading Strategies",
		topic: "Merger Arbitrage Payoff Profile",
		question:
			"In a classic stock-for-stock merger arbitrage trade after a takeover announcement, how does the hedge fund position itself, and what is its payoff skewness?",
		options: [
			"Long acquirer, short target — positive skewness",
			"Long target, short acquirer — negative skewness (small steady gains if deal closes, large sharp loss if deal breaks)",
			"Long both target and acquirer — zero market risk",
			"Short both target and acquirer — positive convexity",
		],
		correctIndex: 1,
		explanation:
			"Merger arbitrageurs buy the target (trading at a discount to offer price) and short the acquirer to lock in the deal spread; this resembles selling a put option with negative skewness if the deal collapses.",
	},
	{
		id: "caia-l1-104",
		courseId: "caia-l1",
		chapter: 4,
		chapterTitle: "Real Assets & Commodities",
		topic: "Backwardation vs Contango Roll Yield",
		question:
			"A commodity futures curve is in 'backwardation' (futures price < spot price). If spot prices remain unchanged over time, a long-only fully collateralized futures investor earns:",
		options: [
			"Negative roll yield as the contract rolls down",
			"Positive roll yield as the lower-priced futures contract converges upward toward the higher spot price",
			"Zero roll yield because futures equal spot at maturity",
			"Only collateral yield with negative spot return",
		],
		correctIndex: 1,
		explanation:
			"In backwardation, futures trade below spot (high convenience yield). As maturity approaches, the futures price rises toward spot, generating positive roll yield.",
	},
	{
		id: "caia-l1-105",
		courseId: "caia-l1",
		chapter: 5,
		chapterTitle: "Structured Products & Credit Derivatives",
		topic: "CDO Tranching & Subordination",
		question:
			"In a Collateralized Debt Obligation (CDO) with Senior, Mezzanine, and Equity tranches, which tranche absorbs the FIRST losses from underlying collateral defaults and carries the highest expected yield?",
		options: ["Super-Senior tranche", "Senior AAA tranche", "Mezzanine tranche", "Equity (First-Loss) tranche"],
		correctIndex: 3,
		explanation:
			"The Equity tranche sits at the bottom of the credit waterfall, absorbing first losses to provide credit enhancement (subordination) to Mezzanine and Senior tranches.",
	},
	{
		id: "caia-l1-106",
		courseId: "caia-l1",
		chapter: 6,
		chapterTitle: "Quantitative Risk & Performance",
		topic: "Sortino Ratio vs Sharpe Ratio",
		question:
			"Why do alternative investment analysts often prefer the Sortino ratio over the Sharpe ratio when evaluating hedge funds with asymmetric return distributions?",
		options: [
			"Sortino ratio penalizes ONLY downside deviation below a Minimum Acceptable Return (MAR), rather than penalizing upside volatility",
			"Sortino ratio ignores the risk-free rate",
			"Sharpe ratio cannot be calculated for monthly returns",
			"Sortino ratio always produces a lower number than Sharpe",
		],
		correctIndex: 0,
		explanation:
			"Standard deviation penalizes large positive return spikes equally with crashes; Sortino uses downside semideviation below MAR in the denominator.",
	},
	{
		id: "caia-l1-107",
		courseId: "caia-l1",
		chapter: 7,
		chapterTitle: "Real Estate Valuation",
		topic: "Direct Capitalization (Cap Rate)",
		question:
			"A Grade-A commercial office tower in Bengaluru generates Net Operating Income (NOI) of ₹18 Crore per year. If comparable institutional transactions close at a 7.5% capitalization rate, what is the estimated property value?",
		options: ["₹135 Crore", "₹200 Crore", "₹240 Crore", "₹270 Crore"],
		correctIndex: 2,
		explanation:
			"Direct Capitalization Value = NOI / Cap Rate = ₹18 Cr / 0.075 = ₹240 Crore.",
	},
	{
		id: "caia-l1-108",
		courseId: "caia-l1",
		chapter: 8,
		chapterTitle: "Professional Standards & Ethics",
		topic: "Survivorship & Backfill Bias",
		question:
			"When a hedge fund database removes defunct funds that closed due to poor performance, the resulting upward distortion in historical index returns is known as:",
		options: ["Selection bias only", "Survivorship bias", "Liquidation alpha", "Marking-to-model"],
		correctIndex: 1,
		explanation:
			"Excluding failed/liquidated funds from historical performance databases creates survivorship bias, inflating reported average hedge fund returns.",
	},

	// =========================================================================
	// FRM® PART 2 (frm-part2)
	// =========================================================================
	{
		id: "frm-p2-101",
		courseId: "frm-part2",
		chapter: 1,
		chapterTitle: "Market Risk Measurement & Management",
		topic: "VaR Backtesting (Basel Traffic Light)",
		question:
			"A bank backtests its 1-day 99% VaR model over 250 trading days and observes 7 exceptions (actual losses exceeding VaR). Under the Basel Committee traffic-light framework, which zone does this fall into?",
		options: [
			"Green Zone (0–4 exceptions)",
			"Yellow Zone (5–9 exceptions — supervisory multiplier increases)",
			"Red Zone (10+ exceptions)",
			"Model is automatically rejected without review",
		],
		correctIndex: 1,
		explanation:
			"Under Basel's 250-day 99% VaR backtesting zones: 0–4 = Green (k=3.00), 5–9 = Yellow (k increases from 3.40 to 3.85), 10+ = Red (k=4.00).",
	},
	{
		id: "frm-p2-102",
		courseId: "frm-part2",
		chapter: 2,
		chapterTitle: "Credit Risk Measurement & Management",
		topic: "CVA & Wrong-Way Risk",
		question:
			"A bank enters into a receive-fixed interest rate swap with an airline company and also sells a put option on oil to an oil producer. In which case does 'Wrong-Way Risk' arise?",
		options: [
			"When exposure to a counterparty increases at the exact same time as the counterparty's probability of default increases",
			"When exposure decreases as credit quality deteriorates",
			"Whenever collateral is posted in cash",
			"Only in exchange-cleared futures",
		],
		correctIndex: 0,
		explanation:
			"Wrong-Way Risk occurs when counterparty credit exposure is positively correlated with the counterparty's default probability (e.g., buying CDS protection from a bank whose creditworthiness is tied to the reference entity).",
	},
	{
		id: "frm-p2-103",
		courseId: "frm-part2",
		chapter: 2,
		chapterTitle: "Credit Risk Measurement & Management",
		topic: "Merton Structural Default Model",
		question:
			"In the Merton structural model of credit risk, a levered firm's equity is economically equivalent to:",
		options: [
			"A short put option on the firm's assets",
			"A long European call option on the firm's assets with strike price equal to the face value of debt",
			"A risk-free zero-coupon bond",
			"A long straddle on the firm's earnings",
		],
		correctIndex: 1,
		explanation:
			"Equity holders have limited liability and receive max(V_T − D, 0), identical to a long European call on firm assets V with strike D; debt holders are short a put on firm assets.",
	},
	{
		id: "frm-p2-104",
		courseId: "frm-part2",
		chapter: 3,
		chapterTitle: "Operational Risk & Resilience",
		topic: "Basel III Standardized Measurement Approach (SMA)",
		question:
			"Under Basel III's Standardized Measurement Approach (SMA) for operational risk, capital is calculated using the Business Indicator Component (BIC) multiplied by:",
		options: [
			"The Internal Loss Multiplier (ILM), reflecting the bank's 10-year historical operational loss experience",
			"The bank's 99% Market VaR",
			"A fixed 15% of gross revenue regardless of losses",
			"The sovereign credit rating weight",
		],
		correctIndex: 0,
		explanation:
			"Basel III replaced AMA/BIA/TSA with the Standardized Measurement Approach: Operational Risk Capital = BIC × ILM (where ILM is driven by the Loss Component over a 10-year history).",
	},
	{
		id: "frm-p2-105",
		courseId: "frm-part2",
		chapter: 4,
		chapterTitle: "Liquidity & Treasury Risk",
		topic: "Liquidity Coverage Ratio (LCR)",
		question:
			"Under Basel III liquidity standards, the Liquidity Coverage Ratio (LCR) requires a bank to hold High-Quality Liquid Assets (HQLA) sufficient to survive a severe stress scenario lasting:",
		options: ["7 calendar days", "30 calendar days (LCR ≥ 100%)", "90 calendar days", "1 full year"],
		correctIndex: 1,
		explanation:
			"LCR = HQLA / Total Net Cash Outflows over 30 calendar days ≥ 100%. The Net Stable Funding Ratio (NSFR) covers the 1-year structural horizon.",
	},
	{
		id: "frm-p2-106",
		courseId: "frm-part2",
		chapter: 5,
		chapterTitle: "Risk Management & Investment Management",
		topic: "Marginal VaR & Component VaR",
		question:
			"Which property makes Component VaR uniquely useful for decomposing total portfolio VaR across individual trading desks?",
		options: [
			"Individual standalone VaRs always sum to Portfolio VaR",
			"Component VaRs of all positions sum EXACTLY to Total Portfolio VaR (Euler's theorem for homogeneous functions)",
			"Component VaR ignores correlations between assets",
			"Component VaR is always greater than Standalone VaR",
		],
		correctIndex: 1,
		explanation:
			"Component VaR_i = w_i × Marginal VaR_i = w_i × β_i × (VaR_p / V_p), and Σ Component VaR_i = Total Portfolio VaR.",
	},
	{
		id: "frm-p2-107",
		courseId: "frm-part2",
		chapter: 1,
		chapterTitle: "Market Risk Measurement & Management",
		topic: "FRTB Expected Shortfall Horizon",
		question:
			"Under the Fundamental Review of the Trading Book (FRTB), Basel replaced 10-day 99% VaR with:",
		options: [
			"1-day 95% VaR",
			"97.5% Expected Shortfall (ES) with varying liquidity horizons (10, 20, 40, 60, and 120 days) by risk factor",
			"99.9% historical simulation without stress calibration",
			"Simple notional limits",
		],
		correctIndex: 1,
		explanation:
			"FRTB shifts internal market risk models from 99% VaR to 97.5% Expected Shortfall calibrated to a stressed period, incorporating asset-class-specific liquidity horizons.",
	},
	{
		id: "frm-p2-108",
		courseId: "frm-part2",
		chapter: 6,
		chapterTitle: "Current Issues in Financial Markets",
		topic: "AI/ML Model Risk Management",
		question:
			"When deploying machine learning models for credit scoring or market risk, what is the primary governance risk highlighted under SR 11-7 / Basel model risk frameworks?",
		options: [
			"Lack of explainability ('black-box' opacity), overfitting to non-stationary regimes, and proxy bias in training data",
			"Inability to run on cloud servers",
			"Excessive linearity of neural networks",
			"Zero need for independent model validation",
		],
		correctIndex: 0,
		explanation:
			"Model risk governance emphasizes independent validation, explainability (SHAP/feature attribution), out-of-time regime testing, and fairness/bias auditing.",
	},

	// =========================================================================
	// IIBF JAIIB (iibf-jaiib)
	// =========================================================================
	{
		id: "iibf-jaiib-101",
		courseId: "iibf-jaiib",
		chapter: 1,
		chapterTitle: "Paper 1: Indian Economy & Indian Financial System (IE&IFS)",
		topic: "RBI Monetary Policy Tools",
		question:
			"When the Reserve Bank of India (RBI) increases the Cash Reserve Ratio (CRR) by 50 bps, what is the immediate impact on commercial banks?",
		options: [
			"Lendable liquidity increases and interest rates fall",
			"A higher proportion of Net Demand and Time Liabilities (NDTL) must be held as interest-free cash with RBI, tightening system liquidity",
			"Banks earn higher interest from RBI on CRR balances",
			"SLR automatically drops by 50 bps",
		],
		correctIndex: 1,
		explanation:
			"CRR is the mandatory cash proportion of NDTL kept with RBI (earning zero interest). Raising CRR drains lendable liquidity from the banking system.",
	},
	{
		id: "iibf-jaiib-102",
		courseId: "iibf-jaiib",
		chapter: 2,
		chapterTitle: "Paper 2: Principles & Practices of Banking (PPB)",
		topic: "Banker-Customer Relationship",
		question:
			"When a customer deposits ₹5 lakh into a savings account with a commercial bank, what is the legal relationship between the bank and the customer?",
		options: [
			"Bank is Bailor, Customer is Bailee",
			"Bank is Debtor, Customer is Creditor",
			"Bank is Lessor, Customer is Lessee",
			"Bank is Agent, Customer is Principal",
		],
		correctIndex: 1,
		explanation:
			"For deposit accounts, the bank borrows money from the customer (Bank = Debtor, Customer = Creditor). For safe deposit lockers, Bank = Lessor and Customer = Lessee.",
	},
	{
		id: "iibf-jaiib-103",
		courseId: "iibf-jaiib",
		chapter: 2,
		chapterTitle: "Paper 2: Principles & Practices of Banking (PPB)",
		topic: "Priority Sector Lending (PSL)",
		question:
			"What is the overall Priority Sector Lending (PSL) target mandated by RBI for domestic scheduled commercial banks (excluding RRBs and SFBs) as a percentage of Adjusted Net Bank Credit (ANBC) or CEOBE, whichever is higher?",
		options: ["25%", "32%", "40%", "75%"],
		correctIndex: 2,
		explanation:
			"Domestic commercial banks must meet a 40% PSL target (with sub-targets such as 18% Agriculture and 12% Weaker Sections). RRBs and SFBs have a 75% PSL target.",
	},
	{
		id: "iibf-jaiib-104",
		courseId: "iibf-jaiib",
		chapter: 3,
		chapterTitle: "Paper 3: Accounting & Financial Management for Bankers (AFM)",
		topic: "Yield to Maturity & Bond Pricing",
		question:
			"A 10% coupon bond with face value ₹1,000 is currently trading at ₹940 in the secondary market. Which statement about its Yield to Maturity (YTM) is definitely true?",
		options: [
			"YTM < 10% (below coupon rate)",
			"YTM = 10% (equal to coupon rate)",
			"YTM > Current Yield > 10% (coupon rate)",
			"Current Yield is negative",
		],
		correctIndex: 2,
		explanation:
			"For a discount bond (Price < Face Value), YTM > Current Yield > Coupon Rate because the investor earns both the 10% coupon and a ₹60 capital gain at maturity.",
	},
	{
		id: "iibf-jaiib-105",
		courseId: "iibf-jaiib",
		chapter: 3,
		chapterTitle: "Paper 3: Accounting & Financial Management for Bankers (AFM)",
		topic: "Depreciation & Cash Flow",
		question:
			"In a bank's assessment of a borrower's Debt Service Coverage Ratio (DSCR), why is Depreciation added back to Profit After Tax (PAT)?",
		options: [
			"Because depreciation is a non-cash expense that reduces accounting profit but does not cause actual cash outflow",
			"Because RBI prohibits deducting depreciation",
			"Because depreciation increases interest liability",
			"Because depreciation is a capital receipt",
		],
		correctIndex: 0,
		explanation:
			"DSCR = (PAT + Depreciation + Interest on Term Loan) / (Interest on Term Loan + Principal Repayment). Depreciation is added back to reflect true cash flow available for debt service.",
	},
	{
		id: "iibf-jaiib-106",
		courseId: "iibf-jaiib",
		chapter: 4,
		chapterTitle: "Paper 4: Retail Banking & Wealth Management (RBWM)",
		topic: "FOIR & Home Loan Eligibility",
		question:
			"A salaried borrower earns ₹1,20,000 net per month and has an existing car loan EMI of ₹15,000. If the bank's maximum Fixed Obligation to Income Ratio (FOIR) cap is 50%, what is the maximum new home loan EMI the borrower qualifies for?",
		options: ["₹60,000", "₹45,000", "₹52,500", "₹30,000"],
		correctIndex: 1,
		explanation:
			"Max total monthly obligations at 50% FOIR = 50% × ₹1,20,000 = ₹60,000. Subtracting existing ₹15,000 car EMI leaves ₹45,000 for the new home loan EMI.",
	},
	{
		id: "iibf-jaiib-107",
		courseId: "iibf-jaiib",
		chapter: 2,
		chapterTitle: "Paper 2: Principles & Practices of Banking (PPB)",
		topic: "Negotiable Instruments Act §138",
		question:
			"Under Section 138 of the Negotiable Instruments Act, 1881, within how many days of receiving the cheque return memo from the bank must the payee issue a written legal demand notice to the drawer?",
		options: ["15 days", "30 days", "60 days", "90 days"],
		correctIndex: 1,
		explanation:
			"The payee must send a statutory demand notice within 30 days of receiving dishonor information, giving the drawer 15 days to make payment before filing a complaint.",
	},
	{
		id: "iibf-jaiib-108",
		courseId: "iibf-jaiib",
		chapter: 1,
		chapterTitle: "Paper 1: Indian Economy & Indian Financial System (IE&IFS)",
		topic: "DICGC Deposit Insurance Limit",
		question:
			"What is the maximum deposit insurance coverage provided by DICGC (Deposit Insurance and Credit Guarantee Corporation) per depositor per bank (in the same right and capacity)?",
		options: ["₹1 lakh", "₹2.5 lakh", "₹5 lakh (principal + interest combined)", "₹10 lakh"],
		correctIndex: 2,
		explanation:
			"DICGC insures deposits up to ₹5,00,000 per depositor per insured bank (covering both principal and accrued interest combined).",
	},

	// =========================================================================
	// IIBF CAIIB (iibf-caiib)
	// =========================================================================
	{
		id: "iibf-caiib-101",
		courseId: "iibf-caiib",
		chapter: 1,
		chapterTitle: "Paper 1: Advanced Bank Management (ABM)",
		topic: "Standard Error of the Mean",
		question:
			"A sample of 100 SME loan accounts has a mean ticket size of ₹50 lakh and a sample standard deviation of ₹10 lakh. What is the Standard Error of the sample mean?",
		options: ["₹10 lakh", "₹1 lakh", "₹0.10 lakh", "₹5 lakh"],
		correctIndex: 1,
		explanation:
			"Standard Error SE = s / √n = ₹10 lakh / √100 = ₹10 lakh / 10 = ₹1 lakh.",
	},
	{
		id: "iibf-caiib-102",
		courseId: "iibf-caiib",
		chapter: 2,
		chapterTitle: "Paper 2: Bank Financial Management (BFM)",
		topic: "RBI Basel III CRAR & CCB",
		question:
			"Under RBI's Basel III capital regulations for Indian scheduled commercial banks, what is the minimum Total Capital to Risk-Weighted Assets Ratio (CRAR) INCLUDING the Capital Conservation Buffer (CCB of 2.5%)?",
		options: ["8.0%", "9.0%", "10.5%", "11.5%"],
		correctIndex: 3,
		explanation:
			"RBI prescribes a stricter 9.0% minimum CRAR (vs Basel's 8.0%) plus 2.5% Capital Conservation Buffer (CCB) = 11.5% total minimum capital ratio (with CET1 + CCB = 5.5% + 2.5% = 8.0%).",
	},
	{
		id: "iibf-caiib-103",
		courseId: "iibf-caiib",
		chapter: 2,
		chapterTitle: "Paper 2: Bank Financial Management (BFM)",
		topic: "IRAC Norms & NPA Provisioning",
		question:
			"Under RBI IRAC norms, an account that has remained in the Sub-Standard category for more than 12 months is classified as Doubtful-1 (D1). What is the minimum provisioning on the SECURED portion of a D1 asset?",
		options: ["15%", "25%", "40%", "100%"],
		correctIndex: 1,
		explanation:
			"Provisioning on secured portion of Doubtful assets: D1 (up to 1 yr) = 25%; D2 (1–3 yrs) = 40%; D3 (>3 yrs) = 100%. Unsecured portion of Doubtful assets attracts 100% provision immediately.",
	},
	{
		id: "iibf-caiib-104",
		courseId: "iibf-caiib",
		chapter: 2,
		chapterTitle: "Paper 2: Bank Financial Management (BFM)",
		topic: "Forex Direct Quote & Cross Rate",
		question:
			"If USD/INR is quoted at 84.10 / 84.15 and EUR/USD is quoted at 1.0800 / 1.0810, at what rate will an Indian bank SELL Euros to an importer (ignoring margin)?",
		options: ["₹90.8280", "₹90.9662", "₹84.1000", "₹77.8000"],
		correctIndex: 1,
		explanation:
			"Bank sells EUR at the ask cross rate: EUR/INR Ask = USD/INR Ask × EUR/USD Ask = 84.15 × 1.0810 = ₹90.96615 (≈ ₹90.9662).",
	},
	{
		id: "iibf-caiib-105",
		courseId: "iibf-caiib",
		chapter: 3,
		chapterTitle: "Paper 3: Advanced Business & Financial Management (ABFM)",
		topic: "Operating vs Financial Leverage",
		question:
			"A manufacturing borrower has a Degree of Operating Leverage (DOL) of 2.5 and Degree of Financial Leverage (DFL) of 1.6. If sales drop by 10%, by what percentage is Earnings Per Share (EPS) expected to decline?",
		options: ["10%", "25%", "40%", "16%"],
		correctIndex: 2,
		explanation:
			"Degree of Combined Leverage (DCL) = DOL × DFL = 2.5 × 1.6 = 4.0. A 10% drop in sales translates to a 4.0 × 10% = 40% decline in EPS.",
	},
	{
		id: "iibf-caiib-106",
		courseId: "iibf-caiib",
		chapter: 4,
		chapterTitle: "Paper 4: Banking Regulations & Business Laws (BRBL)",
		topic: "SARFAESI Act §13(2) Notice",
		question:
			"Under Section 13(2) of the SARFAESI Act, 2002, how many days' notice must a secured creditor give a defaulting borrower after NPA classification before enforcing security interest without court intervention?",
		options: ["15 days", "30 days", "60 days", "90 days"],
		correctIndex: 2,
		explanation:
			"Section 13(2) mandates a 60-day written demand notice to the borrower; if the borrower fails to discharge liability in full within 60 days, the secured creditor may take possession under §13(4).",
	},
	{
		id: "iibf-caiib-107",
		courseId: "iibf-caiib",
		chapter: 2,
		chapterTitle: "Paper 2: Bank Financial Management (BFM)",
		topic: "ALM Duration Gap",
		question:
			"If a bank's Duration of Assets (D_A = 4.2 yrs) exceeds its leverage-adjusted Duration of Liabilities (k × D_L = 1.8 yrs), the bank has a positive Duration Gap. What happens to the bank's Market Value of Equity (MVE) if interest rates RISE?",
		options: [
			"MVE increases significantly",
			"MVE declines because asset values fall more sharply than liability values",
			"MVE remains completely immunized",
			"Only fee income is affected",
		],
		correctIndex: 1,
		explanation:
			"ΔMVE ≈ −[D_A − (L/A)D_L] × A × Δy/(1+y). With a positive duration gap, rising yields (Δy > 0) reduce Net Worth / MVE.",
	},
	{
		id: "iibf-caiib-108",
		courseId: "iibf-caiib",
		chapter: 4,
		chapterTitle: "Paper 4: Banking Regulations & Business Laws (BRBL)",
		topic: "DRT Pecuniary Jurisdiction",
		question:
			"What is the minimum debt threshold for a bank or financial institution to file an Original Application (OA) before a Debt Recovery Tribunal (DRT) under the RDB Act, 1993?",
		options: ["₹1 lakh", "₹10 lakh", "₹20 lakh", "₹1 crore"],
		correctIndex: 2,
		explanation:
			"The Central Government enhanced the pecuniary jurisdiction threshold for DRT filings from ₹10 lakh to ₹20 lakh (whereas IBC 2016 corporate insolvency threshold is ₹1 crore).",
	},

	// =========================================================================
	// IIBF CERTIFIED CREDIT PROFESSIONAL (iibf-ccp)
	// =========================================================================
	{
		id: "iibf-ccp-101",
		courseId: "iibf-ccp",
		chapter: 1,
		chapterTitle: "Working Capital Assessment",
		topic: "Nayak Committee Turnover Method",
		question:
			"Under the Nayak Committee Turnover Method for MSME working capital limits (up to ₹5 Cr), projected bank finance is computed at what minimum percentage of projected annual turnover?",
		options: ["10% (with 5% borrower margin)", "20% (with 5% borrower margin, total WC = 25%)", "30%", "15%"],
		correctIndex: 1,
		explanation:
			"Nayak Committee prescribes working capital requirement at 25% of projected annual turnover: 20% funded by the bank and 5% brought in by the borrower as Net Working Capital (NWC).",
	},
	{
		id: "iibf-ccp-102",
		courseId: "iibf-ccp",
		chapter: 1,
		chapterTitle: "Working Capital Assessment",
		topic: "Tandon Committee Method II (MPBF)",
		question:
			"A corporate borrower has Current Assets (CA) of ₹200 Cr and Other Current Liabilities (OCL, excluding bank borrowings) of ₹40 Cr. Under Tandon Committee Method II, what is the Maximum Permissible Bank Finance (MPBF)?",
		options: ["₹120 Cr", "₹110 Cr", "₹160 Cr", "₹100 Cr"],
		correctIndex: 1,
		explanation:
			"Method II requires borrower NWC ≥ 25% of Total Current Assets (25% × 200 = ₹50 Cr). Working Capital Gap = CA − OCL = 200 − 40 = ₹160 Cr. MPBF = WCG − 25% of CA = 160 − 50 = ₹110 Cr (giving Current Ratio ≥ 1.33).",
	},
	{
		id: "iibf-ccp-103",
		courseId: "iibf-ccp",
		chapter: 2,
		chapterTitle: "SMA Classification & Early Warning Signals",
		topic: "RBI SMA-0, SMA-1, SMA-2 Buckets",
		question:
			"Under RBI's Prudential Framework for Resolution of Stressed Assets, a term loan account whose principal or interest payment is overdue for 45 days is classified as:",
		options: ["SMA-0 (1–30 days)", "SMA-1 (31–60 days)", "SMA-2 (61–90 days)", "Sub-Standard NPA (>90 days)"],
		correctIndex: 1,
		explanation:
			"Special Mention Account buckets: SMA-0 = 1–30 days overdue; SMA-1 = 31–60 days overdue; SMA-2 = 61–90 days overdue; >90 days = NPA.",
	},
	{
		id: "iibf-ccp-104",
		courseId: "iibf-ccp",
		chapter: 3,
		chapterTitle: "Term Loan Appraisal & CMA Data",
		topic: "Drawing Power (DP) Calculation",
		question:
			"A borrower holds paid stock of ₹80 lakh (margin 25%) and eligible receivables ≤90 days of ₹40 lakh (margin 40%). If the sanctioned Cash Credit limit is ₹100 lakh, what is the Drawing Power (DP)?",
		options: ["₹100 lakh", "₹84 lakh", "₹90 lakh", "₹72 lakh"],
		correctIndex: 1,
		explanation:
			"DP on Stock = 75% × ₹80L = ₹60L. DP on Receivables = 60% × ₹40L = ₹24L. Total DP = ₹60L + ₹24L = ₹84 lakh (capped at sanctioned limit ₹100L).",
	},
	{
		id: "iibf-ccp-105",
		courseId: "iibf-ccp",
		chapter: 4,
		chapterTitle: "Non-Fund Based Credit (LC & BG)",
		topic: "UCP 600 Letter of Credit",
		question:
			"Under ICC UCP 600 governing Documentary Letters of Credit, banks deal strictly with:",
		options: [
			"Physical inspection of the underlying goods at the port",
			"Documents only, examining compliance on their face without verifying the underlying commercial contract",
			"Verbal assurances from the buyer",
			"Insurance surveyors' oral reports",
		],
		correctIndex: 1,
		explanation:
			"Article 5 of UCP 600 establishes the doctrine of independence: banks deal with documents and not with goods, services, or performance to which the documents may relate.",
	},
	{
		id: "iibf-ccp-106",
		courseId: "iibf-ccp",
		chapter: 5,
		chapterTitle: "Security Creation & Documentation",
		topic: "Pledge vs Hypothecation vs Mortgage",
		question:
			"Which charge is created over movable assets (such as inventory and receivables) where possession REMAINS with the borrower?",
		options: ["Pledge", "Hypothecation", "Equitable Mortgage", "Lien"],
		correctIndex: 1,
		explanation:
			"Hypothecation (defined under SARFAESI §2(1)(n)) creates a charge over movable property without transfer of possession to the lender, unlike Pledge where possession is delivered to the lender.",
	},

	// =========================================================================
	// IIBF CERTIFIED TREASURY PROFESSIONAL (iibf-ctp)
	// =========================================================================
	{
		id: "iibf-ctp-101",
		courseId: "iibf-ctp",
		chapter: 1,
		chapterTitle: "Money Markets & RBI LAF",
		topic: "SDF vs Repo Rate Corridor",
		question:
			"Under RBI's Liquidity Adjustment Facility (LAF) corridor, what serves as the floor of the overnight policy rate corridor without requiring collateral from RBI?",
		options: [
			"Marginal Standing Facility (MSF)",
			"Standing Deposit Facility (SDF)",
			"Bank Rate",
			"Cash Reserve Ratio",
		],
		correctIndex: 1,
		explanation:
			"SDF (set 25 bps below Repo Rate) absorbs surplus liquidity without collateral and acts as the LAF corridor floor, while MSF (25 bps above Repo) acts as the ceiling.",
	},
	{
		id: "iibf-ctp-102",
		courseId: "iibf-ctp",
		chapter: 2,
		chapterTitle: "Fixed Income & G-Sec Markets",
		topic: "T-Bill Yield Calculation",
		question:
			"A 91-day Government of India Treasury Bill (Face Value ₹100) is auctioned at a cut-off price of ₹98.35. Using a 365-day convention, what is its annualized money market yield?",
		options: ["6.12%", "6.73%", "7.15%", "5.80%"],
		correctIndex: 1,
		explanation:
			"Yield = [(100 − 98.35) / 98.35] × (365 / 91) × 100 = (1.65 / 98.35) × 4.01099 × 100 ≈ 6.73%.",
	},
	{
		id: "iibf-ctp-103",
		courseId: "iibf-ctp",
		chapter: 3,
		chapterTitle: "RBI Investment Classification (2024 Master Direction)",
		topic: "HTM / AFS / FVTPL Categories",
		question:
			"Under RBI's Master Direction on Classification, Valuation and Operation of Investment Portfolio (effective April 1, 2024), how are unrealized MTM gains/losses on AFS (Available for Sale) securities routed?",
		options: [
			"Directly to Profit & Loss Account",
			"Directly to the AFS Reserve (part of Equity / CET1), with symmetric recognition of both gains and losses",
			"Ignored until maturity",
			"Deducted from CRR",
		],
		correctIndex: 1,
		explanation:
			"RBI's 2024 investment norms aligned Indian banks closer to IFRS 9: AFS MTM gains and losses flow symmetrically through the AFS Reserve, while HFT is a sub-category of FVTPL.",
	},
	{
		id: "iibf-ctp-104",
		courseId: "iibf-ctp",
		chapter: 4,
		chapterTitle: "Forex Treasury & Covered Interest Parity",
		topic: "Forward Premium / Discount",
		question:
			"If 1-year INR interest rates are 7.0% and 1-year USD interest rates are 4.5%, according to Covered Interest Rate Parity (CIRP), USD/INR forward contracts will trade at:",
		options: [
			"A forward discount on USD (INR appreciates forward)",
			"A forward premium on USD of approximately 2.39% (USD stronger forward)",
			"Exact parity with spot",
			"Zero swap points",
		],
		correctIndex: 1,
		explanation:
			"F/S = (1 + r_INR)/(1 + r_USD) = 1.07 / 1.045 ≈ 1.0239 → USD trades at a ~2.39% forward premium against the higher-yielding INR.",
	},
	{
		id: "iibf-ctp-105",
		courseId: "iibf-ctp",
		chapter: 5,
		chapterTitle: "Interest Rate Swaps & OIS",
		topic: "MIBOR / SORR Overnight Index Swap",
		question:
			"A bank treasury expecting RBI to cut interest rates aggressively over the next 12 months should position itself in a 1-year Overnight Index Swap (OIS) by:",
		options: [
			"Paying fixed and receiving floating",
			"Receiving fixed and paying floating",
			"Shorting 10-year G-Sec futures",
			"Buying out-of-the-money interest rate caps",
		],
		correctIndex: 1,
		explanation:
			"Receiving fixed and paying floating benefits when overnight floating rates (MIBOR/SORR) fall below the locked-in fixed OIS rate.",
	},
	{
		id: "iibf-ctp-106",
		courseId: "iibf-ctp",
		chapter: 6,
		chapterTitle: "Treasury Risk & PV01",
		topic: "PV01 / DV01 Hedging",
		question:
			"A treasury desk holds ₹100 Cr of 10-year G-Sec with a Modified Duration of 6.8 years. What is the approximate PV01 (price change for a 1 bp = 0.01% parallel shift in yield)?",
		options: ["₹6,800", "₹68,000", "₹6,80,000", "₹68,00,000"],
		correctIndex: 2,
		explanation:
			"PV01 = Portfolio Value × ModDur × 0.0001 = ₹100,00,00,000 × 6.8 × 0.0001 = ₹6,80,000.",
	},

	// =========================================================================
	// IIBF DEBT RECOVERY AGENT (iibf-dra)
	// =========================================================================
	{
		id: "iibf-dra-101",
		courseId: "iibf-dra",
		chapter: 1,
		chapterTitle: "RBI Fair Practices & Calling Hours",
		topic: "Permitted Contact Hours",
		question:
			"Under RBI's Master Circular on Outsourcing & Recovery Agents (as updated), during which hours are Debt Recovery Agents permitted to call or visit defaulting borrowers?",
		options: [
			"24×7 including Sundays",
			"Between 8:00 AM and 7:00 PM only",
			"Between 6:00 AM and 10:00 PM",
			"Between 9:00 AM and 9:00 PM",
		],
		correctIndex: 1,
		explanation:
			"RBI strictly restricts recovery agent calls and visits to between 8:00 AM and 7:00 PM, prohibiting harassment, abusive language, or contacting borrowers at odd hours.",
	},
	{
		id: "iibf-dra-102",
		courseId: "iibf-dra",
		chapter: 2,
		chapterTitle: "DRA Training & Certification",
		topic: "Mandatory IIBF Training",
		question:
			"What is the mandatory training duration required for a non-graduate candidate (10+2 pass) before appearing for the IIBF Debt Recovery Agent (DRA) examination?",
		options: ["15 hours", "50 hours", "100 hours", "200 hours"],
		correctIndex: 2,
		explanation:
			"IIBF mandates 100 hours of training for non-graduates (10+2) and 50 hours for graduates before appearing for the DRA certification exam.",
	},
	{
		id: "iibf-dra-103",
		courseId: "iibf-dra",
		chapter: 3,
		chapterTitle: "Customer Privacy & Anti-Harassment",
		topic: "Third-Party Disclosure Prohibition",
		question:
			"If a borrower does not answer phone calls, is a Debt Recovery Agent allowed to call the borrower's neighbors, employer, or social media contacts to publicly disclose the loan default?",
		options: [
			"Yes, if the loan is overdue >60 days",
			"No — RBI strictly prohibits intruding upon the privacy of family, friends, or employers and bans public shaming",
			"Yes, for unsecured personal loans only",
			"Only via WhatsApp group messages",
		],
		correctIndex: 1,
		explanation:
			"RBI Fair Practices Code strictly forbids contacting unrelated third parties, relatives, or colleagues to humiliate or coerce a borrower.",
	},
	{
		id: "iibf-dra-104",
		courseId: "iibf-dra",
		chapter: 4,
		chapterTitle: "Documentation & Receipts",
		topic: "Authority Letter & ID Card",
		question:
			"When visiting a borrower's residence for loan recovery, which documents must a DRA carry and present upon request?",
		options: [
			"Only their personal Aadhaar card",
			"Bank's authorization letter, DRA identity card issued by the agency, and copy of the bank's recovery notice",
			"Only a visiting card",
			"No identification is needed for field visits",
		],
		correctIndex: 1,
		explanation:
			"RBI guidelines require recovery agents to carry proper identification, the bank's authorization letter, and issue official numbered receipts for any cash/cheque collected.",
	},
	{
		id: "iibf-dra-105",
		courseId: "iibf-dra",
		chapter: 5,
		chapterTitle: "Legal Recovery Channels",
		topic: "Lok Adalat Limit",
		question:
			"Up to what monetary claim limit can banks refer non-performing loan disputes to Lok Adalats for amicable, court-fee-free settlement?",
		options: ["₹5 lakh", "₹10 lakh", "₹20 lakh", "₹1 crore"],
		correctIndex: 2,
		explanation:
			"Lok Adalats handle bank recovery disputes up to ₹20 lakh (complementing DRTs which handle claims of ₹20 lakh and above).",
	},
	{
		id: "iibf-dra-106",
		courseId: "iibf-dra",
		chapter: 6,
		chapterTitle: "Repossession Protocol",
		topic: "Vehicle Repossession Rules",
		question:
			"Before repossessing a hypothecated vehicle from a defaulting borrower, the lender/agency must:",
		options: [
			"Seize the vehicle forcibly on the highway without prior notice",
			"Follow the contract's repossession clause, give due prior notice, prepare a signed inventory panchnama, and give the borrower a final chance to repay before auction",
			"Sell the vehicle immediately the same evening",
			"Disable the vehicle remotely without notifying the borrower",
		],
		correctIndex: 1,
		explanation:
			"RBI mandates a transparent, non-coercive repossession policy with prior written notice, inventory documentation, and fair valuation/auction opportunity.",
	},

	// =========================================================================
	// IBBI REGISTERED VALUER — SECURITIES OR FINANCIAL ASSETS (ibbi-rv-sfa)
	// =========================================================================
	{
		id: "ibbi-rv-101",
		courseId: "ibbi-rv-sfa",
		chapter: 1,
		chapterTitle: "Valuation Approaches & Standards (IVS)",
		topic: "FCFF vs FCFE Discount Rate",
		question:
			"In a Discounted Cash Flow (DCF) valuation under International Valuation Standards (IVS), Free Cash Flow to the Firm (FCFF) MUST be discounted at:",
		options: [
			"Cost of Equity (Ke)",
			"Weighted Average Cost of Capital (WACC)",
			"Pre-tax Cost of Debt (Kd)",
			"Risk-Free Rate (Rf)",
		],
		correctIndex: 1,
		explanation:
			"FCFF belongs to all capital providers (debt + equity) and must be discounted at WACC to yield Enterprise Value; FCFE is discounted at Cost of Equity (Ke) to yield Equity Value.",
	},
	{
		id: "ibbi-rv-102",
		courseId: "ibbi-rv-sfa",
		chapter: 2,
		chapterTitle: "Cost of Capital & Beta",
		topic: "Hamada Equation (Unlevering Beta)",
		question:
			"A comparable listed peer has a levered equity beta of 1.30, Debt-to-Equity ratio of 0.50, and corporate tax rate of 25%. Using the Hamada equation, what is its unlevered (asset) beta?",
		options: ["0.9455", "1.0000", "1.1250", "0.8667"],
		correctIndex: 0,
		explanation:
			"β_U = β_L / [1 + (1 − T)(D/E)] = 1.30 / [1 + 0.75 × 0.50] = 1.30 / 1.375 = 0.9455.",
	},
	{
		id: "ibbi-rv-103",
		courseId: "ibbi-rv-sfa",
		chapter: 3,
		chapterTitle: "Companies Act 2013 & Valuation Rules",
		topic: "Section 247 Mandatory Valuation",
		question:
			"Under Section 247 of the Companies Act, 2013 and Companies (Registered Valuers and Valuation) Rules, 2017, who appoints the Registered Valuer for a company's preferential allotment or merger valuation?",
		options: [
			"The Statutory Auditor unilaterally",
			"The Audit Committee or, in its absence, the Board of Directors of the company",
			"SEBI directly",
			"Any minority shareholder",
		],
		correctIndex: 1,
		explanation:
			"Section 247(1) stipulates that a Registered Valuer shall be appointed by the Audit Committee, or in its absence, by the Board of Directors.",
	},
	{
		id: "ibbi-rv-104",
		courseId: "ibbi-rv-sfa",
		chapter: 4,
		chapterTitle: "Discounts & Premiums (DLOM / DLOC)",
		topic: "Control Premium vs DLOC",
		question:
			"If comparable control transactions indicate a Control Premium of 25%, what is the mathematically implied Discount for Lack of Control (DLOC) for valuing a minority stake?",
		options: ["25.0%", "20.0%", "16.7%", "33.3%"],
		correctIndex: 1,
		explanation:
			"DLOC = 1 − [1 / (1 + Control Premium)] = 1 − (1 / 1.25) = 1 − 0.80 = 20.0%.",
	},
	{
		id: "ibbi-rv-105",
		courseId: "ibbi-rv-sfa",
		chapter: 5,
		chapterTitle: "IBC 2016 Valuation (Fair Value vs Liquidation Value)",
		topic: "CIRP Two-Valuer Rule",
		question:
			"Under IBBI (CIRP) Regulations, if the two Registered Valuers appointed by the Resolution Professional submit Fair Value or Liquidation Value estimates that differ significantly, the RP must appoint a third Registered Valuer. What is the final value taken?",
		options: [
			"The highest of all three estimates",
			"The average of the two CLOSEST estimates of value",
			"The median of all three estimates",
			"The lowest estimate only",
		],
		correctIndex: 1,
		explanation:
			"Under CIRP Regulation 35(1)(b), when a third valuer is appointed due to significant difference, the average of the two closest estimates is adopted as the Fair Value / Liquidation Value.",
	},
	{
		id: "ibbi-rv-106",
		courseId: "ibbi-rv-sfa",
		chapter: 6,
		chapterTitle: "Intangibles & Startup Valuation",
		topic: "Relief from Royalty Method",
		question:
			"Which valuation methodology is most widely used under the Income Approach to value a company's trademark or brand name?",
		options: [
			"Net Asset Value (Book Value) Method",
			"Relief-from-Royalty Method (present value of hypothetical after-tax royalty savings)",
			"Liquidation Scrap Method",
			"Dividend Discount Model",
		],
		correctIndex: 1,
		explanation:
			"The Relief-from-Royalty method values a brand/trademark as the PV of after-tax royalty payments the owner avoids by owning rather than licensing the intangible asset.",
	},
	{
		id: "ibbi-rv-107",
		courseId: "ibbi-rv-sfa",
		chapter: 7,
		chapterTitle: "Relative Valuation & Multiples",
		topic: "EV/EBITDA Consistency",
		question:
			"Why is EV/EBITDA generally preferred over P/E when comparing two companies in the same capital-intensive industry with vastly different debt-to-equity ratios?",
		options: [
			"EV/EBITDA is capital-structure neutral (numerator and denominator are both pre-debt/pre-interest)",
			"P/E cannot be computed for profitable companies",
			"EBITDA includes capital expenditure",
			"EV ignores cash balances",
		],
		correctIndex: 0,
		explanation:
			"Enterprise Value (EV) reflects total firm value (debt + equity − cash) and EBITDA is pre-interest, pre-tax, pre-D&A, making EV/EBITDA unaffected by leverage or depreciation policy differences.",
	},
	{
		id: "ibbi-rv-108",
		courseId: "ibbi-rv-sfa",
		chapter: 8,
		chapterTitle: "Option Valuation & ESOPs",
		topic: "Ind AS 102 ESOP Valuation",
		question:
			"Under Ind AS 102 (Share-based Payment), when valuing employee stock options (ESOPs) with early exercise features or market vesting conditions, which models are preferred?",
		options: [
			"Intrinsic Value method only",
			"Binomial Lattice / Monte Carlo Simulation alongside Black-Scholes-Merton",
			"Simple Book Value per share",
			"Payback Period",
		],
		correctIndex: 1,
		explanation:
			"Ind AS 102 mandates fair value accounting; Binomial Lattice handles early exercise and changing volatility, while Monte Carlo handles path-dependent market conditions.",
	},

	// =========================================================================
	// IBBI LIMITED INSOLVENCY EXAMINATION (ibbi-lie)
	// =========================================================================
	{
		id: "ibbi-lie-101",
		courseId: "ibbi-lie",
		chapter: 1,
		chapterTitle: "IBC 2016 Core Framework & Thresholds",
		topic: "Minimum Default Threshold (§4)",
		question:
			"Under Section 4 of the Insolvency and Bankruptcy Code (IBC), 2016 (as amended), what is the minimum default amount required to initiate Corporate Insolvency Resolution Process (CIRP) against a corporate debtor?",
		options: ["₹1 lakh", "₹10 lakh", "₹1 crore", "₹10 crore"],
		correctIndex: 2,
		explanation:
			"The Central Government raised the §4 minimum default threshold for initiating CIRP from ₹1 lakh to ₹1 crore.",
	},
	{
		id: "ibbi-lie-102",
		courseId: "ibbi-lie",
		chapter: 2,
		chapterTitle: "CIRP Timelines & Moratorium (§12 & §14)",
		topic: "Maximum CIRP Completion Timeline",
		question:
			"Under Section 12 of IBC 2016, what is the mandatory outer time limit for completing CIRP including extensions and time taken in legal proceedings?",
		options: ["180 days strictly", "270 days strictly", "330 days from insolvency commencement date", "540 days"],
		correctIndex: 2,
		explanation:
			"CIRP must complete in 180 days (extendable once by 90 days to 270 days), and mandatorily within 330 days including legal proceedings (held directory in exceptional cases by SC in Essar Steel).",
	},
	{
		id: "ibbi-lie-103",
		courseId: "ibbi-lie",
		chapter: 3,
		chapterTitle: "Committee of Creditors (CoC) & Voting",
		topic: "Resolution Plan Approval Threshold (§30)",
		question:
			"What minimum voting share of the Committee of Creditors (CoC) is required under Section 30(4) of IBC 2016 to approve a Resolution Plan?",
		options: ["51% of financial creditors present", "66% of the voting share of financial creditors", "75% of all creditors", "90% of voting share"],
		correctIndex: 1,
		explanation:
			"Approval of a Resolution Plan, replacement of RP, and major §28 actions require 66% CoC voting share; withdrawal under §12A requires 90%; routine decisions require 51%.",
	},
	{
		id: "ibbi-lie-104",
		courseId: "ibbi-lie",
		chapter: 4,
		chapterTitle: "Liquidation Waterfall (§53)",
		topic: "Priority of Distribution",
		question:
			"Under Section 53 of IBC 2016 (Liquidation Waterfall), which claims rank pari passu (equally) immediately AFTER Insolvency Resolution Process costs and liquidation costs?",
		options: [
			"Government statutory dues and equity shareholders",
			"Workmen's dues for the preceding 24 months AND debts owed to a secured creditor who has relinquished security",
			"Unsecured financial creditors and operational creditors",
			"Preference shareholders",
		],
		correctIndex: 1,
		explanation:
			"Section 53(1)(b) ranks (i) workmen's dues for 24 months preceding liquidation commencement and (ii) debts of secured creditors relinquishing security pari passu right after CIRP/liquidation costs.",
	},
	{
		id: "ibbi-lie-105",
		courseId: "ibbi-lie",
		chapter: 5,
		chapterTitle: "Ineligibility of Resolution Applicants (§29A)",
		topic: "Wilful Defaulter & NPA Bar",
		question:
			"Under Section 29A of IBC 2016, a promoter whose account has been classified as an NPA for at least 1 year before CIRP commencement is ineligible to submit a resolution plan UNLESS:",
		options: [
			"They pay all overdue amounts with interest and charges relating to the NPA account before submitting the resolution plan",
			"They offer a 10% haircut to banks",
			"They resign as director one day before filing",
			"The NCLT waives §29A for large companies",
		],
		correctIndex: 0,
		explanation:
			"Under §29A(c) proviso, an NPA-barred promoter can cure ineligibility by clearing all overdue amounts + interest before plan submission (MSMEs have specific relaxations under §240A).",
	},
	{
		id: "ibbi-lie-106",
		courseId: "ibbi-lie",
		chapter: 6,
		chapterTitle: "Avoidance Transactions (PUFE)",
		topic: "Preferential Transaction Look-Back Period (§43)",
		question:
			"What is the look-back period under Section 43 of IBC 2016 for identifying Preferential Transactions made to a RELATED PARTY vs an unrelated party?",
		options: [
			"1 year for related party; 6 months for unrelated party",
			"2 years for related party; 1 year for unrelated party (preceding insolvency commencement date)",
			"3 years uniformly",
			"5 years for related party; 2 years for unrelated party",
		],
		correctIndex: 1,
		explanation:
			"Sections 43 (Preferential) and 45 (Undervalued) prescribe a 2-year look-back period for related parties and 1-year look-back for unrelated parties.",
	},
	{
		id: "ibbi-lie-107",
		courseId: "ibbi-lie",
		chapter: 7,
		chapterTitle: "Pre-Packaged Insolvency (PPIRP)",
		topic: "PPIRP Eligibility & Control",
		question:
			"Pre-Packaged Insolvency Resolution Process (PPIRP) under Chapter III-A of IBC 2016 is exclusively available to MSMEs with minimum default of ₹10 lakh and operates under which management model?",
		options: [
			"Creditor-in-possession only",
			"Debtor-in-possession with Creditor-in-control (existing management runs the company under RP oversight)",
			"NCLT-appointed receiver",
			"Liquidator-led auction",
		],
		correctIndex: 1,
		explanation:
			"PPIRP for MSMEs (default ≥ ₹10 lakh) follows a Debtor-in-Possession model with 120-day completion timeline and Swiss Challenge bidding if base plan impairs operational creditors.",
	},
	{
		id: "ibbi-lie-108",
		courseId: "ibbi-lie",
		chapter: 8,
		chapterTitle: "Adjudicating Authority & Appeals",
		topic: "NCLT → NCLAT Appeal Timeline",
		question:
			"Within how many days must an aggrieved party file an appeal before NCLAT against an order of the NCLT under Section 61 of IBC 2016?",
		options: [
			"30 days (extendable by maximum 15 days on sufficient cause)",
			"60 days (extendable by 30 days)",
			"90 days",
			"15 days non-extendable",
		],
		correctIndex: 0,
		explanation:
			"Section 61(2) prescribes a strict 30-day window to appeal to NCLAT, extendable by at most 15 additional days (45 days total). Appeal to Supreme Court under §62 is 45 days (+15 days).",
	},

	// =========================================================================
	// PFRDA / NPS POINT OF PRESENCE (pfrda-pop-sp)
	// =========================================================================
	{
		id: "pfrda-pop-101",
		courseId: "pfrda-pop-sp",
		chapter: 1,
		chapterTitle: "NPS Architecture & PFRDA Governance",
		topic: "NPS Tax Benefits (New vs Old Regime)",
		question:
			"Under the New Tax Regime (§115BAC) post-Budget 2024–2026, what is the maximum employer contribution to NPS deductible under Section 80CCD(2) for private sector employees?",
		options: [
			"10% of Basic + DA",
			"14% of Basic + DA (raised from 10% for New Tax Regime)",
			"₹50,000 flat cap",
			"Zero deduction in New Tax Regime",
		],
		correctIndex: 1,
		explanation:
			"Employer NPS contribution deduction under §80CCD(2) was raised from 10% to 14% of salary (Basic + DA) for private-sector employees opting for the New Tax Regime (remains 10% under Old Regime).",
	},
	{
		id: "pfrda-pop-102",
		courseId: "pfrda-pop-sp",
		chapter: 2,
		chapterTitle: "NPS Exit, Annuity & Lump-Sum Rules",
		topic: "Normal Exit at Age 60",
		question:
			"At normal superannuation (age 60), what percentage of the accumulated NPS Tier-I corpus can a subscriber withdraw as a tax-free lump sum (or via Systematic Lump Sum Withdrawal — SLW)?",
		options: ["40% tax-free, 60% annuity", "60% tax-free, minimum 40% annuity purchase", "100% tax-free regardless of corpus size", "50% tax-free, 50% taxable"],
		correctIndex: 1,
		explanation:
			"At age 60, up to 60% of the NPS Tier-I corpus is tax-free under §10(12A) (lump sum or SLW up to age 75), while at least 40% must purchase an annuity (if total corpus ≤ ₹5 lakh, 100% lump sum is permitted).",
	},
	{
		id: "pfrda-pop-103",
		courseId: "pfrda-pop-sp",
		chapter: 3,
		chapterTitle: "Asset Classes & Auto vs Active Choice",
		topic: "Maximum Equity Cap (Asset Class E)",
		question:
			"Under NPS Active Choice for private-sector (All Citizen / Corporate) subscribers up to age 50, what is the maximum permissible allocation to Asset Class E (Equities)?",
		options: ["50%", "75%", "85%", "100%"],
		correctIndex: 1,
		explanation:
			"Under Active Choice, subscribers can allocate up to 75% in Asset Class E (Equities), up to 100% in C (Corporate Debt) or G (G-Secs), and up to 5% in A (Alternative Investment Funds).",
	},
	{
		id: "pfrda-pop-104",
		courseId: "pfrda-pop-sp",
		chapter: 4,
		chapterTitle: "NPS Vatsalya & Minors",
		topic: "NPS Vatsalya Scheme",
		question:
			"Under the PFRDA-regulated 'NPS Vatsalya' scheme for minors, who operates the account until the child attains age 18?",
		options: [
			"The minor directly",
			"Parent or legal guardian, transitioning seamlessly into a regular NPS Tier-I account upon the child turning 18",
			"Only the Central Recordkeeping Agency (CRA)",
			"The child's school principal",
		],
		correctIndex: 1,
		explanation:
			"NPS Vatsalya allows parents/guardians to contribute on behalf of minors (minimum ₹1,000/year) and converts smoothly to a standard NPS Tier-I account at age 18.",
	},
	{
		id: "pfrda-pop-105",
		courseId: "pfrda-pop-sp",
		chapter: 5,
		chapterTitle: "Partial Withdrawals & Lock-In",
		topic: "Tier-I Partial Withdrawal Cap",
		question:
			"After completing 3 years in NPS Tier-I, what is the maximum percentage of a subscriber's OWN contributions permitted for specified partial withdrawals (e.g., higher education, marriage, home purchase, critical illness)?",
		options: ["10% up to 2 times", "25% of own contributions (excluding employer contribution & returns), max 3 times in entire tenure", "50% of total corpus", "Zero partial withdrawals allowed"],
		correctIndex: 1,
		explanation:
			"PFRDA allows up to 3 partial withdrawals during the subscription tenure, each capped at 25% of the subscriber's own contributions (tax-exempt under §10(12B)).",
	},
	{
		id: "pfrda-pop-106",
		courseId: "pfrda-pop-sp",
		chapter: 6,
		chapterTitle: "PoP-SP Responsibilities & Fees",
		topic: "Role of Central Recordkeeping Agency (CRA)",
		question:
			"In the NPS unbundled architecture, which intermediary issues the Permanent Retirement Account Number (PRAN) and maintains subscriber unit records?",
		options: [
			"Pension Fund Manager (PFM)",
			"Central Recordkeeping Agency (CRA — Protean, KFintech, or CAMS)",
			"Trustee Bank (Axis Bank)",
			"Annuity Service Provider (ASP)",
		],
		correctIndex: 1,
		explanation:
			"CRAs (Protean eGov, KFintech, CAMS) issue PRANs, maintain subscriber accounts, and process switching/exit requests, while PFMs manage investments and PoPs handle onboarding/servicing.",
	},
];
