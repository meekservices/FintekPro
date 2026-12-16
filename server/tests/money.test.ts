import { describe, it, expect } from "vitest";
import { Money, getCurrencyScale } from "../core/finance/money";

describe("Institutional Money Value Object (Decimal.js + ISO-4217)", () => {
	it("avoids IEEE-754 floating-point drift on 0.1 + 0.2", () => {
		const a = Money.of("0.1", "USD");
		const b = Money.of("0.2", "USD");
		expect(a.add(b).toFixed()).toBe("0.30");
		expect(a.add(b).equals(Money.of("0.3", "USD"))).toBe(true);
	});

	it("rejects cross-currency arithmetic without explicit FX conversion", () => {
		const inr = Money.of("1000", "INR");
		const usd = Money.of("10", "USD");
		expect(() => inr.add(usd)).toThrow(/CURRENCY_MISMATCH/);
		expect(() => inr.subtract(usd)).toThrow(/CURRENCY_MISMATCH/);
		expect(() => inr.compareTo(usd)).toThrow(/CURRENCY_MISMATCH/);
	});

	it("converts currencies deterministically with explicit FX rate", () => {
		const usd = Money.of("100.00", "USD");
		const inr = usd.convertTo("INR", "84.25");
		expect(inr.currency).toBe("INR");
		expect(inr.toFixed()).toBe("8425.00");
	});

	it("handles 0-decimal (JPY) and 3-decimal (KWD) minor units accurately", () => {
		expect(getCurrencyScale("JPY")).toBe(0);
		expect(getCurrencyScale("KWD")).toBe(3);
		expect(getCurrencyScale("INR")).toBe(2);

		expect(Money.fromMinorUnits(1500, "JPY").toFixed()).toBe("1500");
		expect(Money.fromMinorUnits(12345, "INR").toFixed()).toBe("123.45");
		expect(Money.of("123.45", "INR").toMinorUnits()).toBe(12345n);
	});

	it("allocates funds with zero rounding leakage (penny-exact waterfall)", () => {
		const pool = Money.of("100.00", "INR");
		const splits = pool.allocate([1, 1, 1]);
		expect(splits.map((s) => s.toFixed())).toEqual(["33.34", "33.33", "33.33"]);
		const sum = splits.reduce((acc, m) => acc.add(m), Money.zero("INR"));
		expect(sum.equals(pool)).toBe(true);
	});
});
