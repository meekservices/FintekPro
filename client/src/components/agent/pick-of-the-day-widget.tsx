import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "wouter";
import {
	TrendingUp,
	TrendingDown,
	Target,
	Shield as LucideShield,
	ArrowRight,
	ArrowRightLeft,
	Sparkles,
	BarChart3,
	Landmark,
	Building2,
	Globe,
	Coins,
	Activity,
	Calculator,
	Flame,
	Rocket,
	ShieldCheck,
	Tag,
} from "lucide-react";

interface DailyPick {
	id: number;
	category: string;
	instrumentName: string;
	symbol?: string;
	recoDate: string;
	recoPrice: number;
	targetPrice: number;
	stoplossPrice: number;
	currentPrice?: number;
	status: string;
	returnPct?: number;
	rationale: string;
	riskLevel: string;
	keyMetrics?: Record<string, any>;
	timeHorizon?: "intraday" | "ultra_short_term" | "short_term" | "medium_term" | "long_term" | string;
	confidenceScore?: number;
	sectorCategory?: string;
	expiryDate?: string;
}

const getConfidenceColor = (score: number) => {
	if (score >= 80) return "text-green-600";
	if (score >= 60) return "text-yellow-600";
	return "text-red-600";
};

const getConfidenceDot = (score: number) => {
	if (score >= 80) return "bg-green-500";
	if (score >= 60) return "bg-yellow-500";
	return "bg-red-500";
};

// Currency helper for global stocks (USD) vs domestic (INR)
const formatPrice = (price: number, category: string): string => {
	const symbol = category === "global_stocks" ? "$" : "₹";
	return `${symbol}${price.toLocaleString()}`;
};

const categoryIcons: Record<string, any> = {
	listed_stocks: TrendingUp,
	mutual_funds: BarChart3,
	bonds: Landmark,
	unlisted: Building2,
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
	listed_stocks: "Stock",
	mutual_funds: "Mutual Fund",
	bonds: "Bond",
	unlisted: "Unlisted",
	pre_ipo: "Pre-IPO",
	global_stocks: "Global Stock",
	etfs: "ETF",
	reits_invits: "REIT/InvIT",
	fixed_deposits: "Fixed Deposit",
	sgb: "Sovereign Gold Bond",
	derivatives: "Derivatives",
	commodities: "Commodities",
	currency_derivatives: "Currency & IRD",
};

const statusColors: Record<string, string> = {
	live: "bg-green-500",
	target_hit: "bg-blue-500",
	stoploss_hit: "bg-red-500",
	expired: "bg-muted",
};

