import { useQuery } from "@tanstack/react-query";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
	CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
	Lightbulb,
	TrendingUp,
	AlertTriangle,
	CheckCircle,
	Target,
	PieChart,
	BarChart3,
	ShieldCheck,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { QuickInsights } from "@/components/portfolio/QuickInsights";
import { AIAdvisoryDisclosure } from "@/components/regulatory/AIAdvisoryDisclosure";

interface PortfolioInsightItem {
	id?: string;
	type: "rebalancing" | "opportunity" | "risk" | "tax";
	title: string;
	description: string;
	priority: "high" | "medium" | "low";
	actionable: boolean;
}

interface PortfolioInsightsResponse {
	success?: boolean;
	insights?: PortfolioInsightItem[];
	portfolioScore?: number;
	healthGrade?: string;
	holdingsCount?: number;
	totalValue?: number;
	goalProgressPct?: number;
	goalsCount?: number;
	actionItemsCount?: number;
	xraySummary?: {
		diversificationScore?: number;
		diversificationGrade?: string;
		hhiScore?: number;
		concentrationRisk?: string;
	} | null;
	meta?: {
		version?: string;
		confidenceScore?: number;
		factorsConsidered?: string[];
	};
}

interface RecommendedOpportunity {
	id: string;
	type: "mutual_fund" | "stock" | "bond" | string;
	name: string;
	issuer?: string;
	category?: string;
	sector?: string;
	expectedReturn?: number;
	expectedReturnRange?: string;
	yield?: number;
	riskLevel?: string;
	matchScore?: number;
	planCompliance?: string;
}

