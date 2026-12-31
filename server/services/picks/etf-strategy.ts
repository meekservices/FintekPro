import { readDb as db } from "../../db";
import { instrumentMaster } from "@shared/schema";
import { and, eq, or, sql } from "drizzle-orm";
import { BaseStrategy } from "./base-strategy";
import { StrategyContext } from "./types";
import { DailyPickData, PickCategory } from "../pick-of-the-day-service";
import { logger } from "../../logger";
import {
	buildETFRegulatoryMeta,
	isETFFrameworkActive,
} from "../etf-trading-framework";
import { unifiedStockPriceService } from "../unified-stock-price-service";
import { upstoxMarketDataService } from "../upstox-market-data-service";
import {
	computeApprovedSignalBoost,
	computeLearnedSignalPenalty,
	selectThresholdQualifiedCandidates,
	warmSignalWeightOverrides,
} from "./signal-weight-overrides";


/**
 * Validates that an ETF symbol is a real NSE/BSE alphabetic trading ticker
 * (e.g. NIFTYBEES, ICICISENSX, BANKBEES) and NOT a numeric AMFI mutual-fund scheme code (e.g. 151857).
 */
export function isValidNseEtfSymbol(symbol: string | null | undefined): boolean {
	if (!symbol) return false;
	const clean = symbol.trim().toUpperCase();
	if (/^\d+$/.test(clean)) return false; // Pure numeric AMFI scheme code
	return /^[A-Z][A-Z0-9&-]{1,19}$/.test(clean);
}

/**
 * Purpose: Validates that an instrument candidate is genuinely an exchange-traded fund (ETF)
 *          and not a misclassified corporate equity (e.g., `MYSORPETRO` / `INE...`).
 * Inputs: `{ symbol, isin, name }` from `instrument_master` or `daily_picks`.
 * Outputs: `true` if ETF-eligible, `false` if corporate equity or invalid.
 * Edge cases: Rejects any `INE*` ISIN immediately (Indian ETFs use `INF*`); rejects `"Limited"`/`"Ltd"` corporate names lacking `ETF`/`BeES`.
 */
export function isValidEtfInstrument(etf: {
	symbol?: string | null;
	isin?: string | null;
	name?: string | null;
}): boolean {
	const isinUpper = String(etf.isin || "").trim().toUpperCase();
	if (isinUpper.startsWith("INE")) return false;
	const name = String(etf.name || "").trim();
	if (!name) return false;
	const hasExplicitEtfTag = /\b(etf|bees)\b/i.test(name);
	const hasEtfKeyword =
		/\b(etf|bees|exchange\s+traded|index|nifty|sensex|bharat\s*22|cpse|gold|silver|nasdaq|hang\s*seng|fangi|mon100)\b/i.test(
			name,
		);
	if (!hasEtfKeyword) return false;
	const looksLikeCorporate =
		/\b(petro|chemicals?|limited|ltd\.?|industries|pharma|motors|cements?|steels?|mills)\b/i.test(
			name,
		);
	if (looksLikeCorporate && !hasExplicitEtfTag) return false;
	return true;
}

/** Detect ETF type from name for accurate sectorCategory display. */
function detectEtfType(name: string | null | undefined): string {
	if (!name) return "Index ETF";
	const lower = name.toLowerCase();
	if (lower.includes("gold") || lower.includes("silver"))
		return "Commodity ETF";
	if (lower.includes("bank") || lower.includes("banking")) return "Banking ETF";
	if (
		lower.includes("it") ||
		lower.includes("tech") ||
		lower.includes("nifty it")
	)
		return "Technology ETF";
	if (lower.includes("pharma") || lower.includes("health"))
		return "Healthcare ETF";
	if (
		lower.includes("nifty next") ||
		lower.includes("midcap") ||
		lower.includes("mid cap")
	)
		return "Midcap ETF";
	if (lower.includes("smallcap") || lower.includes("small cap"))
		return "Smallcap ETF";
	if (
		lower.includes("international") ||
		lower.includes("nasdaq") ||
		lower.includes("us ") ||
		lower.includes("global")
	)
		return "International ETF";
	if (
		lower.includes("liquid") ||
		lower.includes("overnight") ||
		lower.includes("money market")
	)
		return "Liquid ETF";
	if (
		lower.includes("nifty 50") ||
		lower.includes("sensex") ||
		lower.includes("nifty50")
	)
		return "Nifty 50 ETF";
	if (lower.includes("nifty 100") || lower.includes("nifty100"))
		return "Large Cap ETF";
	return "Index ETF";
}

