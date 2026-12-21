/**
 * FintekPro Academy — Wave 11 Continuing Education (CE / CPE) Question Bank
 *
 * 24 original, scenario-based 2026 practitioner MCQs across 4 professional CE courses:
 * - ce-nism-cpe-multi (6 MCQs)
 * - ce-regulatory-circulars-2026 (6 MCQs)
 * - ce-pmla-aml-cscrf (6 MCQs)
 * - ce-fiduciary-ethics-practice (6 MCQs)
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const ACADEMY_CE_QUESTION_BANK: NismPracticeQuestion[] = [
	// 1. NISM Multi-Series CPE Renewal (ce-nism-cpe-multi)
	{
		id: "ce-cpe-1",
		courseId: "ce-nism-cpe-multi",
		chapter: 1,
		chapterTitle: "NISM CPE Renewal Rules",
		topic: "CPE Eligibility Window",
		question:
			"An MFD's NISM Series V-A certificate expires on December 31, 2027. Under standard NISM CPE rules, when does the earliest window open to attend a 1-day CPE refresher for renewal?",
		options: [
			"January 1, 2025 (36 months prior)",
			"January 1, 2027 (within 12 months prior to expiry)",
			"December 1, 2027 (last 30 days only)",
			"Only after the certificate has already expired",
		],
		correctIndex: 1,
		explanation:
			"NISM allows valid certificate holders to attend a 1-day CPE program within 12 months preceding the expiry date to extend validity by another 3 years.",
	},
	{
		id: "ce-cpe-2",
		courseId: "ce-nism-cpe-multi",
		chapter: 2,
		chapterTitle: "MF-SIF & PMS Updates",
		topic: "SEBI SIF Threshold",
		question:
			"Under SEBI's Specialized Investment Fund (SIF) framework covered in NISM Series V-D, what is the minimum aggregate investment per investor PAN (excluding Accredited Investors)?",
		options: ["₹2 lakh", "₹5 lakh", "₹10 lakh", "₹50 lakh"],
		correctIndex: 2,
		explanation:
			"SEBI SIF bridges retail Mutual Funds and ₹50L PMS with a ₹10 lakh minimum investment per PAN (exempt for Accredited Investors).",
	},
	{
		id: "ce-cpe-3",
		courseId: "ce-nism-cpe-multi",
		chapter: 2,
		chapterTitle: "MF-SIF & PMS Updates",
		topic: "SEBI PMS PRIM",
		question:
			"Under SEBI's 2026 PMS modernization framework, how does the minimum ticket size of the mutual-fund/ETF-only PRIM route compare to standard PMS?",
		options: [
			"₹10 lakh PRIM vs ₹25 lakh Standard",
			"₹25 lakh PRIM vs ₹50 lakh Standard",
			"₹50 lakh PRIM vs ₹1 crore Standard",
			"Both require ₹50 lakh minimum",
		],
		correctIndex: 1,
		explanation:
			"Standard PMS requires ₹50 lakh per client, while the PRIM (MF/ETF-only) route lowers entry to ₹25 lakh.",
	},
	{
		id: "ce-cpe-4",
		courseId: "ce-nism-cpe-multi",
		chapter: 3,
		chapterTitle: "AIF & Derivatives Updates",
		topic: "Reg 29B Dissolution",
		question:
			"When an AIF seeks to enter a SEBI Regulation 29B Dissolution Period for unliquidated investments, what investor consent (by value) and bid threshold are required?",
		options: [
			"50% consent & 10% bids",
			"66% consent & 20% bids",
			"75% consent & 25% bids",
			"100% unanimous consent & 50% bids",
		],
		correctIndex: 2,
		explanation:
			"Regulation 29B requires at least 75% investor consent by value plus bids arranged for at least 25% of the unliquidated investment value.",
	},
	{
		id: "ce-cpe-5",
		courseId: "ce-nism-cpe-multi",
		chapter: 4,
		chapterTitle: "RIA & RA Administration",
		topic: "IAASB / RAASB Deposits",
		question:
			"Under SEBI's updated Investment Adviser (IA) & Research Analyst (RA) framework, which supervisory bodies oversee ongoing compliance administration and deposit requirements?",
		options: [
			"AMFI and IRDAI",
			"BASL/IAASB (BSE) for IAs and RAASB (BSE) for RAs",
			"PFRDA and IBBI",
			"NPCI and UIDAI",
		],
		correctIndex: 1,
		explanation:
			"BSE Limited acts as the administrative and supervisory body (IAASB for Investment Advisers and RAASB for Research Analysts).",
	},
	{
		id: "ce-cpe-6",
		courseId: "ce-nism-cpe-multi",
		chapter: 4,
		chapterTitle: "RIA & RA Administration",
		topic: "Grandfathering vs Renewal",
		question:
			"What happens if an advisor allows their NISM Series X-A/X-B or V-A certificate to lapse without completing CPE before expiry?",
		options: [
			"Validity automatically extends for 1 year with a warning",
			"CPE can still be taken anytime in the next 5 years",
			"They must retake and pass the full proctored NISM certification examination",
			"Only a letter to AMFI/SEBI is needed",
		],
		correctIndex: 2,
		explanation:
			"Once expired, CPE revalidation is generally ineligible and the candidate must clear the full NISM certification exam again to maintain regulatory authorization.",
	},

	// 2. Quarterly Regulatory Circulars 2026 (ce-regulatory-circulars-2026)
	{
		id: "ce-reg-1",
		courseId: "ce-regulatory-circulars-2026",
		chapter: 1,
		chapterTitle: "Direct Tax & Budget 2026",
		topic: "Section 87A Special-Rate Trap",
		question:
			"A resident individual under §115BAC has ₹9,00,000 salary income and ₹2,50,000 equity LTCG u/s 112A (total ₹11.5L < ₹12L). Can the Section 87A rebate eliminate the 12.5% tax on the ₹1,25,000 taxable LTCG?",
		options: [
			"Yes, because total income is below ₹12 lakh",
			"No — special-rate §112A LTCG and §111A STCG are strictly excluded from §87A rebate",
			"Yes, up to 50% of the LTCG tax",
			"Only if the shares are held in a joint demat account",
		],
		correctIndex: 1,
		explanation:
			"Finance Act 2025 clarified that the enhanced §87A rebate applies exclusively to normal slab-rate income, never to special-rate capital gains u/s 111A or 112A.",
	},
	{
		id: "ce-reg-2",
		courseId: "ce-regulatory-circulars-2026",
		chapter: 2,
		chapterTitle: "IRDAI Policyholder Protection 2024",
		topic: "Uniform Free-Look Period",
		question:
			"Under IRDAI Policyholder Protection Regulations 2024, what is the uniform free-look period applicable to both physical and electronic insurance policies?",
		options: ["15 days", "21 days", "30 days", "45 days"],
		correctIndex: 2,
		explanation:
			"IRDAI standardized the free-look period uniformly to 30 days from receipt of the policy document across all distribution channels.",
	},
	{
		id: "ce-reg-3",
		courseId: "ce-regulatory-circulars-2026",
		chapter: 2,
		chapterTitle: "IRDAI Policyholder Protection 2024",
		topic: "Health PED & Moratorium",
		question:
			"Under IRDAI's 2024 Health Insurance Master Circular, what are the revised maximum caps for Pre-Existing Disease (PED) waiting period and the non-contestability moratorium period?",
		options: [
			"48 months PED and 96 months moratorium",
			"36 months PED and 60 months (5 years) moratorium",
			"24 months PED and 48 months moratorium",
			"12 months PED and 36 months moratorium",
		],
		correctIndex: 1,
		explanation:
			"IRDAI cut the maximum PED waiting period from 48 to 36 months and the moratorium period from 8 years (96m) to 5 years (60m).",
	},
	{
		id: "ce-reg-4",
		courseId: "ce-regulatory-circulars-2026",
		chapter: 2,
		chapterTitle: "IRDAI Policyholder Protection 2024",
		topic: "Cashless TAT Norms",
		question:
			"What maximum turnaround times (TAT) did IRDAI mandate for hospital cashless pre-authorization decisions and final discharge authorization?",
		options: [
			"6 hours pre-auth / 24 hours discharge",
			"2 hours pre-auth / 6 hours discharge",
			"1 hour pre-auth / 3 hours discharge",
			"30 minutes pre-auth / 1 hour discharge",
		],
		correctIndex: 2,
		explanation:
			"Insurers must decide cashless pre-authorization requests within 1 hour and grant final discharge authorization within 3 hours of hospital request.",
	},
	{
		id: "ce-reg-5",
		courseId: "ce-regulatory-circulars-2026",
		chapter: 1,
		chapterTitle: "Direct Tax & Budget 2026",
		topic: "Section 50AA Debt Funds",
		question:
			"Under Section 50AA, capital gains from specified debt mutual funds (≤35% equity, acquired on/after April 1, 2023) are taxed as:",
		options: [
			"Long-term capital gains at 12.5% with indexation",
			"Exempt income up to ₹1.25 lakh",
			"Short-term capital gains at the investor's applicable income-tax slab rate regardless of holding period",
			"Flat 10% withholding tax",
		],
		correctIndex: 2,
		explanation:
			"Section 50AA deems gains from specified debt mutual funds to be short-term capital gains taxed at applicable slab rates irrespective of holding duration.",
	},
	{
		id: "ce-reg-6",
		courseId: "ce-regulatory-circulars-2026",
		chapter: 3,
		chapterTitle: "SEBI Capital Markets Updates",
		topic: "Employer NPS Deduction",
		question:
			"Under the New Tax Regime (§115BAC), what maximum employer contribution to NPS is deductible u/s 80CCD(2) for private-sector employees (post Finance Act 2024/2025)?",
		options: ["5% of basic salary", "10% of basic salary", "14% of basic + DA", "20% of gross CTC"],
		correctIndex: 2,
		explanation:
			"The New Tax Regime increased private-sector employer NPS deduction u/s 80CCD(2) from 10% to 14% of basic salary (+DA where applicable).",
	},

	// 3. PMLA/AML, SEBI CSCRF & DPDP Refresher (ce-pmla-aml-cscrf)
	{
		id: "ce-aml-1",
		courseId: "ce-pmla-aml-cscrf",
		chapter: 1,
		chapterTitle: "PMLA 2002 & FIU-IND",
		topic: "STR Filing Timeline",
		question:
			"Under PMLA 2002 rules, once a Principal Officer concludes that a transaction is suspicious, within how many days must a Suspicious Transaction Report (STR) be filed with FIU-IND?",
		options: [
			"Within 7 working days of arriving at the conclusion",
			"Within 45 calendar days",
			"At the end of the financial year",
			"Only after notifying the client in writing first",
		],
		correctIndex: 0,
		explanation:
			"STRs must be submitted to FIU-IND within 7 working days of forming suspicion, and tipping off the client is strictly prohibited under PMLA.",
	},
	{
		id: "ce-aml-2",
		courseId: "ce-pmla-aml-cscrf",
		chapter: 1,
		chapterTitle: "PMLA 2002 & FIU-IND",
		topic: "Anti-Tipping-Off Rule",
		question:
			"An advisor notices structured cash deposits just below ₹10 lakh by an HNI client. After escalating to the Principal Officer, what should the advisor tell the client?",
		options: [
			"Inform the client immediately that an STR is being filed",
			"Ask the client to split deposits across relatives instead",
			"Do NOT disclose or tip off the client about the internal AML review or FIU-IND filing",
			"Close the account immediately with a note stating 'STR filed'",
		],
		correctIndex: 2,
		explanation:
			"PMLA strictly forbids tipping off the client regarding suspicion or STR filings, as doing so compromises law-enforcement investigations.",
	},
	{
		id: "ce-aml-3",
		courseId: "ce-pmla-aml-cscrf",
		chapter: 2,
		chapterTitle: "SEBI CSCRF Cybersecurity",
		topic: "Cyber Incident Reporting",
		question:
			"Under SEBI's Cybersecurity and Cyber Resilience Framework (CSCRF), regulated entities must maintain an immutable audit trail and report critical cybersecurity incidents promptly to:",
		options: [
			"Social media channels only",
			"SEBI and CERT-In within stipulated regulatory timelines",
			"Only the local police station after 30 days",
			"No reporting is needed if downtime is under 24 hours",
		],
		correctIndex: 1,
		explanation:
			"CSCRF requires prompt incident escalation to SEBI, CERT-In, and relevant Market Infrastructure Institutions (MIIs) along with forensic log preservation.",
	},
	{
		id: "ce-aml-4",
		courseId: "ce-pmla-aml-cscrf",
		chapter: 2,
		chapterTitle: "SEBI CSCRF Cybersecurity",
		topic: "SOC & VAPT Mandate",
		question:
			"What is the primary purpose of Vulnerability Assessment & Penetration Testing (VAPT) under SEBI CSCRF?",
		options: [
			"To boost mutual fund scheme returns",
			"To proactively detect and remediate security weaknesses in internet-facing & critical systems",
			"To replace KYC document collection",
			"To automate client billing invoices",
		],
		correctIndex: 1,
		explanation:
			"Periodic VAPT by CERT-In empaneled auditors identifies exploitable vulnerabilities before threat actors can breach investor data or trading rails.",
	},
	{
		id: "ce-aml-5",
		courseId: "ce-pmla-aml-cscrf",
		chapter: 3,
		chapterTitle: "DPDP Act Data Privacy",
		topic: "Consent & Data Minimization",
		question:
			"Under India's Digital Personal Data Protection (DPDP) Act, 2023, valid consent collected from a retail wealth client must be:",
		options: [
			"Bundled silently inside a 50-page marketing brochure",
			"Free, specific, informed, unconditional, and unambiguous with a clear affirmative action",
			"Permanent and irrevocable for life",
			"Obtained only verbally without any audit log",
		],
		correctIndex: 1,
		explanation:
			"The DPDP Act mandates granular, informed, unambiguous consent and requires Data Fiduciaries to provide easy consent withdrawal.",
	},
	{
		id: "ce-aml-6",
		courseId: "ce-pmla-aml-cscrf",
		chapter: 1,
		chapterTitle: "PMLA 2002 & FIU-IND",
		topic: "Record Retention Period",
		question:
			"For how long must SEBI-regulated intermediaries retain client KYC, transaction logs, and suitability records under PMLA 2002?",
		options: [
			"1 year from transaction date",
			"2 years from onboarding",
			"5 years from the date of transaction or cessation of the business relationship (longer where SEBI mandates)",
			"6 months after account closure",
		],
		correctIndex: 2,
		explanation:
			"PMLA requires at least 5 years retention post-transaction/relationship cessation (and SEBI/IA regulations mandate preserving advisory records for at least 5 years).",
	},

	// 4. Fiduciary Ethics & Client Suitability (ce-fiduciary-ethics-practice)
	{
		id: "ce-eth-1",
		courseId: "ce-fiduciary-ethics-practice",
		chapter: 1,
		chapterTitle: "SEBI IA Reg 17 Suitability",
		topic: "Suitability Documentation",
		question:
			"Before recommending a high-volatility PMS or AIF strategy to a 62-year-old retiree seeking monthly income, what does SEBI (IA) Regulation 17 strictly require?",
		options: [
			"Only verbal consent over WhatsApp",
			"A documented suitability assessment matching the product to the client's risk profile, investment horizon & liquidity needs",
			"A guaranteed return promise signed by the distributor",
			"No assessment if the client invests ₹50 lakh or more",
		],
		correctIndex: 1,
		explanation:
			"Regulation 17 mandates documented suitability alignment across risk tolerance, capacity for loss, horizon, and liquidity before any recommendation.",
	},
	{
		id: "ce-eth-2",
		courseId: "ce-fiduciary-ethics-practice",
		chapter: 2,
		chapterTitle: "Anti-Mis-Selling & Rebates",
		topic: "Deterministic Profit Claims",
		question:
			"Which client statement violates both SEBI advisory conduct standards and FintekPro FASP-AI v1.0 policy?",
		options: [
			"'Historical 10-year category returns do not guarantee future performance.'",
			"'This smart SIP routing reduces portfolio stock overlap without guaranteeing higher returns.'",
			"'This equity strategy is guaranteed to deliver 18% annual profit with zero downside.'",
			"'Please review the risk disclosure and expense ratio before confirming.'",
		],
		correctIndex: 2,
		explanation:
			"Promising guaranteed returns or deterministic profits on market-linked securities is strictly prohibited by SEBI and FintekPro compliance rules.",
	},
	{
		id: "ce-eth-3",
		courseId: "ce-fiduciary-ethics-practice",
		chapter: 2,
		chapterTitle: "Anti-Mis-Selling & Rebates",
		topic: "Insurance Rebating §41",
		question:
			"Offering to share 20% of your first-year life insurance commission in cash with a client to close a policy sale violates:",
		options: [
			"Nothing — it is standard negotiation",
			"Section 41 of the Insurance Act, 1938 (strict prohibition of rebates)",
			"Only company HR policy",
			"Section 80C of the Income-tax Act",
		],
		correctIndex: 1,
		explanation:
			"Section 41 prohibits offering or receiving any rebate of commission or premium as an inducement to take out or renew an insurance policy.",
	},
	{
		id: "ce-eth-4",
		courseId: "ce-fiduciary-ethics-practice",
		chapter: 3,
		chapterTitle: "CFA® SER & Conflict Disclosure",
		topic: "Material Non-Public Information",
		question:
			"While dining with a CFO friend, a research analyst hears unannounced quarterly revenue will miss consensus by 30%. What is the ONLY compliant action?",
		options: [
			"Issue an immediate 'Sell' note citing 'channel checks'",
			"Buy put options in a spouse's demat account",
			"Do NOT act or cause others to act on material non-public information (MNPI); report to compliance if needed",
			"Share the tip privately with top 5 HNI clients",
		],
		correctIndex: 2,
		explanation:
			"Both SEBI (PIT) Regulations and CFA® Standard II(A) prohibit trading on or tipping material non-public information.",
	},
	{
		id: "ce-eth-5",
		courseId: "ce-fiduciary-ethics-practice",
		chapter: 3,
		chapterTitle: "CFA® SER & Conflict Disclosure",
		topic: "Client Priority & Front-Running",
		question:
			"A portfolio manager learns an institutional client is placing a ₹100 crore buy order in a mid-cap stock tomorrow. Buying the stock in a personal account today is:",
		options: [
			"Permissible smart research",
			"Illegal front-running violating fiduciary duty and SEBI PFUTP Regulations",
			"Allowed if quantity is under ₹10 lakh",
			"Allowed only in derivatives",
		],
		correctIndex: 1,
		explanation:
			"Front-running client orders breaches fiduciary duty, CFA® Standard VI(B) Priority of Transactions, and SEBI PFUTP Regulations.",
	},
	{
		id: "ce-eth-6",
		courseId: "ce-fiduciary-ethics-practice",
		chapter: 4,
		chapterTitle: "AI Decision Support Governance",
		topic: "Human-in-the-Loop Advisory",
		question:
			"Under responsible AI wealth-advisory governance (FASP-AI v1.0), when an AI portfolio engine produces a low-confidence recommendation, what must happen?",
		options: [
			"Autonomously execute the trade immediately to avoid market drift",
			"Suppress disclaimers so the client approves faster",
			"Downgrade the recommendation, display risk disclosures, and escalate to a human RIA/CA advisor",
			"Randomly pick an alternative aggressive fund",
		],
		correctIndex: 2,
		explanation:
			"AI serves strictly as a Decision Support System — never autonomous execution — and low-confidence outputs must escalate to human advisor review with mandatory disclosures.",
	},
];