export default function PortfolioAIInsights() {
	const { user } = useAuth();

	const { data: insightsData, isLoading } = useQuery<PortfolioInsightsResponse>({
		queryKey: ["/api/ai/portfolio-insights"],
		enabled: !!user?.id,
	});

	const { data: recommendationsData } = useQuery<{
		recommendations?: RecommendedOpportunity[];
		riskProfile?: string;
		meta?: { version?: string; confidenceScore?: number };
	}>({
		queryKey: ["/api/ai/investment-recommendations"],
		enabled: !!user?.id,
	});

	if (isLoading) {
		return (
			<div className="container mx-auto px-4 py-6 max-w-7xl space-y-6">
				<Skeleton className="h-10 w-64" />
				<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
					<Skeleton className="h-48" />
					<Skeleton className="h-48" />
					<Skeleton className="h-48" />
				</div>
			</div>
		);
	}

	const insightsList = insightsData?.insights || [];
	const healthGrade = insightsData?.healthGrade || "Good";
	const portfolioScore = insightsData?.portfolioScore ?? 0;
	const holdingsCount = insightsData?.holdingsCount ?? 0;
	const goalProgressPct = insightsData?.goalProgressPct ?? 0;
	const goalsCount = insightsData?.goalsCount ?? 0;
	const actionItemsCount =
		insightsData?.actionItemsCount ??
		insightsList.filter((i) => i.actionable).length;
	const opportunities = recommendationsData?.recommendations || [];

	return (
		<div className="container mx-auto px-4 py-6 max-w-7xl space-y-6">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
						<Lightbulb className="w-6 h-6 text-yellow-500" />
						FASP-AI Portfolio Insights
					</h1>
					<p className="text-muted-foreground">
						Live look-through Portfolio X-Ray, STCG/LTCG tax-lot diagnostics,
						and SEBI-governed opportunities
					</p>
				</div>
				{insightsData?.meta?.version && (
					<Badge variant="outline" className="font-mono text-xs">
						<ShieldCheck className="w-3.5 h-3.5 mr-1 text-emerald-600" />
						{insightsData.meta.version} · Confidence{" "}
						{insightsData.meta.confidenceScore ?? 80}%
					</Badge>
				)}
			</div>

			<div className="grid grid-cols-1 md:grid-cols-3 gap-6">
				<Card className="bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-950/30 dark:to-emerald-950/30 border-green-200">
					<CardHeader className="pb-2">
						<CardTitle className="text-lg flex items-center gap-2">
							<CheckCircle className="w-5 h-5 text-green-600" />
							Portfolio Health
						</CardTitle>
					</CardHeader>
					<CardContent>
						<div className="text-3xl font-bold text-green-600">
							{healthGrade}
							{holdingsCount > 0 && (
								<span className="text-base font-normal text-muted-foreground ml-2">
									({portfolioScore}/100)
								</span>
							)}
						</div>
						<p className="text-sm text-muted-foreground mt-1">
							{holdingsCount > 0
								? `${holdingsCount} live holdings · Concentration: ${insightsData?.xraySummary?.concentrationRisk || "LOW"}`
								: "Add or sync holdings to compute look-through X-Ray score"}
						</p>
					</CardContent>
				</Card>

				<Card className="bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-blue-950/30 dark:to-indigo-950/30 border-blue-200">
					<CardHeader className="pb-2">
						<CardTitle className="text-lg flex items-center gap-2">
							<Target className="w-5 h-5 text-blue-600" />
							Goal Progress
						</CardTitle>
					</CardHeader>
					<CardContent>
						<div className="text-3xl font-bold text-blue-600">
							{goalsCount > 0 ? `${goalProgressPct}%` : "—"}
						</div>
						<p className="text-sm text-muted-foreground mt-1">
							{goalsCount > 0
								? `Tracked across ${goalsCount} active financial goal(s)`
								: "Configure financial goals to track live MTM funding progress"}
						</p>
					</CardContent>
				</Card>

				<Card className="bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/30 border-amber-200">
					<CardHeader className="pb-2">
						<CardTitle className="text-lg flex items-center gap-2">
							<AlertTriangle className="w-5 h-5 text-amber-600" />
							Action Items
						</CardTitle>
					</CardHeader>
					<CardContent>
						<div className="text-3xl font-bold text-amber-600">
							{actionItemsCount}
						</div>
						<p className="text-sm text-muted-foreground mt-1">
							{actionItemsCount === 1
								? "1 governed insight pending review"
								: `${actionItemsCount} governed insights pending review`}
						</p>
					</CardContent>
				</Card>
			</div>

			{/* Live X-Ray & Tax-Lot Diagnostic Alerts */}
			{insightsList.length > 0 && (
				<Card>
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<PieChart className="w-5 h-5 text-purple-600" />
							Live Portfolio X-Ray & Tax Diagnostics
						</CardTitle>
						<CardDescription>
							Computed from your live Mark-to-Market holdings, HHI concentration,
							mutual fund overlap, and STCG/LTCG tax lots
						</CardDescription>
					</CardHeader>
					<CardContent>
						<div className="space-y-3">
							{insightsList.map((item, idx) => (
								<div
									key={item.id || idx}
									className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-muted/50 rounded-lg border border-border/60"
								>
									<div className="space-y-1">
										<p className="font-medium text-sm">{item.title}</p>
										<p className="text-xs text-muted-foreground">
											{item.description}
										</p>
									</div>
									<Badge
										variant="outline"
										className={
											item.priority === "high"
												? "text-red-600 border-red-400 shrink-0"
												: item.priority === "medium"
													? "text-amber-600 border-amber-400 shrink-0"
													: "text-emerald-600 border-emerald-400 shrink-0"
										}
									>
										{item.priority.toUpperCase()} PRIORITY
									</Badge>
								</div>
							))}
						</div>
					</CardContent>
				</Card>
			)}

			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<BarChart3 className="w-5 h-5" />
						Quick Insights
					</CardTitle>
					<CardDescription>AI-generated portfolio analysis</CardDescription>
				</CardHeader>
				<CardContent>
					<QuickInsights />
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<TrendingUp className="w-5 h-5" />
						SEBI-Governed Investment Opportunities
					</CardTitle>
					<CardDescription>
						Regular-Growth Mutual Funds, NSE Listed Equities, and Sovereign/AAA
						Bonds matched to your{" "}
						{recommendationsData?.riskProfile || "moderate"} suitability profile
					</CardDescription>
				</CardHeader>
				<CardContent>
					{opportunities.length > 0 ? (
						<div className="space-y-3">
							{opportunities.map((opp) => (
								<div
									key={opp.id}
									className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-muted/50 rounded-lg border border-border/50"
								>
									<div className="flex items-start gap-3">
										<div className="p-2 bg-green-100 dark:bg-green-900/40 rounded-full mt-0.5">
											<TrendingUp className="w-4 h-4 text-green-600" />
										</div>
										<div className="space-y-1">
											<div className="flex flex-wrap items-center gap-2">
												<p className="font-medium text-sm">{opp.name}</p>
												{opp.planCompliance && (
													<Badge variant="secondary" className="text-[11px]">
														{opp.planCompliance}
													</Badge>
												)}
											</div>
											<p className="text-xs text-muted-foreground">
												{opp.category || opp.type}
												{opp.issuer ? ` · ${opp.issuer}` : ""}
												{opp.expectedReturnRange
													? ` · Historical Band: ${opp.expectedReturnRange}`
													: opp.expectedReturn != null
														? ` · Historical Benchmark: ~${opp.expectedReturn}% p.a.`
														: ""}
											</p>
										</div>
									</div>
									<div className="flex items-center gap-2 shrink-0">
										{opp.riskLevel && (
											<Badge variant="outline" className="text-xs capitalize">
												{opp.riskLevel} Risk
											</Badge>
										)}
										{opp.matchScore != null && (
											<Badge
												variant="outline"
												className="text-green-600 border-green-600 text-xs"
											>
												{opp.matchScore}% Suitability
											</Badge>
										)}
									</div>
								</div>
							))}
						</div>
					) : (
						<p className="text-sm text-muted-foreground">
							Sign in or complete your suitability profile to view personalized
							SEBI-governed opportunities.
						</p>
					)}
				</CardContent>
			</Card>

			<AIAdvisoryDisclosure variant="compact" />
		</div>
	);
}
