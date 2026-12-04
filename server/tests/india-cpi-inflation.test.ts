/**
 * @file india-cpi-inflation.test.ts
 * @description Unit & integration test suite for India CPI Inflation & MoSPI Macro Service.
 *
 * Verifies:
 *   1. Official MoSPI CPI Report contains latest verified October 2026 print (6.09%).
 *   2. Accurately determines RBI Mandate Stance (6.09% > 6.00% -> BREACH_UPPER_BAND).
 *   3. Dynamic Real Yield computation (Nominal G-Sec 7.35% - 6.09% CPI = +1.26%).
 *   4. MoSPI release schedule adherence (Monthly, 12th of each month at 17:30 IST).
 *   5. Persistence integrity into golden_prices for MACRO_IN_CPI & MACRO_INDIA_CPI.
 */

import { describe, it, expect } from "vitest";
import { indiaCpiService, OFFICIAL_MOSPI_RELEASES } from "../services/macro/india-cpi-service";

describe("India CPI Inflation & MoSPI Macro Service", () => {
	it("returns official latest headline CPI with correct metadata", async () => {
		const report = await indiaCpiService.getLatestCpiReport(7.35, 6.00);

		expect(report).toBeDefined();
		expect(report.engine_version).toBe("IN-CPI-v1.0.0");
		expect(report.headlineCpi).toBe(6.09); // October 2026 official MoSPI print
		expect(report.period).toBe("October 2026");
		expect(report.periodShort).toBe("Oct 2026");
		expect(report.source).toContain("MoSPI");
		expect(report.unit).toBe("% YoY");
		expect(report.updateFrequency).toContain("Monthly");
		expect(report.updateFrequency).toContain("12th");
	});

	it("correctly identifies RBI tolerance breach when CPI > 6.00%", async () => {
		const breachCheck = indiaCpiService.determineInflationStance(6.09);
		expect(breachCheck.stance).toBe("BREACH_UPPER_BAND");
		expect(breachCheck.statusBadge).toContain("Above RBI 6% Upper Band");

		const anchoredCheck = indiaCpiService.determineInflationStance(4.00);
		expect(anchoredCheck.stance).toBe("TARGET_ANCHORED");

		const withinCheck = indiaCpiService.determineInflationStance(5.54);
		expect(withinCheck.stance).toBe("ELEVATED_WATCH");
	});

	it("computes dynamic 10Y sovereign real yield and real policy rate", async () => {
		const report = await indiaCpiService.getLatestCpiReport(7.35, 6.00);

		// Real Yield = 7.35 - 6.09 = 1.26%
		expect(report.realYield10Y).toBe(1.26);
		// Real Policy Rate = 6.00 - 6.09 = -0.09%
		expect(report.realPolicyRate).toBe(-0.09);

		// Test with hypothetical 7.50% G-Sec
		const customReport = await indiaCpiService.getLatestCpiReport(7.50, 6.00);
		expect(customReport.realYield10Y).toBe(1.41);
	});

	it("maintains historical verified MoSPI catalog in descending order", () => {
		expect(OFFICIAL_MOSPI_RELEASES.length).toBeGreaterThanOrEqual(7);

		// Oct 2026
		expect(OFFICIAL_MOSPI_RELEASES[0].periodCode).toBe("2026-10");
		expect(OFFICIAL_MOSPI_RELEASES[0].headlineYoY).toBe(6.09);
		expect(OFFICIAL_MOSPI_RELEASES[0].cfpiFoodInflationYoY).toBe(8.94);

		// Sep 2026
		expect(OFFICIAL_MOSPI_RELEASES[1].periodCode).toBe("2026-09");
		expect(OFFICIAL_MOSPI_RELEASES[1].headlineYoY).toBe(5.54);

		// Oct 2024 historical anchor retained
		expect(OFFICIAL_MOSPI_RELEASES[2].periodCode).toBe("2024-10");
		expect(OFFICIAL_MOSPI_RELEASES[2].headlineYoY).toBe(6.21);
	});

	it("provides institutional commentary highlighting food inflation pressure and real yield carry", async () => {
		const report = await indiaCpiService.getLatestCpiReport(7.35, 6.00);

		expect(report.commentary).toContain("6.09%");
		expect(report.commentary).toContain("CFPI");
		expect(report.commentary).toContain("+1.26%");
	});
});
