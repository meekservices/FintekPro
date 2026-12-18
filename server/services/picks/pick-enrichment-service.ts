import { logger } from "../../logger";
import { db, readDb } from "../../db";
import {
	listedStocks,
	mutualFunds,
	bondCatalog,
	unlistedCompanies,
	globalInstruments,
	instrumentMaster,
	dailyPicks,
} from "@shared/schema";
import { eq, sql, inArray, and } from "drizzle-orm";
import { calculateSuggestedAllocation, isPickExpired } from "../pick-of-the-day-service";
import { upstoxMarketDataService } from "../upstox-market-data-service";
import { mapToBroadSector, BROAD_SECTORS } from "./stock-strategy";
import { resolveCanonicalEquityIdentity } from "../instrument-lifecycle-manager";
import {
	computeDynamicInstrumentSignal,
	getPickVisibilityEndDate,
	isPickExpiredAt,
	isWithinHorizonPlusOneMonth,
} from "@shared/pick-signals";

import { REGULATORY_DISCLAIMER } from "../../utils/compliance-utils";
export { REGULATORY_DISCLAIMER };

export const DATA_SOURCES: Record<
	string,
	{ name: string; type: string; refreshInterval: string }
> = {
	listed_stocks: {
		name: "Live Exchange Feed (NSE/BSE)",
		type: "Real-time Live LTP",
		refreshInterval: "Live Tick / Market Hours",
	},
	mutual_funds: {
		name: "AMFI NAV Service",
		type: "End-of-day NAV",
		refreshInterval: "Daily after 11:30 PM IST",
	},
	bonds: {
		name: "NSE/BSE Bond Catalog",
		type: "Daily pricing",
		refreshInterval: "Daily",
	},
	global_stocks: {
		name: "Alpha Vantage / Yahoo Finance",
		type: "Near real-time",
		refreshInterval: "Every 30 minutes",
	},
	etfs: {
		name: "NSE/Yahoo Finance",
		type: "Near real-time",
		refreshInterval: "Every 30 minutes",
	},
	reits_invits: {
		name: "NSE India / Yahoo Finance",
		type: "Daily pricing",
		refreshInterval: "Every 6 hours",
	},
	sgb: {
		name: "RBI / Gold Spot Price",
		type: "Gold-linked valuation",
		refreshInterval: "Daily",
	},
	unlisted: {
		name: "FintekPro OTC Desk",
		type: "Dealer quote",
		refreshInterval: "On update",
	},
	derivatives: {
		name: "NSE F&O Data / Options Chain",
		type: "Real-time (15-min delay)",
		refreshInterval: "Every 4 hours",
	},
	fixed_deposits: {
		name: "RBI / Issuer Rate Cards",
		type: "Current interest rates",
		refreshInterval: "Weekly",
	},
};

