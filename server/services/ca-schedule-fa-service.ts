import {
	lookupDtaaTreaty,
	CA_INTL_TAX_ENGINE_VERSION,
} from "@shared/ca-international-tax-engine";

export interface ForeignAssetHoldingInput {
	symbol: string;
	companyName: string;
	countryCode?: string; // Legacy ITD code e.g. "02" (USA)
	countryIsoCode?: string; // Preferred ISO code e.g. "US", "GB", "SG", "IE", "CH"
	countryName?: string;
	zipCode?: string;
	currency?: string; // Default resolved from treaty catalog ("USD" fallback)
	initialCostUsd: number;
	peakValueUsd: number;
	closingValueUsd: number;
	grossDividendsUsd: number;
	usWithholdingTaxUsd: number;
	grossSaleProceedsUsd?: number;
	acquisitionDate?: string;
	peakDate?: string;
	// Optional Rule 115 date-specific SBI TT Buying Rates (falls back to top-level sbiTtBuyingRate)
	acquisitionFxRate?: number;
	peakFxRate?: number;
	closingFxRate?: number;
	dividendFxRate?: number;
	saleFxRate?: number;
}

export interface ScheduleFaInput {
	calendarYear: number;
	sbiTtBuyingRate: number;
	indianTaxSlabRatePercent: number;
	holdings: ForeignAssetHoldingInput[];
}

export interface ScheduleFaTableA3Row {
	countryName: string;
	countryCode: string;
	countryIsoCode: string;
	currency: string;
	nameOfEntity: string;
	zipCode: string;
	initialValueInr: number;
	peakValueInr: number;
	closingValueInr: number;
	grossAmountPaidCreditedInr: number;
	grossProceedsSaleRedemptionInr: number;
	fxRatesApplied: {
		acquisition: number;
		peak: number;
		closing: number;
		dividend: number;
		sale: number;
	};
}

export interface ScheduleFaGenericRow {
	countryName: string;
	countryCode: string;
	countryIsoCode: string;
	currency: string;
	institutionOrEntity: string;
	accountOrRefNumber: string;
	zipCode: string;
	openingOrInitialValueInr: number;
	peakBalanceOrValueInr: number;
	closingBalanceOrValueInr: number;
	grossIncomeOrInterestInr: number;
	grossProceedsInr: number;
	dateOpenedOrAcquired?: string;
	nature?: string;
}

export interface FullScheduleFaInput extends ScheduleFaInput {
	tableA1Accounts?: Array<{
		countryIsoCode: string;
		bankName: string;
		accountNumber: string;
		zipCode?: string;
		currency?: string;
		dateOpened?: string;
		peakBalanceFc: number;
		closingBalanceFc: number;
		grossInterestFc: number;
		fxRate?: number;
	}>;
	tableA2Accounts?: Array<{
		countryIsoCode: string;
		institutionName: string;
		accountNumber: string;
		zipCode?: string;
		currency?: string;
		dateOpened?: string;
		peakBalanceFc: number;
		closingBalanceFc: number;
		grossPaidCreditedFc: number;
		fxRate?: number;
	}>;
	tableA4Insurance?: Array<{
		countryIsoCode: string;
		insurerName: string;
		policyNumber: string;
		currency?: string;
		dateOfContract?: string;
		cashValueFc: number;
		totalGrossPaidFc: number;
		fxRate?: number;
	}>;
	tableBFinancialInterest?: Array<{
		countryIsoCode: string;
		entityName: string;
		natureOfEntity: string;
		currency?: string;
		dateAcquired?: string;
		totalInvestmentFc: number;
		incomeAccruedFc: number;
		fxRate?: number;
	}>;
	tableCImmovableProperty?: Array<{
		countryIsoCode: string;
		propertyAddress: string;
		zipCode?: string;
		currency?: string;
		dateAcquired?: string;
		totalInvestmentFc: number;
		incomeDerivedFc: number;
		fxRate?: number;
	}>;
	tableDOtherCapitalAssets?: Array<{
		countryIsoCode: string;
		natureOfAsset: string;
		currency?: string;
		dateAcquired?: string;
		totalInvestmentFc: number;
		incomeDerivedFc: number;
		fxRate?: number;
	}>;
	tableESigningAuthority?: Array<{
		countryIsoCode: string;
		institutionName: string;
		accountNumber: string;
		accountHolderName: string;
		peakBalanceFc: number;
		fxRate?: number;
	}>;
	tableFTrusts?: Array<{
		countryIsoCode: string;
		trustName: string;
		role: "SETTLOR" | "TRUSTEE" | "BENEFICIARY";
		currency?: string;
		dateCreated?: string;
		incomeDerivedFc: number;
		fxRate?: number;
	}>;
	tableGOtherIncome?: Array<{
		countryIsoCode: string;
		sourceName: string;
		natureOfIncome: string;
		currency?: string;
		incomeAmountFc: number;
		foreignTaxPaidFc: number;
		fxRate?: number;
	}>;
}

