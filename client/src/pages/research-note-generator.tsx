import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { WorkspaceDriveExportButton } from "@/components/workspace/WorkspaceDriveExportButton";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { getRegulatoryStageConfig } from "@shared/regulatory-stage";
import {
	FileText,
	PresentationIcon,
	Download,
	Search,
	TrendingUp,
	TrendingDown,
	Minus,
	Building2,
	BarChart3,
	Target,
	ShieldAlert,
	Loader2,
	DollarSign,
	Percent,
	X,
	AlertTriangle,
	Users,
	ChevronRight,
	Sparkles,
	TableIcon,
	Activity,
	Layers,
	CheckCircle2,
	XCircle,
	ListChecks,
	ExternalLink,
	Landmark,
} from "lucide-react";

export interface IpoDetails {
	hasDeclaredIpoBand: boolean;
	priceBandMin: number | null;
	priceBandMax: number | null;
	midpointPrice: number | null;
	priceRangeDisplay: string | null;
	otcPrice: number | null;
	adminPrice: number | null;
	effectivePrice: number | null;
	source: string;
	drhpUrl?: string | null;
	rhpUrl?: string | null;
	issueSize?: string | null;
	leadUnderwriters?: string[];
	ipoStatus?: string | null;
	filingDate?: string | null;
	notes?: string | null;
}

interface FinancialData {
	price: number | null;
	previousClose: number | null;
	marketCap: number | null;
	pe: number | null;
	eps: number | null;
	roe: number | null;
	roce: number | null;
	pbRatio: number | null;
	bookValue: number | null;
	faceValue: number | null;
	vwap: number | null;
	debtToEquity: number | null;
	revenueGrowth: number | null;
	earningsGrowth: number | null;
	fiftyTwoWeekHigh: number | null;
	fiftyTwoWeekLow: number | null;
	dividendYield: number | null;
	beta: number | null;
	targetMeanPrice: number | null;
	currency: string;
	returns1M: number | null;
	returns3M?: number | null;
	returns6M: number | null;
	returns1Y: number | null;
	revenue?: number | null;
	netIncome?: number | null;
	adminPrice?: number | null;
	declaredIpoPriceBand?: string | null;
	ipoDetails?: IpoDetails | null;
}

interface RatingBreakdown {
	fundamentals: number;
	valuation: number;
	momentum: number;
}
interface RatingResult {
	rating: string;
	score: number;
	breakdown: RatingBreakdown;
	rationale: string;
}
interface PriceLevels {
	support: number;
	resistance: number;
	stopLoss: number;
	target1: number;
	target2: number;
}

interface PriceTarget {
	peBased: number | null;
	pbBased: number | null;
	blended: number | null;
	upside: number | null;
	bear: number | null;
	base: number | null;
	bull: number | null;
	method: string;
}

interface ShareholdingData {
	promoterPct: number | null;
	promoterPrevPct: number | null;
	promoterChange: number | null;
	fiiPct: number | null;
	diiPct: number | null;
	publicPct: number | null;
	pledgedPct: number | null;
	quarter: string | null;
}

interface PeerData {
	symbol: string;
	name: string;
	price: number | null;
	pe: number | null;
	pb: number | null;
	roe: number | null;
	marketCapFormatted: string;
	dividendYield: number | null;
}

interface HistoricalTable {
	headers: string[];
	rows: { label: string; values: (number | null)[] }[];
}

interface SectorAverages {
	avgPE: number | null;
	avgPB: number | null;
	avgROE: number | null;
	stockCount: number;
}

interface CommentaryData {
	industryTrends: string;
	expansionPlans: string;
	outlook: string;
}

interface DataQuality {
	price: { source: string; fetchedAt: string };
	fundamentals: {
		source: string;
		scrapedAt: string | null;
		ageHours: number | null;
	};
	peers: { source: string; enrichedAt: string; count: number };
	shareholding: { source: string };
	sectorAvg: { source: string; stockCount: number };
}

interface UnlistedExtras {
	fhs: number;
	totalShares: number | null;
	transactionPrice: number | null;
	valuationRange: {
		low: number | null;
		mid: number | null;
		high: number | null;
		upside: number | null;
		method: string;
		evEbitda: {
			ebitda: number;
			sectorMultiple: number;
			perShareValue: number | null;
		} | null;
		dcf: {
			projectedGrowthRate: number;
			wacc: number;
			perShareValue: number | null;
		} | null;
		revenueMultiple: {
			revenue: number;
			sectorMultiple: number;
			perShareValue: number | null;
		} | null;
	};
	directors: {
		din: string;
		name: string;
		designation: string;
		is_active: boolean;
	}[];
	compliance: {
		overall_risk: string;
		signals: { type: string; description: string; severity: string }[];
		charges_count?: number;
	} | null;
	ratios: {
		roe: number | null;
		roce: number | null;
		debtToEquity: number | null;
		operatingMargin: number | null;
		netMargin: number | null;
		ebitdaMargin: number | null;
		revenueGrowth: number | null;
		patGrowth: number | null;
		revenueCagr3Y: number | null;
	};
	dataSource: string;
	credhiveAvailable: boolean;
	ipoDetails?: IpoDetails | null;
}

interface PreviewData {
	symbol: string;
	companyName: string;
	exchange: string;
	sector: string | null;
	industry: string | null;
	financials: FinancialData;
	rating: RatingResult;
	levels: PriceLevels;
	weekRange52Position: string;
	valuationSummary: string;
	generatedAt: string;
	priceTarget: PriceTarget | null;
	peg: number | null;
	thesis: string[];
	risks: string[];
	shareholding: ShareholdingData | null;
	peers: PeerData[];
	sectorAvg: SectorAverages | null;
	commentary: CommentaryData | null;
	managementNote: string;
	dataQuality?: DataQuality;
	companyDescription: string | null;
	plHistory: HistoricalTable | null;
	bsHistory: HistoricalTable | null;
	cfHistory: HistoricalTable | null;
	ratiosHistory: HistoricalTable | null;
	quarterlyHistory: HistoricalTable | null;
	salesCagr3Y: number | null;
	salesCagr5Y: number | null;
	profitCagr3Y: number | null;
	profitCagr5Y: number | null;
	keyPoints?: { pros: string[]; cons: string[] };
	marqueeBrokerageViews?: any;
	// Unlisted-specific
	isUnlisted?: boolean;
	cin?: string;
	incorporationDate?: string | null;
	listingStage?: string | null;
	unlistedExtras?: UnlistedExtras;
}

interface CompanySearchResult {
	symbol: string;
	isin: string | null;
	company_name: string;
	sector: string | null;
	nse_code: string | null;
	bse_code: string | null;
	type?: "listed" | "unlisted" | "external";
	cin?: string | null;
	unlisted_id?: string | null;
	listing_stage?: string | null;
}

function fmt(
	val: number | null,
	prefix = "",
	suffix = "",
	decimals = 2,
): string {
	if (val === null || val === undefined) return "N/A";
	return `${prefix}${val.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`;
}

function fmtPct(val: number | null): string {
	if (val === null || val === undefined) return "N/A";
	return `${(val * 100).toFixed(2)}%`;
}

function signPct(val: number | null): string {
	if (val === null || val === undefined || Number.isNaN(val)) return "N/A";
	// FinancialData contract standardizes returns as decimal fractions (e.g. 0.0206 for 2.06%).
	// If |val| > 1.0, it is already a percentage (e.g. 2.06 for 2.06%, 15.2 for 15.2%).
	const pct = Math.abs(val) > 1.0 ? val : val * 100;
	const s = pct.toFixed(1);
	return pct >= 0 ? `+${s}%` : `${s}%`;
}

function fmtCap(val: number | null | undefined, currency = "INR"): string {
	if (!val || val <= 0 || !Number.isFinite(val)) return "N/A";
	if (currency === "INR") {
		// Normalize: if value was passed in Crores (< 1e6), convert to absolute rupees
		const rupees = val < 1e6 ? val * 1e7 : val;
		const cr = rupees / 1e7;
		return `₹${Math.round(cr).toLocaleString("en-IN")} Cr`;
	}
	const bn = val < 1e6 ? (val * 1e7) / 1e9 : val / 1e9;
	return `$${bn.toFixed(2)}B`;
}

function priceRs(val: number | null): string {
	if (val === null) return "N/A";
	return `₹${Math.round(val).toLocaleString("en-IN")}`;
}

/**
 * Decodes HTML entities (e.g. &#x27; → ', &amp; → &) that upstream data providers may include
 * returns in its key-points strings. Uses a DOM textarea which is safe
 * (the decoded text is set as a React text node, never via innerHTML).
 */
function decodeHtml(raw: string): string {
	try {
		const txt = document.createElement("textarea");
		txt.innerHTML = raw;
		return txt.value;
	} catch {
		return raw;
	}
}

