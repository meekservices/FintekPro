/**
 * @module sector-outlook-heatmap-service
 * @description DMIE Sector Outlook & Heatmap Aggregator (RRG Quadrants, Internal Breadth,
 *              Valuation Heat, and Macro-Regime-Conditioned Sector Stance).
 *
 * Architecture:
 *   Lives inside `server/services/macro/` alongside DMIE v2 (single source of truth,
 *   no separate standalone engine or extra cron required). Aggregates pre-indexed
 *   `screener_master_snapshots` with `central-macro-context-bus` regime posture.
 *
 * GCR v1.0 & FASP-AI v1.0 Compliance:
 *   - 100% deterministic scoring (same snapshot + regime → identical output)
 *   - Wrapped in `withEngineEnvelope` for `engine_version`, `calculation_timestamp`,
 *     explainability (`inputs_used`, `formula_applied`, `intermediate_steps`), and `telemetryBus`
 *   - Decision support only with mandatory risk disclosure
 *
 * @version 1.0.0
 */

import { db } from "../../db";
import { sql } from "drizzle-orm";
import { withEngineEnvelope, type EngineEnvelopeResult } from "../engine-envelope";
import { centralMacroContextBus } from "./central-macro-context-bus";
import { getRetiredEquitySymbols } from "../instrument-lifecycle-manager";

export const SECTOR_HEATMAP_VERSION = "1.0.0";

export type RrgQuadrant = "LEADING" | "WEAKENING" | "IMPROVING" | "LAGGING";
export type SectorOutlookStance = "OVERWEIGHT" | "NEUTRAL" | "UNDERWEIGHT";
export type ValuationHeatTag = "CHEAP" | "FAIR" | "EXPENSIVE" | "UNAVAILABLE";
export type SectorStyle = "DEFENSIVE" | "CYCLICAL" | "BLEND";

export interface RawSectorAggregate {
	sector: string;
	stockCount: number;
	avgReturn1dPct: number;
	avgReturn1wPct: number;
	avgReturn1mPct: number;
	avgReturn3mPct: number;
	avgReturn1yPct: number;
	pctAboveSma50: number;
	pctAboveSma200: number;
	avgDeliveryPct: number | null;
	medianPe: number | null;
	medianPb: number | null;
}

export interface SectorHeatmapEntry extends RawSectorAggregate {
	style: SectorStyle;
	rsRatio: number;
	rsMomentum: number;
	rrgQuadrant: RrgQuadrant;
	valuationTag: ValuationHeatTag;
	macroRegimeTilt: number;
	heatScore: number; // 0-100
	outlook: SectorOutlookStance;
	rationale: string;
}

export interface SectorOutlookHeatmapReport {
	macroRegime: string;
	marketSummary: {
		totalSectors: number;
		totalStocksAnalyzed: number;
		marketMedian1mPct: number;
		marketMedian3mPct: number;
		marketMedianPe: number | null;
		overweightCount: number;
		neutralCount: number;
		underweightCount: number;
		leadingSectors: string[];
		laggingSectors: string[];
	};
	sectors: SectorHeatmapEntry[];
	disclaimer: string;
}

const DEFENSIVE_KEYWORDS = ["health", "pharma", "fmcg", "staple", "consumer defensive", "it", "technology", "utility", "utilities", "telecom"];
const CYCLICAL_KEYWORDS = ["bank", "financ", "auto", "metal", "mining", "industrial", "capital goods", "infra", "real estate", "realty", "energy", "oil", "chemical", "construction"];

function classifySectorStyle(sector: string): SectorStyle {
	const s = sector.toLowerCase();
	if (DEFENSIVE_KEYWORDS.some((k) => s.includes(k))) return "DEFENSIVE";
	if (CYCLICAL_KEYWORDS.some((k) => s.includes(k))) return "CYCLICAL";
	return "BLEND";
}

function median(values: number[]): number {
	const valid = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
	if (valid.length === 0) return 0;
	const mid = Math.floor(valid.length / 2);
	return valid.length % 2 === 0 ? (valid[mid - 1] + valid[mid]) / 2 : valid[mid];
}