export interface Form67FtcCalculation {
	foreignIncomeInr: number;
	usTaxPaidInr: number;
	indianTaxPayableInr: number;
	eligibleForeignTaxCreditInr: number;
	articleDtaa: string;
	ruleApplicable: string;
}

export interface ScheduleFaReport {
	calendarYear: number;
	assessmentYear: string;
	engineVersion: string;
	calculationTimestamp: string;
	sbiTtBuyingRate: number;
	summary: {
		totalInitialValueInr: number;
		totalPeakValueInr: number;
		totalClosingValueInr: number;
		totalGrossDividendInr: number;
		totalForeignTaxPaidInr: number;
		totalEligibleFtcInr: number;
	};
	tableA3Rows: ScheduleFaTableA3Row[];
	form67Draft: Form67FtcCalculation;
	statutoryWarning: string;
}

export interface FullScheduleFaReport {
	calendarYear: number;
	assessmentYear: string;
	engine_version: string;
	calculation_timestamp: string;
	sbiTtBuyingRate: number;
	summary: {
		totalInitialValueInr: number;
		totalPeakValueInr: number;
		totalClosingValueInr: number;
		totalForeignIncomeInr: number;
		totalForeignTaxPaidInr: number;
		totalEligibleFtcInr: number;
		tableCounts: Record<string, number>;
	};
	tables: {
		A1: ScheduleFaGenericRow[];
		A2: ScheduleFaGenericRow[];
		A3: ScheduleFaTableA3Row[];
		A4: ScheduleFaGenericRow[];
		B: ScheduleFaGenericRow[];
		C: ScheduleFaGenericRow[];
		D: ScheduleFaGenericRow[];
		E: ScheduleFaGenericRow[];
		F: ScheduleFaGenericRow[];
		G: ScheduleFaGenericRow[];
	};
	form67Draft: Form67FtcCalculation;
	itdScheduleFaJson: Record<string, unknown>;
	statutoryWarning: string;
}

const STATUTORY_WARNING =
	"Non-disclosure of foreign assets in Schedule FA attracts ₹10,00,000 penalty under Section 43 of the Black Money Act, 2015, irrespective of taxable income.";

/**
 * Service to generate statutory multi-country Schedule FA (Tables A1–G) disclosures
 * with Rule 115 date-specific SBI TT Buying Rates, CBDT ITD JSON export,
 * and Form 67 Foreign Tax Credit (FTC) drafts.
 */
export class CAScheduleFaService {
	private readonly engineVersion = "SCHEDULE_FA_FTC_V2.0";

	private resolveCountry(
		isoOrName?: string,
		fallbackCode?: string,
		fallbackName?: string,
	) {
		const treaty = lookupDtaaTreaty(isoOrName || fallbackName || fallbackCode || "US");
		return {
			countryIsoCode: treaty?.isoCode || (isoOrName || "US").toUpperCase().slice(0, 2),
			countryCode: fallbackCode || treaty?.itdCountryCode || "02",
			countryName: fallbackName || treaty?.countryName || "United States of America",
			currency: treaty?.defaultCurrency || "USD",
			dividendArticle: treaty?.dividendArticle || "Article 10",
			reliefArticle: treaty?.reliefArticle || "Article 25",
		};
	}