/**
 * Phase 1 fix: Score ETFs using real signals instead of hardcoded 65.
 *
 * Signals:
 *  - AUM proxy (lastPrice × volume — use lastPrice > 100 as large/liquid heuristic)
 *  - ETF type preference: Nifty 50 / Large Cap = most liquid, Liquid = excluded
 *  - Expense ratio (lower = better)
 *  - 1Y / 3Y return tracking (if available from issuer data or metrics)
 */
function scoreETF(etf: any): number {
	let score = 0;

	const etfType = detectEtfType(etf.name);

	// Type scoring — prefer broad, liquid, low-cost index ETFs
	if (etfType === "Nifty 50 ETF") score += 25;
	else if (etfType === "Large Cap ETF") score += 20;
	else if (etfType === "Midcap ETF") score += 15;
	else if (etfType === "Banking ETF") score += 15;
	else if (etfType === "Technology ETF") score += 15;
	else if (etfType === "Healthcare ETF") score += 12;
	else if (etfType === "Commodity ETF") score += 12;
	else if (etfType === "International ETF") score += 10;
	else if (etfType === "Smallcap ETF") score += 10;
	else if (etfType === "Index ETF") score += 8;
	else if (etfType === "Liquid ETF") score -= 20; // not suitable as a "pick"

	// ── SEBI Sep 2026: Commodity ETF price band awareness ───────────────────────
	// Gold/Silver ETFs now have ±6% initial price band (vs ±10% for equity ETFs).
	// Tighter band = higher short-term volatility risk → small score adjustment.
	if (isETFFrameworkActive() && etfType === "Commodity ETF") {
		score -= 3; // Tighter band relative to equity ETFs; pre-open auction adds price uncertainty
	}

	// Price-based liquidity proxy: higher-priced ETFs tend to be more established
	const price = Number.parseFloat(etf.lastPrice || "0");
	if (price > 500) score += 8;
	else if (price > 100) score += 5;
	else if (price > 20) score += 2;

	// ── Turnover & Liquidity Scoring (Critical for ETFs in India) ───────────────
	// In the Indian market, low-turnover ETFs suffer from wide bid-ask spreads and
	// high impact cost. Daily turnover = lastPrice × volume.
	const vol = Number.parseFloat(String(etf.volume || etf.tradingVolume || "0"));
	const turnover = price > 0 && vol > 0 ? (price * vol) : 0;
	if (turnover >= 50000000) score += 20;       // ₹5 Cr+ daily turnover (super liquid e.g. NIFTYBEES)
	else if (turnover >= 10000000) score += 14;  // ₹1 Cr+ daily turnover
	else if (turnover >= 2500000) score += 8;    // ₹25 Lakhs+ daily turnover
	else if (turnover > 0 && turnover < 1000000) score -= 15; // < ₹10 Lakhs turnover = illiquidity trap

	// Tracking error check (if available in metadata)
	const trackingError = Number.parseFloat(String(etf.trackingError || "0"));
	if (trackingError > 0 && trackingError <= 0.15) score += 10;      // Tight index replication
	else if (trackingError > 0.15 && trackingError <= 0.35) score += 5;
	else if (trackingError > 0.60) score -= 12;                      // Severe index divergence

	// Verified NSE-listed ETF structural baseline (excludes numeric AMFI codes and corporate equities)
	if (isValidNseEtfSymbol(etf.symbol) && isValidEtfInstrument(etf)) {
		score += 18;
	}

	// Expense ratio (lower = better); when instrument_master omits TER, award neutral passive ETF credit
	const hasExplicitTer = etf.expenseRatio != null || etf.ter != null;
	const expenseRatio = hasExplicitTer ? Number.parseFloat(etf.expenseRatio || etf.ter || "0.5") : 0.35;
	if (expenseRatio < 0.1) score += 15;
	else if (expenseRatio < 0.3) score += 10;
	else if (expenseRatio < 0.5) score += 8;
	else if (expenseRatio > 1.0) score -= 5;

	// Known reputable issuers
	const issuer = (etf.issuer || "").toLowerCase();
	if (
		issuer.includes("nippon") ||
		issuer.includes("sbi") ||
		issuer.includes("hdfc") ||
		issuer.includes("icici") ||
		issuer.includes("kotak") ||
		issuer.includes("axis") ||
		issuer.includes("mirae")
	)
		score += 5;

	// ── Fix 6: Premium/discount to iNAV check ──────────────────────────────────
	// iNAV (intraday NAV) tracks the real-time fair value of an ETF.
	// Recommending an ETF trading at a large premium = advisors buy above fair value.
	// Threshold: >0.5% premium → score penalty to discourage the pick.
	//            >0.3% discount → small bonus (rare buy-below-NAV opportunity).
	if (etf.inav && etf.lastPrice) {
		const inavVal = Number.parseFloat(etf.inav);
		const marketPrice = Number.parseFloat(etf.lastPrice);
		if (inavVal > 0 && marketPrice > 0) {
			const premiumPct = ((marketPrice - inavVal) / inavVal) * 100;
			if (premiumPct > 1.0) score -= 20;      // expensive premium: >1% above NAV
			else if (premiumPct > 0.5) score -= 10; // moderate premium: 0.5-1%
			else if (premiumPct < -0.3) score += 5; // buying at discount (rare opportunity)
		}
	}

	const etfSignalSpecs = [
		{ signal: "estimatedTurnoverInr", isActive: turnover >= 2500000, weightPts: 15 },
		{ signal: "expenseRatio", isActive: expenseRatio <= 0.5, weightPts: 10 },
	];
	score -= computeLearnedSignalPenalty(etfSignalSpecs, 6);
	score += computeApprovedSignalBoost(etfSignalSpecs, 6);

	return Math.max(score, 1);
}

