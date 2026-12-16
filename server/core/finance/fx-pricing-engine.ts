/**
 * Institutional FX Markup, Spread, Corridor Fee & Statutory GST Pricing Engine
 *
 * Purpose:
 *   Computes transparent customer FX quotes from interbank mid-market rates,
 *   applying segment-tiered FX spreads (bps), weekend liquidity surcharges,
 *   corridor fixed fees, and statutory Indian GST Rule 32(2)(b) currency-conversion
 *   slabs — plus generates balanced Double-Entry Ledger legs for revenue booking.
 *
 * Compliance:
 *   - FintekPro GCR v1.0 (deterministic Decimal.js math, engine_version, explainability)
 *   - SEBI / RBI / FCA / MiFID II fee transparency (mid-market vs customer rate disclosed)
 */

import Decimal from "decimal.js";
import { Money, normalizeCurrency, type CurrencyCode } from "./money";
import type { JournalLegInput } from "../../services/ledger/double-entry-ledger-service";

export const FX_PRICING_ENGINE_VERSION = "fx-pricing-v1.0.0";

export type FxUserSegment =
	| "retail"
	| "hni"
	| "uhni"
	| "institutional"
	| "partner_b2b";

export type FxPaymentRail =
	| "internal"
	| "lrs_wire"
	| "swift"
	| "ach"
	| "sepa"
	| "card";

export interface FxFeeScheduleConfig {
	scheduleId?: string;
	name: string;
	markupBps: number; // e.g., 45 = 0.45%
	weekendSurchargeBps: number; // e.g., 50 = +0.50% when FX markets closed
	fixedFeeAmount: Decimal.Value; // in fromCurrency (or converted beforehand)
	applyIndianGstSlab: boolean;
}

export interface FxQuoteInput {
	amount: Decimal.Value;
	fromCurrency: CurrencyCode;
	toCurrency: CurrencyCode;
	midMarketRate: Decimal.Value; // 1 fromCurrency = midMarketRate toCurrency
	userSegment?: FxUserSegment;
	rail?: FxPaymentRail;
	/** Optional INR conversion rate for `fromCurrency` to compute Indian GST Rule 32(2)(b) slab when fromCurrency !== INR */
	fromCurrencyToInrRate?: Decimal.Value;
	/** Override timestamp (UTC) for deterministic testing & weekend detection */
	asOf?: Date;
	/** Optional DB-loaded custom schedule override */
	scheduleOverride?: FxFeeScheduleConfig;
	/** Rate source provenance */
	rateSource?: string;
	/** Quote validity in seconds (default 60s institutional rate lock) */
	quoteTtlSeconds?: number;
}

export interface FxQuoteBreakdown {
	fromCurrency: CurrencyCode;
	toCurrency: CurrencyCode;
	userSegment: FxUserSegment;
	rail: FxPaymentRail;
	scheduleName: string;
	isWeekendMarketClosed: boolean;
	midMarketRate: string;
	effectiveCustomerRate: string;
	markupBps: number;
	weekendSurchargeBps: number;
	totalSpreadBps: number;
	grossInputAmount: string;
	fxMarkupRevenue: string; // in fromCurrency
	fixedFeeAmount: string; // in fromCurrency
	statutoryGstAmount: string; // in fromCurrency (INR when Indian corridor)
	totalChargesInSource: string;
	netAmountConverted: string; // gross - fixedFee - gst (before spread)
	netConvertedAmount: string; // final credited amount in toCurrency
	peerComparison: {
		traditionalBankEstimatedCharges: string;
		traditionalBankSpreadBps: number;
		estimatedSavingsInSource: string;
	};
	rateSource: string;
	expiresAt: string;
	engine_version: string;
	calculation_timestamp: string;
	explainability: {
		formula: string;
		intermediate_steps: string[];
	};
}

/**
 * Default peer-competitive institutional FX fee schedule matrix.
 * Benchmarked against Indian private banks (175-350 bps + ₹500-1000 wire),
 * Wise (~35-65 bps), Revolut (+100 bps weekend), and IBKR (institutional spot).
 */
export const DEFAULT_SEGMENT_MARKUP_BPS: Record<FxUserSegment, number> = {
	retail: 45, // 0.45% (vs 2.0-3.5% at Indian banks)
	hni: 25, // 0.25%
	uhni: 15, // 0.15%
	partner_b2b: 12, // 0.12% white-label / advisor institutional desk
	institutional: 8, // 0.08% treasury / family office desk
};

