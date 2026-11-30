/**
 * @file potd-peer-capabilities-and-infra.test.ts
 * @description Comprehensive verification of POTD peer-grade capabilities & enterprise infrastructure:
 * 1. 1-Click Multi-Broker Basket Payload Builder (Upstox, Zerodha, Angel One) with SEBI margin-relief leg sequencing.
 * 2. Portfolio-Aware Suitability & CAS Holdings Overlap Checker with >25% sector concentration guards.
 * 3. Verified Alpha & Public Performance Track Record Endpoint with profit factor and multi-horizon breakdown.
 * 4. Cloud Scheduler Decoupled Endpoints for daily generation, market refresh, and auto square-off.
 */

import { describe, it, expect, vi } from "vitest";
import type { Request, Response } from "express";

const mockDerivativePick = {
	id: 101,
	category: "derivatives",
	recoDate: "2026-11-30",
	symbol: "TEST_NIFTY_SPREAD",
	instrumentId: "NIFTY_WEEKLY_BULL_PUT_SPREAD",
	instrumentName: "NIFTY Weekly Bull Put Spread",
	action: "BUY",
	recoPrice: "45.00",
	targetPrice: "90.00",
	stoplossPrice: "20.00",
	timeHorizon: "ultra_short_term",
	status: "live",
	keyMetrics: {
		strategyType: "BULL_PUT_SPREAD",
		sector: "Financial Services",
		marginRequired: 42000,
		legs: [
			{
				action: "SELL",
				optionType: "PE",
				strike: 24200,
				lots: 1,
				lotSize: 25,
				premium: 120,
				name: "NIFTY 24200 PE Short Leg",
				executionPriority: 2,
				expiryDate: "2026-12-04",
			},
			{
				action: "BUY",
				optionType: "PE",
				strike: 24000,
				lots: 1,
				lotSize: 25,
				premium: 45,
				name: "NIFTY 24000 PE Long Hedge",
				executionPriority: 1,
				expiryDate: "2026-12-04",
			},
		],
	},
};

vi.mock("../db", () => ({
	db: {
		select: vi.fn().mockImplementation(() => ({
			from: vi.fn().mockImplementation(() => ({
				where: vi.fn().mockImplementation(() => Promise.resolve([mockDerivativePick])),
				limit: vi.fn().mockImplementation(() => Promise.resolve([mockDerivativePick])),
			})),
		})),
		execute: vi.fn().mockImplementation((query: any) => {
			const str = String(query?.strings || query || "");
			if (str.includes("ret")) {
				return Promise.resolve({
					rows: [
						{ ret: 25 },
						{ ret: 18 },
						{ ret: -8 },
						{ ret: 30 },
						{ ret: -10 },
					],
				});
			}
			if (str.includes("horizon")) {
				return Promise.resolve({
					rows: [
						{ horizon: "intraday", total: 40, hits: 28, stoplosses: 12, avg_return: 11.5 },
						{ horizon: "ultra_short_term", total: 50, hits: 36, stoplosses: 10, avg_return: 16.2 },
						{ horizon: "short_term", total: 48, hits: 34, stoplosses: 10, avg_return: 14.8 },
					],
				});
			}
			if (str.includes("category")) {
				return Promise.resolve({
					rows: [
						{ category: "derivatives", total: 50, hits: 35, stoplosses: 12, avg_return: 18.4 },
						{ category: "stocks", total: 60, hits: 44, stoplosses: 14, avg_return: 12.1 },
					],
				});
			}
			// Overall summary
			return Promise.resolve({
				rows: [
					{
						total_picks: 150,
						live_picks: 12,
						completed_picks: 138,
						target_hits: 98,
						stoploss_hits: 32,
						expired_count: 8,
						avg_return: 14.2,
						avg_win_return: 22.5,
						avg_loss_return: -8.1,
						max_win: 48.0,
						max_loss: -15.0,
						avg_days_held: 5.4,
					},
				],
			});
		}),
	},
}));

import router from "../routes/pick-of-the-day-2-2";
import cloudSchedulerRouter from "../routes/cloud-scheduler-routes";

