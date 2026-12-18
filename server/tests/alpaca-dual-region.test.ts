import { describe, it, expect, beforeEach } from "vitest";
import {
	ALPACA_REGION_POLICIES,
	AlpacaComplianceError,
	assertRegionCapability,
	resolveEffectiveCommissionRate,
} from "../services/alpaca/core/alpacaRegionConfig";
import { resolveOnboardingRegion } from "../services/alpaca/core/alpacaRegionRouter";
import {
	getAlpacaAuthManager,
	resetAlpacaAuthManagers,
} from "../services/alpaca/core/alpacaAuthManager";
import {
	getAlpacaClient,
	resetAlpacaClients,
} from "../services/alpaca/core/alpacaClient";
import { alpacaOptionsService } from "../services/alpaca/trading/alpaca-options-service";
import { alpacaFixedIncomeService } from "../services/alpaca/trading/alpaca-fixed-income-service";

describe("Alpaca Dual-Region Adapter (IN_GIFT vs US_GLOBAL) & Regulatory Compliance", () => {
	beforeEach(() => {
		resetAlpacaClients();
		resetAlpacaAuthManagers();
	});

	describe("1. Deterministic Residency-to-Region Routing", () => {
		it("routes Resident Indians strictly to IN_GIFT (IFSCA GIFT City)", () => {
			expect(resolveOnboardingRegion({ taxResidency: "IN", isNriOrOci: false })).toBe("IN_GIFT");
			expect(resolveOnboardingRegion({})).toBe("IN_GIFT");
		});

		it("routes NRIs/OCIs to IN_GIFT by default, and US_GLOBAL when opting out with non-LRS foreign bank", () => {
			expect(resolveOnboardingRegion({ taxResidency: "AE", isNriOrOci: true })).toBe("IN_GIFT");
			expect(
				resolveOnboardingRegion({
					taxResidency: "US",
					isNriOrOci: true,
					preferGiftCity: false,
					fundingSource: "NON_LRS_FOREIGN_BANK",
				}),
			).toBe("US_GLOBAL");
		});

		it("routes non-Indian global clients to US_GLOBAL", () => {
			expect(resolveOnboardingRegion({ taxResidency: "US", isNriOrOci: false })).toBe("US_GLOBAL");
			expect(resolveOnboardingRegion({ taxResidency: "SG", isNriOrOci: false })).toBe("US_GLOBAL");
		});
	});

	describe("2. FEMA / LRS / IFSCA Capability Gates", () => {
		it("permits cash US equities, fractional shares, and LRS/PSP funding in IN_GIFT", () => {
			expect(() => assertRegionCapability("IN_GIFT", "usEquities")).not.toThrow();
			expect(() => assertRegionCapability("IN_GIFT", "fractionalShares")).not.toThrow();
			expect(() => assertRegionCapability("IN_GIFT", "lrsPspFunding")).not.toThrow();
			expect(() => assertRegionCapability("IN_GIFT", "enforcesBlockedSymbols")).not.toThrow();
		});

		it("hard-blocks options, crypto, margin, shortSell, fixedIncome, omnibus, plaidAch, and acats in IN_GIFT", () => {
			const prohibited = [
				"options",
				"crypto",
				"margin",
				"shortSell",
				"fixedIncome",
				"omnibus",
				"plaidAch",
				"acats",
			] as const;

			for (const capability of prohibited) {
				try {
					assertRegionCapability("IN_GIFT", capability);
					expect.unreachable(`Expected ${capability} to be blocked for IN_GIFT`);
				} catch (err) {
					expect(err).toBeInstanceOf(AlpacaComplianceError);
					const complianceErr = err as AlpacaComplianceError;
					expect(complianceErr.region).toBe("IN_GIFT");
					expect(complianceErr.retryable).toBe(false);
					expect(complianceErr.statusCode).toBe(403);
					expect(complianceErr.error_code).toContain("IN_GIFT");
				}
			}
		});

		it("permits multi-asset capabilities in US_GLOBAL and blocks IN_GIFT-only LRS PSP funding", () => {
			expect(() => assertRegionCapability("US_GLOBAL", "options")).not.toThrow();
			expect(() => assertRegionCapability("US_GLOBAL", "crypto")).not.toThrow();
			expect(() => assertRegionCapability("US_GLOBAL", "margin")).not.toThrow();
			expect(() => assertRegionCapability("US_GLOBAL", "omnibus")).not.toThrow();
			expect(() => assertRegionCapability("US_GLOBAL", "plaidAch")).not.toThrow();
			expect(() => assertRegionCapability("US_GLOBAL", "lrsPspFunding")).toThrow(
				AlpacaComplianceError,
			);
		});
	});

	describe("3. SEBI IA Regulation 22 Client-Level Segregation", () => {
		it("forces effective commission to 0 for ADVISORY (RIA) clients", () => {
			const result = resolveEffectiveCommissionRate({
				sebiEngagementMode: "ADVISORY",
				configuredCommissionRate: 0.25,
			});
			expect(result.effectiveCommissionRate).toBe(0);
			expect(result.segregationApplied).toBe(true);
			expect(result.engine_version).toBeTruthy();
			expect(result.calculation_timestamp).toBeTruthy();
		});

		it("allows configured commission for DISTRIBUTION clients and Accredited Investors with waiver", () => {
			const distResult = resolveEffectiveCommissionRate({
				sebiEngagementMode: "DISTRIBUTION",
				configuredCommissionRate: 0.25,
			});
			expect(distResult.effectiveCommissionRate).toBe(0.25);
			expect(distResult.segregationApplied).toBe(false);

			const accreditedResult = resolveEffectiveCommissionRate({
				sebiEngagementMode: "ADVISORY",
				configuredCommissionRate: 0.25,
				isAccreditedInvestorWithWaiver: true,
			});
			expect(accreditedResult.effectiveCommissionRate).toBe(0.25);
			expect(accreditedResult.segregationApplied).toBe(false);
		});
	});

	describe("4. Isolated Regional Auth Managers, Endpoints & Clients", () => {
		it("resolves distinct GIFT City vs Global sandbox URLs and AuthX endpoints", () => {
			const giftAuth = getAlpacaAuthManager("IN_GIFT");
			const globalAuth = getAlpacaAuthManager("US_GLOBAL");

			expect(giftAuth.getBaseUrl()).toContain("giftcity");
			expect(giftAuth.getAuthUrl()).toContain("giftcity");
			expect(globalAuth.getBaseUrl()).toBe("https://broker-api.sandbox.alpaca.markets/v1");
			expect(globalAuth.getAuthUrl()).toBe("https://authx.sandbox.alpaca.markets/v1/oauth2/token");
		});

		it("maintains isolated AlpacaClient instances and circuit breakers per region", () => {
			const giftClient = getAlpacaClient("IN_GIFT");
			const globalClient = getAlpacaClient("US_GLOBAL");

			expect(giftClient).not.toBe(globalClient);
			expect(giftClient.getCircuitState().region).toBe("IN_GIFT");
			expect(globalClient.getCircuitState().region).toBe("US_GLOBAL");
		});
	});

	describe("5. Product Services Pre-Call Region Enforcement & Disclosures", () => {
		it("blocks options & fixed-income calls for IN_GIFT before hitting network", async () => {
			await expect(
				alpacaOptionsService.getOptionChain("AAPL", "IN_GIFT"),
			).rejects.toBeInstanceOf(AlpacaComplianceError);

			await expect(
				alpacaFixedIncomeService.getUSTreasuries("IN_GIFT"),
			).rejects.toBeInstanceOf(AlpacaComplianceError);
		});

		it("exposes mandatory IFSCA/SEBI/LRS/TCS/Estate-Tax disclosures on IN_GIFT policy", () => {
			const giftPolicy = ALPACA_REGION_POLICIES.IN_GIFT;
			expect(giftPolicy.maxAnnualLrsUsd).toBe(250_000);
			expect(giftPolicy.tcsThresholdInr).toBe(1_000_000);
			expect(giftPolicy.tcsRateAboveThresholdPct).toBe(20);
			const combined = giftPolicy.mandatoryDisclosures.join(" ");
			expect(combined).toContain("SEBI");
			expect(combined).toContain("250,000");
			expect(combined).toContain("10,00,000");
			expect(combined).toContain("60,000");
		});
	});
});
