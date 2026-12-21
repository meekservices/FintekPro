/**
 * FintekPro Academy — Watermarked 1-Page Formula & 2026 Exam-Trap Cheat Sheet Service
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0) & YT-SOP v2.1.0:
 * - Zero storage / zero GCP egress cost (deterministic on-the-fly HTML + structured JSON)
 * - Dynamic candidate watermark (name + masked email, never exposes raw PAN/Aadhaar)
 * - Strictly aligned to verified 2024–2026 SEBI, NISM, RBI, IRDAI, PFRDA & Budget 2026 rules
 */

import fs from "fs";
import path from "path";
import { getCourseNegativeMarking, getCourseQuestionPool } from "./nism-mock-engine-service";
import { DEFAULT_COURSES } from "./nism-lms-service";

export interface CheatSheetFormula {
	label: string;
	formula: string;
	workedExample: string;
}

export interface NismCheatSheetContent {
	courseId: string;
	seriesCode: string;
	title: string;
	regulatoryEdition: string;
	examPattern: string;
	formulas: CheatSheetFormula[];
	statutoryLimits: Array<{ metric: string; rule2026: string }>;
	examTraps: string[];
	watermarkText: string;
	generatedAt: string;
	engine_version: string;
}

export interface PublicNismCourseLandingData {
	slug: string;
	courseId: string;
	seriesCode: string;
	title: string;
	seoTitle: string;
	seoDescription: string;
	regulatoryEdition: string;
	examPattern: string;
	previewYoutubeVideoId: string | null;
	playlistUrl: string | null;
	totalVideosLive: number;
	totalMcqsAvailable: number;
	proPriceInr: number;
	mrpInr: number;
	validityDays: number;
	feebackEligible: boolean;
	highlights: string[];
	sampleQuestions: Array<{
		id: string;
		question: string;
		options: string[];
		correctIndex: number;
		explanation: string;
		chapterTitle: string;
		topic: string;
	}>;
	cheatSheetPreview: {
		seriesCode: string;
		regulatoryEdition: string;
		formulas: CheatSheetFormula[];
		examTraps: string[];
	};
}

const CHEAT_SHEET_VERSION = "nism-cheatsheet-v1.0.0";

const CHEAT_SHEETS_DB: Record<
	string,
	Omit<NismCheatSheetContent, "courseId" | "watermarkText" | "generatedAt" | "engine_version">
