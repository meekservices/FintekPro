/**
 * @module research-instrument-catalog-service
 * @description Dynamic multi-asset instrument search and quote refresh service for
 *              FintekPro Research Lists across Stocks, Mutual Funds, ETFs, Bonds,
 *              Fixed Deposits, REITs/InvITs, AIF/PMS, and Mixed multi-asset universes.
 *
 * GCR v1.0 compliance:
 *   - Strict layered architecture (services layer)
 *   - Drizzle ORM / readDb replica for read-only lookups
 *   - JSDoc on all exported functions
 *   - Structured logs: { event, user_id, latency_ms, status }
 */

import { and, asc, desc, eq, gt, ilike, or, sql } from "drizzle-orm";
import { db, readDb } from "../db";
import { logger } from "../logger";
import {
	aifMaster,
	bondCatalog,
	instrumentMaster,
	invits,
	irisFdProducts,
	listedStocks,
	mutualFunds,
	pmsMaster,
	reits,
	screenerMasterSnapshots,
} from "@shared/schema";

export type ResearchUniverseCode =
	| "STOCK"
	| "MF"
	| "ETF"
	| "BOND"
	| "FD"
	| "REIT"
	| "AIF_PMS"
	| "MIXED";

export interface ResearchCatalogInstrument {
	id: string;
	name: string;
	symbol: string | null;
	isin: string | null;
	sector: string | null;
	industry: string | null;
	category: string | null;
	fundHouse: string | null;
	marketCap: string | null;
	currentPrice: number | null;
	nav: number | null;
	dayChange: number | null;
	dayChangePercent: number | null;
	weekHigh52: number | null;
	weekLow52: number | null;
	returns1y: number | null;
	returns3y: number | null;
	returns5y: number | null;
	expenseRatio: number | null;
	aum: number | null;
	riskLevel: string | null;
	rating: string | number | null;
	yieldToMaturity: number | null;
	couponRate: number | null;
	interestRate: number | null;
	tenureMonths: number | null;
	creditRating: string | null;
	type: "stock" | "mutual_fund" | "etf" | "bond" | "fd" | "reit_invit" | "aif_pms";
}

export interface SearchResearchInstrumentsParams {
	universe?: string;
	assetType?: string;
	query?: string;
	category?: string;
	minAum?: string;
	maxExpenseRatio?: string;
	minReturns3y?: string;
	sector?: string;
	marketCap?: string;
	limit?: number;
	offset?: number;
}

const HIGH_GRADE_FD_FALLBACK: ResearchCatalogInstrument[] = [
	{
		id: "fd-bajaj-finance-aaa",
		name: "Bajaj Finance Fixed Deposit (AAA)",
		symbol: "BAJFIN-FD",
		isin: null,
		sector: "NBFC Fixed Deposit",
		industry: "Fixed Income",
		category: "NBFC",
		fundHouse: "Bajaj Finance Ltd",
		marketCap: null,
		currentPrice: 15000,
		nav: null,
		dayChange: null,
		dayChangePercent: null,
		weekHigh52: null,
		weekLow52: null,
		returns1y: 8.6,
		returns3y: 8.6,
		returns5y: null,
		expenseRatio: null,
		aum: null,
		riskLevel: "Low",
		rating: "AAA",
		yieldToMaturity: null,
		couponRate: null,
		interestRate: 8.6,
		tenureMonths: 42,
		creditRating: "CRISIL AAA",
		type: "fd",
	},
	{
		id: "fd-shriram-finance-aa-plus",
		name: "Shriram Finance Unnati FD (AA+)",
		symbol: "SHRIRAM-FD",
		isin: null,
		sector: "NBFC Fixed Deposit",
		industry: "Fixed Income",
		category: "NBFC",
		fundHouse: "Shriram Finance Ltd",
		marketCap: null,
		currentPrice: 5000,
		nav: null,
		dayChange: null,
		dayChangePercent: null,
		weekHigh52: null,
		weekLow52: null,
		returns1y: 8.47,
		returns3y: 8.47,
		returns5y: null,
		expenseRatio: null,
		aum: null,
		riskLevel: "Low",
		rating: "AA+",
		yieldToMaturity: null,
		couponRate: null,
		interestRate: 8.47,
		tenureMonths: 50,
		creditRating: "ICRA AA+",
		type: "fd",
	},
	{
		id: "fd-mahindra-finance-aaa",
		name: "Mahindra Finance Samruddhi FD (AAA)",
		symbol: "MMFSL-FD",
		isin: null,
		sector: "NBFC Fixed Deposit",
		industry: "Fixed Income",
		category: "NBFC",
		fundHouse: "Mahindra & Mahindra Financial Services",
		marketCap: null,
		currentPrice: 5000,
		nav: null,
		dayChange: null,
		dayChangePercent: null,
		weekHigh52: null,
		weekLow52: null,
		returns1y: 8.05,
		returns3y: 8.05,
		returns5y: null,
		expenseRatio: null,
		aum: null,
		riskLevel: "Low",
		rating: "AAA",
		yieldToMaturity: null,
		couponRate: null,
		interestRate: 8.05,
		tenureMonths: 36,
		creditRating: "CRISIL AAA",
		type: "fd",
	},
	{
		id: "fd-sbi-amrit-vrishti-aaa",
		name: "SBI Amrit Vrishti Bank FD (444 Days)",
		symbol: "SBI-FD-444",
		isin: null,
		sector: "Bank Fixed Deposit",
		industry: "Fixed Income",
		category: "PSU Bank",
		fundHouse: "State Bank of India",
		marketCap: null,
		currentPrice: 1000,
		nav: null,
		dayChange: null,
		dayChangePercent: null,
		weekHigh52: null,
		weekLow52: null,
		returns1y: 7.25,
		returns3y: null,
		returns5y: null,
		expenseRatio: null,
		aum: null,
		riskLevel: "Low",
		rating: "Sovereign/AAA",
		yieldToMaturity: null,
		couponRate: null,
		interestRate: 7.25,
		tenureMonths: 15,
		creditRating: "AAA",
		type: "fd",
	},
];

