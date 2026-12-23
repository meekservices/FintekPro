import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import {
	CA_BROKER_IMPORT_ENGINE_VERSION,
	parseCartaCsv,
	parseEtradeGlExpandedXlsx,
	parseIndmoneyAlpacaCsv,
} from "../core/ca-broker-import-engine";
import {
	buildOrganizerDocs,
	buildRolloverDraft,
	generateTaxMemoryAlerts,
} from "../core/ca-carry-forward-engine";
import {
	CA_THREE_WAY_RECON_ENGINE_VERSION,
	extractBucketsFromAisJson,
	runThreeWayReconciliation,
} from "../core/ca-three-way-reconciliation-engine";

describe("Tax Memory P2 — Broker Importers", () => {
	it("parses E*TRADE G&L Expanded .xlsx and flags US Long vs Indian ST conflict", async () => {
		const buildSheetXml = (rows: Array<Array<string | number>>) => {
			const cols = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
			const rowXml = rows
				.map((cells, rIdx) => {
					const cXml = cells
						.map((val, cIdx) => {
							const ref = `${cols[cIdx]}${rIdx + 1}`;
							if (typeof val === "number") {
								return `<c r="${ref}"><v>${val}</v></c>`;
							}
							return `<c r="${ref}" t="inlineStr"><is><t>${val}</t></is></c>`;
						})
						.join("");
					return `<row r="${rIdx + 1}">${cXml}</row>`;
				})
				.join("");
			return `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${rowXml}</sheetData></worksheet>`;
		};

		const sheetXml = buildSheetXml([
			[
				"Record Type",
				"Symbol",
				"Plan Type",
				"Quantity",
				"Date Acquired",
				"Date Sold",
				"Adjusted Cost Basis",
				"Total Proceeds",
				"Term",
				"Grant Number",
			],
			["Sell", "PANW", "RS", 14, "05/01/2024", "02/26/2026", 2036.23, 2100, "Long", "G-101"],
			["Sell", "PANW", "RS", 10, "12/20/2023", "03/03/2026", 1543.05, 1543.1, "Long", "G-100"],
			["Summary", "", "", 24, "", "", 3579.28, 3643.1, "", ""],
		]);

		const buffer = Buffer.from(
			zipSync({ "xl/worksheets/sheet1.xml": strToU8(sheetXml) }),
		);
		const parsed = await parseEtradeGlExpandedXlsx(buffer, 90);

		expect(parsed.engine_version).toBe(CA_BROKER_IMPORT_ENGINE_VERSION);
		expect(parsed.summary.totalLots).toBe(2);
		expect(parsed.summary.totalDisposals).toBe(2);
		expect(parsed.summary.indiaShortTermDisposals).toBe(1);
		expect(parsed.summary.indiaLongTermDisposals).toBe(1);
		expect(parsed.summary.usVsIndiaTermConflicts).toBe(1);
		expect(parsed.lots[0].disposal?.indiaTerm).toBe("ST");
		expect(parsed.lots[1].disposal?.indiaTerm).toBe("LT");
	});

	it("parses INDmoney/Alpaca fractional CSV and Carta unlisted CSV", () => {
		const alpacaCsv = [
			"symbol,side,qty,trade_date,price_usd,order_id",
			"AVGO,BUY,0.693449868,2025-12-11,346.10,ORD-1",
		].join("\n");
		const alpaca = parseIndmoneyAlpacaCsv(alpacaCsv, 89.47);
		expect(alpaca.lots).toHaveLength(1);
		expect(alpaca.lots[0].qtyAcquired).toBeCloseTo(0.693449868, 9);
		expect(alpaca.lots[0].assetClass).toBe("PURCHASE");

		const cartaCsv = [
			"issuer,certificate_id,grant_id,quantity,issue_date,exercise_price",
			"Nexthop Systems Inc.,CA-297,ES-212,15000,2025-12-19,1.73",
		].join("\n");
		const carta = parseCartaCsv(cartaCsv, 89.92);
		expect(carta.lots).toHaveLength(1);
		expect(carta.lots[0].assetClass).toBe("UNLISTED_PRIVATE");
		expect(carta.lots[0].lotRef).toBe("CA-297");
		expect(carta.lots[0].grantId).toBe("ES-212");
	});
});

