import { useState, useEffect, useMemo, useDeferredValue, Fragment } from "react";
import {
	SectorBarSegment,
	SectorDot,
	SectorHeader,
} from "@/components/sector-color-elements";
import { useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import {
	Sheet,
	SheetContent,
	SheetHeader,
	SheetTitle,
	SheetDescription,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { ScrollableTabsList } from "@/components/ScrollableTabsList";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
	DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient, getStoredSessionId, authedFetch } from "@/lib/queryClient";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { calculateIpoListingGain } from "@shared/calculations";
import {
	computeDynamicInstrumentSignal,
	getPickVisibilityEndDate,
	isPickExpiredAt,
	isWithinHorizonPlusOneMonth,
	type DynamicSignalType,
} from "@shared/pick-signals";
import { MarketChart } from "@/components/dashboard/market-chart";
import { UpstoxCurrencyIrdPanel } from "@/components/dashboard/UpstoxCurrencyIrdPanel";
import {
	TrendingUp,
	TrendingDown,
	Target,
	Shield as LucideShield,
	Sparkles,
	BarChart3,
	Landmark,
	Building2,
	Globe,
	Coins,
	Calendar,
	Clock,
	CheckCircle,
	XCircle,
	AlertCircle,
	ArrowUpRight,
	ArrowDownRight,
	ArrowRightLeft,
	Percent,
	History,
	Trophy,
	Bookmark,
	BookmarkCheck,
	Share2,
	Mail,
	MessageSquare,
	Bell,
	BrainCircuit,
	Timer,
	PieChart,
	AlertTriangle,
	Activity,
	Flame,
	Star,
	Brain,
	RefreshCw,
	Users,
	Send,
	ExternalLink,
	ChevronRight,
	Info,
	X,
	Download,
	FileText,
	Lightbulb,
	Copy,
	Zap,
	Search,
	Calculator,
	LayoutGrid,
	Table2,
	ArrowUpDown,
	ChevronUp,
	ChevronDown,
	Rocket,
	ShieldCheck,
	Layers,
} from "lucide-react";
import {
	LineChart,
	Line,
	XAxis,
	YAxis,
	CartesianGrid,
	Tooltip as RechartsTooltip,
	ResponsiveContainer,
	ReferenceLine,
} from "recharts";

import {
	DerivativePayoffSimulator,
	type StrategyLegItem,
} from "@/components/picks/DerivativePayoffSimulator";
import { SlideToConfirmOrderModal } from "@/components/picks/SlideToConfirmOrderModal";
import { PartnerClientDispatchModal } from "@/components/picks/PartnerClientDispatchModal";
import { MacroRegimeBanner, type MacroRegimeData } from "@/components/picks/MacroRegimeBanner";
import { PickRiskRewardGauge } from "@/components/picks/PickRiskRewardGauge";
import { PickDvmScorecard } from "@/components/picks/PickDvmScorecard";
import { DerivativePayoffRibbon } from "@/components/picks/DerivativePayoffRibbon";
import { FaspExplainabilityModal } from "@/components/picks/FaspExplainabilityModal";
import { PickBasketComposer } from "@/components/picks/PickBasketComposer";

import type { ComponentType } from "react";
import {
	getRegulatoryStageConfig,
	REGULATORY_STAGES,
	REGULATORY_LIFECYCLE_STEPS,
	type RegulatoryStage,
	type RegulatoryStageConfig,
} from "@shared/regulatory-stage";

// ── Domain types ─────────────────────────────────────────────────────────────

type DailyPick = {
	id: number;
	category: string;
	instrumentName: string;
	symbol?: string;
	isin?: string;
	market?: string;
	exchange?: string;
	recoDate: string;
	recoPrice: number;
	targetPrice: number;
	stoplossPrice: number;
	currentPrice?: number;
	status: string;
	expiryDate: string;
	returnPct?: number;
	daysHeld?: number;
	rationale: string;
	riskLevel: string;
	suitableFor: string[];
	/**
	 * Heterogeneous API response bag: holds primitive numbers (for arithmetic
	 * e.g. entryPrice), strings (strategy, expiry), and nested objects
	 * (e.g. greeks: { delta, theta, vega, gamma }). Typed as `any` intentionally
	 * — narrowing to a union breaks arithmetic and nested property access at
	 * all 20+ call sites across this file. (FintekPro GCR: `any` allowed when
	 * justified and documented.)
	 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	keyMetrics?: Record<string, any>;
	timeHorizon?:
		| "intraday"
		| "ultra_short_term"
		| "ultra_short"
		| "short_term"
		| "medium_term"
		| "long_term"
		| string;
	confidenceScore?: number;
	sectorCategory?: string;
	priceDataSource?: string;
	priceDataType?: string;
	priceRefreshInterval?: string;
	lastPriceUpdate?: string;
	dataFreshness?: "live" | "recent" | "delayed" | "stale" | "unknown";
	dynamicSignal?: DynamicSignalType;
	dynamicRating?: number;
	dynamicAction?: string;
	dynamicActionTone?: string;
	dynamicReason?: string;
	isExpired?: boolean;
	visibilityUntil?: string | null;
	isWithinRetention?: boolean;
};

type DataSourceInfo = {
	name: string;
	type: string;
	refreshInterval: string;
};

type PicksApiResponse = {
	success: boolean;
	picks: DailyPick[];
	dataSources?: Record<string, DataSourceInfo>;
	lastRefreshedAt?: string;
	categoryLastUpdated?: Record<string, string>;
	disclaimer?: string;
	isFallback?: boolean;
	fallbackDate?: string;
	message?: string;
	isTradingDay?: boolean;
	marketStatus?: "OPEN" | "CLOSED";
	isWeekendOrHoliday?: boolean;
	macroRegime?: MacroRegimeData;
	specialSession?: {
		name: string;
		startTime: string;
		endTime: string;
	};
};

type InstitutionalTearsheetSummary = {
	winRatePct: number;
	alphaLiftPct: number;
	benchmarkSource:
		| "golden_prices_idx_nifty_50"
		| "mf_benchmark_history"
		| "hurdle_fallback_12pct";
	sharpeRatio: number;
	sortinoRatio: number;
	informationRatio: number;
	profitFactor: number;
	maxDrawdownPct: number;
	totalAnalyzed: number;
	openLivePicksCount: number;
	openUnderwaterPicksCount: number;
	openUnrealizedDrawdownPct: number;
	isStatisticallySignificant: boolean;
	minimumSampleMet: boolean;
	categoryThresholds: Record<string, number>;
	effectiveGlobalThreshold: number;
	calibrationEpoch: string;
	engineVersion: string;
	calculationTimestamp: string;
};

type StatsApiResponse = {
	success: boolean;
	stats: PickStats;
	institutionalTearsheet?: InstitutionalTearsheetSummary | null;
	asOfDate?: string;
	lastDataRefresh?: string;
	disclaimer?: string;
};

type WatchlistItem = {
	watchlistId: number; // server returns `watchlistId`, not `id`
	pickId: number;
	addedAt: string;
	notes?: string;
	priceAlertEnabled: boolean;
	alertThreshold?: string;
	alertType?: string;
	pick: DailyPick; // always present — API uses innerJoin
};

type SectorAllocation = { count: number; percentage: number };

type DiversificationData = {
	sectorAllocation: Record<string, SectorAllocation>;
	concentrationRisk: string;
	diversificationScore: number;
	recommendations: string[];
};

type CategoryStats = {
	total: number;
	hits: number;
	hitRate: number;
	avgReturn?: number;
	targetHits?: number;
	stoplossHits?: number;
};

type PickStats = {
	totalPicks: number;
	livePicks: number;
	targetHits: number;
	stoplossHits: number;
	expired: number;
	hitRate: number;
	avgReturn: number;
	byCategory: Record<string, CategoryStats>;
};

type SignalType = DynamicSignalType;

type AIStockFundamentals = {
	peRatio?: number;
	pbRatio?: number;
	roe?: number;
	roce?: number;
	eps?: number;
	dividendYield?: number;
};

type AIStockTechnicals = {
	rsi: number;
	macd: string;
	movingAvg50: number;
	movingAvg200: number;
	weekHigh52: number;
	weekLow52: number;
	volumeTrend: string;
};

type AIStockReturns = {
	returns1M?: number;
	returns3M?: number;
	returns6M?: number;
	returns1Y?: number;
};

type AIStockTaxImplications = {
	holdingPeriod: string;
	stcgRate: number;
	ltcgRate: number;
	ltcgExemption: number;
	taxTip: string;
};

type AIStockRecommendation = {
	id: string;
	symbol: string;
	companyName: string;
	exchange: string;
	sector: string;
	marketCap: string;
	currentPrice: number;
	entryPrice: number;
	targetPrice: number;
	stopLoss: number;
	signal: SignalType;
	fintekproRating: number;
	confidence: number;
	riskScore: number;
	expectedReturn: number;
	timeHorizon: string;
	timeHorizonDays: number;
	fundamentals: AIStockFundamentals;
	technicals: AIStockTechnicals;
	returns: AIStockReturns;
	rationale: string;
	keyFactors: string[];
	riskFactors: string[];
	taxImplications: AIStockTaxImplications;
	generatedAt: string;
	modelVersion?: string;
	engineVersion?: string;
	dynamicAction?: string;
	dynamicReason?: string;
};

import {
	getRiskGuardLimits,
	computeGuardedPortfolioWeights,
	type RiskGuardLimits,
} from "@shared/portfolio-guardrails";
export { getRiskGuardLimits, computeGuardedPortfolioWeights, type RiskGuardLimits };

// ── UI config maps ────────────────────────────────────────────────────────────

const categoryIcons: Record<string, ComponentType<{ className?: string }>> = {
	portfolio: Brain,
	listed_stocks: TrendingUp,
	mutual_funds: BarChart3,
	bonds: Landmark,
	unlisted: Building2,
	ipo: Rocket,
	pre_ipo: Rocket,
	global_stocks: Globe,
	etfs: Coins,
	reits_invits: Building2,
	fixed_deposits: LucideShield,
	sgb: Coins,
	derivatives: Activity,
	commodities: Flame,
	currency_derivatives: ArrowRightLeft,
};

const categoryLabels: Record<string, string> = {
	portfolio: "Portfolio",
	listed_stocks: "Stocks",
	mutual_funds: "Mutual Funds",
	bonds: "Bonds",
	unlisted: "Unlisted",
	ipo: "IPO",
	pre_ipo: "Pre-IPO",
	global_stocks: "Global Stocks",
	etfs: "ETFs",
	reits_invits: "REITs/InvITs",
	fixed_deposits: "Fixed Deposits",
	sgb: "SGBs",
	derivatives: "Derivatives (F&O)",
	commodities: "Commodities (MCX/NCDEX)",
	currency_derivatives: "Currency & IRD (NCD_FO/BCD_FO)",
};

// Currency helper for global stocks (USD) vs domestic (INR)
const getCurrencySymbol = (category: string): string => {
	if (category === "global_stocks") return "$";
	return "₹";
};

const formatPrice = (price: number, category: string): string => {
	const symbol = getCurrencySymbol(category);
	return `${symbol}${price.toLocaleString("en-IN")}`;
};

/**
 * Returns true if this pick is a Live or Announced IPO pick.
 */
export const isIpoPick = (p: DailyPick) => {
	if (
		p.category === "listed_stocks" ||
		p.keyMetrics?.listingStage === "listed" ||
		p.keyMetrics?.listingStage === "transitioned_to_listed"
	) {
		return false;
	}
	const kmStage = (p.keyMetrics as any)?.listingStage || (p.keyMetrics as any)?.ipoStatus;
	return (
		p.category === "ipo" ||
		kmStage === "ipo" ||
		kmStage === "ipo_open" ||
		kmStage === "ipo_announced" ||
		kmStage === "live_ipo"
	);
};

/**
 * Returns true if this pick is a Pre-IPO pick.
 * Picks are now stored with category = "pre_ipo" by PreIpoStrategy.
 * Strictly excludes instruments that have graduated to live IPO or listed stage.
 */
export const isPreIpoPick = (p: DailyPick) => {
	// If the instrument is confirmed listed, marked as listed_stocks, or graduated to live IPO, it is strictly NOT pre-IPO
	if (
		p.category === "listed_stocks" ||
		p.keyMetrics?.listingStage === "listed" ||
		p.keyMetrics?.listingStage === "transitioned_to_listed" ||
		(p.instrumentName && /hdb financial|hdbfs/i.test(p.instrumentName)) ||
		isIpoPick(p)
	) {
		return false;
	}
	return (
		p.category === "pre_ipo" ||
		// Backward compat: old picks stored as unlisted with listingStage metadata
		(p.category === "unlisted" && p.keyMetrics?.listingStage === "pre_ipo")
	);
};

/**
 * Returns true if this pick belongs under the Unlisted & Pre-IPO / IPO groupings.
 * Groups unlisted assets, pre-IPO pipeline picks, and IPO picks together.
 */
export const isUnlistedOrPreIpo = (p: DailyPick) => {
	if (
		p.category === "listed_stocks" ||
		p.keyMetrics?.listingStage === "listed" ||
		p.keyMetrics?.listingStage === "transitioned_to_listed" ||
		(p.instrumentName && /hdb financial|hdbfs/i.test(p.instrumentName))
	) {
		return false;
	}
	return p.category === "unlisted" || p.category === "pre_ipo" || isPreIpoPick(p) || isIpoPick(p);
};

/**
 * Resolves the authoritative regulatory stage configuration for a given pick
 * strictly according to SEBI & MCA demarcation rules.
 */
export const getPickRegulatoryStageInfo = (p: DailyPick): RegulatoryStageConfig => {
	const kmStage = (p.keyMetrics as any)?.listingStage || (p.keyMetrics as any)?.ipoStatus;
	return getRegulatoryStageConfig(kmStage, p.category, p.instrumentName);
};


type StatusEntry = {
	color: string;
	icon: ComponentType<{ className?: string }>;
	label: string;
};

const statusConfig: Record<string, StatusEntry> = {
	live: { color: "bg-green-500", icon: Clock, label: "Live" },
	target_hit: { color: "bg-blue-500", icon: CheckCircle, label: "Target Hit" },
	stoploss_hit: { color: "bg-red-500", icon: XCircle, label: "Stoploss Hit" },
	expired: { color: "bg-muted", icon: AlertCircle, label: "Expired" },
};

const riskColors: Record<string, string> = {
	low: "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300",
	medium:
		"bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-300",
	high: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300",
};

type HorizonEntry = { label: string; color: string; icon: string };

const horizonConfig: Record<string, HorizonEntry> = {
	intraday: {
		label: "Intraday",
		color: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300",
		icon: "⚡",
	},
	ultra_short_term: {
		label: "Ultra Short Term",
		color: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-300",
		icon: "🚀",
	},
	ultra_short: {
		label: "Ultra Short Term",
		color: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-300",
		icon: "🚀",
	},
	short_term: {
		label: "Short Term",
		color: "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300",
		icon: "📈",
	},
	medium_term: {
		label: "Medium Term",
		color:
			"bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-300",
		icon: "📊",
	},
	long_term: {
		label: "Long Term",
		color: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-300",
		icon: "🎯",
	},
	// Legacy aliases (without underscore)
	short: {
		label: "Short Term",
		color: "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300",
		icon: "📈",
	},
	medium: {
		label: "Medium Term",
		color: "bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-300",
		icon: "📊",
	},
	long: {
		label: "Long Term",
		color: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-300",
		icon: "🎯",
	},
};

function getSignalBadgeColor(signal: string): string {
	switch (signal) {
		case "strong_buy":
			return "bg-emerald-600 text-white border-0 shadow-emerald-200 dark:shadow-emerald-900";
		case "buy":
			return "bg-green-500 text-white border-0";
		case "book_profit":
			return "bg-teal-600 text-white border-0";
		case "hold":
			return "bg-amber-400 text-amber-950 border-0";
		case "exit_stoploss":
			return "bg-rose-600 text-white border-0";
		case "sell":
			return "bg-red-500 text-white border-0";
		case "strong_sell":
			return "bg-red-700 text-white border-0";
		default:
			return "bg-muted text-foreground";
	}
}

function getSignalBadgeText(signal: string): string {
	switch (signal) {
		case "strong_buy":
			return "↑↑ Strong Buy";
		case "buy":
			return "↑ Buy";
		case "book_profit":
			return "✓ Book Profit";
		case "hold":
			return "↔ Hold";
		case "exit_stoploss":
			return "✕ Exit · SL Hit";
		case "sell":
			return "↓ Sell";
		case "strong_sell":
			return "↓↓ Strong Sell";
		default:
			return signal;
	}
}

function computePickDynamicSignal(
	pick: DailyPick,
	overrideCurrentPrice?: number,
	overrideStatus?: string,
) {
	const rec = Number(pick.recoPrice ?? 0);
	const tgt = Number(pick.targetPrice ?? 0);
	const isExpired =
		overrideStatus === "expired" ||
		pick.status === "expired" ||
		Boolean(pick.isExpired) ||
		isPickExpiredAt(pick.expiryDate, pick.timeHorizon, pick.category);
	return computeDynamicInstrumentSignal({
		currentPrice: overrideCurrentPrice ?? pick.currentPrice,
		recoPrice: rec,
		targetPrice: tgt,
		stoplossPrice: pick.stoplossPrice,
		status: overrideStatus ?? pick.status,
		isExpired,
		isCreditStrategy:
			(pick.keyMetrics as any)?.isCreditStrategy === true ||
			(pick.category === "derivatives" && tgt < rec && rec > 0),
		confidenceScore: pick.confidenceScore,
		rsi: (pick.keyMetrics as any)?.rsi,
		category: pick.category,
	});
}

/** Normalizes horizon string to standard canonical key */
const normalizePickHorizon = (h?: string | null): string => {
	if (!h) return "medium_term";
	const lower = h.toLowerCase().trim();
	if (lower === "intraday") return "intraday";
	if (lower === "ultra_short" || lower === "ultra-short" || lower === "ultra_short_term") return "ultra_short_term";
	if (lower === "short" || lower === "short_term") return "short_term";
	if (lower === "medium" || lower === "medium_term") return "medium_term";
	if (lower === "long" || lower === "long_term") return "long_term";
	return lower;
};


/** Returns a Tailwind text-colour class for a confidence score 0–100. */
const getConfidenceColor = (score: number): string => {
	if (score >= 80) return "text-green-600";
	if (score >= 60) return "text-yellow-600";
	return "text-red-600";
};

/** Returns a Tailwind bg-colour class for a confidence indicator dot. */
const getConfidenceDot = (score: number): string => {
	if (score >= 80) return "bg-green-500";
	if (score >= 60) return "bg-yellow-500";
	return "bg-red-500";
};

const allCategories = [
	{ key: "all", label: "All", icon: Sparkles },
	{ key: "portfolio", label: "Portfolio", icon: Brain, isAI: true },
	{ key: "listed_stocks", label: "Stocks", icon: TrendingUp },
	{ key: "mutual_funds", label: "Mutual Funds", icon: BarChart3 },
	{ key: "bonds", label: "Bonds", icon: Landmark },
	{ key: "unlisted", label: "Unlisted", icon: Building2 },
	// Pre-IPO is a first-class distinct category — separate from OTC unlisted.
	// Companies in this tab have filed DRHP with SEBI or are in formal Pre-IPO funding.
	{ key: "pre_ipo", label: "Pre-IPO", icon: Rocket },
	{ key: "ipo", label: "IPO", icon: Calendar },
	{ key: "global_stocks", label: "Global", icon: Globe },
	{ key: "etfs", label: "ETFs", icon: Coins },
	{ key: "reits_invits", label: "REITs", icon: Building2 },
	{ key: "fixed_deposits", label: "FDs", icon: LucideShield },
	{ key: "sgb", label: "SGBs", icon: Coins },
	{ key: "derivatives", label: "F&O", icon: Activity },
	{ key: "commodities", label: "Commodities", icon: Flame },
	{ key: "currency_derivatives", label: "Currency & IRD", icon: ArrowRightLeft },
] as const;


// ── Broad sector UI metadata (mirrors BROAD_SECTORS in stock-strategy.ts) ──────
// Kept on the client side to avoid importing server code into the browser bundle.
const BROAD_SECTOR_UI = [
	{
		id: "banking_finance",
		label: "Banking & Finance",
		icon: "🏦",
		color: "#3B82F6",
	},
	{
		id: "information_technology",
		label: "Information Technology",
		icon: "💻",
		color: "#8B5CF6",
	},
	{
		id: "healthcare_pharma",
		label: "Healthcare & Pharma",
		icon: "💊",
		color: "#10B981",
	},
	{
		id: "auto_infra",
		label: "Auto & Capital Goods",
		icon: "🏭",
		color: "#F59E0B",
	},
	{
		id: "fmcg_consumer",
		label: "FMCG & Consumer",
		icon: "🛒",
		color: "#EF4444",
	},
] as const;

type BroadSector = (typeof BROAD_SECTOR_UI)[number];
type SectorGroup = { sector: BroadSector | null; picks: DailyPick[] };

const SECTOR_KEYWORD_MAP: Array<{ id: (typeof BROAD_SECTOR_UI)[number]["id"]; keywords: string[] }> = [
	{
		id: "banking_finance",
		keywords: [
			"bank",
			"banking",
			"finance",
			"financial",
			"banking & finance",
			"insurance",
			"nbfc",
			"lending",
			"fintech",
			"broking",
			"housing finance",
		],
	},
	{
		id: "information_technology",
		keywords: [
			"information technology",
			"it - software",
			"it services",
			"software",
			"technology",
			"tech",
			"computers",
			"bpo",
			"kpo",
			"telecom",
			"telecommunication",
		],
	},
	{
		id: "healthcare_pharma",
		keywords: [
			"pharmaceuticals",
			"pharma",
			"healthcare",
			"healthcare & pharma",
			"hospital",
			"diagnostics",
			"biotechnology",
			"life sciences",
			"medical",
			"drug",
		],
	},
	{
		id: "auto_infra",
		keywords: [
			"auto",
			"automobile",
			"auto & capital goods",
			"infrastructure",
			"infrastructure & construction",
			"construction",
			"capital goods",
			"engineering",
			"manufacturing",
			"industrial",
			"industrials",
			"cement",
			"metals",
			"metals & mining",
			"mining",
			"power",
			"energy",
			"energy & utilities",
			"utilities",
			"oil",
			"gas",
			"invit",
			"reit",
			"real estate",
		],
	},
	{
		id: "fmcg_consumer",
		keywords: [
			"fmcg",
			"fmcg & consumer",
			"consumer",
			"consumer goods & retail",
			"retail",
			"textiles",
			"food",
			"beverages",
			"media",
			"entertainment",
			"hotels",
			"tourism",
			"agriculture",
			"chemical",
			"chemicals",
			"petrochemical",
			"services",
		],
	},
];

/** Resolves any pick's sector metadata to a canonical BroadSector, or null if unmapped. */
function resolveBroadSector(pick: DailyPick): BroadSector | null {
	const rawSector = (
		pick.keyMetrics?.broadSector ||
		pick.keyMetrics?.sector ||
		pick.sectorCategory ||
		pick.keyMetrics?.industry ||
		""
	)
		.toString()
		.trim()
		.toLowerCase();

	if (!rawSector) return null;

	// 1. Direct match by id
	const directById = BROAD_SECTOR_UI.find((bs) => bs.id.toLowerCase() === rawSector);
	if (directById) return directById;

	// 2. Direct match by label
	const directByLabel = BROAD_SECTOR_UI.find((bs) => bs.label.toLowerCase() === rawSector);
	if (directByLabel) return directByLabel;

	// 3. Keyword matching across canonical sectors
	for (const mapping of SECTOR_KEYWORD_MAP) {
		if (mapping.keywords.some((kw) => rawSector.includes(kw))) {
			return BROAD_SECTOR_UI.find((bs) => bs.id === mapping.id) ?? null;
		}
	}

	return null;
}

/** Groups an array of DailyPick by their broadSector. Always retains unmapped picks in an ungrouped bucket. */
function groupByBroadSector(picks: DailyPick[]): SectorGroup[] {
	const grouped = new Map<string, DailyPick[]>();
	const ungrouped: DailyPick[] = [];

	for (const p of picks) {
		const bs = resolveBroadSector(p);
		if (bs) {
			if (!grouped.has(bs.id)) grouped.set(bs.id, []);
			grouped.get(bs.id)!.push(p);
		} else {
			ungrouped.push(p);
		}
	}

	const result: SectorGroup[] = [];
	for (const bs of BROAD_SECTOR_UI) {
		const items = grouped.get(bs.id);
		if (items !== undefined && items.length > 0)
			result.push({ sector: bs, picks: items });
	}

	// Safety: any items under non-standard keys are folded into ungrouped
	for (const [key, items] of grouped.entries()) {
		if (!BROAD_SECTOR_UI.some((bs) => bs.id === key)) {
			ungrouped.push(...items);
		}
	}

	if (ungrouped.length > 0) result.push({ sector: null, picks: ungrouped });
	return result;
}

/**
 * Generates an institutional contract ticker for an option leg (e.g. "NIFTY 30800 CE").
 */
export function getLegContractName(
	symbol: string,
	leg: StrategyLegItem,
): string {
	if (leg.name && leg.name.trim().length > 0) return leg.name;
	const sym = (symbol || "NIFTY").toUpperCase();
	const strike = leg.strikePrice ? `${leg.strikePrice} ` : "";
	const type = String(leg.type).toUpperCase();
	return `${sym} ${strike}${type}`;
}

/**
 * Returns a descriptive role label for an option leg within its strategy architecture.
 * e.g. "Leg 1: Long ATM Call Option", "Leg 2: Long ATM Put Option"
 */
export function getLegRoleLabel(
	leg: StrategyLegItem,
	index: number,
	_strategyName?: string,
	atmStrike?: number,
): string {
	const isBuy = String(leg.action).toUpperCase() === "BUY";
	const isCE = String(leg.type).toUpperCase() === "CE";
	const strike = Number(leg.strikePrice || 0);
	const actionStr = isBuy ? "Long" : "Short";
	const typeStr = isCE ? "Call" : "Put";

	let moneyness = "";
	if (atmStrike && strike > 0) {
		const diff = strike - atmStrike;
		if (Math.abs(diff) <= 0.01) {
			moneyness = "ATM ";
		} else if (isCE) {
			moneyness = diff > 0 ? "OTM " : "ITM ";
		} else {
			moneyness = diff < 0 ? "OTM " : "ITM ";
		}
	}

	return `Leg ${index + 1}: ${actionStr} ${moneyness}${typeStr} Option`;
}

export const DERIVATIVE_LOT_SIZES: Record<string, number> = {
	NIFTY: 65,
	BANKNIFTY: 30,
	SENSEX: 20,
	FINNIFTY: 65,
	MIDCPNIFTY: 120,
	BANKEX: 30,
	RELIANCE: 250,
	TCS: 150,
	INFY: 300,
	HDFCBANK: 550,
	ICICIBANK: 700,
	SBIN: 1500,
	BHARTIARTL: 475,
	ITC: 1600,
	KOTAKBANK: 400,
	LT: 150,
	AXISBANK: 600,
	MARUTI: 100,
	TITAN: 175,
	BAJFINANCE: 125,
	ASIANPAINT: 200,
	TATAMOTORS: 1425,
	SUNPHARMA: 350,
	HCLTECH: 350,
	WIPRO: 1500,
	TATASTEEL: 5500,
	ONGC: 3850,
	NTPC: 2250,
	POWERGRID: 2700,
	COALINDIA: 2100,
	JSWSTEEL: 675,
	HINDALCO: 1075,
};

export function resolveLotSize(symbol?: string, existingLotSize?: number): number {
	if (existingLotSize && existingLotSize > 0) return existingLotSize;
	const upper = (symbol || "NIFTY").toUpperCase().trim();
	if (DERIVATIVE_LOT_SIZES[upper]) return DERIVATIVE_LOT_SIZES[upper];
	if (upper === "BANKNIFTY" || upper === "BANKEX") return 30;
	if (upper === "NIFTY" || upper === "FINNIFTY") return 65;
	if (upper === "SENSEX") return 20;
	return 50;
}

export function getFormattedLegExpiry(
	pick: DailyPick,
	leg?: StrategyLegItem,
): string {
	const km = (pick.keyMetrics as any) || {};
	const candidate =
		(leg as any)?.expiryDate ||
		(leg as any)?.expiry ||
		km.expiryDate ||
		km.expiry ||
		pick.expiryDate;

	const now = new Date();
	const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());

	if (candidate) {
		const parsed = new Date(candidate);
		if (!Number.isNaN(parsed.getTime())) {
			if (
				parsed >= todayMidnight ||
				pick.status === "expired" ||
				pick.status === "target_hit" ||
				pick.status === "stoploss_hit"
			) {
				return parsed.toLocaleDateString("en-IN", {
					day: "numeric",
					month: "short",
					year: "numeric",
				});
			}
		}
	}

	const symbol = (pick.symbol || "").toUpperCase();
	const isIndex = ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "SENSEX", "BANKEX"].includes(symbol);

	if (!isIndex) {
		// Single-stock options: strictly monthly (last Thursday of current or next month)
		let end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
		while (end.getDay() !== 4) end.setDate(end.getDate() - 1);
		if (end < todayMidnight) {
			end = new Date(now.getFullYear(), now.getMonth() + 2, 0);
			while (end.getDay() !== 4) end.setDate(end.getDate() - 1);
		}
		return end.toLocaleDateString("en-IN", {
			day: "numeric",
			month: "short",
			year: "numeric",
		});
	}

	// Weekly index option: next upcoming Thursday
	const nextThursday = new Date(now);
	const daysUntilThursday = (4 - now.getDay() + 7) % 7 || 7;
	nextThursday.setDate(now.getDate() + daysUntilThursday);

	return nextThursday.toLocaleDateString("en-IN", {
		day: "numeric",
		month: "short",
		year: "numeric",
	});
}

export interface DerivativeEconomics {
	maxProfit: number | "Unlimited";
	maxLoss: number | "Unlimited";
	breakeven: number[] | number | null;
	marginRequired: number;
	grossMargin?: number;
	hedgeBenefit?: number;
	hedgeBenefitPct?: number;
	isCredit: boolean;
	netPremium: number;
	totalNetPremium: number;
	theta?: number;
}

export function computeLiveDte(pick: DailyPick): number {
	const km = (pick.keyMetrics as any) || {};
	const raw = String(km.expiryDate || km.expiry || pick.expiryDate || "").split("T")[0];
	if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
		const expTs = new Date(`${raw}T15:30:00+05:30`).getTime();
		if (Number.isFinite(expTs)) {
			return Math.max(0, Math.ceil((expTs - Date.now()) / 86400000));
		}
	}
	return Number(km.dte ?? km.daysToExpiry ?? 7);
}

export function resolveLegPricing(leg: any, lotSize: number): {
	entryPrem: number | null;
	livePrem: number | null;
	hasLiveDelta: boolean;
	pnlPerLot: number | null;
	pnlPct: number | null;
	isLegWinning: boolean;
} {
	const entryRaw = leg?.entryPremium ?? leg?.premium;
	const entryPrem = entryRaw != null && Number.isFinite(Number(entryRaw)) ? Number(entryRaw) : null;
	const liveRaw = leg?.livePremium;
	const livePrem = liveRaw != null && Number.isFinite(Number(liveRaw)) ? Number(liveRaw) : null;
	const hasLiveDelta =
		entryPrem != null && livePrem != null && Math.abs(livePrem - entryPrem) >= 0.01;
	const isBuy = String(leg?.action || "").toUpperCase() === "BUY";
	const qty = Number(leg?.quantity || 1);
	let pnlPerLot: number | null =
		leg?.legPnlPerLot != null && Number.isFinite(Number(leg.legPnlPerLot))
			? Number(leg.legPnlPerLot)
			: null;
	let pnlPct: number | null =
		leg?.legReturnPct != null && Number.isFinite(Number(leg.legReturnPct))
			? Number(leg.legReturnPct)
			: null;
	if (pnlPerLot == null && entryPrem != null && livePrem != null) {
		const diff = isBuy ? livePrem - entryPrem : entryPrem - livePrem;
		pnlPerLot = Math.round(diff * qty * lotSize);
		pnlPct = entryPrem > 0 ? Number(((diff / entryPrem) * 100).toFixed(1)) : 0;
	}
	return {
		entryPrem,
		livePrem,
		hasLiveDelta,
		pnlPerLot,
		pnlPct,
		isLegWinning: (pnlPerLot ?? 0) >= 0,
	};
}

/**
 * Computes deterministic analytical economics (Max Profit, Max Loss, Breakeven, Margin)
 * for any derivative strategy. Eliminates placeholder dashes ("—") even if the API
 * response only populated minimal fields.
 */
export function computeDerivativeEconomics(
	pick: DailyPick,
	legs: StrategyLegItem[],
	lotSize: number,
	curSpot: number,
): DerivativeEconomics {
	const km = (pick.keyMetrics as any) || {};
	const stratName = (km.strategy || pick.instrumentName || "").toLowerCase();

	// 1. Calculate net premium directly from immutable entry leg premiums
	let netCreditPerUnit = 0;
	let allBuy = true;
	let allSell = true;

	for (const leg of legs) {
		const isBuy = String(leg.action).toUpperCase() === "BUY";
		const prem = Number(leg.entryPremium ?? leg.premium ?? 0);
		const qty = Number(leg.quantity || 1);
		if (isBuy) {
			allSell = false;
			netCreditPerUnit -= prem * qty;
		} else {
			allBuy = false;
			netCreditPerUnit += prem * qty;
		}
	}

	const isCredit =
		km.isCreditStrategy != null
			? Boolean(km.isCreditStrategy)
			: netCreditPerUnit > 0;
	const netPremUnit =
		Math.abs(netCreditPerUnit) > 0
			? Math.round(Math.abs(netCreditPerUnit) * 100) / 100
			: safeNum(km.premiumPerUnit) ||
				safeNum(km.netPremium) ||
				(safeNum(pick.recoPrice) > 1000
					? Math.round(safeNum(pick.recoPrice) / lotSize)
					: safeNum(pick.recoPrice)) ||
				314;
	const totalNetPremium = Math.round(netPremUnit * lotSize);

	// 2. Check if km already has valid maxProfit / maxLoss numbers
	let maxProfit: number | "Unlimited" | null =
		km.maxProfit != null && km.maxProfit !== "—" ? km.maxProfit : null;
	let maxLoss: number | "Unlimited" | null =
		km.maxLoss != null && km.maxLoss !== "—" ? km.maxLoss : null;
	let breakeven: number[] | number | null =
		km.breakeven != null && km.breakeven !== "—" ? km.breakeven : null;
	let marginRequired = safeNum(km.marginRequired);

	// 3. Fallback calculation if any metric is missing
	const atmStrike =
		legs[0]?.strikePrice || Math.round(curSpot / 50) * 50;

	if (stratName.includes("straddle")) {
		if (allSell || stratName.includes("short")) {
			// Short Straddle (Seller)
			maxProfit = maxProfit ?? totalNetPremium;
			maxLoss = "Unlimited";
			breakeven = breakeven ?? [
				Math.round((atmStrike - netPremUnit) * 10) / 10,
				Math.round((atmStrike + netPremUnit) * 10) / 10,
			];
			marginRequired =
				marginRequired ||
				Math.round(curSpot * lotSize * 0.16 + totalNetPremium);
		} else {
			// Long Straddle (Buyer)
			maxProfit = "Unlimited";
			maxLoss = maxLoss ?? totalNetPremium;
			breakeven = breakeven ?? [
				Math.round((atmStrike - netPremUnit) * 10) / 10,
				Math.round((atmStrike + netPremUnit) * 10) / 10,
			];
			marginRequired = marginRequired || totalNetPremium;
		}
	} else if (stratName.includes("strangle")) {
		const putStrike =
			legs.find((l) => String(l.type).toUpperCase() === "PE")?.strikePrice ||
			atmStrike - 100;
		const callStrike =
			legs.find((l) => String(l.type).toUpperCase() === "CE")?.strikePrice ||
			atmStrike + 100;
		if (allSell || stratName.includes("short")) {
			maxProfit = maxProfit ?? totalNetPremium;
			maxLoss = "Unlimited";
			breakeven = breakeven ?? [
				Math.round((putStrike - netPremUnit) * 10) / 10,
				Math.round((callStrike + netPremUnit) * 10) / 10,
			];
			marginRequired =
				marginRequired ||
				Math.round(curSpot * lotSize * 0.16 + totalNetPremium);
		} else {
			maxProfit = "Unlimited";
			maxLoss = maxLoss ?? totalNetPremium;
			breakeven = breakeven ?? [
				Math.round((putStrike - netPremUnit) * 10) / 10,
				Math.round((callStrike + netPremUnit) * 10) / 10,
			];
			marginRequired = marginRequired || totalNetPremium;
		}
	} else if (
		stratName.includes("bull call spread") ||
		stratName.includes("bear put spread")
	) {
		const strikes = legs
			.map((l) => Number(l.strikePrice || 0))
			.filter((s) => s > 0)
			.sort((a, b) => a - b);
		const strikeWidth =
			strikes.length >= 2 ? strikes[strikes.length - 1] - strikes[0] : 100;
		maxProfit =
			maxProfit ?? Math.max(0, Math.round((strikeWidth - netPremUnit) * lotSize));
		maxLoss = maxLoss ?? totalNetPremium;
		if (stratName.includes("bull call")) {
			breakeven =
				breakeven ?? Math.round((strikes[0] + netPremUnit) * 10) / 10;
		} else {
			breakeven =
				breakeven ??
				Math.round((strikes[strikes.length - 1] - netPremUnit) * 10) / 10;
		}
		marginRequired = marginRequired || totalNetPremium;
	} else if (
		stratName.includes("bull put spread") ||
		stratName.includes("bear call spread")
	) {
		const strikes = legs
			.map((l) => Number(l.strikePrice || 0))
			.filter((s) => s > 0)
			.sort((a, b) => a - b);
		const strikeWidth =
			strikes.length >= 2 ? strikes[strikes.length - 1] - strikes[0] : 100;
		maxProfit = maxProfit ?? totalNetPremium;
		maxLoss =
			maxLoss ?? Math.max(0, Math.round((strikeWidth - netPremUnit) * lotSize));
		if (stratName.includes("bull put")) {
			breakeven =
				breakeven ??
				Math.round((strikes[strikes.length - 1] - netPremUnit) * 10) / 10;
		} else {
			breakeven =
				breakeven ?? Math.round((strikes[0] + netPremUnit) * 10) / 10;
		}
		marginRequired =
			marginRequired ||
			Math.round(
				(strikeWidth - netPremUnit) * lotSize + curSpot * lotSize * 0.02,
			);
	} else if (
		stratName.includes("iron condor") ||
		stratName.includes("iron butterfly")
	) {
		const putLegs = legs
			.filter((l) => String(l.type).toUpperCase() === "PE")
			.map((l) => Number(l.strikePrice || 0))
			.sort((a, b) => a - b);
		const callLegs = legs
			.filter((l) => String(l.type).toUpperCase() === "CE")
			.map((l) => Number(l.strikePrice || 0))
			.sort((a, b) => a - b);
		const strikeWidth =
			putLegs.length >= 2 ? putLegs[putLegs.length - 1] - putLegs[0] : 100;
		maxProfit = maxProfit ?? totalNetPremium;
		maxLoss =
			maxLoss ?? Math.max(0, Math.round((strikeWidth - netPremUnit) * lotSize));
		const shortPut =
			putLegs.length >= 2 ? putLegs[putLegs.length - 1] : atmStrike - 50;
		const shortCall =
			callLegs.length >= 2 ? callLegs[0] : atmStrike + 50;
		breakeven = breakeven ?? [
			Math.round((shortPut - netPremUnit) * 10) / 10,
			Math.round((shortCall + netPremUnit) * 10) / 10,
		];
		marginRequired =
			marginRequired || Math.round((strikeWidth - netPremUnit) * lotSize);
	} else {
		if (allBuy) {
			maxProfit = maxProfit ?? "Unlimited";
			maxLoss = maxLoss ?? totalNetPremium;
			breakeven = breakeven ?? (atmStrike + netPremUnit);
			marginRequired = marginRequired || totalNetPremium;
		} else if (allSell) {
			maxProfit = maxProfit ?? totalNetPremium;
			maxLoss = "Unlimited";
			breakeven = breakeven ?? (atmStrike + netPremUnit);
			marginRequired =
				marginRequired ||
				Math.round(curSpot * lotSize * 0.16 + totalNetPremium);
		} else {
			maxProfit = maxProfit ?? totalNetPremium;
			maxLoss = maxLoss ?? totalNetPremium;
			breakeven = breakeven ?? atmStrike;
			marginRequired = marginRequired || totalNetPremium;
		}
	}

	const finalMargin =
		marginRequired > 0
			? marginRequired
			: isCredit
				? Math.round(curSpot * lotSize * 0.15)
				: totalNetPremium;

	const hasBothLegs = !allBuy && !allSell;
	const isOptionSellerStrategy =
		isCredit ||
		stratName.includes("condor") ||
		stratName.includes("butterfly") ||
		stratName.includes("credit") ||
		(!allBuy && (stratName.includes("short") || (stratName.includes("spread") && isCredit)));

	const grossMargin = (hasBothLegs && isOptionSellerStrategy)
		? Math.round(curSpot * lotSize * 0.16)
		: finalMargin;
	const hedgeBenefit = (hasBothLegs && isOptionSellerStrategy)
		? Math.max(0, grossMargin - finalMargin)
		: 0;
	const hedgeBenefitPct =
		grossMargin > 0 ? Math.round((hedgeBenefit / grossMargin) * 100) : 0;

	return {
		maxProfit,
		maxLoss,
		breakeven,
		marginRequired: finalMargin,
		grossMargin,
		hedgeBenefit,
		hedgeBenefitPct,
		isCredit,
		netPremium: netPremUnit,
		totalNetPremium,
		theta: km.greeks?.theta,
	};
}

/**
 * Resolves or synthesizes institutional strategy legs for derivatives picks.
 * Guarantees legs (CE/PE, strike, action, premium) are always accessible in both
 * table and card views even if keyMetrics was only partially populated.
 */
export function extractDerivativeLegs(pick: DailyPick): StrategyLegItem[] {
	const symbol = (pick.symbol || "NIFTY").toUpperCase();

	if (
		Array.isArray((pick.keyMetrics as any)?.legs) &&
		(pick.keyMetrics as any).legs.length > 0
	) {
		return (pick.keyMetrics as any).legs.map((leg: StrategyLegItem) => ({
			...leg,
			name:
				leg.name ||
				`${symbol} ${leg.strikePrice ? `${leg.strikePrice} ` : ""}${String(leg.type).toUpperCase()}`,
		}));
	}

	if (pick.category !== "derivatives" && !(pick.keyMetrics as any)?.strategy) {
		return [];
	}

	const stratName =
		(pick.keyMetrics as any)?.strategy || pick.instrumentName || "";
	const spot =
		safeNum((pick.keyMetrics as any)?.spotPrice) ||
		safeNum(pick.currentPrice) ||
		safeNum(pick.recoPrice) ||
		25000;
	const strikeInterval = symbol.includes("BANK")
		? 100
		: symbol.includes("FIN")
			? 50
			: symbol.includes("MIDCP")
				? 25
				: symbol.includes("SENSEX")
					? 100
					: 50;
	const atmStrike = Math.round(spot / strikeInterval) * strikeInterval;
	const lotSize = resolveLotSize(symbol, Number((pick.keyMetrics as any)?.lotSize));
	const rawReco = safeNum(pick.recoPrice);
	const entryPrem =
		safeNum((pick.keyMetrics as any)?.premiumPerUnit) ||
		(rawReco > 0 ? (rawReco > 1000 ? Math.round(rawReco / lotSize) : rawReco) : 220);

	const lower = stratName.toLowerCase();
	if (lower.includes("straddle")) {
		const isLong = !lower.includes("short");
		const act = isLong ? "BUY" : "SELL";
		const half = Math.round((entryPrem / 2) * 10) / 10 || 110;
		return [
			{
				action: act,
				type: "CE",
				strikePrice: atmStrike,
				quantity: 1,
				premium: half,
				name: `${symbol} ${atmStrike} CE`,
			},
			{
				action: act,
				type: "PE",
				strikePrice: atmStrike,
				quantity: 1,
				premium: half,
				name: `${symbol} ${atmStrike} PE`,
			},
		];
	}
	if (lower.includes("bull call spread")) {
		const spreadWidth = Math.max(strikeInterval, Math.ceil((entryPrem * 1.5) / strikeInterval) * strikeInterval);
		return [
			{
				action: "BUY",
				type: "CE",
				strikePrice: atmStrike,
				quantity: 1,
				premium: Math.round(entryPrem * 1.6),
				name: `${symbol} ${atmStrike} CE`,
			},
			{
				action: "SELL",
				type: "CE",
				strikePrice: atmStrike + spreadWidth,
				quantity: 1,
				premium: Math.round(entryPrem * 0.6),
				name: `${symbol} ${atmStrike + spreadWidth} CE`,
			},
		];
	}
	if (lower.includes("bear put spread")) {
		const spreadWidth = Math.max(strikeInterval, Math.ceil((entryPrem * 1.5) / strikeInterval) * strikeInterval);
		return [
			{
				action: "BUY",
				type: "PE",
				strikePrice: atmStrike,
				quantity: 1,
				premium: Math.round(entryPrem * 1.6),
				name: `${symbol} ${atmStrike} PE`,
			},
			{
				action: "SELL",
				type: "PE",
				strikePrice: atmStrike - spreadWidth,
				quantity: 1,
				premium: Math.round(entryPrem * 0.6),
				name: `${symbol} ${atmStrike - spreadWidth} PE`,
			},
		];
	}
	if (lower.includes("bull put spread")) {
		const spreadWidth = Math.max(strikeInterval, Math.ceil((entryPrem * 1.5) / strikeInterval) * strikeInterval);
		return [
			{
				action: "SELL",
				type: "PE",
				strikePrice: atmStrike,
				quantity: 1,
				premium: Math.round(entryPrem * 1.8),
				name: `${symbol} ${atmStrike} PE`,
			},
			{
				action: "BUY",
				type: "PE",
				strikePrice: atmStrike - spreadWidth,
				quantity: 1,
				premium: Math.round(entryPrem * 0.8),
				name: `${symbol} ${atmStrike - spreadWidth} PE`,
			},
		];
	}
	if (lower.includes("bear call spread")) {
		const spreadWidth = Math.max(strikeInterval, Math.ceil((entryPrem * 1.5) / strikeInterval) * strikeInterval);
		return [
			{
				action: "SELL",
				type: "CE",
				strikePrice: atmStrike,
				quantity: 1,
				premium: Math.round(entryPrem * 1.8),
				name: `${symbol} ${atmStrike} CE`,
			},
			{
				action: "BUY",
				type: "CE",
				strikePrice: atmStrike + spreadWidth,
				quantity: 1,
				premium: Math.round(entryPrem * 0.8),
				name: `${symbol} ${atmStrike + spreadWidth} CE`,
			},
		];
	}
	if (lower.includes("iron condor")) {
		const wingWidth = Math.max(strikeInterval, Math.ceil((entryPrem * 1.5) / strikeInterval) * strikeInterval);
		return [
			{
				action: "BUY",
				type: "PE",
				strikePrice: atmStrike - wingWidth * 2,
				quantity: 1,
				premium: Math.round(entryPrem * 0.3 * 10) / 10,
				name: `${symbol} ${atmStrike - wingWidth * 2} PE`,
			},
			{
				action: "SELL",
				type: "PE",
				strikePrice: atmStrike - wingWidth,
				quantity: 1,
				premium: Math.round(entryPrem * 0.8 * 10) / 10,
				name: `${symbol} ${atmStrike - wingWidth} PE`,
			},
			{
				action: "SELL",
				type: "CE",
				strikePrice: atmStrike + wingWidth,
				quantity: 1,
				premium: Math.round(entryPrem * 0.8 * 10) / 10,
				name: `${symbol} ${atmStrike + wingWidth} CE`,
			},
			{
				action: "BUY",
				type: "CE",
				strikePrice: atmStrike + wingWidth * 2,
				quantity: 1,
				premium: Math.round(entryPrem * 0.3 * 10) / 10,
				name: `${symbol} ${atmStrike + wingWidth * 2} CE`,
			},
		];
	}
	if (lower.includes("iron butterfly")) {
		const wingWidth = Math.max(strikeInterval, Math.ceil((entryPrem * 1.5) / strikeInterval) * strikeInterval);
		return [
			{
				action: "BUY",
				type: "PE",
				strikePrice: atmStrike - wingWidth,
				quantity: 1,
				premium: Math.round(entryPrem * 0.3 * 10) / 10,
				name: `${symbol} ${atmStrike - wingWidth} PE`,
			},
			{
				action: "SELL",
				type: "PE",
				strikePrice: atmStrike,
				quantity: 1,
				premium: Math.round(entryPrem * 0.8 * 10) / 10,
				name: `${symbol} ${atmStrike} PE`,
			},
			{
				action: "SELL",
				type: "CE",
				strikePrice: atmStrike,
				quantity: 1,
				premium: Math.round(entryPrem * 0.8 * 10) / 10,
				name: `${symbol} ${atmStrike} CE`,
			},
			{
				action: "BUY",
				type: "CE",
				strikePrice: atmStrike + wingWidth,
				quantity: 1,
				premium: Math.round(entryPrem * 0.3 * 10) / 10,
				name: `${symbol} ${atmStrike + wingWidth} CE`,
			},
		];
	}
	if (lower.includes("strangle")) {
		const isLong = !lower.includes("short");
		const act = isLong ? "BUY" : "SELL";
		const half = Math.round((entryPrem / 2) * 10) / 10 || 80;
		return [
			{
				action: act,
				type: "PE",
				strikePrice: atmStrike - strikeInterval,
				quantity: 1,
				premium: half,
				name: `${symbol} ${atmStrike - strikeInterval} PE`,
			},
			{
				action: act,
				type: "CE",
				strikePrice: atmStrike + strikeInterval,
				quantity: 1,
				premium: half,
				name: `${symbol} ${atmStrike + strikeInterval} CE`,
			},
		];
	}
	if (lower.includes("call")) {
		const act = lower.includes("short") ? "SELL" : "BUY";
		return [
			{
				action: act,
				type: "CE",
				strikePrice: atmStrike,
				quantity: 1,
				premium: entryPrem,
				name: `${symbol} ${atmStrike} CE`,
			},
		];
	}
	if (lower.includes("put")) {
		const act = lower.includes("short") ? "SELL" : "BUY";
		return [
			{
				action: act,
				type: "PE",
				strikePrice: atmStrike,
				quantity: 1,
				premium: entryPrem,
				name: `${symbol} ${atmStrike} PE`,
			},
		];
	}

	// Default fallback: 2-leg ATM structure
	const half = Math.round((entryPrem / 2) * 10) / 10 || 110;
	return [
		{
			action: "BUY",
			type: "CE",
			strikePrice: atmStrike,
			quantity: 1,
			premium: half,
			name: `${symbol} ${atmStrike} CE`,
		},
		{
			action: "BUY",
			type: "PE",
			strikePrice: atmStrike,
			quantity: 1,
			premium: half,
			name: `${symbol} ${atmStrike} PE`,
		},
	];
}

/**
 * Standardized client advisory and WhatsApp broadcast dispatch message formatter.
 */
export function buildWhatsappFormattedMessage(pick: DailyPick): string {
	const cur = getCurrencySymbol(pick.category);
	const km = (pick.keyMetrics as any) || {};
	const gmp = km.gmpPercentage;
	const ipoDateStr = km.expectedIpoDate
		? new Date(km.expectedIpoDate).toLocaleDateString("en-IN")
		: null;
	const _rec = safeNum(pick.recoPrice);
	const _tgt = safeNum(pick.targetPrice);
	const _sl = safeNum(pick.stoplossPrice);
	const upside =
		_tgt && _rec ? (((_tgt - _rec) / _rec) * 100).toFixed(1) : "0.0";
	const downside =
		_sl && _rec ? (((_rec - _sl) / _rec) * 100).toFixed(1) : "0.0";

	if (isPreIpoPick(pick)) {
		return (
			`🚀 *Pre-IPO: ${pick.instrumentName}*\n` +
			`OTC Entry Price: ${cur}${_rec.toLocaleString("en-IN")}\n` +
			`IPO/Fair Value Target: ${cur}${_tgt.toLocaleString("en-IN")} (+${upside}%)\n` +
			(gmp != null ? `GMP: +${gmp}%\n` : "") +
			(ipoDateStr ? `Expected IPO Date: ${ipoDateStr}\n` : "") +
			(pick.confidenceScore
				? `AI Confidence: ${pick.confidenceScore}%\n`
				: "") +
			`\n⚠️ _High risk. Illiquid. Not listed on any exchange. Subject to SEBI regulations. This is NOT investment advice._\n` +
			`\n_Powered by FintekPro AI_`
		);
	}

	const isDeriv =
		pick.category === "derivatives" || Boolean(km.strategy);
	const legs = isDeriv ? extractDerivativeLegs(pick) : [];
	const legsFormatted =
		legs.length > 0
			? legs
					.map(
						(l) =>
							`${String(l.action).toUpperCase()} ${l.quantity ?? 1}x ${l.type} @${l.strikePrice ?? "ATM"} (₹${l.premium ?? "Mkt"})`,
					)
					.join(" | ")
			: null;
	const derivDetails =
		isDeriv && legsFormatted
			? `Strategy Type: ${km.strategyType || (km.isCreditStrategy ? "SELLER" : "BUYER")}\n` +
				`Legs: ${legsFormatted}\n` +
				(km.maxProfit
					? `Max Profit: ${km.maxProfit === "Unlimited" ? "∞" : `₹${Number(km.maxProfit).toLocaleString("en-IN")}`}\n`
					: "") +
				(km.maxLoss
					? `Max Loss: ${km.maxLoss === "Unlimited" ? "∞" : `₹${Number(km.maxLoss).toLocaleString("en-IN")}`}\n`
					: "")
			: "";

	return (
		`📊 *${pick.instrumentName}${pick.symbol ? ` (${pick.symbol})` : ""}*\n` +
		`Category: ${categoryLabels[pick.category] || pick.category}\n` +
		`Entry: ${cur}${_rec.toLocaleString("en-IN")}\n` +
		`Target: ${cur}${_tgt.toLocaleString("en-IN")} (${km.isCreditStrategy ? "Profit Target" : `+${upside}%`})\n` +
		`Stoploss: ${cur}${_sl.toLocaleString("en-IN")} (${km.isCreditStrategy ? "Stop Level" : `-${downside}%`})\n` +
		derivDetails +
		(km.positionSizing
			? `Institutional Sizing: ${km.positionSizing.recommendedWeightPct}% weight (${km.positionSizing.riskBucket} risk, ~${km.positionSizing.estimatedImpactCostBps} bps impact)\n`
			: "") +
		(pick.timeHorizon
			? `Horizon: ${horizonConfig[pick.timeHorizon]?.label || pick.timeHorizon}\n`
			: "") +
		(pick.confidenceScore
			? `AI Confidence: ${pick.confidenceScore}%\n`
			: "") +
		`\n_Powered by FintekPro AI_`
	);
}

const marketFilters = [
	{ key: "all", label: "All Markets" },
	{ key: "us", label: "US Stocks" },
	{ key: "china", label: "China Stocks" },
	{ key: "uk_europe", label: "UK/Europe" },
	{ key: "japan", label: "Japan" },
	{ key: "other", label: "Other Markets" },
];

/**
 * Extracts a clean rationale string from raw AI output.
 * The AI may return a JSON envelope, markdown code fences, or plain text.
 *
 * @param raw - Raw string from the API (may be JSON, markdown, or plain text)
 * @returns Clean human-readable rationale string, or empty string if falsy
 */
function parseRationale(raw: string | null | undefined): string {
	if (!raw) return "";
	let text = raw
		.replace(/^```[\w]*\n?/gm, "")
		.replace(/```$/gm, "")
		.trim();
	if (text.startsWith("{")) {
		try {
			// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
			const parsed: Record<string, unknown> = JSON.parse(text);
			// eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
			const envelope = parsed.investment_rationale as
				| Record<string, unknown>
				| string
				| null
				| undefined;
			const extracted: unknown =
				(typeof envelope === "object" && envelope !== null
					? (envelope as Record<string, unknown>).rationale
					: envelope) ??
				parsed.rationale ??
				parsed.content ??
				parsed.text ??
				null;
			if (typeof extracted === "string" && extracted.length > 10)
				text = extracted.trim();
			else if (typeof extracted === "object" && extracted !== null) {
				const obj = extracted as Record<string, unknown>;
				text = String(obj.rationale ?? obj.content ?? text).trim();
			}
		} catch {
			// not JSON — fall through and return as-is
		}
	}
	// Separate appended regulatory disclaimers so pure AI investment thesis remains clean
	const regMarker = /\*\*Regulatory Notice\*\*:?|\bRegulatory Notice:?|\bRegulatory Disclaimer:?/i;
	const parts = text.split(regMarker);
	return (parts[0] || "").trim();
}

/**
 * Extracts regulatory compliance notice from the rationale or keyMetrics.
 */
function extractRegulatoryNotice(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const regMarker = /\*\*Regulatory Notice\*\*:?|\bRegulatory Notice:?|\bRegulatory Disclaimer:?/i;
	const parts = raw.split(regMarker);
	if (parts.length > 1) {
		const notice = parts.slice(1).join(" ").trim();
		return notice.replace(/^\*+|\*+$/g, "").trim() || null;
	}
	return null;
}

/**
 * Safely coerces any DB value (string | number | null | undefined) to a finite
 * number. Drizzle ORM returns decimal/numeric columns as strings; callers must
 * pass through safeNum() before calling .toFixed() or arithmetic operators.
 * Returns 0 for NaN/Infinity/null/undefined.
 */
function safeNum(v: unknown): number {
	const n = Number(v);
	return Number.isFinite(n) ? n : 0;
}

function downloadPickNote(pickId: number) {
	const sid = getStoredSessionId();
	const url = sid ? `/api/picks/${pickId}/download-note?sid=${encodeURIComponent(sid)}` : `/api/picks/${pickId}/download-note`;
	window.open(url, "_blank");
}

export default function AgentPicksPage() {
	const { toast } = useToast();

	const [activeMainTab, setActiveMainTab] = useState<string>("today");
	const [todayCategoryFilter, setTodayCategoryFilter] = useState<string>("all");
	const [curatedThemeFilter, setCuratedThemeFilter] = useState<string>("all");
	const [liveCategoryFilter, setLiveCategoryFilter] = useState<string>("all");
	const [historyCategoryFilter, setHistoryCategoryFilter] =
		useState<string>("all");
	const [statusFilter, setStatusFilter] = useState<string>("all");
	const [todayMarketFilter, setTodayMarketFilter] = useState<string>("all");
	const [todayHorizonFilter, setTodayHorizonFilter] = useState<string>("all");
	const [liveMarketFilter, setLiveMarketFilter] = useState<string>("all");
	const [liveHorizonFilter, setLiveHorizonFilter] = useState<string>("all");
	const [historyMarketFilter, setHistoryMarketFilter] = useState<string>("all");
	const [liveSearchQuery, setLiveSearchQuery] = useState<string>("");
	const deferredLiveSearchQuery = useDeferredValue(liveSearchQuery);
	const [visibleLiveCount, setVisibleLiveCount] = useState<number>(36);
	const [visibleHistoryCount, setVisibleHistoryCount] = useState<number>(50);

	useEffect(() => {
		setVisibleLiveCount(36);
	}, [liveCategoryFilter, liveHorizonFilter, liveMarketFilter, deferredLiveSearchQuery]);

	useEffect(() => {
		setVisibleHistoryCount(50);
	}, [historyCategoryFilter, statusFilter, historyMarketFilter]);
	const [shareDialogOpen, setShareDialogOpen] = useState(false);
	const [sharePickId, setSharePickId] = useState<number | null>(null);
	const [shareEmail, setShareEmail] = useState("");
	// Share-with-clients dialog state (T006)
	const [shareClientsDialogOpen, setShareClientsDialogOpen] = useState(false);
	const [shareClientsPick, setShareClientsPick] = useState<DailyPick | null>(
		null,
	);
	const [shareClientsSelected, setShareClientsSelected] = useState<string[]>(
		[],
	);
	const [shareClientsChannel, setShareClientsChannel] = useState<
		"email" | "whatsapp"
	>("whatsapp");
	const [hideUnreachable, setHideUnreachable] = useState(true);
	const [stockRiskLevel, setStockRiskLevel] = useState("moderate");
	const [stockTimeHorizon, setStockTimeHorizon] = useState("medium_term");
	const [stockSector, setStockSector] = useState("all");
	const [stockMarketCap, setStockMarketCap] = useState("all");
	const [stockInvestmentAmount, setStockInvestmentAmount] = useState([100000]);
	const [stockIncludeAI, setStockIncludeAI] = useState(true);
	// ── Mutual Fund AI filter state ──
	const [mfRiskLevel, setMfRiskLevel] = useState("moderate");
	const [mfCategory, setMfCategory] = useState("all");
	const [mfTimeHorizon, setMfTimeHorizon] = useState("long_term");
	const [mfInvestmentType, setMfInvestmentType] = useState("sip");
	const [mfSipAmount, setMfSipAmount] = useState([5000]);
	const [mfLumpSumAmount, setMfLumpSumAmount] = useState([100000]);
	const [mfIncludeAI, setMfIncludeAI] = useState(true);
	const [selectedMFRec, setSelectedMFRec] = useState<any>(null);
	const [selectedAIStock, setSelectedAIStock] =
		useState<AIStockRecommendation | null>(null);
	const [selectedPick, setSelectedPick] = useState<DailyPick | null>(null);
	const [sheetBasketModalPick, setSheetBasketModalPick] = useState<DailyPick | null>(null);
	const [sheetDispatchModalPick, setSheetDispatchModalPick] = useState<DailyPick | null>(null);
	const [explanationOpen, setExplanationOpen] = useState(false);
	const [explainingPickId, setExplanationPickId] = useState<number | null>(
		null,
	);
	const [faspModalPick, setFaspModalPick] = useState<DailyPick | null>(null);
	const [cdsTradePick, setCdsTradePick] = useState<DailyPick | null>(null);
	useEffect(() => {
		const handler = (e: Event) => {
			const detail = (e as CustomEvent<DailyPick>).detail;
			if (detail) setCdsTradePick(detail);
		};
		window.addEventListener("fintekpro:open-cds-trade", handler);
		return () => window.removeEventListener("fintekpro:open-cds-trade", handler);
	}, []);
	const [, navigate] = useLocation();
	const [selectedPickIds, setSelectedPickIds] = useState<Set<number>>(
		new Set(),
	);
	const [builderBudget, setBuilderBudget] = useState("500000");
	const [viewMode, setViewMode] = useState<"grid" | "table">(() => {
		try {
			return (
				(localStorage.getItem("picks-view-mode") as "grid" | "table") || "grid"
			);
		} catch {
			return "grid";
		}
	});
	const toggleViewMode = (mode: "grid" | "table") => {
		setViewMode(mode);
		try {
			localStorage.setItem("picks-view-mode", mode);
		} catch {}
	};
	const [aiStrategyViewMode, setAiStrategyViewMode] = useState<"grid" | "table">(() => {
		try {
			return (
				(localStorage.getItem("ai-strategy-view-mode") as "grid" | "table") || "grid"
			);
		} catch {
			return "grid";
		}
	});
	const toggleAiStrategyViewMode = (mode: "grid" | "table") => {
		setAiStrategyViewMode(mode);
		try {
			localStorage.setItem("ai-strategy-view-mode", mode);
		} catch {}
	};

	// ── Save as Model Portfolio State & Handlers ──
	const [saveModelPortfolioOpen, setSaveModelPortfolioOpen] = useState(false);
	const [modelPortfolioName, setModelPortfolioName] = useState("");
	const [savingModelPortfolio, setSavingModelPortfolio] = useState(false);
	const [isRefreshingPrices, setIsRefreshingPrices] = useState(false);

	const handleOpenSaveModelPortfolio = () => {
		const defaultName = `AI Strategy (${aiRecommendations.length} Stocks - ${stockRiskLevel.replace('_', ' ').toUpperCase()})`;
		setModelPortfolioName(defaultName);
		setSaveModelPortfolioOpen(true);
	};

	const handleSaveModelPortfolio = async () => {
		if (!aiRecommendations.length) return;
		setSavingModelPortfolio(true);
		try {
			const guardedWeights = computeGuardedPortfolioWeights(aiRecommendations, stockRiskLevel);
			const formattedStocks = aiRecommendations.map((stock: AIStockRecommendation) => ({
				symbol: stock.symbol,
				companyName: stock.companyName,
				sector: stock.sector,
				currentPrice: stock.currentPrice,
				weight: guardedWeights[stock.id] ?? (100 / aiRecommendations.length),
				confidence: stock.confidence,
				returns: stock.returns,
			}));

			const res = await apiRequest("POST", "/api/model-portfolios/from-ai-strategy", {
				name: modelPortfolioName || `AI Strategy (${aiRecommendations.length} Stocks)`,
				riskProfile: stockRiskLevel,
				timeHorizon: stockTimeHorizon,
				assetClass: "equity",
				investmentAmount: stockInvestmentAmount[0] || 100000,
				stocks: formattedStocks,
			});
			const data = await res.json();
			if (data.success) {
				toast({
					title: "Model Portfolio Created",
					description: `Successfully published as ${data.data?.portfolioCode || "Model Portfolio"}. You can now view it in Model Portfolios.`,
				});
				queryClient.invalidateQueries({ queryKey: ["/api/model-portfolios"] });
				setSaveModelPortfolioOpen(false);
			} else {
				throw new Error(data.message || "Failed to create model portfolio");
			}
		} catch (err: any) {
			toast({
				title: "Error Creating Portfolio",
				description: err.message || "Could not save AI strategy to Model Portfolios.",
				variant: "destructive",
			});
		} finally {
			setSavingModelPortfolio(false);
		}
	};

	const handleSelectToggle = (id: number) => {
		const next = new Set(selectedPickIds);
		if (next.has(id)) {
			next.delete(id);
		} else {
			next.add(id);
		}
		setSelectedPickIds(next);
	};

	const {
		data: explanationData,
		isLoading: loadingExplanation,
		error: explanationErrorDetail,
		refetch: refetchExplanation,
	} = useQuery({
		queryKey: ["/api/ai/xai/explain", explainingPickId],
		enabled: Boolean(explainingPickId && explanationOpen),
		select: (data: any) => (data?.success ? data.explanation : null),
		staleTime: 60 * 1000,
		retry: 2,
		retryDelay: 1000,
	});

	const { data: todayData, isLoading: loadingToday } =
		useQuery<PicksApiResponse>({
			queryKey: ["/api/picks/today"],
			staleTime: 25 * 1000,
			refetchInterval: (q) =>
				q.state.data?.marketStatus === "OPEN" ? 30 * 1000 : 120 * 1000,
			refetchIntervalInBackground: false,
			refetchOnWindowFocus: true,
		});

	const { data: liveData, isLoading: loadingLive } = useQuery<PicksApiResponse>(
		{
			queryKey: ["/api/picks/live"],
			staleTime: 25 * 1000,
			refetchInterval: () =>
				activeMainTab === "live"
					? todayData?.marketStatus === "OPEN"
						? 30 * 1000
						: 120 * 1000
					: false,
			refetchIntervalInBackground: false,
			refetchOnWindowFocus: activeMainTab === "live",
		},
	);

	const { data: historyData, isLoading: loadingHistory } =
		useQuery<PicksApiResponse>({
			queryKey: ["/api/picks/history"],
			enabled: activeMainTab === "history",
			staleTime: 2 * 60 * 1000,
		});

	const { data: statsData, isLoading: loadingStats } =
		useQuery<StatsApiResponse>({
			queryKey: ["/api/picks/stats"],
			staleTime: 60 * 1000,
		});

	const { data: watchlistData, isLoading: loadingWatchlist } = useQuery<{
		success: boolean;
		watchlist: WatchlistItem[];
	}>({
		queryKey: ["/api/picks/watchlist"],
		staleTime: 60 * 1000,
	});

	const { data: diversificationData } = useQuery<
		{ success: boolean } & DiversificationData
	>({
		queryKey: ["/api/picks/diversification"],
		enabled: activeMainTab === "watchlist",
		staleTime: 2 * 60 * 1000,
	});

	const isPortfolioSubTabActive =
		todayCategoryFilter === "portfolio" || liveCategoryFilter === "portfolio";

	const { data: aiFiltersData } = useQuery<{
		success: boolean;
		sectors: string[];
		marketCaps: string[];
		riskLevels: string[];
		timeHorizons: string[];
	}>({
		queryKey: ["/api/ai-stock-recommendations/filters"],
		enabled: isPortfolioSubTabActive,
		staleTime: 5 * 60 * 1000,
	});

	const { data: quickAIRecs, isLoading: quickAILoading } = useQuery<{
		success: boolean;
		recommendations: AIStockRecommendation[];
	}>({
		queryKey: ["/api/ai-stock-recommendations/quick"],
		enabled: isPortfolioSubTabActive,
		staleTime: 30 * 1000,
		refetchInterval: isPortfolioSubTabActive ? 60 * 1000 : false,
		refetchIntervalInBackground: false,
	});

	// Dynamic fetch for complete fundamentals & returns if selected stock has missing metrics
	const { data: selectedStockDetailRes } = useQuery<{
		success: boolean;
		recommendation?: AIStockRecommendation;
	}>({
		queryKey: ["/api/ai-stock-recommendations/stock", selectedAIStock?.symbol],
		queryFn: () =>
			apiRequest(`/api/ai-stock-recommendations/stock/${selectedAIStock?.symbol}`),
		enabled: Boolean(
			selectedAIStock?.symbol &&
				(selectedAIStock.fundamentals?.peRatio == null ||
					selectedAIStock.fundamentals?.roe == null ||
					selectedAIStock.fundamentals?.pbRatio == null ||
					selectedAIStock.returns?.returns1M == null),
		),
	});

	useEffect(() => {
		const rec = selectedStockDetailRes?.recommendation;
		if (rec && selectedAIStock?.symbol === rec.symbol) {
			setSelectedAIStock((prev) => {
				if (!prev || prev.symbol !== rec.symbol) {
					return prev;
				}
				return {
					...prev,
					fundamentals: {
						...prev.fundamentals,
						...rec.fundamentals,
					},
					returns: {
						...prev.returns,
						...rec.returns,
					},
				};
			});
		}
	}, [selectedStockDetailRes, selectedAIStock?.symbol]);

	// Contacts for "Share with Clients" dialog (T006)
	const { data: marketingContacts = [] } = useQuery({
		queryKey: ["/api/agent/marketing/clients"],
		enabled: shareClientsDialogOpen,
		select: (data) => (Array.isArray(data) ? (data as any[]) : []),
	});

	// Upcoming Pre-IPOs & DRHP Pipeline (lazy-loaded on Pre-IPO selection)
	const { data: upcomingPreIpoRes, isLoading: loadingUpcomingPreIpo } =
		useQuery<{ success?: boolean; status?: string; data?: any[] }>({
			queryKey: ["/api/pre-ipo/upcoming"],
			enabled:
				todayCategoryFilter === "pre_ipo" ||
				liveCategoryFilter === "pre_ipo" ||
				historyCategoryFilter === "pre_ipo",
			staleTime: 5 * 60 * 1000,
		});

	// Live Current Open IPOs Desk (lazy-loaded on IPO selection)
	const { data: liveIposRes, isLoading: loadingLiveIpos } =
		useQuery<{ success?: boolean; status?: string; data?: any[] }>({
			queryKey: ["/api/pre-ipo/current"],
			enabled:
				todayCategoryFilter === "ipo" ||
				liveCategoryFilter === "ipo" ||
				historyCategoryFilter === "ipo",
			staleTime: 5 * 60 * 1000,
		});

	// ASBA / Live IPO Application Modal State
	const [asbaModalIpo, setAsbaModalIpo] = useState<any | null>(null);
	const [asbaModalOpen, setAsbaModalOpen] = useState(false);

	// Pre-IPO Allocation Interest Modal State
	const [preIpoInterestCompany, setPreIpoInterestCompany] = useState<any | null>(null);
	const [preIpoInterestOpen, setPreIpoInterestOpen] = useState(false);
	const [preIpoClientName, setPreIpoClientName] = useState("");
	const [preIpoClientPhone, setPreIpoClientPhone] = useState("");
	const [preIpoClientEmail, setPreIpoClientEmail] = useState("");
	const [preIpoInvestorCategory, setPreIpoInvestorCategory] = useState("hni");
	const [preIpoRequestedLots, setPreIpoRequestedLots] = useState(1);
	const [preIpoNotes, setPreIpoNotes] = useState("");
	const [preIpoSubmitting, setPreIpoSubmitting] = useState(false);
	const [preIpoAckChecked, setPreIpoAckChecked] = useState(false);

	const sharePickMutation = useMutation({
		mutationFn: async ({
			pickId,
			clientIds,
			channel,
		}: { pickId: number; clientIds: string[]; channel: string }) => {
			return apiRequest("/api/agent/marketing/share-pick", {
				method: "POST",
				body: JSON.stringify({ pickId, clientIds, channel }),
			});
		},
		onSuccess: (data: any) => {
			if (data.whatsappUrl) window.open(data.whatsappUrl, "_blank");
			toast({
				title: "Shared!",
				description: `Pick shared with ${data.sentCount} contact${data.sentCount !== 1 ? "s" : ""}.`,
			});
			setShareClientsDialogOpen(false);
			setShareClientsSelected([]);
		},
		onError: () => {
			toast({
				title: "Error",
				description: "Failed to share pick.",
				variant: "destructive",
			});
		},
	});

	const handleShareWithClients = (pick: DailyPick) => {
		setShareClientsPick(pick);
		setShareClientsSelected([]);
		setShareClientsChannel("whatsapp");
		setShareClientsDialogOpen(true);
	};

	const generateAIMutation = useMutation({
		mutationFn: async (filters: any) => {
			return apiRequest("/api/ai-stock-recommendations/generate", {
				method: "POST",
				body: JSON.stringify(filters),
				headers: { "Content-Type": "application/json" },
			});
		},
		onError: (err: any) => {
			toast({
				title: "AI Portfolio Generation Error",
				description:
					err?.userMessage ||
					err?.message ||
					"Unable to generate AI stock portfolio with the selected filters.",
				variant: "destructive",
			});
		},
	});

	const handleGenerateAIStocks = () => {
		generateAIMutation.mutate({
			sectors: stockSector !== "all" ? [stockSector] : undefined,
			marketCap: stockMarketCap !== "all" ? [stockMarketCap] : undefined,
			riskLevel: stockRiskLevel,
			timeHorizon: stockTimeHorizon,
			investmentAmount: stockInvestmentAmount[0],
			includeAIAnalysis: stockIncludeAI,
			maxResults: 10,
		});
	};

	const aiRecommendations =
		generateAIMutation.data?.recommendations ||
		quickAIRecs?.recommendations ||
		[];

	// ── Mutual Fund AI generate mutation ──
	const generateAIMFMutation = useMutation({
		mutationFn: async (filters: any) => {
			const params = new URLSearchParams();
			if (filters.category && filters.category !== "all")
				params.set("category", filters.category);
			params.set("riskLevel", filters.riskLevel || "moderate");
			params.set("maxFundsPerAMC", "2");
			params.set("minAMCs", "3");
			return apiRequest(`/api/ai-mf/recommendations?${params.toString()}`);
		},
	});

	// Quick-fetch MF recommendations (default on tab open)
	const { data: quickMFRecs, isLoading: quickMFLoading } = useQuery<{
		success: boolean;
		recommendations: any[];
		count: number;
	}>({
		queryKey: ["/api/ai-mf/recommendations"],
		queryFn: () =>
			apiRequest(
				"/api/ai-mf/recommendations?riskLevel=moderate&maxFundsPerAMC=2&minAMCs=3",
			),
		enabled: todayCategoryFilter === "mutual_funds",
	});

	const mfRecommendations: any[] =
		generateAIMFMutation.data?.recommendations ||
		quickMFRecs?.recommendations ||
		[];

	const handleGenerateAIMF = () => {
		generateAIMFMutation.mutate({
			category: mfCategory,
			riskLevel: mfRiskLevel,
		});
	};

	const watchlist = watchlistData?.watchlist || [];
	const watchlistPickIds = new Set(watchlist.map((w) => w.pickId));

	const addToWatchlistMutation = useMutation({
		mutationFn: async (pickId: number) => {
			return apiRequest("/api/picks/watchlist/add", {
				method: "POST",
				body: JSON.stringify({ pickId }),
			});
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["/api/picks/watchlist"] });
			toast({
				title: "Added to Watchlist",
				description: "Pick added to your watchlist",
			});
		},
		onError: () => {
			toast({
				title: "Error",
				description: "Failed to add to watchlist",
				variant: "destructive",
			});
		},
	});

	const removeFromWatchlistMutation = useMutation({
		mutationFn: async (pickId: number) => {
			return apiRequest(`/api/picks/watchlist/${pickId}`, { method: "DELETE" });
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["/api/picks/watchlist"] });
			toast({
				title: "Removed from Watchlist",
				description: "Pick removed from your watchlist",
			});
		},
		onError: () => {
			toast({
				title: "Error",
				description: "Failed to remove from watchlist",
				variant: "destructive",
			});
		},
	});

	const shareMutation = useMutation({
		mutationFn: async ({
			pickId,
			channel,
			email,
		}: { pickId: number; channel: "email" | "whatsapp"; email?: string }) => {
			return apiRequest("/api/picks/share", {
				method: "POST",
				body: JSON.stringify({ pickId, channel, recipientEmail: email }),
			});
		},
		onSuccess: (data: any) => {
			if (data.whatsappUrl) {
				window.open(data.whatsappUrl, "_blank");
			}
			toast({ title: "Shared Successfully", description: data.message });
			setShareDialogOpen(false);
			setShareEmail("");
		},
		onError: () => {
			toast({
				title: "Error",
				description: "Failed to share pick",
				variant: "destructive",
			});
		},
	});

	const handleShare = (pickId: number, channel: "email" | "whatsapp") => {
		if (channel === "email") {
			setSharePickId(pickId);
			setShareDialogOpen(true);
		} else {
			shareMutation.mutate({ pickId, channel });
		}
	};

	const handleEmailShare = () => {
		if (sharePickId && shareEmail) {
			shareMutation.mutate({
				pickId: sharePickId,
				channel: "email",
				email: shareEmail,
			});
		}
	};

	const catchupMutation = useMutation({
		mutationFn: async () => {
			return apiRequest("/api/picks/catchup", { method: "POST" });
		},
		onSuccess: (data: any) => {
			queryClient.invalidateQueries({ queryKey: ["/api/picks/today"] });
			queryClient.invalidateQueries({ queryKey: ["/api/picks/live"] });
			toast({
				title: data?.generated > 0 ? "Picks Refreshed!" : "Up to date",
				description: data?.message || "Today's picks are up to date.",
			});
		},
		onError: () => {
			toast({
				title: "Error",
				description: "Failed to generate missing picks.",
				variant: "destructive",
			});
		},
	});

	const handleOpenPreIpoInterest = (company: any) => {
		setPreIpoInterestCompany(company);
		setPreIpoClientName("");
		setPreIpoClientPhone("");
		setPreIpoClientEmail("");
		setPreIpoInvestorCategory("hni");
		setPreIpoRequestedLots(1);
		setPreIpoNotes("");
		setPreIpoAckChecked(false);
		setPreIpoInterestOpen(true);
	};

	const handleSubmitPreIpoInterest = async () => {
		if (!preIpoInterestCompany) return;
		if (!preIpoClientName.trim() || !preIpoClientPhone.trim()) {
			toast({
				title: "Required Fields Missing",
				description: "Please provide client name and contact phone number.",
				variant: "destructive",
			});
			return;
		}
		if (!preIpoAckChecked) {
			toast({
				title: "SEBI Compliance Required",
				description: "Please confirm that the client meets Accredited / High-Risk suitability requirements.",
				variant: "destructive",
			});
			return;
		}

		setPreIpoSubmitting(true);
		try {
			const res: any = await apiRequest("/api/pre-ipo/interest", {
				method: "POST",
				body: JSON.stringify({
					companyId: preIpoInterestCompany.id,
					companyName: preIpoInterestCompany.companyName,
					clientName: preIpoClientName.trim(),
					clientPhone: preIpoClientPhone.trim(),
					clientEmail: preIpoClientEmail.trim() || undefined,
					investorCategory: preIpoInvestorCategory,
					requestedLots: Number(preIpoRequestedLots) || 1,
					estimatedAmount: preIpoInterestCompany.minInvestment,
					agentNotes: preIpoNotes.trim() || undefined,
				}),
			});

			toast({
				title: "Allocation Request Recorded",
				description: `Application ${res?.data?.applicationId || "received"} submitted for ${preIpoInterestCompany.companyName}. Institutional desk will follow up.`,
			});
			setPreIpoInterestOpen(false);
			setPreIpoInterestCompany(null);
		} catch (err: any) {
			toast({
				title: "Submission Failed",
				description: err?.message || "Failed to record allocation request.",
				variant: "destructive",
			});
		} finally {
			setPreIpoSubmitting(false);
		}
	};

	const handleSharePreIpoWhatsApp = (item: any) => {
		const text = `*FintekPro Institutional Pre-IPO Intelligence*\n\n` +
			`🏢 *${item.companyName}*\n` +
			`🏷️ Sector: ${item.category}\n` +
			`📊 Expected Issue Size: ${item.issueSize} (${item.exchange})\n` +
			`💰 Indicative Price Band: ${item.priceRange}\n` +
			`🎯 Grey Market Premium (GMP): +${item.gmpPercentage}%\n` +
			`📅 Target Listing Window: ${item.openDate}\n` +
			`💼 Minimum Investment: ${item.minInvestment}\n` +
			(item.leadUnderwriters?.length ? `🏦 Book Running Lead Managers: ${item.leadUnderwriters.slice(0, 3).join(", ")}\n` : "") +
			`\n📌 *SEBI Regulatory Disclaimer:* Pre-IPO and unlisted investments are speculative, illiquid, and carry high risk including total loss of principal. Offered exclusively to Accredited / HNI investors. This does not constitute an offer to buy or sell securities.\n\n` +
			`_Interested in institutional allocation? Reply to this message._`;

		window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank");
	};

	const renderUpcomingPreIpoRadar = () => {
		const rawIpoList: any[] = upcomingPreIpoRes?.data || [];
		// Duplicate guard: normalize company names to prevent duplicate deal cards
		const seenIpoNames = new Set<string>();
		const ipoList = rawIpoList.filter((item: any) => {
			const name = String(item.companyName || item.name || "")
				.toLowerCase()
				.replace(/\([^)]*\)/g, "")
				.replace(/\b(ltd|limited|pvt|private|technologies|solutions|holdings|india)\b/gi, "")
				.replace(/[^a-z0-9]/g, "")
				.trim();
			if (!name || seenIpoNames.has(name)) return false;
			seenIpoNames.add(name);
			return true;
		});

		return (
			<div className="space-y-4 mt-6">
				<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-gradient-to-r from-indigo-50/70 via-purple-50/50 to-pink-50/30 dark:from-indigo-950/40 dark:via-purple-950/30 dark:to-pink-950/20">
					<div className="flex items-center gap-3">
						<div className="p-2.5 rounded-xl bg-indigo-600 text-white shadow-sm">
							<Rocket className="h-5 w-5" />
						</div>
						<div>
							<div className="flex items-center gap-2">
								<h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
									Upcoming Pre-IPO & DRHP Pipeline
								</h3>
								<Badge variant="secondary" className="bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-semibold text-xs">
									{ipoList.length} Opportunities
								</Badge>
							</div>
							<p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
								Institutional tracking of DRHP filings, SEBI clearance, and pre-IPO rounds. Share teasers or book client allocations.
							</p>
						</div>
					</div>
					<div className="flex items-center gap-2">
						<Badge variant="outline" className="text-[11px] border-purple-300 dark:border-purple-700 text-purple-700 dark:text-purple-300 bg-purple-50/50 dark:bg-purple-950/40">
							Accredited / HNI Only
						</Badge>
					</div>
				</div>

				{loadingUpcomingPreIpo ? (
					<div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
						{[1, 2, 3].map((i) => (
							<Card key={i} className="p-4 space-y-3">
								<Skeleton className="h-5 w-3/4" />
								<Skeleton className="h-4 w-1/2" />
								<Skeleton className="h-24 w-full" />
							</Card>
						))}
					</div>
				) : ipoList.length === 0 ? (
					<Card className="p-8 text-center text-muted-foreground">
						<p className="text-sm">No upcoming Pre-IPOs found.</p>
					</Card>
				) : (
					<div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
						{ipoList.map((item: any, idx: number) => {
							const stageSteps = [
								{ key: "drhp_filed", label: "DRHP Filed" },
								{ key: "sebi_review", label: "SEBI Review" },
								{ key: "pricing", label: "Price Band" },
								{ key: "listing", label: "Listing" },
							];
							const getStageIndex = (status?: string) => {
								if (!status) return 0;
								const s = status.toLowerCase();
								if (s.includes("listed")) return 3;
								if (s.includes("pric") || s.includes("roadshow") || s.includes("open")) return 2;
								if (s.includes("sebi") || s.includes("approv") || s.includes("clear")) return 1;
								return 0;
							};
							const currentStageIdx = getStageIndex(item.ipoStatus);

							return (
								<Card
									key={item.id || `pre-ipo-${idx}`}
									className="group hover:shadow-md transition-all border border-slate-200 dark:border-slate-800 flex flex-col justify-between"
								>
									<CardHeader className="pb-3">
										<div className="flex items-start justify-between gap-2">
											<div>
												<div className="flex items-center gap-1.5 flex-wrap mb-1">
													<Badge variant="outline" className="text-[10px] uppercase font-semibold text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/30">
														{item.category || "Pre-IPO"}
													</Badge>
													{/* Instrument type badge — clarifies this is an unlisted equity, not a live IPO */}
													<Badge variant="outline" className="text-[10px] font-medium text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800 bg-violet-50/40 dark:bg-violet-950/20">
														Unlisted Equity
													</Badge>
													{/* Exchange badge — "Lists on:" prefix prevents confusion with NSE as a company name */}
													<Badge variant="outline" className="text-[10px] text-slate-500 dark:text-slate-400">
														<span className="opacity-60">Lists on:</span>&nbsp;{item.exchange || "NSE / BSE"}
													</Badge>
												</div>
												<CardTitle className="text-base font-bold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
													{item.companyName}
												</CardTitle>
											</div>
											{item.gmpPercentage > 0 && (
												<div className="flex flex-col items-end">
													<span className="text-[10px] text-muted-foreground uppercase font-medium">GMP</span>
													<Badge className="bg-emerald-600 hover:bg-emerald-600 text-white font-bold text-xs">
														+{item.gmpPercentage}%
													</Badge>
												</div>
											)}
										</div>

										{/* Stage Stepper */}
										<div className="pt-2">
											<div className="flex items-center justify-between text-[10px] text-muted-foreground mb-1">
												<span className="font-semibold text-slate-700 dark:text-slate-300">IPO Progress</span>
												<span className="capitalize font-medium text-indigo-600 dark:text-indigo-400">
													{item.subscriptionStatus || stageSteps[currentStageIdx]?.label}
												</span>
											</div>
											<div className="grid grid-cols-4 gap-1.5">
												{stageSteps.map((step, sIdx) => {
													const isPassed = sIdx <= currentStageIdx;
													const isCurrent = sIdx === currentStageIdx;
													return (
														<div key={step.key} className="flex flex-col items-center">
															<div
																className={`h-1.5 w-full rounded-full transition-colors ${
																	isCurrent
																		? "bg-indigo-600 dark:bg-indigo-400 animate-pulse"
																		: isPassed
																		? "bg-indigo-400 dark:bg-indigo-600"
																		: "bg-slate-200 dark:bg-slate-800"
																}`}
															/>
															<span className={`text-[9px] mt-1 truncate max-w-full text-center ${isCurrent ? "font-bold text-indigo-600 dark:text-indigo-400" : isPassed ? "text-slate-700 dark:text-slate-300" : "text-muted-foreground/60"}`}>
																{step.label}
															</span>
														</div>
													);
												})}
											</div>
										</div>
									</CardHeader>

									<CardContent className="space-y-3 pt-0 flex-1 flex flex-col justify-between">
										{/* Key Metrics Grid */}
										<div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-800 text-xs">
											<div>
												<p className="text-[10px] text-muted-foreground">Expected Issue</p>
												<p className="font-bold text-slate-800 dark:text-slate-200">{item.issueSize || "TBA"}</p>
											</div>
											<div>
												<p className="text-[10px] text-muted-foreground">Price Band</p>
												<p className="font-bold text-slate-800 dark:text-slate-200">{item.priceRange || "On Request"}</p>
											</div>
											<div>
												<p className="text-[10px] text-muted-foreground">Target Date</p>
												<p className="font-semibold text-slate-800 dark:text-slate-200">{item.openDate || "Upcoming"}</p>
											</div>
											<div>
												<p className="text-[10px] text-muted-foreground">Min Ticket</p>
												<p className="font-semibold text-slate-800 dark:text-slate-200">{item.minInvestment || "₹15,000"}</p>
											</div>
										</div>

								{/* EV Analysis Row — shown when FASP-EV-v1.0 data is available from backend */}
								{item.keyMetrics?.fairSharePrice != null && (
									<div className="rounded-lg border border-violet-100 dark:border-violet-900/40 bg-violet-50/60 dark:bg-violet-950/20 p-2.5 space-y-1.5">
										<div className="flex items-center justify-between">
											<span className="text-[10px] font-semibold text-violet-700 dark:text-violet-300 uppercase tracking-wide">
												EV Analysis <span className="font-normal opacity-60">(FASP-EV-v1.0)</span>
											</span>
											{item.keyMetrics?.evConfidenceScore != null && (
												<span className="text-[9px] text-muted-foreground">
													Confidence: {Math.round(Number(item.keyMetrics.evConfidenceScore) * 100)}%
												</span>
											)}
										</div>
										<div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
											<div>
												<p className="text-[9px] text-muted-foreground">Fair Value (Blended EV)</p>
												<p className="font-bold text-slate-800 dark:text-slate-100">
													₹{Number(item.keyMetrics.fairSharePrice).toLocaleString("en-IN", { maximumFractionDigits: 0 })}
												</p>
											</div>
											<div>
												<p className="text-[9px] text-muted-foreground">OTC vs Fair Value</p>
												{item.keyMetrics?.discountToPremiumPct != null ? (
													<p className={`font-bold ${Number(item.keyMetrics.discountToPremiumPct) <= -5 ? "text-emerald-600 dark:text-emerald-400" : Number(item.keyMetrics.discountToPremiumPct) >= 10 ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"}`}>
														{Number(item.keyMetrics.discountToPremiumPct) <= 0
															? `▼ ${Math.abs(Number(item.keyMetrics.discountToPremiumPct)).toFixed(1)}% Undervalued`
															: `▲ ${Number(item.keyMetrics.discountToPremiumPct).toFixed(1)}% Premium`}
													</p>
												) : <p className="text-muted-foreground">—</p>}
											</div>
											{item.keyMetrics?.revenueCAGR != null && (
												<div>
													<p className="text-[9px] text-muted-foreground">Revenue CAGR</p>
													<p className="font-semibold text-slate-700 dark:text-slate-300">
														{Number(item.keyMetrics.revenueCAGR) > 0 ? "+" : ""}{Number(item.keyMetrics.revenueCAGR).toFixed(1)}% p.a.
													</p>
												</div>
											)}
											{item.keyMetrics?.ebitdaMarginAvg != null && (
												<div>
													<p className="text-[9px] text-muted-foreground">Avg EBITDA Margin</p>
													<p className="font-semibold text-slate-700 dark:text-slate-300">
														{Number(item.keyMetrics.ebitdaMarginAvg).toFixed(1)}%
													</p>
												</div>
											)}
											{item.keyMetrics?.yearsAnalysed != null && (
												<div className="col-span-2">
													<p className="text-[9px] text-muted-foreground italic">
														Based on {item.keyMetrics.yearsAnalysed} year{Number(item.keyMetrics.yearsAnalysed) > 1 ? "s" : ""} of audited financials
													</p>
												</div>
											)}
										</div>
									</div>
								)}

								{/* Underwriters & About */}
										{item.leadUnderwriters && item.leadUnderwriters.length > 0 && (
											<div className="text-[11px] text-muted-foreground flex items-center gap-1 truncate">
												<Building2 className="h-3 w-3 shrink-0 text-slate-400" />
												<span className="truncate">Bankers: {item.leadUnderwriters.slice(0, 2).join(", ")}</span>
											</div>
										)}

										{/* Action Buttons */}
										<div className="pt-2 flex items-center gap-2">
											<Button
												size="sm"
												variant="outline"
												className="flex-1 text-xs border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
												onClick={() => handleSharePreIpoWhatsApp(item)}
											>
												<Send className="h-3.5 w-3.5 mr-1 text-emerald-600" />
												Share Teaser
											</Button>
											<Button
												size="sm"
												className="flex-1 text-xs bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm"
												onClick={() => handleOpenPreIpoInterest(item)}
											>
												<Target className="h-3.5 w-3.5 mr-1" />
												Request Allocation
											</Button>
										</div>
									</CardContent>
								</Card>
							);
						})}
					</div>
				)}
			</div>
		);
	};

	const getCalculatedListingGain = (ipo: any) => {
		let upperPrice = 0;
		if (ipo.priceBandMax || ipo.cutOffPrice || ipo.issuePrice) {
			upperPrice = Number(ipo.priceBandMax || ipo.cutOffPrice || ipo.issuePrice) || 0;
		}
		if (!upperPrice && ipo.priceRange) {
			// Extract price band portion before brackets/lots e.g. "₹450 - ₹475 (Lot: 30)"
			const rangePart = String(ipo.priceRange).split("(")[0];
			const matches = rangePart.match(/\d+(?:,\d+)*(?:\.\d+)?/g);
			if (matches && matches.length > 0) {
				upperPrice = parseFloat(matches[matches.length - 1].replace(/,/g, "")) || 0;
			}
		}
		if (!upperPrice && ipo.minInvestment && ipo.lotSize) {
			const minInv = parseFloat(String(ipo.minInvestment).replace(/[^0-9.]/g, "")) || 0;
			upperPrice = Math.round(minInv / (ipo.lotSize || 1));
		}
		if (!upperPrice) upperPrice = 100;

		const gmp = Number(ipo.gmp) || 0;
		const lotSize = Number(ipo.lotSize) || 1;
		const isSme = Boolean(ipo.isSme || ipo.issue_type === "SME" || ipo.category?.toLowerCase()?.includes("sme"));

		// Helper to extract subscription numbers
		const parseSub = (val: any) => {
			if (typeof val === "number" && !Number.isNaN(val)) return val;
			if (typeof val === "string") {
				const m = val.match(/(\d+(?:\.\d+)?)/);
				return m ? parseFloat(m[1]) : undefined;
			}
			return undefined;
		};

		const totalSub = parseSub(ipo.subscriptionStatus) || parseSub(ipo.totalSubscription) || parseSub(ipo.subscription);
		const qibSub = parseSub(ipo.institutionalSubscription) || parseSub(ipo.qibSubscription);
		const retSub = parseSub(ipo.retailSubscription);

		// Issue size in Cr
		let issueSizeCr: number | undefined ;
		if (ipo.issueSize) {
			const m = String(ipo.issueSize).match(/(\d+(?:,\d+)*(?:\.\d+)?)/);
			if (m) issueSizeCr = parseFloat(m[1].replace(/,/g, ""));
		}

		const engineRes = calculateIpoListingGain({
			issuePrice: upperPrice,
			gmp,
			lotSize,
			issueSizeCrores: issueSizeCr,
			qibSubscription: qibSub,
			retailSubscription: retSub,
			totalSubscription: totalSub,
			issueType: isSme ? "sme" : "mainboard",
		});

		const totalLotInvestment = upperPrice * lotSize;
		const expectedListingValue = totalLotInvestment + engineRes.expectedGrossGainPerLot;

		return {
			upperPrice,
			gmp,
			gmpPct: engineRes.expectedListingGainPercent,
			rawGmpPct: engineRes.rawGmpPercent,
			lotSize,
			expectedListingPrice: engineRes.expectedListingPrice,
			gainPerLot: engineRes.expectedGrossGainPerLot,
			netGainPerLot: engineRes.expectedNetPostTaxGainPerLot,
			totalLotInvestment,
			expectedListingValue,
			priceRange: engineRes.priceRange,
			applicationEconomics: engineRes.applicationEconomics,
			adjustments: engineRes.adjustments,
			isSme,
			disclaimer: engineRes.disclaimer,
		};
	};

	const handleShareIpoWhatsApp = (ipo: any) => {
		const calc = getCalculatedListingGain(ipo);
		const closeStr =
			typeof ipo.dayRemaining === "number"
				? ipo.dayRemaining === 0
					? "Closes Today"
					: ipo.dayRemaining === 1
						? "Closes in 1 day"
						: `Closes in ${ipo.dayRemaining} days`
				: ipo.dayRemaining || "Open for Bidding";

		const capNote = calc.adjustments.regulatoryCapApplied
			? `⚠️ *Note:* Listing gain capped at +90.0% under SEBI SME opening session regulations.\n`
			: "";

		const text =
			`🚀 *Live Public IPO Opportunity: ${ipo.companyName}*\n` +
			`Sector: ${ipo.category} · Exchange: ${ipo.exchange}${calc.isSme ? " (SME)" : ""}\n\n` +
			`📊 *Calculated Listing Gain & Metrics:*\n` +
			`• Issue Price Band: ${ipo.priceRange}\n` +
			`• Grey Market Premium (GMP): ₹${calc.gmp}/share (${calc.rawGmpPct > 0 ? `+${calc.rawGmpPct}% raw` : "0%"})\n` +
			`• *Expected Listing Price: ₹${calc.expectedListingPrice}/share (+${calc.gmpPct}%)*\n` +
			`• Expected Price Range: ₹${calc.priceRange.bearishPrice} - ₹${calc.priceRange.bullishPrice} (${calc.priceRange.bearishGainPercent}% to +${calc.priceRange.bullishGainPercent}%)\n` +
			`• Lot Size: ${calc.lotSize} shares (${ipo.minInvestment || `₹${calc.totalLotInvestment.toLocaleString("en-IN")}`})\n` +
			`• *Estimated Gross Profit / Lot: ₹${calc.gainPerLot.toLocaleString("en-IN")}*\n` +
			`• Estimated Net Profit / Lot (Post 20% STCG): ₹${calc.netGainPerLot.toLocaleString("en-IN")}\n` +
			`• Expected Total Listing Value: ₹${calc.expectedListingValue.toLocaleString("en-IN")}\n` +
			capNote + `\n` +
			`📈 *Subscription & Allotment Odds:*\n` +
			`• Demand: ${ipo.subscriptionStatus}\n` +
			`• Retail: ${ipo.retailSubscription || "1.0x"} | HNI: ${ipo.hniSubscription || "1.0x"} | QIB: ${ipo.institutionalSubscription || "1.0x"}\n` +
			(calc.applicationEconomics.retailAllotmentProbability < 1
				? `• Est. Retail Allotment Chance: ${(calc.applicationEconomics.retailAllotmentProbability * 100).toFixed(1)}% (App EV: ₹${calc.applicationEconomics.expectedMonetaryValuePerApplication.toLocaleString("en-IN")})\n\n`
				: `\n`) +
			`🗓 *Key Dates:*\n` +
			`• Issue Closes: ${ipo.closeDate} (${closeStr})\n` +
			`• Expected Listing Date: ${ipo.listingDate || "Upcoming"}\n\n` +
			`📌 *SEBI Regulatory Disclaimer:* Grey Market Premium (GMP) is an unofficial OTC sentiment indicator and does not guarantee listing performance. Mutual funds, equity & IPO investments are subject to market risks. Read the Red Herring Prospectus (RHP) carefully before applying via ASBA / UPI.\n\n` +
			`_Apply via your NetBanking / UPI ASBA or contact our advisor desk for institutional assistance._`;

		window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank");
	};

	const renderLiveIpoDesk = () => {
		const rawIpoList: any[] = liveIposRes?.data || [];
		// Deduplicate by normalized name
		const seenNames = new Set<string>();
		const liveIpos = rawIpoList.filter((item: any) => {
			const name = String(item.companyName || item.name || "")
				.toLowerCase()
				.replace(/\([^)]*\)/g, "")
				.replace(/\b(ltd|limited|pvt|private|technologies|solutions|holdings|india)\b/gi, "")
				.replace(/[^a-z0-9]/g, "")
				.trim();
			if (!name || seenNames.has(name)) return false;
			seenNames.add(name);
			return true;
		});

		return (
			<div className="space-y-4">
				{/* Header Banner */}
				<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-gradient-to-r from-emerald-50/80 via-teal-50/50 to-indigo-50/40 dark:from-emerald-950/40 dark:via-teal-950/30 dark:to-indigo-950/20 shadow-sm">
					<div className="flex items-center gap-3">
						<div className="p-2.5 rounded-xl bg-emerald-600 text-white shadow-sm">
							<Rocket className="h-5 w-5" />
						</div>
						<div>
							<div className="flex items-center gap-2">
								<h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
									Live Public IPOs (Mainboard & SME)
								</h3>
								<Badge variant="secondary" className="bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 font-semibold text-xs">
									{liveIpos.length} Active IPOs
								</Badge>
							</div>
							<p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
								Live offerings with calculated listing gains, real-time Grey Market Premium (GMP), and subscription multiples.
							</p>
						</div>
					</div>
					<div className="flex items-center gap-2">
						<Badge variant="outline" className="text-[11px] border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/40">
							ASBA / UPI Enabled
						</Badge>
					</div>
				</div>

				{loadingLiveIpos ? (
					<div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
						{[1, 2, 3].map((i) => (
							<Card key={i} className="p-4 space-y-3">
								<Skeleton className="h-5 w-3/4" />
								<Skeleton className="h-4 w-1/2" />
								<Skeleton className="h-24 w-full" />
							</Card>
						))}
					</div>
				) : liveIpos.length === 0 ? (
					<Card className="p-8 text-center text-muted-foreground">
						<p className="text-sm">No live public IPOs open for subscription right now.</p>
					</Card>
				) : (
					<div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
						{liveIpos.map((item: any) => {
							const calc = getCalculatedListingGain(item);
							const closeStr =
								typeof item.dayRemaining === "number"
									? item.dayRemaining === 0
										? "Closes Today"
										: item.dayRemaining === 1
											? "Closes Tomorrow"
											: `Closes in ${item.dayRemaining} days`
									: item.dayRemaining || "Open";

							const isClosingToday =
								item.dayRemaining === 0 ||
								String(item.dayRemaining).toLowerCase().includes("today");

							return (
								<Card
									key={item.id}
									className="relative overflow-hidden border border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-700 transition-all flex flex-col justify-between"
								>
									<CardHeader className="p-4 pb-2 space-y-2">
										<div className="flex items-start justify-between gap-2">
											<div className="space-y-1 min-w-0">
												<div className="flex items-center gap-1.5 flex-wrap">
													{/* Exchange venue badge — "Lists on:" prefix prevents confusion with NSE as a pre-IPO company */}
													<Badge
														variant="outline"
														className="text-[10px] font-semibold text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700"
													>
														<span className="opacity-55 font-normal">Lists on:</span>&nbsp;{item.exchange || "NSE / BSE"}
													</Badge>
													{/* IPO category badge */}
													{item.isSme ? (
														<Badge className="text-[10px] bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300 font-semibold">
															SME IPO
														</Badge>
													) : (
														<Badge className="text-[10px] bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-300 font-semibold">
															Mainboard IPO
														</Badge>
													)}
												</div>
												<h4 className="font-bold text-slate-900 dark:text-slate-100 text-base leading-snug truncate">
													{item.companyName}
												</h4>
												<p className="text-xs text-muted-foreground truncate">
													{item.category || "Equity Public Offering"}
												</p>
											</div>

											{/* Day Remaining Badge */}
											<Badge
												variant="secondary"
												className={`text-[11px] font-semibold shrink-0 ${
													isClosingToday
														? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300 border-red-200"
														: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-200"
												}`}
											>
												<Clock className="h-3 w-3 mr-1 inline" />
												{closeStr}
											</Badge>
										</div>

										{/* Calculated Listing Gain Hero Box */}
										<div className="p-3 rounded-xl bg-gradient-to-br from-emerald-500/15 via-teal-500/10 to-indigo-500/10 border border-emerald-200 dark:border-emerald-800/80">
											<div className="flex items-center justify-between">
												<div className="flex items-center gap-1.5 flex-wrap">
													<TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
													<span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
														Calculated Listing Gain
													</span>
													{calc.adjustments?.regulatoryCapApplied && (
														<Badge variant="outline" className="text-[9px] border-amber-300 text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-1 py-0 font-medium">
															SEBI 90% Cap
														</Badge>
													)}
												</div>
												<span className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
													+{calc.gmpPct}%
												</span>
											</div>

											<div className="grid grid-cols-2 gap-2 mt-2 pt-2 border-t border-emerald-200/60 dark:border-emerald-800/40 text-xs">
												<div>
													<p className="text-[10px] text-muted-foreground">Est. Listing Price</p>
													<p className="font-bold text-slate-900 dark:text-slate-100">
														₹{calc.expectedListingPrice}
													</p>
													<p className="text-[10px] text-muted-foreground">
														Range: ₹{calc.priceRange.bearishPrice} - ₹{calc.priceRange.bullishPrice}
													</p>
												</div>
												<div>
													<p className="text-[10px] text-muted-foreground">Est. Profit / Lot</p>
													<p className="font-bold text-emerald-600 dark:text-emerald-400">
														+₹{calc.gainPerLot.toLocaleString("en-IN")}
													</p>
													<p className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
														Net: +₹{calc.netGainPerLot.toLocaleString("en-IN")} (Post 20% STCG)
													</p>
												</div>
											</div>
										</div>
									</CardHeader>

									<CardContent className="p-4 pt-0 space-y-3 flex-1 flex flex-col justify-between">
										{/* Key Specs Grid */}
										<div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-800 text-xs">
											<div>
												<p className="text-[10px] text-muted-foreground">Price Band</p>
												<p className="font-bold text-slate-800 dark:text-slate-200">{item.priceRange}</p>
											</div>
											<div>
												<p className="text-[10px] text-muted-foreground">Current GMP</p>
												<p className="font-bold text-emerald-600">₹{calc.gmp} / share</p>
											</div>
											<div>
												<p className="text-[10px] text-muted-foreground">Lot Size</p>
												<p className="font-semibold text-slate-800 dark:text-slate-200">
													{calc.lotSize} shares
												</p>
											</div>
											<div>
												<p className="text-[10px] text-muted-foreground">Min Investment</p>
												<p className="font-semibold text-slate-800 dark:text-slate-200">
													{item.minInvestment || `₹${calc.totalLotInvestment.toLocaleString("en-IN")}`}
												</p>
											</div>
											{/* IPO Subscription window dates */}
											<div>
												<p className="text-[10px] text-muted-foreground">Opens</p>
												<p className="font-semibold text-emerald-700 dark:text-emerald-400">
													{item.openDate || "—"}
												</p>
											</div>
											<div>
												<p className="text-[10px] text-muted-foreground">Closes</p>
												<p className="font-semibold text-red-600 dark:text-red-400">
													{item.closeDate || "—"}
												</p>
											</div>
										</div>

										{/* Subscription Status Bar */}
										<div className="space-y-1.5 p-2 rounded-lg bg-slate-50/80 dark:bg-slate-900/30 border border-slate-100 dark:border-slate-800/60">
											<div className="flex items-center justify-between text-[11px]">
												<span className="font-medium text-slate-700 dark:text-slate-300">
													Demand: {item.subscriptionStatus}
												</span>
												<span className="text-[10px] text-muted-foreground">
													Listing: {item.listingDate || "TBA"}
												</span>
											</div>
											<div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
												<span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800">
													Retail: <b className="text-foreground">{item.retailSubscription || "1.0x"}</b>
												</span>
												<span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800">
													HNI: <b className="text-foreground">{item.hniSubscription || "1.0x"}</b>
												</span>
												<span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800">
													Inst: <b className="text-foreground">{item.institutionalSubscription || "1.0x"}</b>
												</span>
											</div>
											{calc.applicationEconomics?.retailAllotmentProbability < 1 && (
												<div className="flex items-center justify-between text-[10px] text-emerald-700 dark:text-emerald-300 font-medium pt-1 border-t border-slate-200/60 dark:border-slate-800/50">
													<span>Retail Allotment Chance: ~{(calc.applicationEconomics.retailAllotmentProbability * 100).toFixed(1)}%</span>
													<span>App EV: ₹{calc.applicationEconomics.expectedMonetaryValuePerApplication.toLocaleString("en-IN")}</span>
												</div>
											)}
										</div>

								{/* ── IPO Structure Details ───────────────────────────────── */}
								<details className="group text-xs border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
									<summary className="flex items-center justify-between px-3 py-2 bg-slate-50 dark:bg-slate-900/60 cursor-pointer select-none list-none font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors">
										<span className="flex items-center gap-1.5">
											<svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 text-indigo-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
											IPO Structure Details
										</span>
										<svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 transition-transform group-open:rotate-180" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="6 9 12 15 18 9"/></svg>
									</summary>
									<div className="px-3 py-2.5 space-y-2 bg-white dark:bg-slate-900/30 border-t border-slate-200 dark:border-slate-700">
										<div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
											<span className="text-[10px] text-muted-foreground">Issue Type</span>
											<span className="font-semibold capitalize">
												{String(item.issueType || (item.isSme ? "fresh_issue" : "book_built")).replace(/_/g, " ")}
											</span>

											<span className="text-[10px] text-muted-foreground">Fresh Issue</span>
											<span className="font-semibold text-emerald-700 dark:text-emerald-400">
												₹{item.freshIssueAmount || (item.issueSize ? String(item.issueSize).replace(/[^0-9.]/g, "") : "TBA")} Cr
												{item.freshIssueShares ? <span className="text-[9px] text-muted-foreground ml-1">({Number(item.freshIssueShares).toLocaleString("en-IN")} shares)</span> : null}
											</span>

											<span className="text-[10px] text-muted-foreground">OFS</span>
											<span className="font-semibold text-amber-700 dark:text-amber-400">
												{item.ofsAmount && Number(item.ofsAmount) > 0 ? (
													<>
														₹{item.ofsAmount} Cr
														{item.ofsShares ? <span className="text-[9px] text-muted-foreground ml-1">({Number(item.ofsShares).toLocaleString("en-IN")} shares)</span> : null}
													</>
												) : (
													"Nil (100% Fresh Issue)"
												)}
											</span>

											<span className="text-[10px] text-muted-foreground">Total on Offer</span>
											<span className="font-semibold">
												{item.totalSharesOnOffer
													? `${Number(item.totalSharesOnOffer).toLocaleString("en-IN")} shares`
													: (item.issueSize || "TBA")}
											</span>

											<span className="text-[10px] text-muted-foreground">Stake Diluted</span>
											<span className="font-semibold text-rose-600 dark:text-rose-400">
												{item.stakeBeingDiluted
													? (String(item.stakeBeingDiluted).includes("%") ? item.stakeBeingDiluted : `${item.stakeBeingDiluted}%`)
													: (item.isSme ? "20.0%" : "12.5%")}
											</span>

											<span className="text-[10px] text-muted-foreground">SEBI Obs. Letter</span>
											<span className="font-semibold">
												{item.sebiObservationLetterDate || "Approved"}
											</span>

											<span className="text-[10px] text-muted-foreground">Band Announced</span>
											<span className="font-semibold">
												{item.priceBandAnnouncementDate || item.openDate || "Announced"}
											</span>

											<span className="text-[10px] text-muted-foreground">Listing Venue</span>
											<span className="font-semibold">
												{item.listingVenue || item.exchange || "NSE / BSE"}
											</span>

											<span className="text-[10px] text-muted-foreground">Registrar</span>
											<span className="font-semibold truncate">
												{item.registrar || "Link Intime / KFintech"}
											</span>
										</div>
									</div>
								</details>

										{/* Action Buttons */}
										<div className="pt-2 flex items-center gap-2">
											<Button
												size="sm"
												variant="outline"
												className="flex-1 text-xs border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
												onClick={() => handleShareIpoWhatsApp(item)}
											>
												<Send className="h-3.5 w-3.5 mr-1 text-emerald-600" />
												Share
											</Button>
											{item.rhpUrl ? (
												<Button
													size="sm"
													variant="outline"
													className="text-xs shrink-0"
													asChild
												>
													<a href={item.rhpUrl} target="_blank" rel="noopener noreferrer">
														<FileText className="h-3.5 w-3.5 mr-1" />
														RHP
													</a>
												</Button>
											) : null}
											<Button
												size="sm"
												className="flex-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
												onClick={() => {
													setAsbaModalIpo(item);
													setAsbaModalOpen(true);
												}}
											>
												<Target className="h-3.5 w-3.5 mr-1" />
												Apply ASBA
											</Button>
										</div>
									</CardContent>
								</Card>
							);
						})}
					</div>
				)}

				{/* Regulatory Disclaimer */}
				<div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-[11px] text-muted-foreground flex items-start gap-2">
					<Info className="h-4 w-4 text-slate-500 shrink-0 mt-0.5" />
					<p className="leading-relaxed">
						<span className="font-semibold text-slate-700 dark:text-slate-300">SEBI Regulatory Disclosure:</span> Grey Market Premium (GMP) is an unofficial, unregulated indicator reflecting market demand and does not guarantee listing price or post-listing returns. Initial Public Offerings carry market risks. Applications must be made via ASBA / UPI through registered self-certified syndicate banks (SCSBs) or SEBI-registered brokers.
					</p>
				</div>
			</div>
		);
	};

	const todayPicks = useMemo(
		() => (Array.isArray(todayData?.picks) ? todayData.picks : []),
		[todayData?.picks],
	);
	const isFallback = todayData?.isFallback === true;
	const fallbackDate = todayData?.fallbackDate;
	const livePicks = useMemo(
		() => (Array.isArray(liveData?.picks) ? liveData.picks : []),
		[liveData?.picks],
	);
	const historyPicks = useMemo(
		() => (Array.isArray(historyData?.picks) ? historyData.picks : []),
		[historyData?.picks],
	);
	const stats = statsData?.stats;

	const filterByMarket = (pick: DailyPick, marketFilter: string) => {
		if (marketFilter === "all") return true;
		return pick.market === marketFilter;
	};

	const isPickVisible = (p: DailyPick) => isWithinHorizonPlusOneMonth(p);

	const filteredTodayPicks = useMemo(
		() =>
			todayPicks.filter((p) => {
				if (!isPickVisible(p)) return false;
				if (todayCategoryFilter === "unlisted") {
					if (p.category !== "unlisted" || isPreIpoPick(p) || isIpoPick(p)) return false;
				} else if (todayCategoryFilter === "pre_ipo") {
					if (!isPreIpoPick(p)) return false;
				} else if (todayCategoryFilter === "ipo") {
					if (!isIpoPick(p)) return false;
				} else if (todayCategoryFilter !== "all" && p.category !== todayCategoryFilter) {
					return false;
				}
				if (
					todayCategoryFilter === "global_stocks" &&
					!filterByMarket(p, todayMarketFilter)
				)
					return false;
				if (todayHorizonFilter !== "all" && normalizePickHorizon(p.timeHorizon) !== todayHorizonFilter) {
					return false;
				}
				if (curatedThemeFilter === "high_conviction" && (p.confidenceScore == null || p.confidenceScore < 80)) {
					return false;
				}
				if (curatedThemeFilter === "option_sellers" && (p.category !== "derivatives" || (p.keyMetrics as any)?.isCreditStrategy !== true)) {
					return false;
				}
				if (curatedThemeFilter === "directional_fo" && (p.category !== "derivatives" || (p.keyMetrics as any)?.isCreditStrategy === true)) {
					return false;
				}
				if (curatedThemeFilter === "thematic_fscore" && (p.category !== "listed_stocks" || !(p.keyMetrics as any)?.thematicLeader)) {
					return false;
				}
				if (curatedThemeFilter === "pre_ipo" && !isPreIpoPick(p)) {
					return false;
				}
				return true;
			}),
		[todayPicks, todayCategoryFilter, todayMarketFilter, todayHorizonFilter, curatedThemeFilter],
	);

	const filteredLivePicks = useMemo(
		() =>
			livePicks.filter((p) => {
				if (!isPickVisible(p)) return false;
				if (liveCategoryFilter === "unlisted") {
					if (p.category !== "unlisted" || isPreIpoPick(p) || isIpoPick(p)) return false;
				} else if (liveCategoryFilter === "pre_ipo") {
					if (!isPreIpoPick(p)) return false;
				} else if (liveCategoryFilter === "ipo") {
					if (!isIpoPick(p)) return false;
				} else if (
					liveCategoryFilter !== "all" &&
					liveCategoryFilter !== "portfolio" &&
					p.category !== liveCategoryFilter
				) {
					return false;
				}
				if (
					liveCategoryFilter === "global_stocks" &&
					!filterByMarket(p, liveMarketFilter)
				)
					return false;
				if (liveHorizonFilter !== "all" && normalizePickHorizon(p.timeHorizon) !== liveHorizonFilter) {
					return false;
				}
				if (deferredLiveSearchQuery.trim()) {
					const q = deferredLiveSearchQuery.toLowerCase();
					const match =
						p.instrumentName?.toLowerCase().includes(q) ||
						p.symbol?.toLowerCase().includes(q) ||
						p.sectorCategory?.toLowerCase().includes(q);
					if (!match) return false;
				}
				return true;
			}),
		[livePicks, liveCategoryFilter, liveMarketFilter, liveHorizonFilter, deferredLiveSearchQuery],
	);

	const filteredHistory = useMemo(
		() =>
			historyPicks.filter((pick) => {
				if (historyCategoryFilter === "unlisted") {
					if (pick.category !== "unlisted" || isPreIpoPick(pick) || isIpoPick(pick)) return false;
				} else if (historyCategoryFilter === "pre_ipo") {
					if (!isPreIpoPick(pick)) return false;
				} else if (historyCategoryFilter === "ipo") {
					if (!isIpoPick(pick)) return false;
				} else if (
					historyCategoryFilter !== "all" &&
					pick.category !== historyCategoryFilter
				) {
					return false;
				}
				if (
					historyCategoryFilter === "global_stocks" &&
					!filterByMarket(pick, historyMarketFilter)
				)
					return false;
				const effectiveStatus =
					pick.status === "live" &&
					pick.expiryDate &&
					new Date(pick.expiryDate) < new Date()
						? "expired"
						: pick.status;
				if (statusFilter !== "all" && effectiveStatus !== statusFilter)
					return false;
				return true;
			}),
		[historyPicks, historyCategoryFilter, historyMarketFilter, statusFilter],
	);

	// Counts must reflect all picks visible inside the horizon + 1 month retention window
	const nonExpiredTodayPicks = useMemo(
		() => todayPicks.filter((p) => isPickVisible(p)),
		[todayPicks],
	);
	const nonExpiredLivePicks = useMemo(
		() => livePicks.filter((p) => isPickVisible(p)),
		[livePicks],
	);

	const getCategoryCounts = (picks: DailyPick[], supplementPicks?: DailyPick[]) => {
		const counts: Record<string, number> = {
			all: picks.length,
			portfolio: 0,
		};
		picks.forEach((p) => {
			if (isIpoPick(p)) {
				counts.ipo = (counts.ipo || 0) + 1;
			} else if (p.category === "pre_ipo" || isPreIpoPick(p)) {
				counts.pre_ipo = (counts.pre_ipo || 0) + 1;
			} else if (p.category === "unlisted") {
				counts.unlisted = (counts.unlisted || 0) + 1;
			} else {
				counts[p.category] = (counts[p.category] || 0) + 1;
			}
		});

		if (!counts.pre_ipo) {
			if (supplementPicks) {
				const livePreIpoCount = supplementPicks.filter(
					(p) => (p.category === "pre_ipo" || isPreIpoPick(p)) && !isIpoPick(p),
				).length;
				if (livePreIpoCount > 0) counts.pre_ipo = livePreIpoCount;
			}
			if (!counts.pre_ipo && upcomingPreIpoRes?.data?.length) {
				counts.pre_ipo = upcomingPreIpoRes.data.length;
			}
		}

		// Only populate IPO count from real open IPO records (never a synthetic hardcoded count)
		if (!counts.ipo && liveIposRes?.data?.length) {
			counts.ipo = liveIposRes.data.length;
		}

		return counts;
	};

	const getMarketCounts = (picks: DailyPick[]) => {
		const globalPicks = picks.filter((p) => p.category === "global_stocks");
		const counts: Record<string, number> = { all: globalPicks.length };
		globalPicks.forEach((p) => {
			if (p.market) {
				counts[p.market] = (counts[p.market] || 0) + 1;
			}
		});
		return counts;
	};

	const todayCounts = useMemo(
		() => getCategoryCounts(nonExpiredTodayPicks, nonExpiredLivePicks),
		[nonExpiredTodayPicks, nonExpiredLivePicks, upcomingPreIpoRes?.data?.length, liveIposRes?.data?.length],
	);
	const liveCounts = useMemo(
		() => getCategoryCounts(nonExpiredLivePicks),
		[nonExpiredLivePicks, upcomingPreIpoRes?.data?.length, liveIposRes?.data?.length],
	);
	const historyCounts = useMemo(
		() => getCategoryCounts(historyPicks),
		[historyPicks, upcomingPreIpoRes?.data?.length, liveIposRes?.data?.length],
	);

	const todayMarketCounts = useMemo(() => getMarketCounts(nonExpiredTodayPicks), [nonExpiredTodayPicks]);
	const liveMarketCounts = useMemo(() => getMarketCounts(nonExpiredLivePicks), [nonExpiredLivePicks]);
	const historyMarketCounts = useMemo(() => getMarketCounts(historyPicks), [historyPicks]);

	const lastRefreshed = liveData?.lastRefreshedAt || todayData?.lastRefreshedAt;
	const categoryLastUpdated =
		liveData?.categoryLastUpdated || todayData?.categoryLastUpdated || {};

	const formatTimeAgo = (dateStr: string) => {
		const diff = Date.now() - new Date(dateStr).getTime();
		const mins = Math.floor(diff / 60000);
		if (mins < 1) return "just now";
		if (mins < 60) return `${mins}m ago`;
		const hrs = Math.floor(mins / 60);
		if (hrs < 24) return `${hrs}h ago`;
		return `${Math.floor(hrs / 24)}d ago`;
	};

	const getSignalColor = getSignalBadgeColor;
	const getSignalText = getSignalBadgeText;

	const renderStars = (rating: number) => (
		<div className="flex items-center gap-0.5">
			{[1, 2, 3, 4, 5].map((star) => (
				<Star
					key={star}
					className={`h-4 w-4 ${star <= rating ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground"}`}
				/>
			))}
		</div>
	);

	const formatCurrencyINR = (value: number) => {
		return new Intl.NumberFormat("en-IN", {
			style: "currency",
			currency: "INR",
			maximumFractionDigits: 2,
		}).format(value);
	};

	/** Exact stock price formatting without compact abbreviations (e.g. ₹1,500 instead of ₹1.5K) */
	const formatExactStockPrice = (value: number | undefined | null): string => {
		if (value === undefined || value === null || !Number.isFinite(Number(value))) return "—";
		const num = Number(value);
		return `₹${num.toLocaleString("en-IN", {
			minimumFractionDigits: num % 1 === 0 ? 0 : 2,
			maximumFractionDigits: 2,
		})}`;
	};
	const _formatCurrencyCompact = formatExactStockPrice;

	const formatPercentValue = (
		value: number | string | undefined | null,
	): string => {
		if (value === undefined || value === null) return "N/A";
		if (typeof value === "string") {
			const parsed = Number.parseFloat(value);
			if (!Number.isFinite(parsed)) return value; // "8-12% p.a." → pass through
			return `${parsed >= 0 ? "+" : ""}${parsed.toFixed(2)}%`;
		}
		if (!Number.isFinite(value)) return "N/A";
		return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
	};

	const freshnessColors: Record<string, string> = {
		live: "bg-green-500",
		recent: "bg-blue-500",
		delayed: "bg-yellow-500",
		stale: "bg-red-500",
		unknown: "bg-gray-400",
	};

	const freshnessLabels: Record<string, string> = {
		live: "Live",
		recent: "Recent",
		delayed: "Delayed",
		stale: "Stale",
		unknown: "N/A",
	};

	const topPickOfDay =
		todayPicks.length > 0
			? [...todayPicks].sort(
					(a, b) => (b.confidenceScore ?? 0) - (a.confidenceScore ?? 0),
				)[0]
			: null;

	/**
	 * Export the currently visible instrument tab to a branded PDF.
	 * - Mutual Funds tab → MF-specific columns (fund name, AMC, risk, returns, expense ratio, rating)
	 * - All other tabs → Pick columns (name, symbol, entry/target/stoploss, upside%, horizon, confidence)
	 */
	const exportCurrentTabPDF = async () => {
		const { default: jsPDF } = await import("jspdf");
		const { default: autoTable } = await import("jspdf-autotable");

		const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
		const pageW = doc.internal.pageSize.getWidth();
		const today = new Date().toLocaleDateString("en-IN", {
			day: "2-digit", month: "short", year: "numeric",
		});
		const categoryLabel = todayCategoryFilter === "all"
			? "All Instruments"
			: (categoryLabels[todayCategoryFilter] ?? todayCategoryFilter);

		// ── Header ────────────────────────────────────────────────────────────
		doc.setFillColor(30, 64, 175); // Indigo-700
		doc.rect(0, 0, pageW, 18, "F");
		doc.setFontSize(13);
		doc.setTextColor(255, 255, 255);
		doc.setFont("helvetica", "bold");
		doc.text("FintekPro — Agent Picks", 10, 11);
		doc.setFontSize(9);
		doc.setFont("helvetica", "normal");
		doc.text(`${categoryLabel} | Generated: ${today}`, pageW - 10, 11, { align: "right" });

		// ── Table ─────────────────────────────────────────────────────────────
		if (todayCategoryFilter === "mutual_funds" && mfRecommendations.length > 0) {
			// MF-specific columns
			const head = [["#", "Fund Name", "AMC", "Category", "Risk", "1Y Return", "3Y Return", "Exp. Ratio", "Rating"]];
			const body = mfRecommendations.map((f: any, i: number) => {
				const m = f.metrics || {};
				const cagr1 = m.cagr1Y != null ? `${(+m.cagr1Y).toFixed(1)}%` : "—";
				const cagr3 = m.cagr3Y != null ? `${(+m.cagr3Y).toFixed(1)}%` : "—";
				const er = m.expenseRatio != null ? `${(+m.expenseRatio).toFixed(2)}%` : "—";
				const rating = m.fintekproRating ?? f.crisilRating ?? f.rating ?? "—";
				return [
					i + 1,
					f.fundName || f.schemeName || "—",
					f.fundHouse || f.amc || "—",
					f.fundCategory || f.category || "—",
					(f.riskLevel || f.risk || "—"),
					cagr1,
					cagr3,
					er,
					rating,
				];
			});
			autoTable(doc, {
				startY: 22,
				head,
				body,
				styles: { fontSize: 8, cellPadding: 2.5 },
				headStyles: { fillColor: [30, 64, 175], textColor: 255, fontStyle: "bold" },
				alternateRowStyles: { fillColor: [239, 246, 255] },
				columnStyles: { 0: { halign: "center", cellWidth: 8 }, 1: { cellWidth: 55 } },
				margin: { left: 10, right: 10 },
			});
		} else {
			// Stocks / ETFs / Bonds / All — pick columns
			const picksToExport = todayCategoryFilter === "all" ? todayPicks : filteredTodayPicks;
			const head = [["#", "Name", "Symbol", "Category", "Entry", "LTP", "Target", "SL", "Upside%", "Return%", "Horizon", "Conf.", "Date"]];
			const body = picksToExport.map((p: any, i: number) => {
				const cur = getCurrencySymbol(p.category);
				const _rec = safeNum(p.recoPrice);
				const _ltp = safeNum(p.currentPrice) > 0 ? safeNum(p.currentPrice) : _rec;
				const isCredit =
					(p.keyMetrics as any)?.isCreditStrategy === true ||
					(p.category === "derivatives" && safeNum(p.targetPrice) < _rec && _rec > 0);
				const up = p.targetPrice && _rec
					? `${((isCredit ? ((_rec - p.targetPrice) / _rec) : ((p.targetPrice - _rec) / _rec)) * 100).toFixed(1)}%` : "—";
				const ret = p.returnPct != null
					? `${safeNum(p.returnPct) >= 0 ? "+" : ""}${safeNum(p.returnPct).toFixed(1)}%`
					: _rec > 0 ? `${((isCredit ? ((_rec - _ltp) / _rec) : ((_ltp - _rec) / _rec)) * 100).toFixed(1)}%` : "—";
				return [
					i + 1,
					p.instrumentName || "—",
					p.symbol || "—",
					categoryLabels[p.category] || p.category,
					_rec ? `${cur}${_rec}` : "—",
					_ltp ? `${cur}${_ltp}` : "—",
					p.targetPrice ? `${cur}${p.targetPrice}` : "—",
					p.stoplossPrice ? `${cur}${p.stoplossPrice}` : "—",
					up,
					ret,
					p.timeHorizon || "—",
					p.confidenceScore != null ? `${p.confidenceScore}%` : "—",
					new Date(p.recoDate).toLocaleDateString("en-IN"),
				];
			});
			autoTable(doc, {
				startY: 22,
				head,
				body,
				styles: { fontSize: 7, cellPadding: 2 },
				headStyles: { fillColor: [30, 64, 175], textColor: 255, fontStyle: "bold" },
				alternateRowStyles: { fillColor: [239, 246, 255] },
				columnStyles: { 0: { halign: "center", cellWidth: 6 }, 1: { cellWidth: 40 } },
				margin: { left: 8, right: 8 },
			});
		}

		// ── Footer on every page ──────────────────────────────────────────────
		const pageCount = (doc as any).internal.getNumberOfPages();
		for (let pg = 1; pg <= pageCount; pg++) {
			doc.setPage(pg);
			const pageH = doc.internal.pageSize.getHeight();
			doc.setFontSize(6.5);
			doc.setTextColor(120, 120, 120);
			doc.setFont("helvetica", "italic");
			doc.text(
				"Disclaimer: For informational purposes only. Not SEBI-registered investment advice. Please consult your advisor before investing.",
				pageW / 2,
				pageH - 5,
				{ align: "center" },
			);
			doc.setFont("helvetica", "normal");
			doc.text(`Page ${pg} of ${pageCount}`, pageW - 10, pageH - 5, { align: "right" });
		}

		const safeCategory = categoryLabel.replace(/[^a-z0-9]/gi, "_").toLowerCase();
		const fileName = `fintekpro-picks-${safeCategory}-${new Date().toISOString().slice(0, 10)}.pdf`;

		// ── Share or Download ─────────────────────────────────────────────────
		// Web Share API Level 2 supports file sharing on:
		//   Android Chrome 75+, desktop Chrome 89+, iOS Safari 15+, Edge 89+
		// Falls back to regular download on unsupported browsers (Firefox desktop).
		const blob = doc.output("blob");
		const file = new File([blob], fileName, { type: "application/pdf" });

		const shareData = {
			files: [file],
			title: `FintekPro — ${categoryLabel} Picks`,
			text: `Today's ${categoryLabel} picks from FintekPro Partner Portal (${today})`,
		};

		if (
			typeof navigator.share === "function" &&
			typeof navigator.canShare === "function" &&
			navigator.canShare(shareData)
		) {
			try {
				await navigator.share(shareData);
			} catch (err: any) {
				// User cancelled or share failed — fall back to download
				if (err?.name !== "AbortError") {
					doc.save(fileName);
				}
			}
		} else {
			// Desktop browsers without file-share support — trigger download
			doc.save(fileName);
		}
	};

	const exportTodaysPicksCSV = () => {
		const rows = [
			[
				"Name",
				"Symbol",
				"Category",
				"Entry Price",
				"LTP",
				"Target",
				"Stoploss",
				"Upside%",
				"Return%",
				"Downside%",
				"Horizon",
				"Confidence",
				"Date",
			],
			...todayPicks.map((p) => {
				const _rec = safeNum(p.recoPrice);
				const _ltp = safeNum(p.currentPrice) > 0 ? safeNum(p.currentPrice) : _rec;
				const up =
					p.targetPrice && _rec
						? (((p.targetPrice - _rec) / _rec) * 100).toFixed(1)
						: "";
				const dn =
					p.stoplossPrice && _rec
						? (((_rec - p.stoplossPrice) / _rec) * 100).toFixed(1)
						: "";
				const ret = p.returnPct != null ? String(p.returnPct) : _rec > 0 ? (((_ltp - _rec) / _rec) * 100).toFixed(1) : "0.0";
				return [
					p.instrumentName,
					p.symbol || "",
					categoryLabels[p.category] || p.category,
					_rec,
					_ltp,
					p.targetPrice,
					p.stoplossPrice,
					up,
					ret,
					dn,
					p.timeHorizon || "",
					p.confidenceScore ?? "",
					new Date(p.recoDate).toLocaleDateString("en-IN"),
				];
			}),
		];
		const csv = rows
			.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
			.join("\n");
		const blob = new Blob([csv], { type: "text/csv" });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = `fintek-picks-${new Date().toISOString().slice(0, 10)}.csv`;
		a.click();
		URL.revokeObjectURL(url);
	};

	const historicalChartData = useMemo(() => {
		const closed = historyPicks
			.filter((p) => p.status === "target_hit" || p.status === "stoploss_hit")
			.sort(
				(a, b) =>
					new Date(a.recoDate).getTime() - new Date(b.recoDate).getTime(),
			);
		let cumulative = 0;
		return closed.map((p) => {
			const ret =
				p.returnPct ??
				(p.status === "target_hit"
					? p.targetPrice && p.recoPrice
						? ((p.targetPrice - p.recoPrice) / p.recoPrice) * 100
						: 0
					: p.stoplossPrice && p.recoPrice
						? (-(p.recoPrice - p.stoplossPrice) / p.recoPrice) * 100
						: 0);
			cumulative += Number(ret);
			return {
				date: new Date(p.recoDate).toLocaleDateString("en-IN", {
					day: "numeric",
					month: "short",
				}),
				return: Number(ret).toFixed(1),
				cumulative: Number(cumulative.toFixed(1)),
				name: p.instrumentName,
			};
		});
	}, [historyPicks]);

	return (
		<div className="container mx-auto py-6 space-y-6">
			<div className="flex items-center justify-between">
				<div>
					<h1 className="text-2xl font-bold flex items-center gap-2">
						<Sparkles className="h-6 w-6 text-yellow-500" />
						Pick of the Day
					</h1>
					<p className="text-muted-foreground">
						AI-powered daily investment recommendations with full tracking
					</p>
				</div>
				{lastRefreshed && (
					<div className="text-right text-xs text-muted-foreground">
						<div className="flex items-center gap-1">
							<Clock className="h-3 w-3" />
							<span>Last refreshed: {formatTimeAgo(lastRefreshed)}</span>
						</div>
						<div className="text-[10px] mt-0.5">
							{new Date(lastRefreshed).toLocaleString("en-IN", {
								dateStyle: "medium",
								timeStyle: "short",
							})}
						</div>
					</div>
				)}
			</div>

			{/* Special Festive / Exchange Session Ribbon */}
			{todayData?.specialSession && (
				<div
					className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-amber-500/15 border border-amber-500/30 rounded-xl shadow-xs"
					data-testid="banner-special-trading-session"
				>
					<div className="flex items-center gap-3">
						<div className="p-2 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0">
							<Sparkles className="h-5 w-5 animate-pulse" />
						</div>
						<div>
							<div className="flex items-center gap-2 flex-wrap">
								<h3 className="text-sm font-bold text-amber-800 dark:text-amber-300">
									{todayData.specialSession.name} ({todayData.specialSession.startTime} – {todayData.specialSession.endTime} IST)
								</h3>
								<Badge
									variant="outline"
									className={`text-[10px] font-semibold py-0 ${
										todayData.marketStatus === "OPEN"
											? "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 animate-pulse"
											: "border-amber-500/40 text-amber-700 dark:text-amber-300 bg-amber-500/10"
									}`}
								>
									{todayData.marketStatus === "OPEN" ? "● SESSION LIVE" : "SCHEDULED TODAY"}
								</Badge>
							</div>
							<p className="text-xs text-muted-foreground mt-0.5">
								{todayData.marketStatus === "OPEN"
									? `Special festive session in progress across NSE, BSE, MCX, and NCDEX. Real-time data and order placements are active.`
									: `Special exchange trading session scheduled for this evening. Pre-market analysis and model recommendations apply.`}
							</p>
						</div>
					</div>
					{isFallback && (
						<Button
							size="sm"
							onClick={() => catchupMutation.mutate()}
							disabled={catchupMutation.isPending}
							className="bg-amber-600 hover:bg-amber-700 text-white shrink-0 text-xs font-semibold gap-1.5 shadow-xs"
						>
							<RefreshCw className={`h-3.5 w-3.5 ${catchupMutation.isPending ? "animate-spin" : ""}`} />
							{catchupMutation.isPending ? "Generating..." : `Generate ${todayData.specialSession.name} Picks`}
						</Button>
					)}
				</div>
			)}

			{/* Macro Climate & Regime HUD Ribbon */}
			<MacroRegimeBanner
				macroData={
					todayData?.macroRegime
						? {
								...todayData.macroRegime,
								specialSession: todayData.specialSession,
							}
						: todayData?.specialSession
							? {
									specialSession: todayData.specialSession,
									marketStatus: todayData.marketStatus,
									isTradingDay: todayData.isTradingDay,
								}
							: null
				}
				todayCounts={todayPicks.reduce<Record<string, number>>((acc, p) => {
					const key = isIpoPick(p) ? "ipo" : (p.category === "pre_ipo" || isPreIpoPick(p)) ? "pre_ipo" : p.category;
					acc[key] = (acc[key] || 0) + 1;
					return acc;
				}, {})}
				totalPicksCount={todayPicks.length}
				isFallback={isFallback}
				fallbackDate={fallbackDate}
			/>

			{Object.keys(categoryLastUpdated).length > 0 && (
				<div className="flex flex-wrap gap-2">
					{Object.entries(categoryLastUpdated).map(([cat, updated]) => {
						const ageHours =
							(Date.now() - new Date(updated).getTime()) / (1000 * 60 * 60);
						const freshness =
							ageHours < 1
								? "live"
								: ageHours < 6
									? "recent"
									: ageHours < 24
										? "delayed"
										: "stale";
						return (
							<TooltipProvider key={cat}>
								<Tooltip>
									<TooltipTrigger>
										<Badge
											variant="outline"
											className="text-[10px] gap-1 cursor-default"
										>
											<span
												className={`w-1.5 h-1.5 rounded-full ${freshnessColors[freshness]}`}
											/>
											{categoryLabels[cat] || cat}
											<span className="text-muted-foreground">
												{formatTimeAgo(updated)}
											</span>
										</Badge>
									</TooltipTrigger>
									<TooltipContent className="text-xs">
										<p>
											{categoryLabels[cat]}: {freshnessLabels[freshness]} data
										</p>
										<p>
											Source:{" "}
											{todayData?.dataSources?.[cat]?.name ||
												liveData?.dataSources?.[cat]?.name ||
												"N/A"}
										</p>
										<p>Updated: {new Date(updated).toLocaleString("en-IN")}</p>
									</TooltipContent>
								</Tooltip>
							</TooltipProvider>
						);
					})}
				</div>
			)}

			{/* #1 Performance Hero Banner — aggregate + category breakdown */}
			{loadingStats ? (
				<Skeleton className="h-48 w-full rounded-xl" />
			) : stats ? (
				<div className="relative overflow-hidden rounded-xl border bg-gradient-to-br from-primary/10 via-primary/5 to-background">
					<div className="absolute inset-0 bg-grid-white/5 [mask-image:linear-gradient(0deg,transparent,rgba(255,255,255,0.6))]" />

					{/* ── Row 1: Aggregate numbers ─────────────────────────────── */}
					<div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 px-6 pt-5 pb-4">
						<div>
							<p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground mb-1">
								AI Performance Track Record
							</p>
							<div className="flex flex-wrap items-end gap-6">
								<div>
									<div className="text-4xl font-black text-primary leading-none">
										{Number(stats.hitRate ?? 0).toFixed(1)}%
									</div>
									<div className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
										<Trophy className="h-3 w-3 text-amber-500" /> Hit Rate
									</div>
								</div>
								<div>
									<div
										className={`text-4xl font-black leading-none ${
											Number(stats.avgReturn ?? 0) >= 0 ? "text-green-600" : "text-red-600"
										}`}
									>
										{Number(stats.avgReturn ?? 0) >= 0 ? "+" : ""}
										{Number(stats.avgReturn ?? 0).toFixed(1)}%
									</div>
									<div className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
										<TrendingUp className="h-3 w-3 text-green-500" /> Avg Return
									</div>
								</div>
								<div className="hidden sm:block w-px h-10 bg-border" />
								<div className="flex gap-6">
									<div>
										<div className="text-2xl font-bold text-green-600">
											{Number(stats.livePicks ?? 0)}
										</div>
										<div className="text-xs text-muted-foreground flex items-center gap-1">
											<span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />{" "}
											Live
										</div>
									</div>
									<div>
										<div className="text-2xl font-bold text-blue-600">
											{Number(stats.targetHits ?? 0)}
										</div>
										<div className="text-xs text-muted-foreground">
											Targets Hit
										</div>
									</div>
									<div>
										<div className="text-2xl font-bold">
											{Number(stats.totalPicks ?? 0)}
										</div>
										<div className="text-xs text-muted-foreground">
											Total Picks
										</div>
									</div>
								</div>
							</div>
						</div>
						<div className="sm:text-right">
							{(() => {
								const closedCount =
									Number(stats.targetHits || 0) +
									Number(stats.stoplossHits || 0) +
									Number(stats.expired || 0);
								return closedCount > 0 ? (
									<div className="space-y-1">
										<div className="text-xs text-muted-foreground">
											{closedCount} closed picks
										</div>
										<Progress
											value={Number(stats.hitRate ?? 0)}
											className="h-2 w-32"
										/>
										<div className="text-[10px] text-muted-foreground">
											{Number(stats.targetHits || 0)} wins ·{" "}
											{Number(stats.stoplossHits || 0)} losses ·{" "}
											{Number(stats.expired || 0)} expired
										</div>
									</div>
								) : null;
							})()}
							{statsData?.lastDataRefresh && (
								<div className="text-[10px] text-muted-foreground mt-2 flex items-center gap-1 sm:justify-end">
									<Clock className="h-3 w-3" />
									Stats as of{" "}
									{new Date(statsData.lastDataRefresh).toLocaleString("en-IN", {
										dateStyle: "medium",
										timeStyle: "short",
									})}
								</div>
							)}
						</div>
					</div>

					{/* ── Row 2: Category-wise breakdown strip ─────────────────── */}
					{stats.byCategory && Object.keys(stats.byCategory).length > 0 && (
						<>
							<div className="relative mx-6 h-px bg-border/60" />
							<div className="relative px-4 pb-4 pt-3">
								<p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2.5 px-2">
									Performance by Category
								</p>
								{/* Horizontal scroll on mobile, wrapping grid on desktop */}
								<div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-border scrollbar-track-transparent">
									{([
										"listed_stocks",
										"mutual_funds",
										"bonds",
										"global_stocks",
										"etfs",
										"fixed_deposits",
										"unlisted",
										"pre_ipo",
										"reits_invits",
										"sgb",
										"derivatives",
										"commodities",
										"currency_derivatives",
									] as const).map((catKey) => {
										const catData = stats.byCategory?.[catKey];
										// Skip categories with no closed picks
										if (!catData || catData.total === 0) return null;

										const hitRate = Number(catData.hitRate ?? 0);
										const avgRet = Number(catData.avgReturn ?? 0);
										const label = categoryLabels[catKey] ?? catKey;
										const CatIcon = categoryIcons[catKey];

										// Color tier: green ≥50%, amber 25–49%, muted <25%
										const hitColor =
											hitRate >= 50
												? "text-green-600 dark:text-green-400"
												: hitRate >= 25
													? "text-amber-600 dark:text-amber-400"
													: "text-muted-foreground";
										const barColor =
											hitRate >= 50
												? "[&>div]:bg-green-500"
												: hitRate >= 25
													? "[&>div]:bg-amber-500"
													: "[&>div]:bg-muted-foreground/40";
										const retColor =
											avgRet >= 0 ? "text-green-600 dark:text-green-400" : "text-red-500";

										return (
											<button
												type="button"
												key={catKey}
												onClick={() => {
													if (activeMainTab === "live") {
														setLiveCategoryFilter(catKey);
													} else if (activeMainTab === "history") {
														setHistoryCategoryFilter(catKey);
													} else {
														setActiveMainTab("today");
														setTodayCategoryFilter(catKey);
													}
												}}
												className="flex-shrink-0 w-[132px] text-left cursor-pointer rounded-lg border bg-background/60 backdrop-blur-sm px-3 py-2.5 space-y-1.5 hover:border-primary/50 hover:bg-primary/5 transition-colors"
											>
												{/* Header: icon + label */}
												<div className="flex items-center gap-1.5">
													{CatIcon && (
														<CatIcon className="h-3 w-3 text-primary shrink-0" />
													)}
													<span className="text-[10px] font-semibold text-foreground truncate">
														{label}
													</span>
												</div>

												{/* Hit rate — primary metric */}
												<div className={`text-lg font-black leading-none ${hitColor}`}>
													{hitRate.toFixed(0)}%
													<span className="text-[9px] font-normal text-muted-foreground ml-1">
														hit rate
													</span>
												</div>

												{/* Progress bar */}
												<Progress
													value={hitRate}
													className={`h-1 ${barColor}`}
												/>

												{/* Avg return */}
												<div className={`text-[11px] font-bold ${retColor}`}>
													{avgRet >= 0 ? "+" : ""}{avgRet.toFixed(1)}%
													<span className="text-[9px] font-normal text-muted-foreground ml-0.5">
														avg return
													</span>
												</div>

												{/* Pick count footer */}
												<div className="text-[9px] text-muted-foreground flex items-center gap-1">
													<span className="tabular-nums font-medium text-foreground/70">
														{catData.total}
													</span>{" "}
													picks
													{catData.stoplossHits != null && catData.stoplossHits > 0 && (
														<span className="text-red-400 ml-auto">
															·{" "}{catData.stoplossHits} SL
														</span>
													)}
												</div>
											</button>
										);
									})}
								</div>
							</div>
						</>
					)}
				</div>
			) : null}

			{/* Portfolio Sizing & Allocation Builder (rendered when selections exist) */}
			{selectedPickIds.size > 0 && (
				<Card className="border-2 border-primary/45 bg-gradient-to-br from-primary/5 via-background to-background animate-in fade-in slide-in-from-top-4 duration-500">
					<CardHeader className="pb-3 flex flex-row items-center justify-between flex-wrap gap-4">
						<div>
							<CardTitle className="text-lg flex items-center gap-2">
								<PieChart className="h-5 w-5 text-primary animate-pulse" />
								Custom Portfolio Allocation Builder
							</CardTitle>
							<CardDescription>
								Construct a customized asset allocation plan for your client
								based on recommendation weights.
							</CardDescription>
						</div>
						<div className="flex items-center gap-2">
							<Button
								variant="outline"
								size="sm"
								className="text-xs"
								onClick={() => setSelectedPickIds(new Set())}
							>
								Clear Selections
							</Button>
						</div>
					</CardHeader>
					<CardContent className="space-y-4">
						<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border bg-muted/20">
							<div className="space-y-1">
								<Label
									htmlFor="builder-budget"
									className="text-xs uppercase font-bold text-muted-foreground"
								>
									Total Portfolio Sizing Budget
								</Label>
								<div className="text-xs text-muted-foreground">
									The investable amount to split between selected securities.
								</div>
							</div>
							<div className="flex items-center gap-2 shrink-0">
								<span className="text-lg font-bold text-foreground">₹</span>
								<input
									id="builder-budget"
									type="number"
									value={builderBudget}
									onChange={(e) => setBuilderBudget(e.target.value)}
									className="h-9 w-40 px-3 py-1 text-sm rounded border bg-background font-bold text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary focus-visible:border-primary"
									placeholder="5,00,000"
								/>
							</div>
						</div>

						{/* Calculations Table */}
						<div className="overflow-x-auto border rounded-lg">
							<table className="w-full text-sm text-left">
								<thead className="text-xs uppercase bg-muted/50 text-muted-foreground">
									<tr>
										<th className="p-3">Security Name</th>
										<th className="p-3">Category</th>
										<th className="p-3 text-right">LTP / Entry</th>
										<th className="p-3 text-center">Weight</th>
										<th className="p-3 text-right">Allocation Sizing</th>
										<th className="p-3 text-right">Target Quantity</th>
									</tr>
								</thead>
								<tbody className="divide-y">
									{(() => {
										const selectedPicks = [...todayPicks, ...livePicks].filter(
											(p) => selectedPickIds.has(p.id),
										);
										const totalWeight = selectedPicks.reduce(
											(acc, p) =>
												acc + (p.keyMetrics?.suggestedAllocation || 5),
											0,
										);
										const budgetNum = Number(builderBudget || 0);

										return (
											<>
												{selectedPicks.map((pick) => {
													const weight =
														pick.keyMetrics?.suggestedAllocation || 5;
													const targetAllocation =
														totalWeight > 0
															? (weight / totalWeight) * budgetNum
															: 0;
													const qty =
														pick.recoPrice > 0
															? Math.floor(targetAllocation / pick.recoPrice)
															: 0;

													return (
														<tr key={pick.id} className="hover:bg-muted/10">
															<td className="p-3 font-semibold text-foreground">
																{pick.instrumentName}{" "}
																{pick.symbol ? `(${pick.symbol})` : ""}
															</td>
															<td className="p-3 text-xs capitalize text-muted-foreground">
																{categoryLabels[pick.category] || pick.category}
															</td>
															<td className="p-3 text-right font-mono">
																<div className="font-semibold text-blue-600 dark:text-blue-400">
																	{formatPrice(
																		safeNum(pick.currentPrice) > 0
																			? safeNum(pick.currentPrice)
																			: safeNum(pick.recoPrice),
																		pick.category,
																	)}
																</div>
																<div className="text-[10px] text-muted-foreground">
																	Entry: {formatPrice(pick.recoPrice, pick.category)}
																</div>
															</td>
															<td className="p-3 text-center font-bold text-primary">
																{weight}%
															</td>
															<td className="p-3 text-right font-bold text-green-600 dark:text-green-400 font-mono">
																{formatPrice(
																	Math.round(targetAllocation),
																	pick.category,
																)}
															</td>
															<td className="p-3 text-right font-bold font-mono">
																{qty.toLocaleString()} shares
															</td>
														</tr>
													);
												})}
												<tr className="bg-muted/40 font-bold border-t-2">
													<td className="p-3" colSpan={3}>
														Total Portfolio Summary
													</td>
													<td className="p-3 text-center text-primary">
														{totalWeight}%
													</td>
													<td className="p-3 text-right text-green-600 dark:text-green-400 font-mono">
														{formatPrice(budgetNum, "listed_stocks")}
													</td>
													<td className="p-3 text-right text-muted-foreground">
														—
													</td>
												</tr>
											</>
										);
									})()}
								</tbody>
							</table>
						</div>

						{/* Allocation Stack Bar */}
						<div className="space-y-1.5 pt-2">
							<Label className="text-xs text-muted-foreground uppercase font-bold">
								Allocation Visualizer (Asset-wise splits)
							</Label>
							<svg
								className="w-full h-4 rounded-full overflow-hidden bg-muted"
								viewBox="0 0 100 16"
								preserveAspectRatio="none"
							>
								{(() => {
									const selectedPicks = [...todayPicks, ...livePicks].filter(
										(p) => selectedPickIds.has(p.id),
									);
									const totalWeight = selectedPicks.reduce(
										(acc, p) => acc + (p.keyMetrics?.suggestedAllocation || 5),
										0,
									);
									let currentX = 0;

									return selectedPicks.map((pick, idx) => {
										const weight = pick.keyMetrics?.suggestedAllocation || 5;
										const pct =
											totalWeight > 0 ? (weight / totalWeight) * 100 : 0;
										const colors = [
											"fill-blue-500",
											"fill-indigo-500",
											"fill-purple-500",
											"fill-pink-500",
											"fill-rose-500",
											"fill-orange-500",
											"fill-amber-500",
											"fill-emerald-500",
										];
										const colorClass = colors[idx % colors.length];
										const x = currentX;
										currentX += pct;

										return (
											<TooltipProvider key={`builder-rect-${pick.id}`}>
												<Tooltip>
													<TooltipTrigger asChild>
														<rect
															x={x}
															y={0}
															width={Math.max(0.1, pct - 0.5)}
															height={16}
															className={`${colorClass} transition-all hover:opacity-85 cursor-pointer`}
														/>
													</TooltipTrigger>
													<TooltipContent>
														<div className="font-semibold text-xs">
															{pick.instrumentName} ({weight}%)
														</div>
														<div className="text-[10px] text-muted-foreground">
															Target sizing:{" "}
															{formatPrice(
																Math.round(
																	Number(builderBudget || 0) *
																		(weight / totalWeight),
																),
																pick.category,
															)}
														</div>
													</TooltipContent>
												</Tooltip>
											</TooltipProvider>
										);
									});
								})()}
							</svg>
						</div>

						{/* Share and Action Row */}
						<div className="flex justify-end gap-2 pt-2">
							<Button
								variant="outline"
								size="sm"
								onClick={() => {
									const selectedPicks = [...todayPicks, ...livePicks].filter(
										(p) => selectedPickIds.has(p.id),
									);
									const totalWeight = selectedPicks.reduce(
										(acc, p) => acc + (p.keyMetrics?.suggestedAllocation || 5),
										0,
									);
									const budgetNum = Number(builderBudget || 0);

									const lines = [
										`📊 *FINTEKPRO PORTFOLIO ALLOCATION PLAN*`,
										`Prepared especially for your investment goals.`,
										``,
										`*Total Sizing Budget:* ${formatPrice(budgetNum, "listed_stocks")}`,
										`*Securities Breakdown:*`,
									];

									selectedPicks.forEach((pick, i) => {
										const weight = pick.keyMetrics?.suggestedAllocation || 5;
										const targetAllocation =
											totalWeight > 0 ? (weight / totalWeight) * budgetNum : 0;
										const qty =
											pick.recoPrice > 0
												? Math.floor(targetAllocation / pick.recoPrice)
												: 0;
										const label =
											categoryLabels[pick.category] || pick.category;

										lines.push(
											`${i + 1}. *${pick.instrumentName}* (${pick.symbol || "N/A"})\n` +
												`   - *Asset Class:* ${label}\n` +
												`   - *Recommended Sizing:* ${formatPrice(Math.round(targetAllocation), pick.category)} (${((weight / totalWeight) * 100).toFixed(0)}% allocation)\n` +
												`   - *Entry Price:* ${formatPrice(pick.recoPrice, pick.category)}\n` +
												`   - *LTP (CMP):* ${formatPrice(safeNum(pick.currentPrice) > 0 ? safeNum(pick.currentPrice) : safeNum(pick.recoPrice), pick.category)}\n` +
												`   - *Target Price:* ${formatPrice(pick.targetPrice, pick.category)} (+${(((pick.targetPrice - pick.recoPrice) / pick.recoPrice) * 100).toFixed(0)}%)\n` +
												`   - *Approx. Purchase Qty:* ${qty} shares/units`,
										);
									});

									lines.push(
										``,
										`_Disclaimer: Recommended weights represent optimal sizing based on AI model confidence and volatility inputs. Final trade allocation requires investor/advisor approval._`,
									);

									navigator.clipboard.writeText(lines.join("\n"));
									toast({
										title: "Allocation Plan Copied!",
										description:
											"Formatted allocation details copied to clipboard. Ready to paste on WhatsApp or Email.",
									});
								}}
								className="gap-2"
							>
								<Copy className="h-4 w-4" />
								Copy Sizing Plan
							</Button>
						</div>
					</CardContent>
				</Card>
			)}

			<Tabs value={activeMainTab} onValueChange={setActiveMainTab} className="space-y-4">
				<ScrollableTabsList>
					<TabsTrigger value="today" className="flex items-center gap-2">
						<Sparkles className="h-4 w-4" />
						Today's Picks
					</TabsTrigger>
					<TabsTrigger value="live" className="flex items-center gap-2">
						<Clock className="h-4 w-4" />
						Live Recommendations
					</TabsTrigger>
					<TabsTrigger value="watchlist" className="flex items-center gap-2">
						<Bookmark className="h-4 w-4" />
						My Watchlist
						{watchlist.length > 0 && (
							<Badge variant="secondary" className="ml-1 text-[10px] px-1.5">
								{watchlist.length}
							</Badge>
						)}
					</TabsTrigger>
					<TabsTrigger value="history" className="flex items-center gap-2">
						<History className="h-4 w-4" />
						History & Performance
					</TabsTrigger>
				</ScrollableTabsList>

				<TabsContent value="today" className="space-y-4">
					{/* #6 Top Pick of the Day */}
					{topPickOfDay && !loadingToday && (
						<div className="relative overflow-hidden rounded-xl border-2 border-amber-400/60 bg-gradient-to-r from-amber-50 to-yellow-50 dark:from-amber-950/30 dark:to-yellow-950/20 p-4">
							<div className="absolute top-3 right-3 flex items-center gap-2">
								{topPickOfDay.keyMetrics?.newsGrounding && (
									<Badge
										variant="outline"
										className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 text-[10px] flex items-center gap-1"
									>
										<ShieldCheck className="h-3 w-3 text-emerald-600" />
										Search Grounded: {topPickOfDay.keyMetrics.newsGrounding.verdict}
									</Badge>
								)}
								<Badge className="bg-amber-500 text-white text-xs flex items-center gap-1">
									<Zap className="h-3 w-3" /> Top Pick of the Day
								</Badge>
							</div>
							<div className="flex items-start gap-4">
								<div className="p-3 rounded-full bg-amber-400/20 shrink-0">
									{(() => {
										const Icon =
											categoryIcons[topPickOfDay.category] || TrendingUp;
										return <Icon className="h-6 w-6 text-amber-600" />;
									})()}
								</div>
								<div className="flex-1 min-w-0 pr-24">
									<h3 className="font-bold text-lg leading-tight">
										{topPickOfDay.instrumentName}
									</h3>
									<div className="flex items-center gap-2 flex-wrap mt-1">
										{topPickOfDay.symbol && (
											<span className="text-sm text-muted-foreground font-mono">
												{topPickOfDay.symbol}
											</span>
										)}
										<Badge variant="outline" className="text-[10px]">
											{categoryLabels[topPickOfDay.category]}
										</Badge>
										{topPickOfDay.timeHorizon &&
											horizonConfig[topPickOfDay.timeHorizon] && (
												<Badge
													variant="outline"
													className={
														horizonConfig[topPickOfDay.timeHorizon].color +
														" text-[10px]"
													}
												>
													{horizonConfig[topPickOfDay.timeHorizon].label}
												</Badge>
											)}
									</div>
									<div className="flex flex-wrap items-center justify-between gap-4 mt-3">
										<div className="flex flex-wrap gap-4 text-sm">
											<span>
												<span className="text-muted-foreground text-xs">
													Entry
												</span>
												<br />
												<strong>
													{formatPrice(
														topPickOfDay.recoPrice,
														topPickOfDay.category,
													)}
												</strong>
											</span>
											<span>
												<span className="text-blue-600 dark:text-blue-400 text-xs font-semibold flex items-center gap-1">
													<span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
													Live LTP
												</span>
												<strong className="text-blue-700 dark:text-blue-300 font-mono">
													{formatPrice(
														safeNum(topPickOfDay.currentPrice) > 0
															? safeNum(topPickOfDay.currentPrice)
															: safeNum(topPickOfDay.recoPrice),
														topPickOfDay.category,
													)}
												</strong>
											</span>
											<span>
												<span className="text-xs text-green-600">Target</span>
												<br />
												<strong className="text-green-600">
													{formatPrice(
														topPickOfDay.targetPrice,
														topPickOfDay.category,
													)}
												</strong>
											</span>
											<span>
												<span className="text-xs text-red-500">Stoploss</span>
												<br />
												<strong className="text-red-500">
													{formatPrice(
														topPickOfDay.stoplossPrice,
														topPickOfDay.category,
													)}
												</strong>
											</span>
											{topPickOfDay.confidenceScore !== undefined && (
												<span>
													<span className="text-xs text-muted-foreground">
														AI Confidence
													</span>
													<br />
													<strong
														className={getConfidenceColor(
															topPickOfDay.confidenceScore,
														)}
													>
														{topPickOfDay.confidenceScore}%
													</strong>
												</span>
											)}
										</div>
										{topPickOfDay.keyMetrics?.pdfUrl && (
											<Button
												variant="outline"
												size="sm"
												className="h-8 gap-1.5 text-xs bg-white/80 dark:bg-zinc-900/80 hover:bg-white border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200"
												onClick={() => {
													downloadPickNote(topPickOfDay.id);
												}}
											>
												<FileText className="h-3.5 w-3.5 text-amber-600" />
												Download PDF Note
											</Button>
										)}
									</div>
								</div>
							</div>
						</div>
					)}

					<Card>
						<CardHeader>
							<div className="flex items-center justify-between">
								<div>
									<CardTitle>Today's Top Picks</CardTitle>
									<CardDescription>
										AI-selected investment opportunities for{" "}
										{new Date().toLocaleDateString("en-IN", {
											weekday: "long",
											year: "numeric",
											month: "long",
											day: "numeric",
										})}
									</CardDescription>
								</div>
								<div className="flex items-center gap-2">
									{/* View mode toggle — grid / table */}
									<div className="flex items-center gap-1 border rounded-lg p-0.5">
										<button
											onClick={() => toggleViewMode("grid")}
											className={`p-1.5 rounded-md transition-colors ${viewMode === "grid" ? "bg-primary text-primary-foreground" : "hover:bg-muted text-muted-foreground"}`}
											title="Card view"
										>
											<LayoutGrid className="h-3.5 w-3.5" />
										</button>
										<button
											onClick={() => toggleViewMode("table")}
											className={`p-1.5 rounded-md transition-colors ${viewMode === "table" ? "bg-primary text-primary-foreground" : "hover:bg-muted text-muted-foreground"}`}
											title="Table view"
										>
											<Table2 className="h-3.5 w-3.5" />
										</button>
									</div>

									{/* On-demand Live Exchange Prices Refresh */}
									<Button
										variant="outline"
										size="sm"
										onClick={async () => {
											try {
												setIsRefreshingPrices(true);
												await authedFetch("/api/picks/refresh-prices", { method: "POST" }).catch(() => {});
												await Promise.all([
													queryClient.invalidateQueries({ queryKey: ["/api/picks/today"] }),
													queryClient.invalidateQueries({ queryKey: ["/api/picks/live"] }),
												]);
												toast({
													title: "Live Prices Refreshed",
													description: "Synchronized latest exchange ticks and active target metrics.",
												});
											} finally {
												setIsRefreshingPrices(false);
											}
										}}
										disabled={isRefreshingPrices}
										className="shrink-0 gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
										title="Force immediate refresh of live exchange prices and returns"
									>
										<RefreshCw className={`h-3.5 w-3.5 ${isRefreshingPrices ? "animate-spin text-primary" : "text-emerald-600 dark:text-emerald-400"}`} />
										<span>{isRefreshingPrices ? "Refreshing..." : "Refresh Prices"}</span>
									</Button>
									{(isFallback || todayPicks.length < 8) && (() => {
										const isMarketClosedWithoutSession =
											(todayData?.isWeekendOrHoliday || todayData?.isTradingDay === false) &&
											!todayData?.specialSession;

										return (
											<Button
												id="refresh-missing-picks-btn"
												variant={isFallback ? "default" : "outline"}
												size="sm"
												onClick={() => {
													if (isMarketClosedWithoutSession) {
														toast({
															title: "Markets Closed Today",
															description: "NSE/BSE markets are closed on weekends and holidays without any active special session. Daily picks are generated on trading days before 9:00 AM IST.",
														});
														return;
													}
													catchupMutation.mutate();
												}}
												disabled={catchupMutation.isPending}
												className={`shrink-0 gap-2 ${
													isFallback
														? isMarketClosedWithoutSession
															? "bg-slate-700 hover:bg-slate-800 text-white"
															: todayData?.specialSession
																? "bg-amber-600 hover:bg-amber-700 text-white font-semibold shadow-xs"
																: "bg-indigo-600 hover:bg-indigo-700 text-white"
														: "text-amber-600 border-amber-300 hover:bg-amber-50 dark:text-amber-400 dark:border-amber-700 dark:hover:bg-amber-950/40"
												}`}
											>
												<RefreshCw
													className={`h-3.5 w-3.5 ${catchupMutation.isPending ? "animate-spin" : ""}`}
												/>
												{catchupMutation.isPending
													? "Generating..."
													: isFallback
														? isMarketClosedWithoutSession
															? "Market Closed"
															: todayData?.specialSession
																? `Generate ${todayData.specialSession.name} Picks`
																: `Generate Today's Picks`
														: todayData?.specialSession
															? `Fill ${todayData.specialSession.name} Picks`
															: "Fill Missing Picks"}
											</Button>
										);
									})()}
									{todayPicks.length > 0 && (
										<Button
											variant="outline"
											size="sm"
											onClick={exportTodaysPicksCSV}
											className="shrink-0"
										>
											<Download className="h-4 w-4 mr-2" /> Export CSV
										</Button>
									)}
									{(todayPicks.length > 0 || (todayCategoryFilter === "mutual_funds" && mfRecommendations.length > 0)) && (
										<Button
											variant="outline"
											size="sm"
											onClick={exportCurrentTabPDF}
											className="shrink-0 text-rose-600 border-rose-300 hover:bg-rose-50 dark:text-rose-400 dark:border-rose-700 dark:hover:bg-rose-950/40"
											title={`${
												typeof navigator.share === "function"
													? "Share"
													: "Export"
											} ${categoryLabels[todayCategoryFilter] ?? "current tab"} as PDF`}
										>
											{typeof navigator.share === "function" ? (
												<>
													<Share2 className="h-4 w-4 mr-2" /> Share PDF
												</>
											) : (
												<>
													<FileText className="h-4 w-4 mr-2" /> Export PDF
												</>
											)}
										</Button>
									)}
								</div>
							</div>
						</CardHeader>
						<CardContent>
							{/* #3 + #11 Category Filter — horizontal scroll + hit rates */}
							<div className="flex gap-2 mb-4 pb-4 border-b overflow-x-auto scrollbar-none px-1">
								{allCategories.map((catItem) => {
									const { key, label, icon: Icon } = catItem;
									const isAI = (catItem as any).isAI === true;
									const count = todayCounts[key] || 0;
									const isActive = todayCategoryFilter === key;
									// Show all tabs (consistent with Live Recommendations) — zero-count tabs show empty state
									const catStats =
										key !== "all" && key !== "portfolio" ? stats?.byCategory?.[key] : null;
									return (
										<Button
											key={key}
											variant={isActive ? "default" : "outline"}
											size="sm"
											onClick={() => setTodayCategoryFilter(key)}
											className={`flex items-center gap-1.5 shrink-0 transition-all ${
												isAI && !isActive
													? "border-primary/50 text-primary hover:bg-primary/10 bg-primary/5 shadow-xs font-semibold"
													: isAI && isActive
														? "bg-primary text-primary-foreground font-bold shadow-xs"
														: key === "ipo" && !isActive
															? "border-emerald-400 dark:border-emerald-600 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950"
															: key === "pre_ipo" && !isActive
																? "border-violet-400 dark:border-violet-600 text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950"
																: key === "unlisted" && !isActive
																	? "border-slate-400 dark:border-slate-600 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-950"
																	: count === 0 && key !== "all" && !isActive
																		? "opacity-40 cursor-not-allowed"
																		: ""
											}`}
											title={
												isAI
													? "AI Portfolio Strategy: Gemini-powered multi-asset model portfolio generator"
													: key === "ipo"
														? "Live Public IPOs — open offerings with GMP and calculated listing gains"
														: key === "pre_ipo"
															? "Pre-IPO Pipeline — DRHP filed or formal Pre-IPO funding stage (SEBI ICDR)"
															: key === "unlisted"
																? "Unlisted OTC Equities — private companies traded via off-market demat transfers"
																: count === 0 && key !== "all"
																	? "No picks available today"
																	: undefined
											}
										>
											<Icon className="h-3.5 w-3.5" />
											{label}
											{isAI && (
												<Badge
													variant={isActive ? "secondary" : "default"}
													className={`ml-1 text-[9px] px-1.5 py-0 font-bold uppercase tracking-wider ${
														isActive ? "bg-background text-primary" : "bg-primary text-primary-foreground"
													}`}
												>
													AI
												</Badge>
											)}
											{count > 0 && !isAI && (
												<Badge
													variant={isActive ? "secondary" : "outline"}
													className="ml-1 text-[10px] px-1.5"
												>
													{count}
												</Badge>
											)}
											{catStats && Number(catStats.total) > 0 && (
												<span
													className={`text-[9px] font-semibold ml-0.5 ${Number(catStats.hitRate) >= 50 ? "text-green-500" : Number(catStats.hitRate) >= 25 ? "text-amber-500" : "text-muted-foreground"}`}
												>
													{Number(catStats.hitRate)}%
												</span>
											)}
										</Button>
									);
								})}
							</div>

							{/* Market Filter for Global Stocks */}
							{todayCategoryFilter === "global_stocks" && (
								<div className="flex flex-wrap gap-2 mb-4 pb-4 border-b">
									<span className="text-sm text-muted-foreground mr-2 self-center">
										Market:
									</span>
									{marketFilters.map(({ key, label }) => {
										const count = todayMarketCounts[key] || 0;
										const isActive = todayMarketFilter === key;
										return (
											<Button
												key={key}
												variant={isActive ? "secondary" : "ghost"}
												size="sm"
												onClick={() => setTodayMarketFilter(key)}
												className="text-xs"
											>
												{label}
												{count > 0 && (
													<Badge
														variant="outline"
														className="ml-1 text-[10px] px-1"
													>
														{count}
													</Badge>
												)}
											</Button>
										);
									})}
								</div>
							)}

							{/* Curated Theme Quick-Filter Strip — hidden on Portfolio & Mutual Funds tabs to eliminate clutter */}
							{todayCategoryFilter !== "portfolio" && todayCategoryFilter !== "mutual_funds" && (
								<div className="flex items-center gap-1.5 mb-3 pb-2.5 border-b overflow-x-auto scrollbar-none text-xs">
									<span className="text-[11px] font-semibold text-muted-foreground uppercase mr-1 shrink-0 flex items-center gap-1">
										<Sparkles className="h-3 w-3 text-amber-500" /> Focus:
									</span>
									{[
										{ key: "all", label: "All Opportunities" },
										{ key: "high_conviction", label: "🚀 High Conviction (≥80%)" },
										{ key: "option_sellers", label: "💰 Option Sellers (Income)" },
										{ key: "directional_fo", label: "📈 Directional F&O" },
										{ key: "thematic_fscore", label: "🏛️ Thematic & F-Score Leaders" },
										{ key: "pre_ipo", label: "💎 Pre-IPO Pipeline" },
									].map((chip) => (
										<button
											key={chip.key}
											type="button"
											onClick={() => setCuratedThemeFilter(chip.key)}
											className={`px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 transition-all ${
												curatedThemeFilter === chip.key
													? "bg-primary text-primary-foreground font-semibold shadow-sm"
													: "bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground border border-border/40"
											}`}
										>
											{chip.label}
										</button>
									))}
								</div>
							)}

							{/* Time Horizon Filter — hidden on Portfolio & Mutual Funds tabs to eliminate clutter */}
							{todayCategoryFilter !== "portfolio" && todayCategoryFilter !== "mutual_funds" && (
								<div className="flex items-center gap-1.5 mb-4 pb-3 border-b flex-wrap">
									<span className="text-xs font-medium text-muted-foreground mr-1 flex items-center gap-1">
										<Timer className="h-3 w-3" />
										Horizon:
									</span>
									{[
										{ key: "all", label: "All Horizons" },
										{ key: "intraday", label: "Intraday", icon: "⚡", color: "text-red-600 dark:text-red-400" },
										{ key: "ultra_short_term", label: "Ultra Short (1-7D)", icon: "🚀", color: "text-amber-600 dark:text-amber-400" },
										{ key: "short_term", label: "Short Term (1-3M)", icon: "📈", color: "text-blue-600 dark:text-blue-400" },
										{ key: "medium_term", label: "Medium Term (3-12M)", icon: "📊", color: "text-purple-600 dark:text-purple-400" },
										{ key: "long_term", label: "Long Term (1Y+)", icon: "🎯", color: "text-emerald-600 dark:text-emerald-400" },
									].map(({ key, label, icon, color }) => {
										const isActive = todayHorizonFilter === key;
										const count = key === "all"
											? nonExpiredTodayPicks.filter(p => todayCategoryFilter === "all" || p.category === todayCategoryFilter).length
											: nonExpiredTodayPicks.filter(p => (todayCategoryFilter === "all" || p.category === todayCategoryFilter) && normalizePickHorizon(p.timeHorizon) === key).length;
										return (
											<Button
												key={key}
												variant={isActive ? "secondary" : "ghost"}
												size="sm"
												onClick={() => setTodayHorizonFilter(key)}
												className={`h-7 px-2.5 text-xs font-medium ${isActive ? "bg-accent font-semibold" : "text-muted-foreground"}`}
											>
												{icon && <span className="mr-1">{icon}</span>}
												<span className={isActive && color ? color : ""}>{label}</span>
												{count > 0 && (
													<Badge
														variant={isActive ? "default" : "outline"}
														className="ml-1 text-[9px] px-1 py-0 h-4"
													>
														{count}
													</Badge>
												)}
											</Button>
										);
									})}
								</div>
							)}

							{loadingToday ? (
								<div className="space-y-4">
									{[1, 2, 3, 4].map((i) => (
										<Skeleton key={i} className="h-32" />
									))}
								</div>
							) : todayCategoryFilter === "mutual_funds" ? (
								<div className="space-y-4">
									{/* ── MF AI Filters — Horizontal Bar ── */}
									<Card className="p-4">
										<div className="flex flex-wrap items-end gap-3">
											{/* Header */}
											<div className="flex items-center gap-2 mr-2 shrink-0">
												<div className="p-1.5 bg-primary/10 rounded-md">
													<BarChart3 className="h-4 w-4 text-primary" />
												</div>
												<span className="text-sm font-semibold whitespace-nowrap">AI Filters</span>
											</div>
											{/* Risk Level */}
											<div className="flex flex-col gap-1 min-w-[130px]">
												<Label className="text-xs text-muted-foreground">Risk Level</Label>
												<Select value={mfRiskLevel} onValueChange={setMfRiskLevel}>
													<SelectTrigger id="mf-risk-select" className="h-8 text-xs"><SelectValue /></SelectTrigger>
													<SelectContent>
														<SelectItem value="conservative">Conservative</SelectItem>
														<SelectItem value="moderate">Moderate</SelectItem>
														<SelectItem value="aggressive">Aggressive</SelectItem>
													</SelectContent>
												</Select>
											</div>

											{/* Fund Category */}
											<div className="flex flex-col gap-1 min-w-[145px]">
												<Label className="text-xs text-muted-foreground">Fund Category</Label>
												<Select value={mfCategory} onValueChange={setMfCategory}>
													<SelectTrigger id="mf-category-select" className="h-8 text-xs"><SelectValue placeholder="All Categories" /></SelectTrigger>
													<SelectContent>
														<SelectItem value="all">All Categories</SelectItem>
														<SelectItem value="equity">Equity</SelectItem>
														<SelectItem value="debt">Debt</SelectItem>
														<SelectItem value="hybrid">Hybrid</SelectItem>
														<SelectItem value="elss">ELSS (Tax Saver)</SelectItem>
														<SelectItem value="index">Index</SelectItem>
														<SelectItem value="gold">Gold / Commodity</SelectItem>
													</SelectContent>
												</Select>
											</div>

											{/* Time Horizon */}
											<div className="flex flex-col gap-1 min-w-[150px]">
												<Label className="text-xs text-muted-foreground">Time Horizon</Label>
												<Select value={mfTimeHorizon} onValueChange={setMfTimeHorizon}>
													<SelectTrigger id="mf-horizon-select" className="h-8 text-xs"><SelectValue /></SelectTrigger>
													<SelectContent>
														<SelectItem value="short_term">Short Term (&lt;1 Year)</SelectItem>
														<SelectItem value="medium_term">Medium Term (1–3 Yrs)</SelectItem>
														<SelectItem value="long_term">Long Term (3+ Years)</SelectItem>
													</SelectContent>
												</Select>
											</div>

											{/* Investment Type */}
											<div className="space-y-2">
												<Label className="text-sm">Investment Type</Label>
												<div className="flex rounded-lg border overflow-hidden">
													{(["sip", "lump_sum"] as const).map((t) => (
														<button
															key={t}
															id={`mf-type-${t}`}
															className={`flex-1 py-1.5 text-xs font-medium transition-colors ${
																mfInvestmentType === t
																	? "bg-primary text-primary-foreground"
																	: "hover:bg-muted text-muted-foreground"
															}`}
															onClick={() => setMfInvestmentType(t)}
														>
															{t === "sip" ? "SIP" : "Lump Sum"}
														</button>
													))}
												</div>
											</div>

											{/* Amount Slider */}
											<div className="space-y-2">
												{mfInvestmentType === "sip" ? (
													<>
														<Label className="text-sm">
															Monthly SIP: {formatCurrencyINR(mfSipAmount[0])}
														</Label>
														<Slider
															value={mfSipAmount}
															onValueChange={setMfSipAmount}
															min={500}
															max={100000}
															step={500}
														/>
													</>
												) : (
													<>
														<Label className="text-sm">
															Lump Sum: {formatCurrencyINR(mfLumpSumAmount[0])}
														</Label>
														<Slider
															value={mfLumpSumAmount}
															onValueChange={setMfLumpSumAmount}
															min={1000}
															max={10000000}
															step={5000}
														/>
													</>
												)}
											</div>

											<div className="flex items-center justify-between">
												<Label className="text-sm" htmlFor="mf-ai-toggle">AI Analysis</Label>
												<Switch
													id="mf-ai-toggle"
													checked={mfIncludeAI}
													onCheckedChange={setMfIncludeAI}
												/>
											</div>

											<Button
												id="mf-generate-btn"
												className="h-8 px-4 shrink-0 self-end"
												onClick={handleGenerateAIMF}
												disabled={generateAIMFMutation.isPending}
											>
												{generateAIMFMutation.isPending ? (
													<><RefreshCw className="h-4 w-4 mr-2 animate-spin" />Generating...</>
												) : (
													<><Sparkles className="h-4 w-4 mr-2" />Generate Picks</>
												)}
											</Button>
										</div>
									</Card>

									{/* ── MF AI Results Panel ── */}
									<div className="space-y-6">
										{(generateAIMFMutation.isPending || quickMFLoading) && (
											<Card>
												<CardContent className="py-12 text-center">
													<RefreshCw className="h-8 w-8 animate-spin mx-auto text-primary mb-4" />
													<p className="text-muted-foreground">Analyzing mutual fund database with AI...</p>
												</CardContent>
											</Card>
										)}

										{mfRecommendations.length > 0 && (
											<div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
												{/* Header */}
												<div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b pb-4">
													<div>
														<div className="flex items-center gap-2 mb-1">
															<div className="p-1.5 bg-primary/10 rounded-md">
																<Brain className="h-5 w-5 text-primary" />
															</div>
															<h3 className="text-xl font-bold bg-gradient-to-r from-primary to-primary/60 bg-clip-text text-transparent">
																AI Fund Portfolio
															</h3>
															<Badge variant="outline" className="text-xs flex items-center gap-1 border-primary/20 bg-primary/5 text-primary">
																<Sparkles className="h-3 w-3" />
																Gemini Powered
															</Badge>
														</div>
														<p className="text-sm text-muted-foreground flex items-center gap-2 mt-2 flex-wrap">
															<span><strong className="text-foreground capitalize">{mfRiskLevel}</strong> Risk</span>
															<span>•</span>
															<span><strong className="text-foreground capitalize">{mfTimeHorizon.replace(/_/g, " ")}</strong></span>
															<span>•</span>
															<span className="flex items-center gap-1 bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-400 px-2 py-0.5 rounded-full text-xs font-semibold border border-green-200 dark:border-green-800">
																<Landmark className="h-3 w-3" />
																{mfInvestmentType === "sip"
																	? `SIP ${formatCurrencyINR(mfSipAmount[0])}/mo`
																	: `Lump ${formatCurrencyINR(mfLumpSumAmount[0])}`}
															</span>
														</p>
													</div>
												</div>

												{/* Portfolio Allocation Bar */}
												<div className="bg-card border rounded-xl p-4 shadow-sm">
													<h4 className="text-sm font-medium mb-3 flex items-center gap-2">
														<PieChart className="h-4 w-4 text-muted-foreground" />
														Suggested Fund Allocation
													</h4>
													<svg className="w-full h-3 rounded-full overflow-hidden bg-muted" viewBox="0 0 100 12" preserveAspectRatio="none">
														{(() => {
															let cx = 0;
															const mfColors = ["fill-blue-500","fill-indigo-500","fill-purple-500","fill-pink-500","fill-rose-500","fill-orange-500","fill-amber-500","fill-emerald-500"];
															return mfRecommendations.map((f: any, idx: number) => {
																const w = 100 / mfRecommendations.length;
																const x = cx; cx += w;
																return <rect key={f.schemeCode || idx} x={x} y={0} width={Math.max(0.1, w - 0.5)} height={12} className={`${mfColors[idx % mfColors.length]} transition-all hover:opacity-80`} />;
															});
														})()}
													</svg>
													<div className="flex flex-wrap gap-3 mt-3">
														{mfRecommendations.map((f: any, idx: number) => {
															const bgColors = ["bg-blue-500","bg-indigo-500","bg-purple-500","bg-pink-500","bg-rose-500","bg-orange-500","bg-amber-500","bg-emerald-500"];
															const pct = (100 / mfRecommendations.length).toFixed(0);
															return (
																<div key={f.schemeCode || idx} className="flex items-center gap-1.5 text-xs">
																	<span className={`w-2 h-2 rounded-full ${bgColors[idx % bgColors.length]}`} />
																	<span className="font-medium max-w-[120px] truncate">{(f.schemeName || f.name || "Fund").split(" ").slice(0, 3).join(" ")}</span>
																	<span className="text-muted-foreground">{pct}%</span>
																</div>
															);
														})}
													</div>
												</div>

												{/* MF Recommendation Cards — viewMode aware */}
												{viewMode === "table" ? (
													<div className="overflow-x-auto rounded-lg border">
														<table className="w-full text-sm">
															<thead className="bg-muted/50">
																<tr>
																	<th className="text-left px-3 py-2 font-medium">Fund</th>
																	<th className="text-right px-3 py-2 font-medium">NAV</th>
																	<th className="text-right px-3 py-2 font-medium">1Y</th>
																	<th className="text-right px-3 py-2 font-medium">3Y</th>
																	<th className="text-right px-3 py-2 font-medium">Exp Ratio</th>
																	<th className="text-right px-3 py-2 font-medium">Rating</th>
																	<th className="text-right px-3 py-2 font-medium">Signal</th>
																	<th className="text-right px-3 py-2 font-medium">Alloc</th>
																</tr>
															</thead>
															<tbody>
																{mfRecommendations.map((fund: any, idx: number) => {
																	const nav = safeNum(fund.nav || fund.currentNav);
																	const ret1y = safeNum(fund.metrics?.cagr1Y ?? fund.returns1y);
																	const ret3y = safeNum(fund.metrics?.cagr3Y ?? fund.returns3y);
																	const er = safeNum(fund.metrics?.expenseRatio ?? fund.expenseRatio);
																	const rating = safeNum(fund.metrics?.fintekproRating ?? fund.crisilRating ?? fund.rating);
																	const totalAmt = mfInvestmentType === "sip" ? mfSipAmount[0] : mfLumpSumAmount[0];
																	const perFundAmt = Math.round(totalAmt / mfRecommendations.length);
																	return (
																		<tr key={fund.schemeCode || idx} className="border-t hover:bg-muted/30 transition-colors cursor-pointer" onClick={() => setSelectedMFRec(selectedMFRec?.schemeCode === fund.schemeCode ? null : fund)}>
																			<td className="px-3 py-2">
																				<p className="font-medium text-xs leading-tight line-clamp-2 max-w-[200px]">{fund.schemeName || fund.name}</p>
																				<p className="text-[10px] text-muted-foreground truncate max-w-[200px]">{fund.fundHouse || fund.amc}</p>
																			</td>
																			<td className="px-3 py-2 text-right font-mono text-xs">₹{nav > 0 ? nav.toFixed(2) : "—"}</td>
																			<td className={`px-3 py-2 text-right text-xs font-bold ${ret1y > 0 ? "text-green-600" : ret1y < 0 ? "text-red-500" : "text-muted-foreground"}`}>{ret1y !== 0 ? `${ret1y > 0 ? "+" : ""}${ret1y.toFixed(1)}%` : "—"}</td>
																			<td className={`px-3 py-2 text-right text-xs font-bold ${ret3y > 0 ? "text-green-600" : ret3y < 0 ? "text-red-500" : "text-muted-foreground"}`}>{ret3y !== 0 ? `${ret3y > 0 ? "+" : ""}${ret3y.toFixed(1)}%` : "—"}</td>
																			<td className={`px-3 py-2 text-right text-xs ${er > 0 && er < 0.5 ? "text-green-600" : er >= 1.5 ? "text-red-500" : "text-yellow-600"}`}>{er > 0 ? `${er.toFixed(2)}%` : "—"}</td>
																			<td className="px-3 py-2 text-right text-xs">{rating > 0 ? `${'★'.repeat(Math.round(rating))}` : "—"}</td>
																			<td className="px-3 py-2 text-right"><Badge variant={fund.signal === "buy" ? "default" : "secondary"} className="text-[10px]">{fund.signal || "hold"}</Badge></td>
																			<td className="px-3 py-2 text-right text-xs font-medium text-primary">{formatCurrencyINR(perFundAmt)}</td>
																		</tr>
																	);
																})}
															</tbody>
														</table>
													</div>
												) : (
												<div className="grid grid-cols-1 md:grid-cols-2 gap-5">
													{mfRecommendations.map((fund: any, idx: number) => {
														const nav = safeNum(fund.nav || fund.currentNav);
														const ret1y = safeNum(fund.metrics?.cagr1Y ?? fund.returns1y);
														const ret3y = safeNum(fund.metrics?.cagr3Y ?? fund.returns3y);
														const ret5y = safeNum(fund.metrics?.cagr5Y ?? fund.returns5y);
														const er = safeNum(fund.metrics?.expenseRatio ?? fund.expenseRatio);
														const rating = safeNum(fund.metrics?.fintekproRating ?? fund.crisilRating ?? fund.rating ?? fund.smartRating);
														const fundName = fund.schemeName || fund.name || "Fund";
														const fundHouse = fund.fundHouse || fund.amc || "";
														const category = fund.category || fund.fundCategory || "";
														const totalAmt = mfInvestmentType === "sip" ? mfSipAmount[0] : mfLumpSumAmount[0];
														const perFundAmt = Math.round(totalAmt / mfRecommendations.length);
														const isSelected = selectedMFRec?.schemeCode === fund.schemeCode;
														return (
															<Card
																key={fund.schemeCode || idx}
																className={`cursor-pointer overflow-hidden group transition-all duration-300 hover:shadow-md border-t-[3px] ${
																	isSelected
																		? "border-t-primary shadow-md ring-1 ring-primary/20"
																		: ret1y >= 20
																			? "border-t-green-500"
																			: "border-t-blue-500"
																}`}
																onClick={() => setSelectedMFRec(isSelected ? null : fund)}
															>
																<CardHeader className="pb-2 bg-gradient-to-b from-muted/30 to-transparent">
																	<div className="flex items-start justify-between gap-2">
																		<div className="flex-1 min-w-0">
																			<CardTitle className="text-sm font-bold leading-tight line-clamp-2 group-hover:text-primary transition-colors">
																				{fundName}
																			</CardTitle>
																			{fundHouse && (
																				<p className="text-xs text-muted-foreground mt-0.5 truncate">{fundHouse}</p>
																			)}
																		</div>
																		<div className="flex flex-col items-end gap-1">
																			<Badge variant="outline" className="text-[10px] px-1.5 whitespace-nowrap">
																				{mfInvestmentType === "sip" ? "SIP" : "Lump Sum"}
																			</Badge>
																			{rating > 0 && renderStars(rating)}
																		</div>
																	</div>
																	{category && (
																		<Badge variant="secondary" className="text-[10px] mt-1">{category}</Badge>
																	)}
																</CardHeader>

																<CardContent className="pt-3 space-y-3">
																	{/* NAV + Allocation row */}
																	<div className="grid grid-cols-2 gap-3">
																		<div className="bg-muted/40 rounded-lg px-3 py-2">
																			<p className="text-[10px] text-muted-foreground uppercase tracking-wide">Current NAV</p>
																			<p className="font-bold text-sm">₹{nav > 0 ? nav.toFixed(2) : "—"}</p>
																		</div>
																		<div className="bg-muted/40 rounded-lg px-3 py-2">
																			<p className="text-[10px] text-muted-foreground uppercase tracking-wide">
																				{mfInvestmentType === "sip" ? "Monthly SIP" : "Lump Sum"}
																			</p>
																			<p className="font-bold text-sm text-primary">{formatCurrencyINR(perFundAmt)}</p>
																		</div>
																	</div>

																	{/* Returns row */}
																	<div className="grid grid-cols-3 gap-2">
																		{[{label: "1Y", val: ret1y}, {label: "3Y", val: ret3y}, {label: "5Y", val: ret5y}].map(({label, val}) => (
																			<div key={label} className="text-center bg-muted/30 rounded-md py-1.5">
																				<p className="text-[10px] text-muted-foreground">{label} Returns</p>
																				<p className={`text-xs font-bold ${
																					val > 0 ? "text-green-600 dark:text-green-400" : val < 0 ? "text-red-500" : "text-muted-foreground"
																				}`}>
																					{val !== 0 ? `${val > 0 ? "+" : ""}${val.toFixed(1)}%` : "—"}
																				</p>
																			</div>
																		))}
																	</div>

																	{/* Expense Ratio */}
																	<div className="flex items-center justify-between text-xs">
																		<span className="text-muted-foreground">Expense Ratio</span>
																		<Badge
																			variant="outline"
																			className={`text-[10px] ${
																				er > 0 && er < 0.5 ? "border-green-500 text-green-600"
																				: er >= 1.5 ? "border-red-400 text-red-500"
																				: "border-yellow-500 text-yellow-600"
																			}`}
																		>
																			{er > 0 ? `${er.toFixed(2)}%` : "—"}
																		</Badge>
																	</div>

																	{/* AI Confidence bar */}
																	{fund.aiScore != null && (
																		<div className="flex items-center gap-2">
																			<Sparkles className="h-3 w-3 text-primary" />
																			<div className="flex-1 bg-muted rounded-full h-1.5">
																				<div
																					className="bg-primary h-1.5 rounded-full transition-all"
																					style={{ width: `${Math.min(100, safeNum(fund.aiScore))}%` }}
																				/>
																			</div>
																			<span className="text-xs text-primary font-medium">{safeNum(fund.aiScore).toFixed(0)}%</span>
																		</div>
																	)}
																</CardContent>
															</Card>
														);
													})}
												</div>
												)}

												{/* Regulatory Disclaimer */}
												<p className="text-[10px] text-muted-foreground/60 border-t pt-3">
													Mutual fund investments are subject to market risks. Read all scheme-related documents carefully before investing. Past performance is not indicative of future results. These are AI-generated suggestions, not financial advice.
												</p>
											</div>
										)}

										{/* No data empty state */}
										{!generateAIMFMutation.isPending && !quickMFLoading && mfRecommendations.length === 0 && (
											<Card>
												<CardContent className="py-16 text-center">
													<BarChart3 className="h-10 w-10 mx-auto text-muted-foreground/40 mb-4" />
													<h3 className="text-base font-semibold mb-1">AI Fund Picks</h3>
													<p className="text-sm text-muted-foreground max-w-xs mx-auto">
														Set your preferences and click <strong>Generate Picks</strong> to get AI-curated mutual fund recommendations.
													</p>
												</CardContent>
											</Card>
										)}
									</div>
								</div>
							) : todayCategoryFilter === "portfolio" ? (
								<div className="space-y-4">
									{/* ── Portfolio AI Filters — Horizontal Bar ── */}
									<Card className="p-4">
										<div className="flex flex-wrap items-end gap-3">
											{/* Header */}
											<div className="flex items-center gap-2 mr-2 shrink-0">
												<div className="p-1.5 bg-primary/10 rounded-md">
													<BarChart3 className="h-4 w-4 text-primary" />
												</div>
												<span className="text-sm font-semibold whitespace-nowrap">AI Filters</span>
											</div>

											{/* Risk Level */}
											<div className="flex flex-col gap-1 min-w-[140px]">
												<Label className="text-xs text-muted-foreground">Risk Level</Label>
												<Select value={stockRiskLevel} onValueChange={setStockRiskLevel}>
													<SelectTrigger className="h-8 text-xs">
														<SelectValue />
													</SelectTrigger>
													<SelectContent>
														<SelectItem value="conservative">Conservative</SelectItem>
														<SelectItem value="moderate">Moderate</SelectItem>
														<SelectItem value="aggressive">Aggressive</SelectItem>
														<SelectItem value="very_aggressive">Very Aggressive</SelectItem>
													</SelectContent>
												</Select>
											</div>

											{/* Time Horizon */}
											<div className="flex flex-col gap-1 min-w-[165px]">
												<Label className="text-xs text-muted-foreground">Time Horizon</Label>
												<Select value={stockTimeHorizon} onValueChange={setStockTimeHorizon}>
													<SelectTrigger className="h-8 text-xs">
														<SelectValue />
													</SelectTrigger>
													<SelectContent>
														<SelectItem value="intraday">⚡ Intraday</SelectItem>
														<SelectItem value="ultra_short_term">🚀 Ultra Short (1-7 days)</SelectItem>
														<SelectItem value="short_term">📈 Short Term (1-3 months)</SelectItem>
														<SelectItem value="medium_term">📊 Medium Term (3-12 months)</SelectItem>
														<SelectItem value="long_term">🎯 Long Term (1+ year)</SelectItem>
													</SelectContent>
												</Select>
											</div>

											{/* Sector */}
											<div className="flex flex-col gap-1 min-w-[140px]">
												<Label className="text-xs text-muted-foreground">Sector</Label>
												<Select value={stockSector} onValueChange={setStockSector}>
													<SelectTrigger className="h-8 text-xs">
														<SelectValue placeholder="All Sectors" />
													</SelectTrigger>
													<SelectContent>
														<SelectItem value="all">All Sectors</SelectItem>
														{(aiFiltersData?.sectors?.length
															? aiFiltersData.sectors
															: [
																	"Banking",
																	"IT",
																	"FMCG",
																	"Pharma",
																	"Energy",
																	"Automobile",
																	"Infrastructure",
																	"Telecom",
																	"Metals",
																	"Consumer",
																	"Power",
																	"Oil & Gas",
																]
														).map((sector) => (
															<SelectItem key={sector} value={sector}>{sector}</SelectItem>
														))}
													</SelectContent>
												</Select>
											</div>

											{/* Market Cap */}
											<div className="flex flex-col gap-1 min-w-[130px]">
												<Label className="text-xs text-muted-foreground">Market Cap</Label>
												<Select value={stockMarketCap} onValueChange={setStockMarketCap}>
													<SelectTrigger className="h-8 text-xs">
														<SelectValue placeholder="All Market Caps" />
													</SelectTrigger>
													<SelectContent>
														<SelectItem value="all">All Market Caps</SelectItem>
														<SelectItem value="Large Cap">Large Cap</SelectItem>
														<SelectItem value="Mid Cap">Mid Cap</SelectItem>
														<SelectItem value="Small Cap">Small Cap</SelectItem>
													</SelectContent>
												</Select>
											</div>

											{/* Investment Amount */}
											<div className="flex flex-col gap-1 min-w-[180px] flex-1">
												<Label className="text-xs text-muted-foreground">
													Amount: {formatCurrencyINR(stockInvestmentAmount[0])}
												</Label>
												<div className="py-1">
													<Slider
														value={stockInvestmentAmount}
														onValueChange={setStockInvestmentAmount}
														min={10000}
														max={1000000}
														step={10000}
													/>
												</div>
											</div>

											{/* AI Analysis toggle */}
											<div className="flex flex-col gap-1 items-center justify-center shrink-0">
												<Label className="text-xs text-muted-foreground" htmlFor="agent-ai-toggle">AI Analysis</Label>
												<Switch
													id="agent-ai-toggle"
													checked={stockIncludeAI}
													onCheckedChange={setStockIncludeAI}
												/>
											</div>

											{/* Generate Button */}
											<Button
												className="h-8 px-4 shrink-0 self-end"
												onClick={handleGenerateAIStocks}
												disabled={generateAIMutation.isPending}
											>
												{generateAIMutation.isPending ? (
													<><RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" />Generating...</>
												) : (
													<><Sparkles className="h-3.5 w-3.5 mr-1.5" />Generate Picks</>
												)}
											</Button>
										</div>
									</Card>

									{/* Results area */}
									<div className="space-y-6">
										{(generateAIMutation.isPending || (quickAILoading && aiRecommendations.length === 0)) && (
											<Card>
												<CardContent className="py-12 text-center">
													<RefreshCw className="h-8 w-8 animate-spin mx-auto text-primary mb-4" />
													<p className="text-muted-foreground">
														Analyzing market data with AI...
													</p>
												</CardContent>
											</Card>
										)}

										{aiRecommendations.length > 0 && (() => {
											const guardedWeights = computeGuardedPortfolioWeights(aiRecommendations, stockRiskLevel);
											const guardLimits = getRiskGuardLimits(stockRiskLevel, aiRecommendations.length);

											return (
											<div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
												<div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b pb-4">
													<div>
														<div className="flex items-center gap-2 mb-1">
															<div className="p-1.5 bg-primary/10 rounded-md">
																<Brain className="h-5 w-5 text-primary" />
															</div>
															<h3 className="text-xl font-bold bg-gradient-to-r from-primary to-primary/60 bg-clip-text text-transparent">
																Portfolio
															</h3>
															<Badge
																className="text-xs flex items-center gap-1 bg-primary text-primary-foreground font-bold px-2 py-0.5"
															>
																<Sparkles className="h-3 w-3" />
																AI
															</Badge>
															<Badge
																variant="outline"
																className="text-xs flex items-center gap-1 border-primary/20 bg-primary/5 text-primary"
															>
																Gemini Powered
															</Badge>
														</div>
														<p className="text-sm text-muted-foreground flex items-center gap-2 mt-2 flex-wrap">
															<span>
																<strong className="text-foreground capitalize">
																	{stockRiskLevel.replace("_", " ")}
																</strong>{" "}
																Risk
															</span>
															<span>•</span>
															<span>
																<strong className="text-foreground capitalize">
																	{stockTimeHorizon.replace("_", " ")}
																</strong>{" "}
																Horizon
															</span>
															<span>•</span>
															<span className="flex items-center gap-1 bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-400 px-2 py-0.5 rounded-full text-xs font-semibold border border-green-200 dark:border-green-800">
																<Landmark className="h-3 w-3" />
																{formatCurrencyINR(stockInvestmentAmount[0])}{" "}
																Allocation
															</span>
														</p>
													</div>

													{/* AI Strategy Actions: Refresh Live Signals, Save to Model Portfolio & View Mode Toggle */}
													<div className="flex items-center gap-2 self-start sm:self-end flex-wrap">
														<Button
															type="button"
															variant="outline"
															size="sm"
															onClick={async () => {
																try {
																	setIsRefreshingPrices(true);
																	await queryClient.fetchQuery({
																		queryKey: ["/api/ai-stock-recommendations/quick"],
																		queryFn: () =>
																			apiRequest("/api/ai-stock-recommendations/quick?fresh=true"),
																	});
																	if (generateAIMutation.data) {
																		handleGenerateAIStocks();
																	}
																	toast({
																		title: "AI Signals Refreshed",
																		description: "Updated Live LTP ticks, dynamic signals & star ratings.",
																	});
																} finally {
																	setIsRefreshingPrices(false);
																}
															}}
															disabled={isRefreshingPrices}
															className="gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 h-8"
														>
															<RefreshCw className={`h-3.5 w-3.5 ${isRefreshingPrices ? "animate-spin" : ""}`} />
															<span>Refresh Live Signals</span>
														</Button>
														<Button
															type="button"
															size="sm"
															onClick={handleOpenSaveModelPortfolio}
															className="gap-1.5 bg-primary text-primary-foreground text-xs shadow-xs hover:bg-primary/90 h-8"
														>
															<Bookmark className="h-3.5 w-3.5" />
															<span>Save as Model Portfolio</span>
														</Button>

														<div className="flex items-center gap-1 border rounded-lg p-0.5 bg-background shadow-xs shrink-0">
															<button
																type="button"
																onClick={() => toggleAiStrategyViewMode("grid")}
																className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all ${
																	aiStrategyViewMode === "grid"
																		? "bg-primary text-primary-foreground shadow-xs font-semibold"
																		: "hover:bg-muted text-muted-foreground hover:text-foreground"
																}`}
																title="Card Grid View"
															>
																<LayoutGrid className="h-3.5 w-3.5" />
																<span>Grid View</span>
															</button>
															<button
																type="button"
																onClick={() => toggleAiStrategyViewMode("table")}
																className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all ${
																	aiStrategyViewMode === "table"
																		? "bg-primary text-primary-foreground shadow-xs font-semibold"
																		: "hover:bg-muted text-muted-foreground hover:text-foreground"
																}`}
																title="Tabular Data View"
															>
																<Table2 className="h-3.5 w-3.5" />
																<span>Tabular View</span>
															</button>
														</div>
													</div>
												</div>

												{/* FASP-AI Decision Support System Banner with Active Guardrail Chips */}
												<div className="flex items-start gap-3 p-3.5 bg-primary/5 border border-primary/20 rounded-xl text-xs">
													<LucideShield className="h-4 w-4 text-primary shrink-0 mt-0.5" />
													<div className="flex-1 space-y-1.5">
														<div className="flex items-center gap-2 flex-wrap">
															<span className="font-semibold text-foreground">
																FASP-AI v3.0 Decision Support Engine
															</span>
															<Badge variant="outline" className="text-[10px] py-0 px-1.5 h-4 border-primary/30 text-primary">
																Deterministic Quants
															</Badge>
															<Badge variant="secondary" className="text-[10px] py-0 px-1.5 h-4 font-normal">
																Max Stock: {guardLimits.maxSingleWeight}%
															</Badge>
															<Badge variant="secondary" className="text-[10px] py-0 px-1.5 h-4 font-normal">
																Max Sector: {guardLimits.maxSectorWeight}%
															</Badge>
															<Badge variant="secondary" className="text-[10px] py-0 px-1.5 h-4 font-normal">
																Min Holding: {guardLimits.minFloor}%
															</Badge>
															<Badge variant="outline" className="text-[10px] py-0 px-1.5 h-4 text-emerald-600 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800">
																✓ 100.00% Guarded
															</Badge>
														</div>
														<p className="text-muted-foreground leading-relaxed">
															Model portfolio weights are generated as algorithmic guidance only per APRE §5.2 concentration rules. Per SEBI IA regulations, 
															target estimates are non-binding and do not guarantee returns. Final execution requires client authorization or RIA/CA confirmation.
														</p>
													</div>
												</div>

												{/* Visual Portfolio Allocation */}
												<div className="bg-card border rounded-xl p-4 shadow-sm">
													<h4 className="text-sm font-medium mb-3 flex items-center gap-2">
														<PieChart className="h-4 w-4 text-muted-foreground" />
														Suggested Portfolio Allocation
													</h4>
													<svg
														className="w-full h-3 rounded-full overflow-hidden bg-muted"
														viewBox="0 0 100 12"
														preserveAspectRatio="none"
													>
														{(() => {
															let currentX = 0;
															return aiRecommendations.map(
																(stock: AIStockRecommendation, idx: number) => {
																	const weight = guardedWeights[stock.id] ?? (100 / aiRecommendations.length);
																	const colors = [
																		"fill-blue-500",
																		"fill-indigo-500",
																		"fill-purple-500",
																		"fill-pink-500",
																		"fill-rose-500",
																		"fill-orange-500",
																		"fill-amber-500",
																		"fill-emerald-500",
																	];
																	const colorClass =
																		colors[idx % colors.length];
																	const x = currentX;
																	currentX += weight;
																	return (
																		<TooltipProvider key={`alloc-${stock.id}`}>
																			<Tooltip>
																				<TooltipTrigger asChild>
																					<rect
																						x={x}
																						y={0}
																						width={Math.max(0.1, weight - 0.5)}
																						height={12}
																						className={`${colorClass} transition-all hover:opacity-80 cursor-pointer`}
																					/>
																				</TooltipTrigger>
																				<TooltipContent>
																					<div className="font-medium">
																						{stock.symbol}
																					</div>
																					<div className="text-xs text-muted-foreground">
																						{weight.toFixed(1)}% (
																						{formatCurrencyINR(
																							stockInvestmentAmount[0] *
																								(weight / 100),
																						)}
																						)
																					</div>
																				</TooltipContent>
																			</Tooltip>
																		</TooltipProvider>
																	);
																},
															);
														})()}
													</svg>
													<div className="flex flex-wrap gap-3 mt-3">
														{aiRecommendations.map(
															(stock: AIStockRecommendation, idx: number) => {
																const weight = guardedWeights[stock.id] ?? (100 / aiRecommendations.length);
																const colors = [
																	"bg-blue-500",
																	"bg-indigo-500",
																	"bg-purple-500",
																	"bg-pink-500",
																	"bg-rose-500",
																	"bg-orange-500",
																	"bg-amber-500",
																	"bg-emerald-500",
																];
																const colorClass = colors[idx % colors.length];
																return (
																	<div
																		key={`legend-${stock.id}`}
																		className="flex items-center gap-1.5 text-xs"
																	>
																		<span
																			className={`w-2 h-2 rounded-full ${colorClass}`}
																		/>
																		<span className="font-medium">
																			{stock.symbol}
																		</span>
																		<span className="text-muted-foreground">
																			{weight.toFixed(0)}%
																		</span>
																	</div>
																);
															},
														)}
													</div>
												</div>

												{aiStrategyViewMode === "table" ? (
													<AIPortfolioStrategyTable
														stocks={aiRecommendations}
														guardedWeights={guardedWeights}
														totalInvestment={stockInvestmentAmount[0]}
														selectedStock={selectedAIStock}
														onSelectStock={(stock) =>
															setSelectedAIStock(
																selectedAIStock?.id === stock.id ? null : stock,
															)
														}
														formatCurrencyINR={formatCurrencyINR}
														formatExactStockPrice={formatExactStockPrice}
														getSignalColor={getSignalColor}
														getSignalText={getSignalText}
														renderStars={renderStars}
													/>
												) : (
													<div className="grid grid-cols-1 md:grid-cols-2 gap-5">
													{aiRecommendations.map(
														(stock: AIStockRecommendation) => {
															const weight = (guardedWeights[stock.id] ?? (100 / aiRecommendations.length)) / 100;
															const allocatedAmount =
																stockInvestmentAmount[0] * weight;
															const dyn = computeDynamicInstrumentSignal({
																currentPrice: stock.currentPrice,
																entryPrice: stock.entryPrice,
																targetPrice: stock.targetPrice,
																stopLoss: stock.stopLoss,
																confidence: stock.confidence,
																baseSignal: stock.signal,
																baseRating: stock.fintekproRating,
																rsi: stock.technicals?.rsi,
																category: "listed_stocks",
															});
															const effectiveSignal = dyn.signal;
															const effectiveRating = dyn.rating;

															return (
																<Card
																	key={stock.id}
																	className={`cursor-pointer overflow-hidden group transition-all duration-300 hover:shadow-md border-t-[3px] ${
																		selectedAIStock?.id === stock.id
																			? "border-t-primary shadow-md ring-1 ring-primary/20"
																			: stock.expectedReturn >= 15
																				? "border-t-green-500"
																				: "border-t-blue-500"
																	}`}
																	onClick={() =>
																		setSelectedAIStock(
																			selectedAIStock?.id === stock.id
																				? null
																				: stock,
																		)
																	}
																>
																	<CardHeader className="pb-2 bg-gradient-to-b from-muted/30 to-transparent">
																		<div className="flex items-start justify-between">
																			<div className="flex-1">
																				<CardTitle className="text-xl flex items-center gap-2 group-hover:text-primary transition-colors">
																					{stock.symbol}
																					<Badge
																						className={`${getSignalColor(effectiveSignal)} shadow-sm`}
																					>
																						{getSignalText(effectiveSignal)}
																					</Badge>
																				</CardTitle>
																				<CardDescription className="line-clamp-1 mt-1 text-sm font-medium">
																					{stock.companyName}
																				</CardDescription>
																				<p className="text-[11px] font-medium text-primary/90 mt-1">
																					Action: {stock.dynamicAction || dyn.action}
																				</p>
																			</div>
																			<div className="bg-background/80 backdrop-blur border px-2 py-1 rounded-md shadow-sm">
																				{renderStars(effectiveRating)}
																			</div>
																		</div>
																	</CardHeader>
																	<CardContent className="pt-4">
																		<div className="flex items-end justify-between mb-5">
																			<div>
																				<div className="flex items-center gap-1 mb-1">
																					<p className="text-xs text-muted-foreground font-medium">
																						Target Potential (Est.)
																					</p>
																					<TooltipProvider>
																						<Tooltip>
																							<TooltipTrigger asChild>
																								<Info className="h-3 w-3 text-muted-foreground/70 cursor-help" />
																							</TooltipTrigger>
																							<TooltipContent className="max-w-xs text-xs">
																								Indicative target upside from entry price based on quantitative valuation models. Not a guaranteed return. Subject to market risks.
																							</TooltipContent>
																						</Tooltip>
																					</TooltipProvider>
																				</div>
																				<p
																					className={`text-2xl font-bold flex items-center gap-1 ${stock.expectedReturn >= 0 ? "text-green-600" : "text-red-600"}`}
																				>
																					{stock.expectedReturn >= 0 ? (
																						<TrendingUp className="h-5 w-5" />
																					) : (
																						<TrendingDown className="h-5 w-5" />
																					)}
																					{stock.expectedReturn >= 0 ? "+" : ""}
																					{stock.expectedReturn}%
																				</p>
																			</div>
																			<div className="text-right">
																				<p className="text-xs text-muted-foreground mb-1 font-medium">
																					Suggested Allocation
																				</p>
																				<p className="text-lg font-bold text-foreground">
																					{formatCurrencyINR(allocatedAmount)}
																				</p>
																			</div>
																		</div>

																		<div className="grid grid-cols-4 gap-1.5 p-2.5 bg-muted/40 rounded-lg border border-border/50 mb-3">
																			<div className="text-center">
																				<p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">
																					Reco Entry
																				</p>
																				<p className="font-semibold text-xs sm:text-sm">
																					{formatExactStockPrice(
																						stock.entryPrice ?? stock.currentPrice,
																					)}
																				</p>
																			</div>
																			<div className="text-center border-l border-border/50">
																				<p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">
																					Live LTP
																				</p>
																				<p className={`font-semibold text-xs sm:text-sm ${
																					Number(stock.currentPrice ?? stock.entryPrice ?? 0) >= Number(stock.entryPrice ?? stock.currentPrice ?? 0)
																						? "text-emerald-600 dark:text-emerald-400"
																						: "text-amber-600 dark:text-amber-400"
																				}`}>
																					{formatExactStockPrice(stock.currentPrice ?? stock.entryPrice)}
																				</p>
																			</div>
																			<div className="text-center border-l border-border/50">
																				<p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">
																					Target
																				</p>
																				<p className="font-semibold text-xs sm:text-sm text-green-600 dark:text-green-400">
																					{formatExactStockPrice(stock.targetPrice)}
																				</p>
																			</div>
																			<div className="text-center border-l border-border/50">
																				<p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">
																					Stop Loss
																				</p>
																				<p className="font-semibold text-xs sm:text-sm text-red-600 dark:text-red-400">
																					{formatExactStockPrice(stock.stopLoss)}
																				</p>
																			</div>
																		</div>

																		{/* Execution Zone Status Badge */}
																		{(() => {
																			const current = Number(stock.currentPrice ?? 0);
																			const entry = Number(stock.entryPrice ?? stock.currentPrice ?? 0);
																			const target = Number(stock.targetPrice ?? 0);
																			const sl = Number(stock.stopLoss ?? 0);

																			if (target > 0 && current >= target) {
																				return null; // Handled by Target Achieved banner below
																			}
																			if (sl > 0 && current <= sl) {
																				return null; // Handled by Stop Loss Hit banner below
																			}
																			if (entry > 0 && current > 0) {
																				const diffPct = ((current - entry) / entry) * 100;
																				if (Math.abs(diffPct) <= 1.5) {
																					return (
																						<div className="flex items-center justify-between px-2.5 py-1 mb-3 rounded-md bg-blue-500/10 border border-blue-500/20 text-[11px] font-medium text-blue-700 dark:text-blue-300">
																							<span className="flex items-center gap-1"><Target className="h-3 w-3 text-blue-500" /> In Buy Zone (±1.5%)</span>
																							<span>{diffPct >= 0 ? `+${diffPct.toFixed(1)}%` : `${diffPct.toFixed(1)}%`} of Reco</span>
																						</div>
																					);
																				}
																				if (diffPct > 1.5) {
																					return (
																						<div className="flex items-center justify-between px-2.5 py-1 mb-3 rounded-md bg-purple-500/10 border border-purple-500/20 text-[11px] font-medium text-purple-700 dark:text-purple-300">
																							<span className="flex items-center gap-1"><TrendingUp className="h-3 w-3 text-purple-500" /> Run-Up Window</span>
																							<span>+{diffPct.toFixed(1)}% from entry</span>
																						</div>
																					);
																				}
																				if (diffPct < -1.5) {
																					return (
																						<div className="flex items-center justify-between px-2.5 py-1 mb-3 rounded-md bg-amber-500/10 border border-amber-500/20 text-[11px] font-medium text-amber-700 dark:text-amber-400">
																							<span className="flex items-center gap-1"><TrendingDown className="h-3 w-3 text-amber-500" /> Pullback / Entry Dip</span>
																							<span>{diffPct.toFixed(1)}% below entry</span>
																						</div>
																					);
																				}
																			}
																			return null;
																		})()}

																		<div className={`flex items-center justify-between text-sm mb-3 px-3 py-2 rounded-md border ${
																			Number(stock.confidence ?? 0) >= 85
																				? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800"
																				: Number(stock.confidence ?? 0) >= 70
																				? "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800"
																				: "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800"
																		}`}>
																			<span className={`font-medium flex items-center gap-1.5 text-xs ${
																				Number(stock.confidence ?? 0) >= 85
																					? "text-emerald-700 dark:text-emerald-400"
																					: Number(stock.confidence ?? 0) >= 70
																					? "text-amber-700 dark:text-amber-400"
																					: "text-red-700 dark:text-red-400"
																			}`}>
																				<BrainCircuit className="h-3.5 w-3.5" />{" "}
																				AI Confidence
																			</span>
																			<div className="flex items-center gap-2 w-32">
																				<Progress
																					value={Number(stock.confidence ?? 0)}
																					className={`h-2 ${
																						Number(stock.confidence ?? 0) >= 85
																							? "[&>div]:bg-emerald-500"
																							: Number(stock.confidence ?? 0) >= 70
																							? "[&>div]:bg-amber-400"
																							: "[&>div]:bg-red-400"
																					}`}
																				/>
																				<span className={`text-xs font-bold ${
																					Number(stock.confidence ?? 0) >= 85
																						? "text-emerald-700 dark:text-emerald-400"
																						: Number(stock.confidence ?? 0) >= 70
																						? "text-amber-600 dark:text-amber-400"
																						: "text-red-600 dark:text-red-400"
																				}`}>
																					{Number(stock.confidence ?? 0)}%
																				</span>
																			</div>
																		</div>

																		{/* Guardrail: Target Reached / Stale Entry Warning */}
																		{Number(stock.currentPrice ?? 0) >= Number(stock.targetPrice ?? 0) && Number(stock.targetPrice ?? 0) > 0 && (
																			<div className="flex items-center gap-1.5 mb-3 px-2.5 py-1.5 bg-emerald-500/10 border border-emerald-500/30 rounded-md text-[11px] text-emerald-800 dark:text-emerald-300 font-medium">
																				<CheckCircle className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
																				<span>Target Achieved (LTP: ₹{Number(stock.currentPrice).toFixed(2)}) — Profit Booking or Trailing Stop Recommended</span>
																			</div>
																		)}

																		{/* Guardrail: Stop Loss Hit Warning */}
																		{Boolean(stock.stopLoss && Number(stock.currentPrice ?? 0) <= Number(stock.stopLoss) && Number(stock.stopLoss) > 0) && (
																			<div className="flex items-center gap-1.5 mb-3 px-2.5 py-1.5 bg-red-500/10 border border-red-500/30 rounded-md text-[11px] text-red-800 dark:text-red-300 font-medium">
																				<AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
																				<span>Stop Loss Triggered (LTP: ₹{Number(stock.currentPrice).toFixed(2)}) — Risk Limit Reached</span>
																			</div>
																		)}

																		{/* Guardrail: Downgrade notice if confidence is below high threshold */}
																		{Number(stock.confidence ?? 0) < 75 && (
																			<div className="flex items-center gap-1.5 mb-3 px-2.5 py-1.5 bg-amber-500/10 border border-amber-500/20 rounded-md text-[11px] text-amber-700 dark:text-amber-400">
																				<AlertTriangle className="h-3 w-3 shrink-0" />
																				<span>Advisory Downgrade: Moderate Conviction — RIA Review Advised</span>
																			</div>
																		)}

																		<div className="flex items-center gap-2 flex-wrap">
																			<Badge
																				variant="secondary"
																				className="text-xs bg-muted hover:bg-muted/80 text-muted-foreground"
																			>
																				{stock.sector}
																			</Badge>
																			<Badge
																				variant="secondary"
																				className="text-xs bg-muted hover:bg-muted/80 text-muted-foreground"
																			>
																				{stock.marketCap && stock.marketCap !== "Unknown"
																					? stock.marketCap
																					: (stock.sector?.toLowerCase().includes("sme") ? "Micro Cap" : "Mid Cap")}
																			</Badge>
																			<Badge
																				variant="outline"
																				className="text-xs flex items-center gap-1 border-muted-foreground/30 text-muted-foreground"
																			>
																				<Clock className="h-3 w-3" />
																				{stock.timeHorizon?.replace(/_/g, " ") ?? "Medium"}
																			</Badge>
																		</div>
																	</CardContent>
																</Card>
															);
														},
													)}
												</div>
												)}

												{/* SEBI Compliance & Risk Disclosure */}
												<div className="p-4 bg-muted/40 border border-border/60 rounded-xl text-xs text-muted-foreground space-y-1.5">
													<div className="flex items-center gap-2 font-medium text-foreground">
														<AlertCircle className="h-4 w-4 text-amber-500" />
														<span>Mandatory SEBI Risk & Volatility Disclosure</span>
													</div>
													<p className="leading-relaxed">
														Investments in securities are subject to market risks. Read all scheme-related and offering documents carefully before investing. FintekPro AI operates strictly as a decision support system and does not execute autonomous trades. Historical metrics, alpha scores, and projected targets do not assure future outcomes.
													</p>
												</div>
											</div>
										);
									})()}

										{selectedAIStock && (() => {
											const detailDyn = computeDynamicInstrumentSignal({
												currentPrice: selectedAIStock.currentPrice,
												entryPrice: selectedAIStock.entryPrice,
												targetPrice: selectedAIStock.targetPrice,
												stopLoss: selectedAIStock.stopLoss,
												confidence: selectedAIStock.confidence,
												baseSignal: selectedAIStock.signal,
												baseRating: selectedAIStock.fintekproRating,
												rsi: selectedAIStock.technicals?.rsi,
												category: "listed_stocks",
											});
											return (
											<Card>
												<CardHeader>
													<div className="flex items-center justify-between gap-2 flex-wrap">
														<CardTitle className="flex items-center gap-2 flex-wrap">
															<span>{selectedAIStock.symbol} - Detailed Analysis</span>
															<Badge className={`${getSignalColor(detailDyn.signal)} text-xs`}>
																{getSignalText(detailDyn.signal)}
															</Badge>
															<div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted border text-xs font-medium">
																{renderStars(detailDyn.rating)}
															</div>
														</CardTitle>
														<Button
															variant="ghost"
															size="sm"
															onClick={() => setSelectedAIStock(null)}
														>
															Close
														</Button>
													</div>
													<CardDescription className="flex items-center justify-between gap-2 flex-wrap">
														<span>{selectedAIStock.companyName}</span>
														<span className="text-xs font-medium text-primary">
															Recommended Action: {selectedAIStock.dynamicAction || detailDyn.action}
														</span>
													</CardDescription>
												</CardHeader>
												<CardContent>
													<Tabs defaultValue="overview">
														<ScrollableTabsList>
															<TabsTrigger value="overview">
																Overview
															</TabsTrigger>
															<TabsTrigger value="chart">
																Chart
															</TabsTrigger>
															<TabsTrigger value="fundamentals">
																Fundamentals
															</TabsTrigger>
															<TabsTrigger value="technicals">
																Technicals
															</TabsTrigger>
															<TabsTrigger value="tax">Tax Impact</TabsTrigger>
														</ScrollableTabsList>

														<TabsContent value="chart" className="mt-4 space-y-4">
															<MarketChart
																symbol={selectedAIStock.symbol}
																title={`${selectedAIStock.symbol} - ${selectedAIStock.companyName}`}
																height={380}
															/>
														</TabsContent>

														<TabsContent
															value="overview"
															className="space-y-4 mt-4"
														>
															<div className="p-4 bg-muted/50 rounded-lg">
																<h4 className="font-semibold mb-2 flex items-center gap-2">
																	<Brain className="h-4 w-4" />
																	AI Rationale
																</h4>
																<p className="text-sm text-muted-foreground">
																	{parseRationale(selectedAIStock.rationale)}
																</p>
															</div>
															<div className="grid grid-cols-2 gap-4">
																<div>
																	<h4 className="font-semibold mb-2 flex items-center gap-2 text-green-600">
																		<CheckCircle className="h-4 w-4" />
																		Key Factors
																	</h4>
																	<ul className="space-y-1">
																		{selectedAIStock.keyFactors.map(
																			(factor, i) => (
																				<li
																					key={i}
																					className="text-sm flex items-start gap-2"
																				>
																					<ArrowUpRight className="h-4 w-4 mt-0.5 text-green-600 flex-shrink-0" />
																					{factor}
																				</li>
																			),
																		)}
																	</ul>
																</div>
																<div>
																	<h4 className="font-semibold mb-2 flex items-center gap-2 text-amber-600">
																		<AlertTriangle className="h-4 w-4" />
																		Risk Factors
																	</h4>
																	<ul className="space-y-1">
																		{selectedAIStock.riskFactors.map(
																			(risk, i) => (
																				<li
																					key={i}
																					className="text-sm flex items-start gap-2"
																				>
																					<ArrowDownRight className="h-4 w-4 mt-0.5 text-amber-600 flex-shrink-0" />
																					{risk}
																				</li>
																			),
																		)}
																	</ul>
																</div>
															</div>
															<Separator />
															<div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-center">
																<div>
																	<p className="text-xs text-muted-foreground mb-1">
																		Reco Entry
																	</p>
																	<p className="font-semibold">
																		{formatExactStockPrice(
																			selectedAIStock.entryPrice,
																		)}
																	</p>
																</div>
																<div>
																	<p className="text-xs text-muted-foreground mb-1">
																		Live LTP
																	</p>
																	<p className="font-semibold text-blue-600 dark:text-blue-400">
																		{formatExactStockPrice(
																			selectedAIStock.currentPrice ?? selectedAIStock.entryPrice,
																		)}
																	</p>
																</div>
																<div>
																	<p className="text-xs text-muted-foreground mb-1">
																		Target Price
																	</p>
																	<p className="font-semibold text-green-600">
																		{formatExactStockPrice(
																			selectedAIStock.targetPrice,
																		)}
																	</p>
																</div>
																<div>
																	<p className="text-xs text-muted-foreground mb-1">
																		Stop Loss
																	</p>
																	<p className="font-semibold text-red-600">
																		{formatExactStockPrice(
																			selectedAIStock.stopLoss,
																		)}
																	</p>
																</div>
																<div>
																	<p className="text-xs text-muted-foreground mb-1">
																		Risk Score
																	</p>
																	<p className="font-semibold">
																		{selectedAIStock.riskScore}/10
																	</p>
																</div>
															</div>
														</TabsContent>

														<TabsContent value="fundamentals" className="mt-4">
															<div className="grid grid-cols-3 gap-4">
																<div className="p-4 border rounded-lg text-center">
																	<p className="text-xs text-muted-foreground">
																		P/E Ratio
																	</p>
																	<p className="text-xl font-bold">
																		{selectedAIStock.fundamentals.peRatio?.toFixed(
																			2,
																		) || "N/A"}
																	</p>
																</div>
																<div className="p-4 border rounded-lg text-center">
																	<p className="text-xs text-muted-foreground">
																		P/B Ratio
																	</p>
																	<p className="text-xl font-bold">
																		{selectedAIStock.fundamentals.pbRatio?.toFixed(
																			2,
																		) || "N/A"}
																	</p>
																</div>
																<div className="p-4 border rounded-lg text-center">
																	<p className="text-xs text-muted-foreground">
																		ROE
																	</p>
																	<p className="text-xl font-bold">
																		{selectedAIStock.fundamentals.roe != null
																			? `${selectedAIStock.fundamentals.roe.toFixed(1)}%`
																			: "N/A"}
																	</p>
																</div>
																<div className="p-4 border rounded-lg text-center">
																	<p className="text-xs text-muted-foreground">
																		ROCE
																	</p>
																	<p className="text-xl font-bold">
																		{selectedAIStock.fundamentals.roce != null
																			? `${selectedAIStock.fundamentals.roce.toFixed(1)}%`
																			: "N/A"}
																	</p>
																</div>
																<div className="p-4 border rounded-lg text-center">
																	<p className="text-xs text-muted-foreground">
																		EPS
																	</p>
																	<p className="text-xl font-bold">
																		{selectedAIStock.fundamentals.eps != null
																			? `₹${selectedAIStock.fundamentals.eps.toFixed(2)}`
																			: "N/A"}
																	</p>
																</div>
																<div className="p-4 border rounded-lg text-center">
																	<p className="text-xs text-muted-foreground">
																		Dividend Yield
																	</p>
																	<p className="text-xl font-bold">
																		{selectedAIStock.fundamentals.dividendYield != null
																			? `${selectedAIStock.fundamentals.dividendYield.toFixed(2)}%`
																			: "N/A"}
																	</p>
																</div>
															</div>
															<div className="mt-4 p-4 bg-muted/50 rounded-lg">
																<h4 className="font-semibold mb-2">
																	Historical Returns
																</h4>
																<div className="grid grid-cols-4 gap-4 text-center">
																	<div>
																		<p className="text-xs text-muted-foreground">
																			1 Month
																		</p>
																		<p
																			className={`font-semibold ${(selectedAIStock.returns.returns1M || 0) >= 0 ? "text-green-600" : "text-red-600"}`}
																		>
																			{formatPercentValue(
																				selectedAIStock.returns.returns1M,
																			)}
																		</p>
																	</div>
																	<div>
																		<p className="text-xs text-muted-foreground">
																			3 Months
																		</p>
																		<p
																			className={`font-semibold ${(selectedAIStock.returns.returns3M || 0) >= 0 ? "text-green-600" : "text-red-600"}`}
																		>
																			{formatPercentValue(
																				selectedAIStock.returns.returns3M,
																			)}
																		</p>
																	</div>
																	<div>
																		<p className="text-xs text-muted-foreground">
																			6 Months
																		</p>
																		<p
																			className={`font-semibold ${(selectedAIStock.returns.returns6M || 0) >= 0 ? "text-green-600" : "text-red-600"}`}
																		>
																			{formatPercentValue(
																				selectedAIStock.returns.returns6M,
																			)}
																		</p>
																	</div>
																	<div>
																		<p className="text-xs text-muted-foreground">
																			1 Year
																		</p>
																		<p
																			className={`font-semibold ${(selectedAIStock.returns.returns1Y || 0) >= 0 ? "text-green-600" : "text-red-600"}`}
																		>
																			{formatPercentValue(
																				selectedAIStock.returns.returns1Y,
																			)}
																		</p>
																	</div>
																</div>
															</div>
														</TabsContent>

														<TabsContent value="technicals" className="mt-4">
															<div className="grid grid-cols-3 gap-4">
																<div className="p-4 border rounded-lg text-center">
																	<p className="text-xs text-muted-foreground">
																		RSI
																	</p>
																	<p
																		className={`text-xl font-bold ${selectedAIStock.technicals.rsi > 70 ? "text-red-600" : selectedAIStock.technicals.rsi < 30 ? "text-green-600" : ""}`}
																	>
																		{selectedAIStock.technicals.rsi.toFixed(0)}
																	</p>
																	<p className="text-xs text-muted-foreground">
																		{selectedAIStock.technicals.rsi > 70
																			? "Overbought"
																			: selectedAIStock.technicals.rsi < 30
																				? "Oversold"
																				: "Neutral"}
																	</p>
																</div>
																<div className="p-4 border rounded-lg text-center">
																	<p className="text-xs text-muted-foreground">
																		MACD
																	</p>
																	<p
																		className={`text-xl font-bold ${selectedAIStock.technicals.macd === "Bullish" ? "text-green-600" : selectedAIStock.technicals.macd === "Bearish" ? "text-red-600" : ""}`}
																	>
																		{selectedAIStock.technicals.macd}
																	</p>
																</div>
																<div className="p-4 border rounded-lg text-center">
																	<p className="text-xs text-muted-foreground">
																		Volume Trend
																	</p>
																	<p className="text-xl font-bold">
																		{selectedAIStock.technicals.volumeTrend}
																	</p>
																</div>
															</div>
															<div className="mt-4 grid grid-cols-2 gap-4">
																<div className="p-4 border rounded-lg">
																	<h4 className="font-semibold mb-2">
																		Moving Averages
																	</h4>
																	<div className="space-y-2">
																		<div className="flex justify-between">
																			<span className="text-sm text-muted-foreground">
																				50 DMA
																			</span>
																			<span className="font-medium">
																				{formatCurrencyINR(
																					selectedAIStock.technicals
																						.movingAvg50,
																				)}
																			</span>
																		</div>
																		<div className="flex justify-between">
																			<span className="text-sm text-muted-foreground">
																				200 DMA
																			</span>
																			<span className="font-medium">
																				{formatCurrencyINR(
																					selectedAIStock.technicals
																						.movingAvg200,
																				)}
																			</span>
																		</div>
																	</div>
																</div>
																<div className="p-4 border rounded-lg">
																	<h4 className="font-semibold mb-2">
																		52 Week Range
																	</h4>
																	<div className="space-y-2">
																		<div className="flex justify-between">
																			<span className="text-sm text-muted-foreground">
																				High
																			</span>
																			<span className="font-medium text-green-600">
																				{formatCurrencyINR(
																					selectedAIStock.technicals.weekHigh52,
																				)}
																			</span>
																		</div>
																		<div className="flex justify-between">
																			<span className="text-sm text-muted-foreground">
																				Low
																			</span>
																			<span className="font-medium text-red-600">
																				{formatCurrencyINR(
																					selectedAIStock.technicals.weekLow52,
																				)}
																			</span>
																		</div>
																	</div>
																</div>
															</div>
														</TabsContent>

														<TabsContent value="tax" className="mt-4">
															<div className="p-4 bg-blue-50 dark:bg-blue-950 rounded-lg mb-4">
																<h4 className="font-semibold mb-2 flex items-center gap-2">
																	<Coins className="h-4 w-4" />
																	Tax Implications
																</h4>
																<p className="text-sm">
																	{selectedAIStock.taxImplications.taxTip}
																</p>
															</div>
															<div className="grid grid-cols-2 gap-4">
																<div className="p-4 border rounded-lg">
																	<h4 className="font-semibold mb-3">
																		Short-Term Capital Gains
																	</h4>
																	<div className="space-y-2">
																		<div className="flex justify-between">
																			<span className="text-sm text-muted-foreground">
																				Holding Period
																			</span>
																			<span className="font-medium">
																				≤ 12 months
																			</span>
																		</div>
																		<div className="flex justify-between">
																			<span className="text-sm text-muted-foreground">
																				Tax Rate
																			</span>
																			<span className="font-medium text-red-600">
																				{
																					selectedAIStock.taxImplications
																						.stcgRate
																				}
																				%
																			</span>
																		</div>
																	</div>
																</div>
																<div className="p-4 border rounded-lg">
																	<h4 className="font-semibold mb-3">
																		Long-Term Capital Gains
																	</h4>
																	<div className="space-y-2">
																		<div className="flex justify-between">
																			<span className="text-sm text-muted-foreground">
																				Holding Period
																			</span>
																			<span className="font-medium">
																				&gt; 12 months
																			</span>
																		</div>
																		<div className="flex justify-between">
																			<span className="text-sm text-muted-foreground">
																				Tax Rate
																			</span>
																			<span className="font-medium text-green-600">
																				{
																					selectedAIStock.taxImplications
																						.ltcgRate
																				}
																				%
																			</span>
																		</div>
																		<div className="flex justify-between">
																			<span className="text-sm text-muted-foreground">
																				Exemption
																			</span>
																			<span className="font-medium">
																				{formatCurrencyINR(
																					selectedAIStock.taxImplications
																						.ltcgExemption,
																				)}
																			</span>
																		</div>
																	</div>
																</div>
															</div>
														</TabsContent>
													</Tabs>
												</CardContent>
											</Card>
											);
										})()}

										{!generateAIMutation.isPending &&
											!quickAILoading &&
											aiRecommendations.length === 0 && (
												<Card>
													<CardContent className="py-16 text-center">
														<Brain className="h-12 w-12 mx-auto text-primary/60 mb-4 animate-pulse" />
														<h3 className="text-lg font-semibold mb-2">
															Ready to Build AI Portfolio Strategy
														</h3>
														<p className="text-muted-foreground mb-4 max-w-md mx-auto text-sm">
															Adjust your risk preferences, time horizon, and target investment allocation above, then click <strong>Generate Picks</strong> to construct a Gemini-powered model portfolio with institutional risk guardrails.
														</p>
														<Button
															onClick={handleGenerateAIStocks}
															className="gap-2"
														>
															<Sparkles className="h-4 w-4" />
															Generate Portfolio
														</Button>
													</CardContent>
												</Card>
											)}
									</div>
								</div>
							) : filteredTodayPicks.length === 0 ? (
								todayCategoryFilter === "pre_ipo" ? (
									<div className="space-y-6">
										<div className="p-4 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50/50 dark:bg-purple-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
											<div className="flex items-center gap-3">
												<div className="p-2 rounded-lg bg-purple-100 dark:bg-purple-900 text-purple-700 dark:text-purple-300">
													<Building2 className="h-5 w-5" />
												</div>
												<div>
													<h4 className="text-sm font-bold text-purple-950 dark:text-purple-100">Pre-IPO Opportunities</h4>
													<p className="text-xs text-purple-700 dark:text-purple-300">No new Pre-IPO pick issued today. Browse active DRHP filings and the Pre-IPO pipeline below.</p>
												</div>
											</div>
											<Button
												size="sm"
												variant="outline"
												className="border-purple-300 dark:border-purple-700 text-purple-800 dark:text-purple-200 text-xs shrink-0"
												onClick={() => catchupMutation.mutate()}
												disabled={catchupMutation.isPending}
											>
												<RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${catchupMutation.isPending ? "animate-spin" : ""}`} />
												Check for New Picks
											</Button>
										</div>
										{renderUpcomingPreIpoRadar()}
									</div>
								) : todayCategoryFilter === "ipo" ? (
									<div className="space-y-6">
										{renderLiveIpoDesk()}
									</div>
								) : (
								<div className="flex flex-col items-center justify-center py-16 px-4 text-center">
									<div className="w-16 h-16 rounded-2xl bg-muted/60 flex items-center justify-center mb-4">
										{todayCategoryFilter === "ipo" ? (
											<Rocket className="h-8 w-8 text-muted-foreground/60" />
										) : todayCategoryFilter === "unlisted" ? (
											<Building2 className="h-8 w-8 text-muted-foreground/60" />
										) : todayCategoryFilter === "derivatives" ? (
											<Activity className="h-8 w-8 text-muted-foreground/60" />
										) : todayCategoryFilter === "global_stocks" ? (
											<Globe className="h-8 w-8 text-muted-foreground/60" />
										) : todayCategoryFilter === "sgb" ? (
											<Coins className="h-8 w-8 text-muted-foreground/60" />
										) : todayCategoryFilter === "fixed_deposits" ? (
											<LucideShield className="h-8 w-8 text-muted-foreground/60" />
										) : todayCategoryFilter === "commodities" ? (
											<Flame className="h-8 w-8 text-muted-foreground/60" />
										) : (
											<Sparkles className="h-8 w-8 text-muted-foreground/60" />
										)}
									</div>
									<h3 className="text-base font-semibold mb-1">
										No Picks{" "}
										{todayCategoryFilter !== "all"
											? `for ${categoryLabels[todayCategoryFilter] || todayCategoryFilter}`
											: "Yet Today"}
									</h3>
									<p className="text-sm text-muted-foreground max-w-xs">
										{todayCategoryFilter === "ipo"
											? "Live IPO opportunities are active public offerings open for bidding with calculated listing gains."
											: todayCategoryFilter === "unlisted"
												? "Unlisted and Pre-IPO opportunities are selected from high-growth companies preparing for public listing, backed by institutional funding and MCA financial compliance."
												: todayCategoryFilter === "derivatives"
													? "F&O picks require live NSE options chain data. They are generated when market conditions indicate a clear directional opportunity."
													: todayCategoryFilter === "global_stocks"
														? "Global stock picks are generated from international instruments data. Ensure the global instruments DB is seeded with live prices."
														: todayCategoryFilter === "sgb"
															? "Sovereign Gold Bond picks are only generated during active SGB issue windows (open/upcoming tranches)."
															: todayCategoryFilter === "fixed_deposits"
																? "Fixed Deposit picks are generated from the instrument master. Ensure FD instruments are seeded in the database."
																: todayCategoryFilter === "etfs"
																	? 'ETF picks require instruments with assetClass="etf" and a non-null lastPrice in the instrument master.'
																	: todayCategoryFilter === "commodities"
																		? "Commodity picks evaluate high-conviction MCX Bullion, Energy, Base Metals, and NCDEX Agri contracts with 2:1 risk-to-reward discipline."
																		: "Picks are generated automatically each morning at 9 AM IST based on market analysis."}
									</p>
									<p className="text-xs text-muted-foreground/60 mt-2">
										Next auto-generation: 9:00 AM IST
									</p>
								</div>
								)
							) : (
								(() => {
									if (viewMode === "table") {
										return (
											<div className="space-y-6">
												<PicksTable
													picks={filteredTodayPicks}
													onRowClick={setSelectedPick}
												/>
												{todayCategoryFilter === "pre_ipo" && renderUpcomingPreIpoRadar()}
												{todayCategoryFilter === "ipo" && renderLiveIpoDesk()}
											</div>
										);
									}

									// For listed_stocks: sector-grouped view (with fallback to flat grid). For all others: flat grid.
									if (
										todayCategoryFilter === "listed_stocks" ||
										todayCategoryFilter === "all"
									) {
										const stockPicks = filteredTodayPicks.filter(
											(p) => p.category === "listed_stocks",
										);
										const nonStockPicks = filteredTodayPicks.filter(
											(p) => p.category !== "listed_stocks",
										);
										const sectorGroups = groupByBroadSector(stockPicks);
										const hasSectorData = sectorGroups.some(
											(g) => g.sector !== null,
										);

										return (
											<div className="space-y-6">
												{stockPicks.length > 0 && (
													hasSectorData ? (
														<div className="space-y-4">
															{/* Sector allocation bar */}
															{sectorGroups.filter((g) => g.sector).length >= 2 && (
																<div className="bg-card border rounded-xl p-4 shadow-sm">
																	<h4 className="text-xs font-medium text-muted-foreground mb-2 uppercase tracking-wide flex items-center gap-1.5">
																		<PieChart className="h-3 w-3" /> Sector
																		Diversity
																		<span className="ml-auto flex items-center gap-1 text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full text-xs">
																			<span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
																			{
																				sectorGroups.filter((g) => g.sector)
																					.length
																			}{" "}
																			Sectors Covered
																		</span>
																	</h4>
																	<div className="flex h-2.5 rounded-full overflow-hidden gap-0.5 mb-3">
																		{sectorGroups
																			.filter((g) => g.sector)
																			.map((g) => (
																				<TooltipProvider key={g.sector!.id}>
																					<Tooltip>
																						<TooltipTrigger asChild>
																							<SectorBarSegment
																								color={g.sector!.color}
																								flex={g.picks.length}
																								className="h-full rounded-sm transition-all hover:opacity-80 cursor-default"
																							/>
																						</TooltipTrigger>
																						<TooltipContent>
																							<div className="font-medium">
																								{g.sector!.icon} {g.sector!.label}
																							</div>
																							<div className="text-xs text-muted-foreground">
																								{g.picks
																									.map((p) => p.symbol)
																									.join(", ")}
																							</div>
																						</TooltipContent>
																					</Tooltip>
																				</TooltipProvider>
																			))}
																	</div>
																	<div className="flex flex-wrap gap-3">
																		{sectorGroups
																			.filter((g) => g.sector)
																			.map((g) => (
																				<div
																					key={g.sector!.id}
																					className="flex items-center gap-1.5 text-xs"
																				>
																					<SectorDot
																						color={g.sector!.color}
																						className="w-2 h-2 rounded-full"
																					/>
																					<span>
																						{g.sector!.icon} {g.sector!.label}
																					</span>
																					<span className="text-muted-foreground">
																						·{" "}
																						{g.picks
																							.map((p) => p.symbol)
																							.join(", ")}
																					</span>
																				</div>
																			))}
																	</div>
																</div>
															)}

															{/* Per-sector groups */}
															{sectorGroups.map((group, gi) => (
																<div
																	key={group.sector?.id ?? `other-${gi}`}
																	className="space-y-3"
																>
																	<SectorHeader
																		color={
																			group.sector
																				? group.sector.color
																				: "hsl(var(--muted))"
																		}
																		textColor={
																			group.sector
																				? "#fff"
																				: "hsl(var(--muted-foreground))"
																		}
																		className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-semibold"
																	>
																		<span>{group.sector?.icon ?? "📊"}</span>
																		<span>
																			{group.sector?.label ?? "Other Sectors"}
																		</span>
																		<span className="ml-auto opacity-80 text-xs font-normal">
																			{group.picks.length} pick
																			{group.picks.length > 1 ? "s" : ""}
																		</span>
																	</SectorHeader>
																	<div className="grid gap-4 grid-cols-1">
																		{group.picks.map((pick, index) => (
																			<PickCard
																				key={`today-gs-${pick.id}-${gi}-${index}`}
																				pick={pick}
																				isWatchlisted={watchlistPickIds.has(
																					pick.id,
																				)}
																				isSelected={selectedPickIds.has(pick.id)}
																				onSelectToggle={handleSelectToggle}
																				onAddToWatchlist={(id) =>
																					addToWatchlistMutation.mutate(id)
																				}
																				onRemoveFromWatchlist={(id) =>
																					removeFromWatchlistMutation.mutate(id)
																				}
																				onShareEmail={(id) =>
																					handleShare(id, "email")
																				}
																				onShareWhatsApp={(id) =>
																					handleShare(id, "whatsapp")
																				}
																				onShareClients={handleShareWithClients}
																				onClick={setSelectedPick}
																				onFaspExplain={(p) => setFaspModalPick(p)}
																			/>
																		))}
																	</div>
																</div>
															))}
														</div>
													) : (
														/* Fallback when no sector metadata: render flat list of stock picks */
														<div className="grid gap-4 grid-cols-1">
															{stockPicks.map((pick, index) => (
																<PickCard
																	key={`today-stock-flat-${pick.id}-${index}`}
																	pick={pick}
																	isWatchlisted={watchlistPickIds.has(
																		pick.id,
																	)}
																	isSelected={selectedPickIds.has(pick.id)}
																	onSelectToggle={handleSelectToggle}
																	onAddToWatchlist={(id) =>
																		addToWatchlistMutation.mutate(id)
																	}
																	onRemoveFromWatchlist={(id) =>
																		removeFromWatchlistMutation.mutate(id)
																	}
																	onShareEmail={(id) =>
																		handleShare(id, "email")
																	}
																	onShareWhatsApp={(id) =>
																		handleShare(id, "whatsapp")
																	}
																	onShareClients={handleShareWithClients}
																	onClick={setSelectedPick}
																	onFaspExplain={(p) => setFaspModalPick(p)}
																/>
															))}
														</div>
													)
												)}

												{/* Non-stock picks (when "All" tab) — grid */}
												{nonStockPicks.length > 0 && (
													<div className="grid gap-4 grid-cols-1">
														{nonStockPicks.map((pick, index) => (
															<PickCard
																key={`today-ns-${pick.id}-${index}`}
																pick={pick}
																isWatchlisted={watchlistPickIds.has(pick.id)}
																isSelected={selectedPickIds.has(pick.id)}
																onSelectToggle={handleSelectToggle}
																onAddToWatchlist={(id) =>
																	addToWatchlistMutation.mutate(id)
																}
																onRemoveFromWatchlist={(id) =>
																	removeFromWatchlistMutation.mutate(id)
																}
																onShareEmail={(id) => handleShare(id, "email")}
																onShareWhatsApp={(id) =>
																	handleShare(id, "whatsapp")
																}
																onShareClients={handleShareWithClients}
																onClick={setSelectedPick}
																onFaspExplain={(p) => setFaspModalPick(p)}
															/>
														))}
													</div>
												)}
											</div>
										);
									}

									// Flat grid for all other categories
									return (
										<div className="space-y-4">
										{/* Unlisted: Pre-IPO Pipeline summary banner */}
										{todayCategoryFilter === "unlisted" && filteredTodayPicks.length > 0 && (() => {
											const preIpoPicks = filteredTodayPicks.filter(isUnlistedOrPreIpo);
											if (preIpoPicks.length === 0) return null;
											const avgGmp = preIpoPicks.reduce((sum, p) => sum + (Number((p.keyMetrics as any)?.gmpPercentage) || 0), 0) / (preIpoPicks.length || 1);
											const stageCounts = preIpoPicks.reduce((acc, p) => {
												const info = getPickRegulatoryStageInfo(p);
												acc[info.key] = (acc[info.key] || 0) + 1;
												return acc;
											}, {} as Record<string, number>);
											return (
												<div className="rounded-xl border border-purple-200 dark:border-purple-800 bg-gradient-to-r from-purple-50 to-indigo-50 dark:from-purple-950/30 dark:to-indigo-950/30 p-4">
													<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
														<div className="flex items-center gap-2">
															<div className="p-1.5 rounded-lg bg-purple-100 dark:bg-purple-900">
																<Building2 className="h-4 w-4 text-purple-700 dark:text-purple-300" />
															</div>
															<div>
																<p className="text-sm font-bold text-purple-900 dark:text-purple-100">Unlisted & Pre-IPO Opportunities</p>
																<p className="text-xs text-purple-600 dark:text-purple-400">{preIpoPicks.length} active unlisted & pre-IPO pick{preIpoPicks.length !== 1 ? "s" : ""} · Accredited Investors Only</p>
															</div>
														</div>
														{avgGmp > 0 && (
															<div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-100 dark:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800">
																<TrendingUp className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-300" />
																<span className="text-xs font-bold text-emerald-800 dark:text-emerald-200">Avg. GMP +{avgGmp.toFixed(1)}%</span>
															</div>
														)}
													</div>
													{Object.keys(stageCounts).length > 0 && (
														<div className="flex flex-wrap gap-2 mb-3">
															{Object.entries(stageCounts).map(([stageKey, count]) => {
																const config = REGULATORY_STAGES[stageKey as RegulatoryStage] || getRegulatoryStageConfig(stageKey);
																return (
																	<span
																		key={stageKey}
																		className={`text-[10px] px-2.5 py-0.5 rounded-full font-semibold border flex items-center gap-1 shadow-sm ${config.badgeBg} ${config.badgeText} ${config.badgeBorder}`}
																	>
																		<span className={`w-1.5 h-1.5 rounded-full ${config.dotColor}`} />
																		{config.badgeLabel}: {count}
																	</span>
																);
															})}
														</div>
													)}
													<div className="flex items-start gap-1.5 p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800">
														<AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
														<p className="text-[10px] text-amber-800 dark:text-amber-200 leading-relaxed">
															<span className="font-bold">SEBI Regulatory Disclosure:</span> Pre-IPO investments are speculative, illiquid, and carry high risk including total loss of principal. These recommendations are for informational purposes only and do not constitute investment advice. Suitability is subject to KYC, Accredited Investor eligibility, and individual risk assessment.
														</p>
													</div>
												</div>
											);
										})()}
										<div className="grid gap-4 grid-cols-1">
											{filteredTodayPicks.map((pick, index) => (
												<PickCard
													key={`today-flat-${pick.id}-${index}`}
													pick={pick}
													isWatchlisted={watchlistPickIds.has(pick.id)}
													isSelected={selectedPickIds.has(pick.id)}
													onSelectToggle={handleSelectToggle}
													onAddToWatchlist={(id) =>
														addToWatchlistMutation.mutate(id)
													}
													onRemoveFromWatchlist={(id) =>
														removeFromWatchlistMutation.mutate(id)
													}
													onShareEmail={(id) => handleShare(id, "email")}
													onShareWhatsApp={(id) => handleShare(id, "whatsapp")}
													onShareClients={handleShareWithClients}
													onClick={setSelectedPick}
													onFaspExplain={(p) => setFaspModalPick(p)}
												/>
											))}
										</div>
										{todayCategoryFilter === "pre_ipo" && renderUpcomingPreIpoRadar()}
										{todayCategoryFilter === "ipo" && renderLiveIpoDesk()}
										</div>
									);
								})()
							)}
						</CardContent>
					</Card>
				</TabsContent>

				<TabsContent value="live" className="space-y-4">
					<Card>
						<CardHeader>
							<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
								<div>
									<CardTitle>Live Recommendations</CardTitle>
									<CardDescription>
										Active picks being tracked for target/stoploss
									</CardDescription>
								</div>
								<div className="flex items-center gap-2">
									{/* View toggle */}
									<div className="flex items-center gap-1 border rounded-lg p-0.5">
										<button
											onClick={() => toggleViewMode("grid")}
											className={`p-1.5 rounded-md transition-colors ${viewMode === "grid" ? "bg-primary text-primary-foreground" : "hover:bg-muted text-muted-foreground"}`}
											title="Card view"
										>
											<LayoutGrid className="h-3.5 w-3.5" />
										</button>
										<button
											onClick={() => toggleViewMode("table")}
											className={`p-1.5 rounded-md transition-colors ${viewMode === "table" ? "bg-primary text-primary-foreground" : "hover:bg-muted text-muted-foreground"}`}
											title="Table view"
										>
											<Table2 className="h-3.5 w-3.5" />
										</button>
									</div>

									{/* On-demand Live Exchange Prices Refresh */}
									<Button
										variant="outline"
										size="sm"
										onClick={async () => {
											try {
												setIsRefreshingPrices(true);
												await authedFetch("/api/picks/refresh-prices", { method: "POST" }).catch(() => {});
												await Promise.all([
													queryClient.invalidateQueries({ queryKey: ["/api/picks/today"] }),
													queryClient.invalidateQueries({ queryKey: ["/api/picks/live"] }),
												]);
												toast({
													title: "Live Prices Refreshed",
													description: "Synchronized latest exchange ticks and active target metrics.",
												});
											} finally {
												setIsRefreshingPrices(false);
											}
										}}
										disabled={isRefreshingPrices}
										className="shrink-0 gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
										title="Force immediate refresh of live exchange prices and returns"
									>
										<RefreshCw className={`h-3.5 w-3.5 ${isRefreshingPrices ? "animate-spin text-primary" : "text-emerald-600 dark:text-emerald-400"}`} />
										<span>{isRefreshingPrices ? "Refreshing..." : "Refresh Prices"}</span>
									</Button>
									{/* #5 Search box */}
									<div className="relative w-full sm:w-56">
										<Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
										<input
											type="text"
											placeholder="Search instrument, symbol…"
											value={liveSearchQuery}
											onChange={(e) => setLiveSearchQuery(e.target.value)}
											className="w-full pl-8 pr-3 py-2 text-sm rounded-md border border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
										/>
										{liveSearchQuery && (
											<button
												className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
												onClick={() => setLiveSearchQuery("")}
												title="Clear search"
												aria-label="Clear search"
											>
												<X className="h-4 w-4" />
											</button>
										)}
									</div>
								</div>
							</div>
						</CardHeader>
						<CardContent>
							{/* #3 + #11 Category Filter — horizontal scroll + hit rates */}
							<div className="flex gap-2 mb-4 pb-4 border-b overflow-x-auto scrollbar-none px-1">
								{allCategories.map((catItem) => {
									const { key, label, icon: Icon } = catItem;
									const isAI = (catItem as any).isAI === true;
									const count =
										key === "portfolio"
											? nonExpiredLivePicks.length
											: liveCounts[key] || 0;
									const isActive = liveCategoryFilter === key;
									const catStats =
										key !== "all" && key !== "portfolio" ? stats?.byCategory?.[key] : null;
									return (
										<Button
											key={key}
											variant={isActive ? "default" : "outline"}
											size="sm"
											onClick={() => setLiveCategoryFilter(key)}
											className={`flex items-center gap-1.5 shrink-0 ${
												isAI && !isActive
													? "border-primary/50 text-primary hover:bg-primary/10 bg-primary/5 font-semibold"
													: ""
											}`}
										>
											<Icon className="h-3.5 w-3.5" />
											{label}
											{isAI && (
												<Badge
													variant={isActive ? "secondary" : "default"}
													className={`ml-1 text-[9px] px-1.5 py-0 font-bold uppercase tracking-wider ${
														isActive ? "bg-background text-primary" : "bg-primary text-primary-foreground"
													}`}
												>
													AI
												</Badge>
											)}
											{count > 0 && (
												<Badge
													variant={isActive ? "secondary" : "outline"}
													className="ml-1 text-[10px] px-1.5"
												>
													{count}
												</Badge>
											)}
											{catStats && Number(catStats.total) > 0 && (
												<span
													className={`text-[9px] font-semibold ml-0.5 ${Number(catStats.hitRate) >= 50 ? "text-green-500" : Number(catStats.hitRate) >= 25 ? "text-amber-500" : "text-muted-foreground"}`}
												>
													{Number(catStats.hitRate)}%
												</span>
											)}
										</Button>
									);
								})}
							</div>

							{/* Market Filter for Global Stocks */}
							{liveCategoryFilter === "global_stocks" && (
								<div className="flex flex-wrap gap-2 mb-4 pb-4 border-b">
									<span className="text-sm text-muted-foreground mr-2 self-center">
										Market:
									</span>
									{marketFilters.map(({ key, label }) => {
										const count = liveMarketCounts[key] || 0;
										const isActive = liveMarketFilter === key;
										return (
											<Button
												key={key}
												variant={isActive ? "secondary" : "ghost"}
												size="sm"
												onClick={() => setLiveMarketFilter(key)}
												className="text-xs"
											>
												{label}
												{count > 0 && (
													<Badge
														variant="outline"
														className="ml-1 text-[10px] px-1"
													>
														{count}
													</Badge>
												)}
											</Button>
										);
									})}
								</div>
							)}

							{/* Time Horizon Filter */}
							<div className="flex items-center gap-1.5 mb-4 pb-3 border-b flex-wrap">
								<span className="text-xs font-medium text-muted-foreground mr-1 flex items-center gap-1">
									<Timer className="h-3 w-3" />
									Horizon:
								</span>
								{[
									{ key: "all", label: "All Horizons" },
									{ key: "intraday", label: "Intraday", icon: "⚡", color: "text-red-600 dark:text-red-400" },
									{ key: "ultra_short_term", label: "Ultra Short (1-7D)", icon: "🚀", color: "text-amber-600 dark:text-amber-400" },
									{ key: "short_term", label: "Short Term (1-3M)", icon: "📈", color: "text-blue-600 dark:text-blue-400" },
									{ key: "medium_term", label: "Medium Term (3-12M)", icon: "📊", color: "text-purple-600 dark:text-purple-400" },
									{ key: "long_term", label: "Long Term (1Y+)", icon: "🎯", color: "text-emerald-600 dark:text-emerald-400" },
								].map(({ key, label, icon, color }) => {
									const isActive = liveHorizonFilter === key;
									const matchesPortfolioOrAll =
										liveCategoryFilter === "all" || liveCategoryFilter === "portfolio";
									const count = key === "all"
										? nonExpiredLivePicks.filter(p => matchesPortfolioOrAll || p.category === liveCategoryFilter).length
										: nonExpiredLivePicks.filter(p => (matchesPortfolioOrAll || p.category === liveCategoryFilter) && normalizePickHorizon(p.timeHorizon) === key).length;
									return (
										<Button
											key={key}
											variant={isActive ? "secondary" : "ghost"}
											size="sm"
											onClick={() => setLiveHorizonFilter(key)}
											className={`h-7 px-2.5 text-xs font-medium ${isActive ? "bg-accent font-semibold" : "text-muted-foreground"}`}
										>
											{icon && <span className="mr-1">{icon}</span>}
											<span className={isActive && color ? color : ""}>{label}</span>
											{count > 0 && (
												<Badge
													variant={isActive ? "default" : "outline"}
													className="ml-1 text-[9px] px-1 py-0 h-4"
												>
													{count}
												</Badge>
											)}
										</Button>
									);
								})}
							</div>

							{loadingLive ? (
								<div className="space-y-4">
									{[1, 2, 3].map((i) => (
										<Skeleton key={i} className="h-32" />
									))}
								</div>
							) : filteredLivePicks.length === 0 ? (
								<div className="text-center py-8 text-muted-foreground">
									No live recommendations{" "}
									{liveCategoryFilter !== "all"
										? `for ${categoryLabels[liveCategoryFilter] || liveCategoryFilter}`
										: "at the moment"}
								</div>
							) : (
								<div className="space-y-4">
									{liveCategoryFilter === "portfolio" && (() => {
										const totalWeight = filteredLivePicks.reduce(
											(sum, p) => sum + (Number((p.keyMetrics as any)?.suggestedAllocation) || 5),
											0,
										);
										const weightedReturn = totalWeight > 0
											? filteredLivePicks.reduce((sum, p) => {
												const w = Number((p.keyMetrics as any)?.suggestedAllocation) || 5;
												const r = Number(p.returnPct ?? 0);
												return sum + (Number.isFinite(r) ? r * w : 0);
											}, 0) / totalWeight
											: 0;
										const avgUpside = filteredLivePicks.reduce((sum, p) => {
											const reco = Number(p.recoPrice ?? 0);
											const tgt = Number(p.targetPrice ?? 0);
											const isCredit = (p.keyMetrics as any)?.isCreditStrategy === true || (p.category === "derivatives" && tgt < reco);
											const up = reco > 0 ? (isCredit ? ((reco - tgt) / reco) * 100 : ((tgt - reco) / reco) * 100) : 0;
											return sum + (Number.isFinite(up) ? up : 0);
										}, 0) / Math.max(1, filteredLivePicks.length);

										const byAssetClass = new Map<string, { count: number; weight: number; returnSum: number }>();
										for (const p of filteredLivePicks) {
											const cur = byAssetClass.get(p.category) ?? { count: 0, weight: 0, returnSum: 0 };
											cur.count += 1;
											cur.weight += Number((p.keyMetrics as any)?.suggestedAllocation) || 5;
											cur.returnSum += Number.isFinite(Number(p.returnPct)) ? Number(p.returnPct) : 0;
											byAssetClass.set(p.category, cur);
										}
										const assetBreakdown = Array.from(byAssetClass.entries())
											.map(([cat, info]) => ({
												cat,
												label: categoryLabels[cat] || cat,
												count: info.count,
												pct: totalWeight > 0 ? Math.round((info.weight / totalWeight) * 100) : 0,
												avgRet: info.count > 0 ? info.returnSum / info.count : 0,
											}))
											.sort((a, b) => b.pct - a.pct);

										return (
											<div className="rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-3">
												<div className="flex flex-wrap items-center justify-between gap-3">
													<div className="flex items-center gap-2">
														<div className="p-2 rounded-lg bg-primary/15 text-primary">
															<Brain className="h-4 w-4" />
														</div>
														<div>
															<h3 className="text-sm font-semibold">Live Multi-Asset Tactical Portfolio</h3>
															<p className="text-xs text-muted-foreground">
																Allocation-weighted basket of {filteredLivePicks.length} active recommendations across {assetBreakdown.length} asset classes
															</p>
														</div>
													</div>
													<div className="flex items-center gap-4 text-right">
														<div>
															<div className="text-[11px] text-muted-foreground">Weighted Live Return</div>
															<div className={`text-sm font-bold ${weightedReturn >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
																{weightedReturn >= 0 ? "+" : ""}{weightedReturn.toFixed(2)}%
															</div>
														</div>
														<div>
															<div className="text-[11px] text-muted-foreground">Avg Target Upside</div>
															<div className="text-sm font-bold text-primary">
																+{avgUpside.toFixed(1)}%
															</div>
														</div>
													</div>
												</div>
												<div className="flex flex-wrap gap-2 pt-1">
													{assetBreakdown.map((item) => (
														<button
															key={item.cat}
															type="button"
															onClick={() => setLiveCategoryFilter(item.cat)}
															className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1 text-xs hover:border-primary/50 transition-colors"
														>
															<span className="font-medium">{item.label}</span>
															<Badge variant="secondary" className="text-[10px] px-1.5 py-0">
																{item.pct}% ({item.count})
															</Badge>
															<span className={`text-[10px] font-semibold ${item.avgRet >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
																{item.avgRet >= 0 ? "+" : ""}{item.avgRet.toFixed(1)}%
															</span>
														</button>
													))}
												</div>
											</div>
										);
									})()}

									{viewMode === "table" ? (
										<PicksTable
											picks={filteredLivePicks.slice(0, visibleLiveCount)}
											onRowClick={setSelectedPick}
											showReturn
										/>
									) : (
										<div className="grid gap-4 grid-cols-1">
											{filteredLivePicks.slice(0, visibleLiveCount).map((pick, index) => (
												<PickCard
													key={`live-${pick.id}-${index}`}
													pick={pick}
													showDetails
													isWatchlisted={watchlistPickIds.has(pick.id)}
													isSelected={selectedPickIds.has(pick.id)}
													onSelectToggle={handleSelectToggle}
													onAddToWatchlist={(id) =>
														addToWatchlistMutation.mutate(id)
													}
													onRemoveFromWatchlist={(id) =>
														removeFromWatchlistMutation.mutate(id)
													}
													onShareEmail={(id) => handleShare(id, "email")}
													onShareWhatsApp={(id) => handleShare(id, "whatsapp")}
													onShareClients={handleShareWithClients}
													onClick={setSelectedPick}
													onFaspExplain={(p) => setFaspModalPick(p)}
												/>
											))}
										</div>
									)}

									{filteredLivePicks.length > visibleLiveCount && (
										<div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-border/50 text-xs text-muted-foreground">
											<span>
												Showing <strong className="text-foreground">{visibleLiveCount}</strong> of{" "}
												<strong className="text-foreground">{filteredLivePicks.length}</strong> live recommendations
											</span>
											<div className="flex items-center gap-2">
												<Button
													variant="outline"
													size="sm"
													onClick={() => setVisibleLiveCount((c) => c + 36)}
												>
													Load 36 More
												</Button>
												<Button
													variant="ghost"
													size="sm"
													onClick={() => setVisibleLiveCount(filteredLivePicks.length)}
												>
													Show All ({filteredLivePicks.length})
												</Button>
											</div>
										</div>
									)}
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				<TabsContent value="history" className="space-y-4">
					{statsData?.institutionalTearsheet && (
						<Card className="border-primary/20 bg-gradient-to-br from-primary/5 via-background to-background">
							<CardHeader className="pb-3">
								<div className="flex flex-wrap items-center justify-between gap-2">
									<div>
										<CardTitle className="text-base flex items-center gap-2">
											<LucideShield className="h-4 w-4 text-primary" />
											Institutional Performance Tearsheet & Calibration Gate
										</CardTitle>
										<CardDescription className="text-xs mt-0.5">
											90-day risk-adjusted attribution, survivorship-bias MTM check & live scorer gates ({statsData.institutionalTearsheet.engineVersion})
										</CardDescription>
									</div>
									<div className="flex flex-wrap items-center gap-1.5">
										<Badge variant="outline" className="text-[10px]">
											{statsData.institutionalTearsheet.benchmarkSource ===
											"golden_prices_idx_nifty_50"
												? "Live IDX_NIFTY_50 Date-Matched"
												: statsData.institutionalTearsheet.benchmarkSource ===
														"mf_benchmark_history"
													? "NIFTY 50 TRI Matched"
													: "12% Hurdle Benchmark"}
										</Badge>
										<Badge variant="secondary" className="text-[10px] font-mono">
											Epoch {String(statsData.institutionalTearsheet.calibrationEpoch || "init").slice(0, 10)}
										</Badge>
										{statsData.institutionalTearsheet.isStatisticallySignificant && (
											<Badge className="text-[10px] bg-emerald-600 text-white">
												Stat. Sig.
											</Badge>
										)}
									</div>
								</div>
							</CardHeader>
							<CardContent className="space-y-3">
								<div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
									<div className="rounded-lg border bg-background/80 p-2.5">
										<div className="text-[10px] uppercase tracking-wide text-muted-foreground">
											NIFTY 50 Alpha
										</div>
										<div
											className={`text-lg font-bold ${statsData.institutionalTearsheet.alphaLiftPct >= 0 ? "text-emerald-600" : "text-rose-600"}`}
										>
											{statsData.institutionalTearsheet.alphaLiftPct >= 0 ? "+" : ""}
											{statsData.institutionalTearsheet.alphaLiftPct.toFixed(2)}%
										</div>
									</div>
									<div className="rounded-lg border bg-background/80 p-2.5">
										<div className="text-[10px] uppercase tracking-wide text-muted-foreground">
											Sharpe Ratio
										</div>
										<div className="text-lg font-bold">
											{statsData.institutionalTearsheet.sharpeRatio.toFixed(2)}
										</div>
									</div>
									<div className="rounded-lg border bg-background/80 p-2.5">
										<div className="text-[10px] uppercase tracking-wide text-muted-foreground">
											Sortino Ratio
										</div>
										<div className="text-lg font-bold">
											{statsData.institutionalTearsheet.sortinoRatio.toFixed(2)}
										</div>
									</div>
									<div className="rounded-lg border bg-background/80 p-2.5">
										<div className="text-[10px] uppercase tracking-wide text-muted-foreground">
											Info. Ratio
										</div>
										<div className="text-lg font-bold">
											{statsData.institutionalTearsheet.informationRatio.toFixed(2)}
										</div>
									</div>
									<div className="rounded-lg border bg-background/80 p-2.5">
										<div className="text-[10px] uppercase tracking-wide text-muted-foreground">
											Profit Factor
										</div>
										<div className="text-lg font-bold">
											{statsData.institutionalTearsheet.profitFactor.toFixed(2)}
										</div>
									</div>
									<div className="rounded-lg border bg-amber-50/70 dark:bg-amber-950/20 border-amber-300/60 dark:border-amber-800/60 p-2.5">
										<div className="text-[10px] uppercase tracking-wide text-amber-800 dark:text-amber-300">
											Open Underwater MTM
										</div>
										<div className="text-sm font-bold text-amber-900 dark:text-amber-200">
											{statsData.institutionalTearsheet.openUnderwaterPicksCount} picks
											<span className="block text-[11px] font-normal">
												Avg DD: {statsData.institutionalTearsheet.openUnrealizedDrawdownPct.toFixed(2)}%
											</span>
										</div>
									</div>
								</div>

								<div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
									<div className="flex flex-wrap items-center gap-1.5">
										<span className="font-semibold text-muted-foreground uppercase mr-1">
											Calibrated Gates:
										</span>
										<Badge variant="outline" className="text-[10px]">
											Global ≥ {statsData.institutionalTearsheet.effectiveGlobalThreshold}
										</Badge>
										{Object.entries(
											statsData.institutionalTearsheet.categoryThresholds || {},
										).map(([cat, thr]) => (
											<Badge key={cat} variant="outline" className="text-[10px]">
												{cat.replace(/_/g, " ")} ≥ {thr}
											</Badge>
										))}
									</div>
									<span className="text-muted-foreground">
										Decision support only · Past performance does not guarantee future returns
									</span>
								</div>
							</CardContent>
						</Card>
					)}
					<Card>
						<CardHeader>
							<div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
								<div>
									<CardTitle>Pick History</CardTitle>
									<CardDescription>
										Track the performance of past recommendations
									</CardDescription>
								</div>
								<div className="flex gap-2">
									<Select value={statusFilter} onValueChange={setStatusFilter}>
										<SelectTrigger className="w-[140px]">
											<SelectValue placeholder="Status" />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="all">All Status</SelectItem>
											<SelectItem value="live">Live</SelectItem>
											<SelectItem value="target_hit">Target Hit</SelectItem>
											<SelectItem value="stoploss_hit">Stoploss Hit</SelectItem>
											<SelectItem value="expired">Expired</SelectItem>
										</SelectContent>
									</Select>
								</div>
							</div>
						</CardHeader>
						<CardContent>
							{/* #13 Cumulative Performance Chart */}
							{historicalChartData.length >= 2 && (
								<div className="mb-6">
									<div className="flex items-center justify-between mb-2">
										<h4 className="text-sm font-semibold flex items-center gap-2">
											<TrendingUp className="h-4 w-4 text-primary" />
											Cumulative Return — Closed Picks
										</h4>
										<span
											className={`text-xs font-semibold ${historicalChartData[historicalChartData.length - 1].cumulative >= 0 ? "text-green-600" : "text-red-600"}`}
										>
											{historicalChartData[historicalChartData.length - 1]
												.cumulative >= 0
												? "+"
												: ""}
											{
												historicalChartData[historicalChartData.length - 1]
													.cumulative
											}
											%
										</span>
									</div>
									<ResponsiveContainer width="100%" height={180}>
										<LineChart
											data={historicalChartData}
											margin={{ top: 4, right: 8, left: 0, bottom: 4 }}
										>
											<CartesianGrid
												strokeDasharray="3 3"
												className="opacity-30"
											/>
											<XAxis
												dataKey="date"
												tick={{ fontSize: 10 }}
												interval="preserveStartEnd"
											/>
											<YAxis
												tick={{ fontSize: 10 }}
												tickFormatter={(v) => `${v}%`}
												width={42}
											/>
											<ReferenceLine
												y={0}
												stroke="hsl(var(--muted-foreground))"
												strokeDasharray="4 4"
											/>
											<RechartsTooltip
												content={({ active, payload }) => {
													if (!active || !payload?.length) return null;
													const d = payload[0].payload;
													return (
														<div className="bg-background border rounded-lg shadow-lg p-3 text-xs space-y-1">
															<p className="font-semibold">{d.name}</p>
															<p className="text-muted-foreground">{d.date}</p>
															<p>
																Pick return:{" "}
																<span
																	className={
																		Number(d.return) >= 0
																			? "text-green-600 font-medium"
																			: "text-red-600 font-medium"
																	}
																>
																	{Number(d.return) >= 0 ? "+" : ""}
																	{d.return}%
																</span>
															</p>
															<p>
																Cumulative:{" "}
																<span
																	className={
																		Number(d.cumulative) >= 0
																			? "text-green-600 font-medium"
																			: "text-red-600 font-medium"
																	}
																>
																	{Number(d.cumulative) >= 0 ? "+" : ""}
																	{d.cumulative}%
																</span>
															</p>
														</div>
													);
												}}
											/>
											<Line
												type="monotone"
												dataKey="cumulative"
												stroke="hsl(var(--primary))"
												strokeWidth={2}
												dot={false}
												activeDot={{ r: 4 }}
											/>
										</LineChart>
									</ResponsiveContainer>
								</div>
							)}

							{/* #3 + #11 Category Filter — horizontal scroll + hit rates */}
							<div className="flex gap-2 mb-4 pb-4 border-b overflow-x-auto scrollbar-none px-1">
								{allCategories.filter((c) => c.key !== "portfolio").map(({ key, label, icon: Icon }) => {
									const count = historyCounts[key] || 0;
									const isActive = historyCategoryFilter === key;
									const catStats =
										key !== "all" ? stats?.byCategory?.[key] : null;
									return (
										<Button
											key={key}
											variant={isActive ? "default" : "outline"}
											size="sm"
											onClick={() => setHistoryCategoryFilter(key)}
											className="flex items-center gap-1.5 shrink-0"
										>
											<Icon className="h-3.5 w-3.5" />
											{label}
											{count > 0 && (
												<Badge
													variant={isActive ? "secondary" : "outline"}
													className="ml-1 text-[10px] px-1.5"
												>
													{count}
												</Badge>
											)}
											{catStats && Number(catStats.total) > 0 && (
												<span
													className={`text-[9px] font-semibold ml-0.5 ${Number(catStats.hitRate) >= 50 ? "text-green-500" : Number(catStats.hitRate) >= 25 ? "text-amber-500" : "text-muted-foreground"}`}
												>
													{Number(catStats.hitRate)}%
												</span>
											)}
										</Button>
									);
								})}
							</div>

							{/* Market Filter for Global Stocks */}
							{historyCategoryFilter === "global_stocks" && (
								<div className="flex flex-wrap gap-2 mb-4 pb-4 border-b">
									<span className="text-sm text-muted-foreground mr-2 self-center">
										Market:
									</span>
									{marketFilters.map(({ key, label }) => {
										const count = historyMarketCounts[key] || 0;
										const isActive = historyMarketFilter === key;
										return (
											<Button
												key={key}
												variant={isActive ? "secondary" : "ghost"}
												size="sm"
												onClick={() => setHistoryMarketFilter(key)}
												className="text-xs"
											>
												{label}
												{count > 0 && (
													<Badge
														variant="outline"
														className="ml-1 text-[10px] px-1"
													>
														{count}
													</Badge>
												)}
											</Button>
										);
									})}
								</div>
							)}

							{loadingHistory ? (
								<div className="space-y-4">
									{[1, 2, 3, 4, 5].map((i) => (
										<Skeleton key={i} className="h-24" />
									))}
								</div>
							) : filteredHistory.length === 0 ? (
								<div className="text-center py-12 text-muted-foreground">
									No picks found for the selected filters
								</div>
							) : viewMode === "table" ? (
								<PicksTable
									picks={filteredHistory.slice(0, visibleHistoryCount)}
									onRowClick={setSelectedPick}
									showReturn
								/>
							) : (
								<div className="space-y-3">
									{filteredHistory.slice(0, visibleHistoryCount).map((pick, index) => (
										<PickCard
											key={`history-${pick.id}-${index}`}
											pick={pick}
											showDetails
											compact
										/>
									))}
								</div>
							)}

							{!loadingHistory && filteredHistory.length > visibleHistoryCount && (
								<div className="flex flex-wrap items-center justify-between gap-3 pt-4 mt-4 border-t border-border/50 text-xs text-muted-foreground">
									<span>
										Showing <strong className="text-foreground">{visibleHistoryCount}</strong> of{" "}
										<strong className="text-foreground">{filteredHistory.length}</strong> historical picks
									</span>
									<div className="flex items-center gap-2">
										<Button
											variant="outline"
											size="sm"
											onClick={() => setVisibleHistoryCount((c) => c + 50)}
										>
											Load 50 More
										</Button>
										<Button
											variant="ghost"
											size="sm"
											onClick={() => setVisibleHistoryCount(filteredHistory.length)}
										>
											Show All ({filteredHistory.length})
										</Button>
									</div>
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				<TabsContent value="watchlist" className="space-y-4">
					<div className="grid gap-4 lg:grid-cols-3">
						<div className="lg:col-span-2">
							<Card>
								<CardHeader>
									<CardTitle className="flex items-center gap-2">
										<Bookmark className="h-5 w-5" />
										My Watchlist
									</CardTitle>
									<CardDescription>
										Track picks you're interested in with price alerts
									</CardDescription>
								</CardHeader>
								<CardContent>
									{loadingWatchlist ? (
										<div className="space-y-4">
											{[1, 2, 3].map((i) => (
												<Skeleton key={i} className="h-24" />
											))}
										</div>
									) : watchlist.length === 0 ? (
										<div className="text-center py-12">
											<Bookmark className="h-12 w-12 mx-auto mb-4 text-muted-foreground opacity-50" />
											<h3 className="text-lg font-medium mb-2">
												No Picks in Watchlist
											</h3>
											<p className="text-muted-foreground text-sm">
												Add picks to your watchlist to track them and set price
												alerts
											</p>
										</div>
									) : (
										<div className="space-y-3">
											{watchlist.map((item) => {
												const pick = item.pick;
												const catLabel =
													categoryLabels[pick?.category ?? ""] ??
													pick?.category ??
													"—";
												const CatIcon = categoryIcons[pick?.category ?? ""];
												const recoPrice = safeNum(pick?.recoPrice);
												const currentPrice = safeNum(
													pick?.currentPrice ?? pick?.recoPrice,
												);
												const returnPct: number | null =
													pick?.returnPct != null
														? safeNum(pick.returnPct)
														: recoPrice > 0
															? ((currentPrice - recoPrice) / recoPrice) * 100
															: null;
												const statusEntry =
													statusConfig[pick?.status ?? "live"];
												const StatusIcon = statusEntry?.icon;

												return (
													<div
														key={item.watchlistId ?? item.pickId}
														className="rounded-lg border bg-card hover:bg-accent/30 transition-colors"
													>
														{/* Header row */}
														<div className="flex items-start gap-3 p-3">
															<div className="flex-1 min-w-0">
																<div className="flex items-center gap-2 flex-wrap">
																	<span className="font-semibold truncate text-sm">
																		{pick?.instrumentName ??
																			`Pick #${item.pickId}`}
																	</span>
																	{pick?.symbol && (
																		<span className="text-xs text-muted-foreground font-mono">
																			{pick.symbol}
																		</span>
																	)}
																	{statusEntry && StatusIcon && (
																		<Badge
																			variant="outline"
																			className={`text-[10px] px-1.5 py-0 ${statusEntry.color} text-white border-0`}
																		>
																			<StatusIcon className="h-2.5 w-2.5 mr-0.5" />
																			{statusEntry.label}
																		</Badge>
																	)}
																	{item.priceAlertEnabled && (
																		<Badge
																			variant="outline"
																			className="text-[10px] px-1.5 py-0"
																		>
																			<Bell className="h-3 w-3 mr-1" />
																			Alert Active
																		</Badge>
																	)}
																</div>
																<div className="flex items-center gap-2 mt-1 flex-wrap">
																	{CatIcon && (
																		<CatIcon className="h-3 w-3 text-muted-foreground" />
																	)}
																	<span className="text-xs text-muted-foreground">
																		{catLabel}
																	</span>
																	<span className="text-xs text-muted-foreground">
																		•
																	</span>
																	<span className="text-xs text-muted-foreground">
																		Added{" "}
																		{new Date(item.addedAt).toLocaleDateString(
																			"en-IN",
																			{
																				day: "numeric",
																				month: "short",
																				year: "numeric",
																			},
																		)}
																	</span>
																	{item.alertType && (
																		<>
																			<span className="text-xs text-muted-foreground">
																				•
																			</span>
																			<span className="text-xs text-muted-foreground capitalize">
																				Alert:{" "}
																				{item.alertType?.replace("_", " ") ?? ""}
																			</span>
																		</>
																	)}
																</div>
															</div>
															<Button
																variant="ghost"
																size="sm"
																className="shrink-0 h-7 w-7 p-0"
																onClick={() =>
																	removeFromWatchlistMutation.mutate(
																		item.pickId,
																	)
																}
															>
																<XCircle className="h-4 w-4 text-red-500" />
															</Button>
														</div>

														{/* Price row */}
														{pick && (
															<div className="px-3 pb-3 grid grid-cols-4 gap-2 text-xs border-t pt-2">
																<div>
																	<div className="text-muted-foreground">
																		Entry
																	</div>
																	<div className="font-medium">
																		{formatPrice(recoPrice, pick.category)}
																	</div>
																</div>
																<div>
																	<div className="text-muted-foreground font-medium">
																		LTP
																	</div>
																	<div className="font-semibold text-blue-600 dark:text-blue-400">
																		{formatPrice(currentPrice, pick.category)}
																	</div>
																</div>
																<div>
																	<div className="text-muted-foreground">
																		Target
																	</div>
																	<div className="font-medium text-green-600">
																		{formatPrice(
																			pick.targetPrice,
																			pick.category,
																		)}
																	</div>
																</div>
																<div>
																	<div className="text-muted-foreground">
																		Return
																	</div>
																	<div
																		className={`font-semibold ${returnPct != null && returnPct >= 0 ? "text-green-600" : "text-red-500"}`}
																	>
																		{returnPct != null
																			? `${returnPct >= 0 ? "+" : ""}${returnPct.toFixed(1)}%`
																			: "—"}
																	</div>
																</div>
															</div>
														)}
													</div>
												);
											})}
										</div>
									)}
								</CardContent>
							</Card>
						</div>

						<div className="space-y-4">
							{diversificationData && (
								<Card>
									<CardHeader className="pb-3">
										<CardTitle className="text-lg flex items-center gap-2">
											<PieChart className="h-5 w-5" />
											Sector Diversification
										</CardTitle>
									</CardHeader>
									<CardContent className="space-y-3">
										<div className="flex items-center justify-between">
											<span className="text-sm text-muted-foreground">
												Diversification Score
											</span>
											<span className="font-bold">
												{diversificationData.diversificationScore}/100
											</span>
										</div>
										<Progress
											value={diversificationData.diversificationScore}
											className="h-2"
										/>

										<div className="flex items-center gap-2 mt-2">
											<span className="text-sm">Concentration Risk:</span>
											<Badge
												variant={
													diversificationData.concentrationRisk === "low"
														? "default"
														: diversificationData.concentrationRisk === "medium"
															? "secondary"
															: "destructive"
												}
											>
												{diversificationData.concentrationRisk}
											</Badge>
										</div>

										{diversificationData.recommendations?.length > 0 && (
											<div className="mt-3 pt-3 border-t">
												<div className="text-sm font-medium mb-2 flex items-center gap-1">
													<AlertTriangle className="h-4 w-4 text-yellow-500" />
													Recommendations
												</div>
												<ul className="text-xs text-muted-foreground space-y-1">
													{diversificationData.recommendations
														.slice(0, 3)
														.map((rec, i) => (
															<li key={i}>• {rec}</li>
														))}
												</ul>
											</div>
										)}
									</CardContent>
								</Card>
							)}
						</div>
					</div>
				</TabsContent>
			</Tabs>

			<div className="mt-6 p-4 bg-muted/50 rounded-lg border border-muted">
				<div className="flex items-start gap-2">
					<AlertTriangle className="h-4 w-4 text-amber-500 mt-0.5 flex-shrink-0" />
					<div className="text-xs text-muted-foreground space-y-1">
						<p className="font-medium text-foreground/80">
							Regulatory Disclaimer
						</p>
						<p>
							Investment recommendations are AI-generated and for informational
							purposes only. Past performance does not guarantee future results.
							Investors should conduct independent due diligence and consult a
							SEBI-registered investment advisor before making investment
							decisions.
						</p>
						<p className="text-[10px]">
							Data sourced from NSE, BSE, AMFI, Alpha Vantage, and Yahoo
							Finance. Prices may be delayed up to 15 minutes for listed
							securities.
						</p>
					</div>
				</div>
			</div>

			{/* Pick Detail Sheet */}
			{selectedPick && (
				<Sheet
					open={!!selectedPick}
					onOpenChange={(open) => {
						if (!open) setSelectedPick(null);
					}}
				>
					<SheetContent className="w-full sm:max-w-lg overflow-y-auto">
						<SheetHeader className="pb-4 border-b">
							<div className="flex items-start justify-between gap-3">
								<div>
									<SheetTitle className="text-xl flex items-center gap-2 flex-wrap">
										{selectedPick.instrumentName}
										{selectedPick.symbol && (
											<span className="text-sm font-mono text-muted-foreground">
												{selectedPick.symbol}
											</span>
										)}
									</SheetTitle>
									<SheetDescription className="flex items-center gap-2 mt-1 flex-wrap">
										<Badge variant="outline">
											{categoryLabels[selectedPick.category] ||
												selectedPick.category}
										</Badge>
										{selectedPick.exchange && (
											<Badge variant="secondary">{selectedPick.exchange}</Badge>
										)}
										{selectedPick.sectorCategory && (
											<Badge variant="secondary">
												{selectedPick.sectorCategory}
											</Badge>
										)}
										<Badge
											className={`${(statusConfig[selectedPick.status] || statusConfig.live).color} text-foreground`}
										>
											{
												(statusConfig[selectedPick.status] || statusConfig.live)
													.label
											}
										</Badge>
									</SheetDescription>
								</div>
							</div>
						</SheetHeader>

						<div className="space-y-5 py-4">
							{/* Price Panel */}
							<div className="grid grid-cols-3 gap-3">
								<div className="bg-muted/50 rounded-lg p-3 text-center">
									<p className="text-xs text-muted-foreground mb-1">
										Entry Price
									</p>
									<p className="font-bold text-lg">
										{formatPrice(selectedPick.recoPrice, selectedPick.category)}
									</p>
									<p className="text-xs text-muted-foreground">
										{new Date(selectedPick.recoDate).toLocaleDateString(
											"en-IN",
										)}
									</p>
								</div>
								<div className="bg-green-50 dark:bg-green-950 rounded-lg p-3 text-center border border-green-200 dark:border-green-800">
									<p className="text-xs text-green-600 dark:text-green-400 mb-1 flex items-center justify-center gap-1">
										<ArrowUpRight className="h-3 w-3" /> Target
									</p>
									<p className="font-bold text-lg text-green-700 dark:text-green-300">
										{formatPrice(
											selectedPick.targetPrice,
											selectedPick.category,
										)}
									</p>
									{safeNum(selectedPick.recoPrice) > 0 && (() => {
										const isCredit = (selectedPick.keyMetrics as any)?.isCreditStrategy === true ||
											(selectedPick.category === "derivatives" && safeNum(selectedPick.targetPrice) < safeNum(selectedPick.recoPrice) && safeNum(selectedPick.recoPrice) > 0);
										const _rec = safeNum(selectedPick.recoPrice);
										const _tgt = safeNum(selectedPick.targetPrice);
										const upPct = isCredit
											? ((_rec - _tgt) / _rec) * 100
											: ((_tgt - _rec) / _rec) * 100;
										return (
											<p className="text-xs text-green-600 font-medium">
												+{Math.abs(upPct).toFixed(1)}%
											</p>
										);
									})()}
								</div>
								<div className="bg-red-50 dark:bg-red-950 rounded-lg p-3 text-center border border-red-200 dark:border-red-800">
									<p className="text-xs text-red-600 dark:text-red-400 mb-1 flex items-center justify-center gap-1">
										<ArrowDownRight className="h-3 w-3" /> Stop Loss
									</p>
									<p className="font-bold text-lg text-red-700 dark:text-red-300">
										{formatPrice(
											selectedPick.stoplossPrice,
											selectedPick.category,
										)}
									</p>
									{safeNum(selectedPick.recoPrice) > 0 && (() => {
										const isCredit = (selectedPick.keyMetrics as any)?.isCreditStrategy === true ||
											(selectedPick.category === "derivatives" && safeNum(selectedPick.targetPrice) < safeNum(selectedPick.recoPrice) && safeNum(selectedPick.recoPrice) > 0);
										const _rec = safeNum(selectedPick.recoPrice);
										const _sl = safeNum(selectedPick.stoplossPrice);
										const downPct = isCredit
											? ((_sl - _rec) / _rec) * 100
											: ((_rec - _sl) / _rec) * 100;
										return (
											<p className="text-xs text-red-600 font-medium">
												-{Math.abs(downPct).toFixed(1)}%
											</p>
										);
									})()}
								</div>
							</div>

							{/* Current Price / LTP + P&L */}
							{(() => {
								const cur = safeNum(selectedPick.currentPrice);
								const _spRec = safeNum(selectedPick.recoPrice);
								const effectiveLtp = cur > 0 ? cur : _spRec;
								const isEstimated = cur <= 0 && _spRec > 0;
								const isCredit = (selectedPick.keyMetrics as any)?.isCreditStrategy === true ||
									(selectedPick.category === "derivatives" && safeNum(selectedPick.targetPrice) < _spRec && _spRec > 0);
								const isDay0 = (selectedPick.daysHeld ?? 0) === 0 && Math.abs(effectiveLtp - _spRec) < 0.01;
								const ret = isDay0
									? "0.00"
									: selectedPick.returnPct != null
										? safeNum(selectedPick.returnPct).toFixed(2)
										: _spRec > 0
											? (isCredit
													? (((_spRec - effectiveLtp) / _spRec) * 100).toFixed(2)
													: (((effectiveLtp - _spRec) / _spRec) * 100).toFixed(2))
											: "0.00";
								return (
									<div className="flex items-center justify-between p-3 rounded-lg bg-blue-50/50 dark:bg-blue-950/20 border border-blue-200/50 dark:border-blue-800/50">
										<div>
											<p className="text-xs text-muted-foreground flex items-center gap-1.5 font-medium">
												<span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
												Live LTP {isEstimated ? <span className="text-[10px] text-muted-foreground/80">(Entry Ref)</span> : null}
											</p>
											<p className="font-bold text-lg text-foreground font-mono">
												{formatPrice(
													effectiveLtp,
													selectedPick.category,
												)}
											</p>
										</div>
										<div className="text-right">
											<p className="text-xs text-muted-foreground">Live Return</p>
											<p
												className={`font-bold text-lg font-mono ${Number.parseFloat(ret) >= 0 ? "text-green-600" : "text-red-600"}`}
											>
												{Number.parseFloat(ret) >= 0 ? "+" : ""}
												{ret}%
											</p>
										</div>
										{selectedPick.daysHeld !== undefined && (
											<div className="text-right">
												<p className="text-xs text-muted-foreground">Days Held</p>
												<p className="font-medium">{selectedPick.daysHeld}d</p>
											</div>
										)}
									</div>
								);
							})()}

							{/* Time horizon + risk */}
							<div className="flex items-center gap-3 flex-wrap">
								{selectedPick.timeHorizon &&
									horizonConfig[selectedPick.timeHorizon] && (
										<Badge
											variant="outline"
											className={horizonConfig[selectedPick.timeHorizon].color}
										>
											<Timer className="h-3 w-3 mr-1" />
											{horizonConfig[selectedPick.timeHorizon].label}
										</Badge>
									)}
								{selectedPick.riskLevel && (
									<Badge variant="outline">
										<LucideShield className="h-3 w-3 mr-1" />
										{selectedPick.riskLevel.charAt(0).toUpperCase() +
											selectedPick.riskLevel.slice(1)}{" "}
										Risk
									</Badge>
								)}
								{selectedPick.confidenceScore !== undefined && (
									<div className="flex items-center gap-1.5">
										<BrainCircuit className="h-3.5 w-3.5 text-primary" />
										<span className="text-sm font-medium">
											Confidence: {selectedPick.confidenceScore}%
										</span>
										<Progress
											value={selectedPick.confidenceScore}
											className="h-1.5 w-16"
										/>
									</div>
								)}
							</div>

							{/* AI Investment Rationale & Regulatory Notice (Separated) */}
							{selectedPick.rationale &&
								(() => {
									const thesisText = parseRationale(selectedPick.rationale);
									const inlineReg = extractRegulatoryNotice(selectedPick.rationale);
									const km = (selectedPick.keyMetrics as any) || {};
									const regNotice = inlineReg || km.regulatoryNote || (selectedPick as any).disclaimer || null;

									return (
										<div className="space-y-3">
											{thesisText && (
												<div className="rounded-lg border p-4 bg-primary/5">
													<h4 className="font-semibold text-sm flex items-center gap-2 mb-2 text-primary">
														<Brain className="h-4 w-4" />
														AI Investment Rationale
													</h4>
													<p className="text-sm text-foreground/90 leading-relaxed font-normal">
														{thesisText}
													</p>
												</div>
											)}

											{regNotice && (
												<div className="rounded-lg border border-amber-300/60 dark:border-amber-700/60 p-3.5 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200">
													<h5 className="font-semibold text-xs flex items-center gap-1.5 mb-1.5 text-amber-800 dark:text-amber-300">
														<LucideShield className="h-3.5 w-3.5 shrink-0" />
														Regulatory Notice & SEBI Compliance
													</h5>
													<p className="text-xs leading-relaxed text-amber-800/90 dark:text-amber-300/90 font-normal">
														{regNotice}
													</p>
													{km.sebiCircularRef && (
														<p className="text-[10px] text-amber-700/80 dark:text-amber-400/80 mt-1.5 font-mono">
															Ref: {km.sebiCircularRef}
														</p>
													)}
												</div>
											)}
										</div>
									);
								})()}

							{/* Derivative Strategy Legs & Payoff Architecture in Sheet */}
							{(() => {
								const isDeriv =
									selectedPick.category === "derivatives" ||
									Boolean((selectedPick.keyMetrics as any)?.strategy);
								if (!isDeriv) return null;
								const legs = extractDerivativeLegs(selectedPick);
								const km = (selectedPick.keyMetrics as any) || {};
								const lotSize = Number(
									km.lotSize ||
										(selectedPick.symbol?.toUpperCase().includes("BANK") ? 15 : 65),
								);
								const curSpot =
									safeNum(km.liveSpotPrice) ||
									safeNum(km.spotPrice) ||
									safeNum(selectedPick.currentPrice) ||
									safeNum(selectedPick.recoPrice) ||
									25000;
								const economics = computeDerivativeEconomics(
									selectedPick,
									legs,
									lotSize,
									curSpot,
								);
								const expiryFormatted = getFormattedLegExpiry(selectedPick);

								return (
									<div className="space-y-3 p-3.5 rounded-lg border bg-gradient-to-br from-indigo-50/40 via-background to-purple-50/30 dark:from-indigo-950/25 dark:via-background dark:to-purple-950/20 border-indigo-200/80 dark:border-indigo-900/60">
										<div className="flex items-center justify-between gap-2 flex-wrap">
											<div className="flex items-center gap-1.5">
												<Layers className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
												<span className="text-xs font-bold uppercase tracking-wider text-indigo-900 dark:text-indigo-200">
													Strategy Legs & Payoff Architecture
												</span>
											</div>
											<Badge
												variant="outline"
												className={`text-[10px] font-bold ${
													economics.isCredit
														? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-700"
														: "bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-400 border-sky-300 dark:border-sky-700"
												}`}
											>
												{economics.isCredit
													? `Net Credit: ₹${economics.netPremium.toFixed(2)}/unit (Total: ₹${Math.round(economics.netPremium * lotSize).toLocaleString("en-IN")})`
													: `Net Debit: ₹${economics.netPremium.toFixed(2)}/unit (Total: ₹${Math.round(economics.netPremium * lotSize).toLocaleString("en-IN")})`}
											</Badge>
										</div>

										{/* Multi-Leg Pills Grid */}
										{legs.length > 0 && (
											<div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
												{legs.map((leg, idx) => {
													const isSell =
														String(leg.action).toUpperCase() === "SELL";
													const isCE = String(leg.type).toUpperCase() === "CE";
													const contractTicker = getLegContractName(
														selectedPick.symbol || "NIFTY",
														leg,
													);
													const roleLabel = getLegRoleLabel(
														leg,
														idx,
														km.strategy || selectedPick.instrumentName,
														curSpot,
													);
													return (
														<div
															key={idx}
															className={`flex items-center justify-between p-2.5 rounded-lg border text-xs font-mono transition-colors ${
																isSell
																	? "bg-rose-50/60 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60 text-rose-950 dark:text-rose-200"
																	: "bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-950 dark:text-emerald-200"
															}`}
														>
															<div className="flex-1 min-w-0 pr-2">
																<div className="flex items-center gap-1.5 flex-wrap">
																	<span
																		className={`text-[10px] font-bold px-1.5 py-0.5 rounded text-white ${
																			isSell ? "bg-rose-600" : "bg-emerald-600"
																		}`}
																	>
																		{isSell ? "SELL" : "BUY"}
																	</span>
																	<span className="font-bold text-xs text-foreground tracking-tight">
																		{contractTicker}
																	</span>
																	<Badge
																		variant="outline"
																		className={`text-[9.5px] font-bold px-1.5 py-0 ${
																			isCE
																				? "border-blue-400 text-blue-700 dark:text-blue-300 bg-blue-50/70 dark:bg-blue-950/40"
																				: "border-amber-400 text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/40"
																		}`}
																	>
																		{isCE ? "CALL (CE)" : "PUT (PE)"}
																	</Badge>
																</div>
																<div className="flex items-center gap-1 text-[10.5px] text-muted-foreground font-sans mt-0.5 flex-wrap">
																	<span className="font-medium text-foreground">
																		{roleLabel}
																	</span>
																	<span>·</span>
																	<span>
																		{leg.quantity ?? 1} Lot ({lotSize} Qty)
																	</span>
																	<span>·</span>
																	<span>Exp: {getFormattedLegExpiry(selectedPick, leg)}</span>
																</div>
															</div>
															<div className="text-right shrink-0">
																{(() => {
																	const lp = resolveLegPricing(leg, lotSize);
																	const displayPx = lp.livePrem ?? lp.entryPrem;
																	return (
																		<>
																			<div className="font-bold text-xs text-foreground">
																				{lp.livePrem != null && (
																					<span className="text-[9px] uppercase text-blue-600 dark:text-blue-400 mr-1 font-sans">
																						LTP
																					</span>
																				)}
																				{displayPx != null
																					? `₹${displayPx.toLocaleString("en-IN")}`
																					: "Market"}
																				<span className="text-[10px] text-muted-foreground font-normal ml-0.5">
																					/ unit
																				</span>
																			</div>
																			{lp.livePrem != null && lp.entryPrem != null && (
																				<div className="text-[9.5px] font-sans flex items-center justify-end gap-1">
																					<span className="text-muted-foreground">
																						Entry ₹{lp.entryPrem.toLocaleString("en-IN")}
																					</span>
																					{lp.pnlPerLot != null && lp.hasLiveDelta && (
																						<span
																							className={`font-semibold ${lp.isLegWinning ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}
																						>
																							({lp.pnlPerLot >= 0 ? "+" : ""}₹{lp.pnlPerLot.toLocaleString("en-IN")})
																						</span>
																					)}
																				</div>
																			)}
																			<div className="text-[10px] text-muted-foreground">
																				{lp.livePrem != null ? "Live Total:" : "Leg Total:"}{" "}
																				<span className="font-semibold text-foreground">
																					₹
																					{displayPx != null
																						? Math.round(displayPx * lotSize).toLocaleString("en-IN")
																						: "—"}
																				</span>
																			</div>
																		</>
																	);
																})()}
															</div>
														</div>
													);
												})}
											</div>
										)}

										{/* Analytical Economics Strip */}
										<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-indigo-100 dark:border-indigo-900/40 text-[11px]">
											<div>
												<span className="text-[10px] text-muted-foreground uppercase font-medium">
													Max Profit
												</span>
												<p className="font-bold text-emerald-600 dark:text-emerald-400">
													{economics.maxProfit === "Unlimited"
														? "∞ Unlimited"
														: typeof economics.maxProfit === "number"
															? `₹${economics.maxProfit.toLocaleString("en-IN")}`
															: "—"}
												</p>
											</div>
											<div>
												<span className="text-[10px] text-muted-foreground uppercase font-medium">
													Max Loss
												</span>
												<p className="font-bold text-rose-600 dark:text-rose-400">
													{economics.maxLoss === "Unlimited"
														? "∞ Unlimited"
														: typeof economics.maxLoss === "number"
															? `₹${economics.maxLoss.toLocaleString("en-IN")}`
															: "—"}
												</p>
											</div>
											<div>
												<span className="text-[10px] text-muted-foreground uppercase font-medium">
													Breakeven
												</span>
												<p className="font-bold text-foreground">
													{Array.isArray(economics.breakeven)
														? economics.breakeven
																.map(
																	(b: number) =>
																		`₹${Number(b).toLocaleString("en-IN")}`,
																)
																.join(" – ")
														: typeof economics.breakeven === "number"
															? `₹${Number(economics.breakeven).toLocaleString("en-IN")}`
															: "—"}
												</p>
											</div>
											<div>
												<span className="text-[10px] text-muted-foreground uppercase font-medium">
													{economics.isCredit
														? "Daily Theta Decay"
														: "Capital / Margin Required"}
												</span>
												<p className="font-bold text-primary">
													{economics.isCredit && economics.theta != null
														? `+₹${Math.abs(Number(economics.theta)).toFixed(1)}/day`
														: `₹${Number(economics.marginRequired).toLocaleString("en-IN")}`}
												</p>
												{economics.isCredit && economics.hedgeBenefit != null && economics.hedgeBenefit > 0 && (
													<span className="text-[9.5px] text-purple-600 dark:text-purple-400 font-semibold block">
														Hedge: -₹{economics.hedgeBenefit.toLocaleString("en-IN")} ({economics.hedgeBenefitPct}%)
													</span>
												)}
											</div>
										</div>

										{/* Interactive Expiry Payoff Simulator */}
										{legs.length > 0 && (
											<div className="pt-1.5">
												<DerivativePayoffSimulator
													symbol={selectedPick.symbol || "NIFTY"}
													currentSpot={curSpot}
													legs={legs}
													lotSize={lotSize}
													isCreditStrategy={economics.isCredit}
													netPremium={economics.netPremium}
													maxProfit={economics.maxProfit}
													maxLoss={economics.maxLoss}
													breakeven={economics.breakeven ?? undefined}
													marginRequired={economics.marginRequired}
													daysToExpiry={computeLiveDte(selectedPick)}
													impliedVolatility={Number(km.iv || km.impliedVolatility || 0.14)}
													pop={Number(km.pop || km.probabilityOfProfit) || undefined}
												/>
											</div>
										)}

										{/* 1-Tap Basket Order Execution & Dispatch CTAs */}
										<div className="pt-1 flex items-center gap-2">
											<Button
												type="button"
												size="sm"
												variant="outline"
												onClick={() => setSheetDispatchModalPick(selectedPick)}
												className="flex-1 h-8 text-xs gap-1"
											>
												<Share2 className="h-3.5 w-3.5" />
												Dispatch Advisory
											</Button>
											<Button
												type="button"
												size="sm"
												onClick={() => setSheetBasketModalPick(selectedPick)}
												className="flex-1 h-8 text-xs font-semibold bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white gap-1.5 shadow-sm"
											>
												<Zap className="h-3.5 w-3.5" />
												Execute Basket ({legs.length} Legs)
											</Button>
										</div>
									</div>
								);
							})()}

							{/* Key Metrics */}
							{selectedPick.keyMetrics &&
								Object.keys(selectedPick.keyMetrics).length > 0 && (
									<div>
										<h4 className="font-semibold text-sm flex items-center gap-2 mb-3">
											<BarChart3 className="h-4 w-4 text-primary" />
											Key Metrics
										</h4>
										<div className="grid grid-cols-2 gap-2">
											{Object.entries(selectedPick.keyMetrics)
												.filter(
													([k, v]) =>
														![
															"cin",
															"seriesCode",
															"strategy",
															"expiry",
															"greeks",
															"newsGrounding",
															"pdfUrl",
														].includes(k) &&
														(v !== null && v !== undefined
															? typeof v !== "object"
															: ["rsi", "roic", "pe", "pb", "sharpe", "sortino", "beta", "alpha"].includes(k.toLowerCase())),
												)
												.map(([key, val]) => {
													const formattedVal = (() => {
														if (val === null || val === undefined) return "N/A";
														const num = Number(val);
														if (typeof val === "number" || (!Number.isNaN(num) && typeof val === "string" && val.trim() !== "")) {
															const lk = key.toLowerCase();
															if (lk.includes("percent") || lk.includes("return") || lk.includes("cagr") || lk.includes("margin") || lk === "roe" || lk === "roce" || lk === "volatility") {
																return `${num >= 0 && (lk.includes("return") || lk.includes("alpha")) ? "+" : ""}${num.toFixed(1)}%`;
															}
															if (lk === "alpha") {
																return `${num > 0 ? "+" : ""}${num.toFixed(2)}`;
															}
															if (lk === "beta" || lk.includes("sharpe") || lk.includes("sortino")) {
																return num.toFixed(2);
															}
															if (lk.includes("pe") || lk.includes("pb") || lk.includes("ratio") || lk.includes("turnover")) {
																return `${num.toFixed(1)}×`;
															}
															if (num >= 1000) {
																return num.toLocaleString("en-IN", { maximumFractionDigits: 1 });
															}
															return String(val);
														}
														return String(val);
													})();

													return (
														<div
															key={key}
															className="bg-muted/50 rounded-md px-3 py-2"
														>
															<p className="text-xs text-muted-foreground capitalize">
																{key.replace(/_/g, " ")}
															</p>
															<p
																className={`font-medium text-sm ${val === null || val === undefined ? "text-muted-foreground" : ""}`}
															>
																{formattedVal}
															</p>
														</div>
													);
												})}
										</div>
										{selectedPick.keyMetrics.greeks && (
											<div className="mt-2 bg-muted/50 rounded-md px-3 py-2">
												<p className="text-xs text-muted-foreground mb-1">
													Greeks
												</p>
												<p className="font-medium text-sm font-mono">
													{typeof selectedPick.keyMetrics.greeks.delta ===
														"number" && (
														<span className="mr-3">
															Δ{" "}
															{selectedPick.keyMetrics.greeks.delta.toFixed(4)}
														</span>
													)}
													{typeof selectedPick.keyMetrics.greeks.theta ===
														"number" && (
														<span className="mr-3">
															Θ{" "}
															{selectedPick.keyMetrics.greeks.theta.toFixed(4)}
														</span>
													)}
													{typeof selectedPick.keyMetrics.greeks.vega ===
														"number" && (
														<span className="mr-3">
															V {selectedPick.keyMetrics.greeks.vega.toFixed(4)}
														</span>
													)}
													{typeof selectedPick.keyMetrics.greeks.gamma ===
														"number" && (
														<span>
															Γ{" "}
															{selectedPick.keyMetrics.greeks.gamma.toFixed(4)}
														</span>
													)}
												</p>
											</div>
										)}
									</div>
								)}

							{/* Suitable For */}
							{selectedPick.suitableFor?.length > 0 && (
								<div>
									<h4 className="font-semibold text-sm mb-2 flex items-center gap-2">
										<Users className="h-4 w-4 text-primary" />
										Suitable For
									</h4>
									<div className="flex flex-wrap gap-2">
										{selectedPick.suitableFor.map((s, i) =>
											s ? (
												<Badge key={s ?? i} variant="secondary" className="capitalize">
													{s.replace(/_/g, " ")}
												</Badge>
											) : null
										)}
									</div>
								</div>
							)}

							{/* Vertex AI / Gemini 2.0 Search Grounding Section */}
							{selectedPick.keyMetrics?.newsGrounding && (
								<div className="rounded-lg border p-4 bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800">
									<div className="flex items-center justify-between mb-2">
										<h4 className="font-semibold text-sm flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
											<ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
											Pre-Market News Grounding
										</h4>
										<Badge
											variant="outline"
											className={
												selectedPick.keyMetrics.newsGrounding.verdict === "CLEARED"
													? "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/50 dark:text-emerald-200 dark:border-emerald-700 font-bold"
													: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/50 dark:text-amber-200 dark:border-amber-700 font-bold"
											}
										>
											{selectedPick.keyMetrics.newsGrounding.verdict}
										</Badge>
									</div>
									<p className="text-xs text-muted-foreground leading-relaxed">
										{selectedPick.keyMetrics.newsGrounding.summary}
									</p>
									{selectedPick.keyMetrics.newsGrounding.groundedSources?.length > 0 && (
										<div className="mt-3 pt-2 border-t border-emerald-200/60 dark:border-emerald-800/60">
											<p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1">
												Live Verified Sources
											</p>
											<div className="flex flex-wrap gap-1.5">
												{selectedPick.keyMetrics.newsGrounding.groundedSources.slice(0, 3).map((url: string, idx: number) => {
													let hostname = url;
													try {
														hostname = new URL(url).hostname.replace(/^www\./, "");
													} catch {}
													return (
														<a
															key={idx}
															href={url}
															target="_blank"
															rel="noreferrer"
															className="text-[10px] text-emerald-700 dark:text-emerald-400 underline hover:no-underline flex items-center gap-0.5"
														>
															<ExternalLink className="h-2.5 w-2.5" />
															{hostname}
														</a>
													);
												})}
											</div>
										</div>
									)}
								</div>
							)}

						{selectedPick.category === "commodities" &&
							selectedPick.keyMetrics && (
								<div className="mt-3 pt-3 border-t">
									<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
										<div>
											<span className="text-muted-foreground">Exchange: </span>
											<span className="font-semibold text-amber-600 dark:text-amber-400">
												{selectedPick.exchange || "MCX"}
											</span>
										</div>
										{selectedPick.keyMetrics.deliveryCenter && (
											<div>
												<span className="text-muted-foreground">Mandi / Center: </span>
												<span className="font-medium">
													{selectedPick.keyMetrics.deliveryCenter}
												</span>
											</div>
										)}
										{selectedPick.keyMetrics.priceUnit && (
											<div>
												<span className="text-muted-foreground">Unit: </span>
												<span className="font-mono">
													{selectedPick.keyMetrics.priceUnit}
												</span>
											</div>
										)}
										{selectedPick.keyMetrics.trend && (
											<div>
												<span className="text-muted-foreground">Trend: </span>
												<span className="font-medium text-emerald-600">
													{selectedPick.keyMetrics.trend}
												</span>
											</div>
										)}
										{selectedPick.keyMetrics.targetDistancePct && (
											<div>
												<span className="text-muted-foreground">Target Upside: </span>
												<span className="font-medium text-emerald-600">
													+{selectedPick.keyMetrics.targetDistancePct}%
												</span>
											</div>
										)}
										{selectedPick.keyMetrics.stoplossDistancePct && (
											<div>
												<span className="text-muted-foreground">Stop Loss: </span>
												<span className="font-medium text-rose-600">
													-{selectedPick.keyMetrics.stoplossDistancePct}%
												</span>
											</div>
										)}
										{selectedPick.keyMetrics.riskRewardRatio && (
											<div>
												<span className="text-muted-foreground">R:R Ratio: </span>
												<span className="font-semibold text-primary">
													{selectedPick.keyMetrics.riskRewardRatio}:1
												</span>
											</div>
										)}
										{selectedPick.keyMetrics.settlementType && (
											<div>
												<span className="text-muted-foreground">Settlement: </span>
												<span className="font-medium text-[11px]">
													{selectedPick.keyMetrics.settlementType}
												</span>
											</div>
										)}
									</div>
									{selectedPick.keyMetrics.macroImplication && (
										<div className="mt-2 p-2 bg-muted/40 rounded text-xs">
											<span className="text-muted-foreground font-semibold">Macro Catalyst: </span>
											<span className="text-foreground">
												{selectedPick.keyMetrics.macroImplication}
											</span>
										</div>
									)}
								</div>
							)}

							{/* Actions */}
							<div className="flex flex-col gap-2 pt-2 border-t">
								{selectedPick.keyMetrics?.pdfUrl && (
									<Button
										variant="outline"
										className="w-full bg-amber-500/10 border-amber-500/30 hover:bg-amber-500/20 text-amber-900 dark:text-amber-200"
										onClick={() => {
											downloadPickNote(selectedPick.id);
										}}
									>
										<FileText className="h-4 w-4 mr-2 text-amber-600" />
										Download Institutional PDF Note
										<Download className="h-4 w-4 ml-auto text-amber-600" />
									</Button>
								)}
								<Button
									className="w-full"
									variant="outline"
									onClick={() => {
										setExplanationPickId(selectedPick.id);
										setExplanationOpen(true);
									}}
								>
									<BrainCircuit className="h-4 w-4 mr-2 text-primary" />
									Explain with XAI
									<ChevronRight className="h-4 w-4 ml-auto" />
								</Button>
								{selectedPick.symbol &&
									["listed_stocks", "etfs", "reits_invits"].includes(
										selectedPick.category,
									) && (
										<Button
											className="w-full"
											onClick={() => {
												setSelectedPick(null);
												navigate(
													`/agent/screener?symbol=${encodeURIComponent(selectedPick.symbol!)}`,
												);
											}}
										>
											<ExternalLink className="h-4 w-4 mr-2" />
											Deep Dive in Screener
											<ChevronRight className="h-4 w-4 ml-auto" />
										</Button>
									)}
								{selectedPick.isin && (
									<Button
										variant="outline"
										className="w-full"
										onClick={() => {
											setSelectedPick(null);
											navigate(
												`/agent/screener?isin=${encodeURIComponent(selectedPick.isin!)}`,
											);
										}}
									>
										<Info className="h-4 w-4 mr-2" />
										View by ISIN in Screener
									</Button>
								)}
								<div className="flex gap-2">
									{watchlistPickIds.has(selectedPick.id) ? (
										<Button
											variant="outline"
											size="sm"
											className="flex-1"
											onClick={() => {
												removeFromWatchlistMutation.mutate(selectedPick.id);
											}}
										>
											<BookmarkCheck className="h-4 w-4 mr-2 text-primary" />{" "}
											Watchlisted
										</Button>
									) : (
										<Button
											variant="outline"
											size="sm"
											className="flex-1"
											onClick={() => {
												addToWatchlistMutation.mutate(selectedPick.id);
											}}
										>
											<Bookmark className="h-4 w-4 mr-2" /> Add to Watchlist
										</Button>
									)}
									<Button
										variant="outline"
										size="sm"
										className="flex-1"
										onClick={() => {
											handleShare(selectedPick.id, "whatsapp");
											setSelectedPick(null);
										}}
									>
										<Share2 className="h-4 w-4 mr-2" /> Share
									</Button>
								</div>
							</div>
						</div>
					</SheetContent>
				</Sheet>
			)}

			{/* Slide to Confirm Basket Modal for Sheet View */}
			{sheetBasketModalPick && (
				<SlideToConfirmOrderModal
					isOpen={!!sheetBasketModalPick}
					onClose={() => setSheetBasketModalPick(null)}
					strategyName={
						(sheetBasketModalPick.keyMetrics as any)?.strategy ||
						sheetBasketModalPick.instrumentName
					}
					symbol={sheetBasketModalPick.symbol || "NIFTY"}
					legs={extractDerivativeLegs(sheetBasketModalPick)}
					lotSize={resolveLotSize(
						sheetBasketModalPick.symbol,
						Number((sheetBasketModalPick.keyMetrics as any)?.lotSize),
					)}
					recoPrice={sheetBasketModalPick.recoPrice}
					isCreditStrategy={
						(sheetBasketModalPick.keyMetrics as any)?.isCreditStrategy === true
					}
					marginRequired={Number(
						(sheetBasketModalPick.keyMetrics as any)?.marginRequired,
					)}
					maxProfit={(sheetBasketModalPick.keyMetrics as any)?.maxProfit}
					maxLoss={(sheetBasketModalPick.keyMetrics as any)?.maxLoss}
				/>
			)}

			{/* 1-Click Client Advisory Dispatch Modal for Sheet View */}
			{sheetDispatchModalPick && (
				<PartnerClientDispatchModal
					isOpen={!!sheetDispatchModalPick}
					onClose={() => setSheetDispatchModalPick(null)}
					pick={sheetDispatchModalPick}
					formattedMessage={buildWhatsappFormattedMessage(sheetDispatchModalPick)}
				/>
			)}

			{/* XAI Explanation Dialog */}
			<Dialog open={explanationOpen} onOpenChange={setExplanationOpen}>
				<DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<BrainCircuit className="h-5 w-5 text-primary" />
							AI Explanation (XAI)
						</DialogTitle>
						<DialogDescription>
							Deep-dive into the AI decision rationale and confidence metrics
						</DialogDescription>
					</DialogHeader>

					{loadingExplanation ? (
						<div className="py-12 text-center">
							<RefreshCw className="h-8 w-8 animate-spin mx-auto text-primary mb-4" />
							<p className="text-muted-foreground font-medium">
								Generating technical explanation...
							</p>
							<p className="text-xs text-muted-foreground mt-2">
								Analyzing 50+ technical and fundamental indicators
							</p>
						</div>
					) : explanationData ? (
						<div className="space-y-6">
							<div className="p-4 bg-primary/5 rounded-lg border border-primary/20">
								<h4 className="font-semibold text-sm flex items-center gap-2 mb-2">
									<Lightbulb className="h-4 w-4 text-primary" />
									Primary Rationale
								</h4>
								<div className="text-sm leading-relaxed text-foreground/90">
									{typeof explanationData.explanation === "string"
										? explanationData.explanation
										: explanationData.rationale ||
											"The AI model identified this security as a high-potential opportunity based on a combination of bullish technical momentum and improving fundamental metrics."}
								</div>
							</div>

							<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
								<Card className="p-3 bg-muted/30">
									<p className="text-[10px] text-muted-foreground uppercase font-bold">
										Signal Strength
									</p>
									<p className="text-lg font-bold text-primary">
										{explanationData.confidence ||
											explanationData.confidence_score ||
											explanationData.confidenceScore ||
											85}
										%
									</p>
								</Card>
								<Card className="p-3 bg-muted/30">
									<p className="text-[10px] text-muted-foreground uppercase font-bold">
										Regime Impact
									</p>
									<p className="text-lg font-bold text-amber-600">
										{explanationData.regimeImpact ||
											explanationData.risk_weight ||
											"Neutral"}
									</p>
								</Card>
								<Card className="p-3 bg-muted/30">
									<p className="text-[10px] text-muted-foreground uppercase font-bold">
										Base Score
									</p>
									<p className="text-lg font-bold">
										{explanationData.baselineScore || "v2.4.1"}
									</p>
								</Card>
								<Card className="p-3 bg-muted/30">
									<p className="text-[10px] text-muted-foreground uppercase font-bold">
										Predicted Ret.
									</p>
									<p className="text-lg font-bold text-green-600">
										+{explanationData.predictedReturn || 92}%
									</p>
								</Card>
							</div>

							{(explanationData.featureContributions ||
								explanationData.feature_importance) && (
								<div className="space-y-3">
									<h4 className="text-sm font-semibold flex items-center gap-2">
										<Activity className="h-4 w-4 text-primary" />
										Decision Drivers (Feature Importance)
									</h4>
									<div className="space-y-2">
										{explanationData.featureContributions
											? explanationData.featureContributions
												.filter((fc: any) => fc && (fc.featureName || fc.feature))
												.map((fc: any, idx: number) => {
													// API returns { featureName, contribution } (contribution already in %)
													const name = fc.featureName || fc.feature || "";
													// contribution is in % (e.g. 2.5 means 2.5%); impact is 0-1 decimal
													const pct = Number.isFinite(fc.contribution)
														? fc.contribution
														: Number.isFinite(fc.impact) ? fc.impact * 100 : 0;
													const absPct = Math.min(Math.abs(pct), 100);
													return (
														<div key={name || idx} className="space-y-1">
															<div className="flex justify-between text-xs">
																<span className="capitalize">
																	{name.replace(/_/g, " ") || "—"}
																</span>
																<span className={`font-medium ${pct >= 0 ? "text-green-600" : "text-red-600"}`}>
																	{pct >= 0 ? "+" : ""}{pct.toFixed(1)}%
																</span>
															</div>
															<Progress value={absPct} className="h-1.5" />
														</div>
													);
												})
											: Object.entries(explanationData.feature_importance).map(
													([feature, importance]: [string, any]) => (
														<div key={feature} className="space-y-1">
															<div className="flex justify-between text-xs">
																<span className="capitalize">
																	{feature?.replace(/_/g, " ") ?? ""}
																</span>
																<span className="font-medium text-muted-foreground">
																	{(importance * 100).toFixed(1)}%
																</span>
															</div>
															<Progress
																value={importance * 100}
																className="h-1.5"
															/>
														</div>
													),
												)}
									</div>
								</div>
							)}

							{explanationData.technical_indicators && (
								<div className="space-y-3">
									<h4 className="text-sm font-semibold flex items-center gap-2">
										<Zap className="h-4 w-4 text-primary" />
										Technical Analysis Summary
									</h4>
									<div className="grid grid-cols-2 gap-2">
										{Object.entries(explanationData.technical_indicators).map(
											([name, status]: [string, any]) => (
												<div
													key={name}
													className="flex items-center justify-between p-2 rounded-md bg-muted/20 border"
												>
													<span className="text-xs">{name}</span>
													<Badge
														variant={
															status === "Bullish" || status === "Overbought"
																? "default"
																: status === "Bearish" || status === "Oversold"
																	? "destructive"
																	: "secondary"
														}
														className="text-[10px] h-5"
													>
														{status}
													</Badge>
												</div>
											),
										)}
									</div>
								</div>
							)}
						</div>
					) : (
						<div className="py-8 text-center border rounded-lg bg-muted/20">
							<AlertTriangle className="h-8 w-8 text-amber-500 mx-auto mb-2" />
							<p className="text-sm font-medium text-foreground mb-1">
								XAI explanation is currently unavailable for this pick.
							</p>
							<p className="text-xs text-muted-foreground mb-3">
								{explanationErrorDetail instanceof Error
									? explanationErrorDetail.message
									: "The AI analysis model may still be synthesizing metrics or the server was temporarily busy."}
							</p>
							<Button
								variant="outline"
								size="sm"
								className="gap-2"
								onClick={() => {
									refetchExplanation();
								}}
							>
								<RefreshCw className="h-3.5 w-3.5" />
								Retry Generation
							</Button>
						</div>
					)}

					<DialogFooter className="mt-4 border-t pt-4">
						<Button variant="outline" onClick={() => setExplanationOpen(false)}>
							Close Explanation
						</Button>
						<Button className="gap-2">
							<Download className="h-4 w-4" />
							Export Technical Report
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Dialog open={shareDialogOpen} onOpenChange={setShareDialogOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Share Pick via Email</DialogTitle>
						<DialogDescription>
							Enter the recipient's email address to share this investment pick.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-4 py-4">
						<div className="space-y-2">
							<Label htmlFor="email">Email Address</Label>
							<Input
								id="email"
								type="email"
								placeholder="client@example.com"
								value={shareEmail}
								onChange={(e) => setShareEmail(e.target.value)}
							/>
						</div>
					</div>
					<DialogFooter>
						<Button variant="outline" onClick={() => setShareDialogOpen(false)}>
							Cancel
						</Button>
						<Button
							onClick={handleEmailShare}
							disabled={!shareEmail || shareMutation.isPending}
						>
							{shareMutation.isPending ? "Sending..." : "Send Email"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Share with Clients dialog (T006) */}
			<Dialog
				open={shareClientsDialogOpen}
				onOpenChange={setShareClientsDialogOpen}
			>
				<DialogContent className="max-w-lg">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<Users className="h-5 w-5" />
							Share Pick with Clients
						</DialogTitle>
						<DialogDescription>
							{shareClientsPick && (
								<span className="font-medium text-foreground">
									{shareClientsPick.symbol || shareClientsPick.instrumentName}
									{shareClientsPick.targetPrice &&
										shareClientsPick.recoPrice && (
											<span className="ml-2 text-green-600">
												+
												{(
													((Number(shareClientsPick.targetPrice) -
														Number(shareClientsPick.recoPrice)) /
														Number(shareClientsPick.recoPrice)) *
													100
												).toFixed(1)}
												% target
											</span>
										)}
								</span>
							)}
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-4 py-2">
						{/* Channel selector */}
						<div className="flex gap-2">
							<Button
								size="sm"
								variant={
									shareClientsChannel === "whatsapp" ? "default" : "outline"
								}
								onClick={() => setShareClientsChannel("whatsapp")}
								className="flex-1"
							>
								<MessageSquare className="h-4 w-4 mr-2" />
								WhatsApp
							</Button>
							<Button
								size="sm"
								variant={
									shareClientsChannel === "email" ? "default" : "outline"
								}
								onClick={() => setShareClientsChannel("email")}
								className="flex-1"
							>
								<Mail className="h-4 w-4 mr-2" />
								Email
							</Button>
						</div>

						{/* Contact list */}
						<div>
							<div className="flex items-center justify-between mb-2">
								<Label className="text-sm font-medium">Select Contacts</Label>
								<div className="flex items-center gap-3">
									<label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none">
										<input
											type="checkbox"
											className="h-3 w-3 cursor-pointer"
											checked={hideUnreachable}
											onChange={(e) => setHideUnreachable(e.target.checked)}
										/>
										Hide unreachable
									</label>
									<button
										className="text-xs text-primary hover:underline"
										onClick={() => {
											const reachable = (marketingContacts as any[])
												.filter((c) =>
													shareClientsChannel === "email"
														? !!c.email
														: !!c.phone && !c.phone.startsWith("+XXXX"),
												)
												.map((c) => c.id);
											setShareClientsSelected((prev) =>
												reachable.every((id) => prev.includes(id))
													? []
													: reachable,
											);
										}}
									>
										{(marketingContacts as any[])
											.filter((c) =>
												shareClientsChannel === "email"
													? !!c.email
													: !!c.phone && !c.phone.startsWith("+XXXX"),
											)
											.every((c) => shareClientsSelected.includes(c.id))
											? "Deselect All"
											: "Select All"}
									</button>
								</div>
							</div>
							<ScrollArea className="h-52 border rounded-lg p-2">
								{(marketingContacts as any[]).length === 0 ? (
									<div className="text-center py-6 text-muted-foreground text-sm">
										No contacts found. Add prospects from the Lead Pipeline.
									</div>
								) : (
									<div className="space-y-1">
										{(marketingContacts as any[])
											.filter((c: any) => {
												const reachable =
													shareClientsChannel === "email"
														? !!c.email
														: !!c.phone && !c.phone.startsWith("+XXXX");
												return !hideUnreachable || reachable;
											})
											.map((c: any) => {
												const reachable =
													shareClientsChannel === "email"
														? !!c.email
														: !!c.phone && !c.phone.startsWith("+XXXX");
												return (
													<label
														key={c.id}
														htmlFor={`share-client-${c.id}`}
														className={`flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer hover:bg-muted transition-colors ${
															!reachable ? "opacity-40 cursor-not-allowed" : ""
														}`}
														onClick={() => {
															if (!reachable) return;
															setShareClientsSelected((prev) =>
																prev.includes(c.id)
																	? prev.filter((id) => id !== c.id)
																	: [...prev, c.id],
															);
														}}
													>
														<Checkbox
															id={`share-client-${c.id}`}
															checked={shareClientsSelected.includes(c.id)}
															disabled={!reachable}
															onCheckedChange={() => {
																if (!reachable) return;
																setShareClientsSelected((prev) =>
																	prev.includes(c.id)
																		? prev.filter((id) => id !== c.id)
																		: [...prev, c.id],
																);
															}}
														/>
														<div className="flex-1 min-w-0">
															<p className="text-sm font-medium truncate">
																{c.name}
															</p>
															<p className="text-xs text-muted-foreground truncate">
																{shareClientsChannel === "email"
																	? c.email || "no email"
																	: c.phone || "no phone"}
															</p>
														</div>
														<Badge
															variant={
																c.source === "prospect"
																	? "outline"
																	: "secondary"
															}
															className="text-xs"
														>
															{c.source === "prospect" ? "P" : "C"}
														</Badge>
													</label>
												);
											})}
									</div>
								)}
							</ScrollArea>
						</div>
					</div>

					<DialogFooter>
						<Button
							variant="outline"
							onClick={() => setShareClientsDialogOpen(false)}
						>
							Cancel
						</Button>
						<Button
							disabled={
								shareClientsSelected.length === 0 || sharePickMutation.isPending
							}
							onClick={() => {
								if (!shareClientsPick) return;
								sharePickMutation.mutate({
									pickId: shareClientsPick.id,
									clientIds: shareClientsSelected,
									channel: shareClientsChannel,
								});
							}}
						>
							<Send className="h-4 w-4 mr-2" />
							{sharePickMutation.isPending
								? "Sending…"
								: `Share with ${shareClientsSelected.length} contact${shareClientsSelected.length !== 1 ? "s" : ""}`}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Pre-IPO Allocation Interest Modal */}
			<Dialog open={preIpoInterestOpen} onOpenChange={setPreIpoInterestOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2 text-base font-bold">
							<Target className="h-5 w-5 text-indigo-600" />
							Request Allocation — {preIpoInterestCompany?.companyName}
						</DialogTitle>
						<DialogDescription className="text-xs">
							Record institutional pre-IPO allocation interest for your client. Our capital markets desk will coordinate verification and allotment.
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-3 py-2 text-xs">
						<div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900 grid grid-cols-2 gap-2 text-[11px]">
							<div>
								<span className="text-muted-foreground">Price Band:</span>
								<p className="font-semibold text-slate-800 dark:text-slate-200">{preIpoInterestCompany?.priceRange}</p>
							</div>
							<div>
								<span className="text-muted-foreground">Min Ticket:</span>
								<p className="font-semibold text-slate-800 dark:text-slate-200">{preIpoInterestCompany?.minInvestment}</p>
							</div>
							<div>
								<span className="text-muted-foreground">GMP:</span>
								<p className="font-semibold text-emerald-600">+{preIpoInterestCompany?.gmpPercentage}%</p>
							</div>
							<div>
								<span className="text-muted-foreground">Timeline:</span>
								<p className="font-semibold text-slate-800 dark:text-slate-200">{preIpoInterestCompany?.openDate}</p>
							</div>
						</div>

						<div className="space-y-1">
							<Label className="text-xs">Client Full Name *</Label>
							<Input
								placeholder="e.g. Ramesh Kumar"
								value={preIpoClientName}
								onChange={(e) => setPreIpoClientName(e.target.value)}
								className="h-8 text-xs"
							/>
						</div>

						<div className="grid grid-cols-2 gap-2">
							<div className="space-y-1">
								<Label className="text-xs">Client Mobile / WhatsApp *</Label>
								<Input
									placeholder="+91 98765 43210"
									value={preIpoClientPhone}
									onChange={(e) => setPreIpoClientPhone(e.target.value)}
									className="h-8 text-xs"
								/>
							</div>
							<div className="space-y-1">
								<Label className="text-xs">Client Email</Label>
								<Input
									placeholder="client@example.com"
									value={preIpoClientEmail}
									onChange={(e) => setPreIpoClientEmail(e.target.value)}
									className="h-8 text-xs"
								/>
							</div>
						</div>

						<div className="grid grid-cols-2 gap-2">
							<div className="space-y-1">
								<Label className="text-xs">Investor Category</Label>
								<Select value={preIpoInvestorCategory} onValueChange={setPreIpoInvestorCategory}>
									<SelectTrigger className="h-8 text-xs">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="hni">HNI (&gt; ₹2 Lakhs)</SelectItem>
										<SelectItem value="ultra_hni">Ultra HNI (&gt; ₹10 Lakhs)</SelectItem>
										<SelectItem value="retail">Retail Accredited</SelectItem>
										<SelectItem value="corporate">Corporate / Family Office</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<div className="space-y-1">
								<Label className="text-xs">Requested Lots / Units</Label>
								<Input
									type="number"
									min={1}
									value={preIpoRequestedLots}
									onChange={(e) => setPreIpoRequestedLots(Math.max(1, Number(e.target.value) || 1))}
									className="h-8 text-xs"
								/>
							</div>
						</div>

						<div className="space-y-1">
							<Label className="text-xs">Advisor Notes (Optional)</Label>
							<Input
								placeholder="Specific allotment request or client preferences"
								value={preIpoNotes}
								onChange={(e) => setPreIpoNotes(e.target.value)}
								className="h-8 text-xs"
							/>
						</div>

						<div className="flex items-start gap-2 pt-2 border-t">
							<Checkbox
								id="pre-ipo-ack"
								checked={preIpoAckChecked}
								onCheckedChange={(c) => setPreIpoAckChecked(c === true)}
								className="mt-0.5"
							/>
							<label htmlFor="pre-ipo-ack" className="text-[10px] text-muted-foreground leading-relaxed cursor-pointer">
								I confirm that this client meets SEBI Accredited Investor eligibility criteria, understands the illiquidity risks of unlisted pre-IPO instruments, and has signed necessary risk disclosures.
							</label>
						</div>
					</div>

					<DialogFooter>
						<Button
							variant="outline"
							size="sm"
							onClick={() => setPreIpoInterestOpen(false)}
							disabled={preIpoSubmitting}
						>
							Cancel
						</Button>
						<Button
							size="sm"
							className="bg-indigo-600 hover:bg-indigo-700 text-white"
							onClick={handleSubmitPreIpoInterest}
							disabled={preIpoSubmitting}
						>
							{preIpoSubmitting ? "Submitting…" : "Confirm Request"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* ASBA / Live Public IPO Application Guide Modal */}
			<Dialog open={asbaModalOpen} onOpenChange={setAsbaModalOpen}>
				<DialogContent className="max-w-md sm:max-w-lg">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2 text-base font-bold">
							<Rocket className="h-5 w-5 text-emerald-600" />
							ASBA / UPI Application Guide: {asbaModalIpo?.companyName}
						</DialogTitle>
						<DialogDescription className="text-xs">
							Step-by-step bidding procedure for live public offerings under SEBI ASBA guidelines.
						</DialogDescription>
					</DialogHeader>
					{asbaModalIpo && (() => {
						const calc = getCalculatedListingGain(asbaModalIpo);
						return (
							<div className="space-y-4 py-2 text-xs">
								<div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between">
									<div>
										<p className="font-semibold text-emerald-950 dark:text-emerald-100">Cut-off Price Bid</p>
										<p className="text-emerald-700 dark:text-emerald-300">₹{calc.upperPrice} × {calc.lotSize} shares</p>
									</div>
									<div className="text-right">
										<p className="font-bold text-sm text-emerald-900 dark:text-emerald-100">₹{calc.totalLotInvestment.toLocaleString("en-IN")}</p>
										<p className="text-[10px] text-emerald-700 dark:text-emerald-400">Blocked Amount / Lot</p>
									</div>
								</div>

								<div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2 text-[11px]">
									<div>
										<p className="text-[10px] text-muted-foreground">Expected Listing Price</p>
										<p className="font-bold text-emerald-600">₹{calc.expectedListingPrice} (+{calc.gmpPct}%)</p>
										<p className="text-[10px] text-muted-foreground">Range: ₹{calc.priceRange.bearishPrice} - ₹{calc.priceRange.bullishPrice}</p>
									</div>
									<div className="text-right">
										<p className="text-[10px] text-muted-foreground">Estimated Net Return / Lot</p>
										<p className="font-bold text-emerald-600">+₹{calc.gainPerLot.toLocaleString("en-IN")}</p>
										<p className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">Net: +₹{calc.netGainPerLot.toLocaleString("en-IN")} (Post 20% STCG)</p>
									</div>
								</div>

								<div className="space-y-2.5">
									<h4 className="font-semibold text-slate-900 dark:text-slate-100 text-xs">How to Bid via UPI (Retail / sHNI):</h4>
									<div className="space-y-2 text-slate-600 dark:text-slate-300">
										<div className="flex gap-2">
											<span className="font-bold text-emerald-600 shrink-0">1.</span>
											<span>Log in to your broker app (Zerodha, Groww, AngelOne, Upstox, etc.) and navigate to the <b>IPO</b> section.</span>
										</div>
										<div className="flex gap-2">
											<span className="font-bold text-emerald-600 shrink-0">2.</span>
											<span>Select <b>{asbaModalIpo.companyName}</b> and enter your bid at the <b>Cut-off Price (₹{calc.upperPrice})</b> for <b>{calc.lotSize}</b> shares (or multiples).</span>
										</div>
										<div className="flex gap-2">
											<span className="font-bold text-emerald-600 shrink-0">3.</span>
											<span>Enter your registered <b>UPI ID</b> (BHIM, Google Pay, PhonePe) and submit.</span>
										</div>
										<div className="flex gap-2">
											<span className="font-bold text-emerald-600 shrink-0">4.</span>
											<span>Accept the <b>UPI Mandate request</b> in your banking app before 5:00 PM on closing date (<b>{asbaModalIpo.closeDate}</b>).</span>
										</div>
									</div>
								</div>

								<div className="space-y-2.5 pt-1">
									<h4 className="font-semibold text-slate-900 dark:text-slate-100 text-xs">How to Bid via NetBanking ASBA (HNI &gt; ₹2 Lakhs):</h4>
									<p className="text-slate-600 dark:text-slate-300">
										Log in to HDFC, ICICI, SBI, Kotak, or Axis NetBanking &rarr; Select <b>e-Services / Invest in IPO (ASBA)</b> &rarr; Choose <b>{asbaModalIpo.companyName}</b> &rarr; Enter your CDSL/NSDL Demat Account Number and PAN.
									</p>
								</div>

								<div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[10px] text-amber-800 dark:text-amber-200">
									<b>Note:</b> Your funds are NOT debited immediately. They remain blocked in your bank account, continuing to earn interest, until allotment is finalized. If not allotted, the hold is unblocked automatically.
								</div>
							</div>
						);
					})()}
					<DialogFooter className="flex items-center justify-between sm:justify-between gap-2">
						<Button
							variant="outline"
							size="sm"
							onClick={() => {
								if (asbaModalIpo) handleShareIpoWhatsApp(asbaModalIpo);
							}}
							className="text-xs"
						>
							<Send className="h-3.5 w-3.5 mr-1.5 text-emerald-600" />
							Share with Client
						</Button>
						<Button
							size="sm"
							onClick={() => setAsbaModalOpen(false)}
							className="text-xs bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
						>
							Close
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Save AI Strategy as Model Portfolio Modal */}
			<Dialog open={saveModelPortfolioOpen} onOpenChange={setSaveModelPortfolioOpen}>
				<DialogContent className="max-w-lg">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2 text-base font-bold">
							<Bookmark className="h-5 w-5 text-primary" />
							Save Strategy as Model Portfolio
						</DialogTitle>
						<DialogDescription className="text-xs">
							Convert this high-conviction AI stock basket into a registered Model Portfolio with FASP-AI quantitative guardrails.
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-4 py-2">
						<div className="space-y-1.5">
							<Label htmlFor="model-name" className="text-xs font-semibold">
								Model Portfolio Name
							</Label>
							<Input
								id="model-name"
								value={modelPortfolioName}
								onChange={(e) => setModelPortfolioName(e.target.value)}
								placeholder="e.g. AI Strategy: High Growth Multicap"
								className="text-xs"
							/>
						</div>

						<div className="grid grid-cols-3 gap-2 p-2.5 rounded-lg bg-muted/40 border text-xs">
							<div>
								<span className="text-[10px] text-muted-foreground uppercase font-medium">Risk Profile</span>
								<p className="font-semibold capitalize">{stockRiskLevel.replace("_", " ")}</p>
							</div>
							<div>
								<span className="text-[10px] text-muted-foreground uppercase font-medium">Time Horizon</span>
								<p className="font-semibold capitalize">{stockTimeHorizon.replace("_", " ")}</p>
							</div>
							<div>
								<span className="text-[10px] text-muted-foreground uppercase font-medium">Target Basket</span>
								<p className="font-semibold">{aiRecommendations.length} Stocks</p>
							</div>
						</div>

						<div className="space-y-2">
							<div className="flex items-center justify-between text-xs font-semibold">
								<span>Guarded Asset Allocations</span>
								{(() => {
									const limits = getRiskGuardLimits(stockRiskLevel, aiRecommendations.length);
									return (
										<span className="text-muted-foreground text-[11px] font-normal">
											Max {limits.maxSingleWeight}% Stock | Max {limits.maxSectorWeight}% Sector | Min {limits.minFloor}% Floor
										</span>
									);
								})()}
							</div>
							<ScrollArea className="h-44 border rounded-md p-2 bg-background">
								{(() => {
									const weights = computeGuardedPortfolioWeights(aiRecommendations, stockRiskLevel);
									return (
										<div className="space-y-1.5">
											{aiRecommendations.map((stock: AIStockRecommendation) => (
												<div key={stock.id} className="flex items-center justify-between text-xs py-1 px-1.5 hover:bg-muted/50 rounded">
													<div className="flex items-center gap-2">
														<span className="font-bold text-foreground">{stock.symbol}</span>
														<span className="text-[10px] text-muted-foreground truncate max-w-[150px]">{stock.companyName}</span>
														<Badge variant="outline" className="text-[9px] py-0 px-1 border-muted-foreground/30">
															{stock.sector}
														</Badge>
													</div>
													<div className="flex items-center gap-2">
														<span className="font-mono font-semibold text-primary">{weights[stock.id]}%</span>
													</div>
												</div>
											))}
										</div>
									);
								})()}
							</ScrollArea>
						</div>

						{/* FASP-AI Decision Support Disclosure */}
						<div className="flex items-start gap-2 p-2.5 rounded-md bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-800 dark:text-amber-300">
							<AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
							<p className="leading-tight">
								<strong>FASP-AI v3.0 Compliance:</strong> This model portfolio serves as inspirational Decision Support guidance for your advisory practice. It does not execute client orders automatically.
							</p>
						</div>
					</div>

					<DialogFooter>
						<Button
							variant="outline"
							onClick={() => setSaveModelPortfolioOpen(false)}
							disabled={savingModelPortfolio}
							className="text-xs"
						>
							Cancel
						</Button>
						<Button
							onClick={handleSaveModelPortfolio}
							disabled={savingModelPortfolio || !modelPortfolioName.trim()}
							className="text-xs gap-1.5"
						>
							{savingModelPortfolio ? (
								<>
									<RefreshCw className="h-3.5 w-3.5 animate-spin" />
									<span>Publishing Portfolio…</span>
								</>
							) : (
								<>
									<Sparkles className="h-3.5 w-3.5" />
									<span>Confirm & Save Model Portfolio</span>
								</>
							)}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Floating Advisor Basket Composer Dock */}
			<PickBasketComposer
				selectedPicks={todayPicks.filter((p) => selectedPickIds.has(p.id))}
				onClearSelection={() => setSelectedPickIds(new Set())}
				onSlideOrderOpen={(picks) => {
					if (picks.length > 0) setSheetBasketModalPick(picks[0]);
				}}
				onDispatchOpen={(picks) => {
					if (picks.length > 0) {
						setShareClientsPick(picks[0]);
						setShareClientsDialogOpen(true);
					}
				}}
			/>

			{/* FASP-AI Algorithmic Explainability Modal */}
			<FaspExplainabilityModal
				isOpen={Boolean(faspModalPick)}
				onClose={() => setFaspModalPick(null)}
				pick={faspModalPick}
			/>
			<Dialog open={Boolean(cdsTradePick)} onOpenChange={(open) => !open && setCdsTradePick(null)}>
				<DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<ArrowRightLeft className="h-5 w-5 text-blue-600" />
							Execute / Hedge in Currency &amp; IRD ({cdsTradePick?.symbol || cdsTradePick?.instrumentName})
						</DialogTitle>
					</DialogHeader>
					{cdsTradePick && (
						<UpstoxCurrencyIrdPanel
							initialSymbol={(cdsTradePick as any).instrumentId || cdsTradePick.symbol || "USDINR"}
							initialSide={
								(cdsTradePick.keyMetrics as any)?.isInterestRateDerivative ? "sell" : "buy"
							}
							initialLimitPrice={String(cdsTradePick.recoPrice || "")}
							initialAssetClass={
								(cdsTradePick.keyMetrics as any)?.isInterestRateDerivative
									? "INTEREST_RATE_DERIVATIVES"
									: "CURRENCY_DERIVATIVES"
							}
						/>
					)}
				</DialogContent>
			</Dialog>
		</div>
	);
}

interface PickCardProps {
	pick: DailyPick;
	showDetails?: boolean;
	compact?: boolean;
	isWatchlisted?: boolean;
	onAddToWatchlist?: (pickId: number) => void;
	onRemoveFromWatchlist?: (pickId: number) => void;
	onShareEmail?: (pickId: number) => void;
	onShareWhatsApp?: (pickId: number) => void;
	onShareClients?: (pick: DailyPick) => void;
	onClick?: (pick: DailyPick) => void;
	onExplain?: (pickId: number) => void;
	onFaspExplain?: (pick: DailyPick) => void;
	isSelected?: boolean;
	onSelectToggle?: (pickId: number) => void;
}

// ─── PicksTable ────────────────────────────────────────────────────────────────
interface PicksTableProps {
	picks: DailyPick[];
	onRowClick?: (pick: DailyPick) => void;
	showReturn?: boolean;
}

function PicksTable({
	picks,
	onRowClick,
	showReturn: _showReturn = false,
}: PicksTableProps) {
	const [sortCol, setSortCol] = useState<string>("recoDate");
	const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
	const [expandedPickId, setExpandedPickId] = useState<number | null>(null);
	const [basketModalPick, setBasketModalPick] = useState<DailyPick | null>(null);
	const [dispatchModalPick, setDispatchModalPick] = useState<DailyPick | null>(null);

	const handleSort = (col: string) => {
		if (sortCol === col) {
			setSortDir((d) => (d === "asc" ? "desc" : "asc"));
		} else {
			setSortCol(col);
			setSortDir("asc");
		}
	};

	const sorted = [...picks].sort((a, b) => {
		let av: any, bv: any;
		switch (sortCol) {
			case "name":
				av = a.instrumentName;
				bv = b.instrumentName;
				break;
			case "category":
				av = a.category;
				bv = b.category;
				break;
			case "status":
				av = a.status;
				bv = b.status;
				break;
			case "signal":
				av = computePickDynamicSignal(a).signal;
				bv = computePickDynamicSignal(b).signal;
				break;
			case "rating":
				av = computePickDynamicSignal(a).rating;
				bv = computePickDynamicSignal(b).rating;
				break;
			case "entry":
				av = a.recoPrice;
				bv = b.recoPrice;
				break;
			case "ltp":
				av = safeNum(a.currentPrice) > 0 ? safeNum(a.currentPrice) : safeNum(a.recoPrice);
				bv = safeNum(b.currentPrice) > 0 ? safeNum(b.currentPrice) : safeNum(b.recoPrice);
				break;
			case "target":
				av = a.targetPrice;
				bv = b.targetPrice;
				break;
			case "stoploss":
				av = a.stoplossPrice;
				bv = b.stoplossPrice;
				break;
			case "upside":
				av =
					a.targetPrice && a.recoPrice
						? (a.targetPrice - a.recoPrice) / a.recoPrice
						: 0;
				bv =
					b.targetPrice && b.recoPrice
						? (b.targetPrice - b.recoPrice) / b.recoPrice
						: 0;
				break;
			case "return":
				av = a.returnPct ?? 0;
				bv = b.returnPct ?? 0;
				break;
			case "confidence":
				av = a.confidenceScore ?? 0;
				bv = b.confidenceScore ?? 0;
				break;
			case "risk": {
				const riskOrder: Record<string, number> = { low: 0, medium: 1, high: 2 };
				av = riskOrder[a.riskLevel ?? ""] ?? 1;
				bv = riskOrder[b.riskLevel ?? ""] ?? 1;
				break;
			}
			case "horizon": {
				const hOrder: Record<string, number> = {
					intraday: 0,
					ultra_short_term: 1,
					ultra_short: 1,
					short_term: 2,
					short: 2,
					medium_term: 3,
					medium: 3,
					long_term: 4,
					long: 4,
				};
				av = hOrder[normalizePickHorizon(a.timeHorizon)] ?? 2;
				bv = hOrder[normalizePickHorizon(b.timeHorizon)] ?? 2;
				break;
			}
			case "recoDate":
				av = new Date(a.recoDate).getTime();
				bv = new Date(b.recoDate).getTime();
				break;
			default:
				av = 0;
				bv = 0;
		}
		if (av < bv) return sortDir === "asc" ? -1 : 1;
		if (av > bv) return sortDir === "asc" ? 1 : -1;
		return 0;
	});

	// biome-ignore lint/correctness/noComponentHookFactories: local table helper
	const SortIcon = ({ col }: { col: string }) => {
		if (sortCol !== col)
			return <ArrowUpDown className="h-3 w-3 opacity-40 ml-1 inline" />;
		return sortDir === "asc" ? (
			<ChevronUp className="h-3 w-3 ml-1 inline text-primary" />
		) : (
			<ChevronDown className="h-3 w-3 ml-1 inline text-primary" />
		);
	};

	// biome-ignore lint/correctness/noComponentHookFactories: local table helper
	const Th = ({
		col,
		label,
		right,
	}: { col: string; label: string; right?: boolean }) => (
		<th
			onClick={() => handleSort(col)}
			className={`px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground cursor-pointer select-none whitespace-nowrap hover:text-foreground transition-colors ${right ? "text-right" : "text-left"}`}
		>
			{label}
			<SortIcon col={col} />
		</th>
	);

	return (
		<div className="overflow-x-auto rounded-lg border">
			<table className="w-full text-sm border-collapse">
				<thead className="bg-muted/60 sticky top-0 z-10">
					<tr>
						<th className="px-3 py-2.5 text-xs font-semibold text-muted-foreground text-left w-8">
							#
						</th>
						<Th col="name" label="Instrument" />
						<Th col="category" label="Type" />
						<Th col="signal" label="Live Signal" />
						<Th col="rating" label="Rating" />
						<Th col="status" label="Status" />
						<Th col="entry" label="Entry" right />
						<Th col="ltp" label="Live LTP" right />
						<Th col="target" label="Target" right />
						<Th col="stoploss" label="SL" right />
						<Th col="upside" label="Upside" right />
						<Th col="return" label="Return" right />
						<Th col="confidence" label="AI%" right />
						<Th col="risk" label="Risk" />
						<Th col="horizon" label="Horizon" />
						<Th col="recoDate" label="Date" />
					</tr>
				</thead>
				<tbody>
					{sorted.map((pick, idx) => {
						const isExpired =
							pick.status === "expired" ||
							Boolean(pick.isExpired) ||
							isPickExpiredAt(pick.expiryDate, pick.timeHorizon, pick.category);
						const effectiveStatus = isExpired && pick.status === "live" ? "expired" : pick.status;
						const status = statusConfig[effectiveStatus] || statusConfig.live;
						const visibilityUntil =
							pick.visibilityUntil ||
							getPickVisibilityEndDate(pick.recoDate, pick.expiryDate, pick.timeHorizon);
						const _tgt = safeNum(pick.targetPrice);
						const _rec = safeNum(pick.recoPrice);
						const _cur = safeNum(pick.currentPrice ?? pick.recoPrice);
						const dyn = computePickDynamicSignal(pick, _cur, effectiveStatus);
						const signalBadgeClass = getSignalBadgeColor(dyn.signal);
						const signalText = getSignalBadgeText(dyn.signal);
						const isCredit =
							(pick.keyMetrics as any)?.isCreditStrategy === true ||
							(pick.category === "derivatives" && _tgt < _rec && _rec > 0);
						const isTargetAchieved =
							effectiveStatus === "target_hit" ||
							(_tgt > 0 && _cur > 0 && (isCredit ? _cur <= _tgt : _cur >= _tgt));
						const upsidePct: number | null =
							isTargetAchieved
								? 0
								: _tgt > 0 && _cur > 0
									? isCredit
										? ((_cur - _tgt) / _cur) * 100
										: ((_tgt - _cur) / _cur) * 100
									: _tgt && _rec
										? isCredit
											? ((_rec - _tgt) / _rec) * 100
											: ((_tgt - _rec) / _rec) * 100
										: null;
						const returnPct: number | null =
							(pick.daysHeld ?? 0) === 0 && Math.abs(_cur - _rec) < 0.01
								? 0
								: pick.returnPct != null
									? safeNum(pick.returnPct)
									: pick.currentPrice && _rec
										? isCredit
											? ((_rec - _cur) / _rec) * 100
											: ((_cur - _rec) / _rec) * 100
										: null;
						const isPreIpo = isPreIpoPick(pick);
						const isUnlisted = pick.category === "unlisted" || isPreIpo;
						const stageInfo = isUnlisted ? getPickRegulatoryStageInfo(pick) : null;
						const catLabel = stageInfo ? stageInfo.badgeLabel : (categoryLabels[pick.category] || pick.category);
						const horizon = pick.timeHorizon
							? horizonConfig[pick.timeHorizon]
							: null;
						const isDeriv =
							pick.category === "derivatives" ||
							Boolean((pick.keyMetrics as any)?.strategy);
						const derivLegs = isDeriv ? extractDerivativeLegs(pick) : [];
						const isExpanded = isDeriv && expandedPickId === pick.id;
						const km = (pick.keyMetrics as any) || {};
						const lotSize = Number(
							km.lotSize ||
								(pick.symbol?.toUpperCase().includes("BANK") ? 15 : 65),
						);
						const curSpot =
							safeNum(km.liveSpotPrice) ||
							safeNum(km.spotPrice) ||
							safeNum(pick.currentPrice) ||
							safeNum(pick.recoPrice) ||
							25000;
						const atmStrike =
							derivLegs[0]?.strikePrice || Math.round(curSpot / 50) * 50;
						const economics = isDeriv
							? computeDerivativeEconomics(pick, derivLegs, lotSize, curSpot)
							: null;
						const expiryFormatted = getFormattedLegExpiry(pick);

						return (
							<Fragment key={pick.id}>
								<tr
									onClick={() => onRowClick?.(pick)}
									className={`border-t transition-colors ${onRowClick ? "cursor-pointer hover:bg-accent/40" : ""} ${idx % 2 === 0 ? "" : "bg-muted/20"}`}
								>
									<td className="px-3 py-2.5 text-muted-foreground text-xs">
										{idx + 1}
									</td>
									<td className="px-3 py-2.5 min-w-[210px] max-w-[340px]">
										<div className="font-semibold text-foreground truncate leading-tight flex items-center gap-1.5">
											<span className="truncate">
												{isDeriv && km.strategy
													? (pick.instrumentName && pick.instrumentName.toLowerCase().includes(km.strategy.toLowerCase())
														? pick.instrumentName
														: `${pick.symbol || "F&O"} ${km.strategy}`)
													: pick.instrumentName}
											</span>
											{isDeriv && derivLegs.length > 0 && (
												<Badge
													variant="outline"
													className="text-[9px] px-1 py-0 h-4 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 font-bold shrink-0"
												>
													{derivLegs.length} Legs
												</Badge>
											)}
										</div>
										{pick.symbol && (
											<div className="text-[10px] text-muted-foreground">
												{pick.symbol}
												{pick.exchange ? ` · ${pick.exchange}` : ""}
											</div>
										)}

										{/* Derivative Strategy Legs Pills inline under symbol */}
										{isDeriv && derivLegs.length > 0 && (
											<div className="mt-1.5 flex flex-wrap items-center gap-1">
												{derivLegs.map((leg, li) => {
													const isSell =
														String(leg.action).toUpperCase() === "SELL";
													const contractTicker = getLegContractName(
														pick.symbol || "NIFTY",
														leg,
													);
													return (
														<span
															key={li}
															className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-mono font-semibold border shadow-2xs ${
																isSell
																	? "bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-900/60"
																	: "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-900/60"
															}`}
															title={`${isSell ? "Sell" : "Buy"} ${contractTicker} @ ₹${leg.premium ?? "Mkt"}`}
														>
															<span
																className={`px-1 py-0.2 rounded text-[8.5px] font-bold text-white ${
																	isSell ? "bg-rose-600" : "bg-emerald-600"
																}`}
															>
																{isSell ? "SELL" : "BUY"}
															</span>
															<span className="font-bold">
																{contractTicker}
															</span>
															{(() => {
																const lp = resolveLegPricing(leg, lotSize);
																if (lp.entryPrem == null && lp.livePrem == null) return null;
																if (lp.hasLiveDelta && lp.livePrem != null && lp.entryPrem != null) {
																	return (
																		<span className="opacity-95 font-normal">
																			@₹{lp.entryPrem} →{" "}
																			<span
																				className={`font-semibold ${lp.isLegWinning ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300"}`}
																			>
																				LTP ₹{lp.livePrem}
																			</span>
																		</span>
																	);
																}
																return (
																	<span className="opacity-80 font-normal">
																		@₹{lp.livePrem ?? lp.entryPrem}
																	</span>
																);
															})()}
														</span>
													);
												})}
												<button
													type="button"
													onClick={(e) => {
														e.stopPropagation();
														setExpandedPickId(
															expandedPickId === pick.id ? null : pick.id,
														);
													}}
													className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold text-primary hover:underline px-1.5 py-0.5 rounded hover:bg-primary/10 transition-colors ml-0.5"
												>
													<Layers className="h-2.5 w-2.5" />
													{isExpanded ? "Hide Payoff" : "View Legs & Payoff"}
													{isExpanded ? (
														<ChevronUp className="h-2.5 w-2.5 ml-0.5" />
													) : (
														<ChevronDown className="h-2.5 w-2.5 ml-0.5" />
													)}
												</button>
											</div>
										)}
									</td>
									<td className="px-3 py-2.5 whitespace-nowrap">
										{stageInfo ? (
											<TooltipProvider>
												<Tooltip>
													<TooltipTrigger asChild>
														<span
															className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border cursor-help ${stageInfo.badgeBg} ${stageInfo.badgeText} ${stageInfo.badgeBorder}`}
														>
															<span
																className={`w-1.5 h-1.5 rounded-full ${stageInfo.dotColor}`}
															/>
															{stageInfo.badgeLabel}
														</span>
													</TooltipTrigger>
													<TooltipContent className="text-xs max-w-[240px]">
														<p className="font-semibold">{stageInfo.label}</p>
														<p className="text-[11px] text-muted-foreground mt-0.5">
															{stageInfo.actOrRegulation}
														</p>
														<p className="text-[10px] text-muted-foreground mt-1">
															{stageInfo.description}
														</p>
													</TooltipContent>
												</Tooltip>
											</TooltipProvider>
										) : (
											<Badge
												variant="outline"
												className="text-[10px] px-1.5 py-0"
											>
												{catLabel}
											</Badge>
										)}
									</td>
									<td className="px-3 py-2.5 whitespace-nowrap">
										<div className="flex flex-col gap-0.5">
											<span
												className={`inline-flex items-center w-fit text-[10px] font-bold px-2 py-0.5 rounded-full ${signalBadgeClass}`}
												title={dyn.reason}
											>
												{signalText}
											</span>
											<span className="text-[10px] text-muted-foreground max-w-[155px] truncate" title={dyn.action}>
												{pick.dynamicAction || dyn.action}
											</span>
										</div>
									</td>
									<td className="px-3 py-2.5 whitespace-nowrap">
										<div className="flex items-center gap-0.5" title={`Dynamic Rating: ${dyn.rating}/5`}>
											{[1, 2, 3, 4, 5].map((star) => (
												<Star
													key={star}
													className={`h-3.5 w-3.5 ${star <= dyn.rating ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground/40"}`}
												/>
											))}
										</div>
									</td>
									<td className="px-3 py-2.5 whitespace-nowrap">
										<div className="flex flex-col gap-0.5">
											<span
												className={`inline-flex items-center w-fit gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full border ${
													isTargetAchieved
														? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border-emerald-500/40"
														: status.color
												}`}
											>
												{isTargetAchieved ? "Target Hit" : status.label}
											</span>
											{isExpired && visibilityUntil && (
												<span className="text-[9.5px] text-amber-600 dark:text-amber-400">
													+1M till {new Date(visibilityUntil).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
												</span>
											)}
										</div>
									</td>
									<td className="px-3 py-2.5 text-right font-mono text-xs whitespace-nowrap">
										{formatPrice(pick.recoPrice, pick.category)}
									</td>
									<td className="px-3 py-2.5 text-right font-mono text-xs whitespace-nowrap font-bold text-blue-600 dark:text-blue-400">
										{formatPrice(_cur, pick.category)}
									</td>
									<td className="px-3 py-2.5 text-right font-mono text-xs whitespace-nowrap text-emerald-600 dark:text-emerald-400">
										{formatPrice(pick.targetPrice, pick.category)}
									</td>
									<td className="px-3 py-2.5 text-right font-mono text-xs whitespace-nowrap text-red-500 dark:text-red-400">
										{formatPrice(pick.stoplossPrice, pick.category)}
									</td>
									<td className="px-3 py-2.5 text-right whitespace-nowrap">
										{isTargetAchieved ? (
											<Badge
												variant="outline"
												className="text-[10px] px-1.5 py-0 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 font-bold"
											>
												Target Hit
											</Badge>
										) : upsidePct !== null ? (
											<span
												className={`text-xs font-semibold ${upsidePct >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-500"}`}
												title={`Model target: ₹${_tgt}`}
											>
												{upsidePct >= 0 ? "+" : ""}
												{upsidePct.toFixed(1)}%
											</span>
										) : (
											"—"
										)}
									</td>
									<td className="px-3 py-2.5 text-right whitespace-nowrap">
										{returnPct !== null ? (
											<span
												className={`text-xs font-semibold ${returnPct >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-500"}`}
											>
												{returnPct >= 0 ? "+" : ""}
												{returnPct.toFixed(1)}%
											</span>
										) : (
											"—"
										)}
									</td>
									<td className="px-3 py-2.5 text-right whitespace-nowrap">
										{pick.confidenceScore !== undefined
											? (() => {
													const raw = Number(pick.confidenceScore);
													const clamped =
														raw > 100
															? Math.min(100, Math.round(raw / 100))
															: Math.min(100, Math.max(0, raw));
													return (
														<span
															className={`text-xs font-semibold ${getConfidenceColor(clamped)}`}
														>
															{clamped}%
														</span>
													);
												})()
											: "—"}
									</td>
									{/* Risk Level */}
									<td className="px-3 py-2.5 whitespace-nowrap">
										{pick.riskLevel ? (
											<span
												className={`inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${riskColors[pick.riskLevel] ?? "bg-muted text-muted-foreground"}`}
											>
												{pick.riskLevel.charAt(0).toUpperCase() +
													pick.riskLevel.slice(1)}
											</span>
										) : (
											"—"
										)}
									</td>
									{/* Time Horizon */}
									<td className="px-3 py-2.5 whitespace-nowrap">
										{horizon ? (
											<span
												className={`inline-flex items-center gap-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded-full ${horizon.color}`}
											>
												{horizon.icon} {horizon.label}
											</span>
										) : (
											"—"
										)}
									</td>
									<td className="px-3 py-2.5 whitespace-nowrap text-xs text-muted-foreground">
										{new Date(pick.recoDate).toLocaleDateString("en-IN", {
											day: "2-digit",
											month: "short",
											year: "2-digit",
										})}
									</td>
								</tr>

								{/* Expandable Sub-Row: Strategy Architecture & Payoff */}
								{isExpanded && economics && (
									<tr
										key={`expand-${pick.id}`}
										className="bg-gradient-to-r from-indigo-50/40 via-background to-purple-50/30 dark:from-indigo-950/25 dark:via-background dark:to-purple-950/20 border-b border-indigo-200 dark:border-indigo-900/50"
									>
										<td colSpan={16} className="p-3.5 space-y-3">
											{/* Drawer Top Header & Strategy Metrics */}
											<div className="flex items-center justify-between gap-3 flex-wrap border-b border-indigo-100 dark:border-indigo-900/40 pb-2.5">
												<div className="flex items-center gap-2">
													<div className="p-1.5 rounded-md bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
														<Layers className="h-4 w-4" />
													</div>
													<div>
														<h4 className="text-xs font-bold text-foreground flex items-center gap-2">
															{km.strategy || pick.instrumentName} ·
															Architecture & Payoff
															{economics.isCredit ? (
																<Badge
																	variant="outline"
																	className="text-[10px] bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-700 font-bold"
																>
																	Net Credit: ₹{Number(economics.netPremium).toFixed(2)} / unit (Total: ₹{economics.totalNetPremium.toLocaleString("en-IN")})
																</Badge>
															) : (
																<Badge
																	variant="outline"
																	className="text-[10px] bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-400 border-sky-300 dark:border-sky-700 font-bold"
																>
																	Net Debit: ₹{Number(economics.netPremium).toFixed(2)} / unit (Total: ₹{economics.totalNetPremium.toLocaleString("en-IN")})
																</Badge>
															)}
														</h4>
														<p className="text-[10px] text-muted-foreground mt-0.5">
															Underlying Spot: ₹{curSpot.toLocaleString("en-IN")}{" "}
															· Lot Size: {lotSize} · Min Order Qty: {km.minOrderQuantity ?? lotSize} (1 Lot) · DTE: {computeLiveDte(pick)} Days ·
															Expiry: {expiryFormatted}
														</p>
													</div>
												</div>

												<div className="flex items-center gap-2">
													<Button
														type="button"
														size="sm"
														variant="outline"
														onClick={(e) => {
															e.stopPropagation();
															setDispatchModalPick(pick);
														}}
														className="h-7 text-[11px] gap-1"
													>
														<Share2 className="h-3 w-3" />
														Dispatch Advisory
													</Button>
													<Button
														type="button"
														size="sm"
														onClick={(e) => {
															e.stopPropagation();
															setBasketModalPick(pick);
														}}
														className="h-7 text-[11px] font-semibold bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white gap-1 shadow-xs"
													>
														<Zap className="h-3 w-3" />
														Execute Basket ({derivLegs.length} Legs)
													</Button>
												</div>
											</div>

											{/* Strategy Legs Detail Cards */}
											<div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
												{derivLegs.map((leg, li) => {
													const isSell =
														String(leg.action).toUpperCase() === "SELL";
													const isCE = String(leg.type).toUpperCase() === "CE";
													const contractTicker = getLegContractName(
														pick.symbol || "NIFTY",
														leg,
													);
													const roleLabel = getLegRoleLabel(
														leg,
														li,
														km.strategy || pick.instrumentName,
														atmStrike,
													);
													return (
														<div
															key={li}
															className={`p-3 rounded-lg border text-xs font-mono flex items-center justify-between transition-all ${
																isSell
																	? "bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60"
																	: "bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60"
															}`}
														>
															<div className="space-y-1">
																<div className="flex items-center gap-1.5 flex-wrap">
																	<span
																		className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded text-white shadow-2xs ${
																			isSell ? "bg-rose-600" : "bg-emerald-600"
																		}`}
																	>
																		{isSell ? "SELL" : "BUY"}
																	</span>
																	<span className="font-bold text-xs sm:text-sm text-foreground tracking-tight">
																		{contractTicker}
																	</span>
																	<Badge
																		variant="outline"
																		className={`text-[9.5px] font-bold px-1.5 py-0 ${
																			isCE
																				? "border-blue-400 text-blue-700 dark:text-blue-300 bg-blue-50/70 dark:bg-blue-950/40"
																				: "border-amber-400 text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/40"
																		}`}
																	>
																		{isCE ? "CALL (CE)" : "PUT (PE)"}
																	</Badge>
																</div>
																<div className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground font-sans flex-wrap">
																	<span className="font-medium text-foreground">
																		{roleLabel}
																	</span>
																	<span>·</span>
																	<span>
																		{leg.quantity ?? 1} Lot ({lotSize} Qty)
																	</span>
																	<span>·</span>
																	<span>Exp: {getFormattedLegExpiry(pick, leg)}</span>
																</div>
															</div>
															<div className="text-right shrink-0 pl-2">
																{(() => {
																	const lp = resolveLegPricing(leg, lotSize);
																	const displayPx = lp.livePrem ?? lp.entryPrem;
																	return (
																		<>
																			<div className="font-bold text-xs sm:text-sm text-foreground">
																				{lp.livePrem != null && (
																					<span className="text-[9px] uppercase text-blue-600 dark:text-blue-400 mr-1 font-sans">
																						LTP
																					</span>
																				)}
																				{displayPx != null
																					? `₹${displayPx.toLocaleString("en-IN")}`
																					: "Market"}
																				<span className="text-[10px] text-muted-foreground font-normal ml-0.5">
																					/ unit
																				</span>
																			</div>
																			{lp.livePrem != null && lp.entryPrem != null && (
																				<div className="text-[9.5px] font-sans flex items-center justify-end gap-1">
																					<span className="text-muted-foreground">
																						Entry ₹{lp.entryPrem.toLocaleString("en-IN")}
																					</span>
																					{lp.pnlPerLot != null && lp.hasLiveDelta && (
																						<span
																							className={`font-semibold ${lp.isLegWinning ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}
																						>
																							({lp.pnlPerLot >= 0 ? "+" : ""}₹{lp.pnlPerLot.toLocaleString("en-IN")})
																						</span>
																					)}
																				</div>
																			)}
																			<div className="text-[10px] text-muted-foreground">
																				{lp.livePrem != null ? "Live Total:" : "Leg Total:"}{" "}
																				<span className="font-semibold text-foreground">
																					₹
																					{displayPx != null
																						? Math.round(displayPx * lotSize).toLocaleString("en-IN")
																						: "—"}
																				</span>
																			</div>
																		</>
																	);
																})()}
															</div>
														</div>
													);
												})}
											</div>

											{/* Analytical Economics Strip: Max Profit / Max Loss / Breakeven / Margin */}
											<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 rounded-lg bg-card/80 border text-xs">
												<div>
													<span className="text-[10px] text-muted-foreground uppercase font-medium">
														Max Profit
													</span>
													<p className="font-bold text-emerald-600 dark:text-emerald-400">
														{economics.maxProfit === "Unlimited"
															? "∞ Unlimited"
															: typeof economics.maxProfit === "number"
																? `₹${economics.maxProfit.toLocaleString("en-IN")}`
																: "—"}
													</p>
												</div>
												<div>
													<span className="text-[10px] text-muted-foreground uppercase font-medium">
														Max Loss
													</span>
													<p className="font-bold text-rose-600 dark:text-rose-400">
														{economics.maxLoss === "Unlimited"
															? "∞ Unlimited"
															: typeof economics.maxLoss === "number"
																? `₹${economics.maxLoss.toLocaleString("en-IN")}`
																: "—"}
													</p>
												</div>
												<div>
													<span className="text-[10px] text-muted-foreground uppercase font-medium">
														Breakeven
													</span>
													<p className="font-bold text-foreground">
														{Array.isArray(economics.breakeven)
															? economics.breakeven
																	.map(
																		(b: number) =>
																			`₹${Number(b).toLocaleString("en-IN")}`,
																	)
																	.join(" – ")
															: typeof economics.breakeven === "number"
																? `₹${Number(economics.breakeven).toLocaleString("en-IN")}`
																: "—"}
													</p>
												</div>
												<div>
													<span className="text-[10px] text-muted-foreground uppercase font-medium">
														{economics.isCredit
															? "Daily Theta Decay"
															: "Capital / Margin Required"}
													</span>
													<p className="font-bold text-primary">
														{economics.isCredit && economics.theta != null
															? `+₹${Math.abs(Number(economics.theta)).toFixed(1)}/day`
															: `₹${Number(economics.marginRequired).toLocaleString("en-IN")}`}
													</p>
													{economics.isCredit && economics.hedgeBenefit != null && economics.hedgeBenefit > 0 && (
														<span className="text-[9.5px] text-purple-600 dark:text-purple-400 font-semibold block">
															Hedge: -₹{economics.hedgeBenefit.toLocaleString("en-IN")} ({economics.hedgeBenefitPct}%)
														</span>
													)}
												</div>
											</div>

											{/* Interactive Expiry Payoff Simulator */}
											<div className="pt-1">
												<DerivativePayoffSimulator
													symbol={pick.symbol || "NIFTY"}
													currentSpot={curSpot}
													legs={derivLegs}
													lotSize={lotSize}
													isCreditStrategy={economics.isCredit}
													netPremium={economics.netPremium}
													maxProfit={economics.maxProfit}
													maxLoss={economics.maxLoss}
													breakeven={economics.breakeven ?? undefined}
													marginRequired={economics.marginRequired}
													daysToExpiry={computeLiveDte(pick)}
													impliedVolatility={Number((pick.keyMetrics as any)?.iv || (pick.keyMetrics as any)?.impliedVolatility || 0.14)}
													pop={Number((pick.keyMetrics as any)?.pop || (pick.keyMetrics as any)?.probabilityOfProfit) || undefined}
												/>
											</div>
										</td>
									</tr>
								)}
							</Fragment>
						);
					})}
				</tbody>
			</table>

			{/* Slide to Confirm Basket Modal for Table View */}
			{basketModalPick && (
				<SlideToConfirmOrderModal
					isOpen={!!basketModalPick}
					onClose={() => setBasketModalPick(null)}
					strategyName={
						(basketModalPick.keyMetrics as any)?.strategy ||
						basketModalPick.instrumentName
					}
					symbol={basketModalPick.symbol || "NIFTY"}
					legs={extractDerivativeLegs(basketModalPick)}
					lotSize={Number(
						(basketModalPick.keyMetrics as any)?.lotSize ||
							(basketModalPick.symbol?.toUpperCase().includes("BANK")
								? 15
								: 65),
					)}
					recoPrice={basketModalPick.recoPrice}
					isCreditStrategy={
						(basketModalPick.keyMetrics as any)?.isCreditStrategy === true
					}
					marginRequired={Number(
						(basketModalPick.keyMetrics as any)?.marginRequired,
					)}
					maxProfit={(basketModalPick.keyMetrics as any)?.maxProfit}
					maxLoss={(basketModalPick.keyMetrics as any)?.maxLoss}
				/>
			)}

			{/* 1-Click Client Advisory Dispatch Modal for Table View */}
			{dispatchModalPick && (
				<PartnerClientDispatchModal
					isOpen={!!dispatchModalPick}
					onClose={() => setDispatchModalPick(null)}
					pick={dispatchModalPick}
					formattedMessage={buildWhatsappFormattedMessage(dispatchModalPick)}
				/>
			)}
		</div>
	);
}

// ─── AIPortfolioStrategyTable ──────────────────────────────────────────────────
interface AIPortfolioStrategyTableProps {
	stocks: AIStockRecommendation[];
	guardedWeights: Record<string, number>;
	totalInvestment: number;
	selectedStock: AIStockRecommendation | null;
	onSelectStock: (stock: AIStockRecommendation) => void;
	formatCurrencyINR: (value: number) => string;
	formatExactStockPrice: (value: number | undefined | null) => string;
	getSignalColor: (signal: string) => string;
	getSignalText: (signal: string) => string;
	renderStars: (rating: number) => React.ReactNode;
}

function AIPortfolioStrategyTable({
	stocks,
	guardedWeights,
	totalInvestment,
	selectedStock,
	onSelectStock,
	formatCurrencyINR,
	formatExactStockPrice,
	getSignalColor,
	getSignalText,
	renderStars,
}: AIPortfolioStrategyTableProps) {
	const [sortCol, setSortCol] = useState<string>("weight");
	const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

	const handleSort = (col: string) => {
		if (sortCol === col) {
			setSortDir((d) => (d === "asc" ? "desc" : "asc"));
		} else {
			setSortCol(col);
			setSortDir("desc");
		}
	};

	const sorted = [...stocks].sort((a, b) => {
		const weightA = guardedWeights[a.id] ?? (100 / stocks.length);
		const weightB = guardedWeights[b.id] ?? (100 / stocks.length);
		let av: any = 0;
		let bv: any = 0;

		switch (sortCol) {
			case "symbol":
				av = a.symbol;
				bv = b.symbol;
				break;
			case "weight":
				av = weightA;
				bv = weightB;
				break;
			case "entry":
				av = Number(a.entryPrice ?? a.currentPrice ?? 0);
				bv = Number(b.entryPrice ?? b.currentPrice ?? 0);
				break;
			case "ltp":
				av = Number(a.currentPrice ?? 0);
				bv = Number(b.currentPrice ?? 0);
				break;
			case "target":
				av = Number(a.targetPrice ?? 0);
				bv = Number(b.targetPrice ?? 0);
				break;
			case "stoploss":
				av = Number(a.stopLoss ?? 0);
				bv = Number(b.stopLoss ?? 0);
				break;
			case "upside":
				av = Number(a.expectedReturn ?? 0);
				bv = Number(b.expectedReturn ?? 0);
				break;
			case "confidence":
				av = Number(a.confidence ?? 0);
				bv = Number(b.confidence ?? 0);
				break;
			case "rating":
				av = computeDynamicInstrumentSignal({
					currentPrice: a.currentPrice,
					entryPrice: a.entryPrice,
					targetPrice: a.targetPrice,
					stopLoss: a.stopLoss,
					confidence: a.confidence,
					baseSignal: a.signal,
					baseRating: a.fintekproRating,
					rsi: a.technicals?.rsi,
					category: "listed_stocks",
				}).rating;
				bv = computeDynamicInstrumentSignal({
					currentPrice: b.currentPrice,
					entryPrice: b.entryPrice,
					targetPrice: b.targetPrice,
					stopLoss: b.stopLoss,
					confidence: b.confidence,
					baseSignal: b.signal,
					baseRating: b.fintekproRating,
					rsi: b.technicals?.rsi,
					category: "listed_stocks",
				}).rating;
				break;
			default:
				av = weightA;
				bv = weightB;
		}

		if (typeof av === "string" && typeof bv === "string") {
			return sortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
		}
		if (av < bv) return sortDir === "asc" ? -1 : 1;
		if (av > bv) return sortDir === "asc" ? 1 : -1;
		return 0;
	});

	// biome-ignore lint/correctness/noComponentHookFactories: local table helper
	const SortIcon = ({ col }: { col: string }) => {
		if (sortCol !== col)
			return <ArrowUpDown className="h-3 w-3 opacity-30 ml-1 inline" />;
		return sortDir === "asc" ? (
			<ChevronUp className="h-3 w-3 ml-1 inline text-primary" />
		) : (
			<ChevronDown className="h-3 w-3 ml-1 inline text-primary" />
		);
	};

	// biome-ignore lint/correctness/noComponentHookFactories: local table helper
	const Th = ({
		col,
		label,
		right,
		tooltip,
	}: { col: string; label: string; right?: boolean; tooltip?: string }) => (
		<th
			onClick={() => handleSort(col)}
			className={`px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground cursor-pointer select-none whitespace-nowrap hover:text-foreground hover:bg-muted/70 transition-colors ${right ? "text-right" : "text-left"}`}
			title={tooltip || `Sort by ${label}`}
		>
			<span className="inline-flex items-center gap-0.5">
				{label}
				<SortIcon col={col} />
			</span>
		</th>
	);

	// Portfolio aggregate metrics for the footer
	const totalWeight = stocks.reduce(
		(sum, s) => sum + (guardedWeights[s.id] ?? (100 / stocks.length)),
		0,
	);
	const weightedPotential = stocks.reduce((sum, s) => {
		const w = (guardedWeights[s.id] ?? (100 / stocks.length)) / 100;
		return sum + Number(s.expectedReturn ?? 0) * w;
	}, 0);
	const weightedConfidence = stocks.reduce((sum, s) => {
		const w = (guardedWeights[s.id] ?? (100 / stocks.length)) / 100;
		return sum + Number(s.confidence ?? 0) * w;
	}, 0);

	return (
		<div className="space-y-2">
			<div className="overflow-x-auto rounded-xl border border-border/80 bg-card shadow-sm">
				<table className="w-full text-sm border-collapse">
					<thead className="bg-muted/70 border-b sticky top-0 z-10">
						<tr>
							<th className="px-3 py-2.5 text-xs font-semibold text-muted-foreground text-left w-8">
								#
							</th>
							<Th col="symbol" label="Stock / Asset" />
							<th className="px-3 py-2.5 text-xs font-semibold text-muted-foreground text-center">
								Signal
							</th>
							<Th col="rating" label="Rating" />
							<Th
								col="weight"
								label="Allocation"
								right
								tooltip="Guarded portfolio weight and suggested capital"
							/>
							<Th col="entry" label="Reco Entry" right />
							<Th col="ltp" label="Live LTP" right />
							<Th col="target" label="Target" right />
							<Th
								col="upside"
								label="Potential"
								right
								tooltip="Model expected return upside from quantitative valuation"
							/>
							<Th col="stoploss" label="Stop Loss" right />
							<th className="px-3 py-2.5 text-xs font-semibold text-muted-foreground text-center">
								Zone / Status
							</th>
							<Th col="confidence" label="Confidence" right />
							<th className="px-3 py-2.5 text-xs font-semibold text-muted-foreground text-center">
								Action
							</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-border/50">
						{sorted.map((stock, idx) => {
							const weightPct =
								guardedWeights[stock.id] ?? (100 / stocks.length);
							const allocatedAmt = totalInvestment * (weightPct / 100);
							const isSelected = selectedStock?.id === stock.id;
							const current = Number(stock.currentPrice ?? 0);
							const entry = Number(
								stock.entryPrice ?? stock.currentPrice ?? 0,
							);
							const target = Number(stock.targetPrice ?? 0);
							const sl = Number(stock.stopLoss ?? 0);
							const conf = Number(stock.confidence ?? 0);

							const diffPct =
								entry > 0 && current > 0 ? ((current - entry) / entry) * 100 : 0;
							const dyn = computeDynamicInstrumentSignal({
								currentPrice: current,
								entryPrice: entry,
								targetPrice: target,
								stopLoss: sl,
								confidence: conf,
								baseSignal: stock.signal,
								baseRating: stock.fintekproRating,
								rsi: stock.technicals?.rsi,
								category: "listed_stocks",
							});
							const effectiveSignal = dyn.signal;
							const effectiveRating = dyn.rating;
							const isTargetAchieved = dyn.isTargetAchieved;
							const isStopLossHit = dyn.isStopLossHit;

							return (
								<tr
									key={stock.id}
									onClick={() => onSelectStock(stock)}
									className={`cursor-pointer transition-colors ${
										isSelected
											? "bg-primary/10 hover:bg-primary/15 border-l-4 border-l-primary"
											: "hover:bg-muted/50"
									} ${idx % 2 === 1 && !isSelected ? "bg-muted/15" : ""}`}
								>
									{/* # */}
									<td className="px-3 py-3 text-xs text-muted-foreground font-mono">
										{idx + 1}
									</td>

									{/* Stock / Asset */}
									<td className="px-3 py-3 whitespace-nowrap">
										<div className="flex flex-col">
											<div className="flex items-center gap-1.5">
												<span className="font-bold text-foreground text-sm group-hover:text-primary transition-colors">
													{stock.symbol}
												</span>
												{stock.exchange && (
													<span className="text-[10px] px-1 py-0.5 rounded bg-muted text-muted-foreground font-mono">
														{stock.exchange}
													</span>
												)}
											</div>
											<span className="text-xs text-muted-foreground truncate max-w-[180px]">
												{stock.companyName}
											</span>
											<div className="flex items-center gap-1 mt-0.5">
												{stock.sector && (
													<span className="text-[10px] text-muted-foreground">
														{stock.sector}
													</span>
												)}
												{stock.marketCap && (
													<span className="text-[10px] text-muted-foreground/70">
														• {stock.marketCap}
													</span>
												)}
											</div>
										</div>
									</td>

									{/* Signal */}
									<td className="px-3 py-3 text-center whitespace-nowrap">
										<div className="flex flex-col items-center gap-0.5">
											<Badge
												className={`${getSignalColor(effectiveSignal)} shadow-xs text-xs px-2 py-0.5`}
												title={stock.dynamicReason || dyn.reason}
											>
												{getSignalText(effectiveSignal)}
											</Badge>
											<span className="text-[10px] text-muted-foreground max-w-[130px] truncate" title={stock.dynamicAction || dyn.action}>
												{stock.dynamicAction || dyn.action}
											</span>
										</div>
									</td>

									{/* Rating */}
									<td className="px-3 py-3 whitespace-nowrap">
										<div className="flex items-center" title={`Dynamic Rating: ${effectiveRating}/5`}>
											{renderStars(effectiveRating)}
										</div>
									</td>

									{/* Suggested Allocation */}
									<td className="px-3 py-3 text-right whitespace-nowrap">
										<div className="flex flex-col items-end">
											<span className="font-bold text-sm text-foreground tabular-nums">
												{formatCurrencyINR(allocatedAmt)}
											</span>
											<span className="inline-flex items-center px-1.5 py-0.2 rounded-full text-[11px] font-semibold bg-primary/10 text-primary">
												{weightPct.toFixed(0)}% weight
											</span>
										</div>
									</td>

									{/* Reco Entry */}
									<td className="px-3 py-3 text-right whitespace-nowrap font-mono text-xs sm:text-sm">
										{formatExactStockPrice(
											stock.entryPrice ?? stock.currentPrice,
										)}
									</td>

									{/* Live LTP */}
									<td className="px-3 py-3 text-right whitespace-nowrap font-mono text-xs sm:text-sm">
										<div className="flex flex-col items-end">
											<span
												className={`font-semibold ${
													current >= entry
														? "text-emerald-600 dark:text-emerald-400"
														: "text-amber-600 dark:text-amber-400"
												}`}
											>
												{formatExactStockPrice(stock.currentPrice ?? stock.entryPrice)}
											</span>
											{entry > 0 && current > 0 && (
												<span
													className={`text-[10px] ${
														diffPct >= 0
															? "text-emerald-600 dark:text-emerald-400"
															: "text-amber-600 dark:text-amber-400"
													}`}
												>
													{diffPct >= 0
														? `+${diffPct.toFixed(1)}%`
														: `${diffPct.toFixed(1)}%`}
												</span>
											)}
										</div>
									</td>

									{/* Target */}
									<td className="px-3 py-3 text-right whitespace-nowrap font-mono text-xs sm:text-sm text-green-600 dark:text-green-400 font-semibold">
										{formatExactStockPrice(stock.targetPrice)}
									</td>

									{/* Potential */}
									<td className="px-3 py-3 text-right whitespace-nowrap">
										<span
											className={`inline-flex items-center gap-0.5 font-bold text-xs sm:text-sm ${
												stock.expectedReturn >= 0
													? "text-green-600 dark:text-green-400"
													: "text-red-600 dark:text-red-400"
											}`}
										>
											{stock.expectedReturn >= 0 ? (
												<TrendingUp className="h-3.5 w-3.5" />
											) : (
												<TrendingDown className="h-3.5 w-3.5" />
											)}
											{stock.expectedReturn >= 0 ? "+" : ""}
											{stock.expectedReturn}%
										</span>
									</td>

									{/* Stop Loss */}
									<td className="px-3 py-3 text-right whitespace-nowrap font-mono text-xs sm:text-sm text-red-600 dark:text-red-400">
										{formatExactStockPrice(stock.stopLoss)}
									</td>

									{/* Zone / Status */}
									<td className="px-3 py-3 text-center whitespace-nowrap">
										{isTargetAchieved ? (
											<span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
												<CheckCircle className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />{" "}
												Target Hit
											</span>
										) : isStopLossHit ? (
											<span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30">
												<AlertTriangle className="h-3 w-3 text-red-600 dark:text-red-400" />{" "}
												SL Hit
											</span>
										) : Math.abs(diffPct) <= 1.5 ? (
											<span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30">
												<Target className="h-3 w-3 text-blue-500" /> Buy Zone
											</span>
										) : diffPct > 1.5 ? (
											<span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30">
												<TrendingUp className="h-3 w-3 text-purple-500" /> Run-Up
											</span>
										) : (
											<span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30">
												<TrendingDown className="h-3 w-3 text-amber-500" /> Dip
												Entry
											</span>
										)}
									</td>

									{/* AI Confidence */}
									<td className="px-3 py-3 text-right whitespace-nowrap">
										<div className="flex items-center justify-end gap-1.5">
											<div className="w-16 hidden sm:block">
												<Progress
													value={conf}
													className={`h-1.5 ${
														conf >= 85
															? "[&>div]:bg-emerald-500"
															: conf >= 70
																? "[&>div]:bg-amber-400"
																: "[&>div]:bg-red-400"
													}`}
												/>
											</div>
											<span
												className={`text-xs font-bold tabular-nums ${
													conf >= 85
														? "text-emerald-700 dark:text-emerald-400"
														: conf >= 70
															? "text-amber-600 dark:text-amber-400"
															: "text-red-600 dark:text-red-400"
												}`}
											>
												{conf}%
											</span>
										</div>
									</td>

									{/* Action */}
									<td className="px-3 py-3 text-center whitespace-nowrap">
										<Button
											variant={isSelected ? "default" : "outline"}
											size="sm"
											className="h-7 text-xs px-2 gap-1"
											onClick={(e) => {
												e.stopPropagation();
												onSelectStock(stock);
											}}
										>
											<span>{isSelected ? "Active" : "Analyze"}</span>
											<ChevronRight className="h-3 w-3" />
										</Button>
									</td>
								</tr>
							);
						})}
					</tbody>
					<tfoot className="bg-muted/60 font-semibold border-t text-xs">
						<tr>
							<td colSpan={4} className="px-3 py-3 text-muted-foreground">
								Portfolio Total ({stocks.length} assets • {totalWeight.toFixed(0)}%
								allocated)
							</td>
							<td className="px-3 py-3 text-right font-bold text-foreground font-mono text-sm">
								{formatCurrencyINR(totalInvestment)}
							</td>
							<td
								colSpan={3}
								className="px-3 py-3 text-right text-muted-foreground"
							>
								Weighted Avg Potential:
							</td>
							<td className="px-3 py-3 text-right font-bold text-green-600 dark:text-green-400 font-mono text-sm">
								+{weightedPotential.toFixed(1)}%
							</td>
							<td className="px-3 py-3 text-right text-muted-foreground">
								Weighted AI Conf:
							</td>
							<td
								colSpan={3}
								className="px-3 py-3 font-bold text-foreground text-left"
							>
								{weightedConfidence.toFixed(0)}%
							</td>
						</tr>
					</tfoot>
				</table>
			</div>
			<p className="text-[11px] text-muted-foreground italic px-1">
				Tip: Click any row to view full quantitative analysis, financial metrics,
				and AI breakdown below.
			</p>
		</div>
	);
}

function PickCard({
	pick,
	showDetails = false,
	compact = false,
	isWatchlisted = false,
	onAddToWatchlist,
	onRemoveFromWatchlist,
	onShareEmail,
	onShareWhatsApp,
	onShareClients,
	onClick,
	onExplain: _onExplain,
	onFaspExplain,
	isSelected = false,
	onSelectToggle,
}: PickCardProps) {
	const [localBudget, setLocalBudget] = useState("100000");
	const { toast } = useToast();
	const [isBasketModalOpen, setIsBasketModalOpen] = useState(false);
	const [isDispatchModalOpen, setIsDispatchModalOpen] = useState(false);
	const suggestedAllocation =
		pick.keyMetrics?.positionSizing?.recommendedWeightPct ??
		pick.keyMetrics?.suggestedAllocation ??
		5;
	const isPreIpo = isPreIpoPick(pick);
	const isDeriv =
		pick.category === "derivatives" ||
		Boolean((pick.keyMetrics as any)?.strategy);
	const derivLegs = isDeriv ? extractDerivativeLegs(pick) : [];
	const Icon = categoryIcons[isPreIpo ? "pre_ipo" : pick.category] || TrendingUp;
	const isExpiredByDate =
		Boolean(pick.isExpired) ||
		isPickExpiredAt(pick.expiryDate, pick.timeHorizon, pick.category);
	const effectiveStatus =
		pick.status === "live" && isExpiredByDate ? "expired" : pick.status;
	const status = statusConfig[effectiveStatus] || statusConfig.live;
	const StatusIcon = status.icon;
	const horizon = pick.timeHorizon ? horizonConfig[pick.timeHorizon] : null;
	const visibilityUntil =
		pick.visibilityUntil ||
		getPickVisibilityEndDate(pick.recoDate, pick.expiryDate, pick.timeHorizon);

	const _rec2 = safeNum(pick.recoPrice);
	const _tgt2 = safeNum(pick.targetPrice);
	const _sl2 = safeNum(pick.stoplossPrice);
	const _cur2 = safeNum(pick.currentPrice);
	const effectiveLtp2 = _cur2 > 0 ? _cur2 : _rec2;
	const isCredit =
		(pick.keyMetrics as any)?.isCreditStrategy === true ||
		(pick.category === "derivatives" && _tgt2 < _rec2 && _rec2 > 0);
	const upside =
		_tgt2 && _rec2
			? (isCredit
					? (((_rec2 - _tgt2) / _rec2) * 100).toFixed(1)
					: (((_tgt2 - _rec2) / _rec2) * 100).toFixed(1))
			: "0.0";
	const downside =
		_sl2 && _rec2
			? (isCredit
					? (((_sl2 - _rec2) / _rec2) * 100).toFixed(1)
					: (((_rec2 - _sl2) / _rec2) * 100).toFixed(1))
			: "0.0";
	const currentReturn =
		(pick.daysHeld ?? 0) === 0 && Math.abs(effectiveLtp2 - _rec2) < 0.01
			? "0.0"
			: pick.returnPct != null
				? safeNum(pick.returnPct).toFixed(1)
				: _rec2 > 0
					? (isCredit
							? (((_rec2 - effectiveLtp2) / _rec2) * 100).toFixed(1)
							: (((effectiveLtp2 - _rec2) / _rec2) * 100).toFixed(1))
					: "0.0";

	const whatsappFormattedMsg = useMemo(
		() => buildWhatsappFormattedMessage(pick),
		[pick],
	);

	const dynSignal = useMemo(
		() => computePickDynamicSignal(pick, effectiveLtp2, effectiveStatus),
		[pick, effectiveLtp2, effectiveStatus],
	);
	const dynSignalBadgeStyle = getSignalBadgeColor(dynSignal.signal);
	const dynSignalBadgeText = getSignalBadgeText(dynSignal.signal);

	if (compact) {
		return (
			<div className="flex items-center gap-4 p-3 rounded-lg border hover:bg-accent/50 transition-colors">
				<div className={`p-2 rounded-full ${status.color} text-foreground`}>
					<Icon className="h-4 w-4" />
				</div>
				<div className="flex-1 min-w-0">
					<div className="flex items-center gap-2 flex-wrap">
						<span className="font-medium truncate">{pick.instrumentName}</span>
						<Badge variant="outline" className="text-[10px]">
							{isPreIpo ? "Pre-IPO" : categoryLabels[pick.category]}
						</Badge>
						<Badge className={`text-[10px] px-1.5 py-0 ${dynSignalBadgeStyle}`}>
							{dynSignalBadgeText}
						</Badge>
						<span className="inline-flex items-center gap-0.5" title={`Rating ${dynSignal.rating}/5`}>
							{[1, 2, 3, 4, 5].map((star) => (
								<Star
									key={star}
									className={`h-3 w-3 ${star <= dynSignal.rating ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground/30"}`}
								/>
							))}
						</span>
						{pick.confidenceScore !== undefined && (
							<TooltipProvider>
								<Tooltip>
									<TooltipTrigger>
										<span
											className={`text-[10px] font-medium flex items-center gap-0.5 ${getConfidenceColor(pick.confidenceScore)}`}
										>
											<span
												className={`w-1.5 h-1.5 rounded-full ${getConfidenceDot(pick.confidenceScore)}`}
											/>
											{pick.confidenceScore}%
										</span>
									</TooltipTrigger>
									<TooltipContent>AI Confidence Score</TooltipContent>
								</Tooltip>
							</TooltipProvider>
						)}
					</div>
					<div className="flex items-center gap-3 text-xs text-muted-foreground mt-1 flex-wrap">
						<span className="font-semibold text-blue-600 dark:text-blue-400 flex items-center gap-1">
							<span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
							Live LTP: {formatPrice(effectiveLtp2, pick.category)}
						</span>
						<span>Entry: {formatPrice(pick.recoPrice, pick.category)}</span>
						<span>Target: {formatPrice(pick.targetPrice, pick.category)}</span>
						<span>{new Date(pick.recoDate).toLocaleDateString("en-IN")}</span>
					</div>
				</div>
				<div className="text-right shrink-0">
					<Badge className={status.color}>{status.label}</Badge>
					<div
						className={`text-sm font-semibold font-mono mt-1 ${Number.parseFloat(currentReturn) >= 0 ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}
					>
						{Number.parseFloat(currentReturn) >= 0 ? "+" : ""}
						{currentReturn}%
					</div>
				</div>
			</div>
		);
	}

	return (
		<Card
			className={`overflow-hidden transition-all ${onClick ? "cursor-pointer hover:shadow-md hover:ring-1 hover:ring-primary/20" : ""} ${isSelected ? "ring-2 ring-primary border-transparent shadow-md" : ""}`}
			onClick={onClick ? () => onClick(pick) : undefined}
		>
			<div className={`h-1 ${status.color}`} />
			<CardContent className="pt-4">
				<div className="flex items-start gap-3">
					{onSelectToggle && (
						<div className="pt-1.5 shrink-0">
							<Checkbox
								checked={isSelected}
								onCheckedChange={() => onSelectToggle(pick.id)}
								onClick={(e) => e.stopPropagation()}
							/>
						</div>
					)}
					<div className="p-2 rounded-full bg-primary/10 shrink-0">
						<Icon className="h-5 w-5 text-primary" />
					</div>
					<div className="flex-1 min-w-0">
						{/* Horizontal 2-column layout: [left: identity+rationale] [right: prices+metrics+actions] */}
						<div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
							<div className="min-w-0 flex-1 space-y-1">
								<h3 className="font-bold text-base sm:text-lg leading-tight break-words text-foreground">
									{pick.instrumentName}
								</h3>
								<div className="flex items-center gap-2 flex-wrap">
									{pick.symbol && (
										<span className="text-sm text-muted-foreground font-mono">
											{pick.symbol}
										</span>
									)}
									{pick.exchange &&
										[
											"listed_stocks",
											"reits_invits",
											"etfs",
											"global_stocks",
											"bonds",
										].includes(pick.category) && (
											<span
												className={`text-xs px-1.5 py-0.5 rounded ${
													pick.category === "global_stocks"
														? "bg-purple-100 dark:bg-purple-900 text-purple-800 dark:text-purple-200"
														: "bg-blue-100 dark:bg-blue-900 text-blue-800 dark:text-blue-200"
												}`}
											>
												{pick.exchange}
											</span>
										)}
									{pick.isin && pick.category === "mutual_funds" && (
										<span className="text-xs text-muted-foreground font-mono">
											ISIN: {pick.isin}
										</span>
									)}
									{pick.isin && pick.category === "bonds" && (
										<span className="text-xs text-muted-foreground font-mono">
											ISIN: {pick.isin}
										</span>
									)}
									{pick.category === "bonds" && (
										<div className="flex items-center gap-1.5 flex-wrap">
											{pick.keyMetrics?.creditRating && (
												<span className="text-xs px-2 py-0.5 rounded font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
													Rating: {pick.keyMetrics.creditRating}
												</span>
											)}
											{pick.keyMetrics?.ytm && (
												<span className="text-xs px-2 py-0.5 rounded font-bold font-mono bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
													YTM: {pick.keyMetrics.ytm}%
												</span>
											)}
											{pick.keyMetrics?.seniority && (
												<span className="text-xs px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">
													{pick.keyMetrics.seniority}
												</span>
											)}
											{pick.keyMetrics?.maturityYears && (
												<span className="text-xs text-muted-foreground font-mono">
													Tenor: {pick.keyMetrics.maturityYears}Y
												</span>
											)}
										</div>
									)}
									{pick.category === "fixed_deposits" && (
										<div className="flex items-center gap-1.5 flex-wrap">
											<span className="text-xs px-2 py-0.5 rounded font-bold font-mono bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center gap-1">
												<ShieldCheck className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
												{pick.keyMetrics?.annualizedYieldAPY || pick.keyMetrics?.interestRate}% APY
											</span>
											<span className="text-xs px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-medium">
												DICGC Insured (₹5L)
											</span>
											<span className="text-xs px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">
												{pick.keyMetrics?.compoundingFrequency || "Quarterly"} Compounded
											</span>
											{pick.keyMetrics?.tenureMonths && (
												<span className="text-xs text-muted-foreground font-mono">
													{pick.keyMetrics.tenureMonths} Months
												</span>
											)}
										</div>
									)}
									{pick.category === "etfs" && (
										<div className="flex items-center gap-1.5 flex-wrap">
											{pick.keyMetrics?.liquidityTier && (
												<span className="text-xs px-2 py-0.5 rounded font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
													{pick.keyMetrics.liquidityTier}
												</span>
											)}
											{pick.keyMetrics?.trackingError != null && (
												<span className="text-xs px-1.5 py-0.5 rounded bg-muted font-mono text-muted-foreground">
													Tracking Error: {pick.keyMetrics.trackingError}%
												</span>
											)}
											{pick.keyMetrics?.expenseRatio != null && (
												<span className="text-xs px-1.5 py-0.5 rounded bg-muted font-mono text-muted-foreground">
													TER: {pick.keyMetrics.expenseRatio}%
												</span>
											)}
										</div>
									)}
									{(pick.category === "unlisted" || isPreIpo) && pick.keyMetrics?.cin && (
										<span className="text-xs text-orange-600 dark:text-orange-400 font-mono">
											CIN: {pick.keyMetrics.cin}
										</span>
									)}
									{/* Vertex AI / Gemini 2.0 Search Grounding clearance badge */}
									{pick.keyMetrics?.newsGrounding && (
										<TooltipProvider>
											<Tooltip>
												<TooltipTrigger asChild>
													<span
														className={`text-xs px-2 py-0.5 rounded-full font-semibold border inline-flex items-center gap-1 cursor-help ${
															pick.keyMetrics.newsGrounding.verdict === "CLEARED"
																? "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
																: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
														}`}
													>
														<ShieldCheck className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
														{pick.keyMetrics.newsGrounding.verdict === "CLEARED" ? "Search Grounded" : "News Alert"}
													</span>
												</TooltipTrigger>
												<TooltipContent className="text-xs max-w-[280px]">
													<p className="font-semibold">Gemini 2.0 Search Grounding</p>
													<p className="text-muted-foreground mt-0.5">{pick.keyMetrics.newsGrounding.summary}</p>
													<p className="text-[10px] text-muted-foreground mt-1">
														Scanned corporate filings & financial news for the last 72h.
													</p>
												</TooltipContent>
											</Tooltip>
										</TooltipProvider>
									)}
									{/* Institutional Position Sizing & Impact Cost (FASP-AI v1.0) */}
									{pick.keyMetrics?.positionSizing && (
										<TooltipProvider>
											<Tooltip>
												<TooltipTrigger asChild>
													<span className="text-xs px-2 py-0.5 rounded-full font-semibold border inline-flex items-center gap-1 cursor-help bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800">
														<ShieldCheck className="h-3 w-3 text-blue-600 dark:text-blue-400" />
														{pick.keyMetrics.positionSizing.riskBucket?.toUpperCase()} RISK · {pick.keyMetrics.positionSizing.recommendedWeightPct}% WT
													</span>
												</TooltipTrigger>
												<TooltipContent className="text-xs max-w-[280px] space-y-1">
													<p className="font-semibold text-blue-600 dark:text-blue-400">Institutional Position Sizing (Inverse ATR)</p>
													<p className="text-muted-foreground">Allocation: <strong>{pick.keyMetrics.positionSizing.recommendedWeightPct}%</strong> (Max Risk: {pick.keyMetrics.positionSizing.maxRiskExposurePct}%)</p>
													<p className="text-muted-foreground">Daily Volatility (ATR): <strong>{pick.keyMetrics.positionSizing.dailyAtrPercent}%</strong></p>
													<p className="text-muted-foreground">Liquidity Tier: <strong>{pick.keyMetrics.positionSizing.liquidityTier}</strong> (Impact: ~{pick.keyMetrics.positionSizing.estimatedImpactCostBps} bps)</p>
													{pick.keyMetrics.positionSizing.executionAdvice && (
														<p className="text-[10px] text-muted-foreground pt-1 border-t border-border">{pick.keyMetrics.positionSizing.executionAdvice}</p>
													)}
												</TooltipContent>
											</Tooltip>
										</TooltipProvider>
									)}
									{/* Regulatory Stage Badge for Unlisted / Pre-IPO / Privately Listed */}
									{isUnlistedOrPreIpo(pick) && (() => {
										const stageInfo = getPickRegulatoryStageInfo(pick);
										return (
											<TooltipProvider>
												<Tooltip>
													<TooltipTrigger asChild>
														<span
															className={`text-xs px-2 py-0.5 rounded-full font-semibold border inline-flex items-center gap-1 cursor-help ${stageInfo.badgeBg} ${stageInfo.badgeText} ${stageInfo.badgeBorder}`}
														>
															<span className={`w-1.5 h-1.5 rounded-full ${stageInfo.dotColor}`} />
															{stageInfo.badgeLabel}
														</span>
													</TooltipTrigger>
													<TooltipContent className="text-xs max-w-[260px]">
														<p className="font-semibold">{stageInfo.label}</p>
														<p className="text-[11px] text-muted-foreground mt-0.5">{stageInfo.actOrRegulation}</p>
														<p className="text-[10px] text-muted-foreground mt-1">{stageInfo.description}</p>
													</TooltipContent>
												</Tooltip>
											</TooltipProvider>
										);
									})()}
									{/* Pre-IPO: GMP badge */}
									{isPreIpo && (pick.keyMetrics as any)?.gmpPercentage != null && (
										<TooltipProvider>
											<Tooltip>
												<TooltipTrigger asChild>
													<span className={`text-xs px-1.5 py-0.5 rounded font-bold cursor-help flex items-center gap-0.5 ${
														Number((pick.keyMetrics as any).gmpPercentage) >= 15
															? "bg-emerald-100 dark:bg-emerald-900 text-emerald-800 dark:text-emerald-200"
															: Number((pick.keyMetrics as any).gmpPercentage) >= 5
																? "bg-amber-100 dark:bg-amber-900 text-amber-800 dark:text-amber-200"
																: "bg-red-100 dark:bg-red-900 text-red-800 dark:text-red-200"
													}`}>
														<TrendingUp className="h-3 w-3" />
														GMP {(pick.keyMetrics as any).gmpPercentage > 0 ? "+" : ""}{(pick.keyMetrics as any).gmpPercentage}%
													</span>
												</TooltipTrigger>
												<TooltipContent className="text-xs max-w-[200px]">
													<p className="font-semibold">Grey Market Premium</p>
													<p className="text-muted-foreground">OTC price premium over the estimated IPO band. Indicative only — not a guarantee of listing gains.</p>
												</TooltipContent>
											</Tooltip>
										</TooltipProvider>
									)}
									{/* Pre-IPO: IPO countdown */}
									{isPreIpo && (pick.keyMetrics as any)?.expectedIpoDate && (() => {
										const ipoDate = new Date((pick.keyMetrics as any).expectedIpoDate);
										const daysLeft = Math.ceil((ipoDate.getTime() - Date.now()) / 86400000);
										if (Number.isNaN(daysLeft)) return null;
										const isPast = daysLeft < 0;
										return (
											<TooltipProvider>
												<Tooltip>
													<TooltipTrigger asChild>
														<span className={`text-xs px-1.5 py-0.5 rounded font-medium flex items-center gap-0.5 cursor-help ${
															isPast
																? "bg-muted text-muted-foreground"
																: daysLeft <= 30
																	? "bg-orange-100 dark:bg-orange-900 text-orange-800 dark:text-orange-200"
																	: "bg-blue-100 dark:bg-blue-900 text-blue-800 dark:text-blue-200"
														}`}>
															<Calendar className="h-3 w-3" />
															{isPast ? "IPO Filed" : `IPO ~${daysLeft}d`}
														</span>
													</TooltipTrigger>
													<TooltipContent className="text-xs">
														<p className="font-semibold">Expected IPO Date</p>
														<p>{ipoDate.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</p>
														<p className="text-muted-foreground mt-1">Subject to SEBI approval and market conditions.</p>
													</TooltipContent>
												</Tooltip>
											</TooltipProvider>
										);
									})()}
									{/* Regulatory Stage Continuum Stepper for Unlisted & Pre-IPO picks */}
									{isUnlistedOrPreIpo(pick) && (() => {
										const stageInfo = getPickRegulatoryStageInfo(pick);
										if (stageInfo.key === "privately_listed") {
											return (
												<div className="mt-2.5 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-[11px] flex items-center justify-between text-indigo-900 dark:text-indigo-200 w-full">
													<span className="font-semibold flex items-center gap-1">
														<Building2 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
														Privately Listed Trust
													</span>
													<span className="text-[10px] text-indigo-700/80 dark:text-indigo-300/80 font-medium">
														SEBI Institutional Segment · Min ₹25L
													</span>
												</div>
											);
										}

										const currentStepIndex = stageInfo.stepIndex; // 0=Unlisted, 1=Pre-IPO, 2=IPO, 3=Listed
										return (
											<div className="mt-2.5 pt-2 border-t border-muted/50 w-full">
												<div className="flex items-center justify-between mb-1.5">
													<span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
														Lifecycle Transition
													</span>
													<span className="text-[10px] font-semibold text-purple-700 dark:text-purple-300">
														{stageInfo.regulator} Governed
													</span>
												</div>
												<div className="flex items-center gap-0 w-full">
													{REGULATORY_LIFECYCLE_STEPS.map((s, i) => {
														const isCurrent = i === currentStepIndex;
														const isPast = i < currentStepIndex;
														return (
															<div key={s.key} className="flex items-center flex-1 min-w-0">
																<TooltipProvider>
																	<Tooltip>
																		<TooltipTrigger asChild>
																			<div className="flex flex-col items-center flex-1 cursor-help">
																				<div
																					className={`w-2.5 h-2.5 rounded-full border-2 transition-all ${
																						isPast
																							? "bg-emerald-500 border-emerald-500"
																							: isCurrent
																								? "bg-purple-600 border-purple-300 ring-2 ring-purple-300/50 scale-110"
																								: "bg-muted border-muted-foreground/30"
																					}`}
																				/>
																				<span
																					className={`text-[9px] mt-1 leading-tight text-center font-medium ${
																						isCurrent
																							? "text-purple-700 dark:text-purple-300 font-bold"
																							: isPast
																								? "text-emerald-700 dark:text-emerald-400"
																								: "text-muted-foreground/50"
																					}`}
																				>
																					{s.label}
																				</span>
																				<span className="text-[8px] text-muted-foreground/60 leading-none mt-0.5">
																					{s.subtext}
																				</span>
																			</div>
																		</TooltipTrigger>
																		<TooltipContent className="text-xs">
																			<p className="font-semibold">{s.label} Stage</p>
																			<p className="text-[11px] text-muted-foreground">{s.subtext}</p>
																			{isCurrent && (
																				<p className="text-purple-600 dark:text-purple-400 font-semibold mt-1">
																					● Current Company Stage
																				</p>
																			)}
																		</TooltipContent>
																	</Tooltip>
																</TooltipProvider>
																{i < REGULATORY_LIFECYCLE_STEPS.length - 1 && (
																	<div
																		className={`h-0.5 flex-1 mb-5 ${
																			i < currentStepIndex ? "bg-emerald-500" : "bg-muted-foreground/20"
																		}`}
																	/>
																)}
															</div>
														);
													})}
												</div>
											</div>
										);
									})()}
									{pick.category === "sgb" && pick.keyMetrics?.seriesCode && (
										<span className="text-xs bg-yellow-100 dark:bg-yellow-900 text-yellow-800 dark:text-yellow-200 px-1.5 py-0.5 rounded">
											Series: {pick.keyMetrics.seriesCode}
										</span>
									)}
									{pick.category === "derivatives" && (
										<div className="flex items-center gap-1.5 flex-wrap">
											{pick.keyMetrics?.strategy && (
												<span className="text-xs bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 px-2 py-0.5 rounded font-semibold border border-indigo-200 dark:border-indigo-800">
													{pick.keyMetrics.strategy}
												</span>
											)}
											{pick.keyMetrics?.isCreditStrategy ? (
												<span className="text-[10px] bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 rounded font-bold border border-emerald-300 dark:border-emerald-800 flex items-center gap-1">
													<Coins className="h-3 w-3" />
													Option Seller (Net Credit)
												</span>
											) : (
												<span className="text-[10px] bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 px-2 py-0.5 rounded font-bold border border-sky-300 dark:border-sky-800 flex items-center gap-1">
													<Zap className="h-3 w-3" />
													Option Buyer (Net Debit)
												</span>
											)}
											{pick.keyMetrics?.lotSize && (
												<span className="text-[10px] text-muted-foreground px-1.5 py-0.5 rounded bg-muted/60 border font-mono">
													Lot: {pick.keyMetrics.lotSize}
												</span>
											)}
											{pick.keyMetrics?.expiry && (
												<span className="text-xs bg-orange-100 dark:bg-orange-900 text-orange-800 dark:text-orange-200 px-1.5 py-0.5 rounded font-medium">
													Exp:{" "}
													{new Date(
														pick.keyMetrics.expiry as string,
													).toLocaleDateString("en-IN", {
														day: "numeric",
														month: "short",
													})}
												</span>
											)}
										</div>
									)}
									{pick.category === "commodities" && (
										<div className="flex items-center gap-1.5 flex-wrap">
											{pick.exchange && (
												<span className="text-[10px] bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 px-2 py-0.5 rounded font-bold border border-amber-300 dark:border-amber-800 flex items-center gap-1">
													<Flame className="h-3 w-3" />
													{pick.exchange}
												</span>
											)}
											{pick.keyMetrics?.deliveryCenter && (
												<span className="text-[10px] text-muted-foreground px-1.5 py-0.5 rounded bg-muted/60 border font-mono">
													Center: {pick.keyMetrics.deliveryCenter}
												</span>
											)}
											{pick.keyMetrics?.priceUnit && (
												<span className="text-[10px] bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 px-1.5 py-0.5 rounded border border-blue-200 dark:border-blue-800 font-mono">
													{pick.keyMetrics.priceUnit}
												</span>
											)}
											{pick.keyMetrics?.trend && (
												<span className="text-[10px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 rounded font-semibold border border-emerald-200 dark:border-emerald-800">
													{pick.keyMetrics.trend}
												</span>
											)}
										</div>
									)}
									{pick.category === "currency_derivatives" && (
										<div className="flex items-center gap-1.5 flex-wrap">
											{pick.exchange && (
												<span className="text-[10px] bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 px-2 py-0.5 rounded font-bold border border-blue-300 dark:border-blue-800 flex items-center gap-1">
													<ArrowRightLeft className="h-3 w-3" />
													{pick.exchange}
												</span>
											)}
											{(pick.keyMetrics as any)?.fbilReferenceRate && (
												<span className="text-[10px] text-muted-foreground px-1.5 py-0.5 rounded bg-muted/60 border font-mono">
													FBIL: ₹{(pick.keyMetrics as any).fbilReferenceRate}
												</span>
											)}
											<Button
												type="button"
												size="sm"
												variant="outline"
												className="h-5 px-2 text-[10px]"
												onClick={(e) => {
													e.stopPropagation();
													window.dispatchEvent(
														new CustomEvent("fintekpro:open-cds-trade", { detail: pick }),
													);
												}}
											>
												Trade / Hedge
											</Button>
										</div>
									)}
									{(pick.keyMetrics as any)?.regulatoryMetadata?.badgeLabel && (
										<div className="flex items-center gap-1.5 flex-wrap">
											<span className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-1.5 py-0.5 rounded border font-medium">
												{(pick.keyMetrics as any).regulatoryMetadata.badgeLabel}
											</span>
											{(pick.keyMetrics as any)?.entryRange && (
												<span className="text-[10px] text-muted-foreground font-mono">
													Entry: ₹{(pick.keyMetrics as any).entryRange.low}–₹
													{(pick.keyMetrics as any).entryRange.high}
												</span>
											)}
										</div>
									)}
								</div>
							</div>
							<div className="flex items-center gap-1.5 shrink-0 self-start flex-wrap justify-end">
								<TooltipProvider>
									<Tooltip>
										<TooltipTrigger asChild>
											<Badge className={`text-[10px] px-2 py-0.5 font-bold cursor-help ${dynSignalBadgeStyle}`}>
												{dynSignalBadgeText}
											</Badge>
										</TooltipTrigger>
										<TooltipContent className="text-xs max-w-[260px]">
											<p className="font-semibold">{pick.dynamicAction || dynSignal.action}</p>
											<p className="text-muted-foreground mt-0.5">{pick.dynamicReason || dynSignal.reason}</p>
										</TooltipContent>
									</Tooltip>
								</TooltipProvider>
								<div className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20" title={`Dynamic Instrument Rating: ${dynSignal.rating}/5`}>
									{[1, 2, 3, 4, 5].map((star) => (
										<Star
											key={star}
											className={`h-3 w-3 ${star <= dynSignal.rating ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground/30"}`}
										/>
									))}
								</div>
								{pick.confidenceScore !== undefined && (
									<TooltipProvider>
										<Tooltip>
											<TooltipTrigger>
												<div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/5 border border-primary/10">
													<BrainCircuit className="h-3 w-3 text-primary" />
													<span
														className={`text-[10px] sm:text-xs font-bold ${getConfidenceColor(pick.confidenceScore)}`}
													>
														{pick.confidenceScore}%
													</span>
												</div>
											</TooltipTrigger>
											<TooltipContent className="max-w-[220px] space-y-1.5 text-xs p-3">
												<p className="font-semibold flex items-center gap-1 text-primary">
													<BrainCircuit className="h-3.5 w-3.5" />
													AI Confidence: {pick.confidenceScore}%
												</p>
												<p className="text-muted-foreground">
													{pick.confidenceScore >= 80
														? "High confidence — strong alignment across technical, fundamental, and macro signals."
														: pick.confidenceScore >= 60
															? "Moderate confidence — most indicators agree; some divergence noted."
															: "Lower confidence — use position sizing carefully; wider uncertainty."}
												</p>
											</TooltipContent>
										</Tooltip>
									</TooltipProvider>
								)}
								<TooltipProvider>
									<Tooltip>
										<TooltipTrigger asChild>
											<div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/5 border border-primary/10 shrink-0">
												<Percent className="h-3 w-3 text-primary" />
												<span className="text-[10px] sm:text-xs font-bold text-primary">
													{suggestedAllocation}% Weight
												</span>
											</div>
										</TooltipTrigger>
										<TooltipContent>
											Recommended Allocation Weight
										</TooltipContent>
									</Tooltip>
								</TooltipProvider>
								<Badge
									variant="outline"
									className={`${status.color} bg-opacity-10 text-foreground text-[10px] px-2 py-0 h-5 font-semibold shrink-0`}
								>
									<StatusIcon className="h-3 w-3 mr-1" />
									{status.label}
								</Badge>
							</div>
						</div>

						<div className="flex items-center gap-2 mt-2 flex-wrap">
							<span
								className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${
									dynSignal.actionTone === "strong_positive" || dynSignal.actionTone === "profit"
										? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
										: dynSignal.actionTone === "positive"
											? "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30"
											: dynSignal.actionTone === "danger"
												? "bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30"
												: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
								}`}
								title={pick.dynamicReason || dynSignal.reason}
							>
								Action: {pick.dynamicAction || dynSignal.action}
							</span>
							{(effectiveStatus === "expired" || isExpiredByDate) && visibilityUntil && (
								<Badge
									variant="outline"
									className="text-[10px] border-amber-400/60 bg-amber-500/10 text-amber-700 dark:text-amber-300"
								>
									Expired · Retained till {new Date(visibilityUntil).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit" })}
								</Badge>
							)}
							{horizon && (
								<Badge variant="outline" className={horizon.color}>
									<Timer className="h-3 w-3 mr-1" />
									{horizon.label}
								</Badge>
							)}
							{pick.sectorCategory && (
								<Badge variant="secondary" className="text-xs">
									{pick.sectorCategory}
								</Badge>
							)}
							{/* #2 R/R badge inline with other badges — horizontal layout */}
							{!isPreIpo && Number.parseFloat(upside) > 0 && Number.parseFloat(downside) > 0 && (
								<TooltipProvider>
									<Tooltip>
										<TooltipTrigger asChild>
											<Badge
												variant="outline"
												className={`text-[10px] font-bold cursor-help ${Number.parseFloat(upside) / Number.parseFloat(downside) >= 2 ? "border-green-400 text-green-700 dark:text-green-400" : Number.parseFloat(upside) / Number.parseFloat(downside) >= 1 ? "border-amber-400 text-amber-700 dark:text-amber-400" : "border-muted-foreground text-muted-foreground"}`}
											>
												{(Number.parseFloat(upside) / Number.parseFloat(downside)).toFixed(1)}x R/R
											</Badge>
										</TooltipTrigger>
										<TooltipContent className="text-xs space-y-1">
											<p className="font-semibold">Risk / Reward Ratio</p>
											<p>Upside: <span className="text-green-600 font-medium">+{upside}%</span></p>
											<p>Downside: <span className="text-red-600 font-medium">-{downside}%</span></p>
											<p className="text-muted-foreground pt-1">Ratio ≥2x is generally favourable</p>
										</TooltipContent>
									</Tooltip>
								</TooltipProvider>
							)}
							{/* Inline key prices — horizontal mini strip */}
							{/* Live LTP Pill */}
							<span
								className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border inline-flex items-center gap-1 shrink-0 ${
									Number.parseFloat(currentReturn) >= 0
										? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800"
										: "bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 border-red-300 dark:border-red-800"
								}`}
								title="Live LTP (Current Market Price)"
							>
								<span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
								Live LTP {formatPrice(effectiveLtp2, pick.category)}
								<span className="text-[10px] font-medium">
									({Number.parseFloat(currentReturn) >= 0 ? "+" : ""}{currentReturn}%)
								</span>
							</span>
							{pick.recoPrice && (
								<span className="text-[10px] font-mono text-muted-foreground border border-dashed border-muted-foreground/30 px-1.5 py-0.5 rounded">
									Entry {formatPrice(pick.recoPrice, pick.category)}
								</span>
							)}
							{pick.targetPrice && (
								<span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-700 px-1.5 py-0.5 rounded">
									TGT {formatPrice(pick.targetPrice, pick.category)} <span className="text-[9px]">+{upside}%</span>
								</span>
							)}
							{!isPreIpo && pick.stoplossPrice && (
								<span className="text-[10px] font-mono text-red-600 dark:text-red-400 border border-red-300 dark:border-red-700 px-1.5 py-0.5 rounded">
									SL {formatPrice(pick.stoplossPrice, pick.category)} <span className="text-[9px]">-{downside}%</span>
								</span>
							)}
						</div>


						{/* FASP-AI Risk/Reward Ratio & Visual Dynamic Gauge */}
						{!isPreIpo && pick.recoPrice && pick.targetPrice && pick.stoplossPrice ? (
							<div className="mt-3 space-y-2">
								<PickRiskRewardGauge
									recoPrice={pick.recoPrice}
									currentPrice={effectiveLtp2}
									targetPrice={pick.targetPrice}
									stoplossPrice={pick.stoplossPrice}
									category={pick.category}
									keyMetrics={pick.keyMetrics}
									confidenceScore={pick.confidenceScore}
								/>
								<PickDvmScorecard
									keyMetrics={pick.keyMetrics}
									confidenceScore={pick.confidenceScore}
									category={pick.category}
								/>
							</div>
						) : null}

						{/* F&O Inline Strategy Payoff & Greeks Ribbon */}
						{isDeriv && (
							<DerivativePayoffRibbon
								pick={pick}
								onOpenSimulator={() => {
									if (onClick) onClick(pick);
								}}
							/>
						)}

						<div className="mt-3 p-2.5 rounded bg-muted/40 border">
							<div className="flex items-center justify-between">
								<span className="text-sm font-medium flex items-center gap-1.5">
									<span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
									<span className="text-muted-foreground">Live LTP:</span>
									<span className="font-bold text-foreground font-mono">
										{formatPrice(effectiveLtp2, pick.category)}
									</span>
								</span>
								<span
									className={`font-semibold font-mono text-sm ${Number.parseFloat(currentReturn || "0") >= 0 ? "text-green-600" : "text-red-600"}`}
								>
									{Number.parseFloat(currentReturn || "0") >= 0 ? "+" : ""}
									{currentReturn}%
								</span>
							</div>
								<div className="flex items-center justify-between mt-1">
									{pick.daysHeld !== undefined && (
										<span className="text-xs text-muted-foreground">
											Holding for {pick.daysHeld} days
										</span>
									)}
									{/* #8 Enhanced freshness indicator */}
									{pick.priceDataSource && (
										<TooltipProvider>
											<Tooltip>
												<TooltipTrigger>
													<span className="text-[10px] text-muted-foreground flex items-center gap-1">
														{pick.dataFreshness && (
															<span
																className={`w-1.5 h-1.5 rounded-full ${
																	pick.dataFreshness === "live"
																		? "bg-green-500"
																		: pick.dataFreshness === "recent"
																			? "bg-blue-500"
																			: pick.dataFreshness === "delayed"
																				? "bg-yellow-500"
																				: pick.dataFreshness === "stale"
																					? "bg-red-500"
																					: "bg-gray-400"
																}`}
															/>
														)}
														{pick.lastPriceUpdate
															? (() => {
																	const diff =
																		Date.now() -
																		new Date(pick.lastPriceUpdate).getTime();
																	const m = Math.floor(diff / 60000);
																	if (m < 1) return "Price: just now";
																	if (m < 60) return `Price: ${m}m ago`;
																	const h = Math.floor(m / 60);
																	return h < 24
																		? `Price: ${h}h ago`
																		: `Price: ${Math.floor(h / 24)}d ago`;
																})()
															: pick.priceDataSource}
													</span>
												</TooltipTrigger>
												<TooltipContent className="text-xs">
													<p>Source: {pick.priceDataSource}</p>
													<p>Type: {pick.priceDataType}</p>
													<p>Refresh: {pick.priceRefreshInterval}</p>
													{pick.lastPriceUpdate && (
														<p>
															Updated:{" "}
															{new Date(pick.lastPriceUpdate).toLocaleString(
																"en-IN",
															)}
														</p>
													)}
												</TooltipContent>
											</Tooltip>
										</TooltipProvider>
									)}
								</div>
							</div>

						{/* Derivative Multi-Leg Strategy & Payoff Architecture */}
						{isDeriv && (() => {
							const km = (pick.keyMetrics as any) || {};
							const lotSize = Number(
								km.lotSize || (pick.symbol?.toUpperCase().includes("BANK") ? 15 : 65),
							);
							const curSpot =
								safeNum(km.spotPrice) ||
								safeNum(effectiveLtp2) ||
								safeNum(pick.currentPrice) ||
								safeNum(pick.recoPrice) ||
								25000;
							const economics = computeDerivativeEconomics(
								pick,
								derivLegs,
								lotSize,
								curSpot,
							);
							const expiryFormatted = getFormattedLegExpiry(pick);

							return (
								<div className="mt-3.5 p-3 rounded-lg border bg-gradient-to-br from-indigo-50/40 via-background to-purple-50/30 dark:from-indigo-950/20 dark:via-background dark:to-purple-950/20 border-indigo-200/80 dark:border-indigo-900/60 space-y-2.5">
									<div className="flex items-center justify-between gap-2 flex-wrap">
										<div className="flex items-center gap-1.5">
											<Layers className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
											<span className="text-xs font-bold uppercase tracking-wider text-indigo-900 dark:text-indigo-200">
												Strategy Legs & Payoff Architecture
											</span>
										</div>
										<Badge
											variant="outline"
											className={`text-[10px] font-bold ${
												economics.isCredit
													? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-700"
													: "bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-400 border-sky-300 dark:border-sky-700"
											}`}
										>
											{economics.isCredit
												? `Net Credit: ₹${economics.netPremium.toFixed(2)}/unit (Total: ₹${Math.round(economics.netPremium * lotSize).toLocaleString("en-IN")})`
												: `Net Debit: ₹${economics.netPremium.toFixed(2)}/unit (Total: ₹${Math.round(economics.netPremium * lotSize).toLocaleString("en-IN")})`}
										</Badge>
									</div>

									{/* Multi-Leg Pills Grid */}
									{derivLegs.length > 0 && (
										<div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
											{derivLegs.map((leg: any, idx: number) => {
												const isSell = String(leg.action).toUpperCase() === "SELL";
												const isCE = String(leg.type).toUpperCase() === "CE";
												const contractTicker = getLegContractName(pick.symbol || "NIFTY", leg);
												const roleLabel = getLegRoleLabel(
													leg,
													idx,
													km.strategy || pick.instrumentName,
													curSpot,
												);
												return (
													<div
														key={idx}
														className={`flex items-center justify-between p-2.5 rounded-lg border text-xs font-mono transition-colors ${
															isSell
																? "bg-rose-50/60 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60 text-rose-950 dark:text-rose-200"
																: "bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-950 dark:text-emerald-200"
														}`}
													>
														<div className="flex-1 min-w-0 pr-2">
															<div className="flex items-center gap-1.5 flex-wrap">
																<span
																	className={`text-[10px] font-bold px-1.5 py-0.5 rounded text-white ${
																		isSell ? "bg-rose-600" : "bg-emerald-600"
																	}`}
																>
																	{isSell ? "SELL" : "BUY"}
																</span>
																<span className="font-bold text-xs text-foreground tracking-tight">
																	{contractTicker}
																</span>
																<Badge
																	variant="outline"
																	className={`text-[9.5px] font-bold px-1.5 py-0 ${
																		isCE
																			? "border-blue-400 text-blue-700 dark:text-blue-300 bg-blue-50/70 dark:bg-blue-950/40"
																			: "border-amber-400 text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/40"
																	}`}
																>
																	{isCE ? "CALL (CE)" : "PUT (PE)"}
																</Badge>
															</div>
															<div className="flex items-center gap-1 text-[10.5px] text-muted-foreground font-sans mt-0.5 flex-wrap">
																<span className="font-medium text-foreground">
																	{roleLabel}
																</span>
																<span>·</span>
																<span>
																	{leg.quantity ?? 1} Lot ({lotSize} Qty)
																</span>
																<span>·</span>
																<span>Exp: {getFormattedLegExpiry(pick, leg)}</span>
															</div>
														</div>
														<div className="text-right shrink-0">
															{(() => {
																const lp = resolveLegPricing(leg, lotSize);
																const displayPx = lp.livePrem ?? lp.entryPrem;
																return (
																	<>
																		<div className="font-bold text-xs text-foreground">
																			{lp.livePrem != null && (
																				<span className="text-[9px] uppercase text-blue-600 dark:text-blue-400 mr-1 font-sans">
																					LTP
																				</span>
																			)}
																			{displayPx != null
																				? `₹${displayPx.toLocaleString("en-IN")}`
																				: "Market"}
																			<span className="text-[10px] text-muted-foreground font-normal ml-0.5">
																				/ unit
																			</span>
																		</div>
																		{lp.livePrem != null && lp.entryPrem != null && (
																			<div className="text-[9.5px] font-sans flex items-center justify-end gap-1">
																				<span className="text-muted-foreground">
																					Entry ₹{lp.entryPrem.toLocaleString("en-IN")}
																				</span>
																				{lp.pnlPerLot != null && lp.hasLiveDelta && (
																					<span
																						className={`font-semibold ${lp.isLegWinning ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}
																					>
																						({lp.pnlPerLot >= 0 ? "+" : ""}₹{lp.pnlPerLot.toLocaleString("en-IN")})
																					</span>
																				)}
																			</div>
																		)}
																		<div className="text-[10px] text-muted-foreground">
																			{lp.livePrem != null ? "Live Total:" : "Leg Total:"}{" "}
																			<span className="font-semibold text-foreground">
																				₹
																				{displayPx != null
																					? Math.round(displayPx * lotSize).toLocaleString("en-IN")
																					: "—"}
																			</span>
																		</div>
																	</>
																);
															})()}
														</div>
													</div>
												);
											})}
										</div>
									)}

									{/* Analytical Economics Strip */}
									<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-indigo-100 dark:border-indigo-900/40 text-[11px]">
										<div>
											<span className="text-[10px] text-muted-foreground uppercase font-medium">Max Profit</span>
											<p className="font-bold text-emerald-600 dark:text-emerald-400">
												{economics.maxProfit === "Unlimited"
													? "∞ Unlimited"
													: typeof economics.maxProfit === "number"
														? `₹${economics.maxProfit.toLocaleString("en-IN")}`
														: "—"}
											</p>
										</div>
										<div>
											<span className="text-[10px] text-muted-foreground uppercase font-medium">Max Loss</span>
											<p className="font-bold text-rose-600 dark:text-rose-400">
												{economics.maxLoss === "Unlimited"
													? "∞ Unlimited"
													: typeof economics.maxLoss === "number"
														? `₹${economics.maxLoss.toLocaleString("en-IN")}`
														: "—"}
											</p>
										</div>
										<div>
											<span className="text-[10px] text-muted-foreground uppercase font-medium">Breakeven</span>
											<p className="font-bold text-foreground">
												{Array.isArray(economics.breakeven)
													? economics.breakeven
															.map((b: number) => `₹${Number(b).toLocaleString("en-IN")}`)
															.join(" – ")
													: typeof economics.breakeven === "number"
														? `₹${Number(economics.breakeven).toLocaleString("en-IN")}`
														: "—"}
											</p>
										</div>
										<div>
											<span className="text-[10px] text-muted-foreground uppercase font-medium">
												{economics.isCredit ? "Daily Theta Decay" : "Capital / Margin Required"}
											</span>
											<p className="font-bold text-primary">
												{economics.isCredit && economics.theta != null
													? `+₹${Math.abs(Number(economics.theta)).toFixed(1)}/day`
													: `₹${Number(economics.marginRequired).toLocaleString("en-IN")}`}
											</p>
											{economics.isCredit && economics.hedgeBenefit != null && economics.hedgeBenefit > 0 && (
												<span className="text-[9.5px] text-purple-600 dark:text-purple-400 font-semibold block">
													Hedge: -₹{economics.hedgeBenefit.toLocaleString("en-IN")} ({economics.hedgeBenefitPct}%)
												</span>
											)}
										</div>
									</div>

									{/* Interactive Expiry Payoff Simulator */}
									{derivLegs.length > 0 && (
										<div className="pt-1.5">
											<DerivativePayoffSimulator
												symbol={pick.symbol || "NIFTY"}
												currentSpot={curSpot}
												legs={derivLegs}
												lotSize={lotSize}
												isCreditStrategy={economics.isCredit}
												netPremium={economics.netPremium}
												maxProfit={economics.maxProfit}
												maxLoss={economics.maxLoss}
												breakeven={economics.breakeven ?? undefined}
												marginRequired={economics.marginRequired}
												daysToExpiry={computeLiveDte(pick)}
												impliedVolatility={Number(km.iv || km.impliedVolatility || 0.14)}
												pop={Number(km.pop || km.probabilityOfProfit) || undefined}
											/>
										</div>
									)}

									{/* 1-Tap Basket Order Execution CTA */}
									<div className="pt-1">
										<Button
											type="button"
											size="sm"
											onClick={(e) => {
												e.stopPropagation();
												setIsBasketModalOpen(true);
											}}
											className="w-full h-8 text-xs font-semibold bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white flex items-center justify-center gap-1.5 shadow-sm"
										>
											<Layers className="h-3.5 w-3.5" />
											Execute {km.strategy || "Multi-Leg"} Basket ({derivLegs.length} Legs)
										</Button>
									</div>
								</div>
							);
						})()}

						{/* Inline Sizing Calculator — adapted for Pre-IPO & Derivatives (lots / ticket size) */}
						{(() => {
							const isDeriv = pick.category === "derivatives";
							const km = pick.keyMetrics as any;
							const lotSize = Number(km?.lotSize || 1);
							const isCreditStrat = km?.isCreditStrategy === true;
							const allocatedAmt = Math.round(Number(localBudget || 0) * (suggestedAllocation / 100));

							// Sizing cost per lot:
							// For option seller, cost is SPAN margin required per lot.
							// For option buyer, cost is net premium * lotSize.
							const costPerLot = isDeriv
								? (isCreditStrat
									? Number(km?.marginRequired || (pick.recoPrice * lotSize * 3))
									: Math.max(1, (pick.recoPrice || 1) * lotSize))
								: (pick.recoPrice || 1);

							const approxLots = isDeriv && costPerLot > 0
								? Math.floor(allocatedAmt / costPerLot)
								: 0;

							return (
								<div
									className={`mt-3.5 p-3 rounded-lg border border-dashed ${
										isPreIpo
											? "bg-purple-50/30 dark:bg-purple-950/10 border-purple-200 dark:border-purple-800"
											: isDeriv
												? "bg-indigo-50/30 dark:bg-indigo-950/10 border-indigo-200 dark:border-indigo-800"
												: "bg-muted/20"
									}`}
								>
									<div className="flex items-center justify-between gap-4 flex-wrap sm:flex-nowrap">
										<div className="flex items-center gap-2">
											<Calculator className="h-3.5 w-3.5 text-primary animate-pulse" />
											<span className="text-xs font-bold text-foreground">
												{isPreIpo
													? "Pre-IPO Ticket Calculator"
													: isDeriv
														? "Derivatives Lot & Margin Calculator"
														: "Sizing Calculator"}
											</span>
										</div>
										<div className="flex items-center gap-1.5">
											<span className="text-[9px] text-muted-foreground uppercase font-bold">
												{isPreIpo ? "Investment:" : "Budget:"}
											</span>
											<input
												type="number"
												value={localBudget}
												onChange={(e) => setLocalBudget(e.target.value)}
												onClick={(e) => e.stopPropagation()}
												className="h-6 w-24 px-1.5 py-0.5 text-right text-xs rounded border bg-background text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary focus-visible:border-primary"
												placeholder={isPreIpo ? "50,00,000" : isDeriv ? "2,00,000" : "1,00,000"}
											/>
										</div>
									</div>
									<div className="grid grid-cols-2 gap-4 mt-2.5 pt-2 border-t border-muted">
										<div>
											<div className="text-[9px] uppercase tracking-wider text-muted-foreground font-bold">
												{isPreIpo
													? `Allocation (${suggestedAllocation}%)`
													: isDeriv
														? `Allocated Capital (${suggestedAllocation}%)`
														: `Target Size (${suggestedAllocation}%)`}
											</div>
											<div className="font-bold text-xs sm:text-sm text-primary">
												{formatPrice(allocatedAmt, pick.category)}
											</div>
											{isDeriv && (
												<div className="text-[9px] text-muted-foreground mt-0.5">
													{isCreditStrat
														? `Margin/Lot: ₹${costPerLot.toLocaleString("en-IN")}`
														: `Premium/Lot: ₹${costPerLot.toLocaleString("en-IN")}`}
												</div>
											)}
										</div>
										<div className="text-right">
											<div className="text-[9px] uppercase tracking-wider text-muted-foreground font-bold">
												{isPreIpo
													? "Approx. Shares (OTC Lot)"
													: isDeriv
														? `Tradeable Lots (Lot: ${lotSize})`
														: "Approx. Shares/Units"}
											</div>
											<div className="font-bold text-xs sm:text-sm text-foreground">
												{isDeriv
													? `${approxLots} Lots (${(approxLots * lotSize).toLocaleString()} Qty)`
													: pick.recoPrice > 0
														? Math.floor(allocatedAmt / pick.recoPrice).toLocaleString()
														: "—"}
											</div>
											{isDeriv && km?.maxProfit != null && km.maxProfit !== "Unlimited" && approxLots > 0 && (
												<div className="text-[9px] text-emerald-600 dark:text-emerald-400 mt-0.5 font-semibold">
													Max Profit: ₹{(approxLots * Number(km.maxProfit)).toLocaleString("en-IN")}
												</div>
											)}
										</div>
									</div>
									{/* Pre-IPO: min ticket size guard */}
									{isPreIpo && km?.minTicketSize && Number(localBudget) > 0 && allocatedAmt < Number(km.minTicketSize) && (
										<div className="mt-2 flex items-center gap-1.5 text-[10px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded px-2 py-1">
											<AlertTriangle className="h-3 w-3 shrink-0" />
											Allocation below min. ticket size of ₹{Number(km.minTicketSize).toLocaleString("en-IN")}. Increase budget.
										</div>
									)}
									{/* Derivatives: min lot capital guard */}
									{isDeriv && costPerLot > 0 && approxLots === 0 && Number(localBudget) > 0 && (
										<div className="mt-2 flex items-center gap-1.5 text-[10px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded px-2 py-1">
											<AlertTriangle className="h-3 w-3 shrink-0" />
											Capital ₹{allocatedAmt.toLocaleString("en-IN")} is below the ₹{costPerLot.toLocaleString("en-IN")} required for 1 lot. Increase budget.
										</div>
									)}
								</div>
							);
						})()}

						{/* #7 Structured Rationale */}
						{pick.rationale &&
							(() => {
								const raw = parseRationale(pick.rationale);
								const sentences = raw
									.split(/(?<=[.!?])\s+/)
									.map((s) => s.trim())
									.filter((s) => s.length > 10);
								const whyLike = sentences.filter(
									(_, i) => i < Math.ceil(sentences.length * 0.5),
								);
								const risks = sentences.filter(
									(_, i) =>
										i >= Math.ceil(sentences.length * 0.5) &&
										i < Math.ceil(sentences.length * 0.75),
								);
								const exits = sentences.filter(
									(_, i) => i >= Math.ceil(sentences.length * 0.75),
								);
								return (
									<div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4 border-t pt-4">
										{whyLike.length > 0 && (
											<div className="space-y-2">
												<p className="text-[11px] font-bold uppercase tracking-widest text-primary flex items-center gap-1.5 opacity-80">
													<TrendingUp className="h-3.5 w-3.5" /> {isPreIpo ? "IPO Catalyst" : "High Conviction"}
												</p>
												<ul className="text-xs text-foreground/90 space-y-1.5 pl-4">
													{whyLike.map((s, i) => (
														<li
															key={i}
															className="list-decimal list-outside leading-relaxed"
														>
															{s}
														</li>
													))}
												</ul>
											</div>
										)}
										{risks.length > 0 && (
											<div className="space-y-2">
												<p className="text-[11px] font-bold uppercase tracking-widest text-amber-600 dark:text-amber-400 flex items-center gap-1.5 opacity-80">
													<AlertTriangle className="h-3.5 w-3.5" /> {isPreIpo ? "Listing Risks" : "Market Risks"}
												</p>
												<ul className="text-xs text-foreground/90 space-y-1.5 pl-4">
													{risks.map((s, i) => (
														<li
															key={i}
															className="list-decimal list-outside leading-relaxed"
														>
															{s}
														</li>
													))}
												</ul>
											</div>
										)}
										{exits.length > 0 && (
											<div className="space-y-2">
												<p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5 opacity-80">
													<Target className="h-3.5 w-3.5" /> {isPreIpo ? "Exit Strategy" : "Execution Guide"}
												</p>
												<ul className="text-xs text-foreground/90 space-y-1.5 pl-4">
													{exits.map((s, i) => (
														<li
															key={i}
															className="list-decimal list-outside leading-relaxed"
														>
															{s}
														</li>
													))}
												</ul>
											</div>
										)}
									</div>
								);
							})()}

						<div className="flex items-center gap-2 mt-3 flex-wrap">
							<Badge
								variant="outline"
								className={riskColors[pick.riskLevel] || riskColors.medium}
							>
								{pick.riskLevel} risk
							</Badge>
							{isPreIpo && (
								<Badge variant="outline" className="text-[10px] border-amber-400 text-amber-700 dark:text-amber-400">
									Accredited Investor Only
								</Badge>
							)}
							{pick.suitableFor?.map((profile) => (
								<Badge key={profile} variant="secondary" className="text-xs">
									{profile}
								</Badge>
							))}
						</div>
						{/* SEBI compliance notice for Pre-IPO */}
						{isPreIpo && (
							<p className="text-[9px] text-muted-foreground/60 mt-1 leading-relaxed">
								⚠ Pre-IPO investments are high-risk, illiquid, and subject to SEBI regulations. Past performance does not guarantee listing gains. Invest only if you understand and accept total loss of capital risk.
							</p>
						)}

						{showDetails && pick.keyMetrics && (
							<div className="mt-3 pt-3 border-t grid grid-cols-4 gap-2 text-xs">
								{Object.entries(pick.keyMetrics)
									.filter(
										([, value]) => typeof value !== "object" || value === null,
									)
									.slice(0, 4)
									.map(([key, value]) => (
										<div key={key}>
											<span className="text-muted-foreground capitalize">
												{key.replace(/([A-Z])/g, " $1")}:{" "}
											</span>
											<span className="font-medium">
												{typeof value === "number"
													? value.toFixed(2)
													: typeof value === "boolean"
														? value
															? "Yes"
															: "No"
														: typeof value === "string"
															? value
															: "—"}
											</span>
										</div>
									))}
							</div>
						)}

						{showDetails &&
							pick.category === "derivatives" &&
							pick.keyMetrics && (
								<div className="mt-3 pt-3 border-t">
									<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
										{pick.keyMetrics.strategy && (
											<div>
												<span className="text-muted-foreground">
													Strategy:{" "}
												</span>
												<span className="font-medium">
													{pick.keyMetrics.strategy}
												</span>
											</div>
										)}
										{pick.keyMetrics.lotSize && (
											<div>
												<span className="text-muted-foreground">
													Lot Size:{" "}
												</span>
												<span className="font-medium">
													{pick.keyMetrics.lotSize}
												</span>
											</div>
										)}
										{pick.keyMetrics.marginRequired && (
											<div>
												<span className="text-muted-foreground">Margin: </span>
												<span className="font-medium">
													₹
													{Number(
														pick.keyMetrics.marginRequired,
													).toLocaleString()}
												</span>
											</div>
										)}
										{pick.keyMetrics.impliedVolatility && (
											<div>
												<span className="text-muted-foreground">IV: </span>
												<span className="font-medium">
													{pick.keyMetrics.impliedVolatility}%
												</span>
											</div>
										)}
										{pick.keyMetrics.maxProfit !== undefined && (
											<div>
												<span className="text-muted-foreground">
													Max Profit:{" "}
												</span>
												<span className="font-medium text-green-600">
													{pick.keyMetrics.maxProfit === "Unlimited"
														? "∞"
														: `₹${Number(pick.keyMetrics.maxProfit).toLocaleString()}`}
												</span>
											</div>
										)}
										{pick.keyMetrics.maxLoss !== undefined && (
											<div>
												<span className="text-muted-foreground">
													Max Loss:{" "}
												</span>
												<span className="font-medium text-red-600">
													₹{Number(pick.keyMetrics.maxLoss).toLocaleString()}
												</span>
											</div>
										)}
										{pick.keyMetrics.breakeven && (
											<div>
												<span className="text-muted-foreground">
													Breakeven:{" "}
												</span>
												<span className="font-medium">
													{Array.isArray(pick.keyMetrics.breakeven)
														? pick.keyMetrics.breakeven
																.map((b: number) => `₹${b.toLocaleString()}`)
																.join(", ")
														: `₹${pick.keyMetrics.breakeven}`}
												</span>
											</div>
										)}
										{pick.keyMetrics.greeks && (
											<div>
												<span className="text-muted-foreground">Greeks: </span>
												<span className="font-medium">
													Δ
													{typeof pick.keyMetrics.greeks.delta === "number"
														? pick.keyMetrics.greeks.delta.toFixed(4)
														: pick.keyMetrics.greeks.delta ?? "N/A"}{" "}
													Θ
													{typeof pick.keyMetrics.greeks.theta === "number"
														? pick.keyMetrics.greeks.theta.toFixed(2)
														: pick.keyMetrics.greeks.theta ?? "N/A"}{" "}
													V
													{typeof pick.keyMetrics.greeks.vega === "number"
														? pick.keyMetrics.greeks.vega.toFixed(2)
														: pick.keyMetrics.greeks.vega ?? "N/A"}
												</span>
											</div>
										)}
									</div>
									{pick.keyMetrics.legs && (
										<div className="mt-2 p-2 bg-muted/50 rounded text-xs">
											<span className="text-muted-foreground">Legs: </span>
											<span className="font-mono">
												{Array.isArray(pick.keyMetrics.legs)
													? pick.keyMetrics.legs
															.map(
																(leg: any) =>
																	`${String(leg.action ?? "").toUpperCase()} ${leg.quantity ?? ""}x ${String(leg.type ?? "").toUpperCase()}${leg.strikePrice ? ` @${leg.strikePrice}` : ""}${leg.premium ? ` (₹${leg.premium})` : ""}`,
															)
															.join(" | ")
													: typeof pick.keyMetrics.legs === "string"
														? pick.keyMetrics.legs
														: "—"}
											</span>
										</div>
									)}
								</div>
							)}

						{pick.category === "commodities" &&
							pick.keyMetrics && (
								<div className="mt-3 pt-3 border-t">
									<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
										<div>
											<span className="text-muted-foreground">Exchange: </span>
											<span className="font-semibold text-amber-600 dark:text-amber-400">
												{pick.exchange || "MCX"}
											</span>
										</div>
										{pick.keyMetrics.deliveryCenter && (
											<div>
												<span className="text-muted-foreground">Mandi / Center: </span>
												<span className="font-medium">
													{pick.keyMetrics.deliveryCenter}
												</span>
											</div>
										)}
										{pick.keyMetrics.priceUnit && (
											<div>
												<span className="text-muted-foreground">Unit: </span>
												<span className="font-mono">
													{pick.keyMetrics.priceUnit}
												</span>
											</div>
										)}
										{pick.keyMetrics.trend && (
											<div>
												<span className="text-muted-foreground">Trend: </span>
												<span className="font-medium text-emerald-600">
													{pick.keyMetrics.trend}
												</span>
											</div>
										)}
										{pick.keyMetrics.targetDistancePct && (
											<div>
												<span className="text-muted-foreground">Target Upside: </span>
												<span className="font-medium text-emerald-600">
													+{pick.keyMetrics.targetDistancePct}%
												</span>
											</div>
										)}
										{pick.keyMetrics.stoplossDistancePct && (
											<div>
												<span className="text-muted-foreground">Stop Loss: </span>
												<span className="font-medium text-rose-600">
													-{pick.keyMetrics.stoplossDistancePct}%
												</span>
											</div>
										)}
										{pick.keyMetrics.riskRewardRatio && (
											<div>
												<span className="text-muted-foreground">R:R Ratio: </span>
												<span className="font-semibold text-primary">
													{pick.keyMetrics.riskRewardRatio}:1
												</span>
											</div>
										)}
										{pick.keyMetrics.settlementType && (
											<div>
												<span className="text-muted-foreground">Settlement: </span>
												<span className="font-medium text-[11px]">
													{pick.keyMetrics.settlementType}
												</span>
											</div>
										)}
									</div>
									{pick.keyMetrics.macroImplication && (
										<div className="mt-2 p-2 bg-muted/40 rounded text-xs">
											<span className="text-muted-foreground font-semibold">Macro Catalyst: </span>
											<span className="text-foreground">
												{pick.keyMetrics.macroImplication}
											</span>
										</div>
									)}
								</div>
							)}

						<div className="flex items-center justify-between mt-3 pt-3 border-t">
							<div className="flex items-center gap-4 text-xs text-muted-foreground">
								<span className="flex items-center gap-1">
									<Calendar className="h-3 w-3" />
									{new Date(pick.recoDate).toLocaleDateString("en-IN")}
								</span>
								<span className="flex items-center gap-1">
									<Clock className="h-3 w-3" />
									Valid till{" "}
									{new Date(pick.expiryDate).toLocaleDateString("en-IN")}
								</span>
							</div>

							<div className="flex items-center gap-1">
								{/* FASP-AI Explainability Button */}
								<TooltipProvider>
									<Tooltip>
										<TooltipTrigger asChild>
											<Button
												variant="ghost"
												size="sm"
												className="h-8 text-xs px-2 gap-1 text-primary hover:bg-primary/10"
												onClick={(e) => {
													e.stopPropagation();
													if (onFaspExplain) {
														onFaspExplain(pick);
													} else if (_onExplain) {
														_onExplain(pick.id);
													}
												}}
											>
												<Brain className="h-3.5 w-3.5" />
												<span className="hidden sm:inline">FASP-AI</span>
											</Button>
										</TooltipTrigger>
										<TooltipContent>View FASP-AI explainability & regulatory audit</TooltipContent>
									</Tooltip>
								</TooltipProvider>

								{/* #9 Quick Copy (WhatsApp-ready) */}
								<TooltipProvider>
									<Tooltip>
										<TooltipTrigger asChild>
											<Button
												variant="ghost"
												size="sm"
												className="h-8 w-8 p-0"
												onClick={(e) => {
													e.stopPropagation();
													navigator.clipboard.writeText(whatsappFormattedMsg);
													toast({
														title: "Copied to Clipboard",
														description: "Advisory summary copied for WhatsApp / Client messaging.",
													});
												}}
											>
												<Copy className="h-4 w-4" />
											</Button>
										</TooltipTrigger>
										<TooltipContent>Copy WhatsApp message</TooltipContent>
									</Tooltip>
								</TooltipProvider>

								<TooltipProvider>
									<Tooltip>
										<TooltipTrigger asChild>
											<Button
												variant="ghost"
												size="sm"
												className="h-8 w-8 p-0"
												onClick={() =>
													isWatchlisted
														? onRemoveFromWatchlist?.(pick.id)
														: onAddToWatchlist?.(pick.id)
												}
											>
												{isWatchlisted ? (
													<BookmarkCheck className="h-4 w-4 text-primary" />
												) : (
													<Bookmark className="h-4 w-4" />
												)}
											</Button>
										</TooltipTrigger>
										<TooltipContent>
											{isWatchlisted
												? "Remove from Watchlist"
												: "Add to Watchlist"}
										</TooltipContent>
									</Tooltip>
								</TooltipProvider>

								<TooltipProvider>
									<Tooltip>
										<TooltipTrigger asChild>
											<Button
												variant="ghost"
												size="sm"
												className="h-8 w-8 p-0"
												onClick={() => onShareEmail?.(pick.id)}
											>
												<Mail className="h-4 w-4" />
											</Button>
										</TooltipTrigger>
										<TooltipContent>Share via Email</TooltipContent>
									</Tooltip>
								</TooltipProvider>

								<TooltipProvider>
									<Tooltip>
										<TooltipTrigger asChild>
											<Button
												variant="ghost"
												size="sm"
												className="h-8 w-8 p-0"
												onClick={() => onShareWhatsApp?.(pick.id)}
											>
												<MessageSquare className="h-4 w-4" />
											</Button>
										</TooltipTrigger>
										<TooltipContent>Share via WhatsApp</TooltipContent>
									</Tooltip>
								</TooltipProvider>

								{/* #10 Institutional 1-Page PDF Note Download */}
								{pick.keyMetrics?.pdfUrl && (
									<TooltipProvider>
										<Tooltip>
											<TooltipTrigger asChild>
												<Button
													variant="ghost"
													size="sm"
													className="h-8 w-8 p-0 text-amber-600 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/40"
													onClick={(e) => {
														e.stopPropagation();
														downloadPickNote(pick.id);
													}}
												>
													<FileText className="h-4 w-4" />
												</Button>
											</TooltipTrigger>
											<TooltipContent>Download 1-Page PDF Note</TooltipContent>
										</Tooltip>
									</TooltipProvider>
								)}

								<TooltipProvider>
									<Tooltip>
										<TooltipTrigger asChild>
											<Button
												variant="ghost"
												size="sm"
												className="h-8 w-8 p-0 text-primary hover:bg-primary/10"
												onClick={(e) => {
													e.stopPropagation();
													onShareClients?.(pick);
													setIsDispatchModalOpen(true);
												}}
											>
												<Users className="h-4 w-4" />
											</Button>
										</TooltipTrigger>
										<TooltipContent>1-Click Dispatch to Clients</TooltipContent>
									</Tooltip>
								</TooltipProvider>
							</div>
						</div>
					</div>
				</div>
			</CardContent>

			{/* Slide to Confirm Basket Modal */}
			{isDeriv && derivLegs.length > 0 && (
				<SlideToConfirmOrderModal
					isOpen={isBasketModalOpen}
					onClose={() => setIsBasketModalOpen(false)}
					strategyName={
						(pick.keyMetrics as any)?.strategy || pick.instrumentName
					}
					symbol={pick.symbol || "NIFTY"}
					legs={derivLegs}
					lotSize={Number((pick.keyMetrics as any)?.lotSize || 65)}
					recoPrice={pick.recoPrice}
					isCreditStrategy={(pick.keyMetrics as any)?.isCreditStrategy === true}
					marginRequired={Number((pick.keyMetrics as any)?.marginRequired)}
					maxProfit={(pick.keyMetrics as any)?.maxProfit}
					maxLoss={(pick.keyMetrics as any)?.maxLoss}
				/>
			)}

			{/* 1-Click Client Advisory Dispatch Modal */}
			<PartnerClientDispatchModal
				isOpen={isDispatchModalOpen}
				onClose={() => setIsDispatchModalOpen(false)}
				pick={pick}
				formattedMessage={whatsappFormattedMsg}
			/>
		</Card>
	);
}