function clamp(v: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, v));
}

/**
 * Pure deterministic scorer that converts raw sector aggregates + macro regime into
 * RRG Quadrants, Valuation Heat, Composite Heat Scores (0-100), and Overweight/Neutral/Underweight stances.
 *
 * @param rawSectors - Per-sector aggregated breadth, return, and valuation metrics
 * @param macroRegime - Current macro regime label (e.g. "risk_on", "risk_off", "neutral")
 * @returns Full SectorOutlookHeatmapReport sorted by descending heatScore
 * @edgeCases Empty input returns an empty summary with 0 sectors; missing P/E defaults to "UNAVAILABLE".
 */
export function scoreSectorOutlookHeatmap(
	rawSectors: RawSectorAggregate[],
	macroRegime: string,
): SectorOutlookHeatmapReport {
	const regimeLower = (macroRegime || "neutral").toLowerCase();
	const isRiskOff = regimeLower.includes("risk_off") || regimeLower.includes("defensive") || regimeLower.includes("stress") || regimeLower.includes("bear");
	const isRiskOn = regimeLower.includes("risk_on") || regimeLower.includes("expansion") || regimeLower.includes("bull");

	const marketMedian1w = median(rawSectors.map((s) => s.avgReturn1wPct));
	const marketMedian1m = median(rawSectors.map((s) => s.avgReturn1mPct));
	const marketMedian3m = median(rawSectors.map((s) => s.avgReturn3mPct));
	const validPes = rawSectors.map((s) => s.medianPe).filter((v): v is number => v != null && v > 0 && v < 200);
	const marketMedianPe = validPes.length > 0 ? +median(validPes).toFixed(2) : null;

	const scored: SectorHeatmapEntry[] = rawSectors.map((s) => {
		const style = classifySectorStyle(s.sector);
		const rsRatio = +(100 + (s.avgReturn3mPct - marketMedian3m)).toFixed(2);
		const rsMomentum = +(100 + (s.avgReturn1mPct - marketMedian1m) + 0.5 * (s.avgReturn1wPct - marketMedian1w)).toFixed(2);

		let rrgQuadrant: RrgQuadrant;
		if (rsRatio >= 100 && rsMomentum >= 100) rrgQuadrant = "LEADING";
		else if (rsRatio >= 100 && rsMomentum < 100) rrgQuadrant = "WEAKENING";
		else if (rsRatio < 100 && rsMomentum >= 100) rrgQuadrant = "IMPROVING";
		else rrgQuadrant = "LAGGING";

		let valuationTag: ValuationHeatTag = "UNAVAILABLE";
		let valScore = 50;
		if (s.medianPe != null && s.medianPe > 0 && marketMedianPe != null && marketMedianPe > 0) {
			const ratio = s.medianPe / marketMedianPe;
			if (ratio <= 0.85) {
				valuationTag = "CHEAP";
				valScore = 75;
			} else if (ratio >= 1.25) {
				valuationTag = "EXPENSIVE";
				valScore = 30;
			} else {
				valuationTag = "FAIR";
				valScore = 55;
			}
		}

		// Relative strength & momentum score (0-100)
		const momentumScore = clamp(50 + (rsRatio - 100) * 1.5 + (rsMomentum - 100) * 2.0, 0, 100);
		// Internal breadth score (0-100): weighted 60% SMA-50 + 40% SMA-200
		const breadthScore = clamp(0.6 * s.pctAboveSma50 + 0.4 * s.pctAboveSma200, 0, 100);
		// Delivery conviction score (0-100, baseline 50 if unavailable)
		const deliveryScore = s.avgDeliveryPct != null ? clamp(s.avgDeliveryPct * 1.4, 20, 95) : 50;

		// Macro regime tilt
		let macroRegimeTilt = 0;
		if (isRiskOff) {
			macroRegimeTilt = style === "DEFENSIVE" ? 6 : style === "CYCLICAL" ? -6 : 0;
		} else if (isRiskOn) {
			macroRegimeTilt = style === "CYCLICAL" ? 6 : style === "DEFENSIVE" ? -3 : 0;
		}

		const heatScore = Math.round(
			clamp(
				0.40 * momentumScore +
					0.30 * breadthScore +
					0.15 * valScore +
					0.15 * deliveryScore +
					macroRegimeTilt,
				0,
				100,
			),
		);

		const outlook: SectorOutlookStance =
			heatScore >= 62 ? "OVERWEIGHT" : heatScore >= 42 ? "NEUTRAL" : "UNDERWEIGHT";

		const rationale =
			`${s.sector} (${style}) is in ${rrgQuadrant} quadrant (RS ${rsRatio}, Mom ${rsMomentum}), ` +
			`breadth ${Math.round(s.pctAboveSma50)}% > 50-DMA, valuation ${valuationTag}` +
			(macroRegimeTilt !== 0 ? `, macro tilt ${macroRegimeTilt > 0 ? "+" : ""}${macroRegimeTilt} (${macroRegime}).` : ".");

		return {
			...s,
			style,
			rsRatio,
			rsMomentum,
			rrgQuadrant,
			valuationTag,
			macroRegimeTilt,
			heatScore,
			outlook,
			rationale,
		};
	});

	scored.sort((a, b) => b.heatScore - a.heatScore || a.sector.localeCompare(b.sector));

	return {
		macroRegime,
		marketSummary: {
			totalSectors: scored.length,
			totalStocksAnalyzed: scored.reduce((acc, s) => acc + s.stockCount, 0),
			marketMedian1mPct: +marketMedian1m.toFixed(2),
			marketMedian3mPct: +marketMedian3m.toFixed(2),
			marketMedianPe,
			overweightCount: scored.filter((s) => s.outlook === "OVERWEIGHT").length,
			neutralCount: scored.filter((s) => s.outlook === "NEUTRAL").length,
			underweightCount: scored.filter((s) => s.outlook === "UNDERWEIGHT").length,
			leadingSectors: scored.filter((s) => s.rrgQuadrant === "LEADING").map((s) => s.sector),
			laggingSectors: scored.filter((s) => s.rrgQuadrant === "LAGGING").map((s) => s.sector),
		},
		sectors: scored,
		disclaimer:
			"FASP-AI v1.0 Decision Support Notice: Sector outlook and heatmap classifications are analytical indicators based on historical returns, breadth, and valuation metrics — not investment advice or guaranteed return projections. Securities investments are subject to market risks.",
	};
}