describe("Tax Memory P2 — Alerts, Rollover Preview & PBC Organizer", () => {
	it("emits LT-conversion, unlisted-flag, surcharge-cliff, and deadline alerts", () => {
		const res = generateTaxMemoryAlerts({
			openLots: [
				{
					id: "l1",
					symbol: "PANW",
					assetClass: "ESPP",
					qtyOpen: 50,
					indiaLongTermDate: "2027-03-01",
				},
				{
					id: "l2",
					symbol: "NEXTHOP",
					assetClass: "UNLISTED_PRIVATE",
					qtyOpen: 15000,
					indiaLongTermDate: "2027-12-20",
				},
			],
			openItems: [
				{
					id: "i1",
					category: "ADVANCE_TAX",
					title: "Advance Tax Top-Up",
					dueDate: "2027-03-15",
					priority: "CRITICAL",
					status: "OPEN",
				},
			],
			asOfDate: "2027-02-01",
			projectedIncomeInr: 9_800_000,
		});

		const codes = res.result.map((a) => a.code);
		expect(codes).toContain("LOT_TURNING_LT_SOON");
		expect(codes).toContain("UNLISTED_SHARES_DISCLOSURE");
		expect(codes).toContain("SURCHARGE_CLIFF_PROXIMITY");
		expect(codes).toContain("DEADLINE_APPROACHING");
	});

	it("builds rollover diff preview and tailored PBC organizer docs", () => {
		const rollover = buildRolloverDraft({
			priorSnapshot: { calendarYear: 2025, assessmentYear: "2026-27" },
			lots: [
				{
					id: "l1",
					symbol: "PANW",
					assetClass: "RSU",
					custodianName: "E*TRADE",
					qtyOpen: 446,
					acquisitionDate: "2022-01-03",
					indiaLongTermDate: "2024-01-04",
					acquisitionCostInr: 5529794,
					status: "OPEN",
				},
				{
					id: "l2",
					symbol: "PANW",
					assetClass: "RSU",
					custodianName: "E*TRADE",
					qtyOpen: 0,
					acquisitionDate: "2022-12-20",
					indiaLongTermDate: "2024-12-21",
					acquisitionCostInr: 292557,
					status: "CLOSED",
				},
			],
			items: [
				{
					id: "i1",
					category: "EXEMPTION_54F_86",
					title: "House Plan",
					dueDate: "2027-07-31",
					amountInr: 20000000,
					priority: "HIGH",
					status: "OPEN",
				},
			],
			targetTaxYear: "AY 2027-28",
		});

		expect(rollover.result.carriedOpenLots).toHaveLength(1);
		expect(rollover.result.closedLotsExcludedCount).toBe(1);
		expect(rollover.result.openCarryForwardItems).toHaveLength(1);

		const org = buildOrganizerDocs({
			lots: [
				{ assetClass: "RSU", custodianName: "E*TRADE", qtyOpen: 446 },
				{ assetClass: "UNLISTED_PRIVATE", custodianName: "Carta", qtyOpen: 15000 },
			],
			items: [{ category: "EXEMPTION_54F_86", status: "OPEN" }],
			targetTaxYear: "AY 2027-28",
		});
		const docIds = org.result.map((d) => d.docId);
		expect(docIds).toContain("etrade_gl");
		expect(docIds).toContain("carta_holdings");
		expect(docIds).toContain("house_54f_docs");
	});
});

describe("AIS / TIS / Form 26AS — 3-Way Reconciliation Engine", () => {
	it("extracts buckets from AIS JSON and flags omissions + LRS Schedule FA + TDS-without-income", () => {
		const buckets = extractBucketsFromAisJson({
			tisData: [
				{ informationCode: "SFT-015-DIVIDEND", derivedValue: 74262 },
				{ informationCode: "SFT-016-SAVINGS", derivedValue: 28319 },
				{ informationCode: "TDS-194A-DEPOSIT", derivedValue: 186093 },
				{ informationCode: "TCS-206C-LRS-REMITTANCE", derivedValue: 2385584 },
			],
		});

		const report = runThreeWayReconciliation({
			assessmentYear: "2026-27",
			aisTis: buckets,
			form26As: { tdsTotal: 2044818, tcsTotal: 288860 },
			booksReported: {
				domesticDividends: 0,
				savingsInterest: 0,
				fdRdNcdInterest: 0,
				tdsTotal: 2044818,
				tcsTotal: 288860,
			},
		});

		expect(report.engine_version).toBe(CA_THREE_WAY_RECON_ENGINE_VERSION);
		expect(report.overallStatus).toBe("HIGH_RISK_MISMATCH");
		expect(report.summary.omissionAlertsCount).toBe(3);
		expect(report.summary.lrsScheduleFaTriggered).toBe(true);
		expect(report.summary.tdsWithoutIncomeAlert).toBe(true);
	});

	it("returns RECONCILED when books match AIS and Form 26AS", () => {
		const report = runThreeWayReconciliation({
			assessmentYear: "2026-27",
			aisTis: { salary: 9214639, domesticDividends: 74262, savingsInterest: 28319 },
			form26As: { salary: 9214639, tdsTotal: 2044818 },
			booksReported: {
				salary: 9214639,
				domesticDividends: 74262,
				savingsInterest: 28319,
				tdsTotal: 2044818,
			},
		});
		expect(report.overallStatus).toBe("RECONCILED");
		expect(report.summary.omissionAlertsCount).toBe(0);
	});
});
