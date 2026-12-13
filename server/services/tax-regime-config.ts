/**
 * Centralized Tax Regime Configuration
 *
 * SINGLE SOURCE OF TRUTH for all capital gains tax rates, thresholds,
 * exemptions, and surcharge rules across the platform.
 *
 * All services (capital-gains-calculator, lot-tax-calculator, proposal-capital-gains)
 * MUST import tax rules from this module. No hardcoded rates elsewhere.
 *
 * Finance Act 2024 & Section 50AA: Specified Mutual Funds (debt/liquid/overnight acquired
 * on or after April 1, 2023) are always taxed as STCG at applicable slab rate.
 * Budget 2025-26: New regime slabs revised for AY 2026-27+, 87A rebate ₹60,000 (normal slab only).
 */

export const TAX_REGIME_VERSION = "2026-04-01-v2-sec50aa";
export const DEBT_PROVISIONAL_NOTE =
	"Note: Specified Mutual Funds (debt/liquid/overnight) acquired on or after April 1, 2023 are taxed at applicable income-tax slab rates under Section 50AA regardless of holding period.";

export const BUDGET_2024_EFFECTIVE_DATE = new Date("2024-07-23");

export const GRANDFATHERING_DATE = new Date("2018-01-31");

export const INDEXATION_CUTOFF_DATE = new Date("2023-04-01");

export const CESS_RATE = 0.04;

export const GRANDFATHERING_FMV_APPRECIATION_ESTIMATE = 0.4;

export type TaxAssetClass =
	| "equity"
	| "debt"
	| "hybrid_equity"
	| "hybrid_debt"
	| "gold"
	| "international"
	| "liquid"
	| "overnight"
	| "elss"
	| "index"
	| "sectoral"
	| "unknown";

export interface TaxRateRule {
	stcg: number;
	ltcg: number;
	ltcgExemption: number;
	ltcgThresholdDays: number;
	isProvisional: boolean;
	provisionalNote?: string;
}

export const POST_BUDGET_2024_RATES: Record<TaxAssetClass, TaxRateRule> = {
	equity: {
		stcg: 0.2,
		ltcg: 0.125,
		ltcgExemption: 125000,
		ltcgThresholdDays: 365,
		isProvisional: false,
	},
	hybrid_equity: {
		stcg: 0.2,
		ltcg: 0.125,
		ltcgExemption: 125000,
		ltcgThresholdDays: 365,
		isProvisional: false,
	},
	elss: {
		stcg: 0.2,
		ltcg: 0.125,
		ltcgExemption: 125000,
		ltcgThresholdDays: 1095,
		isProvisional: false,
	},
	index: {
		stcg: 0.2,
		ltcg: 0.125,
		ltcgExemption: 125000,
		ltcgThresholdDays: 365,
		isProvisional: false,
	},
	sectoral: {
		stcg: 0.2,
		ltcg: 0.125,
		ltcgExemption: 125000,
		ltcgThresholdDays: 365,
		isProvisional: false,
	},
	debt: {
		stcg: 0.2,
		ltcg: 0.125,
		ltcgExemption: 0,
		ltcgThresholdDays: 730,
		isProvisional: false,
	},
	hybrid_debt: {
		stcg: 0.2,
		ltcg: 0.125,
		ltcgExemption: 0,
		ltcgThresholdDays: 730,
		isProvisional: false,
	},
	liquid: {
		stcg: 0.2,
		ltcg: 0.125,
		ltcgExemption: 0,
		ltcgThresholdDays: 730,
		isProvisional: false,
	},
	overnight: {
		stcg: 0.2,
		ltcg: 0.125,
		ltcgExemption: 0,
		ltcgThresholdDays: 730,
		isProvisional: false,
	},
	gold: {
		stcg: 0.2,
		ltcg: 0.125,
		ltcgExemption: 0,
		ltcgThresholdDays: 730,
		isProvisional: false,
	},
	international: {
		stcg: 0.2,
		ltcg: 0.125,
		ltcgExemption: 0,
		ltcgThresholdDays: 730,
		isProvisional: false,
	},
	unknown: {
		stcg: 0.2,
		ltcg: 0.125,
		ltcgExemption: 125000,
		ltcgThresholdDays: 365,
		isProvisional: false,
	},
};

