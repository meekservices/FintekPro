import { useState } from "react";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
	Users,
	Activity,
	ShieldCheck,
	TrendingUp,
	DollarSign,
	FileCheck,
	AlertTriangle,
	ArrowRight,
	RefreshCw,
	Clock,
	UserPlus,
	Briefcase,
	Building2,
	CheckCircle,
	XCircle,
	Database,
	ChevronDown,
	ChevronUp,
	Search,
	GitBranch,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
	AreaChart,
	Area,
	XAxis,
	YAxis,
	CartesianGrid,
	Tooltip,
	ResponsiveContainer,
	PieChart,
	Pie,
	Cell,
} from "recharts";

interface DashboardStats {
	totalClients: number;
	activeClients: number;
	newClientsToday: number;
	totalLogins: number;
	avgSessionTime: string;
	clientGrowthPercent: number;
	peakLogins: number;
	loginsToday: number;
	userGrowthData?: { name: string; users: number }[];
	userStats: {
		totalUsers: number;
		activeUsers: number;
		businessClients: number;
		newUsersToday: number;
		totalLogins: number;
		avgSessionTime: string;
	};
	activityMetrics: {
		dailyActiveUsers: number;
		weeklyActiveUsers: number;
		monthlyActiveUsers: number;
	};
	platformInsights: {
		registrationTrend: string;
		engagementRate: number;
		revenue: number;
	};
}

interface KycStats {
	pendingKyc: number;
	approvedToday: number;
	rejectedToday: number;
	pendingDocuments: number;
	activeAlerts: number;
	tier1Count: number;
	tier2Count: number;
	tier3Count: number;
}

interface StakeholderStats {
	totalPartners: number;
	activePartners: number;
	totalAgents: number;
	activeAgents: number;
	totalSuppliers: number;
	activeSuppliers: number;
}

interface PendingOrdersCount {
	unlistedPending: number;
	bondPending: number;
	total: number;
}

interface ServiceHealth {
	name: string;
	status: "healthy" | "degraded" | "down" | "unknown";
	responseTime?: number;
	lastCheck?: string;
	message?: string;
}

interface SystemHealthReport {
	overallStatus: "healthy" | "degraded" | "critical";
	timestamp: string;
	services: ServiceHealth[];
}

