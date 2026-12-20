import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import {
	Activity,
	RefreshCw,
	CheckCircle2,
	XCircle,
	AlertTriangle,
	Zap,
	Clock,
	Server,
	BarChart3,
	TestTube,
	ExternalLink,
	Database,
	FileSpreadsheet,
} from "lucide-react";
import { Link } from "wouter";
import { LoadingState } from "@/components/LoadingState";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest, authedFetch } from "@/lib/queryClient";
import { getMarketAwareRefetchInterval } from "@/lib/market-hours";

interface ProviderHealth {
	name: string;
	isAvailable: boolean;
	isHealthy: boolean;
	successCount: number;
	failureCount: number;
	totalCalls: number;
	successRate: number;
	avgLatencyMs: number;
	lastSuccess: string | null;
	lastFailure: string | null;
	lastError: string | null;
	consecutiveFailures: number;
	rateLimitHits: number;
	registeredAt: string;
}

interface HealthResponse {
	success: boolean;
	providers: ProviderHealth[];
	fallbacksTriggered: number;
	totalRequests: number;
	primaryProvider: string;
}

interface UsageResponse {
	success: boolean;
	usage: {
		upstox?: { configured: boolean; tier: string };
		googleWorkspaceSheets?: {
			engineVersion: string;
			sheetConfigured: boolean;
			sheetIdMasked: string | null;
			authMode: string;
			cachedQuotes: number;
			cachedScreenerRows: number;
			cachedGlobalQuotes: number;
			cachedBenchmarkHistoryPoints: number;
			fxPairsLoaded: number;
			lastFetchedAt: string | null;
			secondaryTabsDisabledUntil: string | null;
		};
		indianApi?: { configured: boolean; tier: string };
		fmp: { dailyCalls: number; maxDaily: number; remaining: number };
		alphaVantage: {
			dailyCalls: number;
			maxDaily: number;
			minuteCalls: number;
			maxPerMinute: number;
			remaining: number;
		};
	};
}

/**
 * Purpose: Map registered backend provider identifiers to explicit 5-tier architecture badges.
 * Inputs: providerName string from DataProviderRegistry.
 * Outputs: Tier label, role description, and Tailwind badge styling.
 * Edge cases: Falls back gracefully for future/custom registered providers.
 */
function getProviderTierMeta(providerName: string): {
	tier: string;
	label: string;
	className: string;
} {
	const key = providerName.toUpperCase();
	if (key.includes("UPSTOX")) {
		return {
			tier: "Tier 0",
			label: "Licensed NSE/BSE Live",
			className:
				"bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300",
		};
	}
	if (key.includes("GOOGLESHEETS") || key.includes("GOOGLEWORKSPACESHEETS") || key.includes("GOOGLE")) {
		return {
			tier: "Tier 1",
			label: "Workspace =GOOGLEFINANCE v2.0",
			className:
				"bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950 dark:text-blue-300",
		};
	}
	if (key.includes("INDIAN")) {
		return {
			tier: "Tier 2",
			label: "Indian Fundamentals",
			className:
				"bg-violet-100 text-violet-800 border-violet-300 dark:bg-violet-950 dark:text-violet-300",
		};
	}
	if (key.includes("FMP")) {
		return {
			tier: "Tier 3",
			label: "Global Fundamentals",
			className:
				"bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300",
		};
	}
	if (key.includes("ALPHA")) {
		return {
			tier: "Tier 4",
			label: "Last-Resort Fallback",
			className:
				"bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300",
		};
	}
	return {
		tier: "Auxiliary",
		label: "Secondary Provider",
		className: "bg-muted text-muted-foreground",
	};
}

/**
 * Purpose: Format test company market cap in INR Crores for NSE/BSE symbols and USD Billions for global symbols.
 * Inputs: symbol (ticker), marketCap (numeric raw market cap).
 * Outputs: Human-readable formatted market cap string.
 * Edge cases: Returns "N/A" for missing or non-positive market cap.
 */
