/**
 * @file tax-loss-harvesting-engine.ts
 * @description Institutional Tax-Loss Harvesting (TLH) & Capital Gains Optimization Engine for FintekPro.
 *              Complies with Indian Income Tax Act (Finance Act / Budget 2024 amendments):
 *              - STCG (<= 12 months) taxed @ 20%
 *              - LTCG (> 12 months) taxed @ 12.5% above ₹1,25,000 annual exemption limit
 *              - STCL can offset both STCG and LTCG
 *              - LTCL can offset LTCG only
 *              - Suggests correlation-conscious proxy replacements to maintain market beta
 *
 * GCR v1.0 & FASP-AI v1.0 Compliance:
 * - Deterministic Output: Same portfolio tax lots ALWAYS yield identical recommendations & savings.
 * - Every payload exposes engine_version, calculation_timestamp, inputs_used, formula_applied, intermediate_steps.
 * - Strict TypeScript typing with zero unverified any.
 * - JSDoc documentation on all exported functions.
 */

export const TLH_ENGINE_VERSION = "1.1.0";

export const INDIAN_TAX_RATES_2024 = {
	stcgRate: 0.20,             // 20% short-term capital gains tax (equity)
	ltcgRate: 0.125,            // 12.5% long-term capital gains tax (post-July 2024 equity)
	ltcgExemptionLimit: 125000, // ₹1,25,000 annual exemption on equity LTCG u/s 112A
	equityHoldingMonths: 12,    // 12 months holding period for equity classification
	debtSec50aaCutoff: "2023-04-01", // Specified debt MFs acquired >= Apr 1, 2023 taxed at slab rate
	defaultDebtSlabRate: 0.30,  // Default marginal slab rate for debt Sec 50AA
	healthEducationCess: 0.04,  // 4% Health & Education Cess
} as const;

export interface TaxLotInput {
	lotId: string;
	symbol: string;
	companyName?: string;
	assetType: "EQUITY" | "EQUITY_MUTUAL_FUND" | "ETF" | "DEBT";
	buyDate: string; // ISO format: YYYY-MM-DD
	buyPrice: number;
	quantity: number;
	currentPrice: number;
	fmvJan2018?: number; // Section 55(2)(ac) grandfathering FMV on 31-Jan-2018
	marginalSlabRate?: number; // Optional client marginal slab rate for DEBT Sec 50AA (default 0.30)
	proxyAlternativeSymbol?: string; // Correlated asset to maintain beta without remaining uninvested
}

export interface YearToDateCapitalGains {
	realizedStcg: number; // Realized short term gains in current FY (₹)
	realizedLtcg: number; // Realized long term gains in current FY (₹)
	availableLtcgExemptionUsed?: number; // How much of ₹1.25L exemption is already used
}

export interface HarvestRecommendation {
	lotId: string;
	symbol: string;
	assetType: string;
	holdingPeriodDays: number;
	holdingType: "SHORT_TERM" | "LONG_TERM";
	unrealizedGainLoss: number; // ₹ (negative = loss)
	action: "HARVEST_STCL" | "HARVEST_LTCL" | "REALIZE_EXEMPT_LTCG" | "HOLD";
	priority: "HIGH" | "MEDIUM" | "LOW" | "NONE";
	estimatedTaxSaved: number; // in ₹
	recommendedProxySymbol?: string;
	rationale: string;
}

export interface TlhOptimizationResult {
	engine_version: string;
	calculation_timestamp: string;
	portfolioSummary: {
		totalInvested: number;
		currentValue: number;
		totalUnrealizedGainLoss: number;
		unrealizedStclTotal: number;
		unrealizedLtclTotal: number;
		potentialTaxSavingsTotal: number; // in ₹
	};
	taxPositionCurrentFY: {
		taxLiabilityBeforeHarvesting: number;
		taxLiabilityAfterHarvesting: number;
		netImmediateTaxSaved: number;
	};
	recommendations: HarvestRecommendation[];
	inputs_used: {
		lotsCount: number;
		currentDate: string;
		ytdRealizedStcg: number;
		ytdRealizedLtcg: number;
	};
	formula_applied: string;
	intermediate_steps: {
		stcgTaxOffsetPotential: number;
		ltcgTaxOffsetPotential: number;
		unusedLtcgExemption: number;
	};
	disclaimer: string;
}

