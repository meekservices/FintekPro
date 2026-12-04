import React, { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	ResponsiveContainer,
	ComposedChart,
	Line,
	XAxis,
	YAxis,
	Tooltip,
	CartesianGrid,
	ReferenceLine,
} from "recharts";
import { Target, TrendingUp, BarChart3, ShieldAlert, Compass } from "lucide-react";
import type { TearSheetData, ValuationBandData } from "./types";

interface ValuationConesTabProps {
	tearSheet: TearSheetData;
	currentPrice: number | null;
}

function fmtRs(val: number | null | undefined): string {
	if (val == null || Number.isNaN(val)) return "—";
	return `₹${Math.round(val).toLocaleString("en-IN")}`;
}

function getConeStatusBadge(status: ValuationBandData["valuationStatus"]) {
	switch (status) {
		case "DEEP_DISCOUNT":
			return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30";
		case "UNDERVALUED":
			return "bg-green-500/15 text-green-700 dark:text-green-300 border-green-500/30";
		case "FAIR_VALUE":
			return "bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30";
		case "PREMIUM":
			return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30";
		case "OVERVALUED":
			return "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30";
	}
}

export function ValuationConesTab({ tearSheet, currentPrice }: ValuationConesTabProps) {
	const [metric, setMetric] = useState<"PE" | "PB">("PE");
	const [period, setPeriod] = useState<"3Y" | "5Y">("3Y");
	const [pivotMethod, setPivotMethod] = useState<"classic" | "fibonacci" | "camarilla" | "woodie">("classic");

	const pt = tearSheet.priceTarget;
	const cone = tearSheet.valuationCone;
	const activeBand: ValuationBandData | null =
		cone == null
			? null
			: metric === "PE"
				? period === "3Y"
					? cone.pe3Y ?? cone.pe5Y
					: cone.pe5Y ?? cone.pe3Y
				: period === "3Y"
					? cone.pb3Y ?? cone.pb5Y
					: cone.pb5Y ?? cone.pb3Y;

	const seriesData = React.useMemo(() => {
		if (!activeBand?.timeSeries || activeBand.timeSeries.length === 0) return [];
		const pts = activeBand.timeSeries;
		// Downsample cleanly to ~90 points for crisp rendering
		if (pts.length <= 90) return pts;
		const step = Math.ceil(pts.length / 90);
		return pts.filter((_, idx) => idx % step === 0 || idx === pts.length - 1);
	}, [activeBand]);

	const relVal = tearSheet.sectorRelativeValuation;
	const pivots = tearSheet.pivots;

	return (
		<div className="space-y-4">
			{/* Bear / Base / Bull Price Target Matrix */}
			{pt?.blended ? (
				<div className="border rounded-xl bg-card/70 p-4 space-y-3">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<Target className="h-4 w-4 text-primary" />
							<h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
								Institutional Target Price & Scenario Matrix
							</h4>
						</div>
						<Badge variant="outline" className="text-[10px] font-mono">
							Method: {pt.method}
						</Badge>
					</div>

					<div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
						<div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50/60 dark:bg-red-950/20 p-3 text-center">
							<p className="text-[10px] font-semibold uppercase tracking-wide text-red-600 dark:text-red-400">
								Bear Case (-15%)
							</p>
							<p className="text-lg font-bold font-mono text-red-700 dark:text-red-300 mt-0.5">
								{fmtRs(pt.bear)}
							</p>
							{currentPrice && pt.bear && (
								<p className="text-[10px] font-mono text-red-600/80">
									{(((pt.bear - currentPrice) / currentPrice) * 100).toFixed(1)}% vs CMP
								</p>
							)}
						</div>

						<div className="rounded-lg border-2 border-primary/50 bg-primary/5 p-3 text-center shadow-xs">
							<p className="text-[10px] font-semibold uppercase tracking-wide text-primary">
								Base Target (Blended Fair Value)
							</p>
							<p className="text-xl font-bold font-mono text-foreground mt-0.5">
								{fmtRs(pt.blended)}
							</p>
							{pt.upside != null && (
								<p
									className={`text-xs font-mono font-semibold mt-0.5 ${
										pt.upside >= 0
											? "text-emerald-600 dark:text-emerald-400"
											: "text-red-600 dark:text-red-400"
									}`}
								>
									{pt.upside >= 0 ? "▲ +" : "▼ "}
									{Math.abs(pt.upside).toFixed(1)}% Implied Upside
								</p>
							)}
						</div>

						<div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/20 p-3 text-center">
							<p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
								Bull Case (+18%)
							</p>
							<p className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-300 mt-0.5">
								{fmtRs(pt.bull)}
							</p>
							{currentPrice && pt.bull && (
								<p className="text-[10px] font-mono text-emerald-600/80">
									+{(((pt.bull - currentPrice) / currentPrice) * 100).toFixed(1)}% vs CMP
								</p>
							)}
						</div>
					</div>

					<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
						<div className="p-2 rounded bg-muted/40 flex justify-between">
							<span className="text-muted-foreground">P/E Target ({pt.targetPE ?? "—"}×)</span>
							<span className="font-mono font-semibold">{fmtRs(pt.peBased)}</span>
						</div>
						<div className="p-2 rounded bg-muted/40 flex justify-between">
							<span className="text-muted-foreground">P/B Target ({pt.targetPB ?? "—"}×)</span>
							<span className="font-mono font-semibold">{fmtRs(pt.pbBased)}</span>
						</div>
						<div className="p-2 rounded bg-muted/40 flex justify-between">
							<span className="text-muted-foreground">Street Consensus</span>
							<span className="font-mono font-semibold">{fmtRs(pt.consensusBased)}</span>
						</div>
						<div className="p-2 rounded bg-muted/40 flex justify-between">
							<span className="text-muted-foreground">PEG Ratio</span>
							<span className="font-mono font-semibold">
								{tearSheet.peg != null ? `${tearSheet.peg.toFixed(2)}×` : "—"}
							</span>
						</div>
					</div>
				</div>
			) : null}

			{/* Historical Valuation Cone (3Y / 5Y P/E & P/B Standard Deviation Bands) */}
			<div className="border rounded-xl bg-card/70 p-4 space-y-3">
				<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
					<div className="flex items-center gap-2 flex-wrap">
						<BarChart3 className="h-4 w-4 text-indigo-600" />
						<h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
							Historical Valuation Cone ({period} {metric})
						</h4>
						{activeBand && (
							<Badge
								variant="outline"
								className={`text-[10px] font-semibold ${getConeStatusBadge(activeBand.valuationStatus)}`}
							>
								{activeBand.valuationStatus.replace(/_/g, " ")} ({activeBand.percentileRank.toFixed(0)}th pct)
							</Badge>
						)}
					</div>
					<div className="flex items-center gap-1.5">
						<div className="flex border rounded-md overflow-hidden">
							<Button
								type="button"
								variant={metric === "PE" ? "secondary" : "ghost"}
								size="sm"
								className="h-6 text-[10px] px-2 rounded-none"
								onClick={() => setMetric("PE")}
							>
								P/E Cone
							</Button>
							<Button
								type="button"
								variant={metric === "PB" ? "secondary" : "ghost"}
								size="sm"
								className="h-6 text-[10px] px-2 rounded-none"
								onClick={() => setMetric("PB")}
							>
								P/B Cone
							</Button>
						</div>
						<div className="flex border rounded-md overflow-hidden">
							<Button
								type="button"
								variant={period === "3Y" ? "secondary" : "ghost"}
								size="sm"
								className="h-6 text-[10px] px-2 rounded-none"
								onClick={() => setPeriod("3Y")}
							>
								3Y
							</Button>
							<Button
								type="button"
								variant={period === "5Y" ? "secondary" : "ghost"}
								size="sm"
								className="h-6 text-[10px] px-2 rounded-none"
								onClick={() => setPeriod("5Y")}
							>
								5Y
							</Button>
						</div>
					</div>
				</div>

				{activeBand ? (
					<>
						<div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
							<div className="p-2 rounded border bg-muted/20">
								<span className="text-[10px] text-muted-foreground block">Current {metric}</span>
								<span className="font-mono font-bold text-foreground">
									{activeBand.currentMultiple.toFixed(1)}×
								</span>
							</div>
							<div className="p-2 rounded border bg-muted/20">
								<span className="text-[10px] text-muted-foreground block">{period} Median</span>
								<span className="font-mono font-bold text-primary">
									{activeBand.median.toFixed(1)}×
								</span>
							</div>
							<div className="p-2 rounded border bg-muted/20">
								<span className="text-[10px] text-muted-foreground block">vs Median</span>
								<span
									className={`font-mono font-bold ${
										activeBand.discountPremiumVsMedianPercent <= 0
											? "text-emerald-600 dark:text-emerald-400"
											: "text-amber-600 dark:text-amber-400"
									}`}
								>
									{activeBand.discountPremiumVsMedianPercent >= 0 ? "+" : ""}
									{activeBand.discountPremiumVsMedianPercent.toFixed(1)}%
								</span>
							</div>
							<div className="p-2 rounded border bg-muted/20">
								<span className="text-[10px] text-muted-foreground block">-1σ Band</span>
								<span className="font-mono text-emerald-600 dark:text-emerald-400">
									{activeBand.bands.minus1Sigma.toFixed(1)}×
								</span>
							</div>
							<div className="p-2 rounded border bg-muted/20">
								<span className="text-[10px] text-muted-foreground block">+1σ Band</span>
								<span className="font-mono text-amber-600 dark:text-amber-400">
									{activeBand.bands.plus1Sigma.toFixed(1)}×
								</span>
							</div>
							<div className="p-2 rounded border bg-muted/20">
								<span className="text-[10px] text-muted-foreground block">Range (Min–Max)</span>
								<span className="font-mono text-foreground">
									{activeBand.min.toFixed(1)}–{activeBand.max.toFixed(1)}×
								</span>
							</div>
						</div>

						{seriesData.length > 2 ? (
							<div className="h-[220px] w-full pt-2">
								<ResponsiveContainer width="100%" height="100%">
									<ComposedChart data={seriesData} margin={{ top: 5, right: 12, left: 0, bottom: 0 }}>
										<CartesianGrid strokeDasharray="3 3" opacity={0.2} />
										<XAxis
											dataKey="date"
											tick={{ fontSize: 10 }}
											tickFormatter={(v: string) => v.slice(0, 7)}
											minTickGap={24}
										/>
										<YAxis tick={{ fontSize: 10 }} width={40} domain={["auto", "auto"]} />
										<Tooltip
											contentStyle={{ fontSize: "11px", borderRadius: "8px" }}
											formatter={(value: unknown, name: string) => [
												`${Number(value).toFixed(2)}×`,
												name,
											]}
										/>
										<ReferenceLine y={activeBand.median} stroke="#6366f1" strokeDasharray="4 4" />
										<Line
											type="monotone"
											dataKey="plus2Sigma"
											name="+2σ"
											stroke="#ef4444"
											strokeWidth={1}
											strokeDasharray="3 3"
											dot={false}
										/>
										<Line
											type="monotone"
											dataKey="plus1Sigma"
											name="+1σ"
											stroke="#f59e0b"
											strokeWidth={1}
											strokeDasharray="3 3"
											dot={false}
										/>
										<Line
											type="monotone"
											dataKey="median"
											name="Median"
											stroke="#6366f1"
											strokeWidth={1.5}
											dot={false}
										/>
										<Line
											type="monotone"
											dataKey="minus1Sigma"
											name="-1σ"
											stroke="#10b981"
											strokeWidth={1}
											strokeDasharray="3 3"
											dot={false}
										/>
										<Line
											type="monotone"
											dataKey="multiple"
											name={metric}
											stroke="#2563eb"
											strokeWidth={2}
											dot={false}
										/>
									</ComposedChart>
								</ResponsiveContainer>
							</div>
						) : (
							<p className="text-xs text-muted-foreground py-2">
								Computed across {activeBand.sampleCount} historical trading sessions.
							</p>
						)}
					</>
				) : (
					<p className="text-xs text-muted-foreground py-3">
						Historical {metric} valuation cone unavailable (requires positive TTM EPS / Book Value and multi-year price history).
					</p>
				)}
			</div>

			{/* Sector Relative Valuation + Technical Pivot Levels */}
			<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
				{/* Sector Relative Valuation */}
				<div className="border rounded-xl bg-card/70 p-4 space-y-2.5">
					<div className="flex items-center justify-between">
						<h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
							<TrendingUp className="h-3.5 w-3.5 text-cyan-600" />
							Sector Relative Multiple
						</h4>
						{relVal && (
							<Badge variant="outline" className="text-[9px]">
								{relVal.relativeComparison.status.replace(/_/g, " ")}
							</Badge>
						)}
					</div>
					{relVal ? (
						<div className="space-y-2 text-xs">
							<p className="text-[11px] text-muted-foreground">
								{relVal.relativeComparison.summary}
							</p>
							<div className="grid grid-cols-3 gap-2 border-t pt-2 font-mono">
								<span className="text-muted-foreground font-sans">Metric</span>
								<span className="text-right font-semibold text-foreground">Company</span>
								<span className="text-right text-muted-foreground">Sector Med.</span>

								<span className="text-muted-foreground font-sans">P/E</span>
								<span className="text-right">{relVal.companyMetrics.pe?.toFixed(1) ?? "—"}×</span>
								<span className="text-right text-muted-foreground">{relVal.sectorMedians.medianPe.toFixed(1)}×</span>

								<span className="text-muted-foreground font-sans">P/B</span>
								<span className="text-right">{relVal.companyMetrics.pb?.toFixed(2) ?? "—"}×</span>
								<span className="text-right text-muted-foreground">{relVal.sectorMedians.medianPb.toFixed(2)}×</span>

								<span className="text-muted-foreground font-sans">ROE</span>
								<span className="text-right">
									{relVal.companyMetrics.roe != null
										? `${(Math.abs(relVal.companyMetrics.roe) <= 1.5 ? relVal.companyMetrics.roe * 100 : relVal.companyMetrics.roe).toFixed(1)}%`
										: "—"}
								</span>
								<span className="text-right text-muted-foreground">
									{(Math.abs(relVal.sectorMedians.medianRoe) <= 1.5 ? relVal.sectorMedians.medianRoe * 100 : relVal.sectorMedians.medianRoe).toFixed(1)}%
								</span>
							</div>
						</div>
					) : (
						<p className="text-xs text-muted-foreground">
							{tearSheet.valuationSummary || "Sector benchmark comparison pending."}
						</p>
					)}
				</div>

				{/* Technical Key Levels & Daily Pivots */}
				<div className="border rounded-xl bg-card/70 p-4 space-y-2.5">
					<div className="flex items-center justify-between gap-2 flex-wrap">
						<h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
							<Compass className="h-3.5 w-3.5 text-amber-600" />
							Technical Levels & Pivots
						</h4>
						{pivots && (
							<div className="flex border rounded overflow-hidden">
								{(["classic", "fibonacci", "camarilla", "woodie"] as const).map((m) => (
									<button
										key={m}
										type="button"
										onClick={() => setPivotMethod(m)}
										className={`px-1.5 py-0.5 text-[9px] capitalize ${
											pivotMethod === m
												? "bg-primary text-primary-foreground font-semibold"
												: "text-muted-foreground hover:bg-muted"
										}`}
									>
										{m}
									</button>
								))}
							</div>
						)}
					</div>

					<div className="space-y-1.5 text-xs">
						<div className="flex justify-between">
							<span className="text-muted-foreground">52W Position</span>
							<span className="font-medium text-foreground">{tearSheet.weekRange52Position}</span>
						</div>
						{pivots ? (
							<div className="grid grid-cols-3 gap-1.5 pt-1 border-t font-mono text-[11px]">
								{Object.entries(pivots.levels[pivotMethod] || {}).slice(0, 9).map(([k, v]) => (
									<div key={k} className="flex justify-between px-2 py-1 rounded bg-muted/30">
										<span className="uppercase text-muted-foreground">{k}</span>
										<span className="font-semibold">₹{Number(v).toFixed(1)}</span>
									</div>
								))}
							</div>
						) : tearSheet.levels ? (
							<div className="grid grid-cols-2 gap-1.5 pt-1 border-t text-[11px]">
								<div className="flex justify-between px-2 py-1 rounded bg-muted/30">
									<span className="text-muted-foreground">Support</span>
									<span className="font-mono font-semibold text-emerald-600">₹{tearSheet.levels.support}</span>
								</div>
								<div className="flex justify-between px-2 py-1 rounded bg-muted/30">
									<span className="text-muted-foreground">Resistance</span>
									<span className="font-mono font-semibold text-amber-600">₹{tearSheet.levels.resistance}</span>
								</div>
								<div className="flex justify-between px-2 py-1 rounded bg-muted/30">
									<span className="text-muted-foreground">Stop Loss</span>
									<span className="font-mono font-semibold text-red-500">₹{tearSheet.levels.stopLoss}</span>
								</div>
								<div className="flex justify-between px-2 py-1 rounded bg-muted/30">
									<span className="text-muted-foreground">Target 1 / 2</span>
									<span className="font-mono font-semibold">₹{tearSheet.levels.target1} / ₹{tearSheet.levels.target2}</span>
								</div>
							</div>
						) : (
							<p className="text-xs text-muted-foreground">No technical price levels available.</p>
						)}
					</div>
				</div>
			</div>

			{/* FASP-AI v1.0 Decision Support Notice */}
			<div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20 p-2.5 flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200">
				<ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
				<span>{tearSheet.advisoryGovernance.disclaimer}</span>
			</div>
		</div>
	);
}
