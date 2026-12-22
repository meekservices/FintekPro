/**
 * @file ca-wave1-hardening.test.ts
 * @description Wave 1 regression & institutional hardening tests for CA Portal:
 * 1. Tenant isolation / IDOR ownership guards (isAdminOversightUser, canAccessPartnerId)
 * 2. Canonical shared AY 2026-27 tax engine (Finance Act 2025 slabs, 87A rebate & marginal relief,
 *    special-rate CG 111A/112A, surcharge + 15% equity cap + marginal relief, Old Regime, AY 2025-26 legacy)
 * 3. Deterministic Form 15CB certificate numbering, § 195A gross-up & § 206AA 20% floor
 * 4. Approval token SHA-256 hashing determinism
 * 5. CA SaaS tier seats metadata & GST invoice math parity
 */

import { describe, it, expect } from "vitest";
import {
	isAdminOversightUser,
	canAccessPartnerId,
} from "../middleware/caOwnershipMiddleware";
import { computeCaCaseTax, CA_TAX_ENGINE_VERSION } from "@shared/ca-tax-engine";
import {
	generateDeterministicCertNumber,
	computeForm15CBTax,
} from "../services/ca-certification-service";
import { hashApprovalToken } from "../services/ca-client-approval-service";
import { caSaasSubscriptionService } from "../services/ca-saas-subscription-service";

describe("CA Wave 1 — Tenant Isolation & IDOR Ownership Guards", () => {
	it("grants oversight access to admin, superadmin, and super_admin aliases", () => {
		expect(isAdminOversightUser({ role: "admin" })).toBe(true);
		expect(isAdminOversightUser({ roles: ["superadmin"] })).toBe(true);
		expect(isAdminOversightUser({ roles: ["super_admin"] })).toBe(true);
		expect(isAdminOversightUser({ roles: ["partner", "ca"] })).toBe(false);
		expect(isAdminOversightUser(null)).toBe(false);
	});

	it("blocks cross-tenant partner access while permitting owner and admin", () => {
		const ownerOwned = { partnerIds: ["partner-a"], allCaIds: ["user-a", "partner-a"] };

		expect(canAccessPartnerId("partner-a", { id: "user-a", roles: ["partner"] }, ownerOwned)).toBe(true);
		expect(canAccessPartnerId("user-a", { id: "user-a", roles: ["partner"] }, ownerOwned)).toBe(true);
		expect(canAccessPartnerId("partner-b", { id: "user-a", roles: ["partner"] }, ownerOwned)).toBe(false);
		expect(canAccessPartnerId("partner-b", { id: "admin-1", roles: ["admin"] }, { partnerIds: [], allCaIds: ["admin-1"] })).toBe(true);
	});
});

