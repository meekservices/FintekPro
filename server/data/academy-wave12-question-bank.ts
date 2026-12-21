/**
 * FintekPro Academy — Wave 12 Product-Aligned Professional CE & Institutional Question Bank
 *
 * 42 original, scenario-based 2026 practitioner MCQs (6 each across 7 courses):
 * - ce-us-equities-schedule-fa (6 MCQs)
 * - ce-unlisted-preipo-esop (6 MCQs)
 * - ce-fixed-income-obpp-desk (6 MCQs)
 * - ce-las-lamf-credit-desk (6 MCQs)
 * - reits-invits-smreits (6 MCQs)
 * - gift-ifsc-fme-fema (6 MCQs)
 * - fema-fdi-odi-structuring (6 MCQs)
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const ACADEMY_WAVE12_QUESTION_BANK: NismPracticeQuestion[] = [
	// 1. US Equities, LRS/TCS & Schedule FA Compliance CE (ce-us-equities-schedule-fa)
	{
		id: "w12-sfa-1",
		courseId: "ce-us-equities-schedule-fa",
		chapter: 1,
		chapterTitle: "Schedule FA & Black Money Act",
		topic: "Calendar-Year Reporting Period",
		question:
			"When a resident Indian taxpayer files ITR-2 for FY 2025-26 (AY 2026-27), which accounting period must be reported inside Schedule FA for US brokerage shares and RSUs?",
		options: [
			"Financial Year April 1, 2025 to March 31, 2026",
			"Calendar Year January 1, 2025 to December 31, 2025",
			"US Tax Year ending April 15, 2026",
			"Only holdings acquired after October 1, 2025",
		],
		correctIndex: 1,
		explanation:
			"Schedule FA requires reporting foreign assets held at any time during the relevant calendar year (Jan 1 to Dec 31 preceding the Assessment Year), even if sold before March 31.",
	},
	{
		id: "w12-sfa-2",
		courseId: "ce-us-equities-schedule-fa",
		chapter: 1,
		chapterTitle: "Schedule FA & Black Money Act",
		topic: "Black Money Act §43 Penalty & Relief",
		question:
			"Under Section 43 of the Black Money Act (as amended by Finance Act 2024), what is the penalty for non-disclosure of foreign assets, and what aggregate exemption threshold applies to movable foreign assets?",
		options: [
			"₹1 lakh penalty; ₹5 lakh exemption",
			"₹10 lakh flat penalty; exemption applies if aggregate foreign movable assets do not exceed ₹20 lakh",
			"₹25 lakh penalty; no exemptions apply",
			"10% of salary; ₹50 lakh exemption",
		],
		correctIndex: 1,
		explanation:
			"Section 43 levies a ₹10 lakh penalty per assessment year for non-disclosure, with Finance Act 2024 granting relief where aggregate non-immovable foreign assets are ≤ ₹20 lakh.",
	},
	{
		id: "w12-sfa-3",
		courseId: "ce-us-equities-schedule-fa",
		chapter: 2,
		chapterTitle: "US NRA Estate Tax & UCITS",
		topic: "US \$60,000 Estate Tax Trap",
		question:
			"For a non-resident alien (NRA) Indian investor holding US-situs equities directly, above what gross market value does the US Federal Estate Tax exposure begin (up to 40%), and what structure commonly mitigates it?",
		options: [
			"USD 10 million; US Treasury Bills",
			"USD 60,000; investing via Irish-domiciled UCITS ETFs",
			"USD 500,000; Indian Equity MFs only",
			"USD 1 million; keeping shares in cash sweep",
		],
		correctIndex: 1,
		explanation:
			"NRAs only receive a USD 60,000 US estate tax exemption on US-situs assets; Irish-domiciled UCITS ETFs are generally treated as non-US situs and can also lower US dividend withholding to 15%.",
	},
	{
		id: "w12-sfa-4",
		courseId: "ce-us-equities-schedule-fa",
		chapter: 2,
		chapterTitle: "US NRA Estate Tax & UCITS",
		topic: "Form 67 & India-US DTAA Art. 10",
		question:
			"Under Article 10 of the India-US DTAA (with valid Form W-8BEN), what withholding tax rate applies to US dividends paid to an Indian resident, and which form claims the Foreign Tax Credit (FTC) in India?",
		options: [
			"30% withholding; Form 15CB",
			"25% withholding; Form 67 filed on or before the end of the relevant assessment year",
			"10% withholding; Form 10F only",
			"0% withholding; no form needed",
		],
		correctIndex: 1,
		explanation:
			"Valid W-8BEN reduces US dividend withholding from 30% statutory to 25% under the India-US DTAA, and FTC is claimed in India via Schedule FSI + Form 67.",
	},
	{
		id: "w12-sfa-5",
		courseId: "ce-us-equities-schedule-fa",
		chapter: 3,
		chapterTitle: "LRS TCS & RSU Valuation",
		topic: "Budget 2025/2026 LRS TCS",
		question:
			"Under RBI LRS remittances for overseas equity investing (non-education, non-medical), what annual threshold triggers Tax Collected at Source (TCS) at 20% under Section 206C(1G)?",
		options: ["₹2.5 lakh", "₹5 lakh", "₹7 lakh", "₹10 lakh per PAN per Financial Year"],
		correctIndex: 3,
		explanation:
			"Finance Act 2025 raised the annual LRS TCS threshold from ₹7 lakh to ₹10 lakh per PAN per FY; remittances above ₹10L for overseas investing attract 20% TCS (creditable in ITR).",
	},
	{
		id: "w12-sfa-6",
		courseId: "ce-us-equities-schedule-fa",
		chapter: 3,
		chapterTitle: "LRS TCS & RSU Valuation",
		topic: "RSU Peak-Balance & Double Reporting",
		question:
			"An Indian software engineer receives vested US RSUs already taxed as salary perquisite in Form 16. How must these vested shares be reported in ITR-2 Schedule FA?",
		options: [
			"Exempt from Schedule FA because TDS was deducted in Form 16",
			"Report peak value during the calendar year, closing value, and gross dividends in Schedule FA (Table A3) using SBI TT Buying Rate",
			"Only report when the shares are eventually sold",
			"Report in ITR-1 Sahaj instead",
		],
		correctIndex: 1,
		explanation:
			"TDS in Form 16 does not exempt foreign equity reporting; vested RSUs held in a foreign brokerage must be disclosed in Schedule FA Table A3 using SBI TT Buying Rate.",
	},

	// 2. Unlisted Shares, Pre-IPO & ESOP Liquidity CE (ce-unlisted-preipo-esop)
	{
		id: "w12-unl-1",
		courseId: "ce-unlisted-preipo-esop",
		chapter: 1,
		chapterTitle: "Unlisted Taxation & Holding Period",
		topic: "Unlisted Equity LTCG Rule",
		question:
			"Following Finance Act 2024 (effective July 23, 2024), what is the holding period threshold and long-term capital gains (LTCG) tax rate on unlisted Indian equity shares?",
		options: [
			"12 months; 12.5% u/s 112A with ₹1.25L exemption",
			"24 months; 12.5% u/s 112 without indexation (and no ₹1.25L exemption)",
			"36 months; 20% with mandatory indexation",
			"24 months; exempt if listed later",
		],
		correctIndex: 1,
		explanation:
			"Unlisted equity shares require >24 months holding to qualify as LTCG and are taxed u/s 112 at 12.5% without indexation and without the ₹1.25L §112A exemption.",
	},
	{
		id: "w12-unl-2",
		courseId: "ce-unlisted-preipo-esop",
		chapter: 1,
		chapterTitle: "Unlisted Taxation & Holding Period",
		topic: "Why §112A Does Not Apply",
		question:
			"Why can a retail investor who sells unlisted pre-IPO shares off-market NEVER claim the ₹1,25,000 LTCG exemption under Section 112A?",
		options: [
			"Only mutual funds qualify for §112A",
			"Because Securities Transaction Tax (STT) is NOT paid on off-market unlisted share acquisitions/transfers",
			"Because unlisted shares are always tax-free",
			"Because only NRIs can use §112A",
		],
		correctIndex: 1,
		explanation:
			"Section 112A applies strictly to listed equity/equity-oriented units where STT is paid; off-market unlisted share transfers attract stamp duty instead of STT.",
	},
	{
		id: "w12-unl-3",
		courseId: "ce-unlisted-preipo-esop",
		chapter: 2,
		chapterTitle: "SEBI ICDR Lock-In & Transfers",
		topic: "6-Month Post-IPO Lock-In",
		question:
			"Under SEBI (ICDR) Regulations, what statutory lock-in period applies after IPO listing to pre-IPO shares held by non-promoter retail/HNI investors (excluding exempted VCF/AIF/FVCI holdings)?",
		options: ["30 days", "90 days", "6 months from the date of IPO allotment", "3 years"],
		correctIndex: 2,
		explanation:
			"Pre-IPO capital held by non-promoters (other than exempted categories) is locked in for 6 months from the date of allotment in the IPO.",
	},
	{
		id: "w12-unl-4",
		courseId: "ce-unlisted-preipo-esop",
		chapter: 2,
		chapterTitle: "SEBI ICDR Lock-In & Transfers",
		topic: "Rule 11UA FMV & §56(2)(x) Trap",
		question:
			"A buyer purchases unlisted shares off-market at ₹100 per share while the Rule 11UA Fair Market Value (FMV) is ₹180 per share (total shortfall > ₹50,000). What is the immediate tax consequence for the buyer?",
		options: [
			"No tax until the buyer sells the shares",
			"The ₹80/share discount is taxed immediately in the buyer's hands as Income from Other Sources u/s 56(2)(x)",
			"The seller pays gift tax instead",
			"The difference is automatically refunded as TCS",
		],
		correctIndex: 1,
		explanation:
			"Under Section 56(2)(x), acquiring shares below Rule 11UA FMV by more than ₹50,000 triggers immediate taxation of the shortfall as Income from Other Sources for the buyer.",
	},
	{
		id: "w12-unl-5",
		courseId: "ce-unlisted-preipo-esop",
		chapter: 2,
		chapterTitle: "SEBI ICDR Lock-In & Transfers",
		topic: "Off-Market Stamp Duty",
		question:
			"What stamp duty rate applies on off-market demat transfer (non-delivery vs. delivery basis) of unlisted equity shares settled via CDSL/NSDL?",
		options: [
			"0.015% on delivery-basis transfer consideration (collected via depository)",
			"0.10% STT on both legs",
			"5% flat GST",
			"0% on all transfers",
		],
		correctIndex: 0,
		explanation:
			"Indian Stamp Act uniform rates levy 0.015% on delivery-based share transfers via depositories (paid by the transferor/buyer as applicable in off-market DIS).",
	},
	{
		id: "w12-unl-6",
		courseId: "ce-unlisted-preipo-esop",
		chapter: 3,
		chapterTitle: "ESOP Liquidity & Startup Deferral",
		topic: "ESOP Two-Stage Tax & 48m Deferral",
		question:
			"For employees of DPIIT-recognized eligible startups (§80-IAC), how long can TDS/tax payment on the ESOP exercise perquisite be deferred?",
		options: [
			"6 months from vesting",
			"Earliest of: 48 months after end of relevant AY, date of sale of shares, or date of ceasing employment",
			"10 years unconditionally",
			"No deferral exists in India",
		],
		correctIndex: 1,
		explanation:
			"Eligible startup employees defer perquisite tax collection until the earliest of 48 months post-AY, sale of the ESOP shares, or leaving the company.",
	},

	// 3. Fixed Income Desk, SEBI OBPP Bonds & §50AA MLD CE (ce-fixed-income-obpp-desk)
	{
		id: "w12-fi-1",
		courseId: "ce-fixed-income-obpp-desk",
		chapter: 1,
		chapterTitle: "Bond Pricing & Accrued Interest",
		topic: "Clean vs. Dirty Price",
		question:
			"A corporate bond trades at a quoted clean price of ₹101.20 (per ₹100 face value) with ₹2.80 accrued coupon interest since the last payout date. What dirty price does the buyer actually pay on settlement?",
		options: ["₹98.40", "₹101.20", "₹104.00", "₹100.00"],
		correctIndex: 2,
		explanation:
			"Dirty Price (Invoice/Settlement Price) = Clean Price + Accrued Interest = ₹101.20 + ₹2.80 = ₹104.00.",
	},
	{
		id: "w12-fi-2",
		courseId: "ce-fixed-income-obpp-desk",
		chapter: 1,
		chapterTitle: "Bond Pricing & Accrued Interest",
		topic: "Section 193 TDS on Listed Debentures",
		question:
			"Effective April 1, 2023, what TDS rate applies under Section 193 to interest paid to resident investors on LISTED demat corporate debentures?",
		options: ["0% (still fully exempt)", "10% TDS (exemption withdrawn)", "2% TDS", "30% TDS"],
		correctIndex: 1,
		explanation:
			"Finance Act 2023 withdrew the Section 193(ix) exemption for listed demat securities, making corporate bond interest subject to 10% TDS (residents).",
	},
	{
		id: "w12-fi-3",
		courseId: "ce-fixed-income-obpp-desk",
		chapter: 2,
		chapterTitle: "MLDs & AT1 Perpetual Bonds",
		topic: "Section 50AA MLD Taxation",
		question:
			"How are capital gains on the sale or maturity of listed Market-Linked Debentures (MLDs) taxed under Section 50AA of the Income-tax Act?",
		options: [
			"LTCG at 10% after 12 months",
			"Deemed short-term capital gains taxed at applicable slab rates regardless of holding period",
			"Tax-free if linked to Nifty 50",
			"12.5% LTCG after 24 months",
		],
		correctIndex: 1,
		explanation:
			"Section 50AA classifies gains from Market-Linked Debentures (MLDs) as short-term capital gains taxable at slab rates regardless of tenure.",
	},
	{
		id: "w12-fi-4",
		courseId: "ce-fixed-income-obpp-desk",
		chapter: 2,
		chapterTitle: "MLDs & AT1 Perpetual Bonds",
		topic: "AT1 Perpetual Bond PONV Risk",
		question:
			"What makes Basel III Additional Tier 1 (AT1) perpetual bank bonds materially riskier than senior secured NCDs?",
		options: [
			"They carry mandatory RBI deposit insurance",
			"Issuers have discretion to skip non-cumulative coupons, and bonds face permanent write-down/conversion at the Point of Non-Viability (PONV)",
			"They mature automatically in 91 days",
			"They rank ahead of secured depositors in liquidation",
		],
		correctIndex: 1,
		explanation:
			"AT1 bonds are perpetual, subordinated to senior debt and depositors, allow discretionary coupon skips, and can be written down to zero at PONV triggers.",
	},
	{
		id: "w12-fi-5",
		courseId: "ce-fixed-income-obpp-desk",
		chapter: 3,
		chapterTitle: "SEBI OBPP & G-Sec STRIPS",
		topic: "SEBI OBPP Face-Value Reduction",
		question:
			"To widen retail participation on SEBI-regulated Online Bond Platform Providers (OBPPs), SEBI reduced the minimum face value for eligible privately placed listed corporate bonds from ₹1 lakh down to:",
		options: ["₹100", "₹1,000", "₹10,000 (with a merchant banker)", "₹50,000"],
		correctIndex: 2,
		explanation:
			"SEBI lowered the minimum face value for eligible privately placed listed debt securities to ₹10,000 (subject to appointing a merchant banker) to expand retail OBPP access.",
	},
	{
		id: "w12-fi-6",
		courseId: "ce-fixed-income-obpp-desk",
		chapter: 3,
		chapterTitle: "SEBI OBPP & G-Sec STRIPS",
		topic: "Modified Duration Shock",
		question:
			"A long-duration G-Sec STRIP has a Modified Duration of 12.5 years. Ignoring convexity, approximately how much does its price change if market yields fall by 50 bps (0.50%)?",
		options: ["Falls by 6.25%", "Rises by 6.25%", "Rises by 12.50%", "Unchanged"],
		correctIndex: 1,
		explanation:
			"ΔP/P ≈ −ModDur × Δy = −12.5 × (−0.005) = +6.25% price appreciation when yields decline 50 bps.",
	},

	// 4. Loan Against Securities (LAS / LAMF) & Credit Structuring CE (ce-las-lamf-credit-desk)
	{
		id: "w12-las-1",
		courseId: "ce-las-lamf-credit-desk",
		chapter: 1,
		chapterTitle: "RBI LTV & Pledge Mechanics",
		topic: "RBI Equity vs Debt LTV Cap",
		question:
			"Under RBI regulatory guidelines for banks/NBFCs extending Loan Against Shares (LAS) or Equity Mutual Funds (LAMF), what is the standard maximum Loan-to-Value (LTV) cap on equity collateral?",
		options: ["25%", "50%", "75%", "90%"],
		correctIndex: 1,
		explanation:
			"RBI caps LTV at 50% for equity shares and equity-oriented mutual funds (debt MFs and sovereign bonds typically carry higher LTVs such as 70–80% per lender policy).",
	},
	{
		id: "w12-las-2",
		courseId: "ce-las-lamf-credit-desk",
		chapter: 1,
		chapterTitle: "RBI LTV & Pledge Mechanics",
		topic: "Depository Pledge Ownership",
		question:
			"When a client pledges mutual fund units digitally via MFCentral/CAMS/KFintech or shares via CDSL/NSDL for LAMF/LAS, who retains beneficial ownership and dividend/NAV upside?",
		options: [
			"The lending bank permanently takes title",
			"The borrower retains beneficial ownership, dividends, and NAV appreciation while lien is marked",
			"SEBI holds ownership until repayment",
			"AMC freezes all NAV movement",
		],
		correctIndex: 1,
		explanation:
			"Under a statutory pledge (lien marking), beneficial ownership stays with the borrower; units cannot be sold without lender release unless a default liquidation occurs.",
	},
	{
		id: "w12-las-3",
		courseId: "ce-las-lamf-credit-desk",
		chapter: 2,
		chapterTitle: "Margin Calls & Overdraft Math",
		topic: "Margin-Call Shortfall Trigger",
		question:
			"A client pledges ₹20 lakh of equity MFs at 50% LTV (₹10 lakh limit, fully drawn). If a market correction drops collateral value to ₹16 lakh, what is the maximum permissible loan at 50% LTV and immediate shortfall?",
		options: [
			"Max loan ₹10 lakh; ₹0 shortfall",
			"Max loan ₹8 lakh; ₹2 lakh margin shortfall to cure via cash or extra units",
			"Max loan ₹4 lakh; ₹6 lakh shortfall",
			"Automatic waiver for 1 year",
		],
		correctIndex: 1,
		explanation:
			"50% of ₹16 lakh = ₹8 lakh permissible limit. Against ₹10 lakh drawn, the borrower faces a ₹2 lakh margin shortfall (typically cured within T+7 or lender SLA).",
	},
	{
		id: "w12-las-4",
		courseId: "ce-las-lamf-credit-desk",
		chapter: 2,
		chapterTitle: "Margin Calls & Overdraft Math",
		topic: "OD Interest Calculation",
		question:
			"An HNI is sanctioned a ₹50 lakh LAMF overdraft limit at 9.5% p.a., but only withdraws ₹10 lakh for 30 days. On what principal is interest charged?",
		options: [
			"On the full ₹50 lakh sanctioned limit for 365 days",
			"Only on the ₹10 lakh actually utilized for the 30 days drawn",
			"Double the drawn amount",
			"No interest is charged on overdrafts",
		],
		correctIndex: 1,
		explanation:
			"Unlike a term loan, LAS/LAMF structured as an overdraft charges interest strictly on daily utilized balance, making it efficient for short-term liquidity.",
	},
	{
		id: "w12-las-5",
		courseId: "ce-las-lamf-credit-desk",
		chapter: 3,
		chapterTitle: "Suitability & Tax Arbitrage",
		topic: "Selling vs. Pledging Tax Check",
		question:
			"Why do wealth advisors often compare LAMF borrowing costs against redeeming long-term equity holdings for a 6-month bridge need?",
		options: [
			"Because pledging guarantees higher equity returns",
			"Because redemption can trigger 12.5% LTCG tax and interrupt compounding, whereas short-term OD interest may cost less (subject to risk tolerance & margin buffers)",
			"Because LAMF interest is always 100% tax-deductible for personal vacations",
			"Because redemption is illegal",
		],
		correctIndex: 1,
		explanation:
			"Short-term liquidity via LAMF avoids immediate capital gains tax realization and exit loads, though advisors must disclose margin-call and market-volatility risks.",
	},
	{
		id: "w12-las-6",
		courseId: "ce-las-lamf-credit-desk",
		chapter: 3,
		chapterTitle: "Suitability & Tax Arbitrage",
		topic: "Collateral Quality & Concentration",
		question:
			"Which collateral pool is MOST suitable for minimizing forced-liquidation risk under a 45% drawn LAMF facility?",
		options: [
			"A single thinly traded micro-cap stock",
			"A diversified large-cap index / high-grade short-duration debt MF basket",
			"Weekly out-of-the-money options",
			"Suspended illiquid securities",
		],
		correctIndex: 1,
		explanation:
			"Diversified large-cap funds or high-grade debt funds exhibit lower drawdown volatility and tighter liquidity spreads, sharply reducing margin-call risk.",
	},

	// 5. REITs, InvITs & SEBI SM-REITs Yield & Tax Specialist (reits-invits-smreits)
	{
		id: "w12-reit-1",
		courseId: "reits-invits-smreits",
		chapter: 1,
		chapterTitle: "SEBI REIT & SM-REIT Framework",
		topic: "SM-REIT Size & Minimum Ticket",
		question:
			"Under SEBI's Small & Medium REITs (SM-REITs) regulations (2024), what is the permitted asset size range per scheme and minimum investor subscription size?",
		options: [
			"₹10–50 Cr; ₹1 lakh minimum",
			"₹50–500 Cr; ₹10 lakh minimum investment per investor",
			"₹500–5,000 Cr; ₹50 lakh minimum",
			"No cap; ₹500 SIP",
		],
		correctIndex: 1,
		explanation:
			"SM-REITs regulate fractional commercial real estate schemes valued between ₹50 Cr and ₹500 Cr with a minimum ticket size of ₹10 lakh per investor.",
	},
	{
		id: "w12-reit-2",
		courseId: "reits-invits-smreits",
		chapter: 1,
		chapterTitle: "SEBI REIT & SM-REIT Framework",
		topic: "Mandatory 90% NDCF Distribution",
		question:
			"Under SEBI REIT and InvIT Regulations, what minimum percentage of Net Distributable Cash Flows (NDCF) must be distributed to unitholders?",
		options: ["50% annually", "75% annually", "90% (at least semi-annually for REITs)", "100% monthly"],
		correctIndex: 2,
		explanation:
			"REITs and InvITs are mandated to distribute at least 90% of their Net Distributable Cash Flows (NDCF) to unitholders.",
	},
	{
		id: "w12-reit-3",
		courseId: "reits-invits-smreits",
		chapter: 2,
		chapterTitle: "Section 115UA Distribution Tax",
		topic: "3-Way NDCF Tax Split",
		question:
			"Under Section 115UA, if a REIT/InvIT SPV HAS opted for the concessional corporate tax regime (§115BAA), how is the DIVIDEND component of NDCF taxed in a resident individual's hands?",
		options: [
			"Completely tax-exempt u/s 10(23FD)",
			"Taxable at the unitholder's applicable income-tax slab rate",
			"Flat 5% final tax",
			"Exempt up to ₹1.25 lakh",
		],
		correctIndex: 1,
		explanation:
			"Dividends are exempt u/s 10(23FD) ONLY if the underlying SPV has NOT opted for §115BAA; if it opted for §115BAA, dividends are taxable at slab rates.",
	},
	{
		id: "w12-reit-4",
		courseId: "reits-invits-smreits",
		chapter: 2,
		chapterTitle: "Section 115UA Distribution Tax",
		topic: "Repayment of Debt (§56(2)(xii))",
		question:
			"How is 'Repayment of Debt' distributed by a REIT/InvIT taxed when cumulative distributions exceed the unitholder's original issue price / cost of acquisition?",
		options: [
			"Always tax-free forever",
			"Excess over adjusted cost is taxed as Income from Other Sources u/s 56(2)(xii)",
			"Taxed as business income u/s 28",
			"Subject to STT only",
		],
		correctIndex: 1,
		explanation:
			"Debt-repayment payouts first reduce the unit's cost basis; any cumulative excess over cost is taxed as Income from Other Sources u/s 56(2)(xii).",
	},
	{
		id: "w12-reit-5",
		courseId: "reits-invits-smreits",
		chapter: 3,
		chapterTitle: "Valuation & Capital Gains",
		topic: "REIT 80% Completed Asset Rule",
		question:
			"Under SEBI REIT Regulations, at least what share of the REIT's total asset value must be invested in completed and rent/income-generating properties?",
		options: ["50%", "65%", "80%", "100%"],
		correctIndex: 2,
		explanation:
			"Mainboard REITs must hold ≥80% of value in completed, rent-generating properties, limiting under-construction exposure to ≤20%.",
	},
	{
		id: "w12-reit-6",
		courseId: "reits-invits-smreits",
		chapter: 3,
		chapterTitle: "Valuation & Capital Gains",
		topic: "Listed REIT LTCG Holding Period",
		question:
			"Post Finance Act 2024, what is the holding period for listed REIT/InvIT units (STT-paid) to qualify for 12.5% LTCG under Section 112A?",
		options: ["6 months", "12 months (reduced from 36 months)", "24 months", "36 months"],
		correctIndex: 1,
		explanation:
			"Finance Act 2024 harmonized listed REIT/InvIT LTCG holding period down from 36 months to 12 months (taxed at 12.5% above the ₹1.25L aggregate §112A threshold).",
	},

	// 6. GIFT City IFSC Fund Management (FME / FIF) (gift-ifsc-fme-fema)
	{
		id: "w12-gift-1",
		courseId: "gift-ifsc-fme-fema",
		chapter: 1,
		chapterTitle: "IFSCA FME Regulations",
		topic: "Three FME Categories",
		question:
			"Under IFSCA (Fund Management) Regulations, which three tiers of Fund Management Entities (FMEs) can be registered in GIFT City IFSC?",
		options: [
			"Tier 1, Tier 2, and Tier 3 AMC",
			"Authorized FME, Registered FME (Non-Retail), and Registered FME (Retail)",
			"Category I, II, and III only",
			"Domestic MFD, RIA, and Broker",
		],
		correctIndex: 1,
		explanation:
			"IFSCA replaces SEBI's product-by-product licensing with entity-level FME registration: Authorized, Registered (Non-Retail), and Registered (Retail).",
	},
	{
		id: "w12-gift-2",
		courseId: "gift-ifsc-fme-fema",
		chapter: 1,
		chapterTitle: "IFSCA FME Regulations",
		topic: "Family Investment Fund (FIF)",
		question:
			"What minimum corpus must a single-family Family Investment Fund (FIF) in GIFT City IFSC build and maintain within 3 years of receiving registration?",
		options: ["USD 1 million", "USD 5 million", "USD 10 million", "USD 100 million"],
		correctIndex: 2,
		explanation:
			"An IFSCA-registered FIF pooling solely single-family wealth must achieve and maintain a minimum corpus of USD 10 million within 3 years.",
	},
	{
		id: "w12-gift-3",
		courseId: "gift-ifsc-fme-fema",
		chapter: 2,
		chapterTitle: "IFSC Tax Incentives",
		topic: "Section 80LA Tax Holiday",
		question:
			"What Income-tax Act deduction can an eligible GIFT City IFSC unit claim on its qualifying business profits under Section 80LA?",
		options: [
			"25% deduction for 3 years",
			"100% deduction for any 10 consecutive years out of a 15-year block",
			"50% deduction for 5 years only",
			"No tax incentive exists",
		],
		correctIndex: 1,
		explanation:
			"Under Section 80LA, eligible IFSC units enjoy a 100% income-tax holiday for 10 consecutive assessment years chosen within 15 years of permission.",
	},
	{
		id: "w12-gift-4",
		courseId: "gift-ifsc-fme-fema",
		chapter: 2,
		chapterTitle: "IFSC Tax Incentives",
		topic: "Section 10(4D) Specified Fund Exemption",
		question:
			"Which Income-tax Act section provides tax exemption on specified income (e.g., capital gains on non-equity derivatives/offshore securities) earned by qualifying IFSC Category III AIFs for non-resident investors?",
		options: ["Section 80C", "Section 10(4D)", "Section 194N", "Section 44AD"],
		correctIndex: 1,
		explanation:
			"Section 10(4D) grants targeted pass-through/entity-level exemptions to specified IFSC funds attributable to non-resident unitholders.",
	},
	{
		id: "w12-gift-5",
		courseId: "gift-ifsc-fme-fema",
		chapter: 3,
		chapterTitle: "LRS & Global Access",
		topic: "Resident LRS Cap into IFSC",
		question:
			"Under RBI's Liberalised Remittance Scheme (LRS), what is the annual outward limit per resident individual eligible to invest in foreign securities via GIFT City IFSC?",
		options: ["USD 50,000", "USD 100,000", "USD 250,000 per Financial Year", "USD 1 million"],
		correctIndex: 2,
		explanation:
			"Resident individuals may remit up to USD 250,000 per financial year under LRS for permitted capital/current account transactions, including GIFT IFSC outbound funds.",
	},
	{
		id: "w12-gift-6",
		courseId: "gift-ifsc-fme-fema",
		chapter: 3,
		chapterTitle: "LRS & Global Access",
		topic: "IFSC Regulator vs. Domestic",
		question:
			"Which unified statutory authority regulates banking (IBUs), capital markets, insurance, and fund management inside GIFT City IFSC?",
		options: ["SEBI alone", "IFSCA (International Financial Services Centres Authority)", "AMFI", "IRDAI alone"],
		correctIndex: 1,
		explanation:
			"IFSCA operates as the unified single-window regulator consolidating powers of RBI, SEBI, IRDAI, and PFRDA inside India's IFSC.",
	},

	// 7. FEMA Cross-Border Structuring: FDI, ODI & Reverse-Flip (fema-fdi-odi-structuring)
	{
		id: "w12-fema-1",
		courseId: "fema-fdi-odi-structuring",
		chapter: 1,
		chapterTitle: "RBI OI Rules 2022 (ODI vs OPI)",
		topic: "10% Equity Control Threshold",
		question:
			"Under RBI's Overseas Investment (OI) Rules, 2022, investment in what minimum stake of a foreign LISTED entity (or any unlisted foreign entity) classifies as ODI rather than OPI?",
		options: ["1%", "5%", "10% or more of paid-up equity capital (or with control)", "51%"],
		correctIndex: 2,
		explanation:
			"Under OI Rules 2022, any investment in an unlisted foreign entity, or ≥10% (or with control) in a listed foreign entity, qualifies as Overseas Direct Investment (ODI).",
	},
	{
		id: "w12-fema-2",
		courseId: "fema-fdi-odi-structuring",
		chapter: 1,
		chapterTitle: "RBI OI Rules 2022 (ODI vs OPI)",
		topic: "Round-Tripping 2-Layer Limit",
		question:
			"Under RBI OI Rules 2022 (Rule 19(3)), an Indian entity investing in a foreign entity that in turn invests back into India ('ODI-FDI structure') must ensure the structure does NOT result in more than how many layers of subsidiaries?",
		options: ["1 layer", "2 layers of subsidiaries", "5 layers", "Unlimited layers"],
		correctIndex: 1,
		explanation:
			"Rule 19(3) permits ODI-FDI structures subject to a strict cap of 2 layers of subsidiaries (removing the earlier blanket ban on round-tripping).",
	},
	{
		id: "w12-fema-3",
		courseId: "fema-fdi-odi-structuring",
		chapter: 2,
		chapterTitle: "FIRMS Reporting (FC-GPR / FC-TRS)",
		topic: "Form FC-GPR Filing Deadline",
		question:
			"After an Indian company allots equity shares to a non-resident investor under FDI, within how many days must Form FC-GPR be filed on RBI's FIRMS portal?",
		options: ["7 days", "15 days", "30 days from the date of issue/allotment", "180 days"],
		correctIndex: 2,
		explanation:
			"Form FC-GPR must be reported via the Single Master Form (SMF) on RBI's FIRMS portal within 30 days of share allotment.",
	},
	{
		id: "w12-fema-4",
		courseId: "fema-fdi-odi-structuring",
		chapter: 2,
		chapterTitle: "FIRMS Reporting (FC-GPR / FC-TRS)",
		topic: "Form FC-TRS Deadline",
		question:
			"When shares of an Indian company are transferred between a resident and a non-resident (secondary FDI sale), what is the Form FC-TRS filing deadline?",
		options: [
			"15 days from agreement",
			"60 days from the date of transfer or date of receipt/remittance of funds, whichever is earlier",
			"End of the next calendar year",
			"90 days after AGM",
		],
		correctIndex: 1,
		explanation:
			"Form FC-TRS must be filed within 60 days from the transfer of capital instruments or receipt/remittance of consideration, whichever is earlier.",
	},
	{
		id: "w12-fema-5",
		courseId: "fema-fdi-odi-structuring",
		chapter: 3,
		chapterTitle: "FLA, Reverse-Flip & Compounding",
		topic: "Annual FLA Return Deadline",
		question:
			"By what annual date must all Indian companies and LLPs that have received FDI or made ODI file the Foreign Liabilities and Assets (FLA) Return with RBI?",
		options: ["March 31", "June 30", "July 15 every year", "October 31"],
		correctIndex: 2,
		explanation:
			"RBI mandates filing the Annual FLA Return on the FLAIR portal on or before July 15 each year (based on provisional accounts if audited numbers are pending).",
	},
	{
		id: "w12-fema-6",
		courseId: "fema-fdi-odi-structuring",
		chapter: 3,
		chapterTitle: "FLA, Reverse-Flip & Compounding",
		topic: "FEMA §15 Compounding",
		question:
			"Which mechanism under Section 15 of FEMA 1999 allows an entity to voluntarily admit a reporting/technical contravention, pay a regulated penalty, and close the case without prolonged litigation?",
		options: [
			"Arbitration Tribunal",
			"Compounding of Contraventions before RBI (or ED where applicable)",
			"Writ Petition under Article 32",
			"Ignoring until next audit",
		],
		correctIndex: 1,
		explanation:
			"Section 15 enables voluntary compounding of FEMA contraventions (excluding PMLA-linked offenses) to regularize past lapses cleanly.",
	},
];