function toNum(v: unknown): number | null {
	if (v === null || v === undefined || v === "") return null;
	const n = Number(v);
	return Number.isFinite(n) ? n : null;
}

function normalizeUniverse(raw?: string): ResearchUniverseCode {
	const u = String(raw || "MF").trim().toUpperCase();
	if (u === "STOCK" || u === "STOCKS" || u === "EQUITY") return "STOCK";
	if (u === "MF" || u === "MUTUAL_FUND" || u === "MUTUAL_FUNDS") return "MF";
	if (u === "ETF" || u === "ETFS") return "ETF";
	if (u === "BOND" || u === "BONDS" || u === "FIXED_INCOME") return "BOND";
	if (u === "FD" || u === "FIXED_DEPOSIT" || u === "FIXED_DEPOSITS") return "FD";
	if (u === "REIT" || u === "REITS" || u === "INVIT" || u === "REITS_INVITS") return "REIT";
	if (u === "AIF" || u === "PMS" || u === "AIF_PMS" || u === "ALTERNATIVES") return "AIF_PMS";
	if (u === "MIXED" || u === "ALL" || u === "MULTI_ASSET") return "MIXED";
	return "MF";
}

function baseInstrument(partial: Partial<ResearchCatalogInstrument> & Pick<ResearchCatalogInstrument, "id" | "name" | "type">): ResearchCatalogInstrument {
	return {
		symbol: null,
		isin: null,
		sector: null,
		industry: null,
		category: null,
		fundHouse: null,
		marketCap: null,
		currentPrice: null,
		nav: null,
		dayChange: null,
		dayChangePercent: null,
		weekHigh52: null,
		weekLow52: null,
		returns1y: null,
		returns3y: null,
		returns5y: null,
		expenseRatio: null,
		aum: null,
		riskLevel: null,
		rating: null,
		yieldToMaturity: null,
		couponRate: null,
		interestRate: null,
		tenureMonths: null,
		creditRating: null,
		...partial,
	};
}

function formatDisplayMarketCap(
	marketCap?: string | null,
	marketCapCategory?: string | null,
	marketCapValue?: number | string | null,
): string | null {
	const raw = (marketCap || "").trim();
	if (raw && raw.toLowerCase() !== "unknown") return raw;
	const cat = (marketCapCategory || "").trim().toLowerCase();
	if (cat === "mega" || cat === "mega cap" || cat === "large" || cat === "large cap") return "Large Cap";
	if (cat === "mid" || cat === "mid cap") return "Mid Cap";
	if (cat === "small" || cat === "small cap") return "Small Cap";
	if (cat === "micro" || cat === "micro cap") return "Micro Cap";
	const val = toNum(marketCapValue);
	if (val != null && val > 0 && val <= 2.5e13) {
		if (val >= 2e11) return "Large Cap";
		if (val >= 5e10) return "Mid Cap";
		if (val >= 5e9) return "Small Cap";
		return "Micro Cap";
	}
	return null;
}

