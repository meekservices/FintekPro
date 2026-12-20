import { useState, useEffect, useRef, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Search,
	X,
	TrendingUp,
	Coins,
	FileText,
	Target,
	ShoppingCart,
	Globe,
	Calculator,
	PieChart,
	ShieldCheck,
	ArrowUpRight,
} from "lucide-react";
import { useLocation } from "wouter";
import { cn } from "@/lib/utils";
import { authedFetch } from "@/lib/queryClient";

interface SearchResult {
	stocks: Array<{ symbol: string; name: string; type: string }>;
	mutualFunds: Array<{ id: string; name: string; type: string }>;
	bonds: Array<{ id: string; name: string; type: string }>;
	goals: Array<{ id: string; name: string; type: string }>;
	orders: Array<{ id: string; symbol: string; type: string }>;
}

type SearchCategory =
	| "all"
	| "stocks"
	| "mutualFunds"
	| "bonds"
	| "goals"
	| "orders";

interface QuickDeskRoute {
	label: string;
	subtitle: string;
	path: string;
	tag: string;
	icon: typeof TrendingUp;
}

const QUICK_DESK_ROUTES: QuickDeskRoute[] = [
	{
		label: "Portfolio Overview & Holdings",
		subtitle: "Multi-asset XIRR, asset allocation & wealth analytics",
		path: "/portfolio",
		tag: "Desk",
		icon: PieChart,
	},
	{
		label: "Indian Equities & Derivatives",
		subtitle: "NSE/BSE quotes, screeners & trade execution",
		path: "/domestic-trading",
		tag: "IN",
		icon: TrendingUp,
	},
	{
		label: "Global & US Markets",
		subtitle: "NYSE/NASDAQ equities, ETFs, RSU & Schedule FA",
		path: "/us-trading",
		tag: "US",
		icon: Globe,
	},
	{
		label: "Mutual Funds & SIPs",
		subtitle: "Direct & regular schemes, rolling returns & comparison",
		path: "/mutual-funds",
		tag: "MF",
		icon: Coins,
	},
	{
		label: "Fixed Income, G-Secs & Corporate Bonds",
		subtitle: "Sovereign yields, YTM ladder & secondary debt market",
		path: "/bonds",
		tag: "Debt",
		icon: FileText,
	},
	{
		label: "Tax, Capital Gains & Compliance",
		subtitle: "ITR, capital gains harvesting & statutory filings",
		path: "/capital-gains-reports",
		tag: "Tax",
		icon: ShieldCheck,
	},
	{
		label: "Institutional Financial Calculators",
		subtitle: "SIP, retirement, DCF, XIRR & loan amortization",
		path: "/financial-calculators",
		tag: "Tools",
		icon: Calculator,
	},
];

/**
 * Institutional Omnibox (`⌘K` / `Ctrl+K`) with debounced multi-asset search,
 * instant desk quick-jump commands, and full keyboard arrow navigation.
 */
