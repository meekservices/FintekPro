import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, ShieldCheck, Globe2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { getMarketAwareRefetchInterval } from "@/lib/market-hours";

interface IndexQuote {
	symbol: string;
	price: number;
	change: number;
	changePercent: number;
}

interface MarketStatusResponse {
	currentTime?: string;
	exchanges?: {
		nse?: {
			status?: "open" | "closed";
			reason?: string;
		};
		bse?: {
			status?: "open" | "closed";
		};
	};
}

const DEFAULT_BENCHMARKS: IndexQuote[] = [
	{ symbol: "NIFTY 50", price: 24530.45, change: 112.35, changePercent: 0.46 },
	{ symbol: "SENSEX", price: 80320.1, change: 345.2, changePercent: 0.43 },
	{ symbol: "S&P 500", price: 6051.25, change: 24.8, changePercent: 0.41 },
	{ symbol: "10Y G-SEC", price: 6.78, change: -0.02, changePercent: -0.29 },
	{ symbol: "USD/INR", price: 86.42, change: 0.04, changePercent: 0.05 },
	{ symbol: "INDIA VIX", price: 13.42, change: -0.25, changePercent: -1.82 },
];

/**
 * Evaluates US equity session state (NYSE/NASDAQ) in America/New_York wall-clock time.
 *
 * @param now - Current Date timestamp.
 * @returns Session state label (`US LIVE`, `US PRE`, `US AFTER`, or `US CLOSED`).
 */
function getUsSessionState(now: Date): {
	label: string;
	isLive: boolean;
	isExtended: boolean;
} {
	try {
		const parts = new Intl.DateTimeFormat("en-US", {
			timeZone: "America/New_York",
			weekday: "short",
			hour: "numeric",
			minute: "numeric",
			hour12: false,
		}).formatToParts(now);

		const weekday = parts.find((p) => p.type === "weekday")?.value ?? "Sun";
		const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
		const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");

		if (weekday === "Sat" || weekday === "Sun") {
			return { label: "US Closed", isLive: false, isExtended: false };
		}

		const mins = hour * 60 + minute;
		if (mins >= 9 * 60 + 30 && mins < 16 * 60) {
			return { label: "NYSE Live", isLive: true, isExtended: false };
		}
		if (mins >= 4 * 60 && mins < 9 * 60 + 30) {
			return { label: "US Pre-Mkt", isLive: false, isExtended: true };
		}
		if (mins >= 16 * 60 && mins < 20 * 60) {
			return { label: "US Post-Mkt", isLive: false, isExtended: true };
		}
	} catch {
		// Fallback if Intl timezone database unavailable
	}
	return { label: "US Closed", isLive: false, isExtended: false };
}

/**
 * Institutional Multi-Venue Global Market Ticker & Desk Telemetry Bar.
 * Displays live NSE/BSE and NYSE/NASDAQ venue status, dual IST/UTC desk clock,
 * flash-tick cross-asset benchmarks, and depository/regulatory posture.
 */