async function queryStocks(params: SearchResearchInstrumentsParams, limit: number, offset: number): Promise<ResearchCatalogInstrument[]> {
	const reader = readDb ?? db;
	const q = String(params.query || "").trim();
	const conditions = [eq(listedStocks.isActive, true), gt(listedStocks.currentPrice, "0")];
	if (q) {
		conditions.push(
			or(
				ilike(listedStocks.companyName, `%${q}%`),
				ilike(listedStocks.symbol, `%${q}%`),
				ilike(listedStocks.isin, `%${q}%`),
			)!,
		);
	}
	if (params.sector) conditions.push(ilike(listedStocks.sector, `%${params.sector}%`));
	if (params.marketCap) {
		const mcNorm = params.marketCap.trim().toLowerCase();
		const shortKey = mcNorm.replace(/\s*cap$/, "").trim();
		const matchingCats =
			shortKey === "large" ? ["large", "large cap", "mega", "mega cap"] : [shortKey, mcNorm];
		conditions.push(
			or(
				ilike(listedStocks.marketCap, params.marketCap.trim()),
				sql`LOWER(TRIM(COALESCE(${listedStocks.marketCapCategory}, ''))) IN (${sql.join(matchingCats.map((c) => sql`${c}`), sql`, `)})`,
			)!,
		);
	}

	const stockOrderBy = [
		...(q
			? [
					asc(
						sql`CASE
							WHEN LOWER(COALESCE(${listedStocks.symbol}, '')) = ${q.toLowerCase()}
								OR LOWER(COALESCE(${listedStocks.isin}, '')) = ${q.toLowerCase()} THEN 0
							WHEN LOWER(COALESCE(${listedStocks.symbol}, '')) LIKE ${`${q.toLowerCase()}%`} THEN 1
							WHEN LOWER(COALESCE(${listedStocks.companyName}, '')) LIKE ${`${q.toLowerCase()}%`} THEN 2
							ELSE 3
						END`,
					),
				]
			: []),
		desc(
			sql`CASE WHEN UPPER(COALESCE(${listedStocks.series}, 'EQ')) NOT IN ('SM', 'ST', 'BZ') AND COALESCE(${listedStocks.marketCapValue}, 0) BETWEEN 1 AND 25000000000000 THEN ${listedStocks.marketCapValue} ELSE 0 END`,
		),
	];

	const rows = await reader
		.select({
			id: listedStocks.id,
			name: listedStocks.companyName,
			symbol: listedStocks.symbol,
			isin: listedStocks.isin,
			sector: listedStocks.sector,
			industry: listedStocks.industry,
			marketCap: listedStocks.marketCap,
			marketCapCategory: listedStocks.marketCapCategory,
			marketCapValue: listedStocks.marketCapValue,
			series: listedStocks.series,
			currentPrice: listedStocks.currentPrice,
			dayChange: listedStocks.dayChange,
			dayChangePercent: listedStocks.dayChangePercent,
			weekHigh52: listedStocks.weekHigh52,
			weekLow52: listedStocks.weekLow52,
			returns1y: screenerMasterSnapshots.return1Y,
			returns3y: screenerMasterSnapshots.return3Y,
			fintekRating: screenerMasterSnapshots.fintekRating,
		})
		.from(listedStocks)
		.leftJoin(screenerMasterSnapshots, eq(listedStocks.symbol, screenerMasterSnapshots.symbol))
		.where(and(...conditions))
		.orderBy(...stockOrderBy)
		.limit(limit)
		.offset(offset);

	return rows.map((r) =>
		baseInstrument({
			id: r.id,
			name: r.name,
			symbol: r.symbol,
			isin: r.isin,
			sector: r.sector,
			industry: r.industry,
			marketCap: formatDisplayMarketCap(r.marketCap, r.marketCapCategory, r.marketCapValue),
			currentPrice: toNum(r.currentPrice),
			dayChange: toNum(r.dayChange),
			dayChangePercent: toNum(r.dayChangePercent),
			weekHigh52: toNum(r.weekHigh52),
			weekLow52: toNum(r.weekLow52),
			returns1y: toNum(r.returns1y),
			returns3y: toNum(r.returns3y),
			rating: r.fintekRating ?? null,
			type: "stock",
		}),
	);
}

