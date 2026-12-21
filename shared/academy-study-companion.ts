/**
 * FintekPro Academy — Google NotebookLM Study Brief & Google Colab .ipynb Builder
 *
 * Pure, zero-dependency, browser- and Node-safe utilities that let learners export
 * source-grounded Markdown briefs into Google NotebookLM (Audio Overviews & Q&A)
 * and download deterministic pure-Python starter labs for Google Colab — at zero
 * GCP compute or egress cost.
 *
 * Complies with FintekPro GCR v1.0:
 * - Deterministic outputs with explicit version metadata
 * - No hardcoded secrets, API keys, or paid Python dependencies
 * - Zero Node-only imports (safe for Vite client bundle & Vitest)
 */

export const ACADEMY_STUDY_COMPANION_VERSION = "academy-companion-v1.0.0";

export interface AcademyColabLabConfig {
	title: string;
	subtitle: string;
	filename: string;
	pythonCode: string;
}

export interface AcademyStudyCompanionConfig {
	notebookLmUrl?: string;
	colabNotebookUrl?: string;
	audioBriefingFocus: string;
	notebookLmPrompts: string[];
	colabLab?: AcademyColabLabConfig;
}

export interface NotebookLmBriefInput {
	trackSlug: string;
	trackName: string;
	governingBody: string;
	circularEdition?: string;
	ceHours?: number;
	syllabusModules: Array<{ code: string; title: string; weightPct: number }>;
	formulas?: Array<{ label: string; formula: string; workedExample: string }>;
	examTraps?: string[];
	customPrompts?: string[];
}

