/**
 * Bond Calculator Utilities
 *
 * Financial calculations for bonds including:
 * - Yield to Maturity (YTM)
 * - Duration (Macaulay and Modified)
 * - Accrued Interest
 * - Bond Pricing
 * - Current Yield
 *
 * Python sidecar (scipy brentq) is used as primary engine for YTM, duration,
 * and convexity. Newton-Raphson is the fallback.
 */

import { Decimal, FinancialMath } from "./core/finance/math-engine";
import { callPython } from "./clients/python-client";

export const BOND_CALCULATOR_ENGINE_VERSION = "2.0.0-DECIMAL";

/**
 * Calculate days between two dates
 */
function daysBetween(date1: Date, date2: Date): number {
	const msPerDay = 1000 * 60 * 60 * 24;
	const diff = Math.abs(date2.getTime() - date1.getTime());
	return Math.floor(diff / msPerDay);
}

/**
 * Calculate accrued interest on a bond
 */
export function calculateAccruedInterest(params: {
	faceValue: number;
	couponRate: number; // Annual coupon rate as percentage
	lastCouponDate: Date;
	settlementDate: Date;
	frequency: "annual" | "semi_annual" | "quarterly" | "monthly";
}): number {
	const { faceValue, couponRate, lastCouponDate, settlementDate, frequency } =
		params;

	// Days per period
	const daysPerPeriod: Record<typeof frequency, string> = {
		annual: "365",
		semi_annual: "182.5",
		quarterly: "91.25",
		monthly: "30.42",
	};

	const daysSinceLastCoupon = new Decimal(daysBetween(lastCouponDate, settlementDate));
	const periodsPerYear: Record<typeof frequency, number> = {
		annual: 1,
		semi_annual: 2,
		quarterly: 4,
		monthly: 12,
	};

	const couponPerPeriod = FinancialMath.d(faceValue)
		.times(FinancialMath.d(couponRate).dividedBy(100))
		.dividedBy(periodsPerYear[frequency]);
	const accruedInterest = couponPerPeriod.times(
		daysSinceLastCoupon.dividedBy(daysPerPeriod[frequency]),
	);

	return accruedInterest.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN).toNumber();
}

const FREQ_MAP: Record<string, number> = {
	annual: 1,
	semi_annual: 2,
	quarterly: 4,
	monthly: 12,
};

/**
 * Shared Python bond analytics call — fetches all metrics in one round-trip.
 * Returns null when sidecar is unavailable.
 */
async function fetchPythonBondAnalytics(params: {
	faceValue: number;
	currentPrice?: number;
	ytm?: number;
	couponRate: number;
	yearsToMaturity: number;
	frequency: string;
}): Promise<{
	ytmPct: number;
	macaulayDuration: number;
	modifiedDuration: number;
	convexity: number;
} | null> {
	try {
		const payload: Record<string, number> = {
			faceValue: params.faceValue,
			couponRate: params.couponRate,
			yearsToMaturity: params.yearsToMaturity,
			frequency: FREQ_MAP[params.frequency] ?? 2,
		};
		if (params.currentPrice != null) payload.cleanPrice = params.currentPrice;
		if (params.ytm != null) payload.ytm = params.ytm;
		const r = await callPython<any>(
			"/api/fixed-income/bond-analytics",
			"POST",
			payload,
		);
		if (r && !r.error && r.ytmPct != null) {
			return {
				ytmPct: Number(r.ytmPct),
				macaulayDuration: Number(r.macaulayDuration),
				modifiedDuration: Number(r.modifiedDuration),
				convexity: Number(r.convexity),
			};
		}
	} catch {
		// sidecar unavailable
	}
	return null;
}

/**
 * Calculate Yield to Maturity (YTM).
 * Uses Python sidecar (scipy brentq) first; falls back to Newton-Raphson.
 */