async function queryMutualFunds(params: SearchResearchInstrumentsParams, limit: number, offset: number): Promise<ResearchCatalogInstrument[]> {
	const reader = readDb ?? db;
	const q = String(params.query || "").trim();
	const conditions = [
		sql`COALESCE(is_active, true) = true`,
		sql`CAST(NULLIF(${mutualFunds.nav}::text, '') AS numeric) > 0`,
		sql`${mutualFunds.schemeName} NOT ILIKE '%ETF%'`,
	];
	if (q) {
		conditions.push(
			or(
				ilike(mutualFunds.schemeName, `%${q}%`),
				ilike(mutualFunds.schemeCode, `%${q}%`),
				ilike(mutualFunds.fundHouse, `%${q}%`),
			)!,
		);
	}
	if (params.category) conditions.push(ilike(mutualFunds.category, `%${params.category}%`));
	if (params.minAum) conditions.push(sql`CAST(NULLIF(${mutualFunds.aum}::text, '') AS numeric) >= ${Number(params.minAum)}`);
	if (params.maxExpenseRatio) conditions.push(sql`CAST(NULLIF(${mutualFunds.expenseRatio}::text, '') AS numeric) <= ${Number(params.maxExpenseRatio)}`);
	if (params.minReturns3y) conditions.push(sql`CAST(NULLIF(${mutualFunds.returns3y}::text, '') AS numeric) >= ${Number(params.minReturns3y)}`);

	const mfOrderBy = [
		...(q
			? [
					asc(
						sql`CASE
							WHEN LOWER(COALESCE(${mutualFunds.schemeCode}, '')) = ${q.toLowerCase()} THEN 0
							WHEN LOWER(COALESCE(${mutualFunds.schemeName}, '')) LIKE ${`${q.toLowerCase()}%`} THEN 1
							ELSE 2
						END`,
					),
				]
			: []),
		desc(sql`COALESCE(CAST(NULLIF(${mutualFunds.aum}::text, '') AS numeric), 0)`),
		desc(sql`COALESCE(CAST(NULLIF(${mutualFunds.returns3y}::text, '') AS numeric), 0)`),
	];

	const rows = await reader
		.select({
			id: mutualFunds.id,
			name: mutualFunds.schemeName,
			symbol: mutualFunds.schemeCode,
			category: mutualFunds.category,
			fundHouse: mutualFunds.fundHouse,
			nav: mutualFunds.nav,
			expenseRatio: mutualFunds.expenseRatio,
			aum: mutualFunds.aum,
			riskLevel: mutualFunds.riskLevel,
			returns1y: mutualFunds.returns1y,
			returns3y: mutualFunds.returns3y,
			returns5y: mutualFunds.returns5y,
			rating: mutualFunds.crisilRating,
		})
		.from(mutualFunds)
		.where(and(...conditions))
		.orderBy(...mfOrderBy)
		.limit(limit)
		.offset(offset);

	return rows.map((r) =>
		baseInstrument({
			id: r.id,
			name: r.name,
			symbol: r.symbol,
			category: r.category,
			sector: r.category,
			fundHouse: r.fundHouse,
			nav: toNum(r.nav),
			currentPrice: toNum(r.nav),
			expenseRatio: toNum(r.expenseRatio),
			aum: toNum(r.aum),
			riskLevel: r.riskLevel,
			returns1y: toNum(r.returns1y),
			returns3y: toNum(r.returns3y),
			returns5y: toNum(r.returns5y),
			rating: r.rating ?? null,
			type: "mutual_fund",
		}),
	);
}

async function queryEtfs(params: SearchResearchInstrumentsParams, limit: number, offset: number): Promise<ResearchCatalogInstrument[]> {
	const reader = readDb ?? db;
	const q = String(params.query || "").trim();
	const imConds = [eq(instrumentMaster.assetClass, "etf")];
	if (q) {
		imConds.push(
			or(
				ilike(instrumentMaster.name, `%${q}%`),
				ilike(instrumentMaster.symbol, `%${q}%`),
				ilike(instrumentMaster.isin, `%${q}%`),
			)!,
		);
	}
	const mfConds = [
		sql`COALESCE(is_active, true) = true`,
		sql`${mutualFunds.schemeName} ILIKE '%ETF%'`,
		sql`CAST(NULLIF(${mutualFunds.nav}::text, '') AS numeric) > 0`,
	];
	if (q) {
		mfConds.push(
			or(
				ilike(mutualFunds.schemeName, `%${q}%`),
				ilike(mutualFunds.schemeCode, `%${q}%`),
				ilike(mutualFunds.fundHouse, `%${q}%`),
			)!,
		);
	}

	const qLower = q.toLowerCase();
	const etfImOrderBy = [
		...(q
			? [
					asc(
						sql`CASE
							WHEN LOWER(COALESCE(${instrumentMaster.symbol}, '')) = ${qLower}
								OR LOWER(COALESCE(${instrumentMaster.isin}, '')) = ${qLower} THEN 0
							WHEN LOWER(COALESCE(${instrumentMaster.symbol}, '')) LIKE ${`${qLower}%`} THEN 1
							WHEN LOWER(COALESCE(${instrumentMaster.name}, '')) LIKE ${`${qLower}%`} THEN 2
							ELSE 3
						END`,
					),
				]
			: []),
		desc(sql`CASE WHEN COALESCE(${instrumentMaster.lastPrice}, 0) > 0 THEN 1 ELSE 0 END`),
		desc(instrumentMaster.updatedAt),
	];
	const etfMfOrderBy = [
		...(q
			? [
					asc(
						sql`CASE
							WHEN LOWER(COALESCE(${mutualFunds.schemeCode}, '')) = ${qLower} THEN 0
							WHEN LOWER(COALESCE(${mutualFunds.schemeName}, '')) LIKE ${`${qLower}%`} THEN 1
							ELSE 2
						END`,
					),
				]
			: []),
		desc(sql`COALESCE(CAST(NULLIF(${mutualFunds.aum}::text, '') AS numeric), 0)`),
	];

	const [imRows, mfRows] = await Promise.all([
		reader
			.select({
				id: instrumentMaster.id,
				name: instrumentMaster.name,
				symbol: instrumentMaster.symbol,
				isin: instrumentMaster.isin,
				sector: instrumentMaster.sector,
				category: instrumentMaster.category,
				issuer: instrumentMaster.issuer,
				lastPrice: instrumentMaster.lastPrice,
				riskLevel: instrumentMaster.riskLevel,
			})
			.from(instrumentMaster)
			.where(and(...imConds))
			.orderBy(...etfImOrderBy)
			.limit(limit)
			.offset(offset),
		reader
			.select({
				id: mutualFunds.id,
				name: mutualFunds.schemeName,
				symbol: mutualFunds.schemeCode,
				category: mutualFunds.category,
				fundHouse: mutualFunds.fundHouse,
				nav: mutualFunds.nav,
				returns1y: mutualFunds.returns1y,
				returns3y: mutualFunds.returns3y,
				expenseRatio: mutualFunds.expenseRatio,
				riskLevel: mutualFunds.riskLevel,
			})
			.from(mutualFunds)
			.where(and(...mfConds))
			.orderBy(...etfMfOrderBy)
			.limit(Math.max(5, Math.ceil(limit / 2))),
	]);

	const seen = new Set<string>();
	const out: ResearchCatalogInstrument[] = [];

	for (const r of imRows) {
		const key = (r.isin || r.symbol || r.name).toUpperCase();
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(
			baseInstrument({
				id: r.id,
				name: r.name,
				symbol: r.symbol,
				isin: r.isin,
				sector: r.sector || "ETF",
				category: r.category || "Exchange Traded Fund",
				fundHouse: r.issuer,
				currentPrice: toNum(r.lastPrice),
				riskLevel: r.riskLevel,
				type: "etf",
			}),
		);
	}

	for (const r of mfRows) {
		const key = (r.symbol || r.name).toUpperCase();
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(
			baseInstrument({
				id: r.id,
				name: r.name,
				symbol: r.symbol,
				sector: "ETF",
				category: r.category || "Exchange Traded Fund",
				fundHouse: r.fundHouse,
				nav: toNum(r.nav),
				currentPrice: toNum(r.nav),
				returns1y: toNum(r.returns1y),
				returns3y: toNum(r.returns3y),
				expenseRatio: toNum(r.expenseRatio),
				riskLevel: r.riskLevel,
				type: "etf",
			}),
		);
		if (out.length >= limit) break;
	}

	return out.slice(0, limit);
}

