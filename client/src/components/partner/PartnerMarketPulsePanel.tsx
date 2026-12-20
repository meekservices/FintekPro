import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
	RefreshCw,
	Copy,
	ExternalLink,
	Calendar,
	TrendingUp,
	TrendingDown,
	ShieldAlert,
	CheckCircle2,
	Clock,
	FileSpreadsheet,
} from "lucide-react";
import { authedFetch } from "@/lib/queryClient";

interface MarketPulseIndex {
	name: string;
	symbol: string;
	price: number;
	changePercent: number;
	currency?: string;
}

interface PartnerMarketPulseData {
	engine_version: string;
	brief_engine_version: string;
	calculation_timestamp: string;
	asOfDate: string;
	settledAsOfDate?: string;
	dataMode: "LIVE" | "EOD_SETTLED";
	workspaceIntegration: {
		googleSheetsFeedActive: boolean;
		benchmarksSheetUrl: string | null;
		delayedMinutes: number;
		calendarBookingPath: string;
	};
	indices: {
		indian: MarketPulseIndex[];
		global: MarketPulseIndex[];
	};
	forex: {
		usdInr: number;
		changePercent?: number;
		source: string;
	};
	sovereign: {
		gsec10Y: number;
		gsec2Y?: number;
		spread10Y2YBps?: number;
		realYield10Y: number;
		trepsWar: number;
	};
	commodities: {
		brentUsd: number;
		brentMcxInr: number;
		goldMcxPrice: number;
		silverMcxPrice: number;
	};
	topMovers: Array<{
		name: string;
		symbol?: string;
		price: number;
		change: number;
		direction: "up" | "down";
		currency: string;
	}>;
	provenance?: {
		indicesSource: string;
		fxSource: string;
		ratesSource: string;
		mcxSource: string;
		ncdexSource: string;
	};
	proposalCopyText: string;
	disclaimers: {
		sebiRiskDisclosure: string;
		dataDelayNotice: string;
	};
}

/**
 * Partner Portal Market Pulse & Google Workspace Advisory Panel.
 * Displays verified, delayed advisory market benchmarks, provenance badges,
 * one-click proposal brief copy, and Google Workspace quick links.
 */