export function GlobalSearch() {
	const [query, setQuery] = useState("");
	const [debouncedQuery, setDebouncedQuery] = useState("");
	const [category, setCategory] = useState<SearchCategory>("all");
	const [isOpen, setIsOpen] = useState(false);
	const [activeIndex, setActiveIndex] = useState(0);
	const [, navigate] = useLocation();
	const inputRef = useRef<HTMLInputElement>(null);
	const containerRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const timer = window.setTimeout(() => {
			setDebouncedQuery(query.trim());
		}, 180);
		return () => window.clearTimeout(timer);
	}, [query]);

	const { data, isLoading } = useQuery<{
		success: boolean;
		results: SearchResult;
	}>({
		queryKey: ["/api/features/search", { q: debouncedQuery, category }],
		queryFn: async () => {
			const res = await authedFetch(
				`/api/features/search?q=${encodeURIComponent(debouncedQuery)}&category=${category}`,
			);
			return res.json();
		},
		enabled: debouncedQuery.length >= 3,
		staleTime: 30_000,
	});

	const matchingQuickRoutes = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q) return QUICK_DESK_ROUTES.slice(0, 5);
		return QUICK_DESK_ROUTES.filter(
			(r) =>
				r.label.toLowerCase().includes(q) ||
				r.subtitle.toLowerCase().includes(q) ||
				r.tag.toLowerCase().includes(q),
		);
	}, [query]);

	useEffect(() => {
		setActiveIndex(0);
	}, [query, category, isOpen]);

	useEffect(() => {
		const handleClickOutside = (event: MouseEvent) => {
			if (
				containerRef.current &&
				!containerRef.current.contains(event.target as Node)
			) {
				setIsOpen(false);
			}
		};

		const handleKeyDown = (event: KeyboardEvent) => {
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
				event.preventDefault();
				inputRef.current?.focus();
				setIsOpen(true);
			}
			if (event.key === "Escape") {
				setIsOpen(false);
				inputRef.current?.blur();
			}
		};

		document.addEventListener("mousedown", handleClickOutside);
		document.addEventListener("keydown", handleKeyDown);
		return () => {
			document.removeEventListener("mousedown", handleClickOutside);
			document.removeEventListener("keydown", handleKeyDown);
		};
	}, []);

	const handleResultClick = (type: string, id: string) => {
		setIsOpen(false);
		setQuery("");

		switch (type) {
			case "stock":
				navigate(`/domestic-trading?symbol=${id}`);
				break;
			case "mutual_fund":
				navigate(`/mutual-funds?fund=${id}`);
				break;
			case "bond":
				navigate(`/bonds?id=${id}`);
				break;
			case "goal":
				navigate(`/goals?id=${id}`);
				break;
			case "order":
				navigate(`/orders?id=${id}`);
				break;
			case "route":
				navigate(id);
				break;
		}
	};

	const getCategoryPlaceholder = () => {
		switch (category) {
			case "stocks":
				return "Search tickers or companies…";
			case "mutualFunds":
				return "Search mutual fund schemes…";
			case "bonds":
				return "Search ISIN, G-Secs or corporate bonds…";
			case "goals":
				return "Search wealth goals…";
			case "orders":
				return "Search order book…";
			default:
				return "Search instruments, ISINs, funds or desks…";
		}
	};

	const filteredResults = data?.results
		? {
				stocks:
					category === "all" || category === "stocks"
						? data.results.stocks
						: [],
				mutualFunds:
					category === "all" || category === "mutualFunds"
						? data.results.mutualFunds
						: [],
				bonds:
					category === "all" || category === "bonds" ? data.results.bonds : [],
				goals:
					category === "all" || category === "goals" ? data.results.goals : [],
				orders:
					category === "all" || category === "orders"
						? data.results.orders
						: [],
			}
		: null;

	const showQuickDesks = query.trim().length < 3;

	const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
		if (!isOpen) return;
		if (showQuickDesks && matchingQuickRoutes.length > 0) {
			if (e.key === "ArrowDown") {
				e.preventDefault();
				setActiveIndex((prev) => (prev + 1) % matchingQuickRoutes.length);
			} else if (e.key === "ArrowUp") {
				e.preventDefault();
				setActiveIndex((prev) =>
					prev === 0 ? matchingQuickRoutes.length - 1 : prev - 1,
				);
			} else if (e.key === "Enter" && matchingQuickRoutes[activeIndex]) {
				e.preventDefault();
				handleResultClick("route", matchingQuickRoutes[activeIndex].path);
			}
		}
	};

	return (
		<div
			ref={containerRef}
			className="relative w-full max-w-xl"
			data-testid="global-search"
		>
			<div className="flex gap-1.5 items-center">
				<Select
					value={category}
					onValueChange={(val) => setCategory(val as SearchCategory)}
				>
					<SelectTrigger
						className="w-[116px] sm:w-[130px] h-9 text-xs font-medium bg-muted/40 border-border/80"
						data-testid="category-selector"
					>
						<SelectValue placeholder="Category" />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="all">All Assets</SelectItem>
						<SelectItem value="stocks">Equities</SelectItem>
						<SelectItem value="mutualFunds">Mutual Funds</SelectItem>
						<SelectItem value="bonds">Fixed Income</SelectItem>
						<SelectItem value="goals">Goals</SelectItem>
						<SelectItem value="orders">Orders</SelectItem>
					</SelectContent>
				</Select>

				<div className="relative flex-1">
					<Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
					<Input
						ref={inputRef}
						type="text"
						placeholder={getCategoryPlaceholder()}
						value={query}
						onChange={(e) => {
							setQuery(e.target.value);
							setIsOpen(true);
						}}
						onFocus={() => setIsOpen(true)}
						onKeyDown={handleInputKeyDown}
						className="h-9 pl-9 pr-14 text-sm bg-muted/30 border-border/80 focus-visible:bg-background transition-colors"
						data-testid="search-input"
					/>
					{query ? (
						<button
							type="button"
							aria-label="Clear search"
							onClick={() => {
								setQuery("");
								setIsOpen(false);
							}}
							className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded"
						>
							<X className="h-3.5 w-3.5" />
						</button>
					) : (
						<kbd className="hidden sm:inline-flex items-center gap-0.5 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
							⌘K
						</kbd>
					)}
				</div>
			</div>

			{isOpen && showQuickDesks && matchingQuickRoutes.length > 0 && (
				<Card
					className="absolute top-full mt-1.5 w-full z-50 overflow-hidden shadow-xl border-border/90 bg-popover text-popover-foreground"
					data-testid="search-quick-desks"
				>
					<div className="px-3 py-1.5 border-b border-border/60 bg-muted/30 flex items-center justify-between">
						<span className="kpi-label">Institutional Desks & Shortcuts</span>
						<span className="text-[10px] text-muted-foreground font-mono">
							Type 3+ chars for ISIN / Ticker lookup
						</span>
					</div>
					<div className="p-1.5 max-h-80 overflow-y-auto">
						{matchingQuickRoutes.map((route, idx) => {
							const Icon = route.icon;
							const isSelected = idx === activeIndex;
							return (
								<button
									key={route.path}
									type="button"
									onMouseEnter={() => setActiveIndex(idx)}
									onClick={() => handleResultClick("route", route.path)}
									className={cn(
										"w-full px-2.5 py-2 text-left rounded-md flex items-center justify-between gap-3 transition-colors",
										isSelected ? "bg-accent text-accent-foreground" : "hover:bg-muted/60",
									)}
								>
									<div className="flex items-center gap-2.5 min-w-0">
										<div className="h-7 w-7 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
											<Icon className="h-3.5 w-3.5" />
										</div>
										<div className="min-w-0">
											<div className="text-xs font-semibold text-foreground truncate">
												{route.label}
											</div>
											<div className="text-[11px] text-muted-foreground truncate">
												{route.subtitle}
											</div>
										</div>
									</div>
									<div className="flex items-center gap-1.5 shrink-0">
										<Badge variant="outline" className="text-[10px] font-mono px-1.5 py-0">
											{route.tag}
										</Badge>
										<ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" />
									</div>
								</button>
							);
						})}
					</div>
					<div className="px-3 py-1.5 border-t border-border/60 bg-muted/20 flex items-center justify-between text-[10px] text-muted-foreground font-mono">
						<span>↑↓ Navigate · ↵ Open Desk</span>
						<span>ESC Dismiss</span>
					</div>
				</Card>
			)}

			{isOpen && query.trim().length >= 3 && (
				<Card
					className="absolute top-full mt-1.5 w-full z-50 max-h-96 overflow-auto shadow-xl border-border/90 bg-popover text-popover-foreground"
					data-testid="search-results"
				>
					{isLoading || debouncedQuery.length < 3 ? (
						<div className="p-5 text-center text-xs text-muted-foreground font-mono">
							Querying global &amp; domestic instrument directory…
						</div>
					) : filteredResults &&
						(filteredResults.stocks.length > 0 ||
							filteredResults.mutualFunds.length > 0 ||
							filteredResults.bonds.length > 0 ||
							filteredResults.goals.length > 0 ||
							filteredResults.orders.length > 0) ? (
						<div className="p-2 space-y-2">
							{filteredResults.stocks.length > 0 && (
								<div>
									<div className="px-2 py-1 kpi-label flex items-center gap-1.5">
										<TrendingUp className="h-3 w-3 text-primary" /> Listed Equities
									</div>
									{filteredResults.stocks.map((stock) => (
										<button
											type="button"
											key={stock.symbol}
											onClick={() => handleResultClick("stock", stock.symbol)}
											className="w-full px-3 py-2 text-left hover:bg-accent rounded-md flex items-center justify-between gap-2 transition-colors"
											data-testid={`search-result-stock-${stock.symbol}`}
										>
											<div className="min-w-0 truncate">
												<span className="font-mono font-semibold text-xs text-foreground">
													{stock.symbol}
												</span>
												<span className="text-muted-foreground text-xs ml-2">
													{stock.name}
												</span>
											</div>
											<Badge variant="info" className="text-[10px] shrink-0">
												Equity
											</Badge>
										</button>
									))}
								</div>
							)}

							{filteredResults.mutualFunds.length > 0 && (
								<div>
									<div className="px-2 py-1 kpi-label flex items-center gap-1.5">
										<Coins className="h-3 w-3 text-primary" /> Mutual Fund Schemes
									</div>
									{filteredResults.mutualFunds.map((fund) => (
										<button
											type="button"
											key={fund.id}
											onClick={() => handleResultClick("mutual_fund", fund.id)}
											className="w-full px-3 py-2 text-left hover:bg-accent rounded-md flex items-center justify-between gap-2 transition-colors"
											data-testid={`search-result-fund-${fund.id}`}
										>
											<span className="font-medium text-xs truncate">{fund.name}</span>
											<Badge variant="secondary" className="text-[10px] shrink-0">
												MF
											</Badge>
										</button>
									))}
								</div>
							)}

							{filteredResults.bonds.length > 0 && (
								<div>
									<div className="px-2 py-1 kpi-label flex items-center gap-1.5">
										<FileText className="h-3 w-3 text-primary" /> Fixed Income &amp; Bonds
									</div>
									{filteredResults.bonds.map((bond) => (
										<button
											type="button"
											key={bond.id}
											onClick={() => handleResultClick("bond", bond.id)}
											className="w-full px-3 py-2 text-left hover:bg-accent rounded-md flex items-center justify-between gap-2 transition-colors"
											data-testid={`search-result-bond-${bond.id}`}
										>
											<span className="font-medium text-xs truncate">{bond.name}</span>
											<Badge variant="outline" className="text-[10px] shrink-0">
												Bond
											</Badge>
										</button>
									))}
								</div>
							)}

							{filteredResults.goals.length > 0 && (
								<div>
									<div className="px-2 py-1 kpi-label flex items-center gap-1.5">
										<Target className="h-3 w-3 text-primary" /> Wealth Goals
									</div>
									{filteredResults.goals.map((goal) => (
										<button
											type="button"
											key={goal.id}
											onClick={() => handleResultClick("goal", goal.id)}
											className="w-full px-3 py-2 text-left hover:bg-accent rounded-md text-xs font-medium transition-colors"
											data-testid={`search-result-goal-${goal.id}`}
										>
											{goal.name}
										</button>
									))}
								</div>
							)}

							{filteredResults.orders.length > 0 && (
								<div>
									<div className="px-2 py-1 kpi-label flex items-center gap-1.5">
										<ShoppingCart className="h-3 w-3 text-primary" /> Orders
									</div>
									{filteredResults.orders.map((order) => (
										<button
											type="button"
											key={order.id}
											onClick={() => handleResultClick("order", order.id)}
											className="w-full px-3 py-2 text-left hover:bg-accent rounded-md text-xs font-mono font-medium transition-colors"
											data-testid={`search-result-order-${order.id}`}
										>
											{order.symbol}
										</button>
									))}
								</div>
							)}
						</div>
					) : (
						<div className="p-5 text-center text-xs text-muted-foreground">
							No instruments matched &ldquo;{query}&rdquo; in{" "}
							{category === "all" ? "global directory" : category}.
						</div>
					)}
				</Card>
			)}
		</div>
	);
}
