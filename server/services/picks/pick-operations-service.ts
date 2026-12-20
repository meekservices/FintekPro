import crypto from "crypto";
import { db, readDb } from "../../db";
import {
	dailyPicks,
	listedStocks,
	mutualFunds,
	bondCatalog,
	unlistedCompanies,
	globalInstruments,
	instrumentMaster,
	sgbPrimaryIssues,
	pickWatchlist,
	pickPriceAlerts,
	investmentProposals,
	investmentProposalItems,
	commodities,
	macroRegimeSnapshots,
	riskProfiles,
	portfolios,
	portfolioHoldings,
} from "@shared/schema";
import { eq, or, sql, desc, and } from "drizzle-orm";
import { logger } from "../../logger";

function getProductTypeFromCategory(category: string): string {
	const mapping: Record<string, string> = {
		listed_stocks: "equity",
		mutual_funds: "mutual_fund",
		bonds: "bond",
		global_stocks: "global_equity",
		etfs: "etf",
		sgb: "sgb",
		unlisted: "unlisted_equity",
		reits_invits: "reit_invit",
		fixed_deposits: "fixed_deposit",
		commodities: "commodity",
		derivatives: "derivative",
		currency_derivatives: "currency_derivative",
	};
	return mapping[category] || "other";
}

export class PickOperationsService {
	// ── Macro & Refresh Metadata ───────────────────────────────────────────────

	/**
	 * Fetches the most recent macro regime snapshot from the database.
	 */
	async getLatestMacroRegimeSnapshot() {
		const [latestMacro] = await db
			.select()
			.from(macroRegimeSnapshots)
			.orderBy(desc(macroRegimeSnapshots.snapshotDate))
			.limit(1);
		return latestMacro ?? null;
	}

	/**
	 * Returns the latest updated_at timestamp across daily_picks (optionally restricted to live picks).
	 */
	async getLastPickRefreshTimestamp(onlyLive: boolean): Promise<string | null> {
		const query = onlyLive
			? db
					.select({ maxUpdated: sql<string>`MAX(updated_at)` })
					.from(dailyPicks)
					.where(eq(dailyPicks.status, "live"))
			: db
					.select({ maxUpdated: sql<string>`MAX(updated_at)` })
					.from(dailyPicks);
		const rows = await query;
		return rows[0]?.maxUpdated ?? null;
	}

	/**
	 * Counts generated picks grouped by category for a given IST date.
	 */
	async getCategoryCountsForDate(recoDate: string) {
		return db
			.select({ category: dailyPicks.category, cnt: sql`COUNT(*)` })
			.from(dailyPicks)
			.where(eq(dailyPicks.recoDate, recoDate))
			.groupBy(dailyPicks.category);
	}

	// ── Admin & Core Pick CRUD ─────────────────────────────────────────────────

	async listAdminPicks(params: { category?: string; status?: string; limit: number }) {
		const conditions = [];
		if (params.category && params.category !== "all") {
			conditions.push(eq(dailyPicks.category, params.category as any));
		}
		if (params.status && params.status !== "all") {
			conditions.push(eq(dailyPicks.status, params.status as any));
		}
		return db
			.select()
			.from(dailyPicks)
			.where(conditions.length > 0 ? and(...conditions) : undefined)
			.orderBy(desc(dailyPicks.recoDate), desc(dailyPicks.id))
			.limit(params.limit);
	}

	async listAllPicks(category?: string, limit = 100, offset = 0) {
		const safeLimit = Math.min(Math.max(1, limit), 500);
		const safeOffset = Math.max(0, offset);
		let query = readDb.select().from(dailyPicks);
		if (category) {
			query = query.where(eq(dailyPicks.category, category as any)) as any;
		}
		return query
			.orderBy(desc(dailyPicks.recoDate), desc(dailyPicks.id))
			.limit(safeLimit)
			.offset(safeOffset);
	}

	async getPickById(id: number) {
		const [pick] = await db
			.select()
			.from(dailyPicks)
			.where(eq(dailyPicks.id, id));
		return pick ?? null;
	}

	async createManualPick(input: {
		category: any;
		instrumentId?: string;
		instrumentName: string;
		isin?: string;
		symbol?: string;
		market?: string;
		recoPrice: string | number;
		targetPrice: string | number;
		stoplossPrice: string | number;
		expiryDate: string;
		rationale: string;
		riskLevel?: string;
		suitableFor?: string[];
		keyMetrics?: Record<string, any>;
	}) {
		const recoDate = new Date().toISOString().split("T")[0];
		const [newPick] = await db
			.insert(dailyPicks)
			.values({
				category: input.category,
				instrumentId: input.instrumentId,
				instrumentName: input.instrumentName,
				isin: input.isin,
				symbol: input.symbol,
				market: input.market,
				recoDate,
				recoPrice: input.recoPrice.toString(),
				targetPrice: input.targetPrice.toString(),
				stoplossPrice: input.stoplossPrice.toString(),
				currentPrice: input.recoPrice.toString(),
				expiryDate: input.expiryDate,
				rationale: input.rationale,
				riskLevel: input.riskLevel || "medium",
				suitableFor: input.suitableFor || ["Balanced"],
				keyMetrics: input.keyMetrics || {},
				generatedBy: "manual",
			})
			.returning();
		return newPick;
	}