async function queryBonds(params: SearchResearchInstrumentsParams, limit: number, offset: number): Promise<ResearchCatalogInstrument[]> {
	const reader = readDb ?? db;
	const q = String(params.query || "").trim();
	const conds = [eq(bondCatalog.status, "published")];
	if (q) {
		conds.push(
			or(
				ilike(bondCatalog.bondName, `%${q}%`),
				ilike(bondCatalog.issuerName, `%${q}%`),
				ilike(bondCatalog.isin, `%${q}%`),
			)!,
		);
	}

	const bondOrderBy = [
		...(q
			? [
					asc(
						sql`CASE
							WHEN LOWER(COALESCE(${bondCatalog.isin}, '')) = ${q.toLowerCase()} THEN 0
							WHEN LOWER(COALESCE(${bondCatalog.bondName}, '')) LIKE ${`${q.toLowerCase()}%`}
								OR LOWER(COALESCE(${bondCatalog.issuerName}, '')) LIKE ${`${q.toLowerCase()}%`} THEN 1
							ELSE 2
						END`,
					),
				]
			: []),
		desc(sql`COALESCE(${bondCatalog.yieldToMaturity}, ${bondCatalog.couponRate}, 0)`),
	];

	const rows = await reader
		.select({
			id: bondCatalog.id,
			bondName: bondCatalog.bondName,
			issuerName: bondCatalog.issuerName,
			isin: bondCatalog.isin,
			instrumentType: bondCatalog.instrumentType,
			creditRating: bondCatalog.creditRating,
			cleanPrice: bondCatalog.cleanPrice,
			faceValue: bondCatalog.faceValue,
			yieldToMaturity: bondCatalog.yieldToMaturity,
			couponRate: bondCatalog.couponRate,
		})
		.from(bondCatalog)
		.where(and(...conds))
		.orderBy(...bondOrderBy)
		.limit(limit)
		.offset(offset);

	if (rows.length > 0) {
		return rows.map((r) =>
			baseInstrument({
				id: r.id,
				name: r.bondName,
				symbol: r.isin,
				isin: r.isin,
				sector: r.instrumentType,
				category: r.creditRating || r.instrumentType,
				fundHouse: r.issuerName,
				currentPrice: toNum(r.cleanPrice) ?? toNum(r.faceValue),
				yieldToMaturity: toNum(r.yieldToMaturity),
				couponRate: toNum(r.couponRate),
				creditRating: r.creditRating,
				rating: r.creditRating,
				returns1y: toNum(r.yieldToMaturity) ?? toNum(r.couponRate),
				type: "bond",
			}),
		);
	}

	const imConds = [eq(instrumentMaster.assetClass, "bond")];
	if (q) {
		imConds.push(
			or(
				ilike(instrumentMaster.name, `%${q}%`),
				ilike(instrumentMaster.symbol, `%${q}%`),
				ilike(instrumentMaster.isin, `%${q}%`),
			)!,
		);
	}
	const fallbackRows = await reader
		.select({
			id: instrumentMaster.id,
			name: instrumentMaster.name,
			symbol: instrumentMaster.symbol,
			isin: instrumentMaster.isin,
			sector: instrumentMaster.sector,
			category: instrumentMaster.category,
			issuer: instrumentMaster.issuer,
			creditRating: instrumentMaster.creditRating,
			lastPrice: instrumentMaster.lastPrice,
		})
		.from(instrumentMaster)
		.where(and(...imConds))
		.limit(limit);

	return fallbackRows.map((r) =>
		baseInstrument({
			id: r.id,
			name: r.name,
			symbol: r.symbol || r.isin,
			isin: r.isin,
			sector: r.sector || "Fixed Income",
			category: r.category,
			fundHouse: r.issuer,
			creditRating: r.creditRating,
			rating: r.creditRating,
			currentPrice: toNum(r.lastPrice),
			type: "bond",
		}),
	);
}

