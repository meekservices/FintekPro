import { AIAdvisoryDisclosure } from "@/components/regulatory/AIAdvisoryDisclosure";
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
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { ScrollableTabsList } from "@/components/ScrollableTabsList";
import { Separator } from "@/components/ui/separator";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
	Brain,
	TrendingUp,
	AlertTriangle,
	CheckCircle,
	RefreshCw,
	Lightbulb,
	Target,
	Shield as LucideShield,
	Clock,
	IndianRupee,
	PieChart,
} from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface AIRecommendation {
	id: string;
	title: string;
	priority: "high" | "medium" | "low";
	recommendation: string;
	reasoning: string;
	expectedImpact: string;
	actionRequired: string;
	estimatedCost?: number;
	taxImplication?: string;
	timeframe: string;
	riskLevel: "low" | "medium" | "high";
	confidenceScore?: number;
	modelVersion?: string;
	engineVersion?: string;
}

interface InvestmentProposal {
	id: string;
	title: string;
	summary: string;
	totalRecommendedInvestment: number;
	recommendations: {
		assetType: string;
		recommendedAllocation: number;
		currentAllocation: number;
		suggestedInstruments: {
			name: string;
			symbol: string;
			isin?: string;
			type: string;
			planType?: string;
			recommendedAmount: number;
			allocationPercent?: number;
			reasoning: string;
			riskLevel: string;
			expectedReturn?: string;
			catalogVerified?: boolean;
		}[];
	}[];
	riskAssessment: {
		overallRisk: "low" | "medium" | "high";
		riskFactors: string[];
		mitigationStrategies: string[];
	};
	expectedOutcomes: {
		shortTerm: string;
		mediumTerm: string;
		longTerm: string;
	};
	implementationPlan: {
		phase: number;
		title: string;
		actions: string[];
		timeframe: string;
		priority: "high" | "medium" | "low";
	}[];
	generatedAt: string | Date;
	validUntil: string | Date;
	engine_version?: string;
	model_version?: string;
	calculation_timestamp?: string;
	confidence_score?: number;
	factors_considered?: string[];
	disclaimer?: string;
	human_advisor_review_required?: boolean;
}

interface AIPortfolioRecommendationsProps {
	portfolioId: string;
}

