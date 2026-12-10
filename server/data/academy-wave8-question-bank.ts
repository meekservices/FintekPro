/**
 * FintekPro Academy — Original MCQ Question Bank (Wave 8 Expansion)
 *
 * 100% original, FintekPro-authored exam-prep questions across 8 new courses (7 tracks):
 * - Islamic Finance & Sukuk (CISI IFQ / AAOIFI): islamic-finance-ifq
 * - GIFT City Aircraft & Ship Leasing (IFSCA): gift-aviation-shipping
 * - Asset Reconstruction (ARCs) & Distressed Debt: arc-distressed-debt
 * - RBI Microfinance (NBFC-MFI) & SFB Governance: rbi-mfi-sfb
 * - Municipal Bonds (SEBI ILMDS), SDLs & VGF: muni-bonds-vgf
 * - Sector Valuation Labs: saas-fintech-val, pharma-hospital-val
 * - Global Mobility, Expat Tax & CXO Compensation: expat-mobility-comp
 *
 * Trademark Compliance (BRAND-POLICY v1.0):
 * Original instructional items only; zero reproduction of official CISI, AAOIFI, IFSCA, RBI, or SEBI exam items.
 */

import type { NismPracticeQuestion } from "../services/nism-lms-service";

export const ACADEMY_WAVE8_QUESTION_BANK: NismPracticeQuestion[] = [
	// =========================================================================
	// ISLAMIC FINANCE & SUKUK (CISI IFQ / AAOIFI)
	// =========================================================================
	{
		id: "isl-fin-101",
		courseId: "islamic-finance-ifq",
		chapter: 1,
		chapterTitle: "Shariah Core Prohibitions (Riba, Gharar, Maysir)",
		topic: "Riba vs Gharar vs Maysir",
		question:
			"In Islamic Finance (CISI IFQ / AAOIFI), the prohibition of interest/usury is known as ______, excessive contractual uncertainty/ambiguity is ______, and gambling/pure speculation is ______:",
		options: [
			"Riba; Gharar; Maysir",
			"Gharar; Riba; Zakat",
			"Maysir; Murabaha; Ijara",
			"Sukuk; Takaful; Wakala",
		],
		correctIndex: 0,
		explanation:
			"Islamic finance rests on avoiding Riba (interest), Gharar (excessive uncertainty), Maysir (gambling), and Haram sectors, requiring real-asset backing and risk-sharing.",
	},
	{
		id: "isl-fin-102",
		courseId: "islamic-finance-ifq",
		chapter: 2,
		chapterTitle: "Murabaha & Ijara Financing Contracts",
		topic: "Murabaha Cost-Plus Sale",
		question:
			"How does a Shariah-compliant Murabaha contract finance an asset purchase without charging conventional interest?",
		options: [
			"The bank lends cash directly at 8% floating interest",
			"The Islamic bank purchases the underlying asset first (taking genuine ownership risk) and resells it to the client on deferred payment at an explicitly disclosed Cost + Fixed Profit Mark-up",
			"The bank charges compounding late penalties as profit",
			"No underlying physical asset exists",
		],
		correctIndex: 1,
		explanation:
			"Murabaha is a transparent cost-plus deferred sale; because the bank owns the asset prior to resale, the mark-up is trading profit rather than Riba.",
	},
	{
		id: "isl-fin-103",
		courseId: "islamic-finance-ifq",
		chapter: 3,
		chapterTitle: "Profit-and-Loss Sharing (Mudaraba vs Musharaka)",
		topic: "Loss Allocation in Mudaraba",
		question:
			"In a Mudaraba partnership between a capital provider (Rab-ul-Maal) and an entrepreneur/fund manager (Mudarib), how are financial losses allocated (assuming no negligence or misconduct by the Mudarib)?",
		options: [
			"Split 50/50 between both parties",
			"Borne 100% by the capital provider (Rab-ul-Maal), while the Mudarib loses their time and effort (receiving zero profit share)",
			"Borne 100% by the Mudarib",
			"Guaranteed by the central bank",
		],
		correctIndex: 1,
		explanation:
			"In Mudaraba, profits are shared by agreed ratio, while financial loss falls solely on the Rab-ul-Maal (unlike Musharaka where both contribute capital and share losses strictly in proportion to capital contributed).",
	},
	{
		id: "isl-fin-104",
		courseId: "islamic-finance-ifq",
		chapter: 4,
		chapterTitle: "Sukuk (Islamic Certificates) vs Conventional Bonds",
		topic: "Asset-Backed / Asset-Based Ownership",
		question:
			"What is the fundamental structural distinction between a Sukuk (e.g., Sukuk al-Ijara) and a conventional corporate bond?",
		options: [
			"A conventional bond is a pure debt IOU paying interest, whereas a Sukuk represents undivided beneficial ownership in an underlying Shariah-compliant tangible asset/usufruct generating periodic rental/profit distributions",
			"Sukuk cannot be listed on exchanges like Nasdaq Dubai or LSE",
			"Sukuk pay fixed guaranteed interest",
			"Sukuk have zero credit risk",
		],
		correctIndex: 0,
		explanation:
			"Sukuk holders hold proportionate beneficial ownership in the underlying asset/pool via an SPV rather than a mere interest-bearing debt obligation.",
	},
	{
		id: "isl-fin-105",
		courseId: "islamic-finance-ifq",
		chapter: 5,
		chapterTitle: "Takaful (Islamic Insurance)",
		topic: "Tabarru (Mutual Contribution Pool)",
		question:
			"How does Takaful overcome the Gharar and Maysir concerns of conventional commercial insurance?",
		options: [
			"By pooling participants' voluntary donations (Tabarru) into a mutual risk fund managed by a Takaful operator on a Wakala (agency fee) or Mudaraba basis, with underwriting surplus shared back with participants",
			"By investing 100% in conventional bank bonds",
			"By denying all claims",
			"By eliminating underwriting",
		],
		correctIndex: 0,
		explanation:
			"Takaful replaces risk transfer for commercial profit with mutual risk-sharing (Tabarru) among policyholders.",
	},
	{
		id: "isl-fin-106",
		courseId: "islamic-finance-ifq",
		chapter: 6,
		chapterTitle: "AAOIFI Shariah Equity Screening",
		topic: "Quantitative Leverage & Non-Permissible Income Caps",
		question:
			"Under AAOIFI Shariah equity screening standards (used for Nifty Shariah / DJIM / S&P Shariah indices), what are the typical maximum thresholds for interest-bearing debt and non-permissible revenue?",
		options: [
			"Interest-bearing debt < 30%–33% of market cap/assets AND non-permissible income < 5% of total revenue (requiring dividend purification)",
			"Debt < 90% and non-permissible income < 50%",
			"Zero debt strictly (0.0%)",
			"No quantitative ratios exist",
		],
		correctIndex: 0,
		explanation:
			"AAOIFI screens out Haram core businesses and caps interest-bearing debt (<30% of market cap), interest-bearing deposits (<30%), and impure revenue (<5%, purified via charity).",
	},

	// =========================================================================
	// GIFT CITY AIRCRAFT & SHIP LEASING (IFSCA)
	// =========================================================================
	{
		id: "gift-ls-101",
		courseId: "gift-aviation-shipping",
		chapter: 1,
		chapterTitle: "IFSCA Aircraft & Ship Leasing Framework",
		topic: "Why India Built GIFT City Leasing Hub",
		question:
			"Prior to GIFT City (IFSCA) aircraft leasing regulations, over 80% of Indian commercial aircraft were leased via Ireland/Singapore. What core advantage makes GIFT IFSC competitive for aircraft and ship lessors?",
		options: [
			"10-year 100% corporate tax holiday (§80LA), exemption from capital gains on aircraft/ship transfer by IFSC units, zero GST on lease rentals imported via IFSC, and exemption from withholding tax on foreign lender interest",
			"Mandatory 40% corporate tax",
			"Ban on USD financing",
			"Zero safety regulations",
		],
		correctIndex: 0,
		explanation:
			"GIFT City's §80LA tax holiday + WHT exemptions + unified IFSCA licensing allows global and Indian lessors to domicile aircraft/ship SPVs onshore in India.",
	},
	{
		id: "gift-ls-102",
		courseId: "gift-aviation-shipping",
		chapter: 2,
		chapterTitle: "Operating Lease vs Finance Lease (Wet vs Dry)",
		topic: "ACMI (Wet Lease) vs Dry Lease",
		question:
			"In international aviation finance, what distinguishes a 'Dry Lease' from a 'Wet Lease' (ACMI)?",
		options: [
			"A Dry Lease provides ONLY the aircraft (lessee airline supplies crew, maintenance, insurance & operates under its own AOC), whereas a Wet Lease (ACMI) provides Aircraft, Crew, Maintenance, and Insurance",
			"Dry leases apply only to cargo ships",
			"Wet leases never involve airlines",
			"Dry leases transfer legal ownership on Day 1",
		],
		correctIndex: 0,
		explanation:
			"Standard commercial airline fleet financing uses Dry Operating Leases (typically 8–12 years), while Wet Leases (ACMI) fill short-term seasonal capacity gaps.",
	},
	{
		id: "gift-ls-103",
		courseId: "gift-aviation-shipping",
		chapter: 3,
		chapterTitle: "Cape Town Convention & IBC Moratorium Carve-Out",
		topic: "MCA Oct 2023 Cape Town Notification",
		question:
			"Why did India's October 2023 MCA notification exempting aircraft, aircraft engines, and airframes from the IBC Section 14 Moratorium dramatically lower aircraft leasing costs for Indian airlines?",
		options: [
			"It gave global aircraft lessors enforceable Cape Town Convention repossession rights within 60 days upon airline insolvency (avoiding prolonged NCLT stays like Go First), boosting India's AWG compliance score",
			"It banned foreign lessors",
			"It doubled aviation fuel tax",
			"It eliminated aircraft insurance",
		],
		correctIndex: 0,
		explanation:
			"Exempting Cape Town Convention aviation assets from IBC §14 moratorium restores lessor certainty of timely deregistration/repossession, cutting risk premiums on Indian airline leases.",
	},
	{
		id: "gift-ls-104",
		courseId: "gift-aviation-shipping",
		chapter: 4,
		chapterTitle: "Maintenance Reserves & Security Deposits",
		topic: "Purpose of Maintenance Reserves (Supplemental Rent)",
		question:
			"Why do aircraft lessors collect monthly flight-hour / flight-cycle 'Maintenance Reserves' from airlines in addition to basic monthly lease rent?",
		options: [
			"To fund major scheduled engine overhauls, landing-gear, and airframe C/D-checks — protecting the lessor's residual asset value if the airline defaults mid-lease",
			"To pay airport landing fees",
			"To buy passenger catering",
			"As a refundable tax credit",
		],
		correctIndex: 0,
		explanation:
			"Aircraft engines lose millions in value between shop visits; maintenance reserves ensure cash is ring-fenced for heavy maintenance restoration.",
	},
	{
		id: "gift-ls-105",
		courseId: "gift-aviation-shipping",
		chapter: 5,
		chapterTitle: "Ship Leasing & Maritime Finance (IFSCA)",
		topic: "Bareboat Charter vs Time Charter",
		question:
			"In GIFT City maritime leasing, which charter structure is the direct shipping equivalent of an aviation 'Dry Lease' (where the charterer appoints the crew and operates the vessel)?",
		options: ["Voyage Charter", "Bareboat Charter (Demise Charter)", "Time Charter", "Spot Freight"],
		correctIndex: 1,
		explanation:
			"Under a Bareboat (Demise) Charter, the lessor delivers only the vessel hull/machinery and the charterer assumes full crewing, technical management, and insurance.",
	},
	{
		id: "gift-ls-106",
		courseId: "gift-aviation-shipping",
		chapter: 6,
		chapterTitle: "Residual Value Risk & JOLCO / Export Credit",
		topic: "Lessor Residual Value Risk",
		question:
			"In an 8-year Operating Lease of a brand-new narrowbody jet (economic life 25 years), who bears the Residual Value Risk at the end of Year 8?",
		options: [
			"The lessee airline",
			"The Lessor (owner SPV), who must re-lease or sell the aircraft at Year-8 prevailing market value",
			"The airport authority",
			"The engine manufacturer automatically",
		],
		correctIndex: 1,
		explanation:
			"Operating lessors bear residual value and re-marketing risk, which is why liquid narrowbody fleets (A320neo / B737 MAX) command tighter financing spreads than niche widebodies.",
	},

	// =========================================================================
	// ASSET RECONSTRUCTION (ARCs) & DISTRESSED DEBT INVESTING
	// =========================================================================
	{
		id: "arc-dd-101",
		courseId: "arc-distressed-debt",
		chapter: 1,
		chapterTitle: "RBI ARC Master Directions & NOF",
		topic: "Minimum Net Owned Fund (NOF) for ARCs",
		question:
			"Under RBI's revised regulatory framework for Asset Reconstruction Companies (ARCs, 2022–2026 glide path), what is the enhanced minimum Net Owned Fund (NOF) requirement for ARCs in India?",
		options: ["₹10 Crore", "₹100 Crore", "₹300 Crore (raised from ₹100 Crore by March 2026)", "₹1,000 Crore"],
		correctIndex: 2,
		explanation:
			"RBI raised minimum NOF for ARCs from ₹100 Cr to ₹300 Cr (with a glide path to ₹200 Cr by Mar 2024 and ₹300 Cr by Mar 2026) and permitted well-capitalized ARCs (NOF ≥ ₹1,000 Cr) to act as Resolution Applicants under IBC.",
	},
	{
		id: "arc-dd-102",
		courseId: "arc-distressed-debt",
		chapter: 2,
		chapterTitle: "Security Receipts (SRs) & 15:85 Structure",
		topic: "ARC Minimum Skin-in-the-Game in SRs",
		question:
			"When an ARC acquires a stressed loan pool from a bank via an ARC Trust issuing Security Receipts (SRs), what minimum percentage of SRs MUST the ARC subscribe and hold under RBI's revised 2022 norms?",
		options: [
			"Zero — banks hold 100%",
			"Minimum 15% of the transferors' investment in SRs OR 2.5% of total SRs issued (whichever is higher), aligning ARC incentives with recovery",
			"100% cash upfront always",
			"50% minimum",
		],
		correctIndex: 1,
		explanation:
			"RBI revised ARC SR investment norms to 15% of transferor SR holdings or 2.5% of total SRs issued (higher of the two), encouraging cash deals while ensuring skin-in-the-game.",
	},
	{
		id: "arc-dd-103",
		courseId: "arc-distressed-debt",
		chapter: 3,
		chapterTitle: "Swiss Challenge Method & Price Discovery",
		topic: "How Swiss Challenge Works in Stressed Asset Sales",
		question:
			"When a bank receives a binding anchor bid from ARC-1 to buy a ₹500 Cr NPA portfolio and runs a 'Swiss Challenge' auction, what happens if ARC-2 submits a higher counter-bid?",
		options: [
			"ARC-2 wins automatically without recourse",
			"ARC-1 (the anchor bidder) gets the Right of First Refusal (ROFR) to match ARC-2's higher bid; if ARC-1 matches, ARC-1 wins, else ARC-2 wins",
			"The auction is cancelled",
			"The borrower gets to bid at 10% value",
		],
		correctIndex: 1,
		explanation:
			"Swiss Challenge combines anchor-bidder price discovery with transparent competitive tension and ROFR to maximize bank recovery.",
	},
	{
		id: "arc-dd-104",
		courseId: "arc-distressed-debt",
		chapter: 4,
		chapterTitle: "SR Recovery Rating & Management Fees",
		topic: "RR1 to RR5 Recovery Rating Scale",
		question:
			"For Security Receipts (SRs) issued by Indian ARCs, what does a Credit Rating Agency's 'RR1' recovery rating signify?",
		options: [
			"Expected recovery of 0%–25%",
			"Highest expected recovery band: 100%–150% of the face value of Security Receipts",
			"Guaranteed sovereign payout",
			"Default status",
		],
		correctIndex: 1,
		explanation:
			"RBI mandates periodic CRA Recovery Ratings for SRs: RR1+ (>150%), RR1 (100%–150%), RR2 (75%–100%), RR3 (50%–75%), RR4 (25%–50%), RR5 (0%–25%).",
	},
	{
		id: "arc-dd-105",
		courseId: "arc-distressed-debt",
		chapter: 5,
		chapterTitle: "Special Situations Funds (SSFs) & Fulcrum Security",
		topic: "Fulcrum Security in Distressed Investing",
		question:
			"In distressed debt / special situations investing, what is the 'Fulcrum Security' of a bankrupt company?",
		options: [
			"Common equity shares",
			"The specific class of debt sitting at the exact breakpoint of the Enterprise Value waterfall — partially impaired and therefore most likely to convert into controlling post-reorganization equity",
			"Trade payables",
			"Risk-free Treasury bills",
		],
		correctIndex: 1,
		explanation:
			"Distressed funds target the fulcrum tranche (buying at a deep discount to par) to gain control of the Committee of Creditors and capture post-restructuring equity upside.",
	},
	{
		id: "arc-dd-106",
		courseId: "arc-distressed-debt",
		chapter: 6,
		chapterTitle: "NARCL (India's Bad Bank) & IDRCL",
		topic: "NARCL 15:85 Government-Guaranteed SRs",
		question:
			"In India's National Asset Reconstruction Company Ltd (NARCL — 'Bad Bank') structure for legacy large NPAs (>₹500 Cr), what makes NARCL Security Receipts uniquely attractive to public-sector banks?",
		options: [
			"15% upfront cash + 85% Security Receipts backed by a sovereign Government of India guarantee (covering shortfall between face value of SRs and actual realization)",
			"100% equity swap",
			"Zero recovery expectation",
			"Exemption from RBI supervision",
		],
		correctIndex: 0,
		explanation:
			"NARCL acquires stressed assets (15% cash + 85% GoI-guaranteed SRs), while IDRCL serves as the operational resolution and turnaround manager.",
	},

	// =========================================================================
	// RBI MICROFINANCE (NBFC-MFI) & SMALL FINANCE BANK GOVERNANCE
	// =========================================================================
	{
		id: "mfi-sfb-101",
		courseId: "rbi-mfi-sfb",
		chapter: 1,
		chapterTitle: "RBI Master Direction on Microfinance Loans (2022)",
		topic: "Collateral-Free Household Income Threshold",
		question:
			"Under RBI's Master Direction – Regulatory Framework for Microfinance Loans (2022), a 'Microfinance Loan' is uniformly defined (across Banks, SFBs, and NBFC-MFIs) as a collateral-free loan to a household with annual household income up to:",
		options: ["₹1,25,000", "₹3,00,000 (irrespective of rural or urban location)", "₹6,00,000", "₹10,00,000"],
		correctIndex: 1,
		explanation:
			"RBI abolished the old rural/urban income split and standardized the collateral-free microfinance household income cap at ₹3,00,000 across all regulated lenders.",
	},
	{
		id: "mfi-sfb-102",
		courseId: "rbi-mfi-sfb",
		chapter: 2,
		chapterTitle: "50% Cross-Lender FOIR Cap",
		topic: "Household Debt-Service Ceiling",
		question:
			"To prevent borrower over-indebtedness in microfinance, what MAXIMUM percentage of monthly household income can go toward TOTAL debt repayments (including ALL existing microfinance AND non-microfinance loans across ALL lenders)?",
		options: ["25%", "50% of monthly household income", "75%", "No cap applies"],
		correctIndex: 1,
		explanation:
			"RBI's 2022 framework mandates a strict 50% FOIR cap on total household debt obligations across all lenders, verified via credit bureau (CIC) data before sanction.",
	},
	{
		id: "mfi-sfb-103",
		courseId: "rbi-mfi-sfb",
		chapter: 3,
		chapterTitle: "NBFC-MFI Qualifying Assets & Pricing",
		topic: "Qualifying Assets Floor & Interest Rate Freedom",
		question:
			"Under RBI's 2022 Microfinance rules, what minimum percentage of an NBFC-MFI's total assets (net of intangible assets) must be 'Qualifying Microfinance Loans', and how are interest rates regulated?",
		options: [
			"Minimum 75% Qualifying Assets (reduced from 85%); RBI removed the rigid margin cap, requiring Board-approved non-usurious pricing + mandatory KFS factsheet",
			"100% Qualifying Assets with a fixed 12% cap",
			"25% Qualifying Assets",
			"No KFS required",
		],
		correctIndex: 0,
		explanation:
			"RBI reduced the NBFC-MFI qualifying asset threshold from 85% to 75% and replaced the rigid 10%/12% margin cap with transparent Board-approved risk-based pricing and mandatory Key Fact Statements.",
	},
	{
		id: "mfi-sfb-104",
		courseId: "rbi-mfi-sfb",
		chapter: 4,
		chapterTitle: "Small Finance Bank (SFB) Licensing Norms",
		topic: "SFB PSL Target & Small-Ticket Loan Mandate",
		question:
			"Under RBI licensing guidelines for Small Finance Banks (SFBs), what are the two flagship financial-inclusion lending mandates?",
		options: [
			"75% of ANBC to Priority Sector Lending (PSL) AND at least 50% of loan portfolio in small-ticket loans up to ₹25 lakh",
			"40% PSL only",
			"100% corporate loans above ₹100 Cr",
			"Zero PSL requirement",
		],
		correctIndex: 0,
		explanation:
			"SFBs must meet a 75% PSL target (vs 40% for universal banks) and keep at least 50% of advances in loans ≤₹25 lakh (plus 15% minimum CRAR).",
	},
	{
		id: "mfi-sfb-105",
		courseId: "rbi-mfi-sfb",
		chapter: 5,
		chapterTitle: "SRO Guardrails (MFIN & Sa-Dhan)",
		topic: "Lender Count & Indebtedness Guardrails",
		question:
			"To curb multiple lending in overheated geographies, RBI-recognized microfinance SROs (MFIN / Sa-Dhan) introduced strict industry guardrails capping total microfinance indebtedness per borrower at ₹2 lakh and maximum concurrent MFI lenders at:",
		options: ["10 lenders", "3 to 4 lenders (tightened to 3 lenders effective 2025)", "1 lender only", "Unlimited lenders"],
		correctIndex: 1,
		explanation:
			"MFIN/Sa-Dhan guardrails cap concurrent MFI lenders (3 lenders) and total borrower MFI exposure (₹2 lakh) alongside zero lending to 60+ DPD delinquent borrowers.",
	},
	{
		id: "mfi-sfb-106",
		courseId: "rbi-mfi-sfb",
		chapter: 6,
		chapterTitle: "Urban Cooperative Banks (UCB 4-Tier Framework)",
		topic: "RBI 4-Tier UCB Categorization",
		question:
			"Under RBI's Revised Regulatory Framework for Urban Cooperative Banks (UCBs), how are UCBs categorized for differentiated CRAR and governance norms?",
		options: [
			"4 Tiers based on Deposit Size: Tier 1 (≤₹100 Cr), Tier 2 (₹100–₹1,000 Cr), Tier 3 (₹1,000–₹10,000 Cr), and Tier 4 (>₹10,000 Cr — subject to 12% CRAR & stricter governance)",
			"Based solely on age of the bank",
			"All UCBs have zero CRAR",
			"Only 2 tiers based on branch count",
		],
		correctIndex: 0,
		explanation:
			"RBI's 4-tier UCB framework applies proportionate regulation (9% CRAR for Tier 1; 12% CRAR for Tiers 2–4).",
	},

	// =========================================================================
	// MUNICIPAL BONDS (SEBI ILMDS), SDLs & PUBLIC FINANCE (VGF)
	// =========================================================================
	{
		id: "muni-vgf-101",
		courseId: "muni-bonds-vgf",
		chapter: 1,
		chapterTitle: "SEBI ILMDS Regulations (Municipal Debt Securities)",
		topic: "Structured Payment Mechanism (Escrow & DSRA)",
		question:
			"How do Indian Municipal Corporations (such as Pune, Indore, Surat, and Vadodara) achieve AA / AA+ credit ratings on their Municipal Bonds under SEBI ILMDS Regulations?",
		options: [
			"By pledging property tax / octroi / user-charge cash flows into a ring-fenced Escrow Account with a Trustee-monitored Interest Payment Account (IPA), Sinking Fund Account (SFA), and 1–2 year DSRA",
			"By issuing unsecured junk bonds",
			"By promising equity shares in the city",
			"By eliminating independent audits",
		],
		correctIndex: 0,
		explanation:
			"Escrow trapping of predictable property-tax revenues + structured IPA/SFA/DSRA waterfalls (monitored by a SEBI-registered Debenture Trustee) creates strong AA/AA+ credit profiles.",
	},
	{
		id: "muni-vgf-102",
		courseId: "muni-bonds-vgf",
		chapter: 2,
		chapterTitle: "Green Municipal Bonds & AMRUT Incentive",
		topic: "Indore Green Municipal Bond Model",
		question:
			"Under India's AMRUT / MoHUA incentive scheme for Urban Local Bodies (ULBs), how does the Central Government incentivize cities (like Indore's solar plant green bond) to tap the municipal bond market?",
		options: [
			"By providing an upfront financial grant incentive (e.g., ₹13 Cr per ₹100 Cr of municipal bonds issued, capped per ULB) to effectively subsidize borrowing costs",
			"By banning municipal bonds",
			"By levying a 20% municipal bond tax",
			"By forbidding retail investors",
		],
		correctIndex: 0,
		explanation:
			"MoHUA's financial incentive (~₹13 Cr per ₹100 Cr raised) significantly lowers the net effective interest cost for ULBs adopting double-entry accrual accounting and bond issuance.",
	},
	{
		id: "muni-vgf-103",
		courseId: "muni-bonds-vgf",
		chapter: 3,
		chapterTitle: "State Development Loans (SDLs)",
		topic: "SDL Spread Over Central G-Secs & SLR Eligibility",
		question:
			"In Indian sovereign fixed income, how do State Development Loans (SDLs — issued by State Governments via RBI auctions) compare to Central Government G-Secs?",
		options: [
			"SDLs qualify for bank SLR (Statutory Liquidity Ratio), enjoy automatic RBI debt-servicing debit from state accounts, and typically trade at a 25–50 bps yield spread over Central G-Secs",
			"SDLs are ineligible for SLR",
			"SDLs trade 200 bps BELOW G-Secs",
			"SDLs are corporate junk bonds",
		],
		correctIndex: 0,
		explanation:
			"SDLs carry sovereign-like safety (RBI manages auctions and debt service) and 100% SLR eligibility while offering an attractive 25–50 bps pick-up over Central G-Secs.",
	},
	{
		id: "muni-vgf-104",
		courseId: "muni-bonds-vgf",
		chapter: 4,
		chapterTitle: "Viability Gap Funding (VGF — DEA Scheme)",
		topic: "Economic vs Social Infrastructure VGF Cap",
		question:
			"Under the Department of Economic Affairs (DEA) Viability Gap Funding (VGF) scheme for economically justified but financially unviable PPP projects, what is the standard Central Government capital grant cap for Economic Infrastructure vs Social Infrastructure (Water/Health/Education)?",
		options: [
			"Up to 20% of Total Project Cost (TPC) for Economic Infra (plus up to 20% from sponsoring State/Ministry); up to 30%–40% Central VGF for Social Infra",
			"100% Central grant for all projects",
			"5% maximum uniformly",
			"VGF is a high-interest loan",
		],
		correctIndex: 0,
		explanation:
			"VGF provides upfront capital grants (20% Economic; up to 30%–40% Social) to bridge the commercial viability gap and crowd in private PPP capital.",
	},
	{
		id: "muni-vgf-105",
		courseId: "muni-bonds-vgf",
		chapter: 5,
		chapterTitle: "NIIF (National Investment and Infrastructure Fund)",
		topic: "NIIF Sovereign-Anchored Platform",
		question:
			"What is the ownership structure and strategic role of India's National Investment and Infrastructure Fund (NIIF)?",
		options: [
			"100% private hedge fund",
			"India's sovereign-anchored collaborative investment platform (49% Government of India + 51% domestic & global institutional/sovereign investors) managing Master, Private Markets, and Strategic Opportunities Funds",
			"A commercial retail bank",
			"A municipal tax department",
		],
		correctIndex: 1,
		explanation:
			"NIIF's 49% GoI anchor stake crowds in global sovereign wealth funds (ADIA, Temasek, CPP) into Indian roads, ports, green energy, and digital infrastructure.",
	},
	{
		id: "muni-vgf-106",
		courseId: "muni-bonds-vgf",
		chapter: 6,
		chapterTitle: "Pooled Municipal Debt & Credit Enhancement",
		topic: "Tamil Nadu TNUDF Pooled Finance Model",
		question:
			"How does a 'Pooled Finance Development Fund' (such as Tamil Nadu's TNUDF model) enable smaller Tier-2/3 municipalities to access capital markets?",
		options: [
			"By aggregating debt requirements of multiple smaller ULBs into a single larger, diversified, credit-enhanced bond issuance — cutting per-ULB transaction costs and achieving investment-grade ratings",
			"By merging cities politically",
			"By issuing equity IPOs",
			"By waiving debt repayment",
		],
		correctIndex: 0,
		explanation:
			"Pooled municipal bonds overcome small ticket size and weak standalone credit profiles of smaller cities through risk pooling and reserve-fund enhancement.",
	},

	// =========================================================================
	// SECTOR VALUATION LABS: SAAS/FINTECH & PHARMA/HOSPITALS
	// =========================================================================
	{
		id: "saas-val-101",
		courseId: "saas-fintech-val",
		chapter: 1,
		chapterTitle: "SaaS Core Metrics (ARR, NRR & Gross Churn)",
		topic: "Net Revenue Retention (NRR > 100%)",
		question:
			"A B2B SaaS firm starts the year with ₹100 Cr ARR from existing customers. During the year, it loses ₹8 Cr to churn/contraction but gains ₹24 Cr in upsells/seat expansion from those SAME existing customers. What is its Net Revenue Retention (NRR)?",
		options: ["92%", "116% (Negative Net Churn — existing cohort grows 16% even with zero new logos)", "124%", "84%"],
		correctIndex: 1,
		explanation:
			"NRR = (Starting ARR + Expansion − Contraction − Churn) / Starting ARR = (100 + 24 − 8) / 100 = 116%. Top-quartile enterprise SaaS achieves NRR > 120%.",
	},
	{
		id: "saas-val-102",
		courseId: "saas-fintech-val",
		chapter: 2,
		chapterTitle: "Rule of 40 & SaaS EV/ARR Multiples",
		topic: "Rule of 40 Benchmark",
		question:
			"A listed SaaS company grows revenue at 28% YoY with a 17% Free Cash Flow (FCF) margin. What is its 'Rule of 40' score, and how do public growth investors interpret it?",
		options: [
			"11% — Weak",
			"45% (28% Growth + 17% FCF Margin) — Exceeds the 40% institutional threshold balancing growth and profitability, commanding premium EV/ARR multiples",
			"4.76% — Average",
			"28% — Ignores margin",
		],
		correctIndex: 1,
		explanation:
			"Rule of 40 = YoY Revenue Growth (%) + FCF/EBITDA Margin (%) ≥ 40%. High Rule-of-40 scores strongly correlate with public SaaS EV/NTM Revenue multiples.",
	},
	{
		id: "saas-val-103",
		courseId: "saas-fintech-val",
		chapter: 3,
		chapterTitle: "Unit Economics (LTV / CAC & Payback Period)",
		topic: "Gross-Margin-Adjusted CAC Payback",
		question:
			"A SaaS startup has Average Revenue Per Account (ARPA) of ₹50,000/month, 80% Gross Margin, and Customer Acquisition Cost (CAC) of ₹6,00,000. What is its Gross-Margin-Adjusted CAC Payback Period?",
		options: ["12 months", "15 months (₹6,00,000 / [₹50,000 × 80%])", "6 months", "24 months"],
		correctIndex: 1,
		explanation:
			"Monthly Gross Profit per customer = ₹50,000 × 0.80 = ₹40,000. CAC Payback = ₹6,00,000 / ₹40,000 = 15 months (healthy SMB/Mid-market target ≤ 12–18 months).",
	},
	{
		id: "saas-val-104",
		courseId: "saas-fintech-val",
		chapter: 4,
		chapterTitle: "FinTech & Marketplace Take-Rate Valuation",
		topic: "GMV vs Net Take Rate",
		question:
			"Why should equity analysts NEVER value a digital payments or e-commerce marketplace on EV/GMV alone without isolating Net Take Rate and Contribution Margin?",
		options: [
			"Because GMV (Gross Merchandise Value / TPV) is pass-through volume; two platforms with identical ₹10,000 Cr GMV have vastly different intrinsic value if one earns a 0.15% UPI take rate vs another earning a 12% net take rate",
			"Because GMV equals Net Profit",
			"Because SEBI bans reporting GMV",
			"Because take rates are always 50%",
		],
		correctIndex: 0,
		explanation:
			"Net Revenue = GMV × Take Rate; valuing on EV/Gross Profit or EV/Contribution Margin prevents overpaying for low-margin pass-through payment volume.",
	},
	{
		id: "saas-val-105",
		courseId: "saas-fintech-val",
		chapter: 5,
		chapterTitle: "Cohort Retention Curves & Smiling Cohorts",
		topic: "Flattening Retention Curve",
		question:
			"In consumer-tech / wealth-tech cohort analysis, what is the clearest proof of durable Product-Market Fit (PMF)?",
		options: [
			"A retention curve that drops linearly to 0% by Month 12",
			"A cohort retention curve that flattens asymptotically parallel to the x-axis (showing a sticky core of long-term retained users) or 'smiles' upward via expansion",
			"High paid-ad spend with 95% Month-1 churn",
			"Rising CAC every quarter",
		],
		correctIndex: 1,
		explanation:
			"Flattening retention proves a permanent, sticky user base whose compounding LTV justifies acquisition spend.",
	},
	{
		id: "saas-val-106",
		courseId: "saas-fintech-val",
		chapter: 6,
		chapterTitle: "SaaS Magic Number (Sales Efficiency)",
		topic: "Interpreting Magic Number > 0.75",
		question:
			"If a SaaS company's quarterly Net New ARR × 4 divided by prior-quarter Sales & Marketing spend (SaaS Magic Number) is 1.15, what does this tell the CFO?",
		options: [
			"Sales & Marketing is highly efficient (>0.75–1.0 benchmark), justifying accelerating growth investment into go-to-market",
			"Shut down the sales team immediately",
			"The company is insolvent",
			"Gross margin is negative",
		],
		correctIndex: 0,
		explanation:
			"Magic Number > 0.75 signals efficient S&M payback (<16 months); > 1.0 signals world-class go-to-market efficiency.",
	},

	{
		id: "pharma-val-101",
		courseId: "pharma-hospital-val",
		chapter: 1,
		chapterTitle: "Indian Pharma & US Generics (USFDA / ANDA)",
		topic: "Paragraph IV (Para IV) 180-Day Exclusivity",
		question:
			"Why does winning a 'First-to-File' Paragraph IV (Para IV) ANDA patent challenge with the USFDA create a massive short-term EBITDA windfall for an Indian generic pharma company?",
		options: [
			"It grants 180 days of shared/sole generic marketing exclusivity in the US at high ~60%–80% gross margins before multi-player generic price erosion hits",
			"It eliminates R&D spending permanently",
			"It bans USFDA plant inspections",
			"It grants a 20-year monopoly",
		],
		correctIndex: 0,
		explanation:
			"Analysts ALWAYS separate recurring base-business EBITDA from one-off 180-day Para IV / gRevlimid-style exclusivity windfalls (assigning lower multiples to finite windfalls).",
	},
	{
		id: "pharma-val-102",
		courseId: "pharma-hospital-val",
		chapter: 2,
		chapterTitle: "USFDA Plant Compliance (Form 483 / OAI / Warning Letter)",
		topic: "OAI vs VAI Inspection Classification",
		question:
			"During a USFDA inspection of an Indian sterile injectable facility, which classification BLOCKS new ANDA product approvals from that plant until remediation and re-inspection are completed?",
		options: [
			"NAI (No Action Indicated)",
			"VAI (Voluntary Action Indicated)",
			"OAI (Official Action Indicated — often preceding a Warning Letter or Import Alert)",
			"Zero-observation clearance",
		],
		correctIndex: 2,
		explanation:
			"NAI = clean; VAI = minor voluntary fixes (approvals continue); OAI = serious cGMP failure freezing new ANDA approvals from the affected site.",
	},
	{
		id: "pharma-val-103",
		courseId: "pharma-hospital-val",
		chapter: 3,
		chapterTitle: "Hospital Sector Modeling (ARPOB, ALOS & Occupancy)",
		topic: "ARPOB Formula & Case-Mix Lever",
		question:
			"In Indian multi-specialty hospital equity research (Apollo, Max, Fortis, Medanta), how is ARPOB (Average Revenue Per Occupied Bed per day) boosted sustainably without raising basic room tariffs?",
		options: [
			"By increasing Average Length of Stay (ALOS) to 15 days for simple procedures",
			"By shifting case-mix toward high-acuity tertiary/quaternary specialties (Oncology, Cardiac, Transplants, Robotic Surgery) AND REDUCING ALOS to boost surgical throughput per bed",
			"By lowering occupancy to 20%",
			"By closing ICUs",
		],
		correctIndex: 1,
		explanation:
			"Because procedure/surgery fees concentrate in Days 1–2 of admission, shorter ALOS + higher quaternary case-mix dramatically increases ARPOB and ROCE per bed.",
	},
	{
		id: "pharma-val-104",
		courseId: "pharma-hospital-val",
		chapter: 4,
		chapterTitle: "Hospital Bed Maturity Curve",
		topic: "Brownfield vs Greenfield Hospital CapEx",
		question:
			"Why do Indian hospital chains generate far higher incremental ROCE and faster EBITDA breakeven from Brownfield bed expansion (adding towers at existing flagship campuses) versus Greenfield hospitals?",
		options: [
			"Brownfield leverages existing land, brand equity, star clinicians, and diagnostic infra — breaking even in ~12–18 months vs 3–4 years for Greenfield",
			"Greenfield hospitals cost zero CapEx",
			"Brownfield hospitals pay zero doctor fees",
			"Both have identical 10-year gestation",
		],
		correctIndex: 0,
		explanation:
			"Separating mature hospital EBITDA margins (~25%+) from dragging new Greenfield beds is essential to avoid undervaluing expanding Indian hospital chains.",
	},
	{
		id: "pharma-val-105",
		courseId: "pharma-hospital-val",
		chapter: 5,
		chapterTitle: "Specialty Chemicals & CDMO (China+1)",
		topic: "Asset Turnover & Gross Block CapEx Cycle",
		question:
			"A specialty chemical / CDMO manufacturer invests ₹400 Cr into a new multi-purpose fluorinated plant with a peak Fixed Asset Turnover of 1.5x and 22% EBITDA margin. What is its peak incremental EBITDA and pre-tax ROIC on this CapEx?",
		options: [
			"₹60 Cr EBITDA; 15% ROIC",
			"₹132 Cr EBITDA (₹600 Cr peak revenue × 22%); 33% pre-tax EBITDA/CapEx",
			"₹400 Cr EBITDA; 100% ROIC",
			"₹22 Cr EBITDA",
		],
		correctIndex: 1,
		explanation:
			"Peak Revenue = ₹400 Cr × 1.5x = ₹600 Cr; Peak EBITDA = 22% × ₹600 Cr = ₹132 Cr (33% gross cash return on block).",
	},
	{
		id: "pharma-val-106",
		courseId: "pharma-hospital-val",
		chapter: 6,
		chapterTitle: "Domestic Branded Formulations vs Exports",
		topic: "Why Indian Domestic Branded Pharma Commands Higher P/E",
		question:
			"Why do analysts assign higher valuation multiples (EV/EBITDA & P/E) to Indian Chronic Domestic Branded Formulations (cardiac/diabetes) than to US Generic Export businesses?",
		options: [
			"Domestic chronic therapies behave like high-ROCE branded FMCG with sticky doctor prescriptions, predictable 8%–12% volume/price growth, and zero USFDA binary plant risk",
			"Domestic pharma has 0% competition",
			"US generics never face price erosion",
			"Domestic pharma is exempt from GST",
		],
		correctIndex: 0,
		explanation:
			"Sum-of-the-Parts (SOTP) valuation is standard in Indian pharma: high multiple on India Chronic Branded + moderate multiple on US Generics + NPV on Para IV pipeline.",
	},

	// =========================================================================
	// GLOBAL MOBILITY, EXPAT TAX (SSAs) & CXO COMPENSATION
	// =========================================================================
	{
		id: "exp-mob-101",
		courseId: "expat-mobility-comp",
		chapter: 1,
		chapterTitle: "Social Security Agreements (SSAs) & Certificate of Coverage",
		topic: "Detachment & Avoiding Double Social Security",
		question:
			"When an Indian tech firm seconds an employee to Germany or Japan (countries with a bilateral Social Security Agreement with India) for 3 years, how does the employee avoid paying double social security (both EPFO and host-country social security)?",
		options: [
			"By obtaining a Certificate of Coverage (CoC) from EPFO in India (detachment benefit), exempting them from host-country social security contributions during the assignment",
			"By resigning from EPFO permanently",
			"By paying both countries and claiming a cash refund at the airport",
			"No exemption exists under SSAs",
		],
		correctIndex: 0,
		explanation:
			"Bilateral SSAs provide 3 core benefits: Detachment (via CoC), Exportability of pension, and Totalization of contribution periods.",
	},
	{
		id: "exp-mob-102",
		courseId: "expat-mobility-comp",
		chapter: 2,
		chapterTitle: "Expat Tax Equalization & Hypothetical Tax",
		topic: "How Tax Equalization Works",
		question:
			"Under a multinational company's 'Tax Equalization' policy for an Indian executive relocated to a high-tax European country, what is the financial objective?",
		options: [
			"To leave the employee tax-neutral — the employee pays a 'Hypothetical Tax' equal to what they would have paid in India, while the employer absorbs all excess host-country taxes (with gross-up)",
			"To make the employee pay 0% tax globally",
			"To shift all host-country tax onto the employee",
			"To avoid filing host-country tax returns",
		],
		correctIndex: 0,
		explanation:
			"Tax equalization ensures mobility decisions are driven by career merit rather than tax windfalls or penalties, with the employer bearing host-country tax excess.",
	},
	{
		id: "exp-mob-103",
		courseId: "expat-mobility-comp",
		chapter: 3,
		chapterTitle: "Indian New Labour Codes & Wage Definition",
		topic: "50% Basic Wage Floor & Gratuity Impact",
		question:
			"Under India's Code on Wages (New Labour Codes), if an employer structures allowances exceeding 50% of total remuneration, the excess is added back to 'Wages'. What is the direct financial impact on a company's balance sheet?",
		options: [
			"Statutory Gratuity and Leave Encashment liabilities (computed on 'Wages') INCREASE, raising actuarial Ind AS 19 provisions and take-home-to-retiral mix",
			"Gratuity drops to zero",
			"EPFO contributions disappear",
			"CTC doubles automatically",
		],
		correctIndex: 0,
		explanation:
			"The 50% wage floor stops employers from shrinking Basic Salary to 25%–30% of CTC to suppress Gratuity and PF obligations.",
	},
	{
		id: "exp-mob-104",
		courseId: "expat-mobility-comp",
		chapter: 4,
		chapterTitle: "Payment of Gratuity Act & Tax Exemption",
		topic: "Gratuity Eligibility & Tax-Free Cap",
		question:
			"Under the Payment of Gratuity Act, 1972 (for private-sector employees covered under the Act), after how many years of continuous service does gratuity vest, and what is the statutory tax-free gratuity ceiling under §10(10)?",
		options: [
			"5 years continuous service (relaxed for death/disablement & fixed-term employees under new codes); ₹20 lakh tax-free ceiling",
			"1 year uniformly; ₹50 lakh ceiling",
			"10 years; ₹5 lakh ceiling",
			"Gratuity is always 100% taxable",
		],
		correctIndex: 0,
		explanation:
			"Formula = (15/26) × Last Drawn Basic+DA × Completed Years of Service; private-sector tax-free limit is ₹20 lakh (₹25 lakh for Central Govt employees post-50% DA).",
	},
	{
		id: "exp-mob-105",
		courseId: "expat-mobility-comp",
		chapter: 5,
		chapterTitle: "Executive Long-Term Incentives (RSUs vs SARs vs Phantom Stock)",
		topic: "Phantom Stock / Cash-Settled SARs",
		question:
			"Why do Indian private promoter-led companies often grant CXOs 'Phantom Stock' or Cash-Settled Stock Appreciation Rights (SARs) instead of traditional ESOPs?",
		options: [
			"They align CXO upside with equity value growth WITHOUT diluting promoter equity ownership, avoiding FEMA/cap-table complexity and providing cash liquidity without needing an IPO",
			"Phantom stock is 100% tax-free",
			"Phantom stock grants voting rights",
			"ESOPs are banned for private companies",
		],
		correctIndex: 0,
		explanation:
			"Phantom stock / cash-settled SARs deliver equity-linked cash bonuses (taxed as salary upon payout and deductible to the company) with zero share dilution.",
	},
	{
		id: "exp-mob-106",
		courseId: "expat-mobility-comp",
		chapter: 6,
		chapterTitle: "Cross-Border RSU Sourcing (OECD Trailing Tax)",
		topic: "Multi-Jurisdiction RSU Apportionment",
		question:
			"An executive receives US-parent RSUs in Year 1 while working in India, moves to the US in Year 2, and the RSUs vest in Year 3. Under OECD Model Treaty principles, how are the RSU vesting gains taxed?",
		options: [
			"Apportioned across India and the US strictly in proportion to workdays spent in each country during the Grant-to-Vest period (with Foreign Tax Credit under DTAA preventing double taxation)",
			"Taxed 100% in the country of citizenship only",
			"100% tax-free in both countries",
			"Taxed twice with zero FTC relief",
		],
		correctIndex: 0,
		explanation:
			"Trailing equity compensation is sourced on a workday-apportionment basis between grant and vest dates across jurisdictions, with DTAA Foreign Tax Credit relief.",
	},
];