export class ETFStrategy extends BaseStrategy {
	category: PickCategory = "etfs";

	async generate(context: StrategyContext): Promise<DailyPickData[] | DailyPickData | null> {
		try {
			await warmSignalWeightOverrides();
			const etfs = await db
				.select({
					id: instrumentMaster.id,
					isin: instrumentMaster.isin,
					symbol: instrumentMaster.symbol,
					name: instrumentMaster.name,
					assetClass: instrumentMaster.assetClass,
					category: instrumentMaster.category,
					issuer: instrumentMaster.issuer,
					sector: instrumentMaster.sector,
					exchange: instrumentMaster.exchange,
					lastPrice: instrumentMaster.lastPrice,
					currency: instrumentMaster.currency,
					riskLevel: instrumentMaster.riskLevel,
				})
				.from(instrumentMaster)
				.where(
					and(
						eq(instrumentMaster.assetClass, "etf"),
						sql`${instrumentMaster.lastPrice} IS NOT NULL`,
						sql`${instrumentMaster.lastPrice}::numeric > 0`,
						// Phase 1 fix: exclude liquid/overnight ETFs (not suitable investment picks)
						sql`${instrumentMaster.name} NOT ILIKE '%liquid%'`,
						sql`${instrumentMaster.name} NOT ILIKE '%overnight%'`,
					),
				)
				.limit(100);

			if (etfs.length === 0) return null;

			// Filter out misclassified corporate equities (e.g. MYSORPETRO / INE* ISINs)
			const verifiedEtfs = etfs.filter((e) => isValidEtfInstrument(e));
			if (verifiedEtfs.length === 0) return null;

			// Filter out numeric AMFI scheme codes (e.g. 151857, 121146) when real NSE ETF tickers exist
			const tickerEtfs = verifiedEtfs.filter((e) => isValidNseEtfSymbol(e.symbol));
			const eligibleEtfs = tickerEtfs.length > 0 ? tickerEtfs : verifiedEtfs;

			// Phase 1 fix: filterRecentPicks was completely missing before
			const freshEtfs = this.filterRecentPicks(
				eligibleEtfs,
				context.recentIds,
				(e) => e.id,
			);

			// Phase 1 fix: score all candidates (previously always picked etfs[0])
			const allScored = freshEtfs
				.map((etf) => ({ etf, score: scoreETF(etf) }))
				.sort((a, b) => b.score - a.score);

			// Scale calibrated threshold proportionally to ETF strategy's achievable score range when TER/volume are sparse
			const scaledEtfThreshold =
				typeof context.minThreshold === "number" ? Math.min(48, context.minThreshold * 0.72) : undefined;
			const scored = selectThresholdQualifiedCandidates(
				allScored,
				(item) => item.score,
				scaledEtfThreshold,
				35,
			);

			if (scored.length === 0) {
				if (typeof context.minThreshold === "number" && allScored.length > 0) {
					logger.warn("[ETFStrategy] No ETF met calibrated minThreshold", {
						event: "POTD_ETF_BELOW_THRESHOLD",
						minThreshold: context.minThreshold,
						scaledThreshold: Math.round(scaledEtfThreshold ?? 0),
						topScore: allScored[0].score,
					});
				}
				return null;
			}

			// Select up to 3 diversified picks across distinct ETF types (e.g. Index, Commodity, Sector)
			const selectedPicks: typeof scored = [];
			const seenTypes = new Set<string>();

			for (const item of scored) {
				const type = detectEtfType(item.etf.name);
				if (!seenTypes.has(type) && selectedPicks.length < 3) {
					seenTypes.add(type);
					selectedPicks.push(item);
				}
			}

			// Fallback: fill up to 3 if fewer than 3 unique types were found
			if (selectedPicks.length < 3) {
				for (const item of scored) {
					if (!selectedPicks.some((p) => p.etf.id === item.etf.id) && selectedPicks.length < 3) {
						selectedPicks.push(item);
					}
				}
			}

			if (selectedPicks.length === 0) return null;

			const results: DailyPickData[] = [];

			// Batch-fetch live NSE quotes from Upstox in 1 call (cuts ETF strategy latency from ~7.8s to <1.5s)
			const upstoxBatchMap = new Map<string, number>();
			try {
				const { upstoxMarketDataService } = await import("../upstox-market-data-service");
				if (upstoxMarketDataService.isReady()) {
					const batchTargets = Array.from(
						new Set(
							selectedPicks
								.map(({ etf }) => etf.isin || etf.symbol)
								.filter((t): t is string => Boolean(t)),
						),
					);
					if (batchTargets.length > 0) {
						const bRes = await upstoxMarketDataService.getBatchQuotes(batchTargets, "NSE");
						if (bRes.success && bRes.data) {
							for (const [k, v] of bRes.data.entries()) {
								if (v?.last_price && v.last_price > 0) {
									upstoxBatchMap.set(k.toUpperCase(), Math.round(v.last_price * 100) / 100);
								}
							}
						}
					}
				}
			} catch {
				// Non-fatal: fall back to per-ETF live price lookup
			}

			for (const { etf: topEtf, score: topScore } of selectedPicks) {
				let currentPrice = Number.parseFloat(topEtf.lastPrice || "0");
				// Refresh live NSE market price via batched Upstox quote first (matching pick-enrichment-service SSOT)
				let liveFetched = false;
				const upstoxTarget = topEtf.isin || topEtf.symbol;
				const batchedPx =
					(topEtf.isin ? upstoxBatchMap.get(topEtf.isin.toUpperCase()) : undefined) ||
					(topEtf.symbol ? upstoxBatchMap.get(topEtf.symbol.toUpperCase()) : undefined);
				if (batchedPx && batchedPx > 0) {
					currentPrice = batchedPx;
					liveFetched = true;
				} else if (upstoxTarget) {
					try {
						const { upstoxMarketDataService } = await import("../upstox-market-data-service");
						if (upstoxMarketDataService.isReady()) {
							const uRes = await upstoxMarketDataService.getQuote(upstoxTarget, "NSE");
							if (uRes.success && uRes.data?.last_price && uRes.data.last_price > 0) {
								currentPrice = Math.round(uRes.data.last_price * 100) / 100;
								liveFetched = true;
							}
						}
					} catch {
						// Non-fatal: fall through to secondary live price lookup
					}
				}
				if (!liveFetched && topEtf.symbol && isValidNseEtfSymbol(topEtf.symbol)) {
					try {
						const live = await this.getLivePrice(topEtf.symbol);
						if (live && live > 0) {
							currentPrice = Math.round(live * 100) / 100;
						}
					} catch {
						// Non-fatal: fall back to instrumentMaster.lastPrice
					}
				}
				if (currentPrice <= 0) continue;

				const etfType = detectEtfType(topEtf.name);
				const { targetPct, stoplossPct } = this.getDynamicTargetStoploss("etfs", undefined, currentPrice);
				// Use calibrated ETF swing target (6.5%–11%, min 6%) instead of legacy 11% floor
				const effectiveTargetPct = Math.max(targetPct, 0.06);
				const targetPrice =
					Math.round(currentPrice * (1 + effectiveTargetPct) * 100) / 100;
				const stoplossPrice =
					Math.round(currentPrice * (1 - stoplossPct) * 100) / 100;

				const expenseRatio =
					(topEtf as any).expenseRatio ?? (topEtf as any).ter ?? null;

				const rationale = await context.service.generateRationale({
					category: "etfs",
					name: topEtf.name,
					currentPrice,
					targetPrice,
					stoplossPrice,
					metrics: {
						etfType,
						issuer: topEtf.issuer || undefined,
						expenseRatio: expenseRatio
							? Number.parseFloat(expenseRatio)
							: undefined,
					},
				});

				// RiskLevel based on ETF type
				const riskLevel =
					etfType === "Commodity ETF" ||
					etfType === "International ETF" ||
					etfType === "Smallcap ETF"
						? "high"
						: etfType === "Nifty 50 ETF" ||
								etfType === "Large Cap ETF" ||
								etfType === "Liquid ETF"
							? "low"
							: "medium";

				results.push({
					category: "etfs",
					instrumentId: topEtf.id,
					instrumentName: topEtf.name,
					symbol: topEtf.symbol || undefined,
					exchange: "NSE",
					recoDate: context.today,
					recoPrice: currentPrice,
					targetPrice,
					stoplossPrice,
					currentPrice,
					status: "live",
					expiryDate: this.getExpiryDate(180),
					rationale,
					riskLevel,
					suitableFor: this.deriveSuitableFor(riskLevel, "etfs"),
					timeHorizon: this.getTimeHorizon("etfs"),
					confidenceScore: this.getConfidenceScore("etfs", topScore, 65),
					sectorCategory: etfType,
					keyMetrics: {
						lastPrice: currentPrice,
						issuer: topEtf.issuer || undefined,
						etfType,
						expenseRatio: expenseRatio ? Number.parseFloat(expenseRatio) : null,
						estimatedTurnoverInr: Math.round(currentPrice * Number.parseFloat(String((topEtf as any).volume || 0))),
						liquidityTier: (currentPrice * Number.parseFloat(String((topEtf as any).volume || 0))) >= 10000000
							? "Institutional (High Turnover)"
							: (currentPrice * Number.parseFloat(String((topEtf as any).volume || 0))) >= 2500000
								? "Active (Moderate Turnover)"
								: "Standard",
						// ── SEBI ETF Trading Framework (Sep 7, 2026) ─────────────────────
						// Circular: SEBI/HO/47/11/11(1)2026-MRD-POD3/I/13804/2026
						// Adds price band category, pre-open auction flag, base price method
						...buildETFRegulatoryMeta(topEtf.name ?? ""),
					},
				});
			}

			return results.length > 0 ? results : null;
		} catch (error) {
			logger.error("[ETFStrategy] Error:", error instanceof Error ? error : new Error(String(error)));
			return null;
		}
	}

