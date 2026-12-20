import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
	getMarketAwareRefetchInterval,
	isGlobalTickerActive,
	isIndianEquityMarketOpen,
	isMcxMarketOpen,
} from "../../client/src/lib/market-hours";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const CLIENT_SRC = path.join(REPO_ROOT, "client/src");

/**
 * Purpose: Recursively gather TypeScript/TSX source files under a directory.
 * Inputs: dir (absolute directory path).
 * Outputs: Array of absolute file paths excluding test/spec files.
 * Edge cases: Skips non-existent directories gracefully.
 */
function collectClientSourceFiles(dir: string): string[] {
	if (!fs.existsSync(dir)) return [];
	const out: string[] = [];
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			out.push(...collectClientSourceFiles(full));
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

describe("Wave UI Upgrade — Market-Hours Polling Helpers", () => {
	it("treats weekday NSE trading hours (Mon 10:30 IST) as open for NSE, MCX, and global", () => {
		// 2026-12-21 is Monday; 05:00 UTC = 10:30 IST
		const monMorningIst = new Date("2026-12-21T05:00:00Z");
		expect(isIndianEquityMarketOpen(monMorningIst)).toBe(true);
		expect(isMcxMarketOpen(monMorningIst)).toBe(true);
		expect(isGlobalTickerActive(monMorningIst)).toBe(true);
	});

	it("keeps MCX active during evening session (Mon 20:00 IST) while NSE is closed", () => {
		// 14:30 UTC = 20:00 IST = 09:30 EST (US regular session open)
		const monEveningIst = new Date("2026-12-21T14:30:00Z");
		expect(isIndianEquityMarketOpen(monEveningIst)).toBe(false);
		expect(isMcxMarketOpen(monEveningIst)).toBe(true);
		expect(isGlobalTickerActive(monEveningIst)).toBe(true);
	});

	it("treats Sunday night IST as closed across NSE, MCX, and global venues", () => {
		// 2026-12-20 is Sunday; 16:30 UTC = 22:00 IST
		const sunNightIst = new Date("2026-12-20T16:30:00Z");
		expect(isIndianEquityMarketOpen(sunNightIst)).toBe(false);
		expect(isMcxMarketOpen(sunNightIst)).toBe(false);
		expect(isGlobalTickerActive(sunNightIst)).toBe(false);
	});

	it("returns bounded dynamic polling intervals from getMarketAwareRefetchInterval", () => {
		const cb = getMarketAwareRefetchInterval(15_000, 120_000, "global");
		const interval = cb();
		expect(interval === 15_000 || interval === 120_000).toBe(true);

		const clamped = getMarketAwareRefetchInterval(100, 50, "nse");
		expect(clamped()).toBeGreaterThanOrEqual(1000);
	});
});

describe("Wave UI Upgrade — authedFetch Regression Guard", () => {
	it("has zero bare fetch('/api/...') calls outside client/src/lib/queryClient.ts", () => {
		const bareFetchPattern = /(?<![a-zA-Z0-9_$.])(?:window\.)?fetch\s*\(\s*[`"']\/api\//;
		const offenders: string[] = [];

		for (const file of collectClientSourceFiles(CLIENT_SRC)) {
			const rel = path.relative(CLIENT_SRC, file);
			if (rel === path.join("lib", "queryClient.ts")) continue;
			const content = fs.readFileSync(file, "utf8");
			if (bareFetchPattern.test(content)) {
				offenders.push(rel);
			}
		}

		expect(offenders).toEqual([]);
	});
});

describe("Wave UI Upgrade — P1 Backend Telemetry & P2 Shadcn Dialog Contracts", () => {
	it("exposes 5-tier provider keys in admin data-providers usage route", () => {
		const routeSrc = fs.readFileSync(
			path.join(REPO_ROOT, "server/routes/admin/index-7.ts"),
			"utf8",
		);
		expect(routeSrc).toContain("googleWorkspaceSheets:");
		expect(routeSrc).toContain("upstox:");
		expect(routeSrc).toContain("indianApi:");
		expect(routeSrc).toContain("fmp:");
		expect(routeSrc).toContain("alphaVantage:");
	});

	it("enriches /api/picks/stats with cached institutionalTearsheet", () => {
		const picksRouteSrc = fs.readFileSync(
			path.join(REPO_ROOT, "server/routes/pick-of-the-day-1.ts"),
			"utf8",
		);
		expect(picksRouteSrc).toContain("getCachedInstitutionalTearsheet");
		expect(picksRouteSrc).toContain("institutionalTearsheet,");
		expect(picksRouteSrc).toContain("POTD-Tearsheet-v2.1");
	});

	it("removes blocking alert()/confirm() calls from upgraded client components", () => {
		const upgraded = [
			"components/wealth/proposals.tsx",
			"components/wealth/investment-recommendations.tsx",
			"components/ObjectUploader.tsx",
			"components/DematTab.tsx",
			"components/admin/OwnAccountProfitTargetPanel.tsx",
			"pages/cibil.tsx",
			"pages/policybazaar.tsx",
			"pages/mutual-funds.tsx",
		];
		const blockingPattern = /\b(?:window\.)?(?:alert|confirm)\s*\(/;
		const hits = upgraded.filter((rel) =>
			blockingPattern.test(fs.readFileSync(path.join(CLIENT_SRC, rel), "utf8")),
		);
		expect(hits).toEqual([]);
	});
});