	async updatePickById(id: number, updates: Record<string, any>) {
		const ALLOWED_FIELDS = new Set([
			"instrumentName",
			"symbol",
			"isin",
			"market",
			"exchange",
			"recoPrice",
			"targetPrice",
			"stoplossPrice",
			"currentPrice",
			"status",
			"expiryDate",
			"rationale",
			"riskLevel",
			"suitableFor",
			"keyMetrics",
			"timeHorizon",
			"confidenceScore",
			"sectorCategory",
			"returnPct",
		]);
		const normalized: Record<string, any> = { updatedAt: new Date() };
		for (const [key, val] of Object.entries(updates || {})) {
			if (!ALLOWED_FIELDS.has(key) || val === undefined) continue;
			normalized[key] = val;
		}
		if (normalized.recoPrice != null) normalized.recoPrice = normalized.recoPrice.toString();
		if (normalized.targetPrice != null) normalized.targetPrice = normalized.targetPrice.toString();
		if (normalized.stoplossPrice != null) normalized.stoplossPrice = normalized.stoplossPrice.toString();
		if (normalized.currentPrice != null) normalized.currentPrice = normalized.currentPrice.toString();
		if (normalized.returnPct != null) normalized.returnPct = normalized.returnPct.toString();

		const [updated] = await db
			.update(dailyPicks)
			.set(normalized)
			.where(eq(dailyPicks.id, id))
			.returning();
		return updated ?? null;
	}

	async updatePickPdfMetadata(pickId: number, updatedMetrics: Record<string, any>) {
		await db
			.update(dailyPicks)
			.set({ keyMetrics: updatedMetrics, updatedAt: new Date() })
			.where(eq(dailyPicks.id, pickId));
	}

	async deletePickById(id: number) {
		const [deleted] = await db
			.delete(dailyPicks)
			.where(eq(dailyPicks.id, id))
			.returning();
		return deleted ?? null;
	}

	async deleteTodayPicks(todayIST: string, category?: string) {
		const conditions = [
			sql`(${dailyPicks.recoDate} = ${todayIST} OR ${dailyPicks.recoDate} = CURRENT_DATE)`,
		];
		if (category) {
			conditions.push(eq(dailyPicks.category, category as any));
		}
		return db
			.delete(dailyPicks)
			.where(and(...conditions))
			.returning();
	}

	async deletePicksByRecoDate(recoDate: string) {
		return db
			.delete(dailyPicks)
			.where(eq(dailyPicks.recoDate, recoDate))
			.returning();
	}

	async countPicksByRecoDate(recoDate: string): Promise<number> {
		const [result] = await db
			.select({ count: sql<number>`COUNT(*)` })
			.from(dailyPicks)
			.where(eq(dailyPicks.recoDate, recoDate));
		return Number(result?.count ?? 0);
	}

	// ── Product Search ─────────────────────────────────────────────────────────

