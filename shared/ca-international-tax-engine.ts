/**
 * Canonical Shared International Tax, DTAA/MLI, Transfer Pricing & OECD Pillar Two Engine
 *
 * Pure, deterministic, browser-safe TypeScript module (zero Node/DB imports)
 * shared by server (`ca-schedule-fa-service.ts`, `ca-routes.ts`) and client
 * (`ca-international-desk-panel.tsx`).
 *
 * Compliant with FintekPro GCR v1.0 (deterministic, versioned, explainable).
 */

export const CA_INTL_TAX_ENGINE_VERSION = "CA_INTL_TAX_V1.0";

export interface DtaaTreatyEntry {
	isoCode: string;
	itdCountryCode: string;
	countryName: string;
	defaultCurrency: string;
	hasDtaa: boolean;
	mliCoveredTaxAgreement: boolean;
	dividendRatePercent: number;
	interestRatePercent: number;
	royaltyRatePercent: number;
	ftsRatePercent: number;
	dividendArticle: string;
	royaltyFtsArticle: string;
	reliefArticle: string;
	notes: string;
}

export const DTAA_TREATY_MATRIX: DtaaTreatyEntry[] = [
	{
		isoCode: "US",
		itdCountryCode: "02",
		countryName: "United States of America",
		defaultCurrency: "USD",
		hasDtaa: true,
		mliCoveredTaxAgreement: false,
		dividendRatePercent: 25,
		interestRatePercent: 15,
		royaltyRatePercent: 15,
		ftsRatePercent: 15,
		dividendArticle: "Article 10",
		royaltyFtsArticle: "Article 12 (FIS)",
		reliefArticle: "Article 25",
		notes: "US did not sign MLI; LOB applies under Art. 24; 25% W-8BEN withholding on US dividends.",
	},
	{
		isoCode: "GB",
		itdCountryCode: "44",
		countryName: "United Kingdom",
		defaultCurrency: "GBP",
		hasDtaa: true,
		mliCoveredTaxAgreement: true,
		dividendRatePercent: 15,
		interestRatePercent: 15,
		royaltyRatePercent: 15,
		ftsRatePercent: 15,
		dividendArticle: "Article 11",
		royaltyFtsArticle: "Article 13",
		reliefArticle: "Article 24",
		notes: "MLI PPT applies; 10% dividend rate if paid out of immovable property income.",
	},
	{
		isoCode: "SG",
		itdCountryCode: "65",
		countryName: "Singapore",
		defaultCurrency: "SGD",
		hasDtaa: true,
		mliCoveredTaxAgreement: true,
		dividendRatePercent: 15,
		interestRatePercent: 15,
		royaltyRatePercent: 10,
		ftsRatePercent: 10,
		dividendArticle: "Article 10",
		royaltyFtsArticle: "Article 12",
		reliefArticle: "Article 25",
		notes: "MLI CTA; 10% dividend if beneficial owner holds ≥25% voting power.",
	},
	{
		isoCode: "AE",
		itdCountryCode: "971",
		countryName: "United Arab Emirates",
		defaultCurrency: "AED",
		hasDtaa: true,
		mliCoveredTaxAgreement: true,
		dividendRatePercent: 10,
		interestRatePercent: 12.5,
		royaltyRatePercent: 10,
		ftsRatePercent: 0,
		dividendArticle: "Article 10",
		royaltyFtsArticle: "Article 12 (No FTS article)",
		reliefArticle: "Article 25",
		notes: "MLI PPT applies; no separate FTS clause — taxable as business profits absent PE.",
	},
	{
		isoCode: "DE",
		itdCountryCode: "49",
		countryName: "Germany",
		defaultCurrency: "EUR",
		hasDtaa: true,
		mliCoveredTaxAgreement: true,
		dividendRatePercent: 10,
		interestRatePercent: 10,
		royaltyRatePercent: 10,
		ftsRatePercent: 10,
		dividendArticle: "Article 10",
		royaltyFtsArticle: "Article 12",
		reliefArticle: "Article 23",
		notes: "MLI CTA; flat 10% withholding across dividend, interest, royalty & FTS.",
	},
	{
		isoCode: "CH",
		itdCountryCode: "41",
		countryName: "Switzerland",
		defaultCurrency: "CHF",
		hasDtaa: true,
		mliCoveredTaxAgreement: false,
		dividendRatePercent: 10,
		interestRatePercent: 10,
		royaltyRatePercent: 10,
		ftsRatePercent: 10,
		dividendArticle: "Article 10",
		royaltyFtsArticle: "Article 12",
		reliefArticle: "Article 23",
		notes: "India suspended MFN circular applicability post-SC Nestle ruling (2023).",
	},
	{
		isoCode: "NL",
		itdCountryCode: "31",
		countryName: "Netherlands",
		defaultCurrency: "EUR",
		hasDtaa: true,
		mliCoveredTaxAgreement: true,
		dividendRatePercent: 10,
		interestRatePercent: 10,
		royaltyRatePercent: 10,
		ftsRatePercent: 10,
		dividendArticle: "Article 10",
		royaltyFtsArticle: "Article 12",
		reliefArticle: "Article 23",
		notes: "MLI PPT applies; verify MFN notification requirement post-SC Nestle ruling.",
	},
	{
		isoCode: "MU",
		itdCountryCode: "230",
		countryName: "Mauritius",
		defaultCurrency: "MUR",
		hasDtaa: true,
		mliCoveredTaxAgreement: true,
		dividendRatePercent: 15,
		interestRatePercent: 7.5,
		royaltyRatePercent: 15,
		ftsRatePercent: 10,
		dividendArticle: "Article 10",
		royaltyFtsArticle: "Article 12 / 12A",
		reliefArticle: "Article 23",
		notes: "2024 Protocol adds PPT; 5% dividend rate if holding ≥10% capital.",
	},
	{
		isoCode: "IE",
		itdCountryCode: "353",
		countryName: "Ireland",
		defaultCurrency: "EUR",
		hasDtaa: true,
		mliCoveredTaxAgreement: true,
		dividendRatePercent: 10,
		interestRatePercent: 10,
		royaltyRatePercent: 10,
		ftsRatePercent: 10,
		dividendArticle: "Article 10",
		royaltyFtsArticle: "Article 12",
		reliefArticle: "Article 23",
		notes: "MLI CTA; commonly used for Ireland-domiciled UCITS ETFs held by Indian residents.",
	},
	{
		isoCode: "LU",
		itdCountryCode: "352",
		countryName: "Luxembourg",
		defaultCurrency: "EUR",
		hasDtaa: true,
		mliCoveredTaxAgreement: true,
		dividendRatePercent: 10,
		interestRatePercent: 10,
		royaltyRatePercent: 10,
		ftsRatePercent: 10,
		dividendArticle: "Article 10",
		royaltyFtsArticle: "Article 12",
		reliefArticle: "Article 24",
		notes: "MLI CTA; widely used for UCITS SICAV / AIF cross-border structures.",
	},
	{
		isoCode: "JP",
		itdCountryCode: "81",
		countryName: "Japan",
		defaultCurrency: "JPY",
		hasDtaa: true,
		mliCoveredTaxAgreement: true,
		dividendRatePercent: 10,
		interestRatePercent: 10,
		royaltyRatePercent: 10,
		ftsRatePercent: 10,
		dividendArticle: "Article 10",
		royaltyFtsArticle: "Article 12",
		reliefArticle: "Article 23",
		notes: "MLI CTA; uniform 10% rate under 2006 Protocol.",
	},
	{
		isoCode: "AU",
		itdCountryCode: "61",
		countryName: "Australia",
		defaultCurrency: "AUD",
		hasDtaa: true,
		mliCoveredTaxAgreement: true,
		dividendRatePercent: 15,
		interestRatePercent: 15,
		royaltyRatePercent: 15,
		ftsRatePercent: 15,
		dividendArticle: "Article 10",
		royaltyFtsArticle: "Article 12",
		reliefArticle: "Article 24",
		notes: "2022 ECTA exempts offshore software/technical services from Indian TDS.",
	},
	{
		isoCode: "CA",
		itdCountryCode: "01",
		countryName: "Canada",
		defaultCurrency: "CAD",
		hasDtaa: true,
		mliCoveredTaxAgreement: true,
		dividendRatePercent: 25,
		interestRatePercent: 15,
		royaltyRatePercent: 15,
		ftsRatePercent: 15,
		dividendArticle: "Article 10",
		royaltyFtsArticle: "Article 12",
		reliefArticle: "Article 23",
		notes: "MLI CTA; 15% dividend if beneficial owner holds ≥10% voting stock.",
	},
	{
		isoCode: "HK",
		itdCountryCode: "852",
		countryName: "Hong Kong",
		defaultCurrency: "HKD",
		hasDtaa: true,
		mliCoveredTaxAgreement: true,
		dividendRatePercent: 5,
		interestRatePercent: 10,
		royaltyRatePercent: 10,
		ftsRatePercent: 10,
		dividendArticle: "Article 10",
		royaltyFtsArticle: "Article 12",
		reliefArticle: "Article 23",
		notes: "MLI CTA; bilateral tax agreement effective FY 2019-20.",
	},
	{
		isoCode: "FR",
		itdCountryCode: "33",
		countryName: "France",
		defaultCurrency: "EUR",
		hasDtaa: true,
		mliCoveredTaxAgreement: true,
		dividendRatePercent: 10,
		interestRatePercent: 10,
		royaltyRatePercent: 10,
		ftsRatePercent: 10,
		dividendArticle: "Article 11",
		royaltyFtsArticle: "Article 13",
		reliefArticle: "Article 25",
		notes: "MLI CTA; verify MFN notification status for royalty/FTS.",
	},
];

