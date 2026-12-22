/**
 * Browser-Safe Full-Population Ingestion Parsers for CA Portal
 *
 * Pure deterministic TypeScript parsers (zero Node/DB imports) supporting:
 * 1. Official GSTN GSTR-2B JSON (`data.docdata.b2b` or flat array)
 * 2. Purchase Register CSV (Tally / Zoho Books / Excel exports)
 * 3. TallyPrime XML Vouchers (with § 40A(3) cash expense > ₹10,000 detector)
 * 4. Income Tax Portal AIS/TIS JSON summary extractor
 */

export const CA_INGESTION_VERSION = "CA_INGEST_V1.0";

export interface ParsedPurchaseInvoice {
	supplierGstin: string;
	supplierName: string;
	invoiceNumber: string;
	invoiceDate: string;
	taxableValue: number;
	igst: number;
	cgst: number;
	sgst: number;
	totalTax: number;
}

export interface ParsedGstr2bInvoice extends ParsedPurchaseInvoice {
	filingDate: string;
	itcEligibility: "Y" | "N";
}

function toNum(val: unknown): number {
	if (typeof val === "number") return Number.isFinite(val) ? val : 0;
	const cleaned = String(val ?? "").replace(/[₹,\s]/g, "");
	const parsed = Number.parseFloat(cleaned);
	return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Parses official GSTN GSTR-2B JSON or a flat array of invoice objects.
 */
export function parseGstr2bJson(rawInput: string | Record<string, unknown>): {
	invoices: ParsedGstr2bInvoice[];
	returnPeriod?: string;
	supplierCount: number;
	totalTaxInr: number;
	engine_version: string;
} {
	const data: any =
		typeof rawInput === "string" ? JSON.parse(rawInput) : rawInput;
	const invoices: ParsedGstr2bInvoice[] = [];
	const suppliers = new Set<string>();

	const root = data?.data || data;
	const returnPeriod = root?.rtnprd || data?.rtnprd || undefined;
	const b2b = root?.docdata?.b2b || data?.docdata?.b2b;

	if (Array.isArray(b2b)) {
		for (const supplier of b2b) {
			const ctin = String(supplier?.ctin || "").trim().toUpperCase();
			const trdnm = String(supplier?.trdnm || ctin || "Supplier").trim();
			const supfildt = String(supplier?.supfildt || "").trim();
			if (ctin) suppliers.add(ctin);

			const invList = Array.isArray(supplier?.inv) ? supplier.inv : [];
			for (const inv of invList) {
				const igst = toNum(inv?.igst);
				const cgst = toNum(inv?.cgst);
				const sgst = toNum(inv?.sgst);
				const totalTax = Number((igst + cgst + sgst).toFixed(2));
				invoices.push({
					supplierGstin: ctin,
					supplierName: trdnm,
					invoiceNumber: String(inv?.inum || "").trim(),
					invoiceDate: String(inv?.dt || "").trim(),
					taxableValue: toNum(inv?.txval ?? inv?.val),
					igst,
					cgst,
					sgst,
					totalTax,
					filingDate: String(inv?.supfildt || supfildt || "").trim(),
					itcEligibility:
						String(inv?.itcavl || "Y").toUpperCase() === "N" ? "N" : "Y",
				});
			}
		}
	} else if (Array.isArray(data)) {
		for (const r of data) {
			const ctin = String(r?.supplierGstin || r?.gstin || "").trim().toUpperCase();
			if (ctin) suppliers.add(ctin);
			const igst = toNum(r?.igst);
			const cgst = toNum(r?.cgst);
			const sgst = toNum(r?.sgst);
			const totalTax = toNum(r?.totalTax) || Number((igst + cgst + sgst).toFixed(2));
			invoices.push({
				supplierGstin: ctin,
				supplierName: String(r?.supplierName || r?.supplier || ctin).trim(),
				invoiceNumber: String(r?.invoiceNumber || r?.inum || "").trim(),
				invoiceDate: String(r?.invoiceDate || r?.dt || "").trim(),
				taxableValue: toNum(r?.taxableValue ?? r?.txval),
				igst,
				cgst,
				sgst,
				totalTax,
				filingDate: String(r?.filingDate || "").trim(),
				itcEligibility:
					String(r?.itcEligibility || "Y").toUpperCase() === "N" ? "N" : "Y",
			});
		}
	}

	const totalTaxInr = Number(
		invoices.reduce((sum, i) => sum + i.totalTax, 0).toFixed(2),
	);

	return {
		invoices,
		returnPeriod,
		supplierCount: suppliers.size,
		totalTaxInr,
		engine_version: CA_INGESTION_VERSION,
	};
}

function splitCsvLine(line: string): string[] {
	const out: string[] = [];
	let cur = "";
	let inQuotes = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === '"') {
			if (inQuotes && line[i + 1] === '"') {
				cur += '"';
				i++;
			} else {
				inQuotes = !inQuotes;
			}
		} else if (ch === "," && !inQuotes) {
			out.push(cur.trim());
			cur = "";
		} else {
			cur += ch;
		}
	}
	out.push(cur.trim());
	return out;
}

