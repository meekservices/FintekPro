import { unzipSync, strFromU8 } from "fflate";
import type { ForeignLotAssetClass } from "@shared/schema/ca-tax-carry-forward";
import {
	classifyDisposal,
	computeIndiaLongTermDate,
	deriveIndianFinancialYear,
	rule115RateDateFor,
} from "./ca-carry-forward-engine";

export const CA_BROKER_IMPORT_ENGINE_VERSION = "CA_BROKER_IMPORT_V1.0";

export type SupportedBrokerFormat =
	| "ETRADE_XLSX"
	| "INDMONEY_CSV"
	| "CARTA_CSV";

export interface ParsedBrokerLot {
	assetClass: ForeignLotAssetClass;
	symbol: string;
	issuerName: string;
	countryIso: string;
	custodianName: string;
	grantId?: string;
	lotRef?: string;
	qtyAcquired: number;
	acquisitionDate: string;
	acquisitionFmvPerShareFx: number;
	currency: string;
	acquisitionFxRate: number;
	acquisitionCostInr: number;
	indiaLongTermDate: string;
	notes?: string;
	disposal?: {
		saleDate: string;
		qty: number;
		proceedsFx: number;
		rule115RateDate: string;
		indiaTerm: "ST" | "LT";
		usBrokerTermLabel?: string;
		termConflictWarning?: string;
		taxYear: string;
	};
}

export interface BrokerImportResult {
	engine_version: string;
	calculation_timestamp: string;
	brokerFormat: SupportedBrokerFormat;
	rowsParsed: number;
	lots: ParsedBrokerLot[];
	warnings: string[];
	summary: {
		totalLots: number;
		totalDisposals: number;
		indiaShortTermDisposals: number;
		indiaLongTermDisposals: number;
		usVsIndiaTermConflicts: number;
	};
}

function decodeXmlEntities(str: string): string {
	return str
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'");
}

function colLettersToIndex(letters: string): number {
	let idx = 0;
	for (let i = 0; i < letters.length; i++) {
		idx = idx * 26 + (letters.charCodeAt(i) - 64);
	}
	return idx - 1;
}

/**
 * Lightweight, zero-hang OOXML `.xlsx` worksheet matrix extractor using `fflate`.
 * Handles shared strings, inline strings, numeric cells, and Excel serial dates.
 */
function extractXlsxFirstSheetMatrix(buffer: Buffer): unknown[][] {
	const files = unzipSync(new Uint8Array(buffer));
	const sharedStrings: string[] = [];

	const ssBytes = files["xl/sharedStrings.xml"];
	if (ssBytes) {
		const ssXml = strFromU8(ssBytes);
		const siMatches = ssXml.match(/<si[\s>][\s\S]*?<\/si>/g) || [];
		for (const si of siMatches) {
			const tMatches = si.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g) || [];
			const combined = tMatches
				.map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, "")))
				.join("");
			sharedStrings.push(combined);
		}
	}

	const sheetKey =
		Object.keys(files).find((k) => /^xl\/worksheets\/sheet1\.xml$/i.test(k)) ||
		Object.keys(files).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k));
	if (!sheetKey) {
		throw new Error("No worksheet found inside .xlsx archive.");
	}

	const sheetXml = strFromU8(files[sheetKey]);
	const rowMatches = sheetXml.match(/<row[\s>][\s\S]*?<\/row>/g) || [];
	const matrix: unknown[][] = [];

	for (const rowXml of rowMatches) {
		const rowArr: unknown[] = [];
		const cellRegex = /<c\s+([^>]*)>([\s\S]*?)<\/c>/g;
		let match: RegExpExecArray | null;
		while ((match = cellRegex.exec(rowXml)) !== null) {
			const attrs = match[1];
			const body = match[2];
			const refMatch = /r="([A-Z]+)\d+"/.exec(attrs);
			const typeMatch = /t="([^"]+)"/.exec(attrs);
			const colIdx = refMatch ? colLettersToIndex(refMatch[1]) : rowArr.length;
			const cellType = typeMatch ? typeMatch[1] : "";

			let val: unknown = "";
			if (cellType === "s") {
				const vMatch = /<v>([\s\S]*?)<\/v>/.exec(body);
				const sIdx = vMatch ? Number(vMatch[1]) : -1;
				val = sIdx >= 0 ? (sharedStrings[sIdx] ?? "") : "";
			} else if (cellType === "inlineStr" || cellType === "str") {
				const tMatch = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/.exec(body);
				const vMatch = /<v>([\s\S]*?)<\/v>/.exec(body);
				val = decodeXmlEntities((tMatch?.[1] ?? vMatch?.[1] ?? "").trim());
			} else {
				const vMatch = /<v>([\s\S]*?)<\/v>/.exec(body);
				val = vMatch ? Number(vMatch[1]) : "";
			}
			rowArr[colIdx] = val;
		}
		matrix.push(rowArr);
	}
	return matrix;
}

