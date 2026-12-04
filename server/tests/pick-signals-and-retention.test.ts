import { describe, it, expect } from "vitest";
import {
	computeDynamicInstrumentSignal,
	getPickVisibilityEndDate,
	isPickExpiredAt,
	isWithinHorizonPlusOneMonth,
} from "@shared/pick-signals";
import { resolveMarketCapCategory } from "../services/ai-stock-recommendation-service";

describe("Dynamic Signal, Rating & Horizon + 1 Month Retention", () => {
	describe("computeDynamicInstrumentSignal", () => {
		it("returns strong_buy (5★) in prime entry zone with high conviction and >=10% upside", () => {
			const res = computeDynamicInstrumentSignal({
				currentPrice: 101,
				entryPrice: 100,
				targetPrice: 118,
				stopLoss: 92,
				confidence: 82,
				baseSignal: "buy",
				baseRating: 4,
				category: "listed_stocks",
			});
			expect(res.signal).toBe("strong_buy");
			expect(res.rating).toBe(5);
			expect(res.action).toContain("Strong Buy");
		});

		it("upgrades dip pullback (-3%) with intact SL and healthy target headroom to Strong Buy / Accumulate", () => {
			const res = computeDynamicInstrumentSignal({
				currentPrice: 97,
				entryPrice: 100,
				targetPrice: 118,
				stopLoss: 90,
				confidence: 80,
				baseSignal: "buy",
				baseRating: 4,
				rsi: 48,
				category: "listed_stocks",
			});
			expect(res.signal).toBe("strong_buy");
			expect(res.rating).toBe(5);
			expect(res.action).toContain("Dip");
		});

		it("transitions to Hold · Trail Stop-Loss as price approaches 85% of target", () => {
			const res = computeDynamicInstrumentSignal({
				currentPrice: 117,
				entryPrice: 100,
				targetPrice: 120,
				stopLoss: 92,
				confidence: 78,
				baseSignal: "buy",
				baseRating: 4,
				category: "listed_stocks",
			});
			expect(res.signal).toBe("hold");
			expect(res.rating).toBe(4);
			expect(res.action).toContain("Trail Stop-Loss");
		});

		it("signals book_profit (5★) when live LTP hits or exceeds target", () => {
			const res = computeDynamicInstrumentSignal({
				currentPrice: 121,
				entryPrice: 100,
				targetPrice: 120,
				stopLoss: 92,
				confidence: 75,
				category: "listed_stocks",
			});
			expect(res.signal).toBe("book_profit");
			expect(res.rating).toBe(5);
			expect(res.isTargetAchieved).toBe(true);
		});

		it("signals exit_stoploss (1★) immediately when stop-loss is breached", () => {
			const res = computeDynamicInstrumentSignal({
				currentPrice: 91,
				entryPrice: 100,
				targetPrice: 120,
				stopLoss: 92,
				confidence: 85,
				category: "listed_stocks",
			});
			expect(res.signal).toBe("exit_stoploss");
			expect(res.rating).toBe(1);
			expect(res.isStopLossHit).toBe(true);
		});

		it("handles expired picks dynamically for +1M investor review (gains -> book_profit, drawdown -> sell)", () => {
			const gainRes = computeDynamicInstrumentSignal({
				currentPrice: 108,
				recoPrice: 100,
				targetPrice: 120,
				stoplossPrice: 92,
				status: "expired",
				isExpired: true,
				confidenceScore: 70,
			});
			expect(gainRes.signal).toBe("book_profit");
			expect(gainRes.rating).toBe(4);
			expect(gainRes.action).toContain("Horizon Ended");

			const lossRes = computeDynamicInstrumentSignal({
				currentPrice: 95,
				recoPrice: 100,
				targetPrice: 120,
				stoplossPrice: 90,
				status: "expired",
				isExpired: true,
				confidenceScore: 70,
			});
			expect(lossRes.signal).toBe("sell");
			expect(lossRes.rating).toBe(2);
		});

		it("supports credit strategies (derivatives option sellers) where lower price is profit", () => {
			const res = computeDynamicInstrumentSignal({
				currentPrice: 40,
				recoPrice: 100,
				targetPrice: 45,
				stoplossPrice: 140,
				isCreditStrategy: true,
				category: "derivatives",
				confidenceScore: 80,
			});
			expect(res.signal).toBe("book_profit");
			expect(res.isTargetAchieved).toBe(true);
		});
	});

	describe("Post-Horizon + 1 Month Visibility Retention", () => {
		it("computes expiryDate + 1 calendar month while clamping month-end overflow", () => {
			expect(getPickVisibilityEndDate("2026-01-01", "2026-01-31", "short_term")).toBe(
				"2026-02-28",
			);
			expect(getPickVisibilityEndDate("2026-10-01", "2026-10-31", "short_term")).toBe(
				"2026-11-30",
			);
		});

		it("retains expired intraday picks through recommended date + 1 calendar month", () => {
			const pick = {
				recoDate: "2026-11-15",
				expiryDate: "2026-11-15",
				timeHorizon: "intraday",
				status: "expired",
			};
			// Expired shortly after 15:30 IST on 2026-11-15
			const expiredSameEvening = new Date("2026-11-15T16:00:00+05:30").getTime();
			expect(isPickExpiredAt(pick.expiryDate, pick.timeHorizon, "listed_stocks", expiredSameEvening)).toBe(true);

			// Still visible 20 days later inside +1 month window
			const twentyDaysLater = new Date("2026-12-05T10:00:00+05:30").getTime();
			expect(isWithinHorizonPlusOneMonth(pick, twentyDaysLater)).toBe(true);

			// Past 2026-12-15 +1 month retention cutoff -> hidden
			const pastRetention = new Date("2026-12-16T10:00:00+05:30").getTime();
			expect(isWithinHorizonPlusOneMonth(pick, pastRetention)).toBe(false);
		});

		it("uses recoDate + horizonDays when expiryDate is missing", () => {
			// short_term = 30d -> 2026-10-01 + 30d = 2026-10-31 -> +1M = 2026-11-30
			expect(getPickVisibilityEndDate("2026-10-01", null, "short_term")).toBe("2026-11-30");
		});
	});

	describe("Institutional Micro-Cap Classification Guard", () => {
		it("classifies SERVICE / SM series as Micro Cap so default AI portfolio excludes SME junk", () => {
			expect(resolveMarketCapCategory({ symbol: "SERVICE" })).toBe("Micro Cap");
			expect(resolveMarketCapCategory({ symbol: "TEST-SM", series: "SM" })).toBe("Micro Cap");
			expect(resolveMarketCapCategory({ symbol: "TATAMOTORS" })).toBe("Large Cap");
		});
	});
});