> = {
	"nism-vb": {
		seriesCode: "NISM-SERIES-V-B",
		title: "Mutual Fund Foundation Certification",
		regulatoryEdition: "SEBI MF Master Circular 2025–2026 • 2026 Nomination & Risk-o-Meter Norms",
		examPattern: "50 MCQs • 2 Hours • 50% Pass (25/50) • Zero Negative Marking",
		formulas: [
			{ label: "Net Asset Value (NAV)", formula: "(Market Value of Scheme Assets − Liabilities) ÷ Outstanding Units", workedExample: "(₹120Cr − ₹2Cr) ÷ 4Cr units = ₹29.50 NAV" },
			{ label: "SIP Rupee-Cost Average", formula: "Avg Cost = Total Amount Invested ÷ Total Units Allotted", workedExample: "₹10k @ ₹20 (500u) + ₹10k @ ₹25 (400u) = ₹20k / 900u = ₹22.22" },
			{ label: "Exit Load Redemption", formula: "Redemption Price = NAV × (1 − Exit Load %)", workedExample: "NAV ₹50 with 1% exit load → ₹49.50 per unit" },
		],
		statutoryLimits: [
			{ metric: "SEBI Risk-o-Meter", rule2026: "6 levels (Low to Very High), evaluated & disclosed monthly" },
			{ metric: "Nomination (2026 Circular)", rule2026: "Up to 3 nominees; mandatory nomination or opt-out for single holders" },
			{ metric: "Liquid Fund Cut-Off", rule2026: "1:30 PM IST for purchase (prev-day NAV on realization); 3:00 PM for redemption" },
			{ metric: "ELSS Lock-In", rule2026: "3 years per installment (shortest §80C instrument)" },
		],
		examTraps: [
			"Zero negative marking on Series V-B — attempt ALL 50 questions!",
			"Regular Plans have higher TER and LOWER NAV than Direct Plans of the exact same scheme.",
			"Mutual funds in India are structured as a 3-tier Trust (Sponsor → Trustees → AMC).",
		],
	},
	"nism-viii": {
		seriesCode: "NISM-SERIES-VIII",
		title: "Equity Derivatives Certification Examination",
		regulatoryEdition: "SEBI F&O Circulars 2025–2026 • Union Budget 2026 Derivatives STT (Eff. Apr 1, 2026)",
		examPattern: "100 MCQs • 2 Hours • 60% Pass (60/100) • −0.25 Negative Marking",
		formulas: [
			{ label: "Cost-of-Carry Futures Price", formula: "F = S × e^(r − q)t  (or S × (1 + r×t) − PV(Dividends))", workedExample: "Spot 24,000, r=7%, t=0.25 → F ≈ 24,000 × 1.0175 = 24,420" },
			{ label: "Put-Call Parity (European)", formula: "C + PV(K) = P + S", workedExample: "Call 420 + PV(24000) = Put + Spot 24000" },
			{ label: "Optimal Hedge Ratio (Beta)", formula: "N* = (Portfolio Value × β_portfolio) ÷ (Index Futures Price × Lot Size)", workedExample: "₹1Cr, β=1.2, Contract ₹18L → 6.67 ≈ 7 short lots" },
			{ label: "Option Intrinsic + Time Value", formula: "Call IV = max(0, S − K); Put IV = max(0, K − S); TV = Premium − IV", workedExample: "Spot 24,200, 24,000 Call @ ₹310 → IV ₹200 + TV ₹110" },
		],
		statutoryLimits: [
			{ metric: "Budget 2026 Futures STT (Sell)", rule2026: "0.05% on traded value (raised +150% from 0.02% eff. Apr 1, 2026)" },
			{ metric: "Budget 2026 Options STT (Sell)", rule2026: "0.15% on option premium (raised from 0.10%); 0.15% on exercise (intrinsic)" },
			{ metric: "F&O Settlement Mode", rule2026: "Index F&O: Cash-settled; Single-Stock F&O: Mandatory Physical Delivery" },
			{ metric: "Daily MTM Settlement", rule2026: "T+1 cash mark-to-market on all open Futures contracts" },
		],
		examTraps: [
			"Budget 2026 #1 Trap: Sell-side Futures STT is now 0.05% (NOT 0.02%) and Options Premium STT is 0.15% (NOT 0.10%)!",
			"Option buyer's maximum loss is strictly limited to the premium paid; option seller faces unlimited/large downside and MUST post initial + ELM margin.",
			"Negative marking of −0.25 applies on Series VIII — avoid blind guessing.",
		],
	},
	"nism-iv": {
		seriesCode: "NISM-SERIES-IV",
		title: "Interest Rate Derivatives Certification Examination",
		regulatoryEdition: "RBI (Rupee IRD) Directions 2025 (Eff. Mar 1, 2026) • FBIL SORR-OIS & Bond Forwards",
		examPattern: "100 MCQs • 2 Hours • 60% Pass (60/100) • −0.25 Negative Marking",
		formulas: [
			{ label: "Modified Duration & Price Shock", formula: "D_mod = D_mac ÷ (1 + y/m);  ΔP/P ≈ −D_mod × Δy", workedExample: "D_mac 7.2, YTM 7% (m=2) → D_mod 6.957; +100bps → −6.96%" },
			{ label: "PV01 / DV01 (Basis Point Value)", formula: "PV01 = Modified Duration × Dirty Price × 0.0001", workedExample: "D_mod 7.0, Price ₹100 → ₹0.07 per ₹100 face value per 1 bps" },
			{ label: "IRF Net Basis & CTD", formula: "Net Basis = Cash Dirty Price − (Futures × Conversion Factor) − Carry", workedExample: "Cheapest-to-Deliver (CTD) = Bond with lowest Net Basis / highest Implied Repo Rate" },
			{ label: "FRA Settlement Payoff", formula: "Payoff = Notional × [(R_ref − R_fra) × (d/365)] ÷ [1 + R_ref × (d/365)]", workedExample: "Discounted back from maturity to settlement date using R_ref" },
		],
		statutoryLimits: [
			{ metric: "RBI Rupee IRD Directions 2025", rule2026: "Eff. Mar 1, 2026 — retail vs non-retail user classes & CCIL TR reporting" },
			{ metric: "RBI Bond Forwards (May 2025)", rule2026: "OTC G-Sec Bond Forwards permitted (₹500Cr+ corporate / non-retail users)" },
			{ metric: "FBIL Benchmarks", rule2026: "FBIL SORR (Basket Repo + TREPS) & SORR-OIS alongside MIBOR" },
			{ metric: "G-Sec Day-Count Convention", rule2026: "30/360 for Indian G-Secs; Actual/365 for T-Bills & OIS" },
		],
		examTraps: [
			"Indian G-Secs use 30/360 day-count convention (NOT Actual/Actual), while T-Bills and MIBOR/SORR OIS use Actual/365!",
			"Bond prices move INVERSELY to yields: hedge a long bond portfolio by going SHORT Interest Rate Futures (IRF).",
			"Negative marking of −0.25 applies on Series IV.",
		],
	},
	"nism-xiii": {
		seriesCode: "NISM-SERIES-XIII",
		title: "Common Derivatives Certification (Equity + Currency + IRD)",
		regulatoryEdition: "SEBI F&O 2026 • RBI FEMA ETCD & Rupee IRD 2025–2026 • Budget 2026 STT",
		examPattern: "150 MCQs • 3 Hours • 60% Pass (90/150) • −0.25 Negative Marking",
		formulas: [
			{ label: "Covered Interest Parity (FX)", formula: "F = S × [(1 + r_INR × t) ÷ (1 + r_USD × t)]", workedExample: "USD/INR 84, r_INR 6.5%, r_USD 4.5% → INR trades at forward discount (higher F)" },
			{ label: "Equity Futures Fair Value", formula: "F = S × (1 + r×t) − PV(Dividends)", workedExample: "Spot 24,000, 3m @ 7% → 24,420" },
			{ label: "IRF Hedge Contracts", formula: "N = (PV01_portfolio ÷ PV01_CTD) × Conversion Factor", workedExample: "Matches dollar duration of bond book to CTD G-Sec" },
		],
		statutoryLimits: [
			{ metric: "RBI FEMA ETCD Rule", rule2026: "Contracted/anticipated underlying FX exposure required for ETCD hedges" },
			{ metric: "USD/INR Contract Size", rule2026: "USD 1,000 per lot; tick size ₹0.0025 (₹2.50 per tick)" },
			{ metric: "Budget 2026 Equity F&O STT", rule2026: "Futures 0.05% (sell) • Options Premium 0.15% • Exercise 0.15%" },
			{ metric: "Single Exam Coverage", rule2026: "Replaces separate Series I (Currency) + IV (IRD) + VIII (Equity Derivatives)" },
		],
		examTraps: [
			"Higher-interest currency (INR) ALWAYS trades at a forward discount (higher USD/INR forward rate).",
			"1 tick move (₹0.0025) on 1 lot of USD/INR (USD 1,000) = ₹2.50 profit/loss.",
			"Series XIII covers 150 MCQs in 3 hours with −0.25 negative marking.",
		],
	},
	"nism-vd": {
		seriesCode: "NISM-SERIES-V-D",
		title: "Mutual Fund – Specialized Investment Fund (MF-SIF) Distributors",
		regulatoryEdition: "NISM Sept 2026 Workbook (Eff. Nov 26, 2026) • Budget 2026 STT & Tax",
		examPattern: "150 MCQs • 3 Hours • 60% Pass (90/150) • −0.10 Negative Marking",
		formulas: [
			{ label: "Exact Equity LTCG (§112A)", formula: "Tax = 12.5% × max(0, LTCG − ₹1,25,000)", workedExample: "₹2.25L gain → 12.5% × ₹1L = ₹12,500 (+cess)" },
			{ label: "SIF Unhedged Short Cap", formula: "Unhedged Short ≤ 25% Net Assets; Gross Exposure ≤ 100%", workedExample: "₹100Cr SIF → Max ₹25Cr unhedged short derivatives" },
			{ label: "Bond Price Sensitivity", formula: "ΔP/P ≈ −Modified Duration × Δy", workedExample: "ModDur 6.0, +50 bps yield → −3.00% bond price" },
			{ label: "10-Yr G-Sec IRF Net Basis", formula: "Net Basis = Cash Price − (Futures × Conversion Factor)", workedExample: "Lowest Net Basis / Highest IRR = Cheapest-to-Deliver (CTD)" },
		],
		statutoryLimits: [
			{ metric: "SIF Minimum Ticket", rule2026: "₹10 lakh per investor PAN (exempt for Accredited Investors)" },
			{ metric: "Budget 2026 F&O STT", rule2026: "Futures 0.05% (sell) • Options Premium 0.15% • Exercise 0.15%" },
			{ metric: "Equity STCG (§111A)", rule2026: "20% (≤12 months holding, STT paid)" },
			{ metric: "§50AA Debt Threshold", rule2026: ">65% debt/money-market funds taxed at slab (Gold ETFs >12m = 12.5% LTCG)" },
			{ metric: "RBI IRD / FBIL Benchmark", rule2026: "FBIL SORR (Basket Repo + TREPS) & SORR-OIS alongside MIBOR" },
		],
		examTraps: [
			"Partial SIF redemptions CANNOT breach the ₹10L PAN-level floor (except market-value fall).",
			"Budget 2026 raised sell-side Equity Futures STT from 0.02% → 0.05% (+150%) eff. Apr 1, 2026.",
			"SIF strategies are NOT exempt from mutual fund gross exposure 100% cap.",
			"Always check workbook effective date: Sept 2026 edition governs exams on/after Nov 26, 2026.",
		],
	},
	"nism-va": {
		seriesCode: "NISM-SERIES-V-A",
		title: "Mutual Fund Distributors Certification",
		regulatoryEdition: "SEBI MF Master Circular 2025–2026 • Finance Act 2024–2026",
		examPattern: "100 MCQs • 2 Hours • 50% Pass (50/100) • Zero Negative Marking",
		formulas: [
			{ label: "Net Asset Value (NAV)", formula: "(Market Value of Investments + Receivables − Liabilities) / Units", workedExample: "₹500Cr assets − ₹10Cr liab / 20Cr units = ₹24.50" },
			{ label: "CAGR", formula: "(Ending Value / Beginning Value)^(1/n) − 1", workedExample: "₹1L → ₹1.44L in 2 yrs = (1.44)^0.5 − 1 = 20.0%" },
			{ label: "Sharpe Ratio", formula: "(Rp − Rf) / σp", workedExample: "(14% − 6%) / 10% = 0.80" },
			{ label: "Rule of 72", formula: "Doubling Years ≈ 72 / Annual Return %", workedExample: "At 9% CAGR → 72 / 9 = ~8 years" },
		],
		statutoryLimits: [
			{ metric: "Equity MF Definition", rule2026: "≥65% invested in domestic listed equity shares" },
			{ metric: "LTCG / STCG Equity MF", rule2026: "12.5% LTCG (>₹1.25L, >12m) • 20% STCG (≤12m)" },
			{ metric: "Debt MF (>65% Debt)", rule2026: "Taxed strictly at investor slab rate under §50AA (no indexation)" },
			{ metric: "Stamp Duty on Purchase", rule2026: "0.005% on unit allotment (including SIP & switch-in)" },
			{ metric: "Nomination (2026 Circular)", rule2026: "Up to 3 nominees; mandatory nomination or opt-out for single holders" },
		],
		examTraps: [
			"Zero negative marking on Series V-A — NEVER leave any of the 100 questions unanswered!",
			"ELSS has the shortest Section 80C lock-in (3 years) — each SIP installment locks in separately for 3 years.",
			"Direct Plans have a LOWER TER and HIGHER NAV than Regular Plans (zero distributor trail).",
			"Exit load is credited back to the scheme (never to the AMC or distributor).",
		],
	},
	"nism-xa": {
		seriesCode: "NISM-SERIES-X-A",
		title: "Investment Adviser (Level 1)",
		regulatoryEdition: "SEBI IA (2nd Amendment) Regs Dec 2024 • IRDAI 2024 • NPS 14%",
		examPattern: "100 MCQs • 2 Hours • 60% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Exact Fisher Real Return", formula: "((1 + Nominal) / (1 + Inflation)) − 1", workedExample: "12% return, 6% inflation → 1.12/1.06 − 1 = 5.66% (NOT 6%!)" },
			{ label: "Annuity Due vs Ordinary", formula: "FV(Due) = FV(Ordinary) × (1 + r)", workedExample: "Beginning-of-period SIP compounds 1 extra period" },
			{ label: "Solvency Identity", formula: "Solvency Ratio + Debt-to-Asset Ratio = 100%", workedExample: "Debt/Asset 38% → Solvency Ratio = 62%" },
			{ label: "Effective Annual Rate (EAR)", formula: "(1 + r/m)^m − 1", workedExample: "12% compounded quarterly → (1.03)^4 − 1 = 12.55%" },
		],
		statutoryLimits: [
			{ metric: "IAASB Lien Deposit Slabs", rule2026: "₹1L (≤150) • ₹2L (151–300) • ₹5L (301–1,000) • ₹10L (>1,000 clients)" },
			{ metric: "Fee Cap (Individual/HUF)", rule2026: "₹1,51,000/family/yr Fixed (CII-indexed) OR 2.5% AUA/yr" },
			{ metric: "Part-Time IA / Corporatization", rule2026: "PTIA max 75 clients • Corporatization >300 clients or >₹3Cr fees" },
			{ metric: "IRDAI 2024 Free-Look", rule2026: "Uniform 30 days (physical & electronic) • Sec 45 indisputability = 3 yrs" },
			{ metric: "Employer NPS §80CCD(2)", rule2026: "14% Basic+DA (New Regime §115BAC) • ₹7.5L combined perquisite cap" },
		],
		examTraps: [
			"Never subtract inflation from nominal return — always divide (1+r)/(1+i) − 1 for Exact Fisher (5.66% trap).",
			"Dec 2024 SEBI IA rules ABOLISHED ₹5L/₹50L net worth and replaced it with IAASB lien deposits.",
			"Regulation 22 client-level segregation: same family/PAN CANNOT be given both Advisory and Distribution.",
			"RIAs can NEVER hold client funds or securities; annual compliance audit due within 6 months of FY-end.",
		],
	},
	"nism-xb": {
		seriesCode: "NISM-SERIES-X-B",
		title: "Investment Adviser (Level 2)",
		regulatoryEdition: "Finance Act 2025 & Union Budget 2026 • SEBI 2026 Nomination",
		examPattern: "100 Marks (MCQs + Caselets) • 2 Hours • 60% Pass • Zero Negative Marking",
		formulas: [
			{ label: "CPPI Equity Allocation", formula: "Equity = Multiplier (m) × (Portfolio Value − Floor)", workedExample: "₹100L portfolio, ₹80L floor, m=3 → Equity = ₹60L, Debt = ₹40L" },
			{ label: "CAPM / SML Expected Return", formula: "E(R) = Rf + β × (Rm − Rf)", workedExample: "Rf 6%, Rm 14%, β 1.25 → 6% + 10% = 16%" },
			{ label: "CML vs SML Risk Axis", formula: "CML uses Total Risk (σ); SML uses Systematic Risk (β)", workedExample: "Efficient portfolios lie on CML; ALL assets lie on SML" },
		],
		statutoryLimits: [
			{ metric: "§87A Rebate (§115BAC)", rule2026: "Up to ₹60,000 (₹12L / ₹12.75L salaried) — EXCLUDES special-rate STCG/LTCG!" },
			{ metric: "Budget 2026 SGB Rule", rule2026: "8-yr maturity exemption ONLY for original RBI primary-issue subscribers" },
			{ metric: "Budget 2026 LRS TCS", rule2026: "₹10L/FY threshold: §80E loan 0% • Edu/Med 2% • Tour 2% from ₹1 • Other 20%" },
			{ metric: "Family Trust Tax", rule2026: "Revocable: Settlor (§61) • Specific: Beneficiary (§161) • Discretionary: MMR (§164)" },
			{ metric: "Loss Carry-Forward", rule2026: "8 AYs (STCL vs STCG+LTCG; LTCL vs LTCG ONLY; timely ITR mandatory)" },
		],
		examTraps: [
			"A Nominee is STRICTLY a temporary trustee — never beneficial owner over a valid §63 Will!",
			"§87A rebate NEVER offsets 20% §111A STCG or 12.5% §112A LTCG.",
			"CPPI wins in trending markets (convex); Constant-Mix wins in choppy mean-reverting markets (concave).",
			"§64 clubbing taxes first-generation gift income in transferor's hands, NOT 'income on income'.",
		],
	},
	"nism-xxia": {
		seriesCode: "NISM-SERIES-XXI-A",
		title: "Portfolio Management Services (PMS) Distributors",
		regulatoryEdition: "SEBI (Portfolio Managers) Regs 2026 (eff. Apr 1, 2027) • APMI Circulars",
		examPattern: "100 MCQs • 2 Hours • 60% Pass • −0.10 (10%) Negative Marking",
		formulas: [
			{ label: "SEBI-Mandated TWRR", formula: "TWRR = [(1 + r1) × (1 + r2) × ... × (1 + rn)] − 1", workedExample: "+10% & +20% → 1.10 × 1.20 − 1 = 32.0% (NOT 30%!)" },
			{ label: "High Water Mark (HWM)", formula: "Carry charged ONLY on gain strictly above historical peak", workedExample: "₹100L → ₹120L → ₹90L → ₹115L = ₹0 fee in Year 3!" },
			{ label: "Jensen's Alpha", formula: "α = Rp − [Rf + β(Rm − Rf)]", workedExample: "Actual 18% − Expected 16% = +2.0% alpha" },
			{ label: "IPS Constraints Mnemonic", formula: "LLTTU = Liquidity, Legal, Time Horizon, Tax, Unique", workedExample: "Highest-weightage Unit 9 (15 marks)" },
		],
		statutoryLimits: [
			{ metric: "Minimum Ticket (2026)", rule2026: "₹50L Standard PMS • ₹25L new PRIM (direct MF/ETF/Index only)" },
			{ metric: "PM Net Worth & Exit Load", rule2026: "₹5 Cr continuous Net Worth • Exit load cap: 3% (Y1) / 2% (Y2) / 1% (Y3) / 0%" },
			{ metric: "2026 Derivatives Cap", rule2026: "Up to 1.25× client AUM (expanded 2026 PMS asset classes)" },
			{ metric: "Distributor Commission", rule2026: "100% ban on upfront — trail-only out of client fees • APMI APRN mandatory" },
			{ metric: "Section 48 Tax Killer", rule2026: "PMS Management Fees, Performance Fees, GST & STT are NOT deductible!" },
		],
		examTraps: [
			"Year-3 High Water Mark trap: Recovery from ₹90L to ₹115L still incurs ₹0 carry because prior peak was ₹120L!",
			"PMS Fees & STT are NEVER deductible under Section 48 when computing Capital Gains.",
			"Direct Onboarding (zero commission) is mandatory; cash funding is 100% prohibited.",
			"Associate investment caps (with prior client consent): 30% aggregate / 20% single associate.",
		],
	},
	"nism-xixa": {
		seriesCode: "NISM-SERIES-XIX-A / B / C",
		title: "Alternative Investment Funds (AIF) Mega-Bundle",
		regulatoryEdition: "SEBI AIF 2024–2026 Master Circular (Reg 29B, 20(21), 17A) • Finance Act §2(14)/§115UB",
		examPattern: "100 MCQs • 2 Hours • 60% Pass • −0.25 (25%) Negative Marking",
		formulas: [
			{ label: "DPI / RVPI / TVPI", formula: "DPI = Dist/PIC; RVPI = NAV/PIC; TVPI = DPI + RVPI", workedExample: "PIC ₹100Cr, Dist ₹60Cr, NAV ₹90Cr → DPI 0.60×, RVPI 0.90×, TVPI 1.50×" },
			{ label: "European 4-Tier Waterfall", formula: "1. Return of Capital → 2. Hurdle → 3. GP Catch-Up → 4. 80/20 Carry", workedExample: "Whole-of-Fund protection vs American Deal-by-Deal (needs Clawback)" },
			{ label: "Cat III Leverage Ratio", formula: "Gross Exposure / NAV ≤ 2.0× (200%)", workedExample: "₹220Cr long + ₹160Cr short on ₹200Cr NAV = 1.90× (Compliant)" },
		],
		statutoryLimits: [
			{ metric: "Corpus & Ticket Size", rule2026: "₹20Cr regular / ₹5Cr Angel • ₹1Cr investor / ₹25L employee • Max 1,000 LPs" },
			{ metric: "Sponsor Commitment", rule2026: "Lower of 2.5%/₹5Cr (Cat I/II) vs Lower of 5%/₹10Cr (Cat III)" },
			{ metric: "Concentration & Borrowing", rule2026: "25% single company (Cat I/II) vs 10% (Cat III) • Shortfall borrow: 30d, 4×/yr, 30d cool-off" },
			{ metric: "Reg 29B Dissolution Period", rule2026: "Bans Liquidation Schemes • ≥75% consent + ≥25% bids + max original tenure" },
			{ metric: "Tax (§2(14) / §115UB)", rule2026: "Cat I/II securities = Capital Assets • §115UB pass-through (PGBP taxed at fund MMR) • 10% §194LBB TDS" },
		],
		examTraps: [
			"Sponsor commitment is the LOWER (never higher!) of 2.5%/₹5Cr (Cat I/II) or 5%/₹10Cr (Cat III).",
			"Category I/II shortfall borrowing interest is charged SOLELY to the defaulting LP.",
			"Post-Sept 2025 Angel Funds are exclusively for Accredited Investors (Mar 31, 2027 legacy cutoff).",
			"Under §115UB, Business Losses stay at AIF level; capital losses pass through only if units held ≥12 months.",
		],
	},
	"nism-xv": {
		seriesCode: "NISM-SERIES-XV",
		title: "Research Analyst Certification",
		regulatoryEdition: "SEBI RA (3rd Amendment) Dec 2024 • BSE RAASB • Budget 2026 Buybacks",
		examPattern: "100 MCQs • 2 Hours • 60% Pass • −0.25 (25%) Negative Marking",
		formulas: [
			{ label: "3-Step DuPont ROE", formula: "ROE = Net Margin × Asset Turnover × Equity Multiplier", workedExample: "10% × 1.2 × 1.5 = 18.0% ROE" },
			{ label: "Enterprise Value (EV)", formula: "EV = Market Cap + Total Debt + Pref + Minority − Cash", workedExample: "EV/EBITDA neutralizes debt & depreciation differences" },
			{ label: "FCFF", formula: "EBIT(1 − t) + D&A − CapEx − ΔNWC", workedExample: "Discounted at WACC to value entire firm" },
		],
		statutoryLimits: [
			{ metric: "BSE RAASB Deposits", rule2026: "₹1L (≤150) • ₹2L (151–300) • ₹5L (301–1,000) • ₹10L (>1,000 clients)" },
			{ metric: "Fee Cap & MITC", rule2026: "₹1,51,000/family/yr (max 1-yr advance) • MITC + explicit retail consent" },
			{ metric: "Reg 16 Trading Ban", rule2026: "30 days BEFORE and 5 days AFTER report publication" },
			{ metric: "Reg 19 & Reg 20", rule2026: "AI disclosure (sole human RA liability) • ≥1% ownership conflict • 3-yr daily price chart" },
			{ metric: "Budget 2026 Buybacks", rule2026: "Retail: Capital Gains (12.5% LTCG >12m) • Promoters: 22% corp / 30% non-corp" },
		],
		examTraps: [
			"Reg 16 personal trading blackout is 30d BEFORE / 5d AFTER (do not confuse with 5d/30d!).",
			"T+1 Ex-Date = Record Date; Bonus shares trade on T+2 from Record Date (Sept 2024 circular).",
			"Reg 20 bans uncorroborated WhatsApp/Telegram tips — all projections need documented basis.",
		],
	},
	"nism-i": {
		seriesCode: "NISM-SERIES-I / XIII",
		title: "Currency Derivatives (ETCD) & Common Derivatives",
		regulatoryEdition: "RBI Oct/Dec 2026 & SEBI Nov 2026 ETCD Rules • FBIL Settlement • Sec 43(5) Tax",
		examPattern: "100 MCQs • 2 Hours • 60% Pass • −0.25 (25%) Negative Marking",
		formulas: [
			{ label: "Covered Interest Rate Parity", formula: "F = S × (1 + r_INR × t) / (1 + r_USD × t)", workedExample: "Higher-interest INR trades at forward discount (USD at premium)" },
			{ label: "USDINR Tick P&L", formula: "1,000 USD × ₹0.0025 = ₹2.50 per lot per tick", workedExample: "+₹0.15 move on 10 lots = +₹1,500 MTM credit" },
			{ label: "Cross-Currency Rate", formula: "EUR/INR = EUR/USD × USD/INR", workedExample: "1.10 × 84.00 = ₹92.40" },
		],
		statutoryLimits: [
			{ metric: "NSE/BSE CDS Lot Sizes", rule2026: "USD/EUR/GBP = 1,000 units • JPYINR = 1,00,000 JPY (per 100 JPY)" },
			{ metric: "Expiry & Settlement", rule2026: "T−2 at 12:30 PM • Cash-settled at FBIL Reference Rate • Hours 9 AM–5 PM" },
			{ metric: "RBI FEMA Underlying Rule", rule2026: "Valid FX exposure mandatory • No-doc combined limit slashed from USD 100M → USD 5M (Oct/Nov 2026)" },
			{ metric: "FERR & Rebooking (2026)", rule2026: "20% FERR on current-account FX buys (MSEs exempt Dec 2026) • No rebooking cancelled INR contracts" },
			{ metric: "Client Position Limit", rule2026: "USDINR: Higher of 6% OI or USD 10M • Zero STT on currency derivatives" },
		],
		examTraps: [
			"Zero STT applies to Currency Derivatives (STT is equity-only; CTT is commodity-only).",
			"Exporters (receiving USD) SELL USDINR futures (Short Hedge); Importers BUY (Long Hedge).",
			"Sec 43(5)(d) treats exchange-traded currency derivatives as Non-Speculative Business Income.",
			"Oct/Nov 2026 RBI-SEBI Circular: Unhedged/no-documentary-proof ETCD limit is USD 5M combined across ALL pairs & exchanges (not USD 100M); cancelled INR FX contracts cannot be rebooked.",
		],
	},
	"cfp-india": {
		seriesCode: "CFP® INDIA",
		title: "Certified Financial Planner (India Context) — 4 Specialist Pathways",
		regulatoryEdition: "FPSB India Syllabus • Budget 2026 Tax & IRDAI 2024 Policyholder Regs",
		examPattern: "4 Modular Pathways + Integrated Financial Plan • Zero Negative Marking",
		formulas: [
			{ label: "Exact Fisher Real Return", formula: "r_real = (1 + r_nom) / (1 + i) − 1", workedExample: "13.4% nominal, 5% CPI → 1.134/1.05 − 1 = 8.00%" },
			{ label: "Annuity Due Future Value (SIP)", formula: "FV_due = PMT × [((1+r)^n − 1) / r] × (1+r)", workedExample: "Month-start SIP earns 1 extra compounding period vs month-end" },
			{ label: "CAPM & Jensen's Alpha", formula: "α = Rp − [Rf + β(Rm − Rf)]", workedExample: "15.6% − [7% + 1.2(13.5%−7%)] = +0.80% alpha" },
			{ label: "Human Life Value (HLV)", formula: "HLV = Annual Family Surplus × PVIFA(r_real, n)", workedExample: "₹18L/yr × 17.413 (3% real, 25 yrs) = ₹3.13 Cr cover" },
		],
		statutoryLimits: [
			{ metric: "New Regime §87A Rebate", rule2026: "Zero regular tax up to ₹12L taxable normal income (₹12.75L salaried); special-rate CG excluded" },
			{ metric: "Corporate NPS §80CCD(2)", rule2026: "Up to 14% of Basic + DA deductible under New Tax Regime" },
			{ metric: "Equity LTCG (§112A) / STCG", rule2026: "12.5% LTCG above ₹1.25L (>12m) • 20% STCG (≤12m)" },
			{ metric: "IRDAI 2024 Free-Look / §45", rule2026: "Uniform 30-day free-look • 3-year absolute indisputability shield" },
			{ metric: "Estate & Succession", rule2026: "§63 Will needs 2 witnesses; MWP Act §6 shields term payout from creditors" },
		],
		examTraps: [
			"Always inflate current annual living expenses to retirement age BEFORE discounting the retirement annuity corpus.",
			"Risk Capacity (objective financial floor) ALWAYS overrides aggressive Risk Tolerance in an IPS.",
			"A mutual fund nominee is a temporary custodian — a valid Will or succession law governs ultimate beneficial ownership.",
			"Trademark notice: CFP® is a registered mark of FPSB. FintekPro Academy is an independent study provider.",
		],
	},
	"frm-part1": {
		seriesCode: "FRM® PART 1",
		title: "Financial Risk Manager Part 1 — Books 1 to 4 Quant & Risk Core",
		regulatoryEdition: "GARP FRM® Part 1 LOS Core • Market, Credit & Quant Risk",
		examPattern: "100 MCQs • 4 Hours (240 Min) • Computer-Based Test • Zero Negative Marking",
		formulas: [
			{ label: "Parametric T-Day Normal VaR", formula: "VaR(α, T) = V × (z_α · σ_1d · √T − μ_T)", workedExample: "$10M, σ_1d=1.2%, 99% (z=2.326), 10d → $882,660" },
			{ label: "Normal Expected Shortfall (ES)", formula: "ES(α) = V × [φ(z_α) / (1 − α)] × σ_h", workedExample: "99% ES multiplier = 2.665 vs VaR z = 2.326 (coherent & subadditive)" },
			{ label: "GARCH(1,1) Long-Run Variance", formula: "V_L = ω / (1 − α − β); requires α + β < 1", workedExample: "ω=0.000004, α=0.08, β=0.90 → V_L=0.0002 → σ_L=1.414%" },
			{ label: "Bond Duration + Convexity", formula: "ΔP/P ≈ −ModDur·Δy + 0.5·Convexity·(Δy)²", workedExample: "ModDur 7, Conv 60, +100 bps → −7.0% + 0.3% = −6.70%" },
			{ label: "Min-Variance Hedge & Beta Adj", formula: "h* = ρ(σ_S/σ_F); N* = (β_T − β_P)(V_P/V_F)", workedExample: "ρ=0.80, σ_S=4.5%, σ_F=5.0% → h* = 0.72" },
		],
		statutoryLimits: [
			{ metric: "Normal z-Scores (1-tail)", rule2026: "95% → 1.645 (ES mult 2.063) • 99% → 2.326 (ES mult 2.665)" },
			{ metric: "Expected Credit Loss (EL)", rule2026: "EL = PD × LGD × EAD (where LGD = 1 − Recovery Rate)" },
			{ metric: "Put-Call Parity", rule2026: "c + K·e^(−rT) = p + S_0 (European options, no dividends)" },
			{ metric: "Coherent Risk Axioms", rule2026: "Monotonicity, Subadditivity (VaR fails!), Pos. Homogeneity, Translation Invariance" },
			{ metric: "Three Lines of Defense", rule2026: "1st: Front Office • 2nd: Independent Risk/CRO & Compliance • 3rd: Internal Audit" },
		],
		examTraps: [
			"Zero negative marking on GARP FRM® Part 1 — answer ALL 100 questions (2.4 min/question pace).",
			"Long Gamma (+Γ) on a delta-neutral option book is paired with Negative Theta (−Θ).",
			"Pay-fixed Interest Rate Swap = Long Floating Bond + Short Fixed Bond → GAINS value when swap rates rise.",
			"Trademark notice: GARP® and FRM® are registered trademarks of GARP. FintekPro Academy is independent.",
		],
	},
	"cfa-l1": {
		seriesCode: "CFA® LEVEL 1",
		title: "CFA® Level 1 — 10-Topic Core Formula & Ethics Preview Sheet",
		regulatoryEdition: "CFA® Level 1 Core LOS Preview (Ethics, FSA, Equity, Fixed Income, Quant)",
		examPattern: "180 MCQs (Two 135-Min Sessions) • Computer-Based Test",
		formulas: [
			{ label: "3-Step DuPont ROE", formula: "ROE = Net Margin × Asset Turnover × Financial Leverage", workedExample: "10% × 1.50 × 2.00 = 30.0% ROE" },
			{ label: "Gordon Growth Model (DDM)", formula: "V_0 = D_1 / (r − g), where D_1 = D_0(1 + g)", workedExample: "D_0=$4, g=5%, r=10% → $4.20 / 0.05 = $84.00" },
			{ label: "Effective Annual Rate (EAR)", formula: "EAR = (1 + r_stated / m)^m − 1", workedExample: "8% quarterly → (1.02)^4 − 1 = 8.243%" },
			{ label: "WACC", formula: "WACC = w_e·r_e + w_d·r_d(1 − t)", workedExample: "60%(12%) + 40%(8%)(0.75) = 9.60%" },
		],
		statutoryLimits: [
			{ metric: "Ethics & Standards Weight", rule2026: "15%–20% (highest single topic weight — Mosaic Theory & Firm-Wide GIPS)" },
			{ metric: "IFRS vs US GAAP Inventory", rule2026: "Write-down reversal allowed up to original cost under IFRS; PROHIBITED under US GAAP" },
			{ metric: "Manager Evaluation Return", rule2026: "Use TWRR (eliminates client cash-flow timing distortion), not MWRR/IRR" },
		],
		examTraps: [
			"Always check whether dividend given is D_0 (just paid → multiply by 1+g) or D_1 (next year).",
			"Callable bonds exhibit NEGATIVE convexity when yields fall below the coupon rate.",
			"Trademark notice: CFA® is a registered trademark of CFA Institute. FintekPro Academy is independent.",
		],
	},
	"irdai-posp": {
		seriesCode: "IRDAI POSP (15-HR)",
		title: "Point of Sales Person (POSP) Retail Insurance Licensing — IRDAI 2024 Edition",
		regulatoryEdition: "IRDAI Policyholder Protection Regs 2024 • MV Act 2019 • §41/§45/§64VB",
		examPattern: "15-Hr Mandatory Training + 50 MCQs • 60 Min • 35% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Under-Insurance Average Clause", formula: "Claim = (Sum Insured / Actual Value) × Actual Loss", workedExample: "₹60L SI on ₹1Cr asset, ₹30L fire loss → ₹18L claim" },
			{ label: "Human Life Value (HLV)", formula: "HLV = (Annual Income − Self Expenses) / Capitalization Rate", workedExample: "(₹15L − ₹3L) / 6% = ₹2.00 Crore term cover" },
			{ label: "Motor NCB Progression (OD Only)", formula: "Yr1: 20% → Yr2: 25% → Yr3: 35% → Yr4: 45% → Yr5+: 50%", workedExample: "NCB belongs to the OWNER (not vehicle) & transfers within 3 yrs" },
		],
		statutoryLimits: [
			{ metric: "IRDAI 2024 Free-Look", rule2026: "Uniform 30 days across physical & electronic policies" },
			{ metric: "Health PED / Moratorium", rule2026: "Max 36-month PED waiting period • 60-month (5-yr) moratorium" },
			{ metric: "Cashless Claim TAT", rule2026: "1 hour pre-authorization • 3 hours final discharge approval" },
			{ metric: "Section 41 Rebating", rule2026: "Strictly prohibited — penalty up to ₹10 lakh & license cancellation" },
			{ metric: "Section 45 / §64VB", rule2026: "3-year life indisputability shield • Advance premium required in general insurance" },
		],
		examTraps: [
			"POSPs can ONLY solicit pre-underwritten simple retail policies specified by IRDAI (not complex commercial risks).",
			"IRDAI 2024 unified free-look to 30 days (old 15-day physical rule is obsolete!).",
			"Zero negative marking — answer all 50 questions (only 17/50 = 35% required to pass).",
		],
	},
	"irdai-ic38-life": {
		seriesCode: "IRDAI IC-38 LIFE",
		title: "IC-38 Life Insurance Agent Licensing — 2024–2026 Master Circular Edition",
		regulatoryEdition: "IRDAI Life Products Master Circular June 2024 • §39/§41/§45 • §10(10D)",
		examPattern: "50 MCQs • 60 Minutes • 35% Pass (17/50) • Zero Negative Marking",
		formulas: [
			{ label: "Basic HLV Capitalization", formula: "HLV = Net Annual Family Contribution / Discount Rate", workedExample: "₹12L family surplus / 6% = ₹2.00 Crore Sum Assured" },
			{ label: "Paid-Up Sum Assured", formula: "Paid-Up SA = (Premiums Paid / Total Payable) × Original SA", workedExample: "Paid 4 of 20 yrs on ₹10L SA → ₹2L Paid-Up SA" },
		],
		statutoryLimits: [
			{ metric: "IRDAI 2024 Year-1 SSV", rule2026: "Special Surrender Value mandatory after 1 full policy year paid" },
			{ metric: "ULIP Lock-In & DP Fund", rule2026: "5-year lock-in • Discontinued Policy Fund min 4% p.a., max 0.50% FMC" },
			{ metric: "Section 10(10D) Tax Caps", rule2026: "Non-ULIP >₹5L/yr (post Apr 2023) & ULIP >₹2.5L/yr taxable on maturity; death benefit 100% exempt" },
			{ metric: "MWP Act §6 / §39 Nominee", rule2026: "MWP §6 must be endorsed at inception • Spouse/parents/children are Beneficial Nominees" },
			{ metric: "Grace / Suicide Clause", rule2026: "Grace: 30d (annual/half-yr/qtr), 15d (monthly) • Suicide <12m: min 80% premiums refunded" },
		],
		examTraps: [
			"Absolute Assignment automatically CANCELS any prior nomination (except loan assignment to insurer).",
			"Insurable Interest in Life Insurance is required strictly at INCEPTION (not necessarily at claim time).",
			"After 3 years (§45), NO life policy can be called into question on any ground whatsoever.",
		],
	},
	"irdai-ic38-health": {
		seriesCode: "IRDAI IC-38 HEALTH",
		title: "IC-38 Health Insurance Agent Licensing — IRDAI May 2024 Master Circular",
		regulatoryEdition: "IRDAI Health Master Circular May 2024 • Cashless Everywhere • §80D",
		examPattern: "50 MCQs • 60 Minutes • 35% Pass (17/50) • Zero Negative Marking",
		formulas: [
			{ label: "Proportionate Room Deduction", formula: "Payable Bill = (Eligible Room Cap / Actual Room Rent) × Associated Bill", workedExample: "₹5k cap vs ₹10k room (50%) on ₹2.8L bill → ₹1.4L payable" },
			{ label: "Super Top-Up Payout", formula: "Payout = max(0, Aggregate Annual Admissible Claims − Deductible)", workedExample: "Two ₹4L claims (₹8L total) with ₹5L deductible → ₹3L payout" },
		],
		statutoryLimits: [
			{ metric: "PED Waiting Cap (2024)", rule2026: "Maximum 36 months (reduced from 48 months)" },
			{ metric: "Moratorium Period (2024)", rule2026: "60 continuous months / 5 years (reduced from 8 years)" },
			{ metric: "Cashless TAT Mandate", rule2026: "1 hour initial pre-auth • 3 hours final discharge authorization" },
			{ metric: "Entry Age Cap Abolished", rule2026: "No 65-year upper age ceiling for buying new retail health policies" },
			{ metric: "Portability / §80D", rule2026: "Apply 45 days before renewal • §80D: ₹25k self + ₹50k senior parents (Old Regime)" },
		],
		examTraps: [
			"A TPA CANNOT sell insurance policies and CANNOT unilaterally reject/repudiate a claim.",
			"Top-Up applies deductible PER claim; Super Top-Up applies deductible to AGGREGATE claims in a year.",
			"Critical Illness is a FIXED-BENEFIT lump-sum contract (not an indemnity reimbursement policy).",
		],
	},
	"irdai-ic38-general": {
		seriesCode: "IRDAI IC-38 GENERAL",
		title: "IC-38 General Insurance Agent (Motor, Fire, Marine & MSME Lines)",
		regulatoryEdition: "MV Act 2019 • §64VB / §64UM • Bharat Sookshma/Laghu Udyam Suraksha",
		examPattern: "50 MCQs • 60 Minutes • 35% Pass (17/50) • Zero Negative Marking",
		formulas: [
			{ label: "Average Clause (Under-Insurance)", formula: "Claim = (Sum Insured / Reinstatement Value) × Actual Loss", workedExample: "₹60L SI on ₹1Cr factory, ₹30L fire loss → ₹18L claim" },
			{ label: "Principle of Contribution", formula: "Insurer A Share = (SI_A / Total SI) × Loss", workedExample: "₹60L + ₹40L dual cover on ₹25L loss → ₹15L + ₹10L" },
		],
		statutoryLimits: [
			{ metric: "Section 64VB", rule2026: "No Risk Without Advance Premium (mandatory in General Insurance)" },
			{ metric: "Motor TP Liability", rule2026: "Compulsory by law • Death/injury UNLIMITED (MACT) • TP property ₹7.5L" },
			{ metric: "Motor IDV Depreciation", rule2026: "≤6m: 5% • 6m–1y: 15% • 1–2y: 20% • 2–3y: 30% • 3–4y: 40% • 4–5y: 50%" },
			{ metric: "MSME Fire (BSUS / BLUS)", rule2026: "BSUS: up to ₹5Cr/location • BLUS: ₹5Cr to ₹50Cr • Bharat Griha Raksha (Home)" },
			{ metric: "Surveyor Mandate (§64UM)", rule2026: "Mandatory above ₹50,000 (Motor) and ₹1,00,000 (Non-Motor)" },
		],
		examTraps: [
			"Insurable Interest timing: Fire/Motor = Inception + Loss; Marine Cargo = TIME OF LOSS only.",
			"Marine ICC (A) = Widest 'All Risks'; ICC (C) = Narrowest basic perils.",
			"Zero-Dep covers partial repair depreciation; Return to Invoice (RTI) pays original on-road cost in total loss/theft.",
		],
	},
	"irdai-bqp": {
		seriesCode: "IRDAI BROKER (BQP / PO)",
		title: "Insurance Broker Qualified Person (BQP) & Principal Officer (PO) Suite",
		regulatoryEdition: "IRDAI (Insurance Brokers) Regs 2018 (Amended 2024–26) • Reinsurance & Commercial",
		examPattern: "50-Hr Training + 100 MCQs III Broker Exam • 60% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Excess of Loss (XoL) Reinsurance", formula: "Reinsurer Pays = min(Limit, max(0, Loss − Retention))", workedExample: "₹40Cr xs ₹10Cr treaty on ₹32Cr fire → Reinsurer pays ₹22Cr" },
			{ label: "Professional Indemnity Floor", formula: "PI Limit = max(2 × Annual Remuneration, Statutory Floor)", workedExample: "Direct Broker floor ₹1Cr • Reinsurance ₹4Cr • Composite ₹5Cr" },
		],
		statutoryLimits: [
			{ metric: "Paid-Up Capital / Net Worth", rule2026: "Direct: ₹75L (NW ₹50L) • Reinsurance: ₹4Cr (NW ₹2Cr) • Composite: ₹5Cr (NW ₹2.5Cr)" },
			{ metric: "Promoter Group Cap", rule2026: "Max 25% of total annual insurance business from promoter/associate group" },
			{ metric: "Segregated IBA Account", rule2026: "Client/reinsurance monies strictly ring-fenced in dedicated Insurance Bank Account" },
			{ metric: "Co-Broking Cap", rule2026: "Combined brokerage across co-brokers CANNOT exceed single-broker statutory limit" },
			{ metric: "D&O Liability Sides", rule2026: "Side A: Non-indemnifiable personal D&O • Side B: Corporate reimb. • Side C: Entity securities" },
		],
		examTraps: [
			"A Broker legally represents the CLIENT (fiduciary), whereas an Agent/Corporate Agent represents the INSURER.",
			"Written Client Mandate (Broker of Record) is mandatory BEFORE approaching insurers for quotes.",
			"BQP pass mark is 60% (higher than IC-38/POSP's 35%) after 50 hours of NIA/III training.",
		],
	},
	"nism-xx": {
		seriesCode: "NISM-SERIES-XX",
		title: "Taxation in Securities Markets Certification (Budget 2026)",
		regulatoryEdition: "Income-tax Act 1961 • Finance Act 2024–2026 • SEBI/CBDT Circulars",
		examPattern: "100 MCQs • 2 Hours • 60% Pass • −0.25 Negative Marking",
		formulas: [
			{ label: "Listed Equity LTCG (§112A)", formula: "12.5% × max(0, LTCG − ₹1,25,000) (No Indexation)", workedExample: "₹3.25L gain → 12.5% × ₹2L = ₹25,000 (+cess)" },
			{ label: "Listed Equity STCG (§111A)", formula: "20% flat (≤12 months, STT paid)", workedExample: "₹1L STCG → ₹20,000 base tax" },
			{ label: "§50AA Specified Mutual Fund", formula: ">65% Debt/Money-Market → Always STCG at Slab Rate", workedExample: "Gold ETFs & Overseas Equity FoFs >12m/24m = 12.5% LTCG" },
			{ label: "F&O Income (§43(5)(d))", formula: "Non-Speculative Business Income (8-Yr Loss Carry Forward)", workedExample: "F&O loss offsets business income (except salary)" },
		],
		statutoryLimits: [
			{ metric: "Max Surcharge (§111A/§112A/Div)", rule2026: "Capped at 15% even for ₹5Cr+ income" },
			{ metric: "AIF Cat I & II (§115UB)", rule2026: "Pass-through for capital gains/interest/dividends; business income taxed at fund level" },
			{ metric: "LTCL Set-Off (§70)", rule2026: "LTCL sets off ONLY against LTCG (STCL sets off against both STCG & LTCG)" },
		],
		examTraps: [
			"Intraday equity cash trading is SPECULATIVE business income (4-yr carry forward), whereas exchange F&O is NON-SPECULATIVE (8-yr carry forward).",
			"§112A ₹1.25L exemption is per assessee per financial year, not per transaction.",
		],
	},
	"nism-xi": {
		seriesCode: "NISM-SERIES-XI",
		title: "Equity Sales Certification Examination",
		regulatoryEdition: "SEBI Broking & PFUTP Regs • NSE/BSE T+1 Settlement",
		examPattern: "100 MCQs • 2 Hours • 60% Pass • −0.25 Negative Marking",
		formulas: [
			{ label: "PEG Ratio", formula: "(P/E Ratio) / Expected EPS CAGR (%)", workedExample: "P/E 30 / 25% growth = 1.20" },
			{ label: "Impact Cost (%)", formula: "[(Execution Avg Price − Ideal Mid Price) / Ideal Mid Price] × 100", workedExample: "Lower impact cost = deeper order-book liquidity" },
		],
		statutoryLimits: [
			{ metric: "Equity Cash Settlement", rule2026: "T+1 Rolling Settlement (optional T+0 pilot)" },
			{ metric: "Mandatory Onboarding Docs", rule2026: "Rights & Obligations, Risk Disclosure Document (RDD), Tariff Sheet" },
		],
		examTraps: [
			"Front-running client block orders violates SEBI PFUTP Regulations with severe disgorgement & market ban penalties.",
			"VWAP slices parent orders by intraday volume profile; TWAP slices equally by time.",
		],
	},
	"nism-xiv": {
		seriesCode: "NISM-SERIES-XIV",
		title: "Internal Auditors for Stock Brokers Certification",
		regulatoryEdition: "SEBI Upstreaming, Margin Pledge & PMLA 2002 Circulars",
		examPattern: "100 MCQs • 2 Hours • 60% Pass • −0.25 Negative Marking",
		formulas: [
			{ label: "Audit Frequency", formula: "Half-Yearly (Period ending Sept 30 & March 31)", workedExample: "Mandatory independent CA/CS/CMA audit report to Exchange" },
			{ label: "Inactive Account Settlement", formula: "No trade for 30 continuous calendar days → Return funds within 3 working days", workedExample: "Overrides quarterly running account authorization" },
		],
		statutoryLimits: [
			{ metric: "EOD Upstreaming", rule2026: "All clear client credit balances upstreamed to Clearing Corp daily EOD" },
			{ metric: "FIU-IND STR Filing", rule2026: "Within 7 days of suspicion; strict anti-tipping-off confidentiality" },
		],
		examTraps: [
			"Title transfer of client securities to broker collateral pool is BANNED — only depository Margin Pledge/Re-pledge is legal.",
			"Verifiable pre-trade order placement evidence (call recordings/electronic logs) is mandatory for every trade.",
		],
	},
	"irdai-imf-fse": {
		seriesCode: "IRDAI IMF / FSE",
		title: "Insurance Marketing Firm (IMF) — FSE & ISP Licensing",
		regulatoryEdition: "IRDAI IMF Regulations • Policyholder Protection Regs 2024",
		examPattern: "50 MCQs • 60 Min • 35% Pass • Zero Negative Marking",
		formulas: [
			{ label: "IMF Insurer Tie-Up Cap", formula: "Up to 6 Life + 6 General + 6 Health Insurers", workedExample: "Expanded from earlier 2 per category" },
			{ label: "IMF Minimum Net Worth", formula: "₹5 Lakh (Single Aspirational District) / ₹10 Lakh (All Other Areas)", workedExample: "Maintained continuously during 3-year CoR validity" },
		],
		statutoryLimits: [
			{ metric: "ISP vs FSE", rule2026: "ISPs solicit insurance; FSEs distribute MF/NPS/Banking under respective licenses" },
			{ metric: "Section 41 Anti-Rebating", rule2026: "Rebating commission/premium prohibited — penalty up to ₹10 lakh" },
		],
		examTraps: [
			"IMF Certificate of Registration is valid for 3 years.",
			"2024 IRDAI rules set a uniform 30-day free-look period across electronic & physical policies.",
		],
	},
	"irdai-corporate-agent": {
		seriesCode: "IRDAI CA / SP",
		title: "Corporate Agent & Specified Person (SP) Licensing",
		regulatoryEdition: "IRDAI Corporate Agents Regs • May/June 2024 Master Circulars",
		examPattern: "50 MCQs • 60 Min • 35% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Corporate Agent Tie-Up Cap", formula: "Up to 9 Life + 9 General + 9 Health Insurers", workedExample: "Composite Corporate Agent open-architecture cap" },
			{ label: "Minimum Net Worth", formula: "₹50 Lakh (for exclusive insurance intermediation entities)", workedExample: "Valid for 3-year registration cycle" },
		],
		statutoryLimits: [
			{ metric: "Authorized Solicitors", rule2026: "Only Certified Specified Persons (SPs) & Principal Officer (PO)" },
			{ metric: "Anti-Bundling Rule", rule2026: "Forced tying of insurance with bank loans is strictly prohibited" },
		],
		examTraps: [
			"A Corporate Agent legally represents the INSURERS (up to 9 per line), unlike a Broker who represents the client.",
			"Health Moratorium is 60 months (5 yrs) and PED cap is 36 months under May 2024 IRDAI Master Circular.",
		],
	},
	"caia-l1": {
		seriesCode: "CAIA® LEVEL 1",
		title: "Chartered Alternative Investment Analyst — Level 1",
		regulatoryEdition: "CAIA® Level 1 Curriculum • Real Assets, PE/VC, Hedge Funds & Credit",
		examPattern: "200 MCQs (Two 2-Hr Sessions) • CBT • Zero Negative Marking",
		formulas: [
			{ label: "Direct Cap Real Estate Value", formula: "Property Value = Net Operating Income (NOI) / Cap Rate", workedExample: "₹18 Cr NOI / 7.5% = ₹240 Cr" },
			{ label: "Sortino Ratio", formula: "(R_p − MAR) / Downside Semideviation", workedExample: "Penalizes downside tail risk only, ideal for hedge funds" },
			{ label: "Roll Yield", formula: "Positive in Backwardation (F < S); Negative in Contango (F > S)", workedExample: "High convenience yield drives backwardation" },
			{ label: "CDO Loss Waterfall", formula: "Equity (First-Loss) → Mezzanine → Senior → Super-Senior", workedExample: "Subordination provides credit enhancement to senior tranches" },
		],
		statutoryLimits: [
			{ metric: "European Waterfall", rule2026: "100% LP capital + preferred hurdle across whole fund before GP carry" },
			{ metric: "Appraisal Smoothing Bias", rule2026: "Positive autocorrelation understates volatility & overstates Sharpe ratio" },
		],
		examTraps: [
			"Merger arbitrage (long target, short acquirer) has NEGATIVE skewness — steady small gains, sharp deal-break loss.",
			"Survivorship bias removes defunct hedge funds, artificially inflating historical database averages.",
		],
	},
	"frm-part2": {
		seriesCode: "FRM® PART 2",
		title: "Financial Risk Manager (FRM®) Part 2 — Applied Risk Management",
		regulatoryEdition: "GARP FRM® Part 2 • Basel III, FRTB, CVA, SMA & Liquidity Risk",
		examPattern: "80 MCQs • 4 Hours • CBT • Zero Negative Marking",
		formulas: [
			{ label: "Component VaR", formula: "CVaR_i = w_i × β_i × VaR_p (Σ CVaR_i = Total Portfolio VaR)", workedExample: "Exact additive risk decomposition via Euler's theorem" },
			{ label: "Basel III LCR", formula: "HQLA / Total Net Cash Outflows (30-Day Stress) ≥ 100%", workedExample: "NSFR covers 1-year structural liquidity ≥ 100%" },
			{ label: "Operational Risk SMA", formula: "OpRisk Capital = Business Indicator Component (BIC) × ILM", workedExample: "ILM incorporates 10-year internal operational loss history" },
			{ label: "Merton Equity Call", formula: "Equity = Call(Assets, Strike = Debt Face Value)", workedExample: "Debt = Risk-Free Bond − Put(Assets, Debt)" },
		],
		statutoryLimits: [
			{ metric: "Basel VaR Backtest (250d, 99%)", rule2026: "Green: 0–4 • Yellow: 5–9 • Red: 10+ exceptions" },
			{ metric: "FRTB Market Risk Metric", rule2026: "97.5% Expected Shortfall with 10/20/40/60/120-day liquidity horizons" },
		],
		examTraps: [
			"Wrong-Way Risk occurs when exposure INCREASES simultaneously with counterparty default probability.",
			"NSFR is 1-year structural stability; LCR is 30-day acute stress survival.",
		],
	},
	"iibf-jaiib": {
		seriesCode: "IIBF JAIIB",
		title: "Junior Associate of the Indian Institute of Bankers (4 Papers)",
		regulatoryEdition: "IIBF Revised Syllabus (IE&IFS, PPB, AFM, RBWM) • RBI 2026 Circulars",
		examPattern: "4 Papers × 100 MCQs • 2 Hours Each • 50% Pass • Zero Negative Marking",
		formulas: [
			{ label: "FOIR (Retail Credit)", formula: "(Existing Monthly EMIs + Proposed EMI) / Net Monthly Income", workedExample: "₹1.2L income, 50% cap, ₹15k EMI → ₹45k max new EMI" },
			{ label: "DSCR", formula: "(PAT + Depreciation + Term Interest) / (Term Interest + Principal)", workedExample: "Typical bank floor ≥ 1.25x–1.50x" },
			{ label: "Discount Bond Yield", formula: "Price < Par ⇒ YTM > Current Yield > Coupon Rate", workedExample: "10% bond at ₹940 has YTM > 10.64% > 10%" },
		],
		statutoryLimits: [
			{ metric: "PSL Target (Domestic Banks)", rule2026: "40% of ANBC/CEOBE (RRBs & SFBs: 75%)" },
			{ metric: "DICGC Deposit Insurance", rule2026: "₹5 lakh per depositor per bank (principal + interest combined)" },
			{ metric: "NI Act §138 Notice", rule2026: "30 days from dishonor memo; 15 days for drawer payment" },
		],
		examTraps: [
			"Deposit account: Bank = Debtor, Customer = Creditor. Safe Deposit Locker: Bank = Lessor, Customer = Lessee.",
			"CRR earns ZERO interest with RBI; SLR earns coupon/yield on approved G-Secs.",
		],
	},
	"iibf-caiib": {
		seriesCode: "IIBF CAIIB",
		title: "Certified Associate of the Indian Institute of Bankers (ABM, BFM, ABFM, BRBL)",
		regulatoryEdition: "IIBF CAIIB 2026 • RBI Basel III, IRAC, SARFAESI & ALM",
		examPattern: "4 Compulsory + 1 Elective × 100 MCQs • 50% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Standard Error (ABM)", formula: "SE = s / √n", workedExample: "s = ₹10L, n = 100 → SE = ₹1L" },
			{ label: "Combined Leverage (DCL)", formula: "DCL = DOL × DFL = %ΔEPS / %ΔSales", workedExample: "DOL 2.5 × DFL 1.6 = 4.0x sensitivity" },
			{ label: "ALM Duration Gap", formula: "DGAP = D_A − (L/A) × D_L; ΔMVE ≈ −DGAP × A × Δy/(1+y)", workedExample: "Positive DGAP loses MVE when interest rates rise" },
		],
		statutoryLimits: [
			{ metric: "RBI Basel III CRAR + CCB", rule2026: "9.0% CRAR + 2.5% CCB = 11.5% (CET1 + CCB = 8.0%)" },
			{ metric: "Doubtful Asset Provision (Secured)", rule2026: "D1: 25% • D2: 40% • D3: 100% (Unsecured = 100%)" },
			{ metric: "SARFAESI §13(2) & DRT", rule2026: "60-day demand notice • DRT pecuniary limit ₹20 lakh" },
		],
		examTraps: [
			"RBI's minimum CRAR is 9% (higher than Basel's 8%), so total with 2.5% CCB is 11.5% (not 10.5%).",
			"For Forex cross-rate selling (Ask), multiply USD/INR Ask × Foreign/USD Ask.",
		],
	},
	"iibf-ccp": {
		seriesCode: "IIBF CCP",
		title: "Certified Credit Professional (Working Capital, CMA & Stressed Assets)",
		regulatoryEdition: "IIBF CCP • RBI Prudential Framework, Tandon/Nayak & UCP 600",
		examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Nayak Turnover Method", formula: "Working Capital = 25% Turnover (20% Bank + 5% Borrower NWC)", workedExample: "₹4 Cr turnover → ₹80L bank finance, ₹20L NWC" },
			{ label: "Tandon Method II (MPBF)", formula: "MPBF = (CA − OCL) − 0.25 × CA (Min Current Ratio 1.33)", workedExample: "CA ₹200Cr, OCL ₹40Cr → MPBF = ₹110Cr" },
			{ label: "Drawing Power (DP)", formula: "Paid Stock × (1 − Stock Margin) + Eligible Debtors × (1 − Debtor Margin)", workedExample: "Capped at Sanctioned Cash Credit Limit" },
		],
		statutoryLimits: [
			{ metric: "RBI SMA Buckets", rule2026: "SMA-0: 1–30d • SMA-1: 31–60d • SMA-2: 61–90d • NPA: >90d" },
			{ metric: "UCP 600 Principle", rule2026: "Banks deal strictly in DOCUMENTS, never underlying goods" },
		],
		examTraps: [
			"Hypothecation leaves possession with the borrower; Pledge transfers possession to the lender.",
			"Unpaid stock (creditors for goods) must be deducted before computing Drawing Power.",
		],
	},
	"iibf-ctp": {
		seriesCode: "IIBF CTP",
		title: "Certified Treasury Professional (Money Market, G-Sec, Forex & OIS)",
		regulatoryEdition: "IIBF CTP • RBI 2024 Investment Portfolio Master Direction & LAF",
		examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Negative Marking",
		formulas: [
			{ label: "T-Bill Annualized Yield", formula: "[(100 − P) / P] × (365 / Days) × 100", workedExample: "91d T-Bill at ₹98.35 → 6.73% p.a." },
			{ label: "PV01 / DV01", formula: "Portfolio Value × Modified Duration × 0.0001", workedExample: "₹100Cr × 6.8 × 0.0001 = ₹6,80,000 per bp" },
			{ label: "Covered Interest Parity", formula: "F / S = (1 + r_INR) / (1 + r_USD)", workedExample: "Higher INR rate → USD trades at forward premium" },
		],
		statutoryLimits: [
			{ metric: "RBI LAF Corridor", rule2026: "SDF (Repo − 25 bps) Floor • MSF (Repo + 25 bps) Ceiling" },
			{ metric: "RBI 2024 AFS Valuation", rule2026: "Symmetric MTM gains & losses routed to AFS Reserve (Equity)" },
		],
		examTraps: [
			"Expecting rate cuts? RECEIVE fixed / PAY floating on MIBOR/SORR OIS.",
			"SDF requires zero collateral from RBI, unlike Reverse Repo.",
		],
	},
	"iibf-dra": {
		seriesCode: "IIBF DRA",
		title: "Debt Recovery Agent (DRA) & BC/BF Certification",
		regulatoryEdition: "IIBF DRA • RBI Fair Practices & Outsourcing Master Circular",
		examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Permitted Contact Window", formula: "8:00 AM to 7:00 PM ONLY (Strict RBI Cap)", workedExample: "Calls outside this window violate RBI Fair Practices Code" },
			{ label: "Mandatory Training", formula: "100 Hours (10+2 Non-Graduates) • 50 Hours (Graduates)", workedExample: "Completed at IIBF-accredited institute prior to exam" },
		],
		statutoryLimits: [
			{ metric: "Lok Adalat Limit", rule2026: "Up to ₹20 lakh (DRT handles ₹20 lakh and above)" },
			{ metric: "Privacy Mandate", rule2026: "Zero contacting neighbors, friends, or employers to shame borrower" },
		],
		examTraps: [
			"DRAs must ALWAYS carry Bank Authorization Letter, Agency ID card, and issue official numbered receipts.",
			"Forcible roadside vehicle seizure without prior notice and signed panchnama violates RBI norms.",
		],
	},
	"ibbi-rv-sfa": {
		seriesCode: "IBBI RV (SFA)",
		title: "IBBI Registered Valuer — Securities or Financial Assets",
		regulatoryEdition: "Companies Act §247 • IBBI Valuation Rules 2017 • IVS • IBC CIRP Reg 35",
		examPattern: "100 Marks • 2 Hours • 60% Pass • −0.25 Negative Marking",
		formulas: [
			{ label: "Hamada Unlevered Beta", formula: "β_U = β_L / [1 + (1 − T)(D/E)]", workedExample: "β_L 1.30, D/E 0.5, T 25% → β_U = 0.9455" },
			{ label: "DLOC from Control Premium", formula: "DLOC = 1 − [1 / (1 + Control Premium)]", workedExample: "25% control premium → 20.0% DLOC" },
			{ label: "Gordon Growth TV", formula: "TV_n = FCFF_n × (1 + g) / (WACC − g)", workedExample: "FCFF discounted at WACC; FCFE discounted at Ke" },
		],
		statutoryLimits: [
			{ metric: "§247 Appointment", rule2026: "Audit Committee (or Board of Directors in its absence)" },
			{ metric: "IBC CIRP 3rd Valuer Rule", rule2026: "Final value = average of the TWO CLOSEST estimates (Reg 35)" },
		],
		examTraps: [
			"Never discount FCFF at Cost of Equity (Ke) — FCFF belongs to all capital providers and MUST use WACC.",
			"Relief-from-Royalty is the primary Income Approach method for valuing trademarks/brands.",
		],
	},
	"ibbi-lie": {
		seriesCode: "IBBI LIE",
		title: "IBBI Limited Insolvency Examination (IBC 2016)",
		regulatoryEdition: "Insolvency & Bankruptcy Code 2016 • CIRP, Liquidation & PPIRP Regs",
		examPattern: "100 Marks • 2 Hours • 60% Pass • −0.25 Negative Marking",
		formulas: [
			{ label: "CIRP Statutory Timelines", formula: "180 Days + 90d Ext (270d) • Mandatory Outer Cap 330 Days (§12)", workedExample: "PPIRP for MSMEs: 120 days (default ≥ ₹10L)" },
			{ label: "CoC Voting Thresholds", formula: "Routine: 51% • Plan/RP Change (§30/§28): 66% • Withdrawal (§12A): 90%", workedExample: "Computed strictly by financial creditor voting share" },
		],
		statutoryLimits: [
			{ metric: "§4 Default Threshold", rule2026: "₹1 Crore for CIRP (₹10 Lakh for MSME PPIRP)" },
			{ metric: "§43/§45 Look-Back", rule2026: "2 Years (Related Party) • 1 Year (Unrelated Party)" },
			{ metric: "§61 NCLAT Appeal", rule2026: "30 days + max 15 days condonation (SC under §62: 45 + 15d)" },
		],
		examTraps: [
			"Under §53 Liquidation Waterfall, 24-month workmen's dues and secured creditors relinquishing security rank PARI PASSU.",
			"PPIRP is Debtor-in-Possession with Creditor-in-Control, unlike standard CIRP (Creditor-in-Possession).",
		],
	},
	"pfrda-pop-sp": {
		seriesCode: "PFRDA PoP-SP",
		title: "PFRDA / NPS Point of Presence & Retirement Distribution",
		regulatoryEdition: "PFRDA NPS Regulations • Budget 2024–2026 §80CCD(2) & NPS Vatsalya",
		examPattern: "50 MCQs • 60 Min • 50% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Employer NPS Deduction (§80CCD(2))", formula: "14% of Basic + DA (New Regime) • 10% (Old Regime, Private)", workedExample: "Available over & above standard deduction in New Regime" },
			{ label: "Age-60 Normal Exit", formula: "60% Tax-Free Lump Sum / SLW (§10(12A)) + ≥40% Annuity", workedExample: "100% lump sum permitted if total corpus ≤ ₹5 lakh" },
		],
		statutoryLimits: [
			{ metric: "Active Choice Equity Cap", rule2026: "Max 75% in Asset Class E up to age 50 (Max 5% in Class A)" },
			{ metric: "Tier-I Partial Withdrawal", rule2026: "After 3 yrs • Max 25% of OWN contributions • Max 3 times" },
		],
		examTraps: [
			"CRA (Protean/KFintech/CAMS) issues PRANs and maintains unit records; PFMs manage the funds.",
			"NPS Vatsalya for minors seamlessly transitions into a regular NPS Tier-I account at age 18.",
		],
	},
	"cfa-l2": {
		seriesCode: "CFA® LEVEL 2",
		title: "CFA® Level 2 — Asset Valuation & Item-Set Vignettes",
		regulatoryEdition: "CFA® Level 2 LOS • Residual Income, OAS, FRAs & Active Risk",
		examPattern: "88 Vignette MCQs (Two 132-Min Sessions) • CBT • Zero Negative Marking",
		formulas: [
			{ label: "Residual Income Valuation", formula: "V_0 = B_0 + Σ [RI_t / (1 + Ke)^t]; RI_t = (ROE − Ke) × B_{t-1}", workedExample: "B0 ₹200, ROE 16%, Ke 11%, 0% g → ₹290.91" },
			{ label: "Fundamental Law of Active Mgmt", formula: "E(R_A) = TC × IC × √BR × σ_A", workedExample: "Broadening independent bets (BR) scales Information Ratio" },
			{ label: "FRA Settlement Payoff", formula: "Notional × (MRR − Fixed) × (d/360) / [1 + MRR × (d/360)]", workedExample: "Always discount FRA payoff back to start of loan period" },
		],
		statutoryLimits: [
			{ metric: "Current Rate Method", rule2026: "Local functional currency → Translation gains/losses in OCI (CTA)" },
			{ metric: "Callable Bond & Volatility", rule2026: "Higher vol → Call value rises → Callable bond price falls; Z-spread > OAS" },
		],
		examTraps: [
			"Unit roots (random walks) require first-differencing before OLS to avoid spurious regressions.",
			"Temporal Method routes remeasurement gains/losses through Net Income, NOT OCI.",
		],
	},
	"cfa-l3": {
		seriesCode: "CFA® LEVEL 3",
		title: "CFA® Level 3 — Portfolio Management & Private Wealth",
		regulatoryEdition: "CFA® Level 3 Pathways • LDI, Brinson Attribution, Execution & GIPS®",
		examPattern: "Item Sets + Constructed Response (Essays) • Two 132-Min Sessions",
		formulas: [
			{ label: "Brinson-Fachler Allocation", formula: "A_i = (w_p,i − w_b,i) × (R_b,i − R_b)", workedExample: "Overweighting an underperforming sector yields negative allocation" },
			{ label: "Min-Variance FX Hedge", formula: "h* = 1 + ρ(R_asset, R_FX) × (σ_asset / σ_FX)", workedExample: "Negative correlation (natural hedge) implies h* < 100%" },
		],
		statutoryLimits: [
			{ metric: "Single-Liability Immunization", rule2026: "PV(A) ≥ PV(L), MacDur(A) = Horizon, MINIMIZE Convexity" },
			{ metric: "GIPS® Composite Rule", rule2026: "Include ALL actual, fee-paying, discretionary portfolios" },
		],
		examTraps: [
			"Single-liability immunization MINIMIZES convexity (unlike multiple-liability cash-flow matching which exceeds liability convexity).",
			"Perold Implementation Shortfall explicitly captures Opportunity Cost on unfilled shares.",
		],
	},
	"cfa-esg": {
		seriesCode: "CFA® ESG",
		title: "CFA® Certificate in ESG Investing & Indian SEBI BRSR Core",
		regulatoryEdition: "CFA® ESG Curriculum • GHG Protocol, ISSB S1/S2 & SEBI BRSR Core",
		examPattern: "100 MCQs • 140 Min • CBT • Zero Negative Marking",
		formulas: [
			{ label: "GHG Protocol Scopes", formula: "Scope 1 (Direct) • Scope 2 (Purchased Power) • Scope 3 (Value Chain)", workedExample: "Factory electricity consumption = Scope 2" },
			{ label: "Double Materiality", formula: "Financial Materiality (Outside-In) + Impact Materiality (Inside-Out)", workedExample: "Core pillar of CSRD & comprehensive ESG analysis" },
		],
		statutoryLimits: [
			{ metric: "SEBI BRSR Core", rule2026: "9 standardized ESG KPIs with mandatory reasonable assurance for top listed firms" },
			{ metric: "Green Bond vs SLB", rule2026: "Green Bond = ring-fenced projects; SLB = general purpose + SPT coupon step-up" },
		],
		examTraps: [
			"Best-in-Class screening retains all sectors (including energy) by picking top ESG performers within each peer group.",
			"Dual-class superior voting shares raise minority governance risk unless paired with sunset clauses.",
		],
	},
	"cwm-india": {
		seriesCode: "CWM® INDIA",
		title: "Chartered Wealth Manager (CWM®) — Indian Private Wealth",
		regulatoryEdition: "AAFM India CWM® • Family Office, PMS/AIF, LRS/FEMA & Trusts",
		examPattern: "Level 1 & Level 2 Modular Exams • Zero Negative Marking",
		formulas: [
			{ label: "PMS High-Water Mark", formula: "Performance Fee only on NAV > Prior Peak HWM", workedExample: "₹100L → ₹120L → ₹105L → ₹118L = Zero fee in Yr 3" },
			{ label: "REIT/InvIT Payout", formula: "Minimum 90% of Net Distributable Cash Flows (NDCF)", workedExample: "Distributed at least semi-annually under SEBI Regs" },
		],
		statutoryLimits: [
			{ metric: "RBI LRS Cap", rule2026: "USD 2,50,000 per resident individual per FY" },
			{ metric: "Private Family Trust", rule2026: "Irrevocable discretionary trust aids ring-fencing & probate-free succession" },
		],
		examTraps: [
			"Disposition Effect = selling winners too early & holding losers too long due to loss aversion.",
			"Core-Satellite allocates 65–75% to low-cost beta core and 25–35% to alpha/alternative satellites.",
		],
	},
	"qpfp-india": {
		seriesCode: "QPFP® INDIA",
		title: "Qualified Personal Finance Professional (QPFP®)",
		regulatoryEdition: "Indian Personal Finance Standards • Goal Planning, Protection & Estate",
		examPattern: "100 MCQs • 2 Hours • Zero Negative Marking",
		formulas: [
			{ label: "Inflation-Adjusted Goal", formula: "FV = Present Expense × (1 + i)^n", workedExample: "₹10L @ 6% for 25 yrs = ₹42.92L/yr" },
			{ label: "Emergency Fund Benchmark", formula: "6× Monthly Mandatory Expenses (Liquid / Sweep FD)", workedExample: "₹1.2L/mo → ₹7.2L instant liquid buffer" },
		],
		statutoryLimits: [
			{ metric: "Debt Avalanche vs Snowball", rule2026: "Avalanche (highest rate first) minimizes total interest cost" },
			{ metric: "Nominee vs Legal Heir", rule2026: "Outside §39 Life Insurance Beneficial Nominee, nominee is only a custodian" },
		],
		examTraps: [
			"Always de-risk equity goals via STP glide path 18–24 months before goal maturity.",
			"Pure Term Life Insurance beats endowment plans for high-cover protection needs.",
		],
	},
	"cmt-l1": {
		seriesCode: "CMT® LEVEL 1",
		title: "Chartered Market Technician (CMT®) Level 1",
		regulatoryEdition: "CMT Association Level 1 • Dow Theory, Momentum, Patterns & Breadth",
		examPattern: "132 MCQs • 2 Hours • CBT • Zero Negative Marking",
		formulas: [
			{ label: "Head & Shoulders Target", formula: "Target = Neckline − (Head − Neckline)", workedExample: "Head ₹600, Neckline ₹520 → Breakdown Target ₹440" },
			{ label: "Relative Strength Ratio", formula: "Ratio = Asset Price / Benchmark Price", workedExample: "Rising Nifty Bank / Nifty 50 ratio = Banking outperformance" },
		],
		statutoryLimits: [
			{ metric: "Bearish Divergence", rule2026: "Higher Price High + Lower RSI/MACD Peak = Momentum Warning" },
			{ metric: "Bollinger Squeeze", rule2026: "Extreme ±2σ compression signals impending volatility expansion" },
		],
		examTraps: [
			"Dow Theory requires volume to expand IN THE DIRECTION of the primary trend and contract on pullbacks.",
			"Diverging Advance-Decline Line while index makes highs signals narrowing breadth.",
		],
	},
	"ncfm-capital-market": {
		seriesCode: "NCFM CM",
		title: "NSE Academy NCFM — Capital Market (Dealers) Module",
		regulatoryEdition: "NSE NEAT Microstructure • SEBI T+1, VaR+ELM & ASM Surveillance",
		examPattern: "60 MCQs • 120 Min • 50% Pass • −0.25 Negative Marking",
		formulas: [
			{ label: "Order Matching Rule", formula: "Strict Price-Time Priority on NEAT Limit Order Book", workedExample: "Best price first; ties broken by earliest timestamp" },
			{ label: "Cash Market Margin", formula: "Upfront Margin = VaR (99%) + Extreme Loss Margin (ELM) + MTM", workedExample: "Collected upfront by Clearing Corporation (NCL)" },
		],
		statutoryLimits: [
			{ metric: "Market-Wide Circuit Breaker", rule2026: "10%, 15%, and 20% index moves (20% halts trading for full day)" },
			{ metric: "Nifty 50 Weighting", rule2026: "Free-Float Market Capitalization (excludes locked-in promoter shares)" },
		],
		examTraps: [
			"Short deliveries on T+1 go to NCL buy-in auction at the defaulting seller's cost.",
			"ASM (Additional Surveillance Measure) applies tighter margins/price bands — it is NOT a delisting order.",
		],
	},
	"ncfm-derivatives": {
		seriesCode: "NCFM F&O",
		title: "NSE Academy NCFM — Derivatives Market (Dealers) Module",
		regulatoryEdition: "NSE F&O • Cost-of-Carry, SPAN Margins, Greeks & Physical Delivery",
		examPattern: "60 MCQs • 120 Min • 60% Pass • −0.25 Negative Marking",
		formulas: [
			{ label: "Futures Fair Value", formula: "F = S × e^((r − q) × T)", workedExample: "S 24,000, r 6%, q 1%, 1m → ~24,100" },
			{ label: "Long Straddle Breakevens", formula: "Upper = K + (C + P); Lower = K − (C + P)", workedExample: "K 24,000, C ₹220 + P ₹180 → 24,400 / 23,600" },
		],
		statutoryLimits: [
			{ metric: "Settlement Mode", rule2026: "Index F&O = Cash Settled • Single-Stock F&O = Compulsory Physical Delivery" },
			{ metric: "OI Interpretation", rule2026: "Price ↑ + OI ↓ = Short Covering • Price ↑ + OI ↑ = Long Build-Up" },
		],
		examTraps: [
			"Option buyers pay upfront premium ONLY (no SPAN margin); option writers post full SPAN + Exposure margin.",
			"ATM Call delta is ~+0.50; ATM Put delta is ~−0.50.",
		],
	},
	"ncfm-technical-analysis": {
		seriesCode: "NCFM TA",
		title: "NSE Academy NCFM — Technical Analysis Module",
		regulatoryEdition: "Candlesticks, Polarity, ADX, Fibonacci & Position Sizing",
		examPattern: "60 MCQs • 120 Min • 60% Pass • −0.25 Negative Marking",
		formulas: [
			{ label: "Fixed-Fractional Sizing", formula: "Qty = (Capital × Risk%) / (Entry − Stop-Loss)", workedExample: "₹10L × 1% / ₹25 SL = 400 shares" },
			{ label: "61.8% Fibonacci Retracement", formula: "High − 0.618 × (High − Low)", workedExample: "₹200 → ₹400 rally → 61.8% retrace at ₹276.40" },
		],
		statutoryLimits: [
			{ metric: "ADX > 30 Meaning", rule2026: "Measures TREND STRENGTH (up or down), NOT direction" },
			{ metric: "Polarity Principle", rule2026: "Decisively broken Resistance flips into future Support" },
		],
		examTraps: [
			"Exhaustion gaps appear on climactic volume at trend blow-offs and fill rapidly.",
			"Bullish Engulfing requires the green body to completely engulf the prior red body after a downtrend.",
		],
	},
	"ncfm-financial-modeling": {
		seriesCode: "NCFM FM",
		title: "NSE Academy NCFM — Financial Modeling Module",
		regulatoryEdition: "3-Statement Linkages, DCF/WACC, EV Bridge & Excel Sensitivity",
		examPattern: "60 MCQs • 120 Min • 60% Pass • −0.25 Negative Marking",
		formulas: [
			{ label: "Depreciation Tax Shield", formula: "ΔCash = +ΔDepreciation × Tax Rate", workedExample: "+₹10Cr Depr @ 25% tax → +₹2.5Cr Ending Cash" },
			{ label: "EV to Equity Bridge", formula: "Equity Value = EV − Debt − Preferred − Minority Interest + Cash", workedExample: "Always add back Cash & Marketable Securities" },
		],
		statutoryLimits: [
			{ metric: "Working Capital Cash Impact", rule2026: "Increase in Receivables/Inventory = Cash OUTFLOW" },
			{ metric: "Sensitivity Grid", rule2026: "Two-Variable Data Table for WACC vs Terminal Growth" },
		],
		examTraps: [
			"EBIT Interest Coverage = (EBITDA − D&A) / Interest Expense — do not confuse with EBITDA coverage.",
			"Terminal Value = FCFF_n × (1 + g) / (WACC − g), then ALWAYS discount back n years at WACC.",
		],
	},
	"prac-ria-compliance": {
		seriesCode: "PRAC-RIA",
		title: "SEBI RIA / RA Practice & Compliance Masterclass",
		regulatoryEdition: "SEBI IA/RA Regs 2024–2026 • IAASB, CeFCoM, SMART ODR & AI Circular",
		examPattern: "Practitioner Assessment (30 Case MCQs) • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "IA Lien-Marked Deposit", formula: "≤150 clients: ₹1L • 151–300: ₹2L • 301–1k: ₹5L • >1k: ₹10L", workedExample: "Replaced earlier ₹5L/₹50L net-worth mandate" },
			{ label: "RIA Fee Cap", formula: "Max 2.5% AUA OR ₹1,51,000 Fixed Fee (CII-indexed) / family / yr", workedExample: "Advance fee collection permitted up to 1 year" },
		],
		statutoryLimits: [
			{ metric: "Client-Level Segregation", rule2026: "Zero overlap between advisory fees & distribution ARN commissions" },
			{ metric: "AI Tool Accountability", rule2026: "100% regulatory liability rests on RIA/RA + mandatory client AI disclosure" },
		],
		examTraps: [
			"Unverified past performance claims violate SEBI Ad Code — use PaRRVA-validated metrics only.",
			"Unsatisfied SCORES 2.0 grievances escalate to SEBI SMART ODR.",
		],
	},
	"prac-hni-tax-nri": {
		seriesCode: "PRAC-HNI",
		title: "Indian HNI Tax, Estate & NRI/FEMA Planning Bootcamp",
		regulatoryEdition: "Budget 2026 Tax • FEMA NRE/NRO/LRS • GIFT City IFSCA • Private Trusts",
		examPattern: "Practitioner Assessment (30 Case MCQs) • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "§112A Tax-Gain Harvesting", formula: "Harvest ₹1,25,000 LTCG/yr/PAN → Save ≥ ₹15,625/yr", workedExample: "Steps up cost basis tax-free (no Indian wash-sale bar)" },
			{ label: "Surcharge Cap on Equity", formula: "Max 15% Surcharge on §111A, §112A, §112 & Dividends", workedExample: "Effective top §112A rate = 12.5% × 1.15 × 1.04 = 14.95%" },
		],
		statutoryLimits: [
			{ metric: "NRE vs NRO", rule2026: "NRE: Tax-free & freely repatriable • NRO: Taxable & USD 1M/FY cap (15CA/15CB)" },
			{ metric: "RNOR Shield", rule2026: "2–3 FYs foreign income tax-free for returning NRIs" },
		],
		examTraps: [
			"Spouse gifts trigger §64(1)(iv) clubbing on first-generation income, NOT on second-generation reinvested income.",
			"GIFT City Cat-III AIFs offer NRIs USD-denominated investing with simplified tax compliance.",
		],
	},
	"prac-credit-dsa": {
		seriesCode: "PRAC-DSA",
		title: "Credit & Loan DSA Underwriting Bootcamp",
		regulatoryEdition: "RBI LTV, KFS/APR, Floating Foreclosure Waiver & SME Cash-Flow Reading",
		examPattern: "Practitioner Assessment (30 Case MCQs) • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "RBI Home Loan LTV Caps", formula: "≤₹30L: 90% • ₹30L–₹75L: 80% • >₹75L: 75%", workedExample: "₹1.2Cr property → Max ₹90L loan (75% LTV)" },
			{ label: "SME DSCR Floor", formula: "(PAT + Depr + Interest) / (Annual EMI + Interest) ≥ 1.25x", workedExample: "₹42L NOI / ₹30L debt service = 1.40x (Acceptable)" },
		],
		statutoryLimits: [
			{ metric: "RBI Key Fact Statement (KFS)", rule2026: "Mandatory upfront disclosure of all-in Annual Percentage Rate (APR)" },
			{ metric: "Floating-Rate Prepayment", rule2026: "ZERO foreclosure penalty for individual floating-rate term loans" },
		],
		examTraps: [
			"Soft self-checks of CIBIL never reduce score; 30+ DPD, settled flags, and >70% card utilization do.",
			"Inward NACH/ECS financial bounces (insufficient funds) in current account statements are top decline triggers.",
		],
	},
	"prac-fin-modeling": {
		seriesCode: "PRAC-VAL",
		title: "Financial Modeling & Equity Valuation (NSE/BSE Filings)",
		regulatoryEdition: "Ind AS 116 • Forensic CFO/EBITDA • Bank P/B-ROE • M&A Accretion",
		examPattern: "Practitioner Assessment (30 Case MCQs) • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Value Creation Spread", formula: "Growth creates value ONLY when Incremental ROIC > WACC", workedExample: "ROIC < WACC growth destroys intrinsic shareholder value" },
			{ label: "All-Stock M&A Accretion", formula: "Accretive if Acquirer P/E > Target Acquisition P/E", workedExample: "Higher-P/E currency buys higher earnings yield" },
		],
		statutoryLimits: [
			{ metric: "Ind AS 116 Consistency", rule2026: "Include Lease Liabilities in EV when using post-Ind AS 116 EBITDA" },
			{ metric: "Banks & NBFCs", rule2026: "Use P/B vs ROE, DDM, or Residual Income — NEVER EV/EBITDA or FCFF" },
		],
		examTraps: [
			"Persistent CFO/EBITDA < 60% with surging receivables is a forensic red flag for aggressive revenue recognition.",
			"High promoter share pledges (>50%) + auditor exits demand elevated Cost of Equity or rejection.",
		],
	},
	"campus-capital-markets": {
		seriesCode: "CAMPUS-CM",
		title: "Campus-to-Capital-Markets Placement Track (B2B Colleges)",
		regulatoryEdition: "NISM XII + V-A + VIII + XV + Financial Modeling Placement Bundle",
		examPattern: "Integrated Placement Readiness Mock (50 MCQs) • Zero Negative Marking",
		formulas: [
			{ label: "Index Futures Beta Hedge", formula: "Lots = (Portfolio Value × β) / Futures Contract Value", workedExample: "₹10Cr × 1.2 / ₹15L = 80 Nifty lots short" },
			{ label: "3-Factor DuPont ROE", formula: "Net Profit Margin × Asset Turnover × Equity Multiplier", workedExample: "Separates operating strength from financial leverage" },
		],
		statutoryLimits: [
			{ metric: "Direct vs Regular MF Plan", rule2026: "Same portfolio; Direct Plan has lower TER → higher compounding NAV" },
			{ metric: "Buy-Side vs Sell-Side", rule2026: "Sell-side advises clients; Buy-side (AMC/PMS/AIF) deploys fiduciary capital" },
		],
		examTraps: [
			"Long-duration Gilt funds suffer the steepest MTM drop when RBI hikes Repo Rate.",
			"IPOs are Primary Market transactions regulated by SEBI (ICDR) Regulations.",
		],
	},
	"sebi-grade-a": {
		seriesCode: "SEBI GRADE A",
		title: "SEBI Grade A Officer (General & Research — Phase 1 & Phase 2)",
		regulatoryEdition: "SEBI Act 1992 • Companies Act 2013 • Costing, Commerce & Finance",
		examPattern: "Phase 1 & 2 Paper 2: 50 MCQs • 100 Marks • −0.25 Negative Marking",
		formulas: [
			{ label: "Break-Even & Margin of Safety", formula: "BEP = Fixed Cost / (SP − VC); MoS = Actual Sales − BEP", workedExample: "FC ₹24L, Contrib ₹80 → BEP 30k units; 40k sales → 10k MoS" },
			{ label: "Buy-Back Ceiling (§68)", formula: "Board: ≤10% • Special Resolution: ≤25% • Post D/E ≤ 2:1", workedExample: "Of paid-up equity + free reserves" },
		],
		statutoryLimits: [
			{ metric: "SAT & SC Appeals (§15T/§15Z)", rule2026: "45 days to SAT • 60 days from SAT to Supreme Court" },
			{ metric: "Commercial Paper (CP)", rule2026: "Maturity 7 days to 1 year (multiples of ₹5 lakh)" },
		],
		examTraps: [
			"Executive/promoter-linked Chairperson requires ≥50% Independent Directors under SEBI LODR Reg 17.",
			"Ind AS 115 recognizes revenue upon transfer of CONTROL, not cash receipt.",
		],
	},
	"rbi-grade-b": {
		seriesCode: "RBI GRADE B",
		title: "RBI Grade B Officer (Finance & Management + Economic & Social Issues)",
		regulatoryEdition: "RBI Act 1934 • MPC Inflation Target • FRBM, BoP & PCA Framework",
		examPattern: "Phase 2 FM + ESI: Objective + Descriptive • −0.25 Negative Marking",
		formulas: [
			{ label: "Primary Deficit", formula: "Primary Deficit = Fiscal Deficit − Interest Payments", workedExample: "Measures current fiscal borrowing net of legacy debt service" },
			{ label: "REER Competitiveness", formula: "REER > 100 = Real INR Appreciation (exports less competitive)", workedExample: "Adjusts trade-weighted NEER for inflation differentials" },
		],
		statutoryLimits: [
			{ metric: "MPC CPI Target (§45ZA)", rule2026: "4% ± 2% (2%–6%); 3 consecutive quarters breach = failure" },
			{ metric: "RBI PCA Framework", rule2026: "Tracks Capital (CRAR/CET1), Asset Quality (NNPA) & Tier-1 Leverage" },
		],
		examTraps: [
			"Gini Coefficient = 0 is perfect equality; 1 is maximum inequality.",
			"Under Herzberg Two-Factor Theory, salary and working conditions are Hygiene Factors, not intrinsic Motivators.",
		],
	},
	"ifsca-nabard-officer": {
		seriesCode: "IFSCA / NABARD",
		title: "IFSCA & NABARD Grade A Officer (GIFT IFSC & Rural Finance)",
		regulatoryEdition: "IFSCA Act 2019 • GIFT City §80LA • NABARD RIDF & KCC MISS",
		examPattern: "Phase 1 & 2 Objective + Descriptive • −0.25 Negative Marking",
		formulas: [
			{ label: "KCC Effective Rate (MISS)", formula: "7% Base − 3% Prompt Repayment Incentive (PRI) = 4% p.a.", workedExample: "Applies to short-term crop loans up to ₹3 lakh" },
			{ label: "GIFT City §80LA Holiday", formula: "100% Corporate Tax Deduction for any 10 of 15 consecutive AYs", workedExample: "IBUs also exempt from domestic CRR & SLR" },
		],
		statutoryLimits: [
			{ metric: "IFSCA Unified Powers", rule2026: "Consolidates RBI + SEBI + IRDAI + PFRDA inside GIFT IFSC" },
			{ metric: "NABARD RIDF Funding", rule2026: "Funded via commercial bank shortfalls in Priority Sector Lending" },
		],
		examTraps: [
			"IIBX (India International Bullion Exchange) at GIFT City is India's gold import gateway for Qualified Jewellers.",
		],
	},
	"iii-licentiate": {
		seriesCode: "III LICENTIATE",
		title: "Insurance Institute of India — Licentiate (IC-01, IC-02, IC-11)",
		regulatoryEdition: "III Licentiate Syllabus • Insurance Act & Ombudsman Rules",
		examPattern: "100 MCQs per Paper • 2 Hours • 60% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Paid-Up Value (Life)", formula: "[(Premiums Paid / Total Payable) × SA] + Vested Bonus", workedExample: "(6/20) × ₹10L + ₹1.2L bonus = ₹4.2L" },
			{ label: "Average Clause (Fire)", formula: "Claim = Loss × (Sum Insured / Actual Value)", workedExample: "₹2Cr loss, ₹6Cr SI on ₹10Cr asset → ₹1.2Cr claim" },
		],
		statutoryLimits: [
			{ metric: "Insurable Interest Timing", rule2026: "Life: Inception • Fire: Inception + Loss • Marine Cargo: Loss Only" },
			{ metric: "Insurance Ombudsman Limit", rule2026: "Up to ₹50 lakh per complaint (free for individuals)" },
		],
		examTraps: [
			"Contribution divides losses rateably across double insurance; Subrogation transfers recovery rights against third parties.",
		],
	},
	"iii-associateship": {
		seriesCode: "III AIII",
		title: "Insurance Institute of India — Associateship (AIII)",
		regulatoryEdition: "Reinsurance Treaties, XoL, Marine General Average & IBNR",
		examPattern: "Credit-Based Papers (250 Credits) • 60% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Surplus Treaty Capacity", formula: "Total Capacity = Retention (1 Line) + N Lines × Retention", workedExample: "4-line treaty, ₹5Cr retention → ₹25Cr auto capacity" },
			{ label: "Combined Ratio", formula: "Incurred Claims Ratio + Expense/Commission Ratio", workedExample: ">100% = Underwriting Loss before investment income" },
		],
		statutoryLimits: [
			{ metric: "XoL Payout ('40Cr xs 10Cr')", rule2026: "Reinsurer pays min(40Cr, max(0, Loss − 10Cr))" },
			{ metric: "Claims-Made Policy (D&O)", rule2026: "Triggered when claim is made & reported during policy (post Retroactive Date)" },
		],
		examTraps: [
			"General Average (voluntary maritime sacrifice for common safety) is shared rateably by ship + all saved cargo.",
			"IBNR = Incurred But Not Reported actuarial claim reserves.",
		],
	},
	"iii-fellowship": {
		seriesCode: "III FIII",
		title: "Insurance Institute of India — Fellowship (FIII)",
		regulatoryEdition: "IRDAI Solvency 1.50, IFRS 17 / Ind AS 117, EoM, ORSA & EV/VNB",
		examPattern: "Fellowship Papers (490 Credits) • 60% Pass • Zero Negative Marking",
		formulas: [
			{ label: "VNB Margin (Life)", formula: "VNB Margin = Value of New Business / APE (Reg + 10% Single)", workedExample: "Higher protection/non-par mix expands VNB margin" },
			{ label: "IRDAI Solvency Ratio", formula: "Available Solvency Margin / Required Solvency Margin ≥ 1.50", workedExample: "Mandatory 150% control-level solvency floor" },
		],
		statutoryLimits: [
			{ metric: "IFRS 17 CSM", rule2026: "Unearned profit deferred in CSM & released over coverage (no Day-1 profit)" },
			{ metric: "IRDAI EoM Caps", rule2026: "30% General • 35% Standalone Health (replaces rigid product caps)" },
		],
		examTraps: [
			"Life insurers use Bond FRAs to lock in future reinvestment yields on 20–30 yr Non-Par Guaranteed policies.",
		],
	},
	"irdai-sla": {
		seriesCode: "IRDAI SLA",
		title: "IRDAI Insurance Surveyor & Loss Assessor (SLA) Certification",
		regulatoryEdition: "Insurance Act §64UM • IRDAI SLA Regs • IMT Depreciation & IIISLA",
		examPattern: "III Surveyor Exams • 60% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Statutory Survey Threshold", formula: "Motor > ₹50,000 • Fire/Marine/Engineering > ₹1,00,000", workedExample: "Mandatory licensed surveyor appointment under §64UM" },
			{ label: "IMT Motor Depreciation", formula: "Rubber/Plastic/Tyres/Batteries: 50% • Fibreglass: 30% • Glass: 0%", workedExample: "Applies unless Zero-Depreciation add-on is active" },
		],
		statutoryLimits: [
			{ metric: "Survey Report TAT (2024)", rule2026: "15 days standard submission • 15 days insurer settlement post-report" },
			{ metric: "Professional Body", rule2026: "Mandatory IIISLA membership for individual licensed surveyors" },
		],
		examTraps: [
			"Fire LOP Indemnity Period runs from date of fire until normal turnover resumes — even past policy expiry.",
		],
	},
	"us-cma": {
		seriesCode: "US CMA®",
		title: "Certified Management Accountant (IMA — Part 1 & Part 2)",
		regulatoryEdition: "IMA US CMA® Syllabus • Variance Analysis, COSO, Marginal Costing & NPV",
		examPattern: "2 Parts × (100 MCQs + 2 Essays) • 4 Hours Each • Scaled 360/500 Pass",
		formulas: [
			{ label: "Material Price Variance", formula: "AQ_purchased × (Standard Price − Actual Price)", workedExample: "10,000 × ($5.00 − $4.80) = $2,000 Favorable" },
			{ label: "Cash Conversion Cycle", formula: "CCC = DIO + DSO − DPO", workedExample: "45 + 35 − 50 = 30 days" },
		],
		statutoryLimits: [
			{ metric: "Mutually Exclusive Rule", rule2026: "Always choose higher NPV over higher IRR (reinvestment at WACC)" },
			{ metric: "COSO 5 Components", rule2026: "Control Environment, Risk Assessment, Control Activities, Info/Comm, Monitoring" },
		],
		examTraps: [
			"With idle capacity, allocated fixed overhead is irrelevant to special-order acceptance — accept if Price > Variable Cost.",
		],
	},
	"us-cpa": {
		seriesCode: "US CPA®",
		title: "Certified Public Accountant (AICPA Evolution — FAR, AUD, REG + Discipline)",
		regulatoryEdition: "AICPA CPA Evolution 2024–2026 • US GAAP, ASC 740/842, GAAS & IRC",
		examPattern: "3 Core (FAR, AUD, REG) + 1 Discipline (BAR/ISC/TCP) • 75/99 Pass",
		formulas: [
			{ label: "Audit Risk Model", formula: "Audit Risk (AR) = IR × CR × DR ⇒ DR = AR / (IR × CR)", workedExample: "High IR & CR requires LOW Detection Risk (more substantive tests)" },
			{ label: "Inflation Inventory (LIFO)", formula: "US GAAP LIFO → Higher COGS, Lower Tax, Lower Ending Inventory", workedExample: "LIFO is permitted under US GAAP, prohibited under IFRS" },
		],
		statutoryLimits: [
			{ metric: "ASC 842 Leases", rule2026: "Both Finance & Operating leases (>12m) capitalized as ROU Asset + Liability" },
			{ metric: "S-Corp Eligibility", rule2026: "Pass-through taxation; ≤100 eligible US shareholders, 1 class of stock" },
		],
		examTraps: [
			"Accelerated tax depreciation (MACRS) vs Straight-Line GAAP depreciation creates a Deferred Tax LIABILITY (DTL).",
		],
	},
	"acca-global": {
		seriesCode: "ACCA®",
		title: "ACCA® Qualification (IFRS, FM/AFM, SBR, SBL & Audit)",
		regulatoryEdition: "ACCA® 2026 • IAS 36, IFRS 9 ECL, Modigliani-Miller & APV",
		examPattern: "13 Modular Papers • 50% Pass • Computer-Based Exam",
		formulas: [
			{ label: "IAS 36 Recoverable Amount", formula: "max(Fair Value less Costs of Disposal, Value in Use)", workedExample: "Impairment Loss = Carrying Amount − Recoverable Amount" },
			{ label: "MM (With Tax) Firm Value", formula: "V_L = V_U + (Corporate Tax Rate × Debt)", workedExample: "Interest tax shield boosts levered value & lowers WACC" },
		],
		statutoryLimits: [
			{ metric: "IFRS 9 ECL Stages", rule2026: "Stage 1: 12-mo ECL • Stage 2 & 3: Lifetime ECL" },
			{ metric: "APV vs WACC", rule2026: "Use APV when capital structure changes materially or debt is subsidized" },
		],
		examTraps: [
			"Preparing financial statements for a PIE audit client and auditing them creates an impermissible Self-Review threat.",
		],
	},
	"gstp-itp-india": {
		seriesCode: "GSTP / ITP",
		title: "GST Practitioner (NACIN) & Income Tax Practitioner (ITP §288)",
		regulatoryEdition: "CGST Act 2017 • Rule 88A ITC • §44AB ₹10Cr & §44ADA ₹75L",
		examPattern: "100 MCQs • 2.5 Hours • 50% Pass • Zero Negative Marking",
		formulas: [
			{ label: "ITC Set-Off Order (§49B)", formula: "Exhaust IGST 100% FIRST (IGST → CGST/SGST); CGST ↔ SGST cross-use BANNED", workedExample: "Rule 88A mandatory utilization hierarchy" },
			{ label: "GST Thresholds", formula: "Exclusive Intra-State Goods: ₹40L • Services: ₹20L • E-Invoice: ₹5Cr", workedExample: "Special category states carry ₹20L / ₹10L limits" },
		],
		statutoryLimits: [
			{ metric: "§44AB Tax Audit (≤5% Cash)", rule2026: "Enhanced ₹10 Crore turnover threshold (else ₹1 Crore)" },
			{ metric: "§44AD / §44ADA (≤5% Cash)", rule2026: "Presumptive cap ₹3 Crore (Business) / ₹75 Lakh (Professionals)" },
		],
		examTraps: [
			"Legal services from an Advocate to a registered business entity attract GST under Reverse Charge (RCM §9(3)).",
		],
	},
	"cams-aml": {
		seriesCode: "CAMS® / AML",
		title: "CAMS® & IIBF AML/KYC Financial Crime Specialist",
		regulatoryEdition: "FATF 40 Recs • PMLA 2002 • FIU-IND CTR/STR & Sanctions",
		examPattern: "120 MCQs • 3.5 Hours • 75/120 Pass • Zero Negative Marking",
		formulas: [
			{ label: "3 ML Stages", formula: "Placement (Smurfing) → Layering (Shells/Wires) → Integration (Clean Assets)", workedExample: "Breaking ₹48L into 50 cash deposits = Placement" },
			{ label: "FIU-IND Thresholds", formula: "CTR: >₹10L/month (by 15th next mo) • STR: Within 7 days (No threshold)", workedExample: "Strict anti-tipping-off confidentiality required" },
		],
		statutoryLimits: [
			{ metric: "PMLA §12 Record Retention", rule2026: "Minimum 5 years from transaction / closure of relationship" },
			{ metric: "FATF Rec 12 (PEPs)", rule2026: "Senior Mgmt approval + Source of Wealth/Funds + Enhanced Monitoring" },
		],
		examTraps: [
			"Over-invoicing exports brings illicit value INTO the exporting country disguised as trade proceeds.",
			"Wire stripping removes originator/beneficiary fields from SWIFT messages to evade OFAC/UNSC screening.",
		],
	},
	"sebi-cscrf": {
		seriesCode: "SEBI CSCRF",
		title: "SEBI CSCRF Cybersecurity & Cyber Resilience Framework Bootcamp",
		regulatoryEdition: "SEBI CSCRF 2024–2026 • CERT-In 6-Hr Rule • Market-SOC & S-BOM",
		examPattern: "30 Applied Compliance MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Incident Reporting Window", formula: "Mandatory Reporting to CERT-In & SEBI/MII within 6 HOURS of detection", workedExample: "Followed by formal Root Cause Analysis (RCA)" },
			{ label: "RPO vs RTO", formula: "RPO = Max Data Loss Window • RTO = Max Acceptable Downtime", workedExample: "Tested via periodic DR drills & immutable backups" },
		],
		statutoryLimits: [
			{ metric: "Market-SOC (M-SOC)", rule2026: "24×7 SOC monitoring hosted by MIIs for small/mid-size REs" },
			{ metric: "Privileged Access", rule2026: "Zero shared admin accounts; mandatory MFA + PAM + session logging" },
		],
		examTraps: [
			"S-BOM (Software Bill of Materials) tracks third-party/open-source libraries to patch supply-chain vulnerabilities fast.",
		],
	},
	"dpdp-bfsi": {
		seriesCode: "DPDP BFSI",
		title: "DPDP Act 2023 Data Privacy & FinTech Compliance Officer",
		regulatoryEdition: "Digital Personal Data Protection Act 2023 • Consent, SDF & DPBI",
		examPattern: "30 Applied Privacy MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Statutory Penalty Caps", formula: "Security Safeguard Breach: ₹250 Cr • Non-Notification / Children: ₹200 Cr", workedExample: "Adjudicated by Data Protection Board of India (DPBI)" },
			{ label: "Core DPDP Roles", formula: "Customer = Data Principal • Bank/Platform = Data Fiduciary", workedExample: "Valid consent: Free, Specific, Informed, Unconditional, Unambiguous" },
		],
		statutoryLimits: [
			{ metric: "SDF Mandate (§10)", rule2026: "India-based DPO + Independent Data Auditor + Periodic DPIAs" },
			{ metric: "Children's Data (§9)", rule2026: "Verifiable parental consent (<18 yrs) + zero behavioral tracking/ads" },
		],
		examTraps: [
			"DPDP §8(7) lawful retention exemption allows keeping PMLA 5-yr KYC records even after marketing consent withdrawal.",
		],
	},
	"algo-sebi-2026": {
		seriesCode: "ALGO-SEBI",
		title: "Quantitative & Algorithmic Trading (SEBI 2025–2026 Retail Algo Rules)",
		regulatoryEdition: "SEBI Retail Algo Circular 2025–2026 • Budget 2026 F&O STT & Greeks",
		examPattern: "30 Quant/Compliance MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Short Strangle Profile", formula: "Positive Theta (Decay) + Negative Gamma (Gap Risk) + Negative Vega", workedExample: "Requires automated MTM kill-switch & delta collars" },
			{ label: "Fractional Kelly", formula: "Half-Kelly = 0.5 × f* → ~75% growth rate at ~50% volatility", workedExample: "Protects against parameter estimation error & ruin" },
		],
		statutoryLimits: [
			{ metric: "SEBI Retail Algo Mandate", rule2026: "Unique Exchange Algo ID tagging + Static IP + Broker OPS Risk Checks" },
			{ metric: "Budget 2026 Futures STT", rule2026: "0.05% sell-side (up from 0.02%) — raises HFT breakeven edge" },
		],
		examTraps: [
			"Using May-published audited earnings to trade April 1 signals is fatal Look-Ahead Bias.",
		],
	},
	"actuarial-acet": {
		seriesCode: "ACTUARIAL",
		title: "Actuarial Foundations (IAI ACET & IFoA CM1 / CS1)",
		regulatoryEdition: "IAI / IFoA Core Math • Force of Interest, Survival Models & Credibility",
		examPattern: "70 MCQs (ACET) / Modular CM1-CS1 • Zero Negative Marking",
		formulas: [
			{ label: "Force of Interest (δ)", formula: "δ = ln(1 + i); e^δ = 1 + i", workedExample: "i = 8% → δ = ln(1.08) = 7.696%" },
			{ label: "Perpetuity Immediate", formula: "PV = PMT / i", workedExample: "₹50,000/yr @ 6.25% = ₹8,00,000" },
			{ label: "Bühlmann Credibility", formula: "Z = n / (n + k); P_cred = Z·X̄ + (1 − Z)·μ", workedExample: "As policy-years n → ∞, Z → 1" },
		],
		statutoryLimits: [
			{ metric: "Poisson Claim Model", rule2026: "Mean E[N] = Variance Var(N) = λ" },
			{ metric: "Equivalence Principle", rule2026: "EPV(Future Net Premiums) = EPV(Future Benefits) at t = 0" },
		],
		examTraps: [
			"Survival probability multiplies sequentially: ₁₅p₄₀ = ₁₀p₄₀ × ₅p₅₀.",
		],
	},
	"fintech-india-arch": {
		seriesCode: "FINTECH-IN",
		title: "Indian FinTech & Digital Banking Architecture (UPI, AA, ONDC & RBI)",
		regulatoryEdition: "RBI Digital Lending, Account Aggregator (Sahamati), PA Escrow & e₹",
		examPattern: "30 Architecture MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "RBI Digital Lending Flow", formula: "Direct RE (Bank/NBFC) ↔ Borrower Bank Account • Max FLDG/DLG = 5%", workedExample: "Zero LSP pass-through pool accounts permitted" },
			{ label: "Account Aggregator Flow", formula: "FIP → End-to-End Encrypted via Data-Blind NBFC-AA → FIU", workedExample: "AA never reads, stores, or monetizes user financial data" },
		],
		statutoryLimits: [
			{ metric: "RBI PA Escrow Mandate", rule2026: "Merchant funds held in dedicated Scheduled Commercial Bank Escrow" },
			{ metric: "CBDC (e₹-R vs e₹-W)", rule2026: "e₹-R = Retail legal tender • e₹-W = Interbank wholesale G-Sec settlement" },
		],
		examTraps: [
			"ONDC Financial Services uses open Beckn APIs (search/select/init/confirm) to eliminate bilateral lender lock-in.",
		],
	},
	"sebi-investor-cert": {
		seriesCode: "SEBI INVESTOR",
		title: "SEBI Investor Certification Examination (NISM Retail Literacy)",
		regulatoryEdition: "SEBI Investor Charter • ASBA, Riskometer, SCORES 2.0 & SMART ODR",
		examPattern: "50 MCQs • 60 Min • 50% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Rule of 72", formula: "Years to Double ≈ 72 / Annual Return (%)", workedExample: "12% CAGR doubles money in ~6 years" },
			{ label: "Diversification Effect", formula: "Uncorrelated Assets (Equity + Debt + Gold) cut Unsystematic Risk", workedExample: "Smooths portfolio drawdowns across market cycles" },
		],
		statutoryLimits: [
			{ metric: "SEBI Riskometer", rule2026: "6 standardized levels from Low to Very High (updated monthly)" },
			{ metric: "IPO ASBA Safety", rule2026: "Funds stay blocked in investor's own bank account until allotment" },
		],
		examTraps: [
			"Always verify SEBI Registration Number on sebi.gov.in and use SCORES 2.0 / SMART ODR for disputes.",
		],
	},
	"itr-capital-gains": {
		seriesCode: "ITR-CG 2026",
		title: "ITR Filing & Capital Gains Masterclass (ITR-1/2/3, AIS & Schedule FA)",
		regulatoryEdition: "Income-tax Act 1961 • Budget 2026 • AIS/TIS, §80 Loss Carry-Forward",
		examPattern: "30 Applied Tax MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "ITR Form Matrix", formula: "ITR-1: Simple Salary • ITR-2: Capital Gains / Foreign Assets • ITR-3: F&O / Intraday", workedExample: "Any F&O trade mandates ITR-3 (Non-Speculative Business)" },
			{ label: "Advance Tax Trigger (§208)", formula: "Net Tax Liability ≥ ₹10,000 → 15% / 45% / 75% / 100% Quarterly", workedExample: "Senior citizens (≥60) without business income are exempt" },
		],
		statutoryLimits: [
			{ metric: "§80 Belated Loss Bar", rule2026: "Filing after §139(1) due date FORFEITS Capital & F&O loss carry-forward" },
			{ metric: "Schedule FA Penalty", rule2026: "₹10 lakh Black Money Act penalty for omitting US stocks / RSUs" },
		],
		examTraps: [
			"Demat share sales strictly follow FIFO (First-In, First-Out) per demat account under §45(2A).",
		],
	},
	"retail-fixed-income": {
		seriesCode: "RETAIL-FI",
		title: "Smart Retail Fixed Income (Direct Bonds, G-Secs, SGBs, REITs & SIFs)",
		regulatoryEdition: "SEBI OBPP ₹10k NCD • RBI Retail Direct • SGB §47(viic) & REITs",
		examPattern: "30 Applied Fixed-Income MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "OBPP Minimum Ticket", formula: "₹10,000 Face Value for Listed Privately Placed NCDs (SEBI 2024)", workedExample: "RBI Retail Direct offers zero-brokerage G-Secs from ₹10,000" },
			{ label: "Bond Laddering", formula: "Stagger maturities across Yrs 1–5 to balance Rate & Reinvestment Risk", workedExample: "Delivers predictable annual liquidity for retirees" },
		],
		statutoryLimits: [
			{ metric: "SGB Maturity Gain (§47(viic))", rule2026: "100% Tax-Exempt at 8-Yr RBI maturity (2.5% interest taxable at slab)" },
			{ metric: "REIT Dividend Tax", rule2026: "Tax-free if SPV did NOT opt for §115BAA (Interest always taxable)" },
		],
		examTraps: [
			"Wide yield spreads (e.g., BBB+ vs AAA) reflect default, unsecured subordination, and liquidity risk — never free return.",
		],
	},
	"caia-l2": {
		seriesCode: "CAIA® LEVEL 2",
		title: "CAIA® Level 2 — Institutional Allocation, Private Credit & ODD",
		regulatoryEdition: "CAIA® Level 2 • Endowment Model, KS-PME, Portable Alpha & Risk Parity",
		examPattern: "100 MCQs + 3 Constructed Response Sets • 4 Hours • Zero Neg",
		formulas: [
			{ label: "KS-PME Benchmark", formula: "KS-PME = FV(Distributions) / FV(Calls) using Public Index > 1.0 = Outperformance", workedExample: "Overcomes IRR timing & subscription-line distortions" },
			{ label: "Portable Alpha", formula: "Index Futures (Cheap Beta) + Market-Neutral Hedge Fund (Uncorrelated Alpha)", workedExample: "Transports alpha cleanly onto target benchmark" },
		],
		statutoryLimits: [
			{ metric: "Risk Parity Principle", rule2026: "Equalizes marginal risk contribution across equities, bonds & inflation assets" },
			{ metric: "ODD Core Safeguard", rule2026: "Independent Custodian + Tier-1 Third-Party Fund Administrator (no self-custody)" },
		],
		examTraps: [
			"Senior secured direct lending (Private Credit) carries floating-rate coupons, minimizing duration loss during rate hikes.",
		],
	},
	"cmt-l2": {
		seriesCode: "CMT® L2 & L3",
		title: "CMT® Level 2 & Level 3 — Systems, Intermarket, VRP & RRG",
		regulatoryEdition: "CMT Association L2/L3 • Walk-Forward, Murphy Intermarket & Calmar",
		examPattern: "L2: 170 MCQs (4 Hrs) • L3: Constructed Response (4 Hrs) • Zero Neg",
		formulas: [
			{ label: "Calmar Ratio", formula: "CAGR / |Maximum Peak-to-Trough Drawdown|", workedExample: "18% CAGR / 12% MaxDD = 1.50 Calmar" },
			{ label: "RRG Clockwise Sequence", formula: "Leading → Weakening → Lagging → Improving → Leading", workedExample: "Plots JdK RS-Ratio vs JdK RS-Momentum" },
		],
		statutoryLimits: [
			{ metric: "Murphy Intermarket Cycle", rule2026: "Bond Prices peak 1st → Equities peak 2nd → Commodities peak last" },
			{ metric: "Volatility Risk Premium", rule2026: "Implied Vol (VIX) exceeds Realized Vol ~80% of the time" },
		],
		examTraps: [
			"Momentum strategies suffer sharpest crashes during violent V-shaped bear-market rebounds.",
		],
	},
	"iica-independent-director": {
		seriesCode: "IICA ID",
		title: "IICA Independent Director Proficiency Exam (MCA Databank)",
		regulatoryEdition: "Companies Act 2013 §149/§177 • Schedule IV • SEBI LODR Reg 17A/18/23",
		examPattern: "50 MCQs • 75 Min • 50% Pass • Zero Negative Marking",
		formulas: [
			{ label: "ID Tenure & Cooling-Off", formula: "Max 2 Consecutive 5-Yr Terms (10 Yrs) + 3-Yr Cooling-Off", workedExample: "2nd term re-appointment mandates Special Resolution" },
			{ label: "LODR Reg 17A Cap", formula: "Max 7 Listed IDs (Reduced to 3 if WTD/MD in any listed firm)", workedExample: "Audit Committee requires ≥3 directors, ≥2/3 IDs" },
		],
		statutoryLimits: [
			{ metric: "Material RPT (Reg 23)", rule2026: "Lower of ₹1,000 Cr or 10% consolidated turnover; ONLY IDs vote in Audit Comm" },
			{ metric: "Liability Shield (§149(12))", rule2026: "Liable only for acts with Board knowledge + consent/connivance or lack of diligence" },
		],
		examTraps: [
			"IICA Online Proficiency Self-Assessment passing mark is 50% (unlimited attempts within 2 years of databank inclusion).",
		],
	},
	"cfe-fraud-examiner": {
		seriesCode: "CFE®",
		title: "Certified Fraud Examiner (ACFE — Fraud Schemes, Law & Investigation)",
		regulatoryEdition: "ACFE Fraud Tree • Cressey Triangle • Digital Forensics & Evidence",
		examPattern: "4 Sections × 100 MCQs • 75% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Cressey Fraud Triangle", formula: "Perceived Pressure + Perceived Opportunity + Rationalization", workedExample: "Controls directly target Opportunity" },
			{ label: "Skimming vs Larceny", formula: "Skimming = Off-Book (Pre-Entry) • Cash Larceny = On-Book (Post-Entry)", workedExample: "Skimming requires analytical/inventory tests to detect" },
		],
		statutoryLimits: [
			{ metric: "Interview Order", rule2026: "Outside-In: Neutral Witnesses → Corroborative → Co-Conspirators → Prime Suspect LAST" },
			{ metric: "Digital Integrity", rule2026: "Immediate SHA-256 hash + documented Chain of Custody for court admissibility" },
		],
		examTraps: [
			"Channel stuffing with secret April return side letters is fictitious timing revenue fraud.",
		],
	},
	"forensic-audit-india": {
		seriesCode: "FAFD INDIA",
		title: "Indian Forensic Accounting & Fraud Detection (ICAI FAIS / RBI / SFIO)",
		regulatoryEdition: "ICAI FAIS • RBI Fraud Master Direction • Companies Act §212/§447",
		examPattern: "30 Applied Forensic MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Benford's Law", formula: "P(d) = log10(1 + 1/d) → Digit '1' ≈ 30.1% vs Digit '9' ≈ 4.6%", workedExample: "Spikes in 4/8/9 flag fabricated invoices below approval caps" },
			{ label: "Expense Capitalization Fraud", formula: "Improper CWIP Capitalization → Inflates EBITDA, PAT & Operating Cash Flow", workedExample: "Shifts routine OpEx into Investing CapEx" },
		],
		statutoryLimits: [
			{ metric: "SFIO Jurisdiction (§212)", rule2026: "Exclusive Companies Act investigation + arrest powers for §447 fraud" },
			{ metric: "Circular Trading Proof", rule2026: "Cross-check E-Way bills, FASTag, power usage & same-day round-trip RTGS" },
		],
		examTraps: [
			"Using short-term Working Capital CC limits for unrelated promoter real estate is Diversion/Siphoning under RBI RFA norms.",
		],
	},
	"cdcs-trade-finance": {
		seriesCode: "CDCS® / CSDG®",
		title: "Trade Finance Specialist (UCP 600, ISBP 821, Incoterms 2020 & URDG 758)",
		regulatoryEdition: "ICC UCP 600 • Incoterms® 2020 • URDG 758 Demand Guarantees",
		examPattern: "100 MCQs • 3 Hours • 70% Pass • Zero Negative Marking",
		formulas: [
			{ label: "UCP 600 Timelines", formula: "Examining Docs (Art 14b): Max 5 Banking Days • Stale B/L (Art 14c): 21 Calendar Days", workedExample: "Single Art 16 refusal notice mandatory within 5 banking days" },
			{ label: "Incoterms 2020 Insurance", formula: "CIF = Min ICC (C) Basic • CIP = Upgraded to ICC (A) All-Risks", workedExample: "CIF is sea/inland waterway only; CIP is multimodal" },
		],
		statutoryLimits: [
			{ metric: "Clean B/L (Art 27)", rule2026: "No claused notation declaring defective goods or packaging" },
			{ metric: "URDG 758 Extend-or-Pay", rule2026: "Guarantor may suspend payment up to 30 calendar days under Art 23" },
		],
		examTraps: [
			"A Confirming Bank adds its independent payment undertaking, shielding the exporter from foreign Issuing Bank & country risk.",
		],
	},
	"exim-fema-india": {
		seriesCode: "EXIM / FEMA",
		title: "Indian EXIM & FEMA Trade Finance Compliance (EDPMS / IDPMS / PCFC)",
		regulatoryEdition: "RBI FEMA Export/Import Master Directions • Trade Credit & MTT",
		examPattern: "30 Applied FEMA MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "FEMA Export Realization", formula: "9 Months from Export Date (15 Months for Overseas Warehouse)", workedExample: "Tracked per Shipping Bill on RBI EDPMS" },
			{ label: "Merchanting Trade (MTT)", formula: "Max 9 Months Total Cycle • Max 4 Months Forex Outlay", workedExample: "Goods move Country A → Country B without entering India" },
		],
		statutoryLimits: [
			{ metric: "Trade Credit Maturity", rule2026: "Non-Capital Goods: ≤1 yr / operating cycle • Capital Goods: ≤3 yrs" },
			{ metric: "EEFC Conversion Rule", rule2026: "Convert net monthly accruals to INR by last day of SUCCEEDING month" },
		],
		examTraps: [
			"PCFC (Packing Credit in Foreign Currency) links to global SOFR/EURIBOR rates and naturally hedges export receivables.",
		],
	},
	"afp-ctp-global": {
		seriesCode: "AFP CTP®",
		title: "Global Corporate Treasury (Cash Pooling, Working Capital & ISO 20022)",
		regulatoryEdition: "AFP CTP® Body of Knowledge • Liquidity, FX Exposure & RAROC",
		examPattern: "170 MCQs • 4 Hours • CBT • Zero Negative Marking",
		formulas: [
			{ label: "Cost of Foregoing 2/10 Net 30", formula: "[d / (100 − d)] × [365 / (Net − Discount Days)]", workedExample: "(2/98) × (365/20) = 37.24% p.a. simple cost" },
			{ label: "Treasury SLY Hierarchy", formula: "1. Safety of Principal → 2. Liquidity → 3. Yield", workedExample: "Surplus operating cash is never speculative capital" },
		],
		statutoryLimits: [
			{ metric: "Notional vs Physical Pooling", rule2026: "Notional offsets interest WITHOUT moving cash (avoids intercompany loans)" },
			{ metric: "ISO 20022 MX XML", rule2026: "Structured LEI & remittance fields boost STP and reduce AML false positives" },
		],
		examTraps: [
			"Transaction Exposure = booked contractual FX receivables/payables; Translation = balance-sheet consolidation.",
		],
	},
	"rera-agent-cert": {
		seriesCode: "RERA AGENT",
		title: "MahaRERA / State RERA Real Estate Agent Licensing",
		regulatoryEdition: "RERA Act 2016 §3/§4/§9/§10/§13/§14 • MahaRERA Agent Mandate",
		examPattern: "50 MCQs • 60 Min • 40%–50% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Mandatory Project Threshold (§3)", formula: "Land Area > 500 sq.m. OR Proposed Units > 8 (All Phases)", workedExample: "Zero marketing/booking permitted prior to RERA registration" },
			{ label: "Escrow & Booking Caps", formula: "70% Buyer Collections → Separate Project Bank A/c • Max 10% Advance before Registered AFS", workedExample: "Withdrawals certified by Engineer + Architect + CA" },
		],
		statutoryLimits: [
			{ metric: "Carpet Area (§2(k))", rule2026: "Mandatory selling basis — excludes external walls, balconies & common shafts" },
			{ metric: "Defect Liability (§14(3))", rule2026: "5 years post-possession free rectification within 30 days" },
		],
		examTraps: [
			"Agents CANNOT broker unregistered RERA projects — penalty up to ₹10,000/day (max 5% of unit cost).",
		],
	},
	"infra-project-finance": {
		seriesCode: "INFRA-PF",
		title: "Infrastructure & Project Finance Modeling (PPP, HAM, P90 & InvITs)",
		regulatoryEdition: "NHAI HAM/BOT/TOT • Non-Recourse SPV TRA Waterfall • NaBFID",
		examPattern: "30 Applied Project Finance MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "LLCR vs PLCR", formula: "LLCR = NPV(CFADS over Loan Life) / Debt • PLCR = NPV(CFADS over Concession) / Debt", workedExample: "PLCR > LLCR captures post-debt concession tail" },
			{ label: "NHAI HAM Split", formula: "40% NHAI Construction Grant + 60% 15-Yr Semi-Annual Annuities", workedExample: "NHAI bears traffic/toll risk; developer bears construction/O&M" },
		],
		statutoryLimits: [
			{ metric: "Renewable Debt Sizing", rule2026: "Lenders size senior debt on conservative P90 generation (Equity models P50)" },
			{ metric: "TRA Cash Waterfall", rule2026: "Statutory → O&M → Senior Debt → 6-mo DSRA → Cash Sweep → Equity" },
		],
		examTraps: [
			"NaBFID (2021 Act) is India's dedicated long-tenor infrastructure DFI solving commercial bank ALM mismatch.",
		],
	},
	"garp-scr": {
		seriesCode: "GARP SCR®",
		title: "Sustainability & Climate Risk (GARP SCR® — NGFS, ISSB S2 & PCAF)",
		regulatoryEdition: "GARP SCR® Curriculum • NGFS Scenarios, IFRS S2, PCAF & EU CBAM",
		examPattern: "80 MCQs • 3 Hours • CBT • Zero Negative Marking",
		formulas: [
			{ label: "PCAF Financed Emissions", formula: "Attribution Factor = (Bank Exposure / EVIC) × Borrower Emissions", workedExample: "Scope 3 Category 15 accounts for >95% of bank emissions" },
			{ label: "Carbon Pricing Tradeoff", formula: "Carbon Tax = Price Certainty • Cap-and-Trade ETS = Quantity Certainty", workedExample: "EU CBAM levies ETS-linked border price on steel/aluminum/cement" },
		],
		statutoryLimits: [
			{ metric: "NGFS Scenario Matrix", rule2026: "Disorderly = Highest Transition Risk • Hot House World = Highest Physical Risk" },
			{ metric: "ISSB S2 / TCFD Pillars", rule2026: "Governance, Strategy, Risk Management, Metrics & Targets" },
		],
		examTraps: [
			"Cyclones/floods are ACUTE physical risk; sea-level rise and chronic drought are CHRONIC physical risk.",
		],
	},
	"india-ccts-carbon": {
		seriesCode: "INDIA CCTS",
		title: "Indian Carbon Credit Trading Scheme (CCTS) & Transition Finance",
		regulatoryEdition: "Energy Conservation Amendment Act • BEE/CERC/Grid-India • RBI Green Deposits",
		examPattern: "30 Applied Carbon/ESG MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "CCTS Governance Triad", formula: "BEE (Administrator) • CERC (Trading Regulator) • Grid-India (Registry)", workedExample: "1 CCC = 1 tonne CO2e reduced/avoided vs intensity target" },
			{ label: "India Climate Targets", formula: "500 GW Non-Fossil & 45% Intensity Cut by 2030 • Net Zero by 2070", workedExample: "Transitions PAT ESCerts into GHG Emission Intensity CCCs" },
		],
		statutoryLimits: [
			{ metric: "Credit Integrity", rule2026: "Additionality, Permanence, MRV, No Leakage & No Double Counting" },
			{ metric: "RBI Green Deposits", rule2026: "Mandatory annual external third-party assurance + public Impact Report" },
		],
		examTraps: [
			"Transition Finance specifically funds credible decarbonization in hard-to-abate 'brown' industries (steel, cement, aviation).",
		],
	},
	"cisi-uk-uae": {
		seriesCode: "CISI UK / UAE",
		title: "CISI Global Wealth & Operations (UK FCA, Dubai DIFC & Abu Dhabi ADGM)",
		regulatoryEdition: "CISI IOC & ICWIM • FCA Consumer Duty/CASS • DFSA/FSRA & UCITS",
		examPattern: "50–100 MCQs • 1–2 Hours • 70% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Ireland UCITS Advantage", formula: "0% US Estate Tax Situs Exposure + 15% US Dividend WHT (vs 30%)", workedExample: "Preferred over US-domiciled ETFs for non-US / UAE / NRI wealth" },
			{ label: "DvP Settlement", formula: "Atomic Simultaneous Delivery of Securities ↔ Final Cash Payment", workedExample: "Eliminates principal / Herstatt settlement risk" },
		],
		statutoryLimits: [
			{ metric: "UAE Common Law Hubs", rule2026: "DIFC (DFSA) & ADGM (FSRA) operate English Common Law courts" },
			{ metric: "FCA Consumer Duty", rule2026: "Principle 12: Deliver Good Outcomes across Products, Fair Value, Understanding & Support" },
		],
		examTraps: [
			"FCA CASS / DFSA Client Money statutory trust accounts ring-fence client cash from broker insolvency creditors.",
		],
	},
	"us-ea-irs": {
		seriesCode: "US EA (IRS)",
		title: "US Enrolled Agent (IRS SEE Parts 1, 2 & 3 — Circular 230 & FBAR)",
		regulatoryEdition: "IRS Special Enrollment Exam • IRC §1091/§179 • Circular 230 & FBAR",
		examPattern: "3 Parts × 100 MCQs • 3.5 Hours Each • Scaled 105/130 Pass • Zero Neg",
		formulas: [
			{ label: "IRS Wash Sale (§1091)", formula: "61-Day Window (±30 Days) → Loss Disallowed Now & Added to New Basis", workedExample: "Holding period tacks onto replacement shares" },
			{ label: "Partner Loss Hurdles", formula: "1. Outside Tax Basis → 2. At-Risk (§465) → 3. Passive (§469) → 4. §461(l)", workedExample: "Excess losses carry forward indefinitely" },
		],
		statutoryLimits: [
			{ metric: "FBAR (FinCEN 114)", rule2026: "Triggered if aggregate foreign accounts exceed $10,000 at ANY time in calendar year" },
			{ metric: "Circular 230 Unlimited Rights", rule2026: "Enrolled Agents (EAs), CPAs & Attorneys hold unlimited IRS practice rights" },
		],
		examTraps: [
			"IRC §179 expensing CANNOT create a business net loss (limited to active taxable income), whereas Bonus Depreciation can.",
		],
	},
	"finra-sie-65": {
		seriesCode: "FINRA SIE / 65",
		title: "FINRA SIE & Series 65 (US Securities & Investment Adviser Law)",
		regulatoryEdition: "FINRA SIE • NASAA Series 65 • Advisers Act 1940 • SIPC & Reg T",
		examPattern: "SIE: 75 MCQs (70% Pass) • Series 65: 130 MCQs (72% Pass) • Zero Neg",
		formulas: [
			{ label: "Investment Adviser ABC Test", formula: "Advice on Securities + Regular Business + Special Compensation", workedExample: "LATE exclusions: Lawyers, Accountants, Teachers, Engineers (incidental)" },
			{ label: "SEC vs State RIA Split", formula: "$110M+ AUM = Mandatory SEC Registration ($100M–$110M Buffer)", workedExample: "Form ADV Part 2A brochure rule: 48 hrs prior OR 5-day free cancel" },
		],
		statutoryLimits: [
			{ metric: "SIPC Protection", rule2026: "Up to $500,000 per customer ($250,000 cash sub-limit) — insolvency ONLY" },
			{ metric: "Reg T & PDT Rule", rule2026: "50% Initial Margin • $25,000 min equity for Pattern Day Traders (4+ trades/5d)" },
		],
		examTraps: [
			"Section 28(e) Soft Dollars cover ONLY research & brokerage execution — never rent, travel, or marketing overhead.",
		],
	},
	"startup-vc-captable": {
		seriesCode: "VC & CAPTABLE",
		title: "Startup Valuation, Cap Tables, CCPS/ESOPs & FEMA FDI Structuring",
		regulatoryEdition: "Indian Startup Deals • CCPS Liquidation Pref, Anti-Dilution & FEMA NDI",
		examPattern: "30 Applied VC/Startup MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Post-Money Ownership", formula: "Post-Money = Pre-Money + New Cash; Investor % = Cash / Post-Money", workedExample: "₹20Cr on ₹80Cr pre = ₹100Cr post → 20% ownership" },
			{ label: "1x Non-Participating Pref", formula: "VC Payout = max(1× Invested Capital, Pro-Rata % × Exit Value)", workedExample: "₹20Cr (20%) on ₹150Cr exit → converts for ₹30Cr" },
		],
		statutoryLimits: [
			{ metric: "FEMA FDI Valuation Floor", rule2026: "Foreign VC issue price ≥ DCF Fair Value (CA/MB) • Form FC-GPR in 30 days" },
			{ metric: "Indian ESOP Dual Tax", rule2026: "Perquisite tax at Exercise (FMV − Strike) + Capital Gains tax at Sale" },
		],
		examTraps: [
			"Pre-money ESOP pool shuffles dilute ONLY existing founders/seed holders, lowering effective pre-money price.",
		],
	},
	"ma-lbo-india": {
		seriesCode: "M&A / LBO",
		title: "India M&A, Private Equity & LBO Deal Execution (SAST, CCI & NCLT)",
		regulatoryEdition: "SEBI SAST 2011 • CCI ₹2,000 Cr DVT • Income Tax §2(1B)/§50B",
		examPattern: "30 Applied M&A/LBO MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "3 LBO Equity IRR Levers", formula: "EBITDA Growth + Debt Paydown (FCF De-leveraging) + Multiple Expansion", workedExample: "De-leveraging alone drives IRR even at flat exit multiples" },
			{ label: "SEBI SAST Open Offer", formula: "≥25% Voting Rights OR Control → Mandatory ≥26% Public Open Offer", workedExample: "Creeping acquisition cap = 5% per FY between 25%–75%" },
		],
		statutoryLimits: [
			{ metric: "CCI Deal Value Threshold", rule2026: "₹2,000 Crore Deal Value + Substantial Business Operations in India (SBOI)" },
			{ metric: "Tax-Neutral Merger (§2(1B))", rule2026: "≥75% in value of target shareholders become shareholders of merged entity" },
		],
		examTraps: [
			"RBI restricts domestic commercial banks from financing domestic equity share buyouts — PE deals use HoldCo NCDs, NBFCs & Credit AIFs.",
		],
	},
	"genai-python-finance": {
		seriesCode: "AI-FINANCE",
		title: "Python, SQL & GenAI for Equity Research, Risk & SEBI-Compliant Advisory",
		regulatoryEdition: "RAG + Deterministic Python • BigQuery SQL • DPDP & SEBI AI Circular",
		examPattern: "30 Applied AI/Quant MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Annualized Volatility (Python)", formula: "daily_returns.std() * np.sqrt(252)", workedExample: "Volatility scales with √T (√252 ≈ 15.8745)" },
			{ label: "Rolling SQL Window", formula: "AVG(close) OVER (PARTITION BY symbol ORDER BY dt ROWS BETWEEN 19 PRECEDING AND CURRENT ROW)", workedExample: "Preserves row-level time-series without collapsing via GROUP BY" },
		],
		statutoryLimits: [
			{ metric: "Zero-Hallucination Pattern", rule2026: "RAG with PDF/table citations + Deterministic Python/SQL for all math" },
			{ metric: "Regulated AI Guardrails", rule2026: "PII masking (PAN/Aadhaar), human approval, engine_version & audit logging" },
		],
		examTraps: [
			"Generic sentiment dictionaries misclassify finance terms ('liability', 'tax', 'falling inflation') — use FinBERT / domain rubrics.",
		],
	},
	"excel-powerbi-cfo": {
		seriesCode: "CFO BI / EXCEL",
		title: "Financial Excel, Power Query, DAX & Automated CFO MIS Dashboards",
		regulatoryEdition: "Modern Excel XIRR/XLOOKUP • Power BI Star Schema • FAST Standards",
		examPattern: "30 Applied BI/Modeling MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Irregular Cash-Flow Return", formula: "=XIRR(cashflows, dates) (Exact calendar-day compounding)", workedExample: "Always use XIRR over IRR for SIPs & PE/VC cash flows" },
			{ label: "Dynamic Ratio DAX Measure", formula: "Gross Margin % = DIVIDE(SUM(Fact[GrossProfit]), SUM(Fact[Revenue]))", workedExample: "Never average row-level % calculated columns" },
		],
		statutoryLimits: [
			{ metric: "FAST Color Standard", rule2026: "Blue = Hardcoded Inputs • Black = Same-Sheet Formulas • Green = Cross-Sheet Links" },
			{ metric: "Power Query ETL", rule2026: "Unpivot wide monthly columns into normalized tall Fact tables for Star Schema" },
		],
		examTraps: [
			"Use Variance Waterfall (Bridge) charts — never 3D pie charts — to explain Budget-to-Actual EBITDA drivers to Boards.",
		],
	},
	"cia-internal-auditor": {
		seriesCode: "CIA® (IIA)",
		title: "Certified Internal Auditor (IIA Global Standards — Parts 1, 2 & 3)",
		regulatoryEdition: "IIA Global Internal Audit Standards • Three Lines Model & QAIP",
		examPattern: "3 Parts (125 / 100 / 100 MCQs) • Scaled 600/750 Pass • Zero Neg",
		formulas: [
			{ label: "Dual Reporting Line", formula: "CAE Reports Functionally → Board/Audit Comm • Administratively → CEO", workedExample: "Protects organizational independence from management" },
			{ label: "Audit Finding (5 Cs)", formula: "Criteria + Condition + Cause + Consequence (Effect) + Corrective Action", workedExample: "Complete, root-cause-driven internal audit observation" },
		],
		statutoryLimits: [
			{ metric: "Objectivity Cooling-Off", rule2026: "Minimum 1-year wait before auditing a prior operational role" },
			{ metric: "QAIP External Assessment", rule2026: "Independent External Quality Assessment at least once every 5 years" },
		],
		examTraps: [
			"Internal Audit is the THIRD Line (independent assurance); Risk & Compliance are the SECOND Line.",
		],
	},
	"bfsi-ops-resilience": {
		seriesCode: "BFSI OPS-RES",
		title: "BFSI Operational Resilience, ISO 31000 ERM & RBI IT Outsourcing (2023)",
		regulatoryEdition: "RBI IT Outsourcing MD 2023 • ISO 22301 BCMS • ISO 31000 ERM",
		examPattern: "30 Applied Resilience MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Recovery Ceiling (ISO 22301)", formula: "Recovery Time Objective (RTO) < Maximum Tolerable Period of Disruption (MTPD)", workedExample: "RTO must always beat MTPD survival threshold" },
			{ label: "ERM Hierarchy", formula: "Risk Capacity > Risk Appetite (Strategic) → Risk Tolerance (Operational Bounds)", workedExample: "Monitored proactively via Leading KRIs" },
		],
		statutoryLimits: [
			{ metric: "RBI Outsourcing Rule", rule2026: "RE & Board retain 100% regulatory accountability; mandatory RE + RBI Right-to-Audit" },
			{ metric: "Exit Strategy", rule2026: "Every material IT/cloud contract requires a tested exit/transition plan" },
		],
		examTraps: [
			"Rising unpatched servers and >5-day suspense backlogs are LEADING KRIs; last year's penalty is a lagging indicator.",
		],
	},
	"step-trust-estate": {
		seriesCode: "STEP® TRUSTS",
		title: "STEP® International Trust & Estate Management (DIFC / ADGM / India)",
		regulatoryEdition: "Common Law Trusts • DIFC/ADGM Foundations • Indian Tax §161/§164",
		examPattern: "Modular Trust & Estate Case Assessments • Zero Negative Marking",
		formulas: [
			{ label: "Three Certainties", formula: "Certainty of Intention + Subject Matter (Property) + Objects (Beneficiaries)", workedExample: "Missing any certainty invalidates an express trust" },
			{ label: "Indian Trust Taxation", formula: "Specific/Determinate (§161): Beneficiary Rate • Discretionary (§164): MMR", workedExample: "Sole testamentary trust for dependent relatives has §164(1) exception" },
		],
		statutoryLimits: [
			{ metric: "Foundation vs Trust", rule2026: "DIFC/ADGM Foundation has separate Legal Personality (orphan corporate body)" },
			{ metric: "UAE Non-Muslim Wills", rule2026: "Register via DIFC Wills Service Centre or ADJD to opt out of Sharia forced heirship" },
		],
		examTraps: [
			"A Letter of Wishes MUST remain legally non-binding — excessive settlor control triggers 'Sham Trust' invalidation.",
		],
	},
	"family-business-csr": {
		seriesCode: "FAMILY & CSR",
		title: "Indian Family Business Governance, Philanthropy (§135 CSR) & SSE",
		regulatoryEdition: "Companies Act §135 CSR • SEBI Social Stock Exchange (ZCZP) • §12AB/§80G",
		examPattern: "30 Applied Governance MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "§135 CSR Mandate", formula: "Net Worth ≥ ₹500Cr OR Turnover ≥ ₹1,000Cr OR Net Profit ≥ ₹5Cr → Spend ≥ 2% Avg 3-Yr PAT", workedExample: "Unspent non-ongoing CSR transfers to Schedule VII fund in 6 months" },
			{ label: "Three-Circle Governance", formula: "Family Council + Shareholder Assembly + Independent Board/Management", workedExample: "Separates family harmony from meritocratic business operations" },
		],
		statutoryLimits: [
			{ metric: "SSE ZCZP Minimum", rule2026: "Zero Coupon Zero Principal listed NPO instruments from ₹1,000" },
			{ metric: "§12AB vs §80G", rule2026: "§12AB exempts NGO income (85% application); §80G gives donors 50% deduction" },
		],
		examTraps: [
			"Below ₹250–₹500 Cr liquid AUM, Multi-Family Offices (MFOs) beat Single Family Offices (SFOs) on cost drag.",
		],
	},
	"securitization-colending": {
		seriesCode: "PTC / CO-LEND",
		title: "Indian Securitization (PTCs / DA) & RBI Co-Lending (CLM 1 & 2)",
		regulatoryEdition: "RBI Securitisation of Standard Assets MD 2021 • RBI Co-Lending Guidelines",
		examPattern: "30 Structured-Credit MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "RBI MRR (Skin-in-the-Game)", formula: "10% Book Value (Maturity >24m) • 5% (Maturity ≤24m or RMBS)", workedExample: "Combined with 3–6 month Minimum Holding Period (MHP)" },
			{ label: "RBI Co-Lending Split", formula: "NBFC Minimum 20% Retention + Bank Up to 80% Funding", workedExample: "Borrower gets single blended interest rate" },
		],
		statutoryLimits: [
			{ metric: "PTC vs Direct Assignment", rule2026: "PTC allows Credit Enhancement (EIS/Cash Collateral); DA PROHIBITS Credit Enhancement" },
			{ metric: "True Sale Opinion", rule2026: "Creates bankruptcy remoteness from originator IBC insolvency" },
		],
		examTraps: [
			"Loss waterfall in PTCs absorbs losses via: Excess Interest Spread (EIS) → Equity Tranche → External Cash Collateral.",
		],
	},
	"credit-rating-analysis": {
		seriesCode: "CREDIT RATING",
		title: "Corporate & Sovereign Credit Rating Analysis (CRISIL / ICRA / S&P Style)",
		regulatoryEdition: "SEBI CRA (CE) vs (SO) Norms • FFO/Debt, Liquidity & Structural Subordination",
		examPattern: "30 Applied Credit MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Investment Grade Floor", formula: "BBB− (S&P/CRISIL/ICRA) / Baa3 (Moody's); BB+ & below = High Yield", workedExample: "BBB− → BB+ downgrade = 'Fallen Angel'" },
			{ label: "FFO / Total Debt", formula: "(Operating Cash Flow before Working Capital) / Adjusted Total Debt", workedExample: "Captures cash interest & cash tax drag missed by EBITDA" },
		],
		statutoryLimits: [
			{ metric: "SEBI (CE) vs (SO)", rule2026: "(CE) = Explicit Parent Guarantee (+ standalone rating disclosed) • (SO) = Bankruptcy-remote PTC" },
			{ metric: "HoldCo Notching", rule2026: "Unsecured HoldCo debt notched 1–2 notches below OpCo due to Structural Subordination" },
		],
		examTraps: [
			"Even solvent corporates default when 12-month Liquidity Sources (Cash + Committed Lines + FFO) < Debt Maturities.",
		],
	},
	"sg-mas-cmfas": {
		seriesCode: "MAS CMFAS / VCC",
		title: "Singapore MAS CMFAS, Variable Capital Companies (VCCs) & 13O/13U",
		regulatoryEdition: "MAS SFA / FAA • VCC Act • Section 13O/13U Family Office & STRO AML",
		examPattern: "Modular CMFAS / APAC Wealth MCQs • 75% Pass • Zero Negative Marking",
		formulas: [
			{ label: "MAS 13O vs 13U SFO AUM", formula: "Section 13O: Min S$20M AUM • Section 13U: Min S$50M AUM", workedExample: "Plus local investment professionals, tiered spend & 10% local deployment" },
			{ label: "Singapore AI Criteria", formula: "Net Assets > S$2M (S$1M Home Cap) OR Fin Assets > S$1M OR Income ≥ S$300k", workedExample: "Requires explicit client OPT-IN under SFA" },
		],
		statutoryLimits: [
			{ metric: "Umbrella VCC", rule2026: "Statutory asset/liability ring-fencing across sub-funds + flexible NAV redemptions" },
			{ metric: "STRO & MAS BSC", rule2026: "STRs filed with STRO (SONAR) • FAA Balanced Scorecard links variable pay to compliance" },
		],
		examTraps: [
			"Singapore funds investing in India must maintain real commercial substance to pass MLI PPT / Indian GAAR.",
		],
	},
	"commodity-hedging": {
		seriesCode: "COMM-HEDGE",
		title: "Corporate Commodity Hedging (MCX / LME / IIBX Bullion & Energy)",
		regulatoryEdition: "MCX/LME/IIBX • Gold Metal Loans • Crack Spreads & Ind AS 109 Hedge Accounting",
		examPattern: "30 Applied Hedging MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Commodity Basis", formula: "Basis = Spot Price − Futures Price", workedExample: "Hedging replaces flat-price risk with smaller Basis Risk" },
			{ label: "3:2:1 Crack Spread", formula: "Buy 3 Crude Futures vs Sell 2 Gasoline + 1 Diesel Futures", workedExample: "Locks in petroleum refinery Gross Refining Margin (GRM)" },
		],
		statutoryLimits: [
			{ metric: "Ind AS 109 Cash Flow Hedge", rule2026: "Effective MTM parked in OCI (Cash Flow Hedge Reserve) until inventory hits COGS" },
			{ metric: "RBI Overseas Hedging", rule2026: "Permitted strictly for genuine direct/indirect commercial exposure (no speculation)" },
		],
		examTraps: [
			"Jewelers use Gold Metal Loans (borrowing in grams at 3%–4%) to naturally match inventory price risk upon retail sale.",
		],
	},
	"agri-enwr-finance": {
		seriesCode: "AGRI / e-NWR",
		title: "Agri-Finance, WDRA e-NWR Warehouse Receipt Lending & FPO Credit",
		regulatoryEdition: "WDRA Act 2007 • NERL/CCRL e-NWR • RBI Agriculture PSL & NABSanrakshan",
		examPattern: "30 Applied Agri-Credit MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "RBI e-NWR PSL Cap", formula: "Pledge Loans against NWR/e-NWR qualify as Agriculture PSL up to ₹75 Lakh / borrower", workedExample: "Prevents post-harvest distress selling by farmers" },
			{ label: "FPO Credit Guarantee", formula: "NABARD / SFAC covers 75%–85% of collateral-free credit up to ₹2 Crore / FPO", workedExample: "Unlocks bank working capital for farmer collectives" },
		],
		statutoryLimits: [
			{ metric: "Loan Tenor vs Shelf-Life", rule2026: "Set maturity 30–60 days BEFORE certified commodity shelf-life expiry" },
			{ metric: "Scale of Finance", rule2026: "Fixed district-wise annually by DLTC (Collector / Lead Bank / NABARD)" },
		],
		examTraps: [
			"Electronic e-NWRs via NERL/CCRL eliminate duplicate-pledge fraud and require daily MTM margin-call enforcement.",
		],
	},
	"vda-rwa-india": {
		seriesCode: "VDA & RWA",
		title: "India VDA Taxation (§115BBH/§194S), FIU-IND Travel Rule & RWA Tokenization",
		regulatoryEdition: "Income-tax Act §115BBH/§194S • PMLA VASP Rules • FATF Rec 16 & RWA",
		examPattern: "30 Applied Compliance MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "VDA Tax (§115BBH)", formula: "Flat 30% Tax (+ Surcharge & Cess) • ONLY Acquisition Cost Deductible", workedExample: "ZERO set-off of VDA losses against VDA gains or other income; ZERO carry-forward" },
			{ label: "VDA TDS (§194S)", formula: "1% TDS above ₹50,000/FY (Specified Ind/HUF) or ₹10,000/FY (Others)", workedExample: "Applies on every qualifying transfer including crypto-to-crypto swaps" },
		],
		statutoryLimits: [
			{ metric: "FIU-IND VASP Mandate", rule2026: "Mandatory FIU-IND registration, KYC/EDD, STRs & 5-year PMLA retention" },
			{ metric: "FATF Rec 16 Travel Rule", rule2026: "Transmit verified originator & beneficiary identity between regulated VASPs" },
		],
		examTraps: [
			"Institutional RWA tokenization (Project Guardian/BUIDL) brings 24×7 atomic DvP settlement inside regulated securities law.",
		],
	},
	"behavioral-finance-india": {
		seriesCode: "BEHAV-FIN",
		title: "Applied Behavioral Finance & HNI Client Coaching (Indian Advisors)",
		regulatoryEdition: "Prospect Theory • Behavior Gap • Anchoring, Framing & IPS Pre-Commitment",
		examPattern: "30 Applied Advisory MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Loss Aversion Ratio", formula: "Pain of ₹1L Loss ≈ 2.0× to 2.5× Pleasure of ₹1L Gain (Kahneman-Tversky)", workedExample: "Drives panic SIP stoppages during 15% market corrections" },
			{ label: "Behavior Gap", formula: "Fund Point-to-Point CAGR − Investor Dollar-Weighted XIRR (typically 2%–4% drag)", workedExample: "Caused by Recency Bias (chasing hot funds) & panic redemptions" },
		],
		statutoryLimits: [
			{ metric: "Positive Mental Accounting", rule2026: "Label separate goal buckets ('2036 College', '2042 Retirement') to protect compounding" },
			{ metric: "Emotional Inoculation", rule2026: "Sign IPS drawdown & rebalancing rules DURING calm markets, not mid-crash" },
		],
		examTraps: [
			"Counter Anchoring Bias ('waiting to break even') by asking: 'If you held this cash today, would you buy this stock?'",
		],
	},
	"scale-wealth-practice": {
		seriesCode: "SCALE-100CR",
		title: "Building & Scaling a ₹100 Cr+ Indian MFD / RIA Wealth Practice",
		regulatoryEdition: "AUM Unit Economics • 80/20 Segmentation • Book Valuation & Tech Automation",
		examPattern: "30 Practice-Management MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Recurring Trail Annuity", formula: "₹100 Cr Equity AUM × 0.75% Net Trail = ₹75 Lakh / Year (₹6.25L/mo)", workedExample: "Compounds automatically via net SIP inflows + market growth" },
			{ label: "10-Yr SIP Multiplier", formula: "₹50L/mo Net SIP × 120 Months = ₹60 Cr Pure Principal (~₹110+ Cr @ 12%)", workedExample: "Granular SIP books command 3%–5% AUM valuation multiples" },
		],
		statutoryLimits: [
			{ metric: "80/20 Segmentation", rule2026: "Tier-A (top 20%): Quarterly bespoke • Tier-B: Semi-annual • Tier-C: Digital scale" },
			{ metric: "Book Valuation Drivers", rule2026: "Sticky equity/SIP mix, low top-5 concentration, clean compliance & CRM trails" },
		],
		examTraps: [
			"Automating CKYC/e-Sign, CAS/MFCentral aggregation & quarterly review packs unlocks 15+ advisor hours/week.",
		],
	},
	"islamic-finance-ifq": {
		seriesCode: "ISLAMIC / IFQ",
		title: "Islamic Finance & Sukuk Structuring (CISI IFQ / AAOIFI)",
		regulatoryEdition: "AAOIFI Shariah Standards • Murabaha, Ijara, Mudaraba, Musharaka & Sukuk",
		examPattern: "100 MCQs • 2 Hours • 70% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Core Shariah Prohibitions", formula: "No Riba (Interest) • No Gharar (Excess Uncertainty) • No Maysir (Gambling)", workedExample: "Requires real-asset backing & transparent risk-sharing" },
			{ label: "AAOIFI Equity Screening", formula: "Interest-Bearing Debt < 30%–33% MCap • Non-Permissible Revenue < 5%", workedExample: "Impure dividend portion purified via charity donation" },
		],
		statutoryLimits: [
			{ metric: "Mudaraba vs Musharaka Loss", rule2026: "Mudaraba: 100% loss on Rab-ul-Maal • Musharaka: Loss strictly by capital ratio" },
			{ metric: "Sukuk vs Bond", rule2026: "Sukuk = undivided beneficial ownership in asset/usufruct (not a pure debt IOU)" },
		],
		examTraps: [
			"Takaful pools voluntary Tabarru donations for mutual risk-sharing rather than commercial risk transfer.",
		],
	},
	"gift-aviation-shipping": {
		seriesCode: "GIFT LEASING",
		title: "GIFT City Aircraft & Ship Leasing Finance (IFSCA)",
		regulatoryEdition: "IFSCA Leasing Regs • Cape Town IBC Carve-Out (Oct 2023) & §80LA",
		examPattern: "30 Applied Leasing MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Dry vs Wet Lease (ACMI)", formula: "Dry = Aircraft Only (Airline runs AOC) • Wet (ACMI) = Aircraft + Crew + Maint + Ins", workedExample: "Shipping equivalent of Dry Lease = Bareboat (Demise) Charter" },
			{ label: "GIFT IFSC Tax Arbitrage", formula: "10-Yr 100% §80LA Tax Holiday + Zero Lease GST + Foreign Lender WHT Exemption", workedExample: "Onshores aircraft/ship SPVs competing with Ireland & Singapore" },
		],
		statutoryLimits: [
			{ metric: "Cape Town IBC Carve-Out", rule2026: "Oct 2023 MCA notification exempts aircraft/engines from IBC §14 moratorium (60d repossession)" },
			{ metric: "Maintenance Reserves", rule2026: "Flight-hour/cycle supplemental rent protects lessor residual asset value" },
		],
		examTraps: [
			"In an Operating Lease, the Lessor (SPV) bears Residual Value and re-marketing risk at lease expiry.",
		],
	},
	"arc-distressed-debt": {
		seriesCode: "ARC / STRESSED",
		title: "Asset Reconstruction (ARCs), Security Receipts & Distressed Debt",
		regulatoryEdition: "RBI ARC Master Directions 2022–2026 • NARCL 15:85 & Swiss Challenge",
		examPattern: "30 Applied Distressed-Debt MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "ARC SR Skin-in-the-Game", formula: "ARC holds max(15% of Transferor SRs, 2.5% of Total SRs Issued)", workedExample: "NARCL uses 15% cash + 85% GoI-guaranteed SRs" },
			{ label: "SR Recovery Ratings", formula: "RR1+ (>150%) • RR1 (100–150%) • RR2 (75–100%) • RR3 (50–75%) • RR5 (0–25%)", workedExample: "Mandatory periodic CRA recovery rating for Security Receipts" },
		],
		statutoryLimits: [
			{ metric: "RBI ARC Minimum NOF", rule2026: "₹300 Crore by March 2026 (≥₹1,000 Cr NOF permits IBC Resolution Applicant role)" },
			{ metric: "Swiss Challenge ROFR", rule2026: "Anchor bidder gets Right of First Refusal to match highest counter-bid" },
		],
		examTraps: [
			"The 'Fulcrum Security' sits at the exact EV waterfall breakpoint and converts into controlling post-restructuring equity.",
		],
	},
	"rbi-mfi-sfb": {
		seriesCode: "RBI MFI / SFB",
		title: "RBI Microfinance (NBFC-MFI), Small Finance Banks & UCB Governance",
		regulatoryEdition: "RBI Microfinance MD 2022 • MFIN/Sa-Dhan SRO • SFB & UCB 4-Tier Norms",
		examPattern: "30 Applied Regulatory MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Microfinance Definition", formula: "Collateral-Free Loan • Household Income ≤ ₹3,00,000 • Max 50% Total FOIR", workedExample: "50% FOIR includes ALL MFI + non-MFI loans across ALL lenders" },
			{ label: "SFB Lending Mandates", formula: "75% ANBC Priority Sector Lending + ≥50% Portfolio in Loans ≤ ₹25 Lakh", workedExample: "Plus 15% minimum CRAR for Small Finance Banks" },
		],
		statutoryLimits: [
			{ metric: "NBFC-MFI Qualifying Floor", rule2026: "≥75% Qualifying Microfinance Assets (down from 85%) + Board pricing & KFS" },
			{ metric: "UCB 4-Tier CRAR", rule2026: "Tier 1 (≤₹100Cr): 9% CRAR • Tiers 2–4 (>₹100Cr to >₹10,000Cr): 12% CRAR" },
		],
		examTraps: [
			"MFIN/Sa-Dhan SRO guardrails cap concurrent MFI lenders at 3 and total borrower MFI debt at ₹2 lakh.",
		],
	},
	"muni-bonds-vgf": {
		seriesCode: "MUNI & VGF",
		title: "Municipal Bonds (SEBI ILMDS), SDLs, VGF & Public Finance",
		regulatoryEdition: "SEBI ILMDS • AMRUT Incentive • RBI SDLs • DEA VGF & NIIF",
		examPattern: "30 Public-Finance MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Municipal AA/AA+ Structure", formula: "Property-Tax Escrow → Interest Payment A/c (IPA) + Sinking Fund (SFA) + 1–2 Yr DSRA", workedExample: "Monitored by SEBI-registered Debenture Trustee" },
			{ label: "DEA VGF Grant Caps", formula: "Economic Infra: Up to 20% TPC (+20% State) • Social Infra: Up to 30%–40% Central VGF", workedExample: "Bridges commercial viability gap for PPP projects" },
		],
		statutoryLimits: [
			{ metric: "State Development Loans (SDLs)", rule2026: "100% SLR eligible, RBI-managed servicing, ~25–50 bps spread over G-Secs" },
			{ metric: "NIIF Ownership", rule2026: "49% Government of India + 51% domestic & global institutional/SWF investors" },
		],
		examTraps: [
			"MoHUA AMRUT grants (~₹13 Cr per ₹100 Cr issued) subsidize effective borrowing costs for bond-issuing ULBs.",
		],
	},
	"saas-fintech-val": {
		seriesCode: "SAAS / FINTECH",
		title: "SaaS, FinTech & Consumer-Tech Unit Economics Valuation Lab",
		regulatoryEdition: "ARR/NRR • Rule of 40 • GM-Adjusted CAC Payback • Take-Rate & Magic Number",
		examPattern: "30 Applied Valuation MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Net Revenue Retention (NRR)", formula: "(Starting ARR + Expansion − Contraction − Churn) / Starting ARR", workedExample: "(100 + 24 − 8) / 100 = 116% (Negative Net Churn)" },
			{ label: "Rule of 40", formula: "YoY Revenue Growth (%) + FCF / EBITDA Margin (%) ≥ 40%", workedExample: "28% Growth + 17% FCF Margin = 45% (Premium EV/ARR)" },
			{ label: "GM-Adjusted CAC Payback", formula: "CAC / (Monthly ARPA × Gross Margin %)", workedExample: "₹6L / (₹50k × 80%) = 15 months payback" },
		],
		statutoryLimits: [
			{ metric: "SaaS Magic Number", rule2026: "(Net New ARR × 4) / Prior-Qtr S&M > 0.75 signals efficient go-to-market" },
			{ metric: "GMV vs Take Rate", rule2026: "Never value on EV/GMV alone — value on EV/Gross Profit (GMV × Net Take Rate)" },
		],
		examTraps: [
			"Flattening or 'smiling' cohort retention curves are the clearest quantitative proof of durable Product-Market Fit.",
		],
	},
	"pharma-hospital-val": {
		seriesCode: "PHARMA / HOSP",
		title: "Indian Pharma, Hospitals & Specialty Chemicals Equity Research Lab",
		regulatoryEdition: "USFDA ANDA / Para IV • Hospital ARPOB / ALOS • Specialty Chem CapEx ROIC",
		examPattern: "30 Sector-Research MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Hospital ARPOB Driver", formula: "ARPOB ↑ via High-Acuity Quaternary Case-Mix + SHORTER ALOS", workedExample: "Procedure fees cluster on Days 1–2 → shorter ALOS boosts bed ROCE" },
			{ label: "Chem CapEx Cash Return", formula: "Peak EBITDA = CapEx × Asset Turnover × EBITDA Margin", workedExample: "₹400Cr × 1.5x × 22% = ₹132Cr (33% gross return)" },
		],
		statutoryLimits: [
			{ metric: "USFDA Plant Status", rule2026: "NAI (Clean) • VAI (Minor, approvals continue) • OAI (Blocks new ANDAs)" },
			{ metric: "Para IV 180-Day Exclusivity", rule2026: "Separate finite Para IV windfall EBITDA from recurring base business in SOTP" },
		],
		examTraps: [
			"Brownfield hospital towers break even in 12–18 months (vs 3–4 years for Greenfield) by leveraging existing land & clinicians.",
		],
	},
	"expat-mobility-comp": {
		seriesCode: "EXPAT / COMP",
		title: "Global Mobility, Expat Tax (SSAs), Labour Codes & CXO Compensation",
		regulatoryEdition: "EPFO SSAs (CoC) • Tax Equalization • Code on Wages 50% • Gratuity & RSUs",
		examPattern: "30 Applied Mobility/Comp MCQs • 70% Pass • FintekPro Verified Certificate",
		formulas: [
			{ label: "Gratuity Formula (§10(10))", formula: "(15 / 26) × Last Drawn (Basic + DA) × Completed Years (5-Yr Vest; ₹20L Tax-Free)", workedExample: "New Labour Code 50% wage floor increases Gratuity provisions" },
			{ label: "Cross-Border RSU Sourcing", formula: "Apportion Grant-to-Vest Gain by Workdays per Country + DTAA Foreign Tax Credit", workedExample: "Prevents double taxation on trailing multi-country equity awards" },
		],
		statutoryLimits: [
			{ metric: "SSA Certificate of Coverage", rule2026: "EPFO CoC exempts seconded Indian employees from host-country social security" },
			{ metric: "Phantom Stock / SARs", rule2026: "Cash-settled equity-linked CXO upside with ZERO promoter equity dilution" },
		],
		examTraps: [
			"Tax Equalization leaves expats paying 'Hypothetical Home Tax' while the employer absorbs excess host-country tax.",
		],
	},
	"iibf-jaiib-afm": {
		seriesCode: "JAIIB P3: AFM",
		title: "JAIIB Paper 3 — Accounting & Financial Management (AFM Numericals)",
		regulatoryEdition: "IIBF Revised JAIIB AFM • WDV/SLM, BRS, Ratios & Bond Math",
		examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Negative Marking",
		formulas: [
			{ label: "WDV Depreciation", formula: "Year-t Depr = Rate × Opening WDV; Ending WDV = Cost × (1 − r)^t", workedExample: "₹10L @ 20% WDV → Yr 2 Depr ₹1.60L, Ending WDV ₹6.40L" },
			{ label: "Quick (Acid-Test) Ratio", formula: "(Current Assets − Inventory − Prepaid Expenses) / Current Liabilities", workedExample: "(120 − 40 − 5) / 50 = 1.50x" },
			{ label: "BRS Favorable Cash Book", formula: "Passbook = Cash Book + Issued-Not-Presented − Bank Charges", workedExample: "₹85k + ₹20k − ₹1.5k = ₹1,03,500" },
		],
		statutoryLimits: [
			{ metric: "Discount Bond Rule", rule2026: "Price < Par ⇒ YTM > Current Yield > Coupon Rate" },
			{ metric: "DSCR Add-Back", rule2026: "Add back non-cash Depreciation to PAT + Term Interest" },
		],
		examTraps: [
			"Always deduct BOTH Inventory AND Prepaid Expenses when computing Quick Assets.",
		],
	},
	"iibf-caiib-bfm": {
		seriesCode: "CAIIB P2: BFM",
		title: "CAIIB Paper 2 — Bank Financial Management (BFM Numericals)",
		regulatoryEdition: "IIBF CAIIB BFM • Forex TT Rates, Basel III RWA & ALM NII Gap",
		examPattern: "100 MCQs • 2 Hours • 50% Pass • Zero Negative Marking",
		formulas: [
			{ label: "Forex TT Buying Rate", formula: "Interbank Bid × (1 − Exchange Margin %) ['Buy Low, Sell High']", workedExample: "Bid 84.20 − 0.10% margin = ₹84.1158" },
			{ label: "ALM NII Sensitivity", formula: "ΔNII = (Rate-Sensitive Assets − Rate-Sensitive Liabilities) × Δr", workedExample: "Gap +₹1,200Cr × +1% = +₹12Cr NII" },
			{ label: "Basel III CRAR", formula: "(CET1 + AT1 + Tier-2 Capital) / Total RWA ≥ 11.5% (with 2.5% CCB)", workedExample: "₹1,200Cr / ₹10,000Cr = 12.0% CRAR" },
		],
		statutoryLimits: [
			{ metric: "Doubtful Secured Provision", rule2026: "D1 (≤1 yr): 25% • D2 (1–3 yrs): 40% • D3 (>3 yrs): 100%" },
			{ metric: "Expected Loss (Risk)", rule2026: "EL = PD × LGD × EAD (Provisions cover EL; Capital covers UL)" },
		],
		examTraps: [
			"For Forex Selling (Importer), ALWAYS add margin to Interbank Ask; for Buying (Exporter), subtract margin from Interbank Bid.",
		],
	},
	"student-ib-valuation-prep": {
		seriesCode: "IB & VALUATION",
		title: "Investment Banking, DCF/WACC, LBO & Big 4 Placement Cheat Sheet",
		regulatoryEdition: "FintekPro Campus Placements • 3-Statement, EV Bridge, M&A & QoE",
		examPattern: "30 Interview-Grade MCQs • Zero Negative Marking • Verifiable Certificate",
		formulas: [
			{ label: "Enterprise Value Bridge", formula: "EV = Market Cap + Total Debt + Preferred Stock + NCI − Cash & Equivalents", workedExample: "₹500Cr + ₹120Cr + ₹20Cr − ₹40Cr = ₹600Cr EV" },
			{ label: "Unlevered Free Cash Flow (FCFF)", formula: "EBIT(1 − t) + D&A − CapEx − ΔNWC", workedExample: "₹100Cr(0.75) + ₹15Cr − ₹20Cr − ₹5Cr = ₹65Cr" },
			{ label: "Depreciation Tax Shield", formula: "+₹10Cr Depreciation @ 25% Tax → Net Income −₹7.5Cr, Ending Cash +₹2.5Cr", workedExample: "Cash Shield = D × t = ₹10Cr × 25% = +₹2.5Cr" },
		],
		statutoryLimits: [
			{ metric: "All-Stock M&A Accretion Rule", rule2026: "Zero-synergy all-stock deal is EPS-accretive when Acquirer P/E > Target Offer P/E" },
			{ metric: "Ind AS 116 Lease Impact", rule2026: "Increases EBITDA (rent shifts below EBITDA to D&A + Interest) & increases Lease Debt" },
		],
		examTraps: [
			"NEVER value Banks/NBFCs with EV/EBITDA — debt is raw material; always use P/B, P/ABV, NIM, RoA & RoE.",
		],
	},
	"govt-sbi-ibps-po": {
		seriesCode: "SBI / IBPS PO",
		title: "SBI/IBPS PO, NABARD Grade A & LIC AAO Banking Awareness Sheet",
		regulatoryEdition: "RBI Monetary Policy, PSL, IRACP NPA, DICGC & Insurance Act",
		examPattern: "Timed CBT Mocks • −0.25 Negative Marking • Exam-Grade Speed Drills",
		formulas: [
			{ label: "LAF Corridor (Floor → Policy → Ceiling)", formula: "SDF (Floor, no collateral) < Repo Rate < MSF / Bank Rate (Ceiling)", workedExample: "SDF = Repo − 25 bps; MSF = Repo + 25 bps" },
			{ label: "Effective KCC Crop Loan Rate", formula: "7% Concessional Rate − 3% Prompt Repayment Incentive = 4% p.a.", workedExample: "Applies to short-term crop loans up to ₹3 lakh" },
		],
		statutoryLimits: [
			{ metric: "Priority Sector Lending (PSL)", rule2026: "40% of ANBC/CEOBE for Domestic Commercial Banks (75% for RRBs/SFBs)" },
			{ metric: "DICGC Deposit Insurance", rule2026: "₹5,00,000 per depositor per bank (Principal + Interest combined)" },
			{ metric: "NPA & Section 45 Insurance", rule2026: "Term Loan NPA > 90 days overdue; Life Policy Indisputability = 3 years; IRDAI Solvency ≥ 1.50" },
		],
		examTraps: [
			"CRR earns ZERO interest with RBI (Sec 42 RBI Act); SLR is held by the bank itself in cash/gold/G-Secs (Sec 24 BR Act).",
		],
	},
	"student-ca-inter-fm-tax": {
		seriesCode: "CA / CS / CMA",
		title: "CA Inter FM, Budget 2026 Tax, SEBI LODR & CMA Costing Sheet",
		regulatoryEdition: "ICAI / ICSI / ICMAI Aligned • Leverage, WACC, Capital Gains & Variances",
		examPattern: "Applied Numerical & Law MCQs • Zero Negative Marking • Verifiable Certificate",
		formulas: [
			{ label: "Degree of Combined Leverage", formula: "DCL = DOL × DFL = %ΔEPS / %ΔSales", workedExample: "DOL 2.5 × DFL 1.6 = DCL 4.0 → +10% sales = +40% EPS" },
			{ label: "Cash Conversion Cycle (CCC)", formula: "DIO + DSO − DPO", workedExample: "65 + 40 − 30 = 75 days" },
			{ label: "Material Variances", formula: "MPV = (SP − AP) × AQ; MUV = (SQ − AQ) × SP", workedExample: "(100−95)×420 = ₹2,100 (F); (400−420)×100 = ₹2,000 (A)" },
		],
		statutoryLimits: [
			{ metric: "Budget 2026 Listed Equity Tax", rule2026: "STCG (§111A): 20% • LTCG (§112A): 12.5% above ₹1.25L exemption" },
			{ metric: "CSR (§135) & SAST Takeover", rule2026: "CSR: Net Worth ≥ ₹500Cr OR Turnover ≥ ₹1,000Cr OR NP ≥ ₹5Cr • Open Offer: ≥ 25% triggers 26%" },
		],
		examTraps: [
			"Under GST Reverse Charge Mechanism (RCM), tax liability MUST be paid in cash — ITC ledger cannot be used to pay RCM.",
		],
	},
	"student-excel-sql-finance": {
		seriesCode: "EXCEL / SQL / PY",
		title: "Excel Financial Modeling, SQL Window Functions & Python Quant Sheet",
		regulatoryEdition: "FintekPro Analytics Toolkit • XIRR, LAG(), Star Schema & Backtesting",
		examPattern: "Applied Technical MCQs • Zero Negative Marking • LinkedIn Certificate",
		formulas: [
			{ label: "Annualized Volatility (Python)", formula: "r.std() * np.sqrt(252)", workedExample: "Daily std 1.0% × √252 ≈ 15.87% p.a." },
			{ label: "Maximum Drawdown (Pandas)", formula: "(equity_curve / equity_curve.cummax() - 1).min()", workedExample: "Peak 150 → Trough 120 = −20.0% Max DD" },
			{ label: "Portfolio Variance (NumPy)", formula: "w.T @ Sigma @ w", workedExample: "Quadratic form capturing asset variances + covariances" },
		],
		statutoryLimits: [
			{ metric: "Wall Street Color Standard", rule2026: "Blue = Hardcoded Inputs • Black = Same-Sheet Formulas • Green = Cross-Sheet Links" },
			{ metric: "Backtesting Hygiene", rule2026: "Always `.shift(1)` signals to avoid Look-Ahead Bias; use point-in-time lists to avoid Survivorship Bias" },
		],
		examTraps: [
			"Use XIRR (not IRR) for irregular cash-flow dates, and filter raw rows in SQL `WHERE` before filtering aggregates in `HAVING`.",
		],
	},
	"student-upi-aa-fintech": {
		seriesCode: "FINTECH & UPI",
		title: "India Stack, UPI/NPCI Rails, Account Aggregator & RBI PA Cheat Sheet",
		regulatoryEdition: "NPCI / Sahamati / RBI PA-PG & Digital Lending Guidelines",
		examPattern: "Product & Architecture MCQs • Zero Negative Marking • LinkedIn Certificate",
		formulas: [
			{ label: "UPI 4-Party Rail", formula: "User → TPAP (App UX) → PSP Bank → NPCI UPI Switch → Issuer/Acquirer Bank", workedExample: "TPAPs never connect directly to NPCI; they route via sponsor PSP Banks" },
			{ label: "Account Aggregator Flow", formula: "FIP (Bank/Data Holder) → Encrypted via Data-Blind NBFC-AA → FIU (Lender/RIA)", workedExample: "Explicit user consent artifact; AA cannot decrypt payloads" },
		],
		statutoryLimits: [
			{ metric: "RBI PA Escrow & Net Worth", rule2026: "Merchant funds strictly in bank Escrow account; ₹25 Cr ongoing net worth for non-bank PAs" },
			{ metric: "RBI Digital Lending Norms", rule2026: "Direct RE-to-borrower disbursal (zero LSP pool accounts) + mandatory KFS with all-in APR" },
		],
		examTraps: [
			"UPI Lite offloads small-ticket payments from core bank CBS switches for near-zero failure rates; CoFT replaces stored 16-digit PANs with merchant tokens.",
		],
	},
	"student-first-salary-tax": {
		seriesCode: "MONEY & IPO 101",
		title: "First Salary Tax, SIP Compounding & Indian IPO DRHP Red-Flag Sheet",
		regulatoryEdition: "Budget 2025/2026 New Tax Regime (§115BAC) & SEBI ICDR IPO Rules",
		examPattern: "Starter Certification • ₹99 Pass • Verifiable LinkedIn Certificate",
		formulas: [
			{ label: "Rule of 72 (Compounding)", formula: "Years to Double ≈ 72 / Annual Return %", workedExample: "At 12% equity CAGR, wealth doubles every ~6 years (10-yr head start ≈ 3.1x wealth)" },
			{ label: "CTC vs In-Hand Gap", formula: "In-Hand = Gross − Employee EPF − Professional Tax − TDS (Excludes Employer EPF/Gratuity/Variable)", workedExample: "₹12L CTC often yields ~₹80k–₹85k/month net credit" },
		],
		statutoryLimits: [
			{ metric: "New Tax Regime (§115BAC)", rule2026: "₹75,000 Standard Deduction + §87A rebate up to ₹12L taxable (₹12.75L gross salary effectively ₹0 tax)" },
			{ metric: "SEBI Mainboard IPO Retail", rule2026: "RII cap ₹2,00,000 • Oversubscribed = 1-lot lottery • Anchor Lock-in: 50% 30d / 50% 90d" },
		],
		examTraps: [
			"A 100% OFS IPO brings ZERO cash into the company; and paying only Credit Card 'Minimum Due' triggers 36%–45% p.a. compounding interest + kills grace period.",
		],
	},
	"school-cbse-accountancy-eco": {
		seriesCode: "CBSE / ICSE 11–12",
		title: "CBSE / ICSE Accountancy, Macroeconomics & Applied Math (241) Sheet",
		regulatoryEdition: "NCERT / CISCE Aligned • Cash Flow (AS 3), Ratios, BoP & Sinking Funds",
		examPattern: "Board-Ready Concept & Numerical MCQs • Zero Negative Marking • Certificate",
		formulas: [
			{ label: "Quick (Acid-Test) Ratio", formula: "(Current Assets − Inventory − Prepaid Expenses) / Current Liabilities", workedExample: "(₹6L − ₹1.8L − ₹0.2L) / ₹2.5L = 1.6 : 1" },
			{ label: "Money Multiplier & Primary Deficit", formula: "Multiplier = 1 / LRR • Primary Deficit = Fiscal Deficit − Interest Payments", workedExample: "LRR 20% → 5x deposits • ₹16L Cr − ₹11L Cr = ₹5L Cr" },
			{ label: "Perpetuity & CAGR (Applied Math 241)", formula: "PV = R / i • CAGR = (FV / PV)^(1/n) − 1", workedExample: "₹1.2L / 8% = ₹15L endowment • (1.44)^(1/2) − 1 = 20%" },
		],
		statutoryLimits: [
			{ metric: "Securities Premium (§52(2))", rule2026: "Only for Bonus Shares, Preliminary Expenses, Redemption Premium, or Buy-back — NEVER cash dividend" },
			{ metric: "Flat vs Reducing EMI", rule2026: "10% Flat Rate charges interest on full original principal (~1.8x effective APR vs Reducing Balance)" },
		],
		examTraps: [
			"For non-financial companies in AS 3 Cash Flow: Dividend Paid = Financing; Interest/Dividend Received = Investing.",
		],
	},
	"cuet-ug-accountancy-bst": {
		seriesCode: "CUET-UG COMMERCE",
		title: "CUET-UG Accountancy, Business Studies & Economics Formula Sheet",
		regulatoryEdition: "NTA CUET-UG Pattern (+5 / −1 → −0.20 Neg) • SRCC / DU Target Drills",
		examPattern: "Timed CBT Simulator • −0.20 Negative Marking • High-Speed Accuracy",
		formulas: [
			{ label: "Capital Reserve on Share Reissue", formula: "Forfeited Amount Credited − Discount Allowed on Reissue", workedExample: "(100 × ₹7) − (100 × ₹2) = ₹500 to Capital Reserve" },
			{ label: "Real GDP & Keynesian Multiplier", formula: "Real GDP = (Nominal / Deflator) × 100 • k = 1 / (1 − MPC)", workedExample: "(330/110)×100 = 300 • MPC 0.75 → k = 4" },
		],
		statutoryLimits: [
			{ metric: "Partnership Dissolution (§48)", rule2026: "Order: Outside Debts → Partners' Loans → Partners' Capitals → Residue in PSR" },
			{ metric: "Treasury Bills (RBI / GoI)", rule2026: "Zero-coupon sovereign money-market instruments in 91-day, 182-day & 364-day tenors" },
		],
		examTraps: [
			"Goodwill brought by an incoming partner is ALWAYS credited in the Sacrificing Ratio (Old − New), and RBI SELLS G-Secs via OMO to fight inflation.",
		],
	},
	"btech-quant-probability": {
		seriesCode: "B.TECH QUANT",
		title: "Quant, Probability, Kelly Criterion & Stochastic Linear Algebra Sheet",
		regulatoryEdition: "IIT / NIT / BITS Quant & Strats Interviews • WorldQuant / GS / JPM",
		examPattern: "Interview-Grade Quant MCQs • Zero Negative Marking • Verifiable Certificate",
		formulas: [
			{ label: "Expected Tosses for Consecutive HH vs HT", formula: "E[HH] = 6 tosses • E[HT] = 4 tosses (Fair Coin)", workedExample: "E = 0.5(1+E) + 0.25(2+E) + 0.25(2) → E = 6" },
			{ label: "Full Kelly (1:1 Odds) & Max Uniform(0,1)", formula: "f* = p − q • E[max(U₁..Uₙ)] = n / (n + 1)", workedExample: "p=0.60 → f* = 20% (Half-Kelly = 10%)" },
			{ label: "Itô's Lemma Volatility Drag", formula: "d(ln Sₜ) = (μ − ½σ²)dt + σdWₜ because (dWₜ)² = dt", workedExample: "Higher variance σ² erodes geometric compounding by −½σ²" },
		],
		statutoryLimits: [
			{ metric: "Monte Carlo Convergence", rule2026: "Error = O(1/√N) → cutting error in half requires 4× paths; Antithetic Variates (Z, −Z) cut variance" },
			{ metric: "Covariance Matrix (Σ)", rule2026: "Must be Symmetric PSD (eigenvalues ≥ 0); use Ledoit-Wolf Shrinkage when p > n" },
		],
		examTraps: [
			"Real-world drift μ vanishes from Black-Scholes due to continuous delta-hedging; yield-curve PCA components are Level, Slope, Curvature.",
		],
	},
	"btech-fintech-systems": {
		seriesCode: "FINTECH & ML ENG",
		title: "FinTech Backend Ledger, Payment Systems & Credit/Fraud ML Sheet",
		regulatoryEdition: "B.Tech / CS Systems Design • Idempotency, Outbox, 3-Way Recon & SHAP",
		examPattern: "Architecture & ML MCQs • Zero Negative Marking • Verifiable LinkedIn Cert",
		formulas: [
			{ label: "Money Storage & Concurrency", formula: "BIGINT minor units (paise) or DECIMAL(18,4) + SELECT ... FOR UPDATE / Atomic Guard", workedExample: "Avoid IEEE-754 float drift (0.1 + 0.2 ≠ 0.3)" },
			{ label: "Credit Scorecard Gini & PSI", formula: "Gini = 2 × AUC − 1 • PSI > 0.25 = Major Production Drift", workedExample: "Retail PD models target KS 35–55+, PSI < 0.10" },
		],
		statutoryLimits: [
			{ metric: "3-Way Payment Reconciliation", rule2026: "Internal Ledger DB ↔ Payment Gateway/NPCI UTR Report ↔ Bank Escrow/Nodal Statement" },
			{ metric: "Financial Time-Series & RAG", rule2026: "Use Walk-Forward / Purged K-Fold (never random K-Fold); offload LLM math to deterministic tools" },
		],
		examTraps: [
			"Never use raw Accuracy for 0.1% fraud datasets (use PR-AUC & Recall@FPR); pair DB writes with Transactional Outbox for atomic Kafka events.",
		],
	},
	"ce-nism-cpe-multi": {
		seriesCode: "NISM CPE RENEWAL",
		title: "NISM Multi-Series CPE Renewal Cheat Sheet (V-A, V-D, X-A/B, XV, XXI-A & XIX)",
		regulatoryEdition: "2026 SEBI / NISM Continuing Professional Education Edition",
		examPattern: "4.0 Structured CE Hours • Zero Negative Marking • Verifiable CE Certificate",
		formulas: [
			{ label: "CPE Renewal Window", formula: "Valid Expiry Date − 12 Months ≤ Attend 1-Day CPE ≤ Expiry Date", workedExample: "Lapsing past expiry requires retaking the full proctored NISM exam" },
			{ label: "Ticket Size Ladder", formula: "MF ₹100+ • SIF ₹10L • PMS PRIM ₹25L • Standard PMS ₹50L • AIF ₹1Cr", workedExample: "SIF minimum is exempt for SEBI Accredited Investors" },
		],
		statutoryLimits: [
			{ metric: "AIF Reg 29B Dissolution Period", rule2026: "≥75% investor consent by value + ≥25% unliquidated value bids arranged" },
			{ metric: "IA / RA Supervision", rule2026: "BSE operates IAASB (Investment Advisers) and RAASB (Research Analysts)" },
		],
		examTraps: [
			"Do not confuse standard ₹50L PMS with the ₹25L MF/ETF-only PRIM route, or miss the 12-month CPE renewal window.",
		],
	},
	"ce-regulatory-circulars-2026": {
		seriesCode: "CIRCULARS 2026 CE",
		title: "2026 Regulatory Circulars to Practice (Budget 2026, SEBI & IRDAI 2024)",
		regulatoryEdition: "Finance Act 2025/2026 • IRDAI 2024 Master Circulars • SEBI Updates",
		examPattern: "3.0 Structured CE Hours • Effective-Dated Case Drills • Transcript Exportable",
		formulas: [
			{ label: "Equity LTCG (§112A)", formula: "max(0, LTCG − ₹1,25,000) × 12.5% + 4% Cess (No §87A rebate)", workedExample: "₹2.50L LTCG -> ₹1.25L taxable -> ₹15,625 + 4% cess = ₹16,250" },
			{ label: "NPS Employer Deduction §80CCD(2)", formula: "Up to 14% of Basic (+DA) under §115BAC New Tax Regime", workedExample: "Enhanced from 10% to 14% for private-sector employees" },
		],
		statutoryLimits: [
			{ metric: "IRDAI 2024 Uniform Free-Look", rule2026: "30 days uniformly for both physical & electronic/distance marketing policies" },
			{ metric: "IRDAI Health PED / Moratorium / TAT", rule2026: "36m max PED • 60m (5-yr) moratorium • 1h pre-auth / 3h discharge TAT" },
		],
		examTraps: [
			"§87A rebate NEVER offsets special-rate §112A (12.5%) or §111A (20%) capital gains; §50AA debt MFs are taxed at slab regardless of holding period.",
		],
	},
	"ce-pmla-aml-cscrf": {
		seriesCode: "AML & CSCRF CE",
		title: "Annual PMLA/AML, SEBI CSCRF Cybersecurity & DPDP Act 2023 Refresher",
		regulatoryEdition: "PMLA 2002 / FIU-IND • SEBI CSCRF • DPDP Act 2023",
		examPattern: "4.0 AML & Compliance CE Hours • Annual Audit Attestation",
		formulas: [
			{ label: "FIU-IND STR Deadline", formula: "Conclusion of Suspicion → File STR within 7 Working Days", workedExample: "Strictly zero tipping-off to client during review or post-filing" },
			{ label: "Record Retention Floor", formula: "Transaction Date / Relationship End + Minimum 5 Years", workedExample: "Applies to KYC, suitability logs, orders & audit trails" },
		],
		statutoryLimits: [
			{ metric: "SEBI CSCRF Incident Reporting", rule2026: "Promptly escalate critical incidents to SEBI, CERT-In & MIIs; preserve forensic logs" },
			{ metric: "DPDP Act 2023 Consent", rule2026: "Free, specific, informed, unconditional & unambiguous with easy withdrawal" },
		],
		examTraps: [
			"Never tell a client an STR is being filed or ask them to restructure cash below ₹10L; bundled silent consent is invalid under DPDP.",
		],
	},
	"ce-fiduciary-ethics-practice": {
		seriesCode: "ETHICS & SER CE",
		title: "Fiduciary Ethics, Suitability & AI Governance CE (2.0 Ethics Hours)",
		regulatoryEdition: "SEBI IA Reg 17 • Insurance Act §41 • CFA® SER • FASP-AI v1.0",
		examPattern: "2.0 Ethics CE Hours • Dilemma Scenarios • Counts Toward Ethics Quota",
		formulas: [
			{ label: "Fiduciary Suitability Triad", formula: "Risk Profile + Investment Horizon + Liquidity / Capacity for Loss", workedExample: "Documented BEFORE every recommendation under SEBI IA Reg 17" },
			{ label: "AI Advisory Escalation", formula: "Confidence < Threshold → Downgrade + Human RIA/CA Review", workedExample: "AI is strictly Decision Support, never autonomous trade execution" },
		],
		statutoryLimits: [
			{ metric: "Insurance Act §41 Rebating", rule2026: "Strict prohibition on sharing/rebating commission or premium as inducement" },
			{ metric: "MNPI & Front-Running", rule2026: "Zero trading/tipping on MNPI (SEBI PIT) and zero client front-running (PFUTP)" },
		],
		examTraps: [
			"Never promise guaranteed returns or deterministic profits on market-linked assets; always prioritize client orders ahead of personal accounts.",
		],
	},
	"ce-us-equities-schedule-fa": {
		seriesCode: "US EQ & SCHED FA",
		title: "US Equities, LRS/TCS & Schedule FA Compliance Cheat Sheet",
		regulatoryEdition: "Finance Act 2024/2025 • Black Money Act §43 • India-US DTAA",
		examPattern: "4.0 Structured CE Hours • Cross-Border Cases • Zero Negative Marking",
		formulas: [
			{ label: "US Dividend Withholding (W-8BEN)", formula: "30% Statutory → 25% under India–US DTAA Art. 10 (Claim FTC via Form 67)", workedExample: "Convert foreign values using SBI TT Buying Rate on peak/closing dates" },
			{ label: "LRS Overseas Investing TCS", formula: "20% TCS u/s 206C(1G) on remittances > ₹10L / PAN / FY", workedExample: "Raised from ₹7L to ₹10L; creditable against ITR liability" },
		],
		statutoryLimits: [
			{ metric: "Schedule FA Reporting Period", rule2026: "Calendar Year (Jan 1 – Dec 31), NOT April–March Financial Year" },
			{ metric: "Black Money Act §43 / US Estate Tax", rule2026: "₹10L penalty (movable relief ≤ ₹20L) • USD 60k US NRA estate exemption (UCITS mitigates)" },
		],
		examTraps: [
			"TDS deducted on RSUs in Form 16 does NOT exempt reporting those shares in ITR-2 Schedule FA Table A3.",
		],
	},
	"ce-unlisted-preipo-esop": {
		seriesCode: "UNLISTED & ESOP",
		title: "Unlisted Shares, Pre-IPO Transfers & ESOP Liquidity Cheat Sheet",
		regulatoryEdition: "Finance Act 2024 • SEBI ICDR • Rule 11UA • DPIIT §80-IAC",
		examPattern: "3.0 Structured CE Hours • Deal Cases • Zero Negative Marking",
		formulas: [
			{ label: "Unlisted Equity LTCG (§112)", formula: "Holding > 24 Months → 12.5% Flat (No Indexation, No §112A ₹1.25L)", workedExample: "Off-market transfers lack STT, so §112A never applies" },
			{ label: "Below-FMV Buyer Tax (§56(2)(x))", formula: "(Rule 11UA FMV − Purchase Price) × Qty taxed if > ₹50,000", workedExample: "Taxed immediately as Income from Other Sources in buyer's hands" },
		],
		statutoryLimits: [
			{ metric: "SEBI Post-IPO Lock-In", rule2026: "6 months from IPO allotment for non-promoter pre-IPO shareholders" },
			{ metric: "Stamp Duty & Startup ESOP", rule2026: "0.015% delivery stamp duty • DPIIT ESOP tax deferred up to 48 months post-AY" },
		],
		examTraps: [
			"Never promise immediate listing-day liquidity on pre-IPO shares (6-month lock-in) or apply §112A exemption without STT.",
		],
	},
	"ce-fixed-income-obpp-desk": {
		seriesCode: "OBPP BONDS CE",
		title: "Fixed Income Desk, SEBI OBPP Bonds & §50AA MLD Cheat Sheet",
		regulatoryEdition: "SEBI OBPP • ₹10,000 Face Value • §193 TDS • §50AA MLDs",
		examPattern: "3.0 Structured CE Hours • Yield & Tax Drills • Zero Negative Marking",
		formulas: [
			{ label: "Dirty (Settlement) Price", formula: "Dirty Price = Quoted Clean Price + Accrued Coupon Interest", workedExample: "₹101.20 clean + ₹2.80 accrued = ₹104.00 settlement invoice" },
			{ label: "Duration Price Shock", formula: "ΔP / P ≈ −Modified Duration × Δy", workedExample: "ModDur 12.5, yield −50 bps → ~+6.25% price rise" },
		],
		statutoryLimits: [
			{ metric: "§193 Listed Bond TDS / §50AA MLD", rule2026: "10% resident TDS on listed demat NCDs • MLDs taxed at slab as STCG regardless of tenure" },
			{ metric: "SEBI OBPP Face Value & AT1", rule2026: "₹10,000 min private-placement bond face value • AT1 carries discretionary skip & PONV write-down" },
		],
		examTraps: [
			"AT1 perpetual bank bonds are subordinated with PONV write-down risk — never equate their yield spread to senior secured NCDs.",
		],
	},
	"ce-las-lamf-credit-desk": {
		seriesCode: "LAS / LAMF CE",
		title: "Loan Against Securities (LAS / LAMF) & Credit Structuring Cheat Sheet",
		regulatoryEdition: "RBI 50% Equity LTV • CDSL/NSDL & MFCentral Digital Pledge",
		examPattern: "2.0 Structured CE Hours • Credit Cases • Zero Negative Marking",
		formulas: [
			{ label: "Margin Shortfall Formula", formula: "Shortfall = Drawn Loan − (Current Collateral Value × Max LTV %)", workedExample: "₹10L drawn vs ₹16L equity @ 50% LTV (₹8L limit) → ₹2L shortfall" },
			{ label: "Overdraft Interest", formula: "Interest = Utilized Daily Balance × (Annual Rate ÷ 365) × Days", workedExample: "Zero interest charged on unutilized sanctioned limit" },
		],
		statutoryLimits: [
			{ metric: "RBI Max Equity LTV", rule2026: "50% maximum LTV on equity shares & equity-oriented MFs" },
			{ metric: "Digital Pledge Ownership", rule2026: "Borrower retains beneficial ownership, dividends & NAV upside under lien" },
		],
		examTraps: [
			"Avoid concentrated micro-cap collateral on high-LTV facilities; always disclose margin-call liquidation risk.",
		],
	},
	"reits-invits-smreits": {
		seriesCode: "REITs & SM-REITs",
		title: "REITs, InvITs & SEBI SM-REITs Yield & §115UA Tax Cheat Sheet",
		regulatoryEdition: "SEBI SM-REIT 2024 • Finance Act 2024 (12m LTCG)",
		examPattern: "3.0 CE Hours • Yield & Tax MCQs • Zero Negative Marking",
		formulas: [
			{ label: "Cap Rate", formula: "Capitalization Rate = Net Operating Income (NOI) ÷ Property Value", workedExample: "₹8 Cr NOI / ₹100 Cr value = 8.0% Cap Rate" },
			{ label: "3-Way NDCF Tax (§115UA)", formula: "Interest: Slab • Dividend: Exempt if non-§115BAA SPV • Debt Repay: Basis↓ then §56(2)(xii)", workedExample: "Check each SPV's §115BAA election status every payout" },
		],
		statutoryLimits: [
			{ metric: "SM-REITs Size & Ticket", rule2026: "₹50–500 Cr asset value per scheme • ₹10 lakh minimum investor ticket" },
			{ metric: "NDCF, Completed Assets & LTCG", rule2026: "≥90% NDCF distributed • ≥80% completed rent-generating • 12m listed LTCG" },
		],
		examTraps: [
			"Debt repayment payouts are NOT infinitely tax-free — excess above adjusted unit cost triggers tax u/s 56(2)(xii).",
		],
	},
	"gift-ifsc-fme-fema": {
		seriesCode: "GIFT FME & FEMA",
		title: "GIFT City IFSC FME / FIF & FEMA FDI/ODI Structuring Cheat Sheet",
		regulatoryEdition: "IFSCA FME Regs • §80LA / §10(4D) • RBI OI Rules 2022",
		examPattern: "4.0 CE Hours • 2 Courses • Zero Negative Marking",
		formulas: [
			{ label: "ODI vs OPI Test (OI Rules 2022)", formula: "ODI = Any Unlisted Foreign Stake OR ≥10% (or Control) in Listed Foreign Entity", workedExample: "ODI-FDI round-tripping capped at 2 layers of subsidiaries" },
			{ label: "IFSC Tax Shield", formula: "§80LA: 100% Profit Deduction for 10 Consecutive Yrs (out of 15-Yr Block)", workedExample: "Plus §10(4D) exemption for eligible Cat III non-resident income" },
		],
		statutoryLimits: [
			{ metric: "FIF Corpus & LRS Cap", rule2026: "USD 10M single-family FIF (within 3 yrs) • USD 250k/FY resident LRS limit" },
			{ metric: "FEMA Filing Deadlines", rule2026: "FC-GPR: 30 days • FC-TRS: 60 days • Annual FLA Return: July 15" },
		],
		examTraps: [
			"Do not miss July 15 FLA Return even with provisional accounts; technical lapses can be regularized via FEMA §15 compounding.",
		],
	},
	"ce-new-income-tax-act": {
		seriesCode: "NEW IT ACT CE",
		title: "New Income-tax Act Transition & Faceless Assessments Cheat Sheet",
		regulatoryEdition: "New Income-tax Bill • Finance Act 2025 • §144B Faceless",
		examPattern: "4.0 Structured CE Hours • Tax Cases • Zero Negative Marking",
		formulas: [
			{ label: "Tax Year Terminology", formula: "Single 'Tax Year' (April 1 – March 31) replaces PY / AY split", workedExample: "Streamlines filing dates and penalty windows" },
			{ label: "ITR-U Updated Return", formula: "48 Months from End of Relevant AY (doubled from 24m)", workedExample: "Graduated additional tax applies per filing year" },
		],
		statutoryLimits: [
			{ metric: "Form 35 CIT(A) Appeal", rule2026: "30 days from service of assessment order / demand notice" },
			{ metric: "Form 10-IEA Opt-Out", rule2026: "Mandatory for business/professional assessees opting out of default §115BAC" },
		],
		examTraps: [
			"Always reconcile AIS/TIS against broker P&L/contract notes before filing to avoid §139(9) defective-return notices.",
		],
	},
	"ce-portfolio-tax-harvesting": {
		seriesCode: "TAX HARVESTING",
		title: "Portfolio Diagnostics, Overlap & Tax-Loss Harvesting Lab Cheat Sheet",
		regulatoryEdition: "§112A ₹1.25L Reset • FIFO • SWP vs IDCW • §70/§74 Set-Off",
		examPattern: "2.0 Structured CE Hours • Applied Cases • Zero Negative Marking",
		formulas: [
			{ label: "Annual §112A Reset", formula: "Redeem Unrealized Equity LTCG ≤ ₹1,25,000 → Reinvest (Factor STT/Exit Load)", workedExample: "No US-style 30-day wash-sale disallowance in India" },
			{ label: "Set-Off Hierarchy (§70/§74)", formula: "STCL → STCG & LTCG • LTCL → LTCG ONLY (8 AY Carry-Forward)", workedExample: "FIFO applies per folio/demat when computing gains" },
		],
		statutoryLimits: [
			{ metric: "SWP vs IDCW Tax", rule2026: "SWP taxes only gain fraction (12.5% LTCG); IDCW is 100% slab-taxed" },
			{ metric: "Rolling Returns", rule2026: "Preferred over trailing point-to-point to remove recency bias" },
		],
		examTraps: [
			"Never promise guaranteed higher returns from overlap consolidation; frame strictly as structural diversification.",
		],
	},
	"ce-insurance-claims-ombudsman": {
		seriesCode: "CLAIMS & OMBUDS",
		title: "Insurance Claims Advocacy, Portability & Ombudsman Mastery Sheet",
		regulatoryEdition: "IRDAI 2024 Health Master Circular • Ombudsman ₹50L",
		examPattern: "2.0 Structured CE Hours • Dispute Cases • Zero Negative Marking",
		formulas: [
			{ label: "Proportionate Deduction Carve-Out", formula: "Applies to Room-Linked Fees — EXCLUDES MRP Pharmacy, Implants & Diagnostics", workedExample: "Check IRDAI standard billing schedules before accepting cuts" },
			{ label: "Escalation Ladder", formula: "Insurer GRO / Bima Bharosa (15–30d) → Insurance Ombudsman (Zero Fee)", workedExample: "Ombudsman adjudicates claims up to ₹50 lakh" },
		],
		statutoryLimits: [
			{ metric: "Portability & Moratorium", rule2026: "Apply 45–60d pre-renewal • 60m (5-yr) non-contestable moratorium (fraud only)" },
			{ metric: "Cashless Delay Liability", rule2026: "1h pre-auth / 3h discharge TAT — insurer pays extra delay charges beyond 3h" },
		],
		examTraps: [
			"Policyholders must represent to the insurer's GRO/Bima Bharosa first before approaching the Ombudsman.",
		],
	},
	"nism-iiic": {
		seriesCode: "NISM III-C / XIX",
		title: "NISM Series III-C (Fund Compliance) & Series XIX-D / E (Modular AIF)",
		regulatoryEdition: "SEBI SCORES 2.0 • 2024 AIF Amendments • Reg 29B",
		examPattern: "Authentic −0.25 NISM Negative Marking • Fund Intermediaries",
		formulas: [
			{ label: "AIF Reg 29B Dissolution", formula: "≥75% Investor Value Consent + ≥25% Unliquidated Value Bids", workedExample: "Replaces legacy Liquidation Scheme route" },
			{ label: "Cat III Leverage Limit", formula: "Gross Exposure ≤ 2× (200%) of Fund NAV", workedExample: "Requires explicit investor consent & risk disclosures" },
		],
		statutoryLimits: [
			{ metric: "SCORES 2.0 ATR Timeline", rule2026: "21 calendar days (reduced from 30 days)" },
			{ metric: "AIF Modernization", rule2026: "Mandatory demat units • Custodian extended across Cat I/II/III • Annual PPM audit" },
		],
		examTraps: [
			"Business income (PGBP) in Cat I/II AIFs does NOT get §115UB pass-through; PIT trading window closes from quarter-end until 48h post-results.",
		],
	},
	"icai-indas-bank-audit": {
		seriesCode: "IND AS & AUDIT",
		title: "Ind AS 109 (ECL), IFRS 17 / Ind AS 117, Bank Audit & DISA Sheet",
		regulatoryEdition: "ICAI / Ind AS / RBI IRAC & LFAR Standards",
		examPattern: "4.0 CE Hours • Zero Negative Marking • ICAI Ready",
		formulas: [
			{ label: "Ind AS 109 ECL Staging", formula: "Stage 1: 12-Month ECL • Stage 2 (SICR) & Stage 3: Lifetime ECL", workedExample: "RBI SMA-0 (1-30d), SMA-1 (31-60d), SMA-2 (61-90d) → NPA >90d" },
			{ label: "ICAI UDIN Format", formula: "YY (2 digits) + Membership No (6 digits) + Unique Hash (10 chars) = 18 Chars", workedExample: "Mandatory on audit reports & statutory certificates" },
		],
		statutoryLimits: [
			{ metric: "IFRS 17 / Ind AS 117 CSM", rule2026: "Unearned profit deferred & released over coverage period; onerous loss Day-1" },
			{ metric: "DISA CBS Controls", rule2026: "Maker-Checker RBAC Segregation of Duties prevents unilateral fraud" },
		],
		examTraps: [
			"Do not defer onerous insurance contract losses into CSM — recognize Day-1 in profit or loss.",
		],
	},
	"ibbi-rv-land-plant": {
		seriesCode: "IBBI L&B / P&M",
		title: "IBBI Registered Valuer — Land & Building + Plant & Machinery Sheet",
		regulatoryEdition: "Companies (Registered Valuers) Rules 2017 • IVS",
		examPattern: "3.0 CE Hours • Zero Negative Marking • IBBI Trilogy Complete",
		formulas: [
			{ label: "Depreciated Replacement Cost", formula: "DRC = Replacement Cost New − Physical Dep − Functional/Economic Obsolescence", workedExample: "₹10Cr RCN − ₹2.5Cr phys − ₹1Cr func = ₹6.5Cr DRC" },
			{ label: "Income Capitalization", formula: "Value = Stabilized Net Operating Income (NOI) ÷ Cap Rate", workedExample: "Preferred approach for leased commercial office assets" },
		],
		statutoryLimits: [
			{ metric: "HBU 4-Part Test (IVS)", rule2026: "Physically possible • Legally permissible • Financially feasible • Maximally productive" },
			{ metric: "IBBI Ethics Rule", rule2026: "Strict ban on contingent/success-based valuation fees" },
		],
		examTraps: [
			"Regulatory bans on a manufacturing process cause functional/economic obsolescence, NOT physical deterioration.",
		],
	},
	"cipm-gips-performance": {
		seriesCode: "CIPM® & GIPS®",
		title: "CIPM® & GIPS® Performance Measurement & Attribution Sheet",
		regulatoryEdition: "GIPS® Standards • TWRR / Dietz / Brinson Attribution",
		examPattern: "3.0 CE Hours • Zero Negative Marking • CFA® PL Ready",
		formulas: [
			{ label: "Brinson-Fachler Allocation", formula: "(w_p − w_b) × (R_b,i − R_B)", workedExample: "(0.20 − 0.15) × (10% − 6%) = +0.20%" },
			{ label: "Information Ratio", formula: "IR = Active Return ÷ Tracking Error", workedExample: "2.4% active / 4.0% TE = 0.60 IR" },
		],
		statutoryLimits: [
			{ metric: "TWRR vs MWRR", rule2026: "Use TWRR for manager skill; MWRR/XIRR for client cash-flow experience" },
			{ metric: "GIPS® Firm-Wide Rule", rule2026: "All actual fee-paying discretionary portfolios in ≥1 composite; independent verifier" },
		],
		examTraps: [
			"Modified Dietz mid-month cash flow weight is 0.50; selective strategy GIPS® compliance is strictly prohibited.",
		],
	},
	"basel-icaap-ecl-risk": {
		seriesCode: "BASEL III/IV",
		title: "Basel III / IV, ICAAP, IRRBB & Bank ALM Liquidity Cheat Sheet",
		regulatoryEdition: "RBI Basel III • Basel IV 72.5% Output Floor",
		examPattern: "3.0 CE Hours • Zero Negative Marking • GARP® CPD Ready",
		formulas: [
			{ label: "LCR & NSFR", formula: "LCR = HQLA ÷ 30-Day Net Outflows ≥ 100% • NSFR = ASF ÷ RSF ≥ 100%", workedExample: "LCR = short-term stress survival; NSFR = 1-yr funding stability" },
			{ label: "RBI Min Capital Ratios", formula: "CET1 5.5% + CCB 2.5% = 8.0% • Total CRAR 9.0% + CCB 2.5% = 11.5%", workedExample: "Stricter than BCBS 8.0% + 2.5% = 10.5% floor" },
		],
		statutoryLimits: [
			{ metric: "Basel IV Output Floor", rule2026: "IRB RWAs floored at 72.5% of standardized-approach RWAs" },
			{ metric: "IRRBB & Reverse Stress", rule2026: "ΔEVE (long-term economic value) vs ΔNII (1–3 yr earnings); work back from breach" },
		],
		examTraps: [
			"Remember RBI mandates 9.0% base CRAR + 2.5% CCB = 11.5%, not BCBS 10.5%.",
		],
	},
	"uae-corp-tax-adit": {
		seriesCode: "UAE TAX & ADIT®",
		title: "UAE Federal Corporate Tax (9%), GCC VAT & ADIT® Cheat Sheet",
		regulatoryEdition: "UAE CT Law 47/2022 • Pillar Two 15% • India-UAE DTAA",
		examPattern: "3.0 CE Hours • Zero Negative Marking • ICAI Ready",
		formulas: [
			{ label: "UAE CT Statutory Slabs", formula: "0% up to AED 375,000 • 9% above AED 375,000", workedExample: "AED 1M taxable profit → (625k × 9%) = AED 56,250 tax" },
			{ label: "GCC VAT & Pillar Two", formula: "5% Standard VAT (RCM on B2B imports) • 15% GMT for MNEs ≥ €750M", workedExample: "DMTT/IIR applies only above €750M consolidated revenue" },
		],
		statutoryLimits: [
			{ metric: "QFZP 0% & SBR", rule2026: "QFZP requires substance + de minimis + TP + audit • SBR ≤ AED 3M (through 2026)" },
			{ metric: "India–UAE DTAA Proof", rule2026: "Valid FTA Tax Residency Certificate (TRC) + e-filed Form 10F" },
		],
		examTraps: [
			"Free Zone entities lose 0% QFZP status if non-qualifying revenue breaches de minimis thresholds.",
		],
	},
	"cisa-free-ai-governance": {
		seriesCode: "CISA® & FREE-AI",
		title: "CISA®, BFSI IT Audit & RBI FREE-AI / SR 11-7 Governance Sheet",
		regulatoryEdition: "RBI FREE-AI 7 Sutras • SR 11-7 • SEBI AI Circular",
		examPattern: "3.0 CE Hours • Zero Negative Marking • Audit Attestation",
		formulas: [
			{ label: "SR 11-7 Validation Triad", formula: "Conceptual Soundness + Ongoing Monitoring + Outcomes Analysis", workedExample: "Performed by an independent challenge team (never model builder)" },
			{ label: "Zero-Hallucination AI Stack", formula: "LLM Narrative + Deterministic Code Engine + Grounded Citations", workedExample: "Never trust probabilistic LLM arithmetic for financial outputs" },
		],
		statutoryLimits: [
			{ metric: "SEBI AI Accountability", rule2026: "Intermediary remains 100% legally liable for AI outputs & client data privacy" },
			{ metric: "ITGC & Prompt Injection", rule2026: "Change mgmt + SoD • Guard against indirect prompt injection in PDFs/emails" },
		],
		examTraps: [
			"Open-source LLM vendors do NOT absorb SEBI liability — the regulated entity always does.",
		],
	},
	"wealthtech-rta-ops": {
		seriesCode: "WEALTHTECH OPS",
		title: "WealthTech Operations, RTA (CAMS/KFintech) & KRA/KYC Sheet",
		regulatoryEdition: "SEBI 3 PM NAV Rule • MFCentral • KRA Validation Tiers",
		examPattern: "2.0 CE Hours • Zero Negative Marking • Branch Ops Ready",
		formulas: [
			{ label: "Uniform 3:00 PM NAV Rule", formula: "NAV = Business Day When Funds Realize in AMC Account Before 3:00 PM", workedExample: "Order at 1:30 PM + NEFT clearing at 4:15 PM → Next business day NAV" },
			{ label: "KRA Status Tiers", formula: "KYC Validated = Multi-AMC Seamless • KYC Registered = Re-KYC on New AMC", workedExample: "Verify Aadhaar/OVD + email/mobile to hold Validated status" },
		],
		statutoryLimits: [
			{ metric: "EUIN Mandate", rule2026: "Mandatory for advised distributor sales; blank only with execution-only opt-out" },
			{ metric: "Transmission & Mandates", rule2026: "UPI AutoPay faster than paper NACH • Nominee receives as trustee for heirs" },
		],
		examTraps: [
			"Nomination streamlines operational transmission but does NOT override a valid Will or legal succession rights.",
		],
	},
	"ce-icsi-lodr-rpt-pit": {
		seriesCode: "ICSI LODR / PIT",
		title: "ICSI CS Refresher: SEBI (LODR), Material RPTs, PIT & SDD Sheet",
		regulatoryEdition: "SEBI LODR 2015 • PIT SDD • Reg 24A ASCR • FY 2025-26",
		examPattern: "3.0 Unstructured CPE Credits • Zero Negative Marking • ICSI Ready",
		formulas: [
			{ label: "Material RPT Threshold (Reg 23)", formula: "min(₹1,000 Cr, 10% of Annual Consolidated Turnover)", workedExample: "Prior Audit Committee + non-related shareholder approval required" },
			{ label: "Reg 30 Disclosure Clocks", formula: "Board Outcome: 30 min • Internal Event: 12 hrs • External Event: 24 hrs", workedExample: "Reg 30(11) rumour verification within 24 hrs on material price move" },
		],
		statutoryLimits: [
			{ metric: "PIT Structured Digital Database", rule2026: "Maintained INTERNALLY (never outsourced) • Tamper-evident • Retain ≥ 8 yrs" },
			{ metric: "ASCR & ID Resolution", rule2026: "Reg 24A ASCR within 60d of FY end • ID appt/removal via Special Resolution (≥75%)" },
		],
		examTraps: [
			"Never outsource SDD maintenance to a vendor — SEBI treats SDD as a strictly internal, tamper-evident database.",
		],
	},
	"ce-icsi-secretarial-mca-v3": {
		seriesCode: "ICSI MR-3 / MCA",
		title: "ICSI CS Refresher: Secretarial Audit (MR-3), MCA V3 & Rule 9B Sheet",
		regulatoryEdition: "Companies Act 2013 • MCA V3 • ICSI CPE Guidelines",
		examPattern: "3.0 Unstructured CPE Credits • Zero Negative Marking • ICSI Ready",
		formulas: [
			{ label: "§204 MR-3 Applicability", formula: "Listed Co • Public (Capital ≥ ₹50 Cr OR Turnover ≥ ₹250 Cr) • Loans ≥ ₹100 Cr", workedExample: "Issued in Form MR-3 by a Practicing Company Secretary (PCS)" },
			{ label: "ICSI Annual CPE Cycle", formula: "20 Credits / FY (Apr–Mar): ≥8 Structured + ≤12 Unstructured (10 for 60+)", workedExample: "Distinct from ICAI's 40 hrs / calendar year cycle" },
		],
		statutoryLimits: [
			{ metric: "Rule 9B Demat & §90 SBO", rule2026: "Non-small private cos must demat shares • BEN-2 SBO at ≥10% indirect/control" },
			{ metric: "§173 Board & §135 CSR", rule2026: "≥4 meetings/yr, ≤120d gap • CSR 2% if NW ≥₹500Cr / Turn ≥₹1,000Cr / NP ≥₹5Cr" },
		],
		examTraps: [
			"Exceeding ₹100 Cr bank/PFI borrowings triggers §204 MR-3 Secretarial Audit even for private companies.",
		],
	},
	"ce-icmai-cost-audit-gst": {
		seriesCode: "ICMAI COST & GST",
		title: "ICMAI CMA Refresher: Cost Audit (CRA-2/3/4), CAS-4 & GSTR-9/9C Sheet",
		regulatoryEdition: "Companies Act §148 • CAS-4 (Revised 2018) • GST GSTR-9/9C",
		examPattern: "3.0 Unstructured CEP Hours • Zero Negative Marking • ICMAI Ready",
		formulas: [
			{ label: "§148 Cost Audit Thresholds", formula: "Regulated: ≥₹50 Cr overall / ≥₹25 Cr product • Non-Regulated: ≥₹100 Cr / ≥₹35 Cr", workedExample: "CRA-2 (appt) → CRA-3 (report, 180d) → CRA-4 (XBRL, 30d)" },
			{ label: "CAS-4 Captive / Rule 30 GST", formula: "Assessable Value = 110% × Cost of Production / Acquisition", workedExample: "GSTR-9C reconciliation mandatory above ₹5 Cr aggregate turnover" },
		],
		statutoryLimits: [
			{ metric: "GST ITC §16(2)(aa)", rule2026: "Supplier must file GSTR-1/IFF and invoice must reflect in recipient's GSTR-2B" },
			{ metric: "ICMAI Annual CEP Mandate", rule2026: "15 CEP hrs / FY (Apr–Mar) for COP holders <65 yrs (min 10 structured + 5 unstruct.)" },
		],
		examTraps: [
			"CRA-3 goes to the Board within 180 days of FY end; CRA-4 is filed by the COMPANY with MCA within 30 days of CRA-3 receipt.",
		],
	},
};