function toIsoDate(val: unknown): string | null {
	if (val === null || val === undefined || val === "") return null;
	if (val instanceof Date && !Number.isNaN(val.getTime())) {
		return val.toISOString().slice(0, 10);
	}
	if (typeof val === "number" && val > 25000 && val < 70000) {
		// Excel 1900 serial date (offset 25569 days to Unix epoch)
		const ms = Math.round((val - 25569) * 86400 * 1000);
		return new Date(ms).toISOString().slice(0, 10);
	}
	const str = String(val).trim();
	if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
	const mdy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(str);
	if (mdy) {
		const mm = mdy[1].padStart(2, "0");
		const dd = mdy[2].padStart(2, "0");
		return `${mdy[3]}-${mm}-${dd}`;
	}
	const parsed = Date.parse(str);
	if (!Number.isNaN(parsed)) {
		return new Date(parsed).toISOString().slice(0, 10);
	}
	return null;
}

function toNum(val: unknown): number {
	if (typeof val === "number") return Number.isFinite(val) ? val : 0;
	if (!val) return 0;
	const cleaned = String(val)
		.replace(/[$,₹,\s]/g, "")
		.replace(/^\((.*)\)$/, "-$1");
	const n = Number(cleaned);
	return Number.isFinite(n) ? n : 0;
}

function splitCsvLine(line: string): string[] {
	const cells: string[] = [];
	let current = "";
	let inQuotes = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === '"') {
			if (inQuotes && line[i + 1] === '"') {
				current += '"';
				i++;
			} else {
				inQuotes = !inQuotes;
			}
		} else if (ch === "," && !inQuotes) {
			cells.push(current.trim());
			current = "";
		} else {
			current += ch;
		}
	}
	cells.push(current.trim());
	return cells;
}

function normalizeCol(h: unknown): string {
	return String(h || "")
		.replace(/^\uFEFF/, "")
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "");
}

function mapEtradePlanType(planType: string): ForeignLotAssetClass {
	const upper = planType.trim().toUpperCase();
	if (upper.includes("ESPP")) return "ESPP";
	if (upper.includes("ESOP") || upper.includes("ISO") || upper.includes("NQ")) {
		return "ESOP_EXERCISE";
	}
	if (upper.includes("RS") || upper.includes("RSU")) return "RSU";
	return "PURCHASE";
}

function summarizeLots(
	brokerFormat: SupportedBrokerFormat,
	rowsParsed: number,
	lots: ParsedBrokerLot[],
	warnings: string[],
): BrokerImportResult {
	let totalDisposals = 0;
	let indiaShortTermDisposals = 0;
	let indiaLongTermDisposals = 0;
	let usVsIndiaTermConflicts = 0;

	for (const lot of lots) {
		if (lot.disposal) {
			totalDisposals++;
			if (lot.disposal.indiaTerm === "ST") indiaShortTermDisposals++;
			else indiaLongTermDisposals++;
			if (lot.disposal.termConflictWarning) usVsIndiaTermConflicts++;
		}
	}

	return {
		engine_version: CA_BROKER_IMPORT_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		brokerFormat,
		rowsParsed,
		lots,
		warnings,
		summary: {
			totalLots: lots.length,
			totalDisposals,
			indiaShortTermDisposals,
			indiaLongTermDisposals,
			usVsIndiaTermConflicts,
		},
	};
}

/**
 * Pure row-matrix parser for E*TRADE / Morgan Stanley G&L Expanded sheets.
 *
 * Purpose: Extract lot acquisitions and disposals and reclassify holding periods
 *   strictly under Indian Income Tax >24-month rules (never trusting US "Long").
 * Inputs: matrix - 2D array of worksheet rows; defaultFxRate - INR/USD fallback rate.
 * Outputs: BrokerImportResult with parsed lots, disposals, and US-vs-India conflict alerts.
 * Edge cases: Skips Summary/Total rows; flags every row where US broker says "Long" but India is "ST".
 */
