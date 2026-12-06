import { describe, it, expect, vi } from "vitest";
import fs from "fs";
import path from "path";

import {
	TelemetryTracer,
	distributedTracingMiddleware,
	getCurrentTraceContext,
	withTraceSpan,
} from "../telemetry";
import { scrubPii } from "../logger";
import { apiResponse } from "../utils/responses";
import { CircuitBreaker, CircuitState } from "../utils/circuitBreaker";
import {
	CircuitBreaker as ManagedCircuitBreaker,
	CircuitOpenError,
} from "../utils/circuit-breaker";
import {
	retryWithBackoff,
	RetryExhaustedError,
} from "../utils/retry-with-backoff";

describe("Phase 2 Institutional Observability, Resilience & CI/CD Suite", () => {
	describe("W3C Tracing, AsyncLocalStorage & Error Envelope Correlation", () => {
		it("rejects spoofed or malformed traceparent headers and generates clean W3C IDs", () => {
			const spoofed = TelemetryTracer.extractOrStartTrace(
				"00-INJECTED\nLOG-badspan-01",
			);
			expect(spoofed.traceId).toMatch(/^[0-9a-f]{32}$/);
			expect(spoofed.spanId).toMatch(/^[0-9a-f]{16}$/);

			const allZero = TelemetryTracer.extractOrStartTrace(
				`00-${"0".repeat(32)}-${"0".repeat(16)}-01`,
			);
			expect(allZero.traceId).not.toBe("0".repeat(32));

			const validTraceId = "4bf92f3577b34da6a3ce929d0e0e4736";
			const valid = TelemetryTracer.extractOrStartTrace(
				`00-${validTraceId}-00f067aa0ba902b7-01`,
			);
			expect(valid.traceId).toBe(validTraceId);
			expect(valid.parentSpanId).toBe("00f067aa0ba902b7");
		});

		it("propagates trace context via AsyncLocalStorage and correlates apiResponse.error()", async () => {
			let capturedInsideMiddleware: string | undefined;
			let errorPayload: any;
			const headers: Record<string, string> = {};

			const req: any = {
				headers: {
					traceparent:
						"00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
				},
				originalUrl: "/api/test",
				method: "GET",
			};
			const res: any = {
				locals: {},
				setHeader(k: string, v: string) {
					headers[k] = v;
				},
				on: vi.fn(),
				status: vi.fn().mockReturnThis(),
				json(payload: any) {
					errorPayload = payload;
					return this;
				},
			};

			await new Promise<void>((resolve) => {
				distributedTracingMiddleware(req, res, async () => {
					await Promise.resolve();
					capturedInsideMiddleware = getCurrentTraceContext()?.traceId;
					apiResponse.error(res, "Something broke", 500);
					resolve();
				});
			});

			expect(capturedInsideMiddleware).toBe("4bf92f3577b34da6a3ce929d0e0e4736");
			expect(res.locals.traceId).toBe("4bf92f3577b34da6a3ce929d0e0e4736");
			expect(errorPayload.traceId).toBe("4bf92f3577b34da6a3ce929d0e0e4736");
			expect(errorPayload.error_code).toBe("INTERNAL_ERROR");
			expect(errorPayload.code).toBe("INTERNAL_ERROR");
		});

		it("propagates AsyncLocalStorage trace context inside withTraceSpan", async () => {
			let insideTraceId: string | undefined;
			await withTraceSpan("test-job", async (ctx) => {
				await Promise.resolve();
				insideTraceId = getCurrentTraceContext()?.traceId;
				expect(insideTraceId).toBe(ctx.traceId);
			});
			expect(insideTraceId).toMatch(/^[0-9a-f]{32}$/);
		});
	});

	describe("Logger PII Scrubber Precision", () => {
		it("preserves Unix millisecond timestamps and numeric IDs while redacting real PII", () => {
			const sample =
				'ts=1764948000000 pan=ABCDE1234F aadhaar=2345 6789 0123 bank account: 123456789012 email=alice@fintekpro.com';
			const scrubbed = scrubPii(sample);
			expect(scrubbed).toContain("ts=1764948000000");
			expect(scrubbed).toContain("[PAN-REDACTED]");
			expect(scrubbed).toContain("[AADHAAR-REDACTED]");
			expect(scrubbed).toContain("[ACCOUNT-REDACTED]");
			expect(scrubbed).toContain("[EMAIL-REDACTED]");
			expect(scrubbed).not.toContain("ABCDE1234F");
			expect(scrubbed).not.toContain("2345 6789 0123");
		});
	});

	describe("Circuit Breaker & Retry Resilience Fixes", () => {
		it("expires old failures outside monitoringWindow before counting new failures", async () => {
			const cb = new CircuitBreaker("test-window", {
				failureThreshold: 2,
				monitoringWindow: 50,
				timeout: 1000,
			});

			await expect(
				cb.execute(async () => {
					throw new Error("err1");
				}),
			).rejects.toThrow("err1");
			expect(cb.getState()).toBe(CircuitState.CLOSED);

			// Wait past monitoringWindow so failure #1 expires
			await new Promise((r) => setTimeout(r, 70));

			await expect(
				cb.execute(async () => {
					throw new Error("err2");
				}),
			).rejects.toThrow("err2");
			// With expired window cleaned BEFORE updating lastFailureTime, count resets to 1 (<2) -> stays CLOSED
			expect(cb.getState()).toBe(CircuitState.CLOSED);
		});

		it("prevents HALF_OPEN thundering herd by allowing only one in-flight probe", async () => {
			const cb = new ManagedCircuitBreaker({
				name: "half-open-mutex",
				failureThreshold: 1,
				cooldownMs: 30,
				successThreshold: 1,
			});

			await expect(
				cb.execute(async () => {
					throw new Error("boom");
				}),
			).rejects.toThrow("boom");
			expect(cb.getState()).toBe("OPEN");

			await new Promise((r) => setTimeout(r, 40));

			let releaseProbe!: () => void;
			const probePromise = cb.execute(
				() =>
					new Promise<string>((resolve) => {
						releaseProbe = () => resolve("ok");
					}),
			);

			// Second concurrent call while probe is in-flight must be rejected immediately
			await expect(cb.execute(async () => "second")).rejects.toThrow(
				CircuitOpenError,
			);

			releaseProbe();
			await expect(probePromise).resolves.toBe("ok");
			expect(cb.getState()).toBe("CLOSED");
		});

		it("retryWithBackoff throws RetryExhaustedError (instanceof Error) preserving GCR contract", async () => {
			try {
				await retryWithBackoff(
					async () => {
						throw new Error("upstream 503");
					},
					{ maxRetries: 1, baseDelayMs: 5, context: "unit-test" },
				);
				expect.unreachable("Should have thrown");
			} catch (err: any) {
				expect(err).toBeInstanceOf(Error);
				expect(err).toBeInstanceOf(RetryExhaustedError);
				expect(err.error_code).toBe("MAX_RETRIES_EXHAUSTED");
				expect(err.retryable).toBe(false);
				expect(err.attempts).toBe(2);
			}
		});
	});

	describe("Cloud Run Jobs, CI/CD & Container Hardening Guards", () => {
		const repoRoot = path.resolve(process.cwd());

		it("no Cloud Run job calls process.exit() inside runJobBody()", () => {
			const jobsDir = path.join(repoRoot, "jobs");
			const files = fs.readdirSync(jobsDir).filter((f) => f.endsWith(".ts"));
			expect(files.length).toBeGreaterThanOrEqual(9);
			for (const file of files) {
				const content = fs.readFileSync(path.join(jobsDir, file), "utf8");
				const match = content.match(
					/async function runJobBody[\s\S]*?(?=\n(?:export\s+)?async function (?:run|teardownAndExit))/,
				);
				expect(match, `Missing runJobBody in ${file}`).not.toBeNull();
				expect(match![0], `process.exit() found inside runJobBody of ${file}`).not.toMatch(
					/process\.exit\s*\(/,
				);
			}
		});

		it("PR CI workflow exists and deploy.yml configures swap + tsbuildinfo cache + dynamic VPC/Redis", () => {
			expect(
				fs.existsSync(path.join(repoRoot, ".github/workflows/ci-pr.yml")),
			).toBe(true);
			const deployYml = fs.readFileSync(
				path.join(repoRoot, ".github/workflows/deploy.yml"),
				"utf8",
			);
			expect(deployYml).toContain("mkswap /swapfile");
			expect(deployYml).toContain("--max-old-space-size=10240");
			expect(deployYml).toContain("fintekpro-tsbuildinfo");
			expect(deployYml).toContain("vpc-access connectors describe fintekpro-vpc-connector");
			expect(deployYml).toContain("--vpc-connector=fintekpro-vpc-connector");
			expect(deployYml).toContain("REDIS_URL=REDIS_URL:latest");
		});

		it("worker Cloud Run service enforces IAM auth, Python service binds HMAC secret, and Dockerfile runs non-root", () => {
			const pyDeploy = fs.readFileSync(
				path.join(repoRoot, ".github/workflows/deploy-python.yml"),
				"utf8",
			);
			const workerDeploy = fs.readFileSync(
				path.join(repoRoot, ".github/workflows/deploy-worker.yml"),
				"utf8",
			);
			const pyDockerfile = fs.readFileSync(
				path.join(repoRoot, "services/python/Dockerfile"),
				"utf8",
			);
			expect(pyDeploy).toContain("PYTHON_SERVICE_SECRET=PYTHON_SERVICE_SECRET:latest");
			expect(workerDeploy).toContain("--no-allow-unauthenticated");
			expect(pyDockerfile).toContain("USER appuser");
			expect(pyDockerfile).toContain("HEALTHCHECK");
		});

		it("gcp-deploy.sh enables pipefail and runs dirty-tree guard before Cloud Build", () => {
			const script = fs.readFileSync(
				path.join(repoRoot, "scripts/gcp-deploy.sh"),
				"utf8",
			);
			expect(script).toContain("set -eo pipefail");
			const dirtyIdx = script.indexOf("UNCOMMITTED CHANGES DETECTED");
			const buildIdx = script.indexOf("Building and pushing image to Artifact Registry");
			expect(dirtyIdx).toBeGreaterThan(-1);
			expect(dirtyIdx).toBeLessThan(buildIdx);
		});
	});
});
