import { describe, expect, it } from "vitest";
import {
	FINTEKPRO_UNIVERSAL_TAX_ENGINE_VERSION,
	buildSandboxTaxPnlWorkbook,
	isAllowedSandboxArtifactUrl,
	parseFrankfurterInrPayload,
	parseSandboxForexRateWorkbook,
	parseSandboxTaxPnlWorkbook,
	parseUniversalBrokerStatement,
	resolveRule115TtBuyRate,
} from "../core/universal-broker-fx-engine";

describe("FintekPro Universal Broker, Rule 115 Forex & VDA Engine", () => {
	const forexRaw = {
		data: {
			sheets: [
				{
					name: "forex_rate_sheet",
					blocks: [
						{
							name: "forex_rate_table",
							header: ["currency_code", "rate_date", "tt_buy_rate", "tt_sell_rate", "rate"],
							rows: [
								["USD", Date.parse("2024-12-31T18:29:59.999Z"), 85.1, 85.9, 85.5],
								["USD", Date.parse("2025-05-30T18:29:59.999Z"), 84.8, 85.6, 85.2],
							],
						},
					],
				},
			],
		},
	};

	it("enforces SSRF allowlist strictly on HTTPS sandbox.co.in and amazonaws.com", () => {
		expect(isAllowedSandboxArtifactUrl("https://sandbox-results.s3.ap-south-1.amazonaws.com/x.json")).toBe(true);
		expect(isAllowedSandboxArtifactUrl("https://api.sandbox.co.in/files/x")).toBe(true);
		expect(isAllowedSandboxArtifactUrl("http://sandbox.co.in/insecure")).toBe(false);
		expect(isAllowedSandboxArtifactUrl("https://169.254.169.254/latest")).toBe(false);
		expect(isAllowedSandboxArtifactUrl("https://sandbox.co.in.evil.com/x")).toBe(false);
	});

	it("parses Foreign US equity CSV with Rule 115 FX and extracts Schedule FA entries", () => {
		const fx = parseSandboxForexRateWorkbook(forexRaw);
		const q = resolveRule115TtBuyRate(fx.USD, "2025-06-15", 86.5);
		expect(q.rate).toBe(84.8);

		const csv = [
			"Symbol,Quantity,Buy Date,Buy Price,Sell Date,Sell Price,Currency",
			"AAPL,10,2025-01-15,200,2025-06-15,250,USD",
			"MSFT,5,2025-01-20,400,,,USD",
		].join("\n");
		const parsed = parseUniversalBrokerStatement({
			buffer: Buffer.from(csv, "utf8"),
			fileName: "schwab_gains.csv",
			brokerId: "schwab_us",
			brokerName: "Charles Schwab",
			category: "us_stocks",
			fxRatesByCurrency: fx,
			fallbackFxRate: 86.5,
		});

		expect(parsed.engine_version).toBe(FINTEKPRO_UNIVERSAL_TAX_ENGINE_VERSION);
		expect(parsed.transactions).toHaveLength(2);
		expect(parsed.foreignSummary.fxSource).toBe("SANDBOX_LIVE");
		expect(parsed.foreignSummary.scheduleFaAssets).toHaveLength(2);
		expect(parsed.transactions[0].buyFxRate).toBe(85.1);
		expect(parsed.transactions[0].sellFxRate).toBe(84.8);
	});

	it("parses domestic Indian F&O/equity CSV and Crypto VDA s.115BBH CSV", () => {
		const domCsv = [
			"Symbol,Buy Date,Sell Date,Qty,Buy Price,Sell Price",
			"HDFCBANK,2023-01-01,2025-06-01,10,1500,1900",
		].join("\n");
		const dom = parseUniversalBrokerStatement({
			buffer: Buffer.from(domCsv, "utf8"),
			fileName: "zerodha.csv",
			brokerId: "zerodha",
			brokerName: "Zerodha",
			category: "stock_broker",
		});
		expect(dom.summary.netLTCG).toBe(4000);
		expect(dom.foreignSummary.fxSource).toBe("NOT_APPLICABLE");

		const vdaCsv = [
			"Coin,Quantity,Buy Date,Buy Price,Sell Date,Sell Price,TDS",
			"BTC,1,2025-01-01,100000,2025-06-01,200000,2000",
			"ETH,1,2025-02-01,150000,2025-06-02,100000,1000",
		].join("\n");
		const vda = parseUniversalBrokerStatement({
			buffer: Buffer.from(vdaCsv, "utf8"),
			fileName: "coindcx.csv",
			brokerId: "coindcx_vda",
			brokerName: "CoinDCX",
			category: "crypto_vda",
		});
		expect(vda.vdaSummary.taxableVdaGain).toBe(100000);
		expect(vda.vdaSummary.disallowedLoss).toBe(50000);
		expect(vda.vdaSummary.flatTax30Pct).toBe(30000);
		expect(vda.vdaSummary.totalVdaTax).toBe(31200);
		expect(vda.vdaSummary.totalTds194s).toBe(3000);
	});

	it("builds Sandbox v2 workbooks and parses returned Tax P&L JSON", () => {
		const wb = buildSandboxTaxPnlWorkbook("foreign", [
			{ symbol: "AAPL", buyDate: "2022-01-01", sellDate: "2025-06-01", buyPrice: 150, sellPrice: 220, quantity: 4 },
		]) as any;
		expect(wb.sheets[0].blocks[0].header).toHaveLength(14);

		const res = parseSandboxTaxPnlWorkbook({
			sheets: [
				{
					name: "stock_sheet",
					blocks: [
						{
							name: "stock_tradewise_delivery_tax_pnl_table",
							header: ["currency", "holding_period", "taxable_pnl_inr"],
							rows: [["USD", 800, 24000]],
						},
					],
				},
			],
		});
		expect(res.totals.ltcgInr).toBe(24000);
	});

	it("parses Frankfurter/ECB spot & time-series INR rates and derives USD-pegged Gulf currencies", () => {
		const parsed = parseFrankfurterInrPayload(
			{
				base: "INR",
				date: "2026-12-30",
				rates: { USD: 0.0117, GBP: 0.0092 },
			},
			["USD", "GBP", "AED", "SAR"],
		);
		expect(parsed.USD[0].ttBuyRate).toBeCloseTo(1 / 0.0117, 2);
		expect(parsed.GBP[0].ttBuyRate).toBeCloseTo(1 / 0.0092, 2);
		expect(parsed.AED[0].ttBuyRate).toBeCloseTo((1 / 0.0117) / 3.6725, 2);
		expect(parsed.SAR[0].ttBuyRate).toBeCloseTo((1 / 0.0117) / 3.75, 2);
	});
});
