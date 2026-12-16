/* eslint-disable no-console */
import Decimal from "decimal.js";
import { db } from "../db";
import { currencyRates } from "@shared/schema";
import { eq, and } from "drizzle-orm";
import { logger } from "../logger";
import { getSharedRedis } from "../utils/redis-client";
import { Money, normalizeCurrency } from "../core/finance/money";

export const FX_ENGINE_VERSION = "fx-engine-v2.0.0";
const FX_CACHE_TTL_SECONDS = 900; // 15 minutes in Redis
const ALL_RATES_TODAY_DAILY_LIMIT = 8;

export interface ExchangeRateQuote {
	from: string;
	to: string;
	rate: string;
	rateNumber: number;
	inverseRate: string;
	source: string;
	lastUpdated: string;
	engine_version: string;
	calculation_timestamp: string;
}

interface ProviderFetchResult {
	rates: Record<string, number>;
	source: string;
}

export class CurrencyExchangeService {
	private static instance: CurrencyExchangeService;
	private supportedCurrencies = [
		"INR",
		"USD",
		"EUR",
		"GBP",
		"JPY",
		"AUD",
		"CAD",
		"SGD",
		"AED",
		"SEK",
		"CHF",
		"HKD",
		"SAR",
		"QAR",
		"KWD",
		"NZD",
		"MYR",
	];
	private refreshInterval: NodeJS.Timeout | null = null;
	private quotaDay: string = "";
	private quotaDailyCount: number = 0;

	private constructor() {}

	static getInstance(): CurrencyExchangeService {
		if (!CurrencyExchangeService.instance) {
			CurrencyExchangeService.instance = new CurrencyExchangeService();
		}
		return CurrencyExchangeService.instance;
	}

	getSupportedCurrencies(): string[] {
		return [...this.supportedCurrencies];
	}

