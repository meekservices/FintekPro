import { db, readDb } from "../../db";
import { mutualFunds, dailyPicks } from "@shared/schema";
import { and, eq, sql, gte, or } from "drizzle-orm";
import { logger } from "../../logger";
import { BaseStrategy } from "./base-strategy";
import { StrategyContext } from "./types";
import { DailyPickData, PickCategory } from "../pick-of-the-day-service";
import { isFundInvestable } from "../regulatory-investability-service";
import {
	computeApprovedSignalBoost,
	computeLearnedSignalPenalty,
	selectThresholdQualifiedCandidates,
	warmSignalWeightOverrides,
} from "./signal-weight-overrides";

export class MutualFundStrategy extends BaseStrategy {
	category: PickCategory = "mutual_funds";

	async generate(context: StrategyContext): Promise<DailyPickData | DailyPickData[] | null> {
		try {
			await warmSignalWeightOverrides();
			const funds = await readDb
				.select()
				.from(mutualFunds)
				.where(
					and(
						eq(mutualFunds.isPublished, true),
						sql`${mutualFunds.nav} IS NOT NULL`,
						sql`${mutualFunds.nav}::float > 0`,
						// ── SEBI Distributor Compliance (GCR mandate) ────────────────────────
						// FintekPro is a SEBI-registered Distributor (RD), NOT an RIA.
						// Distributors MUST recommend Regular plans — recommending Direct plans
						// to clients is a SEBI regulatory violation for RDs.
						// Ref: SEBI Circular SEBI/HO/IMD/IMD-II DOF3/P/CIR/2021/573
						sql`${mutualFunds.schemeName} ILIKE '%Regular%'`,
						sql`${mutualFunds.schemeName} ILIKE '%Growth%'`,
						// Exclude dividend/IDCW options — not suitable for long-term wealth creation
						sql`${mutualFunds.schemeName} NOT ILIKE '%IDCW%'`,
						sql`${mutualFunds.schemeName} NOT ILIKE '%Dividend%'`,
						sql`${mutualFunds.schemeName} NOT ILIKE '%Payout%'`,
						// Exclude Direct plans explicitly (belt-and-suspenders)
						sql`${mutualFunds.schemeName} NOT ILIKE '%Direct%'`,
						// Exclude ETFs from MF picks (ETFStrategy handles those)
						sql`(${mutualFunds.category} IS NULL OR ${mutualFunds.category} NOT ILIKE '%ETF%')`,
						sql`${mutualFunds.schemeName} NOT ILIKE '%ETF%'`,
						sql`(${mutualFunds.lastUpdated} IS NULL OR ${mutualFunds.lastUpdated} > NOW() - INTERVAL '45 days')`,
						// ── Fix 3: Minimum ₹500 Cr AUM filter (Regular plans) ───────────────
						// Regular plans of large funds always clear ₹500 Cr; this ensures
						// the pick has adequate liquidity for distributed client execution.
						sql`(${mutualFunds.aum} IS NULL OR ${mutualFunds.aum}::float >= 500)`,
					),
				)
				.orderBy(sql`${mutualFunds.crisilRating} DESC NULLS LAST`, sql`${mutualFunds.returns3y} DESC NULLS LAST`)
				.limit(100);

			if (funds.length === 0) return null;

			const nonEtfFunds = funds.filter((fund) => {
				const name = (fund.schemeName || "").toUpperCase();
				const cat = (fund.category || "").toUpperCase();
				// Double-check: Open-ended Regular Growth only — exclude ETFs, IDCW/Dividend, Direct,
				// and closed-ended / Fixed Term / FMP / Dual Advantage / Interval schemes
				if (!(name.includes("ETF") || cat.includes("ETF"))) {
					if (name.includes("IDCW") || name.includes("DIVIDEND") || name.includes("PAYOUT")) return false;
					if (name.includes("DIRECT")) return false;           // belt-and-suspenders: exclude Direct
					if (
						name.includes("FIXED TERM") ||
						name.includes("FMP") ||
						name.includes("DUAL ADVANTAGE") ||
						name.includes("CLOSE ENDED") ||
						name.includes("CLOSED ENDED") ||
						name.includes("INTERVAL") ||
						name.includes("CAPITAL PROTECTION") ||
						cat.includes("FIXED MATURITY") ||
						cat.includes("CLOSE ENDED")
					) {
						return false;
					}
					if (!name.includes("REGULAR") || !name.includes("GROWTH")) return false;
					return true;
				}
				return false;
			});


			const investableFunds = nonEtfFunds.filter(
				(fund) =>
					isFundInvestable({
						schemeName: fund.schemeName,
						category: fund.category || undefined,
						purchaseAllowed: true,
					}).investable,
			);

			const freshFunds = this.filterRecentPicks(
				investableFunds,
				context.recentIds,
				(f) => f.schemeCode,
			);

			// ── 7-day SEBI category dedup ───────────────────────────────────────────
			// Prevents picking the same SEBI category (e.g. Flexi Cap, Large Cap)
			// two days in a row, which erodes advisor confidence in pick diversity.
			// Strategy: sort freshFunds so un-recently-used categories rank first.
			// Falls back to all categories when the 7-day window exhausts them all.
			let categoryDedupFunds = freshFunds;
			try {
				const sevenDaysAgo = new Date();
				sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
				const recentMfPicks = await readDb
					.select({ sectorCategory: dailyPicks.sectorCategory })
					.from(dailyPicks)
					.where(
						and(
							eq(dailyPicks.category, "mutual_funds"),
							gte(dailyPicks.recoDate, sevenDaysAgo.toISOString().split("T")[0]),
						),
					);
				const recentMfCategories = new Set(
					recentMfPicks
						.map((p) => (p.sectorCategory ?? "").toUpperCase().trim())
						.filter(Boolean),
				);
				if (recentMfCategories.size > 0) {
					const fresh = freshFunds.filter(
						(f) => !recentMfCategories.has((f.category ?? "").toUpperCase().trim()),
					);
					// Fall back to full pool only when every category was recently used
					categoryDedupFunds = fresh.length > 0 ? fresh : freshFunds;
					logger.info(
						`[MFStrategy] 7-day category dedup: ${recentMfCategories.size} categories excluded → ${categoryDedupFunds.length}/${freshFunds.length} funds remain`,
					);
				}
			} catch (dedupErr) {
				// Non-fatal — proceed with undeduplicated list
				logger.warn(`[MFStrategy] Category dedup failed (non-fatal): ${dedupErr instanceof Error ? dedupErr.message : String(dedupErr)}`);
			}

			// Scale calibrated threshold proportionally to MF strategy's achievable AMFI/Regular-plan score range
			const scaledMfThreshold =
				typeof context.minThreshold === "number" ? Math.min(46, context.minThreshold * 0.72) : undefined;
			const scoredFunds = selectThresholdQualifiedCandidates(
				categoryDedupFunds
					.map((fund) => ({
						fund,
						score: this.score(fund),
					}))
					.sort((a, b) => b.score - a.score),
				(item) => item.score,
				scaledMfThreshold,
				30,
			);

			if (scoredFunds.length === 0) {
				if (typeof context.minThreshold === "number") {
					logger.warn("[MutualFundStrategy] No fund met calibrated minThreshold", {
						event: "POTD_MF_BELOW_THRESHOLD",
						minThreshold: context.minThreshold,
						candidateCount: categoryDedupFunds.length,
					});
				}
				return null;
			}

			// Emit up to 2 distinct-SEBI-category Regular Growth candidates (e.g., primary top scorer + diversified
			// non-sectoral backup) so if candidate #1 is a Banking sectoral fund blocked by cross-asset concentration,
			// candidate #2 is seamlessly accepted (pick-of-the-day-service caps accepted mutual_funds picks at 1).
			const chosenItems: typeof scoredFunds = [scoredFunds[0]];
			const primaryCatUpper = (scoredFunds[0].fund.category || "").toUpperCase().trim();
			const primaryNameUpper = (scoredFunds[0].fund.schemeName || "").toUpperCase();
			const primaryIsBanking = primaryCatUpper.includes("BANK") || primaryNameUpper.includes("BANK");
			const backup = scoredFunds.slice(1).find((item) => {
				const cUp = (item.fund.category || "").toUpperCase().trim();
				const nUp = (item.fund.schemeName || "").toUpperCase();
				if (cUp === primaryCatUpper && cUp !== "") return false;
				if (primaryIsBanking && (cUp.includes("BANK") || nUp.includes("BANK"))) return false;
				return true;
			});
			if (backup) {
				chosenItems.push(backup);
			}

			const { targetPct, stoplossPct } =
				this.getDynamicTargetStoploss("mutual_funds");

			const builtPicks: DailyPickData[] = [];
			for (const { fund: topFund, score: topFundScore } of chosenItems) {
				const currentNav = Number.parseFloat(topFund.nav || "0");
				if (!Number.isFinite(currentNav) || currentNav <= 0) continue;
				const targetNav = Math.round(currentNav * (1 + targetPct) * 100) / 100;
				const stoplossNav =
					Math.round(currentNav * (1 - stoplossPct) * 100) / 100;

				const rationale = await context.service.generateRationale({
					category: "mutual_funds",
					name: topFund.schemeName,
					currentPrice: currentNav,
					targetPrice: targetNav,
					stoplossPrice: stoplossNav,
					metrics: {
						returns1y: topFund.returns1y,
						returns3y: topFund.returns3y,
						smartRating: topFund.crisilRating,
						expenseRatio: topFund.expenseRatio,
					},
				});

				builtPicks.push({
					category: "mutual_funds",
					instrumentId: topFund.schemeCode,
					instrumentName: topFund.schemeName,
					isin: topFund.isin || undefined,
					symbol: topFund.schemeCode,
					recoDate: context.today,
					recoPrice: currentNav,
					targetPrice: targetNav,
					stoplossPrice: stoplossNav,
					currentPrice: currentNav,
					status: "live",
					expiryDate: this.getExpiryDate(180),
					rationale,
					riskLevel: topFund.riskLevel || "medium",
					suitableFor: this.deriveSuitableFor(
						topFund.riskLevel || "medium",
						"mutual_funds",
					),
					timeHorizon: this.getTimeHorizon("mutual_funds"),
					confidenceScore: this.getConfidenceScore(
						"mutual_funds",
						topFundScore,
						70,
						[topFund.returns1y, topFund.returns3y, topFund.expenseRatio, topFund.crisilRating].filter(Boolean).length,
					),
					sectorCategory: topFund.category || undefined,
					keyMetrics: {
						cmp: currentNav,
						nav: currentNav,
						returns1y: topFund.returns1y
							? Number.parseFloat(topFund.returns1y)
							: undefined,
						returns3y: topFund.returns3y
							? Number.parseFloat(topFund.returns3y)
							: undefined,
						smartRating: topFund.crisilRating || undefined,
						fundHouse: topFund.fundHouse || undefined,
						category: topFund.category || undefined,
						expenseRatio: topFund.expenseRatio
							? Number.parseFloat(topFund.expenseRatio)
							: null,
						riskLevel: topFund.riskLevel || undefined,
					},
				});
			}

			return builtPicks.length > 0 ? builtPicks : null;
		} catch (error) {
			logger.error("[MutualFundStrategy] Error:", error instanceof Error ? error : new Error(String(error)));
			return null;
		}
	}