const DEFAULT_RAIL_FIXED_FEE_INR: Record<FxPaymentRail, string> = {
	internal: "0",
	ach: "0",
	sepa: "0",
	card: "0",
	lrs_wire: "250", // ₹250 vs ₹500–₹1,000 at traditional Indian banks
	swift: "500",
};

/**
 * Detects whether global interbank FX markets are closed (Fri 22:00 UTC – Sun 22:00 UTC).
 */
export function isFxWeekendClosed(date: Date): boolean {
	const day = date.getUTCDay(); // 0 = Sun, 5 = Fri, 6 = Sat
	const hour = date.getUTCHours();
	if (day === 6) return true;
	if (day === 5 && hour >= 22) return true;
	if (day === 0 && hour < 22) return true;
	return false;
}

/**
 * Computes statutory Indian GST on currency conversion under CGST Rule 32(2)(b):
 *   - Up to ₹1,00,000: 1% of gross value (min ₹250) -> 18% GST
 *   - ₹1,00,001 to ₹10,00,000: ₹1,000 + 0.5% above ₹1,00,000 -> 18% GST
 *   - Above ₹10,00,000: ₹5,500 + 0.1% above ₹10,00,000 (capped at ₹60,000 taxable value) -> 18% GST
 * Plus 18% GST on any explicit fixed service/wire fee.
 *
 * @param grossInrAmount - Gross currency amount being exchanged, expressed in INR
 * @param fixedFeeInr - Explicit fixed corridor/wire fee in INR
 * @returns Exact GST payable in INR (rounded half-even to 2 decimals)
 */
export function calculateIndianFxGstInr(
	grossInrAmount: Decimal.Value,
	fixedFeeInr: Decimal.Value = 0,
): { taxableConversionValue: Decimal; conversionGst: Decimal; serviceFeeGst: Decimal; totalGst: Decimal } {
	const gross = new Decimal(grossInrAmount);
	if (gross.lte(0)) {
		const zero = new Decimal(0);
		return { taxableConversionValue: zero, conversionGst: zero, serviceFeeGst: zero, totalGst: zero };
	}

	let taxableValue: Decimal;
	const oneLakh = new Decimal(100_000);
	const tenLakh = new Decimal(1_000_000);

	if (gross.lte(oneLakh)) {
		taxableValue = Decimal.max(new Decimal(250), gross.mul("0.01"));
	} else if (gross.lte(tenLakh)) {
		taxableValue = new Decimal(1000).plus(gross.minus(oneLakh).mul("0.005"));
	} else {
		const uncapped = new Decimal(5500).plus(gross.minus(tenLakh).mul("0.001"));
		taxableValue = Decimal.min(new Decimal(60_000), uncapped);
	}

	const gstRate = new Decimal("0.18");
	const conversionGst = taxableValue.mul(gstRate).toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);
	const serviceFeeGst = new Decimal(fixedFeeInr)
		.mul(gstRate)
		.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);
	const totalGst = conversionGst.plus(serviceFeeGst);

	return {
		taxableConversionValue: taxableValue.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN),
		conversionGst,
		serviceFeeGst,
		totalGst,
	};
}

/**
 * Resolves the default FX fee schedule when no tenant DB override is supplied.
 */
export function resolveDefaultFxSchedule(
	userSegment: FxUserSegment,
	rail: FxPaymentRail,
	fromCurrency: CurrencyCode,
	toCurrency: CurrencyCode,
): FxFeeScheduleConfig {
	const markupBps = DEFAULT_SEGMENT_MARKUP_BPS[userSegment] ?? 45;
	const isIndianCorridor = fromCurrency === "INR" || toCurrency === "INR";
	const fixedFeeAmount =
		fromCurrency === "INR" ? DEFAULT_RAIL_FIXED_FEE_INR[rail] : "0";

	return {
		name: `default:${userSegment}:${rail}`,
		markupBps,
		weekendSurchargeBps: userSegment === "institutional" ? 15 : 50,
		fixedFeeAmount,
		applyIndianGstSlab: isIndianCorridor && fromCurrency === "INR",
	};
}

/**
 * Computes a complete, deterministic, auditable FX conversion quote with transparent
 * markup revenue, fixed corridor fee, statutory GST, and bank peer comparison.
 */