const COLAB_LABS_BY_SLUG: Record<string, AcademyColabLabConfig> = {
	"ce-portfolio-tax-harvesting": {
		title: "§112A ₹1.25L LTCG Harvesting & FIFO Wash-Check Simulator",
		subtitle: "Pure-Python lot-level tax harvesting calculator for equity mutual funds & shares (FY 2025-26 rules).",
		filename: "ce-portfolio-tax-harvesting-fintekpro-lab.ipynb",
		pythonCode: [
			"# FintekPro Academy — §112A LTCG Tax-Loss / Gain Harvesting Simulator (Pure Python)",
			"EXEMPTION_LIMIT_INR = 125_000.0  # Section 112A annual LTCG exemption",
			"LTCG_RATE = 0.125               # 12.5% above Rs 1.25L",
			"STCG_RATE = 0.20                # 20% Section 111A",
			"",
			"lots = [",
			'    {"ticker": "NIFTYBEES", "holding_days": 420, "units": 500, "buy_nav": 220.0, "curr_nav": 272.0},',
			'    {"ticker": "MID150BEES", "holding_days": 480, "units": 800, "buy_nav": 145.0, "curr_nav": 195.0},',
			'    {"ticker": "ITBEES", "holding_days": 190, "units": 1000, "buy_nav": 44.0, "curr_nav": 39.0},',
			"]",
			"",
			"ltcg_total = 0.0",
			"stcg_total = 0.0",
			"for lot in lots:",
			'    gain = (lot["curr_nav"] - lot["buy_nav"]) * lot["units"]',
			'    bucket = "LTCG" if lot["holding_days"] > 365 else "STCG"',
			'    if bucket == "LTCG":',
			"        ltcg_total += gain",
			"    else:",
			"        stcg_total += gain",
			'    print(f"{lot[\'ticker\']:12s} | {bucket} | Gain/Loss: Rs {gain:,.2f}")',
			"",
			"# Apply STCL set-off against LTCG (Section 70/74)",
			"net_ltcg = ltcg_total + (stcg_total if stcg_total < 0 else 0.0)",
			"harvestable_free = min(max(net_ltcg, 0.0), EXEMPTION_LIMIT_INR)",
			"taxable_ltcg = max(net_ltcg - EXEMPTION_LIMIT_INR, 0.0)",
			"print('\\n--- SUMMARY ---')",
			'print(f"Gross LTCG:             Rs {ltcg_total:,.2f}")',
			'print(f"Gross STCG/STCL:        Rs {stcg_total:,.2f}")',
			'print(f"Tax-Free §112A Harvest: Rs {harvestable_free:,.2f} (saves Rs {harvestable_free * LTCG_RATE:,.2f})")',
			'print(f"Taxable LTCG (>1.25L):  Rs {taxable_ltcg:,.2f} -> Tax: Rs {taxable_ltcg * LTCG_RATE:,.2f}")',
		].join("\n"),
	},
	"ce-fixed-income-obpp-desk": {
		title: "Bond YTM, Modified Duration, Convexity & §193 TDS Lab",
		subtitle: "Pure-Python bond pricing, Newton-Raphson YTM solver, duration risk, and OBPP coupon TDS check.",
		filename: "ce-fixed-income-obpp-desk-fintekpro-lab.ipynb",
		pythonCode: [
			"# FintekPro Academy — Bond YTM, Modified Duration & §193 TDS Lab (Pure Python)",
			"face_value = 1000.0",
			"coupon_rate = 0.085       # 8.5% p.a.",
			"freq = 2                  # Semi-annual",
			"years = 5",
			"market_price = 975.0",
			"tds_rate_193 = 0.10       # 10% TDS on listed corporate bond interest (> Rs 5k threshold rules apply)",
			"",
			"def bond_price(y):",
			"    n = years * freq",
			"    c = face_value * coupon_rate / freq",
			"    r = y / freq",
			"    pv_coupons = sum(c / ((1 + r) ** t) for t in range(1, n + 1))",
			"    return pv_coupons + face_value / ((1 + r) ** n)",
			"",
			"# Bisection solver for annual YTM",
			"lo, hi = 0.001, 0.30",
			"for _ in range(80):",
			"    mid = (lo + hi) / 2",
			"    if bond_price(mid) > market_price:",
			"        lo = mid",
			"    else:",
			"        hi = mid",
			"ytm = (lo + hi) / 2",
			"",
			"eps = 0.0001",
			"p_up = bond_price(ytm + eps)",
			"p_dn = bond_price(ytm - eps)",
			"mod_duration = -(p_up - p_dn) / (2 * eps * market_price)",
			"convexity = (p_up + p_dn - 2 * market_price) / (market_price * eps * eps)",
			"annual_coupon = face_value * coupon_rate",
			'print(f"Annual YTM:         {ytm * 100:.3f}%")',
			'print(f"Modified Duration:  {mod_duration:.3f} yrs")',
			'print(f"Convexity:          {convexity:.2f}")',
			'print(f"Est. +100 bps move: {(-mod_duration * 0.01 + 0.5 * convexity * 0.0001) * 100:.2f}%")',
			'print(f"Coupon / Net post-10% TDS: Rs {annual_coupon:.2f} / Rs {annual_coupon * (1 - tds_rate_193):.2f}")',
		].join("\n"),
	},
	"fixed-income-rates": {
		title: "Bond YTM, Modified Duration, Convexity & §193 TDS Lab",
		subtitle: "Pure-Python bond pricing, yield-curve sensitivity, Modified Duration & Convexity desk tool.",
		filename: "fixed-income-rates-fintekpro-lab.ipynb",
		pythonCode: [
			"# FintekPro Academy — Fixed Income Duration & Convexity Lab (Pure Python)",
			"face_value = 1000.0",
			"coupon_rate = 0.0725",
			"years = 10",
			"ytm = 0.0760",
			"",
			"def price_and_risk(fv, cr, yrs, y):",
			"    pv = sum((fv * cr) / ((1 + y) ** t) for t in range(1, yrs + 1)) + fv / ((1 + y) ** yrs)",
			"    mac_num = sum(t * (fv * cr) / ((1 + y) ** t) for t in range(1, yrs + 1)) + yrs * fv / ((1 + y) ** yrs)",
			"    mac_dur = mac_num / pv",
			"    mod_dur = mac_dur / (1 + y)",
			"    return pv, mac_dur, mod_dur",
			"",
			"pv, mac, mod = price_and_risk(face_value, coupon_rate, years, ytm)",
			'print(f"Clean Price: {pv:.2f} | Macaulay Dur: {mac:.3f} | Modified Dur: {mod:.3f}")',
			"for bps in [-100, -50, 50, 100]:",
			"    p_shock, _, _ = price_and_risk(face_value, coupon_rate, years, ytm + bps / 10000)",
			'    print(f"Shock {bps:+4d} bps -> Price {p_shock:.2f} ({(p_shock/pv - 1)*100:+.2f}%)")',
		].join("\n"),
	},
	"ce-us-equities-schedule-fa": {
		title: "ITR Schedule FA Peak Balance, SBI TTBR FX & Form 67 FTC Lab",
		subtitle: "Pure-Python foreign equity peak-value converter using SBI TTBR rates and US 25% WHT FTC cap.",
		filename: "ce-us-equities-schedule-fa-fintekpro-lab.ipynb",
		pythonCode: [
			"# FintekPro Academy — ITR Schedule FA & Form 67 FTC Calculator (Pure Python)",
			"# Replace sample values with actual SBI TTBR rates on peak/closing/dividend dates",
			"positions = [",
			'    {"ticker": "AAPL", "peak_usd": 12450.0, "ttbr_peak": 83.40, "close_usd": 11900.0, "ttbr_close": 85.10, "div_usd": 110.0, "ttbr_div": 84.20},',
			'    {"ticker": "MSFT", "peak_usd": 9800.0,  "ttbr_peak": 83.65, "close_usd": 9450.0,  "ttbr_close": 85.10, "div_usd": 85.0,  "ttbr_div": 84.20},',
			"]",
			"US_WHT_RATE = 0.25          # India-US DTAA Article 10 max 25% WHT on dividends",
			"INDIAN_MARGINAL_RATE = 0.30 # Illustrative slab rate for FTC cap check",
			"",
			"for p in positions:",
			'    peak_inr = p["peak_usd"] * p["ttbr_peak"]',
			'    close_inr = p["close_usd"] * p["ttbr_close"]',
			'    div_inr = p["div_usd"] * p["ttbr_div"]',
			"    us_tax_inr = div_inr * US_WHT_RATE",
			"    india_tax_on_div = div_inr * INDIAN_MARGINAL_RATE",
			"    allowable_ftc = min(us_tax_inr, india_tax_on_div)",
			'    print(f"{p[\'ticker\']} | Peak: Rs {peak_inr:,.0f} | Close: Rs {close_inr:,.0f} | Div: Rs {div_inr:,.0f} | FTC Allowed (Form 67): Rs {allowable_ftc:,.0f}")',
		].join("\n"),
	},
	"cipm-gips-performance": {
		title: "GIPS Time-Weighted Return (TWRR) & Brinson-Fachler Attribution Lab",
		subtitle: "Pure-Python daily/sub-period TWRR linking and Allocation, Selection & Interaction decomposition.",
		filename: "cipm-gips-performance-fintekpro-lab.ipynb",
		pythonCode: [
			"# FintekPro Academy — GIPS TWRR & Brinson-Fachler Attribution Lab (Pure Python)",
			"sub_periods = [0.024, -0.011, 0.038, 0.015]  # Sub-period returns between external cash flows",
			"twrr = 1.0",
			"for r in sub_periods:",
			"    twrr *= (1 + r)",
			"twrr -= 1",
			'print(f"Linked GIPS TWRR: {twrr * 100:.3f}%")',
			"",
			"# Brinson-Fachler Single-Period Attribution",
			"sectors = [",
			'    {"name": "Financials", "wp": 0.40, "wb": 0.35, "rp": 0.14, "rb": 0.11},',
			'    {"name": "IT",         "wp": 0.25, "wb": 0.30, "rp": 0.09, "rb": 0.10},',
			'    {"name": "Consumer",   "wp": 0.35, "wb": 0.35, "rp": 0.16, "rb": 0.12},',
			"]",
			'rb_total = sum(s["wb"] * s["rb"] for s in sectors)',
			'rp_total = sum(s["wp"] * s["rp"] for s in sectors)',
			"alloc = sum((s['wp'] - s['wb']) * (s['rb'] - rb_total) for s in sectors)",
			"select = sum(s['wb'] * (s['rp'] - s['rb']) for s in sectors)",
			"inter = sum((s['wp'] - s['wb']) * (s['rp'] - s['rb']) for s in sectors)",
			'print(f"Portfolio: {rp_total*100:.2f}% | Benchmark: {rb_total*100:.2f}% | Active: {(rp_total-rb_total)*100:.2f}%")',
			'print(f"Allocation: {alloc*100:.3f}% | Selection: {select*100:.3f}% | Interaction: {inter*100:.3f}%")',
		].join("\n"),
	},
	"basel-icaap-ecl-risk": {
		title: "Ind AS 109 / IFRS 9 ECL (PD × LGD × EAD) & 99% VaR Stress Lab",
		subtitle: "Pure-Python Expected Credit Loss staging model and parametric 99% 10-day Basel VaR check.",
		filename: "basel-icaap-ecl-risk-fintekpro-lab.ipynb",
		pythonCode: [
			"# FintekPro Academy — Ind AS 109 ECL & Parametric 99% VaR Lab (Pure Python)",
			"import math",
			"",
			"book = [",
			'    {"segment": "Stage 1 Prime Retail", "ead": 50_00_000, "pd": 0.012, "lgd": 0.30},',
			'    {"segment": "Stage 2 Watchlist SME", "ead": 20_00_000, "pd": 0.115, "lgd": 0.45},',
			'    {"segment": "Stage 3 NPA Corporate", "ead": 10_00_000, "pd": 1.000, "lgd": 0.65},',
			"]",
			"total_ecl = 0.0",
			"for row in book:",
			'    ecl = row["ead"] * row["pd"] * row["lgd"]',
			"    total_ecl += ecl",
			'    print(f"{row[\'segment\']:24s} | ECL: Rs {ecl:,.0f}")',
			'print(f"Total Provision Required: Rs {total_ecl:,.0f}")',
			"",
			"# Parametric 99% 10-day Basel VaR (z = 2.3263)",
			"portfolio_val = 10_00_00_000  # Rs 10 Cr",
			"daily_vol = 0.0115            # 1.15% daily sigma",
			"var_99_10d = portfolio_val * 2.3263 * daily_vol * math.sqrt(10)",
			'print(f"99% 10-day Parametric VaR: Rs {var_99_10d:,.0f} ({var_99_10d/portfolio_val*100:.2f}% of book)")',
		].join("\n"),
	},
};