export default function AIPortfolioRecommendations({
	portfolioId,
}: AIPortfolioRecommendationsProps) {
	const [activeTab, setActiveTab] = useState("rebalancing");
	const [additionalCapital, setAdditionalCapital] = useState<number>(100000);
	const [generatedProposal, setGeneratedProposal] =
		useState<InvestmentProposal | null>(null);
	const { toast } = useToast();

	// AI Rebalancing Recommendations Query
	const {
		data: rebalancingData,
		isLoading: rebalancingLoading,
		refetch: refetchRebalancing,
	} = useQuery({
		queryKey: [`/api/ai/portfolios/${portfolioId}/rebalancing-recommendations`],
		enabled: !!portfolioId,
		staleTime: 5 * 60 * 1000,
		refetchOnWindowFocus: false,
	});

	// AI Investment Proposal Mutation (passes JSON payload directly per apiRequest(method, url, body) contract)
	const investmentProposalMutation = useMutation({
		mutationFn: async (payload: { additionalCapital: number }) => {
			return apiRequest(
				"POST",
				`/api/ai/portfolios/${portfolioId}/investment-proposal`,
				payload,
			);
		},
		onSuccess: (response: any) => {
			if (response?.success && response?.data) {
				setGeneratedProposal(response.data as InvestmentProposal);
				toast({
					title: "FASP-AI Proposal Generated",
					description:
						"Governed multi-asset proposal grounded against verified Regular-Growth & exchange catalogs.",
				});
			} else {
				toast({
					title: "Generation Failed",
					description:
						response?.message || "Unable to generate investment proposal",
					variant: "destructive",
				});
			}
		},
		onError: () => {
			toast({
				title: "Error",
				description:
					"Failed to generate investment proposal. Please try again.",
				variant: "destructive",
			});
		},
	});

	const handleGenerateProposal = () => {
		investmentProposalMutation.mutate({
			additionalCapital: Math.max(0, Number(additionalCapital) || 0),
		});
	};

	const getPriorityColor = (priority: string) => {
		switch (priority) {
			case "high":
				return "bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-200 border-red-200 dark:border-red-800";
			case "medium":
				return "bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-200 border-yellow-200 dark:border-yellow-800";
			case "low":
				return "bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-200 border-green-200 dark:border-green-800";
			default:
				return "bg-muted text-foreground border-border";
		}
	};

	const getRiskColor = (risk: string) => {
		switch (risk) {
			case "high":
				return "bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-200";
			case "medium":
				return "bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-200";
			case "low":
				return "bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-200";
			default:
				return "bg-muted text-foreground";
		}
	};

	const rebalancingRecommendations: AIRecommendation[] =
		(rebalancingData as any)?.data || [];
	const portfolioSummary = (rebalancingData as any)?.portfolioSummary;
	const rebalancingMeta = (rebalancingData as any)?.meta;

	return (
		<div className="space-y-6" data-testid="ai-portfolio-recommendations">
			{/* Header */}
			<Card className="bg-gradient-to-r from-purple-50 to-blue-50 dark:from-purple-900/20 dark:to-blue-900/20 border-purple-200 dark:border-purple-800">
				<CardHeader>
					<div className="flex flex-wrap items-center justify-between gap-2">
						<CardTitle className="flex items-center text-purple-700 dark:text-purple-300">
							<Brain className="w-6 h-6 mr-2" />
							AI-Powered Portfolio Intelligence
						</CardTitle>
						{rebalancingMeta?.version && (
							<Badge variant="outline" className="text-xs font-mono">
								<LucideShield className="w-3 h-3 mr-1 text-emerald-600" />
								{rebalancingMeta.version}
							</Badge>
						)}
					</div>
					<CardDescription className="text-purple-600 dark:text-purple-400">
						Live Mark-to-Market STCG/LTCG tax-aware rebalancing, look-through
						X-Ray diagnostics, and SEBI-governed Regular-Growth proposals
					</CardDescription>
				</CardHeader>
			</Card>

			{/* Portfolio Summary */}
			{portfolioSummary && (
				<Card>
					<CardHeader>
						<CardTitle className="flex items-center">
							<PieChart className="w-5 h-5 mr-2 text-blue-600" />
							Live Mark-to-Market Overview
						</CardTitle>
					</CardHeader>
					<CardContent>
						<div className="grid grid-cols-2 md:grid-cols-4 gap-4">
							<div className="text-center">
								<div className="text-2xl font-bold text-green-600">
									₹{portfolioSummary.totalValue?.toLocaleString("en-IN") || "0"}
								</div>
								<div className="text-sm text-muted-foreground">Live MTM Value</div>
							</div>
							<div className="text-center">
								<div className="text-2xl font-bold text-blue-600">
									{portfolioSummary.holdingsCount || 0}
								</div>
								<div className="text-sm text-muted-foreground">Holdings</div>
							</div>
							<div className="text-center">
								<div
									className={`text-2xl font-bold ${(portfolioSummary.performance?.totalGainLossPercent ?? 0) >= 0 ? "text-green-600" : "text-red-600"}`}
								>
									{(portfolioSummary.performance?.totalGainLossPercent ?? 0) > 0
										? "+"
										: ""}
									{portfolioSummary.performance?.totalGainLossPercent?.toFixed(2) ||
										"0.00"}
									%
								</div>
								<div className="text-sm text-muted-foreground">
									Unrealized Return
								</div>
							</div>
							<div className="text-center">
								<div className="text-2xl font-bold text-purple-600">
									{portfolioSummary.xraySummary?.diversificationScore != null
										? `${Math.round(portfolioSummary.xraySummary.diversificationScore)}/100`
										: "—"}
								</div>
								<div className="text-sm text-muted-foreground">
									X-Ray Diversification
								</div>
							</div>
						</div>
					</CardContent>
				</Card>
			)}

			{/* Main Content Tabs */}
			<Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
				<ScrollableTabsList className="grid w-full grid-cols-2">
					<TabsTrigger value="rebalancing" data-testid="tab-rebalancing">
						<TrendingUp className="w-4 h-4 mr-2" />
						Rebalancing Recommendations
					</TabsTrigger>
					<TabsTrigger
						value="investment-proposal"
						data-testid="tab-investment-proposal"
					>
						<Target className="w-4 h-4 mr-2" />
						Investment Proposal
					</TabsTrigger>
				</ScrollableTabsList>

				{/* Rebalancing Recommendations Tab */}
				<TabsContent value="rebalancing" className="space-y-4">
					<div className="flex justify-between items-center">
						<h3 className="text-lg font-semibold">AI Rebalancing Analysis</h3>
						<Button
							onClick={() => refetchRebalancing()}
							disabled={rebalancingLoading}
							size="sm"
							variant="outline"
							data-testid="button-refresh-rebalancing"
						>
							{rebalancingLoading ? (
								<>
									<RefreshCw className="w-4 h-4 mr-2 animate-spin" />
									Analyzing...
								</>
							) : (
								<>
									<Brain className="w-4 h-4 mr-2" />
									Refresh Analysis
								</>
							)}
						</Button>
					</div>

					{rebalancingLoading ? (
						<div className="space-y-4">
							{[1, 2, 3].map((i) => (
								<Card key={i} className="animate-pulse">
									<CardContent className="p-6">
										<div className="h-4 bg-muted rounded w-3/4 mb-2" />
										<div className="h-3 bg-muted rounded w-full mb-2" />
										<div className="h-3 bg-muted rounded w-2/3" />
									</CardContent>
								</Card>
							))}
						</div>
					) : rebalancingRecommendations.length > 0 ? (
						<div className="space-y-4">
							{rebalancingRecommendations.map((rec) => (
								<Card
									key={rec.id}
									className="hover:shadow-lg transition-shadow"
								>
									<CardHeader>
										<div className="flex items-start justify-between">
											<div className="flex-1">
												<CardTitle className="text-lg mb-2">
													{rec.title}
												</CardTitle>
												<div className="flex flex-wrap items-center gap-2">
													<Badge className={getPriorityColor(rec.priority)}>
														{(rec.priority || "medium").toUpperCase()} Priority
													</Badge>
													<Badge className={getRiskColor(rec.riskLevel)}>
														{(rec.riskLevel || "moderate").toUpperCase()} Risk
													</Badge>
													<Badge
														variant="outline"
														className="text-muted-foreground"
													>
														<Clock className="w-3 h-3 mr-1" />
														{rec.timeframe}
													</Badge>
													{rec.confidenceScore != null && (
														<Badge
															variant="outline"
															className="border-emerald-300 text-emerald-700 dark:text-emerald-300"
														>
															Confidence: {rec.confidenceScore}%
														</Badge>
													)}
												</div>
											</div>
										</div>
									</CardHeader>
									<CardContent>
										<div className="space-y-4">
											<div>
												<h4 className="font-medium text-blue-700 dark:text-blue-300 mb-1">
													Recommendation
												</h4>
												<p className="text-muted-foreground text-sm">
													{rec.recommendation}
												</p>
											</div>

											<div>
												<h4 className="font-medium text-green-700 dark:text-green-300 mb-1">
													Quantitative & Tax Rationale
												</h4>
												<p className="text-muted-foreground text-sm whitespace-pre-line">
													{rec.reasoning}
												</p>
											</div>

											<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
												<div>
													<h4 className="font-medium text-purple-700 dark:text-purple-300 mb-1">
														Expected Impact
													</h4>
													<p className="text-muted-foreground text-sm">
														{rec.expectedImpact}
													</p>
												</div>
												{rec.taxImplication && (
													<div>
														<h4 className="font-medium text-amber-700 dark:text-amber-300 mb-1">
															STCG / LTCG Tax Implication
														</h4>
														<p className="text-muted-foreground text-sm">
															{rec.taxImplication}
														</p>
													</div>
												)}
											</div>

											<Separator />

											<div>
												<h4 className="font-medium text-orange-700 dark:text-orange-300 mb-1 flex items-center">
													<CheckCircle className="w-4 h-4 mr-1" />
													Decision Support Action (Requires Confirmation)
												</h4>
												<p className="text-muted-foreground text-sm">
													{rec.actionRequired}
												</p>
												{rec.estimatedCost != null && rec.estimatedCost > 0 && (
													<p className="text-sm text-muted-foreground mt-1">
														<IndianRupee className="w-3 h-3 inline mr-1" />
														Estimated Tax / Friction Cost: ₹
														{rec.estimatedCost.toLocaleString("en-IN")}
													</p>
												)}
											</div>
										</div>
									</CardContent>
								</Card>
							))}
						</div>
					) : (
						<Card>
							<CardContent className="p-8 text-center">
								<Brain className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
								<p className="text-muted-foreground mb-4">
									No rebalancing recommendations available
								</p>
								<Button
									onClick={() => refetchRebalancing()}
									disabled={rebalancingLoading}
									data-testid="button-generate-recommendations"
								>
									<Lightbulb className="w-4 h-4 mr-2" />
									Generate AI Recommendations
								</Button>
							</CardContent>
						</Card>
					)}

					<AIAdvisoryDisclosure variant="compact" />
				</TabsContent>

				{/* Investment Proposal Tab */}
				<TabsContent value="investment-proposal" className="space-y-6">
					<Card>
						<CardHeader>
							<CardTitle className="flex items-center">
								<Target className="w-5 h-5 mr-2 text-purple-600" />
								Generate FASP-AI Investment Proposal
							</CardTitle>
							<CardDescription>
								Constructs an exact-reconciled multi-asset proposal grounded
								against FintekPro's SEBI Regular-Growth MF, NSE Equity, and
								Sovereign/AAA Bond catalog
							</CardDescription>
						</CardHeader>
						<CardContent>
							<div className="space-y-4">
								<div>
									<label
										htmlFor="input-additional-capital"
										className="block text-sm font-medium mb-2"
									>
										Additional Investment Capital (₹)
									</label>
									<Input
										id="input-additional-capital"
										type="number"
										placeholder="e.g. 100000"
										value={additionalCapital || ""}
										onChange={(e) =>
											setAdditionalCapital(Number(e.target.value) || 0)
										}
										data-testid="input-additional-capital"
									/>
									<p className="text-xs text-muted-foreground mt-1">
										Specify deployable capital for exact Rupee allocation across
										verified instruments
									</p>
								</div>

								<Button
									onClick={handleGenerateProposal}
									disabled={investmentProposalMutation.isPending}
									className="w-full bg-purple-600 hover:bg-purple-700"
									data-testid="button-generate-proposal"
								>
									{investmentProposalMutation.isPending ? (
										<>
											<RefreshCw className="w-4 h-4 mr-2 animate-spin" />
											Generating Governed Proposal...
										</>
									) : (
										<>
											<Brain className="w-4 h-4 mr-2" />
											Generate AI Investment Proposal
										</>
									)}
								</Button>
							</div>
						</CardContent>
					</Card>

					{/* Render Generated FASP-AI Governed Proposal */}
					{generatedProposal && (
						<div className="space-y-4" data-testid="generated-ai-proposal">
							{generatedProposal.human_advisor_review_required && (
								<Alert className="border-amber-300 bg-amber-50 dark:bg-amber-950/30">
									<AlertTriangle className="h-4 w-4 text-amber-600" />
									<AlertDescription className="text-amber-800 dark:text-amber-300 text-xs">
										<strong>Human Advisor Review Recommended:</strong> FASP-AI
										governance flagged this proposal for review by a
										SEBI-registered RIA / CA advisor prior to execution.
									</AlertDescription>
								</Alert>
							)}

							<Card className="border-purple-200 dark:border-purple-800">
								<CardHeader>
									<div className="flex flex-wrap items-center justify-between gap-2">
										<CardTitle className="text-xl">
											{generatedProposal.title}
										</CardTitle>
										<div className="flex flex-wrap items-center gap-2">
											{generatedProposal.confidence_score != null && (
												<Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
													Confidence: {generatedProposal.confidence_score}%
												</Badge>
											)}
											{generatedProposal.engine_version && (
												<Badge variant="outline" className="font-mono text-xs">
													{generatedProposal.engine_version}
												</Badge>
											)}
										</div>
									</div>
									<CardDescription className="text-sm whitespace-pre-line pt-1">
										{generatedProposal.summary}
									</CardDescription>
								</CardHeader>
								<CardContent className="space-y-6">
									<div className="flex flex-wrap items-center justify-between gap-4 p-3 rounded-lg bg-muted/50">
										<div>
											<div className="text-xs text-muted-foreground">
												Total Recommended Deployment
											</div>
											<div className="text-xl font-bold text-purple-700 dark:text-purple-300">
												₹
												{generatedProposal.totalRecommendedInvestment.toLocaleString(
													"en-IN",
												)}
											</div>
										</div>
										<div>
											<div className="text-xs text-muted-foreground">
												Overall Risk Band
											</div>
											<Badge
												className={getRiskColor(
													generatedProposal.riskAssessment?.overallRisk ||
														"medium",
												)}
											>
												{(
													generatedProposal.riskAssessment?.overallRisk ||
													"medium"
												).toUpperCase()}
											</Badge>
										</div>
										{generatedProposal.model_version && (
											<div>
												<div className="text-xs text-muted-foreground">
													Model Provider
												</div>
												<div className="text-xs font-mono">
													{generatedProposal.model_version}
												</div>
											</div>
										)}
									</div>

									{/* Factors Considered (FASP-AI Explainability) */}
									{generatedProposal.factors_considered &&
										generatedProposal.factors_considered.length > 0 && (
											<div>
												<h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
													Factors Considered (FASP-AI Explainability Layer)
												</h4>
												<div className="flex flex-wrap gap-1.5">
													{generatedProposal.factors_considered.map(
														(factor, idx) => (
															<Badge
																key={idx}
																variant="secondary"
																className="text-xs font-normal"
															>
																{factor}
															</Badge>
														),
													)}
												</div>
											</div>
										)}

									{/* Asset Allocation Sleeves & Catalog-Grounded Instruments */}
									<div className="space-y-4">
										{generatedProposal.recommendations.map((bucket, bIdx) => (
											<Card key={bIdx} className="border-border/70">
												<CardHeader className="pb-3">
													<div className="flex items-center justify-between">
														<CardTitle className="text-base">
															{bucket.assetType} Sleeve
														</CardTitle>
														<Badge variant="outline">
															Current {bucket.currentAllocation}% → Target{" "}
															{bucket.recommendedAllocation}%
														</Badge>
													</div>
												</CardHeader>
												<CardContent className="space-y-3">
													{bucket.suggestedInstruments.map((inst, iIdx) => (
														<div
															key={iIdx}
															className="p-3 rounded-lg border bg-background flex flex-col md:flex-row md:items-center justify-between gap-3"
														>
															<div className="space-y-1">
																<div className="flex flex-wrap items-center gap-2">
																	<span className="font-semibold text-sm">
																		{inst.name}
																	</span>
																	<Badge
																		variant="outline"
																		className="text-[11px] font-mono"
																	>
																		{inst.symbol}
																	</Badge>
																	{inst.planType && (
																		<Badge
																			variant="secondary"
																			className="text-[11px]"
																		>
																			{inst.planType}
																		</Badge>
																	)}
																</div>
																<p className="text-xs text-muted-foreground">
																	{inst.reasoning}
																</p>
																{inst.expectedReturn && (
																	<p className="text-xs text-emerald-700 dark:text-emerald-400">
																		Benchmark Range: {inst.expectedReturn}
																	</p>
																)}
															</div>
															<div className="text-left md:text-right shrink-0">
																<div className="text-base font-bold">
																	₹
																	{inst.recommendedAmount.toLocaleString(
																		"en-IN",
																	)}
																</div>
																{inst.allocationPercent != null && (
																	<div className="text-xs text-muted-foreground">
																		{inst.allocationPercent}% of capital
																	</div>
																)}
															</div>
														</div>
													))}
												</CardContent>
											</Card>
										))}
									</div>

									{/* Implementation Plan */}
									{generatedProposal.implementationPlan?.length > 0 && (
										<div className="space-y-2">
											<h4 className="text-sm font-semibold">
												Advisor-Confirmed Implementation Plan
											</h4>
											<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
												{generatedProposal.implementationPlan.map((phase) => (
													<div
														key={phase.phase}
														className="p-3 rounded-lg border bg-muted/30 space-y-1"
													>
														<div className="flex items-center justify-between">
															<span className="text-sm font-medium">
																Phase {phase.phase}: {phase.title}
															</span>
															<Badge variant="outline" className="text-xs">
																{phase.timeframe}
															</Badge>
														</div>
														<ul className="text-xs text-muted-foreground list-disc list-inside space-y-0.5">
															{phase.actions.map((act, aIdx) => (
																<li key={aIdx}>{act}</li>
															))}
														</ul>
													</div>
												))}
											</div>
										</div>
									)}
								</CardContent>
							</Card>
						</div>
					)}

					<AIAdvisoryDisclosure variant="compact" />
				</TabsContent>
			</Tabs>
		</div>
	);
}
