import { describe, it, expect, vi, beforeEach } from "vitest";

const {
	mockSelect,
	mockInsert,
	mockUpdate,
	mockExecute,
	mockUpsertSnapshot,
	mockGetAllBSESymbols,
	mockGetNSEStockDetails,
	mockGetBSEStockDetails,
} = vi.hoisted(() => ({
	mockSelect: vi.fn(),
	mockInsert: vi.fn(),
	mockUpdate: vi.fn(),
	mockExecute: vi.fn(),
	mockUpsertSnapshot: vi.fn(),
	mockGetAllBSESymbols: vi.fn(),
	mockGetNSEStockDetails: vi.fn(),
	mockGetBSEStockDetails: vi.fn(),
}));

vi.mock("../db", () => ({
	db: {
		select: mockSelect,
		selectDistinct: mockSelect,
		insert: mockInsert,
		update: mockUpdate,
		execute: mockExecute,
	},
}));

vi.mock("../services/screener/screener-master-snapshot-service", () => ({
	screenerMasterSnapshotService: {
		upsertSnapshot: mockUpsertSnapshot,
	},
}));

vi.mock("../logger", () => ({
	logger: {
		info: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
	},
}));

import { exchangeStockService } from "../services/exchange-stock-service";
import { queryScreener } from "../services/screener/screener-query-engine";

function makeSelectChain(rows: any[]) {
	const chain: any = {
		from: vi.fn(() => chain),
		leftJoin: vi.fn(() => chain),
		where: vi.fn(() => chain),
		orderBy: vi.fn(() => chain),
		limit: vi.fn(() => chain),
		offset: vi.fn(() => Promise.resolve(rows)),
		then: (resolve: any) => Promise.resolve(rows).then(resolve),
	};
	return chain;
}

