import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { ScrollableTabsList } from "@/components/ScrollableTabsList";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
	SebiFnoRiskDisclosureModal,
	SebiFnoRiskBanner,
} from "@/components/regulatory/SebiFnoRiskDisclosureModal";
import {
	TrendingUp,
	TrendingDown,
	Target,
	BarChart3,
	Calendar,
	Calculator,
	Layers,
	Activity,
	RefreshCw,
	ChevronRight,
	Sparkles,
	Trash2,
	Send,
	ShieldCheck,
	Zap,
	Coins,
	CheckCircle2,
	Lock,
	Clock,
	ArrowRight,
	Info,
} from "lucide-react";
import { PartnerClientDispatchModal } from "@/components/picks/PartnerClientDispatchModal";
import { SlideToConfirmOrderModal } from "@/components/picks/SlideToConfirmOrderModal";
import {
	XAxis,
	YAxis,
	CartesianGrid,
	Tooltip,
	ResponsiveContainer,
	ReferenceLine,
	Area,
	AreaChart,
} from "recharts";

interface OptionData {
	strikePrice: number;
	expiryDate: string;
	optionType: "CE" | "PE";
	openInterest: number;
	changeinOpenInterest: number;
	totalTradedVolume: number;
	impliedVolatility: number;
	lastPrice: number;
	change: number;
	pChange: number;
	bidQty: number;
	bidPrice: number;
	askQty: number;
	askPrice: number;
	underlyingValue: number;
}

interface OptionsChain {
	symbol: string;
	underlyingValue: number;
	expiryDates: string[];
	strikePrices: number[];
	options: {
		calls: OptionData[];
		puts: OptionData[];
	};
	timestamp: string;
}

interface FuturesData {
	symbol: string;
	expiryDate: string;
	lastPrice: number;
	change: number;
	pChange: number;
	openInterest: number;
	changeinOpenInterest: number;
	totalTradedVolume: number;
	underlyingValue: number;
	premium: number;
	basis: number;
	basisPct: number;
}

interface Greeks {
	delta: number;
	gamma: number;
	theta: number;
	vega: number;
	rho: number;
	impliedVolatility: number;
}

interface StrategyLeg {
	id: string;
	type: "call" | "put" | "stock" | "future";
	action: "buy" | "sell";
	strikePrice: number;
	quantity: number;
	premium: number;
	expiryDate?: string;
}

interface PopularStrategy {
	name: string;
	description: string;
	outlook: "bullish" | "bearish" | "neutral" | "volatile";
	archetype?: "seller" | "buyer";
	isCredit?: boolean;
	legs: Omit<StrategyLeg, "id" | "quantity" | "strikePrice" | "premium">[];
	riskReward: string;
}

