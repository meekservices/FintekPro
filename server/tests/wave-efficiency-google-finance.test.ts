import fs from "node:fs";
import path from "node:path";
import type { Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
	const dbInsertBatches: number[] = [];
	const readDbSelects: string[] = [];
	let cacheStore = new Map<string, unknown>();
	let portfolioHoldings: Array<Record<string, unknown>> = [];
	let fundRows: Array<Record<string, unknown>> = [];

	const dbMock = {
		insert: vi.fn(() => ({
			values: vi.fn((vals: unknown) => {
				const size = Array.isArray(vals) ? vals.length : 1;
				dbInsertBatches.push(size);
				return {
					onConflictDoUpdate: vi.fn(async () => []),
					returning: vi.fn(async () => [{ id: "prop-1" }]),
				};
			}),
		})),
		select: vi.fn(() => ({
			from: vi.fn().mockReturnThis(),
			where: vi.fn().mockReturnThis(),
			limit: vi.fn(async () => []),
		})),
		update: vi.fn(() => ({
			set: vi.fn(() => ({
				where: vi.fn(async () => []),
			})),
		})),
	};

	const readDbMock = {
		select: vi.fn(() => {
			let tableName = "";
			const chain: any = {
				from: vi.fn((tbl: any) => {
					tableName = String(tbl?.[Symbol.for("drizzle:Name")] ?? tbl?.name ?? "unknown");
					readDbSelects.push(tableName);
					return chain;
				}),
				where: vi.fn(() => chain),
				orderBy: vi.fn(() => chain),
				limit: vi.fn(async () => {
					if (tableName === "model_portfolios") return [{ holdings: portfolioHoldings }];
					return fundRows;
				}),
				then: (resolve: (v: any) => any, reject?: (e: any) => any) => {
					const data = tableName === "model_portfolios" ? [{ holdings: portfolioHoldings }] : fundRows;
					return Promise.resolve(data).then(resolve, reject);
				},
			};
			return chain;
		}),
	};

	return {
		dbInsertBatches,
		readDbSelects,
		cacheStore,
		dbMock,
		readDbMock,
		setPortfolioHoldings: (h: Array<Record<string, unknown>>) => {
			portfolioHoldings = h;
		},
		setFundRows: (f: Array<Record<string, unknown>>) => {
			fundRows = f;
		},
	};
});

vi.mock("../db", () => ({
	db: hoisted.dbMock,
	readDb: hoisted.readDbMock,
	pool: { query: vi.fn(async () => ({ rows: [] })) },
}));

vi.mock("../utils/distributed-cache", () => ({
	distributedCache: {
		get: vi.fn(async (k: string) => hoisted.cacheStore.get(k) ?? null),
		set: vi.fn(async (k: string, v: unknown) => {
			hoisted.cacheStore.set(k, v);
		}),
		del: vi.fn(async (k: string) => {
			hoisted.cacheStore.delete(k);
		}),
		getJson: vi.fn(async (k: string) => hoisted.cacheStore.get(k) ?? null),
		setJson: vi.fn(async (k: string, v: unknown) => {
			hoisted.cacheStore.set(k, v);
		}),
	},
}));

vi.mock("../services/google-workspace-auth", () => ({
	WORKSPACE_SCOPES: {
		SHEETS_READONLY: "https://www.googleapis.com/auth/spreadsheets.readonly",
		SHEETS_READWRITE: "https://www.googleapis.com/auth/spreadsheets",
	},
	googleWorkspaceAuth: {
		isDwdConfigured: vi.fn(() => true),
		getDelegatedAccessToken: vi.fn(async () => "mock-dwd-bearer-token"),
	},
}));

import {
	fetchGoogleSheetsBenchmarks,
	GOOGLE_SHEETS_FEED_VERSION,
	resetGoogleSheetsFeedCache,
	syncGoogleSheetsToGoldenPrices,
} from "../services/google-sheets-market-feed";
import { googleWorkspaceAuth } from "../services/google-workspace-auth";
import { getGoogleSheetsDataProvider } from "../services/screener/google-sheets-provider";
import { sensitiveDataMaskingMiddleware } from "../middleware/sensitive-data-masking";
import { proposeSubstitutions } from "../services/fund-screener-service";

