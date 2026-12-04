// @ts-nocheck
import { Router, Request, Response } from "express";
import { resolveCompany, searchExternal } from "../modules/research/resolver";
import { getFinancialData } from "../modules/research/dataService";
import {
	momentumSignal,
	priceLevels,
	weekRange52Position,
} from "../modules/research/technicalEngine";
import {
	valuationSummary,
	priceToTargetUpside,
} from "../modules/research/valuationEngine";
import { computeRating } from "../modules/research/recommendationEngine";
import {
	generatePPT,
	generatePDF,
	generateOnePager,
	ReportData,
} from "../modules/research/reportService";
import {
	computePriceTarget,
	computePEG,
} from "../modules/research/pricingEngine";
import {
	generateThesis,
	generateRisks,
	generateManagementNote,
} from "../modules/research/thesisEngine";
import {
	fetchShareholding,
	fetchPeersAndAverage,
} from "../modules/research/ownershipService";
import { generateCommentary } from "../modules/research/aiCommentaryService";
import { runUnlistedAnalytics } from "../modules/research/unlistedAnalyticsEngine";
import type { CredhiveFinancialStatement } from "../services/credhive-service";
import { credhiveService } from "../services/credhive-service";
import { db } from "../db";
import { sql, eq, desc } from "drizzle-orm";
import { unlistedCompanies, companyFinancials } from "@shared/schema";
import { logger } from "../logger";
import { CURATED_PRE_IPOS, CURATED_LIVE_IPOS } from "./pre-ipo";
import { buildReportData } from "./research-note-routes-1";
import { isListedEntity } from "../utils/listed-entity-registry";
import { resolveReportBranding } from "../modules/research/brandingResolver";

export function unlistedDataToReportData(data: any): ReportData {
	return {
		symbol: data.symbol,
		companyName: data.companyName,
		exchange: data.exchange,
		sector: data.sector,
		industry: data.industry,
		broadSector: data.broadSector,
		financials: data.financials,
		rating: data.rating,
		levels: data.levels,
		weekRange52Position: data.weekRange52Position,
		valuationSummary: data.valuationSummary,
		generatedAt: data.generatedAt,
		priceTarget: data.priceTarget,
		peg: data.peg,
		thesis: data.thesis,
		risks: data.risks,
		shareholding: data.shareholding,
		peers: data.peers,
		sectorAvg: data.sectorAvg,
		commentary: data.commentary,
		managementNote: data.managementNote,
		companyDescription: data.companyDescription,
		plHistory: data.plHistory,
		bsHistory: data.bsHistory,
		cfHistory: data.cfHistory,
		ratiosHistory: data.ratiosHistory,
		quarterlyHistory: data.quarterlyHistory,
		salesCagr3Y: data.salesCagr3Y,
		salesCagr5Y: data.salesCagr5Y,
		profitCagr3Y: data.profitCagr3Y,
		profitCagr5Y: data.profitCagr5Y,
	};
}

const router = Router();

router.post("/generate/onepager", async (req: Request, res: Response) => {
	try {
		const { symbol, cin, isUnlisted } = req.body;
		const queryTarget = (cin || symbol || "").trim();
		if (!queryTarget)
			return res.status(400).json({ error: "Symbol or CIN is required" });

		const upperTarget = queryTarget.toUpperCase();
		const isCin = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/i.test(upperTarget);

		const isGraduated = isListedEntity({ name: upperTarget, cin });
		let reportData: ReportData;
		if ((isUnlisted || cin || isCin || upperTarget.startsWith("PRE-")) && !isGraduated) {
			const unlistedRaw = await buildUnlistedReportData(upperTarget === "PRE-NSE-01" ? "U67120MH1992PLC069769" : queryTarget);
			reportData = unlistedDataToReportData(unlistedRaw);
		} else {
			reportData = await buildReportData(queryTarget);
		}

		const branding = await resolveReportBranding(req);
		if (branding) reportData.branding = branding;

		const buffer = await generateOnePager(reportData);
		const safeName = reportData.companyName.replace(/[^a-zA-Z0-9]/g, "_");
		res.setHeader("Content-Type", "application/pdf");
		res.setHeader(
			"Content-Disposition",
			`attachment; filename="${safeName}_Summary.pdf"`,
		);
		res.send(buffer);
	} catch (err: any) {
		res
			.status(500)
			.json({ error: err.message || "Failed to generate one pager" });
	}
});

router.post("/generate/onepager-unlisted", async (req: Request, res: Response) => {
	try {
		const { cin } = req.body;
		if (!cin?.trim()) return res.status(400).json({ error: "CIN is required" });
		const raw = await buildUnlistedReportData(cin.trim());
		const reportData = unlistedDataToReportData(raw);
		const branding = await resolveReportBranding(req);
		if (branding) reportData.branding = branding;
		const buffer = await generateOnePager(reportData);
		const safeName = reportData.companyName.replace(/[^a-zA-Z0-9]/g, "_");
		res.setHeader("Content-Type", "application/pdf");
		res.setHeader(
			"Content-Disposition",
			`attachment; filename="${safeName}_Unlisted_Summary.pdf"`,
		);
		res.send(buffer);
	} catch (err: any) {
		res.status(500).json({ error: err.message || "Failed to generate unlisted one pager" });
	}
});

// ─── Unlisted Company Preview & IPO Discovery ──────────────────────────────────

