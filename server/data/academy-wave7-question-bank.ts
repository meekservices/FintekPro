/**
 * FintekPro Academy — Original MCQ Question Bank (Wave 7 Expansion)
 *
 * 100% original, FintekPro-authored exam-prep questions across 12 new courses:
 * - Internal Audit & Operational Resilience: CIA® (IIA), BFSI Ops Resilience & RBI IT Outsourcing
 * - UHNI Trust & Family Office: STEP® International Trusts, Indian Family Business / CSR / SSE
 * - Securitization & Credit Ratings: Indian Securitization (PTCs) & Co-Lending, Credit Rating Analysis
 * - Singapore / APAC Wealth: MAS CMFAS, VCCs & MAS 13O/13U Family Office Tax Schemes
 * - Commodities & Agri-Finance: Corporate Commodity Hedging (MCX/LME/IIBX), WDRA e-NWR Agri-Finance
 * - Digital Assets & RWA: India VDA Tax (§115BBH/§194S), FIU-IND Travel Rule & RWA Tokenization
 * - Advisor Growth & Behavior: Applied Behavioral Finance, Scaling a ₹100 Cr+ MFD/RIA Practice
 *
 * Trademark Compliance (BRAND-POLICY v1.0):
 * Original instructional items only; zero reproduction of official IIA, STEP, MAS, WDRA, or MCX exam items.
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const ACADEMY_WAVE7_QUESTION_BANK: NismPracticeQuestion[] = [
	// =========================================================================
	// INTERNAL AUDIT (CIA®) & BFSI OPERATIONAL RESILIENCE
	// =========================================================================
	{
		id: "cia-ia-101",
		courseId: "cia-internal-auditor",
		chapter: 1,
		chapterTitle: "IIA Global Internal Audit Standards & Independence",
		topic: "Dual Reporting Line of the CAE",
		question:
			"Under the IIA Global Internal Audit Standards (formerly IPPF), to preserve organizational independence, the Chief Audit Executive (CAE) MUST report functionally to the ______ and administratively to the ______:",
		options: [
			"CFO functionally; Marketing Head administratively",
			"Board / Audit Committee functionally; CEO administratively",
			"CEO functionally; External Auditor administratively",
			"Head of Operations for both",
		],
		correctIndex: 1,
		explanation:
			"Functional reporting to the Board/Audit Committee (approving audit charter, budget, CAE appointment/removal) guarantees independence from executive management.",
	},
	{
		id: "cia-ia-102",
		courseId: "cia-internal-auditor",
		chapter: 2,
		chapterTitle: "The IIA Three Lines Model",
		topic: "First, Second & Third Lines of Defense",
		question:
			"In the IIA Three Lines Model of corporate governance, which function represents the THIRD Line providing independent, objective assurance to the Board?",
		options: [
			"Front-office business operations (1st Line)",
			"Risk Management and Compliance functions (2nd Line)",
			"Internal Audit (3rd Line — no management/operational responsibility)",
			"External marketing consultants",
		],
		correctIndex: 2,
		explanation:
			"1st Line owns operational risk; 2nd Line (Risk/Compliance) monitors and advises; 3rd Line (Internal Audit) provides independent assurance to the Board.",
	},
	{
		id: "cia-ia-103",
		courseId: "cia-internal-auditor",
		chapter: 3,
		chapterTitle: "Objectivity & Impairment Safeguards",
		topic: "1-Year Cooling-Off Rule",
		question:
			"A former Accounts Payable Manager transfers into the Internal Audit department on January 1. How long must the CAE wait before assigning this auditor to provide assurance over Accounts Payable?",
		options: [
			"Zero days",
			"At least 1 year (12 months) to avoid objectivity impairment",
			"30 days",
			"5 years strictly",
		],
		correctIndex: 1,
		explanation:
			"IIA Standards presume objectivity is impaired if an internal auditor provides assurance over an activity for which they had operational responsibility within the previous year.",
	},
	{
		id: "cia-ia-104",
		courseId: "cia-internal-auditor",
		chapter: 4,
		chapterTitle: "Risk-Based Audit Planning & Sampling",
		topic: "Residual Risk vs Inherent Risk",
		question:
			"In risk-based internal auditing, Residual Risk is defined as:",
		options: [
			"Risk before any internal controls exist",
			"The level of risk that remains AFTER management's internal controls and risk responses have been applied to Inherent Risk",
			"Zero risk once a policy is written",
			"Risk transferred entirely to shareholders",
		],
		correctIndex: 1,
		explanation:
			"Internal audit prioritizes engagements where Residual Risk exceeds the Board's Risk Appetite, or where high Inherent Risk depends heavily on key controls.",
	},
	{
		id: "cia-ia-105",
		courseId: "cia-internal-auditor",
		chapter: 5,
		chapterTitle: "Quality Assurance & Improvement Program (QAIP)",
		topic: "External Assessment Frequency",
		question:
			"Under IIA Standards, how frequently must an Internal Audit function undergo an independent External Quality Assessment (EQA) to claim conformance with IIA Standards?",
		options: ["Every month", "At least once every 5 years", "Every 15 years", "Never required"],
		correctIndex: 1,
		explanation:
			"A QAIP requires ongoing internal monitoring plus an independent External Quality Assessment (or self-assessment with independent external validation) at least once every 5 years.",
	},
	{
		id: "cia-ia-106",
		courseId: "cia-internal-auditor",
		chapter: 6,
		chapterTitle: "Audit Evidence & Engagement Communication",
		topic: "Five Attributes of an Audit Finding (5 Cs)",
		question:
			"A complete, actionable internal audit observation ('5 Cs') must clearly document Condition, Criteria, Cause, Effect (Consequence), and:",
		options: ["Corrective Action Plan / Recommendation", "Competitor pricing", "CEO signature only", "Share price impact"],
		correctIndex: 0,
		explanation:
			"Criteria (what should be), Condition (what is), Cause (root reason), Effect (risk/impact), and Corrective Action/Recommendation form the gold standard of audit reporting.",
	},

	{
		id: "ops-res-101",
		courseId: "bfsi-ops-resilience",
		chapter: 1,
		chapterTitle: "RBI Master Direction on Outsourcing of IT Services (2023)",
		topic: "Core Management Functions Non-Outsourcing",
		question:
			"Under RBI's Master Direction on Outsourcing of Information Technology Services (effective Oct 2023), when a bank or NBFC outsources cloud hosting or payment switching to a third-party vendor, who retains ultimate regulatory accountability?",
		options: [
			"The third-party cloud vendor solely",
			"The Regulated Entity (Bank/NBFC) and its Board retain 100% ultimate accountability — outsourcing transfers execution, NEVER regulatory responsibility",
			"RBI takes over vendor liability",
			"No one is accountable if an SLA exists",
		],
		correctIndex: 1,
		explanation:
			"RBI explicitly mandates that Regulated Entities cannot outsource core management/decision-making functions and retain full accountability for vendor breaches and customer impact.",
	},
	{
		id: "ops-res-102",
		courseId: "bfsi-ops-resilience",
		chapter: 2,
		chapterTitle: "Right to Audit & Exit Strategy",
		topic: "Mandatory RBI/RE Right-to-Audit Clause",
		question:
			"Every Material IT Outsourcing contract signed by an Indian bank or NBFC MUST include a legally enforceable clause granting:",
		options: [
			"Automatic 20-year vendor lock-in",
			"Unrestricted Right to Audit and Inspection by BOTH the Regulated Entity (its internal/external auditors) AND the Reserve Bank of India (RBI), plus a tested Exit/Transition Plan",
			"Exclusive foreign court jurisdiction only",
			"Waiver of data localization",
		],
		correctIndex: 1,
		explanation:
			"RBI mandates Right-to-Audit clauses for both the RE and RBI, sub-contractor oversight, concentration risk monitoring, and a documented exit strategy.",
	},
	{
		id: "ops-res-103",
		courseId: "bfsi-ops-resilience",
		chapter: 3,
		chapterTitle: "ISO 22301 Business Continuity Management (BCMS)",
		topic: "Business Impact Analysis (BIA) & MTPD",
		question:
			"In an ISO 22301 Business Impact Analysis (BIA) for a payment clearing bank, what does Maximum Tolerable Period of Disruption (MTPD) define?",
		options: [
			"The time beyond which an outage to a critical business service would cause irreversible financial, regulatory, or reputational damage (RTO MUST be strictly less than MTPD)",
			"The length of annual employee leave",
			"The server warranty period",
			"The backup retention window",
		],
		correctIndex: 0,
		explanation:
			"MTPD sets the absolute survival ceiling; Recovery Time Objective (RTO) must always be shorter than MTPD.",
	},
	{
		id: "ops-res-104",
		courseId: "bfsi-ops-resilience",
		chapter: 4,
		chapterTitle: "ISO 31000 Enterprise Risk Management (ERM)",
		topic: "Risk Appetite vs Risk Tolerance",
		question:
			"In ISO 31000 / COSO ERM governance, how does Risk Appetite differ from Risk Tolerance?",
		options: [
			"Risk Appetite is the broad strategic amount of risk the Board is willing to accept to achieve objectives; Risk Tolerance is the specific measurable operational boundary/variance around a target",
			"Risk Tolerance is always higher than Risk Capacity",
			"Both are identical financial ratios",
			"Risk Appetite applies only to credit risk",
		],
		correctIndex: 0,
		explanation:
			"Risk Capacity (max survivable) > Risk Appetite (strategic willingness) → operationalized via granular Risk Tolerances and Key Risk Indicators (KRIs).",
	},
	{
		id: "ops-res-105",
		courseId: "bfsi-ops-resilience",
		chapter: 5,
		chapterTitle: "Fourth-Party & Cloud Concentration Risk",
		topic: "Concentration Risk Mitigation",
		question:
			"If 80% of an NBFC's core lending microservices and third-party KYC vendors run in a single availability zone of one cloud provider, what systemic risk is created?",
		options: [
			"Credit default risk",
			"Single-point-of-failure Cloud & Fourth-Party Concentration Risk",
			"Currency translation risk",
			"Zero operational risk",
		],
		correctIndex: 1,
		explanation:
			"Operational resilience requires multi-region active-active/active-passive architecture, immutable off-site backups, and mapping critical 4th-party sub-processors.",
	},
	{
		id: "ops-res-106",
		courseId: "bfsi-ops-resilience",
		chapter: 6,
		chapterTitle: "Key Risk Indicators (KRIs) vs KPIs",
		topic: "Leading Risk Indicators",
		question:
			"Which metric serves as a LEADING Key Risk Indicator (KRI) for operational fraud/errors in a wealth operations desk rather than a lagging outcome?",
		options: [
			"Total monetary penalty already paid last year",
			"Spike in unpatched critical servers, rising backlog of unreconciled suspense entries >5 days, and high staff turnover in middle-office ops",
			"Annual net profit",
			"Number of clients onboarded",
		],
		correctIndex: 1,
		explanation:
			"Leading KRIs warn management of rising control breakdown BEFORE a financial loss or regulatory breach materializes.",
	},

	// =========================================================================
	// UHNI TRUST & ESTATE LAW (STEP®) & FAMILY BUSINESS GOVERNANCE
	// =========================================================================
	{
		id: "step-tr-101",
		courseId: "step-trust-estate",
		chapter: 1,
		chapterTitle: "Common Law Trust Architecture (Three Certainties)",
		topic: "Knight v Knight Three Certainties",
		question:
			"Under Anglo-Indian and Common Law trust jurisprudence (STEP® core), a valid express private trust MUST satisfy which 'Three Certainties'?",
		options: [
			"Certainty of Intention, Certainty of Subject Matter (trust property), and Certainty of Objects (beneficiaries)",
			"Certainty of Tax Exemption, Return, and Liquidity",
			"Certainty of Settlor Age, Residency, and Nationality",
			"Certainty of Bank Balance only",
		],
		correctIndex: 0,
		explanation:
			"Without clear Intention to create a trust, identifiable Subject Matter, and ascertainable Objects (beneficiaries), an express trust fails.",
	},
	{
		id: "step-tr-102",
		courseId: "step-trust-estate",
		chapter: 2,
		chapterTitle: "Role of Protector & Letter of Wishes",
		topic: "Non-Binding Letter of Wishes",
		question:
			"In an UHNI Discretionary Trust, why does the Settlor typically execute a separate 'Letter of Wishes' rather than writing rigid binding instructions into the Trust Deed?",
		options: [
			"To preserve flexibility for Trustees to exercise genuine independent discretion as family circumstances evolve, while avoiding 'Sham Trust' challenges",
			"Because Letters of Wishes are legally enforceable contracts that override the Trust Deed",
			"To avoid appointing a Trustee",
			"Because Trust Deeds cannot exceed 1 page",
		],
		correctIndex: 0,
		explanation:
			"A Letter of Wishes is legally non-binding guidance; if a settlor retains excessive binding control over trustees, courts/creditors may declare the structure a 'Sham Trust'.",
	},
	{
		id: "step-tr-103",
		courseId: "step-trust-estate",
		chapter: 3,
		chapterTitle: "DIFC / ADGM Foundations vs Trusts",
		topic: "Legal Personality of a Foundation",
		question:
			"Why do many Indian/GCC UHNI families choose a DIFC or ADGM Foundation over a traditional Common Law Trust for holding operating company shares and real estate?",
		options: [
			"A Foundation has its own separate Legal Personality (like a company, owning assets in its own name with no shareholders), combining corporate asset-holding simplicity with trust-like succession governance",
			"Foundations are exempt from AML/KYC",
			"Trusts cannot hold shares",
			"Foundations require 100 public shareholders",
		],
		correctIndex: 0,
		explanation:
			"Unlike a trust (a fiduciary relationship without separate legal personality), an orphan Foundation is a legal body corporate ideal for holding family business shares and civil-law assets.",
	},
	{
		id: "step-tr-104",
		courseId: "step-trust-estate",
		chapter: 4,
		chapterTitle: "Cross-Border Situs & Forced Heirship",
		topic: "Sharia / Civil Law Forced Heirship & DIFC Wills",
		question:
			"How can a non-Muslim Indian expatriate owning real estate or bank accounts in Dubai legally opt out of default UAE Sharia forced-heirship distribution upon death?",
		options: [
			"By writing an unregistered email to family",
			"By registering a non-Muslim Will with the DIFC Wills Service Centre or Abu Dhabi Judicial Department (ADJD)",
			"By keeping cash in a joint checking account only",
			"No opt-out mechanism exists",
		],
		correctIndex: 1,
		explanation:
			"DIFC Wills Service Centre (English Common Law) and ADJD allow non-Muslim expatriates to ensure testamentary freedom and swift probate for UAE assets.",
	},
	{
		id: "step-tr-105",
		courseId: "step-trust-estate",
		chapter: 5,
		chapterTitle: "Indian Trust Taxation (§161 & §164)",
		topic: "Determinate vs Discretionary Trust Tax",
		question:
			"Under Section 164 of India's Income-tax Act, how is income of an Indian Private Discretionary Trust (where beneficiary shares are indeterminate) generally taxed?",
		options: [
			"At 0% exempt rate",
			"At Maximum Marginal Rate (MMR) in the hands of the Trustee as representative assessee (unless covered by specific §164(1) exceptions like a sole testamentary trust for dependent relatives)",
			"At a flat 5% rate",
			"Taxed only when distributed 20 years later",
		],
		correctIndex: 1,
		explanation:
			"Specific/Determinate trusts (§161) are taxed at each beneficiary's applicable rate, whereas Discretionary trusts (§164) generally attract Maximum Marginal Rate (MMR).",
	},
	{
		id: "step-tr-106",
		courseId: "step-trust-estate",
		chapter: 6,
		chapterTitle: "Fiduciary Duties of Trustees",
		topic: "Duty of Impartiality & No-Conflict Rule",
		question:
			"A trustee of a family trust invests 100% of trust capital into high-dividend junk bonds solely to maximize current income for the life tenant while destroying long-term capital for remaindermen children. Which fiduciary duty is breached?",
		options: [
			"Duty of Impartiality (balancing interests of income beneficiaries and capital remaindermen) and Prudent Investor Rule",
			"Duty of Confidentiality",
			"Anti-money laundering duty",
			"No breach occurred",
		],
		correctIndex: 0,
		explanation:
			"Trustees must act impartially between successive classes of beneficiaries (life tenant vs remaindermen) and invest prudently for total return.",
	},

	{
		id: "fam-csr-101",
		courseId: "family-business-csr",
		chapter: 1,
		chapterTitle: "Indian CSR Mandate (§135 Companies Act)",
		topic: "CSR Applicability Thresholds & 2% Spend",
		question:
			"Under Section 135 of the Companies Act, 2013, a company must constitute a CSR Committee and spend at least 2% of average net profits of the preceding 3 FYs if it crosses ANY of which thresholds in the immediately preceding FY?",
		options: [
			"Net Worth ≥ ₹500 Cr OR Turnover ≥ ₹1,000 Cr OR Net Profit ≥ ₹5 Cr",
			"Turnover ≥ ₹10 Cr",
			"Net Profit ≥ ₹100 Cr strictly",
			"Listed companies only",
		],
		correctIndex: 0,
		explanation:
			"Any company meeting Net Worth ≥ ₹500 Cr, Turnover ≥ ₹1,000 Cr, or Net Profit ≥ ₹5 Cr triggers §135 mandatory 2% CSR spend (unspent non-ongoing CSR must transfer to Schedule VII fund within 6 months).",
	},
	{
		id: "fam-csr-102",
		courseId: "family-business-csr",
		chapter: 2,
		chapterTitle: "Social Stock Exchange (SSE) & ZCZP",
		topic: "Zero Coupon Zero Principal (ZCZP) Instruments",
		question:
			"On India's SEBI-regulated Social Stock Exchange (NSE/BSE SSE), how do registered Not-for-Profit Organizations (NPOs) raise philanthropic capital from institutional and retail donors?",
		options: [
			"By issuing high-yield junk bonds",
			"By issuing Zero Coupon Zero Principal (ZCZP) instruments (minimum ₹1,000 application size — no financial return or principal repayment, backed by mandatory Social Impact Audits)",
			"By selling equity dividends",
			"Through F&O contracts",
		],
		correctIndex: 1,
		explanation:
			"ZCZP instruments are listed philanthropic securities (min ₹1,000 ticket) offering transparent impact reporting audited by NISM-XXIII certified Social Impact Assessors.",
	},
	{
		id: "fam-csr-103",
		courseId: "family-business-csr",
		chapter: 3,
		chapterTitle: "Family Constitution & Three-Circle Model",
		topic: "Tagiuri & Davis Three-Circle Model",
		question:
			"In the classical Harvard Three-Circle Model of Family Business Governance, which three overlapping systems must be governed separately to prevent generational conflict?",
		options: [
			"Family, Ownership (Shareholders), and Business (Management)",
			"Sales, Production, and Finance",
			"Tax, Legal, and Audit",
			"Founders, Customers, and Banks",
		],
		correctIndex: 0,
		explanation:
			"Separating Family Council (values/harmony), Shareholder Assembly (dividends/exit liquidity), and Board/Management (meritocratic operations) prevents role confusion across generations.",
	},
	{
		id: "fam-csr-104",
		courseId: "family-business-csr",
		chapter: 4,
		chapterTitle: "Section 8 Company vs Public Charitable Trust",
		topic: "Section 12AB & 80G Registration",
		question:
			"For a family philanthropic foundation (Section 8 Company or Public Trust) in India, what are the distinct tax benefits of obtaining Section 12AB versus Section 80G registration?",
		options: [
			"§12AB exempts the foundation's own charitable income from tax (subject to 85% application), whereas §80G allows DONORS to claim a 50% income tax deduction on their donations (under Old Regime)",
			"Both are identical",
			"§80G exempts corporate CSR from audit",
			"§12AB allows distributing profits to family founders",
		],
		correctIndex: 0,
		explanation:
			"§12AB protects the NGO/foundation's tax-exempt status; §80G provides tax deduction incentive to external donors (and CSR-1 registration enables receiving corporate §135 CSR grants).",
	},
	{
		id: "fam-csr-105",
		courseId: "family-business-csr",
		chapter: 5,
		chapterTitle: "Single Family Office (SFO) vs Multi-Family Office (MFO)",
		topic: "SFO Minimum Scale Economics",
		question:
			"Why do Indian wealth advisors generally recommend a Multi-Family Office (MFO) rather than a dedicated Single Family Office (SFO) for families with investable financial assets below ₹250–₹500 Crore?",
		options: [
			"Because running an institutional SFO (CIO, tax/legal counsel, ops, compliance tech) costs ₹2–₹5 Cr+/year, which creates an unsustainable expense drag (>1%–2% of AUM) below ₹250–₹500 Cr",
			"Because SFOs are illegal in India",
			"Because MFOs charge zero fees",
			"Because SFOs cannot invest in mutual funds",
		],
		correctIndex: 0,
		explanation:
			"Below ₹250–₹500 Cr liquid AUM, MFOs deliver institutional CIO, tax, and trust governance at shared-cost economics.",
	},
	{
		id: "fam-csr-106",
		courseId: "family-business-csr",
		chapter: 6,
		chapterTitle: "Next-Gen Induction & Dividend Policy",
		topic: "Meritocratic Family Employment Policy",
		question:
			"What is a globally recognized best practice in a Family Constitution for inducting Next-Gen family members into executive roles in the family enterprise?",
		options: [
			"Automatic appointment as CEO immediately after college",
			"Requiring 2–5 years of external work experience outside the family business, clear educational qualifications, and performance appraisal by non-family independent executives",
			"Banning all family members from owning shares",
			"Paying equal executive salaries regardless of role",
		],
		correctIndex: 1,
		explanation:
			"External work experience builds credibility, prevents entitlement, and protects minority/non-active family shareholders.",
	},

	// =========================================================================
	// SECURITIZATION (PTCs), RBI CO-LENDING & CREDIT RATING ANALYSIS
	// =========================================================================
	{
		id: "sec-cl-101",
		courseId: "securitization-colending",
		chapter: 1,
		chapterTitle: "RBI Securitization of Standard Assets Directions (2021)",
		topic: "Minimum Retention Requirement (MRR)",
		question:
			"Under RBI's Master Direction on Securitisation of Standard Assets (2021), to ensure 'skin in the game', what is the Minimum Retention Requirement (MRR) for an originator securitizing loans with original maturity > 24 months (non-RMBS)?",
		options: ["1%", "5%", "10% of the book value of the loans being securitized (5% for ≤24 months and for RMBS)", "25%"],
		correctIndex: 2,
		explanation:
			"RBI prescribes MRR of 10% for loans with original maturity >24 months, and 5% for loans ≤24 months or Residential Mortgage-Backed Securities (RMBS).",
	},
	{
		id: "sec-cl-102",
		courseId: "securitization-colending",
		chapter: 2,
		chapterTitle: "PTC vs Direct Assignment (DA)",
		topic: "Credit Enhancement Distinction",
		question:
			"What is the key structural difference between a Pass-Through Certificate (PTC) securitization via an SPV Trust and a Direct Assignment (DA) bilateral pool sale in India?",
		options: [
			"PTCs allow Credit Enhancement (First-Loss Cash Collateral / Subordinated Tranches) and credit ratings (e.g., AAA(SO)), whereas RBI PROHIBITS any Credit Enhancement by the originator in a Direct Assignment (DA)",
			"Direct Assignment uses a listed SPV trust",
			"PTCs have zero Minimum Holding Period (MHP)",
			"Both allow 50% cash collateral",
		],
		correctIndex: 0,
		explanation:
			"In DA, loans transfer bilaterally without an SPV and ZERO credit enhancement is allowed (only MRR pari passu); PTCs use a bankruptcy-remote SPV trust with tranching and credit enhancement.",
	},
	{
		id: "sec-cl-103",
		courseId: "securitization-colending",
		chapter: 3,
		chapterTitle: "RBI Co-Lending Model (CLM 1 & CLM 2)",
		topic: "Minimum 20% NBFC Retention Rule",
		question:
			"Under RBI's Co-Lending Model (CLM) between Scheduled Commercial Banks and NBFCs for Priority Sector Lending (PSL), what minimum share of each individual co-originated loan MUST the NBFC retain on its own books?",
		options: ["5%", "10%", "At least 20% of the individual loan (Bank funds up to 80%)", "50%"],
		correctIndex: 2,
		explanation:
			"RBI's CLM mandates at least 20% NBFC risk/funding retention and up to 80% bank share, offering borrowers a single blended interest rate.",
	},
	{
		id: "sec-cl-104",
		courseId: "securitization-colending",
		chapter: 4,
		chapterTitle: "Minimum Holding Period (MHP)",
		topic: "Why RBI Mandates MHP Before Securitization",
		question:
			"Why does RBI require an originator to hold loans on its books for a Minimum Holding Period (MHP — e.g., 3 months for loans ≤2 yrs, 6 months for >2 yrs) before securitizing or assigning them?",
		options: [
			"To verify borrower repayment seasoning and prevent 'originate-to-distribute' reckless underwriting of subprime loans",
			"To delay bank liquidity unnecessarily",
			"To increase stamp duty",
			"To waive KYC checks",
		],
		correctIndex: 0,
		explanation:
			"MHP ensures loans have demonstrated actual repayment seasoning (3–6 monthly installments paid) before risk transfer to investors.",
	},
	{
		id: "sec-cl-105",
		courseId: "securitization-colending",
		chapter: 5,
		chapterTitle: "Credit Enhancement & Excess Interest Spread (EIS)",
		topic: "Internal vs External Credit Enhancement",
		question:
			"In a microfinance or vehicle-loan PTC transaction where pool yield is 18% and senior Series A1 PTC coupon is 9.5%, the residual ~8.5% spread available to absorb pool losses first is called:",
		options: [
			"Excess Interest Spread (EIS — first layer of internal credit enhancement)",
			"Bankruptcy remoteness",
			"Prepayment penalty",
			"Servicer fee",
		],
		correctIndex: 0,
		explanation:
			"PTC loss-absorption waterfall typically runs: Excess Interest Spread (EIS) → Over-Collateralization / Equity Tranche → External Cash Collateral (First-Loss Credit Facility).",
	},
	{
		id: "sec-cl-106",
		courseId: "securitization-colending",
		chapter: 6,
		chapterTitle: "True Sale & Bankruptcy Remoteness",
		topic: "Legal Effect of True Sale",
		question:
			"Why is a 'True Sale' legal opinion essential for assigning an AAA(SO) rating to a securitized PTC pool?",
		options: [
			"It ensures that even if the originating NBFC enters IBC insolvency/liquidation, the securitized loan receivables belong solely to the SPV Trust and CANNOT be clawed back by the originator's creditors",
			"It guarantees zero borrower defaults",
			"It waives GST on servicing fees",
			"It allows the NBFC to re-pledge the same loans",
		],
		correctIndex: 0,
		explanation:
			"Bankruptcy remoteness via True Sale decouples the PTC pool's credit rating from the originator's standalone corporate credit rating.",
	},

	{
		id: "cred-rat-101",
		courseId: "credit-rating-analysis",
		chapter: 1,
		chapterTitle: "Credit Rating Scales & Default Transition",
		topic: "Investment Grade Cut-Off (BBB−)",
		question:
			"Across CRISIL, ICRA, CARE, S&P, and Fitch long-term rating scales, which rating represents the LOWEST Investment Grade tier (below which debt becomes Sub-Investment Grade / High Yield)?",
		options: ["AA−", "A−", "BBB−", "BB+"],
		correctIndex: 2,
		explanation:
			"BBB− (Baa3 on Moody's) is the investment-grade floor; BB+ (Ba1) and below are speculative / high-yield ('Fallen Angels' when downgraded from BBB− to BB+).",
	},
	{
		id: "cred-rat-102",
		courseId: "credit-rating-analysis",
		chapter: 2,
		chapterTitle: "Key Leverage & Cash-Flow Ratios",
		topic: "FFO / Total Debt & Debt / EBITDA",
		question:
			"In corporate credit rating analysis, why do rating agencies emphasize Funds From Operations (FFO) / Total Debt alongside Total Debt / EBITDA?",
		options: [
			"Because FFO deducts actual cash interest and cash taxes paid (before working capital swings), measuring true recurring cash flow available for debt reduction better than pre-tax/pre-interest EBITDA",
			"Because FFO ignores taxes",
			"Because EBITDA includes equity issuance",
			"Because Debt/EBITDA cannot be computed for manufacturers",
		],
		correctIndex: 0,
		explanation:
			"FFO = Operating Cash Flow before Working Capital changes (≈ PAT + D&A + non-cash items); FFO/Debt captures cash-tax and interest drag missed by EBITDA.",
	},
	{
		id: "cred-rat-103",
		courseId: "credit-rating-analysis",
		chapter: 3,
		chapterTitle: "Parent Support & Sovereign Notching",
		topic: "Credit Enhancement '(CE)' Suffix (SEBI Mandate)",
		question:
			"Under SEBI Credit Rating Agency (CRA) guidelines, when a subsidiary's bond rating is elevated solely due to an unconditional, irrevocable corporate guarantee from a stronger parent, what suffix MUST appear on the rating?",
		options: ["(SO)", "(CE) — Credit Enhancement, with mandatory disclosure of the standalone unsupported rating", "(AAA+)", "No suffix is required"],
		correctIndex: 1,
		explanation:
			"SEBI strictly separated (CE) for explicit third-party guarantees/support from (SO) for bankruptcy-remote securitizations, mandating disclosure of the standalone unsupported rating.",
	},
	{
		id: "cred-rat-104",
		courseId: "credit-rating-analysis",
		chapter: 4,
		chapterTitle: "Liquidity & Refinancing Wall Analysis",
		topic: "Liquidity Coverage Ratio (Sources vs Uses)",
		question:
			"A BB+ corporate has ₹500 Cr of bullet NCDs maturing in 9 months, only ₹80 Cr of unencumbered cash + undrawn committed bank lines, and projected 12-month FFO of ₹120 Cr. What is the primary credit risk?",
		options: [
			"Acute Refinancing / Liquidity Cliff Risk (Sources ₹200 Cr < Uses ₹500 Cr → Liquidity ratio 0.40x, triggering downgrade watch)",
			"Excessive cash hoarding",
			"Interest rate cut risk",
			"Low equity beta",
		],
		correctIndex: 0,
		explanation:
			"Even solvent firms default when Liquidity Sources (Cash + Undrawn Committed Lines + FFO) fall short of next-12-month Debt Maturities + Maintenance CapEx.",
	},
	{
		id: "cred-rat-105",
		courseId: "credit-rating-analysis",
		chapter: 5,
		chapterTitle: "Structural Subordination & Recovery Notching",
		topic: "HoldCo vs OpCo Debt Notching",
		question:
			"Why is unsecured debt issued by a non-operating Holding Company (HoldCo) typically rated 1–2 notches LOWER than senior debt issued directly by its cash-generating Operating Subsidiary (OpCo)?",
		options: [
			"Structural Subordination — in bankruptcy, OpCo creditors have first claim on OpCo operating assets/cash flows, leaving HoldCo creditors reliant solely on residual equity dividends",
			"HoldCos pay higher dividends",
			"OpCos cannot issue bonds",
			"HoldCo debt is sovereign guaranteed",
		],
		correctIndex: 0,
		explanation:
			"HoldCo lenders sit structurally behind OpCo debt holders in the claim priority on underlying operating cash flows.",
	},
	{
		id: "cred-rat-106",
		courseId: "credit-rating-analysis",
		chapter: 6,
		chapterTitle: "Sovereign Credit Ratings",
		topic: "Key Sovereign Rating Pillars",
		question:
			"Which four institutional pillars drive sovereign credit ratings (such as India's sovereign rating by S&P, Moody's, and Fitch)?",
		options: [
			"Institutional/Governance Strength, Economic Growth/Per-Capita GDP, External Balance Sheet (FX Reserves/BoP), and Fiscal/Debt Profile (Fiscal Deficit, Debt/GDP, Interest/Revenue)",
			"Only stock market P/E ratio",
			"Only population size",
			"Only gold jewelry imports",
		],
		correctIndex: 0,
		explanation:
			"Sovereign agencies weigh institutional quality, growth durability, external buffers (FX reserves/current account), and fiscal/debt metrics (General Govt Debt/GDP & Interest/Revenue).",
	},

	// =========================================================================
	// SINGAPORE / APAC PRIVATE BANKING (MAS CMFAS & VCCs)
	// =========================================================================
	{
		id: "sg-mas-101",
		courseId: "sg-mas-cmfas",
		chapter: 1,
		chapterTitle: "Singapore Variable Capital Company (VCC)",
		topic: "Umbrella VCC Statutory Ring-Fencing",
		question:
			"Why has Singapore's Variable Capital Company (VCC) become a flagship fund structure for Indian/APAC fund managers and family offices?",
		options: [
			"An Umbrella VCC allows multiple sub-funds with STATUTORY ring-fencing of assets and liabilities between sub-funds, flexible capital redemptions out of capital, and privacy of the shareholder register",
			"VCCs require zero MAS regulation",
			"VCCs can only invest in Singapore real estate",
			"VCCs cannot be used for hedge funds",
		],
		correctIndex: 0,
		explanation:
			"VCCs solve corporate-law rigidity (allowing redemptions out of NAV without solvency tests/profits), enable umbrella economies of scale with statutory liability segregation, and qualify for 13O/13U tax exemptions.",
	},
	{
		id: "sg-mas-102",
		courseId: "sg-mas-cmfas",
		chapter: 2,
		chapterTitle: "MAS Section 13O & 13U Family Office Tax Schemes",
		topic: "13O vs 13U Minimum AUM & Local Spend",
		question:
			"Under Singapore's MAS Section 13O (Onshore) and Section 13U (Enhanced-Tier) Single Family Office tax incentive schemes, what are the key minimum AUM thresholds at application?",
		options: [
			"S$20 million minimum AUM for Section 13O; S$50 million minimum AUM for Section 13U (along with local investment professional hiring & tiered local business spend)",
			"S$100,000 for both",
			"S$1 billion minimum for 13O",
			"No AUM threshold applies",
		],
		correctIndex: 0,
		explanation:
			"MAS requires S$20M AUM for 13O and S$50M AUM for 13U, plus local investment professionals, tiered business spending, and 10% (or S$10M) local Singapore investment deployment.",
	},
	{
		id: "sg-mas-103",
		courseId: "sg-mas-cmfas",
		chapter: 3,
		chapterTitle: "MAS SFA Accredited Investor (AI) Criteria",
		topic: "Individual Accredited Investor Threshold (Singapore)",
		question:
			"Under Singapore's Securities and Futures Act (SFA), an individual qualifies to OPT IN as an Accredited Investor (AI) if they meet ANY of which thresholds?",
		options: [
			"Net Personal Assets > S$2M (primary residence capped at S$1M), OR Net Financial Assets > S$1M, OR Preceding 12-Month Income ≥ S$300,000",
			"Any retail bank account holder",
			"Net Worth > S$100,000",
			"Income > S$50,000",
		],
		correctIndex: 0,
		explanation:
			"Singapore's SFA requires explicit client OPT-IN (not automatic classification) once meeting S$2M net assets (S$1M residence cap), S$1M financial assets, or S$300k annual income.",
	},
	{
		id: "sg-mas-104",
		courseId: "sg-mas-cmfas",
		chapter: 4,
		chapterTitle: "CMFAS Modules & FAA Suitability",
		topic: "Balanced Scorecard (BSC) Framework for Representatives",
		question:
			"Under MAS's Balanced Scorecard (BSC) framework under the Financial Advisers Act (FAA), how does a financial adviser representative's non-sales compliance quality affect their variable commission?",
		options: [
			"It has zero impact on commission",
			"Failure on non-sales KPIs (unsuitable advice, improper documentation, undisclosed fees) directly reduces the representative's variable remuneration by graded percentage clawbacks",
			"Commission doubles automatically",
			"Applies only to institutional bond dealers",
		],
		correctIndex: 1,
		explanation:
			"MAS BSC aligns representative incentives with client outcomes by tying variable income directly to independent quality-assurance audit grades.",
	},
	{
		id: "sg-mas-105",
		courseId: "sg-mas-cmfas",
		chapter: 5,
		chapterTitle: "MAS Notice 626 / SFA04-N02 AML/CFT",
		topic: "Suspicious Transaction Reporting Office (STRO)",
		question:
			"In Singapore, to which financial intelligence authority must MAS-regulated private banks and fund managers file Suspicious Transaction Reports (STRs) under CDSA?",
		options: ["FIU-IND", "STRO (Suspicious Transaction Reporting Office — Singapore Police Force CAD)", "FinCEN", "ACRA"],
		correctIndex: 1,
		explanation:
			"STRO (under the Commercial Affairs Department of Singapore Police Force) receives all Singapore STRs via the SONAR portal.",
	},
	{
		id: "sg-mas-106",
		courseId: "sg-mas-cmfas",
		chapter: 6,
		chapterTitle: "Cross-Border India–Singapore Tax Treaty",
		topic: "DTAA Interest & Capital Gains",
		question:
			"Why must Singapore-based funds investing into Indian equities maintain real economic substance (MAS-licensed manager, local expenditure, non-shell status) under India's GAAR and India–Singapore DTAA?",
		options: [
			"To pass Principal Purpose Test (PPT) / Limitation of Benefits (LOB) scrutiny and avoid denial of treaty benefits (e.g., on debt/derivative/dividend WHT)",
			"To avoid filing Singapore tax returns",
			"Because India exempts all equity capital gains for Singapore funds",
			"Because MAS requires zero staff",
		],
		correctIndex: 0,
		explanation:
			"Post-2017 DTAA amendment + MLI PPT + Indian GAAR, commercial substance in Singapore is essential to sustain treaty benefits on dividends, interest, and derivatives.",
	},

	// =========================================================================
	// COMMODITY HEDGING (MCX/LME/IIBX) & AGRI-WAREHOUSE FINANCE (e-NWR)
	// =========================================================================
	{
		id: "comm-hdg-101",
		courseId: "commodity-hedging",
		chapter: 1,
		chapterTitle: "Basis Risk & Cross-Hedging",
		topic: "Definition of Commodity Basis",
		question:
			"In corporate commodity hedging (MCX / LME), 'Basis' is defined as Spot Price minus Futures Price. When a steel manufacturer hedges Indian iron-ore/coking-coal purchases using offshore futures, what residual risk remains?",
		options: [
			"Zero risk — futures always eliminate 100% of risk",
			"Basis Risk (grade, location, currency USD/INR, and delivery-timing mismatch between the physical commodity and the futures contract)",
			"Only equity beta",
			"Sovereign bond duration",
		],
		correctIndex: 1,
		explanation:
			"Hedging replaces outright flat-price risk with smaller, more manageable Basis Risk (spot vs futures spread).",
	},
	{
		id: "comm-hdg-102",
		courseId: "commodity-hedging",
		chapter: 2,
		chapterTitle: "Bullion Hedging & Gold Metal Loans (GML)",
		topic: "How Jewelers Hedge Inventory via GML",
		question:
			"How does a Gold Metal Loan (GML) from an RBI-authorized bullion bank naturally hedge an Indian jewelry retailer's gold inventory price risk?",
		options: [
			"The jeweler borrows physical gold (denominated in grams) at 3%–4% interest and fixes the price only when jewelry is sold to retail customers, matching inventory liability directly to gold spot prices",
			"The jeweler borrows INR at 14% and speculates on MCX",
			"GML eliminates making charges",
			"GML is repaid in silver",
		],
		correctIndex: 0,
		explanation:
			"Borrowing gold in metal weight (repaid in equivalent gold price upon retail sale) neutralizes gold price volatility while cutting working-capital interest cost sharply.",
	},
	{
		id: "comm-hdg-103",
		courseId: "commodity-hedging",
		chapter: 3,
		chapterTitle: "Energy Markets & Crack Spreads",
		topic: "3:2:1 Refinery Crack Spread",
		question:
			"In petroleum refining hedging, what does a '3:2:1 Crack Spread' lock in for an oil refinery?",
		options: [
			"The gross refining margin (GRM) by buying 3 barrels of Crude Oil futures and simultaneously selling 2 barrels of Gasoline + 1 barrel of Diesel/Heating Oil futures",
			"Natural gas pipeline tariff",
			"Crude shipping freight only",
			"Solar electricity price",
		],
		correctIndex: 0,
		explanation:
			"Refineries are naturally short crude and long refined products; selling the crack spread locks in gross refining margin against margin compression.",
	},
	{
		id: "comm-hdg-104",
		courseId: "commodity-hedging",
		chapter: 4,
		chapterTitle: "LME Base Metals & Prompt Dates",
		topic: "LME 3-Month Rolling Prompt Date",
		question:
			"Unlike MCX or CME monthly expiry contracts, what makes the London Metal Exchange (LME — benchmark for copper, aluminum, zinc) uniquely suited for industrial hedgers?",
		options: [
			"Its rolling 3-Month Prompt Date structure (daily prompt dates out to 3 months) matching exact physical shipment/pricing dates",
			"Zero margin requirements",
			"Only annual December expiries",
			"No physical warehouse network",
		],
		correctIndex: 0,
		explanation:
			"LME's rolling 3-month prompt dates let industrial manufacturers and smelters hedge exact physical delivery dates seamlessly.",
	},
	{
		id: "comm-hdg-105",
		courseId: "commodity-hedging",
		chapter: 5,
		chapterTitle: "Ind AS 109 Hedge Accounting",
		topic: "Cash Flow Hedge OCI Treatment",
		question:
			"Under Ind AS 109 / IFRS 9 Cash Flow Hedge Accounting for a manufacturer hedging forecasted raw material purchases, where is the EFFECTIVE portion of the derivative's MTM gain/loss parked until the inventory is purchased?",
		options: [
			"Immediately in P&L causing earnings volatility",
			"In Other Comprehensive Income (Cash Flow Hedge Reserve) and reclassified into P&L when the hedged inventory affects COGS",
			"Written off against Share Capital",
			"Ignored off-balance-sheet",
		],
		correctIndex: 1,
		explanation:
			"Cash Flow Hedge accounting matches derivative gains/losses in OCI to the period the underlying hedged transaction hits P&L (ineffective portion goes straight to P&L).",
	},
	{
		id: "comm-hdg-106",
		courseId: "commodity-hedging",
		chapter: 6,
		chapterTitle: "RBI Overseas Commodity Hedging",
		topic: "RBI Permitted Underlying Exposure",
		question:
			"Under RBI FEMA guidelines for Indian corporates hedging commodity price risk on overseas exchanges (LME/CME/ICE) via AD-Category I banks, hedging is permitted ONLY when:",
		options: [
			"The corporate has genuine direct or indirect underlying physical exposure to the commodity (pure speculation is prohibited)",
			"Any individual wants to day-trade crude oil abroad",
			"No underlying exposure exists",
			"Only for cryptocurrency",
		],
		correctIndex: 0,
		explanation:
			"RBI permits overseas commodity hedging strictly for genuine commercial exposure (direct imports/exports or domestic prices linked to international benchmarks like LME/Brent).",
	},

	{
		id: "agri-nwr-101",
		courseId: "agri-enwr-finance",
		chapter: 1,
		chapterTitle: "WDRA & Electronic Negotiable Warehouse Receipts (e-NWR)",
		topic: "Statutory Negotiability of e-NWR",
		question:
			"Why do Indian banks prefer lending against WDRA-registered Electronic Negotiable Warehouse Receipts (e-NWRs via NERL/CCRL) over unregistered private storage receipts?",
		options: [
			"e-NWRs are statutory negotiable documents of title under the Warehousing (Development and Regulation) Act 2007, preventing duplicate pledging/fraud and enabling seamless online lien marking and auction",
			"e-NWRs guarantee 20% price rise",
			"WDRA waives borrower KYC",
			"e-NWRs cannot be pledged",
		],
		correctIndex: 0,
		explanation:
			"Electronic repositories (NERL/CCRL) eliminate fake/duplicate paper receipts, verify assay quality, and allow instant digital pledge creation for banks.",
	},
	{
		id: "agri-nwr-102",
		courseId: "agri-enwr-finance",
		chapter: 2,
		chapterTitle: "RBI PSL & e-NWR Pledge Loan Limit",
		topic: "Post-Harvest Distress Sale Prevention",
		question:
			"How does e-NWR pledge financing help farmers avoid post-harvest distress sales while qualifying for RBI Priority Sector Lending (PSL)?",
		options: [
			"Farmers deposit harvested grain in a WDRA warehouse, avail instant 70%–75% LTV pledge finance (qualifying under RBI Agriculture PSL up to ₹75 lakh per borrower against NWR/e-NWR), and sell later when mandi prices recover",
			"Farmers must sell grain immediately at harvest",
			"Loans carry 36% interest",
			"Only corporate mills can use e-NWR",
		],
		correctIndex: 0,
		explanation:
			"RBI explicitly includes pledge/hypothecation loans against NWRs/e-NWRs (up to ₹75 lakh per borrower) under Priority Sector Agriculture to prevent distress selling.",
	},
	{
		id: "agri-nwr-103",
		courseId: "agri-enwr-finance",
		chapter: 3,
		chapterTitle: "Collateral Risk & Mark-to-Market (MTM) Margin Calls",
		topic: "Commodity Collateral Margin Call Trigger",
		question:
			"A bank sanctions a ₹75 lakh e-NWR pledge loan against ₹100 lakh of stored cotton/soybean (25% margin). If spot mandi prices drop by 15% (collateral falls to ₹85 lakh), what must the lender do?",
		options: [
			"Wait until loan maturity in 9 months",
			"Issue an immediate Margin Call requiring the borrower to top up cash or pledge additional e-NWR stock to restore the stipulated 25% margin (else trigger liquidation)",
			"Forgive ₹15 lakh principal",
			"Increase loan limit to ₹90 lakh",
		],
		correctIndex: 1,
		explanation:
			"Daily MTM tracking against spot/futures prices with strict margin-call and liquidation triggers protects agri-lenders from commodity crashes.",
	},
	{
		id: "agri-nwr-104",
		courseId: "agri-enwr-finance",
		chapter: 4,
		chapterTitle: "Farmer Producer Organizations (FPOs) & Credit Guarantee",
		topic: "NABARD / SFAC FPO Credit Guarantee",
		question:
			"To de-risk bank lending to nascent Farmer Producer Organizations (FPOs) lacking traditional land collateral, NABARD (NABSanrakshan) and SFAC offer:",
		options: [
			"Credit Guarantee Fund coverage (typically 75%–85% of collateral-free credit up to ₹2 Crore per eligible FPO)",
			"100% equity takeover",
			"Zero interest rate forever",
			"Stock exchange IPO guarantee",
		],
		correctIndex: 0,
		explanation:
			"Credit Guarantee Funds under the Central Sector 10,000 FPOs scheme unlock working-capital and term-loan credit for farmer collectives.",
	},
	{
		id: "agri-nwr-105",
		courseId: "agri-enwr-finance",
		chapter: 5,
		chapterTitle: "Shelf-Life & Quality Assay Risk",
		topic: "Loan Tenor vs Commodity Shelf-Life",
		question:
			"When underwriting a warehouse receipt loan against perishable or moisture-sensitive agri-commodities (e.g., pulses, turmeric, spices), the loan maturity MUST always be set:",
		options: [
			"30–60 days BEFORE the certified shelf-life expiry of the commodity (with periodic quality/fumigation audits)",
			"After 3 years uniformly",
			"Regardless of moisture content",
			"Without warehouse insurance",
		],
		correctIndex: 0,
		explanation:
			"Setting maturity well ahead of shelf-life expiry (plus fire/burglary/infestation insurance assigned to the bank) prevents collateral deterioration.",
	},
	{
		id: "agri-nwr-106",
		courseId: "agri-enwr-finance",
		chapter: 6,
		chapterTitle: "Scale of Finance & PMFBY Crop Insurance",
		topic: "Scale of Finance in KCC",
		question:
			"In Indian agricultural lending, who determines the district-wise 'Scale of Finance' (per-hectare cultivation cost benchmark) used by banks to fix Kisan Credit Card (KCC) crop loan limits?",
		options: [
			"SEBI",
			"District Level Technical Committee (DLTC) chaired by District Collector / Lead Bank / NABARD",
			"Individual borrowers",
			"NSE",
		],
		correctIndex: 1,
		explanation:
			"The DLTC fixes crop-wise per-acre/hectare Scale of Finance annually for uniform, scientific KCC limit assessment.",
	},

	// =========================================================================
	// DIGITAL ASSETS, INDIA VDA TAX & INSTITUTIONAL RWA TOKENIZATION
	// =========================================================================
	{
		id: "vda-rwa-101",
		courseId: "vda-rwa-india",
		chapter: 1,
		chapterTitle: "India VDA Taxation (§115BBH)",
		topic: "30% Flat Tax & Loss Set-Off Prohibition",
		question:
			"Under Section 115BBH of India's Income-tax Act, how are gains and losses from transferring Virtual Digital Assets (VDAs — crypto/NFTs) taxed?",
		options: [
			"Taxed at 12.5% LTCG after 12 months",
			"Taxed at a flat 30% (+ surcharge & 4% cess) with ONLY Cost of Acquisition deductible — NO set-off of VDA losses against other VDA gains or any other income, and NO carry-forward of losses",
			"Taxed at investor slab rate with full loss set-off",
			"Completely exempt under ₹5 lakh",
		],
		correctIndex: 1,
		explanation:
			"Section 115BBH imposes a strict 30% flat tax on every profitable VDA transfer with zero deduction for expenses (other than acquisition cost) and zero loss set-off/carry-forward.",
	},
	{
		id: "vda-rwa-102",
		courseId: "vda-rwa-india",
		chapter: 2,
		chapterTitle: "1% TDS on VDA Transfers (§194S)",
		topic: "Section 194S Thresholds",
		question:
			"Under Section 194S of the Income-tax Act, 1% TDS must be deducted on consideration paid for transfer of a VDA once aggregate annual value exceeds:",
		options: [
			"₹10,000 (or ₹50,000 for 'Specified Persons' — individuals/HUFs without business audit liability)",
			"₹5,00,000 uniformly",
			"₹1 Crore uniformly",
			"Zero threshold for all transfers",
		],
		correctIndex: 0,
		explanation:
			"Section 194S mandates 1% TDS above ₹50,000/FY for specified individuals/HUFs (and ₹10,000/FY for others), creating a full audit trail of VDA transactions.",
	},
	{
		id: "vda-rwa-103",
		courseId: "vda-rwa-india",
		chapter: 3,
		chapterTitle: "FIU-IND VDA Reporting Entity & PMLA",
		topic: "Mandatory FIU-IND Registration for VASPs",
		question:
			"Following India's March 2023 PMLA notification bringing Virtual Digital Asset Service Providers (VASPs) under PMLA 2002, what is mandatory for any crypto exchange serving Indian residents?",
		options: [
			"Registration as a Reporting Entity with FIU-IND, full KYC/EDD, 5-year record retention, and filing STRs/CTRs",
			"Self-regulation without KYC",
			"Anonymous wallet trading only",
			"Registration with IRDAI",
		],
		correctIndex: 0,
		explanation:
			"FIU-IND enforces PMLA compliance on both domestic and offshore VASPs serving Indian users (blocking non-compliant offshore apps/URLs).",
	},
	{
		id: "vda-rwa-104",
		courseId: "vda-rwa-india",
		chapter: 4,
		chapterTitle: "FATF Recommendation 16 (Crypto Travel Rule)",
		topic: "Originator & Beneficiary Info Transmission",
		question:
			"What does the FATF 'Travel Rule' (Recommendation 16) require VASPs to do when transferring digital assets between regulated exchanges/custodians?",
		options: [
			"Collect, verify, and securely transmit originator and beneficiary identity information alongside the blockchain transfer (similar to SWIFT wire rules)",
			"Ban all cross-border transfers",
			"Publish customer PAN publicly on Ethereum",
			"Charge a 10% travel tax",
		],
		correctIndex: 0,
		explanation:
			"The Travel Rule closes AML blind spots by attaching verified originator/beneficiary metadata off-chain between VASPs.",
	},
	{
		id: "vda-rwa-105",
		courseId: "vda-rwa-india",
		chapter: 5,
		chapterTitle: "Institutional Real-World Asset (RWA) Tokenization",
		topic: "Tokenized Money Market Funds & T+0 Atomic Settlement",
		question:
			"Why are global asset managers and central banks (e.g., MAS Project Guardian, BlackRock BUIDL, BIS) piloting tokenized Treasury / Money Market funds on permissioned blockchains?",
		options: [
			"To enable 24×7 atomic DvP settlement, programmable automated coupon/dividend payouts, and instant intraday repo collateral mobility",
			"To avoid all securities laws",
			"To eliminate underlying Treasury yields",
			"To increase settlement time to T+5",
		],
		correctIndex: 0,
		explanation:
			"Institutional RWA tokenization modernizes post-trade settlement rails (atomic DvP, fractionalization, 24×7 collateral mobility) within existing regulated securities frameworks.",
	},
	{
		id: "vda-rwa-106",
		courseId: "vda-rwa-india",
		chapter: 6,
		chapterTitle: "Stablecoin Reserves & Proof of Reserves",
		topic: "Fiat-Backed vs Algorithmic Stablecoins",
		question:
			"Under global regulatory frameworks (EU MiCA, MAS, US GENIUS/payment-stablecoin standards), why are regulated payment stablecoins required to hold 1:1 high-quality liquid reserves (cash & short-term T-Bills) in segregated custody?",
		options: [
			"To guarantee par redemption ($1 = $1) during mass redemptions and prevent algorithmic 'death-spiral' de-pegs",
			"To earn 30% speculative yield",
			"To lend reserves to uncollateralized startups",
			"To eliminate monthly reserve attestations",
		],
		correctIndex: 0,
		explanation:
			"Segregated 1:1 cash/T-Bill reserves with independent monthly attestations prevent bank-run de-pegs seen in unbacked algorithmic tokens.",
	},

	// =========================================================================
	// BEHAVIORAL FINANCE & SCALING A ₹100 CR+ MFD / RIA PRACTICE
	// =========================================================================
	{
		id: "beh-fin-101",
		courseId: "behavioral-finance-india",
		chapter: 1,
		chapterTitle: "Prospect Theory & Loss Aversion (Kahneman & Tversky)",
		topic: "Asymmetric Pain of Losses",
		question:
			"According to Kahneman & Tversky's Prospect Theory, how does an investor typically experience the psychological pain of a ₹1,00,000 portfolio loss compared to the pleasure of a ₹1,00,000 gain?",
		options: [
			"Both feel identical",
			"The pain of a loss is roughly 2× to 2.5× more intense than the pleasure of an equivalent gain, causing panic-selling at market bottoms",
			"Gains hurt more than losses",
			"Investors ignore losses completely",
		],
		correctIndex: 1,
		explanation:
			"Loss aversion (~2×–2.5×) explains why retail investors pause SIPs during 15% corrections — advisors counter this via pre-committed IPS drawdown expectations and goal framing.",
	},
	{
		id: "beh-fin-102",
		courseId: "behavioral-finance-india",
		chapter: 2,
		chapterTitle: "Behavior Gap (Investor Return vs Fund Return)",
		topic: "Chasing Past 1-Year Top Performers",
		question:
			"Why do equity mutual fund investors historically earn 2%–4% LOWER annualized returns (IRR/XIRR) than the published point-to-point CAGR of the very funds they invest in (the 'Behavior Gap')?",
		options: [
			"Because mutual fund NAVs are miscalculated",
			"Because investors pile into hot sector/small-cap funds AFTER a 50% rally (Recency Bias) and redeem in panic during drawdowns",
			"Because SIPs underperform lump sums in crashes",
			"Because SEBI deducts 4% penalty",
		],
		correctIndex: 1,
		explanation:
			"Bridging the Behavior Gap through disciplined asset allocation, rebalancing, and emotional coaching is often an advisor's single largest measurable 'Advisor Alpha'.",
	},
	{
		id: "beh-fin-103",
		courseId: "behavioral-finance-india",
		chapter: 3,
		chapterTitle: "Anchoring & Mental Accounting",
		topic: "Anchoring to All-Time Highs",
		question:
			"A client refuses to rebalance an over-concentrated mid-cap stock currently at ₹800 solely because it once touched ₹1,200 two years ago, saying 'I will sell once it gets back to ₹1,200.' Which cognitive bias is this?",
		options: ["Anchoring Bias (fixating on an irrelevant historical reference price)", "Home Country Bias", "Hindsight Bias", "Gambler's Fallacy"],
		correctIndex: 0,
		explanation:
			"The market does not know or care about a client's purchase price or prior peak; advisors reframe the decision by asking: 'If you had ₹800 cash today, would you buy this stock?'",
	},
	{
		id: "beh-fin-104",
		courseId: "behavioral-finance-india",
		chapter: 4,
		chapterTitle: "Overconfidence & Illusion of Control",
		topic: "Excessive Portfolio Turnover",
		question:
			"Barber & Odean's landmark behavioral study ('Trading Is Hazardous to Your Wealth') demonstrated that investors exhibiting high Overconfidence Bias tend to:",
		options: [
			"Trade far more frequently, incurring higher STT, brokerage, slippage, and STCG taxes — significantly underperforming low-turnover disciplined investors",
			"Outperform the Nifty 50 by 10% annually",
			"Hold diversified index funds for 20 years",
			"Never check market prices",
		],
		correctIndex: 0,
		explanation:
			"Overconfidence drives excessive churning and under-diversification, compounding tax and transaction-cost drag.",
	},
	{
		id: "beh-fin-105",
		courseId: "behavioral-finance-india",
		chapter: 5,
		chapterTitle: "Framing & Choice Architecture (Nudge)",
		topic: "Goal-Based Mental Accounting (Positive Use)",
		question:
			"How can an Indian wealth advisor harness 'Mental Accounting' POSITIVELY during client reviews?",
		options: [
			"By labeling separate portfolios explicitly by life goal ('Daughter's 2036 College Fund', '2042 Retirement Bucket') so clients are far less likely to raid long-term equity buckets during market noise",
			"By combining all emergency cash and equity into one unnamed pot",
			"By promising guaranteed returns",
			"By hiding portfolio statements",
		],
		correctIndex: 0,
		explanation:
			"Goal-bucketing turns mental accounting into a behavioral shield that preserves long-term compounding.",
	},
	{
		id: "beh-fin-106",
		courseId: "behavioral-finance-india",
		chapter: 6,
		chapterTitle: "Pre-Mortem & Volatility Playbooks",
		topic: "Pre-Commitment During Bull Markets",
		question:
			"When is the most effective time for a financial advisor to educate a client on handling a −20% equity bear market?",
		options: [
			"AFTER the market has already crashed 20% and the client is calling in panic",
			"DURING onboarding / calm markets by signing a written Investment Policy Statement (IPS) showing historical Nifty drawdowns and pre-committing to rebalancing rules",
			"Never mention volatility to clients",
			"Only via automated SMS during a crash",
		],
		correctIndex: 1,
		explanation:
			"Setting realistic drawdown expectations in calm markets ('emotional inoculation') prevents panic redemptions when volatility inevitably arrives.",
	},

	{
		id: "scale-wp-101",
		courseId: "scale-wealth-practice",
		chapter: 1,
		chapterTitle: "AUM Unit Economics & Trail Revenue Math",
		topic: "Trail Commission Economics (MFD)",
		question:
			"An Indian MFD builds ₹100 Crore of Equity Mutual Fund AUM earning an average net trail commission of 0.75% p.a. (75 bps). What is the approximate gross recurring annual trail revenue (before GST & operating costs)?",
		options: ["₹7.50 lakh", "₹75.00 lakh per annum (₹6.25 lakh/month recurring)", "₹1.50 Crore", "₹30.00 lakh"],
		correctIndex: 1,
		explanation:
			"₹100 Cr × 0.75% = ₹0.75 Cr = ₹75 lakh/year recurring trail annuity — which compounds automatically with both net SIP inflows and market appreciation.",
	},
	{
		id: "scale-wp-102",
		courseId: "scale-wealth-practice",
		chapter: 2,
		chapterTitle: "Client Segmentation (A / B / C Tiers)",
		topic: "Pareto 80/20 Service Architecture",
		question:
			"When scaling from ₹20 Cr to ₹100 Cr+ AUM without burning out, how should an advisor structure service tiers across 400 client families?",
		options: [
			"Conduct 4 in-person home visits per year for all 400 clients identically",
			"Segment into Tier-A (top 20% generating ~80% revenue: quarterly bespoke reviews + estate/tax), Tier-B (semi-annual structured reviews), and Tier-C (automated digital/webinar touchpoints)",
			"Drop all clients below ₹5 Cr immediately",
			"Never review any client portfolio",
		],
		correctIndex: 1,
		explanation:
			"Structured client segmentation protects advisor bandwidth for high-value planning and HNI referrals while delivering scalable digital excellence to emerging clients.",
	},
	{
		id: "scale-wp-103",
		courseId: "scale-wealth-practice",
		chapter: 3,
		chapterTitle: "SIP Book Durability & Wallet Share",
		topic: "Monthly SIP Book Multiplier",
		question:
			"An advisory firm adds ₹50 lakh/month of net new equity SIPs. Over 10 years (ignoring market returns), how much pure cumulative principal inflow does a ₹50 lakh/month SIP book generate?",
		options: ["₹6 Crore", "₹60 Crore of cumulative net inflows (likely ₹110+ Cr AUM with 12% compounding)", "₹12 Crore", "₹5 Crore"],
		correctIndex: 1,
		explanation:
			"₹50L/mo × 12 months × 10 years = ₹60 Cr pure net inflows; steady SIP books create recession-resilient, predictable AUM growth.",
	},
	{
		id: "scale-wp-104",
		courseId: "scale-wealth-practice",
		chapter: 4,
		chapterTitle: "Practice Valuation & Succession (ARN Transfer)",
		topic: "Valuing an Indian MFD / RIA Book",
		question:
			"In Indian wealth management M&A / succession transactions, what are the primary drivers that command a HIGHER valuation multiple (e.g., 3%–5% of Equity AUM or 4×–6× recurring trail)?",
		options: [
			"High share of sticky granular SIP/equity AUM, low top-5 client concentration, clean SEBI/AMFI compliance records, digital CRM/portfolio trails, and multi-advisor team continuity",
			"100% dependence on 2 ultra-short liquid fund corporate clients",
			"Paper-only records with zero succession plan",
			"High regulatory complaint history",
		],
		correctIndex: 0,
		explanation:
			"Buyers pay premium multiples for granular, sticky equity/SIP books with clean compliance, low key-person dependency, and institutionalized CRM processes.",
	},
	{
		id: "scale-wp-105",
		courseId: "scale-wealth-practice",
		chapter: 5,
		chapterTitle: "Multi-Product Open Architecture & Cross-Sell",
		topic: "Holistic Wallet Share Expansion",
		question:
			"Why do top-quartile ₹100 Cr+ Indian wealth practices expand thoughtfully from pure mutual funds into Term/Health Insurance, Direct Bonds, SIFs, PMS/AIFs, and NPS (within regulatory boundaries)?",
		options: [
			"To solve the client's complete balance sheet (protection, fixed income, retirement, alternatives), increasing client retention and wallet share so clients don't leak to competing private banks",
			"To ignore risk profiling",
			"To sell high-commission illiquid products to everyone",
			"To bypass NISM certifications",
		],
		correctIndex: 0,
		explanation:
			"Clients who hold 3+ goal-aligned solutions with one trusted advisor/platform exhibit dramatically higher retention and organic referral rates.",
	},
	{
		id: "scale-wp-106",
		courseId: "scale-wealth-practice",
		chapter: 6,
		chapterTitle: "Advisor Tech Stack & Audit-Ready Workflows",
		topic: "Automated Compliance & Digital Onboarding",
		question:
			"Which operational workflow upgrade yields the largest immediate capacity gain for a growing MFD / RIA practice?",
		options: [
			"Hiring 5 clerks to manually type CAS PDFs into Excel",
			"Automating CKYC/e-Sign onboarding, CAS/MFCentral portfolio aggregation, risk-profiling audit trails, and automated quarterly review packs on a unified wealth platform",
			"Sending handwritten postcards for NAV updates",
			"Managing client follow-ups from memory",
		],
		correctIndex: 1,
		explanation:
			"Automating onboarding, portfolio aggregation, and compliance audit trails frees 15+ hours/week per advisor for high-trust client relationships and prospecting.",
	},
];
