/**
 * @file global-macro-transmission-service.ts
 * @description Global Macro Transmission Engine (GMTE) for FintekPro.
 *
 * Unifies 5 quantitative macro transmission pillars:
 *   1. Energy & Commodity Transmission (Brent Crude vs $80 comfort band, Dr. Copper, Gold/Silver)
 *   2. Currency & Dollar Index Transmission (DXY, USD/INR depreciation velocity)
 *   3. Sovereign Yield & Interest Rate Spread (CCIL 10Y Indian G-Sec vs US 10Y Treasury spread)
 *   4. Institutional Liquidity Transmission (FII net cash flows vs DII monthly SIP absorption)
 *   5. Global Equity Cues & Opening Sentiment (GIFT Nifty 21h session gap & Nasdaq-IT correlation)
 *
 * Provides:
 *   - Global Tailwind Score (0–100) and Macro Bias classification
 *   - Sector-by-Sector Macro Sensitivity & Rotation Matrix
 *   - Portfolio Macro Stress Simulation (Oil Spike, Dollar Surge, US Yield Spike)
 *   - FASP-AI v3.0 explainability layer & dual-write audit trails
 *
 * @engineVersion GMTE-v1.0.0
 * @compliance FintekPro GCR v1.0 & FASP-AI v3.0
 */

import { logger } from "../../logger";
import { distributedCache } from "../../utils/distributed-cache";
import { commodityMarketService, CommodityMarketSnapshot } from "../commodity-market-service";
import { ccilMarketService, CcilMoneyMarketSnapshot } from "../ccil-market-service";
import { CurrencyExchangeService } from "../currency-exchange-service";
import { indianApiService } from "../indian-api-service";
import { telemetryBus } from "../engine-telemetry-bus";

export type MacroBias =
	| "STRONG_TAILWIND"
	| "MODERATE_TAILWIND"
	| "NEUTRAL"
	| "DEFENSIVE_HEADWIND"
	| "HIGH_ALERT";

export interface PillarScore {
	pillarId: string;
	name: string;
	score: number; // 0 (extreme headwind) to 100 (extreme tailwind)
	weight: number; // Decimal (sums to 1.0)
	status: "FAVORABLE" | "NEUTRAL" | "CAUTION" | "UNFAVORABLE";
	keyMetric: string;
	observedValue: string | number;
	benchmarkThreshold: string;
	details: string;
}

export interface SectorSensitivity {
	sectorId: string;
	sectorName: string;
	sensitivity: "POSITIVE" | "NEGATIVE" | "NEUTRAL";
	netImpactScore: number; // -10 to +10 adjustment
	rationale: string;
	primaryDrivers: string[];
}

export interface StressScenarioResult {
	scenarioId: string;
	scenarioName: string;
	scenarioDescription: string;
	estimatedPortfolioDrawdownPct: number;
	vulnerableHoldings: Array<{
		symbol: string;
		name: string;
		estimatedImpactPct: number;
		reason: string;
	}>;
	resilientHoldings: Array<{
		symbol: string;
		name: string;
		estimatedImpactPct: number;
		reason: string;
	}>;
	suggestedHedgingAction: string;
}

export interface GlobalMacroReport {
	globalTailwindScore: number; // 0 - 100
	macroBias: MacroBias;
	summary: string;
	pillars: PillarScore[];
	sectorImpactMatrix: SectorSensitivity[];
	macroRegimeSummary: {
		crudeOilStatus: string;
		brentPrice?: number;
		sovereignSpreadBps: number;
		sovereignSpreadStatus: string;
		usdInrRate: number;
		dxyIndex?: number;
		dxyBand?: string;
		fiiDiiFlowSentiment: string;
		giftNiftyBias: string;
		gsec10YYield?: number;
		us10YTreasury?: number;
		indiaCpi?: number;
		realYield10Y?: number;
		monthlyMfSipRunRateCr?: number;
		fiiNetCr?: number;
		diiNetCr?: number;
		brentSource?: string;
		fxSource?: string;
	};
	disclaimers: string[];
	meta: {
		engine_version: string;
		calculation_timestamp: string;
		cached: boolean;
		dataMode?: "LIVE" | "EOD_SETTLED";
		asOfDate?: string;
	};
}

const ENGINE_VERSION = "GMTE-v2.0.0-ssot";
const CACHE_KEY = "macro:global_transmission:composite:v1";
const CACHE_TTL_MARKET_OPEN_SECONDS = 120; // 2 minutes during live session
const CACHE_TTL_OFF_MARKET_SECONDS = 1800; // 30 minutes when serving settled DB EOD

export class GlobalMacroTransmissionService {
	private static instance: GlobalMacroTransmissionService;
	private currencyService = CurrencyExchangeService.getInstance();

	public static getInstance(): GlobalMacroTransmissionService {
		if (!GlobalMacroTransmissionService.instance) {
			GlobalMacroTransmissionService.instance = new GlobalMacroTransmissionService();
		}
		return GlobalMacroTransmissionService.instance;
	}

	/**
	 * Clears the cached Global Macro Transmission report (Redis).
	 */
	public async purgeCache(dateStr?: string): Promise<void> {
		try {
			await distributedCache.del(CACHE_KEY);
			if (dateStr) {
				await distributedCache.del(`${CACHE_KEY}:${dateStr}`);
			}
		} catch {
			// Non-fatal
		}
	}

