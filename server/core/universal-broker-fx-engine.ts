/**
 * @file universal-broker-fx-engine.ts
 * @description Pure deterministic engine (`FINTEKPRO_UNIVERSAL_TAX_ENGINE_V1.0`) for
 *              universal `.csv` + `.xlsx` broker statement ingestion (Domestic Equity/MF/F&O,
 *              Global US/RSU/ESPP/Multi-Currency + Schedule FA, and Crypto VDA s.115BBH),
 *              30-currency Sandbox Rule 115 SBI TTBR FX resolution, SSRF guard, and
 *              Sandbox v2 Tax P&L workbook builder/parser.
 *
 * Uses Node built-in `node:zlib` only (zero external XLSX parser dependencies).
 * Strictly zero network calls, zero randomness, zero secret logging.
 */

import { inflateRawSync } from "node:zlib";

export const FINTEKPRO_UNIVERSAL_TAX_ENGINE_VERSION =
	"FINTEKPRO_UNIVERSAL_TAX_ENGINE_V1.0";

const IST_OFFSET_MS = 19800_000;

export type UniversalAssetCategory =
	| "domestic_equity"
	| "mutual_fund"
	| "intraday"
	| "fno"
	| "foreign_equity"
	| "crypto_vda";

export type SandboxTaxPnlAssetClass =
	| "domestic"
	| "foreign"
	| "crypto"
	| "real_estate"
	| "other";

export interface ForexDailyRate {
	currencyCode: string;
	rateDateEpochMs: number;
	rateDateIso: string;
	ttBuyRate: number;
	ttSellRate: number;
	referenceRate: number;
}

export const USD_PEGGED_CURRENCIES: Record<string, number> = {
	AED: 3.6725,
	SAR: 3.75,
	QAR: 3.64,
	OMR: 0.3845,
	BHD: 0.376,
};

/**
 * Parses an ECB / Frankfurter (`https://api.frankfurter.dev/v1/...?base=INR`) spot
 * or historical time-series JSON payload into ascending daily INR rates per currency,
 * deriving exact central-bank USD-pegged Gulf currencies (`AED`, `SAR`, `QAR`, `OMR`, `BHD`).
 *
 * Purpose: Provide live central-bank failover whenever primary Sandbox Forex returns 403/429/5xx.
 * Inputs: raw - Frankfurter JSON response; requestedCurrencies - optional ISO filter list.
 * Outputs: Map of uppercase ISO currency code to ascending-sorted `ForexDailyRate[]`.
 * Edge cases: Skips zero/non-finite quotes; ignores malformed date keys.
 */
export function parseFrankfurterInrPayload(
	raw: unknown,
	requestedCurrencies?: string[],
): Record<string, ForexDailyRate[]> {
	const root = raw as Record<string, any> | null;
	const ratesObj = root?.rates;
	if (!ratesObj || typeof ratesObj !== "object") return {};

	const wanted =
		requestedCurrencies && requestedCurrencies.length > 0
			? new Set(requestedCurrencies.map((c) => c.trim().toUpperCase()))
			: null;

	const datedMap = new Map<string, Record<string, number>>();
	if (typeof root?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(root.date)) {
		const sampleVal = Object.values(ratesObj)[0];
		if (typeof sampleVal === "number") {
			datedMap.set(root.date, ratesObj as Record<string, number>);
		}
	}
	if (datedMap.size === 0) {
		for (const [dateKey, inner] of Object.entries(ratesObj)) {
			if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey) && inner && typeof inner === "object") {
				datedMap.set(dateKey, inner as Record<string, number>);
			}
		}
	}

	const byCurr = new Map<string, Map<string, ForexDailyRate>>();
	const pushRate = (curr: string, dateIso: string, inrPerUnit: number) => {
		if (wanted && !wanted.has(curr)) return;
		if (!Number.isFinite(inrPerUnit) || inrPerUnit <= 0) return;
		const rounded = Math.round(inrPerUnit * 1e6) / 1e6;
		if (!byCurr.has(curr)) byCurr.set(curr, new Map());
		byCurr.get(curr)!.set(dateIso, {
			currencyCode: curr,
			rateDateEpochMs: Date.parse(`${dateIso}T12:00:00Z`),
			rateDateIso: dateIso,
			ttBuyRate: rounded,
			ttSellRate: rounded,
			referenceRate: rounded,
		});
	};

	for (const [dateIso, quoteMap] of datedMap.entries()) {
		let usdInr = 0;
		for (const [currRaw, foreignPerInrRaw] of Object.entries(quoteMap)) {
			const curr = currRaw.trim().toUpperCase();
			const foreignPerInr = Number(foreignPerInrRaw);
			if (!Number.isFinite(foreignPerInr) || foreignPerInr <= 0) continue;
			const inrPerUnit = 1 / foreignPerInr;
			if (curr === "USD") usdInr = inrPerUnit;
			pushRate(curr, dateIso, inrPerUnit);
		}
		if (usdInr > 0) {
			for (const [gulfCurr, pegRatio] of Object.entries(USD_PEGGED_CURRENCIES)) {
				pushRate(gulfCurr, dateIso, usdInr / pegRatio);
			}
		}
	}

	const out: Record<string, ForexDailyRate[]> = {};
	for (const [curr, dateEntries] of byCurr.entries()) {
		out[curr] = Array.from(dateEntries.values()).sort((a, b) =>
			a.rateDateIso.localeCompare(b.rateDateIso),
		);
	}
	return out;
}

