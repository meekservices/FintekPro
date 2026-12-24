import { PickCategory, DailyPickData } from "../pick-of-the-day-service";
import { IPickStrategy, StrategyContext } from "./types";
import { logger } from "../../logger";

/**
 * Companion WeakMap linking a category's full 30-day/active-live novelty set
 * to its strict 7-day cooldown set so `filterRecentPicks` enforces anti-repeat
 * rotation across all 13 strategies without breaking downstream `.sort()` calls.
 */
const RECENT_7D_COMPANION = new WeakMap<Set<string>, Set<string>>();

/**
 * Associates a 7-day hard-cooldown ID set with a 30-day/live novelty set.
 *
 * @param recentIds - Full 30-day + active-live ID set
 * @param recent7dIds - Strict last-7-days ID set
 */
export function attachRecent7dCompanion(
	recentIds: Set<string>,
	recent7dIds: Set<string>,
): void {
	RECENT_7D_COMPANION.set(recentIds, recent7dIds);
}

export abstract class BaseStrategy implements IPickStrategy {
	abstract category: PickCategory;
	protected readonly DEFAULT_VALIDITY_DAYS = 30;

	abstract generate(
		context: StrategyContext,
	): Promise<DailyPickData | DailyPickData[] | null>;
	abstract score(instrument: any, enriched?: any): number | Promise<number>;
	abstract getLivePrice(instrumentId: string, pick?: any): Promise<number | null>;
	getLiveQuote?(instrumentId: string, pick?: any): Promise<{ price: number; dayHigh?: number; dayLow?: number } | null>;

	protected getTimeHorizon(category: PickCategory): string {
		switch (category) {
			case "listed_stocks":
			case "derivatives":
			case "commodities":
				return "short_term";
			case "global_stocks":
			case "etfs":
			case "mutual_funds":
			case "bonds":
			case "fixed_deposits":
				return "medium_term";
			case "unlisted":
			case "reits_invits":
			case "sgb":
				return "long_term";
			default:
				return "medium_term";
		}
	}

	protected getConfidenceScore(
		category: PickCategory,
		score: number,
		maxScore: number,
		/** Number of keyMetrics signals present at pick time (for data-density gate) */
		keyMetricsCount = 4,
	): number {
		const scoreRatio = score / Math.max(maxScore, 1);
		let confidence = Math.round(50 + scoreRatio * 40);

		switch (category) {
			case "listed_stocks":
			case "mutual_funds":
				confidence += 5;
				break;
			case "unlisted":
				confidence -= 10;
				break;
			case "global_stocks":
				confidence -= 5;
				break;
		}

		// ── Fix 12: Data-density gate ────────────────────────────────────────────
		// Replace the blanket 60-floor with a density-scaled cap+floor.
		// Data-rich picks (4+ signals) → normal governance floor of 60.
		// Data-sparse picks (2–3 signals) → max 70, floor 55 (honest uncertainty).
		// Very sparse (≤1 signal) → max 65, floor 50 (clear low-confidence label).
		let maxConfidence: number;
		let minConfidence: number;
		if (keyMetricsCount >= 4) {
			maxConfidence = 100;
			minConfidence = 60; // full governance gate
		} else if (keyMetricsCount >= 2) {
			maxConfidence = 70;
			minConfidence = 55; // moderate uncertainty
		} else {
			maxConfidence = 65;
			minConfidence = 50; // sparse data — honest low-confidence
		}
		return Math.min(maxConfidence, Math.max(minConfidence, confidence));
	}

