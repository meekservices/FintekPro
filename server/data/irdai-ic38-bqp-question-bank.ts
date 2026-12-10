/**
 * FintekPro Academy — Original IRDAI IC-38 (Life, Health, General) & Broker Qualified Person (BQP) Question Bank
 *
 * 48 original, FintekPro-authored exam-prep MCQs updated for:
 * - IRDAI (Protection of Policyholders' Interests, Operations and Allied Matters of Insurers) Regulations, 2024
 * - IRDAI Master Circular on Health Insurance Business (May 2024) & Life Insurance Products (June 2024)
 * - Motor Vehicles (Amendment) Act, 2019 & Insurance Act, 1938 (§39, §41, §45, §64VB)
 * - IRDAI (Insurance Brokers) Regulations, 2018 (as amended through 2024–2026)
 *
 * Complies with BRAND-POLICY v1.0: 100% original instructional items; zero reproduction of official III exams.
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const IRDAI_IC38_BQP_QUESTION_BANK: NismPracticeQuestion[] = [
	// =========================================================================
	// IC-38 LIFE INSURANCE AGENT (irdai-ic38-life) — 12 Original MCQs
	// =========================================================================
	{
		id: "ic38-life-101",
		courseId: "irdai-ic38-life",
		chapter: 1,
		chapterTitle: "Life Principles & IRDAI 2024 Policyholder Protection",
		topic: "IRDAI 2024 Uniform Free-Look Period",
		question:
			"Under the IRDAI (Protection of Policyholders' Interests) Regulations, 2024, what is the uniform free-look cancellation period for a newly issued life insurance policy (whether received physically or electronically)?",
		options: ["15 days", "30 days from date of receipt of policy document", "45 days", "7 days"],
		correctIndex: 1,
		explanation:
			"IRDAI 2024 harmonized the free-look period to a uniform 30 days across ALL channels (offline, online, and distance mode), replacing the older 15-day physical / 30-day electronic split.",
	},
	{
		id: "ic38-life-102",
		courseId: "irdai-ic38-life",
		chapter: 1,
		chapterTitle: "Life Principles & IRDAI 2024 Policyholder Protection",
		topic: "Section 45 Indisputability Clause",
		question:
			"Under amended Section 45 of the Insurance Act, 1938, after completion of how many years from policy issuance, commencement of risk, revival, or rider addition can a life insurer NOT repudiate a policy on ANY ground (including fraud)?",
		options: ["2 years", "3 years", "5 years", "7 years"],
		correctIndex: 1,
		explanation:
			"Section 45 grants an absolute 3-year indisputability shield for life insurance policies; after 3 years, the insurer cannot call the policy in question on any ground whatsoever.",
	},
	{
		id: "ic38-life-103",
		courseId: "irdai-ic38-life",
		chapter: 1,
		chapterTitle: "Life Principles & IRDAI 2024 Policyholder Protection",
		topic: "Section 39 Beneficial Nominee",
		question:
			"Under Section 39(7) of the Insurance Act, 1938, if a life policyholder nominates their spouse, children, or parents, what legal status do those nominees hold upon the insured's death?",
		options: [
			"Mere collector/custodian who must hand over proceeds to creditors",
			"Beneficial Nominees entitled to the policy proceeds to the exclusion of other legal heirs",
			"Assignees with right to surrender the policy during the insured's lifetime",
			"Trustees under the Indian Trusts Act only",
		],
		correctIndex: 1,
		explanation:
			"Under §39(7) (2015 amendment), parents, spouse, and children nominated in a life policy become 'Beneficial Nominees', receiving full beneficial ownership of death proceeds.",
	},
	{
		id: "ic38-life-104",
		courseId: "irdai-ic38-life",
		chapter: 1,
		chapterTitle: "Life Principles & IRDAI 2024 Policyholder Protection",
		topic: "Section 41 Prohibition of Rebates",
		question:
			"An IC-38 life agent offers to refund 50% of their first-year commission in cash to a client to close a ₹2 lakh annual premium policy. Under Section 41 of the Insurance Act, 1938, this act is:",
		options: [
			"Permitted if disclosed on WhatsApp",
			"Strictly illegal (rebating) — punishable with a fine up to ₹10 lakh and license cancellation",
			"Permitted for policies above ₹1 lakh",
			"Permitted only for term plans",
		],
		correctIndex: 1,
		explanation:
			"Section 41 strictly prohibits offering or accepting any rebate of premium or commission (other than published prospectus discounts), carrying penalties up to ₹10 lakh.",
	},
	{
		id: "ic38-life-105",
		courseId: "irdai-ic38-life",
		chapter: 2,
		chapterTitle: "Life Products: Term, Endowment, ULIPs & Annuities",
		topic: "IRDAI 2024 Year-1 Special Surrender Value (SSV)",
		question:
			"Under the IRDAI Master Circular on Life Insurance Products (June 2024), when does a non-linked endowment/savings life policy become eligible for a Special Surrender Value (SSV)?",
		options: [
			"Only after paying 3 full years of premiums",
			"After completion of the FIRST policy year (provided 1 full year's premium is paid)",
			"Only after 5 full years",
			"Never — surrender value is zero before maturity",
		],
		correctIndex: 1,
		explanation:
			"IRDAI's landmark June 2024 Life Insurance reform mandated payment of Special Surrender Value (SSV) after completion of just 1 policy year (once 1 full year's premium is paid), dramatically improving policyholder fairness.",
	},
	{
		id: "ic38-life-106",
		courseId: "irdai-ic38-life",
		chapter: 2,
		chapterTitle: "Life Products: Term, Endowment, ULIPs & Annuities",
		topic: "ULIP Lock-In & Discontinuance",
		question:
			"What is the statutory lock-in period for Unit Linked Insurance Plans (ULIPs) in India, and where are funds moved if the policyholder stops paying premiums during Year 2?",
		options: [
			"3 years; forfeited to insurer profit",
			"5 years; shifted to the Discontinued Policy (DP) Fund earning a minimum guaranteed interest rate until completion of 5 years",
			"7 years; refunded immediately in cash",
			"1 year; converted to term insurance",
		],
		correctIndex: 1,
		explanation:
			"ULIPs carry a mandatory 5-year lock-in. Discontinued policies move to the Discontinued Policy Fund (min 4% p.a. guaranteed return, max 0.50% fund management charge) and pay out after the 5-year lock-in ends.",
	},
	{
		id: "ic38-life-107",
		courseId: "irdai-ic38-life",
		chapter: 2,
		chapterTitle: "Life Products: Term, Endowment, ULIPs & Annuities",
		topic: "MWP Act Section 6 Endorsement",
		question:
			"When MUST a Married Women's Property (MWP) Act, 1874 Section 6 endorsement be executed to protect a life insurance policy from business creditors?",
		options: [
			"At any time before the maturity date",
			"Strictly at the time of taking/issuing the policy (cannot be added to an existing policy later)",
			"Within 3 years of policy issuance",
			"Only after a claim arises",
		],
		correctIndex: 1,
		explanation:
			"An MWP Act §6 endorsement must be signed along with the initial proposal form at policy inception; once endorsed, it creates an irrevocable trust for wife/children.",
	},
	{
		id: "ic38-life-108",
		courseId: "irdai-ic38-life",
		chapter: 2,
		chapterTitle: "Life Products: Term, Endowment, ULIPs & Annuities",
		topic: "Grace Period & Lapsed Policy",
		question:
			"For a regular life insurance policy with an ANNUAL premium payment mode, what is the standard statutory grace period after the premium due date during which full death cover continues?",
		options: ["7 days", "15 days", "30 days", "60 days"],
		correctIndex: 2,
		explanation:
			"Standard grace period is 30 days for annual, half-yearly, and quarterly modes, and 15 days for monthly premium payment mode.",
	},
	{
		id: "ic38-life-109",
		courseId: "irdai-ic38-life",
		chapter: 3,
		chapterTitle: "Underwriting, Claims & Life Tax Rules",
		topic: "Human Life Value (HLV) Calculation",
		question:
			"An applicant earns ₹15 lakh/year after tax and spends ₹3 lakh/year on personal expenses. If the family needs income replacement at a 6% simple capitalization rate (ignoring inflation), what is their basic HLV?",
		options: ["₹1.50 crore", "₹2.00 crore", "₹2.50 crore", "₹1.20 crore"],
		correctIndex: 1,
		explanation:
			"Annual economic contribution to family = ₹15L − ₹3L = ₹12L. Capitalized at 6%: HLV = ₹12,00,000 / 0.06 = ₹2,00,00,000 (₹2.00 crore).",
	},
	{
		id: "ic38-life-110",
		courseId: "irdai-ic38-life",
		chapter: 3,
		chapterTitle: "Underwriting, Claims & Life Tax Rules",
		topic: "Section 10(10D) Taxability Thresholds",
		question:
			"For traditional (non-ULIP) life insurance policies issued on or after April 1, 2023, maturity proceeds lose Section 10(10D) tax exemption if aggregate annual premiums across such policies exceed:",
		options: ["₹1.50 lakh", "₹2.50 lakh", "₹5.00 lakh", "₹10.00 lakh"],
		correctIndex: 2,
		explanation:
			"Non-ULIP policies issued on/after Apr 1, 2023 with aggregate annual premium >₹5 lakh are taxable on maturity (while ULIPs have a ₹2.5 lakh aggregate annual premium threshold; death benefits remain 100% exempt in all cases).",
	},
	{
		id: "ic38-life-111",
		courseId: "irdai-ic38-life",
		chapter: 3,
		chapterTitle: "Underwriting, Claims & Life Tax Rules",
		topic: "Suicide Clause in Life Policies",
		question:
			"If a life insured dies by suicide within 12 months from the date of commencement of risk under a standard individual non-linked life insurance policy, what is payable to the nominee?",
		options: [
			"Zero — entire premium is forfeited",
			"At least 80% of total premiums paid till death (or surrender value if higher)",
			"100% of full Sum Assured",
			"50% of Sum Assured",
		],
		correctIndex: 1,
		explanation:
			"Under IRDAI regulations, if suicide occurs within 12 months of risk commencement or revival, the insurer refunds at least 80% of total premiums paid (or surrender value/fund value for ULIPs).",
	},
	{
		id: "ic38-life-112",
		courseId: "irdai-ic38-life",
		chapter: 3,
		chapterTitle: "Underwriting, Claims & Life Tax Rules",
		topic: "Assignment vs Nomination",
		question:
			"What happens to an existing Nomination under Section 39 when a life insurance policyholder executes an Absolute Assignment of the policy in favor of a third party (other than assignment to the insurer for a policy loan)?",
		options: [
			"Nomination overrides the Assignment",
			"The existing Nomination is automatically cancelled",
			"Both nominee and assignee split proceeds 50/50",
			"Assignment is invalid without the nominee's signature",
		],
		correctIndex: 1,
		explanation:
			"Absolute assignment transfers complete title/ownership of the policy and automatically cancels any prior nomination (whereas conditional assignment to the insurer for a policy loan keeps nomination intact subject to loan recovery).",
	},

	// =========================================================================
	// IC-38 HEALTH INSURANCE AGENT (irdai-ic38-health) — 12 Original MCQs
	// =========================================================================
	{
		id: "ic38-health-201",
		courseId: "irdai-ic38-health",
		chapter: 1,
		chapterTitle: "IRDAI 2024 Health Master Circular Reforms",
		topic: "Maximum PED Waiting Period (IRDAI 2024)",
		question:
			"Under IRDAI's 2024 Health Insurance Regulations, what is the MAXIMUM waiting period an insurer can impose for Pre-Existing Diseases (PED)?",
		options: ["48 months (4 years)", "36 months (3 years)", "24 months (2 years)", "60 months (5 years)"],
		correctIndex: 1,
		explanation:
			"IRDAI reduced the maximum permissible Pre-Existing Disease (PED) waiting period from 48 months down to 36 months (3 years) effective April 2024.",
	},
	{
		id: "ic38-health-202",
		courseId: "irdai-ic38-health",
		chapter: 1,
		chapterTitle: "IRDAI 2024 Health Master Circular Reforms",
		topic: "Health Moratorium Period (60 Months)",
		question:
			"Under IRDAI's 2024 Health Insurance norms, after how many continuous years of coverage does the Moratorium Period kick in — preventing any claim rejection on grounds of non-disclosure or misrepresentation (except proven fraud)?",
		options: ["3 years (36 months)", "5 years (60 months)", "8 years (96 months)", "10 years (120 months)"],
		correctIndex: 1,
		explanation:
			"IRDAI slashed the health insurance moratorium period from 8 years (96 months) to 5 years (60 continuous months) in 2024, strengthening long-term claim certainty.",
	},
	{
		id: "ic38-health-203",
		courseId: "irdai-ic38-health",
		chapter: 1,
		chapterTitle: "IRDAI 2024 Health Master Circular Reforms",
		topic: "Cashless Claim TAT (1-Hr / 3-Hr Rule)",
		question:
			"Per the IRDAI Master Circular on Health Insurance (May 2024), within what maximum timelines must insurers decide on (a) initial cashless authorization and (b) final discharge authorization?",
		options: [
			"4 hours for pre-auth and 12 hours for discharge",
			"1 hour for cashless authorization request and 3 hours for final discharge authorization",
			"24 hours for both",
			"6 hours for pre-auth and 6 hours for discharge",
		],
		correctIndex: 1,
		explanation:
			"IRDAI mandated 1 hour for initial cashless authorization and 3 hours for final discharge approval; any extra hospital charges caused by insurer delay beyond 3 hours must be borne by the insurer.",
	},
	{
		id: "ic38-health-204",
		courseId: "irdai-ic38-health",
		chapter: 1,
		chapterTitle: "IRDAI 2024 Health Master Circular Reforms",
		topic: "Removal of 65-Year Entry Age Cap",
		question:
			"What landmark eligibility change did IRDAI introduce in April 2024 regarding entry age for purchasing new retail health insurance policies in India?",
		options: [
			"Capped entry age strictly at 60 years",
			"Removed the 65-year maximum entry age cap, allowing individuals of ANY age to buy new health insurance",
			"Allowed senior citizens only into government hospitals",
			"Required mandatory life insurance before health cover",
		],
		correctIndex: 1,
		explanation:
			"IRDAI abolished the 65-year entry age ceiling in 2024, directing insurers to offer health products across all age brackets including senior citizens.",
	},
	{
		id: "ic38-health-205",
		courseId: "irdai-ic38-health",
		chapter: 2,
		chapterTitle: "Health Policy Clauses, Deductibles & Claims Math",
		topic: "Proportionate Room-Rent Deduction Numerical",
		question:
			"A ₹5 lakh health policy has a room-rent cap of ₹5,000/day. The patient chooses a ₹10,000/day suite (2× cap), and the total hospital bill is ₹3,00,000 (excluding ₹20,000 MRP pharmacy). Under proportionate deduction, approximately how much of the ₹2,80,000 associated bill does the insurer pay?",
		options: ["₹2,80,000", "₹1,40,000 (50% proportionate ratio)", "₹2,75,000", "₹0"],
		correctIndex: 1,
		explanation:
			"Eligible room rent / Actual room rent = ₹5,000 / ₹10,000 = 50%. Proportionate deduction scales down all associate medical charges (doctor fees, OT, diagnostics) by 50% → ₹1,40,000 (+ MRP medicines/implants paid at actuals).",
	},
	{
		id: "ic38-health-206",
		courseId: "irdai-ic38-health",
		chapter: 2,
		chapterTitle: "Health Policy Clauses, Deductibles & Claims Math",
		topic: "Co-Payment vs Deductible Numerical",
		question:
			"A Super Top-Up policy has a ₹3 lakh aggregate deductible and 10% co-payment. If an insured incurs an admissible hospital bill of ₹8 lakh in a policy year, what amount does the policyholder pay out of pocket (assuming no base policy)?",
		options: ["₹3,00,000", "₹3,50,000 (₹3L deductible + 10% of remaining ₹5L)", "₹3,80,000", "₹80,000"],
		correctIndex: 1,
		explanation:
			"First the ₹3L deductible is borne by the insured (or base plan). On the remaining ₹5L admissible claim above the deductible, 10% co-pay = ₹50,000 → Total out-of-pocket = ₹3,50,000; insurer pays ₹4,50,000.",
	},
	{
		id: "ic38-health-207",
		courseId: "irdai-ic38-health",
		chapter: 2,
		chapterTitle: "Health Policy Clauses, Deductibles & Claims Math",
		topic: "Top-Up vs Super Top-Up",
		question:
			"A patient holds a ₹10 lakh Super Top-Up with a ₹5 lakh deductible and has TWO hospitalizations in the same policy year: Claim 1 = ₹4 lakh and Claim 2 = ₹4 lakh. How much does the Super Top-Up pay?",
		options: [
			"₹0, because neither single claim crossed ₹5 lakh",
			"₹3 lakh (aggregate claims ₹8 lakh minus ₹5 lakh annual deductible)",
			"₹8 lakh",
			"₹5 lakh",
		],
		correctIndex: 1,
		explanation:
			"A Top-Up applies the deductible per hospitalization (would pay ₹0 here), whereas a Super Top-Up applies the deductible to AGGREGATE admissible claims across the policy year (₹8L − ₹5L = ₹3L).",
	},
	{
		id: "ic38-health-208",
		courseId: "irdai-ic38-health",
		chapter: 2,
		chapterTitle: "Health Policy Clauses, Deductibles & Claims Math",
		topic: "Health Insurance Portability Timeline",
		question:
			"To port an existing retail health policy to a new insurer without losing accumulated PED waiting-period credits, how many days prior to renewal should the policyholder apply?",
		options: [
			"At least 7 days before renewal",
			"At least 30 to 45 days before the policy renewal date",
			"Up to 30 days AFTER expiry",
			"Portability is only allowed after 5 years",
		],
		correctIndex: 1,
		explanation:
			"IRDAI portability rules require initiating a porting request at least 45 days (and not earlier than 60 days) before renewal so the acquiring insurer can complete underwriting via the IIB portal.",
	},
	{
		id: "ic38-health-209",
		courseId: "irdai-ic38-health",
		chapter: 3,
		chapterTitle: "Indemnity vs Benefit Plans, TPAs & Section 80D",
		topic: "Indemnity vs Fixed-Benefit Critical Illness",
		question:
			"Which statement accurately differentiates a Hospitalization Indemnity Policy from a Fixed-Benefit Critical Illness (CI) Policy?",
		options: [
			"Indemnity pays actual admissible bills up to Sum Insured; Critical Illness pays a lump-sum 100% Sum Insured upon diagnosis regardless of actual hospital bills",
			"Both pay only actual hospital bills",
			"Critical Illness is strictly cashless only",
			"Indemnity policies allow claiming the full bill from two insurers simultaneously for profit",
		],
		correctIndex: 0,
		explanation:
			"Hospitalization policies follow the Principle of Indemnity (reimbursing actual expenses), whereas Critical Illness / Hospital Daily Cash plans are fixed-benefit contracts paying a lump sum upon diagnosis/survival period.",
	},
	{
		id: "ic38-health-210",
		courseId: "irdai-ic38-health",
		chapter: 3,
		chapterTitle: "Indemnity vs Benefit Plans, TPAs & Section 80D",
		topic: "Role of Third Party Administrator (TPA)",
		question:
			"Under IRDAI regulations, which action is a Third Party Administrator (TPA) STRICTLY PROHIBITED from doing independently?",
		options: [
			"Issuing health ID cards and coordinating cashless admission",
			"Rejecting/repudiating a health claim without the insurer's explicit authorization, or soliciting/selling insurance policies",
			"Maintaining a hospital provider network",
			"Collecting medical discharge summaries",
		],
		correctIndex: 1,
		explanation:
			"TPAs are licensed health claim facilitators — they CANNOT sell/solicit insurance policies and CANNOT unilaterally repudiate claims (only the insurer has authority to reject claims).",
	},
	{
		id: "ic38-health-211",
		courseId: "irdai-ic38-health",
		chapter: 3,
		chapterTitle: "Indemnity vs Benefit Plans, TPAs & Section 80D",
		topic: "Section 80D Tax Deduction (Old Tax Regime)",
		question:
			"Under the Old Tax Regime (Section 80D), a 40-year-old individual pays ₹24,000 health premium for self/spouse and ₹48,000 for senior-citizen parents (aged 68). What is the total Section 80D deduction available?",
		options: ["₹50,000", "₹72,000 (₹24k within ₹25k self cap + ₹48k within ₹50k senior parents cap)", "₹75,000", "₹25,000"],
		correctIndex: 1,
		explanation:
			"Section 80D allows up to ₹25,000 for self/family (<60 yrs) plus up to ₹50,000 for senior-citizen parents (≥60 yrs) = ₹75,000 max ceiling; actual eligible spend here is ₹24,000 + ₹48,000 = ₹72,000 (note: premiums must be paid non-cash).",
	},
	{
		id: "ic38-health-212",
		courseId: "irdai-ic38-health",
		chapter: 3,
		chapterTitle: "Indemnity vs Benefit Plans, TPAs & Section 80D",
		topic: "Customer Information Sheet (CIS)",
		question:
			"What is the mandatory purpose of the Customer Information Sheet (CIS) introduced by IRDAI in 2024 for every health policy?",
		options: [
			"An internal actuarial mortality table",
			"A simplified plain-language summary disclosing sum insured, waiting periods, sub-limits, exclusions, co-pay, and claim steps — requiring policyholder acknowledgement",
			"An agent commission invoice",
			"A GST tax credit challan",
		],
		correctIndex: 1,
		explanation:
			"The revised 2024 CIS gives policyholders a transparent 1–2 page plain-language snapshot of key coverages, exclusions, waiting periods, and ombudsman contacts to prevent mis-selling.",
	},

	// =========================================================================
	// IC-38 GENERAL INSURANCE AGENT (irdai-ic38-general) — 12 Original MCQs
	// =========================================================================
	{
		id: "ic38-gen-301",
		courseId: "irdai-ic38-general",
		chapter: 1,
		chapterTitle: "General Insurance Core Principles & Section 64VB",
		topic: "Section 64VB — No Premium, No Risk",
		question:
			"Under Section 64VB of the Insurance Act, 1938, when can a general insurer legally assume risk on a motor or fire insurance policy?",
		options: [
			"Immediately upon verbal confirmation over the phone",
			"Only after premium is received in advance (or guaranteed via approved deposit/bank guarantee) prior to commencement of risk",
			"Within 30 days after issuing the policy bond",
			"After the first claim is filed",
		],
		correctIndex: 1,
		explanation:
			"Section 64VB ('No Risk Without Premium') mandates advance payment of premium before risk assumption in general insurance, protecting insurer solvency.",
	},
	{
		id: "ic38-gen-302",
		courseId: "irdai-ic38-general",
		chapter: 1,
		chapterTitle: "General Insurance Core Principles & Section 64VB",
		topic: "Under-Insurance & Average Clause Numerical",
		question:
			"A factory building with an actual reinstatement value of ₹1 crore is insured under a Fire policy for only ₹60 lakh (under-insured). A fire causes verified partial damage of ₹30 lakh. Under the Average Clause, how much will the insurer pay?",
		options: ["₹30 lakh", "₹18 lakh ((₹60L / ₹100L) × ₹30L)", "₹60 lakh", "₹12 lakh"],
		correctIndex: 1,
		explanation:
			"Under the Average Clause: Claim Payable = (Sum Insured / Actual Value) × Actual Loss = (₹60L / ₹100L) × ₹30L = 60% × ₹30L = ₹18 lakh. The insured bears the remaining ₹12L as self-insurer.",
	},
	{
		id: "ic38-gen-303",
		courseId: "irdai-ic38-general",
		chapter: 1,
		chapterTitle: "General Insurance Core Principles & Section 64VB",
		topic: "Principle of Subrogation",
		question:
			"After paying ₹4 lakh to a warehouse owner for fire damage caused by a negligent neighboring contractor, the insurer steps into the insured's legal shoes to sue the contractor for recovery. Which principle is this?",
		options: ["Contribution", "Subrogation", "Causa Proxima", "Utmost Good Faith"],
		correctIndex: 1,
		explanation:
			"Subrogation transfers the insured's legal rights of recovery against a negligent third party to the insurer after claim indemnification, preventing the insured from recovering twice.",
	},
	{
		id: "ic38-gen-304",
		courseId: "irdai-ic38-general",
		chapter: 1,
		chapterTitle: "General Insurance Core Principles & Section 64VB",
		topic: "Principle of Contribution (Dual Policies)",
		question:
			"A godown worth ₹1 crore is insured with Insurer A for ₹60 lakh and Insurer B for ₹40 lakh. A covered fire causes a ₹25 lakh loss. Under the Principle of Contribution, how is the claim split?",
		options: [
			"Both insurers pay ₹25 lakh each (₹50 lakh total)",
			"Insurer A pays ₹15 lakh (60%) and Insurer B pays ₹10 lakh (40%)",
			"Only Insurer A pays ₹25 lakh",
			"Both policies become void",
		],
		correctIndex: 1,
		explanation:
			"Contribution ensures indemnity across multiple policies covering the same risk: Insurer A pays (60/100) × ₹25L = ₹15L and Insurer B pays (40/100) × ₹25L = ₹10L.",
	},
	{
		id: "ic38-gen-305",
		courseId: "irdai-ic38-general",
		chapter: 2,
		chapterTitle: "Motor Insurance (MV Act 2019, IDV & NCB)",
		topic: "Compulsory Third-Party Motor Cover",
		question:
			"Under the Motor Vehicles Act, 1988 (amended 2019), which motor insurance cover is legally mandatory to drive any vehicle on Indian public roads, and what is the liability limit for third-party death/injury?",
		options: [
			"Own Damage only; capped at ₹10 lakh",
			"Third-Party Liability cover; third-party death/bodily injury compensation is UNLIMITED (decided by MACT), while third-party property damage is capped at ₹7.5 lakh",
			"Zero Depreciation cover; capped at ₹5 lakh",
			"Optional for two-wheelers",
		],
		correctIndex: 1,
		explanation:
			"Act-only Third-Party Liability is mandatory by law. MACT compensation for third-party death/bodily injury has NO statutory upper ceiling, while TP property damage is capped at ₹7.5 lakh.",
	},
	{
		id: "ic38-gen-306",
		courseId: "irdai-ic38-general",
		chapter: 2,
		chapterTitle: "Motor Insurance (MV Act 2019, IDV & NCB)",
		topic: "IDV Depreciation Schedule (Age 2–3 Years)",
		question:
			"Under the Indian Motor Tariff depreciation scale for fixing Insured Declared Value (IDV), what standard depreciation percentage applies to a private car aged between 2 and 3 years?",
		options: ["15%", "20%", "30%", "40%"],
		correctIndex: 2,
		explanation:
			"Standard Motor Tariff IDV depreciation slabs: ≤6m = 5%, 6m–1yr = 15%, 1–2yr = 20%, 2–3yr = 30%, 3–4yr = 40%, 4–5yr = 50%.",
	},
	{
		id: "ic38-gen-307",
		courseId: "irdai-ic38-general",
		chapter: 2,
		chapterTitle: "Motor Insurance (MV Act 2019, IDV & NCB)",
		topic: "No Claim Bonus (NCB) Ownership & Cap",
		question:
			"A car owner has accumulated 50% No Claim Bonus (NCB) after 5 claim-free years and sells the car to buy a new SUV. What happens to the 50% NCB?",
		options: [
			"It automatically transfers to the buyer of the old car",
			"NCB belongs to the INSURED (not the vehicle) and can be transferred to the new SUV's Own Damage premium within 3 years via an NCB retention certificate",
			"It resets permanently to 0%",
			"It applies to the Third-Party premium as well",
		],
		correctIndex: 1,
		explanation:
			"NCB progression is 20% → 25% → 35% → 45% → 50% (max), applies strictly to Own Damage (OD) premium, and stays with the vehicle OWNER (not the car).",
	},
	{
		id: "ic38-gen-308",
		courseId: "irdai-ic38-general",
		chapter: 2,
		chapterTitle: "Motor Insurance (MV Act 2019, IDV & NCB)",
		topic: "Motor Add-Ons: Return to Invoice vs Zero-Dep",
		question:
			"In the event of total loss or theft of a 1-year-old car, which motor add-on pays the full original on-road invoice price (including road tax & registration) rather than just the depreciated IDV?",
		options: [
			"Zero Depreciation (Bumper-to-Bumper)",
			"Return to Invoice (RTI) Cover",
			"Consumables Cover",
			"Key Replacement Cover",
		],
		correctIndex: 1,
		explanation:
			"Zero Depreciation waives part depreciation on partial repairs; Return to Invoice (RTI) bridges the gap between IDV and original on-road invoice cost in total loss or theft.",
	},
	{
		id: "ic38-gen-309",
		courseId: "irdai-ic38-general",
		chapter: 3,
		chapterTitle: "Fire, Marine, Liability & Commercial Lines",
		topic: "Bharat Sookshma & Laghu Udyam Suraksha",
		question:
			"IRDAI replaced the old Standard Fire & Special Perils (SFSP) policy for MSMEs with Bharat Sookshma Udyam Suraksha (BSUS) and Bharat Laghu Udyam Suraksha (BLUS). What total value-at-risk threshold defines BSUS?",
		options: [
			"Up to ₹5 crore at one location",
			"Between ₹5 crore and ₹50 crore",
			"Above ₹50 crore",
			"Strictly up to ₹10 lakh",
		],
		correctIndex: 0,
		explanation:
			"Bharat Sookshma Udyam Suraksha covers micro enterprises up to ₹5 crore value at risk per location; Bharat Laghu Udyam Suraksha covers ₹5 crore to ₹50 crore; Bharat Griha Raksha covers homes.",
	},
	{
		id: "ic38-gen-310",
		courseId: "irdai-ic38-general",
		chapter: 3,
		chapterTitle: "Fire, Marine, Liability & Commercial Lines",
		topic: "Marine Cargo — Institute Cargo Clauses (ICC)",
		question:
			"Among the standard international Marine Cargo coverages — ICC (A), ICC (B), and ICC (C) — which provides the WIDEST ('All Risks' subject to standard exclusions) protection?",
		options: ["ICC (C)", "ICC (B)", "ICC (A)", "All three provide identical cover"],
		correctIndex: 2,
		explanation:
			"ICC (A) offers the widest 'All Risks' cover (except standard exclusions like willful misconduct/war/delay), ICC (B) covers named perils + sea water/earthquake, and ICC (C) is the most restricted basic cover.",
	},
	{
		id: "ic38-gen-311",
		courseId: "irdai-ic38-general",
		chapter: 3,
		chapterTitle: "Fire, Marine, Liability & Commercial Lines",
		topic: "Principle of Insurable Interest — Timing",
		question:
			"When must Insurable Interest exist for (a) Fire/Motor Insurance vs (b) Marine Cargo Insurance?",
		options: [
			"At policy inception ONLY for both",
			"Fire/Motor: both at inception AND at time of loss; Marine Cargo: at the time of LOSS (even if not owned at inception)",
			"Only at the time of loss for Fire",
			"Not required for commercial property",
		],
		correctIndex: 1,
		explanation:
			"Classic IC-38 exam trap: Life requires insurable interest at INCEPTION; Fire/Motor require it at BOTH inception and loss; Marine Cargo requires it strictly at the TIME OF LOSS.",
	},
	{
		id: "ic38-gen-312",
		courseId: "irdai-ic38-general",
		chapter: 3,
		chapterTitle: "Fire, Marine, Liability & Commercial Lines",
		topic: "Statutory Surveyor Threshold (Section 64UM)",
		question:
			"Under Section 64UM of the Insurance Act / IRDAI norms, appointing an IRDAI-licensed independent Surveyor & Loss Assessor is mandatory for general insurance claims exceeding:",
		options: ["₹10,000", "₹50,000 for Motor and ₹1,00,000 for non-Motor general claims (as revised)", "₹25 lakh", "₹5,000"],
		correctIndex: 1,
		explanation:
			"IRDAI revised statutory surveyor thresholds to ₹50,000 for Motor claims and ₹1,00,000 for other general insurance claims (below these thresholds insurers may settle via in-house assessment).",
	},

	// =========================================================================
	// INSURANCE BROKER QUALIFIED PERSON — BQP (irdai-bqp) — 12 Original MCQs
	// =========================================================================
	{
		id: "irdai-bqp-401",
		courseId: "irdai-bqp",
		chapter: 1,
		chapterTitle: "IRDAI Insurance Brokers Regulations & Licensing",
		topic: "Fiduciary Duty of an Insurance Broker",
		question:
			"What is the fundamental legal distinction between an Insurance Agent and an IRDAI-licensed Insurance Broker?",
		options: [
			"Both legally represent the insurer",
			"An Insurance Broker legally represents the CLIENT (policyholder) across multiple insurers and owes a fiduciary duty to arrange optimal coverage & claims advocacy",
			"Brokers can only sell policies of 1 life and 1 general insurer",
			"Brokers underwrite risk on their own balance sheet",
		],
		correctIndex: 1,
		explanation:
			"Unlike tied agents or corporate agents who represent insurers, Insurance Brokers are licensed intermediaries representing the CLIENT and can place business across all licensed insurers.",
	},
	{
		id: "irdai-bqp-402",
		courseId: "irdai-bqp",
		chapter: 1,
		chapterTitle: "IRDAI Insurance Brokers Regulations & Licensing",
		topic: "Minimum Paid-Up Capital Slabs (Direct / Reinsurance / Composite)",
		question:
			"Under the IRDAI (Insurance Brokers) Regulations, 2018 (as amended), what are the minimum paid-up equity capital requirements for (1) Direct Broker, (2) Reinsurance Broker, and (3) Composite Broker?",
		options: [
			"₹50 lakh / ₹2 crore / ₹2.5 crore",
			"₹75 lakh / ₹4 crore / ₹5 crore",
			"₹1 crore / ₹5 crore / ₹10 crore",
			"₹25 lakh / ₹1 crore / ₹2 crore",
		],
		correctIndex: 1,
		explanation:
			"Minimum capital requirements: Direct Broker = ₹75 lakh (min net worth ₹50L); Reinsurance Broker = ₹4 crore (min net worth ₹2Cr); Composite Broker = ₹5 crore (min net worth ₹2.5Cr).",
	},
	{
		id: "irdai-bqp-403",
		courseId: "irdai-bqp",
		chapter: 1,
		chapterTitle: "IRDAI Insurance Brokers Regulations & Licensing",
		topic: "BQP Mandatory Training & III Exam Pass Mark",
		question:
			"To qualify as a Broker Qualified Person (BQP) or Principal Officer (PO) under IRDAI Broker Regulations, what training duration and III examination passing mark are required?",
		options: [
			"15 hours training + 35% pass mark",
			"50 hours theoretical/practical training from NIA/III + 60% passing score in the III Broker Examination",
			"100 hours training + 50% pass mark",
			"No exam required for graduates",
		],
		correctIndex: 1,
		explanation:
			"BQP / PO certification requires 50 hours of prescribed training (reduced to 25 hours for specified insurance/actuarial qualifications) and passing the III Broker Exam with at least 60%.",
	},
	{
		id: "irdai-bqp-404",
		courseId: "irdai-bqp",
		chapter: 1,
		chapterTitle: "IRDAI Insurance Brokers Regulations & Licensing",
		topic: "Professional Indemnity (PI) Insurance Mandate",
		question:
			"Every licensed Insurance Broker in India must maintain a continuous Professional Indemnity (PI) policy. What is the minimum PI limit of indemnity for a Direct Broker?",
		options: [
			"₹10 lakh flat",
			"2 times total annual remuneration (subject to a minimum of ₹1 crore and maximum cap of ₹100 crore)",
			"₹25 lakh flat",
			"Optional for brokers with <50 employees",
		],
		correctIndex: 1,
		explanation:
			"Direct Brokers must maintain Professional Indemnity cover of at least 2× total annual remuneration subject to a floor of ₹1 crore (Reinsurance Broker floor ₹4Cr, Composite ₹5Cr), protecting clients against E&O negligence.",
	},
	{
		id: "irdai-bqp-405",
		courseId: "irdai-bqp",
		chapter: 2,
		chapterTitle: "Commercial Risk Placement, Co-Broking & Claims",
		topic: "Mandate / Broker of Record (BOR) Letter",
		question:
			"Before a Direct Broker can approach insurers for commercial quotes or handle renewals on behalf of a corporate client, what written authorization must the broker obtain?",
		options: [
			"Verbal approval from the insurer's branch manager",
			"A signed written Mandate / Letter of Authority (Broker of Record letter) from the client specifying scope & validity",
			"A SEBI RIA agreement",
			"Approval from the Insurance Ombudsman",
		],
		correctIndex: 1,
		explanation:
			"IRDAI Broker Regulations require a formal written client Mandate specifying scope, duration, and authorization before soliciting quotes or servicing policies.",
	},
	{
		id: "irdai-bqp-406",
		courseId: "irdai-bqp",
		chapter: 2,
		chapterTitle: "Commercial Risk Placement, Co-Broking & Claims",
		topic: "Segregated Insurance Bank Account (IBA)",
		question:
			"When a Reinsurance or Composite Broker handles client/reinsurance funds in India, how must those monies be held?",
		options: [
			"Commingled in the broker's operating salary account",
			"Strictly segregated in a dedicated 'Insurance Bank Account' (IBA) with a scheduled bank, never mixed with the broker's own funds",
			"Invested in equity mutual funds for float income",
			"Held in cash at the branch office",
		],
		correctIndex: 1,
		explanation:
			"Strict fiduciary ring-fencing applies: reinsurance/client funds must pass exclusively through an audited, segregated Insurance Bank Account (IBA) and never be commingled with operating cash.",
	},
	{
		id: "irdai-bqp-407",
		courseId: "irdai-bqp",
		chapter: 2,
		chapterTitle: "Commercial Risk Placement, Co-Broking & Claims",
		topic: "Business Concentration Cap (Promoter Group)",
		question:
			"Under IRDAI Insurance Brokers Regulations, what is the maximum percentage of total insurance business a broker is allowed to procure from its own Promoter Group / Associate Companies in a financial year?",
		options: ["10%", "25%", "50%", "No cap exists"],
		correctIndex: 1,
		explanation:
			"To prevent captive/sham broking structures, a broker cannot derive more than 25% of its total insurance business from its promoter/group companies in any financial year.",
	},
	{
		id: "irdai-bqp-408",
		courseId: "irdai-bqp",
		chapter: 2,
		chapterTitle: "Commercial Risk Placement, Co-Broking & Claims",
		topic: "Co-Broking Remuneration Split",
		question:
			"When two licensed brokers jointly service a large corporate risk under a Co-Broking arrangement, how is total brokerage remuneration regulated?",
		options: [
			"Each broker receives the full statutory brokerage separately (2× total)",
			"Total combined brokerage paid across all co-brokers CANNOT exceed the statutory limit permitted for a single broker, and the split must be disclosed to the client in writing",
			"Co-broking is prohibited in India",
			"Only the lead insurer decides the split privately",
		],
		correctIndex: 1,
		explanation:
			"Co-broking cannot inflate total brokerage beyond the single-broker Expenses of Management (EoM) / statutory cap, and client written consent on the co-broking split is mandatory.",
	},
	{
		id: "irdai-bqp-409",
		courseId: "irdai-bqp",
		chapter: 3,
		chapterTitle: "Reinsurance, Liability Lines & Governance",
		topic: "Facultative vs Treaty Reinsurance",
		question:
			"How does Facultative Reinsurance differ from Treaty Reinsurance in commercial risk placement?",
		options: [
			"Facultative covers an entire portfolio automatically; Treaty is negotiated per single building",
			"Facultative is negotiated individually case-by-case for a single large/unusual risk (either side free to accept/decline), whereas Treaty is a pre-agreed obligatory contract covering an entire class of business",
			"Both are only used for retail motor insurance",
			"Treaty reinsurance is prohibited for Indian insurers",
		],
		correctIndex: 1,
		explanation:
			"Facultative = optional, risk-by-risk underwriting for bespoke/large exposures; Treaty = automatic, pre-agreed annual framework covering a defined portfolio class.",
	},
	{
		id: "irdai-bqp-410",
		courseId: "irdai-bqp",
		chapter: 3,
		chapterTitle: "Reinsurance, Liability Lines & Governance",
		topic: "Proportional (Quota Share) vs Non-Proportional (Excess of Loss)",
		question:
			"An insurer purchases a Per-Risk Excess of Loss (XoL) reinsurance treaty structured as '₹40 crore excess of ₹10 crore'. If a covered single factory fire causes a ₹32 crore loss, how much does the reinsurer pay?",
		options: ["₹32 crore", "₹22 crore (loss ₹32Cr minus ₹10Cr retention)", "₹40 crore", "₹10 crore"],
		correctIndex: 1,
		explanation:
			"In Non-Proportional XoL reinsurance, the cedant retains the first ₹10 crore (attachment point) and the reinsurer indemnifies losses above ₹10Cr up to ₹40Cr limit → ₹32Cr − ₹10Cr = ₹22 crore.",
	},
	{
		id: "irdai-bqp-411",
		courseId: "irdai-bqp",
		chapter: 3,
		chapterTitle: "Reinsurance, Liability Lines & Governance",
		topic: "D&O and Cyber Liability Commercial Lines",
		question:
			"In corporate Directors & Officers (D&O) Liability insurance, what does 'Side A' coverage specifically protect?",
		options: [
			"Physical fire damage to the corporate headquarters",
			"Personal assets of individual directors & officers when the company CANNOT or will NOT indemnify them (e.g. insolvency or derivative suits)",
			"Reimbursement to the corporate entity for employee theft",
			"Statutory workers' compensation claims",
		],
		correctIndex: 1,
		explanation:
			"D&O structure: Side A = non-indemnifiable personal protection for directors/officers; Side B = corporate reimbursement when company indemnifies D&Os; Side C = entity securities claims cover.",
	},
	{
		id: "irdai-bqp-412",
		courseId: "irdai-bqp",
		chapter: 3,
		chapterTitle: "Reinsurance, Liability Lines & Governance",
		topic: "IRDAI Bima Trinity (Bima Sugam, Bima Vistaar, Bima Vahak)",
		question:
			"In IRDAI's 'Insurance for All by 2047' vision, what is the core role of Bima Sugam?",
		options: [
			"A compulsory health tax",
			"A unified Digital Public Infrastructure (DPI) e-marketplace & policy repository connecting insurers, intermediaries, and policyholders for end-to-end purchase, servicing, and claims",
			"A rural micro-credit NBFC",
			"A motor traffic challan portal",
		],
		correctIndex: 1,
		explanation:
			"IRDAI's Bima Trinity comprises Bima Sugam (unified DPI marketplace/repository), Bima Vistaar (affordable all-in-one life+health+property+PA composite cover), and Bima Vahak (women-centric rural distribution force).",
	},
];