export async function getLiveInstrumentPrice(
	pick: any,
	batchMap?: Map<string, any>,
): Promise<number | null> {
	try {
		switch (pick.category) {
			case "listed_stocks": {
				const sym = pick.symbol;
				let isin = pick.isin;

				// Granules ISIN correction & canonical corporate rename/symbol resolution
				if (sym?.toUpperCase() === "GRANULES") {
					isin = "INE101D01020";
					pick.isin = "INE101D01020";
				}
				const canonical = resolveCanonicalEquityIdentity({
					isin,
					symbol: sym,
					name: pick.instrumentName,
				});
				if (canonical) {
					pick.instrumentName = canonical.name;
					pick.symbol = canonical.symbol;
					isin = canonical.isin;
					pick.isin = canonical.isin;
				}

				// 0. Check pre-fetched Upstox batch quote map first (instant 0ms in-memory hit)
				if (batchMap && (isin || sym)) {
					const cached = (isin ? batchMap.get(isin.toUpperCase()) : null) || (sym ? batchMap.get(sym.toUpperCase()) : null);
					if (cached?.last_price && cached.last_price > 0) {
						// Outlier check: Granules is an API pharma stock trading under 1500; Grasim quote (~2882) was an ISIN typo
						if (sym?.toUpperCase() === "GRANULES" && cached.last_price > 2000) {
							logger.warn("[POTD] Rejecting outlier batch price > 2000 for GRANULES");
						} else {
							pick.priceDataSource = "Live Exchange Feed";
							pick.dataFreshness = "live";
							return cached.last_price;
						}
					}
				}

				// 0.5 Check Shared Redis Price Cache (< 1ms)
				if (sym || isin) {
					try {
						const { getSharedRedis } = await import("../../utils/redis-client");
						const redis = await getSharedRedis();
						if (redis) {
							const id = (sym || isin)!.toUpperCase();
							const rVal = await redis.get(`golden:price:${id}`) || await redis.get(`upstox:quote:NSE:${id}`);
							if (rVal) {
								const parsed = JSON.parse(rVal);
								const price = parsed.last_price || parsed.price;
								if (price && price > 0) {
									pick.priceDataSource = parsed.source || "Live Exchange Feed (Redis)";
									pick.dataFreshness = "live";
									return price;
								}
							}
						}
					} catch (err) {
						logger.debug("[PickUtils] Redis cache read failed", {
							event: "PICK_UTILS_REDIS_READ_ERROR",
							error: err instanceof Error ? err.message : String(err),
						});
					}
				}

				// 1. Upstox Licensed Live Exchange Feed (Priority 1 for real-time market hours)
				if (upstoxMarketDataService.isReady()) {
					const queryTarget = sym?.toUpperCase() === "GRANULES" ? "INE101D01020" : (isin || sym);
					if (queryTarget) {
						try {
							const uRes = await upstoxMarketDataService.getQuote(queryTarget, "NSE");
							if (uRes.success && uRes.data?.last_price && uRes.data.last_price > 0) {
								if (sym?.toUpperCase() === "GRANULES" && uRes.data.last_price > 2000) {
									logger.warn("[POTD] Rejecting outlier Upstox price > 2000 for GRANULES");
								} else {
									pick.priceDataSource = "Live Exchange Feed";
									pick.dataFreshness = "live";
									return uRes.data.last_price;
								}
							}
						} catch { /* proceed to DB/Yahoo */ }
					}
				}

				let row: any[] = [];
				try {
					row = await db
						.select({
							currentPrice: listedStocks.currentPrice,
							symbol: listedStocks.symbol,
							isin: listedStocks.isin,
							bseCode: listedStocks.bseCode,
						})
						.from(listedStocks)
						.where(eq(listedStocks.id, pick.instrumentId))
						.limit(1);
				} catch { /* DB read skipped if instrumentId invalid */ }

				// If DB has ISIN and first call didn't have it, retry Upstox with ISIN
				const dbIsin = sym?.toUpperCase() === "GRANULES"
					? "INE101D01020"
					: (canonical?.isin || row[0]?.isin);
				if (upstoxMarketDataService.isReady() && dbIsin && !isin) {
					try {
						const uRes = await upstoxMarketDataService.getQuote(dbIsin, "NSE");
						if (uRes.success && uRes.data?.last_price && uRes.data.last_price > 0) {
							if (sym?.toUpperCase() === "GRANULES" && uRes.data.last_price > 2000) {
								// skip outlier
							} else {
								pick.priceDataSource = "Live Exchange Feed";
								pick.dataFreshness = "live";
								return uRes.data.last_price;
							}
						}
					} catch { /* proceed */ }
				}

				const dbPrice = row[0]?.currentPrice ? Number.parseFloat(row[0].currentPrice) : null;
				if (dbPrice && dbPrice > 0) {
					// Guard against contaminated Grasim price in DB for Granules
					if (sym?.toUpperCase() === "GRANULES" && dbPrice > 2000) {
						logger.warn("[POTD] Stored DB price for GRANULES is contaminated (>2000), falling back to Golden Pricing");
					} else {
						return dbPrice;
					}
				}

				// Stale or missing in DB — consult Golden Pricing Engine (Upstox -> Bhavcopy -> IndianAPI -> Yahoo)
				const symbolForGp = sym?.toUpperCase() === "GRANULES"
					? "GRANULES"
					: (canonical?.symbol || row[0]?.symbol || pick.symbol);
				if (symbolForGp) {
					try {
						const { goldenPricingEngine } = await import("../golden-pricing/GoldenPricingEngine");
						const gpRes = await goldenPricingEngine.getAuthoritativePrice({
							isin: dbIsin || pick.isin,
							symbol: symbolForGp,
							assetClass: "equity",
						});
						if (gpRes?.price && gpRes.price > 0) {
							pick.priceDataSource = gpRes.source || "Golden Pricing Engine";
							pick.dataFreshness = "live";
							return gpRes.price;
						}
					} catch (err) {
						logger.debug("[PickUtils] GoldenPricing fallback failed", {
							event: "PICK_UTILS_GOLDEN_PRICING_ERROR",
							symbol: symbolForGp,
							error: err instanceof Error ? err.message : String(err),
						});
					}
				}

				// DB price missing/zero — try Yahoo Finance live feed (.NS for NSE, .BO for BSE symbol/scrip code)
				const symbolForYf = sym?.toUpperCase() === "GRANULES"
					? "GRANULES"
					: (canonical?.symbol || row[0]?.symbol || pick.symbol);
				const bseCodeForYf = row[0]?.bseCode || canonical?.bseCode;
				if (symbolForYf || bseCodeForYf) {
					try {
						const yahooFinance = (await import("yahoo-finance2")).default;
						const q = (symbolForYf ? await (yahooFinance as any).quote(`${symbolForYf}.NS`).catch(() => null) : null)
							|| (symbolForYf ? await (yahooFinance as any).quote(`${symbolForYf}.BO`).catch(() => null) : null)
							|| (bseCodeForYf ? await (yahooFinance as any).quote(`${bseCodeForYf}.BO`).catch(() => null) : null);
						const yPrice = q?.regularMarketPrice ?? q?.ask;
						if (yPrice && Number.isFinite(Number(yPrice)) && Number(yPrice) > 0) {
							const lp = Math.round(Number(yPrice) * 100) / 100;
							// Write back to DB so next request uses cached price
							db.update(listedStocks)
								.set({ currentPrice: String(lp) })
								.where(eq(listedStocks.id, pick.instrumentId))
								.catch((err) => logger.warn('[PickUtils] DB price write-back failed', { error: String(err) }));
							return lp;
						}
					} catch { /* Yahoo Finance unavailable */ }
				}
				return null;
			}
			case "mutual_funds": {
				let nav: number | null = null;
				try {
					const row = await db
						.select({ nav: mutualFunds.nav })
						.from(mutualFunds)
						.where(eq(mutualFunds.schemeCode, pick.instrumentId))
						.limit(1);
					nav = row[0]?.nav ? Number.parseFloat(row[0].nav) : null;
				} catch (err) {
					logger.debug("[PickUtils] MF DB NAV lookup failed", {
						event: "PICK_UTILS_MF_DB_ERROR",
						instrumentId: pick.instrumentId,
						error: err instanceof Error ? err.message : String(err),
					});
				}
				if (nav && nav > 0) return nav;
				// Fallback to MFAPI if DB is missing or zero
				if (pick.instrumentId && /^\d+$/.test(String(pick.instrumentId))) {
					try {
						const mfRes = await fetch(`https://api.mfapi.in/mf/${pick.instrumentId}/latest`, {
							signal: AbortSignal.timeout(2500),
						});
						if (mfRes.ok) {
							const mData = (await mfRes.json()) as any;
							if (mData?.data?.[0]?.nav) {
								return Number.parseFloat(mData.data[0].nav);
							}
						}
					} catch (err) {
						logger.debug("[PickUtils] MFAPI fallback failed", {
							event: "PICK_UTILS_MFAPI_ERROR",
							instrumentId: pick.instrumentId,
							error: err instanceof Error ? err.message : String(err),
						});
					}
				}
				return null;
			}
			case "bonds": {
				const row = await db
					.select({ cleanPrice: bondCatalog.cleanPrice, isin: bondCatalog.isin })
					.from(bondCatalog)
					.where(eq(bondCatalog.id, pick.instrumentId))
					.limit(1);
				const clean = row[0]?.cleanPrice ? Number.parseFloat(row[0].cleanPrice) : null;
				if (clean && clean > 0) return clean;

				// Try golden prices for bond by ISIN
				const bondIsin = pick.isin || row[0]?.isin;
				if (bondIsin) {
					try {
						const { getLatestGoldenPrice } = await import("../golden-pricing/GoldenPricingEngine");
						const gpRow = await getLatestGoldenPrice(bondIsin);
						const gpPrice = gpRow?.price ? Number.parseFloat(gpRow.price) : 0;
						if (gpPrice > 0) {
							pick.priceDataSource = "Golden Pricing (Bond ISIN)";
							pick.dataFreshness = "live";
							return gpPrice;
						}
					} catch (err) {
						logger.debug("[PickUtils] Bond golden price lookup failed", {
							event: "PICK_UTILS_BOND_GOLDEN_ERROR",
							isin: bondIsin,
							error: err instanceof Error ? err.message : String(err),
						});
					}
				}
				return null;
			}
			case "unlisted": {
				const row = await db
					.select({ publishedBuyPrice: unlistedCompanies.publishedBuyPrice })
					.from(unlistedCompanies)
					.where(eq(unlistedCompanies.id, pick.instrumentId))
					.limit(1);
				return row[0]?.publishedBuyPrice
					? Number.parseFloat(row[0].publishedBuyPrice)
					: null;
			}
			case "etfs": {
				const queryTarget = pick.isin || pick.symbol;
				if (batchMap && queryTarget) {
					const cached = (pick.isin ? batchMap.get(pick.isin.toUpperCase()) : null) || (pick.symbol ? batchMap.get(pick.symbol.toUpperCase()) : null);
					if (cached?.last_price && cached.last_price > 0) {
						pick.priceDataSource = "Live Exchange Feed";
						pick.dataFreshness = "live";
						return cached.last_price;
					}
				}
				if (upstoxMarketDataService.isReady() && queryTarget) {
					try {
						const uRes = await upstoxMarketDataService.getQuote(queryTarget, "NSE");
						if (uRes.success && uRes.data?.last_price && uRes.data.last_price > 0) {
							pick.priceDataSource = "Live Exchange Feed";
							pick.dataFreshness = "live";
							return uRes.data.last_price;
						}
					} catch (err) {
						logger.debug("[PickUtils] ETF Upstox quote failed", {
							event: "PICK_UTILS_ETF_UPSTOX_ERROR",
							target: queryTarget,
							error: err instanceof Error ? err.message : String(err),
						});
					}
				}
				// If numeric scheme code, fetch latest NAV from MFAPI
				const code = pick.symbol || pick.instrumentId;
				if (code && /^\d+$/.test(String(code))) {
					try {
						const mfRes = await fetch(`https://api.mfapi.in/mf/${code}/latest`, {
							signal: AbortSignal.timeout(2500),
						});
						if (mfRes.ok) {
							const mData = (await mfRes.json()) as any;
							if (mData?.data?.[0]?.nav) {
								const nav = Number.parseFloat(mData.data[0].nav);
								if (nav > 0) {
									pick.priceDataSource = "AMFI NAV Service";
									pick.dataFreshness = "live";
									return nav;
								}
							}
						}
					} catch (err) {
						logger.debug("[PickUtils] ETF MFAPI fallback failed", {
							event: "PICK_UTILS_ETF_MFAPI_ERROR",
							code,
							error: err instanceof Error ? err.message : String(err),
						});
					}
				}
				// Live Yahoo Finance (.NS / .BO) fallback for NSE/BSE ETFs when Upstox misses symbol/ISIN
				if (pick.symbol && !/^\d+$/.test(String(pick.symbol))) {
					try {
						const yahooFinance = (await import("yahoo-finance2")).default;
						const sym = String(pick.symbol).trim().toUpperCase();
						const q =
							(await (yahooFinance as any).quote(`${sym}.NS`).catch(() => null)) ||
							(await (yahooFinance as any).quote(`${sym}.BO`).catch(() => null));
						const yfPrice = Number(q?.regularMarketPrice ?? 0);
						if (Number.isFinite(yfPrice) && yfPrice > 0) {
							pick.priceDataSource = "NSE/Yahoo Finance";
							pick.dataFreshness = "live";
							return Math.round(yfPrice * 100) / 100;
						}
					} catch {
						// Non-fatal: fall through to guarded instrumentMaster lookup
					}
				}
				let row: any[] = [];
				try {
					row = await db
						.select({ lastPrice: instrumentMaster.lastPrice })
						.from(instrumentMaster)
						.where(eq(instrumentMaster.id, pick.instrumentId))
						.limit(1);
				} catch (err) {
					logger.debug("[PickUtils] ETF instrumentMaster lookup failed", {
						event: "PICK_UTILS_ETF_MASTER_ERROR",
						instrumentId: pick.instrumentId,
						error: err instanceof Error ? err.message : String(err),
					});
				}
				const masterPrice = row[0]?.lastPrice ? Number.parseFloat(row[0].lastPrice) : null;
				const recoP = pick.recoPrice ? Number.parseFloat(String(pick.recoPrice)) : 0;
				// Guard: never let a months-old stale instrumentMaster.lastPrice (>12% below/above recoPrice)
				// trigger a false Day-0 stoploss_hit (e.g. BANKBEES ₹532.80 stale vs ₹665.19 live NSE).
				if (masterPrice && recoP > 0 && Math.abs(masterPrice - recoP) / recoP > 0.12) {
					logger.warn("[PickUtils] Ignoring stale ETF instrumentMaster.lastPrice divergence", {
						event: "ETF_STALE_MASTER_PRICE_BLOCKED",
						symbol: pick.symbol,
						masterPrice,
						recoPrice: recoP,
					});
					return null;
				}
				return masterPrice;
			}
			case "global_stocks": {
				let row: any[] = [];
				try {
					row = await db
						.select({ lastPrice: globalInstruments.lastPrice, symbol: globalInstruments.symbol })
						.from(globalInstruments)
						.where(eq(globalInstruments.id, pick.instrumentId))
						.limit(1);
				} catch (err) {
					logger.debug("[PickUtils] Global stock DB lookup failed", {
						event: "PICK_UTILS_GLOBAL_DB_ERROR",
						instrumentId: pick.instrumentId,
						error: err instanceof Error ? err.message : String(err),
					});
				}
				const dbPrice = row[0]?.lastPrice ? Number.parseFloat(row[0].lastPrice) : null;
				if (dbPrice && dbPrice > 0) return dbPrice;

				// Stale or missing — resolve through Golden Pricing Engine (Alpaca -> Alpha Vantage -> Yahoo Finance)
				const sym = pick.symbol || row[0]?.symbol;
				if (sym) {
					try {
						const { fetchUSStockPrice } = await import("../golden-pricing/GoldenPricingEngine");
						const uRes = await fetchUSStockPrice(sym);
						if (uRes?.price && uRes.price > 0) {
							pick.priceDataSource = uRes.source;
							pick.dataFreshness = "live";
							return uRes.price;
						}
					} catch (err) {
						logger.debug("[PickUtils] US stock quote lookup failed", {
							event: "PICK_UTILS_US_QUOTE_ERROR",
							symbol: sym,
							error: err instanceof Error ? err.message : String(err),
						});
					}
				}
				return null;
			}
			case "reits_invits": {
				const queryTarget = pick.isin || pick.symbol;
				if (batchMap && queryTarget) {
					const cached = (pick.isin ? batchMap.get(pick.isin.toUpperCase()) : null) || (pick.symbol ? batchMap.get(pick.symbol.toUpperCase()) : null);
					if (cached?.last_price && cached.last_price > 0) {
						pick.priceDataSource = "Live Exchange Feed";
						pick.dataFreshness = "live";
						return cached.last_price;
					}
				}
				if (upstoxMarketDataService.isReady() && !batchMap && queryTarget) {
					try {
						const uRes = await upstoxMarketDataService.getLTP(queryTarget, "NSE");
						if (uRes.success && uRes.data?.last_price && uRes.data.last_price > 0) {
							pick.priceDataSource = "Live Exchange Feed";
							pick.dataFreshness = "live";
							return uRes.data.last_price;
						}
					} catch (err) {
						logger.debug("[PickUtils] REIT Upstox quote failed", {
							event: "PICK_UTILS_REIT_UPSTOX_ERROR",
							target: queryTarget,
							error: err instanceof Error ? err.message : String(err),
						});
					}
				}
				const result = await readDb.execute(sql`
          SELECT current_price FROM reits WHERE id::text = ${pick.instrumentId}
          UNION ALL SELECT current_price FROM invits WHERE id::text = ${pick.instrumentId}
          LIMIT 1
        `);
				const reitRow = (result as any).rows?.[0] || (result as any)[0];
				const dbReitPrice = reitRow?.current_price ? Number.parseFloat(reitRow.current_price) : null;
				if (dbReitPrice && dbReitPrice > 0) return dbReitPrice;
				// DB stale — try Yahoo Finance with NSE suffix (REITs like INDIGRID, EMBASSY trade on NSE)
				const reitSym = pick.symbol;
				if (reitSym) {
					try {
						const yahooFinance = (await import("yahoo-finance2")).default;
						const q = await (yahooFinance as any).quote(`${reitSym}.NS`).catch(() => null);
						const yPrice = q?.regularMarketPrice;
						if (yPrice && Number.isFinite(Number(yPrice)) && Number(yPrice) > 0) {
							return Math.round(Number(yPrice) * 100) / 100;
						}
					} catch { /* Yahoo Finance unavailable */ }
				}
				return null;
			}
			case "sgb": {
				// Priority 0: Authoritative golden_prices SSOT (MCX_GOLD_SPOT / COMM_GOLD_MCX / GOLD > ₹85,000/10g)
				try {
					const gpRes = await readDb.execute(sql`
            SELECT price
            FROM golden_prices
            WHERE (isin IN ('MCX_GOLD_SPOT', 'COMM_GOLD_MCX', 'MCX_GOLD') OR UPPER(symbol) IN ('GOLD', 'MCX_GOLD', 'COMEX_GOLD'))
              AND asset_class = 'commodity'
              AND price IS NOT NULL
              AND price::numeric > 85000
            ORDER BY price_date DESC, updated_at DESC
            LIMIT 1
          `);
					const gpRow = (gpRes as any).rows?.[0] || (gpRes as any)[0];
					if (gpRow?.price) {
						const gpVal = Number.parseFloat(gpRow.price);
						if (gpVal > 85000) {
							pick.priceDataSource = "Golden Pricing (MCX Bullion)";
							pick.dataFreshness = "live";
							return Math.round((gpVal / 10) * 10) / 10;
						}
					}
				} catch { /* fall through */ }

				// Priority 1: Authoritative Gold benchmark from Golden Pricing Engine (reject stale <= ₹85,000/10g baseline)
				try {
					const { goldenPricingEngine } = await import("../golden-pricing/GoldenPricingEngine");
					const bench = await goldenPricingEngine.getAuthoritativeCommodityBenchmarks();
					if (bench?.gold?.mcxPriceInr && bench.gold.mcxPriceInr > 85000) {
						pick.priceDataSource = "MCX India (Golden Engine)";
						pick.dataFreshness = "live";
						return Math.round((bench.gold.mcxPriceInr / 10) * 10) / 10;
					}
				} catch (err) {
					logger.debug("[PickUtils] SGB golden benchmark lookup failed", {
						event: "PICK_UTILS_SGB_GOLDEN_ERROR",
						error: err instanceof Error ? err.message : String(err),
					});
				}

				let goldResult: any = null;
				try {
					goldResult = await readDb.execute(sql`
            SELECT price AS current_price, last_updated FROM commodity_prices WHERE symbol = 'GOLD' ORDER BY last_updated DESC LIMIT 1
          `);
				} catch {
					goldResult = { rows: [] };
				}
				const goldRow = (goldResult as any).rows?.[0] || (goldResult as any)[0];
				if (goldRow?.current_price) {
					const priceVal = Number.parseFloat(goldRow.current_price);
					const ageHours = goldRow.last_updated
						? (Date.now() - new Date(goldRow.last_updated).getTime()) / 3600000
						: 999;
					// Only use DB gold price if fresh (< 7 days) and in expected INR/gram range
					if (priceVal > 4000 && ageHours < 168) return priceVal;
				}
				// DB stale — fetch gold from Yahoo Finance (GC=F + USDINR=X)
				try {
					const yahooFinance = (await import("yahoo-finance2")).default;
					const [gcQ, usdInrQ] = await Promise.all([
						(yahooFinance as any).quote("GC=F").catch(() => null),
						(yahooFinance as any).quote("USDINR=X").catch(() => null),
					]);
					const goldUsd = gcQ?.regularMarketPrice;
					const usdInr = usdInrQ?.regularMarketPrice ?? 83.5;
					if (goldUsd && Number.isFinite(goldUsd) && goldUsd > 1000) {
						return Math.round((goldUsd * usdInr / 31.1035) * 10) / 10;
					}
				} catch { /* Yahoo Finance unavailable */ }
				return null;
			}
			case "derivatives": {
				// For derivatives: return current option strategy value (premium * lotSize)
				const derivSym = pick.symbol || pick.instrumentId;
				if (!derivSym) return null;
				try {
					const km = typeof pick.keyMetrics === "string" ? JSON.parse(pick.keyMetrics) : (pick.keyMetrics || {});
					const lotSize: number = Number(km.lotSize) || ({ NIFTY: 25, BANKNIFTY: 15, FINNIFTY: 40 } as Record<string, number>)[derivSym] || 50;

					// If recommendation is brand new (Day 0), baseline to entry price unless market is actively moving with verified quotes
					const isDay0 = (pick.daysHeld ?? 0) === 0;

					const { derivativesService } = await import("../derivatives-service");
					const chain = await (derivativesService as any).getOptionsChain(derivSym);

					// If strategy has defined legs, price the exact portfolio of legs from options chain
					if (Array.isArray(km.legs) && km.legs.length > 0 && chain?.options) {
						let totalUnitValue = 0;
						let allLegsFound = true;

						for (const leg of km.legs) {
							const list = String(leg.type).toUpperCase() === "CE" ? chain.options.calls : chain.options.puts;
							const opt = list?.find((o: any) => o.strikePrice === leg.strikePrice);
							if (opt?.lastPrice && opt.lastPrice > 0) {
								const qty = Number(leg.quantity || 1);
								// For credit / seller legs (SELL), cost to close is positive debit
								// For buyer legs (BUY), value to close is recovery (credit)
								if (String(leg.action).toUpperCase() === "SELL") {
									totalUnitValue += opt.lastPrice * qty;
								} else {
									totalUnitValue -= opt.lastPrice * qty;
								}
							} else {
								allLegsFound = false;
								break;
							}
						}

						if (allLegsFound && totalUnitValue > 0) {
							return Math.round(totalUnitValue * lotSize * 100) / 100;
						}
					}

					// Single leg or fallback strike lookup
					const strikePrice: number = km.strikePrice;
					const strategy: string = km.strategy || "Long Call";
					const callOption = strikePrice && chain?.options?.calls?.find((c: any) => c.strikePrice === strikePrice);
					const putOption = strikePrice && chain?.options?.puts?.find((p: any) => p.strikePrice === strikePrice);
					const callPrice = callOption?.lastPrice || 0;
					const putPrice = putOption?.lastPrice || 0;

					let premiumNow = 0;
					// Multi-leg spread netting: if legs array exists (e.g. Bull Call Spread / Iron Condor),
					// compute net spread value across legs instead of gross single-leg callPrice.
					if (Array.isArray(km.legs) && km.legs.length >= 2 && chain?.options) {
						let netLegPremium = 0;
						let allLegsPriced = true;
						for (const leg of km.legs) {
							const legType = String(leg.type || "").toUpperCase();
							const list = legType === "PE" || legType === "PUT" ? chain.options.puts : chain.options.calls;
							const match = list?.find((o: any) => Number(o.strikePrice) === Number(leg.strikePrice));
							const px = Number(match?.lastPrice || 0);
							if (px <= 0) {
								allLegsPriced = false;
								break;
							}
							const sign = String(leg.action || "").toUpperCase() === "SELL" ? -1 : 1;
							netLegPremium += sign * px * (Number(leg.quantity) || 1);
						}
						if (allLegsPriced && Math.abs(netLegPremium) > 0) {
							premiumNow = Math.abs(netLegPremium);
						}
					} else if (strategy.includes("Straddle") || strategy.includes("Strangle")) {
						premiumNow = callPrice + putPrice;
					} else if (strategy.toLowerCase().includes("put") || strategy.toLowerCase().includes("bear")) {
						premiumNow = putPrice;
					} else if (strategy.toLowerCase().includes("call") || strategy.toLowerCase().includes("bull")) {
						premiumNow = callPrice;
					}

					if (premiumNow > 0) {
						return Math.round(premiumNow * lotSize * 100) / 100;
					}

					// If option chain quotes are offline/incomplete:
					// On Day 0, return recoPrice (entry price) so return is 0.00% without distortion.
					// Never synthesize artificial spot * 0.0045 which creates phantom gains/losses.
					if (isDay0 && pick.recoPrice) {
						return Number.parseFloat(pick.recoPrice);
					}
					return null;
				} catch { return null; }
			}
			case "fixed_deposits": {
				// FDs don't have a market price — return the stored recoPrice (principal investment)
				return pick.recoPrice ? Number.parseFloat(pick.recoPrice) : 100_000;
			}
			case "commodities": {
				const commSym = (pick.symbol || "").toUpperCase();
				const recoNum = pick.recoPrice ? Number.parseFloat(String(pick.recoPrice)) : 0;
				const STATIC_BASELINE_PRICES = new Set([78250, 91500, 7250, 825.5, 274.6]);
				try {
					const { commodityMarketService } = await import("../commodity-market-service");
					const mcxRes = await commodityMarketService.getCommodityBenchmarks();
					if (
						mcxRes.success &&
						mcxRes.data?.commodities &&
						mcxRes.meta?.source !== "MCX_CMX_INSTITUTIONAL_BENCHMARK"
					) {
						const cleanId = String(pick.instrumentId || commSym)
							.toUpperCase()
							.replace("MCX_", "")
							.replace("NCDEX_", "");
						const match = mcxRes.data.commodities.find(
							(c) =>
								c.id === cleanId ||
								c.mcxSymbol.toUpperCase() === cleanId ||
								c.mcxSymbol.toUpperCase() === commSym,
						);
						if (match && match.mcxPrice > 0 && !STATIC_BASELINE_PRICES.has(match.mcxPrice)) {
							const jumpRatio = recoNum > 0 ? Math.abs(match.mcxPrice - recoNum) / recoNum : 0;
							if (jumpRatio <= 0.22) {
								pick.priceDataSource = "MCX India (Live Commodity Feed)";
								pick.dataFreshness = "live";
								return match.mcxPrice;
							}
						}
					}

					const { goldenPricingEngine } = await import("../golden-pricing/GoldenPricingEngine");
					const bench = await goldenPricingEngine.getAuthoritativeCommodityBenchmarks();
					const acceptIfPlausible = (px: number | undefined, minPx: number, maxPx: number, src: string): number | null => {
						if (!px || px < minPx || px > maxPx || STATIC_BASELINE_PRICES.has(px)) return null;
						if (recoNum > 0 && Math.abs(px - recoNum) / recoNum > 0.22) return null;
						pick.priceDataSource = src;
						pick.dataFreshness = "live";
						return px;
					};
					if (commSym === "GOLD" || commSym.includes("GOLD")) {
						const v = acceptIfPlausible(bench?.gold?.mcxPriceInr, 40000, 250000, "MCX India (Golden Engine)");
						if (v !== null) return v;
					}
					if (commSym === "SILVER" || commSym.includes("SILVER")) {
						const v = acceptIfPlausible(bench?.silver?.mcxPriceInr, 40000, 350000, "MCX India (Golden Engine)");
						if (v !== null) return v;
					}
					if (commSym === "CRUDEOIL" || commSym === "CRUDE_OIL" || commSym === "CRUDE") {
						const v = acceptIfPlausible(bench?.brentCrude?.mcxPriceInr, 2500, 15000, "MCX India (Golden Engine)");
						if (v !== null) return v;
					}
					if (commSym === "COPPER" || commSym.includes("COPPER")) {
						const v = acceptIfPlausible(bench?.copper?.mcxPriceInr, 500, 2500, "MCX India (Golden Engine)");
						if (v !== null) return v;
					}
					// Fallback to last verified currentPrice (if non-baseline) or recoPrice — never poison with static 78250
					const prevCur = pick.currentPrice ? Number.parseFloat(String(pick.currentPrice)) : 0;
					const safePrev =
						prevCur > 0 &&
						!STATIC_BASELINE_PRICES.has(prevCur) &&
						(recoNum <= 0 || Math.abs(prevCur - recoNum) / recoNum <= 0.22)
							? prevCur
							: recoNum;
					if (safePrev > 0) {
						const isNcdex = commSym.includes("GUAR") || commSym.includes("JEERA") || commSym.includes("CASTOR") || commSym.includes("TURMERIC");
						pick.priceDataSource = isNcdex ? "NCDEX India (Verified Settlement)" : "MCX India (Verified LTP)";
						pick.dataFreshness = "recent";
						return safePrev;
					}
				} catch (err) {
					logger.warn("[PickUtils] Commodity benchmark fetch failed", {
						event: "PICK_UTILS_COMMODITY_ERROR",
						symbol: commSym,
						error: err instanceof Error ? err.message : String(err),
					});
				}
				return null;
			}
			default:
				return null;
		}

	} catch (err) {
		logger.warn("[PickUtils] Live instrument price lookup failed", {
			event: "PICK_UTILS_LIVE_PRICE_ERROR",
			category: pick?.category,
			symbol: pick?.symbol,
			error: err instanceof Error ? err.message : String(err),
		});
		return null;
	}
}