/**
 * Parses Purchase Register CSV exports (Tally / Zoho Books / Excel) with quoted cells.
 */
export function parsePurchaseRegisterCsv(csvText: string): {
	invoices: ParsedPurchaseInvoice[];
	rowCount: number;
	totalTaxInr: number;
	engine_version: string;
} {
	const lines = (csvText || "")
		.replace(/\r\n/g, "\n")
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);

	if (lines.length < 2) {
		return {
			invoices: [],
			rowCount: 0,
			totalTaxInr: 0,
			engine_version: CA_INGESTION_VERSION,
		};
	}

	const headers = splitCsvLine(lines[0]).map((h) =>
		h.toLowerCase().replace(/[^a-z0-9]/g, "_"),
	);
	const findIdx = (candidates: string[]) =>
		headers.findIndex((h) => candidates.some((c) => h.includes(c)));

	const gstinIdx = findIdx(["gstin", "ctin"]);
	const nameIdx = headers.findIndex(
		(h) =>
			!h.includes("gstin") &&
			!h.includes("ctin") &&
			["supplier", "party", "vendor", "name"].some((c) => h.includes(c)),
	);
	const invIdx = findIdx(["invoice_no", "invoiceno", "bill_no", "inum", "invoice_number"]);
	const dateIdx = findIdx(["date"]);
	const taxableIdx = findIdx(["taxable", "txval"]);
	const igstIdx = findIdx(["igst"]);
	const cgstIdx = findIdx(["cgst"]);
	const sgstIdx = findIdx(["sgst"]);
	const totalTaxIdx = findIdx(["total_tax", "totaltax", "tax_amount"]);

	const invoices: ParsedPurchaseInvoice[] = [];
	for (let r = 1; r < lines.length; r++) {
		const cols = splitCsvLine(lines[r]);
		const igst = igstIdx >= 0 ? toNum(cols[igstIdx]) : 0;
		const cgst = cgstIdx >= 0 ? toNum(cols[cgstIdx]) : 0;
		const sgst = sgstIdx >= 0 ? toNum(cols[sgstIdx]) : 0;
		const explicitTotal = totalTaxIdx >= 0 ? toNum(cols[totalTaxIdx]) : 0;
		const totalTax =
			explicitTotal > 0 ? explicitTotal : Number((igst + cgst + sgst).toFixed(2));

		const supplierGstin =
			gstinIdx >= 0 ? String(cols[gstinIdx] || "").toUpperCase() : "";
		const invoiceNumber = invIdx >= 0 ? String(cols[invIdx] || "") : "";
		if (!supplierGstin && !invoiceNumber) continue;

		invoices.push({
			supplierGstin,
			supplierName:
				nameIdx >= 0 ? String(cols[nameIdx] || supplierGstin) : supplierGstin,
			invoiceNumber,
			invoiceDate: dateIdx >= 0 ? String(cols[dateIdx] || "") : "",
			taxableValue: taxableIdx >= 0 ? toNum(cols[taxableIdx]) : 0,
			igst,
			cgst,
			sgst,
			totalTax,
		});
	}

	const totalTaxInr = Number(
		invoices.reduce((sum, i) => sum + i.totalTax, 0).toFixed(2),
	);
	return {
		invoices,
		rowCount: invoices.length,
		totalTaxInr,
		engine_version: CA_INGESTION_VERSION,
	};
}

function xmlTag(block: string, tag: string): string {
	const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i");
	const m = re.exec(block);
	return m ? m[1].trim() : "";
}

export interface ParsedTallyVoucher {
	voucherType: string;
	voucherNumber: string;
	date: string;
	partyName: string;
	partyGstin: string;
	amount: number;
	paymentMode: "CASH" | "BANK_OR_OTHER";
	flag40A3CashViolation: boolean;
}

/**
 * Parses TallyPrime XML voucher exports and flags potential § 40A(3) cash expenses > ₹10,000.
 */