export async function calculateYieldToMaturity(params: {
	faceValue: number;
	currentPrice: number;
	couponRate: number;
	yearsToMaturity: number;
	frequency: "annual" | "semi_annual" | "quarterly" | "monthly";
}): Promise<number> {
	const { faceValue, currentPrice, couponRate, yearsToMaturity, frequency } =
		params;

	const pyResult = await fetchPythonBondAnalytics({
		faceValue,
		currentPrice,
		couponRate,
		yearsToMaturity,
		frequency,
	});
	if (pyResult) return pyResult.ytmPct;

	// Newton-Raphson fallback in 28-digit Decimal precision
	if (currentPrice <= 0 || yearsToMaturity <= 0 || faceValue <= 0) return 0;
	const n = new Decimal(FREQ_MAP[frequency] ?? 2);
	const yearsDec = FinancialMath.d(yearsToMaturity);
	const totalPeriods = yearsDec.times(n).round().toNumber();
	const fvDec = FinancialMath.d(faceValue);
	const priceDec = FinancialMath.d(currentPrice);
	const couponPayment = fvDec
		.times(FinancialMath.d(couponRate).dividedBy(100))
		.dividedBy(n);
	let ytm = couponPayment
		.times(n)
		.plus(fvDec.minus(priceDec).dividedBy(yearsDec))
		.dividedBy(priceDec);
	const tol = new Decimal("0.000001");

	for (let i = 0; i < 100; i++) {
		const ytmPerPeriod = ytm.dividedBy(n);
		const onePlusYtm = new Decimal(1).plus(ytmPerPeriod);
		if (onePlusYtm.lte(0)) break;

		let pv = new Decimal(0);
		for (let t = 1; t <= totalPeriods; t++) {
			pv = pv.plus(couponPayment.dividedBy(Decimal.pow(onePlusYtm, t)));
		}
		pv = pv.plus(fvDec.dividedBy(Decimal.pow(onePlusYtm, totalPeriods)));

		let dpv = new Decimal(0);
		for (let t = 1; t <= totalPeriods; t++) {
			dpv = dpv.plus(
				couponPayment
					.times(-t)
					.dividedBy(n.times(Decimal.pow(onePlusYtm, t + 1))),
			);
		}
		dpv = dpv.plus(
			fvDec
				.times(-totalPeriods)
				.dividedBy(n.times(Decimal.pow(onePlusYtm, totalPeriods + 1))),
		);
		if (dpv.isZero() || !dpv.isFinite()) break;

		const newYtm = ytm.minus(pv.minus(priceDec).dividedBy(dpv));
		if (newYtm.minus(ytm).abs().lt(tol)) {
			return newYtm.times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN).toNumber();
		}
		ytm = newYtm;
	}
	return ytm.times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN).toNumber();
}

/**
 * Calculate current yield of a bond
 */
export function calculateCurrentYield(params: {
	faceValue: number;
	currentPrice: number;
	couponRate: number; // Annual coupon rate as percentage
}): number {
	const { faceValue, currentPrice, couponRate } = params;
	if (currentPrice <= 0) return 0;
	const annualCoupon = FinancialMath.d(faceValue).times(
		FinancialMath.d(couponRate).dividedBy(100),
	);
	const currentYield = annualCoupon
		.dividedBy(FinancialMath.d(currentPrice))
		.times(100);

	return currentYield.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN).toNumber();
}

/**
 * Calculate Macaulay Duration.
 * Uses Python sidecar first; falls back to TS implementation.
 */
export async function calculateMacaulayDuration(params: {
	faceValue: number;
	couponRate: number;
	yieldToMaturity: number;
	yearsToMaturity: number;
	frequency: "annual" | "semi_annual" | "quarterly" | "monthly";
}): Promise<number> {
	const { faceValue, couponRate, yieldToMaturity, yearsToMaturity, frequency } =
		params;

	const pyResult = await fetchPythonBondAnalytics({
		faceValue,
		couponRate,
		ytm: yieldToMaturity,
		yearsToMaturity,
		frequency,
	});
	if (pyResult) return pyResult.macaulayDuration;

	// TS fallback in Decimal precision
	const n = new Decimal(FREQ_MAP[frequency] ?? 2);
	const totalPeriods = FinancialMath.d(yearsToMaturity).times(n).round().toNumber();
	const fvDec = FinancialMath.d(faceValue);
	const couponPayment = fvDec
		.times(FinancialMath.d(couponRate).dividedBy(100))
		.dividedBy(n);
	const ytmPerPeriod = FinancialMath.d(yieldToMaturity).dividedBy(100).dividedBy(n);
	const onePlusYtm = new Decimal(1).plus(ytmPerPeriod);

	let pvCashFlows = new Decimal(0);
	let weightedPv = new Decimal(0);
	for (let t = 1; t <= totalPeriods; t++) {
		const pv = couponPayment.dividedBy(Decimal.pow(onePlusYtm, t));
		pvCashFlows = pvCashFlows.plus(pv);
		weightedPv = weightedPv.plus(new Decimal(t).dividedBy(n).times(pv));
	}
	const pvFace = fvDec.dividedBy(Decimal.pow(onePlusYtm, totalPeriods));
	pvCashFlows = pvCashFlows.plus(pvFace);
	weightedPv = weightedPv.plus(new Decimal(totalPeriods).dividedBy(n).times(pvFace));
	if (pvCashFlows.isZero()) return 0;
	return weightedPv
		.dividedBy(pvCashFlows)
		.toDecimalPlaces(3, Decimal.ROUND_HALF_EVEN)
		.toNumber();
}