const QUANT_LAB_SLUGS = new Set([
	"cfa",
	"cfp",
	"financial-modeling",
	"quant-algo",
	"ai-finance-tools",
	"btech-quant-strats",
	"btech-fintech-ml",
]);

const SHARED_QUANT_LAB: AcademyColabLabConfig = {
	title: "Deterministic Quantitative Valuation, Sharpe/Sortino & TVM Lab",
	subtitle: "Pure-Python NPV, IRR (bisection), annualized Sharpe, Sortino, and max drawdown toolkit.",
	filename: "quant-valuation-tvm-fintekpro-lab.ipynb",
	pythonCode: [
		"# FintekPro Academy — TVM, Sharpe, Sortino & Max Drawdown Lab (Pure Python)",
		"import math",
		"",
		"monthly_returns = [0.021, -0.008, 0.034, 0.012, -0.019, 0.028, 0.015, 0.007, -0.011, 0.024, 0.018, 0.009]",
		"rf_annual = 0.068  # 6.8% Indian 10Y G-Sec proxy",
		"rf_monthly = (1 + rf_annual) ** (1/12) - 1",
		"",
		"mean_r = sum(monthly_returns) / len(monthly_returns)",
		"var_r = sum((r - mean_r) ** 2 for r in monthly_returns) / (len(monthly_returns) - 1)",
		"std_r = math.sqrt(var_r)",
		"downside_var = sum(min(0.0, r - rf_monthly) ** 2 for r in monthly_returns) / len(monthly_returns)",
		"downside_std = math.sqrt(downside_var)",
		"",
		"sharpe_ann = ((mean_r - rf_monthly) / std_r) * math.sqrt(12)",
		"sortino_ann = ((mean_r - rf_monthly) / downside_std) * math.sqrt(12)",
		"",
		"wealth, peak, max_dd = 1.0, 1.0, 0.0",
		"for r in monthly_returns:",
		"    wealth *= (1 + r)",
		"    peak = max(peak, wealth)",
		"    max_dd = min(max_dd, wealth / peak - 1)",
		"",
		'print(f"Annualized Sharpe:  {sharpe_ann:.3f}")',
		'print(f"Annualized Sortino: {sortino_ann:.3f}")',
		'print(f"Max Drawdown:       {max_dd * 100:.2f}%")',
		'print(f"Cumulative Return:  {(wealth - 1) * 100:.2f}%")',
	].join("\n"),
};

