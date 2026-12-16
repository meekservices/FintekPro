/**
 * Institutional Money Value Object (ISO-4217 + Decimal.js)
 *
 * Purpose:
 *   Enforces exact fixed-point monetary arithmetic and currency safety across
 *   all FintekPro pricing, fee, tax, ledger, and multi-currency FX workflows.
 *   Eliminates IEEE-754 floating-point drift and accidental cross-currency math.
 *
 * Compliance: FintekPro GCR v1.0 (Financial Logic Integrity — deterministic math).
 */

import Decimal from "decimal.js";

Decimal.set({
	precision: 28,
	rounding: Decimal.ROUND_HALF_EVEN, // Institutional banker's rounding
});

export type CurrencyCode =
	| "INR"
	| "USD"
	| "EUR"
	| "GBP"
	| "SGD"
	| "AED"
	| "JPY"
	| "CHF"
	| "AUD"
	| "CAD"
	| "HKD"
	| (string & {});

const ZERO_DECIMAL_CURRENCIES = new Set<string>(["JPY", "KRW", "VND"]);
const THREE_DECIMAL_CURRENCIES = new Set<string>(["BHD", "KWD", "OMR"]);

/**
 * Returns the standard ISO-4217 minor-unit exponent (e.g., 2 for INR/USD, 0 for JPY, 3 for KWD).
 *
 * @param currency - ISO-4217 3-letter currency code
 * @returns Number of minor-unit decimal places
 */
export function getCurrencyScale(currency: string): number {
	const code = normalizeCurrency(currency);
	if (ZERO_DECIMAL_CURRENCIES.has(code)) return 0;
	if (THREE_DECIMAL_CURRENCIES.has(code)) return 3;
	return 2;
}

/**
 * Validates and normalizes an ISO-4217 3-letter currency code.
 *
 * @param currency - Currency code string
 * @returns Uppercase 3-letter ISO-4217 code
 * @throws Error if the code is not a 3-letter ASCII currency code
 */
export function normalizeCurrency(currency: string): CurrencyCode {
	const code = (currency || "").trim().toUpperCase();
	if (!/^[A-Z]{3}$/.test(code)) {
		throw new Error(`INVALID_CURRENCY_CODE: Expected 3-letter ISO-4217 code, received "${currency}"`);
	}
	return code as CurrencyCode;
}

export interface SerializedMoney {
	amount: string;
	currency: CurrencyCode;
	scale: number;
}

export class Money {
	public readonly amount: Decimal;
	public readonly currency: CurrencyCode;

	private constructor(amount: Decimal, currency: CurrencyCode) {
		if (!amount.isFinite()) {
			throw new Error(`INVALID_MONEY_AMOUNT: Amount must be finite, received "${amount.toString()}"`);
		}
		this.amount = amount;
		this.currency = currency;
	}

	/**
	 * Constructs a Money instance from a string, number, or Decimal.
	 * Prefer string or Decimal inputs to avoid upstream IEEE-754 precision loss.
	 */
	static of(value: Decimal.Value, currency: CurrencyCode): Money {
		const code = normalizeCurrency(currency);
		const dec = new Decimal(value);
		return new Money(dec, code);
	}

	/** Constructs a zero Money value in the given currency. */
	static zero(currency: CurrencyCode): Money {
		return Money.of(0, currency);
	}

	/** Constructs a Money value from integer minor units (e.g. paise / cents). */
	static fromMinorUnits(minorUnits: number | bigint | string, currency: CurrencyCode): Money {
		const code = normalizeCurrency(currency);
		const scale = getCurrencyScale(code);
		const divisor = new Decimal(10).pow(scale);
		return new Money(new Decimal(minorUnits.toString()).div(divisor), code);
	}

