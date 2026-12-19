/**
 * E*TRADE from Morgan Stanley — Benefit History & Gain/Loss CSV Statement Parser
 *
 * Purpose:
 *   Deterministic RFC 4180 CSV parser for E*TRADE Stock Plan exports:
 *     - Benefit History / RSU Vest Confirmation CSV
 *     - Gain & Loss (G&L) / Holdings Summary CSV
 *   Maps common E*TRADE header aliases into FintekPro `ImportEquityLotInput`
 *   objects with deterministic SHA-256 idempotency keys so re-uploading the same
 *   statement never duplicates tax lots.
 *
 * Edge cases:
 *   - Handles quoted fields containing commas (e.g. "$1,250.50") and BOM headers
 *   - Supports US MM/DD/YYYY, DD-MMM-YYYY, and ISO YYYY-MM-DD date formats
 *   - Skips summary/footer rows and collects row-level warnings without crashing
 */

import crypto from "crypto";
import type { ImportEquityLotInput } from "./etradeSyncService";

export const ETRADE_CSV_PARSER_VERSION = "ETRADE_CSV_PARSER_V1.1.0";

export interface EtradeCsvParseWarning {
	rowNumber: number;
	reason: string;
}

export interface EtradeCsvParseResult {
	parser_version: string;
	detectedFormat:
		| "BENEFIT_HISTORY"
		| "GAIN_LOSS"
		| "INDMONEY_US_STATEMENT"
		| "VESTED_US_STATEMENT"
		| "GENERIC_STOCK_PLAN";
	totalRowsScanned: number;
	validLotsCount: number;
	skippedRowsCount: number;
	lots: ImportEquityLotInput[];
	warnings: EtradeCsvParseWarning[];
}

/**
 * Splits a CSV string into rows & cells respecting RFC 4180 quoted values.
 */
function parseCsvRows(csvText: string): string[][] {
	const cleaned = csvText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
	const rows: string[][] = [];
	let currentRow: string[] = [];
	let currentCell = "";
	let inQuotes = false;

	for (let i = 0; i < cleaned.length; i++) {
		const ch = cleaned[i];
		const next = cleaned[i + 1];

		if (inQuotes) {
			if (ch === '"' && next === '"') {
				currentCell += '"';
				i += 1;
			} else if (ch === '"') {
				inQuotes = false;
			} else {
				currentCell += ch;
			}
		} else if (ch === '"') {
			inQuotes = true;
		} else if (ch === ",") {
			currentRow.push(currentCell.trim());
			currentCell = "";
		} else if (ch === "\n") {
			currentRow.push(currentCell.trim());
			if (currentRow.some((c) => c.length > 0)) {
				rows.push(currentRow);
			}
			currentRow = [];
			currentCell = "";
		} else {
			currentCell += ch;
		}
	}

	if (currentCell.length > 0 || currentRow.length > 0) {
		currentRow.push(currentCell.trim());
		if (currentRow.some((c) => c.length > 0)) {
			rows.push(currentRow);
		}
	}

	return rows;
}

/**
 * Parses currency/number strings like "$1,234.56", "(45.00)", or "100.5".
 */
function parseNumeric(raw?: string): number | undefined {
	if (!raw) return undefined;
	const trimmed = raw.trim();
	if (!trimmed || trimmed === "--" || trimmed === "-" || trimmed.toUpperCase() === "N/A") {
		return undefined;
	}
	const isNegative = trimmed.startsWith("(") && trimmed.endsWith(")");
	const normalized = trimmed.replace(/[$,()\s]/g, "");
	const value = Number(normalized);
	if (!Number.isFinite(value)) return undefined;
	return isNegative ? -Math.abs(value) : value;
}

/**
 * Parses E*TRADE date strings (MM/DD/YYYY, YYYY-MM-DD, DD-MMM-YYYY) to ISO YYYY-MM-DD.
 */