describe("POTD Peer-Grade Capabilities & Infrastructure", () => {
	// =========================================================================
	// 1. 1-CLICK MULTI-BROKER BASKET PAYLOAD BUILDER
	// =========================================================================
	describe("1. 1-Click Multi-Broker Basket Payload Builder", () => {
		it("enforces SEBI margin benefit sequencing: BUY hedge leg first (Priority 1), SELL short leg second (Priority 2)", async () => {
			const basketRoute = router.stack.find(
				(layer) => layer.route?.path === "/:id/basket-payload" && layer.route?.methods?.get,
			);
			expect(basketRoute).toBeDefined();

			const handler = basketRoute?.route?.stack[0]?.handle;
			expect(typeof handler).toBe("function");

			const mockReq = {
				params: { id: "101" },
				query: { broker: "upstox" },
			} as unknown as Request;

			let responseData: any = null;
			let statusCode = 200;

			const mockRes = {
				status: (code: number) => {
					statusCode = code;
					return mockRes;
				},
				json: (data: any) => {
					responseData = data;
					return mockRes;
				},
			} as unknown as Response;

			await handler(mockReq, mockRes);

			expect(statusCode).toBe(200);
			expect(responseData.success).toBe(true);
			const basket = responseData.data.basket;

			// Check leg sequencing: BUY hedge wing must be priority 1, SELL must be priority 2
			expect(basket.sequencedLegs.length).toBe(2);
			expect(basket.sequencedLegs[0].action).toBe("BUY");
			expect(basket.sequencedLegs[0].executionPriority).toBe(1);
			expect(basket.sequencedLegs[1].action).toBe("SELL");
			expect(basket.sequencedLegs[1].executionPriority).toBe(2);

			// Check margin relief calculation
			expect(basket.marginBenefit.sebiMarginReliefCompliant).toBe(true);
			expect(basket.marginBenefit.grossUnhedgedMargin).toBeGreaterThan(basket.marginBenefit.netMarginRequired);
			expect(basket.marginBenefit.totalHedgeRelief).toBeGreaterThan(0);
			expect(basket.marginBenefit.hedgeReliefPercentage).toBeGreaterThan(50);
		});

		it("formats multi-order payloads correctly for Upstox, Zerodha Kite, and Angel One", async () => {
			const basketRoute = router.stack.find(
				(layer) => layer.route?.path === "/:id/basket-payload" && layer.route?.methods?.get,
			);
			const handler = basketRoute?.route?.stack[0]?.handle;

			// Test Zerodha Kite format
			const zerodhaReq = {
				params: { id: "101" },
				query: { broker: "zerodha" },
			} as unknown as Request;

			let zerodhaResData: any = null;
			const zerodhaRes = {
				status: () => zerodhaRes,
				json: (data: any) => {
					zerodhaResData = data;
					return zerodhaRes;
				},
			} as unknown as Response;

			await handler(zerodhaReq, zerodhaRes);
			expect(zerodhaResData.success).toBe(true);
			const zerodhaOrders = zerodhaResData.data.basket.brokerPayload;
			expect(zerodhaOrders.length).toBe(2);
			expect(zerodhaOrders[0].exchange).toBe("NFO");
			expect(zerodhaOrders[0].variety).toBe("regular");
			expect(zerodhaOrders[0].transaction_type).toBe("BUY");
			expect(zerodhaOrders[1].transaction_type).toBe("SELL");

			// Test Angel One format
			const angelReq = {
				params: { id: "101" },
				query: { broker: "angelone" },
			} as unknown as Request;

			let angelResData: any = null;
			const angelRes = {
				status: () => angelRes,
				json: (data: any) => {
					angelResData = data;
					return angelRes;
				},
			} as unknown as Response;

			await handler(angelReq, angelRes);
			expect(angelResData.success).toBe(true);
			const angelOrders = angelResData.data.basket.brokerPayload;
			expect(angelOrders.length).toBe(2);
			expect(angelOrders[0].variety).toBe("NORMAL");
			expect(angelOrders[0].transactiontype).toBe("BUY");
			expect(angelOrders[1].transactiontype).toBe("SELL");
		});
	});

	// =========================================================================
	// 2. PORTFOLIO-AWARE SUITABILITY & CAS OVERLAP CHECKER
	// =========================================================================
	describe("2. Portfolio-Aware Suitability & CAS Overlap Checker", () => {
		it("detects direct stock/symbol overlap and downgrades fit score with warning", async () => {
			const fitRoute = router.stack.find(
				(layer) => layer.route?.path === "/:id/portfolio-fit" && layer.route?.methods?.post,
			);
			expect(fitRoute).toBeDefined();

			const handler = fitRoute?.route?.stack[0]?.handle;
			expect(typeof handler).toBe("function");

			// User holdings containing the exact same symbol
			const mockReq = {
				params: { id: "101" },
				body: {
					totalPortfolioValue: 1000000,
					userHoldings: [
						{
							symbol: "TEST_NIFTY_SPREAD",
							name: "NIFTY Index Contract",
							quantity: 50,
							avgPrice: 40,
							currentValue: 120000,
							sector: "Financial Services",
						},
						{
							symbol: "INFY",
							name: "Infosys Ltd",
							quantity: 100,
							avgPrice: 1600,
							currentValue: 185000,
							sector: "IT",
						},
					],
				},
			} as unknown as Request;

			let responseData: any = null;
			const mockRes = {
				status: () => mockRes,
				json: (data: any) => {
					responseData = data;
					return mockRes;
				},
			} as unknown as Response;

			await handler(mockReq, mockRes);

			expect(responseData.success).toBe(true);
			const fit = responseData.data;

			expect(fit.directOverlap.found).toBe(true);
			expect(fit.directOverlap.symbol).toBe("TEST_NIFTY_SPREAD");
			expect(fit.maxRecommendedAllocationPct).toBe(0);
			expect(fit.warnings.some((w: string) => w.includes("Redundant exposure"))).toBe(true);
		});

		it("flags high sector concentration when exposure exceeds the 25% prudential threshold", async () => {
			const fitRoute = router.stack.find(
				(layer) => layer.route?.path === "/:id/portfolio-fit" && layer.route?.methods?.post,
			);
			const handler = fitRoute?.route?.stack[0]?.handle;

			// User holdings with 35% already in Financial Services
			const mockReq = {
				params: { id: "101" },
				body: {
					totalPortfolioValue: 1000000,
					userHoldings: [
						{
							symbol: "HDFCBANK",
							name: "HDFC Bank Ltd",
							quantity: 200,
							avgPrice: 1600,
							currentValue: 350000,
							sector: "Financial Services",
						},
						{
							symbol: "TCS",
							name: "Tata Consultancy Services",
							quantity: 100,
							avgPrice: 3800,
							currentValue: 400000,
							sector: "IT",
						},
					],
				},
			} as unknown as Request;

			let responseData: any = null;
			const mockRes = {
				status: () => mockRes,
				json: (data: any) => {
					responseData = data;
					return mockRes;
				},
			} as unknown as Response;

			await handler(mockReq, mockRes);

			expect(responseData.success).toBe(true);
			const fit = responseData.data;

			expect(fit.directOverlap.found).toBe(false);
			expect(fit.sectorAnalysis.currentSectorWeightPct).toBe(35);
			expect(fit.sectorAnalysis.concentrationWarning).toBe(true);
			expect(fit.warnings.some((w: string) => w.includes("High sector concentration"))).toBe(true);
		});
	});

	// =========================================================================
	// 3. VERIFIED PERFORMANCE TRACK RECORD ENDPOINT
	// =========================================================================
	describe("3. Verified Performance Track Record Endpoint", () => {
		it("returns aggregated win rate, profit factor, horizon breakdown, and audit proof", async () => {
			const trackRecordRoute = router.stack.find(
				(layer) => layer.route?.path === "/performance-track-record" && layer.route?.methods?.get,
			);
			expect(trackRecordRoute).toBeDefined();

			const handler = trackRecordRoute?.route?.stack[0]?.handle;
			expect(typeof handler).toBe("function");

			const mockReq = { query: {} } as unknown as Request;
			let responseData: any = null;

			const mockRes = {
				status: () => mockRes,
				json: (data: any) => {
					responseData = data;
					return mockRes;
				},
			} as unknown as Response;

			await handler(mockReq, mockRes);

			expect(responseData.success).toBe(true);
			const { summary, byTimeHorizon, verificationProof } = responseData.data;

			expect(summary).toBeDefined();
			expect(typeof summary.winRatePct).toBe("number");
			expect(typeof summary.profitFactor).toBe("number");
			expect(summary.totalPicks).toBeGreaterThan(0);

			expect(byTimeHorizon).toBeDefined();
			expect(verificationProof.isVerifiedTrackRecord).toBe(true);
			expect(verificationProof.auditSource).toContain("daily_picks");
			expect(verificationProof.sebiStatutoryNotice).toContain("SEBI Regulatory Risk Disclosure");
		});
	});

	// =========================================================================
	// 4. CLOUD SCHEDULER POTD ENDPOINTS
	// =========================================================================
	describe("4. Cloud Scheduler Decoupled POTD Endpoints", () => {
		it("registers /potd-daily-generate, /potd-refresh-live, /potd-square-off-intraday in cloud-scheduler-routes", () => {
			const routes = cloudSchedulerRouter.stack
				.filter((layer) => layer.route)
				.map((layer) => layer.route?.path);

			expect(routes).toContain("/potd-daily-generate");
			expect(routes).toContain("/potd-refresh-live");
			expect(routes).toContain("/potd-square-off-intraday");
		});

		it("registers convenience cron routes /cron/generate-daily, /cron/refresh-live, /cron/square-off-intraday in pick-of-the-day router", () => {
			const routes = router.stack
				.filter((layer) => layer.route)
				.map((layer) => layer.route?.path);

			expect(routes).toContain("/cron/generate-daily");
			expect(routes).toContain("/cron/refresh-live");
			expect(routes).toContain("/cron/square-off-intraday");
		});
	});
});