export function parseEtradeGlExpandedMatrix(
	matrix: unknown[][],
	defaultFxRate = 85,
): BrokerImportResult {
	let headerRowIndex = -1;
	const colMap = new Map<string, number>();

	for (let r = 0; r < Math.min(20, matrix.length); r++) {
		const normalized = (matrix[r] || []).map(normalizeCol);
		if (
			normalized.includes("record_type") ||
			(normalized.includes("symbol") && normalized.includes("quantity"))
		) {
			headerRowIndex = r;
			normalized.forEach((colName, idx) => {
				if (colName) colMap.set(colName, idx);
			});
			break;
		}
	}

	if (headerRowIndex === -1) {
		throw new Error(
			"Could not locate E*TRADE G&L header row (expected 'Record Type' or 'Symbol' + 'Quantity').",
		);
	}

	const getCell = (row: unknown[], ...names: string[]): unknown => {
		for (const name of names) {
			const idx = colMap.get(name);
			if (idx !== undefined) return row[idx];
		}
		return undefined;
	};

	const lots: ParsedBrokerLot[] = [];
	const warnings: string[] = [];
	let rowsParsed = 0;

	for (let r = headerRowIndex + 1; r < matrix.length; r++) {
		const row = matrix[r] || [];
		const recordType = String(getCell(row, "record_type") || "")
			.trim()
			.toLowerCase();
		if (
			recordType &&
			recordType !== "sell" &&
			recordType !== "lot" &&
			!recordType.includes("detail")
		) {
			continue;
		}

		const symbol = String(getCell(row, "symbol", "ticker") || "")
			.trim()
			.toUpperCase();
		const qty = Math.abs(toNum(getCell(row, "quantity", "qty")));
		if (!symbol || qty <= 0) continue;

		rowsParsed++;
		const planType = String(getCell(row, "plan_type", "type") || "RSU");
		const assetClass = mapEtradePlanType(planType);
		const acqDate =
			toIsoDate(
				getCell(
					row,
					"date_acquired",
					"vest_date",
					"purchase_date",
					"acquisition_date",
				),
			) || toIsoDate(getCell(row, "date_sold"));
		if (!acqDate) {
			warnings.push(`Row ${r + 1}: Skipped ${symbol} — missing acquisition date.`);
			continue;
		}

		const saleDate = toIsoDate(getCell(row, "date_sold", "sale_date"));
		const adjCostTotal = toNum(
			getCell(row, "adjusted_cost_basis", "cost_basis", "total_cost"),
		);
		const fmvPerShare =
			toNum(
				getCell(
					row,
					"vest_date_fmv",
					"purchase_date_fmv",
					"adjusted_cost_basis_per_share",
				),
			) || (qty > 0 ? adjCostTotal / qty : 0);
		const costInr = Math.round(fmvPerShare * qty * defaultFxRate * 100) / 100;
		const indiaLongTermDate = computeIndiaLongTermDate(assetClass, acqDate).result;
		const grantId =
			String(getCell(row, "grant_number", "grant_id") || "").trim() || undefined;
		const usTerm = String(getCell(row, "term", "holding_period") || "").trim();

		let disposal: ParsedBrokerLot["disposal"];
		if (saleDate) {
			const proceedsFx = toNum(
				getCell(row, "total_proceeds", "proceeds", "net_proceeds"),
			);
			const indiaTerm = classifyDisposal(
				{ assetClass, acquisitionDate: acqDate, indiaLongTermDate },
				saleDate,
			).result.indiaTerm;
			const rule115RateDate = rule115RateDateFor(saleDate).result;
			const taxYear = deriveIndianFinancialYear(saleDate);

			let termConflictWarning: string | undefined;
			if (usTerm.toLowerCase().includes("long") && indiaTerm === "ST") {
				termConflictWarning = `Row ${r + 1} (${symbol}, ${qty} shs): US broker labeled '${usTerm}', but Indian >24m rule classifies as ST (acquired ${acqDate}, sold ${saleDate}, LT date ${indiaLongTermDate}).`;
				warnings.push(termConflictWarning);
			}

			disposal = {
				saleDate,
				qty,
				proceedsFx,
				rule115RateDate,
				indiaTerm,
				usBrokerTermLabel: usTerm || undefined,
				termConflictWarning,
				taxYear,
			};
		}

		lots.push({
			assetClass,
			symbol,
			issuerName: symbol,
			countryIso: "USA",
			custodianName: "E*TRADE (Morgan Stanley)",
			grantId,
			lotRef: grantId ? `${grantId}-${acqDate}` : `ETRADE-${acqDate}-R${r + 1}`,
			qtyAcquired: qty,
			acquisitionDate: acqDate,
			acquisitionFmvPerShareFx: Math.round(fmvPerShare * 1e6) / 1e6,
			currency: "USD",
			acquisitionFxRate: defaultFxRate,
			acquisitionCostInr: costInr,
			indiaLongTermDate,
			notes: `Imported from E*TRADE G&L Expanded (row ${r + 1}; default FX ₹${defaultFxRate} — refine with exact Rule 115 SBI TTBR).`,
			disposal,
		});
	}

	return summarizeLots("ETRADE_XLSX", rowsParsed, lots, warnings);
}