	async searchProducts(category: string, q: string) {
		const searchTerm = `%${q}%`;
		const results: any[] = [];

		switch (category) {
			case "listed_stocks": {
				const rows = await db
					.select({
						id: listedStocks.id,
						name: listedStocks.companyName,
						symbol: listedStocks.symbol,
						isin: listedStocks.isin,
						price: listedStocks.currentPrice,
						sector: listedStocks.sector,
					})
					.from(listedStocks)
					.where(
						or(
							sql`${listedStocks.companyName} ILIKE ${searchTerm}`,
							sql`${listedStocks.symbol} ILIKE ${searchTerm}`,
							sql`${listedStocks.isin} ILIKE ${searchTerm}`,
						),
					)
					.limit(20);
				results.push(...rows.map((s) => ({ ...s, type: "listed_stocks" })));
				break;
			}
			case "mutual_funds": {
				const rows = await db
					.select({
						id: mutualFunds.schemeCode,
						name: mutualFunds.schemeName,
						symbol: mutualFunds.schemeCode,
						price: mutualFunds.nav,
						fundHouse: mutualFunds.fundHouse,
					})
					.from(mutualFunds)
					.where(sql`${mutualFunds.schemeName} ILIKE ${searchTerm}`)
					.limit(20);
				results.push(...rows.map((m) => ({ ...m, type: "mutual_funds" })));
				break;
			}
			case "bonds": {
				const rows = await db
					.select({
						id: bondCatalog.id,
						name: bondCatalog.bondName,
						isin: bondCatalog.isin,
						price: bondCatalog.cleanPrice,
						issuer: bondCatalog.issuerName,
						couponRate: bondCatalog.couponRate,
					})
					.from(bondCatalog)
					.where(
						or(
							sql`${bondCatalog.bondName} ILIKE ${searchTerm}`,
							sql`${bondCatalog.isin} ILIKE ${searchTerm}`,
							sql`${bondCatalog.issuerName} ILIKE ${searchTerm}`,
						),
					)
					.limit(20);
				results.push(...rows.map((b) => ({ ...b, type: "bonds" })));
				break;
			}
			case "global_stocks": {
				const rows = await db
					.select({
						id: globalInstruments.id,
						name: globalInstruments.name,
						symbol: globalInstruments.symbol,
						price: globalInstruments.lastPrice,
						exchange: globalInstruments.exchange,
						market: globalInstruments.market,
					})
					.from(globalInstruments)
					.where(
						or(
							sql`${globalInstruments.name} ILIKE ${searchTerm}`,
							sql`${globalInstruments.symbol} ILIKE ${searchTerm}`,
						),
					)
					.limit(20);
				results.push(...rows.map((g) => ({ ...g, type: "global_stocks" })));
				break;
			}
			case "etfs": {
				const rows = await db
					.select({
						id: instrumentMaster.id,
						name: instrumentMaster.name,
						symbol: instrumentMaster.symbol,
						isin: instrumentMaster.isin,
						price: instrumentMaster.lastPrice,
						issuer: instrumentMaster.issuer,
					})
					.from(instrumentMaster)
					.where(
						and(
							eq(instrumentMaster.category, "ETF"),
							or(
								sql`${instrumentMaster.name} ILIKE ${searchTerm}`,
								sql`${instrumentMaster.symbol} ILIKE ${searchTerm}`,
							),
						),
					)
					.limit(20);
				results.push(...rows.map((e) => ({ ...e, type: "etfs" })));
				break;
			}
			case "sgb": {
				const rows = await db
					.select({
						id: sgbPrimaryIssues.id,
						name: sgbPrimaryIssues.seriesName,
						maturityDate: sgbPrimaryIssues.maturityDate,
					})
					.from(sgbPrimaryIssues)
					.where(sql`${sgbPrimaryIssues.seriesName} ILIKE ${searchTerm}`)
					.limit(20);
				results.push(...rows.map((s) => ({ ...s, type: "sgb" })));
				break;
			}
			case "unlisted": {
				const rows = await db
					.select({
						id: unlistedCompanies.id,
						name: unlistedCompanies.name,
						isin: unlistedCompanies.isin,
						price: unlistedCompanies.publishedBuyPrice,
						sector: unlistedCompanies.sector,
					})
					.from(unlistedCompanies)
					.where(
						or(
							sql`${unlistedCompanies.name} ILIKE ${searchTerm}`,
							sql`${unlistedCompanies.isin} ILIKE ${searchTerm}`,
						),
					)
					.limit(20);
				results.push(...rows.map((u) => ({ ...u, type: "unlisted" })));
				break;
			}
			case "reits_invits": {
				const rows = await db
					.select({
						id: instrumentMaster.id,
						name: instrumentMaster.name,
						symbol: instrumentMaster.symbol,
						isin: instrumentMaster.isin,
						price: instrumentMaster.lastPrice,
						issuer: instrumentMaster.issuer,
					})
					.from(instrumentMaster)
					.where(
						and(
							or(
								eq(instrumentMaster.category, "REIT"),
								eq(instrumentMaster.category, "InvIT"),
								sql`LOWER(${instrumentMaster.assetClass}) LIKE '%reit%'`,
								sql`LOWER(${instrumentMaster.assetClass}) LIKE '%invit%'`,
							),
							or(
								sql`${instrumentMaster.name} ILIKE ${searchTerm}`,
								sql`${instrumentMaster.symbol} ILIKE ${searchTerm}`,
							),
						),
					)
					.limit(20);
				results.push(...rows.map((r) => ({ ...r, type: "reits_invits" })));
				break;
			}
			case "fixed_deposits": {
				const rows = await db
					.select({
						id: instrumentMaster.id,
						name: instrumentMaster.name,
						symbol: instrumentMaster.symbol,
						issuer: instrumentMaster.issuer,
					})
					.from(instrumentMaster)
					.where(
						and(
							or(
								eq(instrumentMaster.category, "FD"),
								eq(instrumentMaster.assetClass, "fixed_deposit"),
								sql`LOWER(${instrumentMaster.category}) = 'fixed deposit'`,
							),
							or(
								sql`${instrumentMaster.name} ILIKE ${searchTerm}`,
								sql`${instrumentMaster.issuer} ILIKE ${searchTerm}`,
							),
						),
					)
					.limit(20);
				results.push(...rows.map((f) => ({ ...f, type: "fixed_deposits" })));
				break;
			}
			case "commodities": {
				const rows = await db
					.select({
						id: commodities.id,
						name: commodities.name,
						symbol: commodities.symbol,
						price: commodities.currentPrice,
						category: commodities.commodityType,
					})
					.from(commodities)
					.where(
						or(
							sql`${commodities.name} ILIKE ${searchTerm}`,
							sql`${commodities.symbol} ILIKE ${searchTerm}`,
						),
					)
					.limit(20);
				results.push(...rows.map((c) => ({ ...c, type: "commodities" })));
				break;
			}
		}

		return results;
	}

