import { describe, it, expect, vi, afterEach } from "vitest";
import {
	CurrencyExchangeService,
	FX_ENGINE_VERSION,
} from "../services/currency-exchange-service";

describe("CurrencyExchangeService (3-Tier Resilient FX + Decimal.js)", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("supports 17 global & regional currencies including MENA and APAC", () => {
		const svc = CurrencyExchangeService.getInstance();
		const supported = svc.getSupportedCurrencies();
		expect(supported).toContain("INR");
		expect(supported).toContain("USD");
		expect(supported).toContain("AED");
		expect(supported).toContain("SAR");
		expect(supported).toContain("QAR");
		expect(supported).toContain("KWD");
		expect(supported).toContain("SGD");
		expect(supported).toContain("HKD");
		expect(supported.length).toBeGreaterThanOrEqual(17);
	});

	it("returns exact identity quote with GCR v1.0 explainability metadata", async () => {
		const svc = CurrencyExchangeService.getInstance();
		const quote = await svc.getExchangeRateDetails("inr", "INR");
		expect(quote.from).toBe("INR");
		expect(quote.to).toBe("INR");
		expect(quote.rate).toBe("1.00000000");
		expect(quote.source).toBe("identity");
		expect(quote.engine_version).toBe(FX_ENGINE_VERSION);
	});

	it("falls back to Frankfurter/ECB when ExchangeRate-API fails", async () => {
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValueOnce(
				new Response("rate limited", { status: 429, statusText: "Too Many Requests" }),
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						base: "USD",
						date: "2026-12-16",
						rates: { INR: 84.5, EUR: 0.92, GBP: 0.79 },
					}),
					{ status: 200, headers: { "content-type": "application/json" } },
				),
			);

		const svc = CurrencyExchangeService.getInstance();
		const result = await svc.fetchExchangeRatesWithSource("USD");

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(result.source).toBe("frankfurter-ecb");
		expect(result.rates.INR).toBe(84.5);
		expect(result.rates.USD).toBe(1.0);
	});

	it("rejects malformed currency codes", async () => {
		const svc = CurrencyExchangeService.getInstance();
		await expect(svc.getExchangeRateDetails("INVALID", "USD")).rejects.toThrow(
			/INVALID_CURRENCY_CODE/,
		);
	});
});
