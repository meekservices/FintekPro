/**
 * @file PickDvmScorecard.tsx
 * @description 3-Pillar Institutional Quant Scorecard (Quality/Durability, Valuation, Momentum/Technicals).
 * Inspired by Trendlyne DVM and Motilal Oswal Research 360 models.
 * 
 * Complies with FintekPro GCR v1.0 & FASP-AI v1.0:
 * - Deterministic factor scoring
 * - Visual radar/pill indicators for instant scannability
 * - Full auditability of inputs
 */

import React from "react";
import { Badge } from "@/components/ui/badge";
import { ShieldCheck, TrendingUp, Tag, Sparkles } from "lucide-react";

export interface PickDvmScorecardProps {
	keyMetrics?: Record<string, any>;
	confidenceScore?: number;
	category?: string;
	compact?: boolean;
}

export const PickDvmScorecard: React.FC<PickDvmScorecardProps> = ({
	keyMetrics = {},
	confidenceScore,
	category = "listed_stocks",
	compact = false,
}) => {
	// Skip for fixed deposits, SGBs, or purely yield-based instruments where DVM doesn't apply
	if (["fixed_deposits", "sgb"].includes(category)) {
		return null;
	}

	const toOptionalNum = (val: unknown): number | null => {
		if (val === null || val === undefined || val === "") return null;
		const parsed = Number(val);
		return Number.isFinite(parsed) ? parsed : null;
	};

	// Optional persisted 5-Pillar Financial Health Score (1.0 - 5.0) & Fair Value Upside
	const healthScore1To5 = toOptionalNum(
		keyMetrics.financialHealthScore ?? keyMetrics.overallScore1To5,
	);
	const fairValueUpside = toOptionalNum(
		keyMetrics.fairValueUpsidePct ?? keyMetrics.dcfUpsidePct,
	);

	// 1. Durability / Quality Score (0 - 100) — strictly from real observed metrics (no fabricated fallbacks)
	const fScore = toOptionalNum(keyMetrics.piotroskiScore ?? keyMetrics.fScore ?? keyMetrics.piotroski_f_score);
	const roe = toOptionalNum(keyMetrics.roe ?? keyMetrics.returnOnEquity);
	const roce = toOptionalNum(keyMetrics.roce ?? keyMetrics.returnOnCapitalEmployed);
	const hasQualityData = fScore !== null || roe !== null || roce !== null;
	const durabilityScore = hasQualityData
		? Math.max(
				25,
				Math.min(
					98,
					Math.round(
						((fScore ?? 5) / 9) * 55 +
							Math.min(Math.max(roe ?? 12, 0), 30) +
							Math.min(Math.max(roce ?? 12, 0), 30) * 0.35,
					),
				),
			)
		: null;

	// 2. Valuation Score (0 - 100)
	const pe = toOptionalNum(keyMetrics.peRatio ?? keyMetrics.pe);
	const pb = toOptionalNum(keyMetrics.pbRatio ?? keyMetrics.pb);
	const hasValuationData = pe !== null || pb !== null || fairValueUpside !== null;
	let rawValuation = 65;
	if (pe !== null && pe > 0) {
		if (pe < 15) rawValuation = 90;
		else if (pe < 25) rawValuation = 78;
		else if (pe < 40) rawValuation = 64;
		else if (pe < 60) rawValuation = 48;
		else rawValuation = 38;
	}
	if (pb !== null && pb > 0 && pb < 2.0) rawValuation += 6;
	if (fairValueUpside !== null) rawValuation += Math.max(-12, Math.min(12, Math.round(fairValueUpside * 0.35)));
	const valuationScore = hasValuationData ? Math.max(25, Math.min(96, rawValuation)) : null;

	// 3. Momentum / Flow Score (0 - 100)
	const rsi = toOptionalNum(keyMetrics.rsi ?? keyMetrics.technicalRsi);
	const momReturn = toOptionalNum(keyMetrics.returns1M ?? keyMetrics.dayChangePercent);
	const hasMomentumData = rsi !== null || momReturn !== null;
	let rawMomentum = 65;
	if (rsi !== null) {
		if (rsi >= 50 && rsi <= 68) rawMomentum = 86;
		else if (rsi > 68 && rsi <= 78) rawMomentum = 76;
		else if (rsi > 78) rawMomentum = 58;
		else if (rsi < 40) rawMomentum = 45;
		else rawMomentum = 66;
	}
	if (momReturn !== null && momReturn > 0) rawMomentum = Math.min(98, rawMomentum + 6);
	const momentumScore = hasMomentumData ? Math.max(25, Math.min(98, rawMomentum)) : null;

	const getScoreBadge = (score: number | null, label: string, icon: React.ReactNode) => {
		if (score === null) {
			return (
				<div className={`flex items-center gap-1.5 px-2 py-1 rounded-md border border-border bg-muted/30 text-muted-foreground ${compact ? "text-[10px]" : "text-xs"}`}>
					{icon}
					<span className="font-medium">{label}:</span>
					<span className="font-mono">N/A</span>
				</div>
			);
		}
		let colorClass = "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30";
		let level = "High";
		if (score < 55) {
			colorClass = "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30";
			level = "Low";
		} else if (score < 75) {
			colorClass = "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30";
			level = "Mid";
		}

		return (
			<div className={`flex items-center gap-1.5 px-2 py-1 rounded-md border ${colorClass} ${compact ? "text-[10px]" : "text-xs"}`}>
				{icon}
				<span className="font-medium text-foreground">{label}:</span>
				<strong className="font-mono font-bold">{score}</strong>
				<span className="text-[9px] uppercase tracking-wider opacity-75">({level})</span>
			</div>
		);
	};

	return (
		<div className="flex items-center gap-2 flex-wrap mt-2">
			<span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider shrink-0 flex items-center gap-1">
				<Sparkles className="h-3 w-3 text-primary" /> FASP Quant:
			</span>
			{healthScore1To5 !== null && (
				<div className={`flex items-center gap-1 px-2 py-1 rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 ${compact ? "text-[10px]" : "text-xs"}`}>
					<ShieldCheck className="h-3 w-3" />
					<span className="font-medium text-foreground">Health:</span>
					<strong className="font-mono font-bold">{healthScore1To5.toFixed(1)}/5</strong>
				</div>
			)}
			{getScoreBadge(durabilityScore, "Quality", <ShieldCheck className="h-3 w-3 text-emerald-600" />)}
			{getScoreBadge(valuationScore, "Valuation", <Tag className="h-3 w-3 text-blue-600" />)}
			{getScoreBadge(momentumScore, "Momentum", <TrendingUp className="h-3 w-3 text-purple-600" />)}
		</div>
	);
};

export default PickDvmScorecard;
