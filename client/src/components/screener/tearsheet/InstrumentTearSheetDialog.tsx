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
import {
	ResponsiveContainer,
	ComposedChart,
	Line,
	XAxis,
	YAxis,
	Tooltip,
	CartesianGrid,
} from "recharts";
import {
	Loader2,
	Bot,
	BookmarkPlus,
	ShieldCheck,
	Landmark,
	Building2,
	Layers,
	TrendingUp,
	Info,
} from "lucide-react";
import { authedFetch } from "@/lib/queryClient";

export type NonEquityInstrumentType = "mutual_fund" | "bond" | "debt" | "reit_invit" | "etf";

export interface InstrumentTearSheetTarget {
	id: string;
	symbol?: string;
	name: string;
	instrumentType: NonEquityInstrumentType;
	isin?: string | null;
	currentPrice?: number | null;
}

export interface InstrumentTearSheetDialogProps {
	target: InstrumentTearSheetTarget | null;
	isOpen: boolean;
	onClose: () => void;
	handleOpenChat: (instrument: any) => void;
	onSaveToResearchList?: (ts: any) => void;
}

function fmtNum(v: number | null | undefined, dec = 2, suffix = ""): string {
	if (v == null || Number.isNaN(v)) return "—";
	return `${v.toFixed(dec)}${suffix}`;
}