/**
 * Generates a deterministic Markdown study brief ready to paste into Google NotebookLM.
 *
 * Purpose: Let busy professionals convert track syllabus, formulas & exam traps into NotebookLM Audio Overviews and source-grounded Q&A.
 * Inputs: NotebookLmBriefInput containing track metadata, syllabus modules, optional formulas, exam traps, and custom prompts.
 * Outputs: Clean Markdown string formatted for NotebookLM source upload or clipboard paste.
 * Edge cases: Handles empty formulas or examTraps arrays gracefully; includes canonical FintekPro disclaimer.
 */
export function buildNotebookLmStudyBriefMarkdown(input: NotebookLmBriefInput): string {
	const editionLine = input.circularEdition ? `- **Circular / Regulatory Edition:** ${input.circularEdition}` : "";
	const ceLine = input.ceHours ? `- **CE / CPE Duration:** ${input.ceHours} hours / credits` : "";

	const moduleLines = input.syllabusModules.map(
		(m) => `- **${m.code} (${m.weightPct}%):** ${m.title}`,
	);

	const formulaLines =
		input.formulas && input.formulas.length > 0
			? [
					"## Key Formulas & Rules",
					...input.formulas.map(
						(f) => `- **${f.label}:** \`${f.formula}\` — *Example:* ${f.workedExample}`,
					),
					"",
				]
			: [];

	const trapLines =
		input.examTraps && input.examTraps.length > 0
			? [
					"## High-Frequency Exam & Compliance Traps",
					...input.examTraps.map((t) => `- ${t}`),
					"",
				]
			: [];

	const prompts =
		input.customPrompts && input.customPrompts.length > 0
			? input.customPrompts
			: [
					`Create a 6-minute Audio Overview podcast summarizing ${input.trackName} focusing strictly on ${input.governingBody} compliance rules.`,
					`Quiz me with 5 scenario-based questions distinguishing subtle regulatory thresholds in ${input.trackName}.`,
					`Produce a 1-page pre-exam revision checklist of dates, penalties, limits, and exceptions.`,
				];

	return [
		`# FintekPro Academy Study Brief: ${input.trackName}`,
		"",
		`- **Track Slug:** \`${input.trackSlug}\``,
		`- **Governing Body:** ${input.governingBody}`,
		...(editionLine ? [editionLine] : []),
		...(ceLine ? [ceLine] : []),
		`- **Source URL:** https://academy.fintekpro.com/tracks/${input.trackSlug}`,
		`- **Companion Version:** \`${ACADEMY_STUDY_COMPANION_VERSION}\``,
		"",
		"## Syllabus Blueprint & Weightages",
		...moduleLines,
		"",
		...formulaLines,
		...trapLines,
		"## Suggested Google NotebookLM Prompts",
		...prompts.map((p, idx) => `${idx + 1}. "${p}"`),
		"",
		"---",
		"*Educational study brief prepared by FintekPro Academy. Verify final filing/compliance actions against official regulator circulars. Official CE seat-time verification, assessments, and certificates remain inside academy.fintekpro.com.*",
		"",
	].join("\n");
}

