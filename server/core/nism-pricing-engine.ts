/**
 * Deterministic NISM Exam Pass Pricing & GST Calculation Engine
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Pure /core deterministic financial computation (same input -> same output ALWAYS)
 * - Exposes engine_version, calculation_timestamp, inputs, formula, and intermediate steps
 * - Exact paise-safe 2-decimal rounding (zero floating-point drift)
 */

export const NISM_PRICING_ENGINE_VERSION = "nism-pricing-v1.0.0";

export interface PricingPlanInput {
	code: string;
	name: string;
	basePriceInr: number;
	gstRatePct: number;
}

export interface PricingCouponInput {
	code: string;
	discountType: "percent" | "flat";
	discountValue: number;
}

export interface NismOrderPricingInput {
	plan: PricingPlanInput;
	quantity?: number;
	coupon?: PricingCouponInput | null;
	calculationTimestamp?: string;
}

export interface NismPricingExplainability {
	inputs: {
		planCode: string;
		basePriceInr: number;
		quantity: number;
		gstRatePct: number;
		couponCode: string | null;
		couponType: string | null;
		couponValue: number | null;
	};
	formula: string;
	steps: string[];
}

export interface NismOrderPricingOutput {
	subtotalInr: number;
	discountInr: number;
	taxableInr: number;
	gstInr: number;
	totalInr: number;
	engine_version: string;
	calculation_timestamp: string;
	explainability: NismPricingExplainability;
}

/**
 * Round an INR amount deterministically to 2 decimal places (paise precision).
 *
 * Purpose: Prevent IEEE-754 floating-point drift in INR tax and invoice calculations.
 * Inputs: value (finite number).
 * Outputs: number rounded half-up to 2 decimals.
 * Edge cases: Clamps negative zero (-0) to 0; rejects NaN/Infinity by throwing.
 */
export function roundInr(value: number): number {
	if (!Number.isFinite(value)) {
		throw new Error(`Invalid monetary value: ${value}`);
	}
	const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
	return rounded === 0 ? 0 : rounded;
}

/**
 * Compute deterministic NISM exam pass subtotal, coupon discount, 18% GST, and total payable.
 *
 * Purpose: Single source of truth for checkout quotes, gateway order amounts, and GST invoices.
 * Inputs: plan (code, name, basePriceInr, gstRatePct), optional quantity (default 1),
 *         optional coupon (percent or flat), optional calculationTimestamp for deterministic replay.
 * Outputs: NismOrderPricingOutput including engine_version, calculation_timestamp, and explainability.
 * Edge cases:
 * - Quantity < 1 or non-integer throws validation error.
 * - Negative basePriceInr or gstRatePct outside [0, 100] throws validation error.
 * - Flat or >100% coupon discount is capped at subtotalInr so taxableInr never goes below ₹0.00.
 */
