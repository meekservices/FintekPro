import { describe, it, expect } from "vitest";
import { TaskQueueEngine } from "../services/queue/task-queue";
import { evaluateMasterDataHygiene } from "../services/master-data-quarantine-sentinel";
import { evaluateJobSlaStatus, CLOUD_RUN_JOB_SLAS } from "../services/job-sla-watchdog-service";

describe("Institutional Engine Infrastructure P0 (DLQ, Quarantine Sentinel & Job SLA Watchdog)", () => {
	describe("1. TaskQueueEngine — Exponential Retry, DLQ & Zombie-Job Reaper", () => {
		it("retries failing jobs, dead-letters on exhaustion, and supports DLQ replay", async () => {
			const q = new TaskQueueEngine({ retryBaseDelayMs: 5 });
			let shouldFail = true;
			let calls = 0;

			q.registerHandler("test-dlq-task", async () => {
				calls++;
				if (shouldFail) throw new Error("Transient upstream failure");
				return { ok: true };
			});

			const job = await q.enqueue("test-dlq-task", { x: 1 }, { maxAttempts: 2 });
			// Wait for initial attempt + 1 retry to exhaust
			await new Promise((r) => setTimeout(r, 80));

			const afterFail = await q.getJob(job.id);
			expect(calls).toBe(2);
			expect(afterFail?.status).toBe("dead_letter");
			expect(afterFail?.deadLetteredAt).toBeDefined();
			expect(q.listDeadLetterJobs().some((j) => j.id === job.id)).toBe(true);

			// Now fix handler and replay from DLQ
			shouldFail = false;
			await q.replayDeadLetterJob(job.id);
			await new Promise((r) => setTimeout(r, 50));

			const replayed = await q.getJob(job.id);
			expect(replayed?.status).toBe("completed");
			expect(replayed?.result).toEqual({ ok: true });
		});

		it("reaps zombie jobs stuck in processing longer than staleAfterMs", async () => {
			const q = new TaskQueueEngine({ retryBaseDelayMs: 5 });
			q.registerHandler("zombie-task", async () => ({ recovered: true }));

			const job = await q.enqueue("zombie-task", {}, { maxAttempts: 1 });
			// Simulate pod crash mid-processing 20 minutes ago
			const stored = (await q.getJob(job.id))!;
			stored.status = "processing";
			stored.attemptCount = 1;
			stored.startedAt = new Date(Date.now() - 20 * 60 * 1000).toISOString();

			const reaped = await q.reapStaleProcessingJobs(10 * 60 * 1000);
			expect(reaped.deadLettered).toContain(job.id);
			expect((await q.getJob(job.id))?.status).toBe("dead_letter");
		});
	});

	describe("2. Master-Data Quarantine Sentinel", () => {
		it("flags invalid bond ISINs, unrealistic AAA yields, retired tickers, AMFI ETF codes, and mcap unit anomalies", () => {
			const report = evaluateMasterDataHygiene(
				{
					bonds: [
						{ id: "b1", isin: "INEII4HDYNXX", issuerName: "Reliance Fake", creditRating: "AAA", couponRate: 10.26, yieldToMaturity: 10.26 },
						{ id: "b2", isin: "INE002A08534", issuerName: "Reliance AAA", creditRating: "AAA", couponRate: 10.50, yieldToMaturity: 10.50 },
						{ id: "b3", isin: "INE002A08534", issuerName: "Reliance Clean", creditRating: "AAA", couponRate: 7.45, yieldToMaturity: 7.50 },
					],
					listedEquities: [
						{ id: "e1", symbol: "SABTNL", isActive: true, marketCapValue: "3080000000", marketCapCategory: "Small Cap" },
						{ id: "e2", symbol: "RELIANCE", isActive: true, marketCapValue: "1995000", marketCapCategory: "Large Cap" },
						{ id: "e3", symbol: "TCS", isActive: true, marketCapValue: "14000000000000", marketCapCategory: "Large Cap" },
					],
					etfInstruments: [
						{ id: "t1", symbol: "151857", name: "Mirae Asset Nifty Bank ETF" },
						{ id: "t2", symbol: "ICICISENSX", name: "ICICI Prudential Sensex ETF" },
					],
				},
				["SABTNL", "GUJGASLTD"],
			);

			expect(report.totalScanned).toBe(8);
			expect(report.totalFindings).toBe(5);
			const codes = report.findings.map((f) => f.ruleCode);
			expect(codes).toContain("INVALID_BOND_ISIN");
			expect(codes).toContain("UNREALISTIC_BOND_YIELD");
			expect(codes).toContain("RETIRED_SYMBOL_ACTIVE");
			expect(codes).toContain("MARKET_CAP_UNIT_ANOMALY");
			expect(codes).toContain("NUMERIC_ETF_SYMBOL");
		});
	});

	describe("3. Cloud Run Job SLA Dead-Man's Switch", () => {
		const nowIso = "2026-12-07T09:00:00.000Z";

		it("reports HEALTHY when all monitored jobs have fresh successful heartbeats", () => {
			const freshHeartbeats = CLOUD_RUN_JOB_SLAS.map((s) => ({
				jobName: s.jobName,
				lastSuccessAt: "2026-12-07T08:00:00.000Z",
				lastStatus: "success" as const,
				durationMs: 1200,
			}));

			const res = evaluateJobSlaStatus(freshHeartbeats, nowIso);
			expect(res.data.overallStatus).toBe("HEALTHY");
			expect(res.data.breachedCount).toBe(0);
			expect(res.data.healthyCount).toBe(CLOUD_RUN_JOB_SLAS.length);
		});

		it("flags CRITICAL when a critical job misses its SLA window or fails", () => {
			const heartbeats = CLOUD_RUN_JOB_SLAS.map((s) => ({
				jobName: s.jobName,
				lastSuccessAt:
					s.jobName === "fintekpro-picks"
						? "2026-12-05T00:00:00.000Z" // > 57h stale (limit 26h)
						: "2026-12-07T08:00:00.000Z",
				lastStatus: "success" as const,
			}));

			const res = evaluateJobSlaStatus(heartbeats, nowIso);
			expect(res.data.overallStatus).toBe("CRITICAL");
			expect(res.data.criticalBreaches).toBe(1);
			const picksJob = res.data.jobs.find((j) => j.jobName === "fintekpro-picks")!;
			expect(picksJob.status).toBe("CRITICAL");
			expect(picksJob.breached).toBe(true);
		});
	});
});