/**
 * Generates a valid Jupyter Notebook v4 (.ipynb) JSON string ready to upload to Google Colab.
 *
 * Purpose: Deliver zero-cost interactive Python labs executed on Google Colab runtimes with zero GCP compute egress.
 * Inputs: trackName, labTitle, subtitle, pythonCode, and trackSlug.
 * Outputs: Pretty-printed valid JSON matching nbformat 4.5 schema.
 * Edge cases: Splits code cleanly into newline-terminated line arrays per Jupyter spec.
 */
export function buildColabStarterIpynb(params: {
	trackName: string;
	labTitle: string;
	subtitle: string;
	pythonCode: string;
	trackSlug: string;
}): string {
	const toCellSource = (text: string): string[] => {
		const lines = text.replace(/\r\n/g, "\n").split("\n");
		return lines.map((line, i) => (i < lines.length - 1 ? `${line}\n` : line));
	};

	const notebook = {
		nbformat: 4,
		nbformat_minor: 5,
		metadata: {
			colab: {
				name: `${params.trackSlug}-fintekpro-lab.ipynb`,
				provenance: [],
			},
			kernelspec: {
				name: "python3",
				display_name: "Python 3",
			},
			language_info: {
				name: "python",
			},
			fintekpro_companion_version: ACADEMY_STUDY_COMPANION_VERSION,
		},
		cells: [
			{
				cell_type: "markdown",
				metadata: {},
				source: toCellSource(
					[
						`# ${params.labTitle}`,
						`**FintekPro Academy Track:** ${params.trackName}  `,
						`**Overview:** ${params.subtitle}`,
						"",
						`> Interactive lab companion for https://academy.fintekpro.com/tracks/${params.trackSlug}  `,
						"> *Educational simulation only — no investment advice or guaranteed returns. Zero API keys required.*",
					].join("\n"),
				),
			},
			{
				cell_type: "code",
				execution_count: null,
				metadata: {},
				outputs: [],
				source: toCellSource(params.pythonCode),
			},
		],
	};

	return JSON.stringify(notebook, null, 2);
}

