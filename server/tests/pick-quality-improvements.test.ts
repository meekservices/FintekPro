/**
 * @file pick-quality-improvements.test.ts
 * @description Unit tests verifying multi-segment pick quality upgrades across:
 *   1. SGB R:R invariant, 2026 canonical spot price & secondary ticker resolution
 *   2. FD credit-quality tiering, quarterly compounding & DICGC metadata
 *   3. ETF liquidity & daily turnover gating
 *   4. Stock surveillance (ASM/GSM) & upper circuit lock guardrails
 *   5. Derivatives real-world bid/ask spread slippage modeling
 *   6. Bond seniority & subordinated debt write-down protection
 *   7. Multi-asset signal efficacy tracking in PickOutcomeAnalyzer
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import { db } from "../db";
import { FixedDepositStrategy } from "../services/picks/fixed-deposit-strategy";
import { ETFStrategy } from "../services/picks/etf-strategy";
import { SGBStrategy } from "../services/picks/sgb-strategy";
import { REITInvITStrategy } from "../services/picks/reit-invit-strategy";
import { BondStrategy } from "../services/picks/bond-strategy";
import { DerivativeStrategy } from "../services/picks/derivative-strategy";
import { StockStrategy } from "../services/picks/stock-strategy";
import { pickOfTheDayService } from "../services/pick-of-the-day-service";
import { enrichPicksWithDataSource } from "../routes/pick-of-the-day-utils";

describe("Multi-Segment Pick Quality Improvements", () => {
	describe("1. SGB Strategy Math & 2026 Benchmark Precision", () => {
		const sgbStrat = new SGBStrategy();

		it("enforces minimum 2:1 R:R ratio for SGB picks", () => {
			const { targetPct, stoplossPct } = (sgbStrat as any).getDynamicTargetStoploss("sgb");
			expect(targetPct).toBeGreaterThanOrEqual(0.08); // 8% gold target
			expect(stoplossPct).toBeLessThanOrEqual(0.04);
			expect(targetPct / stoplossPct).toBeGreaterThanOrEqual(2.0); // 2:1 R:R
		});

		it("scores open SGB issues higher than closed ones", () => {
			const openScore = sgbStrat.score({ id: 1, name: "SGB 2024-25 Series I", issuePrice: 12000, issueStatus: "open" });
			const upcomingScore = sgbStrat.score({ id: 2, name: "SGB 2024-25 Series II", issuePrice: 12000, issueStatus: "upcoming" });
			expect(openScore).toBeGreaterThan(upcomingScore);
		});
	});

	describe("2. Fixed Deposit Strategy Credit Quality & Quarterly Compounding", () => {
		const fdStrat = new FixedDepositStrategy();

		it("prioritizes AAA Scheduled Commercial Banks over lower-rated NBFCs despite lower nominal yield", () => {
			const sbiBank = {
				id: "sbi_3y",
				name: "SBI Fixed Deposit",
				issuer: "State Bank of India",
				interestRate: "7.0",
				tenure: "36",
				creditRating: "SOVEREIGN/AAA",
				isBank: true,
			};
			const unratedNbfc = {
				id: "risky_nbfc",
				name: "Speculative NBFC Deposit",
				issuer: "Risky NBFC",
				interestRate: "9.2",
				tenure: "36",
				creditRating: "BBB",
				isBank: false,
			};

			const bankScore = fdStrat.score(sbiBank);
			const nbfcScore = fdStrat.score(unratedNbfc);

			// Pristine AAA bank with DICGC protection should score higher than a BBB NBFC
			expect(bankScore).toBeGreaterThan(nbfcScore);
		});

		afterEach(() => {
			vi.restoreAllMocks();
		});

		it("calculates accurate quarterly compounding maturity rather than simple interest", async () => {
			const principal = 100_000;
			// Quarterly compounding: 100000 * (1 + 8/400)^(4*2) = 100000 * (1.02)^8 ≈ 117,165.94
			// Simple interest would give 100000 * (1 + 0.16) = 116,000 (underestimation of ₹1,165)
			vi.spyOn(db, "select").mockReturnValue({
				from: () => ({
					where: () => ({
						orderBy: () => ({
							limit: async () => [
								{
									id: "fd-hdfc-2y",
									name: "HDFC Bank FD - 2 Year",
									issuer: "HDFC Bank",
									interestRate: "8.0",
									tenure: "24",
									category: "FD",
									assetClass: "fixed_deposit",
									creditRating: "AAA",
									isBank: true,
								},
							],
						}),
					}),
				}),
			} as any);

			const mockContext: any = {
				today: "2026-11-27",
				recentIds: new Set<string>(),
				service: {
					generateRationale: async () => "Safe FD rationale with quarterly compounding.",
				},
			};

			const pick = await fdStrat.generate(mockContext);
			expect(pick).not.toBeNull();
			if (pick) {
				const expectedCompounded = Math.round(principal * Math.pow(1 + 8.0 / 400, 4 * 2) * 100) / 100;
				expect(pick.targetPrice).toBe(expectedCompounded);
				expect((pick.keyMetrics as any).compoundingFrequency).toBe("Quarterly");
				expect((pick.keyMetrics as any).annualizedYieldAPY).toBeGreaterThan((pick.keyMetrics as any).interestRate);
			}
		});
	});

	describe("3. ETF Turnover & Liquidity Gating", () => {
		const etfStrat = new ETFStrategy();

		it("awards substantial bonus to high-turnover institutional ETFs (>= ₹1 Cr daily)", () => {
			const liquidEtf = {
				id: "niftybees",
				name: "Nippon India Nifty 50 BeES ETF",
				lastPrice: "285.50",
				volume: "500000", // Turnover ≈ ₹14.27 Cr
				expenseRatio: "0.04",
				issuer: "Nippon",
			};
			const illiquidEtf = {
				id: "tiny_etf",
				name: "Obscure Sector ETF",
				lastPrice: "520.00",
				volume: "100", // Turnover = ₹52,000 (extremely illiquid)
				expenseRatio: "0.45",
				issuer: "Unknown",
			};

			const liquidScore = etfStrat.score(liquidEtf);
			const illiquidScore = etfStrat.score(illiquidEtf);

			expect(liquidScore).toBeGreaterThan(illiquidScore + 25);
		});
	});

	describe("4. Listed Stock Surveillance (ASM/GSM) & Circuit Lock Gating", () => {
		const stockStrat = pickOfTheDayService.getStrategy("listed_stocks") as StockStrategy;

		it("penalizes stocks flagged in trade-for-trade / surveillance series (BE, BZ, SM, ST)", async () => {
			const normalStock = {
				symbol: "NORMAL_CO",
				currentPrice: "450",
				dayChangePercent: "1.2",
				series: "EQ",
				analystRating: "Buy",
				numberOfAnalysts: 8,
			};
			const surveillanceStock = {
				symbol: "SURVEILLANCE_CO",
				currentPrice: "450",
				dayChangePercent: "1.2",
				series: "BE", // Trade-for-Trade surveillance
				analystRating: "Buy",
				numberOfAnalysts: 8,
			};

			const normalScore = await stockStrat.score(normalStock, null, null, null, null, null, null, false);
			const survScore = await stockStrat.score(surveillanceStock, null, null, null, null, null, null, false);

			expect(survScore).toBeLessThan(normalScore);
		});

		it("penalizes stocks locked at Upper Circuit to prevent unfillable buy calls", async () => {
			const openTradingStock = {
				symbol: "LIQUID_STOCK",
				currentPrice: "600",
				dayChangePercent: "2.4",
				series: "EQ",
				analystRating: "Buy",
				numberOfAnalysts: 5,
				returns1Y: "25",
			};
			const upperCircuitStock = {
				symbol: "CIRCUIT_LOCKED",
				currentPrice: "600",
				dayChangePercent: "4.98", // Locked at 5% circuit
				series: "EQ",
				analystRating: "Buy",
				numberOfAnalysts: 5,
				returns1Y: "25",
			};

			const openScore = await stockStrat.score(openTradingStock, null, null, null, null, null, null, false);
			const circuitScore = await stockStrat.score(upperCircuitStock, null, null, null, null, null, null, false);

			expect(circuitScore).toBeLessThan(openScore);
		});
	});

	describe("5. Derivatives Real-World Bid/Ask Slippage Modeling", () => {
		const derivStrat = new DerivativeStrategy();

		it("prices legs at Ask for BUY and Bid for SELL when order book quotes are available", () => {
			const strategyDef: any = {
				name: "Bull Call Spread",
				strategyType: "BUYER",
				outlook: "bullish",
				volPreference: "low",
				targetMult: 1.8,
				slMult: 0.5,
				legs: [
					{ action: "BUY", type: "CE", strikeOffsetSteps: 0, quantityRatio: 1 },
					{ action: "SELL", type: "CE", strikeOffsetSteps: 1, quantityRatio: 1 },
				],
			};

			const chainWithSpreads = {
				underlyingValue: 24000,
				options: {
					calls: [
						{ strikePrice: 24000, lastPrice: 150, bidPrice: 148, askPrice: 152, openInterest: 10000 },
						{ strikePrice: 24100, lastPrice: 95, bidPrice: 93, askPrice: 97, openInterest: 8000 },
					],
				},
			};

			const payoff = derivStrat.buildLegsAndPayoff(
				"NIFTY",
				strategyDef,
				24000,
				24000,
				100,
				65,
				chainWithSpreads,
				7,
				15,
				"2026-12-03",
			);

			// Buy 24000 CE @ Ask (152) and Sell 24100 CE @ Bid (93)
			// Net debit = 152 - 93 = 59 per unit (rather than 150 - 95 = 55 mid-price)
			expect(payoff.netPremium).toBe(59);
			expect(payoff.totalNetPremium).toBe(Math.round(59 * 65 * 100) / 100);
		});
	});

	describe("6. Bond Seniority & Subordinated Debt Protection", () => {
		const bondStrat = new BondStrategy();

		it("penalizes Tier-II subordinated debt or perpetual instruments", () => {
			const seniorBond = {
				issuerName: "REC Limited Senior Secured NCD",
				securityType: "Secured",
				creditRating: "AAA",
				yieldToMaturity: "7.8",
				maturityDate: "2029-05-15",
				faceValue: "10000",
			};
			const subordinatedBond = {
				issuerName: "Bank Tier II Subordinated Bond",
				securityType: "Unsecured",
				creditRating: "AAA",
				yieldToMaturity: "8.1",
				maturityDate: "2029-05-15",
				faceValue: "1000000",
			};

			const seniorScore = bondStrat.score(seniorBond);
			const subScore = bondStrat.score(subordinatedBond);

			expect(seniorScore).toBeGreaterThan(subScore);
		});
	});

	describe("7. Institutional Fail-Closed Guards (Zero Synthetic Fabrication)", () => {
		const dummyCtx: any = {
			today: "2026-12-02",
			regime: "NORMAL",
			recentIds: new Set<string>(),
			service: pickOfTheDayService,
		};

		it("REITInvITStrategy fails closed (returns null) instead of using synthetic pool when DB is empty/unavailable", async () => {
			const reitStrat = new REITInvITStrategy();
			const res = await reitStrat.generate(dummyCtx);
			expect(res).toBeNull();
		});

		it("FixedDepositStrategy fails closed (returns null) when DB has no FD rows and ALLOW_SYNTHETIC_FD_FALLBACK is unset", async () => {
			const prev = process.env.ALLOW_SYNTHETIC_FD_FALLBACK;
			delete process.env.ALLOW_SYNTHETIC_FD_FALLBACK;
			try {
				const fdStrat = new FixedDepositStrategy();
				const res = await fdStrat.generate(dummyCtx);
				expect(res).toBeNull();
			} finally {
				if (prev !== undefined) process.env.ALLOW_SYNTHETIC_FD_FALLBACK = prev;
			}
		});

		it("SGBStrategy fails closed when live/golden gold price is unavailable instead of returning hardcoded 12487", async () => {
			const sgbStrat = new SGBStrategy();
			vi.spyOn(sgbStrat, "getLivePrice").mockResolvedValue(null);
			const res = await sgbStrat.generate(dummyCtx);
			expect(res).toBeNull();
		});

		it("enrichPicksWithDataSource preserves valid ₹82,500 Gold MCX prices instead of clamping to stale ₹78,250", async () => {
			const goldPick: any = {
				id: 9901,
				category: "commodities",
				instrumentId: "GOLD",
				instrumentName: "MCX Gold Futures",
				symbol: "GOLD",
				recoDate: "2026-12-02",
				recoPrice: "81000.00",
				targetPrice: "85050.00",
				stoplossPrice: "78975.00",
				currentPrice: "82500.00",
				status: "live",
				expiryDate: "2026-12-31",
				keyMetrics: {},
			};

			const { picks } = await enrichPicksWithDataSource([goldPick]);
			expect(Number(picks[0].currentPrice)).not.toBe(78250);
			expect(Number(picks[0].currentPrice)).toBeGreaterThanOrEqual(82500);
		});

		it("StockStrategy.pickBestStockFallback rejects <= ₹50 penny stocks (SABTNL) and returns null instead of publishing junk", async () => {
			const stockStrat = new StockStrategy();
			vi.spyOn(db, "select").mockReturnValue({
				from: () => ({
					where: () => ({
						orderBy: () => ({
							limit: async () => [
								{
									id: "penny-sabtnl",
									symbol: "SABTNL",
									companyName: "Sri Adhikari Brothers Television Network Limited",
									currentPrice: "62.00", // stale DB price > 50
									nseCode: "EQ",
									analystRating: "Strong Buy",
									returns1Y: "120",
									averageVolume: "10000",
									marketCapCategory: "Small Cap",
								},
							],
						}),
					}),
				}),
			} as any);
			vi.spyOn(stockStrat, "score").mockResolvedValue(95);
			// Live market price resolves to ₹11.91 (penny stock)
			vi.spyOn(stockStrat, "getLivePrice").mockResolvedValue(11.91);

			const res = await (stockStrat as any).pickBestStockFallback(dummyCtx);
			expect(res).toBeNull();
		});

		it("rejects NSE Emerge SME & sub-₹500 Cr micro-caps (e.g. Rama Telecom / RTL) in both Rupees and Crores units", async () => {
			const { checkInstitutionalPotdEligibility, normalizeMarketCapCrores } = await import(
				"../services/picks/stock-strategy"
			);

			expect(normalizeMarketCapCrores("1400000000")).toBeCloseTo(140, 2); // ₹140 Cr stored in Rupees
			expect(normalizeMarketCapCrores("140")).toBeCloseTo(140, 2); // ₹140 Cr stored in Crores
			expect(normalizeMarketCapCrores("1995000")).toBeCloseTo(1995000, 2); // Reliance stored in Crores

			// Rama Telecom (NSE SME, series SM)
			expect(checkInstitutionalPotdEligibility({ symbol: "RTL", series: "SM", exchange: "NSE", marketCapValue: "1450000000" }).eligible).toBe(false);
			// Sub-₹500 Cr stored in Rupees even if series defaults to EQ
			expect(checkInstitutionalPotdEligibility({ symbol: "RTL", series: "EQ", exchange: "NSE", marketCapValue: "1450000000" }).eligible).toBe(false);
			// Sub-₹500 Cr stored in Crores
			expect(checkInstitutionalPotdEligibility({ symbol: "RTL", series: "EQ", exchange: "NSE", marketCapValue: "145" }).eligible).toBe(false);
			// Micro Cap category
			expect(checkInstitutionalPotdEligibility({ symbol: "MICROX", series: "EQ", marketCapCategory: "Micro Cap" }).eligible).toBe(false);
			// Eligible mainboard ₹650 Cr Small Cap (Rupees) and ₹19.95L Cr Large Cap (Crores)
			expect(checkInstitutionalPotdEligibility({ symbol: "GOODSM", series: "EQ", exchange: "NSE", marketCapCategory: "Small Cap", marketCapValue: "6500000000" }).eligible).toBe(true);
			expect(checkInstitutionalPotdEligibility({ symbol: "RELIANCE", series: "EQ", exchange: "NSE", marketCapCategory: "Large Cap", marketCapValue: "1995000" }).eligible).toBe(true);
		});

		it("rejects synthetic/invalid bond ISINs (INEII4HDYNXX) and unrealistic AAA coupons", async () => {
			const { isValidIndianBondIsin, isRealisticBondYield } = await import(
				"../services/picks/bond-strategy"
			);

			expect(isValidIndianBondIsin("INEII4HDYNXX")).toBe(false); // synthetic placeholder
			expect(isValidIndianBondIsin("INE002A08534")).toBe(true);  // valid ISO-6166 Reliance NCD ISIN
			expect(isValidIndianBondIsin("IN0020240019")).toBe(true);  // valid ISO-6166 G-Sec ISIN
			expect(isValidIndianBondIsin("INVALID")).toBe(false);

			expect(isRealisticBondYield("AAA", 10.26, 10.26)).toBe(false); // AAA > 9.75% rejected
			expect(isRealisticBondYield("AAA", 7.45, 7.52)).toBe(true);
			expect(isRealisticBondYield("AA", 10.25, 10.50)).toBe(true);
		});

		it("rejects numeric AMFI scheme codes (151857, 121146) as ETF symbols and accepts NSE tickers", async () => {
			const { isValidNseEtfSymbol } = await import("../services/picks/etf-strategy");

			expect(isValidNseEtfSymbol("151857")).toBe(false);
			expect(isValidNseEtfSymbol("121146")).toBe(false);
			expect(isValidNseEtfSymbol("ICICISENSX")).toBe(true);
			expect(isValidNseEtfSymbol("NIFTYBEES")).toBe(true);
			expect(isValidNseEtfSymbol("BANKBEES")).toBe(true);
		});

		it("GlobalStockStrategy rejects ETFs (QQQ) and fails closed when DB has no eligible equity rows", async () => {
			const { GlobalStockStrategy } = await import("../services/picks/global-stock-strategy");
			const prev = process.env.ALLOW_SYNTHETIC_GLOBAL_FALLBACK;
			delete process.env.ALLOW_SYNTHETIC_GLOBAL_FALLBACK;
			try {
				vi.spyOn(db, "execute").mockResolvedValue({
					rows: [
						{ id: "qqq-etf", name: "Invesco QQQ Trust (NASDAQ-100)", symbol: "QQQ", lastPrice: "510", market: "us" },
					],
				} as any);
				const gStrat = new GlobalStockStrategy();
				const res = await gStrat.generate(dummyCtx);
				expect(res).toBeNull();
			} finally {
				if (prev !== undefined) process.env.ALLOW_SYNTHETIC_GLOBAL_FALLBACK = prev;
			}
		});

		it("CurrencyIrdStrategy fails closed (returns null) when derivative_contracts DB has no live rows", async () => {
			const { CurrencyIrdStrategy } = await import("../services/picks/currency-ird-strategy");
			const prev = process.env.ALLOW_SYNTHETIC_CDS_FALLBACK;
			delete process.env.ALLOW_SYNTHETIC_CDS_FALLBACK;
			try {
				vi.spyOn(db, "select").mockReturnValue({
					from: () => ({
						where: () => ({
							orderBy: () => ({
								limit: async () => [],
							}),
						}),
					}),
				} as any);
				const cStrat = new CurrencyIrdStrategy();
				const res = await cStrat.generate(dummyCtx);
				expect(res).toBeNull();
			} finally {
				if (prev !== undefined) process.env.ALLOW_SYNTHETIC_CDS_FALLBACK = prev;
			}
		});

		it("DerivativeStrategy intraday and credit spreads both enforce >= 1.50x Risk-to-Reward", async () => {
			const derivStrat = new DerivativeStrategy();
			const stubCtx: any = {
				...dummyCtx,
				service: {
					generateRationale: async () => "Institutional derivative payoff rationale.",
				},
			};
			const intraday = await derivStrat.generateFallbackPick(stubCtx, undefined, "intraday", "BUYER");
			expect(intraday).not.toBeNull();
			if (intraday) {
				const rr = (intraday.targetPrice - intraday.recoPrice) / Math.max(intraday.recoPrice - intraday.stoplossPrice, 0.01);
				expect(rr).toBeGreaterThanOrEqual(1.49);
			}

			const weeklySeller = await derivStrat.generateFallbackPick(stubCtx, undefined, "ultra_short_term", "SELLER");
			expect(weeklySeller).not.toBeNull();
			if (weeklySeller) {
				const rr = (weeklySeller.recoPrice - weeklySeller.targetPrice) / Math.max(weeklySeller.stoplossPrice - weeklySeller.recoPrice, 0.01);
				expect(rr).toBeGreaterThanOrEqual(1.49);
			}
		});
	});

	describe("8. StockStrategy Institutional Guardrails (potd-stocks-v3.3)", () => {
		it("blocks illiquid ADTV, parabolic RSI >= 78, deep sub-200DMA downtrend, overvaluation, and distressed solvency/pledge", async () => {
			const {
				evaluateStockInstitutionalGuardrails,
				POTD_STOCKS_ENGINE_VERSION,
			} = await import("../services/picks/stock-strategy");

			// Toxic small-cap failing every institutional gate simultaneously
			const toxicReport = evaluateStockInstitutionalGuardrails({
				symbol: "TOXICSM",
				currentPrice: 200,
				timeHorizon: "short_term",
				broadSectorId: "auto_infra",
				isLargeCap: false,
				averageVolume: 20_000, // ₹40 Lakh ADTV (< ₹2 Cr floor)
				rsi: 82, // Parabolic overbought (>= 78)
				sma200: 260, // CMP 200 < 0.85 * 260 (221) -> falling knife
				fairValueUpsidePct: -32, // Overvalued by 32% vs 6-model fair value
				debtToEquity: 3.4, // Excessive non-BFSI leverage (> 2.5)
				promoterPledgePct: 35, // Distressed promoter pledge (>= 25%)
			});

			expect(toxicReport.passed).toBe(false);
			expect(toxicReport.engineVersion).toBe(POTD_STOCKS_ENGINE_VERSION);
			expect(toxicReport.failedGuardrails).toContain("ADTV_POSITIONAL_LIQUIDITY_VETO");
			expect(toxicReport.failedGuardrails).toContain("RSI_PARABOLIC_EXHAUSTION_VETO");
			expect(toxicReport.failedGuardrails).toContain("STRUCTURAL_DOWNTREND_VETO");
			expect(toxicReport.failedGuardrails).toContain("FAIR_VALUE_OVERVALUATION_VETO");
			expect(toxicReport.failedGuardrails).toContain("SOLVENCY_LEVERAGE_VETO");
			expect(toxicReport.failedGuardrails).toContain("PROMOTER_PLEDGE_VETO");
		});

		it("exempts BFSI banks from non-BFSI Debt-to-Equity veto and passes healthy institutional blue-chips", async () => {
			const { evaluateStockInstitutionalGuardrails } = await import("../services/picks/stock-strategy");

			const bankReport = evaluateStockInstitutionalGuardrails({
				symbol: "HDFCBANK",
				currentPrice: 1750,
				timeHorizon: "medium_term",
				broadSectorId: "banking_finance",
				isLargeCap: true,
				averageVolume: 12_000_000, // ₹2,100 Cr ADTV
				rsi: 56,
				sma200: 1680,
				fairValueUpsidePct: 14.5,
				debtToEquity: 6.2, // Normal banking leverage — must NOT trigger non-BFSI veto
				promoterPledgePct: 0,
			});

			expect(bankReport.passed).toBe(true);
			expect(bankReport.failedGuardrails).toHaveLength(0);
		});

		it("enforces ₹10 Cr intraday ADTV floor and throttles high-beta intraday calls during elevated VIX / risk_off", async () => {
			const { evaluateStockInstitutionalGuardrails } = await import("../services/picks/stock-strategy");

			// Intraday candidate with ₹3 Cr ADTV -> blocked for intraday MIS AND flagged for positional CNC downgrade
			const lowAdtvIntraday = evaluateStockInstitutionalGuardrails({
				symbol: "MIDLIQ",
				currentPrice: 500,
				timeHorizon: "intraday",
				broadSectorId: "information_technology",
				isLargeCap: false,
				averageVolume: 60_000, // ₹3 Cr (< ₹10 Cr intraday floor, >= ₹2 Cr positional floor)
				rsi: 62,
			});
			expect(lowAdtvIntraday.passed).toBe(false);
			expect(lowAdtvIntraday.failedGuardrails).toContain("ADTV_INTRADAY_LIQUIDITY_VETO");
			expect(lowAdtvIntraday.convertIntradayToPositional).toBe(true);

			// High-beta liquid intraday call during VIX = 25 -> throttled to positional CNC
			const highVixIntraday = evaluateStockInstitutionalGuardrails({
				symbol: "TATAMOTORS",
				currentPrice: 900,
				timeHorizon: "intraday",
				broadSectorId: "auto_infra",
				isLargeCap: true,
				averageVolume: 5_000_000, // ₹450 Cr ADTV
				rsi: 60,
				beta: 1.55,
				indiaVix: 25,
				isRiskOffRegime: true,
			});
			expect(highVixIntraday.passed).toBe(true);
			expect(highVixIntraday.convertIntradayToPositional).toBe(true);
			expect(highVixIntraday.warnings.length).toBeGreaterThan(0);
		});

		it("blocks InvITs, REITs, and ETFs (CAPINVIT / CAPITAL INFRA TRUST / BANKBEES) from listed_stocks POTD", async () => {
			const { checkInstitutionalPotdEligibility } = await import("../services/picks/stock-strategy");

			// Exact 08-Dec-2026 live regression: CAPINVIT (CAPITAL INFRA TRUST) must be rejected
			const capinvit = checkInstitutionalPotdEligibility({
				symbol: "CAPINVIT",
				companyName: "CAPITAL INFRA TRUST",
				series: "EQ",
				exchange: "NSE",
				marketCapCategory: "Mid Cap",
				marketCapValue: "25000000000",
			});
			expect(capinvit.eligible).toBe(false);
			expect(capinvit.reason).toContain("Non-equity instrument");

			// REIT / InvIT exchange series IV & RR and ETFs must also be rejected
			expect(checkInstitutionalPotdEligibility({ symbol: "EMBASSY", companyName: "Embassy Office Parks REIT", series: "RR" }).eligible).toBe(false);
			expect(checkInstitutionalPotdEligibility({ symbol: "BANKBEES", companyName: "Nippon India ETF Bank BeES", series: "EQ" }).eligible).toBe(false);
			expect(checkInstitutionalPotdEligibility({ symbol: "INFY", companyName: "Infosys Limited", series: "EQ", marketCapValue: "765000" }).eligible).toBe(true);
		});
	});
});