export function computeFxQuote(input: FxQuoteInput): FxQuoteBreakdown {
	const from = normalizeCurrency(input.fromCurrency);
	const to = normalizeCurrency(input.toCurrency);
	const segment: FxUserSegment = input.userSegment ?? "retail";
	const rail: FxPaymentRail = input.rail ?? "internal";
	const asOf = input.asOf ?? new Date();
	const nowIso = asOf.toISOString();
	const ttlSec = input.quoteTtlSeconds ?? 60;

	const grossMoney = Money.of(input.amount, from);
	if (!grossMoney.isPositive()) {
		throw new Error("FX_QUOTE_INVALID_AMOUNT: Conversion amount must be strictly positive.");
	}

	const midRate = new Decimal(input.midMarketRate);
	if (!midRate.isFinite() || midRate.lte(0)) {
		throw new Error("FX_QUOTE_INVALID_RATE: Mid-market FX rate must be positive.");
	}

	const schedule =
		input.scheduleOverride ??
		resolveDefaultFxSchedule(segment, rail, from, to);

	const weekendClosed = isFxWeekendClosed(asOf);
	const appliedWeekendBps = weekendClosed ? schedule.weekendSurchargeBps : 0;
	const totalSpreadBps = from === to ? 0 : schedule.markupBps + appliedWeekendBps;

	// Effective customer rate = midMarketRate * (1 - totalSpreadBps / 10000)
	const spreadFactor = new Decimal(totalSpreadBps).div(10_000);
	const effectiveRate = midRate.mul(new Decimal(1).minus(spreadFactor));

	const fixedFee = Money.of(schedule.fixedFeeAmount, from).round();

	// Statutory GST calculation for INR corridors
	let statutoryGst = Money.zero(from);
	let gstExplain = "No Indian FX GST slab applicable";
	if (schedule.applyIndianGstSlab && from !== to) {
		const inrRate =
			from === "INR"
				? new Decimal(1)
				: input.fromCurrencyToInrRate
					? new Decimal(input.fromCurrencyToInrRate)
					: null;
		if (inrRate && inrRate.gt(0)) {
			const grossInr = grossMoney.amount.mul(inrRate);
			const fixedInr = fixedFee.amount.mul(inrRate);
			const gstResult = calculateIndianFxGstInr(grossInr, fixedInr);
			const gstInSource = gstResult.totalGst.div(inrRate);
			statutoryGst = Money.of(gstInSource, from).round();
			gstExplain = `CGST Rule 32(2)(b) taxable=${gstResult.taxableConversionValue.toFixed(2)} INR -> convGST=${gstResult.conversionGst.toFixed(2)} + feeGST=${gstResult.serviceFeeGst.toFixed(2)} = ${gstResult.totalGst.toFixed(2)} INR`;
		}
	}

	const netBeforeSpread = grossMoney.subtract(fixedFee).subtract(statutoryGst);
	if (!netBeforeSpread.isPositive()) {
		throw new Error(
			"FX_QUOTE_AMOUNT_TOO_SMALL: Input amount does not cover fixed corridor fee and statutory GST.",
		);
	}

	// FX Markup Revenue in source currency = netBeforeSpread * (totalSpreadBps / 10000)
	const fxMarkupRevenue = Money.of(
		netBeforeSpread.amount.mul(spreadFactor),
		from,
	).round();

	const netConvertedAtMidLessSpread = Money.of(
		netBeforeSpread.amount.minus(fxMarkupRevenue.amount),
		from,
	).convertTo(to, midRate).round();

	const totalChargesInSource = fxMarkupRevenue.add(fixedFee).add(statutoryGst);

	// Peer comparison vs traditional Indian private bank (250 bps spread + ₹750 wire fee on LRS/SWIFT)
	const bankSpreadBps = 250;
	const bankSpreadCost = grossMoney.amount.mul(bankSpreadBps).div(10_000);
	const bankWireFee =
		from === "INR" && (rail === "lrs_wire" || rail === "swift")
			? new Decimal(750)
			: new Decimal(0);
	const bankTotal = Money.of(bankSpreadCost.plus(bankWireFee), from).round();
	const savings = Money.of(
		Decimal.max(0, bankTotal.amount.minus(totalChargesInSource.amount)),
		from,
	).round();

	const expiresAt = new Date(asOf.getTime() + ttlSec * 1000).toISOString();

	return {
		fromCurrency: from,
		toCurrency: to,
		userSegment: segment,
		rail,
		scheduleName: schedule.name,
		isWeekendMarketClosed: weekendClosed,
		midMarketRate: midRate.toFixed(8),
		effectiveCustomerRate: effectiveRate.toFixed(8),
		markupBps: schedule.markupBps,
		weekendSurchargeBps: appliedWeekendBps,
		totalSpreadBps,
		grossInputAmount: grossMoney.toFixed(),
		fxMarkupRevenue: fxMarkupRevenue.toFixed(),
		fixedFeeAmount: fixedFee.toFixed(),
		statutoryGstAmount: statutoryGst.toFixed(),
		totalChargesInSource: totalChargesInSource.toFixed(),
		netAmountConverted: netBeforeSpread.toFixed(),
		netConvertedAmount: netConvertedAtMidLessSpread.toFixed(),
		peerComparison: {
			traditionalBankEstimatedCharges: bankTotal.toFixed(),
			traditionalBankSpreadBps: bankSpreadBps,
			estimatedSavingsInSource: savings.toFixed(),
		},
		rateSource: input.rateSource ?? "interbank",
		expiresAt,
		engine_version: FX_PRICING_ENGINE_VERSION,
		calculation_timestamp: nowIso,
		explainability: {
			formula:
				"effectiveRate = midMarketRate * (1 - (markupBps + weekendSurchargeBps) / 10000); netConverted = (gross - fixedFee - gst - fxMarkupRevenue) * midMarketRate",
			intermediate_steps: [
				`Mid-market rate (${from}/${to}): ${midRate.toFixed(8)}`,
				`Spread applied: ${schedule.markupBps} bps (${segment}) + ${appliedWeekendBps} bps (weekend=${weekendClosed}) = ${totalSpreadBps} bps`,
				`Effective customer rate: ${effectiveRate.toFixed(8)}`,
				`Fixed corridor fee (${rail}): ${fixedFee.toString()}`,
				gstExplain,
				`Collected FX markup revenue: ${fxMarkupRevenue.toString()}`,
				`Net credited to client: ${netConvertedAtMidLessSpread.toString()}`,
			],
		},
	};
}