	/**
	 * Computes the unified Global Macro Transmission Composite Report across all 5 pillars.
	 * Enforces Live Feed during open market hours and settled DB EOD from PostgreSQL during off-market hours.
	 */
	public async getGlobalMacroReport(forceRefresh = false, dateStr?: string): Promise<GlobalMacroReport> {
		const t0 = Date.now();
		const todayIso = new Date().toISOString().split("T")[0];
		const isHistorical = Boolean(dateStr && dateStr !== todayIso);
		const cacheKey = isHistorical ? `${CACHE_KEY}:${dateStr}` : CACHE_KEY;

		// Check cache first unless forced refresh is requested
		if (!forceRefresh) {
			try {
				const cached = await distributedCache.getJson<GlobalMacroReport>(cacheKey);
				if (cached) {
					return {
						...cached,
						meta: { ...cached.meta, cached: true },
					};
				}
			} catch {
				// Proceed to compute
			}
		}

		// Determine market hours status via official exchange holiday calendar
		let nseOpen = true;
		let settledDate = todayIso;
		try {
			const { marketHolidayService } = await import("../market-holiday-service");
			nseOpen = marketHolidayService.getMarketStatus("NSE").isOpen;
			settledDate = nseOpen ? todayIso : marketHolidayService.getLatestSettledTradingDate("NSE");
		} catch {
			// Default to conservative today
		}

		// ── Step 1: Consolidated Macro Data Plane (SSOT Snapshot for live/EOD; DB SQL only for historical dates) ──
		let dbPrices: Record<string, number> = {};
		let dbAsOfDate = settledDate;
		let ssotSnap: Awaited<ReturnType<typeof import("../market-brief-engine").inProcessMarketSnapshotStore.getSnapshot>> | null = null;
		let fiiSummary: any = null;

		if (isHistorical && dateStr) {
			try {
				const { db } = await import("../../db");
				const { sql } = await import("drizzle-orm");
				const targetIsins = [
					"FX_USDINR", "FX_USD_INR", "COMM_BRENT", "ICE_BRENT_USD",
					"FX_DXY", "DXY_INDEX", "YIELD_IN_10Y", "YIELD_US_10Y",
					"MACRO_IN_CPI", "MACRO_INDIA_CPI", "IDX_GIFT_NIFTY", "IDX_NIFTY_50", "IDX_NASDAQ",
				];
				const dbRows = await db.execute(sql`
					SELECT isin, price, price_date FROM golden_prices
					WHERE price_date <= ${dateStr}::date
					  AND isin = ANY(${sql.raw(`ARRAY[${targetIsins.map((i) => `'${i}'`).join(",")}]`)})
					ORDER BY price_date DESC, updated_at DESC
				`);
				for (const r of (dbRows.rows as any[])) {
					if (dbPrices[r.isin] === undefined && r.price !== null) {
						const parsed = Number(r.price);
						if (!Number.isNaN(parsed) && parsed !== 0) {
							dbPrices[r.isin] = parsed;
							if (r.isin === "YIELD_IN_10Y" && r.price_date) {
								dbAsOfDate = String(r.price_date).slice(0, 10);
							}
						}
					}
				}
			} catch (dbErr: any) {
				logger.warn("[GlobalMacroTransmissionService] Historical golden_prices lookup warning:", { error: dbErr?.message });
			}
		} else {
			// Singleflight SWR SSOT Data Plane — eliminates 6+ duplicate DB/API calls per refresh
			try {
				const { inProcessMarketSnapshotStore } = await import("../market-brief-engine");
				ssotSnap = await inProcessMarketSnapshotStore.getSnapshot("india", forceRefresh && nseOpen);
				if (ssotSnap?.settledAsOfDate) {
					dbAsOfDate = ssotSnap.settledAsOfDate;
				}
			} catch (ssotErr: any) {
				logger.warn("[GlobalMacroTransmissionService] SSOT snapshot lookup warning:", { error: ssotErr?.message });
			}
		}

		// Only query fiiFlowService if SSOT multiExchange didn't already carry institutional flows
		const multiSnap = ssotSnap?.multiExchange;
		if (!multiSnap?.institutionalFlows?.fiiNetCr && !multiSnap?.institutionalFlows?.fiiNetInflowCr) {
			try {
				const { fiiFlowService } = await import("./fii-flow-service");
				fiiSummary = nseOpen
					? (await fiiFlowService.getLatestFlow()) || (await fiiFlowService.getLatestFromDb())
					: await fiiFlowService.getLatestFromDb();
			} catch {
				/* non-fatal */
			}
		}

		const goldenSnapshot: any = ssotSnap
			? {
					settledAsOfDate: ssotSnap.settledAsOfDate,
					currencies: { usdInr: ssotSnap.forex.usdInr, dxy: ssotSnap.macro.dxyIndex },
					commodities: { brentCrudeUsd: ssotSnap.commodities.brentUsd },
					fixedIncome: { gsec10YYield: ssotSnap.sovereign.gsec10Y, us10YTreasury: ssotSnap.macro.us10YTreasury },
					macroIndicators: { indiaCpiInflation: { value: ssotSnap.macro.indiaCpiAssumed } },
					indices: {
						indian: ssotSnap.multiExchange?.giftNifty
							? [{ symbol: "GIFTNIFTY", changePercent: ssotSnap.multiExchange.giftNifty.percentChange }]
							: [],
						global: ssotSnap.indices?.nasdaq ? [{ symbol: "NDX", changePercent: ssotSnap.indices.nasdaq.changePercent }] : [],
					},
					provenance: ssotSnap.provenance,
				}
			: null;

		// Authoritative FX Anchor: Historical DB -> Consolidated SSOT -> Safe Corridor Guard
		const rawUsdInr =
			(isHistorical ? dbPrices["FX_USDINR"] ?? dbPrices["FX_USD_INR"] : undefined) ??
			ssotSnap?.forex?.usdInr ??
			dbPrices["FX_USDINR"] ??
			dbPrices["FX_USD_INR"] ??
			92.32;
		const usdInr = rawUsdInr >= 70.0 && rawUsdInr <= 110.0 ? rawUsdInr : 92.32;

		// ── Step 2: Pillar 1 — Energy & Commodities Transmission (Weight: 25%) ──
		const brentPrice =
			(isHistorical ? dbPrices["COMM_BRENT"] ?? dbPrices["ICE_BRENT_USD"] : undefined) ??
			ssotSnap?.commodities?.brentUsd ??
			dbPrices["COMM_BRENT"] ??
			dbPrices["ICE_BRENT_USD"] ??
			82.50;

		let pillar1Score = 75;
		let p1Status: PillarScore["status"] = "FAVORABLE";
		if (brentPrice <= 78) {
			pillar1Score = Math.min(100, Math.round(90 + (78 - brentPrice) * 1.5));
			p1Status = "FAVORABLE";
		} else if (brentPrice <= 85) {
			pillar1Score = Math.max(50, Math.round(75 - (brentPrice - 78) * 3.5));
			p1Status = "CAUTION";
		} else {
			pillar1Score = Math.max(20, Math.round(45 - (brentPrice - 85) * 2.5));
			p1Status = "UNFAVORABLE";
		}

		const copperComexUsd = ssotSnap?.commodities?.copperComexUsd;
		const copperTrend =
			typeof copperComexUsd === "number"
				? copperComexUsd >= 4.5
					? "Bullish"
					: copperComexUsd <= 3.8
						? "Bearish"
						: "Neutral"
				: "Neutral";
		const p1Details = `Brent crude at $${brentPrice.toFixed(2)}/bbl (${brentPrice <= 80 ? "inside" : "above"} India $80 comfort threshold). Dr. Copper trend: ${copperTrend}.`;

		const pillar1: PillarScore = {
			pillarId: "P1_ENERGY_COMMODITIES",
			name: "Energy & Commodity Transmission",
			score: pillar1Score,
			weight: 0.25,
			status: p1Status,
			keyMetric: "Brent Crude (USD/bbl)",
			observedValue: `$${brentPrice.toFixed(2)}/bbl`,
			benchmarkThreshold: "< $80.0/bbl Comfort Band",
			details: p1Details,
		};

		// ── Step 3: Pillar 2 — Currency & Dollar Index Transmission (Weight: 20%) ──
		let dxyPrice = goldenSnapshot?.currencies?.dxy ?? dbPrices["FX_DXY"] ?? dbPrices["DXY_INDEX"] ?? 104.25;
		let dxyBand = dxyPrice > 105.0 ? "strong" : dxyPrice > 98.0 ? "neutral" : "weak";
		if (!isHistorical && !goldenSnapshot?.currencies?.dxy) {
			try {
				const { dollarIndexService } = await import("./dollar-index-service");
				const dxySnap = await dollarIndexService.getDollarIndexSnapshot(forceRefresh);
				dxyPrice = dxySnap.price ?? dxyPrice;
				dxyBand = dxySnap.regime.band;
			} catch (dErr: any) {
				logger.warn("[GlobalMacroTransmissionService] DollarIndex snapshot fallback:", { error: dErr?.message });
			}
		}

		let pillar2Score = 70;
		let p2Status: PillarScore["status"] = "NEUTRAL";
		if (dxyPrice < 98.0) {
			pillar2Score = 90;
			p2Status = "FAVORABLE";
		} else if (dxyPrice <= 104.0) {
			pillar2Score = 72;
			p2Status = "NEUTRAL";
		} else if (dxyPrice <= 106.0) {
			pillar2Score = 52;
			p2Status = "CAUTION";
		} else {
			pillar2Score = 32;
			p2Status = "UNFAVORABLE";
		}

		const pillar2: PillarScore = {
			pillarId: "P2_CURRENCY_DXY",
			name: "Currency & Dollar Index Transmission",
			score: pillar2Score,
			weight: 0.2,
			status: p2Status,
			keyMetric: "DXY Index & USD/INR",
			observedValue: `DXY ${dxyPrice.toFixed(2)} | ₹${usdInr.toFixed(2)}`,
			benchmarkThreshold: "DXY < 104.0 (Orderly FX)",
			details: `US Dollar Index (DXY) trading at ${dxyPrice.toFixed(2)} (${dxyBand.toUpperCase()} regime). USD/INR at ₹${usdInr.toFixed(2)} (CCIL / FBIL reference rate). ${dxyPrice <= 104.0 ? "Orderly dollar dynamics support stable foreign capital allocations." : "Elevated dollar index exerts depreciation pressure on emerging market currencies."}`,
		};

		// ── Step 4: Pillar 3 — Sovereign Yield Spread & Carry Buffer (Weight: 20%) ──
		const gsecYield =
			(isHistorical ? dbPrices["YIELD_IN_10Y"] : undefined) ??
			goldenSnapshot?.fixedIncome?.gsec10YYield ??
			ssotSnap?.sovereign?.gsec10Y ??
			dbPrices["YIELD_IN_10Y"] ??
			7.35;
		const us10YBenchmark =
			(isHistorical ? dbPrices["YIELD_US_10Y"] : undefined) ??
			goldenSnapshot?.fixedIncome?.us10YTreasury ??
			dbPrices["YIELD_US_10Y"] ??
			4.42;
		const spreadBps = Math.round((gsecYield - us10YBenchmark) * 100);

		let pillar3Score = 75;
		let p3Status: PillarScore["status"] = "FAVORABLE";
		if (spreadBps >= 250) {
			pillar3Score = Math.min(100, Math.round(80 + (spreadBps - 250) * 0.4));
			p3Status = "FAVORABLE";
		} else if (spreadBps >= 200) {
			pillar3Score = 60;
			p3Status = "CAUTION";
		} else {
			pillar3Score = 35;
			p3Status = "UNFAVORABLE";
		}

		// Real Yield over Domestic CPI: Nominal 10Y G-Sec Yield minus Domestic CPI Inflation Rate
		const indiaCpi =
			(isHistorical ? dbPrices["MACRO_IN_CPI"] ?? dbPrices["MACRO_INDIA_CPI"] : undefined) ??
			goldenSnapshot?.macroIndicators?.indiaCpiInflation?.value ??
			dbPrices["MACRO_IN_CPI"] ??
			dbPrices["MACRO_INDIA_CPI"] ??
			6.09;
		const realYield10Y = Math.round((gsecYield - indiaCpi) * 100) / 100;
		const pillar3: PillarScore = {
			pillarId: "P3_SOVEREIGN_SPREAD",
			name: "Sovereign Yield Spread (G-Sec vs US 10Y)",
			score: pillar3Score,
			weight: 0.2,
			status: p3Status,
			keyMetric: "10Y Yield Spread",
			observedValue: `${spreadBps >= 0 ? "+" : ""}${spreadBps} bps (G-Sec ${gsecYield.toFixed(2)}% vs UST ${us10YBenchmark.toFixed(2)}%)`,
			benchmarkThreshold: "> +250 bps Carry Buffer",
			details: `Sovereign spread of ${spreadBps >= 0 ? "+" : ""}${spreadBps} bps provides buffer against capital flight. Real yield of ${realYield10Y >= 0 ? "+" : ""}${realYield10Y.toFixed(2)}% over CPI (${indiaCpi.toFixed(2)}%) anchors domestic bond ballast.`,
		};

		// ── Step 5: Pillar 4 — Institutional Liquidity Transmission (Weight: 20%) ──
		const fiiNetCr = Number(
			fiiSummary?.fiiNetCr ??
				multiSnap?.institutionalFlows?.fiiNetCr ??
				multiSnap?.institutionalFlows?.fiiNetInflowCr ??
				0,
		);
		const diiNetCr = Number(
			fiiSummary?.diiNetCr ??
				multiSnap?.institutionalFlows?.diiNetCr ??
				multiSnap?.institutionalFlows?.diiNetInflowCr ??
				0,
		);
		const monthlyMfSipRunRateCr = Number(multiSnap?.institutionalFlows?.monthlyMfSipRunRateCr ?? 26425);
		let pillar4Score = 70;
		let p4Status: PillarScore["status"] = "NEUTRAL";

		if (fiiNetCr > 500) {
			pillar4Score = 90;
			p4Status = "FAVORABLE";
		} else if (fiiNetCr >= -1000) {
			pillar4Score = diiNetCr > 1000 ? 75 : 65;
			p4Status = "NEUTRAL";
		} else {
			pillar4Score = diiNetCr >= Math.abs(fiiNetCr) * 0.8 ? 55 : 35;
			p4Status = diiNetCr >= Math.abs(fiiNetCr) * 0.8 ? "CAUTION" : "UNFAVORABLE";
		}

		const pillar4: PillarScore = {
			pillarId: "P4_INSTITUTIONAL_LIQUIDITY",
			name: "Institutional Flow Absorption",
			score: pillar4Score,
			weight: 0.2,
			status: p4Status,
			keyMetric: "Net FII / DII Flow Balance",
			observedValue: `FII: ${fiiNetCr >= 0 ? "+" : ""}${fiiNetCr.toLocaleString("en-IN")} Cr | DII: ${diiNetCr >= 0 ? "+" : ""}${diiNetCr.toLocaleString("en-IN")} Cr`,
			benchmarkThreshold: "DII SIP Absorption >= 1.0x FII Outflow",
			details:
				fiiNetCr >= 0
					? `Foreign Institutional Investors (FIIs) are net buyers (+₹${fiiNetCr.toLocaleString("en-IN")} Cr), reinforced by DII flows (₹${diiNetCr.toLocaleString("en-IN")} Cr) and ₹${monthlyMfSipRunRateCr.toLocaleString("en-IN")} Cr monthly MF SIP inflows.`
					: `Domestic mutual funds (₹${monthlyMfSipRunRateCr.toLocaleString("en-IN")} Cr/mo SIP run-rate) absorb foreign selling with net DII buying of ₹${diiNetCr.toLocaleString("en-IN")} Cr.`,
		};

		// ── Step 6: Pillar 5 — Global Equity Cues & GIFT Nifty Momentum (Weight: 15%) ──
		const giftChangePct = Number(
			multiSnap?.giftNifty?.percentChange ??
				goldenSnapshot?.indices?.indian?.find((i: any) => i.symbol === "GIFTNIFTY")?.changePercent ??
				0,
		);
		const nasdaqChangePct = Number(
			goldenSnapshot?.indices?.global?.find((i: any) => i.symbol === "NDX")?.changePercent ?? 0,
		);
		const compositeCuePct = giftChangePct * 0.7 + nasdaqChangePct * 0.3;

		let pillar5Score = 65;
		let p5Status: PillarScore["status"] = "NEUTRAL";
		let giftNiftyBiasLabel = `Flat (${giftChangePct >= 0 ? "+" : ""}${giftChangePct.toFixed(2)}%)`;

		if (compositeCuePct >= 0.35) {
			pillar5Score = Math.min(95, Math.round(74 + compositeCuePct * 15));
			p5Status = "FAVORABLE";
			giftNiftyBiasLabel = `Positive (${giftChangePct >= 0 ? "+" : ""}${giftChangePct.toFixed(2)}%)`;
		} else if (compositeCuePct >= -0.25) {
			pillar5Score = 66;
			p5Status = "NEUTRAL";
			giftNiftyBiasLabel = `Rangebound (${giftChangePct >= 0 ? "+" : ""}${giftChangePct.toFixed(2)}%)`;
		} else if (compositeCuePct >= -0.8) {
			pillar5Score = 48;
			p5Status = "CAUTION";
			giftNiftyBiasLabel = `Mildly Soft (${giftChangePct.toFixed(2)}%)`;
		} else {
			pillar5Score = Math.max(25, Math.round(40 + compositeCuePct * 10));
			p5Status = "UNFAVORABLE";
			giftNiftyBiasLabel = `Risk-Off (${giftChangePct.toFixed(2)}%)`;
		}

		const p5Details = `GIFT Nifty ${giftNiftyBiasLabel} paired with Nasdaq 100 overnight move (${nasdaqChangePct >= 0 ? "+" : ""}${nasdaqChangePct.toFixed(2)}%). Composite opening momentum reflects settled global beta transmission.`;

		const pillar5: PillarScore = {
			pillarId: "P5_GLOBAL_CUES",
			name: "Global Cues & GIFT Nifty Opening Gap",
			score: pillar5Score,
			weight: 0.15,
			status: p5Status,
			keyMetric: "GIFT Nifty & Nasdaq Cues",
			observedValue: giftNiftyBiasLabel,
			benchmarkThreshold: "GIFT Nifty Gap < ±1.0%",
			details: p5Details,
		};

		// ── Step 7: Composite Score & Macro Bias Calculation ──
		const pillars = [pillar1, pillar2, pillar3, pillar4, pillar5];
		const globalTailwindScore = Math.round(
			pillars.reduce((acc, p) => acc + p.score * p.weight, 0)
		);

		let macroBias: MacroBias = "NEUTRAL";
		if (globalTailwindScore >= 80) macroBias = "STRONG_TAILWIND";
		else if (globalTailwindScore >= 68) macroBias = "MODERATE_TAILWIND";
		else if (globalTailwindScore >= 50) macroBias = "NEUTRAL";
		else if (globalTailwindScore >= 38) macroBias = "DEFENSIVE_HEADWIND";
		else macroBias = "HIGH_ALERT";

		// ── Step 8: Dynamic Sector Sensitivity Matrix ──
		const sectorImpactMatrix: SectorSensitivity[] = [
			{
				sectorId: "it_services",
				sectorName: "Information Technology (Nifty IT)",
				sensitivity: usdInr >= 85.5 ? "POSITIVE" : "NEUTRAL",
				netImpactScore: usdInr >= 85.5 ? +6 : +2,
				rationale: "Weakening rupee boosts operating margins on dollar-denominated export revenues (55-65% USD mix).",
				primaryDrivers: ["USD/INR Rate", "Nasdaq 100 Correlation", "US Tech Enterprise Capex"],
			},
			{
				sectorId: "pharma_healthcare",
				sectorName: "Pharmaceuticals & Healthcare",
				sensitivity: "POSITIVE",
				netImpactScore: +5,
				rationale: "Defensive resilience coupled with US generic formulation export realisations under high USD/INR.",
				primaryDrivers: ["US Generic Pricing", "Forex Export Realization", "Defensive Capital Rotation"],
			},
			{
				sectorId: "banking_financials",
				sectorName: "Banking & Financial Services (Nifty Bank)",
				sensitivity: spreadBps >= 240 && brentPrice <= 80 ? "POSITIVE" : "NEUTRAL",
				netImpactScore: spreadBps >= 240 && brentPrice <= 80 ? +7 : +1,
				rationale: "Comfortable sovereign yield spread and low imported inflation preserve domestic credit expansion (+14% YoY).",
				primaryDrivers: ["CCIL TREPS Rates", "Systemic Liquidity", "FII Sector Allocation"],
			},
			{
				sectorId: "auto_tyres_paints",
				sectorName: "Consumer Discretionary, Tyres & Paints",
				sensitivity: brentPrice <= 78 ? "POSITIVE" : brentPrice >= 85 ? "NEGATIVE" : "NEUTRAL",
				netImpactScore: brentPrice <= 78 ? +5 : brentPrice >= 85 ? -6 : 0,
				rationale: brentPrice <= 80
					? "Crude in comfort band (<$80) protects gross margins for petrochemical, solvent, and carbon black users."
					: "Crude escalation compresses gross margins and delays consumer price cuts.",
				primaryDrivers: ["Brent Crude Oil", "Domestic Consumption", "Raw Material Input Costs"],
			},
			{
				sectorId: "upstream_oil_gas",
				sectorName: "Upstream Oil & Gas Exploration",
				sensitivity: brentPrice >= 80 ? "POSITIVE" : "NEUTRAL",
				netImpactScore: brentPrice >= 80 ? +6 : +1,
				rationale: "Higher international crude realizations expand exploration free cash flow.",
				primaryDrivers: ["Brent Realizations", "Windfall Tax Rates", "Global Energy Demand"],
			},
			{
				sectorId: "metals_mining",
				sectorName: "Metals & Mining (Nifty Metal)",
				sensitivity: copperTrend === "Bullish" ? "POSITIVE" : "NEUTRAL",
				netImpactScore: copperTrend === "Bullish" ? +6 : 0,
				rationale: "Global energy transition capex and firm copper/base metal pricing support EBITDA per ton.",
				primaryDrivers: ["COMEX / MCX Copper", "China Manufacturing PMI", "Global Infrastructure Outlay"],
			},
		];

		const crudeNarrativeBand =
			brentPrice <= 80
				? "within the domestic comfort band (<$80)"
				: brentPrice <= 85
					? "in the monitored band ($80–$85)"
					: "above the $85 stress threshold";

		const summary =
			macroBias === "STRONG_TAILWIND" || macroBias === "MODERATE_TAILWIND"
				? `Global factors are providing a supportive macro tailwind (Score: ${globalTailwindScore}/100, Bias: ${macroBias.replace("_", " ")}). Crude oil trading at $${brentPrice.toFixed(1)}/bbl ${crudeNarrativeBand}, combined with a sovereign spread (${spreadBps >= 0 ? "+" : ""}${spreadBps} bps), underpins positive risk appetite in Indian equities.`
				: macroBias === "NEUTRAL"
					? `Global macroeconomic transmission is balanced (Score: ${globalTailwindScore}/100). Brent crude at $${brentPrice.toFixed(1)}/bbl (${crudeNarrativeBand}) and FII/DII liquidity equilibrium support rangebound consolidation.`
					: `Global transmission exhibits defensive pressure (Score: ${globalTailwindScore}/100, Bias: ${macroBias.replace("_", " ")}). Advisors should emphasize multi-asset funds, Target Maturity G-Secs, and disciplined equity SIPs.`;

		const report: GlobalMacroReport = {
			globalTailwindScore,
			macroBias,
			summary,
			pillars,
			sectorImpactMatrix,
			macroRegimeSummary: {
				crudeOilStatus: brentPrice <= 80 ? "Comfortable (<$80)" : brentPrice <= 85 ? "Monitored Band ($80-$85)" : "Elevated Headwind (>$85)",
				brentPrice,
				sovereignSpreadBps: spreadBps,
				sovereignSpreadStatus: spreadBps >= 250 ? "Healthy Carry Buffer" : "Compressed",
				usdInrRate: usdInr,
				dxyIndex: dxyPrice,
				dxyBand,
				fiiDiiFlowSentiment: fiiNetCr >= 0 ? "FII Net Buyer" : "DII SIP Absorption Active",
				giftNiftyBias: giftNiftyBiasLabel,
				gsec10YYield: gsecYield,
				us10YTreasury: us10YBenchmark,
				indiaCpi,
				realYield10Y,
				monthlyMfSipRunRateCr,
				fiiNetCr,
				diiNetCr,
				brentSource: goldenSnapshot?.provenance?.mcxSource || "SSOT_MARKET_BRIEF",
				fxSource: goldenSnapshot?.provenance?.fxSource || ssotSnap?.forex?.platform || "CCIL FX-CLEAR",
			},
			disclaimers: [
				`Global Macro Transmission Engine (${ENGINE_VERSION}) is an automated decision support system.`,
				"Macro factor sensitivities are statistical and historical; they do not constitute guaranteed returns or autonomous trading mandates.",
				"SEBI (Investment Advisers) Regulations, 2013: All asset allocation recommendations must be confirmed by a licensed RIA/CA.",
			],
			meta: {
				engine_version: ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
				cached: false,
				dataMode: !isHistorical && nseOpen ? "LIVE" : "EOD_SETTLED",
				asOfDate: isHistorical ? dateStr : goldenSnapshot?.settledAsOfDate || dbAsOfDate || settledDate,
			},
		};

		// Write to distributed cache with market-hours-aware TTL
		try {
			const ttl = !isHistorical && nseOpen ? CACHE_TTL_MARKET_OPEN_SECONDS : CACHE_TTL_OFF_MARKET_SECONDS;
			await distributedCache.setJson(cacheKey, report, ttl);
		} catch {
			// Cache write notice
		}

		const ssotActiveFeeds = ssotSnap?.feedStatus
			? ssotSnap.feedStatus.filter((f) => f.status === "live" || f.status === "db_eod_fallback").length
			: 0;
		const liveFeedsPresent = ssotSnap
			? Math.min(5, ssotActiveFeeds + (fiiSummary ? 1 : 0))
			: Math.min(5, Object.keys(dbPrices).length > 0 ? 4 : 0);
		const engineHealthScore = Math.round(45 + (liveFeedsPresent / 5) * 53);

		logger.info("[GMTE] Global Macro Transmission Report generated", {
			event: "GLOBAL_MACRO_REPORT_GENERATED",
			user_id: "SYSTEM",
			score: globalTailwindScore,
			bias: macroBias,
			brent: brentPrice,
			spread_bps: spreadBps,
			live_feeds: liveFeedsPresent,
			latency_ms: Date.now() - t0,
			status: liveFeedsPresent >= 3 ? "success" : "degraded",
		});

		// Report honest engine health (decoupled from bearish market tailwind score!)
		telemetryBus.report({
			engineId: "global-macro-transmission",
			engineName: "Global Macro Transmission Engine",
			category: "Risk & Regime",
			reportedAt: new Date().toISOString(),
			latencyMs: Date.now() - t0,
			qualityScore: engineHealthScore,
			itemsProcessed: pillars.length,
			errorCount: 5 - liveFeedsPresent,
			meta: {
				score: globalTailwindScore,
				bias: macroBias,
				brent: brentPrice,
				spread_bps: spreadBps,
			},
		});

		return report;
	}