function parseEtradeDate(raw?: string): string | null {
	if (!raw) return null;
	const s = raw.trim();
	if (!s || s === "--") return null;

	// ISO YYYY-MM-DD
	if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
		return s;
	}

	// US MM/DD/YYYY or M/D/YYYY
	const usMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
	if (usMatch) {
		const mm = usMatch[1].padStart(2, "0");
		const dd = usMatch[2].padStart(2, "0");
		const yyyy = usMatch[3];
		return `${yyyy}-${mm}-${dd}`;
	}

	// Fallback Date.parse for DD-MMM-YYYY (e.g. 15-May-2025)
	const parsed = new Date(s);
	if (!Number.isNaN(parsed.getTime())) {
		return parsed.toISOString().slice(0, 10);
	}

	return null;
}

/**
 * Maps E*TRADE Plan/Grant Type labels to canonical FintekPro grantType enum.
 */
function normalizeGrantType(
	raw?: string,
): "RSU" | "ESPP" | "NQSO" | "ISO" | "OPEN_MARKET" {
	const v = (raw || "").toUpperCase();
	if (v.includes("ESPP") || v.includes("PURCHASE")) return "ESPP";
	if (v.includes("ISO")) return "ISO";
	if (v.includes("NQ") || v.includes("OPTION") || v.includes("SO")) return "NQSO";
	if (v.includes("OPEN") || v.includes("MARKET") || v.includes("BROKERAGE")) {
		return "OPEN_MARKET";
	}
	return "RSU";
}