	private async delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}

	/**
	 * Cluster-safe daily quota reservation for AllRatesToday using Redis
	 * (falls back to local counter only when Redis is unavailable).
	 */
	private async reserveAllRatesTodayQuota(): Promise<{ allowed: boolean; count: number }> {
		const today = new Date().toISOString().split("T")[0];
		try {
			const redis = await getSharedRedis();
			if (redis) {
				const key = `fx:quota:allratestoday:${today}`;
				const count = await redis.incr(key);
				if (count === 1) {
					await redis.expire(key, 86_400);
				}
				return { allowed: count <= ALL_RATES_TODAY_DAILY_LIMIT, count };
			}
		} catch {
			// Fall through to local counter
		}

		if (this.quotaDay !== today) {
			this.quotaDay = today;
			this.quotaDailyCount = 0;
		}
		if (this.quotaDailyCount >= ALL_RATES_TODAY_DAILY_LIMIT) {
			return { allowed: false, count: this.quotaDailyCount };
		}
		this.quotaDailyCount++;
		return { allowed: true, count: this.quotaDailyCount };
	}

	private async getCachedPairRate(
		from: string,
		to: string,
	): Promise<{ rate: string; source: string; lastUpdated: string } | null> {
		try {
			const redis = await getSharedRedis();
			if (!redis) return null;
			const raw = await redis.get(`fx:rate:${from}:${to}`);
			if (!raw) return null;
			return JSON.parse(raw);
		} catch {
			return null;
		}
	}

	private async setCachedPairRate(
		from: string,
		to: string,
		rate: string,
		source: string,
		lastUpdated: Date,
	): Promise<void> {
		try {
			const redis = await getSharedRedis();
			if (!redis) return;
			await redis.set(
				`fx:rate:${from}:${to}`,
				JSON.stringify({ rate, source, lastUpdated: lastUpdated.toISOString() }),
				{ EX: FX_CACHE_TTL_SECONDS },
			);
		} catch {
			// Non-fatal cache write
		}
	}

	/**
	 * Tier 1: Ingests live interbank mid-market FX rates from AllRatesToday.
	 * Uses cluster-safe Redis daily quota guard (max 8 calls/day).
	 */
	async updateRatesFromAllRatesToday(): Promise<boolean> {
		const apiKey = process.env.ALL_RATES_TODAY_API_KEY;
		if (!apiKey) return false;

		const quota = await this.reserveAllRatesTodayQuota();
		if (!quota.allowed) {
			logger.info(
				`[CurrencyExchangeService] AllRatesToday daily quota ceiling reached (${ALL_RATES_TODAY_DAILY_LIMIT} calls). Skipping.`,
			);
			return false;
		}

		try {
			const targetList = this.supportedCurrencies
				.filter((c) => c !== "USD")
				.join(",");
			const url = `https://allratestoday.com/api/v1/rates?source=USD&target=${targetList}`;

			const res = await fetch(url, {
				headers: { Authorization: `Bearer ${apiKey}` },
				signal: AbortSignal.timeout(8000),
			});

			if (!res.ok) {
				logger.warn(
					`[CurrencyExchangeService] AllRatesToday returned HTTP ${res.status}: ${res.statusText}`,
				);
				return false;
			}

			const items = (await res.json()) as Array<{
				rate: number;
				source: string;
				target: string;
				time: string;
			}>;

			if (!Array.isArray(items) || items.length === 0) {
				return false;
			}

			const ratesMap: Record<string, number> = { USD: 1.0 };
			for (const item of items) {
				if (item.target && typeof item.rate === "number" && item.rate > 0) {
					ratesMap[item.target] = item.rate;
				}
			}

			const usdInr = ratesMap["INR"];
			if (!usdInr || usdInr <= 0) {
				logger.warn(
					"[CurrencyExchangeService] AllRatesToday did not return a valid USD/INR rate",
				);
				return false;
			}

			const now = new Date();
			const upsertRows: Array<{
				baseCurrency: string;
				targetCurrency: string;
				exchangeRate: string;
				dataSource: string;
				lastUpdated: Date;
			}> = [];

			// 1. USD <-> Target pairs
			for (const [target, rate] of Object.entries(ratesMap)) {
				if (target === "USD") continue;
				const decRate = new Decimal(rate);
				upsertRows.push({
					baseCurrency: "USD",
					targetCurrency: target,
					exchangeRate: decRate.toFixed(8),
					dataSource: "allratestoday",
					lastUpdated: now,
				});
				upsertRows.push({
					baseCurrency: target,
					targetCurrency: "USD",
					exchangeRate: new Decimal(1).div(decRate).toFixed(8),
					dataSource: "allratestoday",
					lastUpdated: now,
				});
			}

			// 2. INR <-> Target cross rates (computed via Decimal.js)
			const decUsdInr = new Decimal(usdInr);
			for (const [target, rateAgainstUsd] of Object.entries(ratesMap)) {
				if (target === "INR") continue;
				const decTargetUsd = new Decimal(rateAgainstUsd);
				upsertRows.push({
					baseCurrency: target,
					targetCurrency: "INR",
					exchangeRate: decUsdInr.div(decTargetUsd).toFixed(8),
					dataSource: "allratestoday",
					lastUpdated: now,
				});
				upsertRows.push({
					baseCurrency: "INR",
					targetCurrency: target,
					exchangeRate: decTargetUsd.div(decUsdInr).toFixed(8),
					dataSource: "allratestoday",
					lastUpdated: now,
				});
			}

			for (const row of upsertRows) {
				await db
					.insert(currencyRates)
					.values({
						baseCurrency: row.baseCurrency,
						targetCurrency: row.targetCurrency,
						exchangeRate: row.exchangeRate,
						dataSource: row.dataSource,
					})
					.onConflictDoUpdate({
						target: [
							currencyRates.baseCurrency,
							currencyRates.targetCurrency,
						],
						set: {
							exchangeRate: row.exchangeRate,
							dataSource: row.dataSource,
							lastUpdated: now,
						},
					});
				await this.setCachedPairRate(
					row.baseCurrency,
					row.targetCurrency,
					row.exchangeRate,
					row.dataSource,
					now,
				);
			}

			logger.info(
				`[CurrencyExchangeService] ✅ AllRatesToday ingested ${upsertRows.length} rates (Daily usage: ${quota.count}/${ALL_RATES_TODAY_DAILY_LIMIT}). USD/INR: ${usdInr}`,
			);
			return true;
		} catch (err: any) {
			logger.warn(
				`[CurrencyExchangeService] AllRatesToday fetch warning: ${err?.message || err}`,
			);
			return false;
		}
	}

	/**
	 * Tier 2 (ExchangeRate-API v6/v4 — 160+ local currencies incl. AED/SAR/QAR)
	 * with automatic Tier 3 fallback to Frankfurter (official zero-key ECB rates).
	 */
	async fetchExchangeRatesWithSource(
		baseCurrency: string = "INR",
	): Promise<ProviderFetchResult> {
		const base = normalizeCurrency(baseCurrency);
		const apiKey = process.env.EXCHANGE_RATE_API_KEY;
		const exchangeRateUrl = apiKey
			? `https://v6.exchangerate-api.com/v6/${apiKey}/latest/${base}`
			: `https://api.exchangerate-api.com/v4/latest/${base}`;

		// Tier 2: ExchangeRate-API
		try {
			const response = await fetch(exchangeRateUrl, {
				signal: AbortSignal.timeout(10_000),
			});
			if (response.ok) {
				const data = await response.json();
				const rates = apiKey ? data.conversion_rates : data.rates;
				if (rates && typeof rates === "object" && Object.keys(rates).length > 0) {
					return {
						rates,
						source: apiKey ? "exchangerate-api-v6" : "exchangerate-api-v4",
					};
				}
			}
		} catch (err: any) {
			logger.warn(
				`[CurrencyExchangeService] ExchangeRate-API failed for ${base}, falling back to Frankfurter/ECB: ${err?.message || err}`,
			);
		}

		// Tier 3: Frankfurter (Official European Central Bank reference rates — zero-key)
		const frankfurterUrl = `https://api.frankfurter.dev/v1/latest?base=${base}`;
		const ecbResponse = await fetch(frankfurterUrl, {
			signal: AbortSignal.timeout(10_000),
		});
		if (!ecbResponse.ok) {
			throw new Error(
				`All FX providers failed for base ${base} (Frankfurter HTTP ${ecbResponse.status})`,
			);
		}
		const ecbData = (await ecbResponse.json()) as {
			base: string;
			rates: Record<string, number>;
		};
		if (!ecbData?.rates || Object.keys(ecbData.rates).length === 0) {
			throw new Error(`Frankfurter/ECB returned empty rates for base ${base}`);
		}
		return {
			rates: { ...ecbData.rates, [base]: 1.0 },
			source: "frankfurter-ecb",
		};
	}

	async fetchExchangeRates(
		baseCurrency: string = "INR",
	): Promise<Record<string, number>> {
		const { rates } = await this.fetchExchangeRatesWithSource(baseCurrency);
		return rates;
	}

	async updateCurrencyRates(baseCurrency: string = "INR"): Promise<void> {
		const base = normalizeCurrency(baseCurrency);
		const { rates, source } = await this.fetchExchangeRatesWithSource(base);
		const now = new Date();

		for (const [targetCurrency, rate] of Object.entries(rates)) {
			if (
				typeof rate === "number" &&
				rate > 0 &&
				this.supportedCurrencies.includes(targetCurrency)
			) {
				const fixedRate = new Decimal(rate).toFixed(8);
				await db
					.insert(currencyRates)
					.values({
						baseCurrency: base,
						targetCurrency,
						exchangeRate: fixedRate,
						dataSource: source,
					})
					.onConflictDoUpdate({
						target: [
							currencyRates.baseCurrency,
							currencyRates.targetCurrency,
						],
						set: {
							exchangeRate: fixedRate,
							dataSource: source,
							lastUpdated: now,
						},
					});
				await this.setCachedPairRate(base, targetCurrency, fixedRate, source, now);
			}
		}
	}

	/**
	 * Resolves a single FX pair with full GCR v1.0 explainability metadata
	 * (Redis cache -> DB direct -> DB inverse -> live 3-tier provider refresh).
	 */
	async getExchangeRateDetails(
		fromCurrency: string,
		toCurrency: string,
	): Promise<ExchangeRateQuote> {
		const from = normalizeCurrency(fromCurrency);
		const to = normalizeCurrency(toCurrency);
		const nowIso = new Date().toISOString();

		if (from === to) {
			return {
				from,
				to,
				rate: "1.00000000",
				rateNumber: 1,
				inverseRate: "1.00000000",
				source: "identity",
				lastUpdated: nowIso,
				engine_version: FX_ENGINE_VERSION,
				calculation_timestamp: nowIso,
			};
		}

		// 1. Redis hot cache
		const cached = await this.getCachedPairRate(from, to);
		if (cached) {
			const dec = new Decimal(cached.rate);
			return {
				from,
				to,
				rate: dec.toFixed(8),
				rateNumber: dec.toNumber(),
				inverseRate: new Decimal(1).div(dec).toFixed(8),
				source: cached.source,
				lastUpdated: cached.lastUpdated,
				engine_version: FX_ENGINE_VERSION,
				calculation_timestamp: nowIso,
			};
		}

		// 2. Direct DB lookup
		const direct = await db.query.currencyRates.findFirst({
			where: and(
				eq(currencyRates.baseCurrency, from),
				eq(currencyRates.targetCurrency, to),
			),
		});
		if (direct) {
			const dec = new Decimal(direct.exchangeRate);
			const updated = direct.lastUpdated ?? new Date();
			const source = direct.dataSource || "database";
			await this.setCachedPairRate(from, to, dec.toFixed(8), source, updated);
			return {
				from,
				to,
				rate: dec.toFixed(8),
				rateNumber: dec.toNumber(),
				inverseRate: new Decimal(1).div(dec).toFixed(8),
				source,
				lastUpdated: updated.toISOString(),
				engine_version: FX_ENGINE_VERSION,
				calculation_timestamp: nowIso,
			};
		}

		// 3. Inverse DB lookup
		const inverse = await db.query.currencyRates.findFirst({
			where: and(
				eq(currencyRates.baseCurrency, to),
				eq(currencyRates.targetCurrency, from),
			),
		});
		if (inverse && new Decimal(inverse.exchangeRate).gt(0)) {
			const invDec = new Decimal(inverse.exchangeRate);
			const dec = new Decimal(1).div(invDec);
			const updated = inverse.lastUpdated ?? new Date();
			const source = `${inverse.dataSource || "database"}:inverse`;
			await this.setCachedPairRate(from, to, dec.toFixed(8), source, updated);
			return {
				from,
				to,
				rate: dec.toFixed(8),
				rateNumber: dec.toNumber(),
				inverseRate: invDec.toFixed(8),
				source,
				lastUpdated: updated.toISOString(),
				engine_version: FX_ENGINE_VERSION,
				calculation_timestamp: nowIso,
			};
		}

		// 4. Live multi-provider refresh (supports any ISO-4217 local currency even outside default 17)
		const { rates, source } = await this.fetchExchangeRatesWithSource(from);
		const liveRate = rates[to];
		if (!liveRate || liveRate <= 0) {
			throw new Error(`Unable to find exchange rate from ${from} to ${to}`);
		}

		const dec = new Decimal(liveRate);
		const now = new Date();
		const fixedRate = dec.toFixed(8);
		await db
			.insert(currencyRates)
			.values({
				baseCurrency: from,
				targetCurrency: to,
				exchangeRate: fixedRate,
				dataSource: source,
			})
			.onConflictDoUpdate({
				target: [currencyRates.baseCurrency, currencyRates.targetCurrency],
				set: {
					exchangeRate: fixedRate,
					dataSource: source,
					lastUpdated: now,
				},
			});
		await this.setCachedPairRate(from, to, fixedRate, source, now);

		return {
			from,
			to,
			rate: fixedRate,
			rateNumber: dec.toNumber(),
			inverseRate: new Decimal(1).div(dec).toFixed(8),
			source,
			lastUpdated: now.toISOString(),
			engine_version: FX_ENGINE_VERSION,
			calculation_timestamp: nowIso,
		};
	}

	/**
	 * Converts an amount from one currency to another using exact Decimal.js Money arithmetic.
	 */
	async convertAmount(
		amount: number,
		fromCurrency: string,
		toCurrency: string,
	): Promise<number> {
		if (fromCurrency === toCurrency) {
			return amount;
		}
		const quote = await this.getExchangeRateDetails(fromCurrency, toCurrency);
		const converted = Money.of(amount, quote.from).convertTo(quote.to, quote.rate);
		return converted.amount.toNumber();
	}

	/**
	 * Retrieves the exchange rate between two currencies.
	 * Returns 1 unit of fromCurrency expressed in toCurrency (e.g. USD -> INR).
	 */
	async getExchangeRate(
		fromCurrency: string,
		toCurrency: string,
	): Promise<number> {
		if (fromCurrency === toCurrency) {
			return 1.0;
		}
		const quote = await this.getExchangeRateDetails(fromCurrency, toCurrency);
		return quote.rateNumber;
	}

	async initializeRates(): Promise<void> {
		console.log("🔄 Initializing currency exchange rates...");

		const allRatesSuccess = await this.updateRatesFromAllRatesToday();
		if (allRatesSuccess) {
			console.log(
				"✅ Currency exchange rates successfully initialized via AllRatesToday interbank feed",
			);
			return;
		}

		let successCount = 0;
		let failCount = 0;

		for (const currency of this.supportedCurrencies) {
			try {
				await this.updateCurrencyRates(currency);
				successCount++;
			} catch (err: any) {
				failCount++;
				if (failCount === 1) {
					console.warn(
						`⚠️ Currency rate fetch limited (${err.message || "rate limited"}). Using cached rates for remaining currencies.`,
					);
				}
			}
			if (failCount === 0) {
				await this.delay(1500);
			} else {
				break;
			}
		}

		console.log(
			`✅ Currency exchange rates initialized (${successCount} updated, ${failCount > 0 ? failCount + " using cached" : "all fresh"})`,
		);
	}

	startAutoRefresh(): void {
		this.refreshInterval = setInterval(
			async () => {
				console.log("🔄 Auto-refreshing currency exchange rates...");
				const success = await this.updateRatesFromAllRatesToday();
				if (!success) {
					try {
						await this.updateCurrencyRates("INR");
					} catch {
						// Silently continue - rates will use cached values
					}
				}
			},
			4 * 60 * 60 * 1000,
		);

		console.log("✅ Currency auto-refresh started (4-hour interval with Redis quota guard + ECB fallback)");
	}

	stopAutoRefresh(): void {
		if (this.refreshInterval) {
			clearInterval(this.refreshInterval);
			this.refreshInterval = null;
			console.log("Currency auto-refresh stopped");
		}
	}
}

export const currencyExchangeService = CurrencyExchangeService.getInstance();
