/**
 * FintekPro Academy — Original MCQ Question Bank (Wave 6 Expansion)
 *
 * 100% original, FintekPro-authored exam-prep questions across 17 new courses:
 * - Corporate Governance & Forensics: IICA Independent Director, CFE®, Indian Forensic Audit (FAFD)
 * - Trade Finance & Global Treasury: CDCS®/CSDG®, Indian EXIM/FEMA, AFP CTP®
 * - Real Estate & Infrastructure: MahaRERA/State RERA Agent Licensing, Infra Project Finance (PPP/HAM)
 * - Climate & Carbon: GARP SCR®, Indian CCTS Carbon Markets
 * - Cross-Border GCC & NRI: CISI (UK/UAE DIFC/ADGM), US Enrolled Agent (IRS SEE), FINRA SIE & Series 65
 * - Venture Capital & M&A: Startup Valuation/Cap Tables/ESOPs, India M&A/PE/LBO (SEBI SAST & CCI)
 * - AI & BI Tools for Finance: Python/SQL/GenAI for Finance, Financial Excel & Power BI CFO MIS
 *
 * Trademark Compliance (BRAND-POLICY v1.0):
 * Original instructional items only; zero reproduction of official IICA, ACFE, LIBF, AFP, RERA,
 * GARP, CISI, IRS, or FINRA exam items.
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const ACADEMY_WAVE6_QUESTION_BANK: NismPracticeQuestion[] = [
	// =========================================================================
	// GOVERNANCE & FORENSICS: IICA INDEPENDENT DIRECTOR, CFE®, FAFD INDIA
	// =========================================================================
	{
		id: "iica-id-101",
		courseId: "iica-independent-director",
		chapter: 1,
		chapterTitle: "Companies Act 2013 (§149 & Schedule IV)",
		topic: "Independent Director Tenure Limit",
		question:
			"Under Section 149(10)–(11) of the Companies Act, 2013, what is the maximum number of consecutive terms an Independent Director can serve on a company's Board before a mandatory 3-year cooling-off period applies?",
		options: [
			"1 term of 3 years",
			"2 consecutive terms of up to 5 years each (total 10 years), with the second term requiring a Special Resolution",
			"Unlimited consecutive terms",
			"3 terms of 5 years each",
		],
		correctIndex: 1,
		explanation:
			"An Independent Director may serve up to 2 consecutive terms of up to 5 years each (re-appointment for the 2nd term requires Special Resolution), followed by a 3-year cooling-off period.",
	},
	{
		id: "iica-id-102",
		courseId: "iica-independent-director",
		chapter: 2,
		chapterTitle: "Board Committees (Audit & NRC)",
		topic: "Audit Committee Composition (§177 & LODR Reg 18)",
		question:
			"Under SEBI (LODR) Regulation 18, what is the minimum composition requirement for a listed company's Audit Committee?",
		options: [
			"At least 3 directors, with at least TWO-THIRDS (2/3) being Independent Directors, and the Chairperson must be an Independent Director",
			"Only Executive Directors",
			"At least 2 directors with 1 Independent Director",
			"Only the CFO and Statutory Auditor",
		],
		correctIndex: 0,
		explanation:
			"LODR Reg 18 mandates minimum 3 directors with ≥2/3 Independent Directors (all financially literate, at least 1 with accounting/financial management expertise) chaired by an Independent Director.",
	},
	{
		id: "iica-id-103",
		courseId: "iica-independent-director",
		chapter: 3,
		chapterTitle: "SEBI LODR Directorship Caps & Quorum",
		topic: "Maximum Listed Company Directorships (Reg 17A)",
		question:
			"Under SEBI (LODR) Regulation 17A, a person CANNOT serve as an Independent Director in more than how many listed entities (and how many if they are also a Whole-Time Director / MD in any listed entity)?",
		options: [
			"10 listed entities (5 if WTD)",
			"7 listed entities (and maximum 3 listed entities if serving as a Whole-Time Director/MD in any listed company)",
			"20 listed entities",
			"3 listed entities uniformly",
		],
		correctIndex: 1,
		explanation:
			"LODR Reg 17A caps Independent Directorships at 7 listed companies (reduced to 3 if the person is a Whole-Time Director/MD in any listed entity).",
	},
	{
		id: "iica-id-104",
		courseId: "iica-independent-director",
		chapter: 4,
		chapterTitle: "Related Party Transactions (RPTs)",
		topic: "Material RPT Approval (LODR Reg 23)",
		question:
			"Under SEBI (LODR) Regulation 23, who is permitted to vote on a Audit Committee approval of a Related Party Transaction (RPT), and what is the materiality threshold?",
		options: [
			"Only Independent Directors on the Audit Committee may approve RPTs; Material RPT = ₹1,000 Cr or 10% of annual consolidated turnover (whichever is lower)",
			"Only Promoter Directors vote",
			"Any transaction above ₹1 lakh requires NCLT approval",
			"Only CFO approval is needed",
		],
		correctIndex: 0,
		explanation:
			"LODR Reg 23 empowers ONLY Independent Directors on the Audit Committee to approve RPTs, and material RPTs (lower of ₹1,000 Cr or 10% consolidated turnover) require prior shareholder approval with related parties abstaining.",
	},
	{
		id: "iica-id-105",
		courseId: "iica-independent-director",
		chapter: 5,
		chapterTitle: "Fiduciary Duties & Liability Shield (§149(12))",
		topic: "Independent Director Liability Protection",
		question:
			"Under Section 149(12) of the Companies Act, 2013, an Independent Director is held liable ONLY in respect of such acts of omission or commission by a company which occurred:",
		options: [
			"At any time, even without their knowledge",
			"With their knowledge attributable through Board processes, and with their consent or connivance, or where they had not acted diligently",
			"Only for tax defaults",
			"Never under any circumstances",
		],
		correctIndex: 1,
		explanation:
			"Section 149(12) shields Independent Directors from vicarious strict liability unless the act occurred with their knowledge (via Board processes), consent/connivance, or lack of diligence.",
	},
	{
		id: "iica-id-106",
		courseId: "iica-independent-director",
		chapter: 6,
		chapterTitle: "Separate Meeting & IICA Proficiency Test",
		topic: "IICA Proficiency Pass Mark",
		question:
			"What is the minimum passing score required in the IICA Online Proficiency Self-Assessment Test for individuals empaneling in the MCA Independent Directors' Databank?",
		options: ["35%", "50% (reduced from earlier 60%)", "75%", "80%"],
		correctIndex: 1,
		explanation:
			"MCA amended the Rules to set the IICA Online Proficiency Self-Assessment passing threshold at 50% (with unlimited attempts within 2 years of databank inclusion).",
	},

	{
		id: "cfe-fr-101",
		courseId: "cfe-fraud-examiner",
		chapter: 1,
		chapterTitle: "Fraud Prevention & Deterrence (Cressey's Fraud Triangle)",
		topic: "Three Elements of the Fraud Triangle",
		question:
			"According to Donald Cressey's classic Fraud Triangle model, which three elements are typically present when occupational fraud occurs?",
		options: [
			"Motive, Weapon, and Alibi",
			"Perceived Pressure (unshareable financial need), Perceived Opportunity (weak internal controls), and Rationalization",
			"High Salary, Strong Controls, and External Audit",
			"Technology, Leverage, and Regulation",
		],
		correctIndex: 1,
		explanation:
			"Cressey's Fraud Triangle consists of Pressure, Opportunity (the element management can most directly eliminate via strong controls), and Rationalization.",
	},
	{
		id: "cfe-fr-102",
		courseId: "cfe-fraud-examiner",
		chapter: 2,
		chapterTitle: "Financial Transactions & Fraud Schemes",
		topic: "Skimming vs Cash Larceny",
		question:
			"In the ACFE Fraud Tree, what is the critical difference between 'Skimming' and 'Cash Larceny'?",
		options: [
			"Skimming is stealing cash BEFORE it is recorded in the company's accounting system (off-book), whereas Cash Larceny is stealing cash AFTER it has been recorded (on-book)",
			"Cash Larceny happens only in banks",
			"Skimming involves cheque forgery only",
			"Both terms are identical",
		],
		correctIndex: 0,
		explanation:
			"Because skimming steals cash prior to book entry, it leaves no direct accounting audit trail — making analytical/inventory ratios and surprise counts vital to detect it.",
	},
	{
		id: "cfe-fr-103",
		courseId: "cfe-fraud-examiner",
		chapter: 3,
		chapterTitle: "Billing Schemes & Shell Companies",
		topic: "Shell Company Red Flags",
		question:
			"During a vendor master-file audit, which anomaly is the classic indicator of a fictitious Shell Company billing scheme?",
		options: [
			"Vendor invoices sequentially numbered (e.g., Inv #101, #102, #103), sharing an employee's residential address/bank account, and billing round-dollar amounts just below approval thresholds",
			"Vendor offering a 2% early payment discount",
			"Vendor registered for GST for 15 years",
			"Vendor shipping physical raw materials with weighbridge slips",
		],
		correctIndex: 0,
		explanation:
			"Matching vendor addresses/phones/bank accounts against the employee payroll master file is one of the highest-yield forensic data analytics tests.",
	},
	{
		id: "cfe-fr-104",
		courseId: "cfe-fraud-examiner",
		chapter: 4,
		chapterTitle: "Investigation & Admission-Seeking Interviews",
		topic: "Interview Sequence",
		question:
			"In a standard CFE fraud investigation, in what order should witnesses and the prime suspect be interviewed?",
		options: [
			"Interview the prime suspect FIRST to save time",
			"Work from the outside in: neutral third-party witnesses → corroborative witnesses → co-conspirators → prime suspect LAST (after documentary evidence is secured)",
			"Interview everyone together in one conference room",
			"Skip documentary review before interviewing the suspect",
		],
		correctIndex: 1,
		explanation:
			"Interviewing the prime suspect LAST prevents alerting them to destroy evidence and allows the examiner to confront inconsistencies with airtight documentation.",
	},
	{
		id: "cfe-fr-105",
		courseId: "cfe-fraud-examiner",
		chapter: 5,
		chapterTitle: "Financial Statement Fraud (Beneish M-Score)",
		topic: "Improper Revenue & Channel Stuffing",
		question:
			"A public company pushes massive unsolicited shipments to distributors on March 30 with secret side letters granting unconditional return rights in April. This financial statement fraud scheme is:",
		options: [
			"Channel Stuffing / Fictitious Timing Revenue Recognition",
			"Inventory obsolescence write-down",
			"Conservative provisioning",
			"Operating lease capitalization",
		],
		correctIndex: 0,
		explanation:
			"Channel stuffing with undisclosed right-of-return side letters inflates Q4 revenue and receivables artificially, reversing as sales returns in Q1.",
	},
	{
		id: "cfe-fr-106",
		courseId: "cfe-fraud-examiner",
		chapter: 6,
		chapterTitle: "Law & Chain of Custody",
		topic: "Digital Evidence Chain of Custody",
		question:
			"When imaging a suspect's corporate laptop for a forensic investigation, why must the examiner compute a cryptographic SHA-256 hash of the bit-stream forensic image immediately?",
		options: [
			"To compress the file size",
			"To mathematically prove in court that the forensic copy is an exact, unaltered bit-for-bit replica of the original evidence (integrity & admissibility)",
			"To delete browser history",
			"To bypass encryption",
		],
		correctIndex: 1,
		explanation:
			"Cryptographic hashing (SHA-256) combined with a documented Chain of Custody proves digital evidence integrity against tampering challenges in legal proceedings.",
	},

	{
		id: "fafd-in-101",
		courseId: "forensic-audit-india",
		chapter: 1,
		chapterTitle: "Forensic Data Analytics (Benford's Law)",
		topic: "First-Digit Distribution",
		question:
			"Under Benford's Law applied to natural accounting datasets (such as vendor invoices or expense claims), approximately what percentage of numbers should start with the leading digit '1' versus '9'?",
		options: [
			"11.1% for every digit 1 through 9",
			"~30.1% start with digit '1' versus only ~4.6% starting with digit '9'",
			"50% start with '9'",
			"Benford's Law applies only to phone numbers",
		],
		correctIndex: 1,
		explanation:
			"Benford's Law: P(d) = log10(1 + 1/d). Digit 1 occurs ~30.1% of the time and digit 9 only ~4.6%. Spikes in digits 4, 8, or 9 often signal human-fabricated invoices just below approval limits.",
	},
	{
		id: "fafd-in-102",
		courseId: "forensic-audit-india",
		chapter: 2,
		chapterTitle: "RBI Red Flagged Accounts (RFA) & Bank Forensic Audits",
		topic: "Diversion vs Siphoning of Funds",
		question:
			"Under RBI's Master Directions on Frauds, using a sanctioned short-term Working Capital Cash Credit limit to buy long-term real estate for a promoter's unrelated subsidiary is classified as:",
		options: [
			"Normal treasury optimization",
			"Diversion / Siphoning of Bank Funds (an Early Warning Signal triggering Red Flagged Account & Forensic Audit)",
			"Priority Sector Lending",
			"Hedging",
		],
		correctIndex: 1,
		explanation:
			"Deploying short-term working capital for unrelated long-term assets or routing funds to promoter entities outside stated sanction purpose is Diversion/Siphoning under RBI Fraud guidelines.",
	},
	{
		id: "fafd-in-103",
		courseId: "forensic-audit-india",
		chapter: 3,
		chapterTitle: "SFIO & Companies Act §447 Fraud",
		topic: "Serious Fraud Investigation Office (SFIO §211)",
		question:
			"Once the Central Government assigns a corporate fraud investigation to the Serious Fraud Investigation Office (SFIO) under Section 212 of the Companies Act, 2013:",
		options: [
			"Parallel investigations by other agencies continue independently",
			"No other agency of Central or State Government can proceed with investigation for offences under the Companies Act, and existing files must be transferred to SFIO",
			"SFIO has no power of arrest",
			"Only civil fines up to ₹10,000 apply",
		],
		correctIndex: 1,
		explanation:
			"Section 212(2) grants SFIO exclusive jurisdiction over Companies Act offences once assigned, along with statutory powers of arrest for cognizable §447 fraud.",
	},
	{
		id: "fafd-in-104",
		courseId: "forensic-audit-india",
		chapter: 4,
		chapterTitle: "GST Circular Trading & Fake Invoicing",
		topic: "Circular Trading Detection",
		question:
			"In an Indian bank forensic audit, how do forensic auditors typically unmask circular trading / accommodation bills among a ring of shell companies?",
		options: [
			"Checking only the letterhead logo",
			"Cross-verifying E-Way bills, FASTag/lorry receipts, electricity consumption vs claimed production, and tracing same-day round-trip RTGS/NEFT fund flows",
			"Accepting management representation letters at face value",
			"Checking only annual dividend payout",
		],
		correctIndex: 1,
		explanation:
			"Fake invoices lack physical goods movement (missing/duplicate E-Way bills, impossible vehicle tonnage, zero power consumption) and show rapid circular RTGS fund loops.",
	},
	{
		id: "fafd-in-105",
		courseId: "forensic-audit-india",
		chapter: 5,
		chapterTitle: "Financial Shenanigans & CWIP Inflation",
		topic: "Capitalizing Routine Expenses",
		question:
			"If a struggling infrastructure company improperly capitalizes ₹80 Cr of routine operating repairs into Capital Work-in-Progress (CWIP) instead of expensing it, what is the immediate distortion?",
		options: [
			"EBITDA and Net Profit are artificially overstated, and Operating Cash Flow (CFO) is inflated (with offsetting Investing Cash outflow)",
			"Net Profit is understated",
			"Total Assets decrease",
			"Zero impact on EBITDA",
		],
		correctIndex: 0,
		explanation:
			"Improperly capitalizing operating expenses boosts EBITDA, Net Income, and CFO (shifting the outflow into CapEx under CFI), a classic WorldCom-style accounting fraud.",
	},
	{
		id: "fafd-in-106",
		courseId: "forensic-audit-india",
		chapter: 6,
		chapterTitle: "ICAI Forensic Accounting & Investigation Standards (FAIS)",
		topic: "FAIS Mandatory Scope",
		question:
			"What is the primary distinction between a Statutory Financial Audit and a Forensic Accounting & Investigation engagement under ICAI FAIS?",
		options: [
			"Statutory audit gives reasonable assurance via sampling on 'true and fair' presentation; Forensic engagement assumes potential fraud/dispute, examines 100% of targeted populations, and gathers legally admissible evidence",
			"Both have identical scope",
			"Forensic auditors replace the statutory auditor",
			"Forensic reports cannot be presented to courts",
		],
		correctIndex: 0,
		explanation:
			"FAIS governs evidence-driven forensic engagements aimed at establishing facts, quantifying loss, and standing up to cross-examination in tribunals/courts.",
	},

	// =========================================================================
	// TRADE FINANCE & GLOBAL TREASURY: CDCS®, EXIM/FEMA, AFP CTP®
	// =========================================================================
	{
		id: "cdcs-tf-101",
		courseId: "cdcs-trade-finance",
		chapter: 1,
		chapterTitle: "UCP 600 Documentary Credits Core",
		topic: "5 Banking Days Document Examination (Art 14)",
		question:
			"Under UCP 600 Article 14(b), what is the MAXIMUM time an Issuing Bank or Confirming Bank has to examine presented shipping documents and determine whether they constitute a complying presentation?",
		options: [
			"2 calendar days",
			"A maximum of 5 banking days following the day of presentation",
			"10 business days",
			"15 calendar days",
		],
		correctIndex: 1,
		explanation:
			"UCP 600 Art 14(b) sets a strict outer limit of 5 banking days following the day of presentation (not shortened by expiry date); failure to send a single Art 16 refusal notice within 5 days precludes the bank from claiming discrepancies.",
	},
	{
		id: "cdcs-tf-102",
		courseId: "cdcs-trade-finance",
		chapter: 2,
		chapterTitle: "Incoterms® 2020 Rules",
		topic: "CIF vs CIP Insurance Coverage",
		question:
			"Under ICC Incoterms® 2020, what is the key difference in minimum default cargo insurance required from the seller under CIF versus CIP?",
		options: [
			"CIF requires minimum Institute Cargo Clauses (C) (basic cover), whereas CIP was upgraded in Incoterms 2020 to require maximum Institute Cargo Clauses (A) (All-Risks cover)",
			"Both require zero insurance",
			"CIF requires Clause (A) and CIP requires Clause (C)",
			"Buyer buys insurance under both CIF and CIP",
		],
		correctIndex: 0,
		explanation:
			"Incoterms® 2020 upgraded CIP (multimodal) to ICC (A) All-Risks minimum cover, while keeping CIF (sea/inland waterway commodities) at ICC (C).",
	},
	{
		id: "cdcs-tf-103",
		courseId: "cdcs-trade-finance",
		chapter: 3,
		chapterTitle: "Confirmed vs Unconfirmed LC & Transferable LC",
		topic: "Role of Confirming Bank",
		question:
			"Why does an Indian exporter selling to a buyer in a high-country-risk market request a 'Confirmed Irrevocable Letter of Credit' from a Tier-1 bank in India?",
		options: [
			"To avoid shipping goods",
			"Because the Confirming Bank adds its own independent, definite payment undertaking on top of the Issuing Bank, mitigating both Issuing Bank credit risk and foreign sovereign/country risk",
			"To waive customs clearance",
			"To double the invoice value",
		],
		correctIndex: 1,
		explanation:
			"Confirmation protects the beneficiary against default or FX moratorium by the foreign Issuing Bank/country upon making a complying presentation.",
	},
	{
		id: "cdcs-tf-104",
		courseId: "cdcs-trade-finance",
		chapter: 4,
		chapterTitle: "Transport Documents & Bills of Lading",
		topic: "Clean On-Board Bill of Lading (Art 27)",
		question:
			"Under UCP 600 Article 27, a bank will accept ONLY a 'Clean' transport document. What makes a Bill of Lading 'Clean'?",
		options: [
			"It is printed on white paper with no coffee stains",
			"It bears NO clause or notation expressly declaring a defective condition of the goods or their packaging",
			"The word 'Clean' is stamped in red ink",
			"Freight is marked 'Freight Collect'",
		],
		correctIndex: 1,
		explanation:
			"A clean transport document has no super-imposed claused notation declaring damaged goods/packaging (the word 'clean' itself need not appear).",
	},
	{
		id: "cdcs-tf-105",
		courseId: "cdcs-trade-finance",
		chapter: 5,
		chapterTitle: "URDG 758 Demand Guarantees & ISP98",
		topic: "Extend-or-Pay Demand",
		question:
			"Under ICC URDG 758 governing Demand Bank Guarantees, when a beneficiary submits a complying 'Extend-or-Pay' demand, the guarantor bank may suspend payment for up to how many calendar days while seeking the applicant's instruction to extend?",
		options: ["5 days", "Up to 30 calendar days following receipt of the demand", "90 days", "Zero days"],
		correctIndex: 1,
		explanation:
			"URDG 758 Article 23 permits suspending payment on an extend-or-pay demand for up to 30 calendar days; if the extension is not granted, the bank must pay.",
	},
	{
		id: "cdcs-tf-106",
		courseId: "cdcs-trade-finance",
		chapter: 6,
		chapterTitle: "ISBP 821 & Discrepancy Handling",
		topic: "21-Day Presentation Rule (Art 14c)",
		question:
			"Unless the LC specifies a different period, within how many calendar days after the date of shipment must an original transport document be presented under UCP 600 Article 14(c) (not later than LC expiry)?",
		options: ["7 calendar days", "14 calendar days", "21 calendar days", "30 calendar days"],
		correctIndex: 2,
		explanation:
			"UCP 600 Art 14(c) sets a default 21-calendar-day presentation window after shipment date (stale B/L rule), always subject to the LC expiry date.",
	},

	{
		id: "exim-fema-101",
		courseId: "exim-fema-india",
		chapter: 1,
		chapterTitle: "FEMA Export Realization & EDPMS",
		topic: "Export Proceeds Realization Period",
		question:
			"Under RBI's FEMA Master Direction on Export of Goods and Services, within how many months from the date of export must an Indian exporter normally realize and repatriate full export proceeds into India?",
		options: ["3 months", "9 months from date of export (15 months for goods exported to a warehouse outside India)", "24 months", "36 months"],
		correctIndex: 1,
		explanation:
			"Standard FEMA realization window is 9 months from date of export; AD-Category I banks track closure of every Shipping Bill on RBI's EDPMS (Export Data Processing and Monitoring System).",
	},
	{
		id: "exim-fema-102",
		courseId: "exim-fema-india",
		chapter: 2,
		chapterTitle: "IDPMS & Import Settlement Rules",
		topic: "Bill of Entry Matching on IDPMS",
		question:
			"What is the primary purpose of RBI's IDPMS (Import Data Processing and Monitoring System) operated by AD-Category I banks?",
		options: [
			"Collecting domestic GST",
			"Tracking every import remittance against actual Customs Bill of Entry (BoE) submission to prevent fake import remittances and illegal forex outflow",
			"Issuing passports",
			"Setting Nifty futures margins",
		],
		correctIndex: 1,
		explanation:
			"IDPMS matches outward import payments with physical customs-cleared Bills of Entry; overdue unmatched entries flag caution-listing risks.",
	},
	{
		id: "exim-fema-103",
		courseId: "exim-fema-india",
		chapter: 3,
		chapterTitle: "Export Credit (EPC / PCFC)",
		topic: "Packing Credit in Foreign Currency (PCFC)",
		question:
			"Why do Indian exporters with natural USD/EUR receivables frequently prefer Packing Credit in Foreign Currency (PCFC) over INR Export Packing Credit?",
		options: [
			"PCFC carries internationally linked lower benchmark interest rates (SOFR/EURIBOR + spread) and provides a natural FX hedge against export receivables",
			"PCFC never needs to be repaid",
			"PCFC is available only for domestic retail sales",
			"PCFC carries a 25% fixed interest rate",
		],
		correctIndex: 0,
		explanation:
			"PCFC funds pre-shipment working capital in foreign currency at lower global rates and is liquidated directly from export bill realization, creating a natural hedge.",
	},
	{
		id: "exim-fema-104",
		courseId: "exim-fema-india",
		chapter: 4,
		chapterTitle: "Trade Credit (Buyer's Credit & Supplier's Credit)",
		topic: "RBI Trade Credit Maturity Cap",
		question:
			"Under RBI's External Commercial Borrowings (ECB) & Trade Credit guidelines, what is the maximum permissible period for Trade Credit (Buyer's/Supplier's Credit) for importing NON-CAPITAL goods versus CAPITAL goods?",
		options: [
			"Up to 1 year (or operating cycle, whichever is less) for non-capital goods; up to 3 years for capital goods",
			"10 years for all goods",
			"30 days strictly",
			"5 years for raw materials",
		],
		correctIndex: 0,
		explanation:
			"RBI caps Trade Credit at up to 1 year / operating cycle for non-capital goods (up to 3 years for capital goods) under the automatic route.",
	},
	{
		id: "exim-fema-105",
		courseId: "exim-fema-india",
		chapter: 5,
		chapterTitle: "Merchanting Trade Transactions (MTT)",
		topic: "MTT Leg Completion Limit",
		question:
			"In a Merchanting Trade Transaction (where an Indian intermediary buys goods from Country A and ships directly to Country B without goods entering India), what is RBI's maximum total period for completing the entire MTT cycle?",
		options: ["3 months", "9 months (with maximum 4 months outlay of foreign exchange)", "24 months", "36 months"],
		correctIndex: 1,
		explanation:
			"RBI MTT guidelines cap total transaction completion at 9 months and forex outlay (time between import payment and export receipt) at 4 months.",
	},
	{
		id: "exim-fema-106",
		courseId: "exim-fema-india",
		chapter: 6,
		chapterTitle: "EEFC Accounts & FEMA Compounding",
		topic: "EEFC Monthly Conversion Rule",
		question:
			"What is the mandatory RBI rule regarding balances credited to an exporter's Exchange Earners' Foreign Currency (EEFC) account?",
		options: [
			"Balances can be held in USD permanently forever",
			"Sum total of accruals during a calendar month must be converted into INR on or before the last day of the SUCCEEDING calendar month (after meeting approved FX commitments)",
			"EEFC accounts earn 10% fixed USD interest",
			"EEFC accounts are only for NRIs",
		],
		correctIndex: 1,
		explanation:
			"EEFC accounts are non-interest-bearing current accounts; net monthly accruals must be converted to INR by the end of the following calendar month.",
	},

	{
		id: "afp-ctp-101",
		courseId: "afp-ctp-global",
		chapter: 1,
		chapterTitle: "Global Liquidity & Cash Pooling",
		topic: "Zero-Balance Account (ZBA) vs Notional Pooling",
		question:
			"In multinational corporate treasury, how does Notional Cash Pooling differ from Physical Cash Concentration (ZBA Sweeps)?",
		options: [
			"Notional pooling physically wires cash into one master account daily",
			"Notional pooling offsets debit and credit balances across group subsidiaries purely for interest calculation WITHOUT physically moving cash (avoiding intercompany loans/withholding tax)",
			"ZBA leaves cash untouched in subsidiary accounts",
			"Notional pooling is banned in all countries",
		],
		correctIndex: 1,
		explanation:
			"Physical sweeping creates intercompany loans and potential withholding tax; notional pooling calculates net interest across accounts without physical fund commingling.",
	},
	{
		id: "afp-ctp-102",
		courseId: "afp-ctp-global",
		chapter: 2,
		chapterTitle: "Working Capital & Trade Discount Math",
		topic: "Annualized Cost of Foregoing '2/10 Net 30'",
		question:
			"A supplier offers trade credit terms of '2/10, Net 30' (2% discount if paid on Day 10, else full amount on Day 30). What is the approximate annualized simple cost of NOT taking the cash discount (365-day year)?",
		options: ["12.0%", "24.0%", "37.24%", "2.0%"],
		correctIndex: 2,
		explanation:
			"Cost = [2 / (100 − 2)] × [365 / (30 − 10)] = (2/98) × 18.25 = 37.24% p.a. — far costlier than drawing an 8%–10% bank credit line!",
	},
	{
		id: "afp-ctp-103",
		courseId: "afp-ctp-global",
		chapter: 3,
		chapterTitle: "Corporate FX Risk Exposure",
		topic: "Transaction vs Translation vs Economic Exposure",
		question:
			"An Indian IT services exporter bills US clients in USD on 60-day credit terms. The immediate risk that USD/INR falls before the existing $10M receivable is collected in 60 days is:",
		options: ["Translation Exposure", "Transaction Exposure (contractual cash-flow risk)", "Sovereign default risk", "Basis risk only"],
		correctIndex: 1,
		explanation:
			"Transaction exposure arises on booked contractual foreign-currency receivables/payables; Translation exposure is balance-sheet consolidation; Economic exposure is long-term competitive cash-flow impact.",
	},
	{
		id: "afp-ctp-104",
		courseId: "afp-ctp-global",
		chapter: 4,
		chapterTitle: "Short-Term Investment Policy (SLY)",
		topic: "Treasury Investment Priority Hierarchy",
		question:
			"In a corporate treasury's Short-Term Investment Policy Statement, what is the universally mandated priority order ('SLY') for investing surplus operating cash?",
		options: [
			"Yield → Liquidity → Safety",
			"Safety of Principal → Liquidity → Yield",
			"Liquidity → Yield → Leverage",
			"Equity Growth → Yield → Safety",
		],
		correctIndex: 1,
		explanation:
			"Corporate treasurers prioritize Safety first, Liquidity second, and Yield third — surplus cash is working capital, not speculative risk capital.",
	},
	{
		id: "afp-ctp-105",
		courseId: "afp-ctp-global",
		chapter: 5,
		chapterTitle: "Payment Rails & ISO 20022",
		topic: "ISO 20022 Rich Structured Data",
		question:
			"Why have SWIFT, RBI (RTGS/NEFT), and global central banks migrated payment messaging from legacy MT formats to ISO 20022 (MX XML)?",
		options: [
			"To carry rich, structured remittance, LEI, and party data enabling higher Straight-Through Processing (STP) and far more accurate AML/sanctions screening",
			"To slow down cross-border settlement",
			"To eliminate bank account numbers",
			"To remove compliance checks",
		],
		correctIndex: 0,
		explanation:
			"ISO 20022's structured XML schema reduces false-positive AML hits and automates corporate ERP invoice reconciliation (STP).",
	},
	{
		id: "afp-ctp-106",
		courseId: "afp-ctp-global",
		chapter: 6,
		chapterTitle: "Bank Relationship Management & Wallet Share",
		topic: "RAROC & Ancillary Fee Business",
		question:
			"Why do corporate treasurers allocate FX, cash management, and trade-finance fee business alongside revolving credit facilities to core relationship banks?",
		options: [
			"To help relationship banks meet their internal RAROC (Risk-Adjusted Return on Capital) hurdle on low-margin revolving credit lines, securing committed liquidity during downturns",
			"Because banks refuse cash management fees",
			"To increase borrowing spreads",
			"To violate antitrust rules",
		],
		correctIndex: 0,
		explanation:
			"Undrawn credit revolvers consume bank regulatory capital at thin commitment fees; sharing ancillary treasury wallet sustains bank RAROC and strengthens credit commitment.",
	},

	// =========================================================================
	// REAL ESTATE (RERA) & INFRASTRUCTURE PROJECT FINANCE
	// =========================================================================
	{
		id: "rera-ag-101",
		courseId: "rera-agent-cert",
		chapter: 1,
		chapterTitle: "RERA Act 2016 Core Protections",
		topic: "Mandatory 70% Escrow Account (§4(2)(l)(D))",
		question:
			"Under Section 4(2)(l)(D) of the Real Estate (Regulation and Development) Act, 2016 (RERA), what percentage of amounts realized from homebuyers (allottees) must a promoter deposit into a separate scheduled bank account strictly for land and construction costs of that project?",
		options: ["30%", "50%", "70%", "100%"],
		correctIndex: 2,
		explanation:
			"RERA mandates depositing 70% of buyer collections into a dedicated project account, withdrawable only in proportion to construction completion certified by an Engineer, Architect, and CA.",
	},
	{
		id: "rera-ag-102",
		courseId: "rera-agent-cert",
		chapter: 2,
		chapterTitle: "Carpet Area vs Super Built-Up Area",
		topic: "RERA Standardized Carpet Area (§2(k))",
		question:
			"Under RERA 2016, developers and real estate agents are legally required to quote and sell residential apartments strictly on the basis of:",
		options: [
			"Super Built-Up Area (including arbitrary loading factors)",
			"RERA Carpet Area (net usable floor area of the apartment including internal partition walls, excluding external walls, balconies, and common shafts)",
			"Plot area only",
			"Verbal square-foot estimates",
		],
		correctIndex: 1,
		explanation:
			"RERA abolished opaque 'Super Built-Up' selling by standardizing Carpet Area under §2(k) across all Indian states.",
	},
	{
		id: "rera-ag-103",
		courseId: "rera-agent-cert",
		chapter: 3,
		chapterTitle: "Advance Booking Cap & Structural Defect Liability",
		topic: "10% Booking Cap Before Agreement for Sale (§13)",
		question:
			"Under Section 13 of RERA 2016, what is the maximum advance booking amount a promoter can accept from a homebuyer BEFORE executing and registering a formal Agreement for Sale?",
		options: ["5% of apartment cost", "10% of the cost of the apartment/plot", "25% of apartment cost", "50% of apartment cost"],
		correctIndex: 1,
		explanation:
			"Section 13 prohibits collecting more than 10% of the total consideration without first executing and registering a written Agreement for Sale.",
	},
	{
		id: "rera-ag-104",
		courseId: "rera-agent-cert",
		chapter: 4,
		chapterTitle: "5-Year Structural Defect Liability (§14(3))",
		topic: "Promoter Post-Possession Liability",
		question:
			"Under Section 14(3) of RERA 2016, for how many years after handing over possession is the promoter legally liable to rectify structural defects or workmanship defects free of cost within 30 days of notice?",
		options: ["1 year", "2 years", "5 years from the date of handing over possession", "10 years"],
		correctIndex: 2,
		explanation:
			"RERA mandates a 5-year structural/workmanship defect liability period; failure to rectify within 30 days entitles allottees to statutory compensation.",
	},
	{
		id: "rera-ag-105",
		courseId: "rera-agent-cert",
		chapter: 5,
		chapterTitle: "Real Estate Agent Registration & MahaRERA Rules",
		topic: "Unregistered Project Prohibition (§9 & §10)",
		question:
			"Under Section 10 of RERA 2016, what is the strict statutory obligation of a RERA-registered Real Estate Agent regarding advertising and brokering?",
		options: [
			"Agents may market pre-launch unregistered projects informally",
			"Agents CANNOT facilitate the sale/purchase of any RERA-applicable project that is NOT registered with RERA, and must quote both Project and Agent RERA registration numbers in all ads",
			"Agents may promise assured rental returns verbally",
			"Agents need not maintain transaction books",
		],
		correctIndex: 1,
		explanation:
			"Facilitating unregistered projects or making false representations attracts daily penalties up to ₹10,000/day (capped at 5% of unit cost) and cancellation of RERA Agent registration.",
	},
	{
		id: "rera-ag-106",
		courseId: "rera-agent-cert",
		chapter: 6,
		chapterTitle: "RERA Applicability Thresholds (§3)",
		topic: "Project Registration Threshold",
		question:
			"Under Section 3(2) of RERA 2016, registration with RERA is MANDATORY for any new real estate project where the area of land proposed to be developed exceeds ______ OR the number of apartments proposed exceeds ______:",
		options: [
			"500 square meters OR 8 apartments (inclusive of all phases)",
			"5,000 square meters OR 100 apartments",
			"1 acre strictly",
			"50 apartments strictly",
		],
		correctIndex: 0,
		explanation:
			"Any project exceeding 500 sq. meters of land OR 8 units (all phases combined) requires mandatory prior RERA registration before marketing or booking.",
	},

	{
		id: "infra-pf-101",
		courseId: "infra-project-finance",
		chapter: 1,
		chapterTitle: "Non-Recourse Project Finance & SPVs",
		topic: "Ring-Fenced SPV Structure",
		question:
			"What is the defining feature of Non-Recourse / Limited-Recourse Infrastructure Project Finance compared to standard Corporate Finance?",
		options: [
			"Lenders rely primarily on the sponsor's corporate balance sheet",
			"Lenders finance a ring-fenced Special Purpose Vehicle (SPV) and look strictly to the project's Ring-Fenced Cash Flows Available for Debt Service (CFADS) and project assets for repayment",
			"Zero due diligence is required",
			"Debt-to-equity is capped at 10%",
		],
		correctIndex: 1,
		explanation:
			"Project finance isolates project risk inside a dedicated SPV; debt sizing depends entirely on predictable contractual CFADS (PPAs, NHAI annuities, toll concessions).",
	},
	{
		id: "infra-pf-102",
		courseId: "infra-project-finance",
		chapter: 2,
		chapterTitle: "Debt Sizing Metrics (DSCR, LLCR, PLCR)",
		topic: "Loan Life Coverage Ratio (LLCR)",
		question:
			"In an infrastructure project finance model, how is the Loan Life Coverage Ratio (LLCR) calculated?",
		options: [
			"Annual Revenue / Total Equity",
			"NPV of CFADS over the remaining scheduled DEBT TENOR (discounted at cost of debt) divided by Outstanding Debt balance",
			"Total Project Cost / Equity",
			"EBITDA / Depreciation",
		],
		correctIndex: 1,
		explanation:
			"LLCR = PV(CFADS over Loan Life) / Debt Outstanding; PLCR (Project Life Coverage Ratio) uses PV(CFADS over entire Concession Life) / Debt, capturing the post-debt 'tail'.",
	},
	{
		id: "infra-pf-103",
		courseId: "infra-project-finance",
		chapter: 3,
		chapterTitle: "Indian Highway PPP Models (BOT vs HAM vs TOT)",
		topic: "Hybrid Annuity Model (HAM) Structure",
		question:
			"Under NHAI's Hybrid Annuity Model (HAM) for Indian national highways, how is project cost funded during construction, and who bears Traffic/Toll Revenue risk?",
		options: [
			"40% funded by NHAI as milestone construction grants + 60% raised by developer (repaid via semi-annual inflation-indexed annuities over 15 yrs); NHAI bears Traffic/Toll risk",
			"100% funded by developer bearing full traffic risk",
			"100% funded by toll collections during construction",
			"Developer collects tolls for 99 years",
		],
		correctIndex: 0,
		explanation:
			"HAM de-risks private developers by removing traffic/toll demand risk (borne by NHAI) and providing 40% construction grant + 60% sovereign-backed annuities.",
	},
	{
		id: "infra-pf-104",
		courseId: "infra-project-finance",
		chapter: 4,
		chapterTitle: "Cash Flow Waterfall & DSRA",
		topic: "Debt Service Reserve Account (DSRA)",
		question:
			"In a project SPV's Trust & Retention Account (TRA) cash waterfall, why do lenders mandate funding a 6-month Debt Service Reserve Account (DSRA) BEFORE any equity dividends can be distributed?",
		options: [
			"To pay bonus fees to contractors",
			"To provide an immediate liquidity cushion covering 1–2 quarters of principal + interest during temporary operational outages or off-taker payment delays",
			"To avoid income tax",
			"To buy equity shares",
		],
		correctIndex: 1,
		explanation:
			"TRA waterfall priority: Statutory Dues → O&M → Senior Debt Interest/Principal → DSRA/MMRA top-up → Cash Sweep → Restricted Equity Distribution (only if DSCR lock-up covenants pass).",
	},
	{
		id: "infra-pf-105",
		courseId: "infra-project-finance",
		chapter: 5,
		chapterTitle: "Renewable Energy Finance (P50 vs P90)",
		topic: "Lender P90 Sizing Case",
		question:
			"When sizing senior debt for a 300 MW solar/wind power project in Rajasthan, why do project lenders size debt using the 'P90' generation forecast rather than 'P50'?",
		options: [
			"P90 is a conservative downside generation level expected to be exceeded 90% of the time, ensuring debt remains serviceable even in low-wind/low-irradiance years",
			"P90 predicts 90% higher output than P50",
			"P50 is banned by MNRE",
			"P90 ignores degradation",
		],
		correctIndex: 0,
		explanation:
			"Equity investors model base returns on P50 (median), while debt lenders stress-test and size debt on P90 (90% probability of exceedance) to protect downside DSCR.",
	},
	{
		id: "infra-pf-106",
		courseId: "infra-project-finance",
		chapter: 6,
		chapterTitle: "InvIT Monetization & NaBFID",
		topic: "Role of NaBFID (2021 Act)",
		question:
			"What is the statutory mandate of NaBFID (National Bank for Financing Infrastructure and Development) established by Parliament in 2021?",
		options: [
			"Issuing retail credit cards",
			"Serving as India's premier Development Financial Institution (DFI) providing long-tenor non-recourse infrastructure debt, credit enhancement, and bond-market deepening",
			"Regulating mutual funds",
			"Managing sovereign gold reserves",
		],
		correctIndex: 1,
		explanation:
			"NaBFID addresses the asset-liability mismatch of commercial banks by supplying long-tenor (15–25 yr) infrastructure financing and takeout/credit-enhancement solutions.",
	},

	// =========================================================================
	// CLIMATE RISK (GARP SCR®) & INDIAN CARBON MARKETS (CCTS)
	// =========================================================================
	{
		id: "garp-scr-101",
		courseId: "garp-scr",
		chapter: 1,
		chapterTitle: "Physical vs Transition Climate Risks",
		topic: "Acute vs Chronic Physical Risk",
		question:
			"In GARP SCR® climate risk classification, rising sea levels threatening coastal ports over 30 years is a ______ physical risk, whereas a Category-5 cyclone flooding a factory tomorrow is an ______ physical risk:",
		options: [
			"Chronic; Acute",
			"Acute; Chronic",
			"Policy; Litigation",
			"Transition; Technology",
		],
		correctIndex: 0,
		explanation:
			"Physical climate risks split into Acute (event-driven extremes like cyclones, floods, heatwaves) and Chronic (longer-term shifts like sea-level rise, chronic drought).",
	},
	{
		id: "garp-scr-102",
		courseId: "garp-scr",
		chapter: 2,
		chapterTitle: "NGFS Climate Scenarios",
		topic: "Orderly vs Disorderly vs Hot House World",
		question:
			"In the Network for Greening the Financial System (NGFS) scenario matrix, which quadrant produces the HIGHEST sudden Transition Risk (abrupt carbon tax spikes and stranded coal/ICE assets)?",
		options: [
			"Orderly Transition (Net Zero 2050)",
			"Disorderly Transition (Delayed Transition — late, abrupt, divergent policy action after 2030)",
			"Hot House World (Current Policies — highest Physical Risk)",
			"Zero-policy baseline",
		],
		correctIndex: 1,
		explanation:
			"Orderly = smooth early action; Disorderly = delayed abrupt policy shocks (highest Transition Risk); Hot House World = failed mitigation (highest Physical Risk).",
	},
	{
		id: "garp-scr-103",
		courseId: "garp-scr",
		chapter: 3,
		chapterTitle: "ISSB S1 & S2 (TCFD 4 Pillars)",
		topic: "Four Core Pillars of TCFD / ISSB S2",
		question:
			"Both TCFD recommendations and IFRS S2 (Climate-related Disclosures) structure corporate climate reporting around which four core pillars?",
		options: [
			"Governance, Strategy, Risk Management, and Metrics & Targets",
			"Sales, Cost, Profit, and Tax",
			"Scope 1, Scope 2, Scope 3, and Scope 4",
			"Equity, Debt, Cash, and Goodwill",
		],
		correctIndex: 0,
		explanation:
			"ISSB IFRS S2 fully absorbed the TCFD 4-pillar architecture: Governance, Strategy, Risk Management, and Metrics & Targets.",
	},
	{
		id: "garp-scr-104",
		courseId: "garp-scr",
		chapter: 4,
		chapterTitle: "Financed Emissions (PCAF) & Climate VaR",
		topic: "Scope 3 Category 15 for Banks",
		question:
			"For a commercial bank or asset manager, where do the vast majority (>95%) of total greenhouse gas emissions reside under the GHG Protocol and PCAF standard?",
		options: [
			"Scope 1 branch diesel generators",
			"Scope 3 Category 15 — Financed Emissions (emissions attributable to the bank's loan book and investment portfolio)",
			"Scope 2 head-office lighting",
			"Employee commuting only",
		],
		correctIndex: 1,
		explanation:
			"PCAF (Partnership for Carbon Accounting Financials) standardizes measuring Scope 3 Category 15 Financed Emissions by attribution factor (Outstanding Exposure / EVIC).",
	},
	{
		id: "garp-scr-105",
		courseId: "garp-scr",
		chapter: 5,
		chapterTitle: "Carbon Pricing (ETS vs Carbon Tax)",
		topic: "Cap-and-Trade vs Carbon Tax",
		question:
			"What is the fundamental economic tradeoff between a Carbon Tax and a Cap-and-Trade Emissions Trading System (ETS)?",
		options: [
			"Carbon Tax provides price certainty (emissions quantity fluctuates); Cap-and-Trade provides emissions quantity certainty (allowance price fluctuates)",
			"Both fix price and quantity simultaneously",
			"ETS has zero market trading",
			"Carbon Tax guarantees zero emissions",
		],
		correctIndex: 0,
		explanation:
			"Carbon taxes fix marginal abatement cost; ETS caps total allowable tonnes and lets market supply/demand determine the carbon price.",
	},
	{
		id: "garp-scr-106",
		courseId: "garp-scr",
		chapter: 6,
		chapterTitle: "EU CBAM & Cross-Border Transition Risk",
		topic: "Carbon Border Adjustment Mechanism (CBAM)",
		question:
			"How does the European Union's Carbon Border Adjustment Mechanism (CBAM) directly create financial transition risk for Indian steel, aluminum, and cement exporters?",
		options: [
			"It bans all imports from Asia",
			"It levies an EU ETS-linked carbon price on embedded emissions of carbon-intensive imports into the EU (unless an equivalent domestic carbon price was already paid), eroding exporter margins",
			"It subsidizes coal-fired steel",
			"It applies only to software services",
		],
		correctIndex: 1,
		explanation:
			"CBAM prevents carbon leakage by equalizing carbon costs on EU-bound steel, aluminum, cement, fertilizer, electricity, and hydrogen.",
	},

	{
		id: "in-ccts-101",
		courseId: "india-ccts-carbon",
		chapter: 1,
		chapterTitle: "India CCTS 2023–2026 Statutory Architecture",
		topic: "Administrator, Regulator & Registry",
		question:
			"Under India's Carbon Credit Trading Scheme (CCTS) notified under the Energy Conservation (Amendment) Act, which bodies serve as the Administrator, Trading Regulator, and Registry respectively?",
		options: [
			"BEE (Administrator), CERC (Trading Regulator), and Grid-India (Registry)",
			"SEBI (Administrator) and RBI (Registry)",
			"IRDAI and PFRDA",
			"NCLT and IBBI",
		],
		correctIndex: 0,
		explanation:
			"Under CCTS: Bureau of Energy Efficiency (BEE) administers targets/MRV, CERC regulates carbon credit certificate trading on power exchanges, and Grid-India operates the ICM Registry.",
	},
	{
		id: "in-ccts-102",
		courseId: "india-ccts-carbon",
		chapter: 2,
		chapterTitle: "Compliance vs Offset Mechanism",
		topic: "GHG Emission Intensity Targets",
		question:
			"Under India's CCTS Compliance Mechanism for hard-to-abate obligated sectors (steel, cement, aluminum, chlor-alkali, pulp & paper), how are Carbon Credit Certificates (CCCs) earned or surrendered?",
		options: [
			"Based on absolute total company revenue",
			"Entities beating their assigned GHG Emission Intensity target (tCO2e per tonne of product) earn tradable CCCs; entities missing targets must purchase CCCs to comply",
			"Distributed randomly by lottery",
			"Issued only for planting trees",
		],
		correctIndex: 1,
		explanation:
			"India's CCTS transitions from PAT's energy-saving ESCerts to GHG Emission Intensity targets (1 CCC = 1 tonne CO2e reduced/avoided).",
	},
	{
		id: "in-ccts-103",
		courseId: "india-ccts-carbon",
		chapter: 3,
		chapterTitle: "Carbon Offset Integrity & Additionality",
		topic: "Additionality Criterion",
		question:
			"For a voluntary or CCTS offset project to generate credible carbon credits, what does 'Additionality' require?",
		options: [
			"The emission reduction would NOT have occurred under a business-as-usual scenario without the carbon-credit revenue incentive",
			"The project was already built 20 years ago",
			"The project increases total emissions",
			"The credits are sold twice",
		],
		correctIndex: 0,
		explanation:
			"High-integrity credits must prove Additionality, Permanence, Measurability (MRV), No Leakage, and No Double Counting (Article 6 corresponding adjustments).",
	},
	{
		id: "in-ccts-104",
		courseId: "india-ccts-carbon",
		chapter: 4,
		chapterTitle: "RBI Sovereign Green Bonds & Green Deposits",
		topic: "RBI Green Deposits Framework",
		question:
			"Under RBI's Framework for Acceptance of Green Deposits (effective June 2023), banks accepting Green Deposits must allocate proceeds exclusively to specified green sectors and obtain:",
		options: [
			"No verification at all",
			"Annual independent third-party assurance/verification of allocation AND an annual Impact Assessment Report disclosed publicly",
			"Approval from US SEC",
			"Allocation to coal mining",
		],
		correctIndex: 1,
		explanation:
			"RBI's Green Deposit rules combat greenwashing via mandatory external third-party verification and annual impact reporting.",
	},
	{
		id: "in-ccts-105",
		courseId: "india-ccts-carbon",
		chapter: 5,
		chapterTitle: "India Net Zero 2070 & Panchamrit",
		topic: "India's 2030 Non-Fossil Capacity Target",
		question:
			"Under India's updated NDC / Panchamrit climate commitments, what is India's non-fossil-fuel electricity capacity target by 2030 and Net Zero target year?",
		options: [
			"500 GW non-fossil capacity by 2030 (~50% cumulative electric power capacity) and Net Zero by 2070",
			"100 GW by 2030 and Net Zero by 2035",
			"1,000 GW coal by 2030",
			"No 2030 target",
		],
		correctIndex: 0,
		explanation:
			"India committed to 500 GW non-fossil energy capacity, 45% GDP emissions intensity cut (vs 2005) by 2030, and Net Zero by 2070.",
	},
	{
		id: "in-ccts-106",
		courseId: "india-ccts-carbon",
		chapter: 6,
		chapterTitle: "Transition Finance & Green Taxonomy",
		topic: "Transition Finance Definition",
		question:
			"How does 'Transition Finance' differ from pure-play 'Green Finance'?",
		options: [
			"Transition finance funds credible decarbonization pathways in hard-to-abate 'brown' industries (steel, cement, aviation, shipping) moving toward net zero, rather than only already-green solar/wind assets",
			"Transition finance funds only software startups",
			"Transition finance requires zero decarbonization targets",
			"Both are identical",
		],
		correctIndex: 0,
		explanation:
			"Transition finance is crucial for developing economies like India to fund high-emission industrial sectors shifting to green hydrogen, electric arc furnaces, and CCUS.",
	},

	// =========================================================================
	// CROSS-BORDER GCC & NRI: CISI (UK/UAE), US EA (IRS), FINRA SIE/65
	// =========================================================================
	{
		id: "cisi-uk-101",
		courseId: "cisi-uk-uae",
		chapter: 1,
		chapterTitle: "UK FCA, Dubai DFSA (DIFC) & Abu Dhabi FSRA (ADGM)",
		topic: "DIFC & ADGM Financial Free Zones",
		question:
			"For Indian wealth advisers and compliance officers relocating to the UAE, which two independent financial free-zone regulators operate under English Common Law courts (separate from onshore UAE SCA)?",
		options: [
			"DFSA (Dubai Financial Services Authority in DIFC) and FSRA (Financial Services Regulatory Authority in ADGM)",
			"SEBI and RBI",
			"SEC and FINRA",
			"MAS and HKMA",
		],
		correctIndex: 0,
		explanation:
			"DIFC (regulated by DFSA) and ADGM (regulated by FSRA) operate English Common Law frameworks and widely recognize CISI qualifications for licensed wealth/operations roles.",
	},
	{
		id: "cisi-uk-102",
		courseId: "cisi-uk-uae",
		chapter: 2,
		chapterTitle: "CISI IOC: Securities Settlement & Corporate Actions",
		topic: "Delivery Versus Payment (DvP)",
		question:
			"In global securities operations (CISI Investment Operations Certificate), how does Delivery Versus Payment (DvP) eliminate principal settlement risk?",
		options: [
			"By delaying cash payment by 30 days",
			"By ensuring simultaneous, irrevocable transfer of securities if and only if final cash payment occurs (preventing Herstatt / principal loss)",
			"By settling trades in physical paper certificates",
			"By removing Central Securities Depositories (CSDs)",
		],
		correctIndex: 1,
		explanation:
			"DvP links securities delivery and funds payment atomically across CSDs/ICSDs (Euroclear, Clearstream, CREST, DTCC).",
	},
	{
		id: "cisi-uk-103",
		courseId: "cisi-uk-uae",
		chapter: 3,
		chapterTitle: "UK FCA Consumer Duty & MiFID II",
		topic: "FCA Consumer Duty Core Principle",
		question:
			"Under the UK FCA's Consumer Duty (Principle 12), authorized financial firms must:",
		options: [
			"Only avoid outright criminal fraud",
			"Act to deliver GOOD OUTCOMES for retail customers across 4 areas: Products & Services, Price & Fair Value, Consumer Understanding, and Consumer Support",
			"Guarantee positive stock returns",
			"Serve only institutional clients",
		],
		correctIndex: 1,
		explanation:
			"FCA's Consumer Duty sets a higher proactive standard requiring firms to evidence fair value and clear consumer outcomes throughout the product lifecycle.",
	},
	{
		id: "cisi-uk-104",
		courseId: "cisi-uk-uae",
		chapter: 4,
		chapterTitle: "Client Assets & CASS Segregation",
		topic: "Client Money Ring-Fencing (FCA CASS)",
		question:
			"Why do UK FCA CASS (Client Assets Sourcebook) and DFSA Client Money rules require daily reconciliation and segregation of client money into statutory trust accounts?",
		options: [
			"So the broker can use client cash for proprietary trading",
			"To legally ring-fence client funds from the firm's own creditors in the event of broker insolvency",
			"To earn higher corporate tax deductions",
			"To eliminate KYC",
		],
		correctIndex: 1,
		explanation:
			"Segregated statutory trust accounts ensure client assets are returned promptly to clients rather than falling into the general insolvency estate.",
	},
	{
		id: "cisi-uk-105",
		courseId: "cisi-uk-uae",
		chapter: 5,
		chapterTitle: "CISI ICWIM: International Wealth & Portfolio Theory",
		topic: "UCITS Fund Passporting",
		question:
			"Why are Ireland- and Luxembourg-domiciled UCITS ETFs heavily favored by UAE/NRI and European wealth managers over US-domiciled ETFs?",
		options: [
			"UCITS funds avoid US Estate Tax situs exposure (40% above $60k for non-US persons) and Irish-domiciled UCITS enjoy a reduced 15% US dividend withholding tax treaty rate",
			"UCITS funds cannot hold US stocks",
			"UCITS funds pay 0% management fee",
			"US ETFs are illegal in Europe",
		],
		correctIndex: 0,
		explanation:
			"Non-resident aliens holding US-situs ETFs face 40% US Estate Tax above $60,000; Ireland-domiciled UCITS ETFs eliminate US estate situs risk and halve US dividend WHT from 30% to 15%.",
	},
	{
		id: "cisi-uk-106",
		courseId: "cisi-uk-uae",
		chapter: 6,
		chapterTitle: "Market Abuse Regulation (MAR)",
		topic: "Spoofing & Layering",
		question:
			"Under UK/EU Market Abuse Regulation (MAR), placing large fake buy orders on an order book with the sole intent of driving up price and cancelling them before execution is illegal:",
		options: ["Arbitrage", "Market Manipulation via Spoofing / Layering", "Market Making", "Best Execution"],
		correctIndex: 1,
		explanation:
			"Spoofing creates false/misleading signals of supply or demand on electronic order books and is strictly prosecuted under MAR.",
	},

	{
		id: "us-ea-101",
		courseId: "us-ea-irs",
		chapter: 1,
		chapterTitle: "SEE Part 1: Individuals (Form 1040)",
		topic: "Standard vs Itemized Deductions & Filing Status",
		question:
			"Under US federal tax law (IRC), when should an individual Form 1040 taxpayer elect Itemized Deductions (Schedule A) instead of the Standard Deduction?",
		options: [
			"Only when total allowable Schedule A itemized deductions (SALT capped at $10k, mortgage interest, charity, eligible medical) EXCEED their filing status's Standard Deduction",
			"Whenever they own a car",
			"Always for single filers",
			"Never for high-income earners",
		],
		correctIndex: 0,
		explanation:
			"Taxpayers take the greater of the Standard Deduction or Schedule A Itemized Deductions (unless Married Filing Separately where one spouse itemizes, forcing the other to itemize).",
	},
	{
		id: "us-ea-102",
		courseId: "us-ea-irs",
		chapter: 2,
		chapterTitle: "SEE Part 1: Wash Sale Rule & Capital Gains",
		topic: "IRS 30-Day Wash Sale Rule (§1091)",
		question:
			"A US taxpayer sells 100 shares of TechCorp at a $4,000 loss on December 15 and repurchases 100 substantially identical shares of TechCorp on January 5 (21 days later). Under IRC §1091, how is the $4,000 loss treated?",
		options: [
			"Fully deductible in the current year",
			"Disallowed currently as a Wash Sale (within 30 days before or after sale) and ADDED to the cost basis of the newly purchased shares",
			"Permanently forfeited forever",
			"Converted into ordinary wage income",
		],
		correctIndex: 1,
		explanation:
			"The 61-day Wash Sale window (30 days before + sale date + 30 days after) defers the loss by adding it to the replacement shares' basis and tacking on the holding period.",
	},
	{
		id: "us-ea-103",
		courseId: "us-ea-irs",
		chapter: 3,
		chapterTitle: "SEE Part 2: Businesses (Partnerships & S-Corps)",
		topic: "Form 1065 & Schedule K-1 Basis Limitation",
		question:
			"Under US partnership taxation (Form 1065), a partner's share of partnership ordinary business losses is deductible on their Form 1040 ONLY to the extent of:",
		options: [
			"Unlimited losses regardless of investment",
			"The partner's Outside Tax Basis, At-Risk Basis (§465), and Passive Activity Loss (§469) limitations (excess losses carry forward indefinitely)",
			"Zero — partnership losses are never deductible",
			"Only cash distributions received",
		],
		correctIndex: 1,
		explanation:
			"Loss deduction hurdles apply in strict order: Basis → At-Risk → Passive Activity Loss (PAL) → Excess Business Loss (§461(l)).",
	},
	{
		id: "us-ea-104",
		courseId: "us-ea-irs",
		chapter: 4,
		chapterTitle: "SEE Part 2: Depreciation & §179 Expensing",
		topic: "Section 179 Business Income Limitation",
		question:
			"What is a key difference between IRC Section 179 immediate expensing and Bonus Depreciation for qualified business equipment?",
		options: [
			"Section 179 deduction CANNOT create or increase a net business taxable loss (limited to active business taxable income, excess carries forward), whereas Bonus Depreciation can create an NOL",
			"Bonus depreciation applies only to land",
			"Section 179 applies only to residential rental buildings",
			"Both have identical income caps",
		],
		correctIndex: 0,
		explanation:
			"§179 is capped by active trade/business taxable income (with carryover), while Bonus Depreciation has no taxable income limit and can generate a Net Operating Loss.",
	},
	{
		id: "us-ea-105",
		courseId: "us-ea-irs",
		chapter: 5,
		chapterTitle: "SEE Part 3: Representation & Circular 230",
		topic: "Unlimited IRS Practice Rights",
		question:
			"Under Treasury Department Circular 230, which three categories of tax professionals hold UNLIMITED rights to represent taxpayers before all administrative levels of the IRS (audits, collections, and appeals)?",
		options: [
			"Enrolled Agents (EAs), Certified Public Accountants (CPAs), and Attorneys",
			"Any registered PTIN preparer",
			"Only stockbrokers",
			"Only federal judges",
		],
		correctIndex: 0,
		explanation:
			"Enrolled Agents are federally licensed directly by the IRS and share unlimited IRS representation rights alongside Attorneys and CPAs across all 50 US states.",
	},
	{
		id: "us-ea-106",
		courseId: "us-ea-irs",
		chapter: 6,
		chapterTitle: "SEE Part 3: FBAR & FATCA International Reporting",
		topic: "FinCEN Form 114 (FBAR) Threshold",
		question:
			"A US Person (including US-resident NRIs/Green Card holders) must electronically file FinCEN Form 114 (FBAR) if the aggregate maximum balance of all their foreign financial accounts (e.g., Indian NRE/NRO/PPF/MF accounts) exceeds what threshold at ANY point during the calendar year?",
		options: ["$1,000", "$10,000 in aggregate across all foreign accounts", "$50,000", "$250,000"],
		correctIndex: 1,
		explanation:
			"FBAR is triggered at an aggregate $10,000 threshold at any time during the calendar year (distinct from Form 8938 FATCA which starts at $50,000/$100,000 MFJ year-end).",
	},

	{
		id: "finra-65-101",
		courseId: "finra-sie-65",
		chapter: 1,
		chapterTitle: "FINRA SIE: US Capital Markets & SIPC",
		topic: "SIPC Brokerage Protection Limit",
		question:
			"If a FINRA/SIPC-member US broker-dealer becomes insolvent and client securities are missing, what is the maximum protection provided by SIPC per separate customer capacity?",
		options: [
			"$100,000 total",
			"Up to $500,000 per customer (including a maximum sub-limit of $250,000 for cash)",
			"$1,000,000 cash only",
			"SIPC insures against stock market price drops",
		],
		correctIndex: 1,
		explanation:
			"SIPC protects up to $500,000 ($250,000 cash sub-limit) strictly against broker-dealer insolvency/missing assets — NEVER against market value declines.",
	},
	{
		id: "finra-65-102",
		courseId: "finra-sie-65",
		chapter: 2,
		chapterTitle: "Series 65: Uniform Securities Act & IA Definition",
		topic: "ABC Test for Investment Adviser",
		question:
			"Under the US Investment Advisers Act of 1940 and Uniform Securities Act, a person meets the 'ABC Test' definition of an Investment Adviser if they:",
		options: [
			"Provide Advice about securities, as a regular Business, for special Compensation",
			"Only execute unsolicited brokerage trades for commission",
			"Publish a general-circulation daily newspaper",
			"Provide incidental legal advice as an attorney",
		],
		correctIndex: 0,
		explanation:
			"All three prongs (Advice + Business + Compensation) must be met; LATE exclusions cover Lawyers, Accountants, Teachers, and Engineers giving solely incidental advice.",
	},
	{
		id: "finra-65-103",
		courseId: "finra-sie-65",
		chapter: 3,
		chapterTitle: "Series 65: Federal vs State RIA Threshold",
		topic: "SEC Registration AUM Threshold",
		question:
			"Under the Dodd-Frank Act amendments to the Investment Advisers Act of 1940, at what Assets Under Management (AUM) threshold MUST a US Investment Adviser register federally with the SEC rather than with State securities regulators?",
		options: [
			"$10 million",
			"$110 million AUM (eligible between $100M–$110M; mandatory at $110M+)",
			"$1 billion",
			"$1 million",
		],
		correctIndex: 1,
		explanation:
			"Mid-sized advisers ($25M–$100M) generally register with States; $100M–$110M buffer allows SEC election; $110M+ mandates SEC registration (Form ADV).",
	},
	{
		id: "finra-65-104",
		courseId: "finra-sie-65",
		chapter: 4,
		chapterTitle: "Series 65: Form ADV Brochure Rule",
		topic: "48-Hour Brochure Delivery Rule",
		question:
			"Under the NASAA / SEC Brochure Rule (Form ADV Part 2A), if an Investment Adviser does NOT deliver the disclosure brochure at least 48 hours BEFORE signing the advisory contract, the client must be given:",
		options: [
			"A 5-business-day penalty-free right to terminate the contract",
			"A 30-day lock-in",
			"Zero cancellation rights",
			"A 50% fee refund only",
		],
		correctIndex: 0,
		explanation:
			"Delivering Form ADV Part 2A at or after contract signing triggers a mandatory 5-business-day penalty-free termination window.",
	},
	{
		id: "finra-65-105",
		courseId: "finra-sie-65",
		chapter: 5,
		chapterTitle: "FINRA SIE: Regulation T & Margin",
		topic: "Reg T Initial Margin & Pattern Day Trader",
		question:
			"Under Federal Reserve Regulation T for US equity margin accounts, what is the standard initial margin requirement, and what minimum equity is required for a FINRA Pattern Day Trader?",
		options: [
			"50% Reg T initial margin; $25,000 minimum equity for Pattern Day Traders",
			"10% Reg T; $2,000 for Pattern Day Traders",
			"25% Reg T; $5,000 for Pattern Day Traders",
			"100% cash only",
		],
		correctIndex: 0,
		explanation:
			"Reg T requires 50% initial margin (25% FINRA maintenance), while executing 4+ day trades in 5 business days classifies an account as a Pattern Day Trader requiring $25,000 minimum equity.",
	},
	{
		id: "finra-65-106",
		courseId: "finra-sie-65",
		chapter: 6,
		chapterTitle: "Series 65: Fiduciary Duty & Soft Dollars",
		topic: "Section 28(e) Safe Harbor Soft Dollars",
		question:
			"Under Section 28(e) of the Securities Exchange Act of 1934, an Investment Adviser may legitimately receive 'Soft Dollar' benefits from an executing broker-dealer ONLY for:",
		options: [
			"Office rent, employee travel, and marketing brochures",
			"Proprietary or third-party investment research and brokerage execution services that directly benefit clients",
			"Personal club memberships",
			"Hardware servers for payroll",
		],
		correctIndex: 1,
		explanation:
			"Section 28(e) strictly limits soft-dollar safe harbor to research and brokerage services benefitting client accounts, never adviser overhead like rent or travel.",
	},

	// =========================================================================
	// VENTURE CAPITAL, STARTUP CAP TABLES & M&A / LBO (INDIA)
	// =========================================================================
	{
		id: "vc-cap-101",
		courseId: "startup-vc-captable",
		chapter: 1,
		chapterTitle: "Pre-Money, Post-Money & Dilution Math",
		topic: "Post-Money Ownership Calculation",
		question:
			"A startup raises ₹20 Cr Series A at a ₹80 Cr Pre-Money Valuation (with no separate post-closing ESOP expansion). What is the Post-Money Valuation and the new Series A investors' ownership percentage?",
		options: [
			"₹80 Cr Post-Money; 25% ownership",
			"₹100 Cr Post-Money; 20% ownership (₹20 Cr / ₹100 Cr)",
			"₹100 Cr Post-Money; 25% ownership",
			"₹120 Cr Post-Money; 16.7% ownership",
		],
		correctIndex: 1,
		explanation:
			"Post-Money Valuation = Pre-Money (₹80 Cr) + New Investment (₹20 Cr) = ₹100 Cr. Investor Ownership = ₹20 Cr / ₹100 Cr = 20.0%.",
	},
	{
		id: "vc-cap-102",
		courseId: "startup-vc-captable",
		chapter: 2,
		chapterTitle: "CCPS, Liquidation Preferences & Participating Preferred",
		topic: "1x Non-Participating vs Participating Liquidation Preference",
		question:
			"A VC invests ₹20 Cr for 20% equity via CCPS with a '1x Non-Participating' liquidation preference. If the startup sells for ₹150 Cr, how much does the VC receive?",
		options: [
			"₹20 Cr only",
			"₹30 Cr — the VC converts to common equity to take 20% × ₹150 Cr = ₹30 Cr (higher than the ₹20 Cr 1x preference)",
			"₹46 Cr (double-dipping ₹20 Cr + 20% of ₹130 Cr)",
			"₹150 Cr",
		],
		correctIndex: 1,
		explanation:
			"1x Non-Participating gives the investor the GREATER of 1x capital back (₹20 Cr) OR pro-rata conversion (20% = ₹30 Cr). Double-dipping occurs only with Participating Preferred.",
	},
	{
		id: "vc-cap-103",
		courseId: "startup-vc-captable",
		chapter: 3,
		chapterTitle: "Anti-Dilution Protection (Down Rounds)",
		topic: "Broad-Based Weighted Average vs Full Ratchet",
		question:
			"In a startup down round, why do founders strongly resist 'Full Ratchet' anti-dilution in favor of 'Broad-Based Weighted Average' anti-dilution?",
		options: [
			"Full Ratchet reprices ALL prior preferred shares down to the new lower round price regardless of how small the down round is, causing catastrophic founder dilution",
			"Full Ratchet benefits founders exclusively",
			"Weighted Average increases VC ownership to 100%",
			"Both produce identical dilution",
		],
		correctIndex: 0,
		explanation:
			"Broad-Based Weighted Average adjusts conversion price proportionally to both the down-round price AND the size of the new issuance, protecting founders from extreme wipeout.",
	},
	{
		id: "vc-cap-104",
		courseId: "startup-vc-captable",
		chapter: 4,
		chapterTitle: "Indian ESOP Taxation & Cliff Vesting",
		topic: "Dual-Stage ESOP Taxation in India",
		question:
			"For an employee of a standard Indian private company (non-eligible startup deferral), at which TWO events are ESOPs taxed under the Income-tax Act?",
		options: [
			"At Grant date only",
			"(1) At Exercise date as Salary Perquisite (FMV on exercise − Exercise Price) AND (2) At Sale date as Capital Gains (Sale Price − FMV on exercise)",
			"At Vesting date only",
			"ESOPs are 100% tax-free in India",
		],
		correctIndex: 1,
		explanation:
			"Indian ESOPs face perquisite tax at exercise (deferred up to 48m/exit/sale for DPIIT §80-IAC startups) and capital gains tax upon ultimate sale.",
	},
	{
		id: "vc-cap-105",
		courseId: "startup-vc-captable",
		chapter: 5,
		chapterTitle: "FEMA FDI Pricing & FC-GPR",
		topic: "RBI FEMA Fair Valuation Floor for Foreign VC",
		question:
			"When a foreign VC fund invests in an Indian startup via CCPS under FEMA Non-Debt Instruments (NDI) Rules, the issue price MUST be:",
		options: [
			"Below book value",
			"At or ABOVE Fair Value determined by a SEBI-registered Merchant Banker or Chartered Accountant using an internationally accepted pricing methodology (DCF), reported via Form FC-GPR within 30 days",
			"Fixed at ₹10 face value always",
			"Approved by the Supreme Court",
		],
		correctIndex: 1,
		explanation:
			"FEMA NDI Rules enforce a valuation floor (≥ Fair Value) for incoming foreign equity (and a valuation ceiling ≤ Fair Value for exits to residents), with mandatory 30-day Form FC-GPR filing on RBI FIRMS.",
	},
	{
		id: "vc-cap-106",
		courseId: "startup-vc-captable",
		chapter: 6,
		chapterTitle: "ESOP Pool Shuffle & Option Pool Math",
		topic: "Pre-Money vs Post-Money ESOP Pool",
		question:
			"When a VC term sheet insists that a fresh 10% unallocated ESOP pool be created 'on a Pre-Money basis' before Series A closing, who bears 100% of the dilution from creating that 10% ESOP pool?",
		options: [
			"The incoming Series A VC exclusively",
			"Existing founders and seed shareholders (effectively lowering the true headline pre-money valuation)",
			"Employees only",
			"No one is diluted",
		],
		correctIndex: 1,
		explanation:
			"A pre-money option pool shuffle dilutes existing holders before the new investor's shares are issued, lowering the effective pre-money price per share.",
	},

	{
		id: "ma-lbo-101",
		courseId: "ma-lbo-india",
		chapter: 1,
		chapterTitle: "SEBI SAST (Takeover Code 2011)",
		topic: "25% Mandatory Open Offer Trigger",
		question:
			"Under Regulation 3(1) of SEBI (Substantial Acquisition of Shares and Takeovers — SAST) Regulations, acquiring what voting-rights threshold in an Indian listed company triggers a mandatory Public Open Offer for at least an additional 26%?",
		options: ["10%", "15%", "25% or more voting rights (or acquisition of control)", "51%"],
		correctIndex: 2,
		explanation:
			"Crossing 25% voting rights (or acquiring control, or exceeding 5% creeping acquisition in a FY for holders between 25%–75%) mandates a minimum 26% public Open Offer.",
	},
	{
		id: "ma-lbo-102",
		courseId: "ma-lbo-india",
		chapter: 2,
		chapterTitle: "Competition Commission of India (CCI) Merger Control",
		topic: "Deal Value Threshold (₹2,000 Cr)",
		question:
			"Under the Competition (Amendment) Act, 2023 & 2024 CCI Combination Regulations, even if a digital/tech target has small assets/turnover, mandatory CCI approval is triggered if the Deal Value exceeds ______ AND the target has Substantial Business Operations in India (SBOI):",
		options: ["₹200 Crore", "₹500 Crore", "₹2,000 Crore", "₹10,000 Crore"],
		correctIndex: 2,
		explanation:
			"India introduced the ₹2,000 Crore Deal Value Threshold (DVT) to capture high-valuation digital/tech acquisitions that previously escaped asset/turnover de minimis limits.",
	},
	{
		id: "ma-lbo-103",
		courseId: "ma-lbo-india",
		chapter: 3,
		chapterTitle: "Tax-Neutral Mergers & Demergers (§2(1B) & §47)",
		topic: "Conditions for Tax-Neutral Amalgamation",
		question:
			"Under Section 2(1B) of the Income-tax Act, an amalgamation (merger) in India is tax-neutral (exempt from capital gains under §47) ONLY if all assets/liabilities transfer AND shareholders holding at least what percentage in value of shares of the amalgamating company become shareholders of the amalgamated company?",
		options: ["25%", "51%", "75% (three-fourths in value)", "100% strictly"],
		correctIndex: 2,
		explanation:
			"Section 2(1B) requires ≥75% in value of shareholders of the merging company (excluding shares already held by the acquirer) to become shareholders of the merged company.",
	},
	{
		id: "ma-lbo-104",
		courseId: "ma-lbo-india",
		chapter: 4,
		chapterTitle: "LBO Mechanics & Value Creation Drivers",
		topic: "Three Core LBO Equity IRR Drivers",
		question:
			"In a Leveraged Buyout (LBO), private equity sponsors generate Equity IRR primarily through which three mathematical levers?",
		options: [
			"EBITDA Growth, Debt Paydown (De-leveraging via free cash flow), and Exit Multiple Expansion",
			"Increasing corporate tax rate and issuing new equity",
			"Paying zero interest and liquidating working capital",
			"Holding 100% cash on balance sheet",
		],
		correctIndex: 0,
		explanation:
			"Even with flat entry/exit EV/EBITDA multiples, growing EBITDA and using operating FCF to pay down acquisition debt dramatically compounds sponsor equity IRR.",
	},
	{
		id: "ma-lbo-105",
		courseId: "ma-lbo-india",
		chapter: 5,
		chapterTitle: "Indian LBO Financing Constraints",
		topic: "RBI Bank Acquisition Finance Restriction",
		question:
			"Why are domestic Indian leveraged buyouts historically structured via NBFCs, Credit AIFs, and Listed NCDs rather than domestic commercial bank term loans?",
		options: [
			"Because RBI restricts domestic commercial banks from directly financing domestic equity share acquisitions / buyouts (and Companies Act §67 restricts public companies from giving financial assistance to buy their own shares)",
			"Because Indian banks do not lend above ₹10 Cr",
			"Because NCDs have zero interest",
			"Because SEBI bans all private equity",
		],
		correctIndex: 0,
		explanation:
			"RBI's prohibition on bank funding for domestic share acquisitions and §67 financial-assistance rules led PE sponsors to use HoldCo NCDs, Cat-II Private Credit AIFs, and NBFCs.",
	},
	{
		id: "ma-lbo-106",
		courseId: "ma-lbo-india",
		chapter: 6,
		chapterTitle: "Slump Sale (§50B) vs Share Purchase",
		topic: "Slump Sale Definition",
		question:
			"In Indian M&A structuring, a 'Slump Sale' under Section 2(42C) and Section 50B involves transferring an entire business undertaking as a going concern for a:",
		options: [
			"Lump-sum consideration WITHOUT assigning individual values to individual assets and liabilities (cost of acquisition = Net Worth of undertaking)",
			"Itemized price per machine",
			"Share swap only",
			"Zero consideration gift",
		],
		correctIndex: 0,
		explanation:
			"Slump sale transfers an undertaking as a going concern for a lump sum (taxed under §50B with Fair Market Value floor under Rule 11UAE and zero GST on going-concern transfer).",
	},

	// =========================================================================
	// AI, PYTHON, SQL & CFO BI TOOLS FOR FINANCE
	// =========================================================================
	{
		id: "ai-fin-101",
		courseId: "genai-python-finance",
		chapter: 1,
		chapterTitle: "GenAI & RAG for Equity Research",
		topic: "Preventing LLM Financial Hallucinations",
		question:
			"When building a GenAI earnings-call & annual-report analyzer for an Indian equity research desk, what architecture best eliminates fabricated numbers ('hallucinations')?",
		options: [
			"Prompting a base LLM from memory without documents",
			"Retrieval-Augmented Generation (RAG) grounded in verified NSE/BSE PDF filings with inline page/table citations PLUS deterministic Python/SQL calculation engines for all financial ratios",
			"Increasing LLM temperature to 1.5",
			"Disabling human analyst review",
		],
		correctIndex: 1,
		explanation:
			"Never let an LLM do raw arithmetic from memory: pair RAG document grounding (with citations) with deterministic Python/SQL code for every numerical calculation.",
	},
	{
		id: "ai-fin-102",
		courseId: "genai-python-finance",
		chapter: 2,
		chapterTitle: "Python (pandas / NumPy) Portfolio Analytics",
		topic: "Annualizing Daily Log Returns & Volatility",
		question:
			"In Python (`pandas` / `numpy`), if `daily_returns` is a Series of NSE daily stock returns (252 trading days/year), how is Annualized Volatility accurately computed?",
		options: [
			"`daily_returns.std() * 252`",
			"`daily_returns.std() * np.sqrt(252)` (square-root-of-time rule under i.i.d. returns)",
			"`daily_returns.mean() * 252`",
			"`daily_returns.var() / 252`",
		],
		correctIndex: 1,
		explanation:
			"Variance scales linearly with time (T), so Standard Deviation (Volatility) scales with √T = √252 ≈ 15.8745.",
	},
	{
		id: "ai-fin-103",
		courseId: "genai-python-finance",
		chapter: 3,
		chapterTitle: "SQL & BigQuery for Financial Time-Series",
		topic: "Window Functions for Rolling Moving Averages",
		question:
			"In SQL / BigQuery analytics on an OHLCV stock price table, which clause computes a 20-day rolling moving average per symbol WITHOUT collapsing rows like `GROUP BY`?",
		options: [
			"`AVG(close) OVER (PARTITION BY symbol ORDER BY trade_date ROWS BETWEEN 19 PRECEDING AND CURRENT ROW)`",
			"`GROUP BY symbol, close`",
			"`DISTINCT AVG(close)`",
			"`JOIN symbol ON close`",
		],
		correctIndex: 0,
		explanation:
			"SQL Window Functions (`OVER (PARTITION BY ... ORDER BY ... ROWS BETWEEN ...)`) preserve row granularity while computing rolling averages, cumulative returns, and drawdowns.",
	},
	{
		id: "ai-fin-104",
		courseId: "genai-python-finance",
		chapter: 4,
		chapterTitle: "SEBI AI/ML Governance & Data Privacy",
		topic: "PII Masking Before External LLM Calls",
		question:
			"Before sending client portfolio summaries to an AI copilot at a SEBI-registered RIA or bank wealth desk, what security control is non-negotiable under DPDP Act & SEBI CSCRF?",
		options: [
			"Sending raw PAN, Aadhaar, and bank account numbers in plain text",
			"Strict PII redaction/tokenization (masking PAN, Aadhaar, names, account IDs), zero-data-retention enterprise APIs, and immutable audit logging of every AI output",
			"Posting prompts in public chat forums",
			"Allowing the AI to execute trades autonomously without client confirmation",
		],
		correctIndex: 1,
		explanation:
			"AI in regulated finance must be Decision-Support ONLY (human/client approval required), with strict PII masking and audit trails.",
	},
	{
		id: "ai-fin-105",
		courseId: "genai-python-finance",
		chapter: 5,
		chapterTitle: "Vector Search & Sentiment Analysis",
		topic: "Earnings Call Tone & FinBERT",
		question:
			"Why do quantitative equity teams prefer domain-specific models (like FinBERT or structured rubric prompts) over generic dictionary word-counting for analyzing RBI MPC minutes and earnings call transcripts?",
		options: [
			"Because financial language is highly context-dependent ('low default rate' or 'debt liability' sounds negative in generic dictionaries but is neutral/positive in finance)",
			"Because generic dictionaries run too slowly",
			"Because FinBERT ignores numbers",
			"Because RBI minutes contain no text",
		],
		correctIndex: 0,
		explanation:
			"Loughran-McDonald and transformer models like FinBERT understand domain polarity where words like 'tax', 'cost', 'liability', or 'fall in inflation' have finance-specific sentiment.",
	},
	{
		id: "ai-fin-106",
		courseId: "genai-python-finance",
		chapter: 6,
		chapterTitle: "Reproducible Financial Pipelines",
		topic: "Deterministic Seeds & Version Pinning",
		question:
			"Why must Monte Carlo VaR or portfolio optimization scripts in a regulated financial institution fix random seeds and log `engine_version` + `calculation_timestamp`?",
		options: [
			"To guarantee auditability and exact reproducibility (same inputs → same outputs) during SEBI/RBI model-risk inspections",
			"To make outputs change randomly every run",
			"To hide formulas from clients",
			"To bypass unit testing",
		],
		correctIndex: 0,
		explanation:
			"Reproducible auditability with explicit version metadata and explainability steps is the cornerstone of financial-grade engineering.",
	},

	{
		id: "cfo-bi-101",
		courseId: "excel-powerbi-cfo",
		chapter: 1,
		chapterTitle: "Modern Financial Excel (XLOOKUP, INDEX-MATCH & XIRR)",
		topic: "XIRR vs IRR for Irregular Cash Flows",
		question:
			"When computing the annualized return of a client's irregular mutual fund SIPs, lump-sum top-ups, and partial redemptions occurring on arbitrary calendar dates, which Excel function MUST be used?",
		options: [
			"`=IRR(values)`",
			"`=XIRR(values, dates)` (accounts for exact calendar day intervals between every cash flow)",
			"`=AVERAGE(values)`",
			"`=NPV(rate, values)`",
		],
		correctIndex: 1,
		explanation:
			"Standard `IRR()` assumes strictly equal period intervals; `XIRR(values, dates)` uses exact calendar dates to compute true annualized CAGR/money-weighted return.",
	},
	{
		id: "cfo-bi-102",
		courseId: "excel-powerbi-cfo",
		chapter: 2,
		chapterTitle: "Power Query (ETL) & Automated Tally/ERP Ingestion",
		topic: "Unpivoting Trial Balances in Power Query",
		question:
			"A finance analyst exports a monthly P&L from Tally/SAP with 12 separate columns (`Apr`, `May`, ..., `Mar`). What is the single best Power Query transformation before loading it into Power BI?",
		options: [
			"Write 12 nested VLOOKUP formulas manually every month",
			"Unpivot the 12 month columns into a clean tabular schema (`Account`, `Month`, `Amount`) so DAX time-intelligence measures work dynamically",
			"Copy-paste values into PowerPoint",
			"Delete 11 months of data",
		],
		correctIndex: 1,
		explanation:
			"Unpivoting wide spreadsheets into normalized tall Fact tables unlocks automated monthly refreshes and dynamic DAX YTD/YoY calculations.",
	},
	{
		id: "cfo-bi-103",
		courseId: "excel-powerbi-cfo",
		chapter: 3,
		chapterTitle: "Power BI Star Schema & Data Modeling",
		topic: "Fact vs Dimension Tables",
		question:
			"In a CFO MIS Power BI Star Schema, why should General Ledger transactions sit in a central Fact table linked via 1-to-Many relationships to separate Calendar, Chart-of-Accounts, and Cost-Center Dimension tables?",
		options: [
			"It delivers faster VertiPaq compression, eliminates ambiguous circular filters, and enables clean DAX time-intelligence (`TOTALYTD`, `SAMEPERIODLASTYEAR`)",
			"Star schemas prevent creating charts",
			"Flat 50-column Excel dumps are always faster",
			"Power BI does not support relationships",
		],
		correctIndex: 0,
		explanation:
			"Star Schema is the gold standard of BI modeling: narrow Fact tables (numbers/keys) surrounded by descriptive Dimension tables (Date, Entity, GL Account).",
	},
	{
		id: "cfo-bi-104",
		courseId: "excel-powerbi-cfo",
		chapter: 4,
		chapterTitle: "DAX Measures for CFO Dashboards",
		topic: "Calculated Columns vs Dynamic Measures",
		question:
			"Why should Gross Margin % (`DIVIDE([Gross Profit], [Revenue])`) ALWAYS be written as a DAX Measure rather than a row-level Calculated Column?",
		options: [
			"A row-level calculated column averages percentages incorrectly when rolled up across regions/months, whereas a Measure dynamically computes the exact ratio of summed profit to summed revenue at any filter context",
			"Measures consume more RAM than calculated columns",
			"Calculated columns cannot divide numbers",
			"Measures cannot be used in cards",
		],
		correctIndex: 0,
		explanation:
			"Ratios/margins must ALWAYS be dynamic Measures (`DIVIDE(SUM(Profit), SUM(Revenue))`) so aggregations across products, branches, and quarters remain mathematically exact.",
	},
	{
		id: "cfo-bi-105",
		courseId: "excel-powerbi-cfo",
		chapter: 5,
		chapterTitle: "Board-Ready Variance & Waterfall Charts",
		topic: "EBITDA Bridge (Price / Volume / Mix / Cost)",
		question:
			"Which visualization is the executive CFO standard for explaining how Actual EBITDA moved from Budgeted EBITDA across Volume, Price, Raw Material Cost, and OpEx variances?",
		options: [
			"3D Exploded Pie Chart",
			"Variance Waterfall (Bridge) Chart showing positive green and negative red step drivers from Budget to Actual",
			"Radar Spider Chart",
			"Word Cloud",
		],
		correctIndex: 1,
		explanation:
			"A Variance Bridge / Waterfall Chart immediately tells the Board WHY profit beat or missed budget in a single glance.",
	},
	{
		id: "cfo-bi-106",
		courseId: "excel-powerbi-cfo",
		chapter: 6,
		chapterTitle: "Financial Model Auditing & Dynamic Arrays",
		topic: "FAST Modeling Standard Color Coding",
		question:
			"Under institutional financial modeling conventions (FAST / Wall Street Prep), what do Blue, Black, and Green font colors signify in an Excel model?",
		options: [
			"Blue = Hardcoded Inputs/Assumptions • Black = Same-Sheet Formulas • Green = Cross-Sheet Links",
			"All cells in bright red",
			"Blue = Formulas • Black = Inputs",
			"Colors are purely decorative with no convention",
		],
		correctIndex: 0,
		explanation:
			"Consistent color coding (Blue inputs, Black formulas, Green cross-sheet links) lets CFOs, auditors, and bankers audit complex models rapidly without hunting for hidden hardcodes.",
	},
];
