import { describe, it, expect } from "vitest";
import {
	scoreSectorOutlookHeatmap,
	type RawSectorAggregate,
} from "../services/macro/sector-outlook-heatmap-service";

const SAMPLE_SECTORS: RawSectorAggregate[] = [
	{
		sector: "Healthcare & Pharma",
		stockCount: 45,
		avgReturn1dPct: 1.2,
		avgReturn1wPct: 3.1,
		avgReturn1mPct: 6.5,
		avgReturn3mPct: 14.0,
		avgReturn1yPct: 28.0,
		pctAboveSma50: 78,
		pctAboveSma200: 82,
		avgDeliveryPct: 58,
		medianPe: 26,
		medianPb: 4.5,
	},
	{
		sector: "Information Technology",
		stockCount: 38,
		avgReturn1dPct: 0.4,
		avgReturn1wPct: 2.2,
		avgReturn1mPct: 4.0,
		avgReturn3mPct: 2.0,
		avgReturn1yPct: 12.0,
		pctAboveSma50: 62,
		pctAboveSma200: 55,
		avgDeliveryPct: 54,
		medianPe: 28,
		medianPb: 6.2,
	},
	{
		sector: "Metals & Mining",
		stockCount: 30,
		avgReturn1dPct: -1.4,
		avgReturn1wPct: -3.5,
		avgReturn1mPct: -6.2,
		avgReturn3mPct: -8.5,
		avgReturn1yPct: -4.0,
		pctAboveSma50: 22,
		pctAboveSma200: 30,
		avgDeliveryPct: 35,
		medianPe: 18,
		medianPb: 2.1,
	},
	{
		sector: "Financial Services",
		stockCount: 60,
		avgReturn1dPct: 0.1,
		avgReturn1wPct: -1.2,
		avgReturn1mPct: -2.0,
		avgReturn3mPct: 9.0,
		avgReturn1yPct: 19.0,
		pctAboveSma50: 52,
		pctAboveSma200: 68,
		avgDeliveryPct: 50,
		medianPe: 17,
		medianPb: 2.4,
	},
];

describe("DMIE Sector Outlook & Heatmap Service", () => {
	it("classifies RRG quadrants, valuation heat, and Overweight/Underweight stances deterministically", () => {
		const report = scoreSectorOutlookHeatmap(SAMPLE_SECTORS, "risk_off");

		expect(report.marketSummary.totalSectors).toBe(4);
		expect(report.marketSummary.totalStocksAnalyzed).toBe(173);
		expect(report.disclaimer).toContain("FASP-AI v1.0");

		const pharma = report.sectors.find((s) => s.sector === "Healthcare & Pharma")!;
		const it = report.sectors.find((s) => s.sector === "Information Technology")!;
		const metals = report.sectors.find((s) => s.sector === "Metals & Mining")!;
		const fin = report.sectors.find((s) => s.sector === "Financial Services")!;

		expect(pharma.rrgQuadrant).toBe("LEADING");
		expect(pharma.outlook).toBe("OVERWEIGHT");
		expect(pharma.macroRegimeTilt).toBe(6); // defensive boost in risk_off

		expect(it.rrgQuadrant).toBe("IMPROVING"); // 3M below median, 1M/1W accelerating above median
		expect(fin.rrgQuadrant).toBe("WEAKENING"); // 3M above median, 1M/1W decelerating
		expect(metals.rrgQuadrant).toBe("LAGGING");
		expect(metals.outlook).toBe("UNDERWEIGHT");
		expect(metals.macroRegimeTilt).toBe(-6); // cyclical headwind in risk_off

		// Deterministic: same input → identical output
		const replay = scoreSectorOutlookHeatmap(SAMPLE_SECTORS, "risk_off");
		expect(replay).toEqual(report);
	});

	it("flips macro regime tilt in risk_on to favor cyclicals over defensives", () => {
		const riskOff = scoreSectorOutlookHeatmap(SAMPLE_SECTORS, "risk_off");
		const riskOn = scoreSectorOutlookHeatmap(SAMPLE_SECTORS, "risk_on");

		const finOff = riskOff.sectors.find((s) => s.sector === "Financial Services")!;
		const finOn = riskOn.sectors.find((s) => s.sector === "Financial Services")!;
		expect(finOn.macroRegimeTilt).toBe(6);
		expect(finOn.heatScore).toBeGreaterThan(finOff.heatScore);
	});

	it("handles empty sector inputs gracefully without NaN", () => {
		const empty = scoreSectorOutlookHeatmap([], "neutral");
		expect(empty.sectors).toEqual([]);
		expect(empty.marketSummary.totalSectors).toBe(0);
		expect(empty.marketSummary.marketMedianPe).toBeNull();
	});
});