export default function AdminDashboard() {
	const {
		data: dashboardData,
		isLoading: dashboardLoading,
		isFetching: dashboardFetching,
		isError: dashboardError,
		refetch: refetchDashboard,
	} = useQuery<DashboardStats>({
		queryKey: ["/api/admin/dashboard"],
		staleTime: 30000,
	});

	const {
		data: systemHealth,
		isLoading: systemHealthLoading,
		isFetching: systemHealthFetching,
		isError: systemHealthError,
		refetch: refetchSystemHealth,
	} = useQuery<SystemHealthReport>({
		queryKey: ["/api/admin/system-health"],
		staleTime: 30000,
	});

	const {
		data: kycResponse,
		isLoading: kycLoading,
		isFetching: kycFetching,
		isError: kycError,
		refetch: refetchKyc,
	} = useQuery<{
		success: boolean;
		data: KycStats;
	}>({
		queryKey: ["/api/admin/kyc/dashboard"],
		staleTime: 30000,
	});
	const kycStats = kycResponse?.data;

	const {
		data: stakeholderResponse,
		isLoading: stakeholderLoading,
		isFetching: stakeholderFetching,
		isError: stakeholderError,
		refetch: refetchStakeholders,
	} = useQuery<{ stats: StakeholderStats }>({
		queryKey: ["/api/admin/stakeholders/stats"],
		staleTime: 30000,
	});
	const stakeholderStats = stakeholderResponse?.stats;

	const {
		data: pendingOrdersData,
		isLoading: ordersLoading,
		isFetching: ordersFetching,
		isError: ordersError,
		refetch: refetchPendingOrders,
	} = useQuery<PendingOrdersCount>({
		queryKey: ["/api/admin/pending-orders/count"],
		staleTime: 30000,
	});

	// Data Sufficiency & Filing Quality Assurance Telemetry (FASP-AI v1.0 & SEBI IA)
	const {
		data: sufficiencyResponse,
		isFetching: sufficiencyFetching,
		isError: sufficiencyError,
		refetch: refetchSufficiency,
	} = useQuery<{
		success: boolean;
		data: {
			totalStocks: number;
			healthyCount: number;
			staleWarningCount: number;
			criticalInsufficientCount: number;
			overallSufficiencyPercent: number;
			coveragePct: {
				financials: number;
				ratios: number;
				derivedMetrics: number;
				technicals: number;
				consensus: number;
			};
			activeAlerts: Array<{
				id: string;
				severity: "CRITICAL" | "WARNING" | "INFO";
				title: string;
				message: string;
				affectedCount: number;
				actionRecommendation: string;
			}>;
			lastAuditedAt: string;
			engineVersion: string;
			telemetryDegraded?: boolean;
			domains?: Array<{
				domain: string;
				code: string;
				totalRecords: number;
				healthyCount: number;
				staleWarningCount: number;
				criticalCount: number;
				sufficiencyPercent: number;
				freshnessThreshold: string;
				subdomains: Array<{
					name: string;
					totalRecords: number;
					healthyCount: number;
					staleWarningCount: number;
					criticalCount: number;
					sufficiencyPercent: number;
					freshnessScore: number;
					keyChecks: string[];
				}>;
			}>;
		};
	}>({
		queryKey: ["/api/admin/data-sufficiency/status"],
		staleTime: 60000,
	});
	const sufficiencyStats = sufficiencyResponse?.data;
	const queryClient = useQueryClient();
	const [enrichmentTriggering, setEnrichmentTriggering] = useState(false);
	const [isRefreshingAll, setIsRefreshingAll] = useState(false);
	const [showDomainDetails, setShowDomainDetails] = useState(false);
	const [showDeficitsModal, setShowDeficitsModal] = useState(false);
	const [deficitSearch, setDeficitSearch] = useState("");
	const { toast } = useToast();

	const handleRefreshAll = async () => {
		setIsRefreshingAll(true);
		try {
			const forceSufficiencyPromise = apiRequest(
				"GET",
				"/api/admin/data-sufficiency/status?force=true",
			)
				.then((r) => r.json())
				.then((json) => {
					if (json?.success) {
						queryClient.setQueryData(
							["/api/admin/data-sufficiency/status"],
							json,
						);
					}
				})
				.catch(() => refetchSufficiency());

			await Promise.allSettled([
				refetchDashboard(),
				refetchSystemHealth(),
				refetchKyc(),
				refetchStakeholders(),
				refetchPendingOrders(),
				forceSufficiencyPromise,
			]);
		} finally {
			setIsRefreshingAll(false);
		}
	};

	const isAnyRefreshing =
		isRefreshingAll ||
		dashboardFetching ||
		systemHealthFetching ||
		kycFetching ||
		stakeholderFetching ||
		ordersFetching ||
		sufficiencyFetching;

	const failedFeeds = [
		dashboardError ? "Dashboard KPIs" : null,
		systemHealthError ? "Infrastructure Telemetry" : null,
		kycError ? "KYC Stats" : null,
		stakeholderError ? "Stakeholder Stats" : null,
		ordersError ? "Pending Orders" : null,
		sufficiencyError ? "Data Sufficiency" : null,
	].filter(Boolean) as string[];

	const totalSubdomains =
		sufficiencyStats?.domains?.reduce(
			(acc, d) => acc + (d.subdomains?.length || 0),
			0,
		) ?? 0;

	const sortedServices = systemHealth?.services
		? [...systemHealth.services].sort((a, b) => {
				const order: Record<ServiceHealth["status"], number> = {
					down: 0,
					degraded: 1,
					unknown: 2,
					healthy: 3,
				};
				return (order[a.status] ?? 2) - (order[b.status] ?? 2);
			})
		: [];

	const {
		data: deficitStocksResponse,
		isLoading: deficitStocksLoading,
		refetch: refetchDeficitStocks,
	} = useQuery<{
		success: boolean;
		data: Array<{
			symbol: string;
			companyName: string;
			exchange: string;
			sufficiencyScore: number;
			severity: "HEALTHY" | "STALE_WARNING" | "CRITICAL_INSUFFICIENT";
			reasons: string[];
			gaps: {
				hasPrice: boolean;
				hasFinancials: boolean;
				hasRatios: boolean;
				hasTechnicals: boolean;
				isFinancialsStale: boolean;
				isPriceStale: boolean;
			};
		}>;
		pagination?: { total: number; limit: number; offset: number };
	}>({
		queryKey: ["/api/admin/data-sufficiency/stocks", deficitSearch],
		queryFn: async () => {
			const params = new URLSearchParams({ limit: "50" });
			if (deficitSearch.trim()) {
				params.set("search", deficitSearch.trim());
			}
			const res = await apiRequest(
				"GET",
				`/api/admin/data-sufficiency/stocks?${params.toString()}`,
			);
			return res.json();
		},
		enabled: showDeficitsModal,
	});

	const handleTriggerEnrichment = async () => {
		try {
			setEnrichmentTriggering(true);
			const res = await apiRequest(
				"POST",
				"/api/admin/data-sufficiency/trigger-enrichment",
			);
			const json = await res.json();
			if (json.success) {
				// Immediately update React Query cache if backend returned reconciled stats
				if (json.data?.stats) {
					queryClient.setQueryData(
						["/api/admin/data-sufficiency/status"],
						{
							success: true,
							data: json.data.stats,
							meta: json.meta,
						},
					);
				}
				toast({
					title: "Enrichment & Telemetry Reconciled",
					description:
						json.data?.message ||
						"Background financial metrics & ratio enrichment batch started.",
				});
				setTimeout(() => {
					refetchSufficiency();
					refetchDashboard();
					if (showDeficitsModal) {
						refetchDeficitStocks();
					}
				}, 1500);
			}
		} catch (err: any) {
			toast({
				title: "Enrichment Trigger Failed",
				description: err?.message || "Failed to trigger background enrichment.",
				variant: "destructive",
			});
		} finally {
			setEnrichmentTriggering(false);
		}
	};

	const userGrowthData = dashboardData?.userGrowthData || [
		{ name: "Mon", users: 0 },
		{ name: "Tue", users: 0 },
		{ name: "Wed", users: 0 },
		{ name: "Thu", users: 0 },
		{ name: "Fri", users: 0 },
		{ name: "Sat", users: 0 },
		{ name: "Sun", users: 0 },
	];

	const kycDistribution = kycStats
		? [
				{
					name: "Tier 1 (Basic)",
					value: kycStats.tier1Count || 0,
					color: "#3b82f6",
				},
				{
					name: "Tier 2 (Enhanced)",
					value: kycStats.tier2Count || 0,
					color: "#10b981",
				},
				{
					name: "Tier 3 (Accredited)",
					value: kycStats.tier3Count || 0,
					color: "#f59e0b",
				},
			]
		: [];

	const formatNumber = (num: number | undefined) => {
		if (num === undefined) return "0";
		if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
		if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
		return num.toString();
	};

	const formatCurrency = (amount: number | undefined) => {
		if (amount === undefined) return "₹0";
		return new Intl.NumberFormat("en-IN", {
			style: "currency",
			currency: "INR",
			maximumFractionDigits: 0,
		}).format(amount);
	};

	return (
		<div className="space-y-6">
			<div className="flex items-center justify-between">
				<div>
					<h1
						className="text-3xl font-bold text-foreground"
						data-testid="text-dashboard-title"
					>
						Admin Dashboard
					</h1>
					<p className="text-muted-foreground mt-1">
						Real-time platform overview and key metrics
					</p>
				</div>
				<Button
					variant="outline"
					size="sm"
					disabled={isAnyRefreshing}
					onClick={() => void handleRefreshAll()}
					className="border-border text-muted-foreground hover:bg-muted"
					data-testid="btn-refresh-dashboard"
				>
					<RefreshCw
						className={`w-4 h-4 mr-2 ${isAnyRefreshing ? "animate-spin" : ""}`}
					/>
					{isAnyRefreshing ? "Refreshing..." : "Refresh"}
				</Button>
			</div>

			{/* Fail-Closed Telemetry Error Banner */}
			{failedFeeds.length > 0 && (
				<div
					className="p-3 rounded-xl border bg-red-500/10 border-red-500/30 text-red-800 dark:text-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
					role="alert"
				>
					<div className="flex items-center gap-2 text-xs">
						<AlertTriangle className="h-4 w-4 text-red-500 shrink-0" />
						<span>
							Telemetry feed(s) unavailable:{" "}
							<span className="font-semibold">{failedFeeds.join(", ")}</span>.
							Displayed figures may be incomplete.
						</span>
					</div>
					<Button
						size="sm"
						variant="outline"
						className="text-xs border-red-500/40 hover:bg-red-500/10 shrink-0"
						onClick={() => void handleRefreshAll()}
					>
						<RefreshCw className="w-3.5 h-3.5 mr-1.5" />
						Retry All
					</Button>
				</div>
			)}

			{/* Data Insufficiency & Regulatory Warning Banner (FASP-AI v1.0 & SEBI IA) */}
			{sufficiencyStats &&
				(sufficiencyStats.telemetryDegraded ||
					sufficiencyStats.criticalInsufficientCount > 0 ||
					sufficiencyStats.staleWarningCount > 0 ||
					sufficiencyStats.overallSufficiencyPercent < 95) && (
					<div
						className={`p-4 rounded-xl border ${
							sufficiencyStats.telemetryDegraded || sufficiencyStats.criticalInsufficientCount > 0
								? "bg-red-500/10 border-red-500/30 text-red-800 dark:text-red-200"
								: "bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200"
						} flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all shadow-sm`}
					>
						<div className="flex items-start gap-3">
							<div
								className={`p-2 rounded-lg mt-0.5 ${
									sufficiencyStats.telemetryDegraded || sufficiencyStats.criticalInsufficientCount > 0
										? "bg-red-500/20 text-red-400"
										: "bg-amber-500/20 text-amber-400"
								}`}
							>
								<AlertTriangle className="h-5 w-5" />
							</div>
							<div>
								<div className="flex items-center gap-2">
									<h3 className="text-sm font-bold text-foreground">
										{sufficiencyStats.telemetryDegraded
											? "CRITICAL: Database Telemetry Offline"
											: sufficiencyStats.criticalInsufficientCount > 0
												? "CRITICAL: Market Data Insufficiency Alert"
												: "Advisory Notice: Data Staleness & Coverage Gaps"}
									</h3>
									<Badge
										variant={
											sufficiencyStats.telemetryDegraded || sufficiencyStats.criticalInsufficientCount > 0
												? "destructive"
												: "outline"
										}
										className="text-[10px] font-mono"
									>
										{sufficiencyStats.telemetryDegraded
											? "Telemetry Offline"
											: `${sufficiencyStats.overallSufficiencyPercent}% Sufficiency`}
									</Badge>
								</div>
								<p className="text-xs text-muted-foreground mt-1 max-w-2xl leading-relaxed">
									{sufficiencyStats.telemetryDegraded ? (
										<span>
											Database connection is offline or in maintenance. Autonomous AI recommendations, rebalancing, and live proposals are paused for regulatory safety (SEBI IA Reg 17).
										</span>
									) : (
										<>
											{sufficiencyStats.criticalInsufficientCount > 0 ? (
												<span>
													<button
														type="button"
														onClick={() => setShowDeficitsModal(true)}
														className="text-red-600 dark:text-red-400 font-semibold underline underline-offset-2 hover:opacity-80"
													>
														{sufficiencyStats.criticalInsufficientCount} securities
													</button>{" "}
													lack active prices or audited filings (AI recommendations & proposals paused for these {sufficiencyStats.criticalInsufficientCount} securities).
												</span>
											) : null}
											{sufficiencyStats.staleWarningCount > 0 ? (
												<span>
													{" "}
													<button
														type="button"
														onClick={() => setShowDeficitsModal(true)}
														className="text-amber-600 dark:text-amber-400 font-semibold underline underline-offset-2 hover:opacity-80"
													>
														{sufficiencyStats.staleWarningCount} securities
													</button>{" "}
													have valuation ratio deficits or uncalculated Piotroski scores.
												</span>
											) : null}
										</>
									)}
								</p>
								{!sufficiencyStats.telemetryDegraded && (
									<div className="flex flex-wrap items-center gap-2 mt-2 text-[10px] text-muted-foreground">
										<span>Filings: {sufficiencyStats.coveragePct.financials}%</span>
										<span>•</span>
										<span>Ratios: {sufficiencyStats.coveragePct.ratios}%</span>
										<span>•</span>
										<span>Derived Quant: {sufficiencyStats.coveragePct.derivedMetrics}%</span>
										<span>•</span>
										<span>Technicals: {sufficiencyStats.coveragePct.technicals}%</span>
									</div>
								)}
							</div>
						</div>
						<div className="flex flex-wrap items-center gap-2 shrink-0">
							{!sufficiencyStats.telemetryDegraded && (
								<Button
									size="sm"
									variant="outline"
									className="text-xs border-red-500/30 hover:bg-red-500/10"
									onClick={() => setShowDeficitsModal(true)}
								>
									<Search className="w-3.5 h-3.5 mr-1.5" />
									Inspect Deficits
								</Button>
							)}
							<Button
								size="sm"
								variant="outline"
								className="text-xs border-amber-500/40 hover:bg-amber-500/10"
								disabled={enrichmentTriggering}
								onClick={handleTriggerEnrichment}
							>
								<RefreshCw
									className={`w-3.5 h-3.5 mr-1.5 ${
										enrichmentTriggering ? "animate-spin" : ""
									}`}
								/>
								{enrichmentTriggering ? "Triggering..." : "Trigger Enrichment"}
							</Button>
							<Link href="/admin/engine-health">
								<Button
									size="sm"
									variant="ghost"
									className="text-xs text-muted-foreground hover:text-foreground"
								>
									Audit Engine <ArrowRight className="w-3.5 h-3.5 ml-1" />
								</Button>
							</Link>
						</div>
					</div>
				)}

			{/* Multi-Domain Data Freshness & Quality Matrix */}
			{sufficiencyStats?.domains && sufficiencyStats.domains.length > 0 && (
				<Card className="bg-card border-border shadow-sm">
					<CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
						<div>
							<CardTitle className="text-base font-semibold flex flex-wrap items-center gap-2">
								<Database className="h-4 w-4 text-primary" />
								Multi-Domain Data Freshness & Quality Inspection
								<Badge variant="outline" className="text-[10px] font-mono">
									{sufficiencyStats.domains.length} Core Domains • {totalSubdomains} Subdomains
								</Badge>
							</CardTitle>
							<CardDescription className="text-xs mt-1">
								Autonomous inspection of prices, filings, NAVs, YTM yields, and statutory KYC/Risk validity across all financial asset classes
								{sufficiencyStats.lastAuditedAt ? (
									<span className="ml-2 font-mono text-[10px] text-muted-foreground/80">
										• Last audited: {new Date(sufficiencyStats.lastAuditedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short" })} IST
									</span>
								) : null}
							</CardDescription>
						</div>
						<div className="flex items-center gap-2 shrink-0">
							<Button
								variant="outline"
								size="sm"
								disabled={enrichmentTriggering}
								onClick={handleTriggerEnrichment}
								className="text-xs"
							>
								<RefreshCw
									className={`w-3.5 h-3.5 mr-1.5 ${enrichmentTriggering ? "animate-spin" : ""}`}
								/>
								{enrichmentTriggering ? "Syncing..." : "Sync Catalogs"}
							</Button>
							<Button
								variant="ghost"
								size="sm"
								onClick={() => setShowDomainDetails(!showDomainDetails)}
								className="text-xs text-muted-foreground hover:text-foreground shrink-0"
							>
								{showDomainDetails ? "Collapse Subdomains" : "View Subdomains"}
								{showDomainDetails ? (
									<ChevronUp className="w-3.5 h-3.5 ml-1" />
								) : (
									<ChevronDown className="w-3.5 h-3.5 ml-1" />
								)}
							</Button>
						</div>
					</CardHeader>
					<CardContent className="space-y-4">
						<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
							{sufficiencyStats.domains.map((dom) => (
								<div
									key={dom.code}
									className="p-3 rounded-lg border border-border bg-muted/20 hover:bg-muted/30 transition-all flex flex-col justify-between space-y-2"
								>
									<div className="flex items-center justify-between">
										<span className="text-xs font-semibold truncate text-foreground">
											{dom.domain}
										</span>
										<Badge
											variant="outline"
											className={`text-[10px] font-semibold ${
												dom.sufficiencyPercent >= 95
													? "text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10"
													: dom.sufficiencyPercent >= 80
														? "text-amber-600 dark:text-amber-400 border-amber-500/30 bg-amber-500/10"
														: "text-red-600 dark:text-red-400 border-red-500/40 bg-red-500/10"
											}`}
										>
											{dom.sufficiencyPercent}%
										</Badge>
									</div>
									<div className="text-[11px] text-muted-foreground flex justify-between">
										<span>Records: {dom.totalRecords.toLocaleString()}</span>
										<span className="text-[10px] text-muted-foreground/80">{dom.freshnessThreshold}</span>
									</div>
									{showDomainDetails && dom.subdomains && (
										<div className="pt-2 border-t border-border/50 space-y-1">
											{dom.subdomains.map((sub) => (
												<div
													key={sub.name}
													className="flex items-center justify-between text-[10px]"
												>
													<span className="text-muted-foreground truncate max-w-[140px]">
														{sub.name}
													</span>
													<span
														className={`font-mono font-medium ${
															sub.sufficiencyPercent >= 95
																? "text-emerald-600 dark:text-emerald-400"
																: sub.sufficiencyPercent >= 80
																	? "text-amber-600 dark:text-amber-400"
																	: "text-red-600 dark:text-red-400"
														}`}
													>
														{sub.sufficiencyPercent}%
													</span>
												</div>
											))}
										</div>
									)}
								</div>
							))}
						</div>
					</CardContent>
				</Card>
			)}

			{/* Primary Metrics */}
			<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
				{/* Total Users */}
				<Card className="bg-card border-border border-l-4 border-l-blue-500">
					<CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
						<CardTitle className="text-sm font-medium text-muted-foreground">
							Total Users
						</CardTitle>
						<Users className="h-4 w-4 text-blue-400" />
					</CardHeader>
					<CardContent>
						{dashboardLoading ? (
							<Skeleton className="h-8 w-24 bg-muted" />
						) : (
							<>
								<div
									className="text-2xl font-bold text-foreground"
									data-testid="text-total-users"
								>
									{formatNumber(dashboardData?.totalClients)}
								</div>
								<div className="flex items-center gap-1 mt-1">
									{(dashboardData?.clientGrowthPercent || 0) > 0 ? (
										<>
											<TrendingUp className="h-3 w-3 text-green-400" />
											<span className="text-xs text-green-400">
												+{dashboardData?.clientGrowthPercent}% this month
											</span>
										</>
									) : (
										<span className="text-xs text-muted-foreground">
											No change this month
										</span>
									)}
								</div>
							</>
						)}
					</CardContent>
				</Card>

				{/* Active Users */}
				<Card className="bg-card border-border border-l-4 border-l-green-500">
					<CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
						<CardTitle className="text-sm font-medium text-muted-foreground">
							Active Users
						</CardTitle>
						<Activity className="h-4 w-4 text-green-400" />
					</CardHeader>
					<CardContent>
						{dashboardLoading ? (
							<Skeleton className="h-8 w-24 bg-muted" />
						) : (
							<>
								<div
									className="text-2xl font-bold text-foreground"
									data-testid="text-active-users"
								>
									{formatNumber(dashboardData?.activeClients)}
								</div>
								<p className="text-xs text-muted-foreground mt-1">
									{dashboardData?.loginsToday || 0} logins today
								</p>
							</>
						)}
					</CardContent>
				</Card>

				{/* Business Clients */}
				<Card className="bg-card border-border border-l-4 border-l-purple-500">
					<CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
						<CardTitle className="text-sm font-medium text-muted-foreground">
							Business Clients
						</CardTitle>
						<Building2 className="h-4 w-4 text-purple-400" />
					</CardHeader>
					<CardContent>
						{dashboardLoading ? (
							<Skeleton className="h-8 w-24 bg-muted" />
						) : (
							<>
								<div
									className="text-2xl font-bold text-foreground"
									data-testid="text-business-clients"
								>
									{formatNumber(dashboardData?.userStats?.businessClients)}
								</div>
								<p className="text-xs text-purple-400 mt-1">
									Corporate accounts
								</p>
							</>
						)}
					</CardContent>
				</Card>

				{/* Platform Revenue */}
				<Card className="bg-card border-border border-l-4 border-l-amber-500">
					<CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
						<CardTitle className="text-sm font-medium text-muted-foreground">
							Platform Revenue
						</CardTitle>
						<DollarSign className="h-4 w-4 text-amber-400" />
					</CardHeader>
					<CardContent>
						{dashboardLoading ? (
							<Skeleton className="h-8 w-24 bg-muted" />
						) : (
							<>
								<div
									className="text-2xl font-bold text-foreground"
									data-testid="text-revenue"
								>
									{formatCurrency(dashboardData?.platformInsights?.revenue)}
								</div>
								<p className="text-xs text-amber-400 mt-1">Monthly revenue</p>
							</>
						)}
					</CardContent>
				</Card>
			</div>

			{/* Quick Actions Panel */}
			<Card className="bg-card border-border border-t-4 border-t-blue-500/40">
				<CardHeader>
					<CardTitle className="text-foreground flex items-center gap-2">
						<Clock className="w-5 h-5 text-blue-400" />
						Quick Actions
					</CardTitle>
					<CardDescription className="text-muted-foreground">
						Items requiring immediate attention
					</CardDescription>
				</CardHeader>
				<CardContent>
					<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
						<Link href="/admin/kyc-compliance">
							<div
								className="bg-orange-50 dark:bg-orange-950/20 rounded-lg p-4 hover:bg-orange-100 dark:hover:bg-orange-950/40 transition-colors cursor-pointer border border-orange-200 dark:border-orange-900"
								data-testid="link-pending-kyc"
							>
								<div className="flex items-center justify-between mb-2">
									<FileCheck className="w-8 h-8 text-orange-500" />
									{kycLoading ? (
										<Skeleton className="h-8 w-12 bg-muted" />
									) : (
										<span className="text-2xl font-bold text-orange-500">
											{kycStats?.pendingKyc || 0}
										</span>
									)}
								</div>
								<p className="text-sm font-medium text-foreground">
									Pending KYC Reviews
								</p>
								<div className="flex items-center gap-1 mt-2 text-xs text-orange-500 font-medium">
									Review Now <ArrowRight className="w-3 h-3" />
								</div>
							</div>
						</Link>

						<Link href="/admin/approval-queue">
							<div
								className="bg-red-50 dark:bg-red-950/20 rounded-lg p-4 hover:bg-red-100 dark:hover:bg-red-950/40 transition-colors cursor-pointer border border-red-200 dark:border-red-900"
								data-testid="link-compliance-alerts"
							>
								<div className="flex items-center justify-between mb-2">
									<AlertTriangle className="w-8 h-8 text-red-500" />
									{kycLoading ? (
										<Skeleton className="h-8 w-12 bg-muted" />
									) : (
										<span className="text-2xl font-bold text-red-500">
											{kycStats?.activeAlerts || 0}
										</span>
									)}
								</div>
								<p className="text-sm font-medium text-foreground">Active Alerts</p>
								<div className="flex items-center gap-1 mt-2 text-xs text-red-500 font-medium">
									View Alerts <ArrowRight className="w-3 h-3" />
								</div>
							</div>
						</Link>

						<Link href="/admin/stakeholders">
							<div
								className="bg-green-50 dark:bg-green-950/20 rounded-lg p-4 hover:bg-green-100 dark:hover:bg-green-950/40 transition-colors cursor-pointer border border-green-200 dark:border-green-900"
								data-testid="link-new-registrations"
							>
								<div className="flex items-center justify-between mb-2">
									<UserPlus className="w-8 h-8 text-green-500" />
									{dashboardLoading ? (
										<Skeleton className="h-8 w-12 bg-muted" />
									) : (
										<span className="text-2xl font-bold text-green-500">
											{dashboardData?.newClientsToday || 0}
										</span>
									)}
								</div>
								<p className="text-sm font-medium text-foreground">
									New Registrations Today
								</p>
								<div className="flex items-center gap-1 mt-2 text-xs text-green-500 font-medium">
									View Users <ArrowRight className="w-3 h-3" />
								</div>
							</div>
						</Link>

						<Link href="/admin/unlisted/orders">
							<div
								className="bg-blue-50 dark:bg-blue-950/20 rounded-lg p-4 hover:bg-blue-100 dark:hover:bg-blue-950/40 transition-colors cursor-pointer border border-blue-200 dark:border-blue-900"
								data-testid="link-pending-orders"
							>
								<div className="flex items-center justify-between mb-2">
									<Briefcase className="w-8 h-8 text-blue-500" />
									{ordersLoading ? (
										<Skeleton className="h-8 w-12 bg-muted" />
									) : (
										<span className="text-2xl font-bold text-blue-500">
											{pendingOrdersData?.total || 0}
										</span>
									)}
								</div>
								<p className="text-sm font-medium text-foreground">Pending Orders</p>
								<p className="text-[11px] text-muted-foreground mt-0.5">
									Unlisted: {pendingOrdersData?.unlistedPending || 0} • Bonds: {pendingOrdersData?.bondPending || 0}
								</p>
								<div className="flex items-center gap-1 mt-2 text-xs text-blue-500 font-medium">
									Manage Orders <ArrowRight className="w-3 h-3" />
								</div>
							</div>
						</Link>
					</div>
				</CardContent>
			</Card>

			{/* Charts Row */}
			<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
				{/* User Growth Chart */}
				<Card className="bg-card border-border">
					<CardHeader>
						<CardTitle className="text-foreground">
							User Growth (Last 7 Days)
						</CardTitle>
						<CardDescription className="text-muted-foreground">
							Daily new user registrations
						</CardDescription>
					</CardHeader>
					<CardContent>
						<div className="h-[250px]">
							<ResponsiveContainer width="100%" height="100%">
								<AreaChart data={userGrowthData}>
									<defs>
										<linearGradient id="colorUsers" x1="0" y1="0" x2="0" y2="1">
											<stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
											<stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
										</linearGradient>
									</defs>
									<CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
									<XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" fontSize={12} />
									<YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} />
									<Tooltip
										contentStyle={{
											backgroundColor: "hsl(var(--popover))",
											border: "1px solid hsl(var(--border))",
											borderRadius: "8px",
											color: "hsl(var(--popover-foreground))",
										}}
										labelStyle={{ color: "hsl(var(--popover-foreground))" }}
									/>
									<Area
										type="monotone"
										dataKey="users"
										stroke="#3b82f6"
										fillOpacity={1}
										fill="url(#colorUsers)"
									/>
								</AreaChart>
							</ResponsiveContainer>
						</div>
					</CardContent>
				</Card>

				{/* KYC Distribution */}
				<Card className="bg-card border-border">
					<CardHeader>
						<CardTitle className="text-foreground">
							KYC Tier Distribution
						</CardTitle>
						<CardDescription className="text-muted-foreground">
							Users by verification level
						</CardDescription>
					</CardHeader>
					<CardContent>
						<div className="h-[250px] flex items-center">
							{kycLoading ? (
								<div className="flex-1 flex items-center justify-center">
									<Skeleton className="h-40 w-40 rounded-full bg-muted" />
								</div>
							) : kycDistribution.some((d) => d.value > 0) ? (
								<div className="flex items-center w-full">
									<div className="flex-1">
										<ResponsiveContainer width="100%" height={200}>
											<PieChart>
												<Pie
													data={kycDistribution}
													cx="50%"
													cy="50%"
													innerRadius={50}
													outerRadius={80}
													paddingAngle={5}
													dataKey="value"
												>
													{kycDistribution.map((entry, index) => (
														<Cell key={`cell-${index}`} fill={entry.color} />
													))}
												</Pie>
												<Tooltip
													contentStyle={{
														backgroundColor: "hsl(var(--popover))",
														border: "1px solid hsl(var(--border))",
														borderRadius: "8px",
														color: "hsl(var(--popover-foreground))",
													}}
													itemStyle={{ color: "hsl(var(--popover-foreground))" }}
												/>
											</PieChart>
										</ResponsiveContainer>
									</div>
									<div className="flex-1 space-y-3">
										{kycDistribution.map((item, index) => (
											<div key={index} className="flex items-center gap-3">
												<div
													className="w-3 h-3 rounded-full"
													style={{ backgroundColor: item.color }}
												/>
												<div className="flex-1">
													<p className="text-sm text-muted-foreground">
														{item.name}
													</p>
													<p className="text-lg font-bold text-foreground">
														{item.value}
													</p>
												</div>
											</div>
										))}
									</div>
								</div>
							) : (
								<div className="flex-1 flex items-center justify-center text-muted-foreground">
									No KYC data available
								</div>
							)}
						</div>
					</CardContent>
				</Card>
			</div>

			{/* Stakeholder Overview */}
			<Card className="bg-card border-border">
				<CardHeader>
					<div className="flex items-center justify-between">
						<div>
							<CardTitle className="text-foreground">
								Stakeholder Overview
							</CardTitle>
							<CardDescription className="text-muted-foreground">
								CA Partners, Channel Partners, and Suppliers network status
							</CardDescription>
						</div>
						<Link href="/admin/stakeholders">
							<Button
								variant="outline"
								size="sm"
								className="border-border text-muted-foreground"
								data-testid="btn-view-stakeholders"
							>
								View All <ArrowRight className="w-4 h-4 ml-2" />
							</Button>
						</Link>
					</div>
				</CardHeader>
				<CardContent>
					<div className="grid grid-cols-1 md:grid-cols-3 gap-6">
						<div className="bg-muted/50 rounded-lg p-4">
							<div className="flex items-center gap-3 mb-3">
								<div className="w-10 h-10 bg-blue-500/20 rounded-lg flex items-center justify-center">
									<Building2 className="w-5 h-5 text-blue-400" />
								</div>
								<div>
									<div className="flex items-center gap-2">
										<p className="text-muted-foreground text-sm font-medium">CA Partners</p>
										<Badge variant="outline" className="text-[10px] py-0 px-1 border-blue-500/30 text-blue-400">
											Chartered Accountants
										</Badge>
									</div>
									{stakeholderLoading ? (
										<Skeleton className="h-6 w-16 bg-muted" />
									) : (
										<p className="text-xl font-bold text-foreground">
											{stakeholderStats?.totalPartners || 0}
										</p>
									)}
								</div>
							</div>
							<div className="flex items-center gap-2">
								<Badge
									variant="outline"
									className="bg-green-500/10 text-green-400 border-green-500/30"
								>
									<CheckCircle className="w-3 h-3 mr-1" />
									{stakeholderStats?.activePartners || 0} Active
								</Badge>
							</div>
						</div>

						<div className="bg-muted/50 rounded-lg p-4">
							<div className="flex items-center gap-3 mb-3">
								<div className="w-10 h-10 bg-green-500/20 rounded-lg flex items-center justify-center">
									<Users className="w-5 h-5 text-green-400" />
								</div>
								<div>
									<div className="flex items-center gap-2">
										<p className="text-muted-foreground text-sm font-medium">Partners</p>
										<Badge variant="outline" className="text-[10px] py-0 px-1 border-green-500/30 text-green-400">
											Distributors / Channels
										</Badge>
									</div>
									{stakeholderLoading ? (
										<Skeleton className="h-6 w-16 bg-muted" />
									) : (
										<p className="text-xl font-bold text-foreground">
											{stakeholderStats?.totalAgents || 0}
										</p>
									)}
								</div>
							</div>
							<div className="flex items-center gap-2">
								<Badge
									variant="outline"
									className="bg-green-500/10 text-green-400 border-green-500/30"
								>
									<CheckCircle className="w-3 h-3 mr-1" />
									{stakeholderStats?.activeAgents || 0} Active
								</Badge>
							</div>
						</div>

						<div className="bg-muted/50 rounded-lg p-4">
							<div className="flex items-center gap-3 mb-3">
								<div className="w-10 h-10 bg-purple-500/20 rounded-lg flex items-center justify-center">
									<Briefcase className="w-5 h-5 text-purple-400" />
								</div>
								<div>
									<div className="flex items-center gap-2">
										<p className="text-muted-foreground text-sm font-medium">Suppliers</p>
										<Badge variant="outline" className="text-[10px] py-0 px-1 border-purple-500/30 text-purple-400">
											Issuers / Providers
										</Badge>
									</div>
									{stakeholderLoading ? (
										<Skeleton className="h-6 w-16 bg-muted" />
									) : (
										<p className="text-xl font-bold text-foreground">
											{stakeholderStats?.totalSuppliers || 0}
										</p>
									)}
								</div>
							</div>
							<div className="flex items-center gap-2">
								<Badge
									variant="outline"
									className="bg-green-500/10 text-green-400 border-green-500/30"
								>
									<CheckCircle className="w-3 h-3 mr-1" />
									{stakeholderStats?.activeSuppliers || 0} Active
								</Badge>
							</div>
						</div>
					</div>
				</CardContent>
			</Card>

			{/* Live System & Infrastructure Telemetry */}
			<Card className="bg-card border-border">
				<CardHeader className="flex flex-row items-center justify-between pb-3">
					<div>
						<CardTitle className="text-foreground flex items-center gap-2">
							<ShieldCheck
								className={`w-5 h-5 ${
									systemHealth?.overallStatus === "critical"
										? "text-red-500"
										: systemHealth?.overallStatus === "degraded"
											? "text-amber-500"
											: "text-green-500"
								}`}
							/>
							Live Infrastructure Telemetry
							<Badge
								variant={
									systemHealth?.overallStatus === "critical"
										? "destructive"
										: "outline"
								}
								className={`text-[10px] font-mono ml-2 ${
									systemHealth?.overallStatus === "healthy"
										? "text-green-500 border-green-500/30"
										: systemHealth?.overallStatus === "degraded"
											? "text-amber-500 border-amber-500/30"
											: ""
								}`}
							>
								{systemHealth?.overallStatus
									? systemHealth.overallStatus.toUpperCase()
									: "CHECKING"}
							</Badge>
						</CardTitle>
						<CardDescription className="text-muted-foreground text-xs mt-1">
							Live telemetry across database, payment rails, AI services, and background workers
						</CardDescription>
					</div>
					<Link href="/admin/system-health">
						<Button
							variant="ghost"
							size="sm"
							className="text-xs text-muted-foreground hover:text-foreground"
						>
							Detailed Metrics <ArrowRight className="w-3.5 h-3.5 ml-1" />
						</Button>
					</Link>
				</CardHeader>
				<CardContent>
					<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
						{systemHealthLoading ? (
							Array.from({ length: 4 }).map((_, i) => (
								<div key={i} className="bg-muted/50 rounded-lg p-4 space-y-2">
									<Skeleton className="h-4 w-24 bg-muted" />
									<Skeleton className="h-6 w-32 bg-muted" />
								</div>
							))
						) : sortedServices.length > 0 ? (
							sortedServices.slice(0, 8).map((service) => (
								<div key={service.name} className="bg-muted/50 rounded-lg p-4">
									<div className="flex items-center justify-between mb-2">
										<span className="text-xs font-semibold text-foreground truncate max-w-[140px]">
											{service.name}
										</span>
										<div className="flex items-center gap-1.5">
											<div
												className={`w-2 h-2 rounded-full ${
													service.status === "healthy"
														? "bg-green-500 animate-pulse"
														: service.status === "degraded"
															? "bg-amber-500"
															: "bg-red-500"
												}`}
											/>
											<span
												className={`text-[10px] capitalize font-medium ${
													service.status === "healthy"
														? "text-green-500"
														: service.status === "degraded"
															? "text-amber-500"
															: "text-red-500"
												}`}
											>
												{service.status}
											</span>
										</div>
									</div>
									<p className="text-xs text-muted-foreground truncate">
										{service.message || "Responding"}
									</p>
									{service.responseTime !== undefined && (
										<p className="text-[10px] font-mono text-muted-foreground/80 mt-1">
											Latency: {service.responseTime}ms
										</p>
									)}
								</div>
							))
						) : (
							<div className="col-span-4 text-center py-4 text-sm text-muted-foreground">
								Infrastructure telemetry initializing...
							</div>
						)}
					</div>
				</CardContent>
			</Card>

			{/* KYC Activity Today */}
			<Card className="bg-card border-border">
				<CardHeader>
					<CardTitle className="text-foreground">KYC Activity Today</CardTitle>
					<CardDescription className="text-muted-foreground">
						Approvals and rejections
					</CardDescription>
				</CardHeader>
				<CardContent>
					<div className="grid grid-cols-1 md:grid-cols-3 gap-6">
						<div className="flex items-center gap-4">
							<div className="w-12 h-12 bg-green-500/20 rounded-full flex items-center justify-center">
								<CheckCircle className="w-6 h-6 text-green-400" />
							</div>
							<div>
								<p className="text-muted-foreground text-sm">Approved Today</p>
								{kycLoading ? (
									<Skeleton className="h-8 w-16 bg-muted" />
								) : (
									<p className="text-2xl font-bold text-green-400">
										{kycStats?.approvedToday || 0}
									</p>
								)}
							</div>
						</div>

						<div className="flex items-center gap-4">
							<div className="w-12 h-12 bg-red-500/20 rounded-full flex items-center justify-center">
								<XCircle className="w-6 h-6 text-red-400" />
							</div>
							<div>
								<p className="text-muted-foreground text-sm">Rejected Today</p>
								{kycLoading ? (
									<Skeleton className="h-8 w-16 bg-muted" />
								) : (
									<p className="text-2xl font-bold text-red-400">
										{kycStats?.rejectedToday || 0}
									</p>
								)}
							</div>
						</div>

						<div className="flex items-center gap-4">
							<div className="w-12 h-12 bg-orange-500/20 rounded-full flex items-center justify-center">
								<Clock className="w-6 h-6 text-orange-400" />
							</div>
							<div>
								<p className="text-muted-foreground text-sm">
									Pending Documents
								</p>
								{kycLoading ? (
									<Skeleton className="h-8 w-16 bg-muted" />
								) : (
									<p className="text-2xl font-bold text-orange-400">
										{kycStats?.pendingDocuments || 0}
									</p>
								)}
							</div>
						</div>
					</div>
				</CardContent>
			</Card>

			<Dialog open={showDeficitsModal} onOpenChange={setShowDeficitsModal}>
				<DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<AlertTriangle className="h-5 w-5 text-amber-500" />
							Flagged Market Data Deficits ({deficitStocksResponse?.pagination?.total ?? deficitStocksResponse?.data?.length ?? 0})
						</DialogTitle>
						<DialogDescription>
							Securities with missing active quotes, audited financial filings, or fundamental ratios. Autonomous AI advisory & proposals are paused on CRITICAL securities per SEBI IA Reg 17.
						</DialogDescription>
					</DialogHeader>

					<div className="flex items-center gap-2 py-2">
						<div className="relative flex-1">
							<Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
							<Input
								value={deficitSearch}
								onChange={(e) => setDeficitSearch(e.target.value)}
								placeholder="Filter by symbol, company name, or ISIN..."
								className="pl-9 h-9 text-xs"
							/>
						</div>
						<Button
							size="sm"
							variant="outline"
							onClick={() => refetchDeficitStocks()}
							className="text-xs"
						>
							<RefreshCw className="h-3.5 w-3.5 mr-1.5" />
							Refresh
						</Button>
					</div>

					<div className="flex-1 overflow-y-auto border border-border rounded-lg divide-y divide-border">
						{deficitStocksLoading ? (
							<div className="p-4 space-y-2">
								<Skeleton className="h-10 w-full" />
								<Skeleton className="h-10 w-full" />
								<Skeleton className="h-10 w-full" />
							</div>
						) : !deficitStocksResponse?.data?.length ? (
							<div className="p-8 text-center text-sm text-muted-foreground">
								No securities currently flagged with data insufficiency.
							</div>
						) : (
							deficitStocksResponse.data.map((stock) => (
								<div
									key={`${stock.exchange}-${stock.symbol}`}
									className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-muted/30"
								>
									<div>
										<div className="flex items-center gap-2">
											<span className="font-mono font-semibold text-xs text-foreground">
												{stock.symbol}
											</span>
											<Badge variant="outline" className="text-[10px]">
												{stock.exchange}
											</Badge>
											<Badge
												variant="outline"
												className={`text-[10px] ${
													stock.severity === "CRITICAL_INSUFFICIENT"
														? "text-red-600 dark:text-red-400 border-red-500/40 bg-red-500/10"
														: "text-amber-600 dark:text-amber-400 border-amber-500/40 bg-amber-500/10"
												}`}
											>
												{stock.sufficiencyScore}/100 •{" "}
												{stock.severity === "CRITICAL_INSUFFICIENT" ? "CRITICAL" : "WARNING"}
											</Badge>
										</div>
										<p className="text-xs text-muted-foreground truncate max-w-md mt-0.5">
											{stock.companyName}
										</p>
									</div>
									<div className="flex flex-wrap items-center gap-1">
										{!stock.gaps.hasPrice && (
											<Badge variant="outline" className="text-[10px] text-red-600 dark:text-red-400 border-red-500/30">
												Missing Price
											</Badge>
										)}
										{!stock.gaps.hasFinancials && (
											<Badge variant="outline" className="text-[10px] text-red-600 dark:text-red-400 border-red-500/30">
												Missing Filings
											</Badge>
										)}
										{!stock.gaps.hasRatios && (
											<Badge variant="outline" className="text-[10px] text-amber-600 dark:text-amber-400 border-amber-500/30">
												Missing Ratios
											</Badge>
										)}
										{!stock.gaps.hasTechnicals && (
											<Badge variant="outline" className="text-[10px] text-amber-600 dark:text-amber-400 border-amber-500/30">
												No Technicals
											</Badge>
										)}
									</div>
								</div>
							))
						)}
					</div>

					<DialogFooter className="flex sm:justify-between items-center gap-2 pt-2">
						<Link href="/admin/instrument-lifecycle">
							<Button
								size="sm"
								variant="ghost"
								className="text-xs"
								onClick={() => setShowDeficitsModal(false)}
							>
								<GitBranch className="w-3.5 h-3.5 mr-1.5" />
								Lifecycle Governance Console
							</Button>
						</Link>
						<div className="flex items-center gap-2">
							<Button
								size="sm"
								variant="outline"
								disabled={enrichmentTriggering}
								onClick={handleTriggerEnrichment}
								className="text-xs"
							>
								<RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${enrichmentTriggering ? "animate-spin" : ""}`} />
								Reconcile & Enrich
							</Button>
							<Button size="sm" onClick={() => setShowDeficitsModal(false)} className="text-xs">
								Close
							</Button>
						</div>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}