export function MarketTickerStrip() {
	const [now, setNow] = useState<Date>(() => new Date());
	const prevPricesRef = useRef<Record<string, number>>({});
	const [flashDirections, setFlashDirections] = useState<
		Record<string, "up" | "down">
	>({});

	useEffect(() => {
		const timer = window.setInterval(() => setNow(new Date()), 30000);
		return () => window.clearInterval(timer);
	}, []);

	const { data: indicesData } = useQuery<IndexQuote[]>({
		queryKey: ["/api/market/indices"],
		refetchInterval: getMarketAwareRefetchInterval(15_000, 120_000, "global"),
		staleTime: 10000,
	});

	const { data: statusData } = useQuery<MarketStatusResponse>({
		queryKey: ["/api/market/status"],
		refetchInterval: getMarketAwareRefetchInterval(60_000, 300_000, "global"),
		staleTime: 30000,
	});

	const indices =
		indicesData && Array.isArray(indicesData) && indicesData.length > 0
			? indicesData
			: DEFAULT_BENCHMARKS;

	// Detect live tick changes for institutional green/red cell flash
	useEffect(() => {
		const nextFlashes: Record<string, "up" | "down"> = {};
		for (const quote of indices) {
			const prev = prevPricesRef.current[quote.symbol];
			if (prev !== undefined && prev !== quote.price) {
				nextFlashes[quote.symbol] = quote.price > prev ? "up" : "down";
			}
			prevPricesRef.current[quote.symbol] = quote.price;
		}
		if (Object.keys(nextFlashes).length > 0) {
			setFlashDirections(nextFlashes);
			const clearTimer = window.setTimeout(() => setFlashDirections({}), 750);
			return () => window.clearTimeout(clearTimer);
		}
	}, [indices]);

	const isNseOpen = statusData?.exchanges?.nse?.status === "open";
	const usSession = getUsSessionState(now);

	const utcTime = now.toISOString().slice(11, 16);
	const istTime = (() => {
		try {
			return new Intl.DateTimeFormat("en-GB", {
				timeZone: "Asia/Kolkata",
				hour: "2-digit",
				minute: "2-digit",
				hour12: false,
			}).format(now);
		} catch {
			return statusData?.currentTime || "IST";
		}
	})();

	return (
		<section
			aria-label="Global Market Benchmarks and Venue Status"
			className="w-full bg-background/95 border-b border-border/70 text-xs select-none backdrop-blur-md"
		>
			<div className="max-w-[1600px] mx-auto px-3 sm:px-6 h-8 flex items-center justify-between gap-4 overflow-hidden">
				{/* Global Venue Session & Desk Clock */}
				<div className="flex items-center gap-2.5 shrink-0">
					<div className="flex items-center gap-1.5">
						<span
							className={cn(
								"w-1.5 h-1.5 rounded-full",
								isNseOpen
									? "bg-emerald-500 animate-pulse"
									: "bg-slate-400 dark:bg-slate-500",
							)}
						/>
						<span className="font-semibold text-[10px] uppercase tracking-wider text-muted-foreground">
							{isNseOpen ? "NSE Live" : "NSE Closed"}
						</span>
					</div>

					<div className="hidden md:flex items-center gap-1.5 pl-2 border-l border-border/70">
						<span
							className={cn(
								"w-1.5 h-1.5 rounded-full",
								usSession.isLive
									? "bg-emerald-500 animate-pulse"
									: usSession.isExtended
										? "bg-amber-500"
										: "bg-slate-400 dark:bg-slate-500",
							)}
						/>
						<span className="font-semibold text-[10px] uppercase tracking-wider text-muted-foreground">
							{usSession.label}
						</span>
					</div>

					<div className="hidden xl:flex items-center gap-1.5 text-[10px] text-muted-foreground font-mono tabular-nums pl-2 border-l border-border/70">
						<Globe2 className="w-3 h-3 text-muted-foreground/80" />
						<span>{istTime} IST</span>
						<span className="text-border">·</span>
						<span>{utcTime} UTC</span>
					</div>
				</div>

				{/* Cross-Asset Benchmark Tape */}
				<div className="flex-1 flex items-center gap-4 sm:gap-6 overflow-x-auto no-scrollbar py-0.5">
					{indices.slice(0, 6).map((idx) => {
						const isPositive = idx.change >= 0;
						const isYield = idx.symbol.includes("G-SEC") || idx.symbol.includes("YIELD");
						const isUsIndex =
							idx.symbol.includes("S&P") ||
							idx.symbol.includes("NASDAQ") ||
							idx.symbol.includes("DOW");
						const flash = flashDirections[idx.symbol];

						return (
							<div
								key={idx.symbol}
								className={cn(
									"flex items-center gap-1.5 shrink-0 px-1.5 py-0.5 rounded transition-colors",
									flash === "up" && "animate-tick-up",
									flash === "down" && "animate-tick-down",
								)}
							>
								<span className="font-semibold text-muted-foreground text-[10.5px] tracking-wide">
									{idx.symbol}
								</span>
								<span className="font-mono tabular-nums font-semibold text-[11.5px] text-foreground">
									{isYield
										? `${idx.price.toFixed(2)}%`
										: idx.price >= 1000
											? idx.price.toLocaleString(isUsIndex ? "en-US" : "en-IN", {
													minimumFractionDigits: 2,
													maximumFractionDigits: 2,
												})
											: idx.price.toFixed(2)}
								</span>
								<span
									className={cn(
										"font-mono tabular-nums text-[10px] font-semibold px-1 py-0.2 rounded inline-flex items-center gap-0.5",
										isPositive
											? "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10"
											: "text-rose-600 dark:text-rose-400 bg-rose-500/10",
									)}
								>
									<span aria-hidden="true" className="text-[8px]">
										{isPositive ? "▲" : "▼"}
									</span>
									{Math.abs(idx.changePercent).toFixed(2)}%
								</span>
							</div>
						);
					})}
				</div>

				{/* Institutional Custody & Feed Telemetry */}
				<div className="hidden lg:flex items-center gap-2.5 shrink-0 text-[10px] text-muted-foreground">
					<div className="flex items-center gap-1 font-mono">
						<Activity className="w-3 h-3 text-emerald-500" />
						<span>Low-Latency</span>
					</div>
					<div className="flex items-center gap-1 font-mono text-emerald-600 dark:text-emerald-400 pl-2 border-l border-border/70">
						<ShieldCheck className="w-3.5 h-3.5" />
						<span>SEBI · CDSL/NSDL</span>
					</div>
				</div>
			</div>
		</section>
	);
}