/**
 * Parses an E*TRADE / Morgan Stanley G&L Expanded `.xlsx` workbook in memory
 * using fast `fflate` OOXML extraction (zero Node 24 stream hangs, zero disk storage).
 *
 * Purpose: Automate foreign RSU/ESPP lot ingestion cleanly across Node 18–24.
 * Inputs: buffer - `.xlsx` Buffer; defaultFxRate - INR/USD fallback rate (default 85).
 * Outputs: BrokerImportResult.
 * Edge cases: Throws clear error on corrupt archives or missing header row.
 */
export async function parseEtradeGlExpandedXlsx(
	buffer: Buffer,
	defaultFxRate = 85,
): Promise<BrokerImportResult> {
	const matrix = extractXlsxFirstSheetMatrix(buffer);
	return parseEtradeGlExpandedMatrix(matrix, defaultFxRate);
}

/**
 * Parses an INDmoney / Alpaca CSV order or holding export into Tax Memory lots.
 *
 * Purpose: Ingest fractional US stock purchases cleanly without relying on
 *   INDmoney's unreliable Excel Schedule FA sheet.
 * Inputs: csvText - CSV text; defaultFxRate - fallback INR/USD rate.
 * Outputs: BrokerImportResult.
 * Edge cases: Preserves fractional share precision up to 9 decimals.
 */
export function parseIndmoneyAlpacaCsv(
	csvText: string,
	defaultFxRate = 89,
): BrokerImportResult {
	const lines = (csvText || "")
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l.length > 0);
	if (lines.length < 2) {
		throw new Error("INDmoney/Alpaca CSV must include a header and at least one row.");
	}
	const headers = splitCsvLine(lines[0]).map(normalizeCol);
	const col = (cells: string[], ...names: string[]): string => {
		for (const n of names) {
			const idx = headers.indexOf(n);
			if (idx >= 0) return cells[idx] || "";
		}
		return "";
	};

	const lots: ParsedBrokerLot[] = [];
	const warnings: string[] = [];
	let rowsParsed = 0;

	for (let i = 1; i < lines.length; i++) {
		const cells = splitCsvLine(lines[i]);
		const symbol = col(cells, "symbol", "ticker", "stock").trim().toUpperCase();
		const side = col(cells, "side", "type", "action", "order_type")
			.trim()
			.toUpperCase();
		const qty = Math.abs(toNum(col(cells, "qty", "quantity", "shares")));
		const acqDate = toIsoDate(
			col(cells, "trade_date", "date", "execution_date", "acquisition_date"),
		);
		if (!symbol || qty <= 0 || !acqDate) continue;
		if (side && side.includes("SELL")) {
			warnings.push(
				`Row ${i + 1}: Sell order for ${symbol} (${qty} shs on ${acqDate}) skipped from lot creation — record as a disposal against the open lot.`,
			);
			continue;
		}
		rowsParsed++;
		const priceFx = toNum(col(cells, "price", "price_usd", "avg_price", "fmv"));
		const totalFx = toNum(col(cells, "amount", "total_usd", "cost_usd"));
		const fmvPerShare = priceFx > 0 ? priceFx : qty > 0 ? totalFx / qty : 0;
		const costInr = Math.round(fmvPerShare * qty * defaultFxRate * 100) / 100;
		const indiaLongTermDate = computeIndiaLongTermDate("PURCHASE", acqDate).result;

		lots.push({
			assetClass: "PURCHASE",
			symbol,
			issuerName: col(cells, "issuer", "company_name") || symbol,
			countryIso: "USA",
			custodianName: "Alpaca Securities LLC (INDmoney)",
			lotRef: col(cells, "order_id", "ref") || `ALPACA-${acqDate}-R${i + 1}`,
			qtyAcquired: qty,
			acquisitionDate: acqDate,
			acquisitionFmvPerShareFx: Math.round(fmvPerShare * 1e6) / 1e6,
			currency: "USD",
			acquisitionFxRate: defaultFxRate,
			acquisitionCostInr: costInr,
			indiaLongTermDate,
		});
	}

	return summarizeLots("INDMONEY_CSV", rowsParsed, lots, warnings);
}