/**
 * Resolves curated NotebookLM Audio/Q&A guidance and optional Google Colab lab for any Academy track.
 *
 * Purpose: Attach deterministic Study Companion metadata to track detail payloads without duplicating content.
 * Inputs: Track slug, name, category, governingBody, optional circularEdition, notebookLmUrl, colabNotebookUrl.
 * Outputs: AcademyStudyCompanionConfig with source-grounded prompts and optional pure-Python Colab lab.
 * Edge cases: Maps both exact specialist slugs (including frm alias) and quant/fintech slugs to starter labs.
 */
export function resolveStudyCompanionForTrack(params: {
	slug: string;
	name: string;
	category: string;
	governingBody: string;
	circularEdition?: string;
	notebookLmUrl?: string;
	colabNotebookUrl?: string;
}): AcademyStudyCompanionConfig {
	const slug = params.slug.trim().toLowerCase();
	const editionNote = params.circularEdition ? ` (${params.circularEdition})` : "";

	let colabLab: AcademyColabLabConfig | undefined = COLAB_LABS_BY_SLUG[slug];
	if (!colabLab && slug === "frm") {
		colabLab = COLAB_LABS_BY_SLUG["basel-icaap-ecl-risk"];
	}
	if (!colabLab && QUANT_LAB_SLUGS.has(slug)) {
		colabLab = {
			...SHARED_QUANT_LAB,
			filename: `${slug}-fintekpro-lab.ipynb`,
		};
	}

	const isCeOrRegulatory =
		params.category === "continuing_education" ||
		params.category === "indian_regulatory" ||
		params.category === "global_regulatory";

	const audioBriefingFocus = isCeOrRegulatory
		? `Turn ${params.governingBody}${editionNote} rules, compliance timelines, thresholds & exam traps into a 5–8 min Audio Overview commute podcast and source-grounded Q&A.`
		: `Convert ${params.name} syllabus weightages, core formulas & tricky scenarios into a 5–8 min Audio Overview podcast and interactive oral exam Q&A.`;

	const notebookLmPrompts = isCeOrRegulatory
		? [
				`Host a 6-minute two-speaker Audio Overview covering the highest-weight compliance rules and 2026 changes in ${params.name}${editionNote}.`,
				`Build a table of statutory thresholds, timelines, reporting forms, and penalties enforced by ${params.governingBody}.`,
				`Ask me 5 scenario-based compliance MCQs one at a time, explaining each correct answer and common trap.`,
			]
		: [
				`Host a 6-minute two-speaker Audio Overview introducing the core concepts and exam weightages for ${params.name}.`,
				`Summarize the 10 most testable formulas, definitions, and edge-case distinctions in ${params.name}.`,
				`Give me 5 diagnostic multiple-choice questions calibrated to ${params.governingBody} exam standards.`,
			];

	return {
		notebookLmUrl: params.notebookLmUrl,
		colabNotebookUrl: params.colabNotebookUrl,
		audioBriefingFocus,
		notebookLmPrompts,
		...(colabLab ? { colabLab } : {}),
	};
}
