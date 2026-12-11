import { describe, expect, it } from "vitest";
import { evaluateStockInstitutionalGuardrails } from "../services/picks/stock-strategy";
import { volatilityPositionSizingEngine } from "../services/picks/volatility-position-sizing";
import {
	SuitabilityValidator,
	normalizeRiskProfile,
	normalizeInvestmentHorizon,
} from "../services/ai-governance/validators/suitability-validator";
import { FinancialValidator } from "../services/ai-governance/validators/financial-validator";

describe("Phase 1 Institutional Hardening (P0)", () => {
	describe("1.1 Stock Guardrails & Position Sizing Wiring", () => {
		it("fails closed on missing ADV for non-large-cap and intraday candidates", () => {
			const intradayNoAdv = evaluateStockInstitutionalGuardrails({
				currentPrice: 500,
				averageVolume: null,
				timeHorizon: "intraday",
				isLargeCap: false,
			});
			expect(intradayNoAdv.passed).toBe(false);
			expect(intradayNoAdv.failedGuardrails).toContain("ADTV_INTRADAY_LIQUIDITY_VETO");

			const smallCapPositionalNoAdv = evaluateStockInstitutionalGuardrails({
				currentPrice: 250,
				averageVolume: null,
				timeHorizon: "short_term",
				isLargeCap: false,
			});
			expect(smallCapPositionalNoAdv.passed).toBe(false);
			expect(smallCapPositionalNoAdv.failedGuardrails).toContain("ADTV_POSITIONAL_LIQUIDITY_VETO");
		});

		it("sizes using real beta (not annualized volatility) and real ADV", () => {
			const lowBetaHighAdv = volatilityPositionSizingEngine.calculateSizing(
				"RELIANCE",
				1300,
				1235, // 5% SL
				8_000_000, // ₹1040 Cr ADTV
				0.75, // real beta
			);
			const highBetaLowAdv = volatilityPositionSizingEngine.calculateSizing(
				"MIDCAPXYZ",
				200,
				190, // 5% SL
				20_000, // ₹40L ADTV
				1.6, // real beta
			);
			expect(lowBetaHighAdv.liquidityTier).toBe("HIGHLY_LIQUID");
			expect(highBetaLowAdv.liquidityTier).toBe("ILLIQUID_CAUTION");
			expect(lowBetaHighAdv.recommendedWeightPct).toBeGreaterThanOrEqual(highBetaLowAdv.recommendedWeightPct);
		});
	});

	describe("1.4 AI Governance Suitability & Financial Validators", () => {
		it("canonicalizes POTD risk_profile and horizon labels and blocks options for conservative users", async () => {
			expect(normalizeRiskProfile("conservative")).toBe("low");
			expect(normalizeRiskProfile("moderate")).toBe("medium");
			expect(normalizeRiskProfile("aggressive")).toBe("high");
			expect(normalizeInvestmentHorizon("intraday")).toBe("short");
			expect(normalizeInvestmentHorizon("ultra_short_term")).toBe("short");
			expect(normalizeInvestmentHorizon("medium_term")).toBe("medium");

			const validator = new SuitabilityValidator();
			const res = await validator.validate({
				user_id: "client-123",
				query: "Recommend options trade",
				ai_output: {
					recommendation: "Buy NIFTY Options Call Spread for 10 year horizon",
					confidence_score: 0.85,
					factors_considered: ["IV Rank"],
					model_version: "test",
				},
				user_profile: {
					risk_profile: "conservative" as any,
					investment_horizon: "intraday" as any,
					kyc_status: "rejected",
					user_segment: "retail",
				},
			});
			expect(res.passed).toBe(false);
			const codes = res.violations.map((v) => v.code);
			expect(codes).toContain("SUIT_001");
			expect(codes).toContain("SUIT_002");
			expect(codes).toContain("SUIT_003");
		});

		it("flags promotional phrases and ungrounded return claims in FinancialValidator", async () => {
			const finValidator = new FinancialValidator();
			const res = await finValidator.validate({
				user_id: "client-123",
				query: "Best stock?",
				ai_output: {
					recommendation: "This undervalued multibagger can deliver 50% upside.",
					confidence_score: 0.62,
					factors_considered: [],
					model_version: "test",
				},
				user_profile: {
					risk_profile: "medium",
					investment_horizon: "medium",
					kyc_status: "verified",
					user_segment: "retail",
				},
			});
			const codes = res.violations.map((v) => v.code);
			expect(codes).toContain("FIN_001");
			expect(codes).toContain("FIN_002");
			expect(codes).toContain("FIN_003");
			expect(res.suggested_modifications?.enforce_language?.length).toBeGreaterThanOrEqual(2);
			expect(res.suggested_modifications?.risk_notes).toBeTruthy();
		});
	});
});
