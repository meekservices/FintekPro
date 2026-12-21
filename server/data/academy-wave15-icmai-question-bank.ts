/**
 * FintekPro Academy — Wave 15 ICMAI Cost & Management Accountant (CMA India) CEP Question Bank
 *
 * 6 original, scenario-based 2026 practitioner MCQs for `ce-icmai-cost-audit-gst`
 * (completing the Indian CA + CS + CMA statutory continuing education trilogy).
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const ACADEMY_WAVE15_ICMAI_QUESTION_BANK: NismPracticeQuestion[] = [
	{
		id: "w15-cma-1",
		courseId: "ce-icmai-cost-audit-gst",
		chapter: 1,
		chapterTitle: "§148 Cost Audit Applicability",
		topic: "Regulated vs Non-Regulated Thresholds",
		question:
			"Under Section 148 of the Companies Act, 2013 and Companies (Cost Records and Audit) Rules, 2014, what overall annual turnover & individual product/service turnover thresholds mandate Cost Audit for (i) Regulated vs. (ii) Non-Regulated sectors?",
		options: [
			"₹10 Cr / ₹2 Cr (Regulated) and ₹25 Cr / ₹5 Cr (Non-Regulated)",
			"₹50 Cr / ₹25 Cr (Regulated) and ₹100 Cr / ₹35 Cr (Non-Regulated)",
			"₹250 Cr / ₹100 Cr uniformly",
			"Only listed companies above ₹1,000 Cr",
		],
		correctIndex: 1,
		explanation:
			"Cost Audit applies when overall annual turnover reaches ₹50 Cr (individual product/service ≥ ₹25 Cr) for Regulated sectors, and ₹100 Cr (individual ≥ ₹35 Cr) for Non-Regulated sectors.",
	},
	{
		id: "w15-cma-2",
		courseId: "ce-icmai-cost-audit-gst",
		chapter: 1,
		chapterTitle: "§148 Cost Audit Applicability",
		topic: "CRA-2 / CRA-3 / CRA-4 Filing Sequence",
		question:
			"Which filing sequence correctly describes the statutory MCA Cost Audit forms and their deadlines?",
		options: [
			"CRA-4 appoints auditor, CRA-2 files XBRL report, CRA-3 pays fee",
			"CRA-2 intimates appointment (within 30d of Board meeting / 180d of FY); CRA-3 is the Cost Audit Report (180d of FY end); CRA-4 is company XBRL filing with MCA (within 30d of receiving CRA-3)",
			"Only CRA-1 is filed with GSTN",
			"CRA-2, CRA-3, and CRA-4 are all filed once every 5 years",
		],
		correctIndex: 1,
		explanation:
			"CRA-2 reports appointment, CRA-3 delivers the signed Cost Audit Report to the Board within 180 days of FY close, and CRA-4 submits XBRL to MCA within 30 days of CRA-3 receipt.",
	},
	{
		id: "w15-cma-3",
		courseId: "ce-icmai-cost-audit-gst",
		chapter: 2,
		chapterTitle: "CAS-4 & GST Rule 30 Valuation",
		topic: "Captive Consumption 110% Rule",
		question:
			"Under CGST Rule 30 read with CAS-4 (Revised 2018), when goods are supplied to a distinct/related person or captively consumed where open-market value is unavailable, what valuation benchmark applies?",
		options: [
			"50% of direct material cost only",
			"110% of the cost of production / acquisition determined under CAS-4 principles",
			"Historical written-down asset value",
			"Zero GST value",
		],
		correctIndex: 1,
		explanation:
			"CGST Rule 30 prescribes 110% of cost of production/manufacture or cost of acquisition, with Cost Accounting Standard CAS-4 serving as the authoritative cost benchmark.",
	},
	{
		id: "w15-cma-4",
		courseId: "ce-icmai-cost-audit-gst",
		chapter: 2,
		chapterTitle: "CAS-4 & GST Rule 30 Valuation",
		topic: "GSTR-9 & GSTR-9C Threshold",
		question:
			"Above what annual aggregate turnover threshold must a GST-registered taxpayer file the self-certified Reconciliation Statement in Form GSTR-9C alongside Annual Return Form GSTR-9 (standard due date Dec 31)?",
		options: ["₹1 crore", "₹2 crore", "₹5 crore", "₹50 crore"],
		correctIndex: 2,
		explanation:
			"Form GSTR-9C (now self-certified since FY 2020-21) is mandatory where aggregate annual turnover exceeds ₹5 crore (GSTR-9 applies above ₹2 crore).",
	},
	{
		id: "w15-cma-5",
		courseId: "ce-icmai-cost-audit-gst",
		chapter: 3,
		chapterTitle: "GST ITC & ICMAI CEP Mandate",
		topic: "Section 16(2)(aa) GSTR-2B Matching",
		question:
			"Under Section 16(2)(aa) of the CGST Act, what mandatory condition must a recipient satisfy before availing Input Tax Credit (ITC) on a supplier invoice?",
		options: [
			"Verbal confirmation over phone from supplier",
			"Invoice details must be furnished by the supplier in GSTR-1/IFF and communicated to the recipient in Form GSTR-2B",
			"Claim 10% provisional excess ITC automatically",
			"Only cash purchases above ₹1 lakh qualify",
		],
		correctIndex: 1,
		explanation:
			"Section 16(2)(aa) makes supplier upload and reflection in GSTR-2B a strict statutory condition for valid ITC availment (subject to §17(5) blocked-credit checks).",
	},
	{
		id: "w15-cma-6",
		courseId: "ce-icmai-cost-audit-gst",
		chapter: 3,
		chapterTitle: "GST ITC & ICMAI CEP Mandate",
		topic: "ICMAI Annual CEP Mandate",
		question:
			"Under ICMAI Continuing Education Programme (CEP) Guidelines, how many CEP hours must a practicing Cost & Management Accountant (CMA holding COP, < 65 years) earn each Financial Year (Apr–Mar)?",
		options: [
			"5 hours every 3 years",
			"15 CEP hours per Financial Year (typically min 10 structured + up to 5 unstructured)",
			"60 hours per month",
			"Zero mandatory hours",
		],
		correctIndex: 1,
		explanation:
			"ICMAI requires COP holders (<65 yrs) to complete 15 CEP hours per FY (Apr–Mar), distinguishing structured branch/chapter hours from unstructured self-directed learning.",
	},
];
