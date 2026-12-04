/**
 * @file institutional-fleet-hardening.test.ts
 * @description Regression test suite verifying Sprint 1–4 institutional-grade fixes
 *              across Execution, Tax, Quant, Risk, Order Routing, Regime, and Macro engines.
 */

import { describe, it, expect } from "vitest";
import { optimizeTaxLossHarvesting } from "../services/tax/tax-loss-harvesting-engine";
import { calculateTailRiskAndStress } from "../services/quant/tail-risk-stress-engine";
import { checkRiskBudget } from "../services/portfolio-risk-guard";
import { generateSmartRoutingPlan } from "../services/execution/smart-order-routing-engine";
import { macroRegimeClassifier } from "../services/picks/macro-regime-classifier";
import { usMacroIndicatorsService } from "../services/macro/us-macro-indicators-service";
import { globalCreditCycleService } from "../services/macro/global-credit-cycle-service";
import { globalFiiTrackerEngine } from "../services/macro/global-fii-tracker-engine";
import { msciFactorService } from "../services/macro/msci-factor-service";
import { AUTHORITATIVE_POLICY_RATES } from "../services/macro/central-bank-policy-service";
import { longShortAlgoEngine } from "../services/derivatives/long-short-algo-engine";

describe("Institutional Fleet Hardening Regression Suite (Sprints 1-4)", () => {
	describe("Sprint 1: Tax-Loss Harvesting Engine (Indian Income Tax Act compliance)", () => {
		it("enforces cumulative ₹1.25L Sec 112A LTCG exemption across multiple lots (no double-counting)", () => {
			const res = optimizeTaxLossHarvesting(
				[
					{
						lotId: "L1",
						symbol: "HDFCBANK",
						assetType: "EQUITY",
						buyDate: "2024-01-10",
						buyPrice: 1000,
						quantity: 100,
						currentPrice: 2000, // +₹1,00,000 gain
					},
					{
						lotId: "L2",
						symbol: "ICICIBANK",
						assetType: "EQUITY",
						buyDate: "2024-01-10",
						buyPrice: 1000,
						quantity: 100,
						currentPrice: 2000, // +₹1,00,000 gain (exceeds remaining ₹25,000 pool)
					},
				],
				{ realizedStcg: 0, realizedLtcg: 0 },
				"2026-12-04",
			);

			const l1 = res.recommendations.find((r) => r.lotId === "L1")!;
			const l2 = res.recommendations.find((r) => r.lotId === "L2")!;
			expect(l1.action).toBe("REALIZE_EXEMPT_LTCG");
			expect(l2.action).toBe("HOLD");
			// 4% Health & Education Cess applied: 100,000 * 12.5% * 1.04 = ₹13,000
			expect(l1.estimatedTaxSaved).toBeCloseTo(13000, 1);
			expect(res.intermediate_steps.unusedLtcgExemption).toBe(25000);
		});

		it("treats Gold/Debt ETFs as non-equity (no Sec 112A equity LTCG exemption)", () => {
			const res = optimizeTaxLossHarvesting(
				[
					{
						lotId: "G1",
						symbol: "GOLDBEES",
						assetType: "ETF",
						buyDate: "2024-05-01",
						buyPrice: 50,
						quantity: 1000,
						currentPrice: 80, // +₹30,000 gain on Gold ETF
					},
				],
				{ realizedStcg: 0, realizedLtcg: 0 },
				"2026-12-04",
			);
			expect(res.recommendations[0].action).toBe("HOLD");
		});
	});

	describe("Sprint 1: Long-Short Algo Engine (Suitability, Approval Token & Live Quarantine)", () => {
		it("fails closed when suitability profile is missing or non-aggressive", async () => {
			const signals = await longShortAlgoEngine.getActiveSignals();
			await expect(
				longShortAlgoEngine.stageBasket({
					signalId: signals[0].id,
					userId: "user-1",
					lots: 1,
				}),
			).rejects.toThrow(/SUITABILITY_GATE_FAILED|SUITABILITY_DENIED|F&O/i);
		});

		it("requires matching clientApprovalToken and quarantines live execution by default", async () => {
			const signals = await longShortAlgoEngine.getActiveSignals();
			const staged = await longShortAlgoEngine.stageBasket({
				signalId: signals[0].id,
				userId: "user-agg-1",
				lots: 1,
				clientRiskProfile: "aggressive",
				isFnoCleared: true,
			});
			expect(staged.status).toBe("STAGED");

			// Reject missing/wrong approval token
			await expect(
				longShortAlgoEngine.executeBasket({
					basket: staged,
					userId: "user-agg-1",
					confirmedVia: "CLIENT_1CLICK_AUTH",
					clientApprovalToken: "WRONG_TOKEN",
					paperMode: true,
				}),
			).rejects.toThrow(/APPROVAL_TOKEN|token/i);

			// Live execution quarantined unless FINTEK_ENABLE_LIVE_LONG_SHORT === "true"
			await expect(
				longShortAlgoEngine.executeBasket({
					basket: staged,
					userId: "user-agg-1",
					confirmedVia: "CLIENT_1CLICK_AUTH",
					clientApprovalToken: staged.clientApprovalToken,
					paperMode: false,
				}),
			).rejects.toThrow(/LIVE_EXECUTION_QUARANTINED|quarantined|paper/i);
		});
	});

	describe("Sprint 2: Tail-Risk Cornish-Fisher Left-Tail Sign & Portfolio Risk Guard", () => {
		it("widens VaR (more negative) under negative skewness rather than shrinking it", () => {
			// Symmetric returns vs negatively skewed crash-prone returns with similar variance
			const symmetric = Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? 0.01 : -0.01));
			const negSkew = [
				...Array.from({ length: 36 }, () => 0.004),
				-0.05,
				-0.06,
				-0.045,
				-0.055,
			];
			const symRes = calculateTailRiskAndStress([
				{ symbol: "NIFTY", name: "Nifty 50", weight: 1, assetClass: "LARGE_CAP", historicalDailyReturns: symmetric },
			]);
			const skewRes = calculateTailRiskAndStress([
				{ symbol: "NIFTY", name: "Nifty 50", weight: 1, assetClass: "LARGE_CAP", historicalDailyReturns: negSkew },
			]);
			// Negative skewness must widen 99% Cornish-Fisher VaR strictly beyond symmetric baseline
			expect(Math.abs(skewRes.varMetrics.confidence99_dailyVaRPct)).toBeGreaterThan(
				Math.abs(symRes.varMetrics.confidence99_dailyVaRPct),
			);
			expect(Math.abs(skewRes.varMetrics.cvar99_expectedShortfallPct)).toBeGreaterThan(
				Math.abs(symRes.varMetrics.cvar99_expectedShortfallPct),
			);
		});

		it("rejects negative weights and enforces maxDrawdown & idiosyncratic single-stock risk", () => {
			const negWeightReport = checkRiskBudget("p-neg", "moderate", [
				{ name: "HDFCBANK", weight: -10, beta: 1.0, sector: "Banking" },
				{ name: "TCS", weight: 110, beta: 0.9, sector: "IT" },
			]);
			expect(negWeightReport.approved).toBe(false);
			expect(negWeightReport.hardBreaches.some((b) => b.field === "invalidWeight")).toBe(true);

			// Concentrated single-stock 100% weight should show realistic idiosyncratic vol > 15% even with beta 0.5
			const singleStock = checkRiskBudget("p-single", "conservative", [
				{ name: "STOCKA", weight: 100, beta: 0.5, sector: "Pharma" },
			]);
			expect(singleStock.approved).toBe(false);
			expect(singleStock.metrics.estimatedVolatility).toBeGreaterThan(18);
		});
	});

	describe("Sprint 2: Smart Order Routing (Crossed Book, Staleness & Full-Depth VWAP)", () => {
		it("rejects crossed NSE order books and stale quotes", () => {
			expect(() =>
				generateSmartRoutingPlan({
					symbol: "RELIANCE",
					side: "BUY",
					quantity: 100,
					nseBook: {
						exchange: "NSE",
						symbol: "RELIANCE",
						bids: [{ price: 2505, quantity: 100 }],
						asks: [{ price: 2500, quantity: 100 }], // crossed!
						lastTradedPrice: 2502,
						dayVolume: 1_000_000,
					},
				}),
			).toThrow(/CROSSED_ORDER_BOOK/);

			expect(() =>
				generateSmartRoutingPlan({
					symbol: "RELIANCE",
					side: "BUY",
					quantity: 100,
					nseBook: {
						exchange: "NSE",
						symbol: "RELIANCE",
						bids: [{ price: 2499, quantity: 100 }],
						asks: [{ price: 2500, quantity: 100 }],
						lastTradedPrice: 2500,
						dayVolume: 1_000_000,
						quoteTimestampMs: Date.now() - 30_000,
					} as any,
				}),
			).toThrow(/STALE_ORDER_BOOK/);
		});

		it("routes by full depth-weighted VWAP rather than falling for a 1-share L1 BSE trap", () => {
			const plan = generateSmartRoutingPlan({
				symbol: "INFY",
				side: "BUY",
				quantity: 500,
				nseBook: {
					exchange: "NSE",
					symbol: "INFY",
					bids: [{ price: 1899.5, quantity: 1000 }],
					asks: [{ price: 1900.0, quantity: 1000 }], // deep liquidity at 1900
					lastTradedPrice: 1900,
					dayVolume: 5_000_000,
				},
				bseBook: {
					exchange: "BSE",
					symbol: "INFY",
					bids: [{ price: 1899.0, quantity: 100 }],
					asks: [
						{ price: 1899.9, quantity: 1 }, // L1 bait (1 share)
						{ price: 1920.0, quantity: 1000 }, // huge slippage at L2
					],
					lastTradedPrice: 1900,
					dayVolume: 200_000,
				},
			});
			expect(plan.selectedPrimaryExchange).toBe("NSE");
		});
	});

	describe("Sprint 3 & 4: Regime & Macro Fleet Calibration, Provenance & Canonical Rates", () => {
		it("does not emit high-confidence REFLATION when MacroRegimeClassifier receives empty inputs {}", () => {
			const result = macroRegimeClassifier.classify({});
			expect(result.confidenceScore).toBeLessThanOrEqual(50);
		});

		it("maps STAGFLATION_WARNING to DECELERATING (not ACCELERATING) in USME", () => {
			const stagflation = usMacroIndicatorsService.evaluateUsMacro(
				{ wageGrowthYoYPct: 4.6, sahmRuleValuePct: 0.30 },
				{ corePceYoYPct: 3.5 },
			);
			expect(stagflation.usMacroRegime).toBe("STAGFLATION_WARNING");
			expect(stagflation.downstreamFeeds.aiRegimeFeed.usGrowthBias).toBe("DECELERATING");
			expect(stagflation.monetary.fedFundsRatePct).toBe(AUTHORITATIVE_POLICY_RATES.FED.policyRatePct);
		});

		it("formats negative China credit impulse cleanly without +- double signs in GCCE", () => {
			const report = globalCreditCycleService.evaluateCreditCycle({ chinaCreditImpulsePct: -4.2 });
			const p3 = report.pillars.find((p) => p.pillarId === "P3_CREDIT_IMPULSE")!;
			expect(String(p3.observedValue)).not.toContain("+-");
			expect(String(p3.observedValue)).toContain("CN: -4.2%");
		});

		it("computes consistent dynamic explainability and honest provenance in GlobalFiiTracker & MsciFactorService", async () => {
			const fii = await globalFiiTrackerEngine.getGlobalFiiReport(true);
			const india = fii.scorecards.find((s) => s.countryCode === "IN")!;
			expect(fii.explainability.intermediateSteps).toContain(`${india.compositeFiiScore}/100`);
			expect(fii.dataProvenance?.disclaimer).toContain("SEBI");

			const msci = await msciFactorService.getGlobalCountryReport(true);
			const inCountry = msci.countryMarkets.find((c) => c.countryCode === "IN")!;
			const usCountry = msci.countryMarkets.find((c) => c.countryCode === "US")!;
			expect(inCountry.centralBankPolicyRate).toBe(AUTHORITATIVE_POLICY_RATES.RBI.policyRatePct);
			expect(usCountry.centralBankPolicyRate).toBe(AUTHORITATIVE_POLICY_RATES.FED.policyRatePct);
			expect(msci.meta.dataSource).toContain("STATIC_BENCHMARK");
		});
	});
});