/**
 * Calculate Modified Duration.
 * Uses Python sidecar first; falls back to TS implementation.
 */
export async function calculateModifiedDuration(params: {
	macaulayDuration: number;
	yieldToMaturity: number;
	frequency: "annual" | "semi_annual" | "quarterly" | "monthly";
	faceValue?: number;
	couponRate?: number;
	yearsToMaturity?: number;
}): Promise<number> {
	const {
		macaulayDuration,
		yieldToMaturity,
		frequency,
		faceValue,
		couponRate,
		yearsToMaturity,
	} = params;

	if (faceValue != null && couponRate != null && yearsToMaturity != null) {
		const pyResult = await fetchPythonBondAnalytics({
			faceValue,
			couponRate,
			ytm: yieldToMaturity,
			yearsToMaturity,
			frequency,
		});
		if (pyResult) return pyResult.modifiedDuration;
	}

	// TS fallback in Decimal precision
	const n = new Decimal(FREQ_MAP[frequency] ?? 2);
	const denom = new Decimal(1).plus(
		FinancialMath.d(yieldToMaturity).dividedBy(100).dividedBy(n),
	);
	return FinancialMath.d(macaulayDuration)
		.dividedBy(denom)
		.toDecimalPlaces(3, Decimal.ROUND_HALF_EVEN)
		.toNumber();
}

/**
 * Calculate bond price given yield
 */
export function calculateBondPrice(params: {
	faceValue: number;
	couponRate: number; // Annual coupon rate as percentage
	yieldToMaturity: number; // Annual YTM as percentage
	yearsToMaturity: number;
	frequency: "annual" | "semi_annual" | "quarterly" | "monthly";
}): number {
	const { faceValue, couponRate, yieldToMaturity, yearsToMaturity, frequency } =
		params;

	const periodsPerYear: Record<typeof frequency, number> = {
		annual: 1,
		semi_annual: 2,
		quarterly: 4,
		monthly: 12,
	};

	const n = new Decimal(periodsPerYear[frequency]);
	const totalPeriods = FinancialMath.d(yearsToMaturity).times(n).round().toNumber();
	const fvDec = FinancialMath.d(faceValue);
	const couponPayment = fvDec
		.times(FinancialMath.d(couponRate).dividedBy(100))
		.dividedBy(n);
	const ytmPerPeriod = FinancialMath.d(yieldToMaturity).dividedBy(100).dividedBy(n);
	const onePlusYtm = new Decimal(1).plus(ytmPerPeriod);

	let price = new Decimal(0);
	for (let t = 1; t <= totalPeriods; t++) {
		price = price.plus(couponPayment.dividedBy(Decimal.pow(onePlusYtm, t)));
	}

	price = price.plus(fvDec.dividedBy(Decimal.pow(onePlusYtm, totalPeriods)));

	return price.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN).toNumber();
}

/**
 * Calculate convexity of a bond.
 * Uses Python sidecar first; falls back to TS implementation.
 */
export async function calculateConvexity(params: {
	faceValue: number;
	couponRate: number;
	yieldToMaturity: number;
	yearsToMaturity: number;
	frequency: "annual" | "semi_annual" | "quarterly" | "monthly";
}): Promise<number> {
	const { faceValue, couponRate, yieldToMaturity, yearsToMaturity, frequency } =
		params;

	const pyResult = await fetchPythonBondAnalytics({
		faceValue,
		couponRate,
		ytm: yieldToMaturity,
		yearsToMaturity,
		frequency,
	});
	if (pyResult) return pyResult.convexity;

	// TS fallback in Decimal precision
	const n = new Decimal(FREQ_MAP[frequency] ?? 2);
	const totalPeriods = FinancialMath.d(yearsToMaturity).times(n).round().toNumber();
	const fvDec = FinancialMath.d(faceValue);
	const couponPayment = fvDec
		.times(FinancialMath.d(couponRate).dividedBy(100))
		.dividedBy(n);
	const ytmPerPeriod = FinancialMath.d(yieldToMaturity).dividedBy(100).dividedBy(n);
	const onePlusYtm = new Decimal(1).plus(ytmPerPeriod);
	const bondPrice = FinancialMath.d(
		calculateBondPrice({
			faceValue,
			couponRate,
			yieldToMaturity,
			yearsToMaturity,
			frequency,
		}),
	);
	if (bondPrice.isZero()) return 0;

	let convexitySum = new Decimal(0);
	for (let t = 1; t <= totalPeriods; t++) {
		const pv = couponPayment.dividedBy(Decimal.pow(onePlusYtm, t));
		convexitySum = convexitySum.plus(pv.times(t).times(t + 1));
	}
	const pvFace = fvDec.dividedBy(Decimal.pow(onePlusYtm, totalPeriods));
	convexitySum = convexitySum.plus(
		pvFace.times(totalPeriods).times(totalPeriods + 1),
	);
	const denom = bondPrice.times(Decimal.pow(onePlusYtm, 2)).times(n).times(n);
	return convexitySum
		.dividedBy(denom)
		.toDecimalPlaces(3, Decimal.ROUND_HALF_EVEN)
		.toNumber();
}