	/**
	 * Backwards-compatible Table A3 + Form 67 report generator with multi-country
	 * DTAA lookup and optional Rule 115 per-event FX rates.
	 */
	generateReport(input: ScheduleFaInput): ScheduleFaReport {
		const rate = input.sbiTtBuyingRate || 85.0;
		const slabRate = (input.indianTaxSlabRatePercent || 30) / 100;
		const cy = input.calendarYear || new Date().getFullYear() - 1;
		const ay = `${cy + 1}-${(cy + 2).toString().slice(-2)}`;

		const tableA3Rows: ScheduleFaTableA3Row[] = [];
		let totalInitialInr = 0;
		let totalPeakInr = 0;
		let totalClosingInr = 0;
		let totalDividendInr = 0;
		let totalForeignTaxInr = 0;
		const distinctTreaties = new Set<string>();

		for (const h of input.holdings) {
			const country = this.resolveCountry(
				h.countryIsoCode,
				h.countryCode,
				h.countryName,
			);
			distinctTreaties.add(
				`${country.countryName} (${country.dividendArticle} / ${country.reliefArticle})`,
			);

			const acqFx = h.acquisitionFxRate ?? rate;
			const peakFx = h.peakFxRate ?? rate;
			const closeFx = h.closingFxRate ?? rate;
			const divFx = h.dividendFxRate ?? rate;
			const saleFx = h.saleFxRate ?? rate;

			const initialInr = Math.round(h.initialCostUsd * acqFx);
			const peakInr = Math.round(h.peakValueUsd * peakFx);
			const closingInr = Math.round(h.closingValueUsd * closeFx);
			const divInr = Math.round(h.grossDividendsUsd * divFx);
			const taxInr = Math.round(h.usWithholdingTaxUsd * divFx);
			const saleInr = Math.round((h.grossSaleProceedsUsd || 0) * saleFx);

			totalInitialInr += initialInr;
			totalPeakInr += peakInr;
			totalClosingInr += closingInr;
			totalDividendInr += divInr;
			totalForeignTaxInr += taxInr;

			tableA3Rows.push({
				countryName: country.countryName,
				countryCode: country.countryCode,
				countryIsoCode: country.countryIsoCode,
				currency: h.currency || country.currency,
				nameOfEntity: h.companyName,
				zipCode: h.zipCode || "N/A",
				initialValueInr: initialInr,
				peakValueInr: peakInr,
				closingValueInr: closingInr,
				grossAmountPaidCreditedInr: divInr,
				grossProceedsSaleRedemptionInr: saleInr,
				fxRatesApplied: {
					acquisition: acqFx,
					peak: peakFx,
					closing: closeFx,
					dividend: divFx,
					sale: saleFx,
				},
			});
		}

		const indianTaxOnForeignIncome = Math.round(totalDividendInr * slabRate);
		const eligibleFtc = Math.min(totalForeignTaxInr, indianTaxOnForeignIncome);

		const articleDtaa =
			distinctTreaties.size > 0
				? Array.from(distinctTreaties).join("; ")
				: "Article 10 (Dividends) & Article 25 (Relief from Double Taxation) of applicable DTAA";

		return {
			calendarYear: cy,
			assessmentYear: ay,
			engineVersion: this.engineVersion,
			calculationTimestamp: new Date().toISOString(),
			sbiTtBuyingRate: rate,
			summary: {
				totalInitialValueInr: totalInitialInr,
				totalPeakValueInr: totalPeakInr,
				totalClosingValueInr: totalClosingInr,
				totalGrossDividendInr: totalDividendInr,
				totalForeignTaxPaidInr: totalForeignTaxInr,
				totalEligibleFtcInr: eligibleFtc,
			},
			tableA3Rows,
			form67Draft: {
				foreignIncomeInr: totalDividendInr,
				usTaxPaidInr: totalForeignTaxInr,
				indianTaxPayableInr: indianTaxOnForeignIncome,
				eligibleForeignTaxCreditInr: eligibleFtc,
				articleDtaa,
				ruleApplicable:
					"Rule 128 of Income-tax Rules, 1962 (Form 67 mandatory before filing ITR)",
			},
			statutoryWarning: STATUTORY_WARNING,
		};
	}

