import { describe, it, expect } from "vitest";
import {
	calculateIndianFxGstInr,
	computeFxQuote,
	buildFxSettlementJournalLegs,
	isFxWeekendClosed,
	FX_PRICING_ENGINE_VERSION,
} from "../core/finance/fx-pricing-engine";
import { validateBalancedJournal } from "../services/ledger/double-entry-ledger-service";

describe("Institutional FX Markup, Fee & GST Rule 32(2)(b) Pricing Engine", () => {
	it("computes exact Indian CGST Rule 32(2)(b) slabs across all 3 tiers + cap", () => {
		// Slab 1: ₹10,000 -> 1% = ₹100, min ₹250 -> 18% = ₹45.00
		const s1Min = calculateIndianFxGstInr("10000");
		expect(s1Min.taxableConversionValue.toFixed(2)).toBe("250.00");
		expect(s1Min.conversionGst.toFixed(2)).toBe("45.00");

		// Slab 1 upper: ₹1,00,000 -> 1% = ₹1,000 -> 18% = ₹180.00
		const s1Max = calculateIndianFxGstInr("100000");
		expect(s1Max.taxableConversionValue.toFixed(2)).toBe("1000.00");
		expect(s1Max.conversionGst.toFixed(2)).toBe("180.00");

		// Slab 2: ₹5,00,000 -> ₹1,000 + 0.5% of ₹4,00,000 = ₹3,000 -> 18% = ₹540.00
		const s2 = calculateIndianFxGstInr("500000");
		expect(s2.taxableConversionValue.toFixed(2)).toBe("3000.00");
		expect(s2.conversionGst.toFixed(2)).toBe("540.00");

		// Slab 3: ₹20,00,000 -> ₹5,500 + 0.1% of ₹10,00,000 = ₹6,500 -> 18% = ₹1,170.00
		const s3 = calculateIndianFxGstInr("2000000");
		expect(s3.taxableConversionValue.toFixed(2)).toBe("6500.00");
		expect(s3.conversionGst.toFixed(2)).toBe("1170.00");

		// Slab 3 cap: ₹100,00,00,000 -> capped at ₹60,000 taxable -> 18% = ₹10,800.00
		const s3Cap = calculateIndianFxGstInr("1000000000");
		expect(s3Cap.taxableConversionValue.toFixed(2)).toBe("60000.00");
		expect(s3Cap.conversionGst.toFixed(2)).toBe("10800.00");
	});

	it("applies segment-tiered FX markup and beats traditional Indian bank spreads", () => {
		const weekday = new Date("2026-12-16T10:00:00Z"); // Wednesday
		expect(isFxWeekendClosed(weekday)).toBe(false);

		const retailQuote = computeFxQuote({
			amount: "100000",
			fromCurrency: "INR",
			toCurrency: "USD",
			midMarketRate: "0.01190476", // ~84 INR/USD
			userSegment: "retail",
			rail: "lrs_wire",
			asOf: weekday,
		});

		const instQuote = computeFxQuote({
			amount: "100000",
			fromCurrency: "INR",
			toCurrency: "USD",
			midMarketRate: "0.01190476",
			userSegment: "institutional",
			rail: "lrs_wire",
			asOf: weekday,
		});

		expect(retailQuote.engine_version).toBe(FX_PRICING_ENGINE_VERSION);
		expect(retailQuote.markupBps).toBe(45);
		expect(instQuote.markupBps).toBe(8);
		expect(retailQuote.fixedFeeAmount).toBe("250.00");
		// GST = 180 (conversion) + 45 (18% of ₹250 wire fee) = ₹225.00
		expect(retailQuote.statutoryGstAmount).toBe("225.00");
		expect(Number(retailQuote.peerComparison.estimatedSavingsInSource)).toBeGreaterThan(2000);
		expect(Number(instQuote.netConvertedAmount)).toBeGreaterThan(
			Number(retailQuote.netConvertedAmount),
		);
	});

	it("applies weekend liquidity surcharge when FX markets are closed", () => {
		const saturday = new Date("2026-12-19T12:00:00Z"); // Saturday
		expect(isFxWeekendClosed(saturday)).toBe(true);

		const weekendQuote = computeFxQuote({
			amount: "10000",
			fromCurrency: "USD",
			toCurrency: "EUR",
			midMarketRate: "0.92",
			userSegment: "retail",
			rail: "internal",
			asOf: saturday,
		});

		expect(weekendQuote.isWeekendMarketClosed).toBe(true);
		expect(weekendQuote.markupBps).toBe(45);
		expect(weekendQuote.weekendSurchargeBps).toBe(50);
		expect(weekendQuote.totalSpreadBps).toBe(95);
	});

	it("generates strictly balanced multi-currency Double-Entry Ledger legs for settlement", () => {
		const weekday = new Date("2026-12-16T10:00:00Z");
		const quote = computeFxQuote({
			amount: "500000",
			fromCurrency: "INR",
			toCurrency: "USD",
			midMarketRate: "0.0119",
			userSegment: "hni",
			rail: "lrs_wire",
			asOf: weekday,
		});

		const legs = buildFxSettlementJournalLegs(quote, {
			clientSourceCashAccountId: "acct-client-inr",
			clientTargetCashAccountId: "acct-client-usd",
			fxBridgeSourceAccountId: "acct-fx-bridge-inr",
			fxBridgeTargetAccountId: "acct-fx-bridge-usd",
			fxMarkupRevenueAccountId: "acct-rev-fx-markup",
			fxFixedFeeRevenueAccountId: "acct-rev-fx-wire-fee",
			gstPayableAccountId: "acct-liab-gst-payable",
		});

		const validation = validateBalancedJournal(legs);
		expect(validation.valid).toBe(true);
		expect(validation.totalsByCurrency.INR.debits).toBe("500000.00000000");
		expect(validation.totalsByCurrency.INR.credits).toBe("500000.00000000");
		expect(Number(validation.totalsByCurrency.USD.debits)).toBeGreaterThan(0);
		expect(validation.totalsByCurrency.USD.debits).toBe(
			validation.totalsByCurrency.USD.credits,
		);
	});
});