	// ── Watchlist & Alerts ─────────────────────────────────────────────────────

	async getUserWatchlist(userId: string) {
		return db
			.select({
				watchlistId: pickWatchlist.id,
				pickId: pickWatchlist.pickId,
				addedAt: pickWatchlist.addedAt,
				notes: pickWatchlist.notes,
				priceAlertEnabled: pickWatchlist.priceAlertEnabled,
				alertThreshold: pickWatchlist.alertThreshold,
				alertType: pickWatchlist.alertType,
				pick: dailyPicks,
			})
			.from(pickWatchlist)
			.innerJoin(dailyPicks, eq(pickWatchlist.pickId, dailyPicks.id))
			.where(eq(pickWatchlist.userId, userId))
			.orderBy(desc(pickWatchlist.addedAt));
	}

	async addToWatchlist(
		userId: string,
		params: {
			pickId: number;
			notes?: string;
			priceAlertEnabled?: boolean;
			alertThreshold?: number;
			alertType?: "above" | "below" | "target_hit" | "stoploss_hit";
		},
	) {
		const pick = await this.getPickById(params.pickId);
		if (!pick) {
			return { status: "not_found" as const };
		}

		const existing = await db
			.select()
			.from(pickWatchlist)
			.where(
				and(eq(pickWatchlist.userId, userId), eq(pickWatchlist.pickId, params.pickId)),
			);

		if (existing.length > 0) {
			return { status: "duplicate" as const };
		}

		const [item] = await db
			.insert(pickWatchlist)
			.values({
				userId,
				pickId: params.pickId,
				notes: params.notes,
				priceAlertEnabled: params.priceAlertEnabled || false,
				alertThreshold: params.alertThreshold?.toString(),
				alertType: params.alertType,
			})
			.returning();

		return { status: "created" as const, item };
	}

	async removeFromWatchlist(userId: string, pickId: number): Promise<boolean> {
		const deleted = await db
			.delete(pickWatchlist)
			.where(
				and(eq(pickWatchlist.userId, userId), eq(pickWatchlist.pickId, pickId)),
			)
			.returning();
		return deleted.length > 0;
	}

	async updateWatchlistAlert(
		userId: string,
		pickId: number,
		params: {
			priceAlertEnabled?: boolean;
			alertThreshold?: number;
			alertType?: "above" | "below" | "target_hit" | "stoploss_hit";
		},
	) {
		const [updated] = await db
			.update(pickWatchlist)
			.set({
				priceAlertEnabled: params.priceAlertEnabled,
				alertThreshold: params.alertThreshold?.toString(),
				alertType: params.alertType,
			})
			.where(
				and(eq(pickWatchlist.userId, userId), eq(pickWatchlist.pickId, pickId)),
			)
			.returning();
		return updated ?? null;
	}

	async getLiveDiversificationPicks() {
		return db
			.select({
				id: dailyPicks.id,
				category: dailyPicks.category,
				instrumentName: dailyPicks.instrumentName,
				sectorCategory: dailyPicks.sectorCategory,
				riskLevel: dailyPicks.riskLevel,
				timeHorizon: dailyPicks.timeHorizon,
				confidenceScore: dailyPicks.confidenceScore,
			})
			.from(dailyPicks)
			.where(eq(dailyPicks.status, "live"));
	}

	async getUserAlertHistory(userId: string, limit: number) {
		return db
			.select({
				alert: pickPriceAlerts,
				pick: dailyPicks,
			})
			.from(pickPriceAlerts)
			.innerJoin(dailyPicks, eq(pickPriceAlerts.pickId, dailyPicks.id))
			.where(eq(pickPriceAlerts.userId, userId))
			.orderBy(desc(pickPriceAlerts.createdAt))
			.limit(limit);
	}

