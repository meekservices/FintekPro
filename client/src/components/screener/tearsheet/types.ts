/**
 * Shared TypeScript types for the Unified Institutional Screener & Research Tear-Sheet.
 */

export interface HistoricalTableData {
	headers: string[];
	rows: { label: string; values: (number | null)[] }[];
}

export interface ValuationBandData {
	period: "3Y" | "5Y";
	metric: "PE" | "PB";
	currentMultiple: number;
	median: number;
	mean: number;
	stdDev: number;
	min: number;
	max: number;
	bands: {
		minus2Sigma: number;
		minus1Sigma: number;
		median: number;
		plus1Sigma: number;
		plus2Sigma: number;
	};
	valuationStatus:
		| "DEEP_DISCOUNT"
		| "UNDERVALUED"
		| "FAIR_VALUE"
		| "PREMIUM"
		| "OVERVALUED";
	percentileRank: number;
	discountPremiumVsMedianPercent: number;
	sampleCount: number;
	timeSeries?: Array<{
		date: string;
		price: number;
		multiple: number;
		minus2Sigma: number;
		minus1Sigma: number;
		median: number;
		plus1Sigma: number;
		plus2Sigma: number;
	}>;
}

export interface TearSheetData {
	engine_version: string;
	calculation_timestamp: string;
	symbol: string;
	companyName: string;
	exchange: string;
	sector: string | null;
	industry: string | null;
	currentPrice: number | null;
	priceTarget: {
		peBased: number | null;
		pbBased: number | null;
		consensusBased?: number | null;
		blended: number | null;
		upside: number | null;
		targetPE: number | null;
		targetPB: number | null;
		bear: number | null;
		base: number | null;
		bull: number | null;
		method: string;
	} | null;
	peg: number | null;
	rating: {
		rating: string;
		score: number;
		breakdown: {
			fundamentals: number;
			valuation: number;
			momentum: number;
		};
		rationale: string;
	};
	levels: {
		support: number;
		resistance: number;
		stopLoss: number;
		target1: number;
		target2: number;
	} | null;
	weekRange52Position: string;
	valuationSummary: string;
	thesis: string[];
	risks: string[];
	managementNote: string;
	valuationCone: {
		currentPrice: number;
		currentPe: number | null;
		currentPb: number | null;
		ttmEps: number | null;
		bookValuePerShare: number | null;
		pe3Y: ValuationBandData | null;
		pe5Y: ValuationBandData | null;
		pb3Y: ValuationBandData | null;
		pb5Y: ValuationBandData | null;
	} | null;
	sectorRelativeValuation: {
		sector: string;
		companyMetrics: {
			pe: number | null;
			pb: number | null;
			evToEbitda: number | null;
			roe: number | null;
			dividendYield: number | null;
		};
		sectorMedians: {
			companyCount: number;
			medianPe: number;
			medianPb: number;
			medianEvToEbitda: number;
			medianRoe: number;
			medianDividendYield: number;
		};
		relativeComparison: {
			peDiscountPremiumPercent: number | null;
			pbDiscountPremiumPercent: number | null;
			status: "DISCOUNT_TO_SECTOR" | "IN_LINE_WITH_SECTOR" | "PREMIUM_TO_SECTOR";
			summary: string;
		};
	} | null;
	pivots: {
		basedOn: {
			date: string | null;
			open: number | null;
			high: number | null;
			low: number | null;
			close: number | null;
		};
		levels: {
			classic: Record<string, number>;
			fibonacci: Record<string, number>;
			camarilla: Record<string, number>;
			woodie: Record<string, number>;
		};
	} | null;
	institutionalHolders: Array<{
		id: string;
		holder: string | null;
		amcName?: string | null;
		shares: string | null;
		dateReported: string | null;
		change: string | null;
		weightPercent: string | null;
		source: "institutional_holders" | "amfi_mutual_funds";
	}>;
	institutionalHoldersSource: "institutional_holders" | "amfi_mutual_funds" | "none";
	insiderTrades: Array<{
		id: string;
		filingDate: string | null;
		transactionDate: string | null;
		reportingName: string | null;
		transactionType: string | null;
		securitiesOwned: string | null;
		securitiesTransacted: string | null;
		price: string | null;
		formType: string | null;
		link: string | null;
	}>;
	institutionalFlow: {
		institutionalSentimentScore: number;
		classification: string;
		blockDealSummary: {
			totalBlockBuyValueCr: number;
			totalBlockSellValueCr: number;
			netBlockFlowCr: number;
			dominantBuyer?: string;
			dominantSeller?: string;
		};
		alerts: Array<{ type: string; message: string }>;
		explanation: string;
	};
	analystTargets: Array<{
		id: string;
		publishedDate: string | null;
		analystName: string | null;
		analystCompany: string | null;
		priceTarget: string | null;
		adjPriceTarget: string | null;
		priceWhenPosted: string | null;
		newsTitle: string | null;
		newsUrl: string | null;
	}>;
	analystGrades: Array<{
		id: string;
		publishedDate: string | null;
		gradingCompany: string | null;
		previousGrade: string | null;
		newGrade: string | null;
		action: string | null;
		priceWhenPosted: string | null;
	}>;
	news: Array<{
		id: string;
		publishedDate: string | null;
		title: string | null;
		site: string | null;
		text: string | null;
		url: string | null;
	}>;
	forensics: {
		piotroskiScore: number | null;
		piotroskiDetails: Record<string, unknown> | null;
		altmanZScore: number | null;
		beneishMScore: number | null;
		sloanAccrualRatio: number | null;
		cashFlowConversionRatio: number | null;
		cfoToEbitda: number | null;
		evaSpread: number | null;
		amihudIlliquidity: number | null;
		deliveryPercent: number | null;
		deliveryVolumeRatio: number | null;
		magicFormulaRank: number | null;
		promoterPledgeEncumbrance: number | null;
		revenueCagr3Y: number | null;
		epsCagr3Y: number | null;
	};
	historicalStatements: {
		companyDescription: string | null;
		plHistory: HistoricalTableData | null;
		bsHistory: HistoricalTableData | null;
		cfHistory: HistoricalTableData | null;
		ratiosHistory: HistoricalTableData | null;
		quarterlyHistory: HistoricalTableData | null;
	};
	advisoryGovernance: {
		isDecisionSupportOnly: boolean;
		confidence_score: number;
		lowConfidenceDowngrade: boolean;
		factors_considered: string[];
		model_version: string;
		disclaimer: string;
	};
	unifiedSignal?: {
		unifiedScore: number;
		unifiedRating: string;
		valuationSignal: string;
		blendedUpsidePct: number | null;
	};
	formula_applied: string;
	intermediate_steps: string[];
	warnings: string[];
}
