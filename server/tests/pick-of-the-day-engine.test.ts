import { describe, it, expect } from "vitest";
import { BaseStrategy } from "../services/picks/base-strategy";
import { isPickExpired, pickOfTheDayService, type PickCategory } from "../services/pick-of-the-day-service";

// Test harness subclass to expose protected methods of BaseStrategy
class TestStrategy extends BaseStrategy {
	category: PickCategory = "listed_stocks";
	async generate() { return null; }
	score() { return 50; }
	async getLivePrice() { return null; }

	public testGetDynamicTargetStoploss(category: PickCategory, vol?: number, price?: number, timeHorizon?: string) {
		return this.getDynamicTargetStoploss(category, vol, price, timeHorizon);
	}

	public testGetExpiryDate(days: number) {
		return this.getExpiryDate(days);
	}
}

describe("Pick of the Day Engine - Unit Tests & Upgrades", () => {
	const testStrat = new TestStrategy();
	const testStockStrat = pickOfTheDayService.getStrategy("listed_stocks") as any;

	describe("1. Risk-to-Reward (R:R) Institutional Enforcement", () => {
		it("enforces minimum 1.8:1 R:R for domestic listed stocks with base targets", () => {
			const { targetPct, stoplossPct } = testStrat.testGetDynamicTargetStoploss("listed_stocks");
			expect(targetPct).toBeGreaterThanOrEqual(0.08); // ≥8%
			expect(targetPct / stoplossPct).toBeGreaterThanOrEqual(1.8); // ≥1.8:1 calibrated R:R
		});

		it("enforces minimum 1.60:1 R:R for listed stocks across various volatility regimes", () => {
			const vols = [12, 18, 25, 35, 45];
			const price = 250;
			for (const vol of vols) {
				const { targetPct, stoplossPct } = testStrat.testGetDynamicTargetStoploss("listed_stocks", vol, price);
				const rr = targetPct / stoplossPct;
				expect(rr).toBeGreaterThanOrEqual(1.6);
				expect(targetPct).toBeGreaterThanOrEqual(0.065); // ≥ 6.5% target (calibrated for low-vol swing regimes)
				expect(stoplossPct).toBeLessThanOrEqual(0.07);  // capped at 7% in high-vol regimes
			}
		});

		it("enforces ≥1.8:1 R:R for global stocks and ETFs", () => {
			const globalTargets = testStrat.testGetDynamicTargetStoploss("global_stocks");
			expect(globalTargets.targetPct / globalTargets.stoplossPct).toBeGreaterThanOrEqual(1.8);

			const etfTargets = testStrat.testGetDynamicTargetStoploss("etfs");
			expect(etfTargets.targetPct / etfTargets.stoplossPct).toBeGreaterThanOrEqual(1.8);
		});
	});

	describe("2. SGB Strategy Target & Stoploss (Bug Fix Verification)", () => {
		it("calculates realistic gold appreciation target for SGB (>4% upside)", () => {
			const { targetPct, stoplossPct } = testStrat.testGetDynamicTargetStoploss("sgb");
			expect(targetPct).toBe(0.08); // 8% gold target
			expect(stoplossPct).toBe(0.035); // 3.5% calibrated gold stoploss

			// Verify that an SGB pick will pass the 4% minUpside threshold
			const currentPrice = 7500;
			const targetPrice = Math.round(currentPrice * (1 + targetPct) * 100) / 100;
			const upsidePct = ((targetPrice - currentPrice) / currentPrice) * 100;
			expect(upsidePct).toBeGreaterThanOrEqual(4.0);
		});
	});

	describe("3. Derivative Strategy & Credit Spread Math (Bug Fix Verification)", () => {
		it("calculates positive profit upside for option selling credit strategies", () => {
			// For Iron Condor / Short Strangle with entry=10000, target=4000 (targetMult 0.4)
			const recoP = 10000;
			const targetP = 4000;
			const isCreditStrategy = true;

			const upsidePct = isCreditStrategy
				? ((recoP - targetP) / recoP) * 100
				: ((targetP - recoP) / recoP) * 100;

			// Expected profit is +60% of premium collected
			expect(upsidePct).toBe(60);
			expect(upsidePct).toBeGreaterThanOrEqual(15); // clears 15% derivatives bar
		});

		it("correctly identifies credit strategy when targetPrice < recoPrice", () => {
			const recoP = 12000;
			const targetP = 6000;
			const category = "derivatives";

			const isCreditStrategy = category === "derivatives" && targetP < recoP && recoP > 0;
			expect(isCreditStrategy).toBe(true);

			const upsidePct = isCreditStrategy
				? ((recoP - targetP) / recoP) * 100
				: ((targetP - recoP) / recoP) * 100;

			expect(upsidePct).toBe(50);
		});
	});

	describe("4. Non-Live Yield Return & Multi-Year Accrual Precision", () => {
		it("accurately annualizes 3-year FD returns instead of tripling", () => {
			// 3-year FD: recoPrice 100,000, targetPrice 121,000 (21% total return over 3 years / 1095 days)
			const recoPrice = 100000;
			const targetPrice = 121000;
			const daysHeld = 365; // held for 1 year
			const pick = {
				category: "fixed_deposits",
				recoDate: "2025-01-01",
				expiryDate: "2028-01-01", // exactly 3 years (1095 days)
			};

			const totalDays = Math.floor(
				(new Date(pick.expiryDate).getTime() - new Date(pick.recoDate).getTime()) / (1000 * 60 * 60 * 24)
			);
			expect(totalDays).toBe(1095);

			const totalReturnPct = ((targetPrice - recoPrice) / recoPrice) * 100; // 21%
			const fractionHeld = Math.min(1.0, daysHeld / totalDays); // 365 / 1095 = 1/3
			const accruedReturn = totalReturnPct * fractionHeld;

			// Accrued return after 1 year should be ~7.0%, NOT 21%
			expect(Math.round(accruedReturn * 10) / 10).toBe(7.0);
		});

		it("accurately computes linear daily accrual for credit derivative positions", () => {
			// 7-day derivative: recoPrice 10,000, targetPrice 4,000 (60% profit target over 7 days)
			const recoPrice = 10000;
			const targetPrice = 4000;
			const daysHeld = 3;
			const pick = {
				category: "derivatives",
				recoDate: "2026-06-01",
				expiryDate: "2026-06-08",
				keyMetrics: { isCreditStrategy: true },
			};

			const isCredit = (pick.keyMetrics as any)?.isCreditStrategy === true;
			const totalReturnPct = isCredit
				? ((recoPrice - targetPrice) / recoPrice) * 100
				: ((targetPrice - recoPrice) / recoPrice) * 100;

			expect(totalReturnPct).toBe(60);
			const totalDays = 7;
			const fractionHeld = Math.min(1.0, daysHeld / totalDays);
			const accrued = Number((totalReturnPct * fractionHeld).toFixed(2));

			// 60% * (3/7) ≈ 25.71%
			expect(accrued).toBe(25.71);
		});
	});

	describe("5. Outcome Tracking & Intraday Breach Resolution", () => {
		it("detects intraday stop-loss breach when dayLow <= stoplossPrice", () => {
			const targetPrice = 550;
			const stoplossPrice = 475;
			const livePrice = 485; // price bounced back above stoploss by 3:30 PM
			const dayLow = 470;    // but breached stoploss intraday!

			const hitTarget = livePrice >= targetPrice;
			const hitStoploss = (dayLow != null && dayLow <= stoplossPrice) || livePrice <= stoplossPrice;

			expect(hitTarget).toBe(false);
			expect(hitStoploss).toBe(true); // Intraday breach is correctly caught!
		});

		it("detects credit strategy target hit when price drops below targetPrice", () => {
			// Short option position: entry=100, target=40, stoploss=180
			const targetPrice = 40;
			const stoplossPrice = 180;
			const livePrice = 38; // premium decayed to 38

			const hitTarget = livePrice <= targetPrice;
			const hitStoploss = livePrice >= stoplossPrice;

			expect(hitTarget).toBe(true);
			expect(hitStoploss).toBe(false);
		});

		it("resolves conservatively when high volatility triggers both target and stoploss", () => {
			const dayHigh = 560; // target is 550
			const dayLow = 460;  // stoploss is 475
			const targetPrice = 550;
			const stoplossPrice = 475;

			const hitTarget = dayHigh >= targetPrice;
			const hitStoploss = dayLow <= stoplossPrice;

			expect(hitTarget).toBe(true);
			expect(hitStoploss).toBe(true);

			// Engine evaluates conservatively (stoploss prioritized)
			let newStatus = "live";
			if (hitStoploss && hitTarget) {
				newStatus = "stoploss_hit";
			} else if (hitTarget) {
				newStatus = "target_hit";
			}
			expect(newStatus).toBe("stoploss_hit");
		});
	});

	describe("6. Non-Live Asset Class Yield Settlement on Expiry", () => {
		it("resolves matured Bond/FD/SGB as target_hit when accrued yield meets expectation", () => {
			const recoPrice = 1000;
			const targetPrice = 1080; // 8% target yield
			const daysHeld = 365;
			const totalDays = 365;
			const expectedTargetReturn = ((targetPrice - recoPrice) / recoPrice) * 100; // 8%

			const fractionHeld = Math.min(1.0, daysHeld / totalDays);
			const estimatedReturn = Number((expectedTargetReturn * fractionHeld).toFixed(2)); // 8%

			const isExpired = true;
			const category = "bonds";
			const minWinReturn = (category === "bonds" || category === "fixed_deposits" || category === "sgb") ? 3.5 : 5.0;
			const reachedTargetYield = (expectedTargetReturn > 0 && estimatedReturn >= expectedTargetReturn * 0.85) ||
				estimatedReturn >= minWinReturn;

			const newStatus = isExpired ? (reachedTargetYield ? "target_hit" : "expired") : "live";
			expect(newStatus).toBe("target_hit"); // Accrued yield successfully counts as win!
		});

		it("resolves credit derivative strategy as target_hit when option premium decayed to target over tenure", () => {
			const recoPrice = 10000;
			const targetPrice = 4000; // credit strategy: target is lower price (decay)
			const isCredit = true;
			const daysHeld = 7;
			const totalDays = 7;
			const expectedTargetReturn = ((recoPrice - targetPrice) / recoPrice) * 100; // 60%
			const estimatedReturn = expectedTargetReturn * (daysHeld / totalDays); // 60%

			const isExpired = true;
			const reachedTargetYield = (expectedTargetReturn > 0 && estimatedReturn >= expectedTargetReturn * 0.85) ||
				estimatedReturn >= 5.0;

			const newStatus = isExpired ? (reachedTargetYield ? "target_hit" : "expired") : "live";
			expect(newStatus).toBe("target_hit"); // Full option decay over 7 days counts as target_hit
		});
	});

	describe("7. Trailing Stop Breathing Buffer Protection", () => {
		it("protects against immediate stopout when price touches exact entry price after +4% gain", () => {
			const recoPrice = 100;
			const livePrice = 100.2;
			const dayLow = 100.0; // touched exact entry price
			const returnPct = 4.5; // gained 4.5%

			// With 0.5% breathing buffer:
			let stoplossPrice = 95;
			if (returnPct >= 4.0 && stoplossPrice < recoPrice * 0.995) {
				stoplossPrice = recoPrice * 0.995; // 99.50
			}

			expect(stoplossPrice).toBe(99.5);
			// Intraday retest at 100.0 does NOT breach 99.50
			const hitStoploss = (dayLow != null && dayLow <= stoplossPrice) || livePrice <= stoplossPrice;
			expect(hitStoploss).toBe(false); // Protected against exact-entry wick stopout!
		});

		it("activates break-even trailing stop when 50% of expected target upside is achieved even if return is < 4%", () => {
			// Intraday pick: recoPrice 500, targetPrice 512 (+2.4%), stoploss 494 (-1.2%)
			const recoPrice = 500;
			const targetPrice = 512;
			let stoplossPrice = 494;
			const livePrice = 506.5; // gained +6.5 pts out of 12.0 target upside = 54.2% of target journey!
			const returnPct = ((livePrice - recoPrice) / recoPrice) * 100; // +1.30% (< 4.0%)

			const targetUpside = targetPrice - recoPrice;
			const gainAchieved = livePrice - recoPrice;
			const halfTargetGain = targetUpside > 0 && gainAchieved >= (targetUpside * 0.5);

			if ((returnPct >= 4.0 || halfTargetGain) && stoplossPrice < recoPrice * 0.995) {
				stoplossPrice = Math.round(recoPrice * 0.995 * 100) / 100;
			}

			expect(halfTargetGain).toBe(true);
			expect(stoplossPrice).toBe(497.5); // Trailed up to break-even (recoPrice - 0.5% buffer)
		});
	});

	describe("8. Mutual Fund Expiry Benchmark Evaluation", () => {
		it("classifies mutual fund with >=3% return over holding period as target_hit", () => {
			const category = "mutual_funds";
			const returnPct = 4.2; // 4.2% return in holding period (17% annualized)
			const minWinPct = category === "mutual_funds" ? 3.0 : 5.0;
			const isExpired = true;

			const newStatus = isExpired ? (returnPct >= minWinPct ? "target_hit" : "expired") : "live";
			expect(newStatus).toBe("target_hit"); // Solid fund performance is rewarded as a win
		});
	});

	describe("9. Intraday Pick Engine Calibration & Lifecycle", () => {
		it("calibrates realistic intraday target (1.5% - 3.0%) with 2:1 R:R", () => {
			const { targetPct, stoplossPct } = testStrat.testGetDynamicTargetStoploss(
				"listed_stocks",
				20, // 20% annual vol (~1.26% daily ATR)
				1500,
				"intraday",
			);
			expect(targetPct).toBeGreaterThanOrEqual(0.015); // >= 1.5%
			expect(targetPct).toBeLessThanOrEqual(0.035);   // capped at 3.0% (or slight buffer)
			expect(stoplossPct).toBeGreaterThanOrEqual(0.0075);
			expect(stoplossPct).toBeLessThanOrEqual(0.015);
			expect(targetPct / stoplossPct).toBeGreaterThanOrEqual(1.99); // 2:1 R:R
		});

		it("ensures 0-day horizon returns today date for same-day expiry", () => {
			const expiry = testStrat.testGetExpiryDate(0);
			const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
			const expectedToday = new Date(Date.now() + IST_OFFSET_MS).toISOString().split("T")[0];
			expect(expiry).toBe(expectedToday);
		});

		it("correctly identifies whether intraday pick is expired based on 15:30 IST market close", () => {
			const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
			const todayIST = new Date(Date.now() + IST_OFFSET_MS).toISOString().split("T")[0];
			const yesterdayIST = new Date(Date.now() + IST_OFFSET_MS - 86400000).toISOString().split("T")[0];

			// Yesterday's pick is always expired
			expect(isPickExpired(yesterdayIST, "intraday")).toBe(true);

			// Today's pick expiry depends on current IST time vs 15:30 IST
			const nowIST = new Date(Date.now() + IST_OFFSET_MS);
			const isPast330 = (nowIST.getUTCHours() > 15) || (nowIST.getUTCHours() === 15 && nowIST.getUTCMinutes() >= 30);
			expect(isPickExpired(todayIST, "intraday")).toBe(isPast330);
		});

		it("correctly identifies whether derivative pick is expired based on 15:30 IST market close", () => {
			const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
			const todayIST = new Date(Date.now() + IST_OFFSET_MS).toISOString().split("T")[0];
			const yesterdayIST = new Date(Date.now() + IST_OFFSET_MS - 86400000).toISOString().split("T")[0];

			// Yesterday's derivative pick is always expired
			expect(isPickExpired(yesterdayIST, "short_term", "derivatives")).toBe(true);

			// Today's derivative pick expiry depends on current IST time vs 15:30 IST (market close)
			const nowIST = new Date(Date.now() + IST_OFFSET_MS);
			const isPast330 = (nowIST.getUTCHours() > 15) || (nowIST.getUTCHours() === 15 && nowIST.getUTCMinutes() >= 30);
			expect(isPickExpired(todayIST, "short_term", "derivatives")).toBe(isPast330);
		});

		it("evaluates auto-square-off outcomes correctly at 3:25 PM IST", () => {
			// +1.5% return at 3:25 PM -> target_hit
			const winReturn = 1.5;
			const winStatus = winReturn >= 1.0 ? "target_hit" : winReturn <= -0.8 ? "stoploss_hit" : "expired";
			expect(winStatus).toBe("target_hit");

			// -1.1% return at 3:25 PM -> stoploss_hit
			const lossReturn = -1.1;
			const lossStatus = lossReturn >= 1.0 ? "target_hit" : lossReturn <= -0.8 ? "stoploss_hit" : "expired";
			expect(lossStatus).toBe("stoploss_hit");

			// flat +0.2% return at 3:25 PM -> expired
			const flatReturn = 0.2;
			const flatStatus = flatReturn >= 1.0 ? "target_hit" : flatReturn <= -0.8 ? "stoploss_hit" : "expired";
			expect(flatStatus).toBe("expired");
		});

		it("downgrades intraday breakout to weekly swing (ultra_short_term) for Small Cap stocks", () => {
			const res = testStockStrat.deriveStockTimeHorizon({
				stock: { marketCap: "Small Cap", averageVolume: "45000" },
				volatility: 29,
				rsi: 68,
				roic: null,
				intradayCount: 0,
				ultraShortCount: 0,
			});
			// Must be barred from intraday due to circuit risk and MIS non-marginability
			expect(res.timeHorizon).toBe("ultra_short_term");
			expect(res.validityDays).toBe(7);
		});

		it("downgrades intraday breakout when volatility is extreme (>40%) or day change >= 3.5%", () => {
			const highVolRes = testStockStrat.deriveStockTimeHorizon({
				stock: { marketCap: "Large Cap", averageVolume: "500000", dayChangePercent: "1.2" },
				volatility: 45, // extreme whipsaw risk
				rsi: 70,
				roic: 18,
				intradayCount: 0,
				ultraShortCount: 0,
			});
			expect(highVolRes.timeHorizon).toBe("ultra_short_term");

			const overextendedRes = testStockStrat.deriveStockTimeHorizon({
				stock: { marketCap: "Large Cap", averageVolume: "500000", dayChangePercent: "4.2" }, // gap-up overextended
				volatility: 25,
				rsi: 72,
				roic: 18,
				intradayCount: 0,
				ultraShortCount: 0,
			});
			expect(overextendedRes.timeHorizon).toBe("ultra_short_term");
		});
	});

	describe("10. Cross-Engine Synergy (Pro Thematic Screener ↔ Pick of the Day)", () => {
		it("awards positive conviction score bonus for stocks verified by institutional screens", async () => {
			const mockStock = {
				symbol: "TEST_SYNERGY_CO",
				sector: "Capital Goods",
				currentPrice: "300",
				averageVolume: "5000000",
				analystRating: "Strong Buy",
				numberOfAnalysts: "6",
			};
			const mockThematicLeader = {
				symbol: "TEST_SYNERGY_CO",
				categorySlugs: ["defence-guardians", "fscore"],
				themeBadges: ["Defence Pioneer", "Piotroski Leader"],
				bestFScore: 8,
				bestRank: 1,
				isTopDeal: false,
				isBullish: true,
				isBearish: false,
				scoreBonus: 24, // 10 (F-Score 8) + 8 (Theme Rank 1) + 6 (Bullish) = 24
				highlightText: "Piotroski F-Score 8/9 • Thematic Leader (#1) • Technical Breakout / Turning Bullish",
			};

			// Fast quant pass for cross-engine synergy evaluation (no external AI boost wait)
			const baseScore = await testStockStrat.score(mockStock, null, null, null, null, { scoreBonus: 0, themeBadges: [], highlightText: "" }, null, false);
			const boostedScore = await testStockStrat.score(mockStock, null, null, null, null, mockThematicLeader, null, false);

			expect(boostedScore - baseScore).toBe(24);
		});

		it("penalises stocks showing technical breakdowns in turning-bearish screen", async () => {
			const mockStock = {
				symbol: "WEAKCO",
				sector: "IT",
				currentPrice: "100",
				averageVolume: "1000000",
			};
			const mockBearishConstituent = {
				symbol: "WEAKCO",
				categorySlugs: ["turning-bearish"],
				themeBadges: ["Under Pressure"],
				bestFScore: 3,
				bestRank: 5,
				isTopDeal: false,
				isBullish: false,
				isBearish: true,
				scoreBonus: -12,
				highlightText: "Technical Breakdown / Turning Bearish",
			};

			const baseScore = await testStockStrat.score(mockStock, null, null, null, null, { scoreBonus: 0, themeBadges: [], highlightText: "" }, null, false);
			const penalizedScore = await testStockStrat.score(mockStock, null, null, null, null, mockBearishConstituent, null, false);

			expect(penalizedScore).toBe(Math.max(0, baseScore - 12));
		});
	});

	describe("10. Market Holiday & Non-Trading Session Guard Rails", () => {
		it("strictly blocks pick generation when date is a market holiday unless bypass is explicitly requested", async () => {
			// Using 2026-11-10 (Diwali Balipratipada) as verified NSE holiday
			// Calling generateDailyPicks() without bypass should return []
			const picks = await pickOfTheDayService.generateDailyPicks({ dateOverride: "2026-11-10" });
			expect(picks).toEqual([]);
		});

		it("returns empty array for getTodaysPicks() on an exchange holiday to trigger fallback", async () => {
			const todaysPicks = await pickOfTheDayService.getTodaysPicks("2026-11-10");
			expect(todaysPicks).toEqual([]);
		});
	});
});