/**
 * Calculate next coupon payment date
 */
export function calculateNextCouponDate(params: {
	lastCouponDate: Date;
	frequency: "annual" | "semi_annual" | "quarterly" | "monthly";
	currentDate?: Date;
}): Date {
	const { lastCouponDate, frequency, currentDate = new Date() } = params;

	const monthsToAdd: Record<typeof frequency, number> = {
		annual: 12,
		semi_annual: 6,
		quarterly: 3,
		monthly: 1,
	};

	const nextDate = new Date(lastCouponDate);

	while (nextDate <= currentDate) {
		nextDate.setMonth(nextDate.getMonth() + monthsToAdd[frequency]);
	}

	return nextDate;
}

/**
 * Calculate total return from coupon payments over holding period
 */
export function calculateTotalCouponIncome(params: {
	faceValue: number;
	couponRate: number; // Annual coupon rate as percentage
	purchaseDate: Date;
	currentDate: Date;
	frequency: "annual" | "semi_annual" | "quarterly" | "monthly";
}): number {
	const { faceValue, couponRate, purchaseDate, currentDate, frequency } =
		params;

	const periodsPerYear: Record<typeof frequency, number> = {
		annual: 1,
		semi_annual: 2,
		quarterly: 4,
		monthly: 12,
	};

	const n = periodsPerYear[frequency];
	const couponPerPeriod = FinancialMath.d(faceValue)
		.times(FinancialMath.d(couponRate).dividedBy(100))
		.dividedBy(n);

	// Calculate number of coupon payments received
	const monthsDiff =
		(currentDate.getFullYear() - purchaseDate.getFullYear()) * 12 +
		(currentDate.getMonth() - purchaseDate.getMonth());

	const monthsPerPeriod = 12 / n;
	const periodsElapsed = Math.max(0, Math.floor(monthsDiff / monthsPerPeriod));

	const totalCouponIncome = couponPerPeriod.times(periodsElapsed);

	return totalCouponIncome.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN).toNumber();
}

/**
 * Institutional explained bond valuation summary adhering to FintekPro GCR v1.0.
 */
export async function calculateBondAnalyticsExplained(params: {
	faceValue: number;
	currentPrice: number;
	couponRate: number;
	yearsToMaturity: number;
	frequency: "annual" | "semi_annual" | "quarterly" | "monthly";
}) {
	const calculation_timestamp = new Date().toISOString();
	const ytmPct = await calculateYieldToMaturity(params);
	const currentYieldPct = calculateCurrentYield({
		faceValue: params.faceValue,
		currentPrice: params.currentPrice,
		couponRate: params.couponRate,
	});
	const macaulayDurationYears = await calculateMacaulayDuration({
		faceValue: params.faceValue,
		couponRate: params.couponRate,
		yieldToMaturity: ytmPct,
		yearsToMaturity: params.yearsToMaturity,
		frequency: params.frequency,
	});
	const modifiedDurationYears = await calculateModifiedDuration({
		macaulayDuration: macaulayDurationYears,
		yieldToMaturity: ytmPct,
		frequency: params.frequency,
		faceValue: params.faceValue,
		couponRate: params.couponRate,
		yearsToMaturity: params.yearsToMaturity,
	});
	const convexity = await calculateConvexity({
		faceValue: params.faceValue,
		couponRate: params.couponRate,
		yieldToMaturity: ytmPct,
		yearsToMaturity: params.yearsToMaturity,
		frequency: params.frequency,
	});

	return {
		ytmPct,
		currentYieldPct,
		macaulayDurationYears,
		modifiedDurationYears,
		convexity,
		engine_version: BOND_CALCULATOR_ENGINE_VERSION,
		calculation_timestamp,
		inputs_used: { ...params },
		formula_applied: "DCF Bond Pricing P = SUM(C / (1 + y/n)^t) + FV / (1 + y/n)^N",
		intermediate_steps: {
			frequencyPerYear: FREQ_MAP[params.frequency] ?? 2,
			roundingMode: "ROUND_HALF_EVEN (28 sig digits internal)",
		},
	};
}