export interface ResolvedFxQuote {
	requestedEventDate: string;
	statutoryReferenceDate: string;
	matchedRateDate: string | null;
	rate: number;
	source: "SANDBOX_TT_BUY_RATE" | "SANDBOX_REFERENCE_RATE" | "FALLBACK";
	ruleApplied: "RULE_115_PRECEDING_MONTH_END" | "SPOT_ON_OR_BEFORE";
	warning?: string;
}

export interface UniversalParsedTx {
	id: string;
	scripName: string;
	isin?: string;
	assetCategory: UniversalAssetCategory;
	assetType: string;
	countryCode: string;
	currency: string;
	buyDate: string;
	sellDate: string;
	buyQuantity: number;
	sellQuantity: number;
	buyPriceFc: number;
	sellPriceFc: number;
	buyFxRate: number;
	sellFxRate: number;
	buyValue: number;
	sellValue: number;
	expenses: number;
	sttPaid: number;
	tds194s: number;
	gainLoss: number;
	gainType: "STCG" | "LTCG";
	holdingPeriodDays: number;
}

export interface ExtractedScheduleFaRow {
	countryCode: string;
	countryName: string;
	assetType: string;
	institutionName: string;
	accountNumber: string;
	peakBalance: number;
	closingBalance: number;
	acquisitionDate: string;
	totalGrossIncome: number;
	taxableIncome: number;
}

export interface UniversalBrokerParseResult {
	engine_version: string;
	calculation_timestamp: string;
	inputs: { brokerId: string; fileName: string; rowCount: number };
	formula: string;
	steps: string[];
	transactions: UniversalParsedTx[];
	summary: {
		totalSTCG: number;
		totalLTCG: number;
		totalSTCL: number;
		totalLTCL: number;
		netSTCG: number;
		netLTCG: number;
		totalTransactions: number;
		sttPaid: number;
	};
	foreignSummary: {
		foreignSTCG: number;
		foreignLTCG: number;
		currencies: string[];
		fxRateApplied: number;
		fxSource: "SANDBOX_LIVE" | "FALLBACK" | "NOT_APPLICABLE";
		scheduleFaAssets: ExtractedScheduleFaRow[];
	};
	vdaSummary: {
		tradeCount: number;
		taxableVdaGain: number;
		disallowedLoss: number;
		flatTax30Pct: number;
		cess4Pct: number;
		totalVdaTax: number;
		totalTds194s: number;
	};
	warnings: string[];
}

function r2(v: number): number {
	return Math.round((Number.isFinite(v) ? v : 0) * 100) / 100;
}

function toNum(v: unknown): number {
	if (typeof v === "number") return Number.isFinite(v) ? v : 0;
	if (!v) return 0;
	const n = Number(String(v).replace(/[$,₹,\s]/g, "").replace(/^\((.*)\)$/, "-$1"));
	return Number.isFinite(n) ? n : 0;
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

function splitCsvLine(line: string): string[] {
	const out: string[] = [];
	let cur = "";
	let inQ = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === '"') {
			if (inQ && line[i + 1] === '"') {
				cur += '"';
				i++;
			} else {
				inQ = !inQ;
			}
		} else if (ch === "," && !inQ) {
			out.push(cur.trim());
			cur = "";
		} else {
			cur += ch;
		}
	}
	out.push(cur.trim());
	return out;
}

function normalizeCol(h: unknown): string {
	return String(h || "")
		.replace(/^\uFEFF/, "")
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "");
}

function toIsoDate(val: unknown): string {
	if (val === null || val === undefined || val === "") return "";
	if (typeof val === "number" && val > 25000 && val < 70000) {
		return new Date(Math.round((val - 25569) * 86400_000)).toISOString().slice(0, 10);
	}
	const str = String(val).trim();
	if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
	const mdy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(str);
	if (mdy) {
		return `${mdy[3]}-${mdy[1].padStart(2, "0")}-${mdy[2].padStart(2, "0")}`;
	}
	const dmy = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(str);
	if (dmy) {
		return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
	}
	const ms = Date.parse(str);
	return Number.isNaN(ms) ? "" : new Date(ms).toISOString().slice(0, 10);
}

function daysBetween(startIso: string, endIso: string): number {
	if (!startIso || !endIso) return 0;
	const a = Date.parse(`${startIso}T00:00:00Z`);
	const b = Date.parse(`${endIso}T00:00:00Z`);
	if (Number.isNaN(a) || Number.isNaN(b)) return 0;
	return Math.max(0, Math.round((b - a) / 86400_000));
}

function countryNameFor(iso2: string): string {
	const map: Record<string, string> = {
		US: "United States",
		GB: "United Kingdom",
		SG: "Singapore",
		IE: "Ireland",
		CH: "Switzerland",
		DE: "Germany",
		NL: "Netherlands",
		AE: "United Arab Emirates",
		IN: "India",
	};
	return map[iso2.toUpperCase()] || "United States";
}

function countryIsoForCurrency(curr: string): string {
	const u = curr.toUpperCase();
	if (u === "INR") return "IN";
	if (u === "GBP") return "GB";
	if (u === "SGD") return "SG";
	if (u === "EUR") return "IE";
	if (u === "CHF") return "CH";
	if (u === "AED") return "AE";
	return "US";
}