describe("CA Wave 1 — Shared AY 2026-27 Tax Engine (GCR v1.0 Determinism)", () => {
	it("applies Finance Act 2025 ₹12L 87A rebate in full for ₹12,75,000 salary", () => {
		const res = computeCaCaseTax({
			assessmentYear: "2026-27",
			taxRegime: "new",
			salaryIncome: 1_275_000,
		});

		expect(res.engine_version).toBe(CA_TAX_ENGINE_VERSION);
		expect(res.standardDeduction).toBe(75_000);
		expect(res.normalSlabIncome).toBe(1_200_000);
		expect(res.normalSlabTaxRaw).toBe(60_000);
		expect(res.rebate87A).toBe(60_000);
		expect(res.totalTaxLiability).toBe(0);
	});

	it("applies § 87A marginal relief for ₹12,85,000 salary (taxable ₹12,10,000)", () => {
		const res = computeCaCaseTax({
			assessmentYear: "2026-27",
			taxRegime: "new",
			salaryIncome: 1_285_000,
		});

		expect(res.normalSlabIncome).toBe(1_210_000);
		expect(res.normalSlabTaxRaw).toBe(61_500);
		expect(res.marginalRelief87A).toBe(51_500);
		expect(res.normalSlabTax).toBe(10_000);
		expect(res.cess).toBe(400);
		expect(res.totalTaxLiability).toBe(10_400);
	});

	it("separates special-rate STCG 111A (20%) and LTCG 112A (12.5% above ₹1.25L) from § 87A rebate", () => {
		const res = computeCaCaseTax({
			assessmentYear: "2026-27",
			taxRegime: "new",
			salaryIncome: 1_000_000,
			capitalGainsStcg: 200_000,
			capitalGainsLtcg: 325_000,
		});

		expect(res.normalSlabTax).toBe(0);
		expect(res.stcg111ATax).toBe(40_000);
		expect(res.ltcg112ATaxable).toBe(200_000);
		expect(res.ltcg112ATax).toBe(25_000);
		expect(res.cess).toBe(2_600);
		expect(res.totalTaxLiability).toBe(67_600);
	});

	it("applies surcharge marginal relief at ₹51,00,000 taxable income", () => {
		const res = computeCaCaseTax({
			assessmentYear: "2026-27",
			taxRegime: "new",
			salaryIncome: 5_175_000, // taxable = 51,00,000
		});

		expect(res.taxableIncome).toBe(5_100_000);
		expect(res.normalSlabTax).toBe(1_110_000);
		expect(res.surchargeRaw).toBe(111_000);
		expect(res.surchargeMarginalRelief).toBe(41_000);
		expect(res.surcharge).toBe(70_000);
		expect(res.taxBeforeSurcharge + res.surcharge).toBe(1_180_000);
	});

	it("caps equity capital gains surcharge at 15% even in > ₹2Cr New Regime bracket", () => {
		const res = computeCaCaseTax({
			assessmentYear: "2026-27",
			taxRegime: "new",
			salaryIncome: 15_075_000, // normal = 1.5Cr
			capitalGainsLtcg: 10_125_000, // taxable LTCG = 1Cr, total = 2.5125Cr (>2Cr)
		});

		const expectedNormalSurcharge = Math.round(res.normalSlabTax * 0.25);
		const expectedCgSurcharge = Math.round(res.ltcg112ATax * 0.15);
		expect(res.surchargeRaw).toBe(expectedNormalSurcharge + expectedCgSurcharge);
	});

	it("supports Old Regime Chapter VI-A deductions and legacy AY 2025-26 New Regime slabs", () => {
		const oldRes = computeCaCaseTax({
			assessmentYear: "2026-27",
			taxRegime: "old",
			salaryIncome: 1_200_000,
			section80c: 150_000,
			section80d: 25_000,
		});
		expect(oldRes.standardDeduction).toBe(50_000);
		expect(oldRes.chapterVIADeductions).toBe(175_000);
		expect(oldRes.taxableIncome).toBe(975_000);
		expect(oldRes.totalTaxLiability).toBe(111_800);

		const legacyRes = computeCaCaseTax({
			assessmentYear: "2025-26",
			taxRegime: "new",
			salaryIncome: 775_000, // taxable = 7,00,000
		});
		expect(legacyRes.normalSlabTaxRaw).toBe(20_000);
		expect(legacyRes.rebate87A).toBe(20_000);
		expect(legacyRes.totalTaxLiability).toBe(0);
	});

	it("produces identical output across repeated invocations", () => {
		const input = {
			assessmentYear: "2026-27",
			taxRegime: "new" as const,
			salaryIncome: 1_850_000,
			capitalGainsStcg: 120_000,
			tdsPaid: 200_000,
		};
		const a = computeCaCaseTax(input);
		const b = computeCaCaseTax(input);
		expect(a.totalTaxLiability).toBe(b.totalTaxLiability);
		expect(a.refundOrDue).toBe(b.refundOrDue);
		expect(a.intermediate_steps).toEqual(b.intermediate_steps);
	});
});

describe("CA Wave 1 — Deterministic Certifications & Form 15CB Hardening", () => {
	it("generates deterministic certificate numbers independent of key order", () => {
		const c1 = generateDeterministicCertNumber("15CB", 2026, {
			remitterPan: "ABCDE1234F",
			amount: 50000,
		});
		const c2 = generateDeterministicCertNumber("15CB", 2026, {
			amount: 50000,
			remitterPan: "ABCDE1234F",
		});
		expect(c1).toBe(c2);
		expect(c1).toMatch(/^15CB-2026-[A-F0-9]{8}$/);
	});

	it("computes § 195A gross-up TDS correctly", () => {
		const res = computeForm15CBTax({
			amountInr: 900_000,
			dtaaApplicable: true,
			dtaaTaxRate: 10,
			domesticTaxRate: 20,
			grossUpSec195A: true,
			trcAvailable: true,
			form10FAvailable: true,
			mliPptChecked: true,
		});
		expect(res.rateBasis).toBe("DTAA_INCLUSIVE");
		expect(res.estimatedTdsInr).toBe(100_000);
		expect(res.grossedUpAmountInr).toBe(1_000_000);
		expect(res.warnings.length).toBe(0);
	});

	it("enforces § 206AA 20% minimum floor and warns when PAN/Rule 37BC missing", () => {
		const res = computeForm15CBTax({
			amountInr: 500_000,
			dtaaApplicable: false,
			domesticTaxRate: 10,
			beneficiaryHasPanOrRule37BC: false,
		});
		expect(res.rateBasis).toBe("SEC_206AA_FLOOR");
		expect(res.effectiveRatePercent).toBe(20);
		expect(res.estimatedTdsInr).toBe(100_000);
		expect(res.warnings.some((w) => w.includes("206AA"))).toBe(true);
	});
});

describe("CA Wave 1 — Approval Token Hashing & SaaS Metadata Parity", () => {
	it("hashes approval tokens deterministically as 64-char SHA-256 hex", () => {
		const h1 = hashApprovalToken("comp_abc123");
		const h2 = hashApprovalToken("  comp_abc123  ");
		expect(h1).toBe(h2);
		expect(h1).toMatch(/^[a-f0-9]{64}$/);
	});

	it("exposes maxTeamSeats on all CA SaaS tiers without altering prices", () => {
		const tiers = caSaasSubscriptionService.getAvailableTiers();
		expect(tiers.map((t) => t.maxTeamSeats)).toEqual([2, 8, 25]);
		expect(tiers.map((t) => t.monthlyBasePriceInr)).toEqual([1499, 3499, 7999]);
	});
});