	/** Converts this Money value to integer minor units (rounded half-even). */
	toMinorUnits(): bigint {
		const scale = getCurrencyScale(this.currency);
		const factor = new Decimal(10).pow(scale);
		const rounded = this.amount.mul(factor).toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN);
		return BigInt(rounded.toFixed(0));
	}

	private assertSameCurrency(other: Money): void {
		if (this.currency !== other.currency) {
			throw new Error(
				`CURRENCY_MISMATCH: Cannot combine ${this.currency} and ${other.currency} without explicit FX conversion`,
			);
		}
	}

	add(other: Money): Money {
		this.assertSameCurrency(other);
		return new Money(this.amount.plus(other.amount), this.currency);
	}

	subtract(other: Money): Money {
		this.assertSameCurrency(other);
		return new Money(this.amount.minus(other.amount), this.currency);
	}

	multiply(factor: Decimal.Value): Money {
		return new Money(this.amount.mul(new Decimal(factor)), this.currency);
	}

	divide(divisor: Decimal.Value): Money {
		const d = new Decimal(divisor);
		if (d.isZero()) {
			throw new Error("DIVISION_BY_ZERO: Cannot divide Money by zero");
		}
		return new Money(this.amount.div(d), this.currency);
	}

	/** Computes percentage (e.g., percentage(12.5) = 12.5% of this amount). */
	percentage(pct: Decimal.Value): Money {
		return new Money(this.amount.mul(new Decimal(pct)).div(100), this.currency);
	}

	negate(): Money {
		return new Money(this.amount.neg(), this.currency);
	}

	abs(): Money {
		return new Money(this.amount.abs(), this.currency);
	}

	/** Rounds to standard minor-unit scale (or custom scale) using banker's rounding. */
	round(scale: number = getCurrencyScale(this.currency)): Money {
		return new Money(this.amount.toDecimalPlaces(scale, Decimal.ROUND_HALF_EVEN), this.currency);
	}

	/**
	 * Converts this Money to a target currency using an explicit FX rate
	 * (1 unit of `this.currency` = `fxRate` units of `targetCurrency`).
	 */
	convertTo(targetCurrency: CurrencyCode, fxRate: Decimal.Value): Money {
		const target = normalizeCurrency(targetCurrency);
		const rate = new Decimal(fxRate);
		if (!rate.isFinite() || rate.lte(0)) {
			throw new Error(`INVALID_FX_RATE: FX rate must be positive and finite, received "${fxRate}"`);
		}
		if (target === this.currency) {
			return this;
		}
		return new Money(this.amount.mul(rate), target);
	}

	/**
	 * Penny-exact allocation across weighted shares (largest-remainder method).
	 * Guarantees `sum(allocated) === this.round()` with zero rounding leakage.
	 * Essential for brokerage/commission waterfalls and tax splits.
	 */
	allocate(ratios: Decimal.Value[]): Money[] {
		if (ratios.length === 0) {
			throw new Error("ALLOCATION_ERROR: At least one ratio is required");
		}
		const weights = ratios.map((r) => new Decimal(r));
		if (weights.some((w) => w.isNegative())) {
			throw new Error("ALLOCATION_ERROR: Ratios must be non-negative");
		}
		const totalWeight = weights.reduce((acc, w) => acc.plus(w), new Decimal(0));
		if (totalWeight.isZero()) {
			throw new Error("ALLOCATION_ERROR: Sum of ratios must be greater than zero");
		}

		const scale = getCurrencyScale(this.currency);
		const factor = new Decimal(10).pow(scale);
		const totalMinor = this.amount.mul(factor).toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN);
		const sign = totalMinor.isNegative() ? -1 : 1;
		const absTotalMinor = totalMinor.abs();

		const rawShares = weights.map((w) => absTotalMinor.mul(w).div(totalWeight));
		const floorShares = rawShares.map((s) => s.floor());
		const remainders = rawShares.map((s, idx) => ({
			idx,
			rem: s.minus(floorShares[idx]),
		}));

		let leftover = absTotalMinor
			.minus(floorShares.reduce((acc, s) => acc.plus(s), new Decimal(0)))
			.toNumber();

		remainders.sort((a, b) => b.rem.comparedTo(a.rem) || a.idx - b.idx);
		for (let i = 0; i < leftover; i++) {
			floorShares[remainders[i].idx] = floorShares[remainders[i].idx].plus(1);
		}

		return floorShares.map(
			(minor) => new Money(minor.mul(sign).div(factor), this.currency),
		);
	}

	isZero(): boolean {
		return this.amount.isZero();
	}

	isPositive(): boolean {
		return this.amount.gt(0);
	}

	isNegative(): boolean {
		return this.amount.lt(0);
	}

	equals(other: Money): boolean {
		return this.currency === other.currency && this.amount.equals(other.amount);
	}

	compareTo(other: Money): number {
		this.assertSameCurrency(other);
		return this.amount.comparedTo(other.amount);
	}

	toFixed(scale: number = getCurrencyScale(this.currency)): string {
		return this.amount.toDecimalPlaces(scale, Decimal.ROUND_HALF_EVEN).toFixed(scale);
	}

	/** Locale-aware international formatting using Intl.NumberFormat. */
	format(locale: string = "en-US"): string {
		const scale = getCurrencyScale(this.currency);
		return new Intl.NumberFormat(locale, {
			style: "currency",
			currency: this.currency,
			minimumFractionDigits: scale,
			maximumFractionDigits: scale,
		}).format(Number(this.toFixed(scale)));
	}

	toJSON(): SerializedMoney {
		const scale = getCurrencyScale(this.currency);
		return {
			amount: this.toFixed(scale),
			currency: this.currency,
			scale,
		};
	}

	toString(): string {
		return `${this.currency} ${this.toFixed()}`;
	}
}