function normalizeHeader(h: string): string {
	return h.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

function findColumnIndex(headers: string[], aliases: string[]): number {
	for (const alias of aliases) {
		const idx = headers.indexOf(alias);
		if (idx !== -1) return idx;
	}
	return -1;
}

/**
 * Parses an E*TRADE Benefit History or Gain & Loss CSV string into validated
 * `ImportEquityLotInput` records ready for idempotent persistence.
 *
 * @param csvText Raw CSV file text exported from E*TRADE Stock Plan portal
 * @param options Optional fallback employer symbol/company name and account ID for deterministic keys
 */
export function parseEtradeStatementCsv(
	csvText: string,
	options?: {
		accountId?: string;
		defaultSymbol?: string;
		defaultCompanyName?: string;
	},
): EtradeCsvParseResult {
	const rows = parseCsvRows(csvText);
	if (rows.length < 2) {
		return {
			parser_version: ETRADE_CSV_PARSER_VERSION,
			detectedFormat: "GENERIC_STOCK_PLAN",
			totalRowsScanned: 0,
			validLotsCount: 0,
			skippedRowsCount: 0,
			lots: [],
			warnings: [
				{
					rowNumber: 1,
					reason: "CSV must include a header row and at least one data row.",
				},
			],
		};
	}

	// Locate the first header row containing recognizable E*TRADE columns
	let headerRowIdx = 0;
	for (let i = 0; i < Math.min(rows.length, 10); i++) {
		const normalized = rows[i].map(normalizeHeader);
		if (
			normalized.some((h) =>
				["symbol", "ticker", "grant_number", "date_acquired", "vest_date", "qty", "quantity"].includes(h),
			)
		) {
			headerRowIdx = i;
			break;
		}
	}

	const headers = rows[headerRowIdx].map(normalizeHeader);

	const colSymbol = findColumnIndex(headers, [
		"symbol",
		"ticker",
		"stock_symbol",
		"security",
		"us_stock_ticker",
		"scrip_code",
	]);
	const colCompany = findColumnIndex(headers, [
		"company_name",
		"company",
		"issuer",
		"description",
		"security_description",
		"stock_name",
		"name",
	]);
	const colGrantType = findColumnIndex(headers, [
		"plan_type",
		"grant_type",
		"record_type",
		"award_type",
		"type",
		"holding_type",
	]);
	const colGrantNum = findColumnIndex(headers, [
		"grant_number",
		"grant_id",
		"award_number",
		"lot_id",
		"order_id",
	]);
	const colAcqDate = findColumnIndex(headers, [
		"date_acquired",
		"vest_date",
		"release_date",
		"purchase_date",
		"acquisition_date",
		"event_date",
		"buy_date",
		"trade_date",
		"date",
	]);
	const colQty = findColumnIndex(headers, [
		"qty",
		"quantity",
		"shares",
		"units",
		"shares_vested",
		"vested_qty",
		"released_qty",
		"available_qty",
		"net_quantity",
	]);
	const colCostPerShare = findColumnIndex(headers, [
		"adjusted_cost_basis_per_share",
		"cost_basis_per_share",
		"cost_basis_per_share_usd",
		"avg_buy_price_usd",
		"avg_buy_price",
		"avg_cost_usd",
		"avg_cost",
		"average_price",
		"buy_price",
		"vest_fmv",
		"fmv",
		"fair_market_value",
		"price_paid",
		"purchase_price",
		"release_price",
	]);
	const colTotalCost = findColumnIndex(headers, [
		"adjusted_cost_basis",
		"total_cost_basis",
		"total_cost",
		"cost_basis",
		"invested_value_usd",
		"invested_amount_usd",
	]);
	const colCurrentPrice = findColumnIndex(headers, [
		"current_price",
		"current_price_usd",
		"last_price",
		"market_price",
		"closing_price",
		"ltp_usd",
		"ltp",
	]);
	const colPeakPrice = findColumnIndex(headers, [
		"peak_price",
		"peak_price_usd",
		"cy_peak_price",
		"52w_high",
	]);
	const colDividends = findColumnIndex(headers, [
		"dividends",
		"dividend",
		"dividend_usd",
		"dividends_received",
		"gross_dividends",
		"gross_dividend_usd",
	]);
	const colUsTax = findColumnIndex(headers, [
		"us_tax_withheld",
		"tax_withheld",
		"tax_withheld_usd",
		"foreign_tax_paid",
		"withholding_tax",
	]);
	const colProceeds = findColumnIndex(headers, [
		"total_proceeds",
		"proceeds",
		"sale_proceeds",
		"gross_proceeds",
	]);
	const colDateSold = findColumnIndex(headers, ["date_sold", "sale_date", "sell_date"]);

	const isIndmoneyFormat =
		headers.includes("stock_name") ||
		headers.includes("avg_buy_price") ||
		headers.includes("avg_buy_price_usd") ||
		headers.includes("invested_value_usd");
	const isVestedFormat =
		headers.includes("avg_cost_usd") ||
		headers.includes("us_stock_ticker") ||
		headers.includes("invested_amount_usd");

	const detectedFormat: EtradeCsvParseResult["detectedFormat"] = isIndmoneyFormat
		? "INDMONEY_US_STATEMENT"
		: isVestedFormat
			? "VESTED_US_STATEMENT"
			: colDateSold !== -1 || colProceeds !== -1
				? "GAIN_LOSS"
				: colGrantNum !== -1 || headers.includes("vest_date")
					? "BENEFIT_HISTORY"
					: "GENERIC_STOCK_PLAN";

	const lots: ImportEquityLotInput[] = [];
	const warnings: EtradeCsvParseWarning[] = [];
	let skippedRowsCount = 0;

	for (let r = headerRowIdx + 1; r < rows.length; r++) {
		const row = rows[r];
		const rowNumber = r + 1;

		// Skip E*TRADE summary / total footer rows
		const firstCell = (row[0] || "").toLowerCase();
		if (firstCell.startsWith("total") || firstCell.startsWith("summary") || firstCell.startsWith("generated")) {
			skippedRowsCount += 1;
			continue;
		}

		const symbol = (colSymbol !== -1 ? row[colSymbol] : options?.defaultSymbol || "")
			.trim()
			.toUpperCase();
		const acqDate = colAcqDate !== -1 ? parseEtradeDate(row[colAcqDate]) : null;
		const qty = colQty !== -1 ? parseNumeric(row[colQty]) : undefined;

		let costPerShare =
			colCostPerShare !== -1 ? parseNumeric(row[colCostPerShare]) : undefined;
		if (costPerShare === undefined && colTotalCost !== -1 && qty && qty > 0) {
			const totalCost = parseNumeric(row[colTotalCost]);
			if (totalCost !== undefined) {
				costPerShare = Number((totalCost / qty).toFixed(4));
			}
		}

		if (!symbol) {
			skippedRowsCount += 1;
			warnings.push({ rowNumber, reason: "Missing ticker symbol (and no defaultSymbol provided)." });
			continue;
		}
		if (!acqDate) {
			skippedRowsCount += 1;
			warnings.push({ rowNumber, reason: `Missing or unparseable acquisition/vest date for ${symbol}.` });
			continue;
		}
		if (qty === undefined || qty <= 0) {
			skippedRowsCount += 1;
			warnings.push({ rowNumber, reason: `Invalid or zero share quantity for ${symbol}.` });
			continue;
		}
		if (costPerShare === undefined || costPerShare < 0) {
			skippedRowsCount += 1;
			warnings.push({ rowNumber, reason: `Missing cost basis / FMV per share for ${symbol} (${acqDate}).` });
			continue;
		}

		const grantType = normalizeGrantType(
			colGrantType !== -1
				? row[colGrantType]
				: isIndmoneyFormat || isVestedFormat
					? "OPEN_MARKET"
					: undefined,
		);
		const grantNumber = colGrantNum !== -1 && row[colGrantNum] ? row[colGrantNum] : undefined;
		const currentPriceUsd =
			colCurrentPrice !== -1 ? parseNumeric(row[colCurrentPrice]) : undefined;
		const peakPriceUsdCalendarYear =
			colPeakPrice !== -1 ? parseNumeric(row[colPeakPrice]) : undefined;
		const dividendsReceivedUsd =
			colDividends !== -1 ? parseNumeric(row[colDividends]) : undefined;
		const usTaxWithheldUsd =
			colUsTax !== -1 ? parseNumeric(row[colUsTax]) : undefined;
		const saleProceedsUsd =
			colProceeds !== -1 ? parseNumeric(row[colProceeds]) : undefined;
		const dateSold = colDateSold !== -1 ? parseEtradeDate(row[colDateSold]) : null;
		const isSold = Boolean(dateSold) || (saleProceedsUsd !== undefined && saleProceedsUsd > 0);

		// Deterministic SHA-256 idempotency key so re-uploading the same CSV is 100% safe
		const fingerprint = [
			options?.accountId || "acct",
			symbol,
			grantType,
			grantNumber || "",
			acqDate,
			qty.toFixed(6),
			costPerShare.toFixed(4),
			isSold ? "SOLD" : "OPEN",
		].join("|");
		const idempotencyKey = `csv_${crypto
			.createHash("sha256")
			.update(fingerprint)
			.digest("hex")
			.slice(0, 32)}`;

		lots.push({
			symbol,
			companyName:
				(colCompany !== -1 && row[colCompany]) ||
				options?.defaultCompanyName ||
				symbol,
			grantType,
			grantNumber,
			acquisitionDate: acqDate,
			quantity: qty,
			costBasisPerShareUsd: costPerShare,
			currentPriceUsd,
			peakPriceUsdCalendarYear,
			closingPriceUsdCalendarYear: currentPriceUsd,
			dividendsReceivedUsd: dividendsReceivedUsd ?? 0,
			usTaxWithheldUsd: usTaxWithheldUsd ?? 0,
			saleProceedsUsd: saleProceedsUsd ?? 0,
			isSold,
			idempotencyKey,
		});
	}

	return {
		parser_version: ETRADE_CSV_PARSER_VERSION,
		detectedFormat,
		totalRowsScanned: rows.length - (headerRowIdx + 1),
		validLotsCount: lots.length,
		skippedRowsCount,
		lots,
		warnings,
	};
}