export function PartnerMarketPulsePanel() {
	const { toast } = useToast();
	const [isRefreshing, setIsRefreshing] = useState(false);

	const {
		data: response,
		isLoading,
		isError,
		refetch,
	} = useQuery<{ success: boolean; data: PartnerMarketPulseData }>({
		queryKey: ["/api/partner/portal/market-pulse"],
		queryFn: async () => {
			const res = await authedFetch("/api/partner/portal/market-pulse");
			if (!res.ok) throw new Error("Failed to load partner market pulse");
			return res.json();
		},
		staleTime: 2 * 60 * 1000,
	});

	const pulse = response?.data;

	const handleForceRefresh = async () => {
		setIsRefreshing(true);
		try {
			const res = await authedFetch("/api/partner/portal/market-pulse?refresh=true");
			if (!res.ok) throw new Error("Refresh failed");
			await refetch();
			toast({
				title: "Market Pulse Refreshed",
				description: "Synced latest verified benchmarks for advisory use.",
			});
		} catch {
			toast({
				title: "Refresh Warning",
				description: "Showing latest available verified EOD / cached snapshot.",
				variant: "destructive",
			});
		} finally {
			setIsRefreshing(false);
		}
	};

	const handleCopyProposalBrief = async () => {
		if (!pulse?.proposalCopyText) return;
		try {
			await navigator.clipboard.writeText(pulse.proposalCopyText);
			toast({
				title: "Proposal Context Copied",
				description: "Paste directly into your Google Docs proposal or Gmail draft (includes SEBI disclosure).",
			});
		} catch {
			toast({
				title: "Copy Failed",
				description: "Clipboard access was blocked by the browser.",
				variant: "destructive",
			});
		}
	};

	if (isLoading) {
		return (
			<Card>
				<CardContent className="p-8 text-center text-muted-foreground">
					Loading verified Market Pulse & Google Workspace benchmarks...
				</CardContent>
			</Card>
		);
	}

	if (isError || !pulse) {
		return (
			<Card>
				<CardContent className="p-8 text-center space-y-3">
					<ShieldAlert className="h-8 w-8 text-amber-500 mx-auto" />
					<p className="text-sm text-muted-foreground">
						Unable to load Market Pulse right now. Please try refreshing.
					</p>
					<Button variant="outline" size="sm" onClick={() => refetch()}>
						Retry
					</Button>
				</CardContent>
			</Card>
		);
	}

	const formatPct = (val: number) => `${val >= 0 ? "+" : ""}${val.toFixed(2)}%`;

	return (
		<div className="space-y-6" data-testid="partner-market-pulse-panel">
			{/* Header & Google Workspace Actions */}
			<Card>
				<CardHeader className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
					<div>
						<div className="flex items-center gap-2 flex-wrap">
							<CardTitle>Advisory Market Pulse</CardTitle>
							{pulse.workspaceIntegration.googleSheetsFeedActive ? (
								<Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-300">
									<CheckCircle2 className="h-3.5 w-3.5 mr-1" />
									Google Workspace Live (~{pulse.workspaceIntegration.delayedMinutes}m delayed)
								</Badge>
							) : (
								<Badge variant="outline">
									<Clock className="h-3.5 w-3.5 mr-1" />
									{pulse.dataMode === "LIVE" ? "Live Market Feed" : `EOD Settled (${pulse.settledAsOfDate ?? pulse.asOfDate})`}
								</Badge>
							)}
						</div>
						<CardDescription className="mt-1">
							Verified advisory benchmarks for client proposals & reviews • As of{" "}
							{new Date(pulse.calculation_timestamp).toLocaleString("en-IN", {
								dateStyle: "medium",
								timeStyle: "short",
							})}
						</CardDescription>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<Button
							variant="outline"
							size="sm"
							onClick={handleForceRefresh}
							disabled={isRefreshing}
							data-testid="button-refresh-market-pulse"
						>
							<RefreshCw className={`h-4 w-4 mr-1.5 ${isRefreshing ? "animate-spin" : ""}`} />
							Refresh
						</Button>
						<Button
							variant="default"
							size="sm"
							onClick={handleCopyProposalBrief}
							data-testid="button-copy-proposal-brief"
						>
							<Copy className="h-4 w-4 mr-1.5" />
							Copy for Proposal / Docs
						</Button>
						{pulse.workspaceIntegration.benchmarksSheetUrl && (
							<Button variant="outline" size="sm" asChild>
								<a
									href={pulse.workspaceIntegration.benchmarksSheetUrl}
									target="_blank"
									rel="noopener noreferrer"
								>
									<FileSpreadsheet className="h-4 w-4 mr-1.5" />
									Live Sheet
									<ExternalLink className="h-3 w-3 ml-1" />
								</a>
							</Button>
						)}
						<Button variant="outline" size="sm" asChild>
							<a href={pulse.workspaceIntegration.calendarBookingPath}>
								<Calendar className="h-4 w-4 mr-1.5" />
								Google Calendar
							</a>
						</Button>
					</div>
				</CardHeader>
			</Card>

			{/* Indian & Global Indices */}
			<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
				{pulse.indices.indian.map((idx) => (
					<Card key={idx.symbol}>
						<CardContent className="p-4">
							<p className="text-xs font-medium text-muted-foreground">{idx.name}</p>
							<p className="text-xl font-bold mt-1">{idx.price.toLocaleString("en-IN")}</p>
							<p
								className={`text-xs font-medium mt-1 flex items-center ${
									idx.changePercent >= 0 ? "text-emerald-600" : "text-red-600"
								}`}
							>
								{idx.changePercent >= 0 ? (
									<TrendingUp className="h-3.5 w-3.5 mr-1" />
								) : (
									<TrendingDown className="h-3.5 w-3.5 mr-1" />
								)}
								{formatPct(idx.changePercent)}
							</p>
						</CardContent>
					</Card>
				))}
				<Card>
					<CardContent className="p-4">
						<p className="text-xs font-medium text-muted-foreground">USD / INR Spot</p>
						<p className="text-xl font-bold mt-1">₹{pulse.forex.usdInr.toFixed(4)}</p>
						<p className="text-xs text-muted-foreground mt-1 truncate" title={pulse.forex.source}>
							{pulse.forex.source}
						</p>
					</CardContent>
				</Card>
			</div>

			{/* Macro, Rates & Commodities */}
			<div className="grid grid-cols-1 md:grid-cols-3 gap-4">
				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-sm">Sovereign Debt & Liquidity</CardTitle>
					</CardHeader>
					<CardContent className="space-y-1.5 text-sm">
						<div className="flex justify-between">
							<span className="text-muted-foreground">10Y G-Sec Yield</span>
							<span className="font-semibold">{pulse.sovereign.gsec10Y.toFixed(2)}%</span>
						</div>
						<div className="flex justify-between">
							<span className="text-muted-foreground">Real Yield (vs CPI)</span>
							<span className="font-semibold">
								{pulse.sovereign.realYield10Y >= 0 ? "+" : ""}
								{pulse.sovereign.realYield10Y.toFixed(2)}%
							</span>
						</div>
						<div className="flex justify-between">
							<span className="text-muted-foreground">CCIL TREPS WAR</span>
							<span className="font-semibold">{pulse.sovereign.trepsWar.toFixed(2)}%</span>
						</div>
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-sm">Commodities Radar</CardTitle>
					</CardHeader>
					<CardContent className="space-y-1.5 text-sm">
						<div className="flex justify-between">
							<span className="text-muted-foreground">Brent Crude</span>
							<span className="font-semibold">${pulse.commodities.brentUsd.toFixed(2)}/bbl</span>
						</div>
						<div className="flex justify-between">
							<span className="text-muted-foreground">MCX Gold (10g)</span>
							<span className="font-semibold">₹{pulse.commodities.goldMcxPrice.toLocaleString("en-IN")}</span>
						</div>
						<div className="flex justify-between">
							<span className="text-muted-foreground">MCX Silver (1kg)</span>
							<span className="font-semibold">₹{pulse.commodities.silverMcxPrice.toLocaleString("en-IN")}</span>
						</div>
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-sm">Global Benchmarks</CardTitle>
					</CardHeader>
					<CardContent className="space-y-1.5 text-sm">
						{pulse.indices.global.slice(0, 3).map((g) => (
							<div key={g.symbol} className="flex justify-between">
								<span className="text-muted-foreground">{g.name}</span>
								<span className="font-semibold">
									{g.price.toLocaleString("en-US")}{" "}
									<span className={g.changePercent >= 0 ? "text-emerald-600" : "text-red-600"}>
										({formatPct(g.changePercent)})
									</span>
								</span>
							</div>
						))}
					</CardContent>
				</Card>
			</div>

			{/* Top Movers */}
			{pulse.topMovers.length > 0 && (
				<Card>
					<CardHeader className="pb-2">
						<CardTitle className="text-sm">Key Large-Cap Movers (Advisory Reference)</CardTitle>
					</CardHeader>
					<CardContent>
						<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
							{pulse.topMovers.map((m) => (
								<div
									key={m.symbol ?? m.name}
									className="flex items-center justify-between p-2.5 rounded-md border bg-card"
								>
									<div>
										<p className="text-sm font-medium">{m.symbol ?? m.name}</p>
										<p className="text-xs text-muted-foreground truncate max-w-[160px]">{m.name}</p>
									</div>
									<div className="text-right">
										<p className="text-sm font-semibold">₹{m.price.toLocaleString("en-IN")}</p>
										<p
											className={`text-xs font-medium ${
												m.direction === "up" ? "text-emerald-600" : "text-red-600"
											}`}
										>
											{formatPct(m.change)}
										</p>
									</div>
								</div>
							))}
						</div>
					</CardContent>
				</Card>
			)}

			{/* Mandatory SEBI Advisory Disclosure (FASP-AI v1.0) */}
			<div className="rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/20 dark:border-amber-900 p-3.5 text-xs text-amber-900 dark:text-amber-200 space-y-1">
				<p className="font-semibold">{pulse.disclaimers.sebiRiskDisclosure}</p>
				<p className="opacity-90">{pulse.disclaimers.dataDelayNotice}</p>
			</div>
		</div>
	);
}