export default function PickOfTheDayWidget() {
	const { data, isLoading } = useQuery<{
		success: boolean;
		picks: DailyPick[];
		macroRegime?: {
			regimeLabel?: string;
			gsec10YYield?: number;
			brentCrudeUsd?: number;
			usdInr?: number;
			snapshotDate?: string;
		};
		specialSession?: {
			name: string;
			startTime: string;
			endTime: string;
		};
		marketStatus?: "OPEN" | "CLOSED";
		isFallback?: boolean;
	}>({
		queryKey: ["/api/picks/today"],
		staleTime: 30_000,
	});
	const [calculatorOpenId, setCalculatorOpenId] = useState<number | null>(null);
	const [budget, setBudget] = useState<string>("100000");

	if (isLoading) {
		return (
			<Card>
				<CardHeader className="pb-3">
					<CardTitle className="flex items-center gap-2">
						<Sparkles className="h-5 w-5 text-yellow-500" />
						Pick of the Day
					</CardTitle>
				</CardHeader>
				<CardContent className="space-y-3">
					{[1, 2, 3].map((i) => (
						<Skeleton key={i} className="h-20 w-full" />
					))}
				</CardContent>
			</Card>
		);
	}

	const picks = data?.picks || [];

	return (
		<Card>
			<CardHeader className="pb-3">
				<div className="flex items-center justify-between">
					<CardTitle className="flex items-center gap-2 flex-wrap">
						<Sparkles className="h-5 w-5 text-yellow-500" />
						Pick of the Day
						{data?.macroRegime?.regimeLabel && (
							<Badge
								variant="outline"
								className="text-[10px] font-mono uppercase px-1.5 py-0"
								title={
									typeof data.macroRegime.gsec10YYield === "number" &&
									typeof data.macroRegime.brentCrudeUsd === "number" &&
									typeof data.macroRegime.usdInr === "number"
										? `10Y G-Sec ${data.macroRegime.gsec10YYield.toFixed(2)}% · Brent $${data.macroRegime.brentCrudeUsd.toFixed(2)} · USD/INR ₹${data.macroRegime.usdInr.toFixed(2)}`
										: "Macro Climate Regime"
								}
							>
								{data.macroRegime.regimeLabel.replace(/_/g, "-")}
							</Badge>
						)}
					</CardTitle>
					<Link href="/agent/picks">
						<Button variant="ghost" size="sm" className="text-xs">
							View All <ArrowRight className="ml-1 h-3 w-3" />
						</Button>
					</Link>
				</div>
			</CardHeader>
			<CardContent className="space-y-3">
				{data?.specialSession && (
					<div
						className="flex items-center justify-between p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs"
						data-testid="banner-widget-special-session"
					>
						<div className="flex items-center gap-2">
							<Sparkles className="h-4 w-4 text-amber-500 animate-pulse shrink-0" />
							<div>
								<span className="font-semibold text-amber-700 dark:text-amber-300">
									{data.specialSession.name}
								</span>
								<span className="text-muted-foreground ml-1">
									({data.specialSession.startTime}–{data.specialSession.endTime} IST)
								</span>
							</div>
						</div>
						<Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-700 dark:text-amber-300 py-0">
							{data.marketStatus === "OPEN" ? "LIVE NOW" : "SCHEDULED"}
						</Badge>
					</div>
				)}
				{picks.length === 0 ? (
					<div className="text-center py-6 text-muted-foreground">
						<Sparkles className="h-8 w-8 mx-auto mb-2 opacity-50" />
						<p className="text-sm">No picks available yet</p>
						<p className="text-xs mt-1">
							Check back later for today's recommendations
						</p>
					</div>
				) : (
					picks.slice(0, 4).map((pick) => {
						const Icon = categoryIcons[pick.category] || TrendingUp;
						const isIntraday = pick.timeHorizon === "intraday" || pick.timeHorizon === "intra_day";
						const isExpired =
							pick.expiryDate &&
							Date.now() >
								new Date(
									isIntraday
										? `${pick.expiryDate.split("T")[0]}T15:30:00+05:30`
										: `${pick.expiryDate.split("T")[0]}T23:59:59+05:30`,
								).getTime();
						const effectiveStatus =
							pick.status === "live" && isExpired
								? "expired"
								: pick.status;
						const isCredit = (pick.keyMetrics as any)?.isCreditStrategy === true;
						const upside =
							pick.targetPrice && pick.recoPrice
								? (isCredit
										? (((pick.recoPrice - pick.targetPrice) / pick.recoPrice) * 100).toFixed(1)
										: (((pick.targetPrice - pick.recoPrice) / pick.recoPrice) * 100).toFixed(1))
								: "0.0";
						const effectiveLtp =
							pick.currentPrice && pick.currentPrice > 0
								? pick.currentPrice
								: (pick.recoPrice || 0);
						const currentReturn =
							pick.recoPrice && pick.recoPrice > 0
								? (isCredit
										? (((pick.recoPrice - effectiveLtp) / pick.recoPrice) * 100).toFixed(1)
										: (((effectiveLtp - pick.recoPrice) / pick.recoPrice) * 100).toFixed(1))
								: "0.0";

						const suggestedAllocation =
							pick.keyMetrics?.suggestedAllocation || 5;

						return (
							<div
								key={pick.id}
								className="flex flex-col p-3 rounded-lg border bg-card hover:bg-accent/50 transition-colors"
							>
								<div className="flex items-start gap-3 w-full">
									<div className="p-2 rounded-full bg-primary/10 shrink-0">
										<Icon className="h-4 w-4 text-primary" />
									</div>
									<div className="flex-1 min-w-0">
										<div className="flex items-center gap-2 mb-1 flex-wrap w-full">
											<span className="font-medium text-sm truncate max-w-[150px] sm:max-w-none">
												{pick.instrumentName}
											</span>
											<Badge
												variant="secondary"
												className="text-[10px] shrink-0"
											>
												{categoryLabels[pick.category] || pick.category}
											</Badge>
											<Badge
												variant="outline"
												className="text-[10px] border-primary/20 text-primary font-bold shrink-0"
											>
												{suggestedAllocation}% Weight
											</Badge>
											{pick.confidenceScore !== undefined && (
												<span
													className={`text-[10px] font-medium flex items-center gap-0.5 shrink-0 ${getConfidenceColor(pick.confidenceScore)}`}
												>
													<span
														className={`w-1.5 h-1.5 rounded-full ${getConfidenceDot(pick.confidenceScore)}`}
													/>
													{pick.confidenceScore}%
												</span>
											)}

											<Button
												variant="ghost"
												size="icon"
												className="h-5 w-5 ml-auto text-muted-foreground hover:text-foreground shrink-0"
												onClick={(e) => {
													e.stopPropagation();
													setCalculatorOpenId(
														calculatorOpenId === pick.id ? null : pick.id,
													);
												}}
												title="Sizing Calculator"
											>
												<Calculator className="h-3 w-3" />
											</Button>
										</div>

										{/* Execution Zone Pill */}
										{(() => {
											if (effectiveStatus === "target_hit") {
												return (
													<span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20 mb-1 w-fit">
														<Target className="h-2.5 w-2.5" /> Target Achieved
													</span>
												);
											}
											if (effectiveStatus === "stoploss_hit") {
												return (
													<span className="inline-flex items-center gap-1 text-[10px] font-semibold text-red-700 dark:text-red-400 bg-red-500/10 px-1.5 py-0.5 rounded border border-red-500/20 mb-1 w-fit">
														<LucideShield className="h-2.5 w-2.5" /> Stop Loss Triggered
													</span>
												);
											}
											if (pick.currentPrice && pick.recoPrice && pick.recoPrice > 0) {
												const diffPct = isCredit
													? ((pick.recoPrice - pick.currentPrice) / pick.recoPrice) * 100
													: ((pick.currentPrice - pick.recoPrice) / pick.recoPrice) * 100;
												if (Math.abs(diffPct) <= 1.5) {
													return (
														<span className="inline-flex items-center gap-1 text-[10px] font-medium text-blue-700 dark:text-blue-300 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20 mb-1 w-fit">
															<Target className="h-2.5 w-2.5" /> In Entry Zone (±1.5%)
														</span>
													);
												}
												if (diffPct > 1.5) {
													return (
														<span className="inline-flex items-center gap-1 text-[10px] font-medium text-purple-700 dark:text-purple-300 bg-purple-500/10 px-1.5 py-0.5 rounded border border-purple-500/20 mb-1 w-fit">
															<TrendingUp className="h-2.5 w-2.5" /> {isCredit ? `Decay Gain (+${diffPct.toFixed(1)}%)` : `Run-Up (+${diffPct.toFixed(1)}%)`}
														</span>
													);
												}
												return (
													<span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20 mb-1 w-fit">
														<TrendingDown className="h-2.5 w-2.5" /> {isCredit ? `Premium Surge (${diffPct.toFixed(1)}%)` : `Entry Dip (${diffPct.toFixed(1)}%)`}
													</span>
												);
											}
											return null;
										})()}

										<div className="flex items-center gap-2.5 text-xs text-muted-foreground flex-wrap">
											{pick.category === "fixed_deposits" ? (
												<>
													<span className="inline-flex items-center gap-1 font-mono font-semibold px-2 py-0.5 rounded text-[11px] border bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800">
														<LucideShield className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
														{pick.keyMetrics?.annualizedYieldAPY ? `${pick.keyMetrics.annualizedYieldAPY}% APY` : pick.keyMetrics?.interestRate ? `${pick.keyMetrics.interestRate}% APY` : `${upside}% APY`}
													</span>
													<span className="text-[10px] px-1.5 py-0.5 rounded bg-muted font-medium text-foreground">
														{pick.keyMetrics?.compoundingFrequency || "Quarterly"} Compounded
													</span>
													<span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-medium">
														DICGC Insured (₹5L)
													</span>
													{pick.keyMetrics?.tenureMonths && (
														<span className="text-[10px] text-muted-foreground font-mono">
															{pick.keyMetrics.tenureMonths}M Term
														</span>
													)}
												</>
											) : pick.category === "bonds" ? (
												<>
													<span
														className={`inline-flex items-center gap-1 font-mono font-semibold px-2 py-0.5 rounded text-[11px] border ${
															Number.parseFloat(currentReturn) >= 0
																? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800"
																: "bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 border-red-300 dark:border-red-800"
														}`}
													>
														<span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
														Clean LTP {formatPrice(effectiveLtp, pick.category)}
													</span>
													{pick.keyMetrics?.ytm && (
														<span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 font-mono font-bold">
															YTM {pick.keyMetrics.ytm}%
														</span>
													)}
													{pick.keyMetrics?.creditRating && (
														<span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-bold">
															{pick.keyMetrics.creditRating}
														</span>
													)}
													{pick.keyMetrics?.seniority && (
														<span className="text-[10px] text-muted-foreground font-medium">
															{pick.keyMetrics.seniority}
														</span>
													)}
												</>
											) : pick.category === "sgb" ? (
												<>
													<span className="inline-flex items-center gap-1 font-mono font-semibold px-2 py-0.5 rounded text-[11px] border bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-800">
														<Coins className="w-3 h-3 text-amber-600 dark:text-amber-400" />
														NSE LTP {formatPrice(effectiveLtp, pick.category)}/g
													</span>
													<span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 font-medium">
														+2.5% p.a. Sovereign Coupon
													</span>
													<span className="text-[10px] px-1.5 py-0.5 rounded bg-muted font-medium text-emerald-600 dark:text-emerald-400">
														Tax-Free Maturity (Sec 47)
													</span>
												</>
											) : pick.category === "etfs" ? (
												<>
													<span
														className={`inline-flex items-center gap-1 font-mono font-semibold px-2 py-0.5 rounded text-[11px] border ${
															Number.parseFloat(currentReturn) >= 0
																? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800"
																: "bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 border-red-300 dark:border-red-800"
														}`}
													>
														<span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
														LTP {formatPrice(effectiveLtp, pick.category)}
													</span>
													{pick.keyMetrics?.liquidityTier && (
														<span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-semibold">
															{pick.keyMetrics.liquidityTier}
														</span>
													)}
													{pick.keyMetrics?.trackingError != null && (
														<span className="text-[10px] text-muted-foreground font-mono">
															TE: {pick.keyMetrics.trackingError}%
														</span>
													)}
													<span className="flex items-center gap-1 text-[11px]">
														<Target className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />+{upside}% TGT
													</span>
												</>
											) : (
												<>
													{/* Live LTP Pill */}
													<span
														className={`inline-flex items-center gap-1 font-mono font-semibold px-2 py-0.5 rounded text-[11px] border ${
															Number.parseFloat(currentReturn) >= 0
																? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800"
																: "bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 border-red-300 dark:border-red-800"
														}`}
														title="Live LTP (Current Market Price)"
													>
														<span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
														Live LTP {formatPrice(effectiveLtp, pick.category)}
														<span className="text-[10px] font-medium">
															({Number.parseFloat(currentReturn) >= 0 ? "+" : ""}{currentReturn}%)
														</span>
													</span>
													<span className="flex items-center gap-1 font-mono text-[11px]">
														Entry {formatPrice(pick.recoPrice, pick.category)}
													</span>
													<span className="flex items-center gap-1 text-[11px]">
														<Target className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />+{upside}% TGT
													</span>
													<span className="flex items-center gap-1 text-[11px]">
														<LucideShield className="h-3 w-3 text-red-600 dark:text-red-400" />
														SL {formatPrice(pick.stoplossPrice, pick.category)}
													</span>
													{(() => {
														const r = Number(pick.recoPrice) || 0;
														const t = Number(pick.targetPrice) || 0;
														const s = Number(pick.stoplossPrice) || 0;
														if (r > 0 && t > r && s > 0 && r > s) {
															const rr = ((t - r) / (r - s)).toFixed(1);
															return (
																<span className="text-[10px] px-1.5 py-0.5 rounded bg-muted font-mono font-medium text-emerald-600 dark:text-emerald-400">
																	1:{rr} R/R
																</span>
															);
														}
														if (pick.keyMetrics?.rewardToRiskRatio) {
															return (
																<span className="text-[10px] px-1.5 py-0.5 rounded bg-muted font-mono font-medium">
																	R:R {pick.keyMetrics.rewardToRiskRatio}:1
																</span>
															);
														}
														return null;
													})()}
												</>
											)}
										</div>
										<p className="text-xs text-muted-foreground mt-1 line-clamp-2">
											{pick.rationale}
										</p>

										{/* Mini Quant Factor Badges */}
										{pick.keyMetrics && !["fixed_deposits", "sgb"].includes(pick.category) && (
											<div className="flex items-center gap-1.5 mt-2 flex-wrap text-[10px]">
												<span className="inline-flex items-center gap-0.5 text-muted-foreground font-semibold uppercase text-[9px]">
													<Sparkles className="h-2.5 w-2.5 text-primary" /> Quant:
												</span>
												{pick.keyMetrics.piotroskiScore != null && (
													<span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20 font-mono font-medium">
														<ShieldCheck className="h-2.5 w-2.5 text-emerald-600" />
														F-Score {pick.keyMetrics.piotroskiScore}/9
													</span>
												)}
												{pick.keyMetrics.peRatio != null && Number(pick.keyMetrics.peRatio) > 0 && (
													<span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20 font-mono font-medium">
														<Tag className="h-2.5 w-2.5 text-blue-600" />
														P/E {Number(pick.keyMetrics.peRatio).toFixed(1)}x
													</span>
												)}
												{pick.keyMetrics.rsi != null && (
													<span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20 font-mono font-medium">
														<TrendingUp className="h-2.5 w-2.5 text-purple-600" />
														RSI {Math.round(Number(pick.keyMetrics.rsi))}
													</span>
												)}
											</div>
										)}
									</div>
									<div
										className={`w-2 h-2 rounded-full shrink-0 mt-1 ${statusColors[effectiveStatus] || "bg-muted"}`}
									/>
								</div>

								{calculatorOpenId === pick.id && (
									<div className="mt-2.5 pt-2.5 border-t border-dashed space-y-2 w-full">
										<div className="flex items-center justify-between gap-2">
											<span className="text-[9px] text-muted-foreground uppercase font-bold">
												Investable Budget (₹)
											</span>
											<input
												type="number"
												value={budget}
												onChange={(e) => setBudget(e.target.value)}
												className="h-6 w-24 px-1.5 py-0.5 text-right text-xs rounded border bg-background text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary focus-visible:border-primary"
												placeholder="1,00,000"
												onClick={(e) => e.stopPropagation()}
											/>
										</div>
										<div className="flex items-center justify-between text-xs bg-muted/30 p-2 rounded">
											<span className="text-[10px] text-muted-foreground">
												Recommended Sizing ({suggestedAllocation}%)
											</span>
											<span className="font-bold text-primary">
												{formatPrice(
													Math.round(
														Number(budget || 0) * (suggestedAllocation / 100),
													),
													pick.category,
												)}
											</span>
										</div>
										{pick.recoPrice > 0 && (
											<div className="text-[9px] text-muted-foreground text-right italic">
												Approx.{" "}
												{Math.floor(
													(Number(budget || 0) * (suggestedAllocation / 100)) /
														pick.recoPrice,
												)}{" "}
												shares/units @{" "}
												{formatPrice(pick.recoPrice, pick.category)}
											</div>
										)}
									</div>
								)}
							</div>
						);
					})
				)}
			</CardContent>
		</Card>
	);
}