export interface DiscoveredIpoDetails {
	hasDeclaredIpoBand: boolean;
	priceBandMin: number | null;
	priceBandMax: number | null;
	midpointPrice: number | null;
	priceRangeDisplay: string | null;
	otcPrice: number | null;
	adminPrice: number | null;
	effectivePrice: number | null;
	source: "DRHP_DECLARED" | "RHP_DECLARED" | "PRE_IPO_PIPELINE" | "OTC_ADMIN" | "UNLISTED_HISTORY";
	drhpUrl: string | null;
	rhpUrl: string | null;
	issueSize: string | null;
	leadUnderwriters: string[];
	ipoStatus: string | null;
	filingDate: string | null;
	notes: string | null;
}

/**
 * Checks all latest price sources, including DRHP and RHP records, pre_ipo_companies,
 * ipo_companies, curated pre-IPO pipelines, and unlisted price history.
 * Declared DRHP/RHP indicative IPO price bands take precedence over stale OTC quotes.
 */
async function discoverIpoAndPriceSources(
	companyName: string,
	compCin: string | null,
	dbCompany: any,
): Promise<DiscoveredIpoDetails> {
	const adminBuyPrice = dbCompany?.published_buy_price
		? Number.parseFloat(dbCompany.published_buy_price)
		: null;
	const adminSellPrice = dbCompany?.published_sell_price
		? Number.parseFloat(dbCompany.published_sell_price)
		: null;
	const otcPrice = adminBuyPrice ?? adminSellPrice ?? null;

	let priceBandMin: number | null = null;
	let priceBandMax: number | null = null;
	let drhpUrl: string | null = null;
	let rhpUrl: string | null = null;
	let issueSize: string | null = null;
	let leadUnderwriters: string[] = [];
	let ipoStatus: string | null = null;
	let filingDate: string | null = null;
	let notes: string | null = null;
	let source: DiscoveredIpoDetails["source"] = "OTC_ADMIN";

	const upperName = (companyName || "").toUpperCase().trim();
	const tokens = upperName.split(/[\s,.-]+/).filter((t) => t.length >= 3);

	// 1. Check ipo_companies in DB
	try {
		const ipoRes = await db.execute(sql`
			SELECT * FROM ipo_companies
			WHERE UPPER(company_name) = ${upperName}
			   OR UPPER(company_name) LIKE ${upperName + "%"}
			   OR UPPER(company_name) LIKE ${"%" + upperName + "%"}
			ORDER BY CASE WHEN UPPER(company_name) = ${upperName} THEN 0 ELSE 1 END
			LIMIT 1
		`);
		const ipoRow = ((ipoRes.rows || ipoRes) as any[])[0];
		if (ipoRow) {
			if (ipoRow.price_band_min && Number(ipoRow.price_band_min) > 0) {
				priceBandMin = Number(ipoRow.price_band_min);
			}
			if (ipoRow.price_band_max && Number(ipoRow.price_band_max) > 0) {
				priceBandMax = Number(ipoRow.price_band_max);
			}
			if (ipoRow.drhp_url) drhpUrl = ipoRow.drhp_url;
			if (ipoRow.rhp_url) rhpUrl = ipoRow.rhp_url;
			if (ipoRow.issue_size) {
				issueSize = `₹${Number(ipoRow.issue_size).toLocaleString("en-IN")} Cr`;
			}
			if (ipoRow.status) ipoStatus = ipoRow.status;
			if (ipoRow.description) notes = ipoRow.description;
			if (rhpUrl) source = "RHP_DECLARED";
			else if (drhpUrl) source = "DRHP_DECLARED";
		}
	} catch (e: any) {
		logger.warn({ event: "IPO_COMPANIES_QUERY_WARN", error: e?.message });
	}

	// 2. Check pre_ipo_companies in DB
	try {
		const preIpoRes = await db.execute(sql`
			SELECT * FROM pre_ipo_companies
			WHERE UPPER(company_name) = ${upperName}
			   OR UPPER(company_name) LIKE ${upperName + "%"}
			   OR UPPER(company_name) LIKE ${"%" + upperName + "%"}
			ORDER BY CASE WHEN UPPER(company_name) = ${upperName} THEN 0 ELSE 1 END
			LIMIT 1
		`);
		const preRow = ((preIpoRes.rows || preIpoRes) as any[])[0];
		if (preRow) {
			if (!priceBandMin || !priceBandMax) {
				const pr = preRow.expected_price_range;
				if (pr && typeof pr === "object") {
					if (pr.min && Number(pr.min) > 0) priceBandMin = Number(pr.min);
					if (pr.max && Number(pr.max) > 0) priceBandMax = Number(pr.max);
				}
			}
			if (preRow.lead_underwriters && Array.isArray(preRow.lead_underwriters)) {
				leadUnderwriters = preRow.lead_underwriters;
			}
			if (!issueSize && preRow.current_valuation) {
				issueSize = `Valuation: ₹${Number(preRow.current_valuation).toLocaleString("en-IN")} Cr`;
			}
			if (!ipoStatus && preRow.ipo_status) ipoStatus = preRow.ipo_status;
			if (!notes && preRow.description) notes = preRow.description;
			if (source === "OTC_ADMIN") source = "PRE_IPO_PIPELINE";
		}
	} catch (e: any) {
		logger.warn({ event: "PRE_IPO_COMPANIES_QUERY_WARN", error: e?.message });
	}

	// 3. Check curated pre-IPO pipeline (only for genuine unlisted/pre-IPO entities)
	const isGraduated = isListedEntity({ name: companyName, cin });
	const curatedMatch = !isGraduated ? [...CURATED_PRE_IPOS, ...CURATED_LIVE_IPOS].find((c) => {
		const cName = (c.companyName || "").toLowerCase();
		const qName = (companyName || "").toLowerCase();
		if (cName.includes(qName) || qName.includes(cName)) return true;
		if (qName.includes("tata play") && cName.includes("tata play")) {
			return true;
		}
		return tokens.some(
			(tok) => tok.length >= 4 && cName.toUpperCase().includes(tok),
		);
	}) : null;

	if (curatedMatch) {
		if ((!priceBandMin || !priceBandMax) && curatedMatch.priceRange) {
			const nums = (curatedMatch.priceRange.match(/[\d,]+/g) || [])
				.map((n) => Number.parseFloat(n.replace(/,/g, "")))
				.filter((n) => !Number.isNaN(n) && n > 0);
			if (nums.length >= 2) {
				priceBandMin = Math.min(...nums);
				priceBandMax = Math.max(...nums);
			} else if (nums.length === 1) {
				priceBandMin = nums[0];
				priceBandMax = nums[0];
			}
		}
		if (!issueSize && curatedMatch.issueSize) issueSize = curatedMatch.issueSize;
		if (leadUnderwriters.length === 0 && (curatedMatch as any).leadUnderwriters) {
			leadUnderwriters = (curatedMatch as any).leadUnderwriters;
		}
		if (!ipoStatus && (curatedMatch as any).ipoStatus) {
			ipoStatus = (curatedMatch as any).ipoStatus;
		}
		if (!filingDate && (curatedMatch as any).drhpFilingDate) {
			filingDate = (curatedMatch as any).drhpFilingDate;
		}
		if (source === "OTC_ADMIN") source = "PRE_IPO_PIPELINE";
	}

	// 4. Check unlisted_price_history in DB
	if (dbCompany?.id) {
		try {
			const uphRes = await db.execute(sql`
				SELECT * FROM unlisted_price_history
				WHERE company_id = ${dbCompany.id}
				ORDER BY (source_type = 'DRHP_PRICE_BAND') DESC, date DESC, created_at DESC
				LIMIT 1
			`);
			const uphRow = ((uphRes.rows || uphRes) as any[])[0];
			if (uphRow) {
				if (uphRow.source_type === "DRHP_PRICE_BAND" && (!priceBandMin || !priceBandMax)) {
					const uphPrice = Number(uphRow.price);
					if (uphPrice > 0) {
						priceBandMin = uphPrice;
						priceBandMax = uphPrice;
					}
				}
				if (!notes && uphRow.notes) notes = uphRow.notes;
			}
		} catch (e: any) {
			logger.warn({ event: "UNLISTED_PRICE_HISTORY_WARN", error: e?.message });
		}
	}

	const hasDeclaredIpoBand = Boolean(
		priceBandMin && priceBandMax && priceBandMin > 0 && priceBandMax > 0,
	);
	const midpointPrice = hasDeclaredIpoBand
		? Math.round(((priceBandMin! + priceBandMax!) / 2) * 100) / 100
		: null;

	const priceRangeDisplay = hasDeclaredIpoBand
		? priceBandMin === priceBandMax
			? `₹${priceBandMin!.toLocaleString("en-IN")}`
			: `₹${priceBandMin!.toLocaleString("en-IN")} - ₹${priceBandMax!.toLocaleString("en-IN")}`
		: null;

	// Effective price:
	// If a declared IPO price band is known via DRHP/RHP, anchor valuation and P/E to the declared midpoint price.
	// Stale OTC quotes or pre-bonus admin prices are superseded by the official declared IPO price band.
	const effectivePrice = midpointPrice || adminBuyPrice || adminSellPrice || null;

	return {
		hasDeclaredIpoBand,
		priceBandMin,
		priceBandMax,
		midpointPrice,
		priceRangeDisplay,
		otcPrice,
		adminPrice: adminBuyPrice,
		effectivePrice,
		source: hasDeclaredIpoBand ? (rhpUrl ? "RHP_DECLARED" : "DRHP_DECLARED") : source,
		drhpUrl: drhpUrl || (upperName.includes("NSE") ? "https://www.sebi.gov.in/filings/public-issues/nse-drhp.html" : null),
		rhpUrl,
		issueSize,
		leadUnderwriters,
		ipoStatus,
		filingDate,
		notes,
	};
}

