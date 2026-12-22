/**
 * @file ca-wave3-international.test.ts
 * @description Wave 3 verification tests for International & Cross-Border Institutional Desk:
 * 1. 15-country DTAA / MLI treaty lookup
 * 2. Multi-country Schedule FA (Tables A1–G) with Rule 115 FX rates & ITD JSON export
 * 3. Transfer Pricing (Form 3CEB / 3CEAA / CbCR) & OECD Pillar Two GloBE 15% top-up
 * 4. Multi-currency INR / USD summary conversion
 */

import { describe, it, expect } from "vitest";
import {
	DTAA_TREATY_MATRIX,
	lookupDtaaTreaty,
	screenTransferPricingAndBeps,
	convertMultiCurrencySummary,
} from "@shared/ca-international-tax-engine";
import { caScheduleFaService } from "../services/ca-schedule-fa-service";

describe("CA Wave 3 — Global DTAA Treaty & MLI Matrix", () => {
	it("covers 15 major jurisdictions with case-insensitive ISO/name lookup", () => {
		expect(DTAA_TREATY_MATRIX.length).toBe(15);
		expect(lookupDtaaTreaty("us")?.countryName).toBe("United States of America");
		expect(lookupDtaaTreaty("SG")?.mliCoveredTaxAgreement).toBe(true);
		expect(lookupDtaaTreaty("United Arab Emirates")?.dividendRatePercent).toBe(10);
		expect(lookupDtaaTreaty("GB")?.defaultCurrency).toBe("GBP");
		expect(lookupDtaaTreaty("Switzerland")?.mliCoveredTaxAgreement).toBe(false);
		expect(lookupDtaaTreaty("MU")?.itdCountryCode).toBe("230");
		expect(lookupDtaaTreaty("DE")?.royaltyRatePercent).toBe(10);
	});
});

describe("CA Wave 3 — Multi-Country Schedule FA (Tables A1–G) & Rule 115 FX", () => {
	it("generates multi-country Schedule FA without hardcoded US/94043 values and applies Rule 115 per-event FX rates", () => {
		const report = caScheduleFaService.generateFullScheduleFaReport({
			calendarYear: 2025,
			sbiTtBuyingRate: 85.0,
			indianTaxSlabRatePercent: 30,
			holdings: [
				{
					symbol: "AAPL",
					companyName: "Apple Inc.",
					countryIsoCode: "US",
					initialCostUsd: 1000,
					peakValueUsd: 1500,
					closingValueUsd: 1400,
					grossDividendsUsd: 100,
					usWithholdingTaxUsd: 25,
					acquisitionFxRate: 82,
					peakFxRate: 84,
					closingFxRate: 86,
					dividendFxRate: 85,
				},
				{
					symbol: "AZN",
					companyName: "AstraZeneca plc",
					countryIsoCode: "GB",
					zipCode: "CB2 0AA",
					initialCostUsd: 1000,
					peakValueUsd: 1200,
					closingValueUsd: 1100,
					grossDividendsUsd: 50,
					usWithholdingTaxUsd: 0,
					acquisitionFxRate: 105,
					peakFxRate: 108,
					closingFxRate: 109,
					dividendFxRate: 107,
				},
				{
					symbol: "D05",
					companyName: "DBS Group",
					countryIsoCode: "SG",
					initialCostUsd: 1000,
					peakValueUsd: 1100,
					closingValueUsd: 1050,
					grossDividendsUsd: 40,
					usWithholdingTaxUsd: 0,
					acquisitionFxRate: 62,
					peakFxRate: 63,
					closingFxRate: 64,
					dividendFxRate: 63,
				},
			],
			tableA1Accounts: [
				{
					countryIsoCode: "SG",
					bankName: "DBS Bank Ltd",
					accountNumber: "SG-001",
					peakBalanceFc: 5000,
					closingBalanceFc: 4000,
					grossInterestFc: 100,
					fxRate: 64,
				},
			],
			tableA2Accounts: [
				{
					countryIsoCode: "CH",
					institutionName: "UBS AG",
					accountNumber: "CH-002",
					peakBalanceFc: 2000,
					closingBalanceFc: 1800,
					grossPaidCreditedFc: 20,
					fxRate: 97,
				},
			],
			tableCImmovableProperty: [
				{
					countryIsoCode: "AE",
					propertyAddress: "Dubai Marina Apt",
					zipCode: "00000",
					totalInvestmentFc: 500000,
					incomeDerivedFc: 30000,
					fxRate: 23.5,
				},
			],
			tableFTrusts: [
				{
					countryIsoCode: "GB",
					trustName: "Family Trust UK",
					role: "BENEFICIARY",
					incomeDerivedFc: 500,
					fxRate: 109,
				},
			],
		});

		expect(report.tables.A3[0].initialValueInr).toBe(82_000);
		expect(report.tables.A3[0].peakValueInr).toBe(126_000);
		expect(report.tables.A3[0].closingValueInr).toBe(120_400);
		expect(report.tables.A3[0].zipCode).toBe("N/A"); // no hardcoded 94043
		expect(report.tables.A3[1].countryName).toBe("United Kingdom");
		expect(report.tables.A3[1].zipCode).toBe("CB2 0AA");
		expect(report.tables.A3[2].countryName).toBe("Singapore");
		expect(report.summary.tableCounts.A1).toBe(1);
		expect(report.summary.tableCounts.A2).toBe(1);
		expect(report.summary.tableCounts.C).toBe(1);
		expect(report.summary.tableCounts.F).toBe(1);

		const json = report.itdScheduleFaJson as { ScheduleFA: Record<string, unknown> };
		expect(json.ScheduleFA).toBeDefined();
		expect(json.ScheduleFA.DetailsOfForeignEquityDebtInterest).toBeDefined();
		expect(json.ScheduleFA.DetailsForiegnBank).toBeDefined();
		expect(json.ScheduleFA.DetailsOfImmovableProperty).toBeDefined();
	});
});

