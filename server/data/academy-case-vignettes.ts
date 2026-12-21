/**
 * FintekPro Academy — Institutional Case-Study Vignette / Item-Set Bank
 *
 * Original multi-question financial & regulatory vignettes with structured exhibit tables,
 * calibrated to CFA L2/L3, CFP Capstone, ICSI LODR, Cross-Border Tax & SEBI PMLA/CSCRF standards.
 */

export interface VignetteExhibitTable {
	caption: string;
	headers: string[];
	rows: string[][];
}

export interface VignetteQuestionItem {
	id: string;
	question: string;
	options: string[];
	correctIndex: number;
	explanation: string;
	bloomLevel: "Application" | "Analysis" | "Evaluation";
}

export interface AcademyCaseVignette {
	id: string;
	trackSlugs: string[];
	title: string;
	domainBadge: string;
	difficulty: "Institutional" | "Capstone" | "Compliance";
	scenarioNarrative: string;
	exhibit: VignetteExhibitTable;
	questions: VignetteQuestionItem[];
}

export const ACADEMY_CASE_VIGNETTES: AcademyCaseVignette[] = [
	{
		id: "vig-cfa-meridian",
		trackSlugs: ["cfa", "financial-modeling"],
		title: "Meridian Infrastructure Ltd. — Valuation, WACC & Credit Spread Item Set",
		domainBadge: "EQUITY & CREDIT VALUATION",
		difficulty: "Institutional",
		scenarioNarrative:
			"An institutional analyst is valuing Meridian Infrastructure Ltd. using a single-stage Free Cash Flow to Firm (FCFF) framework for FY26. The firm targets a 40% Debt / 60% Equity capital structure (market value weights), pays a marginal corporate tax rate of 25%, and has an equity beta of 1.20. The 10-year sovereign yield is 7.0% and the equity risk premium (ERP) is 5.5%. Pre-tax cost of debt is 9.2%.",
		exhibit: {
			caption: "Exhibit 1: Meridian Infrastructure Ltd. — FY26 Valuation Inputs (₹ Crore)",
			headers: ["Metric", "Value", "Metric", "Value"],
			rows: [
				["EBIT (FY26E)", "₹1,200 Cr", "Depreciation & Amort.", "₹180 Cr"],
				["Capital Expenditure", "₹260 Cr", "Increase in Net WC", "₹40 Cr"],
				["Total Debt (Market)", "₹4,000 Cr", "Cash & Equivalents", "₹600 Cr"],
				["Shares Outstanding", "100 Cr", "Stable FCFF Growth (g)", "5.0%"],
			],
		},
		questions: [
			{
				id: "vig-cfa-m-q1",
				question: "What is Meridian Infrastructure Ltd.'s FY26E Free Cash Flow to the Firm (FCFF)?",
				options: ["₹780 Cr", "₹820 Cr", "₹900 Cr", "₹1,080 Cr"],
				correctIndex: 0,
				explanation:
					"FCFF = EBIT(1 - T) + D&A - CapEx - ΔNWC = 1,200(0.75) + 180 - 260 - 40 = 900 + 180 - 300 = ₹780 Cr.",
				bloomLevel: "Application",
			},
			{
				id: "vig-cfa-m-q2",
				question: "Using the target market-value weights, what is Meridian's Weighted Average Cost of Capital (WACC)?",
				options: ["9.84%", "10.32%", "10.92%", "11.84%"],
				correctIndex: 2,
				explanation:
					"Ke = 7.0% + 1.20(5.5%) = 13.60%. After-tax Kd = 9.2%(1 - 0.25) = 6.90%. WACC = 0.60(13.60%) + 0.40(6.90%) = 8.16% + 2.76% = 10.92%.",
				bloomLevel: "Application",
			},
			{
				id: "vig-cfa-m-q3",
				question: "Using the single-stage Gordon Growth FCFF model, what is the closest implied Enterprise Value (EV)?",
				options: ["₹13,176 Cr", "₹13,834 Cr", "₹15,600 Cr", "₹12,000 Cr"],
				correctIndex: 1,
				explanation:
					"EV = FCFF₁ / (WACC - g) = 780 × 1.05 / (0.1092 - 0.05) = 819 / 0.0592 = ₹13,834.46 Cr.",
				bloomLevel: "Analysis",
			},
			{
				id: "vig-cfa-m-q4",
				question: "Given Net Debt = ₹3,400 Cr (₹4,000 Cr - ₹600 Cr), what is the implied intrinsic value per share?",
				options: ["₹98.34", "₹104.34", "₹138.34", "₹144.34"],
				correctIndex: 1,
				explanation:
					"Equity Value = EV - Net Debt = ₹13,834.46 Cr - ₹3,400 Cr = ₹10,434.46 Cr. Divided by 100 Cr shares = ₹104.34 per share.",
				bloomLevel: "Evaluation",
			},
		],
	},
	{
		id: "vig-cfp-nair-family",
		trackSlugs: ["cfp", "ce-portfolio-tax-harvesting"],
		title: "Dr. Nair Family Wealth & Tax Capstone — FY 2025-26 Item Set",
		domainBadge: "TAX & ESTATE CAPSTONE",
		difficulty: "Capstone",
		scenarioNarrative:
			"Dr. Meera Nair (age 46, New Tax Regime) earns ₹42,00,000 annual basic + allowances at a private hospital chain offering corporate NPS. Her equity mutual fund portfolio contains two eligible long-term lots (>365 days) and one short-term lot (<365 days). She also wants to insulate her ₹3 Cr term insurance policy proceeds from business creditors of her spouse.",
		exhibit: {
			caption: "Exhibit 1: Dr. Nair Portfolio & Benefits Snapshot (FY 2025-26)",
			headers: ["Item", "Holding / Detail", "Cost / Basis", "Current Value"],
			rows: [
				["Equity MF Lot A (480d)", "Large-Cap Index", "₹8,00,000", "₹9,65,000"],
				["Equity MF Lot B (190d)", "Sectoral Fund", "₹5,00,000", "₹4,60,000"],
				["Corporate NPS Base", "Basic Salary ₹20,00,000", "New Tax Regime", "§80CCD(2)"],
				["Term Life Cover", "₹3.0 Cr Sum Assured", "Creditor Ring-Fence", "MWP Act"],
			],
		},
		questions: [
			{
				id: "vig-cfp-n-q1",
				question: "If Dr. Nair redeems both Lot A and Lot B in FY 2025-26, what is her taxable §112A LTCG?",
				options: ["₹0 (fully exempt)", "₹40,000", "₹1,25,000", "₹1,65,000"],
				correctIndex: 0,
				explanation:
					"Lot A LTCG = +₹1,65,000. Lot B STCL = -₹40,000. Under §70, STCL sets off against LTCG -> net LTCG = ₹1,25,000, which equals the exact ₹1,25,000 §112A exemption limit -> taxable LTCG = ₹0.",
				bloomLevel: "Analysis",
			},
			{
				id: "vig-cfp-n-q2",
				question: "Under the New Tax Regime (FY 2025-26), what is the maximum employer NPS deduction under §80CCD(2) on ₹20,00,000 basic salary?",
				options: ["₹1,00,000 (5%)", "₹2,00,000 (10%)", "₹2,80,000 (14%)", "₹3,00,000 (15%)"],
				correctIndex: 2,
				explanation:
					"Finance Act 2024 raised employer corporate NPS deduction under §80CCD(2) in the New Tax Regime to 14% of basic salary + DA (14% × ₹20,00,000 = ₹2,80,000).",
				bloomLevel: "Application",
			},
			{
				id: "vig-cfp-n-q3",
				question: "Which statutory endorsement legally protects Dr. Nair's term insurance proceeds from family business creditors?",
				options: [
					"Standard Nomination under §39 of Insurance Act",
					"Endorsement under §6 of the Married Women's Property (MWP) Act, 1874",
					"Power of Attorney favoring spouse",
					"Simple Assignment to lender",
				],
				correctIndex: 1,
				explanation:
					"Only a trust created under Section 6 of the MWP Act, 1874 (taken at policy inception) creates a statutory ring-fence against creditors and court attachments.",
				bloomLevel: "Evaluation",
			},
			{
				id: "vig-cfp-n-q4",
				question: "If Dr. Nair reinvests the redeemed ₹9,65,000 into the same equity index fund the next day, what happens to her cost basis in India?",
				options: [
					"Disallowed by Indian wash-sale rule (30 days)",
					"Resets to ₹9,65,000 with a fresh holding period",
					"Retains ₹8,00,000 historical basis",
					"Triggers 20% STT clawback penalty",
				],
				correctIndex: 1,
				explanation:
					"Indian Income-tax law has no US-style 30-day wash-sale rule for mutual funds/listed equity; genuine market execution resets the FIFO cost basis and restarts the 365-day clock.",
				bloomLevel: "Analysis",
			},
		],
	},
	{
		id: "vig-icsi-vanguard-rpt",
		trackSlugs: ["ce-icsi-lodr-rpt-pit", "ce-icsi-secretarial-mca-v3"],
		title: "Vanguard Precision Ltd. — SEBI LODR Reg 23 RPT & SDD Item Set",
		domainBadge: "CS SECRETARIAL GOVERNANCE",
		difficulty: "Compliance",
		scenarioNarrative:
			"Vanguard Precision Ltd. is an NSE-listed manufacturing company with consolidated annual turnover of ₹8,500 Cr as per its latest audited financial statements. During Q2 FY26, the CFO places a proposed supply contract with a Promoter-group entity (Vanguard Alloys Pvt. Ltd.) worth ₹920 Cr, plus an existing approved IT services contract of ₹180 Cr with the same related party in the same financial year.",
		exhibit: {
			caption: "Exhibit 1: Proposed & Active Related Party Transactions (FY26)",
			headers: ["Counterparty", "Nature", "FY26 Value", "Status"],
			rows: [
				["Vanguard Alloys Pvt. Ltd.", "Raw Material Supply", "₹920 Cr", "Proposed"],
				["Vanguard Alloys Pvt. Ltd.", "IT Support Services", "₹180 Cr", "Active"],
				["Consolidated Turnover", "Audited FY25", "₹8,500 Cr", "Baseline"],
				["Reg 23 Materiality Cap", "min(₹1,000 Cr, 10% TO)", "₹850 Cr", "Threshold"],
			],
		},
		questions: [
			{
				id: "vig-icsi-v-q1",
				question: "Under SEBI LODR Regulation 23(1), what is the Material RPT threshold for Vanguard Precision Ltd.?",
				options: ["₹850 Cr (10% of turnover)", "₹1,000 Cr flat", "₹1,100 Cr combined", "₹425 Cr (5% of turnover)"],
				correctIndex: 0,
				explanation:
					"Material RPT threshold = LOWER of ₹1,000 Cr or 10% of consolidated annual turnover. 10% of ₹8,500 Cr = ₹850 Cr, which is lower than ₹1,000 Cr.",
				bloomLevel: "Application",
			},
			{
				id: "vig-icsi-v-q2",
				question: "Who is legally eligible to vote on approving this RPT inside the Audit Committee?",
				options: [
					"All directors including the Managing Director",
					"Only Independent Directors who are members of the Audit Committee",
					"Majority of executive directors",
					"Only promoter nominee directors",
				],
				correctIndex: 1,
				explanation:
					"Under SEBI LODR Regulation 23(2), only Independent Directors who are members of the Audit Committee can approve related party transactions.",
				bloomLevel: "Analysis",
			},
			{
				id: "vig-icsi-v-q3",
				question: "When the confidential Board note on this material supply deal is shared with external valuers, how long must the Structured Digital Database (SDD) entry be preserved under SEBI PIT Reg 3(5)?",
				options: ["3 years", "5 years", "At least 8 years (longer if enforcement pending)", "1 year post AGM"],
				correctIndex: 2,
				explanation:
					"SEBI PIT Regulation 3(6) requires the non-tamperable, time-stamped SDD to be preserved for at least 8 years after completion of the relevant transactions (or longer during SEBI proceedings).",
				bloomLevel: "Evaluation",
			},
		],
	},
	{
		id: "vig-tax-crossborder-rsu",
		trackSlugs: ["ce-us-equities-schedule-fa", "ce-new-income-tax-act"],
		title: "Aarav Kulkarni — US RSU Vesting, Schedule FA & Form 67 Item Set",
		domainBadge: "CROSS-BORDER TAX",
		difficulty: "Institutional",
		scenarioNarrative:
			"Aarav Kulkarni (Resident & Ordinarily Resident in India) holds vested US RSUs in a NASDAQ-listed employer. During calendar year 2025, his brokerage peak balance occurred on August 14 ($40,000; SBI TTBR ₹84.00) and closing balance on Dec 31 was $36,000 (SBI TTBR ₹85.00). He received $1,000 gross dividend on Sep 30 (SBI TTBR ₹84.50) after 25% US withholding tax under the India-US DTAA. His Indian marginal slab is 30%.",
		exhibit: {
			caption: "Exhibit 1: Foreign Asset & Dividend Schedule (CY 2025)",
			headers: ["Field", "USD Amount", "SBI TTBR", "INR Equivalent"],
			rows: [
				["Peak Value (Aug 14)", "$40,000", "₹84.00", "₹33,60,000"],
				["Closing Value (Dec 31)", "$36,000", "₹85.00", "₹30,60,000"],
				["Gross Dividend (Sep 30)", "$1,000", "₹84.50", "₹84,500"],
				["US WHT @ 25%", "$250", "₹84.50", "₹21,125"],
			],
		},
		questions: [
			{
				id: "vig-tax-r-q1",
				question: "Which reporting period applies to ITR Schedule FA disclosures for foreign assets?",
				options: [
					"Indian Financial Year (Apr 1 – Mar 31)",
					"Calendar Year (Jan 1 – Dec 31 preceding the Assessment Year)",
					"US Fiscal Year (Oct 1 – Sep 30)",
					"Employer RSU vesting anniversary year",
				],
				correctIndex: 1,
				explanation:
					"Schedule FA in the Indian ITR requires reporting foreign assets held at any time during the relevant **calendar year** (Jan 1 to Dec 31) preceding the Assessment Year.",
				bloomLevel: "Application",
			},
			{
				id: "vig-tax-r-q2",
				question: "What is the maximum Foreign Tax Credit (FTC) Aarav can claim via Form 67 on the dividend?",
				options: ["₹25,350", "₹21,125", "₹12,675", "₹0 (foreign tax non-creditable)"],
				correctIndex: 1,
				explanation:
					"Allowable FTC is the lower of foreign tax paid (₹21,125 @ 25%) and Indian tax payable on the same income (₹84,500 × 30% = ₹25,350). Thus ₹21,125 is fully creditable if Form 67 is filed within the Rule 128 window.",
				bloomLevel: "Analysis",
			},
			{
				id: "vig-tax-r-q3",
				question: "What is the fixed undisclosed foreign asset penalty under Section 43 of the Black Money Act if Schedule FA is omitted (above the ₹20L movable asset threshold)?",
				options: ["₹50,000", "₹1,00,000", "₹5,00,000", "₹10,00,000 per Assessment Year"],
				correctIndex: 3,
				explanation:
					"Under Section 43 of the Black Money (Undisclosed Foreign Income and Assets) Act, 2015, failure to disclose foreign assets exceeding ₹20 lakh (movable asset threshold amended by Finance (No. 2) Act 2024) attracts a ₹10 lakh penalty per Assessment Year.",
				bloomLevel: "Evaluation",
			},
		],
	},
	{
		id: "vig-sebi-pmla-cscrf",
		trackSlugs: ["ce-pmla-aml-cscrf", "nism"],
		title: "Apex Wealth Broking — PMLA STR & SEBI CSCRF Incident Item Set",
		domainBadge: "AML & CYBER COMPLIANCE",
		difficulty: "Compliance",
		scenarioNarrative:
			"At 10:00 AM IST on a Tuesday, Apex Wealth Broking's surveillance desk flags two simultaneous events: (1) a client funded ₹45 lakh from three unrelated third-party accounts and attempted immediate redemption to an offshore shell account, and (2) the SOC detects unauthorized exfiltration of client KYC metadata from a staging API endpoint.",
		exhibit: {
			caption: "Exhibit 1: Simultaneous Regulatory Escalation Timeline",
			headers: ["Event", "Primary Regulator / Body", "Statutory SLA", "Critical Constraint"],
			rows: [
				["Event 1: Suspicious Layering", "FIU-IND (FINnet 2.0)", "7 Days of suspicion", "Strict No Tipping-Off"],
				["Event 2: KYC Data Breach", "CERT-In & SEBI CSCRF", "6 Hours (CERT-In)", "Preserve Forensic Logs"],
			],
		},
		questions: [
			{
				id: "vig-sebi-p-q1",
				question: "What is the statutory timeline for the Principal Officer to file a Suspicious Transaction Report (STR) with FIU-IND once suspicion is confirmed?",
				options: [
					"Within 24 hours",
					"Within 7 days of arriving at the conclusion of suspicion",
					"By the 15th of the following month",
					"At the end of the financial quarter",
				],
				correctIndex: 1,
				explanation:
					"Under PMLA Rule 8, STRs must be filed by the Principal Officer with FIU-IND within 7 days of arriving at a conclusion that a transaction or series of transactions is suspicious.",
				bloomLevel: "Application",
			},
			{
				id: "vig-sebi-p-q2",
				question: "What must the Relationship Manager tell the client if the client calls asking why the redemption is under review?",
				options: [
					"Inform them that an STR has been filed with FIU-IND",
					"Forward the internal AML escalation email to the client",
					"Do NOT disclose that an STR is being evaluated or filed (tipping-off is illegal)",
					"Ask the client to bring cash to clear the account",
				],
				correctIndex: 2,
				explanation:
					"Tipping-off is strictly prohibited under PMLA & SEBI AML Master Circulars. Staff must keep the STR filing strictly confidential while maintaining standard operational courtesy.",
				bloomLevel: "Evaluation",
			},
			{
				id: "vig-sebi-p-q3",
				question: "Under CERT-In directions and SEBI CSCRF cyber incident norms, what is the mandatory initial incident reporting window for Event 2 (unauthorized KYC data exfiltration)?",
				options: ["6 hours of noticing the incident", "72 hours", "7 working days", "30 calendar days"],
				correctIndex: 0,
				explanation:
					"CERT-In Cyber Security Directions (2022) and SEBI CSCRF frameworks mandate reporting reportable cyber incidents (including data breaches/unauthorized access) within 6 hours of noticing or being brought to notice.",
				bloomLevel: "Application",
			},
		],
	},
];

/**
 * Returns institutional case-study vignettes mapped to a given Academy track slug.
 *
 * Purpose: Provide CFA/CFP/CS/Tax/Compliance item-set vignettes on track detail pages.
 * Inputs: trackSlug string.
 * Outputs: Matching array of AcademyCaseVignette objects (empty array if none mapped).
 * Edge cases: Case-insensitive slug matching.
 */
export function getCaseVignettesForTrack(trackSlug: string): AcademyCaseVignette[] {
	const norm = String(trackSlug || "").trim().toLowerCase();
	return ACADEMY_CASE_VIGNETTES.filter((v) => v.trackSlugs.includes(norm));
}
