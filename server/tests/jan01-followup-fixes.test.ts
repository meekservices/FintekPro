import { describe, expect, it } from "vitest";
import { aggregateUnlistedDealReconciliation } from "../services/trade-reconciliation-engine";
import { evaluatePotdCandidatePoolStarvation } from "../services/engine-learning-orchestrator";
import { detectDatabaseUrlMismatch, extractPgDatabaseName } from "../db";

describe("Jan 01 Follow-Up Fixes", () => {
	describe("aggregateUnlistedDealReconciliation", () => {
		it("counts completed deals as matched and excludes cancelled/failed deals", () => {
			const res = aggregateUnlistedDealReconciliation([
				{ status: "completed" },
				{ status: "COMPLETED" },
				{ status: "escrowed" },
				{ status: "pending" },
				{ status: "cancelled" },
				{ status: "FAILED" },
			]);
			expect(res).toEqual({
				totalOrders: 4,
				matchedOrders: 2,
				inFlightDiscrepancies: 2,
				cancelledOrFailedCount: 2,
			});
		});

		it("handles empty deal lists cleanly", () => {
			expect(aggregateUnlistedDealReconciliation([])).toEqual({
				totalOrders: 0,
				matchedOrders: 0,
				inFlightDiscrepancies: 0,
				cancelledOrFailedCount: 0,
			});
		});
	});

	describe("evaluatePotdCandidatePoolStarvation", () => {
		it("flags empty (0) and low_rotation (<3) categories while counting healthy pools", () => {
			const res = evaluatePotdCandidatePoolStarvation(
				{
					listed_stocks: 500,
					etfs: 45,
					mutual_funds: 8000,
					unlisted: 1,
					pre_ipo: 0,
				},
				3,
			);
			expect(res.healthyCategoriesCount).toBe(3);
			expect(res.starvedCategories).toHaveLength(2);
			expect(res.starvedCategories.find((f) => f.category === "pre_ipo")).toMatchObject({
				pricedCandidates: 0,
				severity: "empty",
			});
			expect(res.starvedCategories.find((f) => f.category === "unlisted")).toMatchObject({
				pricedCandidates: 1,
				severity: "low_rotation",
			});
		});
	});

	describe("extractPgDatabaseName & detectDatabaseUrlMismatch", () => {
		it("extracts database names from Cloud SQL Unix-socket and TCP URLs", () => {
			expect(
				extractPgDatabaseName(
					"postgresql://user:pass@/fintekpro?host=/cloudsql/fintekpro:asia-south1:fintekpro-db",
				),
			).toBe("fintekpro");
			expect(
				extractPgDatabaseName("postgresql://user:pass@127.0.0.1:5432/finpro_db?sslmode=disable"),
			).toBe("finpro_db");
			expect(extractPgDatabaseName("")).toBeNull();
			expect(extractPgDatabaseName(undefined)).toBeNull();
		});

		it("detects mismatch between PRODUCTION_DATABASE_URL and fallback DATABASE_URL without leaking secrets", () => {
			const mismatch = detectDatabaseUrlMismatch(
				"postgresql://u:secret@/fintekpro?host=/cloudsql/fintekpro:asia-south1:fintekpro-db",
				"postgresql://u:secret@/finpro_db?host=/cloudsql/fintekpro:asia-south1:fintekpro-db",
			);
			expect(mismatch).toEqual({
				mismatch: true,
				prodDbName: "fintekpro",
				fallbackDbName: "finpro_db",
			});

			const matched = detectDatabaseUrlMismatch(
				"postgresql://u:secret@/fintekpro?host=/cloudsql/fintekpro:asia-south1:fintekpro-db",
				"postgresql://u:secret@/fintekpro?host=/cloudsql/fintekpro:asia-south1:fintekpro-db",
			);
			expect(matched.mismatch).toBe(false);

			expect(detectDatabaseUrlMismatch("postgresql://u:s@/fintekpro", undefined).mismatch).toBe(
				false,
			);
		});
	});
});