describe("BSE-Only Screener Resolution & NSE Listed-on-BSE Handling", () => {
	beforeEach(() => {
		vi.restoreAllMocks();
		vi.clearAllMocks();
		mockUpsertSnapshot.mockResolvedValue({ symbol: "NSE", success: true });
		mockExecute.mockResolvedValue({ rows: [] });
		mockInsert.mockReturnValue({ values: vi.fn().mockResolvedValue(undefined) });
		mockUpdate.mockReturnValue({ set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }) });
	});

	it("lookupAndAddStock resolves graduated National Stock Exchange (NSE) listed on BSE with exchange='BSE'", async () => {
		vi.spyOn(exchangeStockService, "getNSEStockDetails").mockImplementation(mockGetNSEStockDetails);
		vi.spyOn(exchangeStockService, "getAllBSESymbols").mockImplementation(mockGetAllBSESymbols);
		vi.spyOn(exchangeStockService, "getBSEStockDetails").mockImplementation(mockGetBSEStockDetails);

		mockGetNSEStockDetails.mockResolvedValue(null);
		mockGetAllBSESymbols.mockResolvedValue([]);
		mockGetBSEStockDetails.mockResolvedValue(null);

		// unlisted_companies price lookup
		mockExecute
			.mockResolvedValueOnce({
				rows: [
					{
						sector: "Financial Services",
						industry: "Stock Exchanges",
						published_buy_price: "1750",
						published_sell_price: "1850",
						total_shares: "2475000000",
					},
				],
			})
			.mockResolvedValueOnce({ rows: [] });

		// existing listedStocks check -> empty
		mockSelect.mockReturnValueOnce(makeSelectChain([]));

		const insertedValues: any[] = [];
		mockInsert.mockReturnValueOnce({
			values: vi.fn((vals: any) => {
				insertedValues.push(vals);
				return Promise.resolve(undefined);
			}),
		});

		const res = await exchangeStockService.lookupAndAddStock("NSE");
		expect(res.found).toBe(true);
		expect(res.stock?.symbol).toBe("NSE");
		expect(res.stock?.exchange).toBe("BSE");
		expect(res.stock?.isin).toBe("INE524B01027");
		expect(insertedValues[0]?.exchange).toBe("BSE");
		expect(mockUpsertSnapshot).toHaveBeenCalledWith("NSE");
	});

	it("lookupAndAddStock resolves <=8-char BSE-only scrip codes via BSE catalogue even when NSE returns null", async () => {
		vi.spyOn(exchangeStockService, "getNSEStockDetails").mockResolvedValue(null);
		vi.spyOn(exchangeStockService, "getAllBSESymbols").mockResolvedValue([
			{
				symbol: "BSEONLYCO",
				bseCode: "544999",
				companyName: "BSE Exclusive Infra Ltd",
				isin: "INE999Z01011",
				industry: "Infrastructure",
			},
		]);
		vi.spyOn(exchangeStockService, "getBSEStockDetails").mockResolvedValue({
			symbol: "BSEONLYCO",
			companyName: "BSE Exclusive Infra Ltd",
			exchange: "BSE",
			bseCode: "544999",
			currentPrice: 245.5,
		});

		mockSelect.mockReturnValueOnce(makeSelectChain([]));
		const insertedValues: any[] = [];
		mockInsert.mockReturnValueOnce({
			values: vi.fn((vals: any) => {
				insertedValues.push(vals);
				return Promise.resolve(undefined);
			}),
		});

		const res = await exchangeStockService.lookupAndAddStock("544999");
		expect(res.found).toBe(true);
		expect(res.stock?.symbol).toBe("BSEONLYCO");
		expect(res.stock?.exchange).toBe("BSE");
		expect(res.stock?.bseCode).toBe("544999");
		expect(insertedValues[0]?.exchange).toBe("BSE");
		expect(insertedValues[0]?.isPublished).toBe(true);
	});

	it("queryScreener falls back to listed_stocks when snapshot returns 0 rows for a BSE-only search", async () => {
		// 1. queryScreenerFromMaster queries (count, rows, sectors, industries, marketCaps) -> 0 total
		mockSelect
			.mockReturnValueOnce(makeSelectChain([{ count: 0 }]))
			.mockReturnValueOnce(makeSelectChain([]))
			.mockReturnValueOnce(makeSelectChain([]))
			.mockReturnValueOnce(makeSelectChain([]))
			.mockReturnValueOnce(makeSelectChain([]))
			// 2. Fallback queryScreener on listed_stocks (rows, count, sectors, industries, marketCaps)
			.mockReturnValueOnce(
				makeSelectChain([
					{
						symbol: "NSE",
						companyName: "National Stock Exchange of India Limited",
						sector: "Financial Services",
						industry: "Stock Exchanges",
						exchange: "BSE",
						currentPrice: "1850.00",
						marketCapValue: "457875.00",
						marketCapCategory: "Large Cap",
						peRatio: "44.0",
						forwardPe: null,
						pegRatio: null,
						pbRatio: "14.5",
						roe: "0.33",
						roce: "0.42",
						debtToEquity: "0.0",
						dividendYield: "0.01",
						eps: "42.0",
						netProfitMargin: "0.62",
						roic: null,
						evToEbitda: null,
						evToSales: null,
						enterpriseValue: null,
						freeCashFlow: null,
						pfcfRatio: null,
						earningsYield: null,
						freeCashFlowYield: null,
						grahamNumber: null,
						grahamUpside: null,
						operatingMargin: "0.68",
						grossMargin: null,
						fcfMargin: null,
						netDebtToEbitda: null,
						interestCoverage: null,
						incomeQuality: null,
						daysSalesOutstanding: null,
						daysPayablesOutstanding: null,
						daysInventoryOnHand: null,
						revenue: null,
						return1Y: null,
						return3Y: null,
						weekHigh52: "1900",
						weekLow52: "1600",
						averageVolume: null,
						volume: null,
						dayChangePercent: "0.0",
					},
				]),
			)
			.mockReturnValueOnce(makeSelectChain([{ count: 1 }]))
			.mockReturnValueOnce(makeSelectChain([{ value: "Financial Services" }]))
			.mockReturnValueOnce(makeSelectChain([{ value: "Stock Exchanges" }]))
			.mockReturnValueOnce(makeSelectChain([{ value: "Large Cap" }]));

		const res = await queryScreener({ search: "NSE", page: 1, limit: 25 });
		expect(res.total).toBe(1);
		expect(res.stocks).toHaveLength(1);
		expect(res.stocks[0].symbol).toBe("NSE");
		expect(res.stocks[0].exchange).toBe("BSE");
	});
});