	score(fund: any): number {
		let score = 0;
		const smartRating = fund.crisilRating
			? Number.parseInt(fund.crisilRating)
			: 0;
		if (smartRating >= 5) score += 25;
		else if (smartRating >= 3) score += 15;
		// Only penalize explicitly low-rated funds (1-2★); unrated AMFI-synced funds remain neutral.
		else if (smartRating > 0 && smartRating <= 2) score -= 10;

		// ── Fix 4: 3Y consistency gate ──────────────────────────────────────────
		// Penalise funds that lack a 3Y track record (new funds).
		const returns3y = fund.returns3y ? Number.parseFloat(fund.returns3y) : null;
		if (returns3y === null) score -= 15;

		// Data quality check: reward populated 1Y+3Y return disclosure; penalize sparse rows
		let keyMetricsCount = 0;
		if (fund.returns1y) keyMetricsCount++;
		if (fund.returns3y) keyMetricsCount++;
		if (fund.expenseRatio) keyMetricsCount++;
		if (keyMetricsCount < 2) score -= 10; // Low transparency
		else if (fund.returns1y && fund.returns3y) score += 8;

		const returns1y = fund.returns1y ? Number.parseFloat(fund.returns1y) : 0;
		if (returns1y > 0 && returns3y !== null && returns3y > 0) {
			score += 18; // Baseline investable positive multi-year compounder
		}

		// ── Fix F: Category risk-adjusted return (relative outperformance) ─────────────
		// Compare fund's 1Y return to SEBI category full-cycle CAGR benchmark average.
		// Funds outperforming their category by >3% get a premium score boost.
		const CATEGORY_BENCHMARKS: Record<string, number> = {
			// Equity
			"Large Cap Fund": 12.5,
			"Mid Cap Fund": 15.5,
			"Small Cap Fund": 16.5,
			"Flexi Cap Fund": 13.5,
			"Multi Cap Fund": 14.0,
			"Large & Mid Cap Fund": 14.0,
			"ELSS": 13.5,
			"Focused Fund": 13.0,
			"Sectoral/Thematic": 14.5,
			// Hybrid
			"Aggressive Hybrid Fund": 11.5,
			"Balanced Advantage Fund": 10.0,
			"Conservative Hybrid Fund": 8.5,
			"Arbitrage Fund": 7.0,
			// Debt
			"Short Duration Fund": 7.2,
			"Medium Duration Fund": 7.5,
			"Long Duration Fund": 8.5,
			"Dynamic Bond Fund": 8.0,
			"Credit Risk Fund": 8.5,
			"Liquid Fund": 7.2,
			"Overnight Fund": 6.8,
		};
		const category = (fund.category ?? "").trim();
		// Try exact match, then partial match (handles AMFI naming variations)
		const benchmarkAvg =
			CATEGORY_BENCHMARKS[category] ??
			Object.entries(CATEGORY_BENCHMARKS).find(([k]) =>
				category.toLowerCase().includes(k.toLowerCase().split(" ")[0])
			)?.[1] ??
			null;

		if (benchmarkAvg !== null) {
			const outperformance = returns1y - benchmarkAvg; // percentage points
			if (outperformance > 5) score += 25;      // premium alpha generator
			else if (outperformance > 3) score += 20; // strong outperformer
			else if (outperformance > 1) score += 12; // moderate outperformer
			else if (outperformance > -1) score += 5; // inline with category
			// Negative: no points — underperforming category average
		} else {
			// Category not in benchmark map — fall back to absolute return scoring
			if (returns1y > 20) score += 20;
			else if (returns1y > 12) score += 15;
		}

		// Expense ratio scoring — Regular plan benchmarks (higher ER than Direct is expected).
		// SEBI Distributor context: Regular plans carry trail commission; compare against
		// Regular plan category norms (equity Regular avg: 1.5–2.0%, debt: 0.5–1.2%).
		const expenseRatio = fund.expenseRatio
			? Number.parseFloat(fund.expenseRatio)
			: 2;
		if (expenseRatio < 1.0) score += 15;       // Very low ER for Regular plan (exceptional)
		else if (expenseRatio < 1.5) score += 8;   // Below-avg Regular plan ER (efficient AMC)
		else if (expenseRatio < 2.0) score += 3;   // Typical Regular plan ER
		else if (expenseRatio > 2.5) score -= 10;  // High-cost Regular plan — drag on returns

		// Multi-Year Compounding Consistency: reward funds that sustain performance, penalize recency-bias spikes
		if (returns3y !== null && returns3y > 0) {
			if (returns3y >= 20 && returns1y >= 18) {
				score += 15; // Sustained multi-year alpha compounder
			} else if (returns3y >= 15 && returns1y >= 12) {
				score += 8;
			} else if (returns3y < 8 && returns1y > 25) {
				score -= 10; // High-beta speculative spike / recency bias trap
			}
		}

		// ── Macro Sector Transmission for Sectoral / Thematic Funds ─────────────
		try {
			const catLower = category.toLowerCase();
			if (catLower.includes("sector") || catLower.includes("thematic") || catLower.includes("energy") || catLower.includes("consumption") || catLower.includes("fmcg")) {
				const { commoditySectorTransmissionEngine } = require("./commodity-sector-transmission");
				const impact = commoditySectorTransmissionEngine.evaluateSectorImpact(category, {});
				if (impact && impact.scoreDelta !== 0) {
					score += Math.round(impact.scoreDelta * 0.8);
				}
			}
		} catch { /* non-fatal */ }

		const mfSignalSpecs = [
			{ signal: "returns3y", isActive: returns3y !== null && returns3y >= 18, weightPts: 15 },
			{ signal: "returns1y", isActive: returns1y >= 15, weightPts: 20 },
			{ signal: "expenseRatio", isActive: expenseRatio <= 1.5, weightPts: 15 },
		];
		score -= computeLearnedSignalPenalty(mfSignalSpecs, 8);
		score += computeApprovedSignalBoost(mfSignalSpecs, 6);

		return score;
	}

	async getLivePrice(instrumentId: string): Promise<number | null> {
		const row = await db
			.select({ nav: mutualFunds.nav })
			.from(mutualFunds)
			.where(
				or(
					eq(mutualFunds.schemeCode, instrumentId),
					eq(mutualFunds.isin, instrumentId),
					eq(mutualFunds.id, instrumentId),
				),
			)
			.limit(1);
		return row[0]?.nav ? Number.parseFloat(row[0].nav) : null;
	}
}
