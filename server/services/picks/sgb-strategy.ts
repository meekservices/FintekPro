import { db as writeDb, readDb as db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";
import { BaseStrategy } from "./base-strategy";
import type { StrategyContext } from "./types";
import type { DailyPickData, PickCategory } from "../pick-of-the-day-service";

/** Shape of a raw row returned by the sgb_primary_issues query. */
interface SgbRow {
	id: string | number;
	name: string;
	issuePrice: string | number | null;
	issueStatus: string;
}

/** Shape of a raw commodity price row from the DB. */
interface GoldPriceRow {
	current_price?: string | number | null;
}

export class SGBStrategy extends BaseStrategy {
	category: PickCategory = "sgb";

	// line 10: Promise<DailyPickData | null> — required by BaseStrategy interface
	async generate(context: StrategyContext): Promise<DailyPickData | null> {
		try {
			const sgbList = await db.execute(sql`
        SELECT id, series_name as name, issue_price as "issuePrice", issue_status as "issueStatus"
        FROM sgb_primary_issues WHERE issue_status IN ('open', 'upcoming') LIMIT 5
      `);

			// Drizzle execute() returns Record<string, unknown>[] — cast via unknown to our typed row shape
			const all = (sgbList.rows ?? []) as unknown as SgbRow[];

			// ── Fallback: use gold spot price when no SGB tranches are open ────────
			if (all.length === 0) {
				return this.buildSyntheticSgbPick(context);
			}

			const freshSgb = this.filterRecentPicks(
				all,
				context.recentIds,
				(s) => String(s.id),
			);
			const top = freshSgb[0] ?? all[0];
			if (!top) return this.buildSyntheticSgbPick(context);
			let currentPrice = Number.parseFloat(String(top.issuePrice ?? "0"));
			if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
				const liveGold = await this.getLivePrice(String(top.id || ""));
				if (!liveGold || liveGold <= 0) {
					logger.warn("[SGBStrategy] No authoritative live gold/SGB price available — skipping pick", {
						event: "SGB_NO_LIVE_PRICE",
						instrument: top.name,
					});
					return null;
				}
				currentPrice = liveGold;
			}
			const sgbInterestRate = 2.5; // RBI fixed semi-annual coupon on SGBs

			const { targetPct, stoplossPct } = this.getDynamicTargetStoploss("sgb");
			const targetPrice = Math.round(currentPrice * (1 + targetPct) * 100) / 100;
			const stoplossPrice = Math.round(currentPrice * (1 - stoplossPct) * 100) / 100;

			const rationale = await context.service.generateRationale({
				category: "sgb",
				name: top.name,
				currentPrice,
				targetPrice,
				stoplossPrice,
				metrics: {
					issueStatus: top.issueStatus,
					issuePrice: currentPrice,
					sgbInterestRate,
					tenureYears: 8,
					sovereignGuarantee: true,
					targetAppreciationPct: Math.round(targetPct * 100),
				},
			});

			return {
				category: "sgb",
				instrumentId: String(top.id),
				instrumentName: top.name,
				recoDate: context.today,
				recoPrice: currentPrice,
				targetPrice,
				stoplossPrice,
				currentPrice,
				status: "live",
				expiryDate: this.getExpiryDate(2920), // 8-year SGB tenure
				rationale,
				riskLevel: "low",
				suitableFor: ["Conservative"],
				timeHorizon: this.getTimeHorizon("sgb"),
				confidenceScore: 85,
				sectorCategory: "Sovereign Gold Bond",
				keyMetrics: {
					issueStatus: top.issueStatus,
					issuePrice: currentPrice,
					sgbInterestRate,
					tenureYears: 8,
					suggestedAllocation: 5,
				},
			};
		} catch (error) {
			logger.error("[SGBStrategy] Error:", error instanceof Error ? error : new Error(String(error)));
			return null;
		}
	}

	/**
	 * Scores an SGB row for pick selection.
	 * Open issues score higher since they are immediately investable.
	 *
	 * @param sgb - Raw SgbRow from DB
	 * @returns Score value (higher = preferred)
	 */
	// line 69: was `score(sgb: any)` — now uses typed SgbRow
	score(sgb: SgbRow): number {
		return sgb.issueStatus === "open" ? 90 : 70;
	}

	/**
	 * Fetches the live gold / SGB secondary price.
	 * Tier 0: Direct NSE quote for secondary SGB series (e.g. SGBMAR32) via unifiedStockPriceService.
	 * Tier 1: Authoritative Gold benchmark from Golden Pricing Engine (reads golden_prices internally).
	 * Tier 2: Direct golden_prices query (SSOT fallback).
	 * Tier 3: Yahoo Finance GC=F conversion.
	 *
	 * @param instrumentId - SGB symbol or ID
	 * @returns Traded SGB or gold spot price in INR per gram, or null if unavailable
	 */
	// line 73: Promise<number | null> — required by BaseStrategy interface
	async getLivePrice(instrumentId: string): Promise<number | null> {
		// Tier 0: Secondary market NSE quote if symbol starts with SGB
		if (instrumentId && /^SGB[A-Z0-9]+$/i.test(instrumentId)) {
			try {
				const { unifiedStockPriceService } = await import("../unified-stock-price-service");
				const quote = await unifiedStockPriceService.getPrice(instrumentId.toUpperCase(), "NSE");
				if (quote?.price && quote.price > 4000 && quote.price < 25000) {
					return Math.round(quote.price * 100) / 100;
				}
			} catch (err) {
				logger.debug("[SGBStrategy] Secondary SGB quote lookup failed, falling back to bullion spot", {
					event: "SGB_SECONDARY_QUOTE_ERROR",
					symbol: instrumentId,
					error: err instanceof Error ? err.message : String(err),
				});
			}
		}

		// Tier 1: Direct golden_prices SSOT query first (MCX_GOLD_SPOT / COMM_GOLD_MCX / GOLD > ₹85,000/10g)
		try {
			const { goldenPrices } = await import("../../../shared/schema");
			const { desc, or, eq, inArray, and } = await import("drizzle-orm");
			const gpRows = await db.select({ price: goldenPrices.price })
				.from(goldenPrices)
				.where(and(
					or(
						inArray(goldenPrices.isin, ["MCX_GOLD_SPOT", "COMM_GOLD_MCX", "MCX_GOLD"]),
						inArray(goldenPrices.symbol, ["GOLD", "MCX_GOLD", "COMEX_GOLD"]),
					),
					eq(goldenPrices.assetClass, "commodity"),
				))
				.orderBy(desc(goldenPrices.priceDate))
				.limit(1);
			if (gpRows.length > 0 && gpRows[0].price) {
				const goldPriceRaw = Number.parseFloat(gpRows[0].price);
				if (goldPriceRaw > 85000) return Math.round((goldPriceRaw / 10) * 10) / 10;
			}
		} catch { /* non-fatal */ }

		// Tier 1.5: Live MCX Commodity Feed (reject static baseline 78250)
		try {
			const { commodityMarketService } = await import("../commodity-market-service");
			const mcxRes = await commodityMarketService.getCommodityBenchmarks();
			if (mcxRes.success && mcxRes.meta?.source !== "MCX_CMX_INSTITUTIONAL_BENCHMARK") {
				const goldItem = mcxRes.data?.commodities?.find((c) => c.id === "GOLD");
				if (goldItem?.mcxPrice && goldItem.mcxPrice > 85000) {
					return Math.round((goldItem.mcxPrice / 10) * 10) / 10;
				}
			}
		} catch { /* proceed to GoldenPricingEngine */ }

		// Tier 2: Authoritative Gold benchmark from Golden Pricing Engine (reject stale <= ₹85,000/10g fallback)
		try {
			const { goldenPricingEngine } = await import("../golden-pricing/GoldenPricingEngine");
			const bench = await goldenPricingEngine.getAuthoritativeCommodityBenchmarks();
			if (bench?.gold?.mcxPriceInr && bench.gold.mcxPriceInr > 85000) {
				return Math.round((bench.gold.mcxPriceInr / 10) * 10) / 10;
			}
		} catch (err) {
			logger.debug("[SGBStrategy] GoldenPricing benchmark lookup failed", {
				event: "SGB_GOLDEN_BENCHMARK_ERROR",
				error: err instanceof Error ? err.message : String(err),
			});
		}

		return null;
	}

	/**
	 * Builds a synthetic SGB pick when no active SGB tranches exist in the DB.
	 * Uses gold spot price from commodity_prices, or a benchmark price if unavailable.
	 * The synthetic pick represents the SGB series concept with current gold NAV pricing.
	 */
	private async buildSyntheticSgbPick(
		context: StrategyContext,
	): Promise<DailyPickData | null> {
		let goldPrice: number | null = null;

		// Tier 0: Direct golden_prices query as SSOT (reject stale <= ₹85,000/10g fallback)
		try {
			const { goldenPrices } = await import("../../../shared/schema");
			const { desc, or, inArray, eq, and } = await import("drizzle-orm");
			const gpRows = await db.select({ price: goldenPrices.price, priceDate: goldenPrices.priceDate })
				.from(goldenPrices)
				.where(and(
					or(
						inArray(goldenPrices.isin, ["MCX_GOLD_SPOT", "COMM_GOLD_MCX", "MCX_GOLD"]),
						inArray(goldenPrices.symbol, ["GOLD", "MCX_GOLD", "COMEX_GOLD"]),
					),
					eq(goldenPrices.assetClass, "commodity"),
				))
				.orderBy(desc(goldenPrices.priceDate))
				.limit(1);
			if (gpRows.length > 0 && gpRows[0].price) {
				const priceVal = Number.parseFloat(gpRows[0].price);
				const priceDate = gpRows[0].priceDate ? new Date(gpRows[0].priceDate) : null;
				const ageHours = priceDate ? (Date.now() - priceDate.getTime()) / 3600000 : 999;
				if (priceVal > 85000 && ageHours < 168) {
					goldPrice = Math.round((priceVal / 10) * 10) / 10;
				}
			}
		} catch { /* non-fatal */ }

		// Tier 0.5: Live MCX Commodity Feed (authoritative MCX 24K Gold per 10g -> per 1g; persists back to golden_prices)
		if (!goldPrice) {
			try {
				const { commodityMarketService } = await import("../commodity-market-service");
				const mcxRes = await commodityMarketService.getCommodityBenchmarks();
				if (mcxRes.success && mcxRes.meta?.source !== "MCX_CMX_INSTITUTIONAL_BENCHMARK") {
					const goldItem = mcxRes.data?.commodities?.find((c) => c.id === "GOLD");
					if (goldItem?.mcxPrice && goldItem.mcxPrice > 85000) {
						goldPrice = Math.round((goldItem.mcxPrice / 10) * 10) / 10;
						const today = new Date().toISOString().split("T")[0];
						writeDb.execute(sql`
							INSERT INTO golden_prices (isin, symbol, asset_class, price, price_date, source, confidence_score, created_at, updated_at)
							VALUES ('MCX_GOLD_SPOT', 'MCX_GOLD', 'commodity', ${String(goldItem.mcxPrice)}, ${today}, 'mcx_live_feed', 90, NOW(), NOW())
							ON CONFLICT (isin, price_date) DO UPDATE
							SET price = EXCLUDED.price, updated_at = NOW(), confidence_score = EXCLUDED.confidence_score
						`).catch(() => {});
					}
				}
			} catch { /* proceed to GoldenPricingEngine */ }
		}

		// Tier 1: Authoritative Gold benchmark from Golden Pricing Engine (reject stale <= ₹85,000/10g)
		if (!goldPrice) {
			try {
				const { goldenPricingEngine } = await import("../golden-pricing/GoldenPricingEngine");
				const bench = await goldenPricingEngine.getAuthoritativeCommodityBenchmarks();
				if (bench?.gold?.mcxPriceInr && bench.gold.mcxPriceInr > 85000) {
					goldPrice = Math.round((bench.gold.mcxPriceInr / 10) * 10) / 10;
				}
			} catch { /* proceed to Yahoo */ }
		}

		// Tier 2: Yahoo Finance GC=F (gold futures in USD) converted to INR
		if (!goldPrice) {
			try {
				const yahooFinance = (await import("yahoo-finance2")).default;
				// GC=F = COMEX Gold Futures (USD/troy oz)
				// USDINR=X = USD/INR spot rate
				const [gcQuote, usdInrQuote] = await Promise.all([
					(yahooFinance as any).quote("GC=F").catch(() => null),
					(yahooFinance as any).quote("USDINR=X").catch(() => null),
				]);
				const goldUsdOz = gcQuote?.regularMarketPrice;
				const usdInr = usdInrQuote?.regularMarketPrice ?? 83.5;
				if (goldUsdOz && Number.isFinite(goldUsdOz) && goldUsdOz > 1000) {
					// Convert: USD/troy-oz → INR/gram (1 troy oz = 31.1035 g)
					goldPrice = Math.round((goldUsdOz * usdInr / 31.1035) * 10) / 10;
					// Persist 10g MCX-equivalent price to golden_prices (consistent with >40000 10g convention)
					const goldPrice10g = Math.round(goldPrice * 10 * 100) / 100;
					const today = new Date().toISOString().split("T")[0];
					writeDb.execute(sql`
						INSERT INTO golden_prices (isin, symbol, asset_class, price, price_date, source, confidence_score, created_at, updated_at)
						VALUES ('COMEX_GOLD_USD', 'COMEX_GOLD', 'commodity', ${String(goldPrice10g)}, ${today}, 'yahoo_finance', 60, NOW(), NOW())
						ON CONFLICT (isin, price_date) DO UPDATE
						SET price = EXCLUDED.price, updated_at = NOW(), confidence_score = EXCLUDED.confidence_score
					`).catch((err) => {
						logger.debug("[SGBStrategy] golden_prices write-back skipped", {
							error: err instanceof Error ? err.message : String(err),
						});
					});
				}
			} catch (err) {
				logger.debug("[SGBStrategy] Yahoo GC=F fallback failed", {
					event: "SGB_YAHOO_FALLBACK_ERROR",
					error: err instanceof Error ? err.message : String(err),
				});
			}
		}

		// Fail closed if no authoritative live/golden gold price is available (zero synthetic prices)
		if (!goldPrice || !Number.isFinite(goldPrice) || goldPrice <= 1000) {
			logger.warn("[SGBStrategy] No live/golden gold price available for secondary SGB pick — skipping", {
				event: "SGB_NO_AUTHORITATIVE_PRICE",
			});
			return null;
		}
		const currentPrice = goldPrice;

		// SGB target: strictly enforce 2:1 Risk-to-Reward invariant via getDynamicTargetStoploss
		const { targetPct, stoplossPct } = this.getDynamicTargetStoploss("sgb");
		const targetPrice = Math.round(currentPrice * (1 + targetPct) * 100) / 100;
		const stoplossPrice = Math.round(currentPrice * (1 - stoplossPct) * 100) / 100;
		const sgbInterestRate = 2.5;

		const SGB_SECONDARY_POOL = [
			{
				id: "SGBMAR32",
				symbol: "SGBMAR32",
				name: "SGB 2023-24 Series IV (SGBMAR32)",
				series: "2023-24 Series IV",
				tenureYears: 8,
			},
			{
				id: "SGBDEC31",
				symbol: "SGBDEC31",
				name: "SGB 2023-24 Series III (SGBDEC31)",
				series: "2023-24 Series III",
				tenureYears: 7,
			},
			{
				id: "SGBSEP31",
				symbol: "SGBSEP31",
				name: "SGB 2023-24 Series II (SGBSEP31)",
				series: "2023-24 Series II",
				tenureYears: 7,
			},
			{
				id: "SGBMAR31",
				symbol: "SGBMAR31",
				name: "SGB 2022-23 Series IV (SGBMAR31)",
				series: "2022-23 Series IV",
				tenureYears: 6,
			},
			{
				id: "SGBDEC30",
				symbol: "SGBDEC30",
				name: "SGB 2022-23 Series III (SGBDEC30)",
				series: "2022-23 Series III",
				tenureYears: 6,
			},
			{
				id: "SGBMAY29",
				symbol: "SGBMAY29",
				name: "SGB 2021-22 Series I (SGBMAY29)",
				series: "2021-22 Series I",
				tenureYears: 5,
			},
		];

		const freshPool = SGB_SECONDARY_POOL.filter(
			(s) => !context.recentIds.has(s.id) && !context.recentIds.has(s.name) && !context.recentIds.has(s.name.toLowerCase()),
		);
		const pool = freshPool.length > 0 ? freshPool : SGB_SECONDARY_POOL;
		const istDay = Math.floor((Date.now() + 5.5 * 3600000) / 86400000);
		const chosen = pool[istDay % pool.length];

		let rationale: string;
		try {
			rationale = await context.service.generateRationale({
				category: "sgb",
				name: chosen.name,
				currentPrice,
				targetPrice,
				stoplossPrice,
				metrics: {
					issueStatus: "secondary_market",
					series: chosen.series,
					issuePrice: currentPrice,
					sgbInterestRate,
					tenureYears: chosen.tenureYears,
					sovereignGuarantee: true,
					goldSpotPrice: currentPrice,
				},
			});
		} catch {
			rationale = `Sovereign Gold Bonds (${chosen.name}) are government securities denominated in grams of gold. They offer a fixed interest of 2.5% p.a. plus capital appreciation tied to gold prices with complete sovereign backing.`;
		}

		logger.info(`[SGBStrategy] Picked ${chosen.name} @ gold price ₹${currentPrice}/g (source: ${goldPrice ? 'live' : 'benchmark'})`);

		return {
			category: "sgb",
			instrumentId: chosen.id,
			instrumentName: chosen.name,
			symbol: chosen.symbol,
			recoDate: context.today,
			recoPrice: currentPrice,
			targetPrice,
			stoplossPrice,
			currentPrice,
			status: "live",
			expiryDate: this.getExpiryDate(365), // 1-year horizon for secondary market
			rationale,
			riskLevel: "low",
			suitableFor: ["Conservative"],
			timeHorizon: this.getTimeHorizon("sgb"),
			confidenceScore: 82,
			sectorCategory: "Sovereign Gold Bond",
			keyMetrics: {
				issueStatus: "secondary_market",
				series: chosen.series,
				issuePrice: currentPrice,
				sgbInterestRate,
				tenureYears: chosen.tenureYears,
				sovereignGuarantee: true,
				investmentType: "Sovereign Gold Bond",
				suggestedAllocation: 5,
			},
		};
	}
}
