import { describe, it, expect } from "vitest";
import { withEngineEnvelope, withEngineEnvelopeSync } from "../services/engine-envelope";
import { telemetryBus } from "../services/engine-telemetry-bus";
import { checkRiskBudget } from "../services/portfolio-risk-guard";
import { generateSmartRoutingPlan, SOR_ENGINE_VERSION } from "../services/execution/smart-order-routing-engine";
import { ProposalExecutionEngine } from "../services/proposal-execution-engine";

describe("Institutional P0 Engine Upgrades (GCR v1.0 + SEBI Standard)", () => {
	describe("1. GCR v1.0 Engine Execution Envelope", () => {
		it("wraps async engines with version, timestamp, explainability, and telemetry", async () => {
			const res = await withEngineEnvelope(
				{
					engineId: "test-institutional-engine",
					engineName: "Test Institutional Engine",
					engineVersion: "2.1.0",
					category: "Portfolio",
					inputsUsed: { capital: 500000 },
					formulaApplied: "Nav = Capital * (1 + r)",
					calculationTimestamp: "2026-12-06T12:00:00.000Z",
					getIntermediateSteps: (d) => ({ computed: d.value }),
				},
				async () => ({ value: 560000 }),
			);

			expect(res.engine_version).toBe("2.1.0");
			expect(res.calculation_timestamp).toBe("2026-12-06T12:00:00.000Z");
			expect(res.data.value).toBe(560000);
			expect(res.explainability.inputs_used).toEqual({ capital: 500000 });
			expect(res.explainability.intermediate_steps).toEqual({ computed: 560000 });
			expect(res.meta.degraded).toBe(false);

			const status = telemetryBus.getStatus("test-institutional-engine");
			expect(status.reportCount).toBeGreaterThanOrEqual(1);
		});

		it("retries transient failures with exponential backoff and succeeds", async () => {
			let attempts = 0;
			const res = await withEngineEnvelope(
				{
					engineId: "test-retry-engine",
					engineName: "Test Retry Engine",
					engineVersion: "1.0.0",
					category: "Data Quality",
					inputsUsed: {},
					formulaApplied: "RetryTest",
					maxRetries: 2,
					baseBackoffMs: 5,
				},
				async () => {
					attempts++;
					if (attempts === 1) {
						throw new Error("503 Service Temporarily Unavailable");
					}
					return { ok: true };
				},
			);

			expect(attempts).toBe(2);
			expect(res.data.ok).toBe(true);
			expect(res.meta.retry_attempts).toBe(1);
			expect(res.meta.degraded).toBe(false);
		});

		it("falls back gracefully without crashing on permanent failure", async () => {
			const res = await withEngineEnvelope(
				{
					engineId: "test-fallback-engine",
					engineName: "Test Fallback Engine",
					engineVersion: "1.0.0",
					category: "Portfolio",
					inputsUsed: { symbol: "TCS" },
					formulaApplied: "PrimaryPrice",
					fallback: () => ({ price: 4000, source: "cached_close" }),
				},
				async () => {
					throw new Error("Upstream provider offline");
				},
			);

			expect(res.meta.degraded).toBe(true);
			expect(res.data.source).toBe("cached_close");
			expect(res.meta.warnings.length).toBeGreaterThan(0);
		});

		it("supports synchronous deterministic execution via withEngineEnvelopeSync", () => {
			const res = withEngineEnvelopeSync(
				{
					engineId: "test-sync-engine",
					engineName: "Test Sync Engine",
					engineVersion: "1.0.0",
					category: "Risk & Regime",
					inputsUsed: { x: 10 },
					formulaApplied: "x * 2",
				},
				() => 20,
			);
			expect(res.data).toBe(20);
			expect(res.meta.degraded).toBe(false);
		});
	});

	describe("2. Portfolio Risk Guard v2.0 — Covariance Matrix & Cornish-Fisher VaR/CVaR", () => {
		const twoAssetHoldings = [
			{ name: "Nifty 50 ETF", weight: 50, beta: 1.0, sector: "Equity", type: "equity" },
			{ name: "Gold ETF", weight: 50, beta: 0.0, sector: "Commodity", type: "gold" },
		];

		it("uses w^T Sigma w covariance volatility and captures diversification benefit", () => {
			// Equity vol = 20% (var 0.04), Gold vol = 12% (var 0.0144), negative cov = -0.006
			const negCorrCov = [
				[0.04, -0.006],
				[-0.006, 0.0144],
			];
			const posCorrCov = [
				[0.04, 0.018],
				[0.018, 0.0144],
			];

			const hedged = checkRiskBudget("cov-hedged", "moderate", twoAssetHoldings, {
				covarianceMatrix: negCorrCov,
				calculationTimestamp: "2026-12-06T12:00:00.000Z",
			});
			const unhedged = checkRiskBudget("cov-unhedged", "moderate", twoAssetHoldings, {
				covarianceMatrix: posCorrCov,
				calculationTimestamp: "2026-12-06T12:00:00.000Z",
			});

			expect(hedged.metrics.volatilityModel).toBe("covariance_matrix");
			expect(hedged.metrics.estimatedVolatility).toBeLessThan(unhedged.metrics.estimatedVolatility);
			expect(hedged.metrics.cvar95Pct).toBeGreaterThan(hedged.metrics.var95Pct);
			expect(hedged.engine_version).toContain("v2.0");
			expect(hedged.calculation_timestamp).toBe("2026-12-06T12:00:00.000Z");
			expect(hedged.explainability.inputs_used.hasCovarianceMatrix).toBe(true);
		});

		it("reflects fat tails in Cornish-Fisher VaR95/CVaR95 when excess kurtosis is positive", () => {
			const gaussian = checkRiskBudget("cf-gauss", "moderate", twoAssetHoldings, {
				portfolioSkewness: 0,
				portfolioExcessKurtosis: 0,
			});
			const fatTail = checkRiskBudget("cf-fattail", "moderate", twoAssetHoldings, {
				portfolioSkewness: -0.5,
				portfolioExcessKurtosis: 4.0,
			});

			expect(fatTail.metrics.var95Pct).toBeGreaterThan(gaussian.metrics.var95Pct);
			expect(fatTail.metrics.cvar95Pct).toBeGreaterThan(gaussian.metrics.cvar95Pct);
		});

		it("safely falls back to beta+idiosyncratic model when covariance matrix is malformed", () => {
			const report = checkRiskBudget("cov-bad", "moderate", twoAssetHoldings, {
				covarianceMatrix: [[0.04]], // wrong dimensions
			});
			expect(report.metrics.volatilityModel).toBe("beta_idiosyncratic_fallback");
			expect(report.metrics.estimatedVolatility).toBeGreaterThan(0);
		});
	});

	describe("3. Smart Order Routing v2.0 — VWAP, Almgren-Chriss & SEBI Algo OTR", () => {
		const sampleNseBook = {
			exchange: "NSE" as const,
			symbol: "RELIANCE",
			lastTradedPrice: 2800,
			dayVolume: 100000,
			bids: [
				{ price: 2799.5, quantity: 3000 },
				{ price: 2799.0, quantity: 5000 },
				{ price: 2798.5, quantity: 10000 },
			],
			asks: [
				{ price: 2800.5, quantity: 3000 },
				{ price: 2801.0, quantity: 5000 },
				{ price: 2801.5, quantity: 10000 },
			],
		};

		it("generates U-shaped VWAP slices and SEBI OTR compliance metadata", () => {
			const plan = generateSmartRoutingPlan({
				symbol: "RELIANCE",
				side: "BUY",
				quantity: 10000,
				executionAlgo: "VWAP",
				nseBook: sampleNseBook,
			});

			expect(plan.engine_version).toBe(SOR_ENGINE_VERSION);
			expect(plan.isSlicingRecommended).toBe(true);
			expect(plan.recommendedSlices.length).toBe(5);
			const totalQty = plan.recommendedSlices.reduce((s, sl) => s + sl.quantity, 0);
			expect(totalQty).toBe(10000);
			// U-shaped: open & close slices larger than midday slice
			expect(plan.recommendedSlices[0].quantity).toBeGreaterThan(plan.recommendedSlices[2].quantity);
			expect(plan.recommendedSlices[4].quantity).toBeGreaterThan(plan.recommendedSlices[2].quantity);
			expect(plan.sebiAlgoCompliance.algoId).toBe("FINTEKPRO-SOR-VWAP-V2");
			expect(plan.sebiAlgoCompliance.otrCompliant).toBe(true);
			expect(plan.sebiAlgoCompliance.staticIpRequired).toBe(true);
		});

		it("generates front-loaded Almgren-Chriss trajectory based on urgency", () => {
			const plan = generateSmartRoutingPlan({
				symbol: "RELIANCE",
				side: "SELL",
				quantity: 12000,
				executionAlgo: "ALMGREN_CHRISS",
				urgency: 0.9,
				nseBook: sampleNseBook,
			});

			expect(plan.recommendedSlices.length).toBe(5);
			expect(plan.recommendedSlices.reduce((s, sl) => s + sl.quantity, 0)).toBe(12000);
			expect(plan.recommendedSlices[0].quantity).toBeGreaterThan(plan.recommendedSlices[4].quantity);
			expect(plan.sebiAlgoCompliance.algoId).toBe("FINTEKPRO-SOR-ALMGREN_CHRISS-V2");
		});
	});

	describe("4. Proposal Execution Engine v2.0 — Idempotent Checkout", () => {
		it("replays identical order on duplicate checkout with same idempotencyKey", () => {
			const engine = new ProposalExecutionEngine();
			const cart = engine.addToCart({
				userId: "client-idem-1",
				items: [
					{
						productType: "mutual_fund",
						productCode: "INF179K01BB8",
						productName: "HDFC Top 100 Fund",
						investmentType: "lumpsum",
						amount: 150000,
					},
				],
			});

			const first = engine.checkout({
				userId: "client-idem-1",
				cartId: cart.id,
				paymentMethod: "upi",
				idempotencyKey: "req-idem-001",
				makerCheckerEnabled: true,
			});

			// Replay after cart was already cleared — must return same order, not throw "Cart is empty"
			const replay = engine.checkout({
				userId: "client-idem-1",
				cartId: cart.id,
				paymentMethod: "upi",
				idempotencyKey: "req-idem-001",
				makerCheckerEnabled: true,
			});

			expect(replay.id).toBe(first.id);
			expect(replay.totalAmount).toBe(150000);
		});
	});
});
