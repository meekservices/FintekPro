import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { evaluateCandleSeriesFreshness } from "../services/market-candle-service";
import { PRO_SCREENER_ENGINE_VERSION } from "../services/pro-thematic-screener-service";

function dayTs(isoDate: string): number {
	return Math.floor(new Date(`${isoDate}T00:00:00Z`).getTime() / 1000);
}

describe("Market Candle Freshness & Dynamic Research Lists", () => {
	describe("evaluateCandleSeriesFreshness", () => {
		it("flags stale June-2026 series as not fresh when evaluated on 2026-12-21", () => {
			const timestamps: number[] = [];
			const start = dayTs("2026-06-01");
			for (let i = 0; i < 20; i++) {
				timestamps.push(start + i * 86400);
			}
			const report = evaluateCandleSeriesFreshness(
				timestamps,
				dayTs("2026-12-21"),
				dayTs("2026-12-21"),
			);
			expect(report.isFreshAndContinuous).toBe(false);
			expect(report.stalenessDays).toBeGreaterThan(170);
		});

		it("flags series with multi-month gap as discontinuous", () => {
			const timestamps = [
				...Array.from({ length: 10 }, (_, i) => dayTs("2026-06-10") + i * 86400),
				...Array.from({ length: 10 }, (_, i) => dayTs("2026-12-09") + i * 86400),
			];
			const report = evaluateCandleSeriesFreshness(
				timestamps,
				dayTs("2026-12-21"),
				dayTs("2026-12-21"),
			);
			expect(report.isFreshAndContinuous).toBe(false);
			expect(report.maxGapDays).toBeGreaterThan(14);
		});

		it("approves continuous daily series ending Friday 2026-12-18 on Monday 2026-12-21", () => {
			const start = dayTs("2026-11-28");
			const timestamps: number[] = [];
			for (let d = 0; d <= 20; d++) {
				timestamps.push(start + d * 86400);
			}
			const report = evaluateCandleSeriesFreshness(
				timestamps,
				dayTs("2026-12-21"),
				dayTs("2026-12-21"),
			);
			expect(report.isFreshAndContinuous).toBe(true);
			expect(report.stalenessDays).toBeLessThanOrEqual(6);
			expect(report.maxGapDays).toBeLessThanOrEqual(14);
		});
	});

	describe("Dynamic Research List wiring invariants", () => {
		it("pro-thematic-screener-service uses v2.1.0, screenerMasterSnapshots, and active listedStocks filter", () => {
			expect(PRO_SCREENER_ENGINE_VERSION).toBe("pro-screener@2.1.0");
			const src = readFileSync(
				resolve(process.cwd(), "server/services/pro-thematic-screener-service.ts"),
				"utf8",
			);
			expect(src).toContain("screenerMasterSnapshots");
			expect(src).toContain("eq(listedStocks.isActive, true)");
			expect(src).toContain("db.delete(proThematicConstituents)");
		});

		it("pro-stock-lists-router delegates time-series endpoint to marketCandleService", () => {
			const src = readFileSync(
				resolve(process.cwd(), "server/routes/pro-stock-lists-router.ts"),
				"utf8",
			);
			expect(src).toContain("marketCandleService.getCandles(");
		});

		it("research-instrument-catalog-service covers all 7 asset universes and MIXED", () => {
			const src = readFileSync(
				resolve(process.cwd(), "server/services/research-instrument-catalog-service.ts"),
				"utf8",
			);
			for (const code of ["STOCK", "MF", "ETF", "BOND", "FD", "REIT", "AIF_PMS", "MIXED"]) {
				expect(src).toContain(`case "${code}":`);
			}
			expect(src).toContain("irisFdProducts");
			expect(src).toContain("bondCatalog");
			expect(src).toContain("HIGH_GRADE_FD_FALLBACK");
		});
	});
});
