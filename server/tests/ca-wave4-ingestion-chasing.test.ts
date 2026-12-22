/**
 * @file ca-wave4-ingestion-chasing.test.ts
 * @description Wave 4 tests for GSTR-2B JSON, Purchase Register CSV, TallyPrime XML
 * (§ 40A(3) cash alerts), AIS/TIS JSON extractors, and white-label PBC escalation messages.
 */

import { describe, it, expect } from "vitest";
import {
	parseGstr2bJson,
	parsePurchaseRegisterCsv,
	parseTallyXmlVouchers,
	parseAisTisJson,
} from "@shared/ca-ingestion-parsers";
import { buildPbcChaseMessage } from "../services/ca-client-chasing-service";

describe("CA Wave 4 — Full-Population Ingestion Parsers", () => {
	it("parses official nested GSTN GSTR-2B JSON structure", () => {
		const raw = {
			data: {
				rtnprd: "112026",
				docdata: {
					b2b: [
						{
							ctin: "27AABCU9603R1ZM",
							trdnm: "Cloud Tech Pvt Ltd",
							supfildt: "11-12-2026",
							inv: [
								{
									inum: "INV-9001",
									dt: "05-11-2026",
									txval: 100000,
									igst: 18000,
									cgst: 0,
									sgst: 0,
									itcavl: "Y",
								},
							],
						},
					],
				},
			},
		};
		const parsed = parseGstr2bJson(raw);
		expect(parsed.returnPeriod).toBe("112026");
		expect(parsed.supplierCount).toBe(1);
		expect(parsed.invoices.length).toBe(1);
		expect(parsed.invoices[0].totalTax).toBe(18000);
		expect(parsed.totalTaxInr).toBe(18000);
	});

	it("parses quoted Purchase Register CSV exports", () => {
		const csv = [
			'Supplier GSTIN,Party Name,Invoice No,Invoice Date,Taxable Value,IGST,CGST,SGST',
			'27AABCU9603R1ZM,"Cloud Tech, India Pvt Ltd",INV-9001,05-11-2026,"1,00,000",18000,0,0',
			'29AABCS5544K1ZZ,"Apex Supplies",INV-9002,12-11-2026,50000,0,4500,4500',
		].join("\n");
		const parsed = parsePurchaseRegisterCsv(csv);
		expect(parsed.rowCount).toBe(2);
		expect(parsed.invoices[0].supplierName).toBe("Cloud Tech, India Pvt Ltd");
		expect(parsed.totalTaxInr).toBe(27000);
	});

	it("parses TallyPrime XML vouchers and flags § 40A(3) cash expenses > ₹10,000", () => {
		const xml = `
			<ENVELOPE>
				<VOUCHER VCHTYPE="Payment">
					<VOUCHERTYPENAME>Payment</VOUCHERTYPENAME>
					<VOUCHERNUMBER>PMT-01</VOUCHERNUMBER>
					<DATE>20261015</DATE>
					<PARTYLEDGERNAME>Office Petty Cash</PARTYLEDGERNAME>
					<AMOUNT>-15000</AMOUNT>
					<LEDGERNAME>Cash</LEDGERNAME>
				</VOUCHER>
				<VOUCHER VCHTYPE="Purchase">
					<VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME>
					<VOUCHERNUMBER>PUR-88</VOUCHERNUMBER>
					<DATE>20261018</DATE>
					<PARTYLEDGERNAME>Vendor Corp</PARTYLEDGERNAME>
					<PARTYGSTIN>27AABCU9603R1ZM</PARTYGSTIN>
					<AMOUNT>118000</AMOUNT>
					<IGSTAMOUNT>18000</IGSTAMOUNT>
					<LEDGERNAME>Bank NEFT</LEDGERNAME>
				</VOUCHER>
			</ENVELOPE>
		`;
		const parsed = parseTallyXmlVouchers(xml);
		expect(parsed.vouchers.length).toBe(2);
		expect(parsed.cash40A3Alerts.length).toBe(1);
		expect(parsed.cash40A3Alerts[0].voucherNumber).toBe("PMT-01");
		expect(parsed.purchaseInvoices.length).toBe(1);
		expect(parsed.purchaseInvoices[0].totalTax).toBe(18000);
	});

	it("extracts AIS/TIS category totals and TDS credits", () => {
		const raw = {
			AIS: {
				categories: [
					{ code: "SFT-017-ST", derivedValue: 120000 },
					{ code: "SFT-017-LT", derivedValue: 350000 },
					{ code: "SFT-015-DIV", derivedValue: 25000 },
					{ code: "SFT-016-SB", derivedValue: 8000 },
					{ code: "TDS-192", derivedValue: 95000 },
				],
			},
		};
		const parsed = parseAisTisJson(raw);
		expect(parsed.detectedEntriesCount).toBe(5);
		expect(parsed.aisData.reportedStcg).toBe(120000);
		expect(parsed.aisData.reportedLtcg).toBe(350000);
		expect(parsed.aisData.reportedDividendIncome).toBe(25000);
		expect(parsed.aisData.reportedSavingsInterest).toBe(8000);
		expect(parsed.form26asData.totalTdsClaimed).toBe(95000);
	});
});

describe("CA Wave 4 — White-Label PBC Escalation Messaging", () => {
	it("builds branded escalation reminders and WhatsApp deep link across L0–L3", () => {
		const msg = buildPbcChaseMessage({
			firmDisplayName: "Mohanty & Associates CA",
			clientName: "Ananya Rao",
			clientMobile: "+91 98765 43210",
			assessmentOrFy: "AY 2026-27",
			pendingDocs: ["Form 16", "AIS JSON"],
			dueDate: "2026-07-15",
			escalationLevel: 3,
		});
		expect(msg.escalationLabel).toBe("Final Statutory Escalation (L3)");
		expect(msg.subject).toContain("Mohanty & Associates CA");
		expect(msg.emailBody).toContain("234F");
		expect(msg.whatsAppUrl).toContain("phone=919876543210");
		expect(msg.whatsAppText).toContain("Form 16");
	});
});
