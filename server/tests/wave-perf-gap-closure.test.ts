import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parsePgUrlIntoPoolConfig } from "../db";
import { buildNcdexGoldenIsins } from "../services/ncdex-bhavcopy-service";
import { normalizeYahooSymbol } from "../services/alpaca-market-data-service";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const CLIENT_SRC = path.join(REPO_ROOT, "client/src");

function collectClientFiles(dir: string): string[] {
	if (!fs.existsSync(dir)) return [];
	const out: string[] = [];
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			out.push(...collectClientFiles(full));
		} else if (
			(entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
			!entry.name.includes(".test.") &&
			!entry.name.includes(".spec.")
		) {
			out.push(full);
		}
	}
	return out;
}

describe("Wave Perf & Gap Closure — readDb Cloud SQL Socket Parsing", () => {
	it("parses Cloud SQL Unix socket URLs cleanly without leaving ?host= in connectionString", () => {
		const cfg = parsePgUrlIntoPoolConfig(
			"postgresql://postgres:secret@/fintekpro?host=/cloudsql/fintekpro:asia-south1:fintekpro-db-replica",
			{ max: 10 },
			"fintekpro:asia-south1:fintekpro-db-replica",
		);
		expect(cfg.user).toBe("postgres");
		expect(cfg.password).toBe("secret");
		expect(cfg.database).toBe("fintekpro");
		expect(cfg.connectionString).toBeUndefined();
		expect(cfg.host).toBeDefined();
		expect(cfg.max).toBe(10);
	});

	it("preserves standard TCP connection strings for non-socket URLs", () => {
		const url = "postgresql://reader:pw@10.0.0.5:5432/fintekpro";
		const cfg = parsePgUrlIntoPoolConfig(url, { max: 8 });
		expect(cfg.connectionString).toBe(url);
		expect(cfg.max).toBe(8);
	});
});

describe("Wave Perf & Gap Closure — Live Job Ticker & ISIN Normalization", () => {
	it("bounds NCDEX golden_prices ISINs to <= 20 chars even for multi-word symbols", () => {
		const spotIsins = buildNcdexGoldenIsins("CASTOR SPOT DEA", true);
		expect(spotIsins.length).toBe(2);
		for (const isin of spotIsins) {
			expect(isin.length).toBeLessThanOrEqual(20);
			expect(isin).not.toMatch(/\s/);
		}
		const futIsins = buildNcdexGoldenIsins("COTTONSEED OILCAKE", false);
		expect(futIsins[0].length).toBeLessThanOrEqual(20);
	});

	it("converts US class-share dot tickers for Yahoo Finance while keeping .NS/.BO intact", () => {
		expect(normalizeYahooSymbol("BRK.B")).toBe("BRK-B");
		expect(normalizeYahooSymbol("BF.B")).toBe("BF-B");
		expect(normalizeYahooSymbol("RELIANCE.NS")).toBe("RELIANCE.NS");
		expect(normalizeYahooSymbol("TCS.BO")).toBe("TCS.BO");
		expect(normalizeYahooSymbol("AAPL")).toBe("AAPL");
	});
});

describe("Wave Perf & Gap Closure — Regression Guards", () => {
	it("has zero eager top-level jspdf / jspdf-autotable imports in client/src", () => {
		const eagerPdfImport = /^import\s+.*from\s+["']jspdf(?:-autotable)?["']/m;
		const offenders: string[] = [];
		for (const file of collectClientFiles(CLIENT_SRC)) {
			const content = fs.readFileSync(file, "utf8");
			if (eagerPdfImport.test(content)) {
				offenders.push(path.relative(CLIENT_SRC, file));
			}
		}
		expect(offenders).toEqual([]);
	});

	it("keeps all 5 missing schema-repair functions wired inside schema-repairs-runner.ts", () => {
		const runnerSrc = fs.readFileSync(
			path.join(REPO_ROOT, "server/startup/schema-repairs-runner.ts"),
			"utf8",
		);
		for (const fn of [
			"createISINRegistryTable",
			"applyPhaseC_ISINResolverAndColumns",
			"ensureMultiVendorInstrumentMasterColumns",
			"ensureIrisCatalogTables",
			"ensureStrategyBacktestRunsTable",
		]) {
			expect(runnerSrc).toContain(fn);
		}
	});
});