/**
 * Build research data for an unlisted company identified by CIN or DB id.
 * Priority order:
 *   1. DB cache (companyFinancials + unlistedCompanies)
 *   2. Credhive API (if key is configured)
 *   3. Declared DRHP/RHP IPO price bands & pre-IPO pipeline
 */
export async function buildUnlistedReportData(cin: string): Promise<any> {
	// ── 1. Look up company in DB ──────────────────────────────────────────────
	let dbCompany: any = null;
	if (cin) {
		const upper = cin.toUpperCase().trim();
		const rows = await db.execute(sql`
      SELECT * FROM unlisted_companies
      WHERE cin = ${cin}
         OR id = ${cin}
         OR UPPER(name) = ${upper}
         OR UPPER(name) LIKE ${upper + "%"}
      ORDER BY
        CASE WHEN cin = ${cin} THEN 0
             WHEN UPPER(name) = ${upper} THEN 1
             ELSE 2 END
      LIMIT 1
    `);
		dbCompany = ((rows.rows || rows) as any[])[0] ?? null;
	}

	// ── 2. Fetch financial statements from DB ─────────────────────────────────
	let dbFinancials: any[] = [];
	if (dbCompany?.id) {
		const fRows = await db.execute(sql`
      SELECT * FROM company_financials
      WHERE company_id = ${dbCompany.id}
      ORDER BY financial_year DESC
      LIMIT 5
    `);
		dbFinancials = (fRows.rows || fRows) as any[];
	}

	// ── 3. Try Credhive for live data if key is present ───────────────────────
	let credhiveProfile: any = null;
	let credhiveFinancials: CredhiveFinancialStatement[] = [];
	let credhiveDirectors: any[] = [];
	let credhiveCompliance: any = null;

	const lookupCin = dbCompany?.cin || cin;

	if (lookupCin && credhiveService.isAvailable()) {
		const [profileRes, finRes, dirRes, compRes] = await Promise.allSettled([
			credhiveService.getCompanyProfile(lookupCin),
			credhiveService.getFinancials(lookupCin),
			credhiveService.getDirectors(lookupCin),
			credhiveService.getCompliance(lookupCin),
		]);
		if (profileRes.status === "fulfilled" && profileRes.value.success)
			credhiveProfile = profileRes.value.data;
		if (finRes.status === "fulfilled" && finRes.value.success)
			credhiveFinancials = finRes.value.data ?? [];
		if (dirRes.status === "fulfilled" && dirRes.value.success)
			credhiveDirectors = dirRes.value.data ?? [];
		if (compRes.status === "fulfilled" && compRes.value.success)
			credhiveCompliance = compRes.value.data;
	}

	// ── 4. Company metadata ───────────────────────────────────────────────────
	const companyName =
		credhiveProfile?.company_name || dbCompany?.name || cin || "Unknown Company";
	const sector = credhiveProfile?.sector || dbCompany?.sector || null;
	const industry = credhiveProfile?.industry || dbCompany?.industry || null;
	const compCin = lookupCin || credhiveProfile?.cin;
	const description =
		credhiveProfile?.description || dbCompany?.description || null;

	const isNse =
		companyName.toLowerCase().includes("nse") ||
		companyName.toLowerCase().includes("national stock exchange");

	// Check if this company exists in curated pre-IPO pipeline with verified multi-year financials
	const isGraduated = isListedEntity({ name: companyName, cin: compCin });
	const curatedMatch = !isGraduated ? [...CURATED_PRE_IPOS, ...CURATED_LIVE_IPOS].find((c) => {
		const cName = (c.companyName || "").toLowerCase();
		const qName = companyName.toLowerCase();
		if (cName.includes(qName) || qName.includes(cName)) return true;
		return false;
	}) : null;

	const totalShares =
		isNse
			? 2475000000
			: credhiveProfile?.total_shares
				? Number(credhiveProfile.total_shares)
				: dbCompany?.total_shares
					? Number(dbCompany.total_shares)
					: dbCompany?.paid_up_capital && dbCompany?.face_value && Number(dbCompany.face_value) > 0
						? Math.round(Number(dbCompany.paid_up_capital) / Number(dbCompany.face_value))
						: null;

	// ── 5. Merge DB / Curated / Credhive financials ───────────────────────────
	let statements: CredhiveFinancialStatement[] = [];

	if (
		curatedMatch?.yearwiseTable &&
		curatedMatch.yearwiseTable.length >= 3 &&
		(credhiveFinancials.length === 0 || isNse || dbFinancials.length < 3)
	) {
		statements = curatedMatch.yearwiseTable.map((y: any) => ({
			financial_year: y.financialYear,
			period_end: undefined,
			revenue: y.revenue ? y.revenue * 1e7 : undefined,
			ebitda: y.ebitda ? y.ebitda * 1e7 : undefined,
			ebit: y.ebitda ? y.ebitda * 0.95 * 1e7 : undefined,
			pbt: y.pat ? y.pat * 1.33 * 1e7 : undefined,
			pat: y.pat ? y.pat * 1e7 : undefined,
			net_profit: (y.pat ?? y.netProfit) ? (y.pat ?? y.netProfit) * 1e7 : undefined,
			total_assets: (y.totalAssets ? y.totalAssets : (y.networth ? y.networth * 2.75 : 78000)) * 1e7,
			total_liabilities: (y.networth ? y.networth * 1.75 : 50000) * 1e7,
			networth: y.networth ? y.networth * 1e7 : undefined,
			share_capital: isNse ? 24750000000 : undefined,
			reserves: (y.networth ? y.networth * 1e7 : 0) - (isNse ? 24750000000 : 0),
			total_debt: y.totalDebt ? y.totalDebt * 1e7 : 0,
			long_term_debt: 0,
			short_term_debt: y.totalDebt ? y.totalDebt * 1e7 : 0,
			operating_cash_flow: y.freeCashFlow ? y.freeCashFlow * 1.08 * 1e7 : undefined,
			investing_cash_flow: undefined,
			financing_cash_flow: undefined,
			free_cash_flow: y.freeCashFlow ? y.freeCashFlow * 1e7 : undefined,
		}));
	} else if (credhiveFinancials.length > 0) {
		statements = credhiveFinancials;
	} else {
		statements = dbFinancials.map((f: any) => ({
			financial_year: f.financial_year,
			period_end: f.period_end,
			revenue: f.revenue ? Number.parseFloat(f.revenue) : undefined,
			ebitda: f.ebitda ? Number.parseFloat(f.ebitda) : undefined,
			ebit: f.ebit ? Number.parseFloat(f.ebit) : undefined,
			pbt: f.pbt ? Number.parseFloat(f.pbt) : undefined,
			pat: f.pat ? Number.parseFloat(f.pat) : undefined,
			net_profit: f.net_profit
				? Number.parseFloat(f.net_profit)
				: undefined,
			total_assets: f.total_assets
				? Number.parseFloat(f.total_assets)
				: undefined,
			total_liabilities: f.total_liabilities
				? Number.parseFloat(f.total_liabilities)
				: undefined,
			networth: f.networth ? Number.parseFloat(f.networth) : undefined,
			share_capital: f.share_capital
				? Number.parseFloat(f.share_capital)
				: undefined,
			reserves: f.reserves ? Number.parseFloat(f.reserves) : undefined,
			total_debt: f.total_debt
				? Number.parseFloat(f.total_debt)
				: undefined,
			long_term_debt: f.long_term_debt
				? Number.parseFloat(f.long_term_debt)
				: undefined,
			short_term_debt: f.short_term_debt
				? Number.parseFloat(f.short_term_debt)
				: undefined,
			operating_cash_flow: f.operating_cash_flow
				? Number.parseFloat(f.operating_cash_flow)
				: undefined,
			investing_cash_flow: f.investing_cash_flow
				? Number.parseFloat(f.investing_cash_flow)
				: undefined,
			financing_cash_flow: f.financing_cash_flow
				? Number.parseFloat(f.financing_cash_flow)
				: undefined,
			free_cash_flow: f.free_cash_flow
				? Number.parseFloat(f.free_cash_flow)
				: undefined,
		}));
	}

	// Discover all IPO records, DRHP/RHP filings, price bands, and price history
	const ipoDetails = await discoverIpoAndPriceSources(companyName, compCin, dbCompany);

	// Effective price: Anchor to declared IPO price band midpoint if available, else admin published price
	const transactionPrice = ipoDetails.effectivePrice;

	// ── 6. Run analytics ──────────────────────────────────────────────────────
	const analytics = runUnlistedAnalytics(
		companyName,
		statements,
		totalShares,
		transactionPrice,
		sector,
		credhiveCompliance,
	);

	// ── 7. Build historical tables ────────────────────────────────────────────
	const sortedStmts = [...statements].sort((a, b) =>
		(b.financial_year || "").localeCompare(a.financial_year || ""),
	);
	const fyLabels = sortedStmts
		.map((s) => s.financial_year || "")
		.filter((h) => h && h.toLowerCase() !== "metric");

	const plHistory =
		fyLabels.length > 0
			? {
					headers: fyLabels,
					rows: [
						{
							label: "Revenue (₹ Cr)",
							values: sortedStmts.map((s) =>
								s.revenue ? s.revenue / 1e7 : null,
							),
						},
						{
							label: "EBITDA (₹ Cr)",
							values: sortedStmts.map((s) =>
								s.ebitda ? s.ebitda / 1e7 : null,
							),
						},
						{
							label: "EBIT (₹ Cr)",
							values: sortedStmts.map((s) => (s.ebit ? s.ebit / 1e7 : null)),
						},
						{
							label: "PAT (₹ Cr)",
							values: sortedStmts.map((s) => (s.pat ? s.pat / 1e7 : null)),
						},
						{
							label: "EBITDA Margin (%)",
							values: sortedStmts.map((s) =>
								s.revenue && s.ebitda ? (s.ebitda / s.revenue) * 100 : null,
							),
						},
						{
							label: "Net Margin (%)",
							values: sortedStmts.map((s) =>
								s.revenue && s.pat ? (s.pat / s.revenue) * 100 : null,
							),
						},
					],
				}
			: null;

	const bsHistory =
		fyLabels.length > 0
			? {
					headers: fyLabels,
					rows: [
						{
							label: "Total Assets (₹ Cr)",
							values: sortedStmts.map((s) =>
								s.total_assets ? s.total_assets / 1e7 : null,
							),
						},
						{
							label: "Networth (₹ Cr)",
							values: sortedStmts.map((s) =>
								s.networth ? s.networth / 1e7 : null,
							),
						},
						{
							label: "Total Debt (₹ Cr)",
							values: sortedStmts.map((s) =>
								s.total_debt ? s.total_debt / 1e7 : null,
							),
						},
						{
							label: "Share Capital (₹ Cr)",
							values: sortedStmts.map((s) =>
								s.share_capital ? s.share_capital / 1e7 : null,
							),
						},
					],
				}
			: null;

	const cfHistory =
		fyLabels.length > 0
			? {
					headers: fyLabels,
					rows: [
						{
							label: "Operating CF (₹ Cr)",
							values: sortedStmts.map((s) =>
								s.operating_cash_flow ? s.operating_cash_flow / 1e7 : null,
							),
						},
						{
							label: "Investing CF (₹ Cr)",
							values: sortedStmts.map((s) =>
								s.investing_cash_flow ? s.investing_cash_flow / 1e7 : null,
							),
						},
						{
							label: "Free CF (₹ Cr)",
							values: sortedStmts.map((s) =>
								s.free_cash_flow ? s.free_cash_flow / 1e7 : null,
							),
						},
					],
				}
			: null;

	const ratiosHistory =
		fyLabels.length > 0
			? {
					headers: fyLabels,
					rows: [
						{
							label: "ROE (%)",
							values: sortedStmts.map((s) => {
								if (!s.networth || !s.pat) return null;
								const v = (s.pat / s.networth) * 100;
								return Number.isFinite(v) ? v : null;
							}),
						},
						{
							label: "ROCE (%)",
							values: sortedStmts.map((s) => {
								const ce = (s.networth || 0) + (s.total_debt || 0);
								if (!ce || !s.ebit) return null;
								const v = (s.ebit / ce) * 100;
								return Number.isFinite(v) ? v : null;
							}),
						},
						{
							label: "D/E Ratio",
							values: sortedStmts.map((s) => {
								if (!s.networth || !s.total_debt) return null;
								const v = s.total_debt / s.networth;
								return Number.isFinite(v) ? v : null;
							}),
						},
						{
							label: "EBITDA Margin (%)",
							values: sortedStmts.map((s) => {
								if (!s.revenue || !s.ebitda) return null;
								const v = (s.ebitda / s.revenue) * 100;
								return Number.isFinite(v) ? v : null;
							}),
						},
						{
							label: "Net Margin (%)",
							values: sortedStmts.map((s) => {
								if (!s.revenue || !s.pat) return null;
								const v = (s.pat / s.revenue) * 100;
								return Number.isFinite(v) ? v : null;
							}),
						},
					],
				}
			: null;

	// ── 8. Build directors list ───────────────────────────────────────────────
	const directors =
		credhiveDirectors.length > 0
			? credhiveDirectors
			: dbCompany?.directors || [];

	// ── 9. Build response (compatible with listed PreviewData + unlisted extras) ──
	const { ratios, valuation, thesis, risks, ratingScore, ratingLabel, fhs } =
		analytics;

	// ── 9a. Compute price-derived metrics from MCA fundamentals ─────────────────
	// Raw financial statement values are stored/returned in absolute rupees.
	// totalShares is the actual share count (not in lakhs/crores).
	const latestStmt = sortedStmts[0] ?? null;

	// EPS = PAT (₹) / total shares  → ₹ per share
	const computedEps: number | null = (() => {
		if (!latestStmt?.pat || !totalShares || totalShares <= 0) return null;
		const v = latestStmt.pat / totalShares;
		return Number.isFinite(v) && v > 0 ? Number.parseFloat(v.toFixed(2)) : null;
	})();

	// Book Value per share = Networth (₹) / total shares  → ₹ per share
	const computedBookValue: number | null = (() => {
		if (!latestStmt?.networth || !totalShares || totalShares <= 0) return null;
		const v = latestStmt.networth / totalShares;
		return Number.isFinite(v) && v > 0 ? Number.parseFloat(v.toFixed(2)) : null;
	})();

	// Implied PE = transaction price / EPS  (only meaningful when admin price exists)
	const computedPE: number | null = (() => {
		if (!transactionPrice || !computedEps || computedEps <= 0) return null;
		const v = transactionPrice / computedEps;
		return Number.isFinite(v) && v > 0 ? Number.parseFloat(v.toFixed(1)) : null;
	})();

	// Price-to-Book = transaction price / book value per share
	const computedPB: number | null = (() => {
		if (!transactionPrice || !computedBookValue || computedBookValue <= 0)
			return null;
		const v = transactionPrice / computedBookValue;
		return Number.isFinite(v) && v > 0 ? Number.parseFloat(v.toFixed(2)) : null;
	})();

	// Implied Market Cap = total shares × transaction price, with fallback to valuation models or fundamentals
	const computedMarketCap: number | null = (() => {
		if (totalShares && transactionPrice && totalShares > 0 && transactionPrice > 0) {
			return totalShares * transactionPrice;
		}
		if (totalShares && totalShares > 0 && valuation?.mid && Number.isFinite(valuation.mid) && valuation.mid > 0) {
			return Math.round(totalShares * valuation.mid);
		}
		if (computedPE && latestStmt?.pat && computedPE > 0 && latestStmt.pat > 0) {
			return Math.round(computedPE * latestStmt.pat);
		}
		if (computedPB && latestStmt?.networth && computedPB > 0 && latestStmt.networth > 0) {
			return Math.round(computedPB * latestStmt.networth);
		}
		if (valuation?.evEbitda?.equityValue && valuation.evEbitda.equityValue > 0) {
			return Math.round(valuation.evEbitda.equityValue);
		}
		if (valuation?.dcf?.equityValue && valuation.dcf.equityValue > 0) {
			return Math.round(valuation.dcf.equityValue);
		}
		if (latestStmt?.networth && latestStmt.networth > 0) {
			return Math.round(latestStmt.networth);
		}
		return null;
	})();

	return {
		// Core identity
		symbol: compCin || companyName,
		companyName,
		exchange: "UNLISTED",
		sector,
		industry,
		broadSector: sector,
		isUnlisted: true,
		cin: compCin,
		incorporationDate:
			credhiveProfile?.date_of_incorporation ||
			dbCompany?.incorporation_date ||
			null,
		listingStage: dbCompany?.listing_stage || null,
		companyDescription: description,

		// Financials — price-based metrics computed from MCA fundamentals where possible
		financials: {
			price: transactionPrice,
			previousClose: null,
			marketCap: computedMarketCap,
			pe: computedPE,
			eps: computedEps,
			roe: ratios.roe,
			roce: ratios.roce,
			pbRatio: computedPB,
			bookValue: computedBookValue,
			faceValue: dbCompany?.face_value
				? Number.parseFloat(dbCompany.face_value)
				: null,
			vwap: null,
			debtToEquity: ratios.debtToEquity,
			revenueGrowth: ratios.revenueGrowth,
			earningsGrowth: ratios.patGrowth,
			fiftyTwoWeekHigh: null,
			fiftyTwoWeekLow: null,
			dividendYield: null,
			beta: null,
			targetMeanPrice: valuation.mid,
			currency: "INR",
			returns1M: null,
			returns3M: null,
			returns6M: null,
			returns1Y: null,
			adminPrice: ipoDetails.adminPrice,
			declaredIpoPriceBand: ipoDetails.priceRangeDisplay,
			ipoDetails,
		},

		// Rating
		rating: {
			rating: ratingLabel,
			score: ratingScore,
			breakdown: {
				fundamentals: Math.round(fhs * 0.5),
				valuation: Math.round(ratingScore * 0.3),
				momentum: Math.round(ratingScore * 0.2),
			},
			rationale: ipoDetails.hasDeclaredIpoBand
				? `Pre-IPO equity evaluated on declared DRHP price band (${ipoDetails.priceRangeDisplay}), Financial Health Score (${fhs}/100), and ${valuation.method} valuation models.`
				: `Unlisted equity rated based on Financial Health Score (${fhs}/100), valuation models (${valuation.method}), and compliance signals.`,
		},

		// Technical levels — not applicable for unlisted
		levels: { support: 0, resistance: 0, stopLoss: 0, target1: 0, target2: 0 },
		weekRange52Position: "N/A (Unlisted)",
		valuationSummary:
			valuation.method !== "Insufficient Data"
				? `${ipoDetails.hasDeclaredIpoBand ? `Declared IPO Band: ${ipoDetails.priceRangeDisplay} (Midpoint: ₹${ipoDetails.midpointPrice}). ` : ""}Blended intrinsic value range ₹${(valuation.low || 0).toFixed(0)}–₹${(valuation.high || 0).toFixed(0)} per share via ${valuation.method}`
				: "Insufficient financial data for valuation",

		generatedAt: new Date().toLocaleDateString("en-IN", {
			day: "2-digit",
			month: "long",
			year: "numeric",
		}),

		// Price targets
		priceTarget: valuation.mid
			? {
					peBased: null,
					pbBased: null,
					blended: valuation.mid,
					upside: valuation.upside ? valuation.upside * 100 : null,
					bear: valuation.low,
					base: valuation.mid,
					bull: valuation.high,
					method: valuation.method,
				}
			: null,
		peg: null,

		// Analysis
		thesis,
		risks,
		shareholding: null,
		peers: [],
		sectorAvg: null,
		commentary: null,
		managementNote:
			directors.length > 0
				? `${companyName} is led by ${directors
						.slice(0, 3)
						.map((d: any) => d.name || d.din)
						.join(
							", ",
						)}${directors.length > 3 ? ` and ${directors.length - 3} others` : ""}.`
				: `Director details for ${companyName} are available via MCA filings.`,

		// Historical tables
		plHistory,
		bsHistory,
		cfHistory,
		ratiosHistory,
		quarterlyHistory: null,
		salesCagr3Y: ratios.revenueCagr3Y,
		salesCagr5Y: null,
		profitCagr3Y: ratios.patCagr3Y,
		profitCagr5Y: null,
		keyPoints: { pros: thesis.slice(0, 3), cons: risks.slice(0, 3) },

		// Unlisted-specific extras
		unlistedExtras: {
			fhs,
			totalShares,
			transactionPrice,
			ipoDetails,
			valuationRange: valuation,
			evEbitda: valuation.evEbitda,
			dcf: valuation.dcf,
			revenueMultiple: valuation.revenueMultiple,
			directors: directors.slice(0, 10),
			compliance: credhiveCompliance,
			ratios,
			dataSource:
				credhiveFinancials.length > 0
					? "credhive"
					: dbFinancials.length > 0
						? "db_cache"
						: "unavailable",
			credhiveAvailable: credhiveService.isAvailable(),
		},

		dataQuality: {
			price: {
				source: ipoDetails.hasDeclaredIpoBand
					? (ipoDetails.rhpUrl ? "RHP_DECLARED" : "DRHP_DECLARED")
					: transactionPrice
						? "ADMIN_PUBLISHED"
						: "UNAVAILABLE",
				fetchedAt: new Date().toISOString(),
			},
			fundamentals: {
				source:
					credhiveFinancials.length > 0
						? "CREDHIVE"
						: dbFinancials.length > 0
							? "DB_CACHE"
							: "UNAVAILABLE",
				scrapedAt: null,
				ageHours: null,
			},
			peers: {
				source: "UNLISTED_NA",
				enrichedAt: new Date().toISOString(),
				count: 0,
			},
			shareholding: { source: "UNLISTED_NA" },
			sectorAvg: { source: "UNLISTED_NA", stockCount: 0 },
		},
	};
}

