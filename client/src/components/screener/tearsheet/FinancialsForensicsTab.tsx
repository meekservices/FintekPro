import React, { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ShieldCheck, Activity, Layers, BarChart3, Sparkles, Loader2, ChevronRight } from "lucide-react";
import type { HistoricalTableData, TearSheetData } from "./types";

interface FinancialsForensicsTabProps {
	tearSheet: TearSheetData;
}

type StatementView = "quarterly" | "pl" | "bs" | "cf" | "ratios";

function fmtMetric(val: number | null | undefined, decimals = 2, suffix = ""): string {
	if (val == null || Number.isNaN(val)) return "—";
	return `${val.toFixed(decimals)}${suffix}`;
}

function fmtPct(val: number | null | undefined): string {
	if (val == null || Number.isNaN(val)) return "—";
	const pct = Math.abs(val) <= 1.5 && val !== 0 ? val * 100 : val;
	return `${pct.toFixed(1)}%`;
}

function renderStatementTable(table: HistoricalTableData | null, emptyLabel: string) {
	if (!table || !table.rows || table.rows.length === 0) {
		return (
			<div className="p-6 text-center text-xs text-muted-foreground border rounded-lg bg-muted/10">
				{emptyLabel}
			</div>
		);
	}

	const headers = table.headers.filter((h) => h.toLowerCase() !== "metric");

	return (
		<div className="overflow-x-auto border rounded-lg">
			<table className="w-full text-xs">
				<thead>
					<tr className="border-b bg-muted/40">
						<th className="text-left py-2 px-3 font-semibold text-muted-foreground min-w-[160px] sticky left-0 bg-muted/40">
							Line Item
						</th>
						{headers.map((h, i) => (
							<th
								key={`${h}-${i}`}
								className={`text-right py-2 px-2.5 font-semibold whitespace-nowrap ${
									i === headers.length - 1 ? "text-primary" : "text-muted-foreground"
								}`}
							>
								{h}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{table.rows.map((row, ri) => {
						const lower = row.label.toLowerCase();
						const isPct = lower.includes("%") || lower.includes("opm") || lower.includes("roe") || lower.includes("roce") || lower.includes("margin");
						const isEps = lower.includes("eps");
						const isRatio = lower.includes("ratio") || lower.includes("d/e");
						const isHighlight =
							lower.includes("sales") ||
							lower.includes("revenue") ||
							lower.includes("net profit") ||
							lower.includes("pat") ||
							lower.includes("operating profit") ||
							lower.includes("net cash");

						return (
							<tr
								key={`${row.label}-${ri}`}
								className={`border-b last:border-0 ${ri % 2 === 1 ? "bg-muted/20" : ""} ${
									isHighlight ? "font-semibold" : ""
								}`}
							>
								<td className="py-1.5 px-3 text-foreground whitespace-nowrap sticky left-0 bg-background/95">
									{row.label}
								</td>
								{row.values.map((v, vi) => {
									const prev = vi > 0 ? row.values[vi - 1] : null;
									const deltaClass =
										v != null && prev != null && prev !== 0
											? v > prev
												? "text-emerald-600 dark:text-emerald-400"
												: v < prev
													? "text-red-500"
													: ""
											: "";
									const formatted =
										v == null
											? "—"
											: isPct
												? `${(Math.abs(v) <= 1.5 && v !== 0 && !lower.includes("opm") ? v * 100 : v).toFixed(1)}%`
												: isEps || isRatio
													? v.toFixed(2)
													: v.toLocaleString("en-IN", { maximumFractionDigits: 1 });
									return (
										<td
											key={vi}
											className={`text-right py-1.5 px-2.5 font-mono whitespace-nowrap ${
												vi === row.values.length - 1 ? deltaClass : ""
											}`}
										>
											{formatted}
										</td>
									);
								})}
							</tr>
						);
					})}
				</tbody>
			</table>
		</div>
	);
}

export function FinancialsForensicsTab({ tearSheet }: FinancialsForensicsTabProps) {
	const f = tearSheet.forensics;
	const hs = tearSheet.historicalStatements;
	const isBfsi = /\b(bank|banking|nbfc|financial services|insurance|housing finance|microfinance|credit|broking)\b/i.test(
		`${tearSheet.sector ?? ""} ${tearSheet.industry ?? ""}`,
	);

	const defaultView: StatementView = hs.quarterlyHistory?.rows?.length
		? "quarterly"
		: hs.plHistory?.rows?.length
			? "pl"
			: hs.bsHistory?.rows?.length
				? "bs"
				: hs.cfHistory?.rows?.length
					? "cf"
					: "ratios";

	const [statementView, setStatementView] = useState<StatementView>(defaultView);
	const [loadAiOutlook, setLoadAiOutlook] = useState(false);

	useEffect(() => {
		setLoadAiOutlook(false);
	}, [tearSheet.symbol]);

	const { data: aiOutlookRes, isFetching: aiOutlookLoading } = useQuery<{
		success: boolean;
		data: {
			commentary: {
				industryTrends: string;
				expansionPlans: string;
				outlook: string;
			};
			disclaimer: string;
		};
	}>({
		queryKey: [`/api/screener/stocks/${tearSheet.symbol}/sector-outlook`],
		enabled: loadAiOutlook && !!tearSheet.symbol,
		staleTime: 6 * 60 * 60 * 1000,
	});
	const aiCommentary = aiOutlookRes?.data?.commentary ?? null;

	const activeTable =
		statementView === "quarterly"
			? hs.quarterlyHistory
			: statementView === "pl"
				? hs.plHistory
				: statementView === "bs"
					? hs.bsHistory
					: statementView === "cf"
						? hs.cfHistory
						: hs.ratiosHistory;

	return (
		<div className="space-y-4">
			{/* Company Overview */}
			{hs.companyDescription && (
				<div className="border rounded-xl bg-muted/20 p-3 text-xs text-muted-foreground leading-relaxed">
					<span className="font-semibold text-foreground block mb-1">Business Overview</span>
					{hs.companyDescription}
				</div>
			)}

			{/* Institutional Accounting Forensics & Earnings Quality */}
			<div className="border rounded-xl bg-card/70 p-4 space-y-3">
				<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
					<div className="flex items-center gap-2">
						<ShieldCheck className="h-4 w-4 text-emerald-600" />
						<h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
							Accounting Forensics & Earnings Quality
						</h4>
					</div>
					<div className="flex items-center gap-1.5 flex-wrap">
						{f.revenueCagr3Y != null && (
							<Badge variant="outline" className="text-[10px] font-mono">
								3Y Rev CAGR: {fmtPct(f.revenueCagr3Y)}
							</Badge>
						)}
						{f.epsCagr3Y != null && (
							<Badge variant="outline" className="text-[10px] font-mono">
								3Y EPS CAGR: {fmtPct(f.epsCagr3Y)}
							</Badge>
						)}
					</div>
				</div>

				<div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2.5 text-xs">
					<div className="p-2.5 rounded-lg border bg-muted/20">
						<span className="text-[10px] text-muted-foreground block">Piotroski F-Score</span>
						<span
							className={`font-mono font-bold text-sm ${
								f.piotroskiScore != null
									? f.piotroskiScore >= 7
										? "text-emerald-600 dark:text-emerald-400"
										: f.piotroskiScore <= 3
											? "text-red-500"
											: "text-amber-600"
									: "text-muted-foreground"
							}`}
						>
							{f.piotroskiScore != null ? `${f.piotroskiScore}/9` : "—"}
						</span>
						<span className="text-[9px] text-muted-foreground block">
							{f.piotroskiScore == null ? "Pending" : f.piotroskiScore >= 7 ? "Strong Quality" : f.piotroskiScore <= 3 ? "Weak" : "Moderate"}
						</span>
					</div>

					<div className="p-2.5 rounded-lg border bg-muted/20">
						<span className="text-[10px] text-muted-foreground block">Altman Z-Score</span>
						<span
							className={`font-mono font-bold text-sm ${
								f.altmanZScore != null
									? f.altmanZScore > 2.99
										? "text-emerald-600 dark:text-emerald-400"
										: f.altmanZScore < 1.81
											? "text-red-500"
											: "text-amber-600"
									: "text-muted-foreground"
							}`}
						>
							{f.altmanZScore == null && isBfsi ? "N/A" : fmtMetric(f.altmanZScore)}
						</span>
						<span className="text-[9px] text-muted-foreground block">
							{f.altmanZScore == null
								? isBfsi
									? "N/A (BFSI)"
									: "Pending"
								: f.altmanZScore > 2.99
									? "Safe Zone (>2.99)"
									: f.altmanZScore < 1.81
										? "Distress (<1.81)"
										: "Grey Zone"}
						</span>
					</div>

					<div className="p-2.5 rounded-lg border bg-muted/20">
						<span className="text-[10px] text-muted-foreground block">Beneish M-Score</span>
						<span
							className={`font-mono font-bold text-sm ${
								f.beneishMScore != null
									? f.beneishMScore < -1.78
										? "text-emerald-600 dark:text-emerald-400"
										: "text-red-500"
									: "text-muted-foreground"
							}`}
						>
							{f.beneishMScore == null && isBfsi ? "N/A" : fmtMetric(f.beneishMScore)}
						</span>
						<span className="text-[9px] text-muted-foreground block">
							{f.beneishMScore == null
								? isBfsi
									? "N/A (BFSI)"
									: "Pending"
								: f.beneishMScore < -1.78
									? "Low Manipulation Risk"
									: "Monitor Accruals"}
						</span>
					</div>

					<div className="p-2.5 rounded-lg border bg-muted/20">
						<span className="text-[10px] text-muted-foreground block">Cash Conversion</span>
						<span
							className={`font-mono font-bold text-sm ${
								f.cashFlowConversionRatio != null && f.cashFlowConversionRatio >= 0.8
									? "text-emerald-600 dark:text-emerald-400"
									: ""
							}`}
						>
							{f.cashFlowConversionRatio != null ? fmtPct(f.cashFlowConversionRatio) : "—"}
						</span>
						<span className="text-[9px] text-muted-foreground block">OCF / Net Profit</span>
					</div>

					<div className="p-2.5 rounded-lg border bg-muted/20">
						<span className="text-[10px] text-muted-foreground block">CFO / EBITDA</span>
						<span className="font-mono font-bold text-sm">
							{f.cfoToEbitda != null ? fmtPct(f.cfoToEbitda) : isBfsi ? "N/A" : "—"}
						</span>
						<span className="text-[9px] text-muted-foreground block">
							{f.cfoToEbitda == null && isBfsi ? "N/A (BFSI)" : "EBITDA Realization"}
						</span>
					</div>

					<div className="p-2.5 rounded-lg border bg-muted/20">
						<span className="text-[10px] text-muted-foreground block">Sloan Accrual</span>
						<span
							className={`font-mono font-bold text-sm ${
								f.sloanAccrualRatio != null && Math.abs(f.sloanAccrualRatio) > 0.1
									? "text-amber-600"
									: ""
							}`}
						>
							{f.sloanAccrualRatio != null ? fmtPct(f.sloanAccrualRatio) : "—"}
						</span>
						<span className="text-[9px] text-muted-foreground block">|&lt;10%| Preferred</span>
					</div>

					<div className="p-2.5 rounded-lg border bg-muted/20">
						<span className="text-[10px] text-muted-foreground block">EVA Spread</span>
						<span
							className={`font-mono font-bold text-sm ${
								f.evaSpread != null
									? f.evaSpread > 0
										? "text-emerald-600 dark:text-emerald-400"
										: "text-red-500"
									: ""
							}`}
						>
							{f.evaSpread != null ? fmtPct(f.evaSpread) : "—"}
						</span>
						<span className="text-[9px] text-muted-foreground block">ROIC vs Cost of Capital</span>
					</div>

					<div className="p-2.5 rounded-lg border bg-muted/20">
						<span className="text-[10px] text-muted-foreground block">Delivery %</span>
						<span className="font-mono font-bold text-sm">
							{f.deliveryPercent != null ? fmtPct(f.deliveryPercent) : "—"}
						</span>
						<span className="text-[9px] text-muted-foreground block">NSE Cash Delivery</span>
					</div>

					<div className="p-2.5 rounded-lg border bg-muted/20">
						<span className="text-[10px] text-muted-foreground block">Magic Formula</span>
						<span className="font-mono font-bold text-sm">
							{f.magicFormulaRank != null ? `#${f.magicFormulaRank}` : "—"}
						</span>
						<span className="text-[9px] text-muted-foreground block">ROIC + EY Rank</span>
					</div>

					<div className="p-2.5 rounded-lg border bg-muted/20">
						<span className="text-[10px] text-muted-foreground block">Amihud Illiquidity</span>
						<span className="font-mono font-bold text-sm">
							{f.amihudIlliquidity != null ? f.amihudIlliquidity.toExponential(2) : "—"}
						</span>
						<span className="text-[9px] text-muted-foreground block">Impact Cost Proxy</span>
					</div>
				</div>
			</div>

			{/* Historical Financial Statements */}
			<div className="border rounded-xl bg-card/70 p-4 space-y-3">
				<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
					<div className="flex items-center gap-2">
						<BarChart3 className="h-4 w-4 text-primary" />
						<h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
							Historical Financial Statements (₹ Cr)
						</h4>
					</div>
					<div className="flex items-center gap-1 flex-wrap">
						{[
							{ key: "quarterly" as const, label: "Quarterly", count: hs.quarterlyHistory?.rows?.length ?? 0 },
							{ key: "pl" as const, label: "Profit & Loss", count: hs.plHistory?.rows?.length ?? 0 },
							{ key: "bs" as const, label: "Balance Sheet", count: hs.bsHistory?.rows?.length ?? 0 },
							{ key: "cf" as const, label: "Cash Flow", count: hs.cfHistory?.rows?.length ?? 0 },
							{ key: "ratios" as const, label: "Ratios", count: hs.ratiosHistory?.rows?.length ?? 0 },
						].map((tab) => (
							<Button
								key={tab.key}
								type="button"
								variant={statementView === tab.key ? "secondary" : "ghost"}
								size="sm"
								className="h-6 text-[10px] px-2.5"
								onClick={() => setStatementView(tab.key)}
							>
								{tab.label}
								{tab.count > 0 && (
									<span className="ml-1 text-[9px] opacity-70">({tab.count})</span>
								)}
							</Button>
						))}
					</div>
				</div>

				{renderStatementTable(
					activeTable,
					`No ${statementView.toUpperCase()} statement table cached in Screener DB yet. Use "Research PDF" or "Full Research Report" to run a live filing scrape.`,
				)}
			</div>

			{/* Investment Thesis & Key Risks */}
			<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
				<div className="border rounded-xl bg-emerald-50/40 dark:bg-emerald-950/10 border-emerald-200 dark:border-emerald-900 p-4 space-y-2">
					<h4 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
						<Sparkles className="h-3.5 w-3.5" />
						Investment Thesis Pillars
					</h4>
					<ul className="space-y-1.5 text-xs">
						{tearSheet.thesis.map((item, idx) => (
							<li key={idx} className="flex items-start gap-2">
								<span className="shrink-0 w-4 h-4 rounded-full bg-emerald-600 text-white text-[10px] flex items-center justify-center font-bold mt-0.5">
									{idx + 1}
								</span>
								<span className="text-foreground/90 leading-snug">{item}</span>
							</li>
						))}
					</ul>
				</div>

				<div className="border rounded-xl bg-red-50/40 dark:bg-red-950/10 border-red-200 dark:border-red-900 p-4 space-y-2">
					<h4 className="text-xs font-bold uppercase tracking-wider text-red-700 dark:text-red-400 flex items-center gap-1.5">
						<Activity className="h-3.5 w-3.5" />
						Key Risk Factors
					</h4>
					<ul className="space-y-1.5 text-xs">
						{tearSheet.risks.map((item, idx) => (
							<li key={idx} className="flex items-start gap-2">
								<span className="shrink-0 w-4 h-4 rounded-full bg-red-600 text-white text-[10px] flex items-center justify-center font-bold mt-0.5">
									{idx + 1}
								</span>
								<span className="text-foreground/90 leading-snug">{item}</span>
							</li>
						))}
					</ul>
				</div>
			</div>

			{tearSheet.managementNote && (
				<div className="border rounded-lg bg-muted/20 p-3 text-xs flex items-start gap-2">
					<Layers className="h-4 w-4 text-primary shrink-0 mt-0.5" />
					<div>
						<span className="font-semibold text-foreground">Governance & Management Note: </span>
						<span className="text-muted-foreground">{tearSheet.managementNote}</span>
					</div>
				</div>
			)}

			{/* Lazy AI Sector Trends & Outlook */}
			<div className="border rounded-xl bg-card/70 p-4 space-y-2.5">
				<div className="flex items-center justify-between gap-2 flex-wrap">
					<div className="flex items-center gap-2">
						<Sparkles className="h-4 w-4 text-amber-500" />
						<h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
							AI Sector Trends & Strategic Outlook
						</h4>
					</div>
					{!aiCommentary && (
						<Button
							type="button"
							variant="outline"
							size="sm"
							className="h-7 text-xs"
							disabled={aiOutlookLoading}
							onClick={() => setLoadAiOutlook(true)}
						>
							{aiOutlookLoading ? (
								<>
									<Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
									Synthesizing...
								</>
							) : (
								<>
									<Sparkles className="h-3.5 w-3.5 mr-1 text-amber-500" />
									Generate AI Sector Outlook
								</>
							)}
						</Button>
					)}
				</div>

				{aiCommentary ? (
					<div className="space-y-2 text-xs">
						{[
							{ label: "Industry Trends & Tailwinds", text: aiCommentary.industryTrends },
							{ label: "Expansion & Strategic Initiatives", text: aiCommentary.expansionPlans },
							{ label: "Investor Outlook", text: aiCommentary.outlook },
						].map((item) => (
							<div key={item.label} className="flex items-start gap-2 p-2 rounded-lg bg-muted/20">
								<ChevronRight className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
								<div>
									<p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
										{item.label}
									</p>
									<p className="text-foreground/90 leading-relaxed">{item.text}</p>
								</div>
							</div>
						))}
						<p className="text-[10px] text-muted-foreground">
							{aiOutlookRes?.data?.disclaimer}
						</p>
					</div>
				) : (
					<p className="text-xs text-muted-foreground">
						On-demand AI synthesis of sector tailwinds, expansion drivers, and outlook (cached 6h; does not delay Tear-Sheet load).
					</p>
				)}
			</div>
		</div>
	);
}