export const PUBLIC_SEO_COURSE_SLUGS: Array<{
	slug: string;
	courseId: string;
	seoTitle: string;
	seoDescription: string;
	proPriceInr: number;
	mrpInr: number;
	validityDays: number;
	feebackEligible: boolean;
}> = [
	{
		slug: "series-vd-sif",
		courseId: "nism-vd",
		seoTitle: "NISM Series V-D (MF-SIF) 2026 Free Videos & Mock Tests | FintekPro Academy",
		seoDescription:
			"Prepare for NISM Series V-D (Sept 2026 Workbook) with free HD YouTube chapter tutorials, 306+ CBT mock questions (-0.10 neg), and Budget 2026 STT/SIF formulas.",
		proPriceInr: 599,
		mrpInr: 1199,
		validityDays: 60,
		feebackEligible: true,
	},
	{
		slug: "series-va-mutual-funds",
		courseId: "nism-va",
		seoTitle: "NISM Series V-A Mutual Fund Distributors Free Videos & 500+ Mocks | FintekPro",
		seoDescription:
			"Crack NISM Series V-A Mutual Fund Distributors exam with 12 free chapter videos, 500 accredited MCQs, NAV/TER/Tax cheat sheet, and 100% Fee-Back on Partner Empanelment.",
		proPriceInr: 399,
		mrpInr: 699,
		validityDays: 60,
		feebackEligible: true,
	},
	{
		slug: "series-xa-investment-adviser",
		courseId: "nism-xa",
		seoTitle: "NISM Series X-A Investment Adviser Level 1 (2026 SEBI IAASB Rules) | FintekPro",
		seoDescription:
			"Master NISM Series X-A updated for Dec 2024 SEBI IAASB deposit slabs, ₹1.51L fee cap, IRDAI 30-day free look, and 14% employer NPS with free videos & Pro mocks.",
		proPriceInr: 599,
		mrpInr: 999,
		validityDays: 60,
		feebackEligible: true,
	},
	{
		slug: "series-xb-investment-adviser-l2",
		courseId: "nism-xb",
		seoTitle: "NISM Series X-B Investment Adviser Level 2 (Budget 2026 Tax & CPPI) | FintekPro",
		seoDescription:
			"Complete NISM Series X-B prep covering §87A ₹12L special-rate trap, §50AA debt rule, Budget 2026 SGB/LRS TCS, Family Trusts, and CPPI numericals.",
		proPriceInr: 599,
		mrpInr: 999,
		validityDays: 60,
		feebackEligible: true,
	},
	{
		slug: "series-xxia-pms",
		courseId: "nism-xxia",
		seoTitle: "NISM Series XXI-A PMS Distributors (2026 SEBI PRIM ₹25L & HWM) | FintekPro",
		seoDescription:
			"Prepare for NISM Series XXI-A PMS Distributors with 2026 SEBI Regs (₹50L vs ₹25L PRIM), worked HWM ₹0 Year-3 numeric, 32% TWRR, and Section 48 tax traps.",
		proPriceInr: 599,
		mrpInr: 999,
		validityDays: 60,
		feebackEligible: true,
	},
	{
		slug: "series-xix-aif",
		courseId: "nism-xixa",
		seoTitle: "NISM Series XIX-A / XIX-B / XIX-C AIF Certification (2026 Reg 29B) | FintekPro",
		seoDescription:
			"Master NISM Series XIX AIF exam with Reg 29B Dissolution Period (75%/25%), Pro-Rata/Demat, 2× Cat III leverage, TVPI/DPI waterfall, and §2(14)/§115UB tax mocks.",
		proPriceInr: 599,
		mrpInr: 999,
		validityDays: 60,
		feebackEligible: true,
	},
	{
		slug: "series-xv-research-analyst",
		courseId: "nism-xv",
		seoTitle: "NISM Series XV Research Analyst (2026 BSE RAASB & Buybacks) | FintekPro",
		seoDescription:
			"Prepare for NISM Series XV Research Analyst with BSE RAASB deposit slabs, Reg 16/19/20 disclosures, Budget 2026 Buybacks, and DuPont/EV-EBITDA mocks.",
		proPriceInr: 599,
		mrpInr: 999,
		validityDays: 60,
		feebackEligible: false,
	},
	{
		slug: "series-viii-derivatives",
		courseId: "nism-viii",
		seoTitle: "NISM Series VIII Equity Derivatives (Budget 2026 STT & -0.25 CBT) | FintekPro",
		seoDescription:
			"Master NISM Series VIII Equity Derivatives with free chapter revision videos, 153+ CBT MCQs (-0.25 negative marking), Option Greeks, and Budget 2026 STT updates.",
		proPriceInr: 399,
		mrpInr: 699,
		validityDays: 60,
		feebackEligible: false,
	},
];

