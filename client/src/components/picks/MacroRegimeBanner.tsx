/**
 * @file MacroRegimeBanner.tsx
 * @description Real-Time Macro Climate & AI Posture Command Ribbon for FintekPro POTD.
 * 
 * Complies with FintekPro GCR v1.0 & FASP-AI v1.0:
 * - Macro regime awareness (risk_on, risk_off, goldilocks, stagflation)
 * - Closing Auction Session (CAS) safety indicator (3:30 - 3:40 PM IST)
 * - Transparent macro factor exposure (India VIX, 10Y G-Sec, Brent, USD/INR)
 * - Live category breakdown of opportunities generated for the trading day
 */

import React, { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
} from "@/components/ui/dialog";
import {
	Activity,
	TrendingUp,
	ShieldAlert,
	Sparkles,
	Clock,
	Info,
	Globe,
	Flame,
	Layers,
	BarChart3,
	Zap,
	AlertTriangle,
} from "lucide-react";

export interface MacroRegimeData {
	snapshotDate?: string;
	regimeLabel?: string;
	dxyBand?: string;
	dxyIndex?: number;
	crudeRegime?: string;
	brentCrudeUsd?: number;
	yieldCurveSlope?: string;
	tenMinusTwoBps?: number;
	gsec10YYield?: number;
	gsec2YYield?: number;
	indiaCpi?: number;
	realYield10Y?: number;
	trepsWar?: number;
	us10YTreasury?: number;
	sovereignSpreadBps?: number;
	usdInr?: number;
	fiiNetCr?: number | null;
	diiNetCr?: number | null;
	dataMode?: "LIVE" | "EOD_SETTLED";
	provenanceTier?: "LIVE" | "DB_EOD_SETTLED" | "CANONICAL_FALLBACK";
	isFallbackSnapshot?: boolean;
	calculationTimestamp?: string;
	isTradingDay?: boolean;
	marketStatus?: "OPEN" | "CLOSED";
	specialSession?: {
		name: string;
		startTime: string;
		endTime: string;
	};
	aiPosture?: string;
	postureSummary?: string;
	engineVersion?: string;
}

interface MacroRegimeBannerProps {
	macroData?: MacroRegimeData | null;
	todayCounts?: Record<string, number>;
	totalPicksCount?: number;
	isFallback?: boolean;
	fallbackDate?: string;
}