/**
 * SSRF allowlist guard for Sandbox.co.in pre-signed upload/download URLs.
 *
 * Purpose: Prevent SSRF when uploading workbooks or fetching completed reports.
 * Inputs: rawUrl - candidate external URL.
 * Outputs: `true` strictly for HTTPS URLs hosted on `sandbox.co.in` or `amazonaws.com`.
 * Edge cases: Rejects HTTP, IP literals, localhost, credentials in URL, and lookalike hosts.
 */
export function isAllowedSandboxArtifactUrl(rawUrl: string): boolean {
	try {
		const parsed = new URL(String(rawUrl || "").trim());
		if (parsed.protocol !== "https:") return false;
		if (parsed.username || parsed.password) return false;
		const host = parsed.hostname.toLowerCase();
		if (!host || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) return false;
		if (host === "localhost" || host.endsWith(".local")) return false;
		return (
			host === "sandbox.co.in" ||
			host.endsWith(".sandbox.co.in") ||
			host.endsWith(".amazonaws.com")
		);
	} catch {
		return false;
	}
}

/**
 * Converts a Unix millisecond timestamp to its `YYYY-MM-DD` date in IST (`UTC+05:30`).
 *
 * Purpose: Preserve Sandbox Forex calendar dates (`23:59:59.999 IST` = `18:29:59.999 UTC`).
 * Inputs: epochMs - Unix timestamp in milliseconds.
 * Outputs: ISO date string `YYYY-MM-DD`.
 * Edge cases: Throws on non-finite timestamps.
 */
export function epochMsToIstIsoDate(epochMs: number): string {
	if (!Number.isFinite(epochMs)) {
		throw new Error(`Invalid epoch ms timestamp: ${String(epochMs)}`);
	}
	return new Date(epochMs + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Computes the Income Tax Rule 115 reference date (last day of immediately preceding month).
 *
 * Purpose: Statutory FX valuation date for foreign CG, dividends, RSUs, and Form 67.
 * Inputs: eventDateIso (`YYYY-MM-DD`).
 * Outputs: `YYYY-MM-DD` string.
 * Edge cases: January rolls back to 31 December of the prior year.
 */
export function rule115PrecedingMonthEnd(eventDateIso: string): string {
	const d = new Date(Date.parse(`${eventDateIso.slice(0, 10)}T00:00:00Z`));
	const prevEnd = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0));
	return prevEnd.toISOString().slice(0, 10);
}

/**
 * Parses a Sandbox `ForexRateWorkbook` payload into ascending daily series per currency.
 *
 * Purpose: Normalize `/investments/currency/forex/rate` and `/historical-rate` responses.
 * Inputs: raw - JSON payload from Sandbox Forex API.
 * Outputs: Map of uppercase currency code to sorted `ForexDailyRate[]`.
 * Edge cases: Handles `{ data: { sheets } }` and `{ sheets }` envelopes; deduplicates dates.
 */
export function parseSandboxForexRateWorkbook(
	raw: unknown,
): Record<string, ForexDailyRate[]> {
	const root = raw as Record<string, any> | null;
	const sheets: any[] = Array.isArray(root?.data?.sheets)
		? root!.data.sheets
		: Array.isArray(root?.sheets)
			? root!.sheets
			: [];
	const byCurr = new Map<string, Map<string, ForexDailyRate>>();

	for (const sheet of sheets) {
		const blocks: any[] = Array.isArray(sheet?.blocks) ? sheet.blocks : [];
		for (const block of blocks) {
			const header: string[] = Array.isArray(block?.header)
				? block.header.map((h: unknown) => String(h).trim().toLowerCase())
				: [];
			const rows: unknown[][] = Array.isArray(block?.rows) ? block.rows : [];
			const idxCurr = header.indexOf("currency_code");
			const idxDate = header.indexOf("rate_date");
			const idxBuy = header.indexOf("tt_buy_rate");
			const idxSell = header.indexOf("tt_sell_rate");
			const idxRate = header.indexOf("rate");
			if (idxCurr < 0 || idxDate < 0) continue;

			for (const row of rows) {
				if (!Array.isArray(row)) continue;
				const currencyCode = String(row[idxCurr] ?? "").trim().toUpperCase();
				const rateDateEpochMs = toNum(row[idxDate]);
				if (!currencyCode || rateDateEpochMs <= 0) continue;
				const ttBuyRate = idxBuy >= 0 ? toNum(row[idxBuy]) : 0;
				const ttSellRate = idxSell >= 0 ? toNum(row[idxSell]) : 0;
				const referenceRate = idxRate >= 0 ? toNum(row[idxRate]) : 0;
				if (ttBuyRate <= 0 && referenceRate <= 0) continue;
				const rateDateIso = epochMsToIstIsoDate(rateDateEpochMs);
				if (!byCurr.has(currencyCode)) byCurr.set(currencyCode, new Map());
				byCurr.get(currencyCode)!.set(rateDateIso, {
					currencyCode,
					rateDateEpochMs,
					rateDateIso,
					ttBuyRate,
					ttSellRate,
					referenceRate,
				});
			}
		}
	}

	const out: Record<string, ForexDailyRate[]> = {};
	for (const [curr, dateMap] of byCurr.entries()) {
		out[curr] = Array.from(dateMap.values()).sort((a, b) =>
			a.rateDateIso.localeCompare(b.rateDateIso),
		);
	}
	return out;
}

