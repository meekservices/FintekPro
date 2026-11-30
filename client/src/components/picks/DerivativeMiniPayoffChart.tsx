/**
 * @file DerivativeMiniPayoffChart.tsx
 * @description Compact Sensibull-style inline SVG payoff profile for options and derivative picks.
 * Displays terminal profit/loss zones, breakeven ticks, current spot marker, and POP indicator.
 * 
 * Complies with FintekPro GCR v1.0 & FASP-AI v1.0.
 */

import React from "react";
import { Badge } from "@/components/ui/badge";

export interface DerivativeMiniPayoffChartProps {
	spotPrice: number;
	strategyName: string;
	isCredit?: boolean;
	breakeven: number | number[];
	maxProfit: number | "Unlimited";
	maxLoss: number | "Unlimited";
	pop?: number;
	width?: number;
	height?: number;
}

export const DerivativeMiniPayoffChart: React.FC<DerivativeMiniPayoffChartProps> = ({
	spotPrice,
	strategyName,
	isCredit = false,
	breakeven,
	maxProfit,
	maxLoss,
	pop,
	width = 320,
	height = 80,
}) => {
	const S = Number(spotPrice) || 24000;
	const beArray = Array.isArray(breakeven) ? breakeven : [Number(breakeven) || S];
	const be1 = beArray[0] || S;
	const be2 = beArray.length > 1 ? beArray[1] : null;

	// Determine representative payoff curve points based on strategy type
	// 5-point normalized curve [x0..x4], y represents P&L (-1 to +1, 0 is breakeven line)
	let pathD = "";
	const midY = height / 2;
	const pad = 12;

	if (strategyName.includes("Bull Put") || strategyName.includes("Bull Call")) {
		// Bullish curve: Flat low on left (loss), sloping up through breakeven, flat high on right (profit)
		pathD = `M ${pad} ${height - pad} L ${width * 0.35} ${height - pad} L ${width * 0.65} ${pad} L ${width - pad} ${pad}`;
	} else if (strategyName.includes("Bear Call") || strategyName.includes("Bear Put")) {
		// Bearish curve: Flat high on left (profit), sloping down through breakeven, flat low on right (loss)
		pathD = `M ${pad} ${pad} L ${width * 0.35} ${pad} L ${width * 0.65} ${height - pad} L ${width - pad} ${height - pad}`;
	} else if (strategyName.includes("Iron Condor") || strategyName.includes("Iron Butterfly") || isCredit) {
		// Range Seller (Condor/Butterfly): Loss wings outside, flat/capped profit zone in middle
		pathD = `M ${pad} ${height - pad} L ${width * 0.25} ${height - pad} L ${width * 0.4} ${pad} L ${width * 0.6} ${pad} L ${width * 0.75} ${height - pad} L ${width - pad} ${height - pad}`;
	} else if (strategyName.includes("Straddle") || strategyName.includes("Strangle")) {
		// Volatility Buyer (Straddle/Strangle): Profit wings on left & right, defined loss dip in center
		pathD = `M ${pad} ${pad} L ${width * 0.3} ${height - pad} L ${width * 0.7} ${height - pad} L ${width - pad} ${pad}`;
	} else {
		// Directional default slope
		pathD = `M ${pad} ${height - pad} L ${width - pad} ${pad}`;
	}

	return (
		<div className="rounded-md border bg-background/80 p-2.5 space-y-1.5 my-2">
			<div className="flex items-center justify-between text-[11px] font-mono">
				<div className="flex items-center gap-1.5">
					<span className="text-[10px] uppercase font-bold text-muted-foreground">Payoff Profile</span>
					{pop !== undefined && (
						<Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-emerald-500/10 text-emerald-600 border-emerald-500/30">
							POP {pop}%
						</Badge>
					)}
				</div>
				<div className="flex items-center gap-2 text-[10px]">
					<span className="text-emerald-600 font-semibold">Max Win: {typeof maxProfit === "number" ? `₹${maxProfit.toLocaleString("en-IN")}` : maxProfit}</span>
					<span>·</span>
					<span className="text-rose-600 font-semibold">Max Risk: {typeof maxLoss === "number" ? `₹${maxLoss.toLocaleString("en-IN")}` : maxLoss}</span>
				</div>
			</div>

			{/* SVG Curve */}
			<div className="relative w-full overflow-hidden flex items-center justify-center">
				<svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible">
					<defs>
						<linearGradient id="profitGrad" x1="0" y1="0" x2="0" y2="1">
							<stop offset="0%" stopColor="#10b981" stopOpacity="0.25" />
							<stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
						</linearGradient>
					</defs>

					{/* Zero P&L horizontal reference line */}
					<line x1="0" y1={midY} x2={width} y2={midY} stroke="currentColor" strokeDasharray="3 3" opacity="0.25" />

					{/* Curve Path */}
					<path d={pathD} fill="none" stroke="#8b5cf6" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

					{/* Center Spot indicator line */}
					<line x1={width / 2} y1="4" x2={width / 2} y2={height - 4} stroke="#3b82f6" strokeWidth="1.5" />
					<circle cx={width / 2} cy={midY} r="3.5" fill="#3b82f6" />
				</svg>
			</div>

			{/* Bottom Labels */}
			<div className="flex justify-between items-center text-[10px] text-muted-foreground font-mono pt-1">
				<span>Breakeven: {be2 ? `₹${Math.round(be1).toLocaleString()} - ₹${Math.round(be2).toLocaleString()}` : `₹${Math.round(be1).toLocaleString()}`}</span>
				<span className="text-blue-600 font-bold">Spot ₹{Math.round(S).toLocaleString()}</span>
			</div>
		</div>
	);
};

export default DerivativeMiniPayoffChart;