	// ── Proposals & Portfolio Fit ──────────────────────────────────────────────

	async addPickToProposal(
		userId: string,
		params: { pickId: number; proposalId?: string; amount?: number; notes?: string },
	) {
		const pick = await this.getPickById(params.pickId);
		if (!pick) {
			return { ok: false as const, statusCode: 404, error: "Pick not found" };
		}

		let targetProposalId = params.proposalId;
		let proposalClientId: string | null = null;

		if (targetProposalId) {
			const [existingProposal] = await db
				.select()
				.from(investmentProposals)
				.where(eq(investmentProposals.id, targetProposalId));

			if (!existingProposal) {
				return { ok: false as const, statusCode: 404, error: "Proposal not found" };
			}

			if (
				existingProposal.agentId !== userId &&
				existingProposal.clientId !== userId
			) {
				return {
					ok: false as const,
					statusCode: 403,
					error: "You do not have access to this proposal",
				};
			}
			proposalClientId = existingProposal.clientId;
		} else {
			const existingDraft = await db
				.select()
				.from(investmentProposals)
				.where(
					and(
						eq(investmentProposals.agentId, userId),
						eq(investmentProposals.status, "pending"),
					),
				)
				.limit(1);

			if (existingDraft.length > 0) {
				targetProposalId = existingDraft[0].id;
				proposalClientId = existingDraft[0].clientId;
			} else {
				const newId = `PICK-${Date.now()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
				const [newProposal] = await db
					.insert(investmentProposals)
					.values({
						id: newId,
						clientId: userId,
						agentId: userId,
						proposalSource: "agent",
						title: "Pick of the Day Proposal",
						description: "Investment proposal based on recommended picks",
						recommendations: [],
						totalInvestmentAmount: "0",
						status: "pending",
					})
					.returning();
				targetProposalId = newProposal.id;
				proposalClientId = newProposal.clientId;
			}
		}

		// SEBI IA Reg 17 Hard Suitability Gate
		const targetClientId = proposalClientId || userId;
		if (targetClientId) {
			const [clientProfile] = await db
				.select()
				.from(riskProfiles)
				.where(eq(riskProfiles.userId, targetClientId))
				.orderBy(desc(riskProfiles.updatedAt))
				.limit(1);

			if (clientProfile) {
				const RISK_TIER_RANK: Record<string, number> = {
					conservative: 1,
					low: 1,
					moderate: 2,
					medium: 2,
					moderately_high: 3,
					aggressive: 4,
					high: 4,
					very_aggressive: 5,
					very_high: 5,
				};
				const clientRank = RISK_TIER_RANK[clientProfile.riskTolerance?.toLowerCase() ?? "moderate"] ?? 2;
				const pickRank = RISK_TIER_RANK[pick.riskLevel?.toLowerCase() ?? "medium"] ?? 2;

				if (pickRank > clientRank) {
					logger.warn(
						`🛑 [SuitabilityGate] Proposal addition blocked for client ${targetClientId}: pick ${pick.symbol || pick.instrumentName} risk (${pick.riskLevel}) exceeds client risk profile (${clientProfile.riskTolerance}).`,
						{ event: "SUITABILITY_BREACH_BLOCKED", pickId: params.pickId, clientId: targetClientId },
					);
					return {
						ok: false as const,
						statusCode: 403,
						error_code: "SUITABILITY_BREACH",
						message: `Suitability Breach: Pick risk level (${pick.riskLevel}) exceeds client assessed risk capacity (${clientProfile.riskTolerance}). Under SEBI Reg 17, higher-risk assets cannot be allocated without client re-profiling.`,
					};
				}
			}
		}

		const productType = getProductTypeFromCategory(pick.category);
		const productCode =
			pick.isin || pick.symbol || pick.instrumentId || pick.id.toString();

		const itemId = `ITEM-${Date.now()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

		const [proposalItem] = await db
			.insert(investmentProposalItems)
			.values({
				id: itemId,
				proposalId: targetProposalId,
				productType,
				productCode,
				productName: pick.instrumentName,
				category: pick.category,
				recommendedAmount: params.amount?.toString() || "10000",
				allocationPercentage: "0",
				selectionReason: pick.rationale,
				expectedOutcome: `Target: ${pick.targetPrice}, Stoploss: ${pick.stoplossPrice}`,
			})
			.returning();

		return {
			ok: true as const,
			statusCode: 200,
			proposalId: targetProposalId,
			item: proposalItem,
		};
	}

	async resolvePortfolioHoldings(params: {
		userId?: string;
		portfolioId?: string;
		directHoldings?: any[];
	}): Promise<any[]> {
		if (Array.isArray(params.directHoldings) && params.directHoldings.length > 0) {
			return params.directHoldings;
		}
		if (params.portfolioId) {
			if (!params.userId) return [];
			// IDOR protection: verify portfolio belongs to the authenticated user
			const [owned] = await db
				.select({ id: portfolios.id })
				.from(portfolios)
				.where(and(eq(portfolios.id, params.portfolioId), eq(portfolios.userId, params.userId)))
				.limit(1);
			if (!owned) return [];
			return db
				.select()
				.from(portfolioHoldings)
				.where(eq(portfolioHoldings.portfolioId, owned.id));
		}
		if (params.userId) {
			const [userPortfolio] = await db
				.select()
				.from(portfolios)
				.where(eq(portfolios.userId, params.userId))
				.limit(1);

			if (userPortfolio) {
				return db
					.select()
					.from(portfolioHoldings)
					.where(eq(portfolioHoldings.portfolioId, userPortfolio.id));
			}
		}
		return [];
	}

	// ── Stats & Verified Performance Track Record ──────────────────────────────

	async getEnhancedStats() {
		const cacheKey = "picks:enhanced_stats:v1";
		try {
			const { getSharedRedis } = await import("../../utils/redis-client");
			const redis = await getSharedRedis();
			if (redis) {
				const cached = await redis.get(cacheKey);
				if (cached) return JSON.parse(cached);
			}
		} catch { /* cache miss */ }

		const [overallResult, catResult, monthResult, confResult] = await Promise.all([
			readDb.execute(sql`
      SELECT
        COUNT(*) as total_picks,
        COUNT(*) FILTER (WHERE status = 'live') as live_picks,
        COUNT(*) FILTER (WHERE status IN ('target_hit','stoploss_hit','expired')) as completed_picks,
        COUNT(*) FILTER (WHERE status = 'target_hit') as target_hits,
        COUNT(*) FILTER (WHERE status = 'stoploss_hit') as stoploss_hits,
        COALESCE(AVG(return_pct::numeric) FILTER (WHERE status IN ('target_hit','stoploss_hit','expired')), 0) as avg_return,
        COALESCE(AVG(days_held) FILTER (WHERE status IN ('target_hit','stoploss_hit','expired')), 0) as avg_days_held
      FROM daily_picks
    `),
			readDb.execute(sql`
      SELECT
        category,
        COUNT(*) FILTER (WHERE status IN ('target_hit','stoploss_hit','expired')) as total,
        COUNT(*) FILTER (WHERE status = 'target_hit') as target_hits,
        COUNT(*) FILTER (WHERE status = 'stoploss_hit') as stoploss_hits,
        COALESCE(AVG(return_pct::numeric) FILTER (WHERE status IN ('target_hit','stoploss_hit','expired')), 0) as avg_return
      FROM daily_picks
      GROUP BY category
    `),
			readDb.execute(sql`
      SELECT
        SUBSTRING(reco_date, 1, 7) as month,
        COUNT(*) as picks,
        COUNT(*) FILTER (WHERE status = 'target_hit') as hits,
        COALESCE(AVG(return_pct::numeric), 0) as avg_return
      FROM daily_picks
      WHERE status IN ('target_hit','stoploss_hit','expired')
      GROUP BY SUBSTRING(reco_date, 1, 7)
      ORDER BY month
    `),
			readDb.execute(sql`
      SELECT
        (COALESCE(confidence_score, 70) / 10) * 10 as bucket,
        COUNT(*) as predictions,
        COUNT(*) FILTER (WHERE status = 'target_hit') as correct
      FROM daily_picks
      WHERE status IN ('target_hit','stoploss_hit','expired')
      GROUP BY bucket
      ORDER BY bucket
    `),
		]);

		const r = (overallResult as any).rows?.[0] || (overallResult as any)[0] || {};
		const completedCount = Number.parseInt(r.completed_picks || "0");
		const targetHitsCount = Number.parseInt(r.target_hits || "0");
		const hitRate = completedCount > 0 ? (targetHitsCount / completedCount) * 100 : 0;

		const categoryStats: Record<string, any> = {};
		for (const cr of (catResult as any).rows || catResult) {
			const total = Number.parseInt(cr.total || "0");
			const th = Number.parseInt(cr.target_hits || "0");
			categoryStats[cr.category] = {
				total,
				targetHits: th,
				stoplossHits: Number.parseInt(cr.stoploss_hits || "0"),
				avgReturn: Math.round(Number.parseFloat(cr.avg_return || "0") * 100) / 100,
				hitRate: total > 0 ? Math.round((th / total) * 100 * 100) / 100 : 0,
			};
		}

		const monthlyPerformance: Record<string, any> = {};
		for (const mr of (monthResult as any).rows || monthResult) {
			const picks = Number.parseInt(mr.picks || "0");
			monthlyPerformance[mr.month] = {
				picks,
				hitRate:
					picks > 0
						? Math.round((Number.parseInt(mr.hits || "0") / picks) * 100 * 100) / 100
						: 0,
				avgReturn: Math.round(Number.parseFloat(mr.avg_return || "0") * 100) / 100,
			};
		}

		const confidenceAccuracy: Record<number, { predictions: number; correct: number }> = {};
		for (const cr of (confResult as any).rows || confResult) {
			confidenceAccuracy[Number.parseInt(cr.bucket)] = {
				predictions: Number.parseInt(cr.predictions || "0"),
				correct: Number.parseInt(cr.correct || "0"),
			};
		}

		const payload = {
			overall: {
				totalPicks: Number.parseInt(r.total_picks || "0"),
				livePicks: Number.parseInt(r.live_picks || "0"),
				completedPicks: completedCount,
				targetHits: targetHitsCount,
				stoplossHits: Number.parseInt(r.stoploss_hits || "0"),
				hitRate: Math.round(hitRate * 100) / 100,
				avgReturn: Math.round(Number.parseFloat(r.avg_return || "0") * 100) / 100,
				avgDaysHeld: Math.round(Number.parseFloat(r.avg_days_held || "0")),
			},
			byCategory: categoryStats,
			monthlyTrend: monthlyPerformance,
			confidenceCalibration: confidenceAccuracy,
		};

		try {
			const { getSharedRedis } = await import("../../utils/redis-client");
			const redis = await getSharedRedis();
			if (redis) await redis.setEx(cacheKey, 300, JSON.stringify(payload));
		} catch { /* non-fatal */ }

		return payload;
	}

	async getPerformanceTrackRecord(params: {
		categoryFilter?: string;
		horizonFilter?: string;
	}) {
		const { categoryFilter, horizonFilter } = params;
		const cacheKey = `picks:track_record:${categoryFilter || "all"}:${horizonFilter || "all"}`;
		try {
			const { getSharedRedis } = await import("../../utils/redis-client");
			const redis = await getSharedRedis();
			if (redis) {
				const cached = await redis.get(cacheKey);
				if (cached) return JSON.parse(cached);
			}
		} catch { /* cache miss */ }

		// Run all 3 aggregations in parallel; compute profitFactor gains/losses directly in SQL
		const [overallResult, horizonResult, catResult] = await Promise.all([
			readDb.execute(sql`
			SELECT
				COUNT(*)::int AS total_picks,
				COUNT(*) FILTER (WHERE status = 'live')::int AS live_picks,
				COUNT(*) FILTER (WHERE status IN ('target_hit', 'stoploss_hit', 'expired'))::int AS completed_picks,
				COUNT(*) FILTER (WHERE status = 'target_hit')::int AS target_hits,
				COUNT(*) FILTER (WHERE status = 'stoploss_hit')::int AS stoploss_hits,
				COUNT(*) FILTER (WHERE status = 'expired')::int AS expired_count,
				COALESCE(AVG(return_pct::numeric) FILTER (WHERE status IN ('target_hit', 'stoploss_hit', 'expired')), 0)::numeric AS avg_return,
				COALESCE(AVG(return_pct::numeric) FILTER (WHERE status = 'target_hit'), 0)::numeric AS avg_win_return,
				COALESCE(AVG(return_pct::numeric) FILTER (WHERE status = 'stoploss_hit'), 0)::numeric AS avg_loss_return,
				COALESCE(MAX(return_pct::numeric) FILTER (WHERE status IN ('target_hit', 'stoploss_hit', 'expired')), 0)::numeric AS max_win,
				COALESCE(MIN(return_pct::numeric) FILTER (WHERE status IN ('target_hit', 'stoploss_hit', 'expired')), 0)::numeric AS max_loss,
				COALESCE(AVG(days_held) FILTER (WHERE status IN ('target_hit', 'stoploss_hit', 'expired')), 0)::numeric AS avg_days_held,
				COALESCE(SUM(return_pct::numeric) FILTER (WHERE status IN ('target_hit', 'stoploss_hit', 'expired') AND return_pct IS NOT NULL AND return_pct::numeric > 0), 0)::numeric AS sum_gains,
				COALESCE(SUM(ABS(return_pct::numeric)) FILTER (WHERE status IN ('target_hit', 'stoploss_hit', 'expired') AND return_pct IS NOT NULL AND return_pct::numeric < 0), 0)::numeric AS sum_losses
			FROM daily_picks
			WHERE (${categoryFilter ? sql`category = ${categoryFilter}` : sql`1=1`})
			  AND (${horizonFilter ? sql`time_horizon = ${horizonFilter}` : sql`1=1`})
		`),
			readDb.execute(sql`
			SELECT
				COALESCE(time_horizon, 'short_term') AS horizon,
				COUNT(*)::int AS total,
				COUNT(*) FILTER (WHERE status = 'target_hit')::int AS hits,
				COUNT(*) FILTER (WHERE status = 'stoploss_hit')::int AS stoplosses,
				COALESCE(AVG(return_pct::numeric) FILTER (WHERE status IN ('target_hit', 'stoploss_hit', 'expired')), 0)::numeric AS avg_return
			FROM daily_picks
			WHERE status IN ('target_hit', 'stoploss_hit', 'expired')
			GROUP BY COALESCE(time_horizon, 'short_term')
		`),
			readDb.execute(sql`
			SELECT
				category,
				COUNT(*)::int AS total,
				COUNT(*) FILTER (WHERE status = 'target_hit')::int AS hits,
				COUNT(*) FILTER (WHERE status = 'stoploss_hit')::int AS stoplosses,
				COALESCE(AVG(return_pct::numeric) FILTER (WHERE status IN ('target_hit', 'stoploss_hit', 'expired')), 0)::numeric AS avg_return
			FROM daily_picks
			WHERE status IN ('target_hit', 'stoploss_hit', 'expired')
			GROUP BY category
		`),
		]);

		const r = (overallResult as any).rows?.[0] || (overallResult as any)[0] || {};
		const totalPicks = Number(r.total_picks) || 0;
		const livePicks = Number(r.live_picks) || 0;
		const completedPicks = Number(r.completed_picks) || 0;
		const targetHits = Number(r.target_hits) || 0;
		const stoplossHits = Number(r.stoploss_hits) || 0;
		const expiredCount = Number(r.expired_count) || 0;
		const avgReturn = Math.round(Number(r.avg_return) * 100) / 100;
		const avgWinReturn = Math.round(Number(r.avg_win_return) * 100) / 100;
		const avgLossReturn = Math.round(Number(r.avg_loss_return) * 100) / 100;
		const maxWin = Math.round(Number(r.max_win) * 100) / 100;
		const maxLoss = Math.round(Number(r.max_loss) * 100) / 100;
		const avgDaysHeld = Math.round(Number(r.avg_days_held) * 10) / 10;
		const sumGains = Number(r.sum_gains) || 0;
		const sumLosses = Number(r.sum_losses) || 0;

		const winRatePct = completedPicks > 0 ? Math.round((targetHits / completedPicks) * 10000) / 100 : 0;
		const profitFactor =
			sumLosses > 0
				? Math.round((sumGains / sumLosses) * 100) / 100
				: sumGains > 0
					? 99.9
					: 0;

		const byTimeHorizon: Record<string, any> = {};
		for (const hr of (horizonResult as any).rows || horizonResult || []) {
			const tot = Number(hr.total) || 0;
			const h = Number(hr.hits) || 0;
			byTimeHorizon[hr.horizon] = {
				total: tot,
				hits: h,
				stoplosses: Number(hr.stoplosses) || 0,
				hitRate: tot > 0 ? Math.round((h / tot) * 10000) / 100 : 0,
				avgReturn: Math.round(Number(hr.avg_return) * 100) / 100,
			};
		}

		const byCategory: Record<string, any> = {};
		for (const cr of (catResult as any).rows || catResult || []) {
			const tot = Number(cr.total) || 0;
			const h = Number(cr.hits) || 0;
			byCategory[cr.category] = {
				total: tot,
				hits: h,
				stoplosses: Number(cr.stoplosses) || 0,
				hitRate: tot > 0 ? Math.round((h / tot) * 10000) / 100 : 0,
				avgReturn: Math.round(Number(cr.avg_return) * 100) / 100,
			};
		}

		const payload = {
			summary: {
				totalPicks,
				completedPicks,
				livePicks,
				targetHits,
				stoplossHits,
				expiredCount,
				winRatePct,
				profitFactor,
				avgReturnPct: avgReturn,
				avgWinReturnPct: avgWinReturn,
				avgLossReturnPct: avgLossReturn,
				maxWinPct: maxWin,
				maxLossPct: maxLoss,
				avgDaysHeld,
			},
			byTimeHorizon,
			byCategory,
		};

		try {
			const { getSharedRedis } = await import("../../utils/redis-client");
			const redis = await getSharedRedis();
			if (redis) await redis.setEx(cacheKey, 300, JSON.stringify(payload));
		} catch { /* non-fatal */ }

		return payload;
	}
}

export const pickOperationsService = new PickOperationsService();