/**
 * Resolves the latest TT Buying Rate on or up to `maxLookbackDays` before `targetDateIso`.
 *
 * Purpose: Handle weekends/bank holidays under Income Tax Rule 115.
 * Inputs: series, targetDateIso, fallbackRate, maxLookbackDays (default 10).
 * Outputs: `ResolvedFxQuote`.
 * Edge cases: Returns `FALLBACK` when no quote lies inside the lookback window.
 */
export function resolveSpotTtBuyRateOnOrBefore(
	series: ForexDailyRate[],
	targetDateIso: string,
	fallbackRate: number,
	maxLookbackDays = 10,
): ResolvedFxQuote {
	let best: ForexDailyRate | null = null;
	for (const item of series || []) {
		if (item.rateDateIso <= targetDateIso) best = item;
		else break;
	}
	if (best && daysBetween(best.rateDateIso, targetDateIso) <= maxLookbackDays) {
		const useTt = best.ttBuyRate > 0;
		return {
			requestedEventDate: targetDateIso,
			statutoryReferenceDate: targetDateIso,
			matchedRateDate: best.rateDateIso,
			rate: useTt ? best.ttBuyRate : best.referenceRate,
			source: useTt ? "SANDBOX_TT_BUY_RATE" : "SANDBOX_REFERENCE_RATE",
			ruleApplied: "SPOT_ON_OR_BEFORE",
		};
	}
	return {
		requestedEventDate: targetDateIso,
		statutoryReferenceDate: targetDateIso,
		matchedRateDate: null,
		rate: fallbackRate,
		source: "FALLBACK",
		ruleApplied: "SPOT_ON_OR_BEFORE",
		warning: `No Sandbox FX quote near ${targetDateIso}; used fallback ₹${fallbackRate}.`,
	};
}

/**
 * Resolves the Rule 115 preceding-month-end SBI TT Buying Rate for `eventDateIso`.
 *
 * Purpose: Deterministic statutory FX rate for capital gains, dividends, and Form 67.
 * Inputs: series, eventDateIso, fallbackRate.
 * Outputs: `ResolvedFxQuote`.
 * Edge cases: January events resolve to December 31 of the prior year.
 */
export function resolveRule115TtBuyRate(
	series: ForexDailyRate[],
	eventDateIso: string,
	fallbackRate: number,
): ResolvedFxQuote {
	const refDate = rule115PrecedingMonthEnd(eventDateIso);
	const spot = resolveSpotTtBuyRateOnOrBefore(series, refDate, fallbackRate, 10);
	return {
		...spot,
		requestedEventDate: eventDateIso,
		statutoryReferenceDate: refDate,
		ruleApplied: "RULE_115_PRECEDING_MONTH_END",
	};
}

/**
 * Zero-dependency `.xlsx` first-worksheet matrix extractor using Node `node:zlib`.
 *
 * Purpose: Parse E*TRADE / Schwab / Indian broker `.xlsx` exports in memory with zero
 *          disk I/O and zero extra npm packages.
 * Inputs: buffer - raw `.xlsx` ZIP Buffer.
 * Outputs: 2D array of cell values.
 * Edge cases: Supports uncompressed (method 0) and DEFLATE (method 8) ZIP entries;
 *             throws cleanly on invalid archives.
 */
export function extractXlsxMatrixWithZlib(buffer: Buffer): unknown[][] {
	const entries = new Map<string, Buffer>();
	let eocdOffset = -1;
	for (let i = Math.max(0, buffer.length - 65558); i <= buffer.length - 22; i++) {
		if (buffer.readUInt32LE(i) === 0x06054b50) {
			eocdOffset = i;
			break;
		}
	}
	if (eocdOffset < 0) {
		throw new Error("Invalid .xlsx file: ZIP end-of-central-directory marker not found.");
	}

	const cdCount = buffer.readUInt16LE(eocdOffset + 10);
	const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
	let ptr = cdOffset;

	for (let i = 0; i < cdCount && ptr + 46 <= buffer.length; i++) {
		if (buffer.readUInt32LE(ptr) !== 0x02014b50) break;
		const method = buffer.readUInt16LE(ptr + 10);
		const compSize = buffer.readUInt32LE(ptr + 20);
		const nameLen = buffer.readUInt16LE(ptr + 28);
		const extraLen = buffer.readUInt16LE(ptr + 30);
		const commentLen = buffer.readUInt16LE(ptr + 32);
		const localHeaderOffset = buffer.readUInt32LE(ptr + 42);
		const entryName = buffer.toString("utf8", ptr + 46, ptr + 46 + nameLen);
		ptr += 46 + nameLen + extraLen + commentLen;

		if (
			entryName === "xl/sharedStrings.xml" ||
			/^xl\/worksheets\/sheet\d+\.xml$/i.test(entryName)
		) {
			if (localHeaderOffset + 30 > buffer.length) continue;
			const lNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
			const lExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
			const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
			const slice = buffer.subarray(dataStart, dataStart + compSize);
			const content =
				method === 0 ? Buffer.from(slice) : method === 8 ? inflateRawSync(slice) : null;
			if (content) entries.set(entryName, content);
		}
	}

	const sharedStrings: string[] = [];
	const ssBuf = entries.get("xl/sharedStrings.xml");
	if (ssBuf) {
		const ssXml = ssBuf.toString("utf8");
		const siMatches = ssXml.match(/<si[\s>][\s\S]*?<\/si>/g) || [];
		for (const si of siMatches) {
			const tMatches = si.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g) || [];
			sharedStrings.push(
				tMatches.map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, ""))).join(""),
			);
		}
	}

	const sheetKey =
		entries.has("xl/worksheets/sheet1.xml")
			? "xl/worksheets/sheet1.xml"
			: Array.from(entries.keys()).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k));
	if (!sheetKey) {
		throw new Error("Invalid .xlsx file: no worksheet XML found.");
	}

	const sheetXml = entries.get(sheetKey)!.toString("utf8");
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
				const idx = vMatch ? Number(vMatch[1]) : -1;
				val = idx >= 0 ? (sharedStrings[idx] ?? "") : "";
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