/**
 * Standard proxy replacement map for top Indian equities and ETFs
 * Allows RIA clients to harvest tax losses without sitting in cash or missing market rallies.
 */
const SECTOR_PROXY_MAP: Record<string, string> = {
	HDFCBANK: "ICICIBANK",
	ICICIBANK: "KOTAKBANK",
	KOTAKBANK: "AXISBANK",
	AXISBANK: "ICICIBANK",
	TCS: "INFY",
	INFY: "TCS",
	WIPRO: "HCLTECH",
	HCLTECH: "TECHM",
	RELIANCE: "ONGC",
	TATAMOTORS: "M&M",
	"M&M": "MARUTI",
	NIFTYBEES: "SETFNIF50",
	BANKBEES: "SETFNIFBK",
	GOLDBEES: "GOLDSHARE",
};

/**
 * Calculates holding period in calendar days (with invalid-date guard).
 */
function getHoldingDays(buyDateStr: string, asOfDate: Date): number {
	const buyDate = new Date(buyDateStr);
	if (Number.isNaN(buyDate.getTime())) return 0;
	const diffMs = asOfDate.getTime() - buyDate.getTime();
	return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

/**
 * Checks whether > N calendar months have elapsed since buyDateStr.
 */
function hasCompletedCalendarMonths(buyDateStr: string, asOfDate: Date, months: number): boolean {
	const buyDate = new Date(buyDateStr);
	if (Number.isNaN(buyDate.getTime())) return false;
	const anniversary = new Date(buyDate.getTime());
	anniversary.setUTCMonth(anniversary.getUTCMonth() + months);
	return asOfDate.getTime() > anniversary.getTime();
}

/**
 * Executes Tax-Loss Harvesting & Capital Gains optimization for client tax lots.
 *
 * @param taxLots - Individual purchased tax lots with buyDate, buyPrice, currentPrice
 * @param ytdGains - Year-to-date realized STCG and LTCG
 * @param customAsOfDate - Evaluation date (defaults to current date)
 * @returns Fully deterministic tax optimization analysis with lot-by-lot action recommendations
 */
export function optimizeTaxLossHarvesting(
	taxLots: TaxLotInput[],
	ytdGains: YearToDateCapitalGains = { realizedStcg: 0, realizedLtcg: 0 },
	customAsOfDate?: string,
): TlhOptimizationResult {
	const asOfDate = customAsOfDate ? new Date(customAsOfDate) : new Date();
	const timestamp = asOfDate.toISOString();

	let totalInvested = 0;
	let currentValue = 0;
	let unrealizedEquityStclTotal = 0;
	let unrealizedDebtStclTotal = 0;
	let unrealizedDebtStclTaxSaved = 0;
	let unrealizedLtclTotal = 0;
	const cessMultiplier = 1 + INDIAN_TAX_RATES_2024.healthEducationCess; // 1.04 (4% Health & Education Cess)

	// Track cumulative remaining ₹1.25L Sec 112A LTCG exemption across all lots (prevents double-counting)
	const initialLtcgExemptionUsed = ytdGains.availableLtcgExemptionUsed ?? Math.max(0, ytdGains.realizedLtcg);
	let remainingLtcgExemptionPool = Math.max(
		0,
		INDIAN_TAX_RATES_2024.ltcgExemptionLimit - initialLtcgExemptionUsed,
	);

	const recommendations: HarvestRecommendation[] = [];

	// 1. Process each tax lot
	for (const lot of taxLots) {
		if (!Number.isFinite(lot.quantity) || lot.quantity <= 0 || !Number.isFinite(lot.buyPrice) || lot.buyPrice < 0 || !Number.isFinite(lot.currentPrice) || lot.currentPrice < 0) {
			continue;
		}
		const isNonEquityEtf =
			lot.assetType === "ETF" &&
			/GOLD|SILVER|LIQUID|GILT|BOND|DEBT|SGB|TREASURY/i.test(lot.symbol);
		const isEquityType = lot.assetType !== "DEBT" && !isNonEquityEtf;
		// Section 55(2)(ac) grandfathering for equity acquired prior to 01-Feb-2018
		const buyDt = new Date(lot.buyDate);
		let effectiveCostPerUnit = lot.buyPrice;
		if (
			isEquityType &&
			!Number.isNaN(buyDt.getTime()) &&
			buyDt < new Date("2018-02-01T00:00:00.000Z") &&
			lot.fmvJan2018 !== undefined &&
			lot.fmvJan2018 > lot.buyPrice
		) {
			effectiveCostPerUnit = Math.max(lot.buyPrice, Math.min(lot.fmvJan2018, lot.currentPrice));
		}

		const cost = effectiveCostPerUnit * lot.quantity;
		const val = lot.currentPrice * lot.quantity;
		const gainLoss = val - cost;

		totalInvested += cost;
		currentValue += val;

		const days = getHoldingDays(lot.buyDate, asOfDate);
		// Finance Act 2023 Sec 50AA: Specified debt funds acquired >= Apr 1, 2023 are always deemed SHORT_TERM
		const isSec50aaDebt =
			!isEquityType &&
			!Number.isNaN(buyDt.getTime()) &&
			buyDt >= new Date(INDIAN_TAX_RATES_2024.debtSec50aaCutoff);
		const isLongTerm = isSec50aaDebt
			? false
			: hasCompletedCalendarMonths(lot.buyDate, asOfDate, isEquityType ? 12 : 24);
		const holdingType: "SHORT_TERM" | "LONG_TERM" = isLongTerm ? "LONG_TERM" : "SHORT_TERM";

		let action: "HARVEST_STCL" | "HARVEST_LTCL" | "REALIZE_EXEMPT_LTCG" | "HOLD" = "HOLD";
		let priority: "HIGH" | "MEDIUM" | "LOW" | "NONE" = "NONE";
		let estimatedTaxSaved = 0;
		let rationale = "";

		const proxy =
			lot.proxyAlternativeSymbol ||
			SECTOR_PROXY_MAP[lot.symbol.toUpperCase()] ||
			(isEquityType ? "NIFTYBEES" : "LIQUIDBEES");

		const applicableStcgRate = isEquityType
			? INDIAN_TAX_RATES_2024.stcgRate
			: (lot.marginalSlabRate ?? INDIAN_TAX_RATES_2024.defaultDebtSlabRate);

		if (gainLoss < -100) {
			const lossAmount = Math.abs(gainLoss);
			if (!isLongTerm) {
				// Short Term Capital Loss (offsets STCG @ 20% + 4% cess for equity or slab + 4% cess for debt Sec 50AA)
				action = "HARVEST_STCL";
				estimatedTaxSaved = +(lossAmount * applicableStcgRate * cessMultiplier).toFixed(2);
				if (isEquityType) {
					unrealizedEquityStclTotal += lossAmount;
				} else {
					unrealizedDebtStclTotal += lossAmount;
					unrealizedDebtStclTaxSaved += estimatedTaxSaved;
				}

				if (ytdGains.realizedStcg > 0) {
					priority = "HIGH";
					rationale = `Harvest short-term loss of ₹${lossAmount.toLocaleString("en-IN")}. Directly offsets realized STCG, saving ₹${estimatedTaxSaved.toLocaleString("en-IN")} in taxes @ ${(applicableStcgRate * 100).toFixed(0)}% + 4% cess. Reinvest in ${proxy} to maintain exposure.`;
				} else {
					priority = "MEDIUM";
					rationale = `Harvest short-term loss of ₹${lossAmount.toLocaleString("en-IN")} to carry forward up to 8 AYs or offset future FY gains. Reinvest in ${proxy}.`;
				}
			} else {
				// Long Term Capital Loss (offsets LTCG only @ 12.5% + 4% cess)
				action = "HARVEST_LTCL";
				estimatedTaxSaved = +(lossAmount * INDIAN_TAX_RATES_2024.ltcgRate * cessMultiplier).toFixed(2);
				unrealizedLtclTotal += lossAmount;

				if (!isEquityType || ytdGains.realizedLtcg > INDIAN_TAX_RATES_2024.ltcgExemptionLimit) {
					priority = "HIGH";
					rationale = `Harvest long-term loss of ₹${lossAmount.toLocaleString("en-IN")}. Offsets taxable LTCG, saving ₹${estimatedTaxSaved.toLocaleString("en-IN")} @ 12.5% + 4% cess. Reinvest in ${proxy}.`;
				} else {
					priority = "LOW";
					rationale = `Long-term loss of ₹${lossAmount.toLocaleString("en-IN")}. Set off against future LTCG; carry forward for up to 8 assessment years.`;
				}
			}
		} else if (isEquityType && isLongTerm && gainLoss > 500) {
			// Opportunity: Realize equity gain tax-free u/s 112A within remaining cumulative ₹1.25L LTCG pool
			if (remainingLtcgExemptionPool > 500 && gainLoss <= remainingLtcgExemptionPool) {
				action = "REALIZE_EXEMPT_LTCG";
				priority = "MEDIUM";
				estimatedTaxSaved = +(gainLoss * INDIAN_TAX_RATES_2024.ltcgRate * cessMultiplier).toFixed(2);
				remainingLtcgExemptionPool = Math.max(0, remainingLtcgExemptionPool - gainLoss);
				rationale = `Tax-Free Gain Opportunity: Realize ₹${gainLoss.toLocaleString("en-IN")} LTCG within remaining annual ₹1.25L exemption limit at 0% tax (₹${Math.round(remainingLtcgExemptionPool).toLocaleString("en-IN")} left after lot), resetting cost basis to ₹${lot.currentPrice}.`;
			} else {
				action = "HOLD";
				priority = "NONE";
				rationale = `Long-term compounder: Unrealized gain of ₹${gainLoss.toLocaleString("en-IN")}. Exceeds remaining ₹${Math.round(remainingLtcgExemptionPool).toLocaleString("en-IN")} Sec 112A exemption; defer realization to compound tax-deferred.`;
			}
		} else {
			action = "HOLD";
			priority = "NONE";
			rationale = "Lot within normal variance. No tax harvesting action warranted.";
		}

		recommendations.push({
			lotId: lot.lotId,
			symbol: lot.symbol,
			assetType: lot.assetType,
			holdingPeriodDays: days,
			holdingType,
			unrealizedGainLoss: +gainLoss.toFixed(2),
			action,
			priority,
			estimatedTaxSaved,
			recommendedProxySymbol: action.startsWith("HARVEST") ? proxy : undefined,
			rationale,
		});
	}

	const unrealizedStclTotal = unrealizedEquityStclTotal + unrealizedDebtStclTotal;

	// 2. Compute Net FY Tax Position Before vs. After Harvesting (including statutory 4% Health & Education Cess)
	// Under Sec 112A, losses offset gross LTCG BEFORE applying the ₹1.25L exemption
	const currentStcgTax = Math.max(0, ytdGains.realizedStcg) * INDIAN_TAX_RATES_2024.stcgRate * cessMultiplier;
	const remainingExemptionForRealized = Math.max(
		0,
		INDIAN_TAX_RATES_2024.ltcgExemptionLimit - (ytdGains.availableLtcgExemptionUsed ?? 0),
	);
	const taxableLtcgBefore = Math.max(0, ytdGains.realizedLtcg - remainingExemptionForRealized);
	const currentLtcgTax = taxableLtcgBefore * INDIAN_TAX_RATES_2024.ltcgRate * cessMultiplier;
	const taxLiabilityBefore = +(currentStcgTax + currentLtcgTax).toFixed(2);

	// After harvesting losses: STCL offsets STCG first, then remaining STCL + LTCL offset gross LTCG before exemption
	const netStcgAfter = Math.max(0, ytdGains.realizedStcg - unrealizedStclTotal);
	const remainingStcl = Math.max(0, unrealizedStclTotal - Math.max(0, ytdGains.realizedStcg));

	const grossLtcgAfter = Math.max(0, ytdGains.realizedLtcg - unrealizedLtclTotal - remainingStcl);
	const netLtcgAfter = Math.max(0, grossLtcgAfter - remainingExemptionForRealized);
	const taxLiabilityAfter = +(
		(netStcgAfter * INDIAN_TAX_RATES_2024.stcgRate +
			netLtcgAfter * INDIAN_TAX_RATES_2024.ltcgRate) *
		cessMultiplier
	).toFixed(2);

	const netImmediateTaxSaved = +(taxLiabilityBefore - taxLiabilityAfter).toFixed(2);
	const equityStclSavings = unrealizedEquityStclTotal * INDIAN_TAX_RATES_2024.stcgRate * cessMultiplier;
	const ltcgLossSavings = unrealizedLtclTotal * INDIAN_TAX_RATES_2024.ltcgRate * cessMultiplier;
	const potentialTaxSavingsTotal = +(equityStclSavings + unrealizedDebtStclTaxSaved + ltcgLossSavings).toFixed(2);

	// Sort recommendations by priority (HIGH first, then MEDIUM, then LOW)
	const priorityOrder: Record<string, number> = { HIGH: 1, MEDIUM: 2, LOW: 3, NONE: 4 };
	recommendations.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);

	return {
		engine_version: TLH_ENGINE_VERSION,
		calculation_timestamp: timestamp,
		portfolioSummary: {
			totalInvested: +totalInvested.toFixed(2),
			currentValue: +currentValue.toFixed(2),
			totalUnrealizedGainLoss: +(currentValue - totalInvested).toFixed(2),
			unrealizedStclTotal: +unrealizedStclTotal.toFixed(2),
			unrealizedLtclTotal: +unrealizedLtclTotal.toFixed(2),
			potentialTaxSavingsTotal,
		},
		taxPositionCurrentFY: {
			taxLiabilityBeforeHarvesting: taxLiabilityBefore,
			taxLiabilityAfterHarvesting: taxLiabilityAfter,
			netImmediateTaxSaved,
		},
		recommendations,
		inputs_used: {
			lotsCount: taxLots.length,
			currentDate: asOfDate.toISOString().split("T")[0],
			ytdRealizedStcg: ytdGains.realizedStcg,
			ytdRealizedLtcg: ytdGains.realizedLtcg,
		},
		formula_applied:
			"TLH_INDIA_2024 = (Eq_STCL * 0.20 + Debt_Sec50AA_STCL * Slab + LTCL * 0.125) * 1.04 (4% Cess) | Cumulative Sec 112A ₹1.25L Pool",
		intermediate_steps: {
			stcgTaxOffsetPotential: +(equityStclSavings + unrealizedDebtStclTaxSaved).toFixed(2),
			ltcgTaxOffsetPotential: +ltcgLossSavings.toFixed(2),
			unusedLtcgExemption: +remainingLtcgExemptionPool.toFixed(2),
		},
		disclaimer:
			"FASP-AI v1.0 Tax Advisory Notice: Tax-loss harvesting recommendations are decision support tools for SEBI RIAs and Chartered Accountants. Calculations reflect Finance Act 2023 Sec 50AA and Finance (No. 2) Act 2024 rates (inclusive of 4% Health & Education Cess, excluding applicable HNI surcharges) and require client confirmation prior to execution.",
	};
}
