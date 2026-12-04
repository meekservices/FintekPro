import React from "react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Loader2, GitCompare, Download, ArrowUpRight, ShieldAlert, BookmarkPlus, TrendingUp } from "lucide-react";

export interface StockComparisonDialogProps {
	symbols: string[];
	isOpen: boolean;
	onClose: () => void;
	onOpenTearSheet?: (symbol: string) => void;
	onSaveBasketToList?: (items: Array<any>) => void;
	onBacktestBasket?: (items: Array<any>) => void;
}

function fmtPct(val: number | null | undefined, isDecimalAware = true): string {
	if (val == null || Number.isNaN(val)) return "—";
	const pct = isDecimalAware && Math.abs(val) <= 1.5 && val !== 0 ? val * 100 : val;
	return `${pct.toFixed(1)}%`;
}

function fmtNum(val: number | null | undefined, dec = 2, suffix = ""): string {
	if (val == null || Number.isNaN(val)) return "—";
	return `${val.toFixed(dec)}${suffix}`;
}

function fmtRs(val: number | null | undefined): string {
	if (val == null || Number.isNaN(val)) return "—";
	return `₹${Math.round(val).toLocaleString("en-IN")}`;
}

export function StockComparisonDialog({
	symbols,
	isOpen,
	onClose,
	onOpenTearSheet,
	onSaveBasketToList,
	onBacktestBasket,
}: StockComparisonDialogProps) {
	const sortedKey = [...symbols].sort().join(",");

	const { data, isLoading, error } = useQuery<{
		success: boolean;
		data: {
			engine_version: string;
			calculation_timestamp: string;
			items: Array<any>;
			missingSymbols: string[];
		};
	}>({
		queryKey: ["/api/screener/stocks/compare", sortedKey],
		queryFn: async () => apiRequest("/api/screener/stocks/compare", "POST", { symbols }),
		enabled: isOpen && symbols.length >= 2,
		staleTime: 60_000,
	});

	const items = data?.data?.items || [];

	const handleExportCsv = () => {
		if (items.length === 0) return;
		const headers = [
			"Metric",
			...items.map((it) => `${it.symbol} (${it.companyName})`),
		];
		const rows: Array<Array<string>> = [
			["Sector", ...items.map((it) => it.sector || "—")],
			["CMP (₹)", ...items.map((it) => String(it.currentPrice ?? "—"))],
			["Unified Rating", ...items.map((it) => `${it.rating?.rating} (${it.rating?.score}/100)`)],
			["Valuation Signal", ...items.map((it) => it.unifiedSignal?.valuationSignal || "—")],
			["Base Target (₹)", ...items.map((it) => String(it.priceTarget?.blended ?? "—"))],
			["Implied Upside (%)", ...items.map((it) => String(it.priceTarget?.upside ?? "—"))],
			["3Y P/E Cone Status", ...items.map((it) => it.valuationConePe3Y?.valuationStatus || "—")],
			["P/E", ...items.map((it) => String(it.pe ?? "—"))],
			["P/B", ...items.map((it) => String(it.pb ?? "—"))],
			["ROE", ...items.map((it) => fmtPct(it.roe))],
			["ROCE", ...items.map((it) => fmtPct(it.roce))],
			["Piotroski F-Score", ...items.map((it) => String(it.forensics?.piotroskiScore ?? "—"))],
			["Altman Z-Score", ...items.map((it) => String(it.forensics?.altmanZScore ?? "—"))],
			["Beneish M-Score", ...items.map((it) => String(it.forensics?.beneishMScore ?? "—"))],
			["Cash Conversion", ...items.map((it) => fmtPct(it.forensics?.cashFlowConversionRatio))],
			["Institutional Flow", ...items.map((it) => `${it.institutionalFlow?.score}/100 (${it.institutionalFlow?.classification})`)],
			["Sharpe (1Y)", ...items.map((it) => fmtNum(it.sharpeRatio1Y))],
			["Max Drawdown (1Y)", ...items.map((it) => fmtPct(it.maxDrawdown1Y))],
		];
		const csv = [headers, ...rows]
			.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
			.join("\n");
		const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = `FintekPro_Compare_${items.map((i) => i.symbol).join("_")}.csv`;
		a.click();
		URL.revokeObjectURL(url);
	};

	const metricRows: Array<{
		section?: string;
		label: string;
		render: (it: any) => React.ReactNode;
	}> = [
		{
			section: "Price & Research Conviction",
			label: "CMP",
			render: (it) => <span className="font-mono font-bold">{fmtRs(it.currentPrice)}</span>,
		},
		{
			label: "Unified Rating & Score",
			render: (it) => (
				<Badge
					variant="outline"
					className={`text-[10px] font-bold ${
						it.rating?.rating?.includes("BUY")
							? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
							: it.rating?.rating?.includes("SELL")
								? "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30"
								: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
					}`}
				>
					{it.rating?.rating} ({it.rating?.score})
				</Badge>
			),
		},
		{
			label: "Bear / Base / Bull Target",
			render: (it) =>
				it.priceTarget?.blended ? (
					<div className="font-mono text-[11px]">
						<span className="font-bold text-primary">{fmtRs(it.priceTarget.blended)}</span>
						<span className="text-[10px] text-muted-foreground block">
							{fmtRs(it.priceTarget.bear)} – {fmtRs(it.priceTarget.bull)}
						</span>
					</div>
				) : (
					"—"
				),
		},
		{
			label: "Implied Target Upside",
			render: (it) =>
				it.priceTarget?.upside != null ? (
					<span
						className={`font-mono font-bold ${
							it.priceTarget.upside >= 0
								? "text-emerald-600 dark:text-emerald-400"
								: "text-red-500"
						}`}
					>
						{it.priceTarget.upside >= 0 ? "+" : ""}
						{it.priceTarget.upside.toFixed(1)}%
					</span>
				) : (
					"—"
				),
		},
		{
			section: "Valuation Cones & Multiples",
			label: "Valuation Signal",
			render: (it) => (
				<Badge variant="outline" className="text-[10px]">
					{String(it.unifiedSignal?.valuationSignal || "FAIR_VALUE").replace(/_/g, " ")}
				</Badge>
			),
		},
		{
			label: "3Y P/E Cone (Cur vs Med)",
			render: (it) =>
				it.valuationConePe3Y ? (
					<div className="font-mono text-[11px]">
						<span>
							{it.valuationConePe3Y.currentMultiple.toFixed(1)}× vs{" "}
							{it.valuationConePe3Y.median.toFixed(1)}×
						</span>
						<span className="text-[10px] text-muted-foreground block">
							{it.valuationConePe3Y.valuationStatus.replace(/_/g, " ")} (
							{it.valuationConePe3Y.percentileRank.toFixed(0)}th pct)
						</span>
					</div>
				) : (
					"—"
				),
		},
		{
			label: "P/E / P/B / PEG",
			render: (it) => (
				<span className="font-mono">
					{fmtNum(it.pe, 1, "×")} · {fmtNum(it.pb, 2, "×")} · {fmtNum(it.peg, 2, "×")}
				</span>
			),
		},
		{
			label: "EV / EBITDA",
			render: (it) => <span className="font-mono">{fmtNum(it.evToEbitda, 1, "×")}</span>,
		},
		{
			section: "Profitability & Growth",
			label: "ROE / ROCE",
			render: (it) => (
				<span className="font-mono">
					{fmtPct(it.roe)} / {fmtPct(it.roce)}
				</span>
			),
		},
		{
			label: "3Y Rev / EPS CAGR",
			render: (it) => (
				<span className="font-mono">
					{fmtPct(it.forensics?.revenueCagr3Y)} / {fmtPct(it.forensics?.epsCagr3Y)}
				</span>
			),
		},
		{
			section: "Forensics, Risk & Smart Money",
			label: "Piotroski F-Score",
			render: (it) => (
				<span
					className={`font-mono font-bold ${
						it.forensics?.piotroskiScore >= 7
							? "text-emerald-600 dark:text-emerald-400"
							: it.forensics?.piotroskiScore <= 3
								? "text-red-500"
								: ""
					}`}
				>
					{it.forensics?.piotroskiScore != null ? `${it.forensics.piotroskiScore}/9` : "—"}
				</span>
			),
		},
		{
			label: "Altman Z / Beneish M",
			render: (it) => (
				<span className="font-mono">
					{fmtNum(it.forensics?.altmanZScore, 2)} / {fmtNum(it.forensics?.beneishMScore, 2)}
				</span>
			),
		},
		{
			label: "Cash Conv. (OCF/PAT)",
			render: (it) => <span className="font-mono">{fmtPct(it.forensics?.cashFlowConversionRatio)}</span>,
		},
		{
			label: "D/E / Beta / Sharpe",
			render: (it) => (
				<span className="font-mono">
					{fmtNum(it.debtToEquity, 2)} · {fmtNum(it.beta, 2)} · {fmtNum(it.sharpeRatio1Y, 2)}
				</span>
			),
		},
		{
			label: "Max Drawdown (1Y)",
			render: (it) => <span className="font-mono text-red-500">{fmtPct(it.maxDrawdown1Y)}</span>,
		},
		{
			label: "Institutional Flow Score",
			render: (it) => (
				<div className="text-[11px]">
					<span className="font-mono font-bold">{it.institutionalFlow?.score}/100</span>
					<span className="text-[10px] text-muted-foreground block">
						{String(it.institutionalFlow?.classification || "").replace(/_/g, " ")}
					</span>
				</div>
			),
		},
		{
			label: "Promoter Pledge %",
			render: (it) => (
				<span
					className={`font-mono ${
						(it.forensics?.promoterPledgeEncumbrance ?? 0) > 10
							? "text-red-500 font-bold"
							: ""
					}`}
				>
					{it.forensics?.promoterPledgeEncumbrance != null
						? `${it.forensics.promoterPledgeEncumbrance.toFixed(1)}%`
						: "0.0%"}
				</span>
			),
		},
	];

	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-w-6xl w-[96vw] max-h-[92vh] overflow-y-auto p-4 sm:p-6 space-y-4">
				<DialogHeader className="pb-3 border-b">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
						<div>
							<DialogTitle className="text-lg font-bold flex items-center gap-2">
								<GitCompare className="h-5 w-5 text-primary" />
								Institutional Peer & Multi-Stock Comparison
							</DialogTitle>
							<DialogDescription className="text-xs text-muted-foreground mt-0.5">
								Side-by-side matrix of Valuation Cones, Bear/Base/Bull Price Targets, Forensic Quality, and Smart-Money Flow.
							</DialogDescription>
						</div>
						<div className="flex items-center gap-2 flex-wrap">
							{onBacktestBasket && (
								<Button
									variant="outline"
									size="sm"
									className="h-8 text-xs"
									disabled={items.length === 0}
									onClick={() => onBacktestBasket(items)}
								>
									<TrendingUp className="h-3.5 w-3.5 mr-1 text-emerald-600" />
									Backtest Basket
								</Button>
							)}
							{onSaveBasketToList && (
								<Button
									variant="outline"
									size="sm"
									className="h-8 text-xs"
									disabled={items.length === 0}
									onClick={() => onSaveBasketToList(items)}
								>
									<BookmarkPlus className="h-3.5 w-3.5 mr-1 text-primary" />
									Save Basket to List
								</Button>
							)}
							<Button
								variant="outline"
								size="sm"
								className="h-8 text-xs"
								disabled={items.length === 0}
								onClick={handleExportCsv}
							>
								<Download className="h-3.5 w-3.5 mr-1" />
								Export Matrix CSV
							</Button>
						</div>
					</div>
				</DialogHeader>

				{isLoading ? (
					<div className="flex items-center justify-center gap-2 py-14 text-sm text-muted-foreground">
						<Loader2 className="h-5 w-5 animate-spin text-primary" />
						Running side-by-side institutional valuation & forensic models...
					</div>
				) : error ? (
					<p className="text-sm text-destructive text-center py-8">
						Could not load stock comparison matrix.
					</p>
				) : items.length > 0 ? (
					<div className="space-y-3">
						<div className="overflow-x-auto border rounded-xl">
							<table className="w-full text-xs">
								<thead>
									<tr className="border-b bg-muted/40">
										<th className="text-left py-2.5 px-3 font-semibold text-muted-foreground min-w-[180px] sticky left-0 bg-muted/40">
											Institutional Metric
										</th>
										{items.map((it) => (
											<th key={it.symbol} className="text-right py-2.5 px-3 min-w-[175px]">
												<div className="flex flex-col items-end gap-0.5">
													<div className="flex items-center gap-1">
														<span className="font-mono font-bold text-sm text-foreground">
															{it.symbol}
														</span>
														{onOpenTearSheet && (
															<button
																type="button"
																onClick={() => onOpenTearSheet(it.symbol)}
																className="text-primary hover:underline"
																title={`Open full tear-sheet for ${it.symbol}`}
															>
																<ArrowUpRight className="h-3.5 w-3.5" />
															</button>
														)}
													</div>
													<span className="text-[10px] font-normal text-muted-foreground truncate max-w-[165px]">
														{it.companyName}
													</span>
													<span className="text-[9px] font-normal text-muted-foreground/80">
														{it.sector || "Equity"}
													</span>
												</div>
											</th>
										))}
									</tr>
								</thead>
								<tbody>
									{metricRows.map((row, idx) => (
										<React.Fragment key={idx}>
											{row.section && (
												<tr className="bg-primary/5 border-y">
													<td
														colSpan={items.length + 1}
														className="py-1.5 px-3 text-[10px] font-bold uppercase tracking-wider text-primary"
													>
														{row.section}
													</td>
												</tr>
											)}
											<tr className="border-b last:border-0 hover:bg-muted/20">
												<td className="py-2 px-3 font-medium text-foreground sticky left-0 bg-background/95">
													{row.label}
												</td>
												{items.map((it) => (
													<td key={`${it.symbol}-${idx}`} className="py-2 px-3 text-right">
														{row.render(it)}
													</td>
												))}
											</tr>
										</React.Fragment>
									))}
								</tbody>
							</table>
						</div>

						<div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20 p-2.5 flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200">
							<ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
							<span>
								SEBI FASP-AI v1.0 Decision Support Notice: Side-by-side scores and target bands are analytical decision-support models only and not personalized investment advice.
							</span>
						</div>
					</div>
				) : (
					<p className="text-sm text-muted-foreground text-center py-8">
						Select at least 2 stocks from Screener to compare.
					</p>
				)}
			</DialogContent>
		</Dialog>
	);
}