/**
 * Parses any `.csv` or `.xlsx` broker statement into normalized INR capital gains,
 * foreign equity `Schedule FA` entries, and `Schedule VDA` (s.115BBH) totals.
 *
 * Purpose: Support ALL FintekPro client archetypes (Domestic Equity/MF/F&O/Intraday,
 *          Global US/RSU/ESPP/Multi-Currency, and Crypto/VDA) from one pure engine.
 * Inputs: buffer, fileName, brokerId, brokerName, category, optional fxRatesMap & fallbackFxRate.
 * Outputs: `UniversalBrokerParseResult` with full GCR v1.0 explainability metadata.
 * Edge cases: Skips empty/summary rows; classifies >730d (foreign) vs >365d (domestic listed).
 */
export function parseUniversalBrokerStatement(params: {
	buffer: Buffer;
	fileName: string;
	brokerId: string;
	brokerName: string;
	category: string;
	fxRatesByCurrency?: Record<string, ForexDailyRate[]>;
	fallbackFxRate?: number;
}): UniversalBrokerParseResult {
	const ext = params.fileName.split(".").pop()?.toLowerCase() || "csv";
	const fallbackFx = params.fallbackFxRate ?? 86.5;
	const fxMap = params.fxRatesByCurrency || {};
	const hasLiveFx = Object.values(fxMap).some((s) => s.length > 0);
	const warnings: string[] = [];

	let matrix: unknown[][];
	if (ext === "xlsx") {
		matrix = extractXlsxMatrixWithZlib(params.buffer);
	} else {
		const text = params.buffer.toString("utf8");
		matrix = text
			.split(/\r?\n/)
			.filter((l) => l.trim().length > 0)
			.map((l) => splitCsvLine(l));
	}

	if (matrix.length < 2) {
		throw new Error("Statement file must contain a header row and at least one data row.");
	}

	// Find header row within top 15 rows (handles E*TRADE metadata preambles)
	let headerRowIdx = 0;
	for (let r = 0; r < Math.min(15, matrix.length); r++) {
		const normalized = matrix[r].map(normalizeCol);
		if (
			normalized.some((c) =>
				[
					"symbol",
					"ticker",
					"scrip",
					"scrip_name",
					"stock_name",
					"scheme",
					"scheme_name",
					"coin",
					"token",
					"asset",
				].includes(c),
			)
		) {
			headerRowIdx = r;
			break;
		}
	}

	const headers = matrix[headerRowIdx].map(normalizeCol);
	const getCell = (row: unknown[], ...keys: string[]): unknown => {
		for (const k of keys) {
			const idx = headers.indexOf(k);
			if (idx >= 0) return row[idx];
		}
		return "";
	};

	const isForeignBroker =
		params.category === "us_stocks" ||
		/etrade|schwab|ibkr|carta|vested_us|indmoney_us|groww_us/.test(params.brokerId);
	const isCryptoBroker =
		params.category === "crypto_vda" || /coindcx|coinswitch|binance|wazirx|vda/.test(params.brokerId);

	const transactions: UniversalParsedTx[] = [];
	const faBuckets = new Map<string, ExtractedScheduleFaRow>();
	const currenciesSeen = new Set<string>();

	let totalSTCG = 0;
	let totalLTCG = 0;
	let totalSTCL = 0;
	let totalLTCL = 0;
	let sttPaidTotal = 0;
	let foreignSTCG = 0;
	let foreignLTCG = 0;
	let vdaPositiveGain = 0;
	let vdaDisallowedLoss = 0;
	let vdaTdsTotal = 0;
	let vdaCount = 0;

	for (let r = headerRowIdx + 1; r < matrix.length; r++) {
		const row = matrix[r];
		if (!row || row.length === 0) continue;
		const symbol = String(
			getCell(
				row,
				"symbol",
				"ticker",
				"scrip",
				"scrip_name",
				"stock_name",
				"stock",
				"scheme",
				"scheme_name",
				"fund_name",
				"coin",
				"token",
				"asset",
				"pair",
			) || "",
		)
			.trim()
			.toUpperCase();
		if (!symbol || /^TOTAL|^SUMMARY|^GRAND/.test(symbol)) continue;

		const qty = Math.abs(
			toNum(
				getCell(
					row,
					"quantity",
					"qty",
					"shares",
					"units",
					"buy_qty",
					"buy_quantity",
					"sell_qty",
					"sell_quantity",
					"amount",
				),
			),
		);
		if (qty <= 0) continue;

		const rawCurr = String(
			getCell(row, "currency", "ccy", "trade_currency", "quote_currency") ||
				(isForeignBroker ? "USD" : "INR"),
		)
			.trim()
			.toUpperCase();
		const currency = rawCurr === "USDT" || rawCurr === "USDC" ? "USD" : rawCurr.slice(0, 3);
		const isForeignTx = isForeignBroker || (currency !== "INR" && !isCryptoBroker);
		currenciesSeen.add(currency);

		const buyDate = toIsoDate(
			getCell(
				row,
				"buy_date",
				"purchase_date",
				"acquisition_date",
				"date_acquired",
				"date_of_purchase",
				"open_date",
				"vest_date",
				"issue_date",
				"trade_date",
				"date",
			),
		);
		const sellDate = toIsoDate(
			getCell(
				row,
				"sell_date",
				"sale_date",
				"date_sold",
				"date_of_sale",
				"close_date",
				"redemption_date",
				"exit_date",
			),
		);

		const unitBuy = Math.abs(
			toNum(
				getCell(
					row,
					"buy_price",
					"purchase_price",
					"buy_rate",
					"buy_avg",
					"avg_buy_price",
					"purchase_nav",
					"acquisition_fmv",
					"vest_date_fmv",
					"cost_per_share",
					"price_per_share",
					"price",
					"fmv",
				),
			),
		);
		const totalBuy = Math.abs(toNum(getCell(row, "buy_value", "cost_basis", "total_cost", "purchase_value")));
		const buyPriceFc = unitBuy > 0 ? unitBuy : totalBuy > 0 ? totalBuy / qty : 0;

		const unitSell = Math.abs(
			toNum(
				getCell(
					row,
					"sell_price",
					"sale_price",
					"sell_rate",
					"sell_avg",
					"avg_sell_price",
					"redemption_nav",
					"close_price",
				),
			),
		);
		const totalSell = Math.abs(
			toNum(getCell(row, "sell_value", "sale_proceeds", "proceeds", "total_proceeds", "redemption_value")),
		);
		const sellPriceFc = unitSell > 0 ? unitSell : totalSell > 0 ? totalSell / qty : 0;

		const expenses = Math.abs(toNum(getCell(row, "expenses", "brokerage", "fees", "transfer_expenses")));
		const sttPaid = Math.abs(toNum(getCell(row, "stt", "stt_paid")));
		const tds194s = Math.abs(toNum(getCell(row, "tds", "tds_194s", "tax_withheld")));
		sttPaidTotal += sttPaid;

		const fxSeries = fxMap[currency] || [];
		const buyFxRate =
			currency === "INR"
				? 1
				: buyDate
					? resolveRule115TtBuyRate(fxSeries, buyDate, fallbackFx).rate
					: fallbackFx;
		const sellFxRate =
			currency === "INR"
				? 1
				: sellDate
					? resolveRule115TtBuyRate(fxSeries, sellDate, fallbackFx).rate
					: buyFxRate;

		const buyValue = r2(qty * buyPriceFc * buyFxRate);
		const sellValue = r2(qty * sellPriceFc * sellFxRate);
		const segRaw = String(getCell(row, "segment", "product_type", "type", "asset_type") || "").toUpperCase();
		const isFno = /\b(FO|FNO|F&O|FUT|OPT|NFO|MCX)\b/.test(segRaw) || /(FUT|CE|PE)$/.test(symbol);
		const isIntraday = /INTRA|MIS/.test(segRaw) || (!isFno && !isCryptoBroker && Boolean(buyDate) && buyDate === sellDate);
		const holdingPeriodDays = sellDate && buyDate ? daysBetween(buyDate, sellDate) : 0;
		const ltcgCutoffDays = isForeignTx ? 730 : 365;
		const isLTCG = !isCryptoBroker && !isFno && !isIntraday && holdingPeriodDays > ltcgCutoffDays;
		const gainLoss = sellDate ? r2(sellValue - buyValue - expenses * sellFxRate) : 0;

		const assetCategory: UniversalAssetCategory = isCryptoBroker
			? "crypto_vda"
			: isForeignTx
				? "foreign_equity"
				: isFno
					? "fno"
					: isIntraday
						? "intraday"
						: params.category === "fund_house"
							? "mutual_fund"
							: "domestic_equity";

		const countryCode = isForeignTx ? countryIsoForCurrency(currency) : "IN";
		const isin = String(getCell(row, "isin", "isin_code", "isin_no") || "").trim() || undefined;

		if (sellDate) {
			if (isCryptoBroker) {
				vdaCount++;
				if (gainLoss > 0) vdaPositiveGain += gainLoss;
				else vdaDisallowedLoss += Math.abs(gainLoss);
				vdaTdsTotal += tds194s;
			} else if (gainLoss >= 0) {
				if (isLTCG) {
					totalLTCG += gainLoss;
					if (isForeignTx) foreignLTCG += gainLoss;
				} else {
					totalSTCG += gainLoss;
					if (isForeignTx) foreignSTCG += gainLoss;
				}
			} else if (isLTCG) {
				totalLTCL += Math.abs(gainLoss);
				if (isForeignTx) foreignLTCG += gainLoss;
			} else {
				totalSTCL += Math.abs(gainLoss);
				if (isForeignTx) foreignSTCG += gainLoss;
			}
		}

		transactions.push({
			id: `tx_${params.brokerId}_${r}`,
			scripName: symbol,
			isin,
			assetCategory,
			assetType: assetCategory,
			countryCode,
			currency,
			buyDate,
			sellDate,
			buyQuantity: qty,
			sellQuantity: sellDate ? qty : 0,
			buyPriceFc: r2(buyPriceFc),
			sellPriceFc: r2(sellPriceFc),
			buyFxRate,
			sellFxRate,
			buyValue,
			sellValue,
			expenses: r2(expenses * sellFxRate),
			sttPaid: r2(sttPaid),
			tds194s: r2(tds194s),
			gainLoss,
			gainType: isLTCG ? "LTCG" : "STCG",
			holdingPeriodDays,
		});

		if (isForeignTx) {
			const bucketKey = `${countryCode}:${symbol}`;
			const existing = faBuckets.get(bucketKey);
			const peakCandidate = Math.max(buyValue, sellValue);
			const closingCandidate = sellDate ? 0 : buyValue;
			if (existing) {
				existing.peakBalance = r2(existing.peakBalance + peakCandidate);
				existing.closingBalance = r2(existing.closingBalance + closingCandidate);
				existing.totalGrossIncome = r2(existing.totalGrossIncome + Math.max(0, sellValue));
				if (buyDate && (!existing.acquisitionDate || buyDate < existing.acquisitionDate)) {
					existing.acquisitionDate = buyDate;
				}
			} else {
				faBuckets.set(bucketKey, {
					countryCode,
					countryName: countryNameFor(countryCode),
					assetType: "equity",
					institutionName: `${params.brokerName} (${symbol})`,
					accountNumber: "",
					peakBalance: peakCandidate,
					closingBalance: closingCandidate,
					acquisitionDate: buyDate,
					totalGrossIncome: r2(Math.max(0, sellValue)),
					taxableIncome: r2(Math.max(0, gainLoss)),
				});
			}
		}
	}

	if (isCryptoBroker) {
		warnings.push("VDA / Crypto gains attract 30% flat tax u/s 115BBH (+4% cess) with zero loss set-off.");
	}

	const flatTax30Pct = r2(vdaPositiveGain * 0.3);
	const cess4Pct = r2(flatTax30Pct * 0.04);
	const foreignUsed = faBuckets.size > 0;

	return {
		engine_version: FINTEKPRO_UNIVERSAL_TAX_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs: {
			brokerId: params.brokerId,
			fileName: params.fileName,
			rowCount: matrix.length - headerRowIdx - 1,
		},
		formula:
			"INR_Gain = (SellFC * Rule115_TTBR(sell) - BuyFC * Rule115_TTBR(buy) - Expenses); LTCG > 730d (foreign) / > 365d (domestic listed); VDA s.115BBH = 30% * max(0, Gain)",
		steps: [
			`Parsed ${transactions.length} row(s) from ${params.brokerName} (${ext.toUpperCase()}).`,
			foreignUsed
				? `Extracted ${faBuckets.size} Schedule FA foreign equity entry(ies) (FX source: ${hasLiveFx ? "SANDBOX_LIVE" : "FALLBACK"}).`
				: "No foreign-currency holdings required Schedule FA extraction.",
		],
		transactions,
		summary: {
			totalSTCG: r2(totalSTCG),
			totalLTCG: r2(totalLTCG),
			totalSTCL: r2(totalSTCL),
			totalLTCL: r2(totalLTCL),
			netSTCG: r2(totalSTCG - totalSTCL),
			netLTCG: r2(totalLTCG - totalLTCL),
			totalTransactions: transactions.length,
			sttPaid: r2(sttPaidTotal),
		},
		foreignSummary: {
			foreignSTCG: r2(foreignSTCG),
			foreignLTCG: r2(foreignLTCG),
			currencies: Array.from(currenciesSeen),
			fxRateApplied: fallbackFx,
			fxSource: foreignUsed ? (hasLiveFx ? "SANDBOX_LIVE" : "FALLBACK") : "NOT_APPLICABLE",
			scheduleFaAssets: Array.from(faBuckets.values()),
		},
		vdaSummary: {
			tradeCount: vdaCount,
			taxableVdaGain: r2(vdaPositiveGain),
			disallowedLoss: r2(vdaDisallowedLoss),
			flatTax30Pct,
			cess4Pct,
			totalVdaTax: r2(flatTax30Pct + cess4Pct),
			totalTds194s: r2(vdaTdsTotal),
		},
		warnings,
	};
}

