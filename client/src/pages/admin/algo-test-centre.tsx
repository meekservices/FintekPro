/**
 * @file client/src/pages/admin/algo-test-centre.tsx
 * @description Proprietary Algo Paper Trading Test Centre (₹10,00,000 Virtual Capital).
 *              Evaluates autonomous algo engines on live exchange prices net of Indian statutory
 *              charges & slippage, enforcing FINTEK-POL-PRO-ALGO-2026-01 graduation gates before
 *              any real LLP capital can be unlocked.
 */

import { useState } from "react";
import { Link } from "wouter";
import { AdminMfaPanel } from "@/components/security/AdminMfaPanel";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	Activity,
	AlertTriangle,
	Award,
	CheckCircle2,
	Download,
	FileText,
	FlaskConical,
	Lock,
	Pause,
	Play,
	RefreshCw,
	RotateCcw,
	ShieldCheck,
	TrendingDown,
	TrendingUp,
	Wallet,
	XCircle,
} from "lucide-react";
import { format } from "date-fns";
import {
	Area,
	AreaChart,
	CartesianGrid,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";

interface GraduationGateCheck {
	id: string;
	label: string;
	required: string;
	actual: string;
	passed: boolean;
}

interface PropPaperAccount {
	id: string;
	engineId: string;
	engineName: string;
	strategyTrack: string;
	marketFeed: string;
	executionMode: string;
	status: string;
	initialCapital: string;
	cashBalance: string;
	marketValue: string;
	totalEquity: string;
	realizedPnl: string;
	unrealizedPnl: string;
	totalChargesPaid: string;
	maxDrawdownPct: string;
	dailyMtmPct: string;
	tradingSessions: number;
	closedTradesCount: number;
	winningTradesCount: number;
	avgSlippageBps: string;
	graduationStatus: string;
	graduationChecklist: GraduationGateCheck[];
}

interface OverviewPayload {
	marketFilter?: "all" | "india" | "us";
	usdInrRate?: number;
	intradayRegime?: {
		regime:
			| "TRENDING_CALM"
			| "TRENDING_BEARISH"
			| "CHOPPY_ROTATION"
			| "HIGH_VOL_STRESS"
			| "CRISIS_SHOCK";
		avgAbsMovePct: number;
		breadthRatio: number;
		sampleSize: number;
		rationale: string;
	};
	dynamicStrategyContext?: {
		activeRegime:
			| "TRENDING_CALM"
			| "TRENDING_BEARISH"
			| "CHOPPY_ROTATION"
			| "HIGH_VOL_STRESS"
			| "CRISIS_SHOCK";
		indiaAllocationMode: "SAFE_HAVEN_SHIELD" | "DEFENSIVE_BARBELL" | "OFFENSIVE_ALPHA";
		domesticMacro: {
			domesticScore: number | null;
			domesticRegime: string | null;
			fiiCashNetCr: number | null;
			diiAbsorptionRatio: number | null;
			indiaVix: number | null;
		};
		fxAttribution: {
			baselineUsdInr: number;
			liveUsdInr: number;
			usFxReturnContributionPct: number;
		};
		microstructure?: {
			niftyOiBuildup: string | null;
			bankNiftyOiBuildup: string | null;
			avgIndiaSpreadBps: number | null;
			fnoBannedCount: number;
		};
	};
	driftFindings?: Array<{
		engineId: string;
		executionMode: string;
		metric: string;
		currentValue: number;
		threshold: number;
		severity: "warning" | "critical";
		reason: string;
	}>;
	totalInitialCapital: number;
	totalEquity: number;
	totalCash: number;
	totalMarketValue: number;
	totalRealizedPnl: number;
	totalUnrealizedPnl: number;
	netPnl: number;
	netRoiPct: number;
	totalChargesPaid: number;
	activeEnginesCount: number;
	totalEnginesCount: number;
	eligibleForGraduationCount: number;
	bestEngine: { engineId: string; engineName: string; netPnl: number } | null;
	realMoneyAtRisk: number;
	engineVersion: string;
	calculationTimestamp: string;
	accounts: PropPaperAccount[];
}

interface PropPaperPosition {
	id: string;
	engineId: string;
	symbol: string;
	segment: string;
	side: string;
	quantity: number;
	avgEntryPrice: string;
	lastLtp: string;
	marketValue: string;
	unrealizedPnl: string;
	unrealizedPnlPct: string;
	stopLoss: string | null;
	targetPrice: string | null;
	openedAt: string;
}

interface PropPaperTrade {
	id: string;
	engineId: string;
	symbol: string;
	segment: string;
	action: string;
	quantity: number;
	signalPrice: string;
	simulatedFillPrice: string;
	slippageBps: string;
	grossValue: string;
	stt: string;
	brokerage: string;
	exchangeFees: string;
	stampDuty: string;
	gst: string;
	totalCharges: string;
	netPnl: string | null;
	signalRationale: string;
	factorsConsidered?: string[];
	rmsChecksPassed: boolean;
	executedAt: string;
}

function formatINR(value: number | string): string {
	const num = typeof value === "string" ? Number(value) : value;
	if (!Number.isFinite(num)) return "₹0";
	const abs = Math.abs(num);
	const formatted = abs.toLocaleString("en-IN", {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	});
	return `${num < 0 ? "-" : ""}₹${formatted}`;
}

export default function AlgoTestCentrePage() {
	const { toast } = useToast();
	const [marketFilter, setMarketFilter] = useState<"all" | "india" | "us">("all");
	const [tradePage, setTradePage] = useState(1);

	const {
		data: overviewRes,
		isLoading: loadingOverview,
		error: overviewError,
		refetch: refetchOverview,
		isFetching: fetchingOverview,
	} = useQuery<{ success: boolean; data: OverviewPayload }>({
		queryKey: ["/api/admin/algo-test-centre/overview", marketFilter],
		queryFn: () =>
			apiRequest(`/api/admin/algo-test-centre/overview?market=${marketFilter}`),
		retry: false,
		refetchInterval: (query) => (query.state.error ? false : 30000),
	});

	const overviewErrMsg =
		overviewError instanceof Error ? overviewError.message : "";
	const isMfaRequired =
		overviewErrMsg.includes("MFA_REQUIRED") ||
		overviewErrMsg.toLowerCase().includes("multi-factor authentication");

	const { data: positionsRes, refetch: refetchPositions } = useQuery<{
		success: boolean;
		data: PropPaperPosition[];
	}>({
		queryKey: ["/api/admin/algo-test-centre/positions", marketFilter],
		queryFn: () =>
			apiRequest(`/api/admin/algo-test-centre/positions?market=${marketFilter}`),
		enabled: !isMfaRequired,
		refetchInterval: 30000,
	});

	const { data: tradesRes, refetch: refetchTrades } = useQuery<{
		success: boolean;
		data: { items: PropPaperTrade[]; page: number; limit: number; total: number };
	}>({
		queryKey: ["/api/admin/algo-test-centre/trades", marketFilter, tradePage],
		queryFn: () =>
			apiRequest(
				`/api/admin/algo-test-centre/trades?market=${marketFilter}&page=${tradePage}&limit=25`,
			),
		enabled: !isMfaRequired,
	});

	const { data: curveRes } = useQuery<{
		success: boolean;
		data: Array<{
			date: string;
			totalEquity: number;
			netPnl: number;
			roiPct: number;
			chargesPaid: number;
		}>;
	}>({
		queryKey: ["/api/admin/algo-test-centre/equity-curve", marketFilter],
		queryFn: () =>
			apiRequest(`/api/admin/algo-test-centre/equity-curve?market=${marketFilter}`),
		enabled: !isMfaRequired,
		refetchInterval: 60000,
	});

	const [sopOpen, setSopOpen] = useState(false);

	const { data: proSopRes, isLoading: loadingProSop } = useQuery<{
		success: boolean;
		data: {
			documentCode: string;
			version: string;
			effectiveDate: string;
			portalBoundary: string;
			filename: string;
			sha256: string;
			markdown: string;
		};
	}>({
		queryKey: ["/api/admin/algo-test-centre/policy-sop"],
		queryFn: () => apiRequest("/api/admin/algo-test-centre/policy-sop"),
		enabled: sopOpen && !isMfaRequired,
	});

	const handleDownloadProSop = () => {
		const doc = proSopRes?.data;
		if (!doc) return;
		const blob = new Blob([doc.markdown], { type: "text/markdown;charset=utf-8" });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = doc.filename;
		a.click();
		URL.revokeObjectURL(url);
	};

	const invalidateAll = () => {
		queryClient.invalidateQueries({ queryKey: ["/api/admin/algo-test-centre/overview"] });
		queryClient.invalidateQueries({ queryKey: ["/api/admin/algo-test-centre/positions"] });
		queryClient.invalidateQueries({ queryKey: ["/api/admin/algo-test-centre/trades"] });
		queryClient.invalidateQueries({ queryKey: ["/api/admin/algo-test-centre/equity-curve"] });
	};

	const runCycleMutation = useMutation({
		mutationFn: () =>
			apiRequest("/api/admin/algo-test-centre/run-cycle", { method: "POST" }),
		onSuccess: (res: {
			data?: {
				executedTrades: number;
				skippedNoPrice: number;
				rmsBlocked: number;
				whipsawBlocked?: number;
				intradayRegime?: string;
			};
		}) => {
			toast({
				title: `Paper Evaluation Cycle Complete${res?.data?.intradayRegime ? ` (${res.data.intradayRegime})` : ""}`,
				description: `Simulated ${res?.data?.executedTrades ?? 0} trade(s) on live exchange prices (${res?.data?.skippedNoPrice ?? 0} skipped, ${res?.data?.rmsBlocked ?? 0} RMS-halted, ${res?.data?.whipsawBlocked ?? 0} whipsaw-cooled).`,
			});
			invalidateAll();
		},
		onError: (err: Error) => {
			toast({
				variant: "destructive",
				title: "Cycle Failed",
				description: err.message,
			});
		},
	});

	const togglePauseMutation = useMutation({
		mutationFn: (engineId: string) =>
			apiRequest(`/api/admin/algo-test-centre/engines/${engineId}/toggle-pause`, {
				method: "POST",
			}),
		onSuccess: () => {
			toast({ title: "Engine Status Updated" });
			invalidateAll();
		},
	});

	const resetMutation = useMutation({
		mutationFn: (engineId: string) =>
			apiRequest(`/api/admin/algo-test-centre/engines/${engineId}/reset`, {
				method: "POST",
			}),
		onSuccess: () => {
			toast({
				title: "Paper Account Reset",
				description: "Virtual capital restored to initial allocation.",
			});
			invalidateAll();
		},
	});

	const promoteMutation = useMutation({
		mutationFn: (engineId: string) =>
			apiRequest(`/api/admin/algo-test-centre/engines/${engineId}/promote`, {
				method: "POST",
			}),
		onSuccess: (res: { data?: { reason?: string } }) => {
			toast({
				title: "Promotion Approved",
				description: res?.data?.reason || "Engine promoted to next stage.",
			});
			invalidateAll();
		},
		onError: (err: Error) => {
			toast({
				variant: "destructive",
				title: "Promotion Blocked by Policy",
				description: err.message,
			});
		},
	});

	const overview = overviewRes?.data;
	const accounts = overview?.accounts ?? [];
	const positions = positionsRes?.data ?? [];
	const trades = tradesRes?.data?.items ?? [];
	const totalTrades = tradesRes?.data?.total ?? 0;
	const equityCurve = curveRes?.data ?? [];

	if (loadingOverview) {
		return (
			<div className="space-y-6">
				<Skeleton className="h-20 w-full" />
				<div className="grid grid-cols-1 md:grid-cols-4 gap-4">
					<Skeleton className="h-28" />
					<Skeleton className="h-28" />
					<Skeleton className="h-28" />
					<Skeleton className="h-28" />
				</div>
				<Skeleton className="h-96 w-full" />
			</div>
		);
	}

	if (isMfaRequired) {
		return (
			<div className="max-w-2xl mx-auto mt-8 space-y-4">
				<AdminMfaPanel
					compact
					onVerified={() => {
						void refetchOverview();
					}}
				/>
				<div className="flex flex-wrap items-center justify-end gap-3">
					<Button variant="outline" asChild>
						<Link href="/admin/settings">Open Full Admin Settings</Link>
					</Button>
					<Button
						variant="outline"
						onClick={() => refetchOverview()}
						disabled={fetchingOverview}
					>
						<RefreshCw className={`h-4 w-4 mr-1.5 ${fetchingOverview ? "animate-spin" : ""}`} />
						Retry After Verification
					</Button>
				</div>
			</div>
		);
	}

	const netPnlPositive = (overview?.netPnl ?? 0) >= 0;

	return (
		<div className="space-y-6">
			{/* Safety Sandbox Banner */}
			<div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<FlaskConical className="h-5 w-5 text-amber-500 flex-shrink-0" />
					<div>
						<div className="flex items-center gap-2 flex-wrap">
							<span className="text-sm font-bold text-foreground">
								PAPER TRADING TEST CENTRE — ₹20,00,000 VIRTUAL CAPITAL (₹10L INDIA + ₹10L US ALPACA)
							</span>
							<Badge
								variant="outline"
								className="bg-emerald-500/15 text-emerald-500 border-emerald-500/30 font-mono text-[10px]"
							>
								₹0 REAL MONEY AT RISK
							</Badge>
						</div>
						<p className="text-xs text-muted-foreground mt-0.5">
							Evaluates India (Upstox NSE/BSE) & US (Alpaca API) algo engines on live prices net of statutory charges (India STT/GST/20 bps; US SEC/FINRA/10 bps). Live promotion is hard-locked under FINTEK-POL-PRO-ALGO-2026-01 & FEMA/IFSC gates.
						</p>
					</div>
				</div>
				<div className="flex items-center gap-2 flex-wrap">
					<Button
						size="sm"
						variant="outline"
						onClick={() => setSopOpen(true)}
						data-testid="btn-pro-policy-sop"
					>
						<FileText className="h-4 w-4 mr-1.5" />
						PRO Policy &amp; SOP
					</Button>
					<Button
						size="sm"
						variant="outline"
						onClick={() => {
							refetchOverview();
							refetchPositions();
							refetchTrades();
						}}
						disabled={fetchingOverview}
					>
						<RefreshCw className={`h-4 w-4 mr-1.5 ${fetchingOverview ? "animate-spin" : ""}`} />
						Refresh MTM
					</Button>
					<Button
						size="sm"
						onClick={() => runCycleMutation.mutate()}
						disabled={runCycleMutation.isPending}
						data-testid="btn-run-paper-cycle"
					>
						<Play className="h-4 w-4 mr-1.5" />
						{runCycleMutation.isPending ? "Evaluating..." : "Run Paper Cycle"}
					</Button>
				</div>
			</div>

			{/* Market Region Filter Bar */}
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-1.5">
					{(
						[
							{ id: "all", label: "All Markets (₹20L)" },
							{ id: "india", label: "India NSE/BSE (₹10L)" },
							{ id: "us", label: "US Alpaca API (₹10L)" },
						] as const
					).map((opt) => (
						<Button
							key={opt.id}
							size="sm"
							variant={marketFilter === opt.id ? "default" : "outline"}
							onClick={() => {
								setMarketFilter(opt.id);
								setTradePage(1);
							}}
							data-testid={`btn-market-filter-${opt.id}`}
						>
							{opt.label}
						</Button>
					))}
				</div>
				<div className="text-xs text-muted-foreground font-mono">
					USD/INR Ref: ₹{(overview?.usdInrRate ?? 85).toFixed(2)} · {overview?.engineVersion ?? "prop-paper-v2.1.0"}
				</div>
			</div>

			{/* KPI Summary Cards */}
			<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
				<Card>
					<CardHeader className="pb-2">
						<CardDescription className="flex items-center gap-1.5">
							<Wallet className="h-4 w-4 text-blue-500" />
							Total Paper Equity
						</CardDescription>
						<CardTitle className="text-2xl font-bold">
							{formatINR(overview?.totalEquity ?? 1_000_000)}
						</CardTitle>
					</CardHeader>
					<CardContent className="text-xs text-muted-foreground space-y-0.5">
						<div>Initial Seed: {formatINR(overview?.totalInitialCapital ?? 1_000_000)}</div>
						<div>
							Cash: {formatINR(overview?.totalCash ?? 0)} · Deployed:{" "}
							{formatINR(overview?.totalMarketValue ?? 0)}
						</div>
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-2">
						<CardDescription className="flex items-center gap-1.5">
							{netPnlPositive ? (
								<TrendingUp className="h-4 w-4 text-emerald-500" />
							) : (
								<TrendingDown className="h-4 w-4 text-red-500" />
							)}
							Net P&L (After Tax & Slippage)
						</CardDescription>
						<CardTitle
							className={`text-2xl font-bold ${
								netPnlPositive ? "text-emerald-500" : "text-red-500"
							}`}
						>
							{netPnlPositive ? "+" : ""}
							{formatINR(overview?.netPnl ?? 0)}{" "}
							<span className="text-sm font-medium">
								({netPnlPositive ? "+" : ""}
								{(overview?.netRoiPct ?? 0).toFixed(2)}%)
							</span>
						</CardTitle>
					</CardHeader>
					<CardContent className="text-xs text-muted-foreground space-y-0.5">
						<div>
							Realized: {formatINR(overview?.totalRealizedPnl ?? 0)} · Unrealized:{" "}
							{formatINR(overview?.totalUnrealizedPnl ?? 0)}
						</div>
						<div>Statutory Taxes & Fees: {formatINR(overview?.totalChargesPaid ?? 0)}</div>
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-2">
						<CardDescription className="flex items-center gap-1.5">
							<Award className="h-4 w-4 text-amber-500" />
							Leading Paper Engine
						</CardDescription>
						<CardTitle className="text-lg font-bold truncate">
							{overview?.bestEngine?.engineName ?? "—"}
						</CardTitle>
					</CardHeader>
					<CardContent className="text-xs text-muted-foreground">
						<div>
							Net P&L:{" "}
							<span
								className={
									(overview?.bestEngine?.netPnl ?? 0) >= 0
										? "text-emerald-500 font-semibold"
										: "text-red-500 font-semibold"
								}
							>
								{formatINR(overview?.bestEngine?.netPnl ?? 0)}
							</span>
						</div>
						<div>
							{overview?.activeEnginesCount ?? 0} / {overview?.totalEnginesCount ?? 4} engines
							active
						</div>
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="pb-2">
						<CardDescription className="flex items-center gap-1.5">
							<ShieldCheck className="h-4 w-4 text-purple-500" />
							Live Graduation Readiness
						</CardDescription>
						<CardTitle className="text-2xl font-bold">
							{overview?.eligibleForGraduationCount ?? 0} /{" "}
							{overview?.totalEnginesCount ?? 4}
						</CardTitle>
					</CardHeader>
					<CardContent className="text-xs text-muted-foreground">
						<div>Engines passing 8/8 SOP gates</div>
						<div className="font-mono text-[10px] mt-0.5">
							{overview?.engineVersion ?? "prop-paper-v2.1.0"}
						</div>
					</CardContent>
				</Card>
			</div>

			{/* Institutional Multi-Strategy Regime, VRP Playbook & Execution Learning HUD */}
			<Card className="border-primary/20 bg-muted/20">
				<CardContent className="p-3.5 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
					<div className="space-y-1">
						<div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
							Intraday Volatility Regime
						</div>
						<div className="flex items-center gap-2 flex-wrap">
							<Badge
								variant="outline"
								className={
									overview?.intradayRegime?.regime === "CRISIS_SHOCK"
										? "border-red-500/40 bg-red-500/10 text-red-500 font-mono"
										: overview?.intradayRegime?.regime === "TRENDING_BEARISH"
											? "border-rose-500/40 bg-rose-500/10 text-rose-500 font-mono"
											: overview?.intradayRegime?.regime === "HIGH_VOL_STRESS"
												? "border-amber-500/40 bg-amber-500/10 text-amber-500 font-mono"
												: overview?.intradayRegime?.regime === "CHOPPY_ROTATION"
													? "border-sky-500/40 bg-sky-500/10 text-sky-500 font-mono"
													: "border-emerald-500/40 bg-emerald-500/10 text-emerald-500 font-mono"
								}
							>
								{overview?.intradayRegime?.regime ?? "TRENDING_CALM"}
							</Badge>
							<span className="font-mono text-muted-foreground">
								Dispersion {(overview?.intradayRegime?.avgAbsMovePct ?? 0).toFixed(2)}% · Breadth{" "}
								{((overview?.intradayRegime?.breadthRatio ?? 0.5) * 100).toFixed(0)}%
							</span>
						</div>
						{overview?.dynamicStrategyContext?.domesticMacro?.domesticScore !== null &&
							overview?.dynamicStrategyContext?.domesticMacro?.domesticScore !== undefined && (
								<div className="text-[11px] text-muted-foreground">
									DMIE {overview.dynamicStrategyContext.domesticMacro.domesticScore}
									{overview.dynamicStrategyContext.domesticMacro.fiiCashNetCr !== null
										? ` · FII ₹${overview.dynamicStrategyContext.domesticMacro.fiiCashNetCr.toFixed(0)}Cr`
										: ""}
									{overview.dynamicStrategyContext.domesticMacro.indiaVix !== null
										? ` · VIX ${overview.dynamicStrategyContext.domesticMacro.indiaVix.toFixed(1)}`
										: ""}
								</div>
							)}
					</div>

					<div className="space-y-1">
						<div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
							Active India Dynamic &amp; VRP Playbook
						</div>
						<div className="font-medium text-foreground">
							{overview?.dynamicStrategyContext?.indiaAllocationMode === "SAFE_HAVEN_SHIELD"
								? "Safe-Haven ETF Shield (GOLDBEES/GSEC10IETF/LIQUIDBEES · 0% STT)"
								: overview?.dynamicStrategyContext?.indiaAllocationMode === "DEFENSIVE_BARBELL"
									? "Defensive Barbell (Gold/G-Sec/Pharma/NiftyBEES)"
									: "Offensive Multi-Cap & Sector ETFs (MID150/JUNIOR/BANKBEES)"}
						</div>
						<div className="text-[11px] text-muted-foreground">
							{overview?.intradayRegime?.regime === "TRENDING_BEARISH"
								? "Dual-Underlying NIFTY+BANKNIFTY · Bear Call Credit Spreads · Live Greeks"
								: overview?.intradayRegime?.regime === "CHOPPY_ROTATION" ||
									  overview?.intradayRegime?.regime === "HIGH_VOL_STRESS" ||
									  overview?.intradayRegime?.regime === "CRISIS_SHOCK"
									? "4-Leg Iron Condor (76–78% POP · Untested-Wing Roll) · 14:45 IST STT Guard"
									: "Dual-Underlying NIFTY+BANKNIFTY · Credit Verticals · 4× Friction Gate"}
						</div>
						{overview?.dynamicStrategyContext?.microstructure && (
							<div className="text-[10px] font-mono text-muted-foreground">
								OI:{" "}
								{overview.dynamicStrategyContext.microstructure.niftyOiBuildup ?? "—"} (NIFTY)
								{overview.dynamicStrategyContext.microstructure.bankNiftyOiBuildup
									? ` · ${overview.dynamicStrategyContext.microstructure.bankNiftyOiBuildup} (BNF)`
									: ""}
								{overview.dynamicStrategyContext.microstructure.avgIndiaSpreadBps !== null
									? ` · Avg L1 ${overview.dynamicStrategyContext.microstructure.avgIndiaSpreadBps.toFixed(1)} bps`
									: ""}
								{` · F&O Ban: ${overview.dynamicStrategyContext.microstructure.fnoBannedCount}`}
							</div>
						)}
						{overview?.dynamicStrategyContext?.fxAttribution &&
							Math.abs(overview.dynamicStrategyContext.fxAttribution.usFxReturnContributionPct) >= 0.05 && (
								<div className="text-[10px] font-mono text-muted-foreground">
									US FX Tailwind:{" "}
									{overview.dynamicStrategyContext.fxAttribution.usFxReturnContributionPct > 0 ? "+" : ""}
									{overview.dynamicStrategyContext.fxAttribution.usFxReturnContributionPct.toFixed(2)}% (USD/INR{" "}
									{overview.dynamicStrategyContext.fxAttribution.liveUsdInr.toFixed(2)} vs{" "}
									{overview.dynamicStrategyContext.fxAttribution.baselineUsdInr.toFixed(2)})
								</div>
							)}
					</div>

					<div className="space-y-1">
						<div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
							PRO Execution Learning &amp; Drift
						</div>
						<div className="flex items-center gap-2 flex-wrap">
							{(overview?.driftFindings?.length ?? 0) === 0 ? (
								<Badge
									variant="outline"
									className="border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
								>
									0 Drift Alerts · Optimal
								</Badge>
							) : (
								<Badge
									variant="outline"
									className="border-amber-500/40 bg-amber-500/10 text-amber-500"
								>
									{overview?.driftFindings?.length} Drift Alert(s) Active
								</Badge>
							)}
							<span className="text-[11px] text-muted-foreground">
								Same-day whipsaw lock active
							</span>
						</div>
					</div>
				</CardContent>
			</Card>

			{/* Daily Equity Curve */}
			{equityCurve.length > 0 && (
				<Card>
					<CardHeader className="pb-2">
						<div className="flex items-center justify-between">
							<div>
								<CardTitle className="text-base">Paper Equity Curve (Net of Taxes & Slippage)</CardTitle>
								<CardDescription className="text-xs">
									Daily mark-to-market NAV snapshots across {marketFilter === "all" ? "India + US Alpaca" : marketFilter === "india" ? "India NSE/BSE" : "US Alpaca"} engines
								</CardDescription>
							</div>
							<Badge variant="outline" className="font-mono text-[10px]">
								{equityCurve.length} session day{equityCurve.length === 1 ? "" : "s"}
							</Badge>
						</div>
					</CardHeader>
					<CardContent>
						<div className="h-52 w-full">
							<ResponsiveContainer width="100%" height="100%">
								<AreaChart data={equityCurve}>
									<defs>
										<linearGradient id="paperEqGrad" x1="0" y1="0" x2="0" y2="1">
											<stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
											<stop offset="95%" stopColor="#10b981" stopOpacity={0} />
										</linearGradient>
									</defs>
									<CartesianGrid strokeDasharray="3 3" opacity={0.2} />
									<XAxis dataKey="date" tick={{ fontSize: 11 }} />
									<YAxis
										tick={{ fontSize: 11 }}
										domain={["auto", "auto"]}
										tickFormatter={(v) => `₹${(Number(v) / 100000).toFixed(1)}L`}
									/>
									<Tooltip
										formatter={(val: number) => [formatINR(val), "Paper Equity"]}
									/>
									<Area
										type="monotone"
										dataKey="totalEquity"
										stroke="#10b981"
										strokeWidth={2}
										fill="url(#paperEqGrad)"
									/>
								</AreaChart>
							</ResponsiveContainer>
						</div>
					</CardContent>
				</Card>
			)}

			{/* Main Tabs */}
			<Tabs defaultValue="leaderboard" className="w-full space-y-4">
				<TabsList className="flex flex-wrap h-auto gap-1">
					<TabsTrigger value="leaderboard" data-testid="tab-algo-leaderboard">
						Engine Leaderboard & Gates ({accounts.length})
					</TabsTrigger>
					<TabsTrigger value="positions" data-testid="tab-algo-positions">
						Open Positions ({positions.length})
					</TabsTrigger>
					<TabsTrigger value="blotter" data-testid="tab-algo-blotter">
						Shadow Trade Blotter ({totalTrades})
					</TabsTrigger>
					<TabsTrigger value="policy" data-testid="tab-algo-policy">
						RMS & Chinese Wall Guardrails
					</TabsTrigger>
				</TabsList>

				{/* Tab 1: Engine Leaderboard & Graduation Gates */}
				<TabsContent value="leaderboard" className="space-y-4">
					<div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
						{accounts.map((acc) => {
							const initial = Number(acc.initialCapital);
							const equity = Number(acc.totalEquity);
							const pnl = equity - initial;
							const roiPct = initial > 0 ? (pnl / initial) * 100 : 0;
							const checks = acc.graduationChecklist ?? [];
							const passedCount = checks.filter((c) => c.passed).length;
							const allPassed = checks.length > 0 && passedCount === checks.length;

							return (
								<Card key={acc.engineId} className="flex flex-col">
									<CardHeader className="pb-3">
										<div className="flex items-start justify-between gap-2">
											<div>
												<CardTitle className="text-lg flex items-center gap-2">
													{acc.engineName}
													<Badge variant="outline" className="font-mono text-[10px]">
														{acc.executionMode}
													</Badge>
												</CardTitle>
												<CardDescription className="text-xs mt-0.5">
													{acc.strategyTrack} · {acc.marketFeed}
												</CardDescription>
											</div>
											<Badge
												className={
													acc.status === "active"
														? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
														: acc.status === "circuit_halted"
															? "bg-red-500/15 text-red-500 border-red-500/30"
															: "bg-amber-500/15 text-amber-500 border-amber-500/30"
												}
												variant="outline"
											>
												{acc.status.toUpperCase()}
											</Badge>
										</div>
									</CardHeader>
									<CardContent className="space-y-4 flex-1">
										<div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/40 p-3 text-xs">
											<div>
												<div className="text-muted-foreground">Allocation</div>
												<div className="font-semibold">{formatINR(initial)}</div>
											</div>
											<div>
												<div className="text-muted-foreground">Live Equity</div>
												<div className="font-semibold">{formatINR(equity)}</div>
											</div>
											<div>
												<div className="text-muted-foreground">Net P&L</div>
												<div
													className={`font-bold ${
														pnl >= 0 ? "text-emerald-500" : "text-red-500"
													}`}
												>
													{pnl >= 0 ? "+" : ""}
													{formatINR(pnl)} ({roiPct.toFixed(2)}%)
												</div>
											</div>
										</div>

										<div className="space-y-1.5">
											<div className="flex items-center justify-between text-xs">
												<span className="font-medium">
													Graduation Scorecard ({passedCount}/{checks.length || 8} gates)
												</span>
												<span className="text-muted-foreground">
													Taxes paid: {formatINR(acc.totalChargesPaid)}
												</span>
											</div>
											<Progress
												value={checks.length > 0 ? (passedCount / checks.length) * 100 : 0}
												className="h-2"
											/>
											<div className="grid grid-cols-2 gap-1.5 pt-1">
												{checks.map((gate) => (
													<div
														key={gate.id}
														className="flex items-center justify-between gap-1 rounded border px-2 py-1 text-[11px]"
													>
														<span className="flex items-center gap-1 truncate">
															{gate.passed ? (
																<CheckCircle2 className="h-3 w-3 text-emerald-500 flex-shrink-0" />
															) : (
																<XCircle className="h-3 w-3 text-muted-foreground flex-shrink-0" />
															)}
															<span className="truncate">{gate.label}</span>
														</span>
														<span className="font-mono text-[10px] text-muted-foreground">
															{gate.actual}
														</span>
													</div>
												))}
											</div>
										</div>

										<div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t">
											<div className="flex items-center gap-1.5">
												<Button
													size="sm"
													variant="outline"
													onClick={() => togglePauseMutation.mutate(acc.engineId)}
													disabled={togglePauseMutation.isPending}
												>
													{acc.status === "paused" ? (
														<>
															<Play className="h-3.5 w-3.5 mr-1" /> Resume
														</>
													) : (
														<>
															<Pause className="h-3.5 w-3.5 mr-1" /> Pause
														</>
													)}
												</Button>
												<Button
													size="sm"
													variant="ghost"
													onClick={() => resetMutation.mutate(acc.engineId)}
													disabled={resetMutation.isPending}
												>
													<RotateCcw className="h-3.5 w-3.5 mr-1" /> Reset
												</Button>
											</div>

											<Button
												size="sm"
												variant={allPassed ? "default" : "secondary"}
												onClick={() => promoteMutation.mutate(acc.engineId)}
												disabled={!allPassed || promoteMutation.isPending}
												title={
													allPassed
														? "All SOP gates passed — eligible for Broker Sandbox"
														: "Locked until 8/8 FINTEK-POL-PRO-ALGO-2026-01 gates pass"
												}
											>
												<Lock className="h-3.5 w-3.5 mr-1.5" />
												{allPassed ? "Promote to Sandbox" : "Live Locked"}
											</Button>
										</div>
									</CardContent>
								</Card>
							);
						})}
					</div>
				</TabsContent>

				{/* Tab 2: Open Positions */}
				<TabsContent value="positions">
					<Card>
						<CardHeader>
							<CardTitle className="text-base">Open Virtual Paper Positions</CardTitle>
							<CardDescription>
								Marked to live exchange LTP (Alpaca IEX Snapshots &amp; Upstox NSE). Enforces Breakeven/Trailing SL, 55% VRP Credit Harvester, Untested-Wing Roll Defense, Thursday 14:45 IST Expiry STT Guard, and Short-First Atomic Unwind.
							</CardDescription>
						</CardHeader>
						<CardContent>
							{positions.length === 0 ? (
								<div className="py-10 text-center text-sm text-muted-foreground">
									<Activity className="h-8 w-8 mx-auto mb-2 opacity-40" />
									No open paper positions yet. Click <strong>Run Paper Cycle</strong> to begin live-market evaluation.
								</div>
							) : (
								<Table>
									<TableHeader>
										<TableRow>
											<TableHead>Engine</TableHead>
											<TableHead>Symbol</TableHead>
											<TableHead>Qty</TableHead>
											<TableHead>Avg Entry</TableHead>
											<TableHead>Live LTP</TableHead>
											<TableHead>SL / Target</TableHead>
											<TableHead className="text-right">Unrealized P&L</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{positions.map((pos) => {
											const upnl = Number(pos.unrealizedPnl);
											return (
												<TableRow key={pos.id}>
													<TableCell className="font-mono text-xs">{pos.engineId}</TableCell>
													<TableCell className="font-semibold">
														{pos.symbol}{" "}
														<Badge
															variant="outline"
															className={`text-[10px] ml-1 ${
																pos.side === "SHORT"
																	? "border-amber-500/40 text-amber-500"
																	: "border-emerald-500/40 text-emerald-500"
															}`}
														>
															{pos.side || "LONG"}
														</Badge>
														<Badge variant="outline" className="text-[10px] ml-1">
															{pos.segment}
														</Badge>
													</TableCell>
													<TableCell>{pos.quantity}</TableCell>
													<TableCell>{formatINR(pos.avgEntryPrice)}</TableCell>
													<TableCell>{formatINR(pos.lastLtp)}</TableCell>
													<TableCell className="text-xs text-muted-foreground">
														{pos.stopLoss ? formatINR(pos.stopLoss) : "—"} /{" "}
														{pos.targetPrice ? formatINR(pos.targetPrice) : "—"}
													</TableCell>
													<TableCell
														className={`text-right font-semibold ${
															upnl >= 0 ? "text-emerald-500" : "text-red-500"
														}`}
													>
														{upnl >= 0 ? "+" : ""}
														{formatINR(upnl)} ({Number(pos.unrealizedPnlPct).toFixed(2)}%)
													</TableCell>
												</TableRow>
											);
										})}
									</TableBody>
								</Table>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				{/* Tab 3: Shadow Trade Blotter */}
				<TabsContent value="blotter">
					<Card>
						<CardHeader>
							<CardTitle className="text-base">Immutable Shadow Trade Blotter</CardTitle>
							<CardDescription>
								Every simulated fill logs signal price, 20 bps adverse slippage, full Indian statutory tax breakdown, and RMS status.
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-4">
							{trades.length === 0 ? (
								<div className="py-10 text-center text-sm text-muted-foreground">
									No simulated trades recorded yet.
								</div>
							) : (
								<>
									<Table>
										<TableHeader>
											<TableRow>
												<TableHead>Time</TableHead>
												<TableHead>Engine</TableHead>
												<TableHead>Action</TableHead>
												<TableHead>Symbol</TableHead>
												<TableHead>Qty</TableHead>
												<TableHead>Signal → Fill</TableHead>
												<TableHead>Statutory Charges</TableHead>
												<TableHead className="text-right">Net P&L</TableHead>
											</TableRow>
										</TableHeader>
										<TableBody>
											{trades.map((tr) => {
												const pnl = tr.netPnl !== null ? Number(tr.netPnl) : null;
												return (
													<TableRow key={tr.id}>
														<TableCell className="text-xs text-muted-foreground whitespace-nowrap">
															{format(new Date(tr.executedAt), "dd MMM, HH:mm")}
														</TableCell>
														<TableCell className="font-mono text-xs">{tr.engineId}</TableCell>
														<TableCell>
															<Badge
																variant="outline"
																className={
																	tr.action === "BUY"
																		? "text-emerald-500 border-emerald-500/30"
																		: "text-red-500 border-red-500/30"
																}
															>
																{tr.action}
															</Badge>
														</TableCell>
														<TableCell className="font-medium max-w-xs">
															<div>{tr.symbol}</div>
															{tr.signalRationale && (
																<div
																	className="text-[10px] text-muted-foreground truncate"
																	title={tr.signalRationale}
																>
																	{tr.signalRationale}
																</div>
															)}
														</TableCell>
														<TableCell>{tr.quantity}</TableCell>
														<TableCell className="text-xs">
															{formatINR(tr.signalPrice)} → {formatINR(tr.simulatedFillPrice)}
															<span className="text-muted-foreground ml-1">
																({tr.slippageBps} bps)
															</span>
														</TableCell>
														<TableCell className="text-xs text-muted-foreground">
															{formatINR(tr.totalCharges)}
															<div className="text-[10px]">
																STT {formatINR(tr.stt)} · Brok {formatINR(tr.brokerage)}
															</div>
														</TableCell>
														<TableCell className="text-right font-semibold">
															{pnl === null ? (
																<span className="text-muted-foreground text-xs">Open</span>
															) : (
																<span className={pnl >= 0 ? "text-emerald-500" : "text-red-500"}>
																	{pnl >= 0 ? "+" : ""}
																	{formatINR(pnl)}
																</span>
															)}
														</TableCell>
													</TableRow>
												);
											})}
										</TableBody>
									</Table>

									<div className="flex items-center justify-between text-xs text-muted-foreground">
										<span>
											Showing page {tradePage} ({totalTrades} total shadow trades)
										</span>
										<div className="flex gap-2">
											<Button
												size="sm"
												variant="outline"
												disabled={tradePage <= 1}
												onClick={() => setTradePage((p) => Math.max(1, p - 1))}
											>
												Previous
											</Button>
											<Button
												size="sm"
												variant="outline"
												disabled={tradePage * 25 >= totalTrades}
												onClick={() => setTradePage((p) => p + 1)}
											>
												Next
											</Button>
										</div>
									</div>
								</>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				{/* Tab 4: RMS & Chinese Wall Policy */}
				<TabsContent value="policy">
					<Card>
						<CardHeader>
							<CardTitle className="text-base flex items-center gap-2">
								<AlertTriangle className="h-4 w-4 text-amber-500" />
								Mandatory Guardrails Before Real Money (`FINTEK-POL-PRO-ALGO-2026-01`)
							</CardTitle>
							<CardDescription>
								Enforced automatically across every paper cycle and required prior to unlocking `UPSTOX_LIVE`.
							</CardDescription>
						</CardHeader>
						<CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
							<div className="p-3 rounded-lg border space-y-1">
								<div className="font-semibold">1. Strict SEBI Chinese Wall</div>
								<p className="text-xs text-muted-foreground">
									Proprietary trading uses LLP balance-sheet capital (`PRO` account) only. Zero access to client funds or client order flow, with a 24-hour restricted list on client advisory signals.
								</p>
							</div>
							<div className="p-3 rounded-lg border space-y-1">
								<div className="font-semibold">2. Intraday MTM Circuit Breakers</div>
								<p className="text-xs text-muted-foreground">
									Soft warning at -2.0% daily MTM, automatic hard freeze at -2.5% daily MTM, and mandatory square-off at -4.0% daily MTM.
								</p>
							</div>
							<div className="p-3 rounded-lg border space-y-1">
								<div className="font-semibold">3. Staged Graduation (No Skipping)</div>
								<p className="text-xs text-muted-foreground">
									PAPER_TRADING (≥30 sessions, ≥50 trades, net profitable after tax & slippage, DD ≤15%) → UPSTOX_SANDBOX → Micro-Capital Live Pilot → Scaled Prop Desk.
								</p>
							</div>
							<div className="p-3 rounded-lg border space-y-1">
								<div className="font-semibold">4. FEMA / ODI / GIFT City IFSC (US Alpaca)</div>
								<p className="text-xs text-muted-foreground">
									US Alpaca paper engines are evaluated in virtual INR/USD. Moving US prop trading to real money requires RBI FEMA/ODI or GIFT City IFSC compliance approval in addition to passing all 8 graduation gates. Paper performance does not guarantee live profits.
								</p>
							</div>
							<div className="p-3 rounded-lg border space-y-1">
								<div className="font-semibold">5. Multi-Strategy Volatility Targeting &amp; Whipsaw Lock</div>
								<p className="text-xs text-muted-foreground">
									Dynamically throttles directional momentum sizing in CHOPPY_ROTATION (0.60x) and HIGH_VOL_STRESS (0.45x), halts directional entries in CRISIS_SHOCK (0.00x), and blocks same-day re-entry on symbols stopped out at a loss.
								</p>
							</div>
							<div className="p-3 rounded-lg border space-y-1">
								<div className="font-semibold">6. VRP Derivative Playbook &amp; Expectancy Hurdle</div>
								<p className="text-xs text-muted-foreground">
									Matches 4-leg Iron Condors and Credit Spreads to live volatility regimes, enforces net-of-friction positive expectancy (≥2.5x statutory STT/fees/slippage), 1.5% bid-ask liquidity cap, 55% credit harvesting, Thursday 14:45 IST STT guard, and short-first atomic unwind.
								</p>
							</div>
						</CardContent>
					</Card>
				</TabsContent>
			</Tabs>
			<Dialog open={sopOpen} onOpenChange={setSopOpen}>
				<DialogContent className="max-w-4xl max-h-[85vh] flex flex-col">
					<DialogHeader>
						<div className="flex flex-wrap items-center justify-between gap-2 pr-6">
							<div className="flex items-center gap-2 flex-wrap">
								<DialogTitle className="text-base flex items-center gap-2">
									<ShieldCheck className="h-5 w-5 text-primary" />
									Proprietary Algo Trading Policy &amp; SOP (Own Account)
								</DialogTitle>
								<Badge variant="outline" className="font-mono text-[10px]">
									{proSopRes?.data?.documentCode ?? "FINTEK-POL-PRO-ALGO-2026-01"}
								</Badge>
								<Badge className="bg-amber-600 text-white text-[10px]">
									PRO — Admin Portal Only
								</Badge>
							</div>
							{proSopRes?.data && (
								<Button size="sm" variant="outline" onClick={handleDownloadProSop}>
									<Download className="h-3.5 w-3.5 mr-1.5" />
									Download .md
								</Button>
							)}
						</div>
						<DialogDescription className="text-xs font-mono">
							{proSopRes?.data
								? `${proSopRes.data.version} · Effective ${proSopRes.data.effectiveDate} · SHA-256: ${proSopRes.data.sha256.slice(0, 16)}…`
								: "FintekPro Financial Services LLP — Proprietary Trading Desk (admin.fintekpro.com)"}
						</DialogDescription>
					</DialogHeader>
					<div className="flex-1 overflow-y-auto mt-2">
						{loadingProSop ? (
							<div className="space-y-2 p-2">
								<Skeleton className="h-5 w-2/3" />
								<Skeleton className="h-4 w-full" />
								<Skeleton className="h-48 w-full" />
							</div>
						) : proSopRes?.data ? (
							<pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed bg-muted/40 border rounded-lg p-4 text-foreground">
								{proSopRes.data.markdown}
							</pre>
						) : (
							<p className="text-sm text-destructive p-2">
								Unable to load FINTEK-POL-PRO-ALGO-2026-01. Please retry.
							</p>
						)}
					</div>
				</DialogContent>
			</Dialog>
		</div>
	);
}