export function calculateNismOrderPricing(
	input: NismOrderPricingInput,
): NismOrderPricingOutput {
	const quantity = input.quantity ?? 1;
	if (!Number.isInteger(quantity) || quantity < 1 || quantity > 500) {
		throw new Error("Quantity must be an integer between 1 and 500");
	}
	const basePriceInr = Number(input.plan.basePriceInr);
	const gstRatePct = Number(input.plan.gstRatePct);
	if (!Number.isFinite(basePriceInr) || basePriceInr < 0) {
		throw new Error("Plan basePriceInr must be a non-negative number");
	}
	if (!Number.isFinite(gstRatePct) || gstRatePct < 0 || gstRatePct > 100) {
		throw new Error("Plan gstRatePct must be between 0 and 100");
	}

	const subtotalInr = roundInr(basePriceInr * quantity);
	const steps: string[] = [
		`Subtotal = ₹${basePriceInr.toFixed(2)} × ${quantity} = ₹${subtotalInr.toFixed(2)}`,
	];

	let rawDiscount = 0;
	if (input.coupon) {
		const dv = Number(input.coupon.discountValue);
		if (!Number.isFinite(dv) || dv < 0) {
			throw new Error("Coupon discountValue must be non-negative");
		}
		if (input.coupon.discountType === "percent") {
			const effectivePct = Math.min(100, dv);
			rawDiscount = roundInr((subtotalInr * effectivePct) / 100);
			steps.push(
				`Coupon ${input.coupon.code} (${effectivePct}% off) = ₹${subtotalInr.toFixed(2)} × ${effectivePct}% = ₹${rawDiscount.toFixed(2)}`,
			);
		} else {
			rawDiscount = roundInr(Math.min(subtotalInr, dv));
			steps.push(
				`Coupon ${input.coupon.code} (flat ₹${dv.toFixed(2)}, capped at subtotal) = ₹${rawDiscount.toFixed(2)}`,
			);
		}
	}

	const discountInr = roundInr(Math.min(subtotalInr, rawDiscount));
	const taxableInr = roundInr(Math.max(0, subtotalInr - discountInr));
	const gstInr = roundInr((taxableInr * gstRatePct) / 100);
	const totalInr = roundInr(taxableInr + gstInr);

	steps.push(
		`Taxable Value = ₹${subtotalInr.toFixed(2)} - ₹${discountInr.toFixed(2)} = ₹${taxableInr.toFixed(2)}`,
		`GST (${gstRatePct.toFixed(2)}%) = ₹${taxableInr.toFixed(2)} × ${gstRatePct.toFixed(2)}% = ₹${gstInr.toFixed(2)}`,
		`Total Payable = ₹${taxableInr.toFixed(2)} + ₹${gstInr.toFixed(2)} = ₹${totalInr.toFixed(2)}`,
	);

	return {
		subtotalInr,
		discountInr,
		taxableInr,
		gstInr,
		totalInr,
		engine_version: NISM_PRICING_ENGINE_VERSION,
		calculation_timestamp: input.calculationTimestamp ?? new Date().toISOString(),
		explainability: {
			inputs: {
				planCode: input.plan.code,
				basePriceInr,
				quantity,
				gstRatePct,
				couponCode: input.coupon?.code ?? null,
				couponType: input.coupon?.discountType ?? null,
				couponValue: input.coupon ? Number(input.coupon.discountValue) : null,
			},
			formula:
				"Total = round2((BasePrice × Qty - min(Subtotal, Discount)) × (1 + GST% / 100))",
			steps,
		},
	};
}

/**
 * Compute deterministic Exam Readiness Score & Negative-Marked CBT Score.
 *
 * Purpose: Score timed CBT mocks and chapter heatmaps with zero hidden randomness.
 * Inputs: correctCount, wrongCount, skippedCount, totalQuestions, negativeMarkingPerWrong (e.g. 0, 0.10, 0.25), passingPct.
 * Outputs: Deterministic score metrics with engine_version and explainability.
 * Edge cases: Handles 0 totalQuestions safely (returns 0%), clamps netMarks floor at 0.
 */
export function calculateNismMockScore(params: {
	correctCount: number;
	wrongCount: number;
	skippedCount: number;
	totalQuestions: number;
	negativeMarkingPerWrong: number;
	passingPct: number;
	calculationTimestamp?: string;
}): {
	rawMarks: number;
	penaltyMarks: number;
	netMarks: number;
	percentage: number;
	passed: boolean;
	engine_version: string;
	calculation_timestamp: string;
	explainability: {
		formula: string;
		steps: string[];
	};
} {
	const total = Math.max(0, params.totalQuestions);
	const rawMarks = roundInr(params.correctCount);
	const penaltyMarks = roundInr(params.wrongCount * Math.max(0, params.negativeMarkingPerWrong));
	const netMarks = roundInr(Math.max(0, rawMarks - penaltyMarks));
	const percentage = total > 0 ? roundInr((netMarks / total) * 100) : 0;
	const passed = total > 0 && percentage >= params.passingPct;

	return {
		rawMarks,
		penaltyMarks,
		netMarks,
		percentage,
		passed,
		engine_version: NISM_PRICING_ENGINE_VERSION,
		calculation_timestamp: params.calculationTimestamp ?? new Date().toISOString(),
		explainability: {
			formula: "NetMarks = max(0, Correct - Wrong × NegativeMark); Pct = (NetMarks / Total) × 100",
			steps: [
				`Correct = ${params.correctCount}, Wrong = ${params.wrongCount}, Skipped = ${params.skippedCount}`,
				`Negative Penalty = ${params.wrongCount} × ${params.negativeMarkingPerWrong} = -${penaltyMarks.toFixed(2)}`,
				`Net Marks = max(0, ${rawMarks.toFixed(2)} - ${penaltyMarks.toFixed(2)}) = ${netMarks.toFixed(2)} / ${total}`,
				`Score = ${percentage.toFixed(2)}% (Passing Benchmark: ${params.passingPct}%)`,
			],
		},
	};
}