export const ITD_COUNTRY_CATALOG = DTAA_TREATY_MATRIX.map((t) => ({
	isoCode: t.isoCode,
	itdCountryCode: t.itdCountryCode,
	countryName: t.countryName,
	defaultCurrency: t.defaultCurrency,
}));

/**
 * Looks up DTAA treaty metadata by ISO code, ITD country code, or country name.
 */
export function lookupDtaaTreaty(
	isoOrCountryName?: string | null,
): DtaaTreatyEntry | undefined {
	const key = (isoOrCountryName || "").trim().toUpperCase();
	if (!key) return undefined;
	return DTAA_TREATY_MATRIX.find(
		(t) =>
			t.isoCode === key ||
			t.itdCountryCode === key ||
			t.countryName.toUpperCase() === key ||
			t.countryName.toUpperCase().includes(key),
	);
}

export interface TransferPricingBepsInput {
	financialYear: string;
	consolidatedGroupRevenueInrCr: number;
	consolidatedGroupRevenueEurM: number;
	yearsMeetingEur750mInLast4: number;
	internationalRelatedPartyTxnInrCr: number;
	intangibleRelatedPartyTxnInrCr: number;
	specifiedDomesticTxnInrCr: number;
	jurisdictionEffectiveTaxRates?: Array<{
		country: string;
		etrPercent: number;
		globeIncomeEurM: number;
	}>;
}