function maskEmailAddress(email?: string): string {
	if (!email || !email.includes("@")) return "verified-candidate@fintekpro.com";
	const [local, domain] = email.split("@");
	const visible = local.slice(0, Math.min(2, local.length));
	return `${visible}***@${domain}`;
}

function loadYoutubeManifest(): {
	allLinks: Record<string, Record<string, { youtubeVideoId?: string; youtubeUrl?: string }>>;
	allIds: Record<string, Record<string, string>>;
} {
	try {
		const linksPath = path.resolve(process.cwd(), "server/services/nism-all-youtube-links.json");
		const idsPath = path.resolve(process.cwd(), "server/services/nism-all-youtube-ids.json");
		const allLinks = fs.existsSync(linksPath) ? JSON.parse(fs.readFileSync(linksPath, "utf8")) : {};
		const allIds = fs.existsSync(idsPath) ? JSON.parse(fs.readFileSync(idsPath, "utf8")) : {};
		return { allLinks, allIds };
	} catch {
		return { allLinks: {}, allIds: {} };
	}
}

class NismCheatSheetService {
	/**
	 * Build a dynamically watermarked 1-page Formula & 2026 Exam-Trap Cheat Sheet for a Pro candidate.
	 *
	 * Purpose: Zero-storage-cost high-value Pro study artifact watermarked to deter unauthorized redistribution.
	 * Inputs: courseId, candidateName, candidateEmail (masked automatically).
	 * Outputs: NismCheatSheetContent structured JSON ready for browser render / Print-to-PDF.
	 * Edge cases: Maps overlapping series (xxib -> xxia, xixb/c -> xixa, xiii -> i) seamlessly.
	 */
	getWatermarkedCheatSheet(params: {
		courseId: string;
		candidateName?: string;
		candidateEmail?: string;
	}): NismCheatSheetContent {
		const raw = params.courseId.trim().toLowerCase();
		const canonical =
			raw === "nism-xxib"
				? "nism-xxia"
				: raw === "nism-xixb" || raw === "nism-xixc"
					? "nism-xixa"
					: raw === "nism-xiii"
						? "nism-i"
						: raw === "nism-vb" || raw === "nism-cpe-mf"
							? "nism-va"
							: raw.startsWith("iibf-jaiib-") && !CHEAT_SHEETS_DB[raw]
								? "iibf-jaiib"
								: raw.startsWith("iibf-caiib-") && !CHEAT_SHEETS_DB[raw]
									? "iibf-caiib"
									: raw === "student-big4-fdd-audit" || raw === "student-equity-pitch-lab"
										? "student-ib-valuation-prep"
										: raw === "govt-nabard-lic-aao"
											? "govt-sbi-ibps-po"
											: raw === "student-cs-cma-corp-law"
												? "student-ca-inter-fm-tax"
												: raw === "student-python-market-data"
													? "student-excel-sql-finance"
													: raw === "student-ipo-drhp-101"
														? "student-first-salary-tax"
														: raw === "school-cbse-applied-math-fmm"
															? "school-cbse-accountancy-eco"
															: raw === "cuet-ug-economics"
																? "cuet-ug-accountancy-bst"
																: raw === "btech-stochastic-lin-alg"
																	? "btech-quant-probability"
																	: raw === "btech-ml-credit-rag"
																		? "btech-fintech-systems"
																		: raw.startsWith("nism-cpe-")
																			? "ce-nism-cpe-multi"
																			: raw === "fema-fdi-odi-structuring"
																				? "gift-ifsc-fme-fema"
																				: raw === "nism-xixd" || raw === "nism-xixe"
																					? "nism-iiic"
																					: raw;

		const preset = CHEAT_SHEETS_DB[canonical];
		const courseMeta = DEFAULT_COURSES.find((c) => c.id.toLowerCase() === raw);
		const safeName = (params.candidateName || "FintekPro Pro Candidate").trim();
		const maskedEmail = maskEmailAddress(params.candidateEmail);
		const watermarkText = `fintekpro.com • Licensed to ${safeName} (${maskedEmail}) • Personal NISM Exam Prep Only`;

		if (preset) {
			return {
				courseId: raw,
				...preset,
				watermarkText,
				generatedAt: new Date().toISOString(),
				engine_version: CHEAT_SHEET_VERSION,
			};
		}

		const neg = getCourseNegativeMarking(raw);
		return {
			courseId: raw,
			seriesCode: courseMeta?.seriesCode || raw.toUpperCase(),
			title: courseMeta?.title || `NISM Certification (${raw.toUpperCase()})`,
			regulatoryEdition: "Official NISM 2026 Workbook & SEBI Circulars",
			examPattern: `100 MCQs • ${courseMeta?.passingPercentage ?? 60}% Pass • ${neg > 0 ? `−${neg} Negative Marking` : "No Negative Marking"}`,
			formulas: [
				{
					label: "Exact Fisher Real Return",
					formula: "((1 + Nominal) / (1 + Inflation)) − 1",
					workedExample: "12% nominal, 6% inflation → 5.66% exact real return",
				},
				{
					label: "CAGR",
					formula: "(Ending Value / Beginning Value)^(1/n) − 1",
					workedExample: "₹1L → ₹1.44L in 2 yrs = 20.0% CAGR",
				},
			],
			statutoryLimits: [
				{ metric: "Equity Capital Gains", rule2026: "20% STCG (≤12m) • 12.5% LTCG (>₹1.25L, >12m)" },
				{ metric: "Grievance Ladder", rule2026: "Intermediary (21d SLA) → SEBI SCORES 2.0 → SMART ODR" },
			],
			examTraps: [
				"Always verify exact SEBI/Finance Act effective dates before selecting statutory thresholds.",
				"Manage exam pacing carefully where negative marking applies.",
			],
			watermarkText,
			generatedAt: new Date().toISOString(),
			engine_version: CHEAT_SHEET_VERSION,
		};
	}

