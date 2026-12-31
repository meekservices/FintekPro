import { readDb as db } from "../../db";
import {
	unlistedCompanies,
	companyRatios,
	companyFinancials,
	listedStocks,
} from "@shared/schema";
import { eq, asc, and, or, isNull, inArray, sql } from "drizzle-orm";
import { BaseStrategy } from "./base-strategy";
import { StrategyContext } from "./types";
import {
	DailyPickData,
	PickCategory,
	ScoreBreakdown,
} from "../pick-of-the-day-service";
import { logger } from "../../logger";
import {
	calculateEnterpriseValue,
	type YearlyFinancial,
	type EVResult,
} from "@shared/enterprise-valuation";
import { unifiedStockPriceService } from "../unified-stock-price-service";
import { selectThresholdQualifiedCandidates } from "./signal-weight-overrides";

export class UnlistedStrategy extends BaseStrategy {
	category: PickCategory = "unlisted";

	async generate(context: StrategyContext): Promise<DailyPickData | null> {
		try {
			// Bug fix: exclude companies that have since listed on NSE/BSE.
			// `status='inactive'` or `listingStage='listed'` are set by the
			// UnlistedListingTracker when a company completes its IPO.
			const companies = await db
				.select()
				.from(unlistedCompanies)
				.where(
					and(
						eq(unlistedCompanies.status, "active"),
						sql`COALESCE(${unlistedCompanies.publishedBuyPrice}, ${unlistedCompanies.draftBuyPrice}, ${unlistedCompanies.publishedSellPrice}, ${unlistedCompanies.draftSellPrice})::numeric > 0`,
						// Strict Mutual Exclusivity Gate: only genuine OTC-unlisted companies.
						// Explicitly whitelist allowed stages — anything not in this list
						// (pre_ipo, ipo, listed, inactive, transitioned_to_listed) is excluded.
						or(
							isNull(unlistedCompanies.listingStage),
							eq(unlistedCompanies.listingStage, "unlisted"),
							eq(unlistedCompanies.listingStage, "growth"),
							eq(unlistedCompanies.listingStage, "mature"),
						),
					),
				)
				.limit(50);

			if (companies.length === 0) return null;

			// Guard: Filtered lookup in listed_stocks for ONLY the candidate companies (eliminates full-table scan)
			const candidateNamesLower = Array.from(new Set(companies.map((c) => c.name.toLowerCase().trim()).filter(Boolean)));
			const candidateIsinsLower = Array.from(new Set(companies.map((c) => c.isin?.toLowerCase().trim()).filter((x): x is string => Boolean(x))));
			const listedMatchPredicates = [];
			if (candidateNamesLower.length > 0) {
				const namesArr = sql`ARRAY[${sql.join(candidateNamesLower.map((n) => sql`${n}`), sql`, `)}]::text[]`;
				listedMatchPredicates.push(sql`LOWER(TRIM(${listedStocks.companyName})) = ANY(${namesArr})`);
				listedMatchPredicates.push(sql`LOWER(TRIM(${listedStocks.symbol})) = ANY(${namesArr})`);
			}
			if (candidateIsinsLower.length > 0) {
				const isinsArr = sql`ARRAY[${sql.join(candidateIsinsLower.map((i) => sql`${i}`), sql`, `)}]::text[]`;
				listedMatchPredicates.push(sql`LOWER(TRIM(${listedStocks.isin})) = ANY(${isinsArr})`);
			}

			const listedRows = listedMatchPredicates.length > 0
				? await db
						.select({
							symbol: listedStocks.symbol,
							companyName: listedStocks.companyName,
							isin: listedStocks.isin,
						})
						.from(listedStocks)
						.where(sql`(${sql.join(listedMatchPredicates, sql` OR `)})`)
				: [];

			const listedNames = new Set(
				listedRows.map((r) => r.companyName.toLowerCase().trim()),
			);
			const listedSymbols = new Set(
				listedRows.map((r) => r.symbol.toLowerCase().trim()),
			);
			const listedIsins = new Set(
				listedRows
					.filter((r) => r.isin)
					.map((r) => r.isin!.toLowerCase().trim()),
			);

			const strictlyUnlisted = companies.filter((c) => {
				const cName = c.name.toLowerCase().trim();
				if (listedNames.has(cName)) return false;
				if (listedSymbols.has(cName)) return false;
				if (c.isin && listedIsins.has(c.isin.toLowerCase().trim())) return false;
				return true;
			});

			if (strictlyUnlisted.length === 0) return null;

			// For illiquid 365-day private OTC equities, never re-issue the exact same company on consecutive days
			// when 100% of priced OTC companies are already inside the 7-day cooldown window.
			const recent7d = this.getRecent7dSet(context.recentIds, context.recent7dIds);
			if (recent7d && recent7d.size > 0) {
				const outside7d = strictlyUnlisted.filter((c) => {
					const idStr = String(c.id);
					const nameStr = c.name.trim();
					return (
						!recent7d.has(idStr) &&
						!recent7d.has(nameStr) &&
						!recent7d.has(nameStr.toLowerCase())
					);
				});
				if (outside7d.length === 0) {
					logger.info(
						`[UnlistedStrategy] All ${strictlyUnlisted.length} priced OTC candidate(s) recommended within last 7 days — skipping duplicate private-market issuance`,
					);
					return null;
				}
			}

			const freshCompanies = this.filterRecentPicks(
				strictlyUnlisted,
				context.recentIds,
				(c) => c.id.toString(),
				context.recent7dIds,
			);

			if (freshCompanies.length === 0) return null;

			// Batch-fetch ratios & financials across all fresh candidates in 2 queries (was 2×N queries)
			const companyIds = freshCompanies.map((c) => c.id);
			const [allRatios, allFinancials] = await Promise.all([
				db
					.select()
					.from(companyRatios)
					.where(inArray(companyRatios.companyId, companyIds))
					.orderBy(asc(companyRatios.financialYear)),
				db
					.select()
					.from(companyFinancials)
					.where(inArray(companyFinancials.companyId, companyIds))
					.orderBy(asc(companyFinancials.financialYear)),
			]);
			const ratiosByCompany = new Map<typeof companyIds[number], typeof allRatios>();
			for (const r of allRatios) {
				const list = ratiosByCompany.get(r.companyId) ?? [];
				if (list.length < 5) {
					list.push(r);
					ratiosByCompany.set(r.companyId, list);
				}
			}
			const financialsByCompany = new Map<typeof companyIds[number], typeof allFinancials>();
			for (const f of allFinancials) {
				const list = financialsByCompany.get(f.companyId) ?? [];
				if (list.length < 5) {
					list.push(f);
					financialsByCompany.set(f.companyId, list);
				}
			}

			const scoredCompaniesRaw = (
				await Promise.all(
					freshCompanies.map(async (company) => {
						const ratios = ratiosByCompany.get(company.id) ?? [];
						const financials = financialsByCompany.get(company.id) ?? [];

						// Build EV input from multi-year data
						const yearlyData: YearlyFinancial[] = financials.map((f) => ({
							financialYear: f.financialYear,
							revenue: f.revenue ? parseFloat(String(f.revenue)) : null,
							ebitda: f.ebitda ? parseFloat(String(f.ebitda)) : null,
							pat: f.pat ? parseFloat(String(f.pat)) : null,
							netProfit: f.netProfit ? parseFloat(String(f.netProfit)) : null,
							freeCashFlow: f.freeCashFlow ? parseFloat(String(f.freeCashFlow)) : null,
							totalDebt: f.totalDebt ? parseFloat(String(f.totalDebt)) : null,
							networth: f.networth ? parseFloat(String(f.networth)) : null,
							cash: f.operatingCashFlow ? parseFloat(String(f.operatingCashFlow)) : null,
						}));

						// Strictly use verified OTC pricing from unlisted_companies (never query NSE listed feeds for private shares)
						const currentPrice = parseFloat(
							company.publishedBuyPrice ||
								company.draftBuyPrice ||
								company.publishedSellPrice ||
								company.draftSellPrice ||
								"0",
						);

						// STRICT GUARD: If currentPrice is still <= 0 or NaN, strictly reject this company.
						// Unlisted picks must NEVER be generated with entry price = 0.
						if (!currentPrice || currentPrice <= 0 || Number.isNaN(currentPrice)) {
							return null;
						}

						let evResult: EVResult | null = null;
						if (yearlyData.length > 0 && currentPrice > 0) {
							evResult = calculateEnterpriseValue({
								companyName: company.name,
								sector: company.sector,
								totalSharesOutstanding: company.totalShares ?? 0,
								currentOtcPricePerShare: currentPrice,
								yearlyFinancials: yearlyData,
							});
						}

						return {
							company,
							currentPrice,
							scoringBreakdown: this.scoreUnlistedWithRatios(
								company,
								ratios[ratios.length - 1], // latest ratio row for legacy fields
								financials[financials.length - 1], // latest financial row
								evResult,
							),
							evResult,
						};
					}),
				)
			).filter((item): item is NonNullable<typeof item> => item !== null && item.currentPrice > 0);

			const allScoredCompanies = scoredCompaniesRaw.sort(
				(a, b) => b.scoringBreakdown.totalScore - a.scoringBreakdown.totalScore,
			);

			// Scale calibrated threshold proportionally to Unlisted strategy's achievable EV-aware range
			const scaledUnlistedThreshold =
				typeof context.minThreshold === "number" ? Math.min(45, context.minThreshold * 0.65) : undefined;
			const scoredCompanies = selectThresholdQualifiedCandidates(
				allScoredCompanies,
				(item) => item.scoringBreakdown.totalScore,
				scaledUnlistedThreshold,
				30,
			);
			if (scoredCompanies.length === 0) {
				if (typeof context.minThreshold === "number" && allScoredCompanies.length > 0) {
					logger.warn("[UnlistedStrategy] No unlisted company met calibrated minThreshold", {
						event: "POTD_UNLISTED_BELOW_THRESHOLD",
						minThreshold: context.minThreshold,
						scaledThreshold: Math.round(scaledUnlistedThreshold ?? 0),
						topScore: allScoredCompanies[0].scoringBreakdown.totalScore,
					});
				}
				return null;
			}

			const top = scoredCompanies[0];
			const company = top.company;
			const breakdown = top.scoringBreakdown;
			const ev = top.evResult;
			const currentPrice = top.currentPrice;

			// Final sanity guard against 0 price
			if (!currentPrice || currentPrice <= 0 || Number.isNaN(currentPrice)) {
				logger.warn(`[UnlistedStrategy] Rejected pick ${company.name} due to non-positive price: ${currentPrice}`);
				return null;
			}

			const { targetPct, stoplossPct } =
				this.getDynamicTargetStoploss("unlisted");
			const targetPrice =
				Math.round(currentPrice * (1 + targetPct) * 100) / 100;
			const stoplossPrice =
				Math.round(currentPrice * (1 - stoplossPct) * 100) / 100;

			const rationale = await context.service.generateRationale({
				category: "unlisted",
				name: company.name,
				currentPrice,
				targetPrice,
				stoplossPrice,
				metrics: {
					listingStage: company.listingStage,
					sector: company.sector,
					score: breakdown.totalScore,
					// Pass EV metrics to rationale generator for richer AI output
					fairSharePrice: ev?.fairSharePrice,
					discountToPremiumPct: ev?.discountToPremiumPct,
					revenueCAGR: ev?.revenueCAGR,
				},
			});

			return {
				category: "unlisted",
				instrumentId: company.id,
				instrumentName: company.name,
				isin: company.isin || undefined,
				recoDate: context.today,
				recoPrice: currentPrice,
				targetPrice,
				stoplossPrice,
				currentPrice,
				status: "live",
				expiryDate: this.getExpiryDate(180),
				rationale,
				riskLevel: breakdown.totalScore > 60 ? "medium" : "high",
				suitableFor: ["Aggressive"],
				timeHorizon: this.getTimeHorizon("unlisted"),
				confidenceScore: this.getConfidenceScore(
					"unlisted",
					breakdown.totalScore,
					80,
				),
				sectorCategory: company.sector || undefined,
				scoringBreakdown: breakdown,
				keyMetrics: {
					listingStage: company.listingStage || undefined,
					sector: company.sector || undefined,
					identityConfidence: company.identityConfidence || undefined,
					complianceStatus: company.complianceStatus || undefined,
					score: breakdown.totalScore,
					// Enterprise Valuation metrics
					fairSharePrice: ev?.fairSharePrice ?? undefined,
					blendedEV: ev?.blendedEV ?? undefined,
					equityValue: ev?.equityValue ?? undefined,
					discountToPremiumPct: ev?.discountToPremiumPct ?? undefined,
					revenueCAGR: ev?.revenueCAGR ?? undefined,
					ebitdaMarginAvg: ev?.ebitdaMarginAvg ?? undefined,
					yearsAnalysed: ev?.yearsAnalysed ?? undefined,
					evConfidenceScore: ev?.confidenceScore ?? undefined,
					evEngineVersion: ev?.engineVersion ?? undefined,
					evCalculationTimestamp: ev?.calculationTimestamp ?? undefined,
				},
			};
		} catch (error) {
			logger.error("[UnlistedStrategy] Error:", {}, error as Error);
			return null;
		}
	}