	protected getDynamicTargetStoploss(
		category: PickCategory,
		volatility?: number,
		currentPrice?: number,
		timeHorizon?: string,
		indiaVix?: number,
	): { targetPct: number; stoplossPct: number; atrPct?: number } {
		// ── Dynamic India VIX Regime Multiplier ────────────────────────────────
		// Baseline VIX is ~15.0. In elevated volatility (>20), widen stops to avoid noise whipsaws.
		// In low volatility (<13), tighten targets to capture modest mean-reversion swings.
		const vixCoeff = indiaVix && indiaVix > 0 ? Math.min(1.35, Math.max(0.85, indiaVix / 15.0)) : 1.0;

		// ── Intraday Calibration: 1-session target (1.5% - 3.0%) with strict 2:1 R:R ──
		if (timeHorizon === "intraday" && (category === "listed_stocks" || category === "derivatives")) {
			const annualVol = volatility && volatility > 0 ? volatility : 25;
			const dailyVolFrac = (annualVol / 100) / Math.sqrt(252);
			const atrFrac = dailyVolFrac * 1.2 * vixCoeff;
			// Target: 1.5% to 3.5% (calibrated to ~1.2x daily ATR with VIX scaling)
			const targetPct = Math.min(0.045, Math.max(0.015, Math.round(atrFrac * 1.2 * 1000) / 1000));
			// Strict 2:1 Risk-to-Reward ratio for intraday (stoploss is exactly half of target)
			const stoplossPct = Math.round((targetPct / 2.0) * 1000) / 1000;
			return {
				targetPct,
				stoplossPct,
				atrPct: Math.round(atrFrac * 10000) / 10000,
			};
		}

		const baseTargets: Record<string, { target: number; stoploss: number }> = {
			listed_stocks: { target: 0.10, stoploss: 0.055 }, // Calibrated swing: +10.0% target / -5.5% stop
			mutual_funds: { target: 0.08, stoploss: 0.05 }, // Realistic 180-day fund target (+8% upside / -5% drawdown tolerance)
			bonds: { target: 0.075, stoploss: 0.03 },
			global_stocks: { target: 0.14, stoploss: 0.07 }, // 2:1 R:R
			etfs: { target: 0.075, stoploss: 0.04 }, // Index ETF swing: +7.5% target / -4.0% stop
			sgb: { target: 0.08, stoploss: 0.035 },
			reits_invits: { target: 0.09, stoploss: 0.05 },
			unlisted: { target: 0.25, stoploss: 0.125 }, // 2:1 R:R
			fixed_deposits: { target: 0, stoploss: 0 },
			commodities: { target: 0.075, stoploss: 0.045 }, // MCX/NCDEX: +7.5% target / -4.5% stop (avoids 1-2 session noise stopouts)
		};

		const base = baseTargets[category] || { target: 0.12, stoploss: 0.06 };

		if (!volatility || volatility <= 0 || category === "fixed_deposits") {
			return { targetPct: base.target, stoplossPct: base.stoploss };
		}

		// ── ATR-based stoploss & Risk-Reward Enforcer with VIX Scaling ──
		// Daily ATR% ≈ (annualVol% / 100) / √252 * 1.2 * vixCoeff
		// Domestic listed_stocks: 2.0× daily ATR stop (4.5%–7.5%) to avoid 2-day NSE noise stopouts; target 8%–16%.
		// Domestic ETFs: dedicated low-beta branch (stop 3.5%–5.5%, target 6.5%–11%) instead of global_stocks' 12% floor.
		if (
			currentPrice != null &&
			currentPrice > 0 &&
			(category === "listed_stocks" || category === "global_stocks" || category === "etfs")
		) {
			const annualVolFrac = volatility / 100;
			const dailyVolFrac = annualVolFrac / Math.sqrt(252);
			const atrFrac = dailyVolFrac * 1.2 * vixCoeff; // 1-day Average True Range fraction scaled by VIX
			let stoplossPct: number;
			let targetPct: number;
			if (category === "etfs") {
				stoplossPct = Math.min(0.045, Math.max(0.03, Math.round(atrFrac * 1.8 * 1000) / 1000));
				targetPct = Math.min(0.085, Math.max(0.052, Math.round(Math.max(atrFrac * 2.8, stoplossPct * 1.65) * 1000) / 1000));
			} else if (category === "listed_stocks") {
				stoplossPct = Math.min(0.065, Math.max(0.04, Math.round(atrFrac * 1.9 * 1000) / 1000));
				targetPct = Math.min(0.12, Math.max(0.065, Math.round(Math.max(atrFrac * 3.1, stoplossPct * 1.65) * 1000) / 1000));
			} else {
				stoplossPct = Math.min(0.11, Math.max(0.045, Math.round(atrFrac * 2.0 * 1000) / 1000));
				targetPct = Math.min(0.30, Math.max(0.11, Math.round(Math.max(atrFrac * 4.2, stoplossPct * 2.0) * 1000) / 1000));
			}
			return {
				targetPct,
				stoplossPct,
				atrPct: Math.round(atrFrac * 10000) / 10000, // expose for keyMetrics
			};
		}

		// Fallback: annualised-vol scaling (original formula for non-equity categories)
		const volFactor = volatility / 20;
		const adjustedTarget = Math.min(
			base.target * (0.7 + 0.3 * volFactor),
			base.target * 1.5,
		);
		const adjustedStoploss = Math.min(
			base.stoploss * (0.7 + 0.3 * volFactor),
			base.stoploss * 1.5,
		);

		return {
			targetPct: Math.round(adjustedTarget * 1000) / 1000,
			stoplossPct: Math.round(adjustedStoploss * 1000) / 1000,
		};
	}