/**
 * Parses a Carta holdings/certificates CSV export into `UNLISTED_PRIVATE` lots.
 *
 * Purpose: Track private US company ISO/NSO exercises (`CA-297`, `CA-558`) for
 *   Schedule FA A3 and `HeldUnlistedEqShrPrYrFlg = Y` compliance.
 * Inputs: csvText - CSV text; defaultFxRate - fallback INR/USD rate.
 * Outputs: BrokerImportResult.
 * Edge cases: Extracts certificate ID (`lotRef`) and option grant ID (`grantId`).
 */
export function parseCartaCsv(
	csvText: string,
	defaultFxRate = 89,
): BrokerImportResult {
	const lines = (csvText || "")
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l.length > 0);
	if (lines.length < 2) {
		throw new Error("Carta CSV must include a header and at least one row.");
	}
	const headers = splitCsvLine(lines[0]).map(normalizeCol);
	const col = (cells: string[], ...names: string[]): string => {
		for (const n of names) {
			const idx = headers.indexOf(n);
			if (idx >= 0) return cells[idx] || "";
		}
		return "";
	};

	const lots: ParsedBrokerLot[] = [];
	const warnings: string[] = [];
	let rowsParsed = 0;

	for (let i = 1; i < lines.length; i++) {
		const cells = splitCsvLine(lines[i]);
		const issuerName = col(cells, "issuer", "company", "issuer_name").trim();
		const qty = Math.abs(toNum(col(cells, "quantity", "shares", "qty")));
		const issueDate = toIsoDate(
			col(cells, "issue_date", "acquisition_date", "purchase_date", "date"),
		);
		if (!issuerName || qty <= 0 || !issueDate) continue;
		rowsParsed++;

		const lotRef =
			col(cells, "certificate", "certificate_id", "security_id", "lot_ref") ||
			`CARTA-${issueDate}-R${i + 1}`;
		const grantId = col(cells, "grant_id", "option_grant") || undefined;
		const fmvPerShare =
			toNum(col(cells, "fmv", "price_per_share", "exercise_price")) ||
			(qty > 0 ? toNum(col(cells, "cost_basis", "cash_paid")) / qty : 0);
		const costInr = Math.round(fmvPerShare * qty * defaultFxRate * 100) / 100;
		const symbol =
			col(cells, "symbol", "ticker").toUpperCase() ||
			issuerName
				.replace(/[^A-Za-z0-9]/g, "")
				.slice(0, 10)
				.toUpperCase();
		const indiaLongTermDate = computeIndiaLongTermDate(
			"UNLISTED_PRIVATE",
			issueDate,
		).result;

		lots.push({
			assetClass: "UNLISTED_PRIVATE",
			symbol,
			issuerName,
			countryIso: "USA",
			custodianName: "Carta",
			grantId,
			lotRef,
			qtyAcquired: qty,
			acquisitionDate: issueDate,
			acquisitionFmvPerShareFx: Math.round(fmvPerShare * 1e6) / 1e6,
			currency: "USD",
			acquisitionFxRate: defaultFxRate,
			acquisitionCostInr: costInr,
			indiaLongTermDate,
			notes: "Imported from Carta CSV — verify HeldUnlistedEqShrPrYrFlg = Y & Rule 3(8)(iii) FMV.",
		});
	}

	return summarizeLots("CARTA_CSV", rowsParsed, lots, warnings);
}