function RatingBadge({ rating }: { rating: string }) {
	const isBuy = rating.includes("BUY");
	const isHold = rating === "HOLD";
	const color = isBuy ? "bg-green-600" : isHold ? "bg-amber-500" : "bg-red-600";
	const Icon = isBuy ? TrendingUp : isHold ? Minus : TrendingDown;
	return (
		<span
			className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-white font-bold text-sm ${color}`}
		>
			<Icon className="h-4 w-4" />
			{rating}
		</span>
	);
}

function ScoreBar({
	label,
	score,
	weight,
}: { label: string; score: number; weight: string }) {
	const safeScore = Number.isFinite(score) ? score : 0;
	const color =
		safeScore >= 65 ? "bg-green-500" : safeScore >= 45 ? "bg-amber-400" : "bg-red-500";
	return (
		<div className="space-y-1">
			<div className="flex justify-between text-sm">
				<span className="text-muted-foreground">
					{label} <span className="text-xs">({weight})</span>
				</span>
				<span className="font-semibold">{Number.isFinite(score) ? score : "—"}/100</span>
			</div>
			<div className="h-2 bg-muted rounded-full overflow-hidden">
				<div
					className={`h-full rounded-full transition-all ${color}`}
					style={{ width: `${safeScore}%` }}
				/>
			</div>
		</div>
	);
}

function MetricCard({
	label,
	value,
	highlight,
	subText,
}: { label: string; value: string; highlight?: boolean; subText?: string }) {
	return (
		<div
			className={`rounded-lg border p-3 ${highlight ? "border-blue-200 bg-blue-50 dark:bg-blue-950/20 dark:border-blue-800" : "bg-card"}`}
		>
			<p className="text-xs text-muted-foreground mb-1">{label}</p>
			<p
				className={`text-base font-bold ${highlight ? "text-blue-700 dark:text-blue-300" : "text-foreground"}`}
			>
				{value}
			</p>
			{subText && (
				<p className="text-xs text-muted-foreground mt-0.5">{subText}</p>
			)}
		</div>
	);
}

export default function ResearchNoteGenerator() {
	const [searchText, setSearchText] = useState("");
	const [debouncedSearch, setDebouncedSearch] = useState("");
	const [selectedCompany, setSelectedCompany] =
		useState<CompanySearchResult | null>(null);
	const [showDropdown, setShowDropdown] = useState(false);
	const [previewData, setPreviewData] = useState<PreviewData | null>(null);
	const [loadingPeerSymbol, setLoadingPeerSymbol] = useState<string | null>(null);
	/** Recent searches — persisted to localStorage, max 5 entries */
	const [recentSearches, setRecentSearches] = useState<CompanySearchResult[]>(() => {
		try {
			const raw = localStorage.getItem("rng_recent_searches");
			return raw ? (JSON.parse(raw) as CompanySearchResult[]) : [];
		} catch {
			return [];
		}
	});
	const { toast } = useToast();
	const dropdownRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);

	// ── Hydrate recent searches from stored reports if localStorage is empty ──
	useEffect(() => {
		if (recentSearches.length > 0) return;
		(async () => {
			try {
				const reports = (await apiRequest("/api/research-note/stored", "GET")) as {
					label: string;
					key: string;
				}[];
				// Extract unique symbols from report labels (format: "SYMBOL - Company Name" or just "SYMBOL")
				const seen = new Set<string>();
				const hydrated: CompanySearchResult[] = [];
				for (const r of reports) {
					const symbol = (r.label || "").split(/[\s\-–—]/)[0].trim().toUpperCase();
					if (!symbol || seen.has(symbol) || hydrated.length >= 5) continue;
					seen.add(symbol);
					hydrated.push({ symbol, company_name: r.label, isin: null, sector: null, nse_code: symbol, bse_code: null, type: "listed" as const });
				}
				if (hydrated.length > 0) {
					setRecentSearches(hydrated);
					try { localStorage.setItem("rng_recent_searches", JSON.stringify(hydrated)); } catch {}
				}
			} catch { /* silent — fallback to hardcoded defaults */ }
		})();
	}, []); // eslint-disable-line react-hooks/exhaustive-deps

	useEffect(() => {
		const t = setTimeout(() => setDebouncedSearch(searchText), 280);
		return () => clearTimeout(t);
	}, [searchText]);

	useEffect(() => {
		const handler = (e: MouseEvent) => {
			if (
				dropdownRef.current &&
				!dropdownRef.current.contains(e.target as Node)
			)
				setShowDropdown(false);
		};
		document.addEventListener("mousedown", handler);
		return () => document.removeEventListener("mousedown", handler);
	}, []);

	const { data: searchResults = [], isFetching: isSearching } = useQuery<
		CompanySearchResult[]
	>({
		queryKey: ["/api/research-note/search", debouncedSearch],
		queryFn: async () => {
			if (debouncedSearch.length < 2) return [];
			return apiRequest(
				`/api/research-note/search?q=${encodeURIComponent(debouncedSearch)}`,
				"GET",
			);
		},
		enabled: debouncedSearch.length >= 2,
		staleTime: 30000,
	});

	const isUnlistedSelected = selectedCompany?.type === "unlisted";
	const symbolToAnalyse = selectedCompany
		? selectedCompany.symbol
		: searchText.trim();
	const cinToAnalyse =
		selectedCompany?.cin || (isUnlistedSelected ? symbolToAnalyse : null);

	const previewMutation = useMutation({
		mutationFn: async ({
			symbol,
			cin,
			isUnlisted,
		}: { symbol: string; cin?: string | null; isUnlisted?: boolean }) => {
			if (isUnlisted && cin) {
				return await apiRequest("/api/research-note/preview-unlisted", "POST", { cin });
			}
			return await apiRequest("/api/research-note/preview", "POST", { symbol });
		},
		onSuccess: (data: PreviewData) => {
			setPreviewData(data);
		},
		onError: (err: any) => {
			const msg: string = err?.message ?? "";
			const isRateLimit =
				msg.toLowerCase().includes("rate-limit") ||
				msg.toLowerCase().includes("too many");
			toast({
				title: isRateLimit ? "Yahoo Finance Rate Limit" : "Data Fetch Failed",
				description: isRateLimit
					? "Yahoo Finance is temporarily limiting requests. Please wait 30–60 seconds and try again."
					: msg || "Failed to fetch data",
				variant: "destructive",
				duration: isRateLimit ? 10000 : 5000,
			});
		},
		onSettled: () => {
			setLoadingPeerSymbol(null);
		},
	});

	// ── Deep-link query param support (?q=... or ?cin=... or ?symbol=...) ────
	useEffect(() => {
		const params = new URLSearchParams(window.location.search);
		const qParam = params.get("q") || params.get("symbol") || params.get("cin");
		const cinParam = params.get("cin");
		const typeParam = params.get("type");

		if (qParam && !searchText) {
			setSearchText(qParam);
			setDebouncedSearch(qParam);

			if (cinParam || typeParam === "unlisted") {
				const isUnlisted = true;
				const companyTarget = cinParam || qParam;
				setSelectedCompany({
					symbol: companyTarget,
					company_name: qParam,
					isin: null,
					sector: null,
					nse_code: null,
					bse_code: null,
					cin: cinParam || qParam,
					type: "unlisted",
					listing_stage: "pre_ipo",
				});
				previewMutation.mutate({
					symbol: companyTarget,
					cin: cinParam || qParam,
					isUnlisted,
				});
			}
		}
	}, []); // eslint-disable-line react-hooks/exhaustive-deps

	const downloadMutation = useMutation({
		mutationFn: async ({ type }: { type: "ppt" | "pdf" | "onepager" }) => {
			const isUnlisted = isUnlistedSelected || previewData?.isUnlisted;
			const cin = cinToAnalyse || previewData?.cin;
			let endpoint: string;
			let body: object;
			if (isUnlisted && cin) {
				endpoint = `/api/research-note/generate/${type}-unlisted`;
				body = { cin };
			} else {
				endpoint = `/api/research-note/generate/${type}`;
				body = { symbol: symbolToAnalyse, cin, isUnlisted };
			}
			const res = (await apiRequest(endpoint, "POST", body)) as Response;
			const blob = await res.blob();
			const cd = res.headers.get("Content-Disposition") || "";
			const match = cd.match(/filename="(.+?)"/);
			const filename = match
				? match[1]
				: `Research_${type}.${type === "ppt" ? "pptx" : "pdf"}`;
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = filename;
			a.click();
			URL.revokeObjectURL(url);
		},
		onSuccess: () =>
			toast({
				title: "Download started",
				description: "Your report is downloading.",
			}),
		onError: (err: any) =>
			toast({
				title: "Download failed",
				description: err.message || "An error occurred",
				variant: "destructive",
			}),
	});

	const handleSelect = (company: CompanySearchResult) => {
		setSelectedCompany(company);
		setSearchText(company.company_name);
		setShowDropdown(false);
		setPreviewData(null);
		// ── Persist to recent searches (deduped, max 5) ──────────────────
		setRecentSearches(prev => {
			const deduped = [company, ...prev.filter(r => r.symbol !== company.symbol)].slice(0, 5);
			try { localStorage.setItem("rng_recent_searches", JSON.stringify(deduped)); } catch {}
			return deduped;
		});
	};
	const handleClear = () => {
		setSelectedCompany(null);
		setSearchText("");
		setPreviewData(null);
		setShowDropdown(false);
		inputRef.current?.focus();
	};
	const handlePeerClick = (peer: { symbol: string; name?: string }) => {
		if (!peer.symbol || previewMutation.isPending) return;
		const cleanSymbol = peer.symbol.trim().toUpperCase();
		const companyData: CompanySearchResult = {
			symbol: cleanSymbol,
			company_name: peer.name || cleanSymbol,
			isin: null,
			sector: previewData?.sector || null,
			nse_code: cleanSymbol,
			bse_code: null,
			type: "listed",
		};
		setSelectedCompany(companyData);
		setSearchText(peer.name || cleanSymbol);
		setShowDropdown(false);
		setLoadingPeerSymbol(cleanSymbol);
		setRecentSearches((prev) => {
			const deduped = [companyData, ...prev.filter((r) => r.symbol !== cleanSymbol)].slice(0, 5);
			try {
				localStorage.setItem("rng_recent_searches", JSON.stringify(deduped));
			} catch {}
			return deduped;
		});
		previewMutation.mutate({
			symbol: cleanSymbol,
			cin: null,
			isUnlisted: false,
		});
		window.scrollTo({ top: 0, behavior: "smooth" });
	};
	const handlePreview = () => {
		if (!symbolToAnalyse) return;
		previewMutation.mutate({
			symbol: symbolToAnalyse,
			cin: cinToAnalyse,
			isUnlisted: isUnlistedSelected,
		});
	};
	const handleDownload = (type: "ppt" | "pdf" | "onepager") => {
		if (!symbolToAnalyse) return;
		downloadMutation.mutate({ type });
	};

	const d = previewData;
	const f = d?.financials;
	const cp = f?.currency === "INR" ? "₹" : "$";

	const resolvedMarketCap = (() => {
		if (!f) return null;
		if (f.marketCap && f.marketCap > 0) return f.marketCap;
		if (f.price && f.eps && f.eps > 0 && f.netIncome && f.netIncome > 0) {
			return Math.round((f.price / f.eps) * (f.netIncome * 1e7));
		}
		if (f.pe && f.pe > 0 && f.netIncome && f.netIncome > 0) {
			return Math.round(f.pe * (f.netIncome * 1e7));
		}
		if (
			f.price &&
			f.bookValue &&
			f.bookValue > 0 &&
			f.roe &&
			f.roe > 0 &&
			f.netIncome &&
			f.netIncome > 0
		) {
			const netWorth = (f.netIncome * 1e7) / f.roe;
			return Math.round((f.price / f.bookValue) * netWorth);
		}
		return null;
	})();

	// Score ALL peers using PE, ROE, PB fundamentals – produces BUY/HOLD/AVOID/STRONG BUY
	const scoredPeers = (() => {
		if (!d?.peers?.length) return [];
		return d.peers.map((peer) => {
			let score = 0;
			const roe = peer.roe !== null ? peer.roe * 100 : null;
			const pe = peer.pe;
			const pb = peer.pb;
			if (roe !== null) {
				if (roe >= 20) score += 5;
				else if (roe >= 15) score += 4;
				else if (roe >= 10) score += 3;
				else if (roe >= 0) score += 1;
				else score -= 1;
			}
			if (pe !== null && pe > 0) {
				if (pe <= 15) score += 4;
				else if (pe <= 25) score += 3;
				else if (pe <= 40) score += 2;
				else if (pe <= 60) score += 1;
			}
			if (pb !== null && pb > 0) {
				if (pb <= 1.5) score += 2;
				else if (pb <= 3) score += 1;
			}
			let recommendation: "STRONG BUY" | "BUY" | "HOLD" | "AVOID" = "HOLD";
			if (score >= 9) recommendation = "STRONG BUY";
			else if (score >= 5) recommendation = "BUY";
			else if (score < 2) recommendation = "AVOID";
			return { ...peer, score, recommendation };
		});
	})();

	// Subset of scoredPeers that are BUY or STRONG BUY, sorted by score descending
	const _scoredPeerPicks = scoredPeers
		.filter((p) => p.recommendation === "STRONG BUY" || p.recommendation === "BUY")
		.sort((a, b) => b.score - a.score)
		.slice(0, 5);

	return (
		<div className="max-w-5xl mx-auto p-4 md:p-6 space-y-6">
			<div className="flex items-start justify-between">
				<div>
					<h1 className="text-2xl font-bold flex items-center gap-2">
						<FileText className="h-6 w-6 text-blue-600" />
						Research Note Generator
					</h1>
					<p className="text-muted-foreground mt-1">
						Generate institutional-grade equity research reports for listed and
						unlisted companies
					</p>
				</div>
				<div className="text-right text-xs text-muted-foreground hidden md:block">
					<p className="font-medium text-foreground">FintekPro Research</p>
					<p>Institutional Research Desk</p>
				</div>
			</div>

			{/* Search */}
			<Card>
				<CardHeader className="pb-3">
					<CardTitle className="text-base">Company Search</CardTitle>
					<CardDescription>
						Search listed companies (NSE/BSE) or unlisted companies by name,
						symbol, ISIN, or CIN
					</CardDescription>
				</CardHeader>
				<CardContent>
					<div className="flex gap-2 items-start">
						<div className="relative flex-1" ref={dropdownRef}>
							<Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground z-10" />
							<Input
								ref={inputRef}
								className="pl-9 pr-8"
								placeholder="Company name, NSE symbol, ISIN, or CIN (for unlisted)..."
								value={searchText}
								onChange={(e) => {
									setSearchText(e.target.value);
									setSelectedCompany(null);
									setShowDropdown(true);
								}}
								onFocus={() => {
									if (searchText.length >= 2) setShowDropdown(true);
								}}
								onKeyDown={(e) => {
									if (e.key === "Enter") {
										setShowDropdown(false);
										handlePreview();
									}
									if (e.key === "Escape") setShowDropdown(false);
								}}
							/>
							{searchText && (
								<button
									className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
									onClick={handleClear}
									type="button"
									aria-label="Clear search"
									title="Clear search"
								>
									<X className="h-3.5 w-3.5" />
								</button>
							)}
							{showDropdown && debouncedSearch.length >= 2 && (
								<div className="absolute top-full left-0 right-0 z-50 mt-1 bg-card border border-border rounded-lg shadow-lg max-h-64 overflow-y-auto">
									{isSearching ? (
										<div className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
											<Loader2 className="h-3.5 w-3.5 animate-spin" />{" "}
											Searching...
										</div>
									) : searchResults.length === 0 ? (
										<div className="px-3 py-3 text-sm text-muted-foreground">
											No companies found.
										</div>
									) : (
										searchResults.map((c, idx) => (
											<button
												key={c.cin || c.isin || idx}
												className="w-full text-left px-3 py-2.5 hover:bg-muted transition-colors border-b border-border/50 last:border-0"
												onMouseDown={(e) => {
													e.preventDefault();
													handleSelect(c);
												}}
											>
												<div className="flex items-center justify-between gap-2">
													<div className="min-w-0">
														<div className="flex items-center gap-1.5">
															<p className="text-sm font-medium text-foreground truncate">
																{c.company_name}
															</p>
															{c.type === "unlisted" && (
																<span className="shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 border border-amber-300 dark:border-amber-700 uppercase tracking-wide">
																	Unlisted
																</span>
															)}
															{c.type === "external" && (
																<span className="shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400 border border-blue-200 dark:border-blue-700 uppercase tracking-wide">
																	NSE Live
																</span>
															)}
														</div>
														<p className="text-xs text-muted-foreground mt-0.5">
															{c.type === "unlisted" ? (
																<span className="font-mono text-amber-600 dark:text-amber-400">
																	{c.cin || "No CIN"}
																</span>
															) : (
																<span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
																	{c.symbol}
																</span>
															)}
															{c.sector && (
																<span className="ml-2">· {c.sector}</span>
															)}
															{c.listing_stage && (
																<span className="ml-2 font-medium">
																	· {getRegulatoryStageConfig(c.listing_stage, c.type, c.company_name).badgeLabel}
																</span>
															)}
														</p>
													</div>
													{c.type !== "unlisted" && c.isin && (
														<p className="text-[10px] font-mono text-muted-foreground bg-muted px-1.5 py-0.5 rounded shrink-0">
															{c.isin}
														</p>
													)}
												</div>
											</button>
										))
									)}
								</div>
							)}
						</div>
						<Button
							onClick={handlePreview}
							disabled={!symbolToAnalyse || previewMutation.isPending}
						>
							{previewMutation.isPending ? (
								<Loader2 className="h-4 w-4 animate-spin mr-2" />
							) : (
								<BarChart3 className="h-4 w-4 mr-2" />
							)}
							Analyse
						</Button>
					</div>

					{selectedCompany && (
						<div
							className={`mt-3 flex items-center gap-3 px-3 py-2 rounded-lg border ${isUnlistedSelected ? "bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800" : "bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800"}`}
						>
							<Building2
								className={`h-4 w-4 shrink-0 ${isUnlistedSelected ? "text-amber-600" : "text-blue-600"}`}
							/>
							<div className="flex-1 min-w-0">
								<p
									className={`text-sm font-medium truncate ${isUnlistedSelected ? "text-amber-800 dark:text-amber-200" : "text-blue-800 dark:text-blue-200"}`}
								>
									{selectedCompany.company_name}
								</p>
								<p
									className={`text-xs font-mono mt-0.5 ${isUnlistedSelected ? "text-amber-600 dark:text-amber-400" : "text-blue-600 dark:text-blue-400"}`}
								>
									{isUnlistedSelected
										? `CIN: ${selectedCompany.cin || "N/A"} · ${getRegulatoryStageConfig(selectedCompany.listing_stage, "unlisted", selectedCompany.company_name).label}`
										: `ISIN: ${selectedCompany.isin || "N/A"} · NSE: ${selectedCompany.symbol}`}
								</p>
							</div>
							<Badge
								variant="outline"
								className={`text-[10px] shrink-0 font-semibold ${
									isUnlistedSelected
										? `${getRegulatoryStageConfig(selectedCompany.listing_stage, "unlisted", selectedCompany.company_name).badgeBg} ${getRegulatoryStageConfig(selectedCompany.listing_stage, "unlisted", selectedCompany.company_name).badgeText} ${getRegulatoryStageConfig(selectedCompany.listing_stage, "unlisted", selectedCompany.company_name).badgeBorder}`
										: "text-blue-700 border-blue-300"
								}`}
							>
								{isUnlistedSelected ? getRegulatoryStageConfig(selectedCompany.listing_stage, "unlisted", selectedCompany.company_name).badgeLabel : "NSE / BSE Listed"}
							</Badge>
						</div>
					)}

					{!selectedCompany && (
						<div className="mt-3 flex flex-wrap gap-2">
							{/* Show last searched companies, or fallback defaults */}
							{recentSearches.length > 0 ? (
								<>
									<span className="text-[10px] text-muted-foreground self-center mr-0.5">Recent:</span>
									{recentSearches.map((r) => (
										<button
											key={r.symbol}
											className="text-xs px-2 py-1 rounded bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors font-mono flex items-center gap-1"
											onClick={() => handleSelect(r)}
											title={r.company_name}
											type="button"
										>
											{r.symbol}
											{r.type === "unlisted" && (
												<span className="text-[9px] bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400 px-1 rounded">U</span>
											)}
										</button>
									))}
								</>
							) : (
								// First-visit fallback: show popular defaults
								["RELIANCE", "TCS", "INFY", "HDFCBANK", "AJAXENGG"].map((s) => (
									<button
										key={s}
										className="text-xs px-2 py-1 rounded bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors font-mono"
										onClick={() => {
											setSearchText(s);
											setSelectedCompany(null);
											setShowDropdown(true);
											setDebouncedSearch(s);
										}}
										type="button"
									>
										{s}
									</button>
								))
							)}
						</div>
					)}
				</CardContent>
			</Card>

			{/* Loading */}
			{previewMutation.isPending && (
				<Card className="border-blue-200 bg-blue-50 dark:bg-blue-950/20">
					<CardContent className="py-8 flex items-center justify-center gap-3 text-blue-600">
						<Loader2 className="h-5 w-5 animate-spin" />
						<span className="font-medium">
							Fetching live data, running valuation models, generating AI
							commentary...
						</span>
					</CardContent>
				</Card>
			)}

			{d && f && (
				<>
					{/* Unlisted company notice banner */}
					{d.isUnlisted && (
						<Card className="border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/20">
							<CardContent className="py-3 flex items-start gap-3">
								<AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
								<div className="text-sm text-amber-800 dark:text-amber-200">
									<span className="font-semibold">
										Unlisted Equity Research Note
									</span>
									{" — "}This report is generated using MCA-filed financials
									{d.unlistedExtras?.dataSource === "credhive"
										? " enriched via Credhive"
										: " from our database"}
									{d.unlistedExtras?.ipoDetails?.hasDeclaredIpoBand ? (
										<span>
											. <strong className="text-emerald-700 dark:text-emerald-300">IPO Price Band Declared: {d.unlistedExtras.ipoDetails.priceRangeDisplay}</strong> (Post-Bonus indicative DRHP/RHP filing). Valuation & P/E metrics are anchored to this declared issue price.
										</span>
									) : (
										<span>
											. Unlisted securities are highly illiquid. Valuations are indicative and not a solicitation. Past performance and projected returns do not guarantee future results.
										</span>
									)}
									{d.cin && (
										<span className="ml-2 font-mono text-xs">CIN: {d.cin}</span>
									)}
								</div>
							</CardContent>
						</Card>
					)}

					{/* Header card */}
					<Card>
						<CardContent className="pt-5">
							<div className="flex flex-wrap items-start gap-4 justify-between">
								<div>
									<div className="flex items-center gap-2 flex-wrap">
										<h2 className="text-xl font-bold">{d.companyName}</h2>
										{d.isUnlisted && (
											<span className="text-[10px] font-bold px-2 py-1 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 border border-amber-300 dark:border-amber-700 uppercase tracking-wide">
												Unlisted
											</span>
										)}
										{d.isUnlisted && d.unlistedExtras?.ipoDetails?.hasDeclaredIpoBand && (
											<Badge variant="outline" className="border-emerald-500/40 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 text-xs font-semibold">
												{d.unlistedExtras.ipoDetails.source === "RHP_DECLARED" ? "RHP Declared" : "DRHP Disclosed"}: {d.unlistedExtras.ipoDetails.priceRangeDisplay}
											</Badge>
										)}
									</div>
									<p className="text-sm text-muted-foreground">
										{d.isUnlisted
											? `${d.cin || "N/A"} · UNLISTED`
											: `${d.symbol.replace(".NS", "").replace(".BO", "")} · ${d.exchange}`}
										{d.sector && <span> · {d.sector}</span>}
										{d.industry && d.industry !== d.sector && (
											<span> · {d.industry}</span>
										)}
										{d.listingStage && (
											<span className="ml-1 font-medium">
												{" "}
												· {getRegulatoryStageConfig(d.listingStage, d.isUnlisted ? "unlisted" : "listed", d.companyName).badgeLabel}
											</span>
										)}
									</p>
									<p className="text-xs text-muted-foreground mt-1">
										Generated: {d.generatedAt}
									</p>
								</div>
								<div className="flex flex-col items-end gap-2">
									<RatingBadge rating={d.rating.rating} />
									<span className="text-sm font-medium text-muted-foreground">
										Score: {Number.isFinite(d.rating.score) ? d.rating.score : "—"}/100
									</span>
								</div>
							</div>
							<Separator className="my-4" />
							{/* Data quality / freshness badge */}
							{d.dataQuality && (
								<div className="flex flex-wrap gap-2 mb-4">
									<span
										className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border font-medium ${d.dataQuality.price.source === "NSE_LIVE" ? "bg-green-50 text-green-700 border-green-200 dark:bg-green-950/20 dark:text-green-400 dark:border-green-800" : "bg-amber-50 text-amber-700 border-amber-200"}`}
									>
										Price · {d.dataQuality.price.source.replace("_", " ")}
									</span>
									<span
										className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border font-medium ${
											d.dataQuality.fundamentals.source === "SCREENER_LIVE"
												? "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/20 dark:text-blue-400 dark:border-blue-800"
												: d.dataQuality.fundamentals.source === "CREDHIVE_FALLBACK"
													? "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/20 dark:text-indigo-400 dark:border-indigo-800"
													: d.dataQuality.fundamentals.source === "PROBE42_FALLBACK"
														? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/20 dark:text-emerald-400 dark:border-emerald-800"
														: "bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-900/40 dark:text-slate-400"
										}`}
									>
										Fundamentals ·{" "}
										{d.dataQuality.fundamentals.source === "DB_CACHE"
											? `DB Cache${d.dataQuality.fundamentals.ageHours !== null ? ` (${d.dataQuality.fundamentals.ageHours}h ago)` : ""}`
											: d.dataQuality.fundamentals.source === "CREDHIVE_FALLBACK"
												? "CredHive Fallback"
												: d.dataQuality.fundamentals.source === "PROBE42_FALLBACK"
													? "Probe42 Fallback"
													: d.dataQuality.fundamentals.source === "PYTHON_YFINANCE"
														? "Yahoo Finance"
														: "Screener Live"}
									</span>
									<span
										className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border font-medium ${d.dataQuality.shareholding.source === "NSE_LIVE" ? "bg-green-50 text-green-700 border-green-200 dark:bg-green-950/20 dark:text-green-400 dark:border-green-800" : "bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-900/40 dark:text-slate-500"}`}
									>
										Shareholding ·{" "}
										{d.dataQuality.shareholding.source === "NSE_LIVE"
											? "Live"
											: "Unavailable"}
									</span>
									{d.dataQuality.sectorAvg.stockCount > 0 && (
										<span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border font-medium bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/20 dark:text-purple-400 dark:border-purple-800">
											Sector Avg · {d.dataQuality.sectorAvg.stockCount} stocks
										</span>
									)}
								</div>
							)}
							<p className="text-sm italic text-muted-foreground mb-4">
								{d.rating.rationale}
							</p>
							<div className="space-y-3">
								<h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
									Score Breakdown
								</h3>
								<ScoreBar
									label="Fundamentals"
									score={d.rating.breakdown.fundamentals}
									weight="40%"
								/>
								<ScoreBar
									label="Valuation"
									score={d.rating.breakdown.valuation}
									weight="30%"
								/>
								<ScoreBar
									label="Momentum"
									score={d.rating.breakdown.momentum}
									weight="30%"
								/>
							</div>
						</CardContent>
					</Card>

					{/* Price Target + Scenario */}
					{d.priceTarget?.blended && (
						<Card className="border-blue-200">
							<CardHeader className="pb-2">
								<CardTitle className="text-sm flex items-center gap-2">
									<Target className="h-4 w-4 text-blue-600" /> Price Target &
									Valuation
								</CardTitle>
							</CardHeader>
							<CardContent>
								<div className="grid grid-cols-3 gap-3 mb-4">
									<div className="rounded-lg bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800 p-3 text-center">
										<p className="text-xs text-red-600 dark:text-red-400 font-medium">
											Bear Case
										</p>
										<p className="text-lg font-bold text-red-700 dark:text-red-300">
											{priceRs(d.priceTarget.bear)}
										</p>
									</div>
									<div className="rounded-lg bg-blue-50 dark:bg-blue-950/20 border-2 border-blue-400 p-3 text-center">
										<p className="text-xs text-blue-600 font-medium">
											Base Target (FintekPro Est.)
										</p>
										<p className="text-xl font-bold text-blue-700 dark:text-blue-300">
											{priceRs(d.priceTarget.blended)}
										</p>
										<p
											className={`text-xs font-medium mt-1 ${(d.priceTarget.upside ?? 0) >= 0 ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}
										>
											{(d.priceTarget.upside ?? 0) >= 0 ? "▲" : "▼"}{" "}
											{Math.abs(d.priceTarget.upside ?? 0).toFixed(1)}% from CMP
										</p>
									</div>
									<div className="rounded-lg bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-800 p-3 text-center">
										<p className="text-xs text-green-600 dark:text-green-400 font-medium">
											Bull Case
										</p>
										<p className="text-lg font-bold text-green-700 dark:text-green-300">
											{priceRs(d.priceTarget.bull)}
										</p>
									</div>
								</div>
								<div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
									<span>
										Method:{" "}
										<strong className="text-foreground">
											{d.priceTarget.method}
										</strong>
									</span>
									{d.peg !== null && (
										<span>
											PEG Ratio:{" "}
											<strong className="text-foreground">
												{d.peg.toFixed(2)}x
											</strong>
										</span>
									)}
									{d.priceTarget.peBased && (
										<span>
											PE-Based:{" "}
											<strong className="text-foreground">
												{priceRs(d.priceTarget.peBased)}
											</strong>
										</span>
									)}
									{d.priceTarget.pbBased && (
										<span>
											PB-Based:{" "}
											<strong className="text-foreground">
												{priceRs(d.priceTarget.pbBased)}
											</strong>
										</span>
									)}
								</div>
							</CardContent>
						</Card>
					)}

					{/* ── Unlisted Valuation Models ─────────────────────────────────── */}
					{d.isUnlisted && d.unlistedExtras && (
						<>
							{/* Valuation Range */}
							<Card className="border-amber-200 dark:border-amber-800">
								<CardHeader className="pb-2">
									<CardTitle className="text-sm flex items-center gap-2">
										<BarChart3 className="h-4 w-4 text-amber-600" /> Valuation
										Models
										<span className="ml-auto text-xs font-normal text-muted-foreground">
											{d.unlistedExtras.valuationRange.method}
										</span>
									</CardTitle>
								</CardHeader>
								<CardContent className="space-y-4">
									{/* Blended range */}
									<div className="grid grid-cols-3 gap-3">
										<div className="rounded-lg bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800 p-3 text-center">
											<p className="text-xs text-red-600 font-medium">
												Bear (–20%)
											</p>
											<p className="text-lg font-bold text-red-700 dark:text-red-300">
												{d.unlistedExtras.valuationRange.low
													? `₹${Math.round(d.unlistedExtras.valuationRange.low).toLocaleString("en-IN")}`
													: "N/A"}
											</p>
										</div>
										<div className="rounded-lg bg-amber-50 dark:bg-amber-950/20 border-2 border-amber-400 p-3 text-center">
											<p className="text-xs text-amber-700 font-medium">
												Blended Intrinsic
											</p>
											<p className="text-xl font-bold text-amber-800 dark:text-amber-200">
												{d.unlistedExtras.valuationRange.mid
													? `₹${Math.round(d.unlistedExtras.valuationRange.mid).toLocaleString("en-IN")}`
													: "N/A"}
											</p>
											{d.unlistedExtras.valuationRange.upside !== null && (
												<p
													className={`text-xs font-medium mt-1 ${d.unlistedExtras.valuationRange.upside >= 0 ? "text-green-600" : "text-red-600"}`}
												>
													{d.unlistedExtras.valuationRange.upside >= 0
														? "▲"
														: "▼"}{" "}
													{(
														Math.abs(d.unlistedExtras.valuationRange.upside) *
														100
													).toFixed(0)}
													% vs transaction price
												</p>
											)}
										</div>
										<div className="rounded-lg bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-800 p-3 text-center">
											<p className="text-xs text-green-600 font-medium">
												Bull (+20%)
											</p>
											<p className="text-lg font-bold text-green-700 dark:text-green-300">
												{d.unlistedExtras.valuationRange.high
													? `₹${Math.round(d.unlistedExtras.valuationRange.high).toLocaleString("en-IN")}`
													: "N/A"}
											</p>
										</div>
									</div>

									{/* Model breakdown */}
									<div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t">
										{/* EV/EBITDA */}
										<div className="rounded-lg border p-3 space-y-1">
											<p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
												EV / EBITDA
											</p>
											{d.unlistedExtras.valuationRange.evEbitda ? (
												<>
													<p className="text-sm">
														EBITDA:{" "}
														<strong>
															₹
															{(
																d.unlistedExtras.valuationRange.evEbitda
																	.ebitda / 1e7
															).toFixed(1)}{" "}
															Cr
														</strong>
													</p>
													<p className="text-sm">
														Multiple:{" "}
														<strong>
															{
																d.unlistedExtras.valuationRange.evEbitda
																	.sectorMultiple
															}
															×
														</strong>
													</p>
													<p className="text-base font-bold text-amber-700 dark:text-amber-300">
														{d.unlistedExtras.valuationRange.evEbitda
															.perShareValue
															? `₹${Math.round(d.unlistedExtras.valuationRange.evEbitda.perShareValue).toLocaleString("en-IN")}/sh`
															: "Insufficient data"}
													</p>
												</>
											) : (
												<p className="text-sm text-muted-foreground">
													Insufficient EBITDA data
												</p>
											)}
										</div>
										{/* DCF */}
										<div className="rounded-lg border p-3 space-y-1">
											<p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
												DCF (5-Year)
											</p>
											{d.unlistedExtras.valuationRange.dcf ? (
												<>
													<p className="text-sm">
														Growth:{" "}
														<strong>
															{(
																d.unlistedExtras.valuationRange.dcf
																	.projectedGrowthRate * 100
															).toFixed(1)}
															%
														</strong>
													</p>
													<p className="text-sm">
														WACC:{" "}
														<strong>
															{(
																d.unlistedExtras.valuationRange.dcf.wacc * 100
															).toFixed(0)}
															%
														</strong>
													</p>
													<p className="text-base font-bold text-amber-700 dark:text-amber-300">
														{d.unlistedExtras.valuationRange.dcf.perShareValue
															? `₹${Math.round(d.unlistedExtras.valuationRange.dcf.perShareValue).toLocaleString("en-IN")}/sh`
															: "Insufficient data"}
													</p>
												</>
											) : (
												<p className="text-sm text-muted-foreground">
													Insufficient FCF data
												</p>
											)}
										</div>
										{/* Revenue Multiple */}
										<div className="rounded-lg border p-3 space-y-1">
											<p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
												Revenue Multiple
											</p>
											{d.unlistedExtras.valuationRange.revenueMultiple ? (
												<>
													<p className="text-sm">
														Revenue:{" "}
														<strong>
															₹
															{(
																d.unlistedExtras.valuationRange.revenueMultiple
																	.revenue / 1e7
															).toFixed(1)}{" "}
															Cr
														</strong>
													</p>
													<p className="text-sm">
														Multiple:{" "}
														<strong>
															{
																d.unlistedExtras.valuationRange.revenueMultiple
																	.sectorMultiple
															}
															×
														</strong>
													</p>
													<p className="text-base font-bold text-amber-700 dark:text-amber-300">
														{d.unlistedExtras.valuationRange.revenueMultiple
															.perShareValue
															? `₹${Math.round(d.unlistedExtras.valuationRange.revenueMultiple.perShareValue).toLocaleString("en-IN")}/sh`
															: "Insufficient data"}
													</p>
												</>
											) : (
												<p className="text-sm text-muted-foreground">
													Insufficient revenue data
												</p>
											)}
										</div>
									</div>

									{/* Transaction price */}
									{d.unlistedExtras.transactionPrice && (
										<div className="flex items-center gap-2 pt-2 border-t text-sm">
											<span className="text-muted-foreground">
												Last Transaction Price:
											</span>
											<span className="font-bold">
												₹
												{d.unlistedExtras.transactionPrice.toLocaleString(
													"en-IN",
												)}
												/share
											</span>
											{d.unlistedExtras.totalShares && (
												<span className="text-muted-foreground ml-2">
													· {(d.unlistedExtras.totalShares / 1e7).toFixed(2)} Cr
													shares
												</span>
											)}
										</div>
									)}
								</CardContent>
							</Card>

							{/* FHS + Key Ratios for Unlisted */}
							<div className="grid md:grid-cols-2 gap-4">
								<Card>
									<CardHeader className="pb-2">
										<CardTitle className="text-sm flex items-center gap-2">
											<Activity className="h-4 w-4 text-purple-500" /> Financial
											Health Score
										</CardTitle>
									</CardHeader>
									<CardContent>
										<div className="mb-4">
											<div className="flex justify-between text-sm mb-1">
												<span className="text-muted-foreground">FHS</span>
												<span className="font-bold">
													{d.unlistedExtras.fhs}/100
												</span>
											</div>
											<div className="h-3 bg-muted rounded-full overflow-hidden">
												<div
													className={`h-full rounded-full transition-all ${d.unlistedExtras.fhs >= 65 ? "bg-green-500" : d.unlistedExtras.fhs >= 40 ? "bg-amber-500" : "bg-red-500"}`}
													style={{ width: `${d.unlistedExtras.fhs}%` }}
												/>
											</div>
											<p className="text-xs text-muted-foreground mt-1">
												Composite score: ROE (35%) · Revenue Growth (30%) ·
												Leverage (35%)
											</p>
										</div>
										<div className="grid grid-cols-2 gap-2">
											<MetricCard
												label="ROE"
												value={
													d.unlistedExtras.ratios.roe !== null
														? `${(d.unlistedExtras.ratios.roe * 100).toFixed(1)}%`
														: "N/A"
												}
											/>
											<MetricCard
												label="ROCE"
												value={
													d.unlistedExtras.ratios.roce !== null
														? `${(d.unlistedExtras.ratios.roce * 100).toFixed(1)}%`
														: "N/A"
												}
											/>
											<MetricCard
												label="D/E Ratio"
												value={
													d.unlistedExtras.ratios.debtToEquity !== null
														? `${d.unlistedExtras.ratios.debtToEquity.toFixed(2)}x`
														: "N/A"
												}
											/>
											<MetricCard
												label="EBITDA Margin"
												value={
													d.unlistedExtras.ratios.ebitdaMargin !== null
														? `${(d.unlistedExtras.ratios.ebitdaMargin * 100).toFixed(1)}%`
														: "N/A"
												}
											/>
											<MetricCard
												label="Net Margin"
												value={
													d.unlistedExtras.ratios.netMargin !== null
														? `${(d.unlistedExtras.ratios.netMargin * 100).toFixed(1)}%`
														: "N/A"
												}
											/>
											<MetricCard
												label="Revenue Growth"
												value={
													d.unlistedExtras.ratios.revenueGrowth !== null
														? `${(d.unlistedExtras.ratios.revenueGrowth * 100).toFixed(1)}%`
														: "N/A"
												}
											/>
										</div>
									</CardContent>
								</Card>

								{/* Directors */}
								{d.unlistedExtras.directors.length > 0 && (
									<Card>
										<CardHeader className="pb-2">
											<CardTitle className="text-sm flex items-center gap-2">
												<Users className="h-4 w-4 text-blue-500" /> Key
												Directors ({d.unlistedExtras.directors.length})
											</CardTitle>
										</CardHeader>
										<CardContent>
											<div className="space-y-2">
												{d.unlistedExtras.directors
													.slice(0, 6)
													.map((dir, i) => (
														<div
															key={i}
															className="flex items-start justify-between gap-2 py-1 border-b border-border/50 last:border-0"
														>
															<div>
																<p className="text-sm font-medium">
																	{dir.name}
																</p>
																<p className="text-xs text-muted-foreground">
																	{dir.designation}
																</p>
															</div>
															{dir.is_active && (
																<span className="text-[9px] font-medium px-1.5 py-0.5 rounded bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400 shrink-0">
																	Active
																</span>
															)}
														</div>
													))}
											</div>
										</CardContent>
									</Card>
								)}
							</div>

							{/* Compliance Signals */}
							{d.unlistedExtras.compliance && (
								<Card
									className={`border-${d.unlistedExtras.compliance.overall_risk === "high" || d.unlistedExtras.compliance.overall_risk === "critical" ? "red" : "slate"}-200 dark:border-${d.unlistedExtras.compliance.overall_risk === "high" || d.unlistedExtras.compliance.overall_risk === "critical" ? "red" : "slate"}-800`}
								>
									<CardHeader className="pb-2">
										<CardTitle className="text-sm flex items-center gap-2">
											<ShieldAlert className="h-4 w-4 text-orange-500" />{" "}
											Compliance & Risk Signals
											<span
												className={`ml-auto text-xs font-bold px-2 py-0.5 rounded capitalize ${
													d.unlistedExtras.compliance.overall_risk === "low"
														? "bg-green-100 text-green-700"
														: d.unlistedExtras.compliance.overall_risk ===
																"medium"
															? "bg-amber-100 text-amber-700"
															: "bg-red-100 text-red-700"
												}`}
											>
												{d.unlistedExtras.compliance.overall_risk} risk
											</span>
										</CardTitle>
									</CardHeader>
									<CardContent>
										{d.unlistedExtras.compliance.signals.length === 0 ? (
											<p className="text-sm text-muted-foreground">
												No significant compliance signals detected.
											</p>
										) : (
											<div className="space-y-2">
												{d.unlistedExtras.compliance.signals
													.slice(0, 5)
													.map((sig, i) => (
														<div
															key={i}
															className={`flex items-start gap-2 p-2 rounded border text-sm ${
																sig.severity === "critical"
																	? "bg-red-50 dark:bg-red-950/20 border-red-200"
																	: sig.severity === "high"
																		? "bg-orange-50 dark:bg-orange-950/20 border-orange-200"
																		: "bg-slate-50 dark:bg-slate-900/40 border-slate-200"
															}`}
														>
															<AlertTriangle
																className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
																	sig.severity === "critical"
																		? "text-red-600"
																		: sig.severity === "high"
																			? "text-orange-600"
																			: "text-slate-500"
																}`}
															/>
															<div>
																<span className="font-medium capitalize">
																	{sig.type.replace(/_/g, " ")}:{" "}
																</span>
																{sig.description}
															</div>
														</div>
													))}
												{d.unlistedExtras.compliance.charges_count !==
													undefined &&
													d.unlistedExtras.compliance.charges_count > 0 && (
														<p className="text-xs text-muted-foreground pt-1">
															{d.unlistedExtras.compliance.charges_count}{" "}
															charges registered with ROC
														</p>
													)}
											</div>
										)}
									</CardContent>
								</Card>
							)}
						</>
					)}

					{/* Financial Snapshot + Technical */}
					<div className="grid md:grid-cols-2 gap-4">
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm flex items-center gap-2">
									<DollarSign className="h-4 w-4 text-blue-500" /> Financial
									Snapshot
									{d.isUnlisted && (
										<span className="ml-auto text-xs font-normal text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-2 py-0.5 rounded-full">
											MCA-Derived
										</span>
									)}
								</CardTitle>
								{d.isUnlisted && (
									<p className="text-xs text-muted-foreground mt-0.5">
										EPS, Book Value and P/B are computed from annual MCA filings.
										{d.unlistedExtras?.ipoDetails?.hasDeclaredIpoBand
											? ` Implied P/E and Market Cap anchored to declared DRHP IPO price band (${d.unlistedExtras.ipoDetails.priceRangeDisplay}).`
											: f.pe !== null
												? " Implied P/E uses admin-published price."
												: " Implied P/E and P/B require an admin-published price."}
									</p>
								)}
							</CardHeader>
							<CardContent>
								{d.unlistedExtras?.ipoDetails?.hasDeclaredIpoBand && (
									<div className="mb-3 p-3 rounded-lg border border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/20 text-xs space-y-1.5">
										<div className="flex items-center justify-between font-semibold text-emerald-800 dark:text-emerald-300">
											<div className="flex items-center gap-2">
												<Badge variant="outline" className="border-emerald-500 text-emerald-700 dark:text-emerald-300 bg-emerald-100/70 dark:bg-emerald-900/40 text-[11px] font-bold">
													{d.unlistedExtras.ipoDetails.source === "RHP_DECLARED" ? "RHP Declared" : "DRHP Disclosed Band"}
												</Badge>
												<span className="text-sm font-bold tracking-tight">
													{d.unlistedExtras.ipoDetails.priceRangeDisplay}
												</span>
											</div>
											{d.unlistedExtras.ipoDetails.drhpUrl && (
												<a
													href={d.unlistedExtras.ipoDetails.drhpUrl}
													target="_blank"
													rel="noreferrer"
													className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-medium text-[11px]"
												>
													DRHP Filing <ExternalLink className="h-3 w-3" />
												</a>
											)}
										</div>
										<div className="grid grid-cols-2 gap-2 text-muted-foreground pt-1 border-t border-emerald-500/20 text-[11px]">
											<div>
												<span>Midpoint / Issue Anchor: </span>
												<strong className="text-foreground">
													{fmt(d.unlistedExtras.ipoDetails.midpointPrice, cp)}
												</strong>
											</div>
											{d.unlistedExtras.ipoDetails.issueSize && (
												<div>
													<span>Issue Size: </span>
													<strong className="text-foreground">
														{d.unlistedExtras.ipoDetails.issueSize}
													</strong>
												</div>
											)}
											{d.unlistedExtras.ipoDetails.ipoStatus && (
												<div>
													<span>IPO Status: </span>
													<strong className="text-foreground capitalize">
														{d.unlistedExtras.ipoDetails.ipoStatus.replace(/_/g, " ")}
													</strong>
												</div>
											)}
											{d.unlistedExtras.ipoDetails.adminPrice && d.unlistedExtras.ipoDetails.adminPrice !== d.unlistedExtras.ipoDetails.midpointPrice && (
												<div>
													<span>OTC Admin Quote: </span>
													<strong className="text-foreground">
														{fmt(d.unlistedExtras.ipoDetails.adminPrice, cp)}
													</strong>
												</div>
											)}
										</div>
										{d.unlistedExtras.ipoDetails.leadUnderwriters && d.unlistedExtras.ipoDetails.leadUnderwriters.length > 0 && (
											<div className="text-[11px] text-muted-foreground pt-0.5 truncate">
												<span>Lead Underwriters: </span>
												<span className="text-foreground font-medium">
													{d.unlistedExtras.ipoDetails.leadUnderwriters.join(", ")}
												</span>
											</div>
										)}
									</div>
								)}
								<div className="grid grid-cols-2 gap-2">
									<MetricCard
										label={
											d.isUnlisted
												? d.unlistedExtras?.ipoDetails?.hasDeclaredIpoBand
													? "Declared IPO Price (Mid)"
													: "Admin Price"
												: "Current Price"
										}
										value={fmt(f.price, cp)}
										subText={
											d.unlistedExtras?.ipoDetails?.hasDeclaredIpoBand
												? `Band: ${d.unlistedExtras.ipoDetails.priceRangeDisplay}`
												: undefined
										}
										highlight
									/>
									<MetricCard
										label={d.isUnlisted ? "Implied Mkt Cap" : "Market Cap"}
										value={fmtCap(resolvedMarketCap, f.currency)}
									/>
									<MetricCard
										label={d.isUnlisted ? "Implied P/E" : "P/E Ratio"}
										value={fmt(f.pe)}
									/>
									<MetricCard label="EPS (Annual)" value={fmt(f.eps, cp)} />
									<MetricCard label="ROE" value={fmtPct(f.roe)} />
									<MetricCard label="ROCE" value={fmtPct(f.roce)} />
									<MetricCard
										label={d.isUnlisted ? "Implied P/B" : "P/B Ratio"}
										value={f.pbRatio !== null ? fmt(f.pbRatio, "", "x") : "N/A"}
									/>
									<MetricCard
										label="Book Value/Share"
										value={fmt(f.bookValue, cp)}
									/>
									<MetricCard
										label="Debt / Equity"
										value={fmt(f.debtToEquity)}
									/>
									{!d.isUnlisted && (
										<MetricCard
											label="Dividend Yield"
											value={fmtPct(f.dividendYield)}
										/>
									)}
									<MetricCard
										label="Revenue Growth"
										value={fmtPct(f.revenueGrowth)}
									/>
									<MetricCard
										label="Earnings Growth"
										value={fmtPct(f.earningsGrowth)}
									/>
									<MetricCard label="Face Value" value={fmt(f.faceValue, cp)} />
									{!d.isUnlisted && (
										<MetricCard
											label="VWAP"
											value={fmt(f.vwap, cp)}
											subText={
												f.vwap !== null &&
												f.previousClose !== null &&
												Math.abs(f.vwap - f.previousClose) < 0.01
													? "prev. close"
													: undefined
											}
										/>
									)}
								</div>
								{(f.returns1M !== null ||
									f.returns3M != null ||
									f.returns6M !== null ||
									f.returns1Y !== null) && (
									<div className="mt-3 pt-3 border-t grid grid-cols-4 gap-2 text-center">
										{[
											["1M", f.returns1M],
											["3M", f.returns3M ?? null],
											["6M", f.returns6M],
											["1Y", f.returns1Y],
										].map(([label, val]) => (
											<div key={String(label)}>
												<p className="text-xs text-muted-foreground">
													{label} Return
												</p>
												<p
													className={`text-sm font-bold ${(val as number | null) === null ? "text-muted-foreground" : (val as number) >= 0 ? "text-green-600" : "text-red-600"}`}
												>
													{(val as number | null) !== null
														? signPct(val as number)
														: "N/A"}
												</p>
											</div>
										))}
									</div>
								)}
							</CardContent>
						</Card>

						{d.isUnlisted ? (
							<Card>
								<CardHeader className="pb-2">
									<CardTitle className="text-sm flex items-center gap-2">
										<Target className="h-4 w-4 text-purple-500" /> Intrinsic
										Value Summary
									</CardTitle>
								</CardHeader>
								<CardContent className="space-y-3">
									<div className="grid grid-cols-2 gap-2">
										<MetricCard
											label="Blended Target"
											value={
												d.priceTarget?.blended
													? `${priceRs(d.priceTarget.blended)}`
													: "N/A"
											}
											highlight={!!d.priceTarget?.blended}
										/>
										<MetricCard
											label="Upside"
											value={
												d.priceTarget?.upside !== null &&
												d.priceTarget?.upside !== undefined
													? `${d.priceTarget.upside > 0 ? "+" : ""}${d.priceTarget.upside.toFixed(1)}%`
													: "N/A"
											}
											highlight={!!d.priceTarget?.upside}
										/>
										<MetricCard
											label="Bear Case"
											value={
												d.priceTarget?.bear
													? priceRs(d.priceTarget.bear)
													: "N/A"
											}
										/>
										<MetricCard
											label="Bull Case"
											value={
												d.priceTarget?.bull
													? priceRs(d.priceTarget.bull)
													: "N/A"
											}
										/>
									</div>
									<div className="rounded-lg bg-muted/50 p-3 text-xs space-y-1.5">
										<p className="font-medium text-foreground">
											Valuation Method
										</p>
										<p className="text-muted-foreground">
											{d.valuationSummary}
										</p>
									</div>
									<div className="rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-800 dark:text-amber-200">
										Beta and 52-week range are not available for unlisted
										securities. Price targets are intrinsic value estimates, not
										exchange-discovered prices.
									</div>
								</CardContent>
							</Card>
						) : (
							<Card>
								<CardHeader className="pb-2">
									<CardTitle className="text-sm flex items-center gap-2">
										<Target className="h-4 w-4 text-purple-500" /> Technical
										Levels
									</CardTitle>
								</CardHeader>
								<CardContent className="space-y-4">
									<div className="grid grid-cols-2 gap-2">
										<MetricCard
											label="Support"
											value={fmt(d.levels.support, cp)}
										/>
										<MetricCard
											label="Resistance"
											value={fmt(d.levels.resistance, cp)}
										/>
										<MetricCard
											label="Stop Loss"
											value={fmt(d.levels.stopLoss, cp)}
										/>
										<MetricCard
											label="Target 1"
											value={fmt(d.levels.target1, cp)}
											highlight
										/>
										<MetricCard
											label="Target 2"
											value={fmt(d.levels.target2, cp)}
											highlight
										/>
										<MetricCard
											label="Price Target"
											value={
												d.priceTarget?.blended
													? `${priceRs(d.priceTarget.blended)} (Est.)`
													: fmt(f.targetMeanPrice, cp)
											}
											highlight={!!d.priceTarget?.blended}
										/>
									</div>
									<div className="rounded-lg bg-muted/50 p-3 text-xs space-y-1">
										<p>
											<span className="font-medium">52W High:</span>{" "}
											{fmt(f.fiftyTwoWeekHigh, cp)} ·{" "}
											<span className="font-medium">Low:</span>{" "}
											{fmt(f.fiftyTwoWeekLow, cp)}
										</p>
										<p className="text-muted-foreground">
											{d.weekRange52Position}
										</p>
									</div>
								</CardContent>
							</Card>
						)}
					</div>

					{/* Company Description */}
					{d.companyDescription && (
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm flex items-center gap-2">
									<Building2 className="h-4 w-4 text-slate-600" /> About the
									Company
								</CardTitle>
							</CardHeader>
							<CardContent>
								<p className="text-sm text-foreground leading-relaxed">
									{d.companyDescription}
								</p>
							</CardContent>
						</Card>
					)}

					{/* CAGR Callout Badges */}
					{(d.salesCagr3Y !== null ||
						d.salesCagr5Y !== null ||
						d.profitCagr3Y !== null ||
						d.profitCagr5Y !== null) && (
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm flex items-center gap-2">
									<Activity className="h-4 w-4 text-blue-600" /> Growth Rates
									(CAGR)
								</CardTitle>
							</CardHeader>
							<CardContent>
								<div className="flex flex-wrap gap-2">
									{[
										{ label: "Revenue 3Y CAGR", val: d.salesCagr3Y },
										{ label: "Revenue 5Y CAGR", val: d.salesCagr5Y },
										{ label: "Profit 3Y CAGR", val: d.profitCagr3Y },
										{ label: "Profit 5Y CAGR", val: d.profitCagr5Y },
									]
										.filter((x) => x.val !== null)
										.map(({ label, val }) => {
											const pct = (val as number) * 100;
											const positive = pct >= 0;
											return (
												<div
													key={label}
													className={`rounded-lg border px-3 py-2 text-center min-w-[110px] ${positive ? "bg-green-50 dark:bg-green-950/20 border-green-200 dark:border-green-800" : "bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800"}`}
												>
													<p className="text-xs text-muted-foreground">
														{label}
													</p>
													<p
														className={`text-base font-bold ${positive ? "text-green-700 dark:text-green-400" : "text-red-700 dark:text-red-400"}`}
													>
														{positive ? "+" : ""}
														{pct.toFixed(1)}%
													</p>
												</div>
											);
										})}
								</div>
							</CardContent>
						</Card>
					)}

					{/* Multi-Year P&L */}
					{d.plHistory && d.plHistory.rows.length > 0 && (
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm flex items-center gap-2">
									<TableIcon className="h-4 w-4 text-blue-600" /> Multi-Year
									Profit & Loss (₹ Cr)
								</CardTitle>
							</CardHeader>
							<CardContent>
								{(() => {
									const annualIndices = d
										.plHistory!.headers.map((h, i) => ({ h, i }))
										.filter(({ h }) => !h.toUpperCase().includes("TTM"))
										.map(({ i }) => i);
									const cagrYrs = annualIndices.length - 1;
									const showCagrCol =
										(d.salesCagr5Y !== null || d.salesCagr3Y !== null) &&
										cagrYrs >= 2;
									return (
										<div className="overflow-x-auto">
											<table className="w-full text-xs">
												<thead>
													<tr className="border-b bg-blue-50 dark:bg-blue-950/20">
														<th className="text-left py-2 px-2 font-semibold text-muted-foreground min-w-[130px]">
															Metric
														</th>
														{d.plHistory.headers
															.filter((h) => h.toLowerCase() !== "metric")
															.map((h) => (
																<th
																	key={h}
																	className="text-right py-2 px-2 font-semibold text-muted-foreground whitespace-nowrap"
																>
																	{h}
																</th>
															))}
														{showCagrCol && (
															<th className="text-right py-2 px-2 font-semibold text-blue-700 dark:text-blue-400 whitespace-nowrap">
																{cagrYrs}Y CAGR
															</th>
														)}
													</tr>
												</thead>
												<tbody>
													{d.plHistory.rows.map((row, ri) => {
														const isPercent =
															row.label.toLowerCase().includes("opm") ||
															row.label.toLowerCase().includes("margin") ||
															row.label.toLowerCase().includes("roe") ||
															row.label.toLowerCase().includes("roce") ||
															row.label.toLowerCase().includes("%");
														const isRatio =
															row.label.toLowerCase().includes("ratio") ||
															row.label.toLowerCase().includes("d/e") ||
															row.label.toLowerCase().includes("debt/equity");
														const isEps = row.label
															.toLowerCase()
															.includes("eps");
														const computedCagr = (() => {
															if (isPercent || isRatio) return null;
															if (annualIndices.length < 2) return null;
															const startIdx = annualIndices[0];
															const endIdx =
																annualIndices[annualIndices.length - 1];
															const sv = row.values[startIdx];
															const ev = row.values[endIdx];
															if (sv === null || ev === null || sv <= 0)
																return null;
															const cagrExp = 1 / cagrYrs; // extracted to avoid esbuild regex false-positive
															const result = (ev / sv) ** cagrExp - 1;
															return Number.isFinite(result) ? result : null;
														})();
														return (
															<tr
																key={row.label}
																className={`border-b last:border-0 ${ri % 2 === 0 ? "" : "bg-muted/30"}`}
															>
																<td className="py-1.5 px-2 font-medium text-foreground">
																	{row.label}
																</td>
																{row.values.map((v, vi) => {
																	const prev =
																		vi > 0 ? row.values[vi - 1] : null;
																	const trend =
																		!isPercent &&
																		!isRatio &&
																		v !== null &&
																		prev !== null &&
																		prev !== 0
																			? v > prev
																				? "text-green-600"
																				: v < prev
																					? "text-red-600"
																					: ""
																			: "";
																	const display =
																		v === null
																			? "—"
																			: isPercent
																				? `${(Math.abs(v) <= 1 && v !== 0 ? v * 100 : v).toFixed(1)}%`
																				: isRatio
																					? `${v.toFixed(2)}x`
																					: isEps
																						? v.toFixed(2)
																						: v.toLocaleString("en-IN", {
																								maximumFractionDigits: 1,
																							});
																	return (
																		<td
																			key={vi}
																			className={`text-right py-1.5 px-2 ${trend}`}
																		>
																			{display}
																		</td>
																	);
																})}
																{showCagrCol && (
																	<td className="text-right py-1.5 px-2 font-semibold">
																		{computedCagr !== null ? (
																			<span
																				className={
																					computedCagr >= 0
																						? "text-green-700 dark:text-green-400"
																						: "text-red-700 dark:text-red-400"
																				}
																			>
																				{computedCagr >= 0 ? "+" : ""}
																				{(computedCagr * 100).toFixed(1)}%
																			</span>
																		) : (
																			"—"
																		)}
																	</td>
																)}
															</tr>
														);
													})}
												</tbody>
											</table>
										</div>
									);
								})()}
							</CardContent>
						</Card>
					)}

					{/* Quarterly Results */}
					{d.quarterlyHistory && d.quarterlyHistory.rows.length > 0 && (
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm flex items-center gap-2">
									<BarChart3 className="h-4 w-4 text-purple-600" /> Quarterly
									Results (₹ Cr)
								</CardTitle>
							</CardHeader>
							<CardContent>
								<div className="overflow-x-auto">
									<table className="w-full text-xs">
										<thead>
											<tr className="border-b bg-purple-50 dark:bg-purple-950/20">
												<th className="text-left py-2 px-2 font-semibold text-muted-foreground min-w-[130px]">
													Metric
												</th>
												{d.quarterlyHistory.headers.map((h, i) => (
													<th
														key={h}
														className={`text-right py-2 px-2 font-semibold whitespace-nowrap ${i === d.quarterlyHistory!.headers.length - 1 ? "text-purple-700 dark:text-purple-400" : "text-muted-foreground"}`}
													>
														{h}
													</th>
												))}
												<th className="text-right py-2 px-2 font-semibold text-muted-foreground">
													QoQ
												</th>
												<th className="text-right py-2 px-2 font-semibold text-muted-foreground">
													YoY
												</th>
											</tr>
										</thead>
										<tbody>
											{d.quarterlyHistory.rows.map((row, ri) => {
												const isPercent =
													row.label.toLowerCase().includes("opm") ||
													row.label.toLowerCase().includes("%");
												const isEps = row.label.toLowerCase().includes("eps");
												const lastTwo = row.values.slice(-2);
												const qoqDenom =
													lastTwo[0] !== null ? Math.abs(lastTwo[0]) : 1;
												const qoqNumer =
													lastTwo.length === 2 &&
													lastTwo[0] !== null &&
													lastTwo[1] !== null &&
													lastTwo[0] !== 0
														? lastTwo[1] - lastTwo[0]
														: null;
												const qoq =
													qoqNumer !== null ? qoqNumer / qoqDenom : null;
												const yoyStart = row.values[0];
												const yoyEnd = row.values[row.values.length - 1];
												const yoyDenom =
													yoyStart !== null ? Math.abs(yoyStart) : 1;
												const yoyNumer =
													!isPercent &&
													yoyStart !== null &&
													yoyEnd !== null &&
													yoyStart !== 0
														? yoyEnd - yoyStart
														: null;
												const yoy =
													yoyNumer !== null ? yoyNumer / yoyDenom : null;
												return (
													<tr
														key={row.label}
														className={`border-b last:border-0 ${ri % 2 === 0 ? "" : "bg-muted/30"}`}
													>
														<td className="py-1.5 px-2 font-medium text-foreground">
															{row.label}
														</td>
														{row.values.map((v, vi) => {
															const isLatest = vi === row.values.length - 1;
															const display =
																v === null
																	? "—"
																	: isPercent
																		? `${v.toFixed(1)}%`
																		: isEps
																			? v.toFixed(2)
																			: v.toLocaleString("en-IN", {
																					maximumFractionDigits: 0,
																				});
															return (
																<td
																	key={vi}
																	className={`text-right py-1.5 px-2 ${isLatest ? "font-semibold text-purple-700 dark:text-purple-400" : ""}`}
																>
																	{display}
																</td>
															);
														})}
														<td className="text-right py-1.5 px-2 font-semibold">
															{qoq !== null ? (
																<span
																	className={
																		qoq >= 0 ? "text-green-600" : "text-red-600"
																	}
																>
																	{qoq >= 0 ? "▲" : "▼"}{" "}
																	{Math.abs(qoq * 100).toFixed(1)}%
																</span>
															) : (
																"—"
															)}
														</td>
														<td className="text-right py-1.5 px-2 font-semibold">
															{yoy !== null ? (
																<span
																	className={
																		yoy >= 0 ? "text-green-600" : "text-red-600"
																	}
																>
																	{yoy >= 0 ? "▲" : "▼"}{" "}
																	{Math.abs(yoy * 100).toFixed(1)}%
																</span>
															) : (
																"—"
															)}
														</td>
													</tr>
												);
											})}
										</tbody>
									</table>
								</div>
							</CardContent>
						</Card>
					)}

					{/* Key Efficiency Ratios */}
					{d.ratiosHistory && d.ratiosHistory.rows.length > 0 && (
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm flex items-center gap-2">
									<Activity className="h-4 w-4 text-teal-600" /> Key Efficiency
									Ratios (5-Year Trend)
								</CardTitle>
							</CardHeader>
							<CardContent>
								<div className="overflow-x-auto">
									<table className="w-full text-xs">
										<thead>
											<tr className="border-b bg-teal-50 dark:bg-teal-950/20">
												<th className="text-left py-2 px-2 font-semibold text-muted-foreground min-w-[160px]">
													Metric
												</th>
												{d.ratiosHistory.headers
													.filter((h) => h.toLowerCase() !== "metric")
													.map((h) => (
														<th
															key={h}
															className="text-right py-2 px-2 font-semibold text-muted-foreground whitespace-nowrap"
														>
															{h}
														</th>
													))}
											</tr>
										</thead>
										<tbody>
											{d.ratiosHistory.rows.map((row, ri) => {
												const isPercent =
													row.label.toLowerCase().includes("roe") ||
													row.label.toLowerCase().includes("roce") ||
													row.label.toLowerCase().includes("margin") ||
													row.label.toLowerCase().includes("%");
												const isRatio =
													row.label.toLowerCase().includes("ratio") ||
													row.label.toLowerCase().includes("d/e") ||
													row.label.toLowerCase().includes("debt/equity");
												return (
													<tr
														key={row.label}
														className={`border-b last:border-0 ${ri % 2 === 0 ? "" : "bg-muted/30"}`}
													>
														<td className="py-1.5 px-2 font-medium text-foreground">
															{row.label}
														</td>
														{row.values.map((v, vi) => {
															const display =
																v === null
																	? "—"
																	: isPercent
																		? `${(Math.abs(v) <= 1 && v !== 0 ? v * 100 : v).toFixed(1)}%`
																		: isRatio
																			? `${v.toFixed(2)}x`
																			: v.toLocaleString("en-IN", {
																					maximumFractionDigits: 2,
																				});
															return (
																<td key={vi} className="text-right py-1.5 px-2">
																	{display}
																</td>
															);
														})}
													</tr>
												);
											})}
										</tbody>
									</table>
								</div>
							</CardContent>
						</Card>
					)}

					{/* Balance Sheet Snapshot */}
					{d.bsHistory && d.bsHistory.rows.length > 0 && (
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm flex items-center gap-2">
									<Layers className="h-4 w-4 text-amber-600" /> Balance Sheet
									Snapshot (₹ Cr)
								</CardTitle>
							</CardHeader>
							<CardContent>
								<div className="overflow-x-auto">
									<table className="w-full text-xs">
										<thead>
											<tr className="border-b bg-amber-50 dark:bg-amber-950/20">
												<th className="text-left py-2 px-2 font-semibold text-muted-foreground min-w-[130px]">
													Metric
												</th>
												{d.bsHistory.headers
													.filter((h) => h.toLowerCase() !== "metric")
													.map((h) => (
														<th
															key={h}
															className="text-right py-2 px-2 font-semibold text-muted-foreground whitespace-nowrap"
														>
															{h}
														</th>
													))}
											</tr>
										</thead>
										<tbody>
											{d.bsHistory.rows.map((row, ri) => (
												<tr
													key={row.label}
													className={`border-b last:border-0 ${ri % 2 === 0 ? "" : "bg-muted/30"}`}
												>
													<td className="py-1.5 px-2 font-medium text-foreground">
														{row.label}
													</td>
													{row.values.map((v, vi) => {
														const prev = vi > 0 ? row.values[vi - 1] : null;
														const trend =
															v !== null && prev !== null && prev !== 0
																? v > prev
																	? "text-green-600"
																	: v < prev
																		? "text-red-600"
																		: ""
																: "";
														return (
															<td
																key={vi}
																className={`text-right py-1.5 px-2 ${trend}`}
															>
																{v !== null
																	? v.toLocaleString("en-IN", {
																			maximumFractionDigits: 1,
																		})
																	: "—"}
															</td>
														);
													})}
												</tr>
											))}
										</tbody>
									</table>
								</div>
							</CardContent>
						</Card>
					)}

					{/* Cash Flow Statement */}
					{d.cfHistory && d.cfHistory.rows.length > 0 && (
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm flex items-center gap-2">
									<Activity className="h-4 w-4 text-cyan-600" /> Cash Flow
									Statement (₹ Cr)
								</CardTitle>
							</CardHeader>
							<CardContent>
								<div className="overflow-x-auto">
									<table className="w-full text-xs">
										<thead>
											<tr className="border-b bg-cyan-50 dark:bg-cyan-950/20">
												<th className="text-left py-2 px-2 font-semibold text-muted-foreground min-w-[180px]">
													Metric
												</th>
												{d.cfHistory.headers
													.filter((h) => h.toLowerCase() !== "metric")
													.map((h) => (
														<th
															key={h}
															className="text-right py-2 px-2 font-semibold text-muted-foreground whitespace-nowrap"
														>
															{h}
														</th>
													))}
											</tr>
										</thead>
										<tbody>
											{d.cfHistory.rows.map((row, ri) => {
												const isNetCash = row.label
													.toLowerCase()
													.includes("net cash");
												return (
													<tr
														key={row.label}
														className={`border-b last:border-0 ${ri % 2 === 0 ? "" : "bg-muted/30"} ${isNetCash ? "font-semibold" : ""}`}
													>
														<td className="py-1.5 px-2 font-medium text-foreground">
															{row.label}
														</td>
														{row.values.map((v, vi) => {
															const prev = vi > 0 ? row.values[vi - 1] : null;
															const trend =
																v !== null && prev !== null
																	? v > 0 && v > prev
																		? "text-green-600"
																		: v < 0
																			? "text-red-600"
																			: ""
																	: "";
															return (
																<td
																	key={vi}
																	className={`text-right py-1.5 px-2 ${trend}`}
																>
																	{v !== null
																		? v.toLocaleString("en-IN", {
																				maximumFractionDigits: 1,
																			})
																		: "—"}
																</td>
															);
														})}
													</tr>
												);
											})}
										</tbody>
									</table>
								</div>
							</CardContent>
						</Card>
					)}

					{/* Valuation Snapshot */}
					<Card>
						<CardHeader className="pb-2">
							<CardTitle className="text-sm flex items-center gap-2">
								<BarChart3 className="h-4 w-4 text-blue-600" /> Valuation
								Snapshot
							</CardTitle>
						</CardHeader>
						<CardContent>
							<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
								{/* P/E Ratio */}
								{d.financials.pe !== null &&
									(() => {
										const v = d.financials.pe!;
										const { label, color } =
											v < 15
												? { label: "Attractive", color: "green" }
												: v < 30
													? { label: "Moderate", color: "amber" }
													: { label: "Premium", color: "red" };
										const border =
											color === "green"
												? "border-l-green-500 bg-green-50/50 dark:bg-green-950/20"
												: color === "amber"
													? "border-l-amber-500 bg-amber-50/50 dark:bg-amber-950/20"
													: "border-l-red-500 bg-red-50/50 dark:bg-red-950/20";
										const text =
											color === "green"
												? "text-green-700 dark:text-green-400"
												: color === "amber"
													? "text-amber-700 dark:text-amber-400"
													: "text-red-700 dark:text-red-400";
										return (
											<div
												className={`border-l-4 ${border} rounded-r-lg p-3 space-y-1`}
											>
												<p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
													P/E Ratio
												</p>
												<p className="text-xl font-bold text-foreground">
													{v.toFixed(1)}x
												</p>
												<span
													className={`inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded ${text}`}
												>
													{label}
												</span>
											</div>
										);
									})()}

								{/* ROE */}
								{d.financials.roe !== null &&
									(() => {
										const v = d.financials.roe!;
										const pct = v > 1 ? v : v * 100;
										const { label, color } =
											pct >= 20
												? { label: "High ROE", color: "green" }
												: pct >= 10
													? { label: "Moderate", color: "amber" }
													: { label: "Low ROE", color: "red" };
										const border =
											color === "green"
												? "border-l-green-500 bg-green-50/50 dark:bg-green-950/20"
												: color === "amber"
													? "border-l-amber-500 bg-amber-50/50 dark:bg-amber-950/20"
													: "border-l-red-500 bg-red-50/50 dark:bg-red-950/20";
										const text =
											color === "green"
												? "text-green-700 dark:text-green-400"
												: color === "amber"
													? "text-amber-700 dark:text-amber-400"
													: "text-red-700 dark:text-red-400";
										return (
											<div
												className={`border-l-4 ${border} rounded-r-lg p-3 space-y-1`}
											>
												<p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
													Return on Equity
												</p>
												<p className="text-xl font-bold text-foreground">
													{pct.toFixed(1)}%
												</p>
												<span
													className={`inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded ${text}`}
												>
													{label}
												</span>
											</div>
										);
									})()}

								{/* P/B Ratio */}
								{d.financials.pbRatio !== null &&
									(() => {
										const v = d.financials.pbRatio!;
										const { label, color } =
											v < 1
												? { label: "Below Book", color: "green" }
												: v < 3
													? { label: "Fair Value", color: "green" }
													: v < 6
														? { label: "Premium", color: "amber" }
														: { label: "High Premium", color: "red" };
										const border =
											color === "green"
												? "border-l-green-500 bg-green-50/50 dark:bg-green-950/20"
												: color === "amber"
													? "border-l-amber-500 bg-amber-50/50 dark:bg-amber-950/20"
													: "border-l-red-500 bg-red-50/50 dark:bg-red-950/20";
										const text =
											color === "green"
												? "text-green-700 dark:text-green-400"
												: color === "amber"
													? "text-amber-700 dark:text-amber-400"
													: "text-red-700 dark:text-red-400";
										return (
											<div
												className={`border-l-4 ${border} rounded-r-lg p-3 space-y-1`}
											>
												<p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
													Price / Book
												</p>
												<p className="text-xl font-bold text-foreground">
													{v.toFixed(2)}x
												</p>
												<span
													className={`inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded ${text}`}
												>
													{label}
												</span>
											</div>
										);
									})()}

								{/* Debt / Equity */}
								{d.financials.debtToEquity !== null &&
									(() => {
										const v = d.financials.debtToEquity!;
										const { label, color } =
											v < 0.5
												? { label: "Debt-Free", color: "green" }
												: v < 1.5
													? { label: "Manageable", color: "amber" }
													: { label: "Leveraged", color: "red" };
										const border =
											color === "green"
												? "border-l-green-500 bg-green-50/50 dark:bg-green-950/20"
												: color === "amber"
													? "border-l-amber-500 bg-amber-50/50 dark:bg-amber-950/20"
													: "border-l-red-500 bg-red-50/50 dark:bg-red-950/20";
										const text =
											color === "green"
												? "text-green-700 dark:text-green-400"
												: color === "amber"
													? "text-amber-700 dark:text-amber-400"
													: "text-red-700 dark:text-red-400";
										return (
											<div
												className={`border-l-4 ${border} rounded-r-lg p-3 space-y-1`}
											>
												<p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
													Debt / Equity
												</p>
												<p className="text-xl font-bold text-foreground">
													{v.toFixed(2)}x
												</p>
												<span
													className={`inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded ${text}`}
												>
													{label}
												</span>
											</div>
										);
									})()}

								{/* ROCE / Revenue Growth */}
								{(d.financials.roce !== null ||
									d.financials.revenueGrowth !== null) &&
									(() => {
										if (d.financials.roce !== null) {
											const v = d.financials.roce!;
											const pct = v > 1 ? v : v * 100;
											const { label, color } =
												pct >= 15
													? { label: "Excellent", color: "green" }
													: pct >= 10
														? { label: "Decent", color: "amber" }
														: { label: "Weak", color: "red" };
											const border =
												color === "green"
													? "border-l-green-500 bg-green-50/50 dark:bg-green-950/20"
													: color === "amber"
														? "border-l-amber-500 bg-amber-50/50 dark:bg-amber-950/20"
														: "border-l-red-500 bg-red-50/50 dark:bg-red-950/20";
											const text =
												color === "green"
													? "text-green-700 dark:text-green-400"
													: color === "amber"
														? "text-amber-700 dark:text-amber-400"
														: "text-red-700 dark:text-red-400";
											return (
												<div
													className={`border-l-4 ${border} rounded-r-lg p-3 space-y-1`}
												>
													<p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
														ROCE
													</p>
													<p className="text-xl font-bold text-foreground">
														{pct.toFixed(1)}%
													</p>
													<span
														className={`inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded ${text}`}
													>
														{label}
													</span>
												</div>
											);
										}
										const v = d.financials.revenueGrowth!;
										const pct = v > 1 ? v : v * 100;
										const { label, color } =
											pct > 15
												? { label: "High Growth", color: "green" }
												: pct > 0
													? { label: "Positive", color: "amber" }
													: { label: "Declining", color: "red" };
										const border =
											color === "green"
												? "border-l-green-500 bg-green-50/50 dark:bg-green-950/20"
												: color === "amber"
													? "border-l-amber-500 bg-amber-50/50 dark:bg-amber-950/20"
													: "border-l-red-500 bg-red-50/50 dark:bg-red-950/20";
										const text =
											color === "green"
												? "text-green-700 dark:text-green-400"
												: color === "amber"
													? "text-amber-700 dark:text-amber-400"
													: "text-red-700 dark:text-red-400";
										return (
											<div
												className={`border-l-4 ${border} rounded-r-lg p-3 space-y-1`}
											>
												<p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
													Revenue Growth
												</p>
												<p className="text-xl font-bold text-foreground">
													{pct > 0 ? "+" : ""}
													{pct.toFixed(1)}%
												</p>
												<span
													className={`inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded ${text}`}
												>
													{label}
												</span>
											</div>
										);
									})()}
							</div>
						</CardContent>
					</Card>

					{/* Marquee Institutional Desk */}
					{d.marqueeBrokerageViews && (
						<Card className="border-primary/20 bg-card/60 shadow-xs">
							<CardHeader className="pb-2">
								<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
									<div className="flex items-center gap-2">
										<Landmark className="h-4 w-4 text-primary" />
										<CardTitle className="text-sm font-semibold">
											Marquee Institutional Desk
										</CardTitle>
										<Badge variant="outline" className="text-[10px] bg-primary/10 text-primary border-primary/20">
											Dalal Street Consensus
										</Badge>
									</div>
									{d.marqueeBrokerageViews.totalAnalysts ? (
										<div className="flex items-center gap-2 text-xs">
											<span className="text-muted-foreground">
												Street Consensus ({d.marqueeBrokerageViews.totalAnalysts} Analysts):
											</span>
											<span className="font-mono font-bold text-foreground">
												Mean ₹{Number(d.marqueeBrokerageViews.targetMean || 0).toLocaleString("en-IN")}
											</span>
											{d.marqueeBrokerageViews.consensusUpsidePercent != null && (
												<Badge
													variant="outline"
													className={`text-[10px] font-mono ${
														d.marqueeBrokerageViews.consensusUpsidePercent >= 0
															? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
															: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20"
													}`}
												>
													{d.marqueeBrokerageViews.consensusUpsidePercent >= 0 ? "+" : ""}
													{d.marqueeBrokerageViews.consensusUpsidePercent}%
												</Badge>
											)}
										</div>
									) : null}
								</div>
								{d.marqueeBrokerageViews.targetHigh && d.marqueeBrokerageViews.targetLow && (
									<p className="text-[11px] text-muted-foreground font-mono">
										Range: Low ₹{Number(d.marqueeBrokerageViews.targetLow).toLocaleString("en-IN")} — High ₹{Number(d.marqueeBrokerageViews.targetHigh).toLocaleString("en-IN")}
									</p>
								)}
							</CardHeader>
							<CardContent className="space-y-3">
								{d.marqueeBrokerageViews.quotingSummary && (
									<div className="bg-muted/40 rounded-md p-2.5 text-xs text-muted-foreground italic border-l-2 border-primary">
										"{d.marqueeBrokerageViews.quotingSummary}"
									</div>
								)}

								{Array.isArray(d.marqueeBrokerageViews.marqueeViews) && d.marqueeBrokerageViews.marqueeViews.length > 0 && (
									<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
										{d.marqueeBrokerageViews.marqueeViews.slice(0, 6).map((mv: any, idx: number) => (
											<div key={idx} className="p-2.5 rounded-md border bg-background/50 hover:bg-muted/20 transition-colors text-xs space-y-1.5">
												<div className="flex items-center justify-between">
													<span className="font-semibold text-foreground">{mv.firm}</span>
													<Badge
														variant="outline"
														className={`text-[9px] px-1.5 py-0 ${
															mv.tier === "GLOBAL_BULGE_BRACKET"
																? "border-violet-500/30 text-violet-600 dark:text-violet-400 bg-violet-500/10"
																: "border-blue-500/30 text-blue-600 dark:text-blue-400 bg-blue-500/10"
														}`}
													>
														{mv.tier === "GLOBAL_BULGE_BRACKET" ? "Bulge Bracket" : "Domestic Tier-1"}
													</Badge>
												</div>
												<div className="flex items-center justify-between text-[11px]">
													{mv.targetPrice ? (
														<span className="font-mono font-medium text-foreground">
															Target: ₹{Number(mv.targetPrice).toLocaleString("en-IN")}
														</span>
													) : (
														<span className="text-muted-foreground">Rating: {mv.rating || "Covered"}</span>
													)}
													{mv.upsidePercent !== null && mv.upsidePercent !== undefined && (
														<span className={`font-mono font-semibold ${mv.upsidePercent >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
															{mv.upsidePercent >= 0 ? "+" : ""}{mv.upsidePercent}%
														</span>
													)}
												</div>
												<p className="text-[10px] text-muted-foreground line-clamp-2" title={mv.headline}>
													{mv.headline}
												</p>
												<div className="flex items-center justify-between text-[9px] text-muted-foreground/70 pt-0.5">
													<span>{mv.source || "Research Note"}</span>
													<span>{mv.publishedDate}</span>
												</div>
											</div>
										))}
									</div>
								)}

								<p className="text-[10px] text-muted-foreground/70 pt-1">
									{d.marqueeBrokerageViews.disclaimer ||
										"Institutional desk views, consensus targets, and coverage calls curated from leading bulge-bracket and Tier-1 domestic research desks."}
								</p>
							</CardContent>
						</Card>
					)}

					{/* Fundamental Key Points */}
					{d.keyPoints &&
						(d.keyPoints.pros.length > 0 || d.keyPoints.cons.length > 0) && (
							<Card>
								<CardHeader className="pb-2">
									<CardTitle className="text-sm flex items-center gap-2">
										<CheckCircle2 className="h-4 w-4 text-emerald-600" /> Key
										Points
									</CardTitle>
									<p className="text-xs text-muted-foreground">
										Machine-generated fundamental insights
									</p>
								</CardHeader>
								<CardContent className="space-y-3">
									{d.keyPoints.pros.length > 0 && (
										<div className="space-y-1.5">
											<p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 uppercase tracking-wide">
												Strengths
											</p>
											{d.keyPoints.pros.map((pt, i) => (
												<div
													key={i}
													className="flex items-start gap-2 p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900"
												>
													<CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
													<p className="text-xs text-foreground">{decodeHtml(pt)}</p>
												</div>
											))}
										</div>
									)}
									{d.keyPoints.cons.length > 0 && (
										<div className="space-y-1.5">
											<p className="text-xs font-semibold text-red-700 dark:text-red-400 uppercase tracking-wide">
												Concerns
											</p>
											{d.keyPoints.cons.map((pt, i) => (
												<div
													key={i}
													className="flex items-start gap-2 p-2 rounded-lg bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-900"
												>
													<XCircle className="h-3.5 w-3.5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
													<p className="text-xs text-foreground">{decodeHtml(pt)}</p>
												</div>
											))}
										</div>
									)}
								</CardContent>
							</Card>
						)}

					{/* Investment Thesis */}
					{d.thesis && d.thesis.length > 0 && (
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm flex items-center gap-2">
									<TrendingUp className="h-4 w-4 text-green-600" /> Investment
									Thesis
								</CardTitle>
							</CardHeader>
							<CardContent className="space-y-2">
								{d.thesis.map((bullet, i) => (
									<div
										key={i}
										className="flex items-start gap-3 p-2.5 rounded-lg bg-green-50 dark:bg-green-950/20 border border-green-100 dark:border-green-900"
									>
										<div className="shrink-0 w-5 h-5 rounded-full bg-green-600 text-white text-xs flex items-center justify-center font-bold mt-0.5">
											{i + 1}
										</div>
										<p className="text-sm text-foreground">{bullet}</p>
									</div>
								))}
							</CardContent>
						</Card>
					)}

					{/* Risk Factors */}
					{d.risks && d.risks.length > 0 && (
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm flex items-center gap-2">
									<AlertTriangle className="h-4 w-4 text-red-600" /> Key Risk
									Factors
								</CardTitle>
							</CardHeader>
							<CardContent className="space-y-2">
								{d.risks.map((risk, i) => (
									<div
										key={i}
										className="flex items-start gap-3 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-900"
									>
										<div className="shrink-0 w-5 h-5 rounded-full bg-red-600 text-white text-xs flex items-center justify-center font-bold mt-0.5">
											{i + 1}
										</div>
										<p className="text-sm text-foreground">{risk}</p>
									</div>
								))}
							</CardContent>
						</Card>
					)}

					{/* Peer Comparison */}
					{d.peers && d.peers.length > 0 && (
						<Card>
							<CardHeader className="pb-2">
								<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
									<CardTitle className="text-sm flex items-center gap-2">
										<Users className="h-4 w-4 text-indigo-600" /> Peer Comparison
									</CardTitle>
									<span className="text-[11px] text-muted-foreground flex items-center gap-1">
										<Sparkles className="h-3 w-3 text-indigo-500" />
										Click any peer company name to generate research note
									</span>
								</div>
								{d.sector && (
									<p className="text-xs text-muted-foreground">
										Sector: {d.sector}
									</p>
								)}
							</CardHeader>
							<CardContent>
								<div className="overflow-x-auto">
									<table className="w-full text-sm">
										<thead>
											<tr className="border-b">
												<th className="text-left py-2 text-muted-foreground font-medium">
													Company
												</th>
												<th className="text-right py-2 text-muted-foreground font-medium">
													Price
												</th>
												<th className="text-right py-2 text-muted-foreground font-medium">
													P/E
												</th>
												<th className="text-right py-2 text-muted-foreground font-medium">
													P/B
												</th>
												<th className="text-right py-2 text-muted-foreground font-medium">
													ROE
												</th>
												<th className="text-right py-2 text-muted-foreground font-medium">
													Div Yld
												</th>
												<th className="text-right py-2 text-muted-foreground font-medium">
													Mkt Cap (₹ Cr)
												</th>
												<th className="text-right py-2 text-muted-foreground font-medium">
													Rating
												</th>
											</tr>
										</thead>
										<tbody>
											{/* Target stock row */}
											<tr className="border-b bg-blue-50 dark:bg-blue-950/20">
												<td className="py-2 font-semibold text-blue-700 dark:text-blue-300">
													{d.companyName.length > 22
														? d.companyName.slice(0, 22) + "…"
														: d.companyName}
													<span className="ml-2 text-[10px] bg-blue-600 text-white px-1.5 py-0.5 rounded">
														YOU
													</span>
												</td>
												<td className="text-right py-2 font-bold">
													{f.price
														? `₹${Math.round(f.price).toLocaleString("en-IN")}`
														: "N/A"}
												</td>
												<td className="text-right py-2">
													{f.pe?.toFixed(1) ?? "N/A"}
												</td>
												<td className="text-right py-2">
													{f.pbRatio !== null ? f.pbRatio.toFixed(1) : "N/A"}
												</td>
												<td className="text-right py-2">{fmtPct(f.roe)}</td>
												<td className="text-right py-2">
													{fmtPct(f.dividendYield)}
												</td>
												<td className="text-right py-2">
													{fmtCap(resolvedMarketCap, f.currency)}
												</td>
												<td className="text-right py-2">
													<RatingBadge rating={d.rating.rating} />
												</td>
											</tr>
											{scoredPeers.map((peer) => (
												<tr
													key={peer.symbol}
													className="border-b last:border-0 hover:bg-muted/40 transition-colors"
												>
													<td className="py-2 text-foreground">
														<button
															type="button"
															onClick={() => handlePeerClick(peer)}
															disabled={previewMutation.isPending}
															className="text-left group inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 focus:outline-none transition-colors"
															title={`Generate research note for ${peer.name} (${peer.symbol})`}
														>
															<span className="font-medium underline-offset-2 group-hover:underline">
																{peer.name.length > 22
																	? peer.name.slice(0, 22) + "…"
																	: peer.name}
															</span>
															<span className="text-[10px] text-muted-foreground group-hover:text-blue-500 font-mono">
																({peer.symbol})
															</span>
															{loadingPeerSymbol === peer.symbol ? (
																<Loader2 className="h-3 w-3 animate-spin text-blue-600 shrink-0" />
															) : (
																<ExternalLink className="h-3 w-3 opacity-0 group-hover:opacity-100 text-blue-600 dark:text-blue-400 transition-opacity shrink-0" />
															)}
														</button>
													</td>
													<td className="text-right py-2">
														{peer.price
															? `₹${Math.round(peer.price).toLocaleString("en-IN")}`
															: "N/A"}
													</td>
													<td className="text-right py-2">
														{peer.pe?.toFixed(1) ?? "N/A"}
													</td>
													<td className="text-right py-2">
														{peer.pb !== null ? peer.pb.toFixed(1) : "N/A"}
													</td>
													<td className="text-right py-2">
														{fmtPct(peer.roe)}
													</td>
													<td className="text-right py-2">
														{peer.dividendYield !== null
															? fmtPct(peer.dividendYield)
															: "—"}
													</td>
													<td className="text-right py-2">
														{peer.marketCapFormatted}
													</td>
													<td className="text-right py-2">
														<span
															className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold text-white ${
																peer.recommendation === "STRONG BUY"
																	? "bg-green-600"
																	: peer.recommendation === "BUY"
																		? "bg-emerald-500"
																		: peer.recommendation === "HOLD"
																			? "bg-amber-500"
																			: "bg-red-500"
															}`}
														>
															{peer.recommendation}
														</span>
													</td>
												</tr>
											))}
											{d.sectorAvg && (
												<tr className="border-t bg-muted/30">
													<td className="py-1.5 text-xs text-muted-foreground italic">
														Sector Average ({d.sectorAvg.stockCount} stocks)
													</td>
													<td className="text-right py-1.5 text-xs text-muted-foreground">
														—
													</td>
													<td className="text-right py-1.5 text-xs text-muted-foreground">
														{d.sectorAvg.avgPE?.toFixed(1) ?? "—"}
													</td>
													<td className="text-right py-1.5 text-xs text-muted-foreground">
														{d.sectorAvg.avgPB?.toFixed(1) ?? "—"}
													</td>
													<td className="text-right py-1.5 text-xs text-muted-foreground">
														{fmtPct(d.sectorAvg.avgROE)}
													</td>
													<td className="text-right py-1.5 text-xs text-muted-foreground">
														—
													</td>
													<td className="text-right py-1.5 text-xs text-muted-foreground">
														—
													</td>
												</tr>
											)}
										</tbody>
									</table>
								</div>
							</CardContent>
						</Card>
					)}

					{/* Shareholding */}
					{d.shareholding && (
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm flex items-center gap-2">
									<Percent className="h-4 w-4 text-violet-600" /> Shareholding
									Pattern
								</CardTitle>
								{d.shareholding.quarter && (
									<p className="text-xs text-muted-foreground">
										As of {d.shareholding.quarter}
									</p>
								)}
							</CardHeader>
							<CardContent>
								<div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
									{[
										{
											label: "Promoter",
											val: d.shareholding.promoterPct,
											change: d.shareholding.promoterChange,
											color: "blue",
										},
										{
											label: "FII / FPI",
											val: d.shareholding.fiiPct,
											change: null,
											color: "purple",
										},
										{
											label: "DII / MF",
											val: d.shareholding.diiPct,
											change: null,
											color: "green",
										},
										{
											label: "Public",
											val: d.shareholding.publicPct,
											change: null,
											color: "amber",
										},
									].map(({ label, val, change, color }) => (
										<div
											key={label}
											className={`rounded-lg border p-3 bg-${color}-50 dark:bg-${color}-950/20 border-${color}-200 dark:border-${color}-800`}
										>
											<p
												className={`text-xs font-medium text-${color}-700 dark:text-${color}-300`}
											>
												{label}
											</p>
											<p
												className={`text-xl font-bold text-${color}-800 dark:text-${color}-200`}
											>
												{val !== null ? `${val.toFixed(1)}%` : "N/A"}
											</p>
											{change !== null && (
												<p
													className={`text-xs mt-0.5 ${change >= 0 ? "text-green-600" : "text-red-600"}`}
												>
													{change >= 0 ? "▲" : "▼"}{" "}
													{Math.abs(change).toFixed(2)}% QoQ
												</p>
											)}
										</div>
									))}
								</div>
								{d.shareholding.pledgedPct !== null &&
									d.shareholding.pledgedPct > 0 && (
										<div
											className={`flex items-center gap-2 text-xs p-2 rounded ${d.shareholding.pledgedPct > 10 ? "bg-red-50 dark:bg-red-950/20 text-red-700" : "bg-amber-50 dark:bg-amber-950/20 text-amber-700"}`}
										>
											<AlertTriangle className="h-3.5 w-3.5 shrink-0" />
											Pledged shares: {d.shareholding.pledgedPct.toFixed(1)}%
											{d.shareholding.pledgedPct > 10 &&
												" — elevated pledge is an overhang risk"}
										</div>
									)}
								{d.shareholding.promoterChange !== null &&
									d.shareholding.promoterChange < -1.5 && (
										<div className="flex items-center gap-2 text-xs p-2 rounded bg-red-50 dark:bg-red-950/20 text-red-700 mt-2">
											<AlertTriangle className="h-3.5 w-3.5 shrink-0" />
											Promoter holding declined{" "}
											{Math.abs(d.shareholding.promoterChange).toFixed(1)}% QoQ
											— watch for further movement
										</div>
									)}
								{d.managementNote && (
									<p className="text-xs text-muted-foreground mt-3 italic">
										{d.managementNote}
									</p>
								)}
							</CardContent>
						</Card>
					)}

					{/* Key Fundamental Points */}
					{d.keyPoints &&
						(d.keyPoints.pros.length > 0 || d.keyPoints.cons.length > 0) && (
							<Card>
								<CardHeader className="pb-2">
									<CardTitle className="text-sm flex items-center gap-2">
										<ListChecks className="h-4 w-4 text-blue-600" /> Key Points
									</CardTitle>
									<p className="text-[10px] text-muted-foreground">
										Machine-generated fundamental highlights · Exercise caution
										and do your own analysis
									</p>
								</CardHeader>
								<CardContent>
									<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
										{d.keyPoints.pros.length > 0 && (
											<div className="space-y-2">
												<div className="flex items-center gap-1.5 text-xs font-semibold text-green-700 dark:text-green-400 mb-1">
													<CheckCircle2 className="h-3.5 w-3.5" /> Strengths
												</div>
												<ul className="space-y-1.5">
													{d.keyPoints.pros.map((p, i) => (
														<li
															key={i}
															className="flex items-start gap-2 text-xs text-foreground"
														>
															<CheckCircle2 className="h-3.5 w-3.5 text-green-500 mt-0.5 shrink-0" />
															<span>{decodeHtml(p)}</span>
														</li>
													))}
												</ul>
											</div>
										)}
										{d.keyPoints.cons.length > 0 && (
											<div className="space-y-2">
												<div className="flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-400 mb-1">
													<XCircle className="h-3.5 w-3.5" /> Risks & Concerns
												</div>
												<ul className="space-y-1.5">
													{d.keyPoints.cons.map((c, i) => (
														<li
															key={i}
															className="flex items-start gap-2 text-xs text-foreground"
														>
															<XCircle className="h-3.5 w-3.5 text-red-500 mt-0.5 shrink-0" />
															<span>{decodeHtml(c)}</span>
														</li>
													))}
												</ul>
											</div>
										)}
									</div>
								</CardContent>
							</Card>
						)}

					{/* AI Industry Commentary */}
					{d.commentary && (
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm flex items-center gap-2">
									<Sparkles className="h-4 w-4 text-amber-500" /> Industry
									Trends & Sector Outlook
								</CardTitle>
								<p className="text-[10px] text-muted-foreground">
									AI-generated overview based on sector dynamics and company
									profile
								</p>
							</CardHeader>
							<CardContent className="space-y-3">
								{[
									{
										label: "Industry Trends & Tailwinds",
										text: d.commentary.industryTrends,
									},
									{
										label: "Expansion & Strategic Initiatives",
										text: d.commentary.expansionPlans,
									},
									{
										label: "Investor Outlook",
										text: d.commentary.outlook,
									},
								].map(({ label, text }) => (
									<div key={label} className="flex items-start gap-3">
										<ChevronRight className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
										<div>
											<p className="text-xs font-semibold text-amber-700 dark:text-amber-400 mb-0.5">
												{label}
											</p>
											<p className="text-sm text-foreground">{text}</p>
										</div>
									</div>
								))}
							</CardContent>
						</Card>
					)}

					{/* Peer Companies with Buy/Sell/Hold Ratings */}
					{d?.peers && d.peers.length > 0 && (
						<Card>
							<CardHeader className="pb-2">
								<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
									<CardTitle className="text-sm flex items-center gap-2">
										<TrendingUp className="h-4 w-4 text-indigo-600" />
										Peer Companies — BUY / HOLD / SELL Ratings ({d.sector || "Same Sector"})
									</CardTitle>
									<span className="text-[11px] text-muted-foreground flex items-center gap-1">
										<Sparkles className="h-3 w-3 text-indigo-500" />
										Click company to analyse
									</span>
								</div>
								<p className="text-[10px] text-muted-foreground">
									All sector peers scored by ROE, P/E, P/B. Sorted strongest to weakest.
								</p>
							</CardHeader>
							<CardContent>
								{scoredPeers.length === 0 ? (
									<p className="text-sm text-muted-foreground py-2">
										No peer data available for this sector yet.
									</p>
								) : (
									<div className="overflow-x-auto">
										<table className="w-full text-sm">
											<thead>
												<tr className="border-b">
													<th className="text-left py-2 pr-4 font-medium text-muted-foreground text-xs">Company</th>
													<th className="text-right py-2 px-2 font-medium text-muted-foreground text-xs">CMP</th>
													<th className="text-right py-2 px-2 font-medium text-muted-foreground text-xs">P/E</th>
													<th className="text-right py-2 px-2 font-medium text-muted-foreground text-xs">P/B</th>
													<th className="text-right py-2 px-2 font-medium text-muted-foreground text-xs">ROE</th>
													<th className="text-right py-2 px-2 font-medium text-muted-foreground text-xs">Mkt Cap</th>
													<th className="text-right py-2 pl-2 font-medium text-muted-foreground text-xs">Rating</th>
												</tr>
											</thead>
											<tbody>
												{scoredPeers
													.slice()
													.sort((a, b) => b.score - a.score)
													.map((peer) => (
													<tr
														key={peer.symbol}
														className="border-b last:border-0 hover:bg-muted/30 transition-colors"
													>
														<td className="py-2 pr-4">
															<button
																type="button"
																onClick={() => handlePeerClick(peer)}
																disabled={previewMutation.isPending}
																className="text-left group transition-colors focus:outline-none"
																title={`Generate research note for ${peer.name} (${peer.symbol})`}
															>
																<div className="flex items-center gap-1.5">
																	<p className="font-semibold text-xs text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 underline-offset-2 group-hover:underline flex items-center gap-1">
																		{peer.symbol}
																		{loadingPeerSymbol === peer.symbol ? (
																			<Loader2 className="h-3 w-3 animate-spin text-blue-600 shrink-0" />
																		) : (
																			<ExternalLink className="h-3 w-3 opacity-0 group-hover:opacity-100 text-blue-600 dark:text-blue-400 transition-opacity shrink-0" />
																		)}
																	</p>
																</div>
																<p className="text-[10px] text-muted-foreground group-hover:text-blue-500/80 leading-tight">
																	{peer.name.length > 28 ? peer.name.slice(0, 28) + "\u2026" : peer.name}
																</p>
															</button>
														</td>
														<td className="text-right py-2 px-2 text-xs font-medium">
															{peer.price ? `\u20b9${Math.round(peer.price).toLocaleString("en-IN")}` : "\u2014"}
														</td>
														<td className="text-right py-2 px-2 text-xs">{peer.pe ? peer.pe.toFixed(1) : "\u2014"}</td>
														<td className="text-right py-2 px-2 text-xs">{peer.pb !== null ? peer.pb.toFixed(2) : "\u2014"}</td>
														<td className={`text-right py-2 px-2 text-xs font-medium ${peer.roe !== null && peer.roe * 100 >= 15 ? "text-green-600 dark:text-green-400" : "text-foreground"}`}>
															{peer.roe !== null ? `${(peer.roe * 100).toFixed(1)}%` : "\u2014"}
														</td>
														<td className="text-right py-2 px-2 text-xs text-muted-foreground">{peer.marketCapFormatted}</td>
														<td className="text-right py-2 pl-2">
															<span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold text-white ${
																peer.recommendation === "STRONG BUY" ? "bg-green-600"
																: peer.recommendation === "BUY" ? "bg-emerald-500"
																: peer.recommendation === "HOLD" ? "bg-amber-500"
																: "bg-red-500"
															}`}>
																{peer.recommendation}
															</span>
														</td>
													</tr>
												))}
											</tbody>
										</table>
									</div>
								)}
								<p className="text-[10px] text-muted-foreground mt-3 border-t pt-2">
									⚠️ AI-scored ratings based on ROE, P/E, P/B. Not SEBI-registered investment advice. Do your own research.
								</p>
							</CardContent>
						</Card>
					)}

					{/* Download Reports */}
					<Card>
						<CardHeader className="pb-3">
							<CardTitle className="text-base flex items-center gap-2">
								<Download className="h-5 w-5 text-blue-600" /> Download Reports
							</CardTitle>
							<CardDescription>
								All reports are branded with FintekPro Research
							</CardDescription>
						</CardHeader>
						<CardContent>
							<div className="grid sm:grid-cols-3 gap-3">
								<div className="border rounded-lg p-4 space-y-3">
									<div className="flex items-center gap-2">
										<PresentationIcon className="h-5 w-5 text-orange-500" />
										<div>
											<p className="font-semibold text-sm">Research PPT</p>
											<p className="text-xs text-muted-foreground">
												10-slide institutional presentation
											</p>
										</div>
									</div>
									<Button
										className="w-full"
										variant="outline"
										onClick={() => handleDownload("ppt")}
										disabled={downloadMutation.isPending}
									>
										{downloadMutation.isPending ? (
											<Loader2 className="h-4 w-4 animate-spin mr-2" />
										) : (
											<Download className="h-4 w-4 mr-2" />
										)}
										Download .pptx
									</Button>
									<WorkspaceDriveExportButton
										label="Open in Google Slides"
										convertToNative="slide"
										className="w-full"
										getFile={async () => {
											const isUnlisted = isUnlistedSelected || previewData?.isUnlisted;
											const cin = cinToAnalyse || previewData?.cin;
											const endpoint =
												isUnlisted && cin
													? "/api/research-note/generate/ppt-unlisted"
													: "/api/research-note/generate/ppt";
											const body =
												isUnlisted && cin
													? { cin }
													: { symbol: symbolToAnalyse, cin, isUnlisted };
											const res = (await apiRequest(endpoint, "POST", body)) as Response;
											const blob = await res.blob();
											return {
												fileName: `${symbolToAnalyse || cin || "Research"}_Deck.pptx`,
												blob,
												sourceMimeType:
													"application/vnd.openxmlformats-officedocument.presentationml.presentation",
											};
										}}
									/>
								</div>
								<div className="border rounded-lg p-4 space-y-3">
									<div className="flex items-center gap-2">
										<FileText className="h-5 w-5 text-red-500" />
										<div>
											<p className="font-semibold text-sm">Research PDF</p>
											<p className="text-xs text-muted-foreground">
												3-page institutional report
											</p>
										</div>
									</div>
									<Button
										className="w-full"
										variant="outline"
										onClick={() => handleDownload("pdf")}
										disabled={downloadMutation.isPending}
									>
										{downloadMutation.isPending ? (
											<Loader2 className="h-4 w-4 animate-spin mr-2" />
										) : (
											<Download className="h-4 w-4 mr-2" />
										)}
										Download PDF
									</Button>
								</div>
								<div className="border rounded-lg p-4 space-y-3">
									<div className="flex items-center gap-2">
										<Percent className="h-5 w-5 text-green-500" />
										<div>
											<p className="font-semibold text-sm">One-Page Note</p>
											<p className="text-xs text-muted-foreground">
												Quick reference with target price
											</p>
										</div>
									</div>
									<Button
										className="w-full"
										variant="outline"
										onClick={() => handleDownload("onepager")}
										disabled={downloadMutation.isPending}
									>
										{downloadMutation.isPending ? (
											<Loader2 className="h-4 w-4 animate-spin mr-2" />
										) : (
											<Download className="h-4 w-4 mr-2" />
										)}
										Download PDF
									</Button>
								</div>
							</div>
							<div className="mt-4 p-3 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-800">
								<div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
									<ShieldAlert className="h-4 w-4 mt-0.5 shrink-0" />
									<p>
										<strong>Disclaimer:</strong> These reports are for
										informational purposes only and do not constitute investment
										advice. Past performance is not indicative of future
										results. Please consult a SEBI-registered investment advisor
										before making any investment decisions.
									</p>
								</div>
							</div>
						</CardContent>
					</Card>
				</>
			)}

			{!d && !previewMutation.isPending && (
				<Card className="border-dashed">
					<CardContent className="py-16 flex flex-col items-center text-center text-muted-foreground gap-3">
						<Building2 className="h-10 w-10 opacity-40" />
						<div>
							<p className="font-medium text-foreground">
								Enter a company to get started
							</p>
							<p className="text-sm mt-1">
								Search by NSE symbol (e.g. RELIANCE), ISIN, or company name.
							</p>
							<p className="text-sm">
								Live data + valuation models + AI sector commentary.
							</p>
						</div>
					</CardContent>
				</Card>
			)}
		</div>
	);
}
