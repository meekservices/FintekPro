import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockSelect } = vi.hoisted(() => ({
	mockSelect: vi.fn(),
}));

vi.mock("../db", () => ({
	db: {
		select: mockSelect,
	},
}));

vi.mock("../logger", () => ({
	logger: {
		info: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
	},
}));

import {
	getNonEquityTearSheet,
	NON_EQUITY_TEARSHEET_VERSION,
} from "../services/screener/non-equity-tearsheet-service";

function makeChain(rows: any[]) {
	const chain: any = {
		from: vi.fn(() => chain),
		leftJoin: vi.fn(() => chain),
		where: vi.fn(() => chain),
		orderBy: vi.fn(() => chain),
		limit: vi.fn(() => Promise.resolve(rows)),
	};
	return chain;
}

describe("Non-Equity Institutional Tear-Sheet Service", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("builds Mutual Fund tear-sheet with look-through holdings, peers, NAV curve & deterministic quant score", async () => {
		mockSelect
			// 1. Primary mutual fund query
			.mockReturnValueOnce(
				makeChain([
					{
						id: "mf_1",
						schemeCode: "120503",
						schemeName: "Parag Parikh Flexi Cap Fund - Direct Growth",
						category: "Flexi Cap",
						fundHouse: "PPFAS Mutual Fund",
						nav: "85.42",
						returns1y: "24.5",
						returns3y: "21.8",
						returns5y: "23.1",
						expenseRatio: "0.62",
						aum: "72500",
						riskLevel: "Very High",
						alpha: "4.8",
						beta: "0.78",
						sharpeRatio: "1.42",
						sortinoRatio: "1.85",
						standardDeviation: "11.2",
						treynorRatio: "14.2",
						maxDrawdown: "-8.4",
						peRatio: "22.1",
						pbRatio: "3.9",
						portfolioTurnover: "18.5",
						crisilRating: 5,
						crisilPercentile: "96",
						planType: "direct",
						optionType: "growth",
						isinGrowth: "INF879O01027",
						isin: "INF879O01027",
						minSipAmount: "1000",
						minLumpsumAmount: "1000",
						exitLoadPercent: "2.0",
						exitLoadDays: 365,
						benchmarkIndex: "NIFTY 500 TRI",
					},
				]),
			)
			// 2. Top stock holdings
			.mockReturnValueOnce(
				makeChain([
					{
						stockSymbol: "HDFCBANK",
						stockName: "HDFC Bank Ltd",
						sector: "Financial Services",
						holdingPercentage: "8.40",
						holdingDate: "2026-11-30",
					},
					{
						stockSymbol: "COALINDIA",
						stockName: "Coal India Ltd",
						sector: "Energy",
						holdingPercentage: "6.10",
						holdingDate: "2026-11-30",
					},
				]),
			)
			// 3. NAV history (DESC)
			.mockReturnValueOnce(
				makeChain([
					{ navDate: "2026-12-03", nav: "85.42" },
					{ navDate: "2026-12-02", nav: "84.90" },
					{ navDate: "2026-12-01", nav: "84.10" },
				]),
			)
			// 4. Category peers
			.mockReturnValueOnce(
				makeChain([
					{
						schemeCode: "118989",
						schemeName: "HDFC Flexi Cap - Direct",
						returns1y: "22.0",
						returns3y: "20.1",
						expenseRatio: "0.75",
						aum: "61000",
						sharpeRatio: "1.30",
					},
				]),
			);

		const res = await getNonEquityTearSheet("120503", "mutual_fund");
		expect(res).not.toBeNull();
		expect(res?.engine_version).toBe(NON_EQUITY_TEARSHEET_VERSION);
		expect(res?.instrumentType).toBe("mutual_fund");
		expect(res?.quantScore.overall).toBeGreaterThanOrEqual(72);
		expect(res?.quantScore.label).toBe("BUY");
		expect(res?.mutualFundDetails?.topHoldings).toHaveLength(2);
		expect(res?.mutualFundDetails?.sectorAllocation[0].sector).toBe("Financial Services");
		expect(res?.mutualFundDetails?.navHistory[0].date).toBe("2026-12-01");
		expect(res?.mutualFundDetails?.categoryPeers).toHaveLength(1);
		expect(res?.advisoryGovernance.decision_support_only).toBe(true);
	});

	it("computes Bond tear-sheet duration/convexity sensitivity from curated G-Sec fallback", async () => {
		// governmentSecurities empty -> corporateBonds empty -> curated fallback
		mockSelect
			.mockReturnValueOnce(makeChain([]))
			.mockReturnValueOnce(makeChain([]));

		const res = await getNonEquityTearSheet("IN0020230085", "bond");
		expect(res).not.toBeNull();
		expect(res?.instrumentType).toBe("bond");
		expect(res?.bondDetails?.yieldSensitivity).toHaveLength(5);

		const negShock = res?.bondDetails?.yieldSensitivity.find((s) => s.shockBps === -100);
		const posShock = res?.bondDetails?.yieldSensitivity.find((s) => s.shockBps === 100);
		expect(negShock!.priceChangePct).toBeGreaterThan(0);
		expect(posShock!.priceChangePct).toBeLessThan(0);
		expect(res?.explainability.formula_applied.priceSensitivity).toContain("ModifiedDuration");
	});

	it("builds REIT/InvIT and ETF tear-sheets with SEBI FASP-AI governance envelope", async () => {
		mockSelect
			.mockReturnValueOnce(makeChain([])) // reits empty
			.mockReturnValueOnce(makeChain([])); // invits empty
		const reitRes = await getNonEquityTearSheet("EMBASSY", "reit_invit");
		expect(reitRes).not.toBeNull();
		expect(reitRes?.reitInvitDetails?.trustType).toBe("REIT");
		expect(reitRes?.advisoryGovernance.factors_considered).toContain("Distribution Yield %");

		mockSelect
			.mockReturnValueOnce(makeChain([])) // listedStocks empty
			.mockReturnValueOnce(makeChain([])); // screenerPriceHistory empty
		const etfRes = await getNonEquityTearSheet("NIFTYBEES", "etf");
		expect(etfRes).not.toBeNull();
		expect(etfRes?.etfDetails?.symbol).toBe("NIFTYBEES");
		expect(etfRes?.advisoryGovernance.decision_support_only).toBe(true);
	});
});
