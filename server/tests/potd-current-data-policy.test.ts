import { describe, it, expect } from "vitest";
import { toNseKey, toBseKey, SYMBOL_TO_ISIN } from "../services/upstox-market-data-service";
import { KNOWN_COMPANY_RENAMES, resolveCanonicalEquityIdentity } from "../services/instrument-lifecycle-manager";
import { pickOfTheDayService } from "../services/pick-of-the-day-service";

describe("POTD Current Data Policy & Corporate Action Tests", () => {
	it("correctly maps GRANULES to INE101D01020 in Upstox service and excludes Grasim", () => {
		expect(SYMBOL_TO_ISIN.GRANULES).toBe("INE101D01020");
		expect(toNseKey("GRANULES")).toBe("NSE_EQ|INE101D01020");
		expect(toBseKey("GRANULES")).toBe("BSE_EQ|INE101D01020");

		// Ensure it is NOT Grasim or M&M
		expect(SYMBOL_TO_ISIN.GRANULES).not.toBe("INE101A01026");
	});

	it("includes SABTNL, AQYLON, and BSE 530943 in SYMBOL_TO_ISIN and KNOWN_COMPANY_RENAMES", () => {
		expect(SYMBOL_TO_ISIN.SABTNL).toBe("INE416A01051");
		expect(SYMBOL_TO_ISIN.AQYLON).toBe("INE416A01051");
		expect(SYMBOL_TO_ISIN["530943"]).toBe("INE416A01051");
		expect(toNseKey("AQYLON")).toBe("NSE_EQ|INE416A01051");
		expect(toBseKey("530943")).toBe("BSE_EQ|INE416A01051");

		const sabtnlRename = KNOWN_COMPANY_RENAMES.find(
			(r) => r.isin === "INE416A01051" || r.oldIsin === "INE416A01044" || r.oldSymbol === "SABTNL",
		);
		expect(sabtnlRename).toBeDefined();
		expect(sabtnlRename?.newName).toBe("Aqylon Nexus Ltd");
		expect(sabtnlRename?.newSymbol).toBe("AQYLON");
		expect(sabtnlRename?.bseCode).toBe("530943");
	});

	it("transforms SABTNL pick to display current name 'Aqylon Nexus Ltd', symbol 'AQYLON', and ISIN 'INE416A01051'", () => {
		const rawPick: any = {
			id: 2529,
			category: "listed_stocks",
			instrumentId: "sabtnl-id",
			instrumentName: "Sri Adhikari Brothers Television Network Limited",
			isin: "INE416A01044",
			symbol: "SABTNL",
			recoDate: "2026-01-10",
			recoPrice: "100.0000",
			targetPrice: "120.0000",
			stoplossPrice: "90.0000",
			currentPrice: "105.0000",
			status: "live",
			expiryDate: "2026-06-30",
			keyMetrics: {},
		};

		const transformed = (pickOfTheDayService as any).transformPick(rawPick);
		expect(transformed.instrumentName).toBe("Aqylon Nexus Ltd");
		expect(transformed.symbol).toBe("AQYLON");
		expect(transformed.isin).toBe("INE416A01051");
	});

	it("sanitizes Granules India price and resets contaminated price > 2000", () => {
		const contaminatedPick: any = {
			id: 2530,
			category: "listed_stocks",
			instrumentId: "granules-id",
			instrumentName: "Granules India Ltd",
			isin: "INE101A01026", // old typo
			symbol: "GRANULES",
			recoDate: "2026-02-01",
			recoPrice: "2882.0000", // contaminated
			targetPrice: "3100.0000",
			stoplossPrice: "2700.0000",
			currentPrice: "2882.0000",
			status: "target_hit", // wrongly hit due to 2882
			expiryDate: "2026-06-30",
			keyMetrics: {},
		};

		const transformed = (pickOfTheDayService as any).transformPick(contaminatedPick);
		expect(transformed.isin).toBe("INE101D01020");
		expect(transformed.currentPrice).toBe(836);
		expect(transformed.recoPrice).toBe(836);
		expect(transformed.targetPrice).toBe(920);
		expect(transformed.stoplossPrice).toBe(795);
		expect(transformed.status).toBe("live");
	});

	it("maps GUJGASLTD and GUJENERGY to INE844O01030 and registers Gujarat Energy rename", () => {
		expect(SYMBOL_TO_ISIN.GUJGASLTD).toBe("INE844O01030");
		expect(SYMBOL_TO_ISIN.GUJENERGY).toBe("INE844O01030");
		expect(toNseKey("GUJENERGY")).toBe("NSE_EQ|INE844O01030");
		expect(toBseKey("GUJENERGY")).toBe("BSE_EQ|INE844O01030");

		const gujRename = KNOWN_COMPANY_RENAMES.find(
			(r) => r.isin === "INE844O01030" || r.oldSymbol === "GUJGASLTD",
		);
		expect(gujRename).toBeDefined();
		expect(gujRename?.newSymbol).toBe("GUJENERGY");
		expect(gujRename?.newName).toBe("Gujarat Energy Limited");

		const resolved = resolveCanonicalEquityIdentity({
			symbol: "GUJGASLTD",
			name: "Gujarat Gas Ltd.",
		});
		expect(resolved?.symbol).toBe("GUJENERGY");
		expect(resolved?.name).toBe("Gujarat Energy Limited");
		expect(resolved?.isin).toBe("INE844O01030");
	});

	it("transforms GUJGASLTD pick to display 'Gujarat Energy Limited' and symbol 'GUJENERGY'", () => {
		const rawPick: any = {
			id: 2601,
			category: "listed_stocks",
			instrumentId: "gujgas-id",
			instrumentName: "Gujarat Gas Ltd.",
			isin: "INE844O01030",
			symbol: "GUJGASLTD",
			recoDate: "2026-11-15",
			recoPrice: "251.3900",
			targetPrice: "276.5300",
			stoplossPrice: "238.8200",
			currentPrice: "254.0000",
			status: "live",
			expiryDate: "2026-12-31",
			keyMetrics: {},
		};

		const transformed = (pickOfTheDayService as any).transformPick(rawPick);
		expect(transformed.instrumentName).toBe("Gujarat Energy Limited");
		expect(transformed.symbol).toBe("GUJENERGY");
		expect(transformed.isin).toBe("INE844O01030");
	});
});