	/**
	 * List all public indexable NISM SEO landing pages (for /nism directory & sitemap).
	 *
	 * Purpose: Power public Google/YouTube acquisition pages with zero login friction.
	 * Inputs: None.
	 * Outputs: Array of PublicNismCourseLandingData summaries.
	 * Edge cases: Gracefully handles missing YouTube manifest entries.
	 */
	listPublicLandingCourses(): PublicNismCourseLandingData[] {
		return PUBLIC_SEO_COURSE_SLUGS.map((entry) =>
			this.getPublicLandingBySlug(entry.slug),
		).filter((x): x is PublicNismCourseLandingData => x !== null);
	}

	/**
	 * Fetch full public SEO landing payload (preview YouTube ID, 5 instant sample MCQs, pricing) by slug or courseId.
	 *
	 * Purpose: Serve /nism/:slug pages for visitors arriving from @fintekpro YouTube & Google Search.
	 * Inputs: slugOrCourseId (e.g., "series-vd-sif" or "nism-vd").
	 * Outputs: PublicNismCourseLandingData | null.
	 * Edge cases: Resolves either friendly slug or raw courseId cleanly.
	 */
	getPublicLandingBySlug(slugOrCourseId: string): PublicNismCourseLandingData | null {
		const norm = slugOrCourseId.trim().toLowerCase();
		const entry = PUBLIC_SEO_COURSE_SLUGS.find(
			(s) => s.slug === norm || s.courseId === norm,
		);
		if (!entry) return null;

		const sheet = this.getWatermarkedCheatSheet({ courseId: entry.courseId });
		const pool = getCourseQuestionPool(entry.courseId);
		const { allLinks, allIds } = loadYoutubeManifest();

		let previewVideoId: string | null = null;
		let totalVideosLive = 0;
		let playlistUrl: string | null = null;

		if (entry.courseId === "nism-vd") {
			// Load Series V-D dedicated manifest
			try {
				const vdPath = path.resolve(process.cwd(), "server/services/nism-vd-youtube-links.json");
				if (fs.existsSync(vdPath)) {
					const vdLinks = JSON.parse(fs.readFileSync(vdPath, "utf8")) as Record<
						string,
						{ youtubeVideoId?: string }
					>;
					previewVideoId = vdLinks["0.1"]?.youtubeVideoId || Object.values(vdLinks)[0]?.youtubeVideoId || null;
					totalVideosLive = 23;
					playlistUrl = "https://www.youtube.com/playlist?list=PLToqn5Fb4iaQ";
				}
			} catch {
				// fallback below
			}
		} else {
			const courseLinks = allLinks[entry.courseId] || {};
			const entries = Object.values(courseLinks);
			totalVideosLive = entries.length;
			previewVideoId = entries[0]?.youtubeVideoId || null;
			const plId = allIds[entry.courseId]?._playlistId;
			playlistUrl = plId ? `https://www.youtube.com/playlist?list=${plId}` : null;
		}

		return {
			slug: entry.slug,
			courseId: entry.courseId,
			seriesCode: sheet.seriesCode,
			title: sheet.title,
			seoTitle: entry.seoTitle,
			seoDescription: entry.seoDescription,
			regulatoryEdition: sheet.regulatoryEdition,
			examPattern: sheet.examPattern,
			previewYoutubeVideoId: previewVideoId,
			playlistUrl,
			totalVideosLive,
			totalMcqsAvailable: pool.length,
			proPriceInr: entry.proPriceInr,
			mrpInr: entry.mrpInr,
			validityDays: entry.validityDays,
			feebackEligible: entry.feebackEligible,
			highlights: sheet.examTraps,
			sampleQuestions: pool.slice(0, 10).map((q) => ({
				id: q.id,
				question: q.question,
				options: q.options,
				correctIndex: q.correctIndex,
				explanation: q.explanation,
				chapterTitle: q.chapterTitle || q.topic,
				topic: q.topic || q.chapterTitle || sheet.seriesCode,
			})),
			cheatSheetPreview: {
				seriesCode: sheet.seriesCode,
				regulatoryEdition: sheet.regulatoryEdition,
				formulas: sheet.formulas,
				examTraps: sheet.examTraps,
			},
		};
	}
}

export const nismCheatSheetService = new NismCheatSheetService();