function formatTestMarketCap(symbol: string, marketCap: number): string {
	if (!marketCap || marketCap <= 0) return "N/A";
	const upper = symbol.toUpperCase();
	if (upper.endsWith(".NS") || upper.endsWith(".BO")) {
		return `₹${(marketCap / 1e7).toLocaleString("en-IN", { maximumFractionDigits: 0 })} Cr`;
	}
	return `$${(marketCap / 1e9).toFixed(1)}B`;
}

interface TestResponse {
	success: boolean;
	test: {
		symbol: string;
		provider: string;
		latencyMs: number;
		hasData: boolean;
		data: { companyName: string; sector: string; marketCap: number } | null;
	};
}

function formatTime(iso: string | null): string {
	if (!iso) return "Never";
	const d = new Date(iso);
	const now = Date.now();
	const diff = now - d.getTime();
	if (diff < 60000) return `${Math.round(diff / 1000)}s ago`;
	if (diff < 3600000) return `${Math.round(diff / 60000)}m ago`;
	if (diff < 86400000) return `${Math.round(diff / 3600000)}h ago`;
	return d.toLocaleDateString();
}

function StatusBadge({
	isHealthy,
	isAvailable,
}: { isHealthy: boolean; isAvailable: boolean }) {
	if (!isAvailable)
		return (
			<Badge
				variant="outline"
				className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
			>
				Unavailable
			</Badge>
		);
	if (isHealthy)
		return (
			<Badge className="bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300">
				Healthy
			</Badge>
		);
	return <Badge variant="destructive">Unhealthy</Badge>;
}