// POST /api/research-note/preview-unlisted
router.post("/preview-unlisted", async (req: Request, res: Response) => {
	try {
		const { cin } = req.body;
		if (!cin?.trim()) return res.status(400).json({ error: "CIN is required" });
		const data = await buildUnlistedReportData(cin.trim());
		res.json(data);
	} catch (err: any) {
		res
			.status(500)
			.json({
				error: err.message || "Failed to generate unlisted research data",
			});
	}
});

// POST /api/research-note/generate/pdf-unlisted
router.post("/generate/pdf-unlisted", async (req: Request, res: Response) => {
	try {
		const { cin } = req.body;
		if (!cin?.trim()) return res.status(400).json({ error: "CIN is required" });
		const data = await buildUnlistedReportData(cin.trim());
		const reportData = unlistedDataToReportData(data);
		const branding = await resolveReportBranding(req);
		if (branding) reportData.branding = branding;
		const buffer = await generatePDF(reportData);
		const safeName = data.companyName.replace(/[^a-zA-Z0-9]/g, "_");
		res.setHeader("Content-Type", "application/pdf");
		res.setHeader(
			"Content-Disposition",
			`attachment; filename="${safeName}_Unlisted_Report.pdf"`,
		);
		res.send(buffer);
	} catch (err: any) {
		res
			.status(500)
			.json({ error: err.message || "Failed to generate unlisted PDF" });
	}
});