export interface TransferPricingBepsReport {
	engine_version: string;
	calculation_timestamp: string;
	financialYear: string;
	assessmentYear: string;
	form3ceb: {
		applicable: boolean;
		dueDate: string;
		statutorySection: string;
		reason: string;
	};
	masterFile3ceaa: {
		partAApplicable: boolean;
		partBApplicable: boolean;
		dueDate: string;
		statutorySection: string;
		reason: string;
	};
	cbcr3cead: {
		applicable: boolean;
		dueDate: string;
		statutorySection: string;
		reason: string;
	};
	pillarTwoGlobe: {
		inScope: boolean;
		minimumTaxRatePercent: number;
		totalEstimatedTopUpTaxEurM: number;
		jurisdictionResults: Array<{
			country: string;
			etrPercent: number;
			globeIncomeEurM: number;
			topUpRatePercent: number;
			estimatedTopUpTaxEurM: number;
			belowMinimum: boolean;
		}>;
		reason: string;
	};
	actionChecklist: string[];
	inputs_used: TransferPricingBepsInput;
	formula_applied: string;
}

/**
 * Deterministic screener for Indian Transfer Pricing (Form 3CEB, Master File 3CEAA,
 * CbCR 3CEAD) and OECD BEPS Pillar Two GloBE (15% Global Minimum Tax).
 */