export const MacroRegimeBanner: React.FC<MacroRegimeBannerProps> = ({
	macroData,
	todayCounts = {},
	totalPicksCount = 0,
	isFallback = false,
	fallbackDate,
}) => {
	const [detailsOpen, setDetailsOpen] = useState(false);

	const regime = macroData?.regimeLabel || "balanced";
	const isMarketOpen = macroData?.marketStatus === "OPEN";
	const isTradingDay = macroData?.isTradingDay !== false;
	const cleanYieldCurveSlope = macroData?.yieldCurveSlope
		? macroData.yieldCurveSlope.replace(/\s*\([^)]*bps[^)]*\)\s*/gi, "").trim()
		: null;

	// NSE Closing Auction Session (CAS: 3:15 PM - 3:35 PM IST, effective Aug 2026)
	const now = new Date();
	const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
	const istMinutes = (utcMinutes + 330) % 1440; // UTC + 5:30
	const isCasWindow = isTradingDay && istMinutes >= 915 && istMinutes <= 935; // 15:15 - 15:35 IST

	const getRegimeConfig = (lbl: string) => {
		switch (lbl) {
			case "risk_on":
				return {
					badge: "RISK-ON · BULLISH MOMENTUM",
					color: "text-emerald-700 dark:text-emerald-300 border-emerald-500/40 bg-emerald-500/10",
					glowDot: "bg-emerald-500",
					cardBorder: "border-emerald-500/30",
					accentBg: "from-emerald-950/20 via-background to-background",
					posture: macroData?.aiPosture || "Alpha Momentum + High Beta",
				};
			case "risk_off":
				return {
					badge: "RISK-OFF · DEFENSIVE POSTURE",
					color: "text-rose-700 dark:text-rose-300 border-rose-500/40 bg-rose-500/10",
					glowDot: "bg-rose-500",
					cardBorder: "border-rose-500/30",
					accentBg: "from-rose-950/20 via-background to-background",
					posture: macroData?.aiPosture || "Capital Preservation + Low Beta",
				};
			case "goldilocks":
				return {
					badge: "GOLDILOCKS · BALANCED GROWTH",
					color: "text-amber-700 dark:text-amber-300 border-amber-500/40 bg-amber-500/10",
					glowDot: "bg-amber-500",
					cardBorder: "border-amber-500/30",
					accentBg: "from-amber-950/20 via-background to-background",
					posture: macroData?.aiPosture || "Growth at Reasonable Price (GARP)",
				};
			case "stagflation":
				return {
					badge: "STAGFLATION WATCH · DEFENSIVE YIELD",
					color: "text-purple-700 dark:text-purple-300 border-purple-500/40 bg-purple-500/10",
					glowDot: "bg-purple-500",
					cardBorder: "border-purple-500/30",
					accentBg: "from-purple-950/20 via-background to-background",
					posture: macroData?.aiPosture || "Inflation Hedge + Sovereign Gold",
				};
			default:
				return {
					badge: "BALANCED REGIME · OPPORTUNISTIC",
					color: "text-blue-700 dark:text-blue-300 border-blue-500/40 bg-blue-500/10",
					glowDot: "bg-blue-500",
					cardBorder: "border-blue-500/30",
					accentBg: "from-blue-950/20 via-background to-background",
					posture: macroData?.aiPosture || "Systematic Hedging + Growth Leaders",
				};
		}
	};

	const cfg = getRegimeConfig(regime);

	return (
		<>
			<div
				className={`relative overflow-hidden rounded-xl border ${cfg.cardBorder} bg-gradient-to-r ${cfg.accentBg} p-4 shadow-sm mb-6 transition-all duration-300`}
			>
				{/* Top Ribbon Row */}
				<div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border/50">
					<div className="flex items-center gap-2.5 flex-wrap">
						<span className="flex items-center gap-1.5 font-semibold text-xs uppercase tracking-wider text-muted-foreground">
							<Activity className="h-4 w-4 text-primary" />
							Macro Climate HUD
						</span>
						<Badge
							variant="outline"
							className={`px-2.5 py-0.5 text-xs font-bold flex items-center gap-1.5 ${cfg.color}`}
						>
							<span className={`h-2 w-2 rounded-full ${cfg.glowDot} animate-pulse`} />
							{cfg.badge}
						</Badge>
						<Badge
							variant="secondary"
							className="text-[11px] font-mono px-2 py-0.5 flex items-center gap-1 bg-background/80"
						>
							<Clock className="h-3 w-3 text-muted-foreground" />
							Market:{" "}
							<span className={isMarketOpen ? "text-emerald-500 font-bold" : "text-amber-500 font-bold"}>
								{macroData?.marketStatus || "CLOSED"}
							</span>
						</Badge>
						{!isMarketOpen && macroData?.snapshotDate && (
							<Badge
								variant="outline"
								className="text-[10px] font-mono px-2 py-0.5 text-muted-foreground bg-background/60"
							>
								EOD Settled · {macroData.snapshotDate}
							</Badge>
						)}
						{macroData?.specialSession && (
							<Badge
								variant="outline"
								className="text-[11px] font-semibold px-2 py-0.5 border-amber-500 text-amber-700 dark:text-amber-300 bg-amber-500/15 flex items-center gap-1 animate-pulse"
							>
								<Sparkles className="h-3 w-3 text-amber-500" />
								{macroData.specialSession.name} ({macroData.specialSession.startTime}–{macroData.specialSession.endTime} IST)
							</Badge>
						)}
						{isCasWindow && (
							<Badge
								variant="outline"
								className="text-[11px] font-semibold px-2 py-0.5 border-amber-500 text-amber-600 bg-amber-500/10 flex items-center gap-1 animate-pulse"
							>
								<AlertTriangle className="h-3 w-3" />
								Closing Auction Window (CAS) Active
							</Badge>
						)}
					</div>

					<div className="flex items-center gap-2">
						<Button
							variant="ghost"
							size="sm"
							onClick={() => setDetailsOpen(true)}
							className="h-7 text-xs gap-1.5 text-muted-foreground hover:text-foreground"
						>
							<Info className="h-3.5 w-3.5" />
							Regime Analytics
						</Button>
					</div>
				</div>

				{/* Middle Row: Key Macro Factor Tickers */}
				<div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3 pt-3">
					<div className="flex flex-col">
						<span className="text-[10px] text-muted-foreground uppercase font-medium">
							AI Strategic Posture
						</span>
						<span className="text-xs font-bold text-foreground truncate mt-0.5" title={cfg.posture}>
							{cfg.posture}
						</span>
					</div>

					<div className="flex flex-col">
						<span className="text-[10px] text-muted-foreground uppercase font-medium flex items-center gap-1">
							<Globe className="h-3 w-3" /> 10Y G-Sec Yield
						</span>
						<div className="flex items-center gap-1.5 mt-0.5">
							<span className="text-xs font-mono font-bold text-foreground">
								{typeof macroData?.gsec10YYield === "number" ? `${macroData.gsec10YYield.toFixed(2)}%` : "—"}
							</span>
							{typeof macroData?.realYield10Y === "number" && (
								<span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
									(Real {macroData.realYield10Y >= 0 ? "+" : ""}{macroData.realYield10Y.toFixed(2)}%)
								</span>
							)}
						</div>
					</div>

					<div className="flex flex-col">
						<span className="text-[10px] text-muted-foreground uppercase font-medium flex items-center gap-1">
							<Flame className="h-3 w-3 text-orange-500" /> Brent Crude
						</span>
						<div className="flex items-center gap-1 mt-0.5">
							<span className="text-xs font-mono font-bold text-foreground">
								{typeof macroData?.brentCrudeUsd === "number" ? `$${macroData.brentCrudeUsd.toFixed(2)}` : "—"}
							</span>
							{macroData?.crudeRegime && (
								<Badge variant="outline" className="text-[9px] px-1 py-0 uppercase">
									{macroData.crudeRegime}
								</Badge>
							)}
						</div>
					</div>

					<div className="flex flex-col">
						<span className="text-[10px] text-muted-foreground uppercase font-medium">
							USD / INR Spot
						</span>
						<span className="text-xs font-mono font-bold text-foreground mt-0.5">
							{typeof macroData?.usdInr === "number" ? `₹${macroData.usdInr.toFixed(2)}` : "—"}
						</span>
					</div>

					<div className="flex flex-col col-span-2 sm:col-span-1">
						<span className="text-[10px] text-muted-foreground uppercase font-medium flex items-center gap-1">
							<Sparkles className="h-3 w-3 text-amber-500" /> {isFallback ? "Active (Prev Session)" : "Active Today"}
						</span>
						<div className="flex items-center gap-1.5 mt-0.5 text-xs">
							<span className="font-bold text-primary font-mono">{totalPicksCount} Picks</span>
							<span className="text-[11px] text-muted-foreground">across asset classes</span>
						</div>
					</div>
				</div>

				{/* Bottom Category Density Strip — displays every active category accurately */}
				<div className="mt-3 pt-2.5 border-t border-border/40 flex items-center justify-between gap-2 flex-wrap text-[11px]">
					<div className="flex items-center gap-2 flex-wrap">
						<span className="text-muted-foreground font-medium">
							{isFallback && fallbackDate ? `Last Session (${fallbackDate}):` : isFallback ? "Last Session:" : "Generated Today:"}
						</span>
						{[
							{ key: "listed_stocks", label: "Equities", cls: "bg-primary/10 text-primary" },
							{ key: "derivatives", label: "F&O Strategies", cls: "bg-purple-500/10 text-purple-700 dark:text-purple-300" },
							{ key: "commodities", label: "Commodities", cls: "bg-amber-600/10 text-amber-800 dark:text-amber-200" },
							{ key: "mutual_funds", label: "Mutual Funds", cls: "bg-blue-500/10 text-blue-700 dark:text-blue-300" },
							{ key: "bonds", label: "Bonds", cls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
							{ key: "global_stocks", label: "Global Stocks", cls: "bg-cyan-500/10 text-cyan-700 dark:text-cyan-300" },
							{ key: "etfs", label: "ETFs", cls: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300" },
							{ key: "reits_invits", label: "REITs/InvITs", cls: "bg-teal-500/10 text-teal-700 dark:text-teal-300" },
							{ key: "sgb", label: "SGB", cls: "bg-yellow-500/10 text-yellow-700 dark:text-yellow-300" },
							{ key: "fixed_deposits", label: "Fixed Deposits", cls: "bg-slate-500/10 text-slate-700 dark:text-slate-300" },
							{ key: "currency_derivatives", label: "Currency/IRD", cls: "bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300" },
							{ key: "unlisted", label: "Unlisted", cls: "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300" },
							{ key: "pre_ipo", label: "Pre-IPO", cls: "bg-violet-500/10 text-violet-700 dark:text-violet-300" },
							{ key: "ipo", label: "IPO", cls: "bg-amber-500/10 text-amber-700 dark:text-amber-300" },
						]
							.filter(({ key }) => (todayCounts[key] || 0) > 0)
							.map(({ key, label, cls }) => (
								<span key={key} className={`${cls} px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold`}>
									{label}: {todayCounts[key]}
								</span>
							))}
					</div>

					<span className="text-[10px] text-muted-foreground/80 italic hidden md:inline-block">
						FASP-AI v3.0 Calibrated · Engine: {macroData?.engineVersion || "POTD-v3.1"}
					</span>
				</div>
			</div>

			{/* Macro Analytical Details Dialog */}
			<Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<Activity className="h-5 w-5 text-primary" />
							Macro Regime & Strategy Alignment
						</DialogTitle>
						<DialogDescription>
							How FintekPro's quantitative engine aligns daily picks with macro conditions.
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-4 py-2 text-xs">
						<div className="p-3 rounded-lg border bg-muted/40 space-y-2">
							<div className="flex justify-between items-center">
								<span className="font-semibold text-foreground">Current Regime Label</span>
								<Badge variant="outline" className={cfg.color}>
									{cfg.badge}
								</Badge>
							</div>
							<p className="text-muted-foreground leading-relaxed">
								{macroData?.postureSummary ||
									"The engine continuously assesses global dollar strength (DXY), domestic yield curves, and energy prices to calibrate risk budgets across daily selections."}
							</p>
						</div>

						<div className="grid grid-cols-2 gap-2 text-xs">
							<div className="p-2.5 rounded-md border bg-card">
								<span className="text-muted-foreground block text-[10px] uppercase">Yield Curve Slope (10Y–2Y)</span>
								<span className="font-semibold font-mono text-sm">
									{cleanYieldCurveSlope || "—"}
									{typeof macroData?.tenMinusTwoBps === "number"
										? ` (${macroData.tenMinusTwoBps >= 0 ? "+" : ""}${macroData.tenMinusTwoBps} bps)`
										: ""}
								</span>
							</div>

							<div className="p-2.5 rounded-md border bg-card">
								<span className="text-muted-foreground block text-[10px] uppercase">Dollar Index (DXY)</span>
								<span className="font-semibold font-mono text-sm">
									{typeof macroData?.dxyIndex === "number" ? macroData.dxyIndex.toFixed(2) : "—"}{" "}
									{macroData?.dxyBand && (
										<span className="text-xs text-muted-foreground capitalize">
											({macroData.dxyBand})
										</span>
									)}
								</span>
							</div>

							<div className="p-2.5 rounded-md border bg-card">
								<span className="text-muted-foreground block text-[10px] uppercase">10Y Real Yield / CPI</span>
								<span className="font-semibold font-mono text-sm">
									{typeof macroData?.realYield10Y === "number"
										? `${macroData.realYield10Y >= 0 ? "+" : ""}${macroData.realYield10Y.toFixed(2)}%`
										: "—"}
									{typeof macroData?.indiaCpi === "number" && (
										<span className="text-xs text-muted-foreground font-normal">
											{" "}· CPI {macroData.indiaCpi.toFixed(2)}%
										</span>
									)}
								</span>
							</div>

							<div className="p-2.5 rounded-md border bg-card">
								<span className="text-muted-foreground block text-[10px] uppercase">India–US 10Y Spread</span>
								<span className="font-semibold font-mono text-sm">
									{typeof macroData?.sovereignSpreadBps === "number"
										? `${macroData.sovereignSpreadBps >= 0 ? "+" : ""}${macroData.sovereignSpreadBps} bps`
										: "—"}
									{typeof macroData?.us10YTreasury === "number" && (
										<span className="text-xs text-muted-foreground font-normal">
											{" "}· UST {macroData.us10YTreasury.toFixed(2)}%
										</span>
									)}
								</span>
							</div>
						</div>

						{(macroData?.provenanceTier || macroData?.snapshotDate) && (
							<div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground px-1">
								<span>
									SSOT Provenance: {macroData.provenanceTier || (isMarketOpen ? "LIVE" : "DB_EOD_SETTLED")}
								</span>
								{macroData.snapshotDate && <span>As of {macroData.snapshotDate}</span>}
							</div>
						)}

						<div className="p-3 rounded-lg border border-amber-500/20 bg-amber-500/5 text-[11px] space-y-1">
							<span className="font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1">
								<ShieldAlert className="h-3.5 w-3.5" /> GCR v1.0 Regulatory Stance
							</span>
							<p className="text-muted-foreground">
								Picks generated by POTD reflect algorithmic quantitative screening under prevailing macro conditions. All trade sizing and investment executions require advisor or investor approval.
							</p>
						</div>
					</div>
				</DialogContent>
			</Dialog>
		</>
	);
};
export default MacroRegimeBanner;

