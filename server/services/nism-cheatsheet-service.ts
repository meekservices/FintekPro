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
	}>;
}

const CHEAT_SHEET_VERSION = "nism-cheatsheet-v1.0.0";

const CHEAT_SHEETS_DB: Record<
	string,
	Omit<NismCheatSheetContent, "courseId" | "watermarkText" | "generatedAt" | "engine_version">
> = {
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
		regulatoryEdition: "RBI FEMA ETCD Directions • FBIL Settlement • Sec 43(5) Tax",
		examPattern: "100 MCQs • 2 Hours • 60% Pass • −0.25 (25%) Negative Marking",
		formulas: [
			{ label: "Covered Interest Rate Parity", formula: "F = S × (1 + r_INR × t) / (1 + r_USD × t)", workedExample: "Higher-interest INR trades at forward discount (USD at premium)" },
			{ label: "USDINR Tick P&L", formula: "1,000 USD × ₹0.0025 = ₹2.50 per lot per tick", workedExample: "+₹0.15 move on 10 lots = +₹1,500 MTM credit" },
			{ label: "Cross-Currency Rate", formula: "EUR/INR = EUR/USD × USD/INR", workedExample: "1.10 × 84.00 = ₹92.40" },
		],
		statutoryLimits: [
			{ metric: "NSE/BSE CDS Lot Sizes", rule2026: "USD/EUR/GBP = 1,000 units • JPYINR = 1,00,000 JPY (per 100 JPY)" },
			{ metric: "Expiry & Settlement", rule2026: "T−2 at 12:30 PM • Cash-settled at FBIL Reference Rate • Hours 9 AM–5 PM" },
			{ metric: "RBI FEMA Underlying Rule", rule2026: "Valid FX exposure mandatory • Documentary proof required >USD 100M" },
			{ metric: "Client Position Limit", rule2026: "USDINR: Higher of 6% OI or USD 10M • Zero STT on currency derivatives" },
		],
		examTraps: [
			"Zero STT applies to Currency Derivatives (STT is equity-only; CTT is commodity-only).",
			"Exporters (receiving USD) SELL USDINR futures (Short Hedge); Importers BUY (Long Hedge).",
			"Sec 43(5)(d) treats exchange-traded currency derivatives as Non-Speculative Business Income.",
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
			sampleQuestions: pool.slice(0, 5).map((q) => ({
				id: q.id,
				question: q.question,
				options: q.options,
				correctIndex: q.correctIndex,
				explanation: q.explanation,
				chapterTitle: q.chapterTitle || q.topic,
			})),
		};
	}
}

export const nismCheatSheetService = new NismCheatSheetService();
