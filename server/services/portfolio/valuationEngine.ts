import { logger } from "../../logger";
import { goldenPricingEngine } from "../golden-pricing/GoldenPricingEngine";

const rateCache = new Map<string, { rate: number; timestamp: number }>();
const RATE_CACHE_TTL = 3600000; // 1 hour

export class ValuationEngine {
	/**
	 * Retrieves the current exchange rate between two currencies using live GoldenPricing / CCIL / RBI FX.
	 */
	async getExchangeRate(from: string, to: string): Promise<number> {
		const src = from.toUpperCase();
		const dst = to.toUpperCase();
		if (src === dst) return 1;

		const pair = `${src}_${dst}`;
		if (rateCache.has(pair)) {
			const cached = rateCache.get(pair)!;
			if (Date.now() - cached.timestamp < RATE_CACHE_TTL) {
				return cached.rate;
			}
		}

		try {
			logger.debug(`[ValuationEngine] Fetching live exchange rate for ${pair}`);
			let rate: number | null = null;

			if ((src === "USD" && dst === "INR") || (src === "INR" && dst === "USD")) {
				const gpUsdInr = await goldenPricingEngine.getAuthoritativePrice({
					symbol: "USD_INR",
					exchange: "FOREX",
					market: "GLOBAL",
				});
				const usdInr = gpUsdInr?.price && gpUsdInr.price > 50 ? gpUsdInr.price : null;
				if (usdInr) {
					rate = src === "USD" ? usdInr : 1 / usdInr;
				} else {
					const brief = await goldenPricingEngine.getDailyMarketBriefLiveSnapshot();
					const liveUsdInr = brief?.currencies?.usdInr;
					if (liveUsdInr && liveUsdInr > 50) {
						rate = src === "USD" ? liveUsdInr : 1 / liveUsdInr;
					}
				}
			} else {
				const direct = await goldenPricingEngine.getAuthoritativePrice({
					symbol: `${src}_${dst}`,
					exchange: "FOREX",
					market: "GLOBAL",
				});
				if (direct?.price && direct.price > 0) {
					rate = direct.price;
				}
			}

			if (rate === null || !Number.isFinite(rate) || rate <= 0) {
				throw new Error(`No authoritative FX rate available for ${src}/${dst}`);
			}

			rateCache.set(pair, {
				rate,
				timestamp: Date.now(),
			});

			return rate;
		} catch (error: any) {
			logger.error(`[ValuationEngine] Failed to fetch exchange rate for ${pair}`, {
				error: error.message,
			});
			if (rateCache.has(pair)) {
				return rateCache.get(pair)!.rate;
			}
			throw error;
		}
	}

	/**
	 * Converts an amount from one currency to another
	 */
	async convert(amount: number, from: string, to: string): Promise<number> {
		if (from.toUpperCase() === to.toUpperCase()) return amount;
		const rate = await this.getExchangeRate(from, to);
		return amount * rate;
	}
}

export const valuationEngine = new ValuationEngine();