export default function AgentDerivatives() {
	const { toast } = useToast();
	const [selectedSymbol, setSelectedSymbol] = useState("NIFTY");
	const [selectedExpiry, setSelectedExpiry] = useState<string>("");
	const [strategyLegs, setStrategyLegs] = useState<StrategyLeg[]>([]);
	const [showITM, setShowITM] = useState(true);
	const [_selectedOption, _setSelectedOption] = useState<OptionData | null>(null);
	const [strategyFilter, setStrategyFilter] = useState<"all" | "seller" | "buyer">("all");
	const [multiExpiryOptionType, setMultiExpiryOptionType] = useState<"CE" | "PE">("CE");
	const [selectedAlgoSignal, setSelectedAlgoSignal] = useState<any>(null);
	const [isDispatchModalOpen, setIsDispatchModalOpen] = useState<boolean>(false);
	const [isSlideModalOpen, setIsSlideModalOpen] = useState<boolean>(false);

	const {
		data: algoSignalsResp,
		isLoading: isLoadingAlgoSignals,
		refetch: refetchAlgoSignals,
	} = useQuery<{
		success: boolean;
		data: any[];
	}>({
		queryKey: ["/api/derivatives/algo/signals"],
	});
	const algoSignals = algoSignalsResp?.data || [];

	const { data: symbolsData } = useQuery<{
		symbols: string[];
		lotSizes: Record<string, number>;
	}>({
		queryKey: ["/api/derivatives/symbols"],
	});

	const {
		data: optionsChain,
		isLoading: isLoadingChain,
		refetch: refetchChain,
	} = useQuery<OptionsChain>({
		queryKey: [
			"/api/derivatives/options-chain",
			selectedSymbol,
			selectedExpiry,
		],
		enabled: !!selectedSymbol,
	});

	const { data: multiExpiryRes, isLoading: isMultiExpiryLoading } = useQuery<{
		success: boolean;
		data: {
			symbol: string;
			spotPrice: number;
			lotSize: number;
			atmStrike: number;
			optionType: "CE" | "PE";
			recommendedTenure: string;
			strategicSummary: string;
			calls: Array<{
				tenure: "near_month" | "next_month" | "far_month";
				tenureLabel: string;
				monthName: string;
				expiryDate: string;
				dte: number;
				optionType?: "CE" | "PE";
				strikePrice: number;
				spotPrice: number;
				lotSize: number;
				premium: number;
				totalCostPerLot: number;
				targetPrice: number;
				stoplossPrice: number;
				maxProfitPerLot: number;
				maxLossPerLot: number;
				rewardToRisk: number;
				breakeven: number;
				breakevenMovePct: number;
				pop: number;
				delta: number;
				theta: number;
				dailyThetaCostPerLot: number;
				thetaReductionPct?: number;
				vega: number;
				impliedVolatility: number;
				openInterest: number;
				profitVerdict: string;
				badge: string;
				isRecommended: boolean;
			}>;
		};
	}>({
		queryKey: [`/api/derivatives/multi-expiry-calls/${selectedSymbol}?type=${multiExpiryOptionType}`],
		enabled: !!selectedSymbol,
	});
	const multiExpiryData = multiExpiryRes?.data;

	const { data: futuresData, isLoading: isLoadingFutures } = useQuery<{
		symbol: string;
		futures: FuturesData[];
	}>({
		queryKey: ["/api/derivatives/futures", selectedSymbol],
		enabled: !!selectedSymbol,
	});

	const { data: strategiesData } = useQuery<{ strategies: PopularStrategy[] }>({
		queryKey: ["/api/derivatives/strategies"],
	});

	const { data: expiryCalendar } = useQuery<{
		calendar: { date: string; type: "weekly" | "monthly"; symbols: string[] }[];
	}>({
		queryKey: ["/api/derivatives/expiry-calendar"],
	});

	const greeksMutation = useMutation({
		mutationFn: async (params: {
			spotPrice: number;
			strikePrice: number;
			daysToExpiry: number;
			volatility: number;
			optionType: "call" | "put";
		}) => {
			const res = await apiRequest("/api/derivatives/greeks", {
				method: "POST",
				body: JSON.stringify(params),
				headers: { "Content-Type": "application/json" },
			});
			return res as Greeks;
		},
	});

	const payoffMutation = useMutation({
		mutationFn: async (params: { legs: any[]; spotPrice: number }) => {
			const res = await apiRequest("/api/derivatives/strategy-payoff", {
				method: "POST",
				body: JSON.stringify(params),
				headers: { "Content-Type": "application/json" },
			});
			return res;
		},
	});

	const marginMutation = useMutation({
		mutationFn: async (params: { symbol: string; legs: any[] }) => {
			const res = await apiRequest("/api/derivatives/margin", {
				method: "POST",
				body: JSON.stringify(params),
				headers: { "Content-Type": "application/json" },
			});
			return res;
		},
	});

	const handleSymbolChange = (symbol: string) => {
		setSelectedSymbol(symbol);
		setSelectedExpiry("");
		setStrategyLegs([]);
	};

	const addLegFromOption = (option: OptionData, action: "buy" | "sell") => {
		const newLeg: StrategyLeg = {
			id: Date.now().toString(),
			type: option.optionType === "CE" ? "call" : "put",
			action,
			strikePrice: option.strikePrice,
			quantity: 1,
			premium: option.lastPrice,
			expiryDate: option.expiryDate,
		};
		setStrategyLegs([...strategyLegs, newLeg]);
		toast({
			title: "Leg Added",
			description: `${action === "buy" ? "Buy" : "Sell"} ${option.optionType} ${option.strikePrice} @ ₹${option.lastPrice.toFixed(2)}`,
		});
	};

	const removeLeg = (id: string) => {
		setStrategyLegs(strategyLegs.filter((leg) => leg.id !== id));
	};

	const updateLegQuantity = (id: string, quantity: number) => {
		setStrategyLegs(
			strategyLegs.map((leg) => (leg.id === id ? { ...leg, quantity } : leg)),
		);
	};

	const calculatePayoff = () => {
		if (strategyLegs.length === 0 || !optionsChain) return;

		const legs = strategyLegs.map((leg) => ({
			type: leg.type,
			action: leg.action,
			strikePrice: leg.strikePrice,
			quantity: leg.quantity * (symbolsData?.lotSizes[selectedSymbol] || 1),
			premium: leg.premium,
		}));

		payoffMutation.mutate({ legs, spotPrice: optionsChain.underlyingValue });
		marginMutation.mutate({ symbol: selectedSymbol, legs });
	};

	const getATMStrike = () => {
		if (!optionsChain) return 0;
		const interval = selectedSymbol === "BANKNIFTY" ? 100 : 50;
		return Math.round(optionsChain.underlyingValue / interval) * interval;
	};

	const filteredCalls =
		optionsChain?.options.calls.filter((c) => {
			if (!showITM) return c.strikePrice >= getATMStrike();
			return true;
		}) || [];

	const filteredPuts =
		optionsChain?.options.puts.filter((p) => {
			if (!showITM) return p.strikePrice <= getATMStrike();
			return true;
		}) || [];

	const formatNumber = (num: number) => {
		if (num >= 10000000) return (num / 10000000).toFixed(2) + " Cr";
		if (num >= 100000) return (num / 100000).toFixed(2) + " L";
		if (num >= 1000) return (num / 1000).toFixed(2) + " K";
		return num.toFixed(0);
	};

	return (
		<div className="space-y-6">
			<SebiFnoRiskDisclosureModal />
			<SebiFnoRiskBanner />
			<div className="flex items-center justify-between">
				<div>
					<h1 className="text-3xl font-bold" data-testid="text-page-title">
						F&O Analytics
					</h1>
					<p className="text-muted-foreground">
						Futures & Options analysis with Greeks and strategy builder
					</p>
				</div>
				<div className="flex items-center gap-4">
					<Select value={selectedSymbol} onValueChange={handleSymbolChange}>
						<SelectTrigger className="w-48" data-testid="select-symbol">
							<SelectValue placeholder="Select Symbol" />
						</SelectTrigger>
						<SelectContent>
							{symbolsData?.symbols.map((symbol) => (
								<SelectItem key={symbol} value={symbol}>
									{symbol}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<Button
						variant="outline"
						onClick={() => refetchChain()}
						data-testid="button-refresh"
					>
						<RefreshCw className="h-4 w-4 mr-2" />
						Refresh
					</Button>
				</div>
			</div>

			{optionsChain && (
				<div className="grid grid-cols-4 gap-4">
					<Card>
						<CardContent className="p-4">
							<div className="flex items-center justify-between">
								<span className="text-sm text-muted-foreground">
									Spot Price
								</span>
								<Activity className="h-4 w-4 text-muted-foreground" />
							</div>
							<p className="text-2xl font-bold" data-testid="text-spot-price">
								₹
								{optionsChain.underlyingValue.toLocaleString("en-IN", {
									maximumFractionDigits: 2,
								})}
							</p>
						</CardContent>
					</Card>
					<Card>
						<CardContent className="p-4">
							<div className="flex items-center justify-between">
								<span className="text-sm text-muted-foreground">
									ATM Strike
								</span>
								<Target className="h-4 w-4 text-muted-foreground" />
							</div>
							<p className="text-2xl font-bold" data-testid="text-atm-strike">
								{getATMStrike()}
							</p>
						</CardContent>
					</Card>
					<Card>
						<CardContent className="p-4">
							<div className="flex items-center justify-between">
								<span className="text-sm text-muted-foreground">Lot Size</span>
								<Layers className="h-4 w-4 text-muted-foreground" />
							</div>
							<p className="text-2xl font-bold" data-testid="text-lot-size">
								{symbolsData?.lotSizes[selectedSymbol] || "-"}
							</p>
						</CardContent>
					</Card>
					<Card>
						<CardContent className="p-4">
							<div className="flex items-center justify-between">
								<span className="text-sm text-muted-foreground">Expiry</span>
								<Calendar className="h-4 w-4 text-muted-foreground" />
							</div>
							<Select
								value={selectedExpiry || optionsChain.expiryDates[0]}
								onValueChange={setSelectedExpiry}
							>
								<SelectTrigger className="mt-1" data-testid="select-expiry">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{optionsChain.expiryDates.map((exp) => (
										<SelectItem key={exp} value={exp}>
											{new Date(exp).toLocaleDateString("en-IN", {
												day: "2-digit",
												month: "short",
											})}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</CardContent>
					</Card>
				</div>
			)}

			<Tabs defaultValue="chain" className="space-y-4">
				<ScrollableTabsList>
					<TabsTrigger value="chain" data-testid="tab-chain">
						<BarChart3 className="h-4 w-4 mr-2" />
						Options Chain
					</TabsTrigger>
					<TabsTrigger value="futures" data-testid="tab-futures">
						<TrendingUp className="h-4 w-4 mr-2" />
						Futures
					</TabsTrigger>
					<TabsTrigger value="strategy" data-testid="tab-strategy">
						<Layers className="h-4 w-4 mr-2" />
						Strategy Builder
					</TabsTrigger>
					<TabsTrigger value="greeks" data-testid="tab-greeks">
						<Calculator className="h-4 w-4 mr-2" />
						Greeks Calculator
					</TabsTrigger>
					<TabsTrigger value="calendar" data-testid="tab-calendar">
						<Calendar className="h-4 w-4 mr-2" />
						Expiry Calendar
					</TabsTrigger>
					<TabsTrigger value="long-short" data-testid="tab-long-short">
						<Sparkles className="h-4 w-4 mr-2 text-indigo-500" />
						Long-Short Algos
					</TabsTrigger>
				</ScrollableTabsList>

				<TabsContent value="chain" className="space-y-4">
					{/* Multi-Expiry Term Structure & Advisor Profit Analyzer Ribbon (M1 · M2 · M3) */}
					{multiExpiryData && multiExpiryData.calls && multiExpiryData.calls.length > 0 && (
						<Card className="border-primary/20 bg-gradient-to-b from-primary/5 via-background to-background">
							<CardHeader className="pb-3">
								<div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
									<div>
										<div className="flex items-center gap-2">
											<CardTitle className="text-lg flex items-center gap-2">
												<Layers className="h-5 w-5 text-primary" />
												Multi-Expiry Term Structure & Profit Analyzer
											</CardTitle>
											<Badge variant="outline" className="text-xs border-primary/40 bg-primary/10 text-primary">
												Institutional Advisor View
											</Badge>
										</div>
										<CardDescription className="text-xs mt-1">
											Term structure comparison for ATM {multiExpiryOptionType === "CE" ? "Calls (Directional Breakout)" : "Puts (Downside Hedge)"} across <strong>Near Month (M1)</strong>, <strong>Next Month (M2)</strong>, and <strong>Far Month (M3)</strong>. Dispatch optimal tenure to clients.
										</CardDescription>
									</div>

									<div className="flex flex-wrap items-center gap-3">
										{/* CE / PE Segmented Toggle */}
										<div className="flex items-center bg-muted/60 p-1 rounded-lg border border-border">
											<Button
												size="sm"
												variant={multiExpiryOptionType === "CE" ? "default" : "ghost"}
												className="h-7 text-xs px-2.5 font-medium"
												onClick={() => setMultiExpiryOptionType("CE")}
											>
												Calls (CE) · Breakout
											</Button>
											<Button
												size="sm"
												variant={multiExpiryOptionType === "PE" ? "default" : "ghost"}
												className="h-7 text-xs px-2.5 font-medium"
												onClick={() => setMultiExpiryOptionType("PE")}
											>
												Puts (PE) · Downside Hedge
											</Button>
										</div>

										<div className="flex items-center gap-2 text-xs text-muted-foreground">
											<span>Spot: <strong className="text-foreground">₹{multiExpiryData.spotPrice.toLocaleString("en-IN")}</strong></span>
											<span>•</span>
											<span>Lot: <strong className="text-foreground">{multiExpiryData.lotSize}</strong></span>
										</div>
									</div>
								</div>
							</CardHeader>
							<CardContent className="space-y-4">
								<div className="grid grid-cols-1 md:grid-cols-3 gap-4">
									{multiExpiryData.calls.map((call) => {
										const isSelected = selectedExpiry === call.expiryDate;
										return (
											<div
												key={call.expiryDate}
												className={`rounded-xl border p-4 transition-all relative flex flex-col justify-between ${
													call.isRecommended
														? "border-primary/60 bg-primary/[0.04] shadow-sm ring-1 ring-primary/20"
														: "border-border/60 bg-card hover:border-border"
												}`}
											>
												{call.isRecommended && (
													<div className="absolute -top-2.5 right-3">
														<Badge className="bg-primary text-primary-foreground text-[10px] font-semibold px-2 py-0.5 shadow-sm flex items-center gap-1">
															<Sparkles className="h-3 w-3" />
															Recommended Tenure
														</Badge>
													</div>
												)}

												<div>
													<div className="flex items-start justify-between gap-2 mb-2">
														<div>
															<div className="font-semibold text-sm flex items-center gap-1.5">
																<span>{call.tenureLabel}</span>
																<span className="text-xs text-muted-foreground font-normal">
																	({call.monthName})
																</span>
															</div>
															<div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
																<Clock className="h-3 w-3" />
																<span>Expiry: {call.expiryDate}</span>
																<span className="font-medium text-foreground">({call.dte} DTE)</span>
															</div>
														</div>
														<div className="flex flex-col items-end gap-1">
															<Badge
																variant={call.badge.includes("Optimal") || call.badge.includes("Recommended") ? "default" : "secondary"}
																className="text-[10px] whitespace-nowrap"
															>
																{call.badge}
															</Badge>
															{typeof call.thetaReductionPct === "number" && call.thetaReductionPct > 0 && (
																<Badge variant="outline" className="text-[9px] px-1.5 py-0 border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-medium">
																	-{call.thetaReductionPct}% Theta Drag vs M1
																</Badge>
															)}
														</div>
													</div>

													{/* Strike & Premium */}
													<div className="mt-3 p-2.5 rounded-lg bg-muted/40 border border-muted flex items-center justify-between">
														<div>
															<div className="text-xs text-muted-foreground font-medium">Strike (ATM)</div>
															<div className="text-base font-bold tracking-tight">
																{call.strikePrice} {multiExpiryOptionType}
															</div>
														</div>
														<div className="text-right">
															<div className="text-xs text-muted-foreground font-medium">LTP (Lot Cost)</div>
															<div className="text-base font-bold text-primary">
																₹{call.premium.toFixed(1)}
																<span className="text-[11px] font-normal text-muted-foreground ml-1">
																	(₹{Math.round(call.totalCostPerLot).toLocaleString("en-IN")})
																</span>
															</div>
														</div>
													</div>

													{/* Quantitative & Greeks Metrics */}
													<div className="mt-3 grid grid-cols-2 gap-2 text-xs">
														<div className="p-2 rounded bg-background border border-border/50">
															<div className="text-muted-foreground text-[10px]">Daily Theta Cost</div>
															<div className={`font-semibold text-xs mt-0.5 ${
																call.dailyThetaCostPerLot > 1000
																	? "text-red-500 font-bold"
																	: call.dailyThetaCostPerLot < 400
																	? "text-emerald-500 font-bold"
																	: "text-amber-500"
															}`}>
																₹{Math.round(call.dailyThetaCostPerLot).toLocaleString("en-IN")}/day
															</div>
															<div className="text-[9px] text-muted-foreground">per lot decay</div>
														</div>
														<div className="p-2 rounded bg-background border border-border/50">
															<div className="text-muted-foreground text-[10px]">Req. Move to BE</div>
															<div className="font-semibold text-xs mt-0.5 text-foreground">
																{call.breakevenMovePct > 0 ? `+${call.breakevenMovePct.toFixed(2)}%` : `${call.breakevenMovePct.toFixed(2)}%`}
															</div>
															<div className="text-[9px] text-muted-foreground">BE: ₹{Math.round(call.breakeven).toLocaleString("en-IN")}</div>
														</div>
														<div className="p-2 rounded bg-background border border-border/50">
															<div className="text-muted-foreground text-[10px]">Probability of Profit</div>
															<div className="font-semibold text-xs mt-0.5 text-foreground">
																{call.pop}%
															</div>
															<div className="text-[9px] text-muted-foreground">Delta: {call.delta.toFixed(2)}</div>
														</div>
														<div className="p-2 rounded bg-background border border-border/50">
															<div className="text-muted-foreground text-[10px]">Vega / IV</div>
															<div className="font-semibold text-xs mt-0.5 text-foreground">
																{call.vega.toFixed(1)} / {(call.impliedVolatility * 100).toFixed(1)}%
															</div>
															<div className="text-[9px] text-muted-foreground">IV Volatility</div>
														</div>
													</div>

													{/* Institutional Note */}
													<div className="mt-3 text-xs p-2 rounded bg-muted/20 border border-border/40 text-muted-foreground leading-relaxed">
														<span className="font-semibold text-foreground mr-1">Institutional Note:</span>
														{call.profitVerdict}
													</div>
												</div>

												{/* Action Buttons: Set In Chain & 1-Click Client Dispatch */}
												<div className="mt-4 pt-2 border-t border-border/50 grid grid-cols-2 gap-2">
													<Button
														size="sm"
														variant={isSelected ? "default" : "outline"}
														className="text-xs h-8 flex items-center justify-center gap-1"
														onClick={() => setSelectedExpiry(call.expiryDate)}
													>
														{isSelected ? (
															<>
																<CheckCircle2 className="h-3.5 w-3.5" />
																Active in Chain
															</>
														) : (
															<>
																<ArrowRight className="h-3.5 w-3.5" />
																Chain ({call.expiryDate.slice(5)})
															</>
														)}
													</Button>

													<Button
														size="sm"
														className="text-xs h-8 flex items-center justify-center gap-1 bg-indigo-600 hover:bg-indigo-700 text-white font-medium"
														onClick={() => {
															setSelectedAlgoSignal({
																id: `multi-expiry-${selectedSymbol}-${call.expiryDate}-${multiExpiryOptionType}`,
																title: `${call.tenureLabel} ATM ${multiExpiryOptionType} (${selectedSymbol} ${call.strikePrice})`,
																pairName: selectedSymbol,
																legs: [
																	{
																		action: "BUY",
																		type: multiExpiryOptionType,
																		strikePrice: call.strikePrice,
																		premium: call.premium,
																		quantity: call.lotSize,
																	},
																],
																summary: `${call.badge} - ${call.profitVerdict}`,
																recommendedAction: "BUY",
																entryPrice: call.premium,
																targetPrice: call.targetPrice,
																stopLoss: call.stoplossPrice,
																popScore: call.pop,
																tenure: call.tenure,
																expiry: call.expiryDate,
															});
															setIsDispatchModalOpen(true);
														}}
													>
														<Send className="h-3.5 w-3.5" />
														Dispatch Pick
													</Button>
												</div>
											</div>
										);
									})}
								</div>

								{/* Institutional Insight Footer Banner */}
								<div className="p-3 rounded-lg bg-blue-500/10 border border-blue-500/20 text-xs flex items-start gap-2.5 text-blue-900 dark:text-blue-200">
									<Info className="h-4 w-4 mt-0.5 text-blue-600 dark:text-blue-400 shrink-0" />
									<div className="leading-relaxed">
										<strong className="font-semibold">Institutional Advisor Guidance:</strong> {multiExpiryData.strategicSummary}
									</div>
								</div>
							</CardContent>
						</Card>
					)}

					<Card>
						<CardHeader className="pb-2">
							<div className="flex items-center justify-between">
								<CardTitle>Options Chain - {selectedSymbol}</CardTitle>
								<div className="flex items-center gap-2">
									<Label className="text-sm">Show ITM</Label>
									<Switch
										checked={showITM}
										onCheckedChange={setShowITM}
										data-testid="switch-itm"
									/>
								</div>
							</div>
							<CardDescription>
								Click on premium to add to strategy
							</CardDescription>
						</CardHeader>
						<CardContent>
							{isLoadingChain ? (
								<div className="flex items-center justify-center h-64">
									<RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
								</div>
							) : (
								<div className="overflow-x-auto">
									<Table>
										<TableHeader>
											<TableRow className="bg-green-50 dark:bg-green-950">
												<TableHead className="text-center">OI</TableHead>
												<TableHead className="text-center">Chg OI</TableHead>
												<TableHead className="text-center">Volume</TableHead>
												<TableHead className="text-center">IV%</TableHead>
												<TableHead className="text-center text-green-600">
													CALLS
												</TableHead>
												<TableHead className="text-center font-bold bg-muted">
													STRIKE
												</TableHead>
												<TableHead className="text-center text-red-600">
													PUTS
												</TableHead>
												<TableHead className="text-center">IV%</TableHead>
												<TableHead className="text-center">Volume</TableHead>
												<TableHead className="text-center">Chg OI</TableHead>
												<TableHead className="text-center">OI</TableHead>
											</TableRow>
										</TableHeader>
										<TableBody>
											{optionsChain?.strikePrices.slice(5, 26).map((strike) => {
												const call = filteredCalls.find(
													(c) => c.strikePrice === strike,
												);
												const put = filteredPuts.find(
													(p) => p.strikePrice === strike,
												);
												const isATM = strike === getATMStrike();
												const isITMCall =
													strike < (optionsChain?.underlyingValue || 0);
												const isITMPut =
													strike > (optionsChain?.underlyingValue || 0);

												return (
													<TableRow
														key={strike}
														className={`${isATM ? "bg-yellow-50 dark:bg-yellow-950" : ""}`}
													>
														<TableCell
															className={`text-center text-xs ${isITMCall ? "bg-green-50 dark:bg-green-950/50" : ""}`}
														>
															{call ? formatNumber(call.openInterest) : "-"}
														</TableCell>
														<TableCell
															className={`text-center text-xs ${isITMCall ? "bg-green-50 dark:bg-green-950/50" : ""} ${call?.changeinOpenInterest && call.changeinOpenInterest > 0 ? "text-green-600" : "text-red-600"}`}
														>
															{call
																? formatNumber(call.changeinOpenInterest)
																: "-"}
														</TableCell>
														<TableCell
															className={`text-center text-xs ${isITMCall ? "bg-green-50 dark:bg-green-950/50" : ""}`}
														>
															{call
																? formatNumber(call.totalTradedVolume)
																: "-"}
														</TableCell>
														<TableCell
															className={`text-center text-xs ${isITMCall ? "bg-green-50 dark:bg-green-950/50" : ""}`}
														>
															{call ? call.impliedVolatility.toFixed(1) : "-"}
														</TableCell>
														<TableCell
															className={`text-center ${isITMCall ? "bg-green-50 dark:bg-green-950/50" : ""}`}
														>
															{call && (
																<div className="flex items-center justify-center gap-1">
																	<Button
																		variant="ghost"
																		size="sm"
																		className="h-6 px-2 text-green-600 hover:bg-green-100 dark:bg-green-900/30"
																		onClick={() =>
																			addLegFromOption(call, "buy")
																		}
																		data-testid={`button-buy-call-${strike}`}
																	>
																		B
																	</Button>
																	<span
																		className={`font-medium ${call.pChange >= 0 ? "text-green-600" : "text-red-600"}`}
																	>
																		{call.lastPrice.toFixed(2)}
																	</span>
																	<Button
																		variant="ghost"
																		size="sm"
																		className="h-6 px-2 text-red-600 hover:bg-red-100 dark:bg-red-900/30"
																		onClick={() =>
																			addLegFromOption(call, "sell")
																		}
																		data-testid={`button-sell-call-${strike}`}
																	>
																		S
																	</Button>
																</div>
															)}
														</TableCell>
														<TableCell className="text-center font-bold bg-muted">
															{strike}
															{isATM && (
																<Badge
																	variant="outline"
																	className="ml-1 text-xs"
																>
																	ATM
																</Badge>
															)}
														</TableCell>
														<TableCell
															className={`text-center ${isITMPut ? "bg-red-50 dark:bg-red-950/50" : ""}`}
														>
															{put && (
																<div className="flex items-center justify-center gap-1">
																	<Button
																		variant="ghost"
																		size="sm"
																		className="h-6 px-2 text-green-600 hover:bg-green-100 dark:bg-green-900/30"
																		onClick={() => addLegFromOption(put, "buy")}
																		data-testid={`button-buy-put-${strike}`}
																	>
																		B
																	</Button>
																	<span
																		className={`font-medium ${put.pChange >= 0 ? "text-green-600" : "text-red-600"}`}
																	>
																		{put.lastPrice.toFixed(2)}
																	</span>
																	<Button
																		variant="ghost"
																		size="sm"
																		className="h-6 px-2 text-red-600 hover:bg-red-100 dark:bg-red-900/30"
																		onClick={() =>
																			addLegFromOption(put, "sell")
																		}
																		data-testid={`button-sell-put-${strike}`}
																	>
																		S
																	</Button>
																</div>
															)}
														</TableCell>
														<TableCell
															className={`text-center text-xs ${isITMPut ? "bg-red-50 dark:bg-red-950/50" : ""}`}
														>
															{put ? put.impliedVolatility.toFixed(1) : "-"}
														</TableCell>
														<TableCell
															className={`text-center text-xs ${isITMPut ? "bg-red-50 dark:bg-red-950/50" : ""}`}
														>
															{put ? formatNumber(put.totalTradedVolume) : "-"}
														</TableCell>
														<TableCell
															className={`text-center text-xs ${isITMPut ? "bg-red-50 dark:bg-red-950/50" : ""} ${put?.changeinOpenInterest && put.changeinOpenInterest > 0 ? "text-green-600" : "text-red-600"}`}
														>
															{put
																? formatNumber(put.changeinOpenInterest)
																: "-"}
														</TableCell>
														<TableCell
															className={`text-center text-xs ${isITMPut ? "bg-red-50 dark:bg-red-950/50" : ""}`}
														>
															{put ? formatNumber(put.openInterest) : "-"}
														</TableCell>
													</TableRow>
												);
											})}
										</TableBody>
									</Table>
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				<TabsContent value="futures" className="space-y-4">
					<Card>
						<CardHeader>
							<CardTitle>Futures - {selectedSymbol}</CardTitle>
							<CardDescription>
								Current, Next, and Far month contracts
							</CardDescription>
						</CardHeader>
						<CardContent>
							{isLoadingFutures ? (
								<div className="flex items-center justify-center h-32">
									<RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
								</div>
							) : (
								<div className="grid grid-cols-3 gap-4">
									{futuresData?.futures.map((fut, idx) => (
										<Card
											key={fut.expiryDate}
											className={idx === 0 ? "border-primary" : ""}
										>
											<CardHeader className="pb-2">
												<div className="flex items-center justify-between">
													<CardTitle className="text-lg">
														{["Current", "Next", "Far"][idx]} Month
													</CardTitle>
													{idx === 0 && <Badge>Active</Badge>}
												</div>
												<CardDescription>
													{new Date(fut.expiryDate).toLocaleDateString(
														"en-IN",
														{ day: "2-digit", month: "short", year: "numeric" },
													)}
												</CardDescription>
											</CardHeader>
											<CardContent className="space-y-4">
												<div className="flex items-center justify-between">
													<span className="text-2xl font-bold">
														₹
														{fut.lastPrice.toLocaleString("en-IN", {
															maximumFractionDigits: 2,
														})}
													</span>
													<Badge
														variant={
															fut.pChange >= 0 ? "default" : "destructive"
														}
														className="flex items-center gap-1"
													>
														{fut.pChange >= 0 ? (
															<TrendingUp className="h-3 w-3" />
														) : (
															<TrendingDown className="h-3 w-3" />
														)}
														{fut.pChange.toFixed(2)}%
													</Badge>
												</div>
												<Separator />
												<div className="grid grid-cols-2 gap-2 text-sm">
													<div>
														<span className="text-muted-foreground">Basis</span>
														<p
															className={`font-medium ${fut.basis >= 0 ? "text-green-600" : "text-red-600"}`}
														>
															₹{fut.basis.toFixed(2)} ({fut.basisPct.toFixed(2)}
															%)
														</p>
													</div>
													<div>
														<span className="text-muted-foreground">OI</span>
														<p className="font-medium">
															{formatNumber(fut.openInterest)}
														</p>
													</div>
													<div>
														<span className="text-muted-foreground">
															Volume
														</span>
														<p className="font-medium">
															{formatNumber(fut.totalTradedVolume)}
														</p>
													</div>
													<div>
														<span className="text-muted-foreground">
															OI Change
														</span>
														<p
															className={`font-medium ${fut.changeinOpenInterest >= 0 ? "text-green-600" : "text-red-600"}`}
														>
															{formatNumber(fut.changeinOpenInterest)}
														</p>
													</div>
												</div>
											</CardContent>
										</Card>
									))}
								</div>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				<TabsContent value="strategy" className="space-y-4">
					<div className="grid grid-cols-2 gap-4">
						<Card>
							<CardHeader>
								<CardTitle>Strategy Builder</CardTitle>
								<CardDescription>
									Build multi-leg options strategies
								</CardDescription>
							</CardHeader>
							<CardContent className="space-y-4">
								{strategyLegs.length === 0 ? (
									<div className="text-center py-8 text-muted-foreground">
										<Layers className="h-12 w-12 mx-auto mb-4 opacity-50" />
										<p>No legs added yet</p>
										<p className="text-sm">
											Click on options in the chain to add legs
										</p>
									</div>
								) : (
									<>
										<Table>
											<TableHeader>
												<TableRow>
													<TableHead>Type</TableHead>
													<TableHead>Strike</TableHead>
													<TableHead>Action</TableHead>
													<TableHead>Qty</TableHead>
													<TableHead>Premium</TableHead>
													<TableHead />
												</TableRow>
											</TableHeader>
											<TableBody>
												{strategyLegs.map((leg) => (
													<TableRow key={leg.id}>
														<TableCell>
															<Badge
																variant={
																	leg.type === "call" ? "default" : "secondary"
																}
															>
																{(leg.type || "call").toUpperCase()}
															</Badge>
														</TableCell>
														<TableCell>{leg.strikePrice}</TableCell>
														<TableCell>
															<Badge
																variant={
																	leg.action === "buy"
																		? "outline"
																		: "destructive"
																}
															>
																{(leg.action || "buy").toUpperCase()}
															</Badge>
														</TableCell>
														<TableCell>
															<Input
																type="number"
																value={leg.quantity}
																onChange={(e) =>
																	updateLegQuantity(
																		leg.id,
																		Number.parseInt(e.target.value, 10) || 1,
																	)
																}
																className="w-16 h-8"
																min={1}
																data-testid={`input-qty-${leg.id}`}
															/>
														</TableCell>
														<TableCell>₹{leg.premium.toFixed(2)}</TableCell>
														<TableCell>
															<Button
																variant="ghost"
																size="sm"
																onClick={() => removeLeg(leg.id)}
																data-testid={`button-remove-${leg.id}`}
															>
																<Trash2 className="h-4 w-4 text-red-500" />
															</Button>
														</TableCell>
													</TableRow>
												))}
											</TableBody>
										</Table>
										<Button
											onClick={calculatePayoff}
											className="w-full"
											data-testid="button-analyze"
										>
											<Sparkles className="h-4 w-4 mr-2" />
											Analyze Strategy
										</Button>
									</>
								)}
							</CardContent>
						</Card>

						<Card>
							<CardHeader>
								<div className="flex items-center justify-between flex-wrap gap-2">
									<div>
										<CardTitle>Popular Strategies</CardTitle>
										<CardDescription>Pre-built institutional option strategies</CardDescription>
									</div>
									<div className="flex items-center gap-1 bg-muted p-0.5 rounded-lg text-xs">
										<button
											type="button"
											onClick={() => setStrategyFilter("all")}
											className={`px-2 py-1 rounded-md transition-colors ${
												strategyFilter === "all"
													? "bg-background text-foreground font-semibold shadow-sm"
													: "text-muted-foreground hover:text-foreground"
											}`}
										>
											All ({strategiesData?.strategies.length ?? 0})
										</button>
										<button
											type="button"
											onClick={() => setStrategyFilter("seller")}
											className={`px-2 py-1 rounded-md transition-colors ${
												strategyFilter === "seller"
													? "bg-background text-emerald-700 dark:text-emerald-400 font-semibold shadow-sm"
													: "text-muted-foreground hover:text-foreground"
											}`}
										>
											Sellers (Credit)
										</button>
										<button
											type="button"
											onClick={() => setStrategyFilter("buyer")}
											className={`px-2 py-1 rounded-md transition-colors ${
												strategyFilter === "buyer"
													? "bg-background text-sky-700 dark:text-sky-400 font-semibold shadow-sm"
													: "text-muted-foreground hover:text-foreground"
											}`}
										>
											Buyers (Debit)
										</button>
									</div>
								</div>
							</CardHeader>
							<CardContent>
								<div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
									{strategiesData?.strategies
										.filter((s) => {
											if (strategyFilter === "seller") return s.archetype === "seller" || s.isCredit;
											if (strategyFilter === "buyer") return s.archetype === "buyer" || !s.isCredit;
											return true;
										})
										.map((strategy) => (
											<button
												type="button"
												key={strategy.name}
												onClick={() => {
													// Load strategy legs into builder
													if (strategy.legs && selectedExpiry) {
														const atm = optionsChain?.underlyingValue || 25000;
														const newLegs: StrategyLeg[] = strategy.legs.map((leg, idx) => ({
															id: `leg-${Date.now()}-${idx}`,
															type: leg.type as "call" | "put",
															action: leg.action as "buy" | "sell",
															strikePrice: Math.round(atm / 50) * 50 + (idx * 50),
															expiryDate: selectedExpiry,
															quantity: 1,
															premium: 50,
														}));
														setStrategyLegs(newLegs);
													}
												}}
												className="w-full text-left flex items-center justify-between p-3 rounded-lg border hover:bg-muted/50 cursor-pointer transition-colors"
											>
												<div className="space-y-0.5">
													<div className="flex items-center gap-1.5 flex-wrap">
														<p className="font-medium text-sm text-foreground">{strategy.name}</p>
														{strategy.isCredit || strategy.archetype === "seller" ? (
															<Badge variant="outline" className="text-[9px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800">
																Credit / Seller
															</Badge>
														) : (
															<Badge variant="outline" className="text-[9px] bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-800">
																Debit / Buyer
															</Badge>
														)}
													</div>
													<p className="text-xs text-muted-foreground">
														{strategy.description}
													</p>
												</div>
												<div className="flex items-center gap-2 shrink-0">
													<Badge
														variant={
															strategy.outlook === "bullish"
																? "default"
																: strategy.outlook === "bearish"
																	? "destructive"
																	: strategy.outlook === "volatile"
																		? "secondary"
																		: "outline"
														}
														className="capitalize text-xs"
													>
														{strategy.outlook}
													</Badge>
													<ChevronRight className="h-4 w-4 text-muted-foreground" />
												</div>
											</button>
										))}
								</div>
							</CardContent>
						</Card>
					</div>

					{payoffMutation.data && (
						<Card>
							<CardHeader>
								<div className="flex items-center justify-between">
									<div>
										<CardTitle>{payoffMutation.data.strategy}</CardTitle>
										<CardDescription>Payoff analysis at expiry</CardDescription>
									</div>
									{marginMutation.data && (
										<div className="text-right">
											<p className="text-sm text-muted-foreground">
												Total Margin Required
											</p>
											<p className="text-xl font-bold">
												₹
												{marginMutation.data.totalMargin.toLocaleString(
													"en-IN",
												)}
											</p>
										</div>
									)}
								</div>
							</CardHeader>
							<CardContent>
								<div className="grid grid-cols-4 gap-4 mb-6">
									<div className="p-4 rounded-lg bg-green-50 dark:bg-green-950">
										<p className="text-sm text-muted-foreground">Max Profit</p>
										<p className="text-xl font-bold text-green-600">
											{payoffMutation.data.maxProfit === "unlimited"
												? "Unlimited"
												: `₹${payoffMutation.data.maxProfit.toLocaleString("en-IN")}`}
										</p>
									</div>
									<div className="p-4 rounded-lg bg-red-50 dark:bg-red-950">
										<p className="text-sm text-muted-foreground">Max Loss</p>
										<p className="text-xl font-bold text-red-600">
											{payoffMutation.data.maxLoss === "unlimited"
												? "Unlimited"
												: `₹${Math.abs(payoffMutation.data.maxLoss).toLocaleString("en-IN")}`}
										</p>
									</div>
									<div className="p-4 rounded-lg bg-muted">
										<p className="text-sm text-muted-foreground">Breakeven</p>
										<p className="text-xl font-bold">
											{payoffMutation.data.breakeven.length > 0
												? payoffMutation.data.breakeven
														.map((b: number) => b.toFixed(0))
														.join(", ")
												: "-"}
										</p>
									</div>
									{marginMutation.data && (
										<div className="p-4 rounded-lg bg-muted">
											<p className="text-sm text-muted-foreground">Premium</p>
											<p className="text-xl font-bold">
												₹{marginMutation.data.premium.toLocaleString("en-IN")}
											</p>
										</div>
									)}
								</div>
								<ResponsiveContainer width="100%" height={300}>
									<AreaChart data={payoffMutation.data.payoffData}>
										<CartesianGrid strokeDasharray="3 3" />
										<XAxis
											dataKey="price"
											tickFormatter={(v) => v.toFixed(0)}
										/>
										<YAxis tickFormatter={(v) => `₹${v.toFixed(0)}`} />
										<Tooltip
											formatter={(value: number) => [
												`₹${value.toFixed(2)}`,
												"P&L",
											]}
											labelFormatter={(label) => `Spot: ${label}`}
										/>
										<ReferenceLine y={0} stroke="#666" strokeDasharray="3 3" />
										<defs>
											<linearGradient
												id="profitGradient"
												x1="0"
												y1="0"
												x2="0"
												y2="1"
											>
												<stop
													offset="0%"
													stopColor="#22c55e"
													stopOpacity={0.3}
												/>
												<stop
													offset="50%"
													stopColor="#22c55e"
													stopOpacity={0}
												/>
												<stop
													offset="50%"
													stopColor="#ef4444"
													stopOpacity={0}
												/>
												<stop
													offset="100%"
													stopColor="#ef4444"
													stopOpacity={0.3}
												/>
											</linearGradient>
										</defs>
										<Area
											type="monotone"
											dataKey="profit"
											stroke="#2563eb"
											fill="url(#profitGradient)"
										/>
									</AreaChart>
								</ResponsiveContainer>
							</CardContent>
						</Card>
					)}
				</TabsContent>

				<TabsContent value="greeks" className="space-y-4">
					<Card>
						<CardHeader>
							<CardTitle>Greeks Calculator</CardTitle>
							<CardDescription>
								Calculate option Greeks using Black-Scholes model
							</CardDescription>
						</CardHeader>
						<CardContent>
							<GreeksCalculator
								spotPrice={optionsChain?.underlyingValue || 0}
								onCalculate={greeksMutation.mutate}
								result={greeksMutation.data}
								isLoading={greeksMutation.isPending}
							/>
						</CardContent>
					</Card>
				</TabsContent>

				<TabsContent value="calendar" className="space-y-4">
					<Card>
						<CardHeader>
							<CardTitle>Expiry Calendar</CardTitle>
							<CardDescription>Upcoming F&O expiry dates</CardDescription>
						</CardHeader>
						<CardContent>
							<div className="space-y-2">
								{expiryCalendar?.calendar.map((exp) => (
									<div
										key={exp.date}
										className="flex items-center justify-between p-4 rounded-lg border"
									>
										<div className="flex items-center gap-4">
											<div
												className={`w-12 h-12 rounded-lg flex items-center justify-center ${exp.type === "monthly" ? "bg-primary text-primary-foreground" : "bg-muted"}`}
											>
												<span className="text-lg font-bold">
													{new Date(exp.date).getDate()}
												</span>
											</div>
											<div>
												<p className="font-medium">
													{new Date(exp.date).toLocaleDateString("en-IN", {
														weekday: "long",
														day: "2-digit",
														month: "short",
														year: "numeric",
													})}
												</p>
												<div className="flex items-center gap-2 mt-1">
													<Badge
														variant={
															exp.type === "monthly" ? "default" : "outline"
														}
													>
														{exp.type}
													</Badge>
													<span className="text-xs text-muted-foreground">
														{exp.symbols.slice(0, 5).join(", ")}
														{exp.symbols.length > 5
															? ` +${exp.symbols.length - 5} more`
															: ""}
													</span>
												</div>
											</div>
										</div>
										<div className="text-right">
											<p className="text-sm text-muted-foreground">
												Days to expiry
											</p>
											<p className="text-xl font-bold">
												{Math.ceil(
													(new Date(exp.date).getTime() - Date.now()) /
														(1000 * 60 * 60 * 24),
												)}
											</p>
										</div>
									</div>
								))}
							</div>
						</CardContent>
					</Card>
				</TabsContent>

				<TabsContent value="long-short" className="space-y-4">
					{/* Policy & Governance Header */}
					<Card className="border-indigo-200 dark:border-indigo-900 bg-gradient-to-r from-indigo-50/70 via-purple-50/40 to-background dark:from-indigo-950/20 dark:via-purple-950/10 dark:to-background">
						<CardContent className="p-4">
							<div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
								<div className="space-y-1">
									<div className="flex items-center gap-2">
										<Badge variant="outline" className="border-indigo-400 text-indigo-700 dark:text-indigo-300 font-semibold text-[11px]">
											<Sparkles className="h-3 w-3 mr-1 text-indigo-500" /> FASP-AI v1.0 Long-Short DSS
										</Badge>
										<Badge variant="secondary" className="text-[10px] bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-medium">
											<ShieldCheck className="h-3 w-3 mr-1" /> SEBI IA Reg 22 Compliant
										</Badge>
										<Badge variant="outline" className="text-[10px] border-purple-300 text-purple-700 dark:text-purple-300">
											BUY-First Margin Relief
										</Badge>
									</div>
									<h2 className="text-lg font-bold text-foreground">
										Quantitative Long-Short & Statistical Arbitrage Engine
									</h2>
									<p className="text-xs text-muted-foreground leading-relaxed max-w-2xl">
										Live 60-session Ornstein-Uhlenbeck cointegration pairs, Cash-Futures basis convergence carry, market-neutral beta-hedged baskets, and VRP volatility spreads.{" "}
										Trades are calculated deterministically and dispatched via <strong>1-Click Approval</strong> under{" "}
										<a
											href="/algo-trading-policy"
											className="underline font-semibold text-indigo-600 dark:text-indigo-400 hover:opacity-80"
										>
											Client Algo Policy &amp; SOP (FINTEK-POL-CLI-ALGO-2026-01)
										</a>.
									</p>
								</div>
								<div className="flex items-center gap-2 self-start md:self-center">
									<div className="text-right pr-3 border-r hidden sm:block">
										<p className="text-[10px] text-muted-foreground uppercase font-semibold">Active Signals</p>
										<p className="text-xl font-bold text-indigo-600 dark:text-indigo-400">{algoSignals.length}</p>
									</div>
									<Button
										variant="outline"
										size="sm"
										onClick={() => {
											void refetchAlgoSignals();
											toast({
												title: "Refreshed Long-Short Engine",
												description: "Re-calibrated OU cointegration Z-scores, Cash-Futures basis carry, and beta ratios against live NSE quotes.",
											});
										}}
										className="h-8 text-xs"
									>
										<RefreshCw className="h-3.5 w-3.5 mr-1" /> Re-scan Pairs
									</Button>
								</div>
							</div>
						</CardContent>
					</Card>

					{/* Signals Grid */}
					{isLoadingAlgoSignals ? (
						<div className="py-12 text-center text-sm text-muted-foreground">
							Computing quantitative factors, Z-scores, and exchange margin relief...
						</div>
					) : (
						<div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
							{algoSignals.map((signal: any) => {
								const zScore = signal.quantitativeFactors?.zScore;
								const beta = signal.quantitativeFactors?.portfolioBeta;
								const halfLife = signal.quantitativeFactors?.halfLifeDays;

								return (
									<Card key={signal.id} className="border hover:shadow-md transition-shadow">
										<CardHeader className="pb-3">
											<div className="flex items-start justify-between gap-2">
												<div>
													<div className="flex items-center gap-2 mb-1">
														<Badge
															variant="outline"
															className={`text-[10px] font-bold uppercase ${
																signal.strategyType === "PAIRS_TRADING"
																	? "border-sky-400 text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/30"
																	: signal.strategyType === "CASH_FUTURES_BASIS_ARBITRAGE"
																		? "border-emerald-400 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30"
																		: signal.strategyType === "MARKET_NEUTRAL_BETA_HEDGE"
																			? "border-purple-400 text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/30"
																			: "border-amber-400 text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30"
															}`}
														>
															{signal.strategyType.replace(/_/g, " ")}
														</Badge>
														<Badge variant="secondary" className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
															{signal.confidenceScore}% Confidence
														</Badge>
													</div>
													<CardTitle className="text-base font-bold">{signal.title}</CardTitle>
													<CardDescription className="text-xs line-clamp-2 mt-1">
														{signal.description}
													</CardDescription>
												</div>
											</div>
										</CardHeader>

										<CardContent className="space-y-3 pt-0">
											{/* Statistical Factors Matrix */}
											<div className="grid grid-cols-4 gap-2 p-2.5 rounded-lg bg-muted/40 text-center text-xs">
												<div>
													<p className="text-[10px] text-muted-foreground">
														{zScore !== undefined ? "Z-Score" : "Portfolio Beta"}
													</p>
													<p className="font-bold text-foreground font-mono">
														{zScore !== undefined ? `${zScore > 0 ? "+" : ""}${zScore}σ` : `${beta > 0 ? "+" : ""}${beta}`}
													</p>
												</div>
												<div>
													<p className="text-[10px] text-muted-foreground">Correlation</p>
													<p className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">
														{signal.quantitativeFactors?.correlation !== undefined
															? Number(signal.quantitativeFactors.correlation).toFixed(2)
															: "0.90"}
													</p>
												</div>
												<div>
													<p className="text-[10px] text-muted-foreground">
														{halfLife ? "Half-Life" : "Max DD"}
													</p>
													<p className="font-bold text-foreground font-mono">
														{halfLife ? `${halfLife}d` : `${signal.quantitativeFactors?.maxDrawdownHistorical}%`}
													</p>
												</div>
												<div>
													<p className="text-[10px] text-muted-foreground">Hedge Relief</p>
													<p className="font-bold text-purple-600 dark:text-purple-400 font-mono">
														{signal.hedgeMarginBenefitPct}%
													</p>
												</div>
											</div>

											{/* Sequenced Legs */}
											<div className="space-y-1.5">
												<div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
													<span>Sequenced Legs (BUY executes 1st for margin relief)</span>
													<span className="font-mono text-[10px]">Lot Size</span>
												</div>
												{signal.legs.map((leg: any, idx: number) => {
													const isBuy = leg.action === "BUY";
													return (
														<div
															key={`${leg.tradingsymbol}-${idx}`}
															className="flex items-center justify-between p-2 rounded border bg-card text-xs font-mono"
														>
															<div className="flex items-center gap-2">
																<Badge
																	variant={isBuy ? "default" : "destructive"}
																	className={`text-[9px] px-1.5 py-0 h-4 font-bold ${
																		isBuy ? "bg-emerald-600 hover:bg-emerald-600" : "bg-rose-600 hover:bg-rose-600"
																	}`}
																>
																	{leg.action}
																</Badge>
																<span className="font-semibold text-foreground">{leg.tradingsymbol}</span>
																<span className="text-[10px] text-muted-foreground">
																	({leg.instrumentType})
																</span>
															</div>
															<div className="text-right">
																<span className="font-bold">₹{leg.currentPrice.toFixed(2)}</span>
																<span className="text-[10px] text-muted-foreground ml-1.5">
																	x{leg.lotSize * leg.quantityRatio}
																</span>
															</div>
														</div>
													);
												})}
											</div>

											{/* Margin Economics & Risk-Reward */}
											<div className="p-2.5 rounded-lg border bg-card flex items-center justify-between text-xs">
												<div>
													<p className="text-[10px] text-muted-foreground">Hedged Margin Required</p>
													<div className="flex items-baseline gap-1.5">
														<span className="text-sm font-bold text-foreground">
															₹{signal.hedgedMarginRequired.toLocaleString("en-IN")}
														</span>
														<span className="text-[10px] line-through text-muted-foreground">
															₹{signal.grossMarginRequired.toLocaleString("en-IN")}
														</span>
													</div>
												</div>
												<div className="text-right">
													<p className="text-[10px] text-muted-foreground">Target / Stop Loss</p>
													<p className="font-semibold">
														<span className="text-emerald-600 dark:text-emerald-400">
															+₹{signal.targetProfit.toLocaleString("en-IN")}
														</span>{" "}
														/{" "}
														<span className="text-rose-600 dark:text-rose-400">
															-₹{signal.stopLoss.toLocaleString("en-IN")}
														</span>
													</p>
												</div>
											</div>

											{/* Action Buttons */}
											<div className="flex items-center justify-end gap-2 pt-1 border-t">
												<Button
													type="button"
													variant="outline"
													size="sm"
													onClick={() => {
														setSelectedAlgoSignal(signal);
														setIsDispatchModalOpen(true);
													}}
													className="h-8 text-xs flex items-center gap-1.5"
												>
													<Send className="h-3.5 w-3.5 text-primary" />
													Dispatch to Clients
												</Button>
												<Button
													type="button"
													size="sm"
													onClick={() => {
														setSelectedAlgoSignal(signal);
														setIsSlideModalOpen(true);
													}}
													className="h-8 text-xs flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
												>
													<Zap className="h-3.5 w-3.5" />
													1-Click Slide Execute
												</Button>
											</div>
										</CardContent>
									</Card>
								);
							})}
						</div>
					)}
				</TabsContent>
			</Tabs>

			{/* Client 1-Click Dispatch Modal */}
			{selectedAlgoSignal && (
				<PartnerClientDispatchModal
					isOpen={isDispatchModalOpen}
					onClose={() => setIsDispatchModalOpen(false)}
					pick={{
						id: selectedAlgoSignal.id,
						title: selectedAlgoSignal.title,
						symbol: selectedAlgoSignal.pairName,
						category: "derivatives",
						strategyType: selectedAlgoSignal.strategyType,
						targetPrice: selectedAlgoSignal.targetProfit,
						stopLoss: selectedAlgoSignal.stopLoss,
						legs: selectedAlgoSignal.legs,
					}}
					formattedMessage={`📊 *FintekPro Long-Short Quantitative Pick*
Strategy: ${selectedAlgoSignal.title}
Pair: ${selectedAlgoSignal.pairName}
Type: ${selectedAlgoSignal.strategyType}

📈 Quantitative Factors:
${selectedAlgoSignal.quantitativeFactors?.zScore ? `• Spread Z-Score: ${selectedAlgoSignal.quantitativeFactors.zScore}σ` : ''}
${selectedAlgoSignal.quantitativeFactors?.portfolioBeta !== undefined ? `• Net Portfolio Beta: ${selectedAlgoSignal.quantitativeFactors.portfolioBeta}` : ''}
• Historical Win Rate: ${selectedAlgoSignal.quantitativeFactors?.historicalWinRate}%
• Hedge Margin Benefit: ${selectedAlgoSignal.hedgeMarginBenefitPct}%

📋 Recommended Sequenced Legs (BUY-First for Margin Relief):
${selectedAlgoSignal.legs.map((l: any) => `• ${l.action} ${l.tradingsymbol} (Lot: ${l.lotSize}) @ ₹${l.currentPrice}`).join('\n')}

🎯 Target Profit: ₹${selectedAlgoSignal.targetProfit?.toLocaleString('en-IN')} | 🛑 Stop Loss: ₹${selectedAlgoSignal.stopLoss?.toLocaleString('en-IN')}
💰 Hedged Margin Required: ₹${selectedAlgoSignal.hedgedMarginRequired?.toLocaleString('en-IN')} (Gross: ₹${selectedAlgoSignal.grossMarginRequired?.toLocaleString('en-IN')})`}
				/>
			)}

			{/* Slide To Confirm / 1-Click Direct Execution Modal */}
			{selectedAlgoSignal && (
				<SlideToConfirmOrderModal
					isOpen={isSlideModalOpen}
					onClose={() => setIsSlideModalOpen(false)}
					strategyName={selectedAlgoSignal.title}
					symbol={selectedAlgoSignal.pairName}
					legs={(selectedAlgoSignal.legs || []).map((l: any, idx: number) => ({
						id: `leg-${idx}`,
						action: l.action,
						type: l.instrumentType,
						strikePrice: l.strikePrice,
						premium: l.currentPrice,
						quantity: l.lotSize * l.quantityRatio,
						name: l.tradingsymbol,
					}))}
					lotSize={selectedAlgoSignal.legs?.[0]?.lotSize || 100}
					recoPrice={selectedAlgoSignal.legs?.[0]?.currentPrice || 100}
					isCreditStrategy={selectedAlgoSignal.strategyType === "VOLATILITY_SPREAD"}
					marginRequired={selectedAlgoSignal.hedgedMarginRequired || 150000}
					maxProfit={selectedAlgoSignal.targetProfit || 25000}
					maxLoss={selectedAlgoSignal.stopLoss || 12000}
					onOrderSuccess={(details) => {
						toast({
							title: "Long-Short Basket Executed",
							description: `Idempotent execution confirmed for ${details.strategyName} (${details.orderId}).`,
						});
					}}
				/>
			)}
		</div>
	);
}

function GreeksCalculator({
	spotPrice,
	onCalculate,
	result,
	isLoading,
}: {
	spotPrice: number;
	onCalculate: (params: any) => void;
	result?: Greeks;
	isLoading: boolean;
}) {
	const [strike, setStrike] = useState(spotPrice || 24500);
	const [days, setDays] = useState(7);
	const [iv, setIV] = useState(15);
	const [optionType, setOptionType] = useState<"call" | "put">("call");

	const handleCalculate = () => {
		onCalculate({
			spotPrice,
			strikePrice: strike,
			daysToExpiry: days,
			volatility: iv,
			optionType,
		});
	};

	return (
		<div className="grid grid-cols-2 gap-6">
			<div className="space-y-4">
				<div className="grid grid-cols-2 gap-4">
					<div className="space-y-2">
						<Label>Spot Price</Label>
						<Input
							value={spotPrice.toFixed(2)}
							disabled
							data-testid="input-spot-price"
						/>
					</div>
					<div className="space-y-2">
						<Label>Strike Price</Label>
						<Input
							type="number"
							value={strike}
							onChange={(e) =>
								setStrike(Number.parseFloat(e.target.value) || 0)
							}
							data-testid="input-strike-price"
						/>
					</div>
					<div className="space-y-2">
						<Label>Days to Expiry</Label>
						<Input
							type="number"
							value={days}
							onChange={(e) => setDays(Number.parseInt(e.target.value, 10) || 1)}
							min={1}
							data-testid="input-days"
						/>
					</div>
					<div className="space-y-2">
						<Label>Implied Volatility (%)</Label>
						<Input
							type="number"
							value={iv}
							onChange={(e) => setIV(Number.parseFloat(e.target.value) || 15)}
							data-testid="input-iv"
						/>
					</div>
				</div>
				<div className="space-y-2">
					<Label>Option Type</Label>
					<Select
						value={optionType}
						onValueChange={(v: "call" | "put") => setOptionType(v)}
					>
						<SelectTrigger data-testid="select-option-type">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="call">Call Option (CE)</SelectItem>
							<SelectItem value="put">Put Option (PE)</SelectItem>
						</SelectContent>
					</Select>
				</div>
				<Button
					onClick={handleCalculate}
					disabled={isLoading}
					className="w-full"
					data-testid="button-calculate-greeks"
				>
					{isLoading ? (
						<RefreshCw className="h-4 w-4 mr-2 animate-spin" />
					) : (
						<Calculator className="h-4 w-4 mr-2" />
					)}
					Calculate Greeks
				</Button>
			</div>

			{result && (
				<div className="grid grid-cols-2 gap-4">
					<div className="p-4 rounded-lg bg-blue-50 dark:bg-blue-950">
						<div className="flex items-center gap-2 mb-2">
							<span className="text-2xl font-bold">Δ</span>
							<span className="text-sm text-muted-foreground">Delta</span>
						</div>
						<p className="text-3xl font-bold">{result.delta.toFixed(4)}</p>
						<p className="text-xs text-muted-foreground mt-1">
							Price change per ₹1 move
						</p>
					</div>
					<div className="p-4 rounded-lg bg-purple-50 dark:bg-purple-950">
						<div className="flex items-center gap-2 mb-2">
							<span className="text-2xl font-bold">Γ</span>
							<span className="text-sm text-muted-foreground">Gamma</span>
						</div>
						<p className="text-3xl font-bold">{result.gamma.toFixed(4)}</p>
						<p className="text-xs text-muted-foreground mt-1">
							Delta change per ₹1 move
						</p>
					</div>
					<div className="p-4 rounded-lg bg-red-50 dark:bg-red-950">
						<div className="flex items-center gap-2 mb-2">
							<span className="text-2xl font-bold">Θ</span>
							<span className="text-sm text-muted-foreground">Theta</span>
						</div>
						<p className="text-3xl font-bold">{result.theta.toFixed(2)}</p>
						<p className="text-xs text-muted-foreground mt-1">
							Daily time decay (₹)
						</p>
					</div>
					<div className="p-4 rounded-lg bg-green-50 dark:bg-green-950">
						<div className="flex items-center gap-2 mb-2">
							<span className="text-2xl font-bold">ν</span>
							<span className="text-sm text-muted-foreground">Vega</span>
						</div>
						<p className="text-3xl font-bold">{result.vega.toFixed(2)}</p>
						<p className="text-xs text-muted-foreground mt-1">
							Price change per 1% IV
						</p>
					</div>
					<div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950 col-span-2">
						<div className="flex items-center gap-2 mb-2">
							<span className="text-2xl font-bold">ρ</span>
							<span className="text-sm text-muted-foreground">Rho</span>
						</div>
						<p className="text-3xl font-bold">{result.rho.toFixed(2)}</p>
						<p className="text-xs text-muted-foreground mt-1">
							Price change per 1% interest rate
						</p>
					</div>
				</div>
			)}
		</div>
	);
}