export function screenTransferPricingAndBeps(
	input: TransferPricingBepsInput,
): TransferPricingBepsReport {
	const fyStart =
		Number.parseInt((input.financialYear || "").split("-")[0], 10) || 2025;
	const ayStart = fyStart + 1;
	const assessmentYear = `${ayStart}-${String(ayStart + 1).slice(-2)}`;

	const form3cebApplicable =
		input.internationalRelatedPartyTxnInrCr > 0 ||
		input.specifiedDomesticTxnInrCr > 20;

	const masterFilePartB =
		input.consolidatedGroupRevenueInrCr > 500 &&
		(input.internationalRelatedPartyTxnInrCr > 50 ||
			input.intangibleRelatedPartyTxnInrCr > 10);

	const cbcrApplicable =
		input.consolidatedGroupRevenueInrCr >= 6400 ||
		input.consolidatedGroupRevenueEurM >= 750;

	const globeInScope =
		input.consolidatedGroupRevenueEurM >= 750 &&
		input.yearsMeetingEur750mInLast4 >= 2;

	const jurisdictionResults = (input.jurisdictionEffectiveTaxRates || []).map(
		(j) => {
			const belowMinimum = globeInScope && j.etrPercent < 15;
			const topUpRatePercent = belowMinimum
				? Number((15 - j.etrPercent).toFixed(2))
				: 0;
			const estimatedTopUpTaxEurM = belowMinimum
				? Number(((j.globeIncomeEurM * topUpRatePercent) / 100).toFixed(3))
				: 0;
			return {
				country: j.country,
				etrPercent: j.etrPercent,
				globeIncomeEurM: j.globeIncomeEurM,
				topUpRatePercent,
				estimatedTopUpTaxEurM,
				belowMinimum,
			};
		},
	);

	const totalEstimatedTopUpTaxEurM = Number(
		jurisdictionResults
			.reduce((sum, r) => sum + r.estimatedTopUpTaxEurM, 0)
			.toFixed(3),
	);

	const actionChecklist: string[] = [];
	if (form3cebApplicable) {
		actionChecklist.push(
			`Obtain CA Form 3CEB Transfer Pricing Audit Report by ${ayStart}-10-31 u/s 92E.`,
		);
	}
	if (masterFilePartB) {
		actionChecklist.push(
			`File Master File Form 3CEAA (Part A + Part B) by ${ayStart}-11-30 per Rule 10DA.`,
		);
	} else {
		actionChecklist.push(
			`Verify Master File Form 3CEAA Part A filing applicability by ${ayStart}-11-30.`,
		);
	}
	if (cbcrApplicable) {
		actionChecklist.push(
			`File CbCR Form 3CEAC/3CEAD u/s 286 (Group revenue ≥ ₹6,400 Cr or €750M).`,
		);
	}
	if (globeInScope && totalEstimatedTopUpTaxEurM > 0) {
		actionChecklist.push(
			`Evaluate QDMTT / IIR exposure: Estimated Pillar Two GloBE top-up tax of €${totalEstimatedTopUpTaxEurM}M.`,
		);
	}

	return {
		engine_version: CA_INTL_TAX_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		financialYear: input.financialYear,
		assessmentYear,
		form3ceb: {
			applicable: form3cebApplicable,
			dueDate: `${ayStart}-10-31`,
			statutorySection: "Section 92E of Income-tax Act, 1961",
			reason: form3cebApplicable
				? "Triggered by international related-party transaction (>₹0) or SDT > ₹20 Cr."
				: "No international RPT and SDT ≤ ₹20 Cr.",
		},
		masterFile3ceaa: {
			partAApplicable: input.internationalRelatedPartyTxnInrCr > 0,
			partBApplicable: masterFilePartB,
			dueDate: `${ayStart}-11-30`,
			statutorySection: "Section 92D / Rule 10DA",
			reason: masterFilePartB
				? "Group revenue > ₹500 Cr and RPT > ₹50 Cr (or intangibles > ₹10 Cr)."
				: "Part B thresholds not exceeded; check Part A only.",
		},
		cbcr3cead: {
			applicable: cbcrApplicable,
			dueDate: `${ayStart + 1}-03-31`,
			statutorySection: "Section 286 / Rule 10DB",
			reason: cbcrApplicable
				? "Consolidated group revenue meets ₹6,400 Cr / €750M CbCR threshold."
				: "Below ₹6,400 Cr / €750M CbCR threshold.",
		},
		pillarTwoGlobe: {
			inScope: globeInScope,
			minimumTaxRatePercent: 15,
			totalEstimatedTopUpTaxEurM,
			jurisdictionResults,
			reason: globeInScope
				? "MNE Group meets ≥€750M revenue in at least 2 of the last 4 fiscal years."
				: "Outside OECD Pillar Two GloBE scope (<€750M or <2 qualifying years).",
		},
		actionChecklist,
		inputs_used: input,
		formula_applied:
			"GloBE TopUp = sum(max(0, 15 - ETR_j) / 100 * GloBE_Income_j) when GroupRev >= EUR 750M for >= 2/4 yrs",
	};
}