class SectorOutlookHeatmapService {
	private cache: { data: EngineEnvelopeResult<SectorOutlookHeatmapReport>; ts: number } | null = null;
	private readonly CACHE_TTL_MS = 5 * 60 * 1000;

	/**
	 * Fetches and computes the live 12-sector Outlook & Heatmap report from `screener_master_snapshots`
	 * combined with the current DMIE / Central Macro Context regime.
	 *
	 * @param forceRefresh - Bypass 5-minute in-memory cache
	 * @returns GCR v1.0 enveloped SectorOutlookHeatmapReport
	 */
	async getSectorOutlookHeatmap(
		forceRefresh = false,
	): Promise<EngineEnvelopeResult<SectorOutlookHeatmapReport>> {
		if (!forceRefresh && this.cache && Date.now() - this.cache.ts < this.CACHE_TTL_MS) {
			return this.cache.data;
		}

		const macroCtx = centralMacroContextBus.getSynchronousSnapshot();
		const macroRegime = macroCtx?.macroRegime || "neutral";

		const result = await withEngineEnvelope<SectorOutlookHeatmapReport>(
			{
				engineId: "domestic-market-intelligence",
				engineName: "DMIE Sector Outlook & Heatmap",
				engineVersion: SECTOR_HEATMAP_VERSION,
				category: "Risk & Regime",
				inputsUsed: { macroRegime, forceRefresh },
				formulaApplied:
					"HeatScore = 0.40*RS_Momentum + 0.30*Breadth(60% SMA50 + 40% SMA200) + 0.15*ValuationHeat + 0.15*DeliveryConviction + MacroRegimeTilt",
				getIntermediateSteps: (d) => ({
					totalSectors: d.marketSummary.totalSectors,
					totalStocksAnalyzed: d.marketSummary.totalStocksAnalyzed,
					overweightCount: d.marketSummary.overweightCount,
					leadingSectors: d.marketSummary.leadingSectors.slice(0, 4),
				}),
				fallback: () => scoreSectorOutlookHeatmap([], macroRegime),
			},
			async () => {
				const retired = getRetiredEquitySymbols();
				const retiredFilter =
					retired.length > 0
						? sql`AND UPPER(symbol) NOT IN (${sql.join(
								retired.map((r) => sql`${r}`),
								sql`, `,
							)})`
						: sql``;

				const rows = await db.execute(sql`
					SELECT
						COALESCE(NULLIF(TRIM(broad_sector), ''), NULLIF(TRIM(sector), '')) AS sector_name,
						COUNT(*)::int AS stock_count,
						COALESCE(AVG(day_change_percent::numeric), 0) AS avg_1d,
						COALESCE(AVG(return_1w::numeric), 0) AS avg_1w,
						COALESCE(AVG(return_1m::numeric), 0) AS avg_1m,
						COALESCE(AVG(return_3m::numeric), 0) AS avg_3m,
						COALESCE(AVG(return_1y::numeric), 0) AS avg_1y,
						COALESCE(
							100.0 * AVG(CASE WHEN current_price::numeric > sma_50::numeric AND sma_50::numeric > 0 THEN 1 ELSE 0 END),
							50
						) AS pct_above_sma50,
						COALESCE(
							100.0 * AVG(CASE WHEN current_price::numeric > sma_200::numeric AND sma_200::numeric > 0 THEN 1 ELSE 0 END),
							50
						) AS pct_above_sma200,
						AVG(NULLIF(delivery_percent::numeric, 0)) AS avg_delivery,
						PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY pe_ratio::numeric) FILTER (WHERE pe_ratio::numeric > 0 AND pe_ratio::numeric < 200) AS median_pe,
						PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY pb_ratio::numeric) FILTER (WHERE pb_ratio::numeric > 0 AND pb_ratio::numeric < 50) AS median_pb
					FROM screener_master_snapshots
					WHERE COALESCE(NULLIF(TRIM(broad_sector), ''), NULLIF(TRIM(sector), '')) IS NOT NULL
					  ${retiredFilter}
					GROUP BY 1
					HAVING COUNT(*) >= 3
					ORDER BY stock_count DESC
				`);

				const rawList: RawSectorAggregate[] = ((rows as unknown as { rows: Record<string, unknown>[] }).rows ?? []).map((r) => ({
					sector: String(r.sector_name),
					stockCount: Number(r.stock_count ?? 0),
					avgReturn1dPct: +Number(r.avg_1d ?? 0).toFixed(2),
					avgReturn1wPct: +Number(r.avg_1w ?? 0).toFixed(2),
					avgReturn1mPct: +Number(r.avg_1m ?? 0).toFixed(2),
					avgReturn3mPct: +Number(r.avg_3m ?? 0).toFixed(2),
					avgReturn1yPct: +Number(r.avg_1y ?? 0).toFixed(2),
					pctAboveSma50: +Number(r.pct_above_sma50 ?? 50).toFixed(1),
					pctAboveSma200: +Number(r.pct_above_sma200 ?? 50).toFixed(1),
					avgDeliveryPct: r.avg_delivery != null ? +Number(r.avg_delivery).toFixed(1) : null,
					medianPe: r.median_pe != null ? +Number(r.median_pe).toFixed(2) : null,
					medianPb: r.median_pb != null ? +Number(r.median_pb).toFixed(2) : null,
				}));

				return scoreSectorOutlookHeatmap(rawList, macroRegime);
			},
		);

		this.cache = { data: result, ts: Date.now() };
		return result;
	}
}

export const sectorOutlookHeatmapService = new SectorOutlookHeatmapService();
