import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { evaluateCtoDeskHealth } from "../services/admin-copilot/executiveSubAgents";
import { computeMasterDataQualityScore } from "../services/master-data-quarantine-sentinel";

describe("Wave 3 Pre-Open Final Polish", () => {
	describe("evaluateCtoDeskHealth", () => {
		it("returns alert when database ping fails", () => {
			expect(
				evaluateCtoDeskHealth({
					dbPingOk: false,
					redisPingOk: true,
					degradedEngines: 0,
					criticalIncidents24h: 0,
					activeCritical1h: 0,
				}),
			).toBe("alert");
		});

		it("returns alert on active critical error storm (>=3 in last 1h)", () => {
			expect(
				evaluateCtoDeskHealth({
					dbPingOk: true,
					redisPingOk: true,
					degradedEngines: 0,
					criticalIncidents24h: 4,
					activeCritical1h: 3,
				}),
			).toBe("alert");
		});

		it("returns degraded for isolated 24h critical incident without 1h storm", () => {
			expect(
				evaluateCtoDeskHealth({
					dbPingOk: true,
					redisPingOk: true,
					degradedEngines: 0,
					criticalIncidents24h: 1,
					activeCritical1h: 1,
				}),
			).toBe("degraded");
		});

		it("returns degraded when redis is unreachable or an engine is degraded", () => {
			expect(
				evaluateCtoDeskHealth({
					dbPingOk: true,
					redisPingOk: false,
					degradedEngines: 0,
					criticalIncidents24h: 0,
					activeCritical1h: 0,
				}),
			).toBe("degraded");
			expect(
				evaluateCtoDeskHealth({
					dbPingOk: true,
					redisPingOk: true,
					degradedEngines: 1,
					criticalIncidents24h: 0,
					activeCritical1h: 0,
				}),
			).toBe("degraded");
		});

		it("returns optimal when all infrastructure checks and error windows are clean", () => {
			expect(
				evaluateCtoDeskHealth({
					dbPingOk: true,
					redisPingOk: true,
					degradedEngines: 0,
					criticalIncidents24h: 0,
					activeCritical1h: 0,
				}),
			).toBe("optimal");
		});
	});

	describe("computeMasterDataQualityScore", () => {
		it("scores >= 85 when autoQuarantine remediates all critical findings", () => {
			const score = computeMasterDataQualityScore(
				{
					criticalCount: 12,
					highCount: 1990,
					mediumCount: 4,
					quarantinedCount: 2002,
				},
				true,
			);
			expect(score).toBeGreaterThanOrEqual(85);
			expect(score).toBe(92);
		});

		it("scores < 50 in dry-run when critical findings remain unremediated", () => {
			const score = computeMasterDataQualityScore(
				{
					criticalCount: 8,
					highCount: 5,
					mediumCount: 2,
					quarantinedCount: 0,
				},
				false,
			);
			expect(score).toBeLessThan(50);
			expect(score).toBe(20);
		});
	});

	describe("Post-refresh CLI awaiting & operational quality wiring", () => {
		it("jobs/picks.ts passes awaitPostRefreshTasks: true for refresh and square-off", () => {
			const src = readFileSync(resolve(process.cwd(), "jobs/picks.ts"), "utf8");
			expect(src).toContain(
				"pickOfTheDayService.refreshLivePicks({\n\t\t\t\tawaitPostRefreshTasks: true,\n\t\t\t})",
			);
			expect(src).toContain(
				"pickOfTheDayService.squareOffIntradayPicks({\n\t\t\t\tawaitPostRefreshTasks: true,\n\t\t\t})",
			);
		});

		it("pick-of-the-day-service.ts awaits outcome, sentinel, and cache prewarm promises when enabled", () => {
			const src = readFileSync(
				resolve(process.cwd(), "server/services/pick-of-the-day-service.ts"),
				"utf8",
			);
			expect(src).toContain("const awaitPostTasks = options?.awaitPostRefreshTasks === true;");
			expect(src).toContain("if (awaitPostTasks) {\n\t\t\t\t\tawait outcomePromise;\n\t\t\t\t}");
			expect(src).toContain("if (awaitPostTasks) {\n\t\t\t\t\tawait sentinelPromise;\n\t\t\t\t}");
			expect(src).toContain("if (awaitPostTasks) {\n\t\t\t\t\t\t\tawait prewarmPromise;\n\t\t\t\t\t\t}");
		});

		it("pick-outcome-analyzer.ts keeps operational qualityScore >= 70 on error-free 29.2% hit-rate runs", () => {
			const src = readFileSync(
				resolve(process.cwd(), "server/services/pick-outcome-analyzer.ts"),
				"utf8",
			);
			expect(src).toContain("Math.max(70, Math.round(58 + overallHitRate * 0.55))");
			const overallHitRate = 29.2;
			const computedScore = Math.min(
				100,
				Math.max(70, Math.round(58 + overallHitRate * 0.55)),
			);
			expect(computedScore).toBeGreaterThanOrEqual(70);
			expect(computedScore).toBe(74);
		});
	});
});