	/**
	 * Generates full multi-country Schedule FA Tables A1–G with Rule 115 FX rates
	 * and CBDT ITR-2/ITR-3 offline utility compatible JSON payload.
	 */
	generateFullScheduleFaReport(
		input: FullScheduleFaInput,
	): FullScheduleFaReport {
		const base = this.generateReport(input);
		const fallbackFx = input.sbiTtBuyingRate || 85.0;
		const slabRate = (input.indianTaxSlabRatePercent || 30) / 100;

		const mapGeneric = (
			countryIso: string,
			institutionOrEntity: string,
			accountOrRefNumber: string,
			zipCode: string | undefined,
			currency: string | undefined,
			fx: number | undefined,
			opening: number,
			peak: number,
			closing: number,
			income: number,
			proceeds: number,
			dateOpenedOrAcquired?: string,
			nature?: string,
		): ScheduleFaGenericRow => {
			const c = this.resolveCountry(countryIso);
			const effFx = fx ?? fallbackFx;
			return {
				countryName: c.countryName,
				countryCode: c.countryCode,
				countryIsoCode: c.countryIsoCode,
				currency: currency || c.currency,
				institutionOrEntity,
				accountOrRefNumber,
				zipCode: zipCode || "N/A",
				openingOrInitialValueInr: Math.round(opening * effFx),
				peakBalanceOrValueInr: Math.round(peak * effFx),
				closingBalanceOrValueInr: Math.round(closing * effFx),
				grossIncomeOrInterestInr: Math.round(income * effFx),
				grossProceedsInr: Math.round(proceeds * effFx),
				dateOpenedOrAcquired,
				nature,
			};
		};

		const A1 = (input.tableA1Accounts || []).map((a) =>
			mapGeneric(
				a.countryIsoCode,
				a.bankName,
				a.accountNumber,
				a.zipCode,
				a.currency,
				a.fxRate,
				0,
				a.peakBalanceFc,
				a.closingBalanceFc,
				a.grossInterestFc,
				0,
				a.dateOpened,
				"DEPOSITORY",
			),
		);
		const A2 = (input.tableA2Accounts || []).map((a) =>
			mapGeneric(
				a.countryIsoCode,
				a.institutionName,
				a.accountNumber,
				a.zipCode,
				a.currency,
				a.fxRate,
				0,
				a.peakBalanceFc,
				a.closingBalanceFc,
				a.grossPaidCreditedFc,
				0,
				a.dateOpened,
				"CUSTODIAL",
			),
		);
		const A3 = base.tableA3Rows;
		const A4 = (input.tableA4Insurance || []).map((a) =>
			mapGeneric(
				a.countryIsoCode,
				a.insurerName,
				a.policyNumber,
				undefined,
				a.currency,
				a.fxRate,
				a.totalGrossPaidFc,
				a.cashValueFc,
				a.cashValueFc,
				0,
				0,
				a.dateOfContract,
				"INSURANCE_ANNUITY",
			),
		);
		const B = (input.tableBFinancialInterest || []).map((b) =>
			mapGeneric(
				b.countryIsoCode,
				b.entityName,
				b.natureOfEntity,
				undefined,
				b.currency,
				b.fxRate,
				b.totalInvestmentFc,
				b.totalInvestmentFc,
				b.totalInvestmentFc,
				b.incomeAccruedFc,
				0,
				b.dateAcquired,
				b.natureOfEntity,
			),
		);
		const C = (input.tableCImmovableProperty || []).map((c) =>
			mapGeneric(
				c.countryIsoCode,
				c.propertyAddress,
				"IMMOVABLE_PROPERTY",
				c.zipCode,
				c.currency,
				c.fxRate,
				c.totalInvestmentFc,
				c.totalInvestmentFc,
				c.totalInvestmentFc,
				c.incomeDerivedFc,
				0,
				c.dateAcquired,
				"REAL_ESTATE",
			),
		);
		const D = (input.tableDOtherCapitalAssets || []).map((d) =>
			mapGeneric(
				d.countryIsoCode,
				d.natureOfAsset,
				"OTHER_ASSET",
				undefined,
				d.currency,
				d.fxRate,
				d.totalInvestmentFc,
				d.totalInvestmentFc,
				d.totalInvestmentFc,
				d.incomeDerivedFc,
				0,
				d.dateAcquired,
				d.natureOfAsset,
			),
		);
		const E = (input.tableESigningAuthority || []).map((e) =>
			mapGeneric(
				e.countryIsoCode,
				e.institutionName,
				e.accountNumber,
				undefined,
				undefined,
				e.fxRate,
				0,
				e.peakBalanceFc,
				0,
				0,
				0,
				undefined,
				`SIGNING_AUTH:${e.accountHolderName}`,
			),
		);
		const F = (input.tableFTrusts || []).map((f) =>
			mapGeneric(
				f.countryIsoCode,
				f.trustName,
				f.role,
				undefined,
				f.currency,
				f.fxRate,
				0,
				0,
				0,
				f.incomeDerivedFc,
				0,
				f.dateCreated,
				f.role,
			),
		);
		const G = (input.tableGOtherIncome || []).map((g) =>
			mapGeneric(
				g.countryIsoCode,
				g.sourceName,
				g.natureOfIncome,
				undefined,
				g.currency,
				g.fxRate,
				0,
				0,
				0,
				g.incomeAmountFc,
				0,
				undefined,
				g.natureOfIncome,
			),
		);

		const extraTaxPaid = (input.tableGOtherIncome || []).reduce(
			(sum, g) => sum + Math.round(g.foreignTaxPaidFc * (g.fxRate ?? fallbackFx)),
			0,
		);
		const allGeneric = [...A1, ...A2, ...A4, ...B, ...C, ...D, ...E, ...F, ...G];

		const totalInitialValueInr =
			base.summary.totalInitialValueInr +
			allGeneric.reduce((s, r) => s + r.openingOrInitialValueInr, 0);
		const totalPeakValueInr =
			base.summary.totalPeakValueInr +
			allGeneric.reduce((s, r) => s + r.peakBalanceOrValueInr, 0);
		const totalClosingValueInr =
			base.summary.totalClosingValueInr +
			allGeneric.reduce((s, r) => s + r.closingBalanceOrValueInr, 0);
		const totalForeignIncomeInr =
			base.summary.totalGrossDividendInr +
			allGeneric.reduce((s, r) => s + r.grossIncomeOrInterestInr, 0);
		const totalForeignTaxPaidInr =
			base.summary.totalForeignTaxPaidInr + extraTaxPaid;
		const indianTaxOnIncome = Math.round(totalForeignIncomeInr * slabRate);
		const totalEligibleFtcInr = Math.min(
			totalForeignTaxPaidInr,
			indianTaxOnIncome,
		);

		// CBDT ITR-2/ITR-3 offline utility compatible ScheduleFA fragment
		const itdScheduleFaJson = {
			ScheduleFA: {
				AssessmentYear: base.assessmentYear,
				CalendarYear: base.calendarYear,
				EngineVersion: `${this.engineVersion}/${CA_INTL_TAX_ENGINE_VERSION}`,
				DetailsForiegnBank: A1.map((r) => ({
					CountryName: r.countryName,
					CountryCodeExcludingIndia: r.countryCode,
					Bankname: r.institutionOrEntity,
					AccountNumber: r.accountOrRefNumber,
					ZipCode: r.zipCode,
					PeakBalanceDuringPeriod: r.peakBalanceOrValueInr,
					ClosingBalance: r.closingBalanceOrValueInr,
					GrossInterestPaid: r.grossIncomeOrInterestInr,
				})),
				DetailsOfCustodialAccount: A2.map((r) => ({
					CountryName: r.countryName,
					CountryCodeExcludingIndia: r.countryCode,
					NameOfFinancialInstitution: r.institutionOrEntity,
					AccountNumber: r.accountOrRefNumber,
					ZipCode: r.zipCode,
					PeakBalanceDuringPeriod: r.peakBalanceOrValueInr,
					ClosingBalance: r.closingBalanceOrValueInr,
					GrossAmountPaidCredited: r.grossIncomeOrInterestInr,
				})),
				DetailsOfForeignEquityDebtInterest: A3.map((r) => ({
					CountryName: r.countryName,
					CountryCodeExcludingIndia: r.countryCode,
					NameOfEntity: r.nameOfEntity,
					ZipCode: r.zipCode,
					InitialValOfInvstmnt: r.initialValueInr,
					PeakBalanceDuringPeriod: r.peakValueInr,
					ClosingBalance: r.closingValueInr,
					TotGrossAmtPaidCredited: r.grossAmountPaidCreditedInr,
					TotGrossProceeds: r.grossProceedsSaleRedemptionInr,
				})),
				DetailsOfImmovableProperty: C.map((r) => ({
					CountryName: r.countryName,
					CountryCodeExcludingIndia: r.countryCode,
					AddressOfProperty: r.institutionOrEntity,
					ZipCode: r.zipCode,
					TotalInvestment: r.openingOrInitialValueInr,
					IncomeDerived: r.grossIncomeOrInterestInr,
				})),
				DetailsOfTrusts: F.map((r) => ({
					CountryName: r.countryName,
					CountryCodeExcludingIndia: r.countryCode,
					NameOfTrust: r.institutionOrEntity,
					Role: r.nature,
					IncomeDerived: r.grossIncomeOrInterestInr,
				})),
				OtherForeignIncome: G.map((r) => ({
					CountryName: r.countryName,
					CountryCodeExcludingIndia: r.countryCode,
					SourceName: r.institutionOrEntity,
					NatureOfIncome: r.nature,
					IncomeAmount: r.grossIncomeOrInterestInr,
				})),
			},
		};

		return {
			calendarYear: base.calendarYear,
			assessmentYear: base.assessmentYear,
			engine_version: this.engineVersion,
			calculation_timestamp: new Date().toISOString(),
			sbiTtBuyingRate: fallbackFx,
			summary: {
				totalInitialValueInr,
				totalPeakValueInr,
				totalClosingValueInr,
				totalForeignIncomeInr,
				totalForeignTaxPaidInr,
				totalEligibleFtcInr,
				tableCounts: {
					A1: A1.length,
					A2: A2.length,
					A3: A3.length,
					A4: A4.length,
					B: B.length,
					C: C.length,
					D: D.length,
					E: E.length,
					F: F.length,
					G: G.length,
				},
			},
			tables: { A1, A2, A3, A4, B, C, D, E, F, G },
			form67Draft: {
				foreignIncomeInr: totalForeignIncomeInr,
				usTaxPaidInr: totalForeignTaxPaidInr,
				indianTaxPayableInr: indianTaxOnIncome,
				eligibleForeignTaxCreditInr: totalEligibleFtcInr,
				articleDtaa: base.form67Draft.articleDtaa,
				ruleApplicable: base.form67Draft.ruleApplicable,
			},
			itdScheduleFaJson,
			statutoryWarning: STATUTORY_WARNING,
		};
	}
}

export const caScheduleFaService = new CAScheduleFaService();