function fmtRs(v: number | null | undefined, dec = 2): string {
	if (v == null || Number.isNaN(v)) return "—";
	return `₹${v.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
}

function fmtCr(v: number | null | undefined): string {
	if (v == null || Number.isNaN(v)) return "—";
	const cr = v >= 1_000_000 ? v / 10_000_000 : v;
	if (cr >= 1000) return `₹${Math.round(cr).toLocaleString("en-IN")} Cr`;
	return `₹${cr.toFixed(1)} Cr`;
}

export function InstrumentTearSheetDialog({
	target,
	isOpen,
	onClose,
	handleOpenChat,
	onSaveToResearchList,
}: InstrumentTearSheetDialogProps) {
	const id = target?.id || "";
	const instType = target?.instrumentType || "mutual_fund";

	const { data: res, isLoading, error } = useQuery<{
		success: boolean;
		data: any;
	}>({
		queryKey: [`/api/screener/instruments/${encodeURIComponent(id)}/tearsheet`, instType],
		queryFn: async () => {
			const r = await authedFetch(
				`/api/screener/instruments/${encodeURIComponent(id)}/tearsheet?type=${encodeURIComponent(instType)}`,
				{ credentials: "include" },
			);
			if (!r.ok) throw new Error("Failed to load institutional tear-sheet");
			return r.json();
		},
		enabled: isOpen && !!id,
		staleTime: 60_000,
	});

	if (!target) return null;
	const ts = res?.data ?? null;

	const headerIcon =
		instType === "bond" || instType === "debt" ? (
			<Landmark className="h-5 w-5 text-amber-600" />
		) : instType === "reit_invit" ? (
			<Building2 className="h-5 w-5 text-cyan-600" />
		) : instType === "etf" ? (
			<TrendingUp className="h-5 w-5 text-emerald-600" />
		) : (
			<Layers className="h-5 w-5 text-purple-600" />
		);

	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-w-5xl w-[96vw] max-h-[92vh] overflow-y-auto p-4 sm:p-6 space-y-4">
				<DialogHeader className="pb-3 border-b">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
						<div>
							<DialogTitle className="text-lg font-bold flex items-center gap-2 flex-wrap">
								{headerIcon}
								<span>{ts?.name || target.name}</span>
								<Badge variant="outline" className="font-mono text-[10px] uppercase">
									{ts?.category || instType.replace(/_/g, " ")}
								</Badge>
								{ts?.quantScore && (
									<Badge
										variant="outline"
										className={`text-[10px] font-bold ${
											ts.quantScore.overall >= 72
												? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
												: ts.quantScore.overall >= 52
													? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
													: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30"
										}`}
									>
										{ts.quantScore.label} ({ts.quantScore.overall}/100)
									</Badge>
								)}
							</DialogTitle>
							<DialogDescription className="text-xs text-muted-foreground mt-1 flex items-center gap-2 flex-wrap">
								<span>{ts?.subTitle || target.symbol || target.id}</span>
								{ts?.issuerOrAmc && <span>• {ts.issuerOrAmc}</span>}
								{ts?.isin && <span className="font-mono">• ISIN: {ts.isin}</span>}
							</DialogDescription>
						</div>
						<div className="flex items-center gap-1.5 flex-wrap">
							{onSaveToResearchList && ts && (
								<Button
									variant="outline"
									size="sm"
									className="h-8 text-xs font-medium"
									onClick={() => onSaveToResearchList(ts)}
								>
									<BookmarkPlus className="h-3.5 w-3.5 mr-1 text-primary" />
									Save to List
								</Button>
							)}
							<Button
								variant="secondary"
								size="sm"
								className="h-8 text-xs font-medium"
								onClick={() =>
									handleOpenChat({
										id: String(ts?.identifier || target.id),
										name: String(ts?.name || target.name),
										symbol: target.symbol || ts?.identifier,
										assetType: instType,
										sector: ts?.category || undefined,
										currentPrice:
											ts?.mutualFundDetails?.nav ??
											ts?.bondDetails?.currentPrice ??
											ts?.reitInvitDetails?.currentPrice ??
											ts?.etfDetails?.currentPrice ??
											target.currentPrice,
										rating: ts?.quantScore?.label,
									})
								}
							>
								<Bot className="h-3.5 w-3.5 mr-1 text-primary" />
								Ask FASP-AI
							</Button>
						</div>
					</div>
				</DialogHeader>

				{isLoading ? (
					<div className="flex flex-col items-center justify-center py-14 gap-2 text-muted-foreground">
						<Loader2 className="h-6 w-6 animate-spin text-primary" />
						<span className="text-xs">Loading institutional tear-sheet metrics...</span>
					</div>
				) : error || !ts ? (
					<div className="p-6 text-center text-sm text-muted-foreground border rounded-lg">
						Unable to load institutional tear-sheet for {target.name}.
					</div>
				) : (
					<div className="space-y-4">
						{/* Quant Score Strip */}
						<div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
							<div className="p-3 rounded-lg border bg-muted/20">
								<div className="text-[10px] uppercase tracking-wider text-muted-foreground">
									Institutional Score
								</div>
								<div className="text-2xl font-bold font-mono mt-0.5 text-primary">
									{ts.quantScore.overall}/100
								</div>
								<div className="text-[11px] font-medium mt-0.5">
									Signal: {ts.advisoryGovernance.recommendation}
								</div>
							</div>
							{ts.quantScore.breakdown.map((b: any) => (
								<div key={b.label} className="p-3 rounded-lg border bg-card">
									<div className="text-[10px] uppercase tracking-wider text-muted-foreground flex justify-between">
										<span>{b.label}</span>
										<span>Wt {b.weight}</span>
									</div>
									<div className="text-xl font-bold font-mono mt-0.5">{b.score}/100</div>
									<div className="w-full h-1.5 bg-muted rounded-full mt-1.5 overflow-hidden">
										<div
											className={`h-full rounded-full ${
												b.score >= 70 ? "bg-emerald-500" : b.score >= 50 ? "bg-amber-500" : "bg-red-500"
											}`}
											style={{ width: `${Math.min(100, Math.max(0, b.score))}%` }}
										/>
									</div>
								</div>
							))}
						</div>

						{/* ── Mutual Fund Section ─────────────────────────────────────── */}
						{ts.mutualFundDetails && (
							<div className="space-y-4">
								<div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
									{[
										["NAV", fmtRs(ts.mutualFundDetails.nav)],
										["1Y / 3Y / 5Y", `${fmtNum(ts.mutualFundDetails.returns1y, 1, "%")} / ${fmtNum(ts.mutualFundDetails.returns3y, 1, "%")} / ${fmtNum(ts.mutualFundDetails.returns5y, 1, "%")}`],
										["AUM", fmtCr(ts.mutualFundDetails.aum)],
										["Expense Ratio", fmtNum(ts.mutualFundDetails.expenseRatio, 2, "%")],
										["Sharpe / Sortino", `${fmtNum(ts.mutualFundDetails.sharpeRatio)} / ${fmtNum(ts.mutualFundDetails.sortinoRatio)}`],
										["Alpha / Beta", `${fmtNum(ts.mutualFundDetails.alpha)} / ${fmtNum(ts.mutualFundDetails.beta)}`],
										["Std Dev / Max DD", `${fmtNum(ts.mutualFundDetails.standardDeviation, 1, "%")} / ${fmtNum(ts.mutualFundDetails.maxDrawdown, 1, "%")}`],
										["Portfolio P/E & P/B", `${fmtNum(ts.mutualFundDetails.peRatio, 1)}x / ${fmtNum(ts.mutualFundDetails.pbRatio, 1)}x`],
										["Treynor / Turnover", `${fmtNum(ts.mutualFundDetails.treynorRatio)} / ${fmtNum(ts.mutualFundDetails.portfolioTurnover, 0, "%")}`],
										["Min SIP / Lumpsum", `${fmtRs(ts.mutualFundDetails.minSipAmount, 0)} / ${fmtRs(ts.mutualFundDetails.minLumpsumAmount, 0)}`],
										["Exit Load", ts.mutualFundDetails.exitLoadPercent != null ? `${ts.mutualFundDetails.exitLoadPercent}% (${ts.mutualFundDetails.exitLoadDays ?? 365}d)` : "—"],
										["Benchmark", ts.mutualFundDetails.benchmarkIndex || "Category Index"],
									].map(([label, val]) => (
										<div key={String(label)} className="p-2.5 rounded-md border bg-muted/10">
											<div className="text-[10px] text-muted-foreground">{label}</div>
											<div className="text-xs font-semibold font-mono mt-0.5 truncate" title={String(val)}>
												{val}
											</div>
										</div>
									))}
								</div>

								{ts.mutualFundDetails.navHistory.length > 2 && (
									<div className="p-3 rounded-lg border bg-card">
										<div className="text-xs font-semibold mb-2">Historical NAV Trajectory (Last {ts.mutualFundDetails.navHistory.length} Sessions)</div>
										<div className="h-52 w-full">
											<ResponsiveContainer width="100%" height="100%">
												<ComposedChart data={ts.mutualFundDetails.navHistory}>
													<CartesianGrid strokeDasharray="3 3" opacity={0.25} />
													<XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={24} />
													<YAxis domain={["auto", "auto"]} tick={{ fontSize: 10 }} width={48} />
													<Tooltip />
													<Line type="monotone" dataKey="nav" stroke="#7c3aed" strokeWidth={2} dot={false} name="NAV (₹)" />
												</ComposedChart>
											</ResponsiveContainer>
										</div>
									</div>
								)}

								<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
									<div className="p-3 rounded-lg border bg-card">
										<div className="text-xs font-semibold mb-2">Equity Look-Through — Top Underlying Holdings</div>
										{ts.mutualFundDetails.topHoldings.length === 0 ? (
											<p className="text-xs text-muted-foreground py-4 text-center">No underlying holdings data available for this scheme.</p>
										) : (
											<div className="overflow-x-auto">
											<table className="w-full text-xs">
												<thead className="text-[10px] uppercase text-muted-foreground border-b">
													<tr>
														<th className="py-1 text-left">Stock</th>
														<th className="py-1 text-left">Sector</th>
														<th className="py-1 text-right">Weight %</th>
													</tr>
												</thead>
												<tbody className="divide-y">
													{ts.mutualFundDetails.topHoldings.map((h: any) => (
														<tr key={h.stockSymbol}>
															<td className="py-1.5 font-medium">{h.stockName || h.stockSymbol}</td>
															<td className="py-1.5 text-muted-foreground">{h.sector || "—"}</td>
															<td className="py-1.5 text-right font-mono font-semibold">{h.holdingPercentage.toFixed(2)}%</td>
														</tr>
													))}
												</tbody>
											</table>
											</div>
										)}
									</div>

									<div className="p-3 rounded-lg border bg-card space-y-3">
										<div className="text-xs font-semibold">Category Peer Benchmarking</div>
										{ts.mutualFundDetails.categoryPeers.length === 0 ? (
											<p className="text-xs text-muted-foreground py-4 text-center">No category peers found.</p>
										) : (
											<div className="overflow-x-auto">
											<table className="w-full text-xs">
												<thead className="text-[10px] uppercase text-muted-foreground border-b">
													<tr>
														<th className="py-1 text-left">Peer Scheme</th>
														<th className="py-1 text-right">3Y %</th>
														<th className="py-1 text-right">Sharpe</th>
														<th className="py-1 text-right">TER</th>
													</tr>
												</thead>
												<tbody className="divide-y">
													{ts.mutualFundDetails.categoryPeers.map((p: any) => (
														<tr key={p.schemeCode}>
															<td className="py-1.5 max-w-[190px] truncate" title={p.schemeName}>{p.schemeName}</td>
															<td className="py-1.5 text-right font-mono">{fmtNum(p.returns3y, 1, "%")}</td>
															<td className="py-1.5 text-right font-mono">{fmtNum(p.sharpeRatio)}</td>
															<td className="py-1.5 text-right font-mono">{fmtNum(p.expenseRatio, 2, "%")}</td>
														</tr>
													))}
												</tbody>
											</table>
											</div>
										)}
										{ts.mutualFundDetails.sectorAllocation.length > 0 && (
											<div className="pt-2 border-t space-y-1.5">
												<div className="text-[11px] font-semibold text-muted-foreground">Top Sector Exposure</div>
												{ts.mutualFundDetails.sectorAllocation.map((s: any) => (
													<div key={s.sector} className="flex items-center gap-2 text-xs">
														<span className="flex-1 truncate">{s.sector}</span>
														<div className="w-24 h-1.5 bg-muted rounded-full overflow-hidden">
															<div className="h-full bg-purple-600 rounded-full" style={{ width: `${Math.min(100, s.weightPct * 2)}%` }} />
														</div>
														<span className="font-mono w-12 text-right">{s.weightPct.toFixed(1)}%</span>
													</div>
												))}
											</div>
										)}
									</div>
								</div>
							</div>
						)}

						{/* ── Bond / Fixed Income Section ─────────────────────────────── */}
						{ts.bondDetails && (
							<div className="space-y-4">
								<div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2">
									{[
										["Yield to Maturity", fmtNum(ts.bondDetails.yieldToMaturity, 2, "%")],
										["Coupon Rate", `${fmtNum(ts.bondDetails.couponRate, 2, "%")} (${ts.bondDetails.couponFrequency || "Annual"})`],
										["Pre-Tax Eq. (30% Slab)", fmtNum(ts.bondDetails.afterTaxEquivalentYield30Pct, 2, "%")],
										["Credit Rating", `${ts.bondDetails.creditRating || "—"}${ts.bondDetails.ratingAgency ? ` (${ts.bondDetails.ratingAgency})` : ""}`],
										["Maturity / Tenor", `${ts.bondDetails.maturityDate || "—"}${ts.bondDetails.tenorYears ? ` (${ts.bondDetails.tenorYears}Y)` : ""}`],
										["Clean Price / Face", `${fmtRs(ts.bondDetails.currentPrice)} / ${fmtRs(ts.bondDetails.faceValue, 0)}`],
										["Modified Duration", fmtNum(ts.bondDetails.modifiedDuration, 2, " yrs")],
										["Convexity", fmtNum(ts.bondDetails.convexity, 2)],
										["Min Investment", fmtRs(ts.bondDetails.minimumInvestment, 0)],
										["Security / Tax", `${ts.bondDetails.secured ? "Secured" : "Unsecured"} · ${ts.bondDetails.taxStatus === "taxfree" ? "Tax-Free" : "Taxable"}`],
									].map(([label, val]) => (
										<div key={String(label)} className="p-2.5 rounded-md border bg-muted/10">
											<div className="text-[10px] text-muted-foreground">{label}</div>
											<div className="text-xs font-semibold font-mono mt-0.5">{val}</div>
										</div>
									))}
								</div>

								<div className="p-3 rounded-lg border bg-card">
									<div className="text-xs font-semibold mb-2">Duration & Convexity Price Sensitivity Matrix (Rate Shock Scenarios)</div>
									<div className="overflow-x-auto">
									<table className="w-full text-xs">
										<thead className="text-[10px] uppercase text-muted-foreground border-b">
											<tr>
												<th className="py-1.5 text-left">Interest Rate Scenario</th>
												<th className="py-1.5 text-right">Pro-Forma Yield %</th>
												<th className="py-1.5 text-right">Est. Price Move %</th>
												<th className="py-1.5 text-right">Est. Clean Price</th>
											</tr>
										</thead>
										<tbody className="divide-y">
											{ts.bondDetails.yieldSensitivity.map((row: any) => (
												<tr key={row.shockBps} className={row.shockBps === 0 ? "bg-muted/30 font-semibold" : ""}>
													<td className="py-1.5">{row.label}</td>
													<td className="py-1.5 text-right font-mono">{row.estimatedYield.toFixed(2)}%</td>
													<td className={`py-1.5 text-right font-mono ${row.priceChangePct > 0 ? "text-emerald-600" : row.priceChangePct < 0 ? "text-red-500" : ""}`}>
														{row.priceChangePct > 0 ? "+" : ""}{row.priceChangePct.toFixed(2)}%
													</td>
													<td className="py-1.5 text-right font-mono">{fmtRs(row.estimatedPrice)}</td>
												</tr>
											))}
										</tbody>
									</table>
									</div>
								</div>
							</div>
						)}

						{/* ── REIT & InvIT Section ────────────────────────────────────── */}
						{ts.reitInvitDetails && (
							<div className="space-y-4">
								<div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2">
									{[
										["Current Price", fmtRs(ts.reitInvitDetails.currentPrice)],
										["Published NAV", fmtRs(ts.reitInvitDetails.nav)],
										["Premium / Discount", fmtNum(ts.reitInvitDetails.premiumToNav, 1, "%")],
										["Distribution Yield", fmtNum(ts.reitInvitDetails.distributionYield, 2, "%")],
										["Market Cap", fmtCr(ts.reitInvitDetails.marketCap)],
										["Debt / Equity", fmtNum(ts.reitInvitDetails.debtToEquity, 2, "x")],
										["Interest Coverage", fmtNum(ts.reitInvitDetails.interestCoverageRatio, 2, "x")],
										["Occupancy / Life", ts.reitInvitDetails.occupancyRate != null ? `${ts.reitInvitDetails.occupancyRate}%` : ts.reitInvitDetails.concessionLife != null ? `${ts.reitInvitDetails.concessionLife} yrs` : "—"],
										["1Y / 3Y Total Ret", `${fmtNum(ts.reitInvitDetails.returns1Y, 1, "%")} / ${fmtNum(ts.reitInvitDetails.returns3Y, 1, "%")}`],
										["AI Fair Target", fmtRs(ts.reitInvitDetails.aiTargetPrice)],
									].map(([label, val]) => (
										<div key={String(label)} className="p-2.5 rounded-md border bg-muted/10">
											<div className="text-[10px] text-muted-foreground">{label}</div>
											<div className="text-xs font-semibold font-mono mt-0.5">{val}</div>
										</div>
									))}
								</div>
								<div className="p-3 rounded-lg border bg-card grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
									<div className="space-y-1">
										<div className="font-semibold">Trust Structure & SEBI Classification</div>
										<div className="text-muted-foreground">Sponsor: <span className="text-foreground font-medium">{ts.reitInvitDetails.sponsor || "—"}</span></div>
										<div className="text-muted-foreground">Geography / Sector: <span className="text-foreground">{ts.reitInvitDetails.geography || ts.reitInvitDetails.sector || "—"}</span></div>
										<div className="text-muted-foreground">{ts.reitInvitDetails.cashFlowMetricLabel}: <span className="text-foreground font-mono">{fmtCr(ts.reitInvitDetails.cashFlowMetricValue)}</span></div>
									</div>
									<div className="space-y-1">
										<div className="font-semibold">Institutional Notes & Regulatory Reclassification</div>
										<div className="text-muted-foreground">AMFI Band: <span className="text-foreground font-medium">{ts.reitInvitDetails.amfiCapCategory || ts.reitInvitDetails.sebiAssetClass || "Real Asset"}</span></div>
										{ts.reitInvitDetails.aiRationale && (
											<p className="text-muted-foreground leading-relaxed">{ts.reitInvitDetails.aiRationale}</p>
										)}
									</div>
								</div>
							</div>
						)}

						{/* ── ETF Section ─────────────────────────────────────────────── */}
						{ts.etfDetails && (
							<div className="space-y-4">
								<div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
									{[
										["Price", fmtRs(ts.etfDetails.currentPrice)],
										["1D Change", fmtNum(ts.etfDetails.dayChangePercent, 2, "%")],
										["Market Cap", fmtCr(ts.etfDetails.marketCap)],
										["1M Return", fmtNum(ts.etfDetails.returns1M, 1, "%")],
										["1Y Return", fmtNum(ts.etfDetails.returns1Y, 1, "%")],
										["3Y Return", fmtNum(ts.etfDetails.returns3Y, 1, "%")],
									].map(([label, val]) => (
										<div key={String(label)} className="p-2.5 rounded-md border bg-muted/10">
											<div className="text-[10px] text-muted-foreground">{label}</div>
											<div className="text-xs font-semibold font-mono mt-0.5">{val}</div>
										</div>
									))}
								</div>
								{ts.etfDetails.priceHistory.length > 2 && (
									<div className="p-3 rounded-lg border bg-card">
										<div className="text-xs font-semibold mb-2">Price History (Last {ts.etfDetails.priceHistory.length} Sessions)</div>
										<div className="h-52 w-full">
											<ResponsiveContainer width="100%" height="100%">
												<ComposedChart data={ts.etfDetails.priceHistory}>
													<CartesianGrid strokeDasharray="3 3" opacity={0.25} />
													<XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={24} />
													<YAxis domain={["auto", "auto"]} tick={{ fontSize: 10 }} width={52} />
													<Tooltip />
													<Line type="monotone" dataKey="close" stroke="#16a34a" strokeWidth={2} dot={false} name="Close (₹)" />
												</ComposedChart>
											</ResponsiveContainer>
										</div>
									</div>
								)}
							</div>
						)}

						{/* Explainability & SEBI Governance Disclosure */}
						<div className="p-3 rounded-lg border border-blue-500/20 bg-blue-500/5 text-[11px] space-y-1.5">
							<div className="flex items-center justify-between flex-wrap gap-2 font-semibold text-blue-800 dark:text-blue-300">
								<span className="flex items-center gap-1.5">
									<ShieldCheck className="h-3.5 w-3.5" />
									SEBI FASP-AI v1.0 Decision Support · Model Confidence: {ts.advisoryGovernance.confidence_score}%
								</span>
								<span className="font-mono text-[10px] opacity-80">{ts.engine_version}</span>
							</div>
							<div className="text-muted-foreground flex items-start gap-1.5">
								<Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
								<span>{ts.advisoryGovernance.disclaimer}</span>
							</div>
						</div>
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}