async function queryFds(params: SearchResearchInstrumentsParams, limit: number, offset: number): Promise<ResearchCatalogInstrument[]> {
	const reader = readDb ?? db;
	const q = String(params.query || "").trim();
	const out: ResearchCatalogInstrument[] = [];

	try {
		const fdConds = q
			? or(
					ilike(irisFdProducts.productName, `%${q}%`),
					ilike(irisFdProducts.issuerName, `%${q}%`),
					ilike(irisFdProducts.productCode, `%${q}%`),
				)
			: undefined;

		const rows = await reader
			.select({
				id: irisFdProducts.id,
				productName: irisFdProducts.productName,
				productCode: irisFdProducts.productCode,
				irisProductId: irisFdProducts.irisProductId,
				issuerName: irisFdProducts.issuerName,
				category: irisFdProducts.category,
				interestRate: irisFdProducts.interestRate,
				tenureMonths: irisFdProducts.tenureMonths,
				creditRating: irisFdProducts.creditRating,
				minInvestment: irisFdProducts.minInvestment,
			})
			.from(irisFdProducts)
			.where(fdConds)
			.orderBy(desc(sql`COALESCE(${irisFdProducts.interestRate}, 0)`))
			.limit(limit)
			.offset(offset);

		for (const r of rows) {
			const rate = toNum(r.interestRate);
			out.push(
				baseInstrument({
					id: r.id,
					name: r.productName,
					symbol: r.productCode || r.irisProductId,
					fundHouse: r.issuerName,
					sector: "Fixed Deposit",
					category: r.category || "Corporate/Bank FD",
					currentPrice: toNum(r.minInvestment) ?? 5000,
					interestRate: rate,
					tenureMonths: r.tenureMonths ?? null,
					creditRating: r.creditRating,
					rating: r.creditRating,
					returns1y: rate,
					riskLevel: "Low",
					type: "fd",
				}),
			);
		}
	} catch {
		// Fallback to instrumentMaster / high-grade baseline
	}

	if (out.length < limit) {
		try {
			const imConds = [
				or(
					eq(instrumentMaster.assetClass, "fixed_deposit"),
					eq(instrumentMaster.category, "FD"),
					eq(instrumentMaster.category, "fixed_deposit"),
				)!,
			];
			if (q) {
				imConds.push(
					or(
						ilike(instrumentMaster.name, `%${q}%`),
						ilike(instrumentMaster.issuer, `%${q}%`),
						ilike(instrumentMaster.symbol, `%${q}%`),
					)!,
				);
			}
			const imRows = await reader
				.select({
					id: instrumentMaster.id,
					name: instrumentMaster.name,
					symbol: instrumentMaster.symbol,
					issuer: instrumentMaster.issuer,
					category: instrumentMaster.category,
					creditRating: instrumentMaster.creditRating,
					interestRate: sql<string | null>`interest_rate`,
					tenureMonths: sql<number | null>`tenure_months`,
				})
				.from(instrumentMaster)
				.where(and(...imConds))
				.limit(limit - out.length);

			for (const r of imRows) {
				const rate = toNum(r.interestRate);
				out.push(
					baseInstrument({
						id: r.id,
						name: r.name,
						symbol: r.symbol,
						fundHouse: r.issuer,
						sector: "Fixed Deposit",
						category: r.category || "FD",
						currentPrice: 5000,
						interestRate: rate,
						tenureMonths: r.tenureMonths ?? null,
						creditRating: r.creditRating,
						rating: r.creditRating,
						returns1y: rate,
						riskLevel: "Low",
						type: "fd",
					}),
				);
			}
		} catch {
			// Continue to curated fallback
		}
	}

	if (out.length === 0) {
		const filtered = q
			? HIGH_GRADE_FD_FALLBACK.filter(
					(f) =>
						f.name.toLowerCase().includes(q.toLowerCase()) ||
						(f.fundHouse || "").toLowerCase().includes(q.toLowerCase()),
				)
			: HIGH_GRADE_FD_FALLBACK;
		return filtered.slice(0, limit);
	}

	return out.slice(0, limit);
}