export function parseTallyXmlVouchers(xmlText: string): {
	vouchers: ParsedTallyVoucher[];
	purchaseInvoices: ParsedPurchaseInvoice[];
	cash40A3Alerts: ParsedTallyVoucher[];
	totalAmountInr: number;
	engine_version: string;
} {
	const voucherBlocks =
		(xmlText || "").match(/<VOUCHER\b[\s\S]*?<\/VOUCHER>/gi) || [];
	const vouchers: ParsedTallyVoucher[] = [];
	const purchaseInvoices: ParsedPurchaseInvoice[] = [];

	for (const block of voucherBlocks) {
		const voucherType = xmlTag(block, "VOUCHERTYPENAME") || "Voucher";
		const voucherNumber =
			xmlTag(block, "VOUCHERNUMBER") || xmlTag(block, "REFERENCE");
		const date = xmlTag(block, "DATE");
		const partyName = xmlTag(block, "PARTYLEDGERNAME") || "Party";
		const partyGstin = xmlTag(block, "PARTYGSTIN").toUpperCase();
		const amount = Math.abs(toNum(xmlTag(block, "AMOUNT")));

		const isCash = /\bCASH\b/i.test(block) && !/\bNEFT|RTGS|CHEQUE|UPI\b/i.test(block);
		const isExpenseOrPayment = /PAYMENT|EXPENSE|PURCHASE/i.test(voucherType);
		const flag40A3CashViolation =
			isCash && isExpenseOrPayment && amount > 10_000;

		const v: ParsedTallyVoucher = {
			voucherType,
			voucherNumber,
			date,
			partyName,
			partyGstin,
			amount,
			paymentMode: isCash ? "CASH" : "BANK_OR_OTHER",
			flag40A3CashViolation,
		};
		vouchers.push(v);

		if (/PURCHASE/i.test(voucherType) && partyGstin) {
			const igst = Math.abs(toNum(xmlTag(block, "IGSTAMOUNT")));
			const cgst = Math.abs(toNum(xmlTag(block, "CGSTAMOUNT")));
			const sgst = Math.abs(toNum(xmlTag(block, "SGSTAMOUNT")));
			const totalTax = Number((igst + cgst + sgst).toFixed(2));
			purchaseInvoices.push({
				supplierGstin: partyGstin,
				supplierName: partyName,
				invoiceNumber: voucherNumber,
				invoiceDate: date,
				taxableValue: Math.max(0, amount - totalTax),
				igst,
				cgst,
				sgst,
				totalTax,
			});
		}
	}

	const cash40A3Alerts = vouchers.filter((v) => v.flag40A3CashViolation);
	const totalAmountInr = Number(
		vouchers.reduce((s, v) => s + v.amount, 0).toFixed(2),
	);

	return {
		vouchers,
		purchaseInvoices,
		cash40A3Alerts,
		totalAmountInr,
		engine_version: CA_INGESTION_VERSION,
	};
}

/**
 * Extracts summary figures from Income Tax Department AIS/TIS JSON files.
 */
export function parseAisTisJson(rawInput: string | Record<string, unknown>): {
	aisData: {
		reportedStcg: number;
		reportedLtcg: number;
		reportedDividendIncome: number;
		reportedSavingsInterest: number;
		reportedFdInterest: number;
	};
	form26asData: {
		totalTdsClaimed: number;
	};
	detectedEntriesCount: number;
	engine_version: string;
} {
	const data: any =
		typeof rawInput === "string" ? JSON.parse(rawInput) : rawInput;

	let reportedStcg = toNum(data?.reportedStcg ?? data?.stcg);
	let reportedLtcg = toNum(data?.reportedLtcg ?? data?.ltcg);
	let reportedDividendIncome = toNum(
		data?.reportedDividendIncome ?? data?.dividend,
	);
	let reportedSavingsInterest = toNum(
		data?.reportedSavingsInterest ?? data?.savingsInterest,
	);
	let reportedFdInterest = toNum(data?.reportedFdInterest ?? data?.fdInterest);
	let totalTdsClaimed = toNum(data?.totalTdsClaimed ?? data?.tdsTotal);
	let detectedEntriesCount = 0;

	const categories =
		data?.AIS?.categories || data?.TIS?.categories || data?.categories;
	if (Array.isArray(categories)) {
		for (const cat of categories) {
			const code = String(cat?.code || cat?.infoCategory || "").toUpperCase();
			const amt = toNum(cat?.derivedValue ?? cat?.reportedValue ?? cat?.amount);
			detectedEntriesCount++;
			if (code.includes("STCG") || code === "SFT-017-ST") reportedStcg += amt;
			else if (code.includes("LTCG") || code === "SFT-017-LT")
				reportedLtcg += amt;
			else if (code.includes("DIV") || code === "SFT-015")
				reportedDividendIncome += amt;
			else if (code.includes("SAV") || code === "SFT-016-SB")
				reportedSavingsInterest += amt;
			else if (code.includes("INT") || code === "SFT-016")
				reportedFdInterest += amt;
			else if (code.includes("TDS")) totalTdsClaimed += amt;
		}
	}

	return {
		aisData: {
			reportedStcg: Math.round(reportedStcg),
			reportedLtcg: Math.round(reportedLtcg),
			reportedDividendIncome: Math.round(reportedDividendIncome),
			reportedSavingsInterest: Math.round(reportedSavingsInterest),
			reportedFdInterest: Math.round(reportedFdInterest),
		},
		form26asData: {
			totalTdsClaimed: Math.round(totalTdsClaimed),
		},
		detectedEntriesCount,
		engine_version: CA_INGESTION_VERSION,
	};
}
