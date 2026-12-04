import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockGetStockDetail, mockGetValuationCone, mockGetSectorRelVal, mockSelect, mockGenerateCommentary } = vi.hoisted(() => ({
	mockGetStockDetail: vi.fn(),
	mockGetValuationCone: vi.fn(),
	mockGetSectorRelVal: vi.fn(),
	mockSelect: vi.fn(),
	mockGenerateCommentary: vi.fn(),
}));

vi.mock("../modules/research/aiCommentaryService", () => ({
	generateCommentary: mockGenerateCommentary,
}));

vi.mock("../services/screener/screener-query-engine", () => ({
	getStockDetail: mockGetStockDetail,
}));

vi.mock("../services/screener/valuation-cone-service", () => ({
	valuationConeService: {
		getValuationCone: mockGetValuationCone,
		getCompanySectorRelativeValuation: mockGetSectorRelVal,
	},
}));

vi.mock("../db", () => ({
	db: {
		select: mockSelect,
	},
}));

vi.mock("../services/fasp-ai-guardrail-service", () => ({
	faspAiGuardrailService: {
		auditOutbound: vi.fn((text: string) => ({
			approved: true,
			scrubbedText: text,
			deterministicViolations: [],
			explainability: {
				engine_version: "tearsheet-1.0.0",
				calculation_timestamp: new Date().toISOString(),
				confidence_score: 85,
				factors_considered: [],
				disclaimer_included: true,
			},
		})),
	},
}));

vi.mock("../services/engine-telemetry-bus", () => ({
	telemetryBus: {
		report: vi.fn(),
	},
}));

vi.mock("../logger", () => ({
	logger: {
		info: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
	},
}));

import {
	getInstitutionalTearSheet,
	getInstitutionalComparison,
	getSectorAiOutlook,
	INSTITUTIONAL_TEARSHEET_ENGINE_VERSION,
} from "../services/screener/institutional-tearsheet-service";
import { computeUnifiedEquitySignal } from "../services/screener/unified-equity-signal";

function makeChain(rows: unknown[]) {
	const chain: Record<string, unknown> = {};
	chain.from = vi.fn(() => chain);
	chain.innerJoin = vi.fn(() => chain);
	chain.where = vi.fn(() => chain);
	chain.orderBy = vi.fn(() => chain);
	chain.limit = vi.fn(async () => rows);
	return chain;
}