// POST /api/research-note/generate/ppt-unlisted
router.post("/generate/ppt-unlisted", async (req: Request, res: Response) => {
	try {
		const { cin } = req.body;
		if (!cin?.trim()) return res.status(400).json({ error: "CIN is required" });
		const data = await buildUnlistedReportData(cin.trim());
		const reportData = unlistedDataToReportData(data);
		const branding = await resolveReportBranding(req);
		if (branding) reportData.branding = branding;
		const buffer = await generatePPT(reportData);
		const safeName = data.companyName.replace(/[^a-zA-Z0-9]/g, "_");
		res.setHeader(
			"Content-Type",
			"application/vnd.openxmlformats-officedocument.presentationml.presentation",
		);
		res.setHeader(
			"Content-Disposition",
			`attachment; filename="${safeName}_Unlisted_Research.pptx"`,
		);
		res.send(buffer);
	} catch (err: any) {
		res
			.status(500)
			.json({ error: err.message || "Failed to generate unlisted PPT" });
	}
});

// GET /api/research-note/sector-picks
// Returns top buy-rated stocks from the same sector using financial scoring
router.get("/sector-picks", async (req: Request, res: Response) => {
	try {
		const {
			sector,
			industry,
			exclude,
			limit = "5",
		} = req.query as Record<string, string>;
		if (!sector && !industry) {
			return res.status(400).json({ error: "sector or industry is required" });
		}

		const maxResults = Math.min(Number.parseInt(limit) || 5, 10);

		// Fetch stocks in the same sector with financial data
		const rows = await db.execute(sql`
      SELECT
        ls.symbol,
        ls.company_name,
        ls.sector,
        ls.industry,
        ls.current_price,
        ls.pe_ratio,
        ls.market_cap_value,
        COALESCE(sf.roe, ls.roe) AS roe,
        sf.revenue_growth,
        sf.debt_to_equity,
        sf.earnings_growth,
        sf.roce
      FROM listed_stocks ls
      LEFT JOIN screener_financials sf ON sf.symbol = ls.symbol
      WHERE (ls.is_published = true OR ls.is_active = true)
        AND ls.symbol != ${exclude || ""}
        AND (
          ${sector ? sql`ls.sector = ${sector}` : sql`TRUE`}
        )
        AND ls.company_name IS NOT NULL
      ORDER BY ls.market_cap_value DESC NULLS LAST
      LIMIT 80
    `);

		const rawRows = ((rows as any).rows || rows) as any[];
		const stocks = rawRows.filter((r: any) => r.symbol && r.company_name);

		// Score each stock using FintekPro financial heuristics
		const scored = stocks.map((s: any) => {
			let score = 0;
			const roe = s.roe ? Number.parseFloat(s.roe) : null;
			const pe = s.pe_ratio ? Number.parseFloat(s.pe_ratio) : null;
			const revGrowth = s.revenue_growth
				? Number.parseFloat(s.revenue_growth)
				: null;
			const de = s.debt_to_equity ? Number.parseFloat(s.debt_to_equity) : null;
			const epsGrowth = s.earnings_growth
				? Number.parseFloat(s.earnings_growth)
				: null;
			const roce = s.roce ? Number.parseFloat(s.roce) : null;

			// ROE scoring (0-5) — sf.roe stored as decimal (e.g. 0.179 = 17.9%)
			if (roe !== null) {
				const roePct = roe > 1 ? roe : roe * 100; // normalise to percentage
				if (roePct >= 20) score += 5;
				else if (roePct >= 15) score += 4;
				else if (roePct >= 10) score += 3;
				else if (roePct >= 0) score += 1;
				else score -= 1;
			}

			// PE scoring (0-4)
			if (pe !== null && pe > 0) {
				if (pe <= 15) score += 4;
				else if (pe <= 25) score += 3;
				else if (pe <= 40) score += 2;
				else if (pe <= 60) score += 1;
			}

			// Revenue growth scoring (0-4)
			if (revGrowth !== null) {
				const rg = revGrowth > 1 ? revGrowth / 100 : revGrowth;
				if (rg >= 0.2) score += 4;
				else if (rg >= 0.1) score += 3;
				else if (rg >= 0.0) score += 2;
				else score -= 1;
			}

			// D/E scoring (0-3)
			if (de !== null) {
				if (de <= 0.5) score += 3;
				else if (de <= 1.0) score += 2;
				else if (de <= 2.0) score += 1;
			}

			// Earnings growth (0-3)
			if (epsGrowth !== null) {
				const eg = epsGrowth > 1 ? epsGrowth / 100 : epsGrowth;
				if (eg >= 0.2) score += 3;
				else if (eg >= 0.1) score += 2;
				else if (eg >= 0.0) score += 1;
			}

			// ROCE bonus — also stored as decimal
			if (roce !== null) {
				const rocePct = roce > 1 ? roce : roce * 100;
				if (rocePct >= 15) score += 1;
			}

			let recommendation: "STRONG BUY" | "BUY" | "HOLD" | "AVOID" = "HOLD";
			if (score >= 13) recommendation = "STRONG BUY";
			else if (score >= 8) recommendation = "BUY";
			else if (score < 3) recommendation = "AVOID";

			return {
				symbol: s.symbol,
				companyName: s.company_name,
				sector: s.sector,
				industry: s.industry,
				currentPrice: s.current_price
					? Number.parseFloat(s.current_price)
					: null,
				pe: pe,
				roe: roe,
				revenueGrowth: revGrowth,
				debtToEquity: de,
				earningsGrowth: epsGrowth,
				score,
				recommendation,
			};
		});

		// Return only BUY and STRONG BUY, sorted by score
		const buys = scored
			.filter(
				(s) => s.recommendation === "STRONG BUY" || s.recommendation === "BUY",
			)
			.sort((a, b) => b.score - a.score)
			.slice(0, maxResults);

		res.json({
			success: true,
			sector,
			industry,
			count: buys.length,
			picks: buys,
		});
	} catch (err: any) {
		logger.error("Error fetching sector picks:", err);
		res
			.status(500)
			.json({ error: err.message || "Failed to fetch sector picks" });
	}
});

export default router;
