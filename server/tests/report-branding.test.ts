import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockSelect } = vi.hoisted(() => ({
	mockSelect: vi.fn(),
}));

vi.mock("../db", () => ({
	db: {
		select: mockSelect,
	},
}));

import { resolveReportBranding } from "../modules/research/brandingResolver";
import {
	generateOnePager,
	generatePDF,
	generatePPT,
	type ReportData,
} from "../modules/research/reportService";

const baseReport: ReportData = {
	symbol: "INFY.NS",
	companyName: "Infosys Ltd",
	exchange: "NSE",
	sector: "Information Technology",
	industry: "IT Services",
	broadSector: "Technology",
	financials: {
		symbol: "INFY.NS",
		companyName: "Infosys Ltd",
		currency: "INR",
		price: 1850,
		previousClose: 1835,
		marketCap: 7680000000000,
		pe: 26.4,
		eps: 70.1,
		roe: 0.31,
		debtToEquity: 0.08,
		revenueGrowth: 0.06,
		earningsGrowth: 0.08,
		dividendYield: 0.021,
		fiftyTwoWeekHigh: 1990,
		fiftyTwoWeekLow: 1380,
		returns1M: 0.03,
		returns3M: 0.08,
		returns6M: 0.14,
		returns1Y: 0.22,
		targetMeanPrice: 2050,
	} as any,
	rating: {
		rating: "BUY",
		score: 76,
		rationale: "Steady margin profile and digital cloud deal pipeline.",
		breakdown: { fundamentals: 80, valuation: 72, momentum: 75 },
	} as any,
	levels: {
		stopLoss: 1690,
		support: 1750,
		target1: 2020,
		target2: 2150,
	} as any,
	weekRange52Position: "77% of 52W Range",
	valuationSummary: "Trading near 3Y median P/E.",
	generatedAt: "04 Dec 2026",
	priceTarget: {
		bear: 1700,
		base: 2050,
		bull: 2220,
		blended: 2050,
		upside: 10.8,
		targetPE: 28,
		targetPB: 8,
		peBased: 1963,
		pbBased: 2040,
	} as any,
	peg: 2.1,
	thesis: ["Strong Tier-1 digital transformation backlog.", "Net-cash balance sheet with >80% FCF payout."],
	risks: ["US discretionary IT spend slowdown.", "Visa/onshore wage inflation."],
	shareholding: null,
	peers: [],
	sectorAvg: null,
	commentary: null,
	managementNote: "Management reaffirmed constant-currency guidance.",
	companyDescription: "Global IT consulting & digital services leader.",
	plHistory: null,
	bsHistory: null,
	cfHistory: null,
	ratiosHistory: null,
	quarterlyHistory: null,
	salesCagr3Y: 0.09,
	salesCagr5Y: 0.11,
	profitCagr3Y: 0.08,
	profitCagr5Y: 0.10,
};

describe("RIA Custom Report Branding & Generators", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("sanitizes request branding overrides and prioritizes them over advisor profile", async () => {
		mockSelect.mockReturnValueOnce({
			from: vi.fn().mockReturnValue({
				where: vi.fn().mockReturnValue({
					limit: vi.fn().mockResolvedValue([
						{
							firmName: "Saved Wealth Desk",
							fullName: "Arjun Mehta",
							sebiRegNumber: "INA000001111",
							arnCode: "ARN-111111",
							euinNumber: "E111111",
						},
					]),
				}),
			}),
		});

		const req: any = {
			user: { id: "agent-1" },
			body: {
				branding: {
					firmName: "Horizon RIA Advisory\nPrivate",
					primaryColor: "#059669",
					darkColor: "invalid-color",
					customDisclaimer: "Prepared for HNI client mandate.",
				},
			},
		};

		const resolved = await resolveReportBranding(req);
		expect(resolved?.firmName).toBe("Horizon RIA Advisory Private");
		expect(resolved?.advisorName).toBe("Arjun Mehta");
		expect(resolved?.sebiRegNumber).toBe("INA000001111");
		expect(resolved?.primaryColor).toBe("059669");
		expect(resolved?.darkColor).toBeUndefined();
		expect(resolved?.customDisclaimer).toBe("Prepared for HNI client mandate.");
	});

	it("generates branded PDF, One-Pager, and PPTX buffers cleanly", async () => {
		const brandedReport: ReportData = {
			...baseReport,
			branding: {
				firmName: "Crestview Wealth RIA",
				advisorName: "Priya Sharma",
				sebiRegNumber: "INA000099999",
				arnCode: "ARN-999999",
				primaryColor: "059669",
				darkColor: "064E3B",
				contactLine: "desk@crestview.in",
				customDisclaimer: "Exclusive RIA Mandate Note.",
			},
		};

		const [onePagerBuf, pdfBuf, pptBuf] = await Promise.all([
			generateOnePager(brandedReport),
			generatePDF(brandedReport),
			generatePPT(brandedReport),
		]);

		expect(Buffer.isBuffer(onePagerBuf)).toBe(true);
		expect(onePagerBuf.subarray(0, 4).toString("utf8")).toBe("%PDF");
		expect(Buffer.isBuffer(pdfBuf)).toBe(true);
		expect(pdfBuf.subarray(0, 4).toString("utf8")).toBe("%PDF");
		expect(Buffer.isBuffer(pptBuf)).toBe(true);
		expect(pptBuf.byteLength).toBeGreaterThan(10000);
	});
});