describe("Institutional Tear-Sheet Service (GCR v1.0 & FASP-AI v1.0)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockSelect.mockImplementation(() => makeChain([]));
	});

	it("returns null when stock symbol is not found in universe", async () => {
		mockGetStockDetail.mockResolvedValueOnce(null);
		const res = await getInstitutionalTearSheet("UNKNOWNXYZ");
		expect(res).toBeNull();
		expect(mockGetStockDetail).toHaveBeenCalledWith("UNKNOWNXYZ");
	});

	it("builds a deterministic GCR v1.0 + FASP-AI v1.0 tear-sheet payload from screener data", async () => {
		mockGetStockDetail.mockResolvedValueOnce({
			stock: {
				symbol: "TCS",
				companyName: "Tata Consultancy Services Ltd",
				exchange: "NSE",
				sector: "Information Technology",
				industry: "IT Consulting & Software",
				currentPrice: "3800",
				previousClose: "3760",
				marketCapValue: "13800000000000",
				peRatio: "28.5",
				pbRatio: "12.4",
				roe: "48.2",
				roce: "56.1",
				eps: "133.33",
				bookValue: "306.45",
				dividendYield: "1.6",
				weekHigh52: "4592",
				weekLow52: "3311",
				currency: "INR",
			},
			financials: [
				{
					peRatio: "28.5",
					pbRatio: "12.4",
					roe: "0.482",
					roce: "0.561",
					debtToEquity: "0.08",
					revenueGrowth: "0.095",
					earningsGrowth: "0.112",
					eps: "133.33",
					bookValue: "306.45",
					dividendYield: "0.016",
					operatingCashFlow: "44000",
					freeCashFlow: "41000",
					revenue: "240893",
					netIncome: "45908",
					operatingMargin: "0.246",
					companyDescription: "Global IT services leader.",
					plHistory: {
						headers: ["Mar 2024", "Mar 2025"],
						rows: [{ label: "Sales", values: [240893, 255000] }],
					},
				},
			],
			derivedMetrics: {
				momentumScore: "64.00",
				beta: "0.78",
				piotroskiScore: 8,
				altmanZScore: "14.20",
				beneishMScore: "-2.45",
				cashFlowConversionRatio: "0.96",
				cfoToEbitda: "0.82",
				evaSpread: "0.31",
				magicFormulaRank: 18,
				deliveryPercent: "0.58",
				revenueCagr3Y: "0.11",
				epsCagr3Y: "0.12",
			},
			shareholding: [
				{
					promoterHolding: "71.77",
					promoterHoldingChange: "0.00",
					fiiHolding: "12.65",
					fiiHoldingChange: "0.25",
					diiHolding: "10.80",
					diiHoldingChange: "0.40",
					pledgedShares: "0.00",
				},
			],
			analystConsensus: {
				avgTarget: "4250",
			},
			marqueeBrokerageViews: {
				targetMean: 4250,
				quotingSummary: "Street remains constructive on deal pipeline recovery.",
			},
		});

		mockGetValuationCone.mockResolvedValueOnce({
			symbol: "TCS",
			currentPrice: 3800,
			currentPe: 28.5,
			currentPb: 12.4,
			ttmEps: 133.33,
			bookValuePerShare: 306.45,
			pe3Y: {
				period: "3Y",
				metric: "PE",
				currentMultiple: 28.5,
				median: 29.2,
				mean: 29.5,
				stdDev: 2.1,
				min: 24.0,
				max: 34.5,
				bands: {
					minus2Sigma: 25.0,
					minus1Sigma: 27.1,
					median: 29.2,
					plus1Sigma: 31.3,
					plus2Sigma: 33.4,
				},
				valuationStatus: "FAIR_VALUE",
				percentileRank: 42.5,
				discountPremiumVsMedianPercent: -2.4,
				sampleCount: 750,
			},
			pe5Y: null,
			pb3Y: null,
			pb5Y: null,
		});

		mockGetSectorRelVal.mockResolvedValueOnce(null);

		const result = await getInstitutionalTearSheet("tcs.ns", "advisor-1");

		expect(result).not.toBeNull();
		expect(result!.engine_version).toBe(INSTITUTIONAL_TEARSHEET_ENGINE_VERSION);
		expect(result!.symbol).toBe("TCS");
		expect(result!.priceTarget).not.toBeNull();
		expect(result!.priceTarget!.bear).toBeLessThan(result!.priceTarget!.base!);
		expect(result!.priceTarget!.bull).toBeGreaterThan(result!.priceTarget!.base!);
		expect(result!.valuationCone?.pe3Y?.valuationStatus).toBe("FAIR_VALUE");
		expect(result!.forensics.piotroskiScore).toBe(8);
		expect(result!.forensics.beneishMScore).toBe(-2.45);
		expect(result!.historicalStatements.plHistory?.rows.length).toBe(1);
		expect(result!.thesis.length).toBeGreaterThanOrEqual(4);
		expect(result!.advisoryGovernance.isDecisionSupportOnly).toBe(true);
		expect(result!.advisoryGovernance.confidence_score).toBeGreaterThanOrEqual(75);
		expect(result!.formula_applied).toContain("Unified Institutional Tear-Sheet");
		expect(result!.unifiedSignal.unifiedScore).toBe(result!.rating.score);
	});

	it("computes deterministic unified equity signals with explainability metadata", () => {
		const sig = computeUnifiedEquitySignal({
			symbol: "INFY",
			compositeScore: 76,
			dcfUpsidePercent: 28,
			analystUpsidePct: 22,
			grahamUpsidePct: 15,
			peRatio: 22,
			piotroskiScore: 8,
		});

		expect(sig.unifiedRating).toBe("STRONG BUY");
		expect(sig.valuationSignal).toBe("UNDERVALUED");
		expect(sig.blendedUpsidePct).toBe(23.6);
		expect(sig.unifiedScore).toBe(84);
		expect(sig.intermediate_steps.length).toBeGreaterThanOrEqual(4);
	});

	it("compares multiple equities side-by-side and tracks missing symbols", async () => {
		mockGetStockDetail.mockImplementation(async (sym: string) => {
			if (sym === "MISSING") return null;
			return {
				stock: {
					symbol: sym,
					companyName: `${sym} Ltd`,
					sector: "IT",
					currentPrice: "1000",
					peRatio: "20",
					pbRatio: "4",
					roe: "22",
					roce: "25",
				},
				financials: [{ peRatio: "20", pbRatio: "4", roe: "0.22", roce: "0.25", debtToEquity: "0.1" }],
				derivedMetrics: { compositeScore: "75", piotroskiScore: 8 },
				shareholding: [],
				analystConsensus: { avgTarget: "1200", upsidePct: "20" },
			};
		});
		mockGetValuationCone.mockResolvedValue(null);
		mockGetSectorRelVal.mockResolvedValue(null);

		const cmp = await getInstitutionalComparison(["INFY", "WIPRO", "MISSING"]);
		expect(cmp.items.map((i) => i.symbol)).toEqual(["INFY", "WIPRO"]);
		expect(cmp.missingSymbols).toEqual(["MISSING"]);
	});

	it("generates lazy AI sector outlook with FASP-AI v1.0 compliance", async () => {
		mockGetStockDetail.mockResolvedValueOnce({
			stock: {
				symbol: "HDFCBANK",
				companyName: "HDFC Bank Ltd",
				sector: "Financial Services",
				industry: "Private Sector Bank",
				currentPrice: "1700",
			},
			financials: [{ peRatio: "18.5", roe: "0.165", debtToEquity: "1.1" }],
			derivedMetrics: {},
			analystConsensus: {},
		});
		mockGenerateCommentary.mockResolvedValueOnce({
			industryTrends: "Credit growth in retail and SME segments remains resilient.",
			expansionPlans: "Branch expansion and digital deposit mobilization continue.",
			outlook: "Stable asset quality supports long-term compounding.",
		});

		const outlook = await getSectorAiOutlook("HDFCBANK", "advisor-2");
		expect(outlook).not.toBeNull();
		expect(outlook!.symbol).toBe("HDFCBANK");
		expect(outlook!.commentary.industryTrends).toContain("Credit growth");
		expect(outlook!.disclaimer).toContain("FASP-AI v1.0");
	});
});