describe("CA Wave 3 — Transfer Pricing, BEPS & OECD Pillar Two GloBE", () => {
	it("triggers 3CEB, Master File 3CEAA Part B, CbCR 3CEAD & Pillar Two 15% top-up", () => {
		const res = screenTransferPricingAndBeps({
			financialYear: "2025-26",
			consolidatedGroupRevenueInrCr: 7200,
			consolidatedGroupRevenueEurM: 820,
			yearsMeetingEur750mInLast4: 3,
			internationalRelatedPartyTxnInrCr: 95,
			intangibleRelatedPartyTxnInrCr: 5,
			specifiedDomesticTxnInrCr: 0,
			jurisdictionEffectiveTaxRates: [
				{ country: "UAE", etrPercent: 9, globeIncomeEurM: 10 },
				{ country: "DE", etrPercent: 28, globeIncomeEurM: 50 },
			],
		});

		expect(res.form3ceb.applicable).toBe(true);
		expect(res.masterFile3ceaa.partBApplicable).toBe(true);
		expect(res.cbcr3cead.applicable).toBe(true);
		expect(res.pillarTwoGlobe.inScope).toBe(true);
		expect(res.pillarTwoGlobe.jurisdictionResults[0].topUpRatePercent).toBe(6);
		expect(res.pillarTwoGlobe.jurisdictionResults[0].estimatedTopUpTaxEurM).toBe(0.6);
		expect(res.pillarTwoGlobe.jurisdictionResults[1].belowMinimum).toBe(false);
		expect(res.pillarTwoGlobe.totalEstimatedTopUpTaxEurM).toBe(0.6);
	});
});

describe("CA Wave 3 — Multi-Currency Summary Conversion", () => {
	it("converts USD, EUR & GBP deterministically into INR and USD totals", () => {
		const res = convertMultiCurrencySummary(
			[
				{ label: "US Cash", currency: "USD", amount: 1000 },
				{ label: "EU Equity", currency: "EUR", amount: 1000 },
				{ label: "UK Cash", currency: "GBP", amount: 1000 },
			],
			{ USD: 86, EUR: 92, GBP: 108 },
		);

		expect(res.totalInr).toBe(286_000);
		expect(res.totalUsd).toBe(Number((286_000 / 86).toFixed(2)));
		expect(res.rows.length).toBe(3);
	});
});