	protected getExpiryDate(days: number): string {
		const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
		const date = new Date(Date.now() + IST_OFFSET_MS);
		if (days > 0) {
			date.setUTCDate(date.getUTCDate() + days);
		}
		return date.toISOString().split("T")[0];
	}

	protected getRiskLevel(volatility: number): string {
		if (volatility < 15) return "low";
		if (volatility < 25) return "medium";
		return "high";
	}

	protected deriveSuitableFor(
		riskLevel: string | null | undefined,
		category: PickCategory,
	): string[] {
		const risk = (riskLevel || "").toLowerCase().trim();
		if (risk === "low" || risk === "very low" || risk === "low risk")
			return ["Conservative", "Balanced"];
		if (risk === "moderately low" || risk === "low to moderate")
			return ["Conservative", "Balanced"];
		if (risk === "moderate") return ["Balanced"];
		if (risk === "moderately high" || risk === "moderate to high")
			return ["Balanced", "Aggressive"];
		if (risk === "high") return ["Balanced", "Aggressive"];
		if (risk === "very high" || risk === "very high risk")
			return ["Aggressive"];
		if (
			category === "bonds" ||
			category === "sgb" ||
			category === "fixed_deposits"
		)
			return ["Conservative", "Balanced"];
		if (category === "unlisted") return ["Aggressive"];
		if (
			category === "listed_stocks" ||
			category === "global_stocks" ||
			category === "reits_invits"
		)
			return ["Balanced", "Aggressive"];
		return ["Balanced"];
	}

	protected getRecent7dSet(
		recentIds: Set<string>,
		explicitRecent7dIds?: Set<string>,
	): Set<string> | undefined {
		return explicitRecent7dIds ?? RECENT_7D_COMPANION.get(recentIds);
	}

	protected filterRecentPicks<T extends { id?: string | number }>(
		candidates: T[],
		recentIds: Set<string>,
		idExtractor?: (item: T) => string,
		explicitRecent7dIds?: Set<string>,
	): T[] {
		const matchesSet = (item: T, idSet: Set<string>): boolean => {
			if (idSet.size === 0) return false;
			if (idExtractor) {
				const id = idExtractor(item);
				if (id && (idSet.has(id) || idSet.has(id.toLowerCase()) || idSet.has(id.toUpperCase()))) {
					return true;
				}
			}
			const anyItem = item as any;
			const candidatesToCheck = [
				anyItem.id != null ? String(anyItem.id) : null,
				anyItem.symbol,
				anyItem.isin,
				anyItem.schemeCode,
				anyItem.name,
				anyItem.instrumentName,
				anyItem.schemeName,
				anyItem.companyName,
				anyItem.issuerName,
			].filter((x): x is string => typeof x === "string" && x.trim().length > 0);

			for (const val of candidatesToCheck) {
				const trimmed = val.trim();
				if (
					idSet.has(trimmed) ||
					idSet.has(trimmed.toLowerCase()) ||
					idSet.has(trimmed.toUpperCase())
				) {
					return true;
				}
			}
			return false;
		};

		const filtered = candidates.filter((c) => !matchesSet(c, recentIds));
		if (filtered.length > 0) {
			return filtered;
		}

		// Tier 2: When long-horizon active 'live' picks (90d–365d) saturate recentIds,
		// strictly exclude anything picked in the last 7 days so top scorers (e.g. MSFT)
		// cannot repeat on consecutive days.
		const recent7d = explicitRecent7dIds ?? RECENT_7D_COMPANION.get(recentIds);
		if (recent7d && recent7d.size > 0) {
			const fresh7d = candidates.filter((c) => !matchesSet(c, recent7d));
			if (fresh7d.length > 0) {
				logger.info(
					`[PickStrategy:${this.category}] 30d/live pool saturated (${candidates.length} candidates); rotated to ${fresh7d.length} candidates outside 7-day cooldown`,
				);
				return fresh7d;
			}
		}

		// Tier 3: Very small catalog (<7 candidates all picked within 7 days).
		// Return a deterministic day-of-year single-slot or half-window slice so downstream
		// `.sort((a, b) => b.score - a.score)` cannot collapse back to index 0 daily.
		logger.info(
			`[PickStrategy:${this.category}] All ${candidates.length} candidates picked within 7d; applying deterministic day-of-year window rotation`,
		);
		if (candidates.length > 1) {
			const now = new Date();
			const startOfYear = Date.UTC(now.getUTCFullYear(), 0, 0);
			const dayOfYear = Math.floor((now.getTime() - startOfYear) / 86_400_000) || 1;
			const idx = dayOfYear % candidates.length;
			return [candidates[idx]];
		}
		return candidates;
	}
}
