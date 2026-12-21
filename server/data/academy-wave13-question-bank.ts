/**
 * FintekPro Academy — Wave 13 Complete Continuing Education, Statutory, Global & WealthTech Bank
 *
 * 72 original, scenario-based 2026 practitioner MCQs (6 each across 12 courses):
 * - ce-new-income-tax-act
 * - ce-portfolio-tax-harvesting
 * - ce-insurance-claims-ombudsman
 * - nism-iiic
 * - nism-xixd
 * - icai-indas-bank-audit
 * - ibbi-rv-land-plant
 * - cipm-gips-performance
 * - basel-icaap-ecl-risk
 * - uae-corp-tax-adit
 * - cisa-free-ai-governance
 * - wealthtech-rta-ops
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const ACADEMY_WAVE13_QUESTION_BANK: NismPracticeQuestion[] = [
	// 1. New Income-tax Act Transition & Faceless Assessments CE (ce-new-income-tax-act)
	{
		id: "w13-ita-1",
		courseId: "ce-new-income-tax-act",
		chapter: 1,
		chapterTitle: "Tax Year & Structural Modernization",
		topic: "Unified Tax Year Concept",
		question:
			"Under India's modernized Income-tax Bill architecture, which single unified term replaces the dual 'Previous Year (PY)' and 'Assessment Year (AY)' terminology?",
		options: ["Fiscal Period", "Tax Year (12-month financial year starting April 1)", "Calendar Assessment Cycle", "Filing Quarter"],
		correctIndex: 1,
		explanation:
			"The modernized legislation replaces the confusing PY/AY split with a single 'Tax Year' aligned to the April–March financial year.",
	},
	{
		id: "w13-ita-2",
		courseId: "ce-new-income-tax-act",
		chapter: 1,
		chapterTitle: "Tax Year & Structural Modernization",
		topic: "Updated Return (ITR-U) 48-Month Window",
		question:
			"Following Finance Act 2025, what is the extended window to voluntarily file an Updated Income-tax Return (ITR-U) to disclose omitted income?",
		options: [
			"12 months from end of relevant AY",
			"24 months from end of relevant AY",
			"48 months from the end of the relevant Assessment Year",
			"10 years with zero additional tax",
		],
		correctIndex: 2,
		explanation:
			"Finance Act 2025 doubled the ITR-U filing window from 24 months to 48 months from the end of the relevant assessment year (with graduated additional tax rates).",
	},
	{
		id: "w13-ita-3",
		courseId: "ce-new-income-tax-act",
		chapter: 2,
		chapterTitle: "AIS/TIS & Faceless Assessments",
		topic: "AIS vs Form 26AS Reconciliation",
		question:
			"Before filing ITR-2/ITR-3 for a high-volume investor, a mismatch appears between broker capital-gains statement and AIS/TIS. What is the compliant CA workflow?",
		options: [
			"Ignore AIS and submit without comment",
			"Reconcile transaction-level figures, submit structured online feedback on AIS if erroneous, and preserve supporting contract notes",
			"Delete the AIS row from the portal permanently",
			"Wait for a scrutiny notice to explain",
		],
		correctIndex: 1,
		explanation:
			"Reconciling against broker P&L/contract notes and submitting documented AIS feedback prevents automated defective-return (§139(9)) or discrepancy notices.",
	},
	{
		id: "w13-ita-4",
		courseId: "ce-new-income-tax-act",
		chapter: 2,
		chapterTitle: "AIS/TIS & Faceless Assessments",
		topic: "CIT(A) Appeal Filing Deadline",
		question:
			"Under faceless assessment proceedings (§144B), within how many days from service of an assessment order must an aggrieved assessee file Form 35 before the Faceless CIT(A) / NFAC?",
		options: ["7 days", "15 days", "30 days from date of service of order/demand notice", "180 days"],
		correctIndex: 2,
		explanation:
			"Form 35 appeals to the Commissioner (Appeals) must be filed within 30 days of service of the notice of demand/order (delay requires sufficient-cause condonation).",
	},
	{
		id: "w13-ita-5",
		courseId: "ce-new-income-tax-act",
		chapter: 3,
		chapterTitle: "Default Regime & Capital Gains",
		topic: "Form 10-IEA Opt-Out Rule",
		question:
			"For a taxpayer having business/professional income (ITR-3/4) who wishes to opt OUT of the default §115BAC New Tax Regime into the Old Regime, which form must be filed before the §139(1) due date?",
		options: ["Form 15G", "Form 10-IEA", "Form 67", "Form 10E"],
		correctIndex: 1,
		explanation:
			"Form 10-IEA is mandatory for business/professional assessees opting out of (or re-entering) the default §115BAC New Tax Regime.",
	},
	{
		id: "w13-ita-6",
		courseId: "ce-new-income-tax-act",
		chapter: 3,
		chapterTitle: "Default Regime & Capital Gains",
		topic: "Harmonized Capital Gains Rates",
		question:
			"Which core capital-gains rate pairing applies across Indian equities post Finance Act 2024/2025 harmonization?",
		options: [
			"10% LTCG / 15% STCG",
			"12.5% LTCG (§112A above ₹1.25L & §112) / 20% STCG (§111A)",
			"20% LTCG with indexation / 30% STCG",
			"5% flat across all assets",
		],
		correctIndex: 1,
		explanation:
			"Listed equity LTCG u/s 112A is taxed at 12.5% above ₹1.25 lakh and equity STCG u/s 111A at 20%.",
	},

	// 2. Portfolio Diagnostics, Overlap & Tax-Loss Harvesting Lab CE (ce-portfolio-tax-harvesting)
	{
		id: "w13-pth-1",
		courseId: "ce-portfolio-tax-harvesting",
		chapter: 1,
		chapterTitle: "Tax-Gain & Tax-Loss Harvesting",
		topic: "₹1.25L §112A Harvesting Reset",
		question:
			"An Indian resident holds equity MF units with ₹1,15,000 unrealized LTCG and no other §112A gains in the FY. Does Indian tax law impose a US-style 30-day 'wash-sale' prohibition if they redeem and repurchase the same fund to reset cost basis?",
		options: [
			"Yes — 60-day wash-sale ban applies",
			"No explicit wash-sale rule exists in Indian Income-tax law, though advisors must factor STT, exit loads, stamp duty & market slippage",
			"Yes — repurchase is banned for 1 year",
			"Only allowed for ELSS funds",
		],
		correctIndex: 1,
		explanation:
			"India lacks a US-style 30-day wash-sale disallowance rule; however, genuine market-based execution should consider exit loads, STT, stamp duty, and settlement drift.",
	},
	{
		id: "w13-pth-2",
		courseId: "ce-portfolio-tax-harvesting",
		chapter: 1,
		chapterTitle: "Tax-Gain & Tax-Loss Harvesting",
		topic: "FIFO Mutual Fund Cost Basis",
		question:
			"When a client redeems 500 units from a mutual fund folio accumulated through 24 monthly SIPs, which accounting method MUST be used to calculate capital gains?",
		options: [
			"LIFO (Last-In, First-Out)",
			"Weighted Average Cost",
			"FIFO (First-In, First-Out) within each demat/folio",
			"Client's arbitrary choice",
		],
		correctIndex: 2,
		explanation:
			"Indian tax law mandates First-In, First-Out (FIFO) unit matching per folio/demat account when computing holding periods and capital gains.",
	},
	{
		id: "w13-pth-3",
		courseId: "ce-portfolio-tax-harvesting",
		chapter: 2,
		chapterTitle: "SWP vs IDCW Cash-Flow Tax",
		topic: "SWP vs IDCW Tax Efficiency",
		question:
			"For a resident investor in the 30% tax slab needing ₹50,000/month cash flow from an equity MF held > 2 years, why is SWP generally more tax-efficient than IDCW?",
		options: [
			"IDCW is never allowed for senior citizens",
			"IDCW is 100% taxed at slab rate (plus TDS above threshold), whereas SWP taxes ONLY the embedded capital-gain fraction (principal is return of capital) at 12.5% LTCG above ₹1.25L",
			"SWP guarantees zero downside",
			"SWP is completely exempt from reporting in ITR",
		],
		correctIndex: 1,
		explanation:
			"Each SWP payout consists mostly of principal recovery plus a capital-gain portion taxed at favorable LTCG rates, unlike 100% slab-taxed IDCW dividends.",
	},
	{
		id: "w13-pth-4",
		courseId: "ce-portfolio-tax-harvesting",
		chapter: 2,
		chapterTitle: "SWP vs IDCW Cash-Flow Tax",
		topic: "Capital Loss Set-Off Rules",
		question:
			"Which set-off restriction correctly applies to Short-Term Capital Losses (STCL) vs. Long-Term Capital Losses (LTCL) in India?",
		options: [
			"Both STCL and LTCL can offset salary income",
			"STCL can offset both STCG and LTCG, whereas LTCL can offset ONLY LTCG (both carry forward up to 8 AYs if filed on time)",
			"LTCL can offset both STCG and LTCG, while STCL cannot",
			"Capital losses expire at the end of the same FY",
		],
		correctIndex: 1,
		explanation:
			"Under §70/§74, STCL sets off against both STCG and LTCG, while LTCL is restricted exclusively to LTCG; timely filing allows 8-year carry-forward.",
	},
	{
		id: "w13-pth-5",
		courseId: "ce-portfolio-tax-harvesting",
		chapter: 3,
		chapterTitle: "Diagnostics & Overlap Remediation",
		topic: "Rolling Returns vs Trailing Returns",
		question:
			"Why do institutional portfolio diagnostics rely on 3-year/5-year rolling returns rather than a single trailing point-to-point return?",
		options: [
			"Rolling returns ignore dividends",
			"Rolling returns eliminate start/end-date recency bias and show consistency across market cycles",
			"Trailing returns are illegal to display",
			"Rolling returns always show higher numbers",
		],
		correctIndex: 1,
		explanation:
			"Point-to-point trailing returns can be distorted by a single sharp bull or crash date; rolling returns evaluate consistency across hundreds of overlapping windows.",
	},
	{
		id: "w13-pth-6",
		courseId: "ce-portfolio-tax-harvesting",
		chapter: 3,
		chapterTitle: "Diagnostics & Overlap Remediation",
		topic: "Portfolio Overlap Remediation",
		question:
			"A client holds 5 large-cap active mutual funds with 72% stock overlap across top holdings. What is the most compliant advisory framing for suggesting consolidation?",
		options: [
			"'This consolidation is guaranteed to double your returns.'",
			"'Reducing redundant stock overlap improves portfolio structure and diversification without guaranteeing higher returns.'",
			"'Sell all funds immediately regardless of exit loads or STCG.'",
			"'Keep adding more funds with the exact same benchmark.'",
		],
		correctIndex: 1,
		explanation:
			"Fiduciary & FASP-AI compliant advice frames overlap reduction purely as structural diversification while evaluating taxes/exit loads and never promising returns.",
	},

	// 3. Insurance Claims Advocacy, Portability & Ombudsman Mastery CE (ce-insurance-claims-ombudsman)
	{
		id: "w13-ico-1",
		courseId: "ce-insurance-claims-ombudsman",
		chapter: 1,
		chapterTitle: "Health Portability & Moratorium",
		topic: "Portability Continuity Rules",
		question:
			"A policyholder wants to port their family floater health policy to a new insurer while preserving accrued PED waiting periods and moratorium credit. How far ahead of renewal must the request be initiated?",
		options: [
			"1 day after policy lapse",
			"Typically at least 45 days (up to 60 days) prior to renewal date with unbroken coverage",
			"6 months after renewal",
			"Portability erases all prior waiting-period credits",
		],
		correctIndex: 1,
		explanation:
			"IRDAI portability guidelines require applying before renewal (typically 45–60 days prior) with continuous policy history so accrued PED & moratorium credits transfer.",
	},
	{
		id: "w13-ico-2",
		courseId: "ce-insurance-claims-ombudsman",
		chapter: 1,
		chapterTitle: "Health Portability & Moratorium",
		topic: "60-Month Health Moratorium",
		question:
			"Under IRDAI's 2024 Health Master Circular, after 60 continuous months (5 years) of coverage, on what sole ground can an insurer contest or repudiate a health claim for alleged non-disclosure?",
		options: [
			"Minor clerical typos in the proposal form",
			"Any routine blood-pressure reading",
			"Established fraud only (moratorium protects against innocent non-disclosure)",
			"Unrelated accidental injuries",
		],
		correctIndex: 2,
		explanation:
			"After 5 continuous years (reduced from 8 years in 2024), health policies enter the non-contestable moratorium except in cases of established fraud.",
	},
	{
		id: "w13-ico-3",
		courseId: "ce-insurance-claims-ombudsman",
		chapter: 2,
		chapterTitle: "Cashless TAT & Room-Rent Disputes",
		topic: "IRDAI Proportionate Deduction Carve-Outs",
		question:
			"When a policyholder chooses a hospital room above their policy's room-rent sub-limit, which billed items are EXCLUDED from proportionate deduction under IRDAI guidelines?",
		options: [
			"Surgeon fees and OT charges",
			"Pharmacy/medicines, implants, and diagnostics billed at MRP / uniform standard rates",
			"Anesthetist charges",
			"All hospital charges double instead",
		],
		correctIndex: 1,
		explanation:
			"Proportionate deductions apply to associated professional/room-linked charges, NOT pharmacy, implants, consumables, or diagnostics with standard fixed pricing.",
	},
	{
		id: "w13-ico-4",
		courseId: "ce-insurance-claims-ombudsman",
		chapter: 2,
		chapterTitle: "Cashless TAT & Room-Rent Disputes",
		topic: "1-Hour / 3-Hour Cashless Escalation",
		question:
			"Under IRDAI 2024 norms, if an insurer delays final cashless discharge authorization beyond 3 hours and the hospital charges extra waiting-period expenses, who bears the incremental delay cost?",
		options: [
			"The patient always pays extra out-of-pocket",
			"The insurer must bear any additional amount charged by the hospital beyond the 3-hour SLA",
			"The hospital waives the entire bill",
			"The insurance agent pays from commission",
		],
		correctIndex: 1,
		explanation:
			"IRDAI mandates 1-hour pre-auth and 3-hour discharge decisions; any incremental charges caused by insurer delay beyond 3 hours are borne by the insurer.",
	},
	{
		id: "w13-ico-5",
		courseId: "ce-insurance-claims-ombudsman",
		chapter: 3,
		chapterTitle: "Bima Bharosa & Insurance Ombudsman",
		topic: "Ombudsman Pecuniary Jurisdiction",
		question:
			"What is the maximum claim/compensation value (including expenses) that the Insurance Ombudsman can adjudicate in India, and what filing fee is charged to the policyholder?",
		options: [
			"₹10 lakh; ₹5,000 fee",
			"₹25 lakh; ₹1,000 fee",
			"₹50 lakh; ZERO filing fee (free quasi-judicial forum)",
			"₹1 crore; 2% court fee",
		],
		correctIndex: 2,
		explanation:
			"The Insurance Ombudsman handles disputes up to ₹50 lakh (raised from ₹30 lakh) with zero filing fee and no lawyer required.",
	},
	{
		id: "w13-ico-6",
		courseId: "ce-insurance-claims-ombudsman",
		chapter: 3,
		chapterTitle: "Bima Bharosa & Insurance Ombudsman",
		topic: "Bima Bharosa Escalation Step",
		question:
			"Before approaching the Insurance Ombudsman regarding a wrongful claim repudiation, what prerequisite escalation step must the policyholder complete?",
		options: [
			"File a Supreme Court PIL first",
			"Lodge a written grievance with the insurer's Grievance Redressal Officer (or Bima Bharosa/IGMS) and allow up to 30 days for resolution",
			"Pay a ₹10,000 deposit",
			"Wait 3 years after repudiation",
		],
		correctIndex: 1,
		explanation:
			"A complainant must first represent in writing to the insurer's GRO / Bima Bharosa portal; if rejected or unresolved within 30 days (15 days insurer SLA), Ombudsman filing opens.",
	},

	// 4. NISM Series III-C: Fund-Based Compliance Officer (nism-iiic)
	{
		id: "w13-n3c-1",
		courseId: "nism-iiic",
		chapter: 1,
		chapterTitle: "Fund Intermediary Compliance",
		topic: "AMC Skin-in-the-Game Rule",
		question:
			"Under SEBI's Mutual Fund 'skin-in-the-game' alignment circular, what percentage of designated AMC key employees' compensation (above thresholds) must generally be invested in units of the mutual fund schemes they manage/oversee?",
		options: ["2%", "5%", "Up to 20% (with 3-year lock-in)", "100%"],
		correctIndex: 2,
		explanation:
			"SEBI mandated designated AMC employees to align interests via investments of up to 20% of compensation (tiered rules updated for junior/slab reliefs) locked in for 3 years.",
	},
	{
		id: "w13-n3c-2",
		courseId: "nism-iiic",
		chapter: 1,
		chapterTitle: "Fund Intermediary Compliance",
		topic: "Chinese Walls & Conflict Controls",
		question:
			"Inside an integrated AMC / AIF / PMS financial group, what is the primary regulatory purpose of maintaining 'Chinese Walls'?",
		options: [
			"To cut electricity expenses",
			"To prevent confidential/MNPI flows between advisory/deal teams and public-market trading/research desks",
			"To block clients from accessing statements",
			"To avoid filing taxes",
		],
		correctIndex: 1,
		explanation:
			"Information barriers ('Chinese Walls') prevent misuse of material non-public information and conflicts of interest across business lines.",
	},
	{
		id: "w13-n3c-3",
		courseId: "nism-iiic",
		chapter: 2,
		chapterTitle: "SEBI SCORES 2.0 & ODR",
		topic: "SCORES 2.0 Resolution Timeline",
		question:
			"Under SEBI's upgraded SCORES 2.0 investor grievance redressal framework, within how many calendar days must a regulated entity submit an Action Taken Report (ATR)?",
		options: ["3 days", "21 calendar days", "90 calendar days", "180 calendar days"],
		correctIndex: 1,
		explanation:
			"SCORES 2.0 shortened the regulated entity's investor grievance resolution timeline from 30 days down to 21 calendar days.",
	},
	{
		id: "w13-n3c-4",
		courseId: "nism-iiic",
		chapter: 2,
		chapterTitle: "SEBI SCORES 2.0 & ODR",
		topic: "AIF Annual PPM Audit",
		question:
			"Under SEBI (AIF) Regulations, what annual compliance audit verifies that an AIF adhered to the exact terms disclosed in its Private Placement Memorandum (PPM)?",
		options: [
			"Internal canteen audit",
			"Mandatory annual PPM Audit conducted by an independent auditor (filed within 6 months of FY end)",
			"No audit is required for AIFs",
			"Only tax audit u/s 44AB",
		],
		correctIndex: 1,
		explanation:
			"SEBI mandates an independent annual PPM audit for AIFs confirming compliance with investment conditions, fees, and disclosures, filed with Trustees and SEBI.",
	},
	{
		id: "w13-n3c-5",
		courseId: "nism-iiic",
		chapter: 3,
		chapterTitle: "Governance & Insider Trading",
		topic: "Trading Window Closure",
		question:
			"Under SEBI (PIT) Regulations, when is the trading window closed for designated persons around quarterly financial result declarations?",
		options: [
			"Only after results are published",
			"From the end of every quarter until 48 hours after the declaration of financial results",
			"Once every 5 years",
			"Only for IPO stocks",
		],
		correctIndex: 1,
		explanation:
			"The trading window closes from the end of each quarter until 48 hours after UPSI (financial results) is made generally available.",
	},
	{
		id: "w13-n3c-6",
		courseId: "nism-iiic",
		chapter: 3,
		chapterTitle: "Governance & Insider Trading",
		topic: "Independent Compliance Reporting",
		question:
			"To preserve independence in a Mutual Fund AMC, to whom must the Compliance Officer directly report material non-compliances and regulatory breaches?",
		options: [
			"Only to the marketing head",
			"Directly to the Trustees / AMC Board and SEBI (where mandated)",
			"Only to external distributors",
			"To the social media manager",
		],
		correctIndex: 1,
		explanation:
			"SEBI mandates the Compliance Officer to maintain independent reporting access to the Board/Trustees and promptly flag breaches to SEBI.",
	},

	// 5. NISM Series XIX-D / XIX-E: Modular AIF Managers (nism-xixd)
	{
		id: "w13-n19d-1",
		courseId: "nism-xixd",
		chapter: 1,
		chapterTitle: "AIF Structure & Rights",
		topic: "Mandatory Dematerialization of Units",
		question:
			"Under SEBI's AIF modernization circulars, in what form must newly issued units of Alternative Investment Funds (AIFs) be held?",
		options: ["Physical bearer certificates", "Mandatory dematerialized (Demat) form", "Email PDF receipt only", "Postcard ledger"],
		correctIndex: 1,
		explanation:
			"SEBI mandated dematerialization of AIF units to strengthen transparency, investor protection, and regulatory tracking.",
	},
	{
		id: "w13-n19d-2",
		courseId: "nism-xixd",
		chapter: 1,
		chapterTitle: "AIF Structure & Rights",
		topic: "Pro-Rata & Pari-Passu Investor Rights",
		question:
			"Under SEBI's pro-rata & pari-passu mandate for AIFs, investor rights in distributions and investments must generally be proportional to commitment, EXCEPT where:",
		options: [
			"The manager favors friends informally",
			"Specific carve-outs apply (e.g., differential rights allowed under SEBI rules for Large Value Funds / Accredited Investors / excused investors)",
			"Investors live in different cities",
			"Never allowed under any circumstance",
		],
		correctIndex: 1,
		explanation:
			"SEBI enforces pro-rata/pari-passu treatment while allowing transparent, disclosed exceptions such as LVFs for Accredited Investors or regulatory excuses.",
	},
	{
		id: "w13-n19d-3",
		courseId: "nism-xixd",
		chapter: 2,
		chapterTitle: "Cat III Leverage & Valuation",
		topic: "Category III AIF Leverage Cap",
		question:
			"What maximum leverage limit (gross exposure relative to NAV) is permitted by SEBI for Category III AIFs?",
		options: ["Zero leverage", "2 times (200%) of the fund's NAV", "10 times of NAV", "Unlimited"],
		correctIndex: 1,
		explanation:
			"Category III AIFs may employ leverage up to 2× (200%) of NAV subject to investor consent and SEBI risk-management guidelines.",
	},
	{
		id: "w13-n19d-4",
		courseId: "nism-xixd",
		chapter: 2,
		chapterTitle: "Cat III Leverage & Valuation",
		topic: "Mandatory Custodian Appointment",
		question:
			"Following SEBI's 2024 AIF amendments, which categories of AIFs must appoint a SEBI-registered custodian to safekeep securities?",
		options: [
			"Only Category III AIFs",
			"Category I, II, AND III AIFs (extended beyond the earlier Cat III / ₹500 Cr rule)",
			"No AIF requires a custodian",
			"Only offshore funds",
		],
		correctIndex: 1,
		explanation:
			"SEBI extended mandatory custodian appointment across Category I and II AIFs as well (subject to transition timelines and exemptions for pure government/small legacy structures).",
	},
	{
		id: "w13-n19d-5",
		courseId: "nism-xixd",
		chapter: 3,
		chapterTitle: "Dissolution Period & Taxation",
		topic: "Reg 29B Dissolution Period",
		question:
			"If a closed-ended Cat I/II AIF still holds illiquid investments at the end of its tenure, entering a Reg 29B Dissolution Period requires:",
		options: [
			"Manager's unilateral announcement",
			"≥75% investor consent by value plus bids arranged for ≥25% of unliquidated value",
			"100% unanimous approval",
			"Immediate forfeiture to SEBI",
		],
		correctIndex: 1,
		explanation:
			"SEBI Regulation 29B enables an orderly Dissolution Period upon ≥75% investor value approval and arranging bids for ≥25% of unliquidated investments.",
	},
	{
		id: "w13-n19d-6",
		courseId: "nism-xixd",
		chapter: 3,
		chapterTitle: "Dissolution Period & Taxation",
		topic: "Section 115UB Pass-Through Tax",
		question:
			"Under Section 115UB, which category of income earned by Category I and II AIFs is NOT given pass-through status and is instead taxed at the fund level?",
		options: ["Capital gains", "Dividend income", "Business income (PGBP)", "Interest income"],
		correctIndex: 2,
		explanation:
			"Section 115UB grants tax pass-through on non-business income (capital gains, interest, dividends) for Cat I/II AIFs; business income is taxed at the fund level.",
	},

	// 6. ICAI Ind AS 109 (ECL), IFRS 17, Bank Concurrent Audit & DISA (icai-indas-bank-audit)
	{
		id: "w13-ind-1",
		courseId: "icai-indas-bank-audit",
		chapter: 1,
		chapterTitle: "Ind AS 109 Expected Credit Loss",
		topic: "3-Stage ECL Model",
		question:
			"Under Ind AS 109 / IFRS 9, when a corporate loan exhibits a Significant Increase in Credit Risk (SICR) since origination (moving from Stage 1 to Stage 2), how must Expected Credit Loss (ECL) be measured?",
		options: [
			"Zero provision until default",
			"From 12-month ECL (Stage 1) to Lifetime ECL (Stage 2)",
			"Fixed 0.25% flat reserve",
			"Only after court insolvency filing",
		],
		correctIndex: 1,
		explanation:
			"Stage 1 recognizes 12-month ECL; Stage 2 (SICR) and Stage 3 (credit-impaired) require recognizing full Lifetime Expected Credit Loss.",
	},
	{
		id: "w13-ind-2",
		courseId: "icai-indas-bank-audit",
		chapter: 1,
		chapterTitle: "Ind AS 109 Expected Credit Loss",
		topic: "RBI IRAC 90-Day NPA & SMA",
		question:
			"Under RBI IRAC norms, when is a term loan classified as SMA-2 (Special Mention Account 2) immediately before becoming a Non-Performing Asset (NPA) at >90 days overdue?",
		options: ["1–30 days overdue", "31–60 days overdue", "61–90 days overdue", "120–180 days overdue"],
		correctIndex: 2,
		explanation:
			"SMA buckets are SMA-0 (1–30d), SMA-1 (31–60d), and SMA-2 (61–90d); crossing 90 days overdue triggers NPA classification.",
	},
	{
		id: "w13-ind-3",
		courseId: "icai-indas-bank-audit",
		chapter: 2,
		chapterTitle: "IFRS 17 / Ind AS 117 Insurance",
		topic: "Contractual Service Margin (CSM)",
		question:
			"Under IFRS 17 / Ind AS 117 General Measurement Model, how is the unearned profit (Contractual Service Margin — CSM) of a profitable insurance contract recognized?",
		options: [
			"Recognized 100% on Day 1 as upfront revenue",
			"Deferred in the liability and released systematically into profit/loss over the coverage period (while onerous-contract losses are expensed immediately)",
			"Never recognized in P&L",
			"Recorded only on policy surrender",
		],
		correctIndex: 1,
		explanation:
			"CSM prevents front-loading of insurance profits by releasing margins over service delivery, whereas onerous contracts require immediate Day-1 loss recognition.",
	},
	{
		id: "w13-ind-4",
		courseId: "icai-indas-bank-audit",
		chapter: 2,
		chapterTitle: "IFRS 17 / Ind AS 117 Insurance",
		topic: "Bank Concurrent Audit Focus",
		question:
			"In an RBI-mandated Bank Concurrent Audit, which finding is a classic high-priority red flag for the Long Form Audit Report (LFAR)?",
		options: [
			"Branch painting overdue",
			"Evergreening of stressed accounts, missing security/hypothecation perfection, or interest/processing-fee revenue leakage",
			"Coffee machine maintenance cost",
			"Standard NEFT transfer under ₹5,000",
		],
		correctIndex: 1,
		explanation:
			"Concurrent audits detect early evergreening, unperfected collateral charges, KYC breaches, and fee/interest revenue leakage in real time.",
	},
	{
		id: "w13-ind-5",
		courseId: "icai-indas-bank-audit",
		chapter: 3,
		chapterTitle: "UDIN & DISA Controls",
		topic: "ICAI UDIN Structure",
		question:
			"How many alphanumeric characters make up a valid ICAI Unique Document Identification Number (UDIN), and what do characters 1–8 encode?",
		options: [
			"10 digits; random hash only",
			"18 characters: 2-digit Year + 6-digit ICAI Membership Number + 10-char unique alphanumeric identifier",
			"12 characters: PAN + year",
			"24 characters: GSTIN + date",
		],
		correctIndex: 1,
		explanation:
			"ICAI UDINs are strictly 18 characters: YY (year) + MMMMMM (6-digit membership number) + 10 alphanumeric characters.",
	},
	{
		id: "w13-ind-6",
		courseId: "icai-indas-bank-audit",
		chapter: 3,
		chapterTitle: "UDIN & DISA Controls",
		topic: "DISA IT General Controls",
		question:
			"During a CBS (Core Banking Solution) IT audit under DISA principles, which control prevents a single employee from both initiating and approving a ₹5 crore wire transfer?",
		options: [
			"Auto-backup scheduling",
			"Segregation of Duties (Maker-Checker enforcement via RBAC)",
			"Screen brightness dimming",
			"Single shared branch password",
		],
		correctIndex: 1,
		explanation:
			"Maker-Checker segregation of duties enforced through Role-Based Access Control (RBAC) eliminates unilateral fraud risk.",
	},

	// 7. IBBI Registered Valuer — Land & Building + Plant & Machinery (ibbi-rv-land-plant)
	{
		id: "w13-rv-1",
		courseId: "ibbi-rv-land-plant",
		chapter: 1,
		chapterTitle: "Real Estate Valuation Approaches",
		topic: "Three Core Valuation Approaches",
		question:
			"Under International Valuation Standards (IVS) and IBBI guidelines, which valuation approach is MOST appropriate for a stabilized, income-generating commercial office building with long-term leases?",
		options: [
			"Scrap value approach",
			"Income Approach (Capitalization of NOI / Discounted Cash Flow)",
			"Historical book cost minus GST",
			"Auction reserve guess",
		],
		correctIndex: 1,
		explanation:
			"For income-producing commercial real estate, the Income Approach (NOI ÷ Cap Rate or DCF) best reflects market-participant cash-flow pricing.",
	},
	{
		id: "w13-rv-2",
		courseId: "ibbi-rv-land-plant",
		chapter: 1,
		chapterTitle: "Real Estate Valuation Approaches",
		topic: "Highest and Best Use (HBU)",
		question:
			"For a parcel of land to qualify under a specific 'Highest and Best Use' (HBU) valuation premise, it must be simultaneously:",
		options: [
			"Largest possible tower regardless of zoning",
			"Physically possible, legally permissible, financially feasible, and maximally productive",
			"Owned by a listed company only",
			"Exempt from municipal taxes",
		],
		correctIndex: 1,
		explanation:
			"IVS defines HBU via the four-part test: physically possible, legally permissible (zoning/FSI), financially feasible, and maximally productive.",
	},
	{
		id: "w13-rv-3",
		courseId: "ibbi-rv-land-plant",
		chapter: 2,
		chapterTitle: "Plant & Machinery Obsolescence",
		topic: "Three Forms of Obsolescence",
		question:
			"When valuing an older textile factory using Depreciated Replacement Cost (DRC), a sudden ban on its dye process making the machines unusable without retrofitting represents:",
		options: [
			"Physical deterioration only",
			"Functional / economic (external) obsolescence",
			"Land appreciation",
			"Deferred tax asset",
		],
		correctIndex: 1,
		explanation:
			"DRC adjusts Replacement Cost New for physical deterioration, functional obsolescence (design/efficiency lag), and economic/external obsolescence (regulatory/demand shifts).",
	},
	{
		id: "w13-rv-4",
		courseId: "ibbi-rv-land-plant",
		chapter: 2,
		chapterTitle: "Plant & Machinery Obsolescence",
		topic: "Depreciated Replacement Cost Formula",
		question:
			"A specialized industrial asset has a Replacement Cost New (RCN) of ₹10 Cr, 25% physical depreciation, and ₹1 Cr functional obsolescence. What is its indicated DRC value?",
		options: ["₹10.0 Cr", "₹7.5 Cr", "₹6.5 Cr", "₹9.0 Cr"],
		correctIndex: 2,
		explanation:
			"DRC = RCN − Physical Depreciation − Obsolescence = ₹10.0 Cr − ₹2.5 Cr − ₹1.0 Cr = ₹6.5 Cr.",
	},
	{
		id: "w13-rv-5",
		courseId: "ibbi-rv-land-plant",
		chapter: 3,
		chapterTitle: "IBBI Ethics & Continuing Education",
		topic: "Three IBBI RV Asset Classes",
		question:
			"Which three official asset classes are registered under the Companies (Registered Valuers and Valuation) Rules, 2017 administered by IBBI?",
		options: [
			"Equities, Crypto, and Gold",
			"Land & Building, Plant & Machinery, and Securities or Financial Assets (SFA)",
			"Startups, Art, and Vehicles",
			"Bonds, Loans, and Forex",
		],
		correctIndex: 1,
		explanation:
			"IBBI registers valuers in three classes: Land & Building, Plant & Machinery, and Securities or Financial Assets (SFA).",
	},
	{
		id: "w13-rv-6",
		courseId: "ibbi-rv-land-plant",
		chapter: 3,
		chapterTitle: "IBBI Ethics & Continuing Education",
		topic: "IBBI Valuer Independence",
		question:
			"Under IBBI Model Code of Conduct, can a Registered Valuer charge a contingent fee based on arriving at a pre-agreed higher valuation figure for a bank loan?",
		options: [
			"Yes — standard market practice",
			"No — contingent/success-based fees compromise independence and violate the IBBI Code of Conduct",
			"Only if fee is under ₹1 lakh",
			"Only for Plant & Machinery",
		],
		correctIndex: 1,
		explanation:
			"Registered Valuers must remain strictly impartial and independent; contingent fees tied to valuation outcomes are expressly prohibited.",
	},

	// 8. CIPM® & GIPS® Investment Performance Measurement (cipm-gips-performance)
	{
		id: "w13-gips-1",
		courseId: "cipm-gips-performance",
		chapter: 1,
		chapterTitle: "TWRR vs MWRR & Dietz",
		topic: "Manager Skill vs Client Experience",
		question:
			"Which return metric MUST be used to evaluate a PMS/AMC portfolio manager's skill independent of the timing and size of client deposits/withdrawals?",
		options: [
			"Money-Weighted Rate of Return (MWRR / XIRR)",
			"Time-Weighted Rate of Return (TWRR)",
			"Simple average of monthly cash balances",
			"Dividend yield only",
		],
		correctIndex: 1,
		explanation:
			"TWRR geometrically links sub-period returns between external cash flows, removing cash-flow timing distortions to measure manager skill.",
	},
	{
		id: "w13-gips-2",
		courseId: "cipm-gips-performance",
		chapter: 1,
		chapterTitle: "TWRR vs MWRR & Dietz",
		topic: "Modified Dietz Formula",
		question:
			"In the Modified Dietz approximation of monthly portfolio return, what weight (w_i) is assigned to a cash inflow occurring exactly halfway (day 15 of 30) through the month?",
		options: ["0.00", "0.25", "0.50", "1.00"],
		correctIndex: 2,
		explanation:
			"Modified Dietz weights each cash flow by (CD − D_i) / CD = (30 − 15) / 30 = 0.50 to reflect time invested during the period.",
	},
	{
		id: "w13-gips-3",
		courseId: "cipm-gips-performance",
		chapter: 2,
		chapterTitle: "Brinson Attribution & Ratios",
		topic: "Brinson Allocation Effect",
		question:
			"In Brinson-Hood-Beebower attribution, if a manager overweights IT (w_p = 20% vs w_b = 15%) and the IT benchmark rises 10% while total benchmark rises 6%, what is the IT Allocation Effect?",
		options: ["+0.20%", "+0.50%", "+1.00%", "−0.20%"],
		correctIndex: 0,
		explanation:
			"Allocation Effect = (w_p − w_b) × (R_b,i − R_B) = (0.20 − 0.15) × (0.10 − 0.06) = 0.05 × 0.04 = +0.20% (Brinson-Fachler formulation).",
	},
	{
		id: "w13-gips-4",
		courseId: "cipm-gips-performance",
		chapter: 2,
		chapterTitle: "Brinson Attribution & Ratios",
		topic: "Information Ratio Definition",
		question:
			"A large-cap active equity fund delivers 2.4% annualized active return above Nifty 50 with a tracking error of 4.0%. What is its Information Ratio (IR)?",
		options: ["0.40", "0.60", "1.67", "6.40"],
		correctIndex: 1,
		explanation:
			"Information Ratio = Active Return ÷ Tracking Error = 2.4% ÷ 4.0% = 0.60 (measures consistency of alpha per unit of active risk).",
	},
	{
		id: "w13-gips-5",
		courseId: "cipm-gips-performance",
		chapter: 3,
		chapterTitle: "GIPS® Composite Compliance",
		topic: "Firm-Wide Composite Rule",
		question:
			"Can an asset management firm claim GIPS® compliance selectively for ONLY its top-performing equity strategy while excluding poor-performing accounts?",
		options: [
			"Yes — selective strategy claims are allowed",
			"No — GIPS® compliance is strictly firm-wide and requires every actual, fee-paying, discretionary portfolio to be included in at least one composite",
			"Only for retail mutual funds",
			"Only if returns exceed 15%",
		],
		correctIndex: 1,
		explanation:
			"GIPS® mandates firm-wide adoption and prohibits cherry-picking or survivorship bias by requiring all actual, fee-paying, discretionary accounts in composites.",
	},
	{
		id: "w13-gips-6",
		courseId: "cipm-gips-performance",
		chapter: 3,
		chapterTitle: "GIPS® Composite Compliance",
		topic: "GIPS® Verification Independence",
		question:
			"If a firm chooses to undergo GIPS® verification, who may perform that verification?",
		options: [
			"The firm's own sales head",
			"An independent third-party verifier",
			"A single retail investor",
			"No verification exists under GIPS®",
		],
		correctIndex: 1,
		explanation:
			"GIPS® verification is voluntary but must be performed by an independent third party on a firm-wide basis to enhance credibility.",
	},

	// 9. Basel III / IV, ICAAP, IRRBB & Bank ALM Risk (basel-icaap-ecl-risk)
	{
		id: "w13-bas-1",
		courseId: "basel-icaap-ecl-risk",
		chapter: 1,
		chapterTitle: "Basel III Capital & Output Floor",
		topic: "RBI Minimum CRAR + CCB",
		question:
			"Under RBI's Basel III capital regulations for Indian scheduled commercial banks, what is the minimum Total Capital Ratio (CRAR) INCLUDING the 2.5% Capital Conservation Buffer (CCB)?",
		options: ["8.0%", "9.0%", "10.5%", "11.5% (9.0% CRAR + 2.5% CCB)"],
		correctIndex: 3,
		explanation:
			"RBI sets a stricter base CRAR of 9.0% (vs BCBS 8.0%) plus the 2.5% CCB, totaling 11.5% minimum capital (CET1 5.5% + 2.5% CCB = 8.0%).",
	},
	{
		id: "w13-bas-2",
		courseId: "basel-icaap-ecl-risk",
		chapter: 1,
		chapterTitle: "Basel III Capital & Output Floor",
		topic: "Basel III Endgame / IV Output Floor",
		question:
			"What final Standardized Output Floor does Basel III Endgame / IV impose on banks using Internal Ratings-Based (IRB) models to calculate risk-weighted assets (RWA)?",
		options: ["25%", "50%", "72.5% of total RWAs calculated under standardized approaches", "100%"],
		correctIndex: 2,
		explanation:
			"Basel IV caps IRB model capital relief via a 72.5% output floor relative to standardized-approach RWAs.",
	},
	{
		id: "w13-bas-3",
		courseId: "basel-icaap-ecl-risk",
		chapter: 2,
		chapterTitle: "Liquidity Metrics (LCR / NSFR)",
		topic: "LCR Formula & 30-Day Stress",
		question:
			"What minimum ratio must banks maintain for the Basel III Liquidity Coverage Ratio (LCR) = Stock of HQLA ÷ Total Net Cash Outflows over a 30-day stress scenario?",
		options: ["50%", "75%", "100%", "150%"],
		correctIndex: 2,
		explanation:
			"Banks must hold High-Quality Liquid Assets (HQLA) sufficient to survive at least 30 days of acute stress (LCR ≥ 100%).",
	},
	{
		id: "w13-bas-4",
		courseId: "basel-icaap-ecl-risk",
		chapter: 2,
		chapterTitle: "Liquidity Metrics (LCR / NSFR)",
		topic: "NSFR Structural Funding",
		question:
			"Which Basel III metric complements LCR by curbing over-reliance on short-term wholesale funding over a 1-year structural horizon?",
		options: ["VaR", "NSFR (Net Stable Funding Ratio = ASF / RSF ≥ 100%)", "P/E Ratio", "Beta"],
		correctIndex: 1,
		explanation:
			"NSFR requires Available Stable Funding (ASF) to match or exceed Required Stable Funding (RSF) over a 1-year horizon (≥100%).",
	},
	{
		id: "w13-bas-5",
		courseId: "basel-icaap-ecl-risk",
		chapter: 3,
		chapterTitle: "Pillar 2 ICAAP & IRRBB",
		topic: "IRRBB ΔEVE vs ΔNII",
		question:
			"When assessing Interest Rate Risk in the Banking Book (IRRBB), how do ΔEVE and ΔNII differ?",
		options: [
			"They are identical",
			"ΔEVE measures long-term Economic Value of Equity impact across all maturities, while ΔNII measures short-term (1–3 yr) Net Interest Income earnings impact",
			"ΔNII measures stock prices only",
			"ΔEVE applies only to credit cards",
		],
		correctIndex: 1,
		explanation:
			"ΔEVE takes a balance-sheet present-value perspective across the full maturity profile, whereas ΔNII tracks near-term earnings sensitivity.",
	},
	{
		id: "w13-bas-6",
		courseId: "basel-icaap-ecl-risk",
		chapter: 3,
		chapterTitle: "Pillar 2 ICAAP & IRRBB",
		topic: "Reverse Stress Testing",
		question:
			"How does 'Reverse Stress Testing' differ from standard scenario stress testing inside a bank's ICAAP?",
		options: [
			"It uses only positive boom scenarios",
			"It starts from a hypothetical failure/solvency-breach outcome and works backward to identify scenarios that could break the bank",
			"It skips concentration risk",
			"It is run by marketing teams",
		],
		correctIndex: 1,
		explanation:
			"Reverse stress tests start from a fatal outcome (e.g., CRAR < regulatory floor) and discover the hidden risk combinations capable of causing it.",
	},

	// 10. UAE Corporate Tax, GCC VAT & ADIT International Tax (uae-corp-tax-adit)
	{
		id: "w13-uae-1",
		courseId: "uae-corp-tax-adit",
		chapter: 1,
		chapterTitle: "UAE Federal Corporate Tax",
		topic: "0% / 9% Tax Slabs",
		question:
			"Under UAE Federal Corporate Tax Law (Decree-Law No. 47 of 2022), what standard statutory rates apply to taxable business profits of mainland companies?",
		options: [
			"Flat 25% from AED 1",
			"0% on taxable income up to AED 375,000 and 9% on taxable income exceeding AED 375,000",
			"0% unconditionally for all companies",
			"15% flat for SMEs",
		],
		correctIndex: 1,
		explanation:
			"UAE Corporate Tax levies 0% on the first AED 375,000 of taxable profit to support SMEs and 9% on profits above AED 375,000.",
	},
	{
		id: "w13-uae-2",
		courseId: "uae-corp-tax-adit",
		chapter: 1,
		chapterTitle: "UAE Federal Corporate Tax",
		topic: "Qualifying Free Zone Person (QFZP)",
		question:
			"For a UAE Free Zone company to claim the 0% Corporate Tax rate as a Qualifying Free Zone Person (QFZP), what core conditions must it satisfy?",
		options: [
			"Zero employees and zero audited financials",
			"Adequate substance in the Free Zone, Qualifying Income, complying with Arm's Length Transfer Pricing, audited financials, and staying within de minimis non-qualifying thresholds",
			"Selling only residential villas in Dubai",
			"Having an Indian PAN card",
		],
		correctIndex: 1,
		explanation:
			"QFZP status requires adequate substance, qualifying income, de minimis cap adherence (5% or AED 5M lower), TP compliance, and audited statements.",
	},
	{
		id: "w13-uae-3",
		courseId: "uae-corp-tax-adit",
		chapter: 1,
		chapterTitle: "UAE Federal Corporate Tax",
		topic: "Small Business Relief (2026)",
		question:
			"Under UAE Small Business Relief (available for tax periods ending on or before December 31, 2026), resident persons may elect zero taxable income if gross revenue does not exceed:",
		options: ["AED 375,000", "AED 1 million", "AED 3 million", "AED 50 million"],
		correctIndex: 2,
		explanation:
			"Small Business Relief allows eligible UAE resident entities with revenue ≤ AED 3 million to elect to be treated as having no taxable income through end-2026.",
	},
	{
		id: "w13-uae-4",
		courseId: "uae-corp-tax-adit",
		chapter: 2,
		chapterTitle: "GCC VAT & Pillar Two GMT",
		topic: "UAE Standard VAT Rate",
		question:
			"What is the standard VAT rate in the UAE (and Bahrain/Oman baseline), and how is an imported cross-border B2B service generally handled?",
		options: [
			"18% VAT; paid by Indian vendor only",
			"5% standard VAT; Reverse Charge Mechanism (RCM) self-accounted by the UAE VAT-registered recipient",
			"0% on all services globally",
			"28% luxury GST",
		],
		correctIndex: 1,
		explanation:
			"UAE levies 5% standard VAT; B2B imported services from abroad fall under the Reverse Charge Mechanism.",
	},
	{
		id: "w13-uae-5",
		courseId: "uae-corp-tax-adit",
		chapter: 2,
		chapterTitle: "GCC VAT & Pillar Two GMT",
		topic: "OECD BEPS Pillar Two (15% GMT)",
		question:
			"To which multinational enterprise (MNE) groups does the OECD Pillar Two 15% Global Minimum Tax (and UAE Domestic Minimum Top-Up Tax — DMTT) apply?",
		options: [
			"All freelancers earning > AED 100,000",
			"MNE groups with consolidated annual global revenues of EUR 750 million or more",
			"Only domestic startups under ₹10 Cr",
			"Individual NRIs holding bank FDs",
		],
		correctIndex: 1,
		explanation:
			"Pillar Two GMT (15% effective tax floor) targets large MNE groups exceeding €750 million consolidated revenue in at least 2 of 4 prior fiscal years.",
	},
	{
		id: "w13-uae-6",
		courseId: "uae-corp-tax-adit",
		chapter: 3,
		chapterTitle: "Transfer Pricing & India-UAE DTAA",
		topic: "Arm's Length & TRC",
		question:
			"To claim India–UAE DTAA benefits on cross-border income, what document issued by the UAE Federal Tax Authority proves tax residency?",
		options: [
			"Driver's license",
			"Tax Residency Certificate (TRC) plus Form 10F (where required under Indian rules)",
			"Hotel booking receipt",
			"Property deed alone",
		],
		correctIndex: 1,
		explanation:
			"A valid Tax Residency Certificate (TRC) paired with e-filed Form 10F substantiates DTAA entitlement under Section 90(4).",
	},

	// 11. CISA®, BFSI IT Audit & RBI FREE-AI Governance (cisa-free-ai-governance)
	{
		id: "w13-ai-1",
		courseId: "cisa-free-ai-governance",
		chapter: 1,
		chapterTitle: "RBI FREE-AI & Responsible AI",
		topic: "7 Sutras of RBI FREE-AI",
		question:
			"Under RBI's FREE-AI (Framework for Responsible and Ethical Enablement of AI) principles for Indian financial institutions, which core principle demands that AI decisions affecting credit/advisory remain explainable and contestable by users?",
		options: ["Secrecy First", "Understandability & Fairness (part of the 7 Sutras including Trust, Accountability & Safety)", "Zero Documentation", "Autonomous Execution"],
		correctIndex: 1,
		explanation:
			"RBI's FREE-AI 7 Sutras anchor responsible BFSI AI around Trust, People First, Innovation over Restraint, Fairness & Equity, Accountability, Understandability by Design, and Safety/Resilience.",
	},
	{
		id: "w13-ai-2",
		courseId: "cisa-free-ai-governance",
		chapter: 1,
		chapterTitle: "RBI FREE-AI & Responsible AI",
		topic: "SR 11-7 Model Risk Management",
		question:
			"Under global banking Model Risk Management (SR 11-7) standards, what three pillars define effective model validation?",
		options: [
			"Marketing, Speed, and Cost Cutting",
			"Conceptual Soundness, Ongoing Monitoring (incl. drift/backtesting), and Outcomes Analysis by an independent team",
			"Developer self-approval alone",
			"Skipping data-lineage checks",
		],
		correctIndex: 1,
		explanation:
			"SR 11-7 requires independent effective challenge evaluating conceptual soundness, ongoing performance monitoring, and outcomes analysis.",
	},
	{
		id: "w13-ai-3",
		courseId: "cisa-free-ai-governance",
		chapter: 2,
		chapterTitle: "SEBI AI Accountability & RAG Safety",
		topic: "SEBI Intermediary AI Liability",
		question:
			"If a SEBI-registered intermediary deploys an AI chatbot or robo-advisory assistant that gives a misleading or unsuitable recommendation, who holds legal responsibility?",
		options: [
			"The open-source LLM vendor exclusively",
			"The SEBI-regulated intermediary remains solely and fully responsible for AI outputs and client data protection",
			"Nobody — AI is exempt",
			"The client's ISP",
		],
		correctIndex: 1,
		explanation:
			"SEBI's AI accountability circular explicitly states regulated entities bear full liability for outputs, suitability, and data privacy of any AI tool they use.",
	},
	{
		id: "w13-ai-4",
		courseId: "cisa-free-ai-governance",
		chapter: 2,
		chapterTitle: "SEBI AI Accountability & RAG Safety",
		topic: "Deterministic Math Offloading",
		question:
			"In a production financial RAG / AI wealth copilot, what is the strongest engineering control against numerical hallucination in tax, XIRR, or bond-duration outputs?",
		options: [
			"Asking the LLM politely to 'double-check your math'",
			"Offloading all financial calculations to deterministic, versioned code engines and grounding text strictly in retrieved primary citations",
			"Increasing temperature to 1.5",
			"Disabling logging",
		],
		correctIndex: 1,
		explanation:
			"Deterministic calculation engines guarantee same-input → same-output integrity with audit trails, eliminating probabilistic LLM arithmetic errors.",
	},
	{
		id: "w13-ai-5",
		courseId: "cisa-free-ai-governance",
		chapter: 3,
		chapterTitle: "CISA ITGC & CSCRF Evidence",
		topic: "Change Management Controls",
		question:
			"Under CISA® IT General Controls (ITGC) for a trading/wealth platform, what prevents unauthorized code from reaching production?",
		options: [
			"Developers committing directly to prod over FTP",
			"Formal Change Management: peer code review, segregated test/prod environments, automated tests, and logged release approvals",
			"Disabling git history",
			"Sharing root SSH keys",
		],
		correctIndex: 1,
		explanation:
			"Strong ITGC change management enforces separation of duties between development, testing, and production deployment with full audit trails.",
	},
	{
		id: "w13-ai-6",
		courseId: "cisa-free-ai-governance",
		chapter: 3,
		chapterTitle: "CISA ITGC & CSCRF Evidence",
		topic: "Prompt-Injection Defense",
		question:
			"When an AI agent reads uploaded client PDFs or external emails, which security threat occurs when malicious instructions hidden inside document text hijack the agent's actions?",
		options: ["ARP Spoofing", "Indirect Prompt Injection", "DNS Amplification", "Disk Fragmentation"],
		correctIndex: 1,
		explanation:
			"Indirect prompt injection embeds hidden commands inside untrusted content; mitigate via strict privilege separation, human-in-the-loop approvals, and zero autonomous execution.",
	},

	// 12. WealthTech Operations, RTA (CAMS/KFintech) & KRA/KYC Back-Office (wealthtech-rta-ops)
	{
		id: "w13-ops-1",
		courseId: "wealthtech-rta-ops",
		chapter: 1,
		chapterTitle: "NAV Cut-Off & Settlement",
		topic: "Uniform 3:00 PM MF NAV Rule",
		question:
			"An investor submits a ₹5 lakh equity mutual fund purchase order at 1:30 PM, but bank NEFT clears into the AMC collection account at 4:15 PM on the same business day. Which NAV is allotted?",
		options: [
			"Same day's NAV because order was placed before 3:00 PM",
			"Next business day's NAV (subject to realization/availability of funds for utilization before the cut-off time)",
			"Average of the week's NAV",
			"Previous day's NAV",
		],
		correctIndex: 1,
		explanation:
			"SEBI's uniform NAV realization rule mandates that purchase NAV depends on funds being available for utilization in the AMC account before cut-off, regardless of ticket size.",
	},
	{
		id: "w13-ops-2",
		courseId: "wealthtech-rta-ops",
		chapter: 1,
		chapterTitle: "NAV Cut-Off & Settlement",
		topic: "MFCentral Consolidated Servicing",
		question:
			"Which joint investor-services platform built by CAMS and KFintech provides unified Consolidated Account Statements (CAS), bank/nominee updates, and non-commercial requests across Indian AMCs?",
		options: ["SWIFT", "MFCentral", "IBAN Hub", "UIDAI Vault"],
		correctIndex: 1,
		explanation:
			"MFCentral is the SEBI-mandated joint hub of CAMS and KFintech covering virtually 100% of Indian mutual fund folios.",
	},
	{
		id: "w13-ops-3",
		courseId: "wealthtech-rta-ops",
		chapter: 2,
		chapterTitle: "KRA KYC Status Tiers",
		topic: "KYC Validated vs Registered",
		question:
			"Under SEBI's revised KRA validation norms, what operational difference exists between 'KYC Validated' and 'KYC Registered' status?",
		options: [
			"No difference exists",
			"'KYC Validated' allows seamless investment across ANY new AMC immediately, whereas 'KYC Registered' triggers fresh KYC verification when transacting with a new AMC",
			"'KYC Registered' is permanently banned from investing",
			"Only NRIs get 'KYC Validated'",
		],
		correctIndex: 1,
		explanation:
			"Investors with 'KYC Validated' (verified via Aadhaar/OVD + email/mobile) enjoy frictionless multi-AMC onboarding, unlike 'KYC Registered' or 'On Hold'.",
	},
	{
		id: "w13-ops-4",
		courseId: "wealthtech-rta-ops",
		chapter: 2,
		chapterTitle: "KRA KYC Status Tiers",
		topic: "EUIN Mandate & Execution-Only",
		question:
			"When a distributor's employee advises a client to purchase a regular mutual fund scheme, what code must accompany the ARN on the application form?",
		options: [
			"PAN of the AMC CEO",
			"Employee Unique Identification Number (EUIN) — or an explicit client execution-only opt-out declaration if zero advice was provided",
			"Client's Aadhaar OTP printed on paper",
			"IFSC code only",
		],
		correctIndex: 1,
		explanation:
			"EUIN tracks individual employee accountability to prevent mis-selling; it can only be left blank when the investor signs an execution-only declaration.",
	},
	{
		id: "w13-ops-5",
		courseId: "wealthtech-rta-ops",
		chapter: 3,
		chapterTitle: "Mandates, StAR MF & Transmission",
		topic: "UPI AutoPay vs NACH Mandates",
		question:
			"What advantage does UPI AutoPay generally provide over legacy paper NACH mandates for retail SIP onboarding?",
		options: [
			"Takes 30 working days to register",
			"Near-instant digital mandate authorization inside UPI apps (with faster first-debit readiness vs. physical bank stamping)",
			"Eliminates KYC entirely",
			"Allows unlimited ₹10 Cr single-tap debits",
		],
		correctIndex: 1,
		explanation:
			"UPI AutoPay enables near-instant mandate approval within seconds, drastically reducing SIP drop-offs compared to physical NACH forms.",
	},
	{
		id: "w13-ops-6",
		courseId: "wealthtech-rta-ops",
		chapter: 3,
		chapterTitle: "Mandates, StAR MF & Transmission",
		topic: "Nominee vs Legal Heir Transmission",
		question:
			"Upon the death of a sole mutual fund unitholder, what legal role does the registered nominee play in Indian law?",
		options: [
			"Always automatically overrides a valid Will as absolute owner",
			"Acts as a trustee/custodian receiving units seamlessly for streamlined transmission, subject to rightful legal heirs' claims under succession law",
			"Units are forfeited to the AMC",
			"Taxed at 40% inheritance tax",
		],
		correctIndex: 1,
		explanation:
			"Nomination enables smooth operational release/transmission of assets without blocking the estate, while beneficial ownership remains governed by Will/succession laws.",
	},
];
