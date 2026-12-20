import React, { useEffect, useState } from "react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import {
	ResponsiveContainer,
	ComposedChart,
	Line,
	XAxis,
	YAxis,
	Tooltip,
	CartesianGrid,
} from "recharts";
import { Loader2, TrendingUp, RefreshCw, ShieldCheck, Info, Scale } from "lucide-react";

export interface BasketConstituentInput {
	symbol: string;
	name?: string;
	type?: "stock" | "mutual_fund" | "etf" | "debt";
	isin?: string | null;
	schemeCode?: string | null;
	weight?: number;
}

export interface BasketBacktestDialogProps {
	constituents: BasketConstituentInput[];
	isOpen: boolean;
	onClose: () => void;
}

function fmtPct(v: number | null | undefined, signed = false): string {
	if (v == null || Number.isNaN(v)) return "—";
	return `${signed && v > 0 ? "+" : ""}${v.toFixed(2)}%`;
}

function fmtRs(v: number | null | undefined): string {
	if (v == null || Number.isNaN(v)) return "—";
	return `₹${Math.round(v).toLocaleString("en-IN")}`;
}

export function BasketBacktestDialog({
	constituents,
	isOpen,
	onClose,
}: BasketBacktestDialogProps) {
	const [period, setPeriod] = useState<"1Y" | "3Y" | "5Y" | "MAX">("3Y");
	const [mode, setMode] = useState<"lumpsum" | "sip">("lumpsum");
	const [initialAmount, setInitialAmount] = useState(1_000_000);
	const [monthlySipAmount, setMonthlySipAmount] = useState(25_000);
	const [rebalanceFrequency, setRebalanceFrequency] = useState<"none" | "monthly" | "quarterly" | "annual">("quarterly");
	const [benchmarkCode, setBenchmarkCode] = useState("NIFTY50");
	const [weights, setWeights] = useState<Record<string, number>>({});

	useEffect(() => {
		if (!isOpen || constituents.length === 0) return;
		const eqWt = Number((100 / constituents.length).toFixed(2));
		const next: Record<string, number> = {};
		for (const c of constituents) {
			next[c.symbol] = c.weight && c.weight > 0 ? Number(c.weight.toFixed(2)) : eqWt;
		}
		setWeights(next);
	}, [isOpen, constituents.map((c) => c.symbol).join(",")]);

	const resetEqualWeights = () => {
		if (constituents.length === 0) return;
		const eqWt = Number((100 / constituents.length).toFixed(2));
		const next: Record<string, number> = {};
		for (const c of constituents) next[c.symbol] = eqWt;
		setWeights(next);
	};

	const payloadConstituents = constituents.map((c) => ({
		symbol: c.symbol,
		name: c.name || c.symbol,
		type: c.type || "stock",
		isin: c.isin || undefined,
		schemeCode: c.schemeCode || undefined,
		weight: weights[c.symbol] ?? 100 / Math.max(1, constituents.length),
	}));

	const queryFingerprint = JSON.stringify({
		payloadConstituents,
		period,
		mode,
		initialAmount,
		monthlySipAmount,
		rebalanceFrequency,
		benchmarkCode,
	});

	const { data: res, isLoading, isFetching, refetch, error } = useQuery<{
		success: boolean;
		data: any;
	}>({
		queryKey: ["/api/screener/basket/backtest", queryFingerprint],
		queryFn: async () =>
			apiRequest("/api/screener/basket/backtest", "POST", {
				constituents: payloadConstituents,
				period,
				mode,
				initialAmount,
				monthlySipAmount,
				rebalanceFrequency,
				benchmarkCode,
			}),
		enabled: isOpen && constituents.length > 0 && Object.keys(weights).length > 0,
		staleTime: 60_000,
	});

	const report = res?.data ?? null;
	const metrics = report?.metrics;

	const downsampledCurve = React.useMemo(() => {
		const pts = report?.equityCurve || [];
		if (pts.length <= 120) return pts;
		const step = Math.ceil(pts.length / 120);
		return pts.filter((_: any, idx: number) => idx % step === 0 || idx === pts.length - 1);
	}, [report?.equityCurve]);

	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-w-6xl w-[96vw] max-h-[92vh] overflow-y-auto p-4 sm:p-6 space-y-4">
				<DialogHeader className="pb-3 border-b">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
						<div>
							<DialogTitle className="text-lg font-bold flex items-center gap-2">
								<TrendingUp className="h-5 w-5 text-emerald-600" />
								Institutional Basket Backtest Engine
								<Badge variant="outline" className="text-[10px] font-mono">
									{constituents.length} Constituents
								</Badge>
							</DialogTitle>
							<DialogDescription className="text-xs text-muted-foreground mt-0.5">
								Deterministic historical & calibrated multi-asset simulation with Sharpe, Sortino, Drawdown & Benchmark TRI comparison.
							</DialogDescription>
						</div>
						<Button
							variant="outline"
							size="sm"
							className="h-8 text-xs"
							onClick={() => refetch()}
							disabled={isFetching}
						>
							{isFetching ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}
							Re-Run Simulation
						</Button>
					</div>
				</DialogHeader>

				{/* Simulation Parameters */}
				<div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-3 rounded-lg border bg-muted/20">
					<div>
						<div className="text-[10px] text-muted-foreground mb-1">Horizon</div>
						<select
							className="w-full h-8 text-xs border rounded px-2 bg-background"
							value={period}
							onChange={(e) => setPeriod(e.target.value as any)}
						>
							<option value="1Y">1 Year</option>
							<option value="3Y">3 Years</option>
							<option value="5Y">5 Years</option>
							<option value="MAX">Max (10Y)</option>
						</select>
					</div>
					<div>
						<div className="text-[10px] text-muted-foreground mb-1">Deployment Mode</div>
						<select
							className="w-full h-8 text-xs border rounded px-2 bg-background"
							value={mode}
							onChange={(e) => setMode(e.target.value as any)}
						>
							<option value="lumpsum">Lump-Sum</option>
							<option value="sip">Monthly SIP</option>
						</select>
					</div>
					<div>
						<div className="text-[10px] text-muted-foreground mb-1">
							{mode === "lumpsum" ? "Initial Capital (₹)" : "Monthly SIP (₹)"}
						</div>
						<Input
							type="number"
							className="h-8 text-xs font-mono"
							value={mode === "lumpsum" ? initialAmount : monthlySipAmount}
							onChange={(e) => {
								const v = Number(e.target.value) || 0;
								if (mode === "lumpsum") setInitialAmount(v);
								else setMonthlySipAmount(v);
							}}
						/>
					</div>
					<div>
						<div className="text-[10px] text-muted-foreground mb-1">Rebalance Cadence</div>
						<select
							className="w-full h-8 text-xs border rounded px-2 bg-background"
							value={rebalanceFrequency}
							onChange={(e) => setRebalanceFrequency(e.target.value as any)}
						>
							<option value="none">Buy & Hold</option>
							<option value="monthly">Monthly</option>
							<option value="quarterly">Quarterly</option>
							<option value="annual">Annual</option>
						</select>
					</div>
					<div>
						<div className="text-[10px] text-muted-foreground mb-1">Benchmark</div>
						<select
							className="w-full h-8 text-xs border rounded px-2 bg-background"
							value={benchmarkCode}
							onChange={(e) => setBenchmarkCode(e.target.value)}
						>
							<option value="NIFTY50">NIFTY 50 TRI</option>
							<option value="NIFTY500">NIFTY 500 TRI</option>
							<option value="NIFTYMIDCAP150">NIFTY Midcap 150</option>
							<option value="SENSEX">S&amp;P BSE Sensex TRI</option>
						</select>
					</div>
				</div>

				{/* Editable Constituent Weights */}
				<div className="p-3 rounded-lg border bg-card space-y-2">
					<div className="flex items-center justify-between">
						<span className="text-xs font-semibold flex items-center gap-1.5">
							<Scale className="h-3.5 w-3.5 text-primary" />
							Basket Allocation Weights (Auto-normalized to 100%)
						</span>
						<Button variant="ghost" size="sm" className="h-6 text-[11px]" onClick={resetEqualWeights}>
							Reset Equal Weight
						</Button>
					</div>
					<div className="flex flex-wrap gap-2">
						{constituents.map((c) => (
							<div key={c.symbol} className="flex items-center gap-1.5 px-2 py-1 rounded border bg-muted/20 text-xs">
								<span className="font-mono font-semibold">{c.symbol}</span>
								<Input
									type="number"
									min={1}
									max={100}
									className="h-6 w-16 text-xs font-mono px-1.5"
									value={weights[c.symbol] ?? ""}
									onChange={(e) =>
										setWeights((prev) => ({ ...prev, [c.symbol]: Number(e.target.value) || 0 }))
									}
								/>
								<span className="text-[10px] text-muted-foreground">%</span>
							</div>
						))}
					</div>
				</div>

				{isLoading ? (
					<div className="flex flex-col items-center justify-center py-14 gap-2 text-muted-foreground">
						<Loader2 className="h-6 w-6 animate-spin text-primary" />
						<span className="text-xs">Executing multi-asset historical backtest...</span>
					</div>
				) : error || !metrics ? (
					<div className="p-6 text-center text-sm text-destructive border rounded-lg">
						Failed to run backtest: {(error as Error)?.message || "Unexpected error"}
					</div>
				) : (
					<div className="space-y-4">
						{/* Summary Metrics */}
						<div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
							{[
								["Portfolio CAGR", fmtPct(metrics.cagr, true), metrics.cagr >= metrics.benchmarkCagr ? "text-emerald-600" : ""],
								["Benchmark CAGR", fmtPct(metrics.benchmarkCagr, true), ""],
								["Excess Alpha", fmtPct(metrics.alpha, true), metrics.alpha >= 0 ? "text-emerald-600" : "text-red-500"],
								["Sharpe / Sortino", `${metrics.sharpeRatio.toFixed(2)} / ${metrics.sortinoRatio.toFixed(2)}`, ""],
								["Max Drawdown", fmtPct(-Math.abs(metrics.maxDrawdown)), "text-red-500"],
								["Final Corpus", `${fmtRs(metrics.finalValue)} (${fmtRs(metrics.totalInvested)} inv.)`, "text-primary"],
							].map(([label, val, cls]) => (
								<div key={String(label)} className="p-2.5 rounded-md border bg-muted/15">
									<div className="text-[10px] text-muted-foreground">{label}</div>
									<div className={`text-xs font-bold font-mono mt-0.5 ${cls}`}>{val}</div>
								</div>
							))}
						</div>

						{/* Rebased 100 Equity Curve */}
						{downsampledCurve.length > 1 && (
							<div className="p-3 rounded-lg border bg-card">
								<div className="flex items-center justify-between mb-2">
									<span className="text-xs font-semibold">Rebased Equity Curve (Base 100) — Basket vs {report.benchmarkName}</span>
									<span className="text-[10px] font-mono text-muted-foreground">
										{report.startDate} → {report.endDate}
									</span>
								</div>
								<div className="h-60 w-full">
									<ResponsiveContainer width="100%" height="100%">
										<ComposedChart data={downsampledCurve}>
											<CartesianGrid strokeDasharray="3 3" opacity={0.25} />
											<XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={30} />
											<YAxis domain={["auto", "auto"]} tick={{ fontSize: 10 }} width={46} />
											<Tooltip />
											<Line type="monotone" dataKey="rebasedPortfolio" stroke="#16a34a" strokeWidth={2} dot={false} name="Basket (Base 100)" />
											<Line type="monotone" dataKey="rebasedBenchmark" stroke="#64748b" strokeWidth={1.5} strokeDasharray="4 4" dot={false} name={`${report.benchmarkCode} (Base 100)`} />
										</ComposedChart>
									</ResponsiveContainer>
								</div>
							</div>
						)}

						{/* Attribution + Calendar Returns */}
						<div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
							<div className="p-3 rounded-lg border bg-card">
								<div className="text-xs font-semibold mb-2">Constituent Contribution Breakdown</div>
								<div className="overflow-x-auto">
								<table className="w-full text-xs">
									<thead className="text-[10px] uppercase text-muted-foreground border-b">
										<tr>
											<th className="py-1 text-left">Symbol</th>
											<th className="py-1 text-right">Wt %</th>
											<th className="py-1 text-right">CAGR %</th>
											<th className="py-1 text-right">Vol %</th>
											<th className="py-1 text-right">Max DD</th>
										</tr>
									</thead>
									<tbody className="divide-y">
										{(report.constituents || []).map((c: any) => (
											<tr key={c.symbol}>
												<td className="py-1.5 font-mono font-semibold">{c.symbol}</td>
												<td className="py-1.5 text-right font-mono">{Number(c.weight).toFixed(1)}%</td>
												<td className={`py-1.5 text-right font-mono ${c.cagr >= 0 ? "text-emerald-600" : "text-red-500"}`}>{fmtPct(c.cagr, true)}</td>
												<td className="py-1.5 text-right font-mono">{fmtPct(c.volatility)}</td>
												<td className="py-1.5 text-right font-mono text-red-500">{fmtPct(-Math.abs(c.maxDrawdown))}</td>
											</tr>
										))}
									</tbody>
								</table>
								</div>
							</div>

							<div className="p-3 rounded-lg border bg-card">
								<div className="text-xs font-semibold mb-2">Calendar Year Returns vs Benchmark</div>
								<div className="overflow-x-auto">
								<table className="w-full text-xs">
									<thead className="text-[10px] uppercase text-muted-foreground border-b">
										<tr>
											<th className="py-1 text-left">Year</th>
											<th className="py-1 text-right">Basket %</th>
											<th className="py-1 text-right">{report.benchmarkCode} %</th>
											<th className="py-1 text-right">Spread</th>
										</tr>
									</thead>
									<tbody className="divide-y">
										{(report.yearByYearReturns || []).map((y: any) => {
											const spread = y.portfolioReturn - y.benchmarkReturn;
											return (
												<tr key={y.year}>
													<td className="py-1.5 font-mono">{y.year}</td>
													<td className={`py-1.5 text-right font-mono ${y.portfolioReturn >= 0 ? "text-emerald-600" : "text-red-500"}`}>{fmtPct(y.portfolioReturn, true)}</td>
													<td className="py-1.5 text-right font-mono">{fmtPct(y.benchmarkReturn, true)}</td>
													<td className={`py-1.5 text-right font-mono font-semibold ${spread >= 0 ? "text-emerald-600" : "text-red-500"}`}>{fmtPct(spread, true)}</td>
												</tr>
											);
										})}
									</tbody>
								</table>
								</div>
							</div>
						</div>

						{/* Governance Disclaimer */}
						<div className="p-3 rounded-lg border border-blue-500/20 bg-blue-500/5 text-[11px] space-y-1">
							<div className="flex items-center justify-between flex-wrap gap-2 font-semibold text-blue-800 dark:text-blue-300">
								<span className="flex items-center gap-1.5">
									<ShieldCheck className="h-3.5 w-3.5" />
									Backtest Engine {report.engineVersion} · Deterministic Rebalance Simulation
								</span>
								<span className="font-mono text-[10px] opacity-80">{report.calculationTimestamp}</span>
							</div>
							<div className="text-muted-foreground flex items-start gap-1.5">
								<Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
								<span>
									{Array.isArray(report.disclaimers) && report.disclaimers.length > 0
										? report.disclaimers[0]
										: "Simulated historical backtest for decision support only. Past performance is not indicative of future results."}
								</span>
							</div>
						</div>
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}