async function queryReitsAndInvits(params: SearchResearchInstrumentsParams, limit: number): Promise<ResearchCatalogInstrument[]> {
	const reader = readDb ?? db;
	const q = String(params.query || "").trim();
	const half = Math.max(4, Math.ceil(limit / 2));

	const reitConds = [sql`COALESCE(${reits.isActive}, true) = true`];
	const invitConds = [sql`COALESCE(${invits.isActive}, true) = true`];
	if (q) {
		reitConds.push(or(ilike(reits.name, `%${q}%`), ilike(reits.symbol, `%${q}%`), ilike(reits.isinCode, `%${q}%`))!);
		invitConds.push(or(ilike(invits.name, `%${q}%`), ilike(invits.symbol, `%${q}%`), ilike(invits.isinCode, `%${q}%`))!);
	}

	const [reitRows, invitRows] = await Promise.all([
		reader
			.select({
				id: reits.id,
				name: reits.name,
				symbol: reits.symbol,
				isin: reits.isinCode,
				sector: reits.sector,
				currentPrice: reits.currentPrice,
				nav: reits.nav,
				returns1y: reits.returns1Y,
				returns3y: reits.returns3Y,
				distributionYield: reits.distributionYield,
			})
			.from(reits)
			.where(and(...reitConds))
			.orderBy(desc(sql`COALESCE(${reits.marketCap}, 0)`))
			.limit(half),
		reader
			.select({
				id: invits.id,
				name: invits.name,
				symbol: invits.symbol,
				isin: invits.isinCode,
				sector: invits.sector,
				currentPrice: invits.currentPrice,
				nav: invits.nav,
				returns1y: invits.returns1Y,
				returns3y: invits.returns3Y,
				distributionYield: invits.distributionYield,
			})
			.from(invits)
			.where(and(...invitConds))
			.orderBy(desc(sql`COALESCE(${invits.marketCap}, 0)`))
			.limit(half),
	]);

	return [
		...reitRows.map((r) =>
			baseInstrument({
				id: r.id,
				name: r.name,
				symbol: r.symbol,
				isin: r.isin,
				sector: r.sector || "REIT",
				category: "REIT",
				currentPrice: toNum(r.currentPrice) ?? toNum(r.nav),
				nav: toNum(r.nav),
				returns1y: toNum(r.returns1y),
				returns3y: toNum(r.returns3y),
				yieldToMaturity: toNum(r.distributionYield),
				type: "reit_invit",
			}),
		),
		...invitRows.map((r) =>
			baseInstrument({
				id: r.id,
				name: r.name,
				symbol: r.symbol,
				isin: r.isin,
				sector: r.sector || "InvIT",
				category: "InvIT",
				currentPrice: toNum(r.currentPrice) ?? toNum(r.nav),
				nav: toNum(r.nav),
				returns1y: toNum(r.returns1y),
				returns3y: toNum(r.returns3y),
				yieldToMaturity: toNum(r.distributionYield),
				type: "reit_invit",
			}),
		),
	].slice(0, limit);
}

async function queryAifAndPms(params: SearchResearchInstrumentsParams, limit: number): Promise<ResearchCatalogInstrument[]> {
	const reader = readDb ?? db;
	const q = String(params.query || "").trim();
	const half = Math.max(4, Math.ceil(limit / 2));

	const aifConds = [sql`COALESCE(${aifMaster.fundStatus}, 'active') = 'active'`];
	const pmsConds = [sql`COALESCE(${pmsMaster.status}, 'active') = 'active'`];
	if (q) {
		aifConds.push(or(ilike(aifMaster.name, `%${q}%`), ilike(aifMaster.fundHouseName, `%${q}%`))!);
		pmsConds.push(or(ilike(pmsMaster.name, `%${q}%`), ilike(pmsMaster.amcName, `%${q}%`), ilike(pmsMaster.strategy, `%${q}%`))!);
	}

	const [aifRows, pmsRows] = await Promise.all([
		reader
			.select({
				id: aifMaster.id,
				name: aifMaster.name,
				category: aifMaster.category,
				subcategory: aifMaster.subcategory,
				fundHouse: aifMaster.fundHouseName,
				latestNav: aifMaster.latestNav,
				return1Y: aifMaster.return1Y,
				return3Y: aifMaster.return3Y,
				minInvestment: aifMaster.minInvestment,
			})
			.from(aifMaster)
			.where(and(...aifConds))
			.orderBy(desc(sql`COALESCE(${aifMaster.aum}, 0)`))
			.limit(half),
		reader
			.select({
				id: pmsMaster.id,
				name: pmsMaster.name,
				isin: pmsMaster.isin,
				strategy: pmsMaster.strategy,
				amcName: pmsMaster.amcName,
				latestNav: pmsMaster.latestNav,
				return1Y: pmsMaster.return1Y,
				return3Y: pmsMaster.return3Y,
				minInvestment: pmsMaster.minInvestment,
			})
			.from(pmsMaster)
			.where(and(...pmsConds))
			.orderBy(desc(sql`COALESCE(${pmsMaster.aum}, 0)`))
			.limit(half),
	]);

	return [
		...aifRows.map((r) =>
			baseInstrument({
				id: r.id,
				name: r.name,
				symbol: r.category || "AIF",
				sector: "AIF",
				category: r.subcategory || r.category || "Alternative Fund",
				fundHouse: r.fundHouse,
				nav: toNum(r.latestNav),
				currentPrice: toNum(r.latestNav) ?? toNum(r.minInvestment),
				returns1y: toNum(r.return1Y),
				returns3y: toNum(r.return3Y),
				riskLevel: "High",
				type: "aif_pms",
			}),
		),
		...pmsRows.map((r) =>
			baseInstrument({
				id: r.id,
				name: r.name,
				symbol: r.strategy || "PMS",
				isin: r.isin,
				sector: "PMS",
				category: r.strategy || "Portfolio Management",
				fundHouse: r.amcName,
				nav: toNum(r.latestNav),
				currentPrice: toNum(r.latestNav) ?? toNum(r.minInvestment),
				returns1y: toNum(r.return1Y),
				returns3y: toNum(r.return3Y),
				riskLevel: "High",
				type: "aif_pms",
			}),
		),
	].slice(0, limit);
}