/**
 * Generates balanced multi-currency Double-Entry Ledger legs for settling an FX quote
 * and booking FintekPro's FX markup revenue, fixed fee revenue, and GST payable.
 */
export function buildFxSettlementJournalLegs(
	quote: FxQuoteBreakdown,
	accounts: {
		clientSourceCashAccountId: string;
		clientTargetCashAccountId: string;
		fxBridgeSourceAccountId: string;
		fxBridgeTargetAccountId: string;
		fxMarkupRevenueAccountId: string;
		fxFixedFeeRevenueAccountId: string;
		gstPayableAccountId: string;
	},
): JournalLegInput[] {
	const legs: JournalLegInput[] = [];
	const gross = new Decimal(quote.grossInputAmount);
	const markup = new Decimal(quote.fxMarkupRevenue);
	const fixedFee = new Decimal(quote.fixedFeeAmount);
	const gst = new Decimal(quote.statutoryGstAmount);
	const netPrincipalSource = gross.minus(markup).minus(fixedFee).minus(gst);

	// Source currency side: Credit client cash (outflow), Debit FX bridge + fee/revenue/tax accounts
	legs.push({
		accountId: accounts.clientSourceCashAccountId,
		direction: "CREDIT",
		amount: gross.toFixed(8),
		currency: quote.fromCurrency,
	});
	legs.push({
		accountId: accounts.fxBridgeSourceAccountId,
		direction: "DEBIT",
		amount: netPrincipalSource.toFixed(8),
		currency: quote.fromCurrency,
	});

	if (markup.gt(0)) {
		legs.push({
			accountId: accounts.fxMarkupRevenueAccountId,
			direction: "DEBIT",
			amount: markup.toFixed(8),
			currency: quote.fromCurrency,
		});
	}
	if (fixedFee.gt(0)) {
		legs.push({
			accountId: accounts.fxFixedFeeRevenueAccountId,
			direction: "DEBIT",
			amount: fixedFee.toFixed(8),
			currency: quote.fromCurrency,
		});
	}
	if (gst.gt(0)) {
		legs.push({
			accountId: accounts.gstPayableAccountId,
			direction: "DEBIT",
			amount: gst.toFixed(8),
			currency: quote.fromCurrency,
		});
	}

	// Target currency side: Credit FX target bridge, Debit client target cash (inflow)
	const targetAmount = new Decimal(quote.netConvertedAmount);
	if (quote.fromCurrency !== quote.toCurrency && targetAmount.gt(0)) {
		legs.push({
			accountId: accounts.fxBridgeTargetAccountId,
			direction: "CREDIT",
			amount: targetAmount.toFixed(8),
			currency: quote.toCurrency,
		});
		legs.push({
			accountId: accounts.clientTargetCashAccountId,
			direction: "DEBIT",
			amount: targetAmount.toFixed(8),
			currency: quote.toCurrency,
		});
	}

	return legs;
}
