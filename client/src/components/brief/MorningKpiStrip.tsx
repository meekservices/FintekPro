import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TrendingUp, TrendingDown } from "lucide-react";

interface IndexQuoteItem {
	symbol: string;
	price: number;
	change: number;
	changePercent: number;
	timestamp: number;
}

interface MorningKpiStripProps {
	selectedRegion: string;
}

const REGION_INDEX_MAP: Record<string, Array<{ symbol: string; label: string; prefix?: string }>> = {
	india: [
		{ symbol: "^NSEI", label: "Nifty 50" },
		{ symbol: "^BSESN", label: "BSE Sensex" },
		{ symbol: "^NSEBANK", label: "Nifty Bank" },
		{ symbol: "^GSPC", label: "S&P 500 (US)" },
		{ symbol: "^N225", label: "Nikkei 225 (JP)" },
	],
	us: [
		{ symbol: "^GSPC", label: "S&P 500" },
		{ symbol: "^IXIC", label: "Nasdaq 100" },
		{ symbol: "^DJI", label: "Dow Jones" },
		{ symbol: "^FTSE", label: "FTSE 100 (UK)" },
		{ symbol: "^NSEI", label: "Nifty 50 (IN)" },
	],
	uk: [
		{ symbol: "^FTSE", label: "FTSE 100" },
		{ symbol: "^GDAXI", label: "DAX 40 (DE)" },
		{ symbol: "^GSPC", label: "S&P 500 (US)" },
		{ symbol: "^NSEI", label: "Nifty 50 (IN)" },
		{ symbol: "^N225", label: "Nikkei 225 (JP)" },
	],
	europe: [
		{ symbol: "^GDAXI", label: "DAX 40 (DE)" },
		{ symbol: "^FTSE", label: "FTSE 100 (UK)" },
		{ symbol: "^GSPC", label: "S&P 500 (US)" },
		{ symbol: "^NSEI", label: "Nifty 50 (IN)" },
		{ symbol: "^N225", label: "Nikkei 225 (JP)" },
	],
	japan: [
		{ symbol: "^N225", label: "Nikkei 225" },
		{ symbol: "^HSI", label: "Hang Seng (HK)" },
		{ symbol: "^NSEI", label: "Nifty 50 (IN)" },
		{ symbol: "^GSPC", label: "S&P 500 (US)" },
		{ symbol: "^GDAXI", label: "DAX 40 (DE)" },
	],
	china: [
		{ symbol: "^HSI", label: "Hang Seng (HK)" },
		{ symbol: "^N225", label: "Nikkei 225 (JP)" },
		{ symbol: "^NSEI", label: "Nifty 50 (IN)" },
		{ symbol: "^GSPC", label: "S&P 500 (US)" },
		{ symbol: "^FTSE", label: "FTSE 100 (UK)" },
	],
	global: [
		{ symbol: "^GSPC", label: "S&P 500 (US)" },
		{ symbol: "^NSEI", label: "Nifty 50 (IN)" },
		{ symbol: "^FTSE", label: "FTSE 100 (UK)" },
		{ symbol: "^GDAXI", label: "DAX 40 (DE)" },
		{ symbol: "^N225", label: "Nikkei 225 (JP)" },
	],
};

/**
 * Institutional above-the-fold Morning KPI Strip displaying live Google Finance
 * benchmark indices tailored to the active regional desk.
 */
export function MorningKpiStrip({ selectedRegion }: MorningKpiStripProps) {
	const { data: indices = [] } = useQuery<IndexQuoteItem[]>({
		queryKey: ["/api/market/indices"],
		staleTime: 60_000,
	});

	const cards = REGION_INDEX_MAP[selectedRegion] ?? REGION_INDEX_MAP.india;
	const bySymbol = new Map(indices.map((i) => [i.symbol, i]));

	if (indices.length === 0) return null;

	return (
		<div className="space-y-2" data-testid="institutional-morning-kpi-strip">
			<div className="flex items-center justify-between">
				<span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
					Morning Desk Benchmarks
				</span>
				<Badge variant="outline" className="text-[10px] font-normal text-muted-foreground">
					Google Finance • Indicative (~15m delayed)
				</Badge>
			</div>
			<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
				{cards.map((c) => {
					const quote = bySymbol.get(c.symbol);
					if (!quote || !Number.isFinite(quote.price) || quote.price <= 0) return null;
					const chgPct = Number.isFinite(quote.changePercent) ? quote.changePercent : 0;
					const isUp = chgPct >= 0;
					const isIndianSymbol = c.symbol === "^NSEI" || c.symbol === "^BSESN" || c.symbol === "^NSEBANK";
					return (
						<Card key={c.symbol} className="bg-card border-border shadow-xs">
							<CardContent className="p-3.5">
								<p className="text-[11px] font-medium text-muted-foreground truncate">{c.label}</p>
								<p className="text-lg font-bold tracking-tight tabular-nums text-foreground mt-0.5">
									{quote.price.toLocaleString(isIndianSymbol ? "en-IN" : "en-US", { maximumFractionDigits: 2 })}
								</p>
								<p
									className={`text-xs font-semibold tabular-nums mt-0.5 flex items-center gap-1 ${
										isUp ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
									}`}
								>
									{isUp ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
									{isUp ? "+" : ""}
									{chgPct.toFixed(2)}%
								</p>
							</CardContent>
						</Card>
					);
				})}
			</div>
		</div>
	);
}