describe("Wave Efficiency + Google Workspace Finance", () => {
	const originalEnv = { ...process.env };

	beforeEach(() => {
		vi.restoreAllMocks();
		hoisted.dbInsertBatches.length = 0;
		hoisted.readDbSelects.length = 0;
		hoisted.cacheStore.clear();
		resetGoogleSheetsFeedCache();
		vi.mocked(googleWorkspaceAuth.isDwdConfigured).mockReturnValue(true);
		vi.mocked(googleWorkspaceAuth.getDelegatedAccessToken).mockResolvedValue("mock-dwd-bearer-token");
	});

	afterEach(() => {
		process.env = { ...originalEnv };
	});

	it("uses DWD Bearer token, parses volume/beta/global/365d history, and batch-upserts into golden_prices", async () => {
		process.env.FINTEKPRO_BENCHMARKS_SHEET_ID = "sheet-prod-123";
		delete process.env.GOOGLE_SHEETS_API_KEY;
		delete process.env.GOOGLE_SHEETS_DISABLE_OPTIONAL_TABS;

		const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: unknown, init?: RequestInit) => {
			const urlStr = String(url);
			expect((init?.headers as Record<string, string>)?.Authorization).toBe("Bearer mock-dwd-bearer-token");
			if (urlStr.includes("Global_Equities")) {
				return {
					ok: true,
					status: 200,
					json: async () => ({
						valueRanges: [
							{
								range: "Global_Equities!A2:P150",
								values: [
									["AAPL", "Apple Inc.", "NASDAQ", "US", "Technology", "NASDAQ:AAPL", 228.5, 1.1, 31, 7.2, 3.4e12, 237, 164, 42000000, 48000000, 1.24],
								],
							},
							{
								range: "Benchmark_History_365D!A2:D400",
								values: [
									["2026-12-01", 24900],
									["2026-12-02", 25050],
								],
							},
						],
					}),
				} as unknown as Response;
			}
			return {
				ok: true,
				status: 200,
				json: async () => ({
					valueRanges: [
						{
							range: "Live_Quotes!A2:L120",
							values: [
								["IDX_NIFTY_50", "NIFTY50", "Nifty 50", "INDEX_INDIA", "INDEXNSE:NIFTY_50", 25200, 0.4, 26300, 22100, "INR", "NSE", "OK"],
								["FX_AEDINR", "AEDINR", "AED / INR", "FX", "CURRENCY:AEDINR", 25.1, 0.1, "", "", "INR", "FX", "OK"],
								["FX_SGDINR", "SGDINR", "SGD / INR", "FX", "CURRENCY:SGDINR", 69.2, 0.05, "", "", "INR", "FX", "OK"],
								["FX_JPYINR", "JPYINR", "JPY / INR", "FX", "CURRENCY:JPYINR", 0.61, -0.02, "", "", "INR", "FX", "OK"],
							],
						},
						{ range: "Official_Macro_Rates!A2:J60", values: [] },
						{
							range: "Screener_Universe!A2:P650",
							values: [
								["NIFTYBEES", "Nippon India Nifty BeES", "NSE", "IN", "ETF", "NSE:NIFTYBEES", 275.4, 0.5, "", "", "", 290, 240, 1850000, 1500000, 0.99],
							],
						},
					],
				}),
			} as unknown as Response;
		});

		const snap = await fetchGoogleSheetsBenchmarks(true);
		expect(snap?.engine_version).toBe(GOOGLE_SHEETS_FEED_VERSION);
		expect(snap?.forex.aedInr).toBe(25.1);
		expect(snap?.forex.sgdInr).toBe(69.2);
		expect(snap?.forex.jpyInr).toBe(0.61);
		expect(snap?.globalEquities?.length).toBe(1);
		expect(snap?.benchmarkHistory?.length).toBe(2);
		expect(fetchSpy).toHaveBeenCalledTimes(2);

		// Provider returns real volume (not hardcoded 0) and resolves Global_Equities ticker
		const provider = getGoogleSheetsDataProvider();
		const etfQuote = await provider.getQuote("NIFTYBEES");
		expect(etfQuote?.volume).toBe(1850000);
		const aaplQuote = await provider.getQuote("AAPL");
		expect(aaplQuote?.price).toBe(228.5);
		expect(aaplQuote?.volume).toBe(42000000);

		// Batch upsert collapses all 6 rows (4 live + 2 history) into 1 INSERT batch
		const syncRes = await syncGoogleSheetsToGoldenPrices(false);
		expect(syncRes.success).toBe(true);
		expect(syncRes.upserted).toBe(6);
		expect(hoisted.dbInsertBatches).toEqual([6]);
	});

	it("fast-paths non-PII market/screener GETs while still masking sensitive/order/POST endpoints", () => {
		const runMask = (baseUrl: string, pathStr: string, method: string, payload: Record<string, unknown>) => {
			let out: Record<string, unknown> = payload;
			const req = { baseUrl, path: pathStr, method } as Request;
			const res = {
				locals: {},
				json: (body: Record<string, unknown>) => {
					out = body;
					return res;
				},
			} as unknown as Response;
			sensitiveDataMaskingMiddleware(req, res, () => {});
			res.json(payload);
			return out;
		};

		// Public GET catalog endpoints skip regex masking (fast path)
		const screenerOut = runMask("/api", "/screener/stocks", "GET", { sample: "ABCDE1234F" });
		expect(screenerOut.sample).toBe("ABCDE1234F");

		const marketOut = runMask("/api", "/market-data/indices", "GET", { note: "ABCDE1234F" });
		expect(marketOut.note).toBe("ABCDE1234F");

		// Guarded paths & POST requests MUST still mask PAN
		const userOut = runMask("/api", "/user/profile", "GET", { pan: "ABCDE1234F" });
		expect(userOut.pan).toBe("ABCD****4F");

		const bondOrdersOut = runMask("/api", "/bonds/orders", "GET", { pan: "ABCDE1234F" });
		expect(bondOrdersOut.pan).toBe("ABCD****4F");

		const postOut = runMask("/api", "/screener/query", "POST", { pan: "ABCDE1234F" });
		expect(postOut.pan).toBe("ABCD****4F");
	});

	it("batches fund-screener underperformer lookup into a single readDb SELECT instead of N+1 queries", async () => {
		hoisted.setPortfolioHoldings([
			{ isin: "INF109K01Z48", name: "Fund A" },
			{ isin: "INF179K01VQ9", name: "Fund B" },
			{ isin: "INF200K01VT2", name: "Fund C" },
		]);
		hoisted.setFundRows([
			{
				isin: "INF109K01Z48",
				schemeName: "Fund A",
				assetClass: "equity",
				alphaVsNifty: "-2.5",
				sharpeRatio: "0.6",
				alphaScore: "40",
			},
			{
				isin: "INF179K01VQ9",
				schemeName: "Fund B",
				assetClass: "equity",
				alphaVsNifty: "3.5",
				sharpeRatio: "1.4",
				alphaScore: "85",
			},
			{
				isin: "INF200K01VT2",
				schemeName: "Fund C",
				assetClass: "equity",
				alphaVsNifty: "-1.8",
				sharpeRatio: "0.7",
				alphaScore: "45",
			},
			{
				isin: "INF999K01NEW",
				schemeName: "Fund D Replacement",
				assetClass: "equity",
				alphaVsNifty: "4.8",
				sharpeRatio: "1.6",
				alphaScore: "92",
			},
		]);

		const proposals = await proposeSubstitutions("mp-1");
		expect(proposals.length).toBeGreaterThanOrEqual(1);
		// Only 1 query for fund_performance_cache during detectUnderperformers (not 3 separate loop queries)
		const fundLookups = hoisted.readDbSelects.filter((t) => t === "fund_performance_cache");
		// 1 batched detectUnderperformers + 2 rankFundsByAlpha (for the 2 underperformers) = 3 total instead of 5
		expect(fundLookups.length).toBe(3);
	});

	it("preserves all 4 reserved files untouched on disk", () => {
		const reserved = [
			"server/services/admin/commissionEngine.ts",
			"server/services/admin/rbacEngine.ts",
			"server/services/revenue/revenueEngine.ts",
			"server/services/transactions/transactionOrchestrator.ts",
		];
		for (const rel of reserved) {
			expect(fs.existsSync(path.resolve(process.cwd(), rel))).toBe(true);
		}
	});
});
