import { describe, it, expect, vi } from "vitest";
import {
	MARKET_BRIEF_ENGINE_VERSION,
	MARKET_BRIEF_CORRIDORS,
	INDIA_CRUDE_COMFORT_THRESHOLD_USD,
	CANONICAL_FALLBACK_SNAPSHOT_INDIA,
	DEFAULT_INDIA_BRIEF_TEMPLATES,
	createCanonicalFallbackSnapshot,
	hydrateMarketTokens,
	generateCanonicalSectorHighlights,
	classifyCrudeInflationRegime,
	normalizeBriefRegion,
	resolveRegionDate,
	buildSnapshotExplainability,
	hydrateSnapshotFromDbEod,
	GOLDEN_PRICES_EOD_BENCHMARK_ISINS,
	inProcessMarketSnapshotStore,
} from "../services/market-brief-engine";
import { db } from "../db";
import { knowledgeHubAutoHealSentinel } from "../services/knowledge-hub-auto-heal-sentinel";
import { runMarketBriefEodJob } from "../cron/market-brief-eod-cron";
import { knowledgeHubService } from "../services/knowledge-hub-service";

describe("Daily Market Brief Engine — Institutional Standard v4.0", () => {
	it("creates deeply cloned fallback snapshots without mutating CANONICAL_FALLBACK_SNAPSHOT_INDIA", () => {
		const originalUsdInr = CANONICAL_FALLBACK_SNAPSHOT_INDIA.forex.usdInr;
		const originalGsec = CANONICAL_FALLBACK_SNAPSHOT_INDIA.sovereign.gsec10Y;

		const clone = createCanonicalFallbackSnapshot("india");
		clone.forex.usdInr = 99.99;
		clone.sovereign.gsec10Y = 9.99;
		clone.sovereign.sovereignYields[0].yieldPercent = 9.99;

		expect(CANONICAL_FALLBACK_SNAPSHOT_INDIA.forex.usdInr).toBe(originalUsdInr);
		expect(CANONICAL_FALLBACK_SNAPSHOT_INDIA.sovereign.gsec10Y).toBe(originalGsec);
		expect(CANONICAL_FALLBACK_SNAPSHOT_INDIA.sovereign.sovereignYields[0].yieldPercent).toBe(originalGsec);
		expect(clone.engine_version).toBe(MARKET_BRIEF_ENGINE_VERSION);
		expect(clone.calculation_timestamp).toBeTruthy();
		expect(clone.explainability).toBeDefined();
	});

	it("hydrates all canonical templates with zero leaked mustache tokens, double percent signs, or NaN", () => {
		const snap = createCanonicalFallbackSnapshot("india");
		const ms = hydrateMarketTokens(DEFAULT_INDIA_BRIEF_TEMPLATES.marketSnapshot, snap, "india");
		const wc = hydrateMarketTokens(DEFAULT_INDIA_BRIEF_TEMPLATES.whatChanged, snap, "india");
		const kr = hydrateMarketTokens(DEFAULT_INDIA_BRIEF_TEMPLATES.keyRisks, snap, "india");

		for (const text of [ms, wc, kr]) {
			expect(text).not.toMatch(/\{\{[^}]+\}\}/);
			expect(text).not.toContain("%%");
			expect(text).not.toContain("NaN");
			expect(text).not.toContain("undefined");
		}
		// Mathematical parity: 7.35% 10Y G-Sec - 6.09% Oct 2026 MoSPI CPI = +1.26% real yield
		expect(ms).toContain("7.35%");
		expect(ms).toContain("+1.26%");
		expect(ms).toContain("6.09%");
		expect(wc).toContain("+80 bps");
		expect(wc).toContain("₹26,425 Cr");
		expect(snap.sovereign.yieldCurveSlope).toBe("Normal Upward (+80 bps)");
		expect(snap.sovereign.sovereignYields[0].yieldPercent).toBe(snap.sovereign.gsec10Y);
		expect(snap.sovereign.sovereignYields[2].yieldPercent).toBe(snap.sovereign.gsec2Y);
	});

	it("formats negative real yields properly without +- sign corruption and guards non-finite values", () => {
		const snap = createCanonicalFallbackSnapshot("india");
		snap.sovereign.realYield10Y = -0.45;
		snap.commodities.goldMcxPrice = Number.NaN;

		const hydrated = hydrateMarketTokens(
			"Real yield {{sovereign.realYield10Y}}, MCX Gold {{commodity.goldMcx}}",
			snap,
			"india",
		);
		expect(hydrated).toContain("-0.45%");
		expect(hydrated).not.toContain("+-0.45%");
		expect(hydrated).not.toContain("NaN");
	});

	it("does not clobber US Treasury narratives with India G-Sec regex reconciliation", () => {
		const snap = createCanonicalFallbackSnapshot("india");
		const usNarrative = "The 10-Year US Treasury yield hovered at 4.42% ahead of FOMC minutes.";
		const result = hydrateMarketTokens(usNarrative, snap, "us");
		expect(result).toContain("4.42%");
		expect(result).not.toContain("6.79%");
	});

	it("enforces consistent $80 Brent crude comfort threshold across regime classifier and sector highlights", () => {
		expect(INDIA_CRUDE_COMFORT_THRESHOLD_USD).toBe(80);
		expect(classifyCrudeInflationRegime(78.5).isElevated).toBe(false);
		expect(classifyCrudeInflationRegime(78.5).band).toBe("Benign");
		expect(classifyCrudeInflationRegime(82.5).isElevated).toBe(true);
		expect(classifyCrudeInflationRegime(82.5).band).toBe("Elevated");
		expect(classifyCrudeInflationRegime(95.0).band).toBe("High Stress");

		const snap = createCanonicalFallbackSnapshot("india");
		snap.commodities.brentUsd = 82.5;
		const highlights = generateCanonicalSectorHighlights(snap, "india");
		const commHighlight = highlights.find((h) => h.sector.includes("Commodities"));
		expect(commHighlight?.trend).toBe("Elevated Input Pressure");
		expect(commHighlight?.outlook).toContain("$80");
	});

	it("resolves region-aware calendar dates and normalizes regions deterministically", () => {
		expect(normalizeBriefRegion("INDIA")).toBe("india");
		expect(normalizeBriefRegion("usa")).toBe("us");
		expect(normalizeBriefRegion("Global")).toBe("global");
		expect(normalizeBriefRegion("unknown-region")).toBe("india");

		// 2026-12-06T20:00:00Z -> 2026-12-07 in IST, 2026-12-06 in NY & UTC
		const ref = new Date("2026-12-06T20:00:00.000Z");
		expect(resolveRegionDate("india", ref)).toBe("2026-12-07");
		expect(resolveRegionDate("us", ref)).toBe("2026-12-06");
		expect(resolveRegionDate("global", ref)).toBe("2026-12-06");
	});

	it("produces complete GCR v1.0 explainability metadata for derived financial calculations", () => {
		const snap = createCanonicalFallbackSnapshot("india");
		const exp = buildSnapshotExplainability(snap, 5, 6);
		expect(exp.inputs_used.gsec10Y).toBe(7.35);
		expect(exp.inputs_used.gsec2Y).toBe(6.55);
		expect(exp.inputs_used.indiaCpiAssumed).toBe(6.09);
		expect(exp.formula_applied.realYield10Y).toContain("gsec10Y - indiaCpiAssumed");
		expect(exp.intermediate_steps.length).toBeGreaterThanOrEqual(5);
	});

	it("catches India 10Y–2Y spread mismatches in Auto-Heal Sentinel and ensures canonical fallback has zero math anomalies", () => {
		const brief = knowledgeHubService.getFallbackDailyBrief("india");
		const cleanAudit = knowledgeHubAutoHealSentinel.auditBrief(brief, "india");
		expect(cleanAudit.violations.some((v) => v.code === "REAL_YIELD_FORMULA_MISMATCH")).toBe(false);
		expect(cleanAudit.violations.some((v) => v.code === "INDIA_TERM_SPREAD_MISMATCH")).toBe(false);

		const corruptedSpreadBrief = {
			...brief,
			ccilFixedIncome: {
				...brief.ccilFixedIncome,
				yieldCurveAnalysis: {
					...brief.ccilFixedIncome.yieldCurveAnalysis,
					tenor10Y_minus_2Y_bps: 28, // Mismatched vs 7.35 - 6.55 = 80 bps
				},
			},
		};
		const badAudit = knowledgeHubAutoHealSentinel.auditBrief(corruptedSpreadBrief, "india");
		expect(badAudit.violations.some((v) => v.code === "INDIA_TERM_SPREAD_MISMATCH")).toBe(true);
	});

	it("sentinel detects leaked mustache tokens and aligns gold/FX corridors with SSOT", () => {
		const brief = knowledgeHubService.getFallbackDailyBrief("india");
		// Valid gold price above legacy 135k ceiling (e.g. 142,000) should NOT trigger false-positive critical anomaly
		const validHighGoldBrief = {
			...brief,
			commodityRadar: {
				...brief.commodityRadar,
				commodities: [
					{ id: "GOLD", name: "Gold 24K", mcxPrice: 142000 },
					{ id: "SILVER", name: "Silver", mcxPrice: 160000 },
				],
			},
		};
		const auditOk = knowledgeHubAutoHealSentinel.auditBrief(validHighGoldBrief, "india");
		expect(auditOk.violations.some((v) => v.code === "GOLD_PRICE_ANOMALY")).toBe(false);
		expect(MARKET_BRIEF_CORRIDORS.goldMcxInr.max).toBeGreaterThanOrEqual(175000);

		// Leaked mustache token MUST be caught as critical violation
		const leakedBrief = {
			...brief,
			marketSnapshot: `${brief.marketSnapshot} Unhydrated {{sovereign.gsec10Y}} token.`,
		};
		const auditLeaked = knowledgeHubAutoHealSentinel.auditBrief(leakedBrief, "india");
		expect(auditLeaked.violations.some((v) => v.code === "MARKET_SNAPSHOT_CORRUPTED_TOKENS")).toBe(true);
	});

	it("sentinel accepts valid US Fed Funds target ranges below 4.50% without false outdated-target criticals", () => {
		const usBrief = knowledgeHubService.getFallbackDailyBrief("us");
		usBrief.usFixedIncome = {
			tenYearTreasury: 4.15,
			twoYearTreasury: 3.90,
			tenYearMinusTwoYearBps: 25,
			fedFundsTargetRate: "3.75% – 4.00%",
			thirtyYearMortgageAvg: 6.55,
			yieldCurveSlope: "Normal Upward (+25 bps)",
		};
		const audit = knowledgeHubAutoHealSentinel.auditBrief(usBrief, "us");
		expect(audit.violations.some((v) => v.code === "OUTDATED_FED_FUNDS_TARGET")).toBe(false);
		expect(audit.violations.some((v) => v.code === "STALE_MORTGAGE_FALLBACK_DETECTED")).toBe(false);
	});

	it("coalesces concurrent EOD jobs for the same region via singleflight locking", async () => {
		const { goldenPricingEngine } = await import("../services/golden-pricing/GoldenPricingEngine");
		vi.spyOn(goldenPricingEngine, "getDailyMarketBriefLiveSnapshot").mockResolvedValue({} as any);

		const mockBrief = knowledgeHubService.getFallbackDailyBrief("us");
		let generateCalls = 0;
		vi.spyOn(knowledgeHubService, "generateAndPublishDailyBrief").mockImplementation(async () => {
			generateCalls++;
			await new Promise((r) => setTimeout(r, 40));
			return mockBrief as any;
		});

		const [r1, r2] = await Promise.all([
			runMarketBriefEodJob("us"),
			runMarketBriefEodJob("us"),
		]);

		expect(generateCalls).toBe(1);
		expect(r1[0].success).toBe(true);
		expect(r2[0].success).toBe(true);
		expect(r1[0].coalesced || r2[0].coalesced).toBe(true);

		vi.restoreAllMocks();
	});

	it("exposes getCachedSnapshotSync returning a valid institutional snapshot", () => {
		const snap = inProcessMarketSnapshotStore.getCachedSnapshotSync("india");
		expect(snap.engine_version).toBe(MARKET_BRIEF_ENGINE_VERSION);
		expect(snap.forex.usdInr).toBeGreaterThan(0);
	});

	it("hydrates all market brief domains from FintekPro DB EOD tables (golden_prices, sovereign_yield_curve, fii_dii_daily_flows, market_briefs)", async () => {
		const base = createCanonicalFallbackSnapshot("india");
		expect(GOLDEN_PRICES_EOD_BENCHMARK_ISINS).toContain("FX_USDINR");
		expect(GOLDEN_PRICES_EOD_BENCHMARK_ISINS).toContain("COMM_GOLD_MCX");

		// Mock Drizzle select chains in execution order:
		// 1. golden_prices benchmarks
		// 2. sovereign_yield_curve latest EOD
		// 3. golden_prices equity movers
		// 4. fii_dii_daily_flows latest EOD
		// 5. market_briefs latest published EOD
		const mockResponses = [
			[
				{ isin: "FX_USDINR", symbol: "USDINR", price: "89.4500", changePercent: "-0.12", priceDate: "2026-12-05", source: "UPSTOX_CDS_FBIL" },
				{ isin: "FX_DXY", symbol: "DXY", price: "103.80", changePercent: "0.05", priceDate: "2026-12-05", source: "FRED" },
				{ isin: "MACRO_IN_CPI", symbol: "CPI_IN", price: "4.95", changePercent: null, priceDate: "2026-12-05", source: "MOSPI_MACRO" },
				{ isin: "YIELD_US_10Y", symbol: "US10Y", price: "4.28", changePercent: null, priceDate: "2026-12-05", source: "FRED" },
				{ isin: "YIELD_US_2Y", symbol: "US02Y", price: "4.05", changePercent: null, priceDate: "2026-12-05", source: "FRED" },
				{ isin: "RATE_FBIL_MIBOR", symbol: "MIBOR", price: "6.35", changePercent: null, priceDate: "2026-12-05", source: "FBIL_MIBOR" },
				{ isin: "COMM_GOLD_MCX", symbol: "GOLD", price: "131250", changePercent: "0.45", priceDate: "2026-12-05", source: "UPSTOX_MCX" },
				{ isin: "COMM_GOLD_USD", symbol: "GOLD_CFD", price: "2790.25", changePercent: "0.40", priceDate: "2026-12-05", source: "COMEX_GLOBAL" },
				{ isin: "COMM_SILVER_MCX", symbol: "SILVER", price: "158400", changePercent: "0.80", priceDate: "2026-12-05", source: "UPSTOX_MCX" },
				{ isin: "COMM_BRENT", symbol: "BRENT", price: "77.60", changePercent: "-0.30", priceDate: "2026-12-05", source: "FRED" },
				{ isin: "COMM_BRENT_MCX", symbol: "CRUDEOIL", price: "6890", changePercent: "-0.30", priceDate: "2026-12-05", source: "UPSTOX_MCX" },
				{ isin: "COMM_NATGAS", symbol: "NATGAS", price: "295.40", changePercent: "0.20", priceDate: "2026-12-05", source: "UPSTOX_MCX" },
				{ isin: "COMM_COPPER", symbol: "COPPER", price: "985.50", changePercent: "0.15", priceDate: "2026-12-05", source: "UPSTOX_MCX" },
			],
			[
				{
					curveDate: "2026-12-05",
					yield10y: "6.6800",
					yield5y: "6.5400",
					yield2y: "6.3800",
					trepsWar: "6.2800",
					indiaCpiPct: "4.9500",
					spread10yMinus2yBps: 30,
					curveSlope: "Normal Upward",
					benchmarkSecurityName: "7.10% GS 2034 (10Y Benchmark)",
					benchmarkSecurityName2y: "6.85% GS 2028 (2Y Sovereign)",
					cleanPrice10y: "102.4000",
					cleanPrice2y: "100.8500",
				},
			],
			[
				{ symbol: "INFY", price: "1945.20", changePercent: "2.85", currency: "INR", priceDate: "2026-12-05", metadata: { name: "Infosys Limited" } },
				{ symbol: "TCS", price: "4280.10", changePercent: "1.95", currency: "INR", priceDate: "2026-12-05", metadata: { name: "Tata Consultancy Services" } },
				{ symbol: "SBIN", price: "865.40", changePercent: "-1.65", currency: "INR", priceDate: "2026-12-05", metadata: { name: "State Bank of India" } },
			],
			[
				{
					date: "2026-12-05",
					fiiNetCr: "-1420.50",
					diiNetCr: "2980.75",
					effectiveFlowCr: "1560.25",
					sentiment: "RISK_ON",
				},
			],
			[
				{
					date: "2026-12-05",
					multiExchangeData: {
						institutionalFlows: { monthlyMfSipRunRateCr: 27100 },
					},
					topMovers: [],
				},
			],
		];

		let callIdx = 0;
		const makeChain = (rows: any[]) => ({
			from: () => ({
				where: () => ({
					orderBy: () => ({
						limit: () => Promise.resolve(rows),
					}),
				}),
				orderBy: () => ({
					limit: () => Promise.resolve(rows),
				}),
			}),
		});

		const selectSpy = vi.spyOn(db, "select").mockImplementation((() => {
			const rows = mockResponses[callIdx++] ?? [];
			return makeChain(rows);
		}) as any);

		const res = await hydrateSnapshotFromDbEod(base, "india", {
			movers: true,
			goldenPricing: true,
			sovereignCurve: true,
			commodities: true,
			multiExchange: true,
		});

		selectSpy.mockRestore();

		expect(res.tablesUsed).toEqual(
			expect.arrayContaining(["golden_prices", "sovereign_yield_curve", "fii_dii_daily_flows", "market_briefs"]),
		);
		expect(res.hydratedFeedIds).toEqual(
			expect.arrayContaining(["golden-pricing", "commodity-benchmarks", "sovereign-yield-curve", "market-movers", "multi-exchange"]),
		);
		expect(res.feedHealth.every((f) => f.status === "db_eod_fallback")).toBe(true);
		expect(base.forex.usdInr).toBe(89.45);
		expect(base.macro.dxyIndex).toBe(103.8);
		expect(base.macro.indiaCpiAssumed).toBe(4.95);
		expect(base.macro.us10YTreasury).toBe(4.28);
		expect(base.sovereign.gsec10Y).toBe(6.68);
		expect(base.sovereign.gsec2Y).toBe(6.38);
		expect(base.sovereign.trepsWar).toBe(6.28);
		expect(base.sovereign.miborOvernight).toBe(6.35);
		expect(base.commodities.goldMcxPrice).toBe(131250);
		expect(base.commodities.brentUsd).toBe(77.6);
		expect(base.commodities.copperMcxPrice).toBe(985.5);
		expect(base.topMovers.some((m) => m.symbol === "INFY" && m.direction === "up")).toBe(true);
		expect(base.topMovers.some((m) => m.symbol === "SBIN" && m.direction === "down")).toBe(true);
		expect((base.multiExchange?.institutionalFlows as any)?.fiiNetCr).toBe(-1420.5);
		expect((base.multiExchange?.institutionalFlows as any)?.diiNetCr).toBe(2980.75);
		expect((base.multiExchange?.institutionalFlows as any)?.monthlyMfSipRunRateCr).toBe(27100);
	});
});