/**
 * Builds the canonical Sandbox v2 Tax P&L JSON workbook (`@entity: "workbook"`)
 * for `domestic`, `foreign`, `crypto`, `real_estate`, or `other` asset classes.
 *
 * Purpose: Replace legacy broken `/it/v1/...` payloads with official Sandbox v2 schema.
 * Inputs: assetClass, transactions.
 * Outputs: Sandbox JSON workbook object.
 * Edge cases: Converts ISO dates to UTC noon Unix milliseconds.
 */
export function buildSandboxTaxPnlWorkbook(
	assetClass: SandboxTaxPnlAssetClass,
	transactions: Array<{
		symbol?: string;
		isin?: string;
		buyDate: string;
		sellDate: string;
		buyPrice: number;
		sellPrice: number;
		quantity: number;
		brokerage?: number;
		exchangeFees?: number;
		currency?: string;
	}>,
): Record<string, unknown> {
	const toMs = (iso: string) => Date.parse(`${String(iso || "2025-04-01").slice(0, 10)}T12:00:00Z`);

	if (assetClass === "crypto") {
		return {
			"@entity": "workbook",
			name: "crypto_tradewise_settlement_workbook",
			sheets: [
				{
					"@entity": "sheet",
					name: "crypto_sheet",
					blocks: [
						{
							"@entity": "table",
							name: "crypto_tradewise_settlement_table",
							header: [
								"symbol",
								"buy_trade_id",
								"buy_date",
								"buy_price",
								"sell_trade_id",
								"sell_date",
								"sell_price",
								"quantity",
								"tds",
							],
							rows: transactions.map((t, i) => [
								(t.symbol || `VDA${i + 1}`).toUpperCase(),
								`BUY-${i + 1}`,
								toMs(t.buyDate),
								t.buyPrice,
								`SELL-${i + 1}`,
								toMs(t.sellDate),
								t.sellPrice,
								t.quantity,
								0,
							]),
						},
					],
				},
			],
		};
	}

	return {
		"@entity": "workbook",
		name: "tradewise_settlement_workbook",
		sheets: [
			{
				"@entity": "sheet",
				name: "stock_sheet",
				blocks: [
					{
						"@entity": "table",
						name: "stock_tradewise_settlement_table",
						header: [
							"isin",
							"symbol",
							"is_listed",
							"quantity",
							"buy_trade_id",
							"buy_date",
							"buy_price",
							"sell_trade_id",
							"sell_date",
							"sell_price",
							"currency",
							"transfer_expenses",
							"nature_of_settlement",
							"product_type",
						],
						rows: transactions.map((t, i) => [
							t.isin || null,
							(t.symbol || `SEC${i + 1}`).toUpperCase(),
							true,
							t.quantity,
							`BUY-${i + 1}`,
							toMs(t.buyDate),
							t.buyPrice,
							`SELL-${i + 1}`,
							toMs(t.sellDate),
							t.sellPrice,
							(t.currency || (assetClass === "foreign" ? "USD" : "INR")).toUpperCase(),
							(t.brokerage || 0) + (t.exchangeFees || 0),
							"trade",
							"delivery",
						]),
					},
				],
			},
		],
	};
}