export async function enrichPicksWithDataSource(picks: any[]) {
	const categoryLastUpdated: Record<string, string> = {};
	const now = new Date();
	const expiredPickIds: number[] = [];
	const picksToUpdateInDb: {
		id: number;
		currentPrice: string;
		returnPct: string;
		daysHeld: number;
		status: string;
	}[] = [];

	// ── PHASE 1 & 2 run in parallel: price enrichment + secondary metrics ─────
	// Phase 1: live price fetch, 2s hard cap (reduced from 4s to avoid timer drift
	//          under event loop saturation from 24 concurrent HTTP connections).
	//          Only fetches price for categories that have market APIs.
	// Phase 2: RSI/ROIC/screener DB lookups, 2s cap total
	// Both run concurrently — total = max(2s, 2s) = 2s
	const PRICE_TIMEOUT_MS     = 2000;
	const SECONDARY_TIMEOUT_MS = 2000;

	// Categories with market/NAV/catalog price resolution
	const LIVE_PRICE_CATEGORIES = new Set([
		"listed_stocks",
		"global_stocks",
		"mutual_funds",
		"reits_invits",
		"sgb",
		"bonds",
		"unlisted",
		"etfs",
		"derivatives",
		"fixed_deposits",
		"commodities",
	]);

	// ── Pre-Phase Pass: Canonical Name, Symbol & Instrument Sanitization ──
	for (const pick of picks) {
		const symUpper = pick.symbol?.toUpperCase();
		const nameLower = (pick.instrumentName || "").toLowerCase();
		const canonical = resolveCanonicalEquityIdentity({
			isin: pick.isin,
			symbol: pick.symbol,
			name: pick.instrumentName,
		});

		// 1. Canonical corporate rename / symbol migration (e.g. GUJGASLTD -> GUJENERGY, SABTNL -> AQYLON / Aqylon Nexus Ltd)
		if (canonical) {
			const nameDiffers = pick.instrumentName !== canonical.name;
			const symDiffers = pick.symbol?.toUpperCase() !== canonical.symbol;
			const isinDiffers = Boolean(canonical.isin && pick.isin?.toUpperCase() !== canonical.isin.toUpperCase());
			if (nameDiffers || symDiffers || isinDiffers) {
				pick.instrumentName = canonical.name;
				pick.symbol = canonical.symbol;
				pick.isin = canonical.isin;
				if (pick.id) {
					db.execute(sql`
						UPDATE daily_picks
						SET instrument_name = ${canonical.name},
						    symbol = ${canonical.symbol},
						    isin = ${canonical.isin},
						    updated_at = NOW()
						WHERE id = ${pick.id}
					`).catch((err) => logger.warn('[PickUtils] DB rename write-back failed', { error: String(err) }));
				}
			}
		}

		// 2. Granules ISIN and contaminated price sanitization (dynamic Golden Pricing resolution)
		if (symUpper === "GRANULES") {
			if (pick.isin !== "INE101D01020") {
				pick.isin = "INE101D01020";
				if (pick.id) {
					db.execute(sql`
						UPDATE daily_picks
						SET isin = 'INE101D01020', updated_at = NOW()
						WHERE id = ${pick.id}
					`).catch((err) => logger.warn('[PickUtils] DB write-back failed', { error: String(err) }));
				}
			}
			const curP = Number(pick.currentPrice);
			if (curP > 2000) {
				try {
					const { goldenPricingEngine } = await import("../golden-pricing/GoldenPricingEngine");
					const gpRes = await goldenPricingEngine.getAuthoritativePrice({
						isin: "INE101D01020",
						symbol: "GRANULES",
						assetClass: "equity",
					});
					const resolved = gpRes?.price && gpRes.price > 0 && gpRes.price <= 2000 ? gpRes.price : null;
					if (resolved) {
						pick.currentPrice = resolved;
						if (Number(pick.recoPrice) > 2000) {
							pick.recoPrice = resolved.toFixed(4);
							pick.targetPrice = (resolved * 1.1).toFixed(4);
							pick.stoplossPrice = (resolved * 0.95).toFixed(4);
							pick.returnPct = "0.00";
							pick.status = "live";
						}
						if (pick.id) {
							db.execute(sql`
								UPDATE daily_picks
								SET current_price = ${resolved.toFixed(4)},
								    reco_price = CASE WHEN reco_price > 2000 THEN ${resolved.toFixed(4)} ELSE reco_price END,
								    target_price = CASE WHEN target_price > 2000 THEN ${(resolved * 1.1).toFixed(4)} ELSE target_price END,
								    stoploss_price = CASE WHEN stoploss_price > 2000 THEN ${(resolved * 0.95).toFixed(4)} ELSE stoploss_price END,
								    status = 'live',
								    updated_at = NOW()
								WHERE id = ${pick.id}
							`).catch((err) => logger.warn('[PickUtils] DB write-back failed', { error: String(err) }));
						}
					}
				} catch (err) {
					logger.warn("[PickUtils] Dynamic Granules outlier repair failed", {
						event: "PICK_UTILS_GRANULES_REPAIR_ERROR",
						error: err instanceof Error ? err.message : String(err),
					});
				}
			}
		}

		// 3. Bond Name Disambiguation: Prevent corporate bond clean prices from appearing as equity stock calls
		if (pick.category === "bonds" && pick.instrumentName) {
			const name = pick.instrumentName.trim();
			const hasDebtTag = /\b(NCD|Bond|Bonds|G-Sec|SDL|GS|Debenture)\b/i.test(name);
			if (!hasDebtTag) {
				const disambiguated = `${name} Corporate Bond (NCD)`;
				pick.instrumentName = disambiguated;
				if (pick.id) {
					db.execute(sql`
						UPDATE daily_picks
						SET instrument_name = ${disambiguated}, updated_at = NOW()
						WHERE id = ${pick.id}
					`).catch((err) => logger.warn('[PickUtils] DB Bond disambiguation failed', { error: String(err) }));
				}
			}
		}

		// 4. Commodity Unit-Mismatch & Extreme Outlier Repair (resolves authoritative MCX Gold dynamically — no hardcoded static spot)
		if (pick.category === "commodities" && (symUpper === "GOLD" || nameLower.includes("gold"))) {
			const curP = Number(pick.currentPrice || 0);
			const recoP = Number(pick.recoPrice || 0);
			const isPoisonedStatic78250 =
				recoP >= 100000 && (Math.abs(curP - 78250) < 5 || (curP > 0 && Math.abs(curP - recoP) / recoP > 0.25));
			const hasUnitMismatchOrOutlier =
				isPoisonedStatic78250 ||
				(recoP > 0 && recoP < 40000) ||
				(curP > 0 && (curP < 40000 || curP > 250000));

			if (hasUnitMismatchOrOutlier) {
				try {
					const { commodityMarketService } = await import("../commodity-market-service");
					const mcxRes = await commodityMarketService.getCommodityBenchmarks().catch(() => null);
					const liveMcxGold =
						mcxRes?.success && mcxRes.meta?.source !== "MCX_CMX_INSTITUTIONAL_BENCHMARK"
							? mcxRes.data?.commodities?.find((c) => c.id === "GOLD")?.mcxPrice
							: undefined;
					const { goldenPricingEngine } = await import("../golden-pricing/GoldenPricingEngine");
					const bench = await goldenPricingEngine.getAuthoritativeCommodityBenchmarks().catch(() => null);
					const benchGold = bench?.gold?.mcxPriceInr;
					const authoritativeGold =
						(liveMcxGold && liveMcxGold > 85000 ? liveMcxGold : undefined) ??
						(benchGold && benchGold > 85000 && benchGold !== 78250 ? benchGold : undefined) ??
						(recoP >= 100000 ? recoP : undefined);
					if (authoritativeGold && authoritativeGold >= 40000 && authoritativeGold <= 250000) {
						if (isPoisonedStatic78250 && pick.status === "stoploss_hit" && authoritativeGold > Number(pick.stoplossPrice || 0)) {
							pick.status = "live";
						}
						if (recoP > 0 && recoP < 40000) {
							pick.recoPrice = authoritativeGold;
							pick.currentPrice = authoritativeGold;
							pick.targetPrice = Number((authoritativeGold * 1.05).toFixed(2));
							pick.stoplossPrice = (authoritativeGold * 0.975).toFixed(2);
							pick.returnPct = 0.00;
							pick.status = "live";
							if (pick.id) {
								db.execute(sql`
									UPDATE daily_picks
									SET reco_price = ${authoritativeGold.toFixed(4)},
									    current_price = ${authoritativeGold.toFixed(4)},
									    target_price = ${(authoritativeGold * 1.05).toFixed(4)},
									    stoploss_price = ${(authoritativeGold * 0.975).toFixed(4)},
									    return_pct = '0.00',
									    status = 'live',
									    updated_at = NOW()
									WHERE id = ${pick.id}
								`).catch((err) => logger.warn('[PickUtils] DB Gold recalibration failed', { error: String(err) }));
							}
						} else {
							pick.currentPrice = authoritativeGold;
							pick.returnPct = recoP > 0 ? Number((((authoritativeGold - recoP) / recoP) * 100).toFixed(2)) : 0;
							if (pick.status === "target_hit" && authoritativeGold < Number(pick.targetPrice)) {
								pick.status = "live";
								pick.stoplossPrice = (recoP * 0.975).toFixed(2);
							}
							if (pick.id) {
								const slToSave = pick.stoplossPrice
									? String(pick.stoplossPrice)
									: (recoP > 0 ? (recoP * 0.975).toFixed(4) : (authoritativeGold * 0.975).toFixed(4));
								db.execute(sql`
									UPDATE daily_picks
									SET current_price = ${authoritativeGold.toFixed(4)},
									    return_pct = ${pick.returnPct.toString()},
									    status = ${pick.status},
									    stoploss_price = ${slToSave},
									    updated_at = NOW()
									WHERE id = ${pick.id}
								`).catch((err) => logger.warn('[PickUtils] DB Gold outlier clamp failed', { error: String(err) }));
							}
						}
					}
				} catch (err) {
					logger.warn("[PickUtils] Dynamic Gold outlier repair failed", {
						event: "PICK_UTILS_GOLD_REPAIR_ERROR",
						error: err instanceof Error ? err.message : String(err),
					});
				}
			}
		}
		// 5. Fixed Deposit Principal Floor Auto-Heal: FDs have stoplossPrice === recoPrice (principal protection)
		// and must NEVER be marked stoploss_hit when currentPrice === recoPrice.
		if (pick.category === "fixed_deposits" && pick.status === "stoploss_hit") {
			const isExp = pick.expiryDate ? isPickExpired(pick.expiryDate, pick.timeHorizon, pick.category) : false;
			pick.status = isExp ? "expired" : "live";
			pick.returnPct = 0;
			if (pick.id) {
				db.execute(sql`
					UPDATE daily_picks
					SET status = ${pick.status},
					    return_pct = '0.00',
					    updated_at = NOW()
					WHERE id = ${pick.id}
				`).catch((err) => logger.warn("[PickUtils] DB FD principal floor heal failed", { error: String(err) }));
			}
		}
	}

	// Pre-batch Upstox Live quotes for all equity/etf/reit picks in a single call (sub-100ms, avoids 429)
	let upstoxBatchMap = new Map<string, any>();
	if (upstoxMarketDataService.isReady()) {
		const upstoxSymbols = picks
			.filter((p) => p.category === "listed_stocks" || p.category === "etfs" || p.category === "reits_invits")
			.map((p) => {
				const symUpper = p.symbol?.toUpperCase();
				if (symUpper === "GRANULES") return "INE101D01020";
				const canonical = resolveCanonicalEquityIdentity({ isin: p.isin, symbol: p.symbol, name: p.instrumentName });
				if (canonical) return canonical.isin;
				return p.isin || p.symbol;
			})
			.filter(Boolean);
		if (upstoxSymbols.length > 0) {
			try {
				const bRes = await upstoxMarketDataService.getBatchQuotes(upstoxSymbols, "NSE");
				if (bRes.success && bRes.data) {
					upstoxBatchMap = bRes.data;
				}
			} catch (err) {
				logger.warn("[PickEnrich] Upstox batch pre-fetch warning:", { error: String(err) });
			}
		}
	}

	// ── Pre-fetch Phase 2 stock metadata in 4 batched queries (eliminates 6×N N+1 queries) ──
	const stockSymbolsForPhase2 = Array.from(
		new Set(
			picks
				.filter((p) => p.category === "listed_stocks" && p.symbol)
				.map((p) => String(p.symbol).trim().toUpperCase()),
		),
	);
	const phase2StockMap = new Map<string, { sector?: string; broad_sector?: string; industry?: string; roce?: any }>();
	const phase2RoicMap = new Map<string, number>();
	const phase2RsiMap = new Map<string, number>();
	const phase2DerivedMap = new Map<string, any>();

	const phase2BatchPromise = (async () => {
		if (stockSymbolsForPhase2.length === 0) return;
		const pgArr = sql`ARRAY[${sql.join(stockSymbolsForPhase2.map((s) => sql`${s}`), sql`, `)}]::text[]`;
		const [lsRes, roicRes, rsiRes, dmRes] = await Promise.all([
			readDb
				.execute(sql`
					SELECT UPPER(symbol) AS sym, sector, broad_sector, industry, roce
					FROM listed_stocks
					WHERE UPPER(symbol) = ANY(${pgArr})
				`)
				.catch(() => ({ rows: [] })),
			readDb
				.execute(sql`
					SELECT DISTINCT ON (UPPER(symbol)) UPPER(symbol) AS sym, roic
					FROM screener_key_metrics
					WHERE UPPER(symbol) = ANY(${pgArr}) AND roic IS NOT NULL
					ORDER BY UPPER(symbol), date DESC
				`)
				.catch(() => ({ rows: [] })),
			readDb
				.execute(sql`
					SELECT DISTINCT ON (UPPER(symbol)) UPPER(symbol) AS sym, rsi_14
					FROM screener_technical_indicators
					WHERE UPPER(symbol) = ANY(${pgArr}) AND rsi_14 IS NOT NULL
					ORDER BY UPPER(symbol), date DESC
				`)
				.catch(() => ({ rows: [] })),
			readDb
				.execute(sql`
					SELECT UPPER(symbol) AS sym, return_1y, return_3y, beta, sharpe_ratio_1y, max_drawdown_1y, volatility_30d
					FROM screener_derived_metrics
					WHERE UPPER(symbol) = ANY(${pgArr})
				`)
				.catch(() => ({ rows: [] })),
		]);

		for (const r of ((lsRes as any).rows || [])) {
			if (r?.sym) phase2StockMap.set(String(r.sym).toUpperCase(), r);
		}
		for (const r of ((roicRes as any).rows || [])) {
			if (r?.sym && r.roic != null) {
				const v = Number.parseFloat(r.roic);
				if (Number.isFinite(v)) phase2RoicMap.set(String(r.sym).toUpperCase(), v);
			}
		}
		for (const r of ((rsiRes as any).rows || [])) {
			if (r?.sym && r.rsi_14 != null) {
				const v = Number.parseFloat(r.rsi_14);
				if (Number.isFinite(v)) phase2RsiMap.set(String(r.sym).toUpperCase(), Math.round(v * 100) / 100);
			}
		}
		for (const r of ((dmRes as any).rows || [])) {
			if (r?.sym) phase2DerivedMap.set(String(r.sym).toUpperCase(), r);
		}
	})();

	let secondaryTimer: ReturnType<typeof setTimeout> | undefined;
	await Promise.all([
	// ── Phase 1: live price fetch (2s cap per pick, LIVE market-category picks only) ──────
	Promise.all(
		picks.map(async (pick) => {
			// Expiry check (respects intraday & derivative 15:30 IST market close)
			if (pick.status === "live" && pick.expiryDate) {
				if (isPickExpired(pick.expiryDate, pick.timeHorizon, pick.category)) {
					pick.status = "expired";
					if (pick.id) expiredPickIds.push(pick.id);
				}
			}

			// Days held
			if (pick.recoDate) {
				pick.daysHeld = Math.floor(
					(now.getTime() - new Date(pick.recoDate).getTime()) /
						(1000 * 60 * 60 * 24),
				);
			}

			// Live price fetch — ONLY for live picks in market categories (never overwrite closed/historical picks)
			if (
				pick.status === "live" &&
				(pick.instrumentId || pick.symbol || pick.isin) &&
				LIVE_PRICE_CATEGORIES.has(pick.category)
			) {
				let priceTimer: ReturnType<typeof setTimeout> | undefined;
				try {
					const freshPrice = await Promise.race([
						getLiveInstrumentPrice(pick, upstoxBatchMap),
						new Promise<null>((resolve) => {
							priceTimer = setTimeout(() => resolve(null), PRICE_TIMEOUT_MS);
						}),
					]);
					if (freshPrice !== null && freshPrice > 0) {
						if (pick.symbol?.toUpperCase() === "GRANULES" && freshPrice > 2000) {
							logger.warn(`[PickEnrich] Rejected outlier quote ₹${freshPrice} for GRANULES`);
						} else {
							const prevPrice = Number.parseFloat(pick.currentPrice ?? "0");
							const prevStatus = pick.status;
							pick.currentPrice = freshPrice;
							pick.lastPriceUpdate = now.toISOString();

							const recoPrice = pick.recoPrice ? Number.parseFloat(pick.recoPrice) : 0;
							const targetPrice = pick.targetPrice ? Number.parseFloat(pick.targetPrice) : 0;
							const stoplossPrice = pick.stoplossPrice ? Number.parseFloat(pick.stoplossPrice) : 0;
							const isCreditStrategy = (pick.keyMetrics as any)?.isCreditStrategy === true ||
								(pick.category === "derivatives" && targetPrice < recoPrice && recoPrice > 0);

							if (recoPrice > 0) {
								if ((pick.daysHeld ?? 0) === 0 && Math.abs(freshPrice - recoPrice) < 0.01) {
									pick.returnPct = 0;
								} else {
									pick.returnPct = Number.parseFloat(
										isCreditStrategy
											? (((recoPrice - freshPrice) / recoPrice) * 100).toFixed(2)
											: (((freshPrice - recoPrice) / recoPrice) * 100).toFixed(2),
									);
								}
							}

							let newStatus = pick.status || "live";
							const isPrincipalProtected =
								pick.category === "fixed_deposits" ||
								(!isCreditStrategy && stoplossPrice >= recoPrice && recoPrice > 0);
							if (pick.status === "live") {
								if (isCreditStrategy) {
									if (targetPrice > 0 && freshPrice <= targetPrice) newStatus = "target_hit";
									else if (stoplossPrice > 0 && freshPrice >= stoplossPrice) newStatus = "stoploss_hit";
								} else if (isPrincipalProtected) {
									if (targetPrice > 0 && freshPrice >= targetPrice) newStatus = "target_hit";
								} else {
									if (targetPrice > 0 && freshPrice >= targetPrice) newStatus = "target_hit";
									else if (stoplossPrice > 0 && freshPrice <= stoplossPrice) newStatus = "stoploss_hit";
								}
							}
							if (newStatus !== pick.status) pick.status = newStatus;

							// Delta-gate DB write-back on GET: only persist if status changed or price moved >= 0.2%
							const priceDeltaPct = prevPrice > 0 ? (Math.abs(freshPrice - prevPrice) / prevPrice) * 100 : 100;
							if (pick.id && (newStatus !== prevStatus || priceDeltaPct >= 0.2)) {
								picksToUpdateInDb.push({
									id: pick.id,
									currentPrice: freshPrice.toString(),
									returnPct: pick.returnPct?.toString() ?? "0",
									daysHeld: pick.daysHeld ?? 0,
									status: pick.status,
								});
							}
						}
					}
				} catch { /* price fetch failed — skip, show last known price */ } finally {
					if (priceTimer !== undefined) clearTimeout(priceTimer);
				}
			}
		}),
	),

	// ── Phase 2 (parallel with Phase 1): RSI, ROIC, screener metrics from batched Maps ──
	Promise.race([
		(async () => {
			await phase2BatchPromise;
			for (const pick of picks) {
				// ── Data source metadata (sync — no I/O) ──────────────────────
				const source = DATA_SOURCES[pick.category];
				if (!pick.priceDataSource || pick.priceDataSource === "Unknown") {
					pick.priceDataSource = source?.name || "Unknown";
				}
				if (!pick.priceDataType || pick.priceDataType === "Unknown") {
					pick.priceDataType = source?.type || "Unknown";
				}
				if (!pick.priceRefreshInterval || pick.priceRefreshInterval === "Unknown") {
					pick.priceRefreshInterval = source?.refreshInterval || "Unknown";
				}

				if (!pick.lastPriceUpdate && (pick.updatedAt || pick.statusUpdatedAt)) {
					const updatedAt = pick.statusUpdatedAt || pick.updatedAt;
					pick.lastPriceUpdate = updatedAt;
					const cat = pick.category;
					if (
						!categoryLastUpdated[cat] ||
						new Date(updatedAt) > new Date(categoryLastUpdated[cat])
					) {
						categoryLastUpdated[cat] = updatedAt;
					}
				}

				if (!pick.dataFreshness || pick.dataFreshness === "unknown") {
					const ageHours = pick.lastPriceUpdate
						? (Date.now() - new Date(pick.lastPriceUpdate).getTime()) / (1000 * 60 * 60)
						: null;
					pick.dataFreshness =
						ageHours === null ? "unknown"
						: ageHours < 1    ? "live"
						: ageHours < 6    ? "recent"
						: ageHours < 24   ? "delayed"
						:                   "stale";
				}

				if (pick.category !== "listed_stocks" || !pick.symbol) continue;
				const symUpper = String(pick.symbol).trim().toUpperCase();
				const km = typeof pick.keyMetrics === "string"
					? JSON.parse(pick.keyMetrics)
					: (pick.keyMetrics ? { ...pick.keyMetrics } : {});
				const needsRsi = km.rsi == null;
				const needsRoic = km.roic == null;
				const needsBeta = km.beta == null;
				const needsSharpe = km.sharpe == null;
				const needsReturn = km.returns1y == null;
				const needsAllocation = km.suggestedAllocation == null;
				const needsBroadSector = km.broadSector == null;

				if (needsAllocation) {
					km.suggestedAllocation = calculateSuggestedAllocation(
						pick.category,
						pick.riskLevel || "medium",
						pick.confidenceScore || 70,
						km,
					);
				}

				let metricsUpdated = false;
				const lsRow = phase2StockMap.get(symUpper);

				if (needsBroadSector && lsRow) {
					const rawSector = lsRow.broad_sector || lsRow.sector || lsRow.industry;
					if (rawSector) {
						const mappedBs = mapToBroadSector(rawSector);
						const bsMeta = BROAD_SECTORS.find((b) => b.id === mappedBs);
						km.broadSector = mappedBs;
						if (bsMeta) {
							km.broadSectorLabel = bsMeta.label;
							km.broadSectorIcon = bsMeta.icon;
							km.broadSectorColor = bsMeta.color;
						}
						if (!km.sector && lsRow.sector) km.sector = lsRow.sector;
						metricsUpdated = true;
					}
				}

				if (needsRoic) {
					const batchedRoic = phase2RoicMap.get(symUpper);
					if (batchedRoic != null) {
						km.roic = batchedRoic;
						metricsUpdated = true;
					} else if (lsRow?.roce != null) {
						const v = Number.parseFloat(lsRow.roce);
						if (Number.isFinite(v)) {
							km.roic = v;
							metricsUpdated = true;
						}
					}
				}

				if (needsRsi) {
					const batchedRsi = phase2RsiMap.get(symUpper);
					if (batchedRsi != null) {
						km.rsi = batchedRsi;
						metricsUpdated = true;
					}
				}

				if (needsBeta || needsSharpe || needsReturn) {
					const r = phase2DerivedMap.get(symUpper);
					if (r) {
						if (needsReturn && r.return_1y != null) { km.returns1y = Math.round(Number(r.return_1y) * 10000) / 10000; metricsUpdated = true; }
						if (r.return_3y != null && km.returns3y == null) { km.returns3y = Math.round(Number(r.return_3y) * 10000) / 10000; metricsUpdated = true; }
						if (needsBeta && r.beta != null) { km.beta = Math.round(Number(r.beta) * 10000) / 10000; metricsUpdated = true; }
						if (needsSharpe && r.sharpe_ratio_1y != null) { km.sharpe = Math.round(Number(r.sharpe_ratio_1y) * 10000) / 10000; metricsUpdated = true; }
						if (r.max_drawdown_1y != null && km.maxDrawdown == null) { km.maxDrawdown = Math.round(Number(r.max_drawdown_1y) * 10000) / 10000; metricsUpdated = true; }
					}
				}

				pick.keyMetrics = km;
				if (metricsUpdated && pick.id && pick.status === "live") {
					db.update(dailyPicks)
						.set({ keyMetrics: km, updatedAt: new Date() })
						.where(eq(dailyPicks.id, pick.id))
						.catch((err) => logger.warn("[PickUtils] DB write-back failed", { error: String(err) }));
				}
			}
		})(),
		new Promise<void>((resolve) => {
			secondaryTimer = setTimeout(resolve, SECONDARY_TIMEOUT_MS);
		}),
	]).finally(() => {
		if (secondaryTimer !== undefined) clearTimeout(secondaryTimer);
	}),
	]); // ← closes outer Promise.all([ Phase1, Phase2 ]) — both run concurrently

	if (expiredPickIds.length > 0) {
		try {
			// Use Drizzle's update method instead of raw SQL to avoid ANY() error
			await db
				.update(dailyPicks)
				.set({ status: "expired", updatedAt: new Date() })
				.where(
					and(
						inArray(dailyPicks.id, expiredPickIds),
						eq(dailyPicks.status, "live" as any),
					),
				);
		} catch (err) {
			logger.warn("[PickOfDay] Failed to auto-expire picks in DB:",
				{ error: err instanceof Error ? err.message : String(err) });
		}
	}

	if (picksToUpdateInDb.length > 0) {
		// Fire-and-forget price sync — log failures instead of silently swallowing
		Promise.all(
			picksToUpdateInDb.map((u) =>
				db
					.update(dailyPicks)
					.set({
						currentPrice: u.currentPrice,
						returnPct: u.returnPct,
						daysHeld: u.daysHeld,
						status: u.status as any,
						updatedAt: new Date(),
					})
					.where(eq(dailyPicks.id, u.id))
					.catch((err) =>
						logger.warn(
							`[PickEnrich] DB price update failed for pick ${u.id}:`,
							err,
						),
					),
			),
		).catch((err) =>
			logger.error("[PickEnrich] Batch price update error:", err),
		);
	}

	// Live LTP powered by Upstox (currentPrice) and returnPct for every instrument across all categories
	for (const pick of picks) {
		let cur = Number.parseFloat(pick.currentPrice);
		let reco = Number.parseFloat(pick.recoPrice);

		// Outlier guard for Granules (prevent Grasim contamination without hardcoded fallback price)
		if (pick.symbol?.toUpperCase() === "GRANULES" && cur > 2000) {
			cur = Number.isFinite(reco) && reco > 0 && reco <= 2000 ? reco : NaN;
			pick.currentPrice = Number.isFinite(cur) ? cur : undefined;
			pick.returnPct = 0;
		}

		if (Number.isFinite(cur) && cur > 0) {
			pick.currentPrice = cur;
			const isCredit = (pick.keyMetrics as any)?.isCreditStrategy === true ||
				(pick.category === "derivatives" && Number(pick.targetPrice) < reco && reco > 0);
			if ((pick.returnPct == null || Number.isNaN(Number(pick.returnPct))) && Number.isFinite(reco) && reco > 0) {
				if ((pick.daysHeld ?? 0) === 0 && Math.abs(cur - reco) < 0.01) {
					pick.returnPct = 0;
				} else {
					pick.returnPct = Number.parseFloat(
						isCredit
							? (((reco - cur) / reco) * 100).toFixed(2)
							: (((cur - reco) / reco) * 100).toFixed(2),
					);
				}
			}
			if (!pick.priceDataSource) {
				pick.priceDataSource = "Live Exchange Feed";
				pick.dataFreshness = "live";
			}
		} else if (Number.isFinite(reco) && reco > 0) {
			// Fallback: When real-time market quote is offline or instrument is unquoted/at reco
			pick.currentPrice = reco;
			if (pick.returnPct == null || Number.isNaN(Number(pick.returnPct))) {
				pick.returnPct = 0;
			}
			pick.isLtpFallback = true;
			if (!pick.priceDataSource) {
				pick.priceDataSource = "Exchange Reference";
				pick.dataFreshness = "recent";
			}
		}

		// Attach deterministic live dynamic signal, star rating, investor action & +1M retention metadata
		const isExpiredNow =
			pick.status === "expired" ||
			isPickExpiredAt(pick.expiryDate, pick.timeHorizon, pick.category);
		const isCredit =
			(pick.keyMetrics as any)?.isCreditStrategy === true ||
			(pick.category === "derivatives" &&
				Number(pick.targetPrice) < reco &&
				reco > 0);
		const dyn = computeDynamicInstrumentSignal({
			currentPrice: pick.currentPrice,
			recoPrice: pick.recoPrice,
			targetPrice: pick.targetPrice,
			stoplossPrice: pick.stoplossPrice,
			status: pick.status,
			isExpired: isExpiredNow,
			isCreditStrategy: isCredit,
			confidenceScore: pick.confidenceScore,
			rsi: (pick.keyMetrics as any)?.rsi,
			category: pick.category,
		});
		pick.dynamicSignal = dyn.signal;
		pick.dynamicRating = dyn.rating;
		pick.dynamicAction = dyn.action;
		pick.dynamicActionTone = dyn.actionTone;
		pick.dynamicReason = dyn.reason;
		pick.isExpired = isExpiredNow;
		pick.visibilityUntil = getPickVisibilityEndDate(
			pick.recoDate,
			pick.expiryDate,
			pick.timeHorizon,
		);
		pick.isWithinRetention = isWithinHorizonPlusOneMonth(pick);
	}

	return { picks, categoryLastUpdated };
}