	/**
	 * Alias for getGlobalMacroReport to support engine learning orchestrator
	 */
	public async getMacroTransmissionReport(): Promise<GlobalMacroReport> {
		return this.getGlobalMacroReport();
	}

	/**
	 * Simulates portfolio drawdown and sectoral resilience under hypothetical global shock scenarios.
	 */
	public async simulatePortfolioStress(
		holdings: Array<{ symbol?: string; name: string; weight: number; assetClass?: string; sector?: string }>,
		scenario: string = "OIL_SPIKE_95"
	): Promise<StressScenarioResult> {
		const totalWeight = holdings.reduce((sum, h) => sum + (Number(h.weight) || 0), 0) || 100;

		const vulnerableHoldings: StressScenarioResult["vulnerableHoldings"] = [];
		const resilientHoldings: StressScenarioResult["resilientHoldings"] = [];
		let weightedDrawdown = 0;

		if (scenario === "GMIE_CRUDE_SURGE_115") {
			for (const h of holdings) {
				const s = (h.sector || "").toLowerCase();
				const n = (h.name || "").toLowerCase();
				const normalizedWeight = (Number(h.weight) || 0) / totalWeight;

				if (s.includes("paint") || s.includes("tyre") || s.includes("aviation") || s.includes("auto")) {
					const drop = -14.5;
					weightedDrawdown += drop * normalizedWeight;
					vulnerableHoldings.push({
						symbol: h.symbol || h.name,
						name: h.name,
						estimatedImpactPct: drop,
						reason: "Severe raw material cost expansion & margin compression under $115/bbl crude.",
					});
				} else if (s.includes("oil") || s.includes("energy") || n.includes("ongc")) {
					const gain = +11.0;
					weightedDrawdown += gain * normalizedWeight;
					resilientHoldings.push({
						symbol: h.symbol || h.name,
						name: h.name,
						estimatedImpactPct: gain,
						reason: "Upstream exploration realizations surge with crude past $115/bbl.",
					});
				} else if ((h.assetClass || "").toLowerCase() === "gold" || n.includes("gold")) {
					const gain = +12.5;
					weightedDrawdown += gain * normalizedWeight;
					resilientHoldings.push({
						symbol: h.symbol || h.name,
						name: h.name,
						estimatedImpactPct: gain,
						reason: "Gold acts as the primary global stagflation & geopolitical conflict hedge.",
					});
				} else {
					const baseline = -4.5;
					weightedDrawdown += baseline * normalizedWeight;
				}
			}

			return {
				scenarioId: scenario,
				scenarioName: "GMIE Tripwire: Brent Crude $115 & INR ₹92 Shock",
				scenarioDescription: "Simulates severe crude surge driving Indian Current Account Deficit expansion and imported inflation.",
				estimatedPortfolioDrawdownPct: Number(weightedDrawdown.toFixed(2)),
				vulnerableHoldings: vulnerableHoldings.slice(0, 5),
				resilientHoldings: resilientHoldings.slice(0, 5),
				suggestedHedgingAction: "Allocate 15% to Sovereign Gold Bonds & Multi-Asset Allocation funds to absorb crude inflation shock.",
			};
		} else if (scenario === "GMIE_FII_CAPITAL_EXODUS") {
			for (const h of holdings) {
				const s = (h.sector || "").toLowerCase();
				const normalizedWeight = (Number(h.weight) || 0) / totalWeight;

				if (s.includes("bank") || s.includes("finance")) {
					const drop = -18.0;
					weightedDrawdown += drop * normalizedWeight;
					vulnerableHoldings.push({
						symbol: h.symbol || h.name,
						name: h.name,
						estimatedImpactPct: drop,
						reason: "High FII ownership concentration triggers heavy institutional liquidity offloading.",
					});
				} else if (s.includes("pharma") || s.includes("fmcg")) {
					const drop = -3.5;
					weightedDrawdown += drop * normalizedWeight;
					resilientHoldings.push({
						symbol: h.symbol || h.name,
						name: h.name,
						estimatedImpactPct: drop,
						reason: "Domestic consumption and inelastic demand provide defensive shock absorption.",
					});
				} else {
					const baseline = -9.0;
					weightedDrawdown += baseline * normalizedWeight;
				}
			}

			return {
				scenarioId: scenario,
				scenarioName: "GMIE Tripwire: FII ₹50,000 Cr Outflow Panic",
				scenarioDescription: "Simulates aggressive global institutional liquidation testing domestic institutional absorption (IAR).",
				estimatedPortfolioDrawdownPct: Number(weightedDrawdown.toFixed(2)),
				vulnerableHoldings: vulnerableHoldings.slice(0, 5),
				resilientHoldings: resilientHoldings.slice(0, 5),
				suggestedHedgingAction: "Tilt towards DII-favored domestic cyclicals, Pharma, and Short-Duration Arbitrage.",
			};
		} else if (scenario === "GMIE_FED_LIQUIDITY_CONTRACTION") {
			for (const h of holdings) {
				const s = (h.sector || "").toLowerCase();
				const normalizedWeight = (Number(h.weight) || 0) / totalWeight;

				if (/\bit\b|tech|software|info\s*tech/i.test(s)) {
					const drop = -16.5;
					weightedDrawdown += drop * normalizedWeight;
					vulnerableHoldings.push({
						symbol: h.symbol || h.name,
						name: h.name,
						estimatedImpactPct: drop,
						reason: "Discount rate shock compresses high-P/E software valuations despite dollar gains.",
					});
				} else if ((h.assetClass || "").toLowerCase() === "debt") {
					const drop = -4.0;
					weightedDrawdown += drop * normalizedWeight;
					vulnerableHoldings.push({
						symbol: h.symbol || h.name,
						name: h.name,
						estimatedImpactPct: drop,
						reason: "US 10Y yield @ 5.25% compresses sovereign EM spread to historic lows.",
					});
				} else {
					const baseline = -6.5;
					weightedDrawdown += baseline * normalizedWeight;
				}
			}

			return {
				scenarioId: scenario,
				scenarioName: "GMIE Tripwire: US 10Y Yield 5.25% Shock",
				scenarioDescription: "Global risk-off rate shock drives aggressive valuation de-rating in high multiple equities and EM debt.",
				estimatedPortfolioDrawdownPct: Number(weightedDrawdown.toFixed(2)),
				vulnerableHoldings: vulnerableHoldings.slice(0, 5),
				resilientHoldings: resilientHoldings.slice(0, 5),
				suggestedHedgingAction: "Shorten portfolio duration and allocate to low-beta, high-dividend defensive compounders.",
			};
		} else if (scenario === "OIL_SPIKE_95") {
			for (const h of holdings) {
				const s = (h.sector || "").toLowerCase();
				const n = (h.name || "").toLowerCase();
				const normalizedWeight = (Number(h.weight) || 0) / totalWeight;

				if (s.includes("paint") || s.includes("tyre") || s.includes("aviation") || n.includes("asian paints") || n.includes("indigo")) {
					const drop = -8.5;
					weightedDrawdown += drop * normalizedWeight;
					vulnerableHoldings.push({
						symbol: h.symbol || h.name,
						name: h.name,
						estimatedImpactPct: drop,
						reason: "High petrochemical/fuel raw material input sensitivity; gross margins shrink rapidly.",
					});
				} else if (s.includes("oil") || s.includes("energy") || n.includes("ongc") || n.includes("oil india")) {
					const gain = +7.0;
					weightedDrawdown += gain * normalizedWeight;
					resilientHoldings.push({
						symbol: h.symbol || h.name,
						name: h.name,
						estimatedImpactPct: gain,
						reason: "Higher upstream crude realization expands operating cash flows and dividend capacity.",
					});
				} else if ((h.assetClass || "").toLowerCase() === "gold" || n.includes("gold")) {
					const gain = +4.5;
					weightedDrawdown += gain * normalizedWeight;
					resilientHoldings.push({
						symbol: h.symbol || h.name,
						name: h.name,
						estimatedImpactPct: gain,
						reason: "Gold operates as a geopolitical and energy-induced inflation hedge.",
					});
				} else {
					const baseline = -2.5;
					weightedDrawdown += baseline * normalizedWeight;
				}
			}

			return {
				scenarioId: scenario,
				scenarioName: "Global Crude Oil Spike to $95/bbl",
				scenarioDescription: "Simulates a sudden geopolitical supply shock pushing Brent crude from $75 to $95/bbl (+26%).",
				estimatedPortfolioDrawdownPct: Number(weightedDrawdown.toFixed(2)),
				vulnerableHoldings: vulnerableHoldings.slice(0, 5),
				resilientHoldings: resilientHoldings.slice(0, 5),
				suggestedHedgingAction: "Increase Sovereign Gold Bond (SGB) or Multi-Asset allocation by 5–10% to cushion domestic margin contraction.",
			};
		} else if (scenario === "DOLLAR_SURGE_106") {
			for (const h of holdings) {
				const s = (h.sector || "").toLowerCase();
				const normalizedWeight = (Number(h.weight) || 0) / totalWeight;

				if (/\bit\b|tech|software|info\s*tech/i.test(s)) {
					const gain = +5.0;
					weightedDrawdown += gain * normalizedWeight;
					resilientHoldings.push({
						symbol: h.symbol || h.name,
						name: h.name,
						estimatedImpactPct: gain,
						reason: "USD earners expand rupee revenues and operating margins.",
					});
				} else if (s.includes("pharma")) {
					const gain = +3.5;
					weightedDrawdown += gain * normalizedWeight;
					resilientHoldings.push({
						symbol: h.symbol || h.name,
						name: h.name,
						estimatedImpactPct: gain,
						reason: "US FDA approved export formulations benefit from rupee depreciation.",
					});
				} else if (s.includes("bank") || s.includes("finance")) {
					const drop = -4.5;
					weightedDrawdown += drop * normalizedWeight;
					vulnerableHoldings.push({
						symbol: h.symbol || h.name,
						name: h.name,
						estimatedImpactPct: drop,
						reason: "FII risk-off liquidity outflow exerts selling pressure on high-weight banking constituents.",
					});
				} else {
					const baseline = -1.8;
					weightedDrawdown += baseline * normalizedWeight;
				}
			}

			return {
				scenarioId: scenario,
				scenarioName: "US Dollar Index (DXY) Surge to 106.0",
				scenarioDescription: "Simulates global risk-off behavior with DXY rising past 106 and USD/INR testing ₹88+.",
				estimatedPortfolioDrawdownPct: Number(weightedDrawdown.toFixed(2)),
				vulnerableHoldings: vulnerableHoldings.slice(0, 5),
				resilientHoldings: resilientHoldings.slice(0, 5),
				suggestedHedgingAction: "Rebalance towards Nifty IT and global US equity ETFs (`global-diversifier`) to hedge rupee depreciation.",
			};
		} else {
			// US Yield Spike
			for (const h of holdings) {
				const isDebt = (h.assetClass || "").toLowerCase().includes("debt") || (h.assetClass || "").toLowerCase().includes("bond");
				const normalizedWeight = (Number(h.weight) || 0) / totalWeight;

				if (isDebt) {
					const drop = -1.2;
					weightedDrawdown += drop * normalizedWeight;
					vulnerableHoldings.push({
						symbol: h.symbol || h.name,
						name: h.name,
						estimatedImpactPct: drop,
						reason: "Narrowing sovereign yield spread causes mark-to-market bond price softening.",
					});
				} else {
					const drop = -3.2;
					weightedDrawdown += drop * normalizedWeight;
				}
			}

			return {
				scenarioId: scenario,
				scenarioName: "US 10-Year Treasury Yield Spike to 4.75%",
				scenarioDescription: "Simulates global rate shock with US yields spiking, compressing Indian G-Sec spread below 200 bps.",
				estimatedPortfolioDrawdownPct: Number(weightedDrawdown.toFixed(2)),
				vulnerableHoldings: vulnerableHoldings.slice(0, 5),
				resilientHoldings: resilientHoldings.slice(0, 5),
				suggestedHedgingAction: "Shift duration to Short Duration Debt or Arbitrage Funds to protect capital from interest rate volatility.",
			};
		}
	}
}

export const globalMacroTransmissionService = GlobalMacroTransmissionService.getInstance();
