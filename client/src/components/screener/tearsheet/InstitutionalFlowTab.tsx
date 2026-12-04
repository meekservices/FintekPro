import React from "react";
import { Badge } from "@/components/ui/badge";
import {
	Users,
	Landmark,
	TrendingUp,
	Activity,
	Calendar,
	Newspaper,
	ExternalLink,
	AlertTriangle,
} from "lucide-react";
import type { TearSheetData } from "./types";

interface InstitutionalFlowTabProps {
	tearSheet: TearSheetData;
	stockDetail: any;
	onSelectPeerSymbol?: (symbol: string) => void;
}

export function InstitutionalFlowTab({
	tearSheet,
	stockDetail,
	onSelectPeerSymbol,
}: InstitutionalFlowTabProps) {
	const flow = tearSheet.institutionalFlow;
	const derivatives = stockDetail?.derivatives;
	const relativePeers: Array<any> = stockDetail?.relativeValuation?.peers || [];
	const corp = stockDetail?.corporateActions;
	const boardMeetings: Array<{ meetingDate: string; purpose: string }> =
		stockDetail?.boardMeetings || [];
	const announcements: Array<{ title: string; link: string; date: string }> =
		stockDetail?.announcements || [];

	return (
		<div className="space-y-4">
			{/* Institutional Flow & Smart-Money Footprint */}
			<div className="border rounded-xl bg-card/70 p-4 space-y-3">
				<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
					<div className="flex items-center gap-2">
						<Landmark className="h-4 w-4 text-primary" />
						<h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
							Smart-Money Flow & Block / Insider Footprint
						</h4>
					</div>
					<div className="flex items-center gap-2">
						<Badge
							variant="outline"
							className={`text-[10px] font-bold ${
								flow.institutionalSentimentScore >= 65
									? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
									: flow.institutionalSentimentScore <= 35
										? "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30"
										: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
							}`}
						>
							{flow.classification.replace(/_/g, " ")} ({flow.institutionalSentimentScore}/100)
						</Badge>
					</div>
				</div>

				<p className="text-xs text-muted-foreground">{flow.explanation}</p>

				<div className="grid grid-cols-3 gap-2.5 text-xs">
					<div className="p-2.5 rounded-lg border bg-muted/20">
						<span className="text-[10px] text-muted-foreground block">30D Reported Buys</span>
						<span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
							₹{flow.blockDealSummary.totalBlockBuyValueCr.toFixed(2)} Cr
						</span>
					</div>
					<div className="p-2.5 rounded-lg border bg-muted/20">
						<span className="text-[10px] text-muted-foreground block">30D Reported Sells</span>
						<span className="font-mono font-bold text-red-500">
							₹{flow.blockDealSummary.totalBlockSellValueCr.toFixed(2)} Cr
						</span>
					</div>
					<div className="p-2.5 rounded-lg border bg-muted/20">
						<span className="text-[10px] text-muted-foreground block">Net Flow</span>
						<span
							className={`font-mono font-bold ${
								flow.blockDealSummary.netBlockFlowCr >= 0
									? "text-emerald-600 dark:text-emerald-400"
									: "text-red-500"
							}`}
						>
							{flow.blockDealSummary.netBlockFlowCr >= 0 ? "+" : ""}₹
							{flow.blockDealSummary.netBlockFlowCr.toFixed(2)} Cr
						</span>
					</div>
				</div>

				{flow.alerts.length > 0 && (
					<div className="space-y-1.5">
						{flow.alerts.map((a, idx) => (
							<div
								key={idx}
								className={`p-2 rounded border text-xs flex items-start gap-2 ${
									a.type === "PLEDGE_RISK" || a.type === "BEARISH_DUMP"
										? "bg-red-50/50 dark:bg-red-950/20 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300"
										: a.type === "BULLISH_BLOCK" || a.type === "BULLISH_INSIDER"
											? "bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300"
											: "bg-muted/30 text-muted-foreground"
								}`}
							>
								<AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
								<span>{a.message}</span>
							</div>
						))}
					</div>
				)}
			</div>

			{/* Top Institutional / AMFI Mutual Fund Holders & Insider Trades */}
			<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
				<div className="border rounded-xl bg-card/70 p-4 space-y-2.5">
					<div className="flex items-center justify-between">
						<h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
							<Users className="h-3.5 w-3.5 text-indigo-600" />
							{tearSheet.institutionalHoldersSource === "amfi_mutual_funds"
								? "Top Mutual Fund Holders (AMFI)"
								: "Institutional Holders"}
						</h4>
						<Badge variant="outline" className="text-[9px]">
							{tearSheet.institutionalHolders.length} Holders
						</Badge>
					</div>
					{tearSheet.institutionalHolders.length > 0 ? (
						<div className="max-h-[240px] overflow-y-auto divide-y text-xs">
							{tearSheet.institutionalHolders.slice(0, 12).map((h) => (
								<div key={h.id} className="py-1.5 flex items-center justify-between gap-2">
									<div className="min-w-0">
										<p className="font-medium text-foreground truncate" title={h.holder || ""}>
											{h.holder || "Institutional Fund"}
										</p>
										{h.amcName && (
											<p className="text-[10px] text-muted-foreground truncate">{h.amcName}</p>
										)}
									</div>
									<div className="text-right shrink-0 font-mono">
										{h.weightPercent && (
											<span className="font-semibold text-foreground block">
												{Number(h.weightPercent).toFixed(2)}%
											</span>
										)}
										{h.dateReported && (
											<span className="text-[9px] text-muted-foreground block">
												{h.dateReported}
											</span>
										)}
									</div>
								</div>
							))}
						</div>
					) : (
						<p className="text-xs text-muted-foreground py-3">
							No scheme-level institutional holding filings recorded yet.
						</p>
					)}
				</div>

				<div className="border rounded-xl bg-card/70 p-4 space-y-2.5">
					<div className="flex items-center justify-between">
						<h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
							<Activity className="h-3.5 w-3.5 text-amber-600" />
							Insider & SAST Disclosures
						</h4>
						<Badge variant="outline" className="text-[9px]">
							{tearSheet.insiderTrades.length} Filings
						</Badge>
					</div>
					{tearSheet.insiderTrades.length > 0 ? (
						<div className="max-h-[240px] overflow-y-auto divide-y text-xs">
							{tearSheet.insiderTrades.slice(0, 12).map((t) => {
								const isSell = (t.transactionType || "").toLowerCase().includes("sale") ||
									(t.transactionType || "").toLowerCase().includes("sell");
								return (
									<div key={t.id} className="py-1.5 flex items-center justify-between gap-2">
										<div className="min-w-0">
											<p className="font-medium text-foreground truncate">
												{t.reportingName || "Promoter / Insider"}
											</p>
											<p className="text-[10px] text-muted-foreground">
												{t.transactionDate || t.filingDate || "—"} · {t.transactionType || "Trade"}
											</p>
										</div>
										<div className="text-right shrink-0 font-mono">
											<span className={`font-semibold block ${isSell ? "text-red-500" : "text-emerald-600"}`}>
												{t.securitiesTransacted
													? `${Number(t.securitiesTransacted).toLocaleString("en-IN")} sh`
													: "—"}
											</span>
											{t.price && (
												<span className="text-[9px] text-muted-foreground block">
													@ ₹{Number(t.price).toFixed(1)}
												</span>
											)}
										</div>
									</div>
								);
							})}
						</div>
					) : (
						<p className="text-xs text-muted-foreground py-3">
							No recent insider / SAST disclosures recorded.
						</p>
					)}
				</div>
			</div>

			{/* F&O Derivatives Positioning (if F&O eligible) */}
			{derivatives?.isFnoEligible && (
				<div className="border rounded-xl bg-card/70 p-4 space-y-2.5">
					<div className="flex items-center justify-between flex-wrap gap-2">
						<h4 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
							<TrendingUp className="h-4 w-4 text-purple-600" />
							F&O Derivatives Positioning & OI Walls
						</h4>
						<div className="flex items-center gap-1.5">
							<Badge variant="outline" className="text-[10px] font-semibold">
								{String(derivatives.buildup || "NEUTRAL").replace(/_/g, " ")}
							</Badge>
							<Badge variant="outline" className="text-[10px] font-mono">
								PCR: {Number(derivatives.pcr || 0).toFixed(2)} ({derivatives.pcrSentiment})
							</Badge>
						</div>
					</div>
					<p className="text-xs text-muted-foreground">{derivatives.buildupInterpretation}</p>
					<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
						<div className="p-2 rounded bg-muted/30">
							<span className="text-[10px] font-sans text-muted-foreground block">Futures Price</span>
							<span className="font-bold">₹{Number(derivatives.futuresPrice || 0).toLocaleString("en-IN")}</span>
						</div>
						<div className="p-2 rounded bg-muted/30">
							<span className="text-[10px] font-sans text-muted-foreground block">Max Pain Strike</span>
							<span className="font-bold">₹{Number(derivatives.maxPainStrike || 0).toLocaleString("en-IN")}</span>
						</div>
						<div className="p-2 rounded bg-muted/30">
							<span className="text-[10px] font-sans text-muted-foreground block">OI Support</span>
							<span className="font-bold text-emerald-600">₹{Number(derivatives.primarySupportStrike || 0).toLocaleString("en-IN")}</span>
						</div>
						<div className="p-2 rounded bg-muted/30">
							<span className="text-[10px] font-sans text-muted-foreground block">OI Resistance</span>
							<span className="font-bold text-amber-600">₹{Number(derivatives.primaryResistanceStrike || 0).toLocaleString("en-IN")}</span>
						</div>
					</div>
				</div>
			)}

			{/* Peer Comparison Table (Interactive in-place drilldown) */}
			{relativePeers.length > 0 && (
				<div className="border rounded-xl bg-card/70 p-4 space-y-2.5">
					<div className="flex items-center justify-between">
						<h4 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
							<Users className="h-4 w-4 text-primary" />
							Sector Peer Comparison
						</h4>
						<span className="text-[10px] text-muted-foreground">
							Click any peer to switch tear-sheet
						</span>
					</div>
					<div className="overflow-x-auto">
						<table className="w-full text-xs">
							<thead>
								<tr className="border-b text-muted-foreground">
									<th className="text-left py-1.5 px-2">Company</th>
									<th className="text-right py-1.5 px-2">CMP</th>
									<th className="text-right py-1.5 px-2">Mkt Cap</th>
									<th className="text-right py-1.5 px-2">P/E</th>
									<th className="text-right py-1.5 px-2">P/B</th>
									<th className="text-right py-1.5 px-2">ROE</th>
									<th className="text-right py-1.5 px-2">D/E</th>
								</tr>
							</thead>
							<tbody>
								{relativePeers.slice(0, 8).map((p: any) => (
									<tr key={p.symbol} className="border-b last:border-0 hover:bg-muted/30">
										<td className="py-1.5 px-2">
											{onSelectPeerSymbol ? (
												<button
													type="button"
													onClick={() => onSelectPeerSymbol(p.symbol)}
													className="text-left font-medium text-primary hover:underline flex items-center gap-1"
												>
													<span>{p.symbol}</span>
													<span className="text-[10px] text-muted-foreground truncate max-w-[140px]">
														{p.companyName}
													</span>
												</button>
											) : (
												<span className="font-medium">{p.symbol}</span>
											)}
										</td>
										<td className="text-right py-1.5 px-2 font-mono">
											{p.currentPrice ? `₹${Number(p.currentPrice).toLocaleString("en-IN")}` : "—"}
										</td>
										<td className="text-right py-1.5 px-2 font-mono text-muted-foreground">
											{p.marketCapCr ? `₹${Math.round(p.marketCapCr).toLocaleString("en-IN")} Cr` : "—"}
										</td>
										<td className="text-right py-1.5 px-2 font-mono">
											{p.peRatio != null ? Number(p.peRatio).toFixed(1) : "—"}
										</td>
										<td className="text-right py-1.5 px-2 font-mono">
											{p.pbRatio != null ? Number(p.pbRatio).toFixed(2) : "—"}
										</td>
										<td className="text-right py-1.5 px-2 font-mono">
											{p.roe != null
												? `${(Math.abs(Number(p.roe)) <= 1.5 ? Number(p.roe) * 100 : Number(p.roe)).toFixed(1)}%`
												: "—"}
										</td>
										<td className="text-right py-1.5 px-2 font-mono">
											{p.debtToEquity != null ? Number(p.debtToEquity).toFixed(2) : "—"}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</div>
			)}

			{/* Corporate Catalysts, Board Meetings & News */}
			{(announcements.length > 0 ||
				boardMeetings.length > 0 ||
				tearSheet.news.length > 0 ||
				(corp && (corp.dividends?.length || corp.splits?.length || corp.bonus?.length))) && (
				<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
					<div className="border rounded-xl bg-card/70 p-4 space-y-2">
						<h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
							<Calendar className="h-3.5 w-3.5 text-cyan-600" />
							Corporate Actions & Board Meetings
						</h4>
						<div className="max-h-[200px] overflow-y-auto space-y-1.5 text-xs">
							{boardMeetings.slice(0, 5).map((m, idx) => (
								<div key={`bm-${idx}`} className="p-2 rounded bg-muted/30">
									<span className="font-mono text-[10px] text-primary block">{m.meetingDate}</span>
									<span className="text-foreground/90">{m.purpose}</span>
								</div>
							))}
							{announcements.slice(0, 5).map((a, idx) => (
								<div key={`ann-${idx}`} className="p-2 rounded bg-muted/20 flex items-start justify-between gap-2">
									<div>
										<span className="font-mono text-[10px] text-muted-foreground block">{a.date}</span>
										<span className="text-foreground/90">{a.title}</span>
									</div>
									{a.link && (
										<a href={a.link} target="_blank" rel="noreferrer" className="text-primary shrink-0">
											<ExternalLink className="h-3.5 w-3.5" />
										</a>
									)}
								</div>
							))}
							{boardMeetings.length === 0 && announcements.length === 0 && (
								<p className="text-muted-foreground">No upcoming board meetings or exchange filings.</p>
							)}
						</div>
					</div>

					<div className="border rounded-xl bg-card/70 p-4 space-y-2">
						<h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
							<Newspaper className="h-3.5 w-3.5 text-amber-600" />
							Latest Market News
						</h4>
						<div className="max-h-[200px] overflow-y-auto space-y-1.5 text-xs">
							{tearSheet.news.length > 0 ? (
								tearSheet.news.map((n) => (
									<div key={n.id} className="p-2 rounded bg-muted/20 flex items-start justify-between gap-2">
										<div>
											<span className="text-[10px] text-muted-foreground block">
												{n.site || "Market Wire"} · {n.publishedDate || ""}
											</span>
											<p className="font-medium text-foreground/90 line-clamp-2">{n.title}</p>
										</div>
										{n.url && (
											<a href={n.url} target="_blank" rel="noreferrer" className="text-primary shrink-0">
												<ExternalLink className="h-3.5 w-3.5" />
											</a>
										)}
									</div>
								))
							) : (
								<p className="text-muted-foreground">No recent stock-specific news items cached.</p>
							)}
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