const DEFAULT_FX_TO_INR: Record<string, number> = {
	INR: 1,
	USD: 86.5,
	GBP: 109.2,
	EUR: 91.5,
	SGD: 64.1,
	AED: 23.55,
	CHF: 97.4,
	CAD: 61.5,
	AUD: 55.2,
	JPY: 0.56,
	HKD: 11.12,
};

/**
 * Deterministically converts multi-currency items into INR and USD totals.
 */
export function convertMultiCurrencySummary(
	items: Array<{ label: string; currency: string; amount: number }>,
	fxRatesToInr: Record<string, number> = {},
): {
	rows: Array<{
		label: string;
		currency: string;
		amount: number;
		fxRateToInr: number;
		amountInr: number;
		amountUsd: number;
	}>;
	totalInr: number;
	totalUsd: number;
	usdToInrRate: number;
	engine_version: string;
	calculation_timestamp: string;
} {
	const rates = { ...DEFAULT_FX_TO_INR, ...fxRatesToInr };
	const usdToInrRate = rates.USD || 86.5;

	let totalInr = 0;
	const rows = items.map((it) => {
		const cur = (it.currency || "INR").trim().toUpperCase();
		const fx = rates[cur] ?? 1;
		const inr = Number((it.amount * fx).toFixed(2));
		const usd = Number((inr / usdToInrRate).toFixed(2));
		totalInr += inr;
		return {
			label: it.label,
			currency: cur,
			amount: it.amount,
			fxRateToInr: fx,
			amountInr: inr,
			amountUsd: usd,
		};
	});

	totalInr = Number(totalInr.toFixed(2));
	return {
		rows,
		totalInr,
		totalUsd: Number((totalInr / usdToInrRate).toFixed(2)),
		usdToInrRate,
		engine_version: CA_INTL_TAX_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}
