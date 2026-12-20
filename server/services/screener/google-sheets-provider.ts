/**
 * Google Workspace Sheets Data Provider for Unified Screener & Research Note Engine
 * Adheres strictly to FintekPro GCR v1.0 + SEBI FASP-AI v1.0
 *
 * Purpose:
 *   Implements IDataProvider backed by `FintekPro_Live_Benchmarks` (`Screener_Universe`
 *   tab via =GOOGLEFINANCE()), providing zero-block live quotes, P/E, EPS, Market Cap,
 *   and 52W High/Low across Indian (NSE) and Global (NASDAQ/NYSE) equities.
 */

import type {
	IDataProvider,
	CompanyProfile,
	FinancialRatios,
	FinancialStatement,
	HistoricalPrice,
	StockScreenerResult,
} from "./data-provider";
import {
	fetchGoogleSheetsBenchmarks,
	isGoogleSheetsFeedConfigured,
	type SheetScreenerQuote,
} from "../google-sheets-market-feed";

function normalizeEquitySymbol(raw: string): string {
	return raw.trim().toUpperCase().replace(/\.(NS|BO|NSE|BSE)$/i, "");
}

/**
 * Looks up a single stock's live Google Finance quote & valuation metrics from the
 * cached Workspace Sheet snapshot.
 *
 * @param symbol - Equity symbol (e.g., "RELIANCE", "RELIANCE.NS", "AAPL")
 * @returns SheetScreenerQuote or null if not present / feed unconfigured
 * @edgeCases Never throws; returns null cleanly if unconfigured or symbol absent.
 */
export async function getGoogleSheetsEquityQuote(
	symbol: string,
): Promise<SheetScreenerQuote | null> {
	if (!isGoogleSheetsFeedConfigured()) return null;
	const snap = await fetchGoogleSheetsBenchmarks(false);
	if (!snap?.screenerUniverse?.length) return null;
	const norm = normalizeEquitySymbol(symbol);
	return snap.screenerUniverse.find((row) => row.symbol === norm) ?? null;
}

class GoogleSheetsDataProvider implements IDataProvider {
	public readonly name = "GoogleWorkspaceSheets";

	async getCompanyProfile(symbol: string): Promise<CompanyProfile | null> {
		const row = await getGoogleSheetsEquityQuote(symbol);
		if (!row) return null;
		return {
			symbol: row.symbol,
			companyName: row.companyName,
			exchange: row.exchange,
			sector: row.sector,
			industry: row.sector,
			marketCap: row.marketCap ?? 0,
			price: row.price,
			currency: row.currency,
			country: row.country,
		};
	}

	async getRatios(symbol: string): Promise<FinancialRatios | null> {
		const row = await getGoogleSheetsEquityQuote(symbol);
		if (!row || (row.pe === null && row.eps === null)) return null;
		return {
			symbol: row.symbol,
			period: "TTM",
			date: row.asOfDate,
			peRatio: row.pe ?? undefined,
			eps: row.eps ?? undefined,
		};
	}

	async getIncomeStatement(_symbol: string, _period?: string): Promise<FinancialStatement[]> {
		return [];
	}

	async getBalanceSheet(_symbol: string, _period?: string): Promise<FinancialStatement[]> {
		return [];
	}

	async getCashFlow(_symbol: string, _period?: string): Promise<FinancialStatement[]> {
		return [];
	}

	async getHistoricalPrices(
		_symbol: string,
		_from?: string,
		_to?: string,
	): Promise<HistoricalPrice[]> {
		return [];
	}

	async getStockScreener(
		marketCapMin?: number,
		exchange?: string,
		limit: number = 100,
	): Promise<StockScreenerResult[]> {
		if (!isGoogleSheetsFeedConfigured()) return [];
		const snap = await fetchGoogleSheetsBenchmarks(false);
		if (!snap?.screenerUniverse?.length) return [];

		let rows = snap.screenerUniverse;
		if (exchange) {
			const ex = exchange.trim().toUpperCase();
			rows = rows.filter((r) => r.exchange === ex);
		}
		if (marketCapMin && marketCapMin > 0) {
			rows = rows.filter((r) => (r.marketCap ?? 0) >= marketCapMin);
		}

		return rows.slice(0, limit).map((r) => ({
			symbol: r.symbol,
			companyName: r.companyName,
			marketCap: r.marketCap ?? 0,
			price: r.price,
			sector: r.sector,
			industry: r.sector,
			exchange: r.exchange,
			country: r.country,
		}));
	}

	async getQuote(symbol: string): Promise<{
		price: number;
		change: number;
		changePercent: number;
		volume: number;
	} | null> {
		const row = await getGoogleSheetsEquityQuote(symbol);
		if (!row) return null;
		const pct = row.changePercent ?? 0;
		const prevClose = pct !== -100 ? row.price / (1 + pct / 100) : row.price;
		const change = Math.round((row.price - prevClose) * 100) / 100;
		return {
			price: row.price,
			change,
			changePercent: pct,
			volume: Math.round(row.volume ?? row.avgVolume ?? 0),
		};
	}
}

let instance: GoogleSheetsDataProvider | null = null;

export function getGoogleSheetsDataProvider(): IDataProvider {
	if (!instance) {
		instance = new GoogleSheetsDataProvider();
	}
	return instance;
}