export default function AdminDataProviders() {
	const { toast } = useToast();
	const [testSymbol, setTestSymbol] = useState("RELIANCE.NS");

	const {
		data: healthData,
		isLoading: healthLoading,
		refetch: refetchHealth,
	} = useQuery<HealthResponse>({
		queryKey: ["/api/admin/data-providers/health"],
		refetchInterval: getMarketAwareRefetchInterval(30_000, 180_000, "nse"),
	});

	const {
		data: usageData,
		isLoading: usageLoading,
		refetch: refetchUsage,
	} = useQuery<UsageResponse>({
		queryKey: ["/api/admin/data-providers/usage"],
		refetchInterval: getMarketAwareRefetchInterval(30_000, 180_000, "nse"),
	});

	const syncGoldenPricesMutation = useMutation({
		mutationFn: async () => {
			const res = await authedFetch(
				"/api/google-workspace/sheets/sync-golden-prices",
				{ method: "POST" },
			);
			if (!res.ok) {
				const err = await res.json().catch(() => ({}));
				throw new Error(
					(err as { error?: string; message?: string }).error ||
						(err as { message?: string }).message ||
						`HTTP ${res.status}`,
				);
			}
			return res.json();
		},
		onSuccess: (data: { data?: { upserted?: number; syncedCount?: number } }) => {
			const count = data?.data?.upserted ?? data?.data?.syncedCount ?? 0;
			toast({
				title: "Golden Prices Synced",
				description: `Synced ${count} rows from Google Workspace Finance feed.`,
			});
			refetchUsage();
		},
		onError: (err: Error) => {
			toast({
				title: "Sync Failed",
				description: err.message,
				variant: "destructive",
			});
		},
	});

	const resetMutation = useMutation({
		mutationFn: async (providerName?: string) => {
			return apiRequest("POST", "/api/admin/data-providers/reset-metrics", {
				providerName,
			});
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: ["/api/admin/data-providers/health"],
			});
			toast({
				title: "Metrics Reset",
				description: "Provider metrics have been reset.",
			});
		},
	});

	const testMutation = useMutation({
		mutationFn: async (symbol: string) => {
			const res = await authedFetch(
				`/api/admin/data-providers/test/registry?symbol=${encodeURIComponent(symbol)}`,
			);
			return res.json() as Promise<TestResponse>;
		},
		onSuccess: (data) => {
			if (data.test?.hasData) {
				toast({
					title: "Test Passed",
					description: `${data.test.provider}: ${data.test.data?.companyName} (${data.test.latencyMs}ms)`,
				});
			} else {
				toast({
					title: "No Data",
					description: "No data returned from any provider",
					variant: "destructive",
				});
			}
			refetchHealth();
		},
	});

	const providers = healthData?.providers || [];
	const upstoxUsage = usageData?.usage?.upstox;
	const gsUsage = usageData?.usage?.googleWorkspaceSheets;
	const indianApiUsage = usageData?.usage?.indianApi;
	const fmpUsage = usageData?.usage?.fmp;
	const avUsage = usageData?.usage?.alphaVantage;

	if (healthLoading)
		return <LoadingState message="Loading provider health..." />;

	return (
		<div className="space-y-6 p-6">
			<div className="flex items-center justify-between">
				<div>
					<h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
						<Server className="h-6 w-6" /> Data Provider Health
					</h1>
					<p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
						Monitor financial data provider status, fallback behavior, and API
						usage
					</p>
				</div>
				<div className="flex gap-2">
					<Button
						variant="outline"
						size="sm"
						onClick={() => {
							refetchHealth();
							refetchUsage();
						}}
					>
						<RefreshCw className="h-4 w-4 mr-1" /> Refresh
					</Button>
					<Button
						variant="outline"
						size="sm"
						onClick={() => resetMutation.mutate(undefined)}
						disabled={resetMutation.isPending}
					>
						Reset All Metrics
					</Button>
				</div>
			</div>

			<div className="grid grid-cols-1 md:grid-cols-4 gap-4">
				<Card>
					<CardContent className="pt-6">
						<div className="flex items-center justify-between">
							<div>
								<p className="text-sm text-gray-500 dark:text-gray-400">
									Total Requests
								</p>
								<p className="text-2xl font-bold">
									{healthData?.totalRequests || 0}
								</p>
							</div>
							<BarChart3 className="h-8 w-8 text-blue-500" />
						</div>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="pt-6">
						<div className="flex items-center justify-between">
							<div>
								<p className="text-sm text-gray-500 dark:text-gray-400">
									Fallbacks Triggered
								</p>
								<p className="text-2xl font-bold">
									{healthData?.fallbacksTriggered || 0}
								</p>
							</div>
							<AlertTriangle className="h-8 w-8 text-yellow-500" />
						</div>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="pt-6">
						<div className="flex items-center justify-between">
							<div>
								<p className="text-sm text-gray-500 dark:text-gray-400">
									Primary Provider
								</p>
								<p className="text-2xl font-bold">
									{healthData?.primaryProvider || "—"}
								</p>
							</div>
							<Zap className="h-8 w-8 text-green-500" />
						</div>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="pt-6">
						<div className="flex items-center justify-between">
							<div>
								<p className="text-sm text-gray-500 dark:text-gray-400">
									Active Providers
								</p>
								<p className="text-2xl font-bold">
									{providers.filter((p) => p.isHealthy).length}/
									{providers.length}
								</p>
							</div>
							<Activity className="h-8 w-8 text-purple-500" />
						</div>
					</CardContent>
				</Card>
			</div>

			<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
				{providers.map((provider) => {
					const tierMeta = getProviderTierMeta(provider.name);
					return (
					<Card
						key={provider.name}
						className={`${!provider.isHealthy ? "border-red-300 dark:border-red-700" : "border-green-200 dark:border-green-800"}`}
					>
						<CardHeader className="pb-3">
							<div className="flex items-center justify-between gap-2 flex-wrap">
								<CardTitle className="text-lg flex items-center gap-2 flex-wrap">
									{provider.isHealthy ? (
										<CheckCircle2 className="h-5 w-5 text-green-500" />
									) : (
										<XCircle className="h-5 w-5 text-red-500" />
									)}
									{provider.name}
									<Badge variant="outline" className={`text-[11px] font-medium ${tierMeta.className}`}>
										{tierMeta.tier}
									</Badge>
								</CardTitle>
								<StatusBadge
									isHealthy={provider.isHealthy}
									isAvailable={provider.isAvailable}
								/>
							</div>
							<CardDescription>
								{tierMeta.label} · Registered {formatTime(provider.registeredAt)}
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-4">
							<div className="grid grid-cols-3 gap-4 text-center">
								<div>
									<p className="text-xs text-gray-500 dark:text-gray-400">
										Success
									</p>
									<p className="text-lg font-semibold text-green-600 dark:text-green-400">
										{provider.successCount}
									</p>
								</div>
								<div>
									<p className="text-xs text-gray-500 dark:text-gray-400">
										Failed
									</p>
									<p className="text-lg font-semibold text-red-600 dark:text-red-400">
										{provider.failureCount}
									</p>
								</div>
								<div>
									<p className="text-xs text-gray-500 dark:text-gray-400">
										Total
									</p>
									<p className="text-lg font-semibold">{provider.totalCalls}</p>
								</div>
							</div>

							<div>
								<div className="flex justify-between text-xs mb-1">
									<span className="text-gray-500 dark:text-gray-400">
										Success Rate
									</span>
									<span className="font-medium">{provider.successRate}%</span>
								</div>
								<Progress value={provider.successRate} className="h-2" />
							</div>

							<div className="grid grid-cols-2 gap-3 text-sm">
								<div className="flex items-center gap-1.5">
									<Clock className="h-3.5 w-3.5 text-gray-400" />
									<span className="text-gray-500 dark:text-gray-400">
										Avg Latency:
									</span>
									<span className="font-medium">{provider.avgLatencyMs}ms</span>
								</div>
								<div className="flex items-center gap-1.5">
									<AlertTriangle className="h-3.5 w-3.5 text-gray-400" />
									<span className="text-gray-500 dark:text-gray-400">
										Rate Limits:
									</span>
									<span className="font-medium">{provider.rateLimitHits}</span>
								</div>
							</div>

							<div className="space-y-1 text-xs">
								<div className="flex justify-between">
									<span className="text-gray-500 dark:text-gray-400">
										Last Success
									</span>
									<span>{formatTime(provider.lastSuccess)}</span>
								</div>
								<div className="flex justify-between">
									<span className="text-gray-500 dark:text-gray-400">
										Last Failure
									</span>
									<span className={provider.lastFailure ? "text-red-500" : ""}>
										{formatTime(provider.lastFailure)}
									</span>
								</div>
								{provider.lastError && (
									<div
										className="mt-1 p-2 bg-red-50 dark:bg-red-950 rounded text-red-600 dark:text-red-400 text-xs truncate"
										title={provider.lastError}
									>
										{provider.lastError}
									</div>
								)}
							</div>

							<div className="flex gap-2 pt-1">
								<Button
									variant="outline"
									size="sm"
									className="text-xs"
									onClick={() => resetMutation.mutate(provider.name)}
									disabled={resetMutation.isPending}
								>
									Reset Metrics
								</Button>
							</div>
						</CardContent>
					</Card>
					);
				})}
			</div>

			<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
				<Card>
					<CardHeader>
						<div className="flex items-start justify-between gap-2 flex-wrap">
							<div>
								<CardTitle className="text-lg flex items-center gap-2">
									<BarChart3 className="h-5 w-5" /> 5-Tier API Usage & Feed Telemetry
								</CardTitle>
								<CardDescription>
									Tier 0 Upstox → Tier 1 Google Finance v2.0 → Tier 2 IndianAPI → Tier 3 FMP → Tier 4 AlphaVantage
								</CardDescription>
							</div>
							<Link href="/admin/google-workspace">
								<Button variant="outline" size="sm" className="text-xs gap-1.5">
									<ExternalLink className="h-3.5 w-3.5" />
									Workspace Feed
								</Button>
							</Link>
						</div>
					</CardHeader>
					<CardContent className="space-y-4">
						{usageLoading ? (
							<div className="text-sm text-gray-500">Loading usage data...</div>
						) : (
							<>
								{upstoxUsage && (
									<div className="rounded-lg border p-3 flex items-center justify-between gap-2">
										<div>
											<div className="text-sm font-medium flex items-center gap-2">
												<Badge variant="outline" className="text-[10px] bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300">
													Tier 0
												</Badge>
												Upstox API v2
											</div>
											<p className="text-xs text-muted-foreground mt-0.5">
												{upstoxUsage.tier}
											</p>
										</div>
										<Badge variant={upstoxUsage.configured ? "default" : "secondary"}>
											{upstoxUsage.configured ? "Configured" : "Token Missing"}
										</Badge>
									</div>
								)}

								{gsUsage && (
									<div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 p-3 space-y-2.5">
										<div className="flex items-start justify-between gap-2 flex-wrap">
											<div>
												<div className="text-sm font-medium flex items-center gap-2 flex-wrap">
													<Badge variant="outline" className="text-[10px] bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950 dark:text-blue-300">
														Tier 1
													</Badge>
													<FileSpreadsheet className="h-4 w-4 text-blue-600" />
													Google Workspace =GOOGLEFINANCE
												</div>
												<p className="text-xs text-muted-foreground mt-0.5">
													v{gsUsage.engineVersion} · Auth: <span className="font-mono">{gsUsage.authMode}</span>
													{gsUsage.sheetIdMasked ? ` · Sheet ${gsUsage.sheetIdMasked}` : ""}
												</p>
											</div>
											<Button
												size="sm"
												variant="outline"
												className="text-xs gap-1.5"
												onClick={() => syncGoldenPricesMutation.mutate()}
												disabled={syncGoldenPricesMutation.isPending || !gsUsage.sheetConfigured}
											>
												<Database className="h-3.5 w-3.5" />
												{syncGoldenPricesMutation.isPending ? "Syncing..." : "Sync Golden Prices"}
											</Button>
										</div>
										<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
											<div className="rounded bg-background/80 p-2 border">
												<div className="text-muted-foreground">Live_Quotes</div>
												<div className="font-semibold text-sm">{gsUsage.cachedQuotes}</div>
											</div>
											<div className="rounded bg-background/80 p-2 border">
												<div className="text-muted-foreground">Screener_Universe</div>
												<div className="font-semibold text-sm">{gsUsage.cachedScreenerRows}</div>
											</div>
											<div className="rounded bg-background/80 p-2 border">
												<div className="text-muted-foreground">Global_Equities</div>
												<div className="font-semibold text-sm">{gsUsage.cachedGlobalQuotes}</div>
											</div>
											<div className="rounded bg-background/80 p-2 border">
												<div className="text-muted-foreground">Benchmark_365D</div>
												<div className="font-semibold text-sm">{gsUsage.cachedBenchmarkHistoryPoints}</div>
											</div>
										</div>
										{gsUsage.lastFetchedAt && (
											<p className="text-[11px] text-muted-foreground">
												FX pairs loaded: {gsUsage.fxPairsLoaded} · Last fetched: {formatTime(gsUsage.lastFetchedAt)}
											</p>
										)}
									</div>
								)}

								{indianApiUsage && (
									<div className="rounded-lg border p-3 flex items-center justify-between gap-2">
										<div>
											<div className="text-sm font-medium flex items-center gap-2">
												<Badge variant="outline" className="text-[10px] bg-violet-100 text-violet-800 border-violet-300 dark:bg-violet-950 dark:text-violet-300">
													Tier 2
												</Badge>
												IndianAPI
											</div>
											<p className="text-xs text-muted-foreground mt-0.5">
												{indianApiUsage.tier}
											</p>
										</div>
										<Badge variant={indianApiUsage.configured ? "default" : "secondary"}>
											{indianApiUsage.configured ? "Configured" : "Key Missing"}
										</Badge>
									</div>
								)}

								{fmpUsage && (
									<div className="space-y-2 pt-1">
										<div className="flex justify-between text-sm">
											<span className="font-medium flex items-center gap-2">
												<Badge variant="outline" className="text-[10px] bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300">
													Tier 3
												</Badge>
												FMP (Financial Modeling Prep)
											</span>
											<span>
												{fmpUsage.dailyCalls} / {fmpUsage.maxDaily}
											</span>
										</div>
										<Progress
											value={
												fmpUsage.maxDaily > 0
													? (fmpUsage.dailyCalls / fmpUsage.maxDaily) * 100
													: 0
											}
											className="h-2"
										/>
										<p className="text-xs text-gray-500 dark:text-gray-400">
											{fmpUsage.remaining} calls remaining today
										</p>
									</div>
								)}
								{avUsage && (
									<div className="space-y-2 mt-4">
										<div className="flex justify-between text-sm">
											<span className="font-medium flex items-center gap-2">
												<Badge variant="outline" className="text-[10px] bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300">
													Tier 4
												</Badge>
												Alpha Vantage
											</span>
											<span>
												{avUsage.dailyCalls} / {avUsage.maxDaily}
											</span>
										</div>
										<Progress
											value={
												avUsage.maxDaily > 0
													? (avUsage.dailyCalls / avUsage.maxDaily) * 100
													: 0
											}
											className="h-2"
										/>
										<p className="text-xs text-gray-500 dark:text-gray-400">
											{avUsage.remaining} calls remaining today |{" "}
											{avUsage.minuteCalls}/{avUsage.maxPerMinute} this minute
										</p>
									</div>
								)}
							</>
						)}
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle className="text-lg flex items-center gap-2">
							<TestTube className="h-5 w-5" /> Test Provider
						</CardTitle>
						<CardDescription>
							Test data retrieval with fallback chain
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-4">
						<div className="flex gap-2">
							<Input
								value={testSymbol}
								onChange={(e) => setTestSymbol(e.target.value)}
								placeholder="Symbol (e.g., RELIANCE.NS, AAPL)"
								className="flex-1"
							/>
							<Button
								onClick={() => testMutation.mutate(testSymbol)}
								disabled={testMutation.isPending}
							>
								{testMutation.isPending ? (
									<RefreshCw className="h-4 w-4 animate-spin" />
								) : (
									"Test"
								)}
							</Button>
						</div>
						{testMutation.data?.test && (
							<div className="p-3 bg-gray-50 dark:bg-gray-900 rounded-lg text-sm space-y-1">
								<div className="flex justify-between">
									<span className="text-gray-500">Provider</span>
									<Badge>{testMutation.data.test.provider}</Badge>
								</div>
								<div className="flex justify-between">
									<span className="text-gray-500">Latency</span>
									<span>{testMutation.data.test.latencyMs}ms</span>
								</div>
								{testMutation.data.test.data && (
									<>
										<div className="flex justify-between">
											<span className="text-gray-500">Company</span>
											<span className="font-medium">
												{testMutation.data.test.data.companyName}
											</span>
										</div>
										<div className="flex justify-between">
											<span className="text-gray-500">Sector</span>
											<span>{testMutation.data.test.data.sector}</span>
										</div>
										<div className="flex justify-between">
											<span className="text-gray-500">Market Cap</span>
											<span>
												{formatTestMarketCap(
													testMutation.data.test.symbol,
													testMutation.data.test.data.marketCap,
												)}
											</span>
										</div>
									</>
								)}
								{!testMutation.data.test.hasData && (
									<p className="text-red-500 text-xs">
										No data returned from any provider
									</p>
								)}
							</div>
						)}
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