/**
 * Parses a completed Sandbox v2 Tax P&L result workbook into STCG/LTCG/Net P&L totals.
 *
 * Purpose: Convert raw Sandbox S3 result JSON into a uniform API summary.
 * Inputs: raw - JSON payload from Sandbox inline response or S3 download.
 * Outputs: `{ engine_version, calculation_timestamp, totals }`.
 * Edge cases: Handles missing sheets/blocks gracefully with zeroed totals.
 */
export function parseSandboxTaxPnlWorkbook(raw: unknown) {
	const root = raw as Record<string, any> | null;
	const sheets: any[] = Array.isArray(root?.data?.sheets)
		? root!.data.sheets
		: Array.isArray(root?.sheets)
			? root!.sheets
			: [];

	let stcgInr = 0;
	let ltcgInr = 0;
	let totalNetRealizedPnlInr = 0;
	let settlementCount = 0;
	let grossDividendInr = 0;
	let dividendTaxWithheldInr = 0;

	for (const sheet of sheets) {
		const blocks: any[] = Array.isArray(sheet?.blocks) ? sheet.blocks : [];
		for (const block of blocks) {
			const name = String(block?.name || "").toLowerCase();
			const header: string[] = Array.isArray(block?.header)
				? block.header.map((h: unknown) => String(h).trim().toLowerCase())
				: [];
			const rows: unknown[][] = Array.isArray(block?.rows) ? block.rows : [];
			const get = (row: unknown[], ...keys: string[]) => {
				for (const k of keys) {
					const idx = header.indexOf(k);
					if (idx >= 0) return row[idx];
				}
				return undefined;
			};
			if (name.includes("dividend")) {
				for (const row of rows) {
					if (!Array.isArray(row)) continue;
					grossDividendInr += toNum(get(row, "dividend_amount_inr"));
					dividendTaxWithheldInr += toNum(get(row, "tax_withheld_inr"));
				}
			} else if (name.includes("tax_pnl") || name.includes("pnl")) {
				for (const row of rows) {
					if (!Array.isArray(row)) continue;
					settlementCount++;
					const pnl = toNum(get(row, "taxable_pnl_inr", "net_realized_pnl_inr", "realized_pnl_inr"));
					const holding = toNum(get(row, "holding_period"));
					const ccy = String(get(row, "currency") || "INR").toUpperCase();
					if (holding > (ccy === "INR" ? 365 : 730)) ltcgInr += pnl;
					else stcgInr += pnl;
					totalNetRealizedPnlInr += pnl;
				}
			}
		}
	}

	return {
		engine_version: FINTEKPRO_UNIVERSAL_TAX_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		totals: {
			settlementCount,
			stcgInr: r2(stcgInr),
			ltcgInr: r2(ltcgInr),
			totalNetRealizedPnlInr: r2(totalNetRealizedPnlInr),
			grossDividendInr: r2(grossDividendInr),
			dividendTaxWithheldInr: r2(dividendTaxWithheldInr),
		},
	};
}