export const PRE_BUDGET_2024_RATES: Record<string, TaxRateRule> = {
	equity: {
		stcg: 0.15,
		ltcg: 0.1,
		ltcgExemption: 100000,
		ltcgThresholdDays: 365,
		isProvisional: false,
	},
	hybrid_equity: {
		stcg: 0.15,
		ltcg: 0.1,
		ltcgExemption: 100000,
		ltcgThresholdDays: 365,
		isProvisional: false,
	},
	elss: {
		stcg: 0.15,
		ltcg: 0.1,
		ltcgExemption: 100000,
		ltcgThresholdDays: 1095,
		isProvisional: false,
	},
	index: {
		stcg: 0.15,
		ltcg: 0.1,
		ltcgExemption: 100000,
		ltcgThresholdDays: 365,
		isProvisional: false,
	},
	sectoral: {
		stcg: 0.15,
		ltcg: 0.1,
		ltcgExemption: 100000,
		ltcgThresholdDays: 365,
		isProvisional: false,
	},
	debt: {
		stcg: 0.3,
		ltcg: 0.3,
		ltcgExemption: 0,
		ltcgThresholdDays: Number.POSITIVE_INFINITY,
		isProvisional: false,
	},
	hybrid_debt: {
		stcg: 0.3,
		ltcg: 0.3,
		ltcgExemption: 0,
		ltcgThresholdDays: Number.POSITIVE_INFINITY,
		isProvisional: false,
	},
	liquid: {
		stcg: 0.3,
		ltcg: 0.3,
		ltcgExemption: 0,
		ltcgThresholdDays: Number.POSITIVE_INFINITY,
		isProvisional: false,
	},
	overnight: {
		stcg: 0.3,
		ltcg: 0.3,
		ltcgExemption: 0,
		ltcgThresholdDays: Number.POSITIVE_INFINITY,
		isProvisional: false,
	},
	gold: {
		stcg: 0.3,
		ltcg: 0.2,
		ltcgExemption: 0,
		ltcgThresholdDays: 1095,
		isProvisional: false,
	},
	international: {
		stcg: 0.3,
		ltcg: 0.3,
		ltcgExemption: 0,
		ltcgThresholdDays: Number.POSITIVE_INFINITY,
		isProvisional: false,
	},
	unknown: {
		stcg: 0.15,
		ltcg: 0.1,
		ltcgExemption: 100000,
		ltcgThresholdDays: 365,
		isProvisional: false,
	},
};

export const SURCHARGE_SLABS = [
	// New Regime (Section 115BAC): max surcharge capped at 25% for income > ₹2 Cr (Finance Act 2023).
	{ min: 0, max: 5_000_000, rate: 0 },           // Up to ₹50L: no surcharge
	{ min: 5_000_000, max: 10_000_000, rate: 0.1 }, // ₹50L – ₹1Cr: 10%
	{ min: 10_000_000, max: 20_000_000, rate: 0.15 },// ₹1Cr – ₹2Cr: 15%
	{ min: 20_000_000, max: Number.POSITIVE_INFINITY, rate: 0.25 }, // > ₹2Cr: 25%
];

export const OLD_REGIME_SURCHARGE_SLABS = [
	// Old Regime retains the 37% surcharge slab for total income > ₹5 Cr
	{ min: 0, max: 5_000_000, rate: 0 },
	{ min: 5_000_000, max: 10_000_000, rate: 0.1 },
	{ min: 10_000_000, max: 20_000_000, rate: 0.15 },
	{ min: 20_000_000, max: 50_000_000, rate: 0.25 },
	{ min: 50_000_000, max: Number.POSITIVE_INFINITY, rate: 0.37 },
];

