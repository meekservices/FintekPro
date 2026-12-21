/**
 * FintekPro Academy — Wave 14 ICSI Company Secretary (CS) CPE Question Bank
 *
 * 12 original, scenario-based 2026 practitioner MCQs (6 each across 2 courses):
 * - ce-icsi-lodr-rpt-pit (SEBI LODR, RPT, Reg 30, SDD, ASCR)
 * - ce-icsi-secretarial-mca-v3 (Secretarial Audit MR-3, MCA V3, PAS Rule 9B, SBO BEN-2, CSR-2, ICSI CPE)
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const ACADEMY_WAVE14_ICSI_QUESTION_BANK: NismPracticeQuestion[] = [
	// 1. SEBI LODR, RPT & PIT Structured Digital Database (ce-icsi-lodr-rpt-pit)
	{
		id: "w14-icsi-1",
		courseId: "ce-icsi-lodr-rpt-pit",
		chapter: 1,
		chapterTitle: "SEBI LODR Reg 23 & 30",
		topic: "Material Related Party Transaction (RPT)",
		question:
			"Under SEBI (LODR) Regulation 23, when is a transaction with a related party considered 'material' requiring prior approval of non-related shareholders (unless exempted)?",
		options: [
			"Exceeding ₹100 Cr only",
			"Exceeding ₹1,000 Cr or 10% of the annual consolidated turnover of the listed entity, whichever is lower",
			"Exceeding 50% of net profit",
			"Only if paid in foreign currency",
		],
		correctIndex: 1,
		explanation:
			"Reg 23(1) defines material RPTs as transactions exceeding ₹1,000 Cr or 10% of annual consolidated turnover (whichever is lower), requiring prior Audit Committee and shareholder approval.",
	},
	{
		id: "w14-icsi-2",
		courseId: "ce-icsi-lodr-rpt-pit",
		chapter: 1,
		chapterTitle: "SEBI LODR Reg 23 & 30",
		topic: "Reg 30 Event Disclosure Timelines",
		question:
			"Under amended SEBI (LODR) Regulation 30, what are the standard disclosure deadlines to stock exchanges for (i) Board Meeting decisions, (ii) internal material events, and (iii) external events not emanating from within the listed entity?",
		options: [
			"7 days, 15 days, and 30 days",
			"30 minutes from Board Meeting closure, 12 hours for internal events, and 24 hours for external events",
			"48 hours uniformly for all events",
			"End of the financial quarter",
		],
		correctIndex: 1,
		explanation:
			"SEBI's tightened Reg 30 timelines require disclosure within 30 minutes of Board Meeting decisions, 12 hours for internal occurrences, and 24 hours for external events.",
	},
	{
		id: "w14-icsi-3",
		courseId: "ce-icsi-lodr-rpt-pit",
		chapter: 2,
		chapterTitle: "SEBI PIT & SDD Controls",
		topic: "Structured Digital Database (SDD)",
		question:
			"Under SEBI (PIT) Regulations, 2015, which compliance requirement strictly governs the Structured Digital Database (SDD) tracking Unpublished Price Sensitive Information (UPSI)?",
		options: [
			"May be maintained on a public Google Sheet or outsourced solely to a cloud vendor",
			"Must be maintained INTERNALLY (not outsourced), tamper-evident with timestamps & audit trails, and preserved for at least 8 years after transaction completion",
			"Deleted every 30 days",
			"Optional for listed entities below ₹500 Cr",
		],
		correctIndex: 1,
		explanation:
			"SEBI strictly mandates an internally maintained, non-outsourced, tamper-evident SDD recording PAN/identifier of sharer and recipient with audit trail retained ≥ 8 years.",
	},
	{
		id: "w14-icsi-4",
		courseId: "ce-icsi-lodr-rpt-pit",
		chapter: 2,
		chapterTitle: "SEBI PIT & SDD Controls",
		topic: "Reg 24A Annual Secretarial Compliance Report",
		question:
			"Under SEBI (LODR) Regulation 24A, within how many days from the end of each financial year must a listed entity submit its Annual Secretarial Compliance Report (ASCR) signed by a PCS to the stock exchanges?",
		options: ["30 days", "60 days from financial year end (May 30)", "120 days", "180 days"],
		correctIndex: 1,
		explanation:
			"The ASCR issued by a Practicing Company Secretary (PCS) must be filed with stock exchanges within 60 days from the end of the financial year.",
	},
	{
		id: "w14-icsi-5",
		courseId: "ce-icsi-lodr-rpt-pit",
		chapter: 3,
		chapterTitle: "Board Governance & Rumour Norms",
		topic: "Independent Director Special Resolution",
		question:
			"Under SEBI (LODR) Regulation 25(2A), what shareholder approval threshold is mandated for the appointment, re-appointment, or removal of an Independent Director of a listed entity?",
		options: [
			"Board resolution alone",
			"Ordinary resolution (>50%)",
			"Special Resolution (≥75% votes cast in favour)",
			"Unanimous 100% approval",
		],
		correctIndex: 2,
		explanation:
			"Regulation 25(2A) requires a Special Resolution for appointment, re-appointment, or removal of an Independent Director on listed company boards.",
	},
	{
		id: "w14-icsi-6",
		courseId: "ce-icsi-lodr-rpt-pit",
		chapter: 3,
		chapterTitle: "Board Governance & Rumour Norms",
		topic: "Reg 30(11) Rumour Verification",
		question:
			"Under SEBI (LODR) Regulation 30(11), what triggers mandatory confirmation, denial, or clarification of mainstream-media market rumours by top 100 / top 250 listed entities?",
		options: [
			"Every anonymous social-media comment regardless of stock price",
			"A specific reported rumour tied to an impending material event that coincides with a 'material price movement' as prescribed by stock exchanges (within 24 hours)",
			"Only annual AGM speeches",
			"Rumours older than 2 years",
		],
		correctIndex: 1,
		explanation:
			"SEBI calibrated Reg 30(11) to trigger rumour verification within 24 hours when linked to a material price movement in the listed entity's securities.",
	},

	// 2. Secretarial Audit (MR-3), MCA V3 & ICSI CPE Compliance (ce-icsi-secretarial-mca-v3)
	{
		id: "w14-mca-1",
		courseId: "ce-icsi-secretarial-mca-v3",
		chapter: 1,
		chapterTitle: "Secretarial Audit (Form MR-3)",
		topic: "§204 Mandatory Applicability",
		question:
			"Under Section 204 of the Companies Act, 2013 and Rule 9, which class of companies MUST obtain a Secretarial Audit Report (Form MR-3) from a Practicing Company Secretary?",
		options: [
			"Only One Person Companies (OPCs)",
			"Every listed company, every public company with paid-up capital ≥ ₹50 Cr or turnover ≥ ₹250 Cr, and every company with outstanding bank/PFI borrowings ≥ ₹100 Cr",
			"Only foreign subsidiaries under ₹1 Cr",
			"Only LLP partnerships",
		],
		correctIndex: 1,
		explanation:
			"Section 204 mandates MR-3 for listed entities, public companies meeting ₹50 Cr capital or ₹250 Cr turnover thresholds, and companies with ≥ ₹100 Cr bank/PFI borrowings.",
	},
	{
		id: "w14-mca-2",
		courseId: "ce-icsi-secretarial-mca-v3",
		chapter: 1,
		chapterTitle: "Secretarial Audit (Form MR-3)",
		topic: "Rule 9B Private Company Demat",
		question:
			"Under Rule 9B of the Companies (Prospectus and Allotment of Securities) Rules, which private companies must issue and facilitate dematerialization of their securities?",
		options: [
			"Small companies and government companies exclusively",
			"Non-small private companies (not qualifying as a small company or government company)",
			"Only listed public companies",
			"No private company is covered",
		],
		correctIndex: 1,
		explanation:
			"Rule 9B extended mandatory dematerialization beyond public companies to non-small private companies (excluding government companies).",
	},
	{
		id: "w14-mca-3",
		courseId: "ce-icsi-secretarial-mca-v3",
		chapter: 2,
		chapterTitle: "SBO (BEN-2) & Board Meetings",
		topic: "Significant Beneficial Owner (§90)",
		question:
			"Under Section 90 of the Companies Act, 2013, what minimum indirect/combined holding percentage (shares, voting rights, or dividend rights) triggers Significant Beneficial Owner (SBO) reporting via Form BEN-2?",
		options: ["1%", "5%", "10% or more (or right to exercise significant influence/control)", "51%"],
		correctIndex: 2,
		explanation:
			"An individual holding ≥10% indirectly (or together with direct holding) or exercising significant influence/control must be disclosed as an SBO via Form BEN-2.",
	},
	{
		id: "w14-mca-4",
		courseId: "ce-icsi-secretarial-mca-v3",
		chapter: 2,
		chapterTitle: "SBO (BEN-2) & Board Meetings",
		topic: "§173 Board Meeting Intervals",
		question:
			"Under Section 173(1) of the Companies Act, 2013, what is the statutory minimum number of Board Meetings per calendar year and maximum permissible gap between two consecutive meetings?",
		options: [
			"2 meetings; 180-day max gap",
			"4 meetings per year; maximum 120-day gap between two consecutive meetings",
			"12 monthly meetings; 30-day max gap",
			"1 AGM only",
		],
		correctIndex: 1,
		explanation:
			"Standard companies must hold at least 4 Board Meetings every year with no more than 120 days elapsing between two consecutive meetings (relaxation for OPC/small/startups).",
	},
	{
		id: "w14-mca-5",
		courseId: "ce-icsi-secretarial-mca-v3",
		chapter: 3,
		chapterTitle: "CSR-2 & ICSI Annual CPE",
		topic: "§135 CSR Thresholds & Spend",
		question:
			"Under Section 135, a company must spend at least 2% of its average net profits of the 3 immediately preceding FYs on CSR if during the preceding FY it hits:",
		options: [
			"Turnover ≥ ₹10 Cr only",
			"Net Worth ≥ ₹500 Cr, OR Turnover ≥ ₹1,000 Cr, OR Net Profit ≥ ₹5 Cr",
			"Employee count ≥ 50",
			"Only listed manufacturing firms",
		],
		correctIndex: 1,
		explanation:
			"Triggering any one of the three thresholds (₹500 Cr net worth, ₹1,000 Cr turnover, or ₹5 Cr net profit) mandates CSR committee compliance, 2% spend, and Form CSR-2 filing.",
	},
	{
		id: "w14-mca-6",
		courseId: "ce-icsi-secretarial-mca-v3",
		chapter: 3,
		chapterTitle: "CSR-2 & ICSI Annual CPE",
		topic: "ICSI Annual CPE Credit Mandate",
		question:
			"Under ICSI (Continuous Professional Education) Guidelines, how many CPE credits must a Practicing Company Secretary (PCS < 60 years) earn each Financial Year (Apr–Mar)?",
		options: [
			"40 hours per calendar year (20 structured + 20 unstructured)",
			"20 CPE credits per Financial Year (minimum 8 structured + up to 12 unstructured; 50% relaxation for 60+)",
			"5 credits every 3 years",
			"Zero mandatory credits",
		],
		correctIndex: 1,
		explanation:
			"Unlike ICAI's 40 hrs/calendar-year cycle, ICSI requires 20 CPE credits per Financial Year (Apr 1 – Mar 31): minimum 8 structured and up to 12 unstructured.",
	},
];