	score(_instrument: any): number {
		return 50;
	}

	/**
	 * Scores an unlisted company on 5 dimensions.
	 * Fundamentals dimension is now EV-aware: rewards companies trading at a
	 * significant discount to intrinsic enterprise value.
	 *
	 * @param company   - Row from unlisted_companies
	 * @param ratios    - Latest row from company_ratios (may be undefined)
	 * @param financials - Latest row from company_financials (may be undefined)
	 * @param evResult  - Output of calculateEnterpriseValue() (may be null)
	 */
	private scoreUnlistedWithRatios(
		company: any,
		ratios: any,
		financials: any,
		evResult: EVResult | null,
	): ScoreBreakdown {
		let listingStageScore = 0;
		if (company.listingStage === "unlisted") listingStageScore = 10;
		else if (company.listingStage === "pre_ipo") listingStageScore = 8;
		else listingStageScore = 5;

		let pricingScore = 0;
		if (
			company.publishedBuyPrice &&
			Number.parseFloat(company.publishedBuyPrice) > 0
		)
			pricingScore = 10;
		else if (
			company.draftBuyPrice &&
			Number.parseFloat(company.draftBuyPrice) > 0
		)
			pricingScore = 5;

		let sectorScore = 0;
		const sector = (company.sector || "").toLowerCase();
		if (sector.includes("tech") || sector.includes("fintech")) sectorScore = 12;
		else if (sector.includes("banking")) sectorScore = 8;
		else sectorScore = 5;

		let governanceScore = 0;
		if (Number.parseFloat(company.identityConfidence || "0") >= 0.9)
			governanceScore += 8;
		if (company.complianceStatus === "cleared") governanceScore += 5;

		// ── EV-aware fundamentals score ────────────────────────────────────────
		// Primary: discount to EV (most important signal for unlisted picks)
		// Fallback: single-year ROE if EV not available
		let fundamentalsScore = 0;
		if (evResult !== null) {
			const d = evResult.discountToPremiumPct; // negative = undervalued
			if (d <= -30) fundamentalsScore = 25;       // OTC ≥30% below fair value → strong buy
			else if (d <= -15) fundamentalsScore = 18;  // 15–30% below fair value
			else if (d <= -5)  fundamentalsScore = 12;  // 5–15% below fair value
			else if (d <= 10)  fundamentalsScore = 6;   // Near fair value (±10%)
			else               fundamentalsScore = 0;   // OTC >10% premium → caution

			// Bonus: consistent multi-year revenue growth
			if (evResult.revenueCAGR !== null && evResult.revenueCAGR > 20) fundamentalsScore += 5;
			else if (evResult.revenueCAGR !== null && evResult.revenueCAGR > 10) fundamentalsScore += 2;
		} else {
			// Legacy fallback when no financial data available
			const roe = ratios?.roe != null ? Number.parseFloat(ratios.roe) : null;
			if (roe != null && roe > 20) fundamentalsScore = 20;
			else if (roe != null && roe > 10) fundamentalsScore = 10;
		}

		const totalScore =
			listingStageScore +
			pricingScore +
			sectorScore +
			governanceScore +
			fundamentalsScore;

		return {
			listingStageScore,
			pricingScore,
			sectorScore,
			governanceScore,
			riskAdjustment: 0,
			fundamentalsScore,
			totalScore,
			scoringVersion: "3.0-ev",
			threshold: 40,
			riskBand: "Moderate",
		};
	}

	async getLivePrice(instrumentId: string): Promise<number | null> {
		const row = await db
			.select({ publishedBuyPrice: unlistedCompanies.publishedBuyPrice })
			.from(unlistedCompanies)
			.where(eq(unlistedCompanies.id, instrumentId))
			.limit(1);
		return row[0]?.publishedBuyPrice
			? Number.parseFloat(row[0].publishedBuyPrice)
			: null;
	}
}