	/** Delegates to the shared scoreETF function. */
	score(etf: any): number {
		return scoreETF(etf);
	}

	async getLivePrice(instrumentId: string): Promise<number | null> {
		try {
			const row = await db
				.select({ symbol: instrumentMaster.symbol, lastPrice: instrumentMaster.lastPrice })
				.from(instrumentMaster)
				.where(or(eq(instrumentMaster.id, instrumentId), eq(instrumentMaster.symbol, instrumentId)))
				.limit(1);

			const symbol = row[0]?.symbol || instrumentId;
			if (symbol && typeof symbol === "string" && !/^\d+$/.test(symbol)) {
				// Upstox Tier-0 (Licensed NSE Feed)
				if (upstoxMarketDataService.isReady()) {
					try {
						const uRes = await upstoxMarketDataService.getLTP(symbol, "NSE");
						if (uRes.success && uRes.data?.last_price && uRes.data.last_price > 0) {
							return uRes.data.last_price;
						}
					} catch (uErr) {
						logger.debug("[ETFStrategy] Upstox LTP lookup failed, trying fallback", {
							symbol,
							error: uErr instanceof Error ? uErr.message : String(uErr),
						});
					}
				}

				const quote = await unifiedStockPriceService.getPrice(symbol, "NSE");
				if (quote && Number.isFinite(quote.price) && quote.price > 0) {
					return quote.price;
				}
			}

			return row[0]?.lastPrice ? Number.parseFloat(row[0].lastPrice) : null;
		} catch (err) {
			logger.warn(`[ETFStrategy.getLivePrice] Error fetching live price for ${instrumentId}: ${err instanceof Error ? err.message : String(err)}`);
			return null;
		}
	}
}