/**
 * Purpose: Dynamically search live instruments across any Research List universe (including multi-asset `MIXED`).
 * Inputs: `SearchResearchInstrumentsParams` (`universe`, optional `assetType` sub-filter, `query`, filters, `limit`, `offset`).
 * Outputs: `{ instruments, universe, pagination }`.
 * Edge cases: `MIXED` fans out across all 7 asset classes in parallel via `Promise.allSettled` and interleaves results; `FD` never returns empty when high-grade fallback is needed.
 */
export async function searchResearchUniverseInstruments(
	params: SearchResearchInstrumentsParams,
): Promise<{
	instruments: ResearchCatalogInstrument[];
	universe: ResearchUniverseCode;
	pagination: { limit: number; offset: number; hasMore: boolean };
}> {
	const t0 = Date.now();
	const limit = Math.min(Math.max(Number(params.limit) || 50, 1), 100);
	const offset = Math.max(Number(params.offset) || 0, 0);
	const requestedUniverse = normalizeUniverse(params.universe);
	const subFilter = params.assetType && params.assetType.toUpperCase() !== "ALL"
		? normalizeUniverse(params.assetType)
		: null;
	const effectiveUniverse = requestedUniverse === "MIXED" && subFilter ? subFilter : requestedUniverse;

	let instruments: ResearchCatalogInstrument[] = [];

	switch (effectiveUniverse) {
		case "STOCK":
			instruments = await queryStocks(params, limit, offset);
			break;
		case "MF":
			instruments = await queryMutualFunds(params, limit, offset);
			break;
		case "ETF":
			instruments = await queryEtfs(params, limit, offset);
			break;
		case "BOND":
			instruments = await queryBonds(params, limit, offset);
			break;
		case "FD":
			instruments = await queryFds(params, limit, offset);
			break;
		case "REIT":
			instruments = await queryReitsAndInvits(params, limit);
			break;
		case "AIF_PMS":
			instruments = await queryAifAndPms(params, limit);
			break;
		case "MIXED": {
			const perBucket = Math.max(3, Math.ceil(limit / 5));
			const settled = await Promise.allSettled([
				queryStocks(params, perBucket, 0),
				queryMutualFunds(params, perBucket, 0),
				queryEtfs(params, perBucket, 0),
				queryBonds(params, perBucket, 0),
				queryFds(params, Math.min(5, perBucket), 0),
				queryReitsAndInvits(params, Math.min(4, perBucket)),
				queryAifAndPms(params, Math.min(4, perBucket)),
			]);
			const buckets = settled.map((s) => (s.status === "fulfilled" ? s.value : []));
			const maxLen = Math.max(...buckets.map((b) => b.length), 0);
			for (let idx = 0; idx < maxLen; idx++) {
				for (const bucket of buckets) {
					if (bucket[idx]) {
						instruments.push(bucket[idx]);
						if (instruments.length >= limit) break;
					}
				}
				if (instruments.length >= limit) break;
			}
			break;
		}
	}

	logger.info("[ResearchInstrumentCatalog] Search completed", {
		event: "RESEARCH_INSTRUMENTS_SEARCH",
		user_id: "SYSTEM",
		universe: effectiveUniverse,
		count: instruments.length,
		latency_ms: Date.now() - t0,
		status: "success",
	});

	return {
		instruments,
		universe: effectiveUniverse,
		pagination: {
			limit,
			offset,
			hasMore: instruments.length === limit,
		},
	};
}