// Section 112A special cap: surcharge on LTCG from listed equity / equity MF
// is capped at 15% regardless of income level.
export const LTCG_EQUITY_SURCHARGE_CAP = 0.15;

export const COST_INFLATION_INDEX: Record<string, number> = {
	"2001-02": 100,
	"2002-03": 105,
	"2003-04": 109,
	"2004-05": 113,
	"2005-06": 117,
	"2006-07": 122,
	"2007-08": 129,
	"2008-09": 137,
	"2009-10": 148,
	"2010-11": 167,
	"2011-12": 184,
	"2012-13": 200,
	"2013-14": 220,
	"2014-15": 240,
	"2015-16": 254,
	"2016-17": 264,
	"2017-18": 272,
	"2018-19": 280,
	"2019-20": 289,
	"2020-21": 301,
	"2021-22": 317,
	"2022-23": 331,
	"2023-24": 348,
	"2024-25": 363,
	"2025-26": 377,
	"2026-27": 391,
};

export function getTaxRegime(
	transactionDate: Date = new Date(),
): "PRE_BUDGET_2024" | "POST_BUDGET_2024" {
	return transactionDate >= BUDGET_2024_EFFECTIVE_DATE
		? "POST_BUDGET_2024"
		: "PRE_BUDGET_2024";
}

export function getTaxRatesForAsset(
	assetClass: TaxAssetClass,
	transactionDate: Date = new Date(),
): TaxRateRule {
	const regime = getTaxRegime(transactionDate);
	const rates =
		regime === "POST_BUDGET_2024"
			? POST_BUDGET_2024_RATES
			: PRE_BUDGET_2024_RATES;
	return rates[assetClass] || rates.unknown;
}

/**
 * Returns true when gains are taxed at applicable income-tax slab rates.
 * Under Section 50AA (w.e.f. Apr 1, 2023), Specified Mutual Funds (debt, liquid,
 * overnight, debt-oriented hybrid) acquired on/after Apr 1, 2023 are ALWAYS STCG at slab rate.
 */
export function isSlabBased(
	assetClass: TaxAssetClass,
	transactionDate: Date = new Date(),
	acquisitionDate?: Date,
): boolean {
	const sec50aaClasses: TaxAssetClass[] = ["debt", "hybrid_debt", "liquid", "overnight"];
	if (sec50aaClasses.includes(assetClass)) {
		// If acquisitionDate is unknown or on/after Apr 1, 2023, Sec 50AA mandates slab-rate taxation
		if (!acquisitionDate || acquisitionDate >= INDEXATION_CUTOFF_DATE) {
			return true;
		}
	}
	const regime = getTaxRegime(transactionDate);
	if (regime === "PRE_BUDGET_2024") {
		return [...sec50aaClasses, "international"].includes(assetClass);
	}
	return false;
}

export function calculateSurcharge(
	taxAmount: number,
	totalGains: number,
): number {
	const applicableSlab = SURCHARGE_SLABS.find(
		(slab) => totalGains >= slab.min && totalGains < slab.max,
	);
	if (!applicableSlab || applicableSlab.rate === 0) return 0;
	const effectiveRate = Math.min(applicableSlab.rate, 0.15);
	return taxAmount * effectiveRate;
}

export function getProvisionalDisclaimer(
	assetClasses: TaxAssetClass[],
): string | null {
	const provisionalClasses = assetClasses.filter((ac) => {
		const rule = POST_BUDGET_2024_RATES[ac];
		return rule?.isProvisional;
	});
	if (provisionalClasses.length === 0) return null;
	return DEBT_PROVISIONAL_NOTE;
}

export function getFiscalYear(date: Date): string {
	const month = date.getMonth();
	const year = date.getFullYear();
	if (month >= 3) {
		return `${year}-${(year + 1).toString().slice(-2)}`;
	}
	return `${year - 1}-${year.toString().slice(-2)}`;
}

export function getCII(fiscalYear: string): number {
	return COST_INFLATION_INDEX[fiscalYear] || COST_INFLATION_INDEX["2025-26"];
}
