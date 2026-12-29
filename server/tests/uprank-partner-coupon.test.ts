import { describe, expect, it } from "vitest";
import {
	UPRANK_PARTNER_DISCOUNT_PCT,
	UPRANK_PARTNER_MIN_AUM_INR,
	evaluatePartnerUprankEligibility,
	mintUprankPartnerCoupon,
	verifyUprankPartnerCoupon,
} from "../core/uprank-partner-coupon-engine";

describe("UpRank ₹5 Cr AUM Partner Coupon Engine", () => {
	const TEST_SECRET = "test-uprank-signing-secret-2026";

	it("rejects partners below ₹5 Cr AUM with exact shortfall and progress", () => {
		const res = evaluatePartnerUprankEligibility({
			verifiedAumInr: 32_500_000, // ₹3.25 Cr
			isPartnerRole: true,
		});
		expect(res.eligible).toBe(false);
		expect(res.reasonCode).toBe("INSUFFICIENT_AUM");
		expect(res.requiredAumInr).toBe(UPRANK_PARTNER_MIN_AUM_INR);
		expect(res.shortfallInr).toBe(17_500_000);
		expect(res.progressPct).toBe(65);
		expect(res.fallbackCouponCode).toBe("UPRANK20");
		expect(res.fallbackDiscountPct).toBe(20);
		expect(res.fallbackRedeemUrl).toBe("https://uprank.fintekpro.com/?coupon=UPRANK20");
		expect(res.intermediate_steps.length).toBeGreaterThanOrEqual(3);

		expect(() =>
			mintUprankPartnerCoupon({
				verifiedAumInr: 32_500_000,
				isPartnerRole: true,
				secret: TEST_SECRET,
			}),
		).toThrow("INSUFFICIENT_AUM_FOR_COUPON");
	});

	it("rejects non-partner roles even if AUM >= ₹5 Cr", () => {
		const res = evaluatePartnerUprankEligibility({
			verifiedAumInr: 100_000_000,
			isPartnerRole: false,
		});
		expect(res.eligible).toBe(false);
		expect(res.reasonCode).toBe("PARTNER_ROLE_REQUIRED");
		expect(() =>
			mintUprankPartnerCoupon({
				verifiedAumInr: 100_000_000,
				isPartnerRole: false,
				secret: TEST_SECRET,
			}),
		).toThrow("PARTNER_ROLE_REQUIRED");
	});

	it("mints a deterministic zero-PII signed coupon for partners with >= ₹5 Cr AUM", () => {
		const issuedAtMs = Date.parse("2026-12-24T00:00:00.000Z");
		const minted = mintUprankPartnerCoupon({
			verifiedAumInr: 50_000_000,
			isPartnerRole: true,
			secret: TEST_SECRET,
			issuedAtMs,
			nonce: "AB12",
		});

		expect(minted.discountPct).toBe(UPRANK_PARTNER_DISCOUNT_PCT);
		expect(minted.couponCode).toMatch(/^UPR5CR-40-\d{8}-AB12-[A-F0-9]{10}$/);
		expect(minted.redeemUrl).toBe(
			`https://uprank.fintekpro.com/?coupon=${encodeURIComponent(minted.couponCode)}`,
		);

		const verified = verifyUprankPartnerCoupon(
			minted.couponCode,
			TEST_SECRET,
			Date.parse("2026-12-25T00:00:00.000Z"),
		);
		expect(verified.valid).toBe(true);
		expect(verified.discountPct).toBe(40);
		expect(verified.expiresOn).toBe(minted.expiresOn);
	});

	it("rejects tampered signatures and expired coupon codes", () => {
		const issuedAtMs = Date.parse("2026-01-01T00:00:00.000Z");
		const minted = mintUprankPartnerCoupon({
			verifiedAumInr: 60_000_000,
			isPartnerRole: true,
			secret: TEST_SECRET,
			issuedAtMs,
			nonce: "ZZ99",
			ttlDays: 30,
		});

		// Tampered signature
		const tampered = minted.couponCode.slice(0, -10) + "0000000000";
		expect(
			verifyUprankPartnerCoupon(tampered, TEST_SECRET, Date.parse("2026-01-10T00:00:00.000Z")),
		).toEqual({ valid: false, reason: "INVALID_COUPON_SIGNATURE" });

		// Wrong signing secret
		expect(
			verifyUprankPartnerCoupon(minted.couponCode, "wrong-secret", Date.parse("2026-01-10T00:00:00.000Z")),
		).toEqual({ valid: false, reason: "INVALID_COUPON_SIGNATURE" });

		// Expired
		expect(
			verifyUprankPartnerCoupon(minted.couponCode, TEST_SECRET, Date.parse("2026-03-01T00:00:00.000Z")),
		).toEqual({ valid: false, reason: "COUPON_EXPIRED" });
	});
});
