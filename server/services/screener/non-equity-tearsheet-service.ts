/**
 * @file non-equity-tearsheet-service.ts
 * @description Institutional Multi-Asset Tear-Sheet Service for Mutual Funds, Debt/Bonds,
 *              REITs/InvITs, and ETFs in FintekPro Screener.
 *
 * GCR v1.0 & FASP-AI v1.0 Compliance:
 * - Deterministic scoring & sensitivity math (same inputs -> identical outputs)
 * - Full explainability envelope (inputs_used, formula_applied, intermediate_steps)
 * - Decision Support Only: embeds SEBI FASP-AI v1.0 confidence scores & mandatory disclosures
 * - Graceful non-blocking fallbacks across DB tables and curated registries
 */

import { db } from "../../db";
import { logger } from "../../logger";
import { and, asc, desc, eq, getTableColumns, ne, or, sql } from "drizzle-orm";
import {
	mutualFunds,
	mutualFundMetrics,
	fundFinancialRatios,
	mfSchemeStockHoldings,
	mfNavHistory,
	governmentSecurities,
	corporateBonds,
	reits,
	invits,
	listedStocks,
	screenerPriceHistory,
} from "@shared/schema";
import {
	CURATED_BENCHMARK_BONDS,
	CURATED_REITS_INVITS,
	CURATED_TOP_ETFS,
	getModelPortfolioBadges,
} from "../screener-curated-data";

export const NON_EQUITY_TEARSHEET_VERSION = "FintekPro-MultiAsset-TearSheet-v1.0";

export type SupportedNonEquityType = "mutual_fund" | "bond" | "debt" | "reit_invit" | "etf";

export interface NonEquityTearSheet {
	engine_version: string;
	calculation_timestamp: string;
	instrumentType: SupportedNonEquityType;
	identifier: string;
	name: string;
	subTitle: string;
	issuerOrAmc: string | null;
	category: string | null;
	isin: string | null;
	riskLevel: string | null;
	modelPortfolios: string[];
	quantScore: {
		overall: number;
		label: string;
		breakdown: Array<{ label: string; score: number; weight: string }>;
	};
	mutualFundDetails?: {
		schemeCode: string;
		nav: number | null;
		returns1y: number | null;
		returns3y: number | null;
		returns5y: number | null;
		expenseRatio: number | null;
		aum: number | null;
		benchmarkIndex: string | null;
		alpha: number | null;
		beta: number | null;
		sharpeRatio: number | null;
		sortinoRatio: number | null;
		treynorRatio: number | null;
		maxDrawdown: number | null;
		standardDeviation: number | null;
		peRatio: number | null;
		pbRatio: number | null;
		portfolioTurnover: number | null;
		crisilRating: number | null;
		crisilPercentile: number | null;
		planType: string | null;
		optionType: string | null;
		minSipAmount: number | null;
		minLumpsumAmount: number | null;
		exitLoadPercent: number | null;
		exitLoadDays: number | null;
		topHoldings: Array<{
			stockSymbol: string;
			stockName: string | null;
			sector: string | null;
			holdingPercentage: number;
			holdingDate: string;
		}>;
		sectorAllocation: Array<{ sector: string; weightPct: number }>;
		categoryPeers: Array<{
			schemeCode: string;
			schemeName: string;
			returns1y: number | null;
			returns3y: number | null;
			expenseRatio: number | null;
			sharpeRatio: number | null;
			aum: number | null;
		}>;
		navHistory: Array<{ date: string; nav: number }>;
	};
	bondDetails?: {
		bondType: "govt" | "corporate";
		issuer: string;
		faceValue: number | null;
		couponRate: number | null;
		couponType: string | null;
		couponFrequency: string | null;
		issueDate: string | null;
		maturityDate: string | null;
		tenorYears: number | null;
		currentPrice: number | null;
		yieldToMaturity: number | null;
		yieldToCall: number | null;
		afterTaxEquivalentYield30Pct: number | null;
		creditRating: string | null;
		ratingAgency: string | null;
		outlookStatus: string | null;
		duration: number | null;
		modifiedDuration: number | null;
		convexity: number | null;
		minimumInvestment: number | null;
		taxStatus: string | null;
		taxBenefitSection: string | null;
		secured: boolean | null;
		collateralType: string | null;
		isCallable: boolean | null;
		isPuttable: boolean | null;
		liquidityScore: number | null;
		yieldSensitivity: Array<{
			shockBps: number;
			label: string;
			estimatedYield: number;
			priceChangePct: number;
			estimatedPrice: number;
		}>;
	};
	reitInvitDetails?: {
		trustType: "REIT" | "InvIT";
		symbol: string;
		sponsor: string | null;
		manager: string | null;
		trustee: string | null;
		sector: string | null;
		geography: string | null;
		totalAssets: number | null;
		occupancyRate: number | null;
		totalLeasableArea: number | null;
		concessionLife: number | null;
		currentPrice: number | null;
		nav: number | null;
		premiumToNav: number | null;
		weekHigh52: number | null;
		weekLow52: number | null;
		marketCap: number | null;
		distributionYield: number | null;
		dividendFrequency: string | null;
		lastDividend: number | null;
		returns1M: number | null;
		returns3M: number | null;
		returns6M: number | null;
		returns1Y: number | null;
		returns3Y: number | null;
		debtToEquity: number | null;
		interestCoverageRatio: number | null;
		cashFlowMetricLabel: string;
		cashFlowMetricValue: number | null;
		creditRating: string | null;
		ratingAgency: string | null;
		sebiAssetClass: string | null;
		amfiCapCategory: string | null;
		sebiCircularRef: string | null;
		aiSignal: string | null;
		aiTargetPrice: number | null;
		aiRationale: string | null;
	};
	etfDetails?: {
		symbol: string;
		exchange: string;
		currentPrice: number | null;
		previousClose: number | null;
		dayChangePercent: number | null;
		marketCap: number | null;
		returns1M: number | null;
		returns6M: number | null;
		returns1Y: number | null;
		returns3Y: number | null;
		fiftyTwoWeekHigh: number | null;
		fiftyTwoWeekLow: number | null;
		peRatio: number | null;
		dividendYield: number | null;
		priceHistory: Array<{ date: string; close: number }>;
	};
	advisoryGovernance: {
		decision_support_only: boolean;
		recommendation: string;
		confidence_score: number;
		factors_considered: string[];
		model_version: string;
		timestamp: string;
		human_advisor_suggested: boolean;
		disclaimer: string;
	};
	explainability: {
		inputs_used: Record<string, unknown>;
		formula_applied: Record<string, string>;
		intermediate_steps: string[];
	};
	warnings: string[];
}

function toNum(v: unknown): number | null {
	if (v == null || v === "") return null;
	const n = typeof v === "number" ? v : Number(v);
	return Number.isFinite(n) ? n : null;
}

function clamp(v: number, min = 0, max = 100): number {
	return Math.max(min, Math.min(max, Math.round(v)));
}

function buildGovernance(
	recommendation: string,
	confidence: number,
	factors: string[],
	disclaimer: string,
	timestamp: string,
) {
	const downgraded = confidence < 60;
	return {
		decision_support_only: true,
		recommendation: downgraded ? "REVIEW WITH ADVISOR" : recommendation,
		confidence_score: clamp(confidence, 20, 95),
		factors_considered: factors,
		model_version: NON_EQUITY_TEARSHEET_VERSION,
		timestamp,
		human_advisor_suggested: downgraded,
		disclaimer,
	};
}

/**
 * Generates an institutional multi-asset tear-sheet for non-equity screener instruments.
 *
 * @param rawId - Scheme code, ISIN, symbol, or UUID for the instrument
 * @param instrumentType - Asset class: mutual_fund | bond | debt | reit_invit | etf
 * @returns Structured NonEquityTearSheet with metrics, explainability, and SEBI governance metadata, or null if not found
 */
export async function getNonEquityTearSheet(
	rawId: string,
	instrumentType: SupportedNonEquityType,
): Promise<NonEquityTearSheet | null> {
	const id = rawId.trim();
	const now = new Date().toISOString();
	const warnings: string[] = [];

	if (instrumentType === "mutual_fund") {
		const [fund] = await db
			.select({
				...getTableColumns(mutualFunds),
				returns1y: sql<string | null>`COALESCE(${mutualFunds.returns1y}, ${mutualFundMetrics.return1y})`,
				returns3y: sql<string | null>`COALESCE(${mutualFunds.returns3y}, ${mutualFundMetrics.return3y})`,
				returns5y: sql<string | null>`COALESCE(${mutualFunds.returns5y}, ${mutualFundMetrics.return5y})`,
				expenseRatio: sql<string | null>`COALESCE(${mutualFunds.expenseRatio}, ${mutualFundMetrics.expenseRatio})`,
				aum: sql<string | null>`COALESCE(${mutualFunds.aum}, ${mutualFundMetrics.aum})`,
				alpha: sql<string | null>`COALESCE(${fundFinancialRatios.alpha}, ${mutualFundMetrics.alpha})`,
				beta: sql<string | null>`COALESCE(${fundFinancialRatios.beta}, ${mutualFundMetrics.beta})`,
				sharpeRatio: sql<string | null>`COALESCE(${fundFinancialRatios.sharpeRatio}, ${mutualFundMetrics.sharpeRatio})`,
				sortinoRatio: sql<string | null>`COALESCE(${fundFinancialRatios.sortinoRatio}, ${mutualFundMetrics.sortinoRatio})`,
				standardDeviation: sql<string | null>`COALESCE(${fundFinancialRatios.standardDeviation}, ${mutualFundMetrics.standardDeviation})`,
				treynorRatio: sql<string | null>`COALESCE(${fundFinancialRatios.treynorRatio}, ${mutualFundMetrics.treynorRatio})`,
				maxDrawdown: sql<string | null>`COALESCE(${fundFinancialRatios.maxDrawdown}, ${mutualFundMetrics.maxDrawdown})`,
				peRatio: sql<string | null>`COALESCE(${fundFinancialRatios.peRatio}, ${mutualFundMetrics.portfolioPeRatio})`,
				pbRatio: sql<string | null>`COALESCE(${fundFinancialRatios.pbRatio}, ${mutualFundMetrics.portfolioPbRatio})`,
				portfolioTurnover: sql<string | null>`COALESCE(${fundFinancialRatios.portfolioTurnover}, ${mutualFundMetrics.portfolioTurnover})`,
			})
			.from(mutualFunds)
			.leftJoin(fundFinancialRatios, eq(mutualFunds.schemeCode, fundFinancialRatios.schemeCode))
			.leftJoin(
				mutualFundMetrics,
				and(
					eq(mutualFunds.schemeCode, mutualFundMetrics.schemeCode),
					eq(
						mutualFundMetrics.fiscalYear,
						sql`(SELECT fiscal_year FROM mutual_fund_metrics m2 WHERE m2.scheme_code = ${mutualFunds.schemeCode} ORDER BY m2.fiscal_year DESC LIMIT 1)`,
					),
				),
			)
			.where(or(eq(mutualFunds.schemeCode, id), eq(mutualFunds.id, id)))
			.limit(1);

		if (!fund) return null;

		const lookupIsin = fund.isinGrowth || fund.isin || null;
		let topHoldings: NonEquityTearSheet["mutualFundDetails"] extends infer T
			? T extends { topHoldings: infer H }
				? H
				: never
			: never = [];
		let sectorAllocation: Array<{ sector: string; weightPct: number }> = [];
		let navHistory: Array<{ date: string; nav: number }> = [];
		let categoryPeers: Array<{
			schemeCode: string;
			schemeName: string;
			returns1y: number | null;
			returns3y: number | null;
			expenseRatio: number | null;
			sharpeRatio: number | null;
			aum: number | null;
		}> = [];

		const [holdingsRows, navRows, peerRows] = await Promise.all([
			lookupIsin
				? db
						.select({
							stockSymbol: mfSchemeStockHoldings.stockSymbol,
							stockName: mfSchemeStockHoldings.stockName,
							sector: mfSchemeStockHoldings.sector,
							holdingPercentage: mfSchemeStockHoldings.holdingPercentage,
							holdingDate: mfSchemeStockHoldings.holdingDate,
						})
						.from(mfSchemeStockHoldings)
						.where(eq(mfSchemeStockHoldings.mfIsin, lookupIsin))
						.orderBy(desc(mfSchemeStockHoldings.holdingDate), desc(mfSchemeStockHoldings.holdingPercentage))
						.limit(25)
						.catch(() => [])
				: Promise.resolve([]),
			db
				.select({ navDate: mfNavHistory.navDate, nav: mfNavHistory.nav })
				.from(mfNavHistory)
				.where(eq(mfNavHistory.schemeCode, fund.schemeCode))
				.orderBy(desc(mfNavHistory.navDate))
				.limit(90)
				.catch(() => []),
			fund.category
				? db
						.select({
							schemeCode: mutualFunds.schemeCode,
							schemeName: mutualFunds.schemeName,
							returns1y: mutualFunds.returns1y,
							returns3y: mutualFunds.returns3y,
							expenseRatio: mutualFunds.expenseRatio,
							aum: mutualFunds.aum,
							sharpeRatio: fundFinancialRatios.sharpeRatio,
						})
						.from(mutualFunds)
						.leftJoin(fundFinancialRatios, eq(mutualFunds.schemeCode, fundFinancialRatios.schemeCode))
						.where(and(eq(mutualFunds.category, fund.category), ne(mutualFunds.schemeCode, fund.schemeCode)))
						.orderBy(desc(mutualFunds.returns3y))
						.limit(5)
						.catch(() => [])
				: Promise.resolve([]),
		]);

		if (holdingsRows.length > 0) {
			const latestDate = String(holdingsRows[0].holdingDate);
			const latestHoldings = holdingsRows.filter((h) => String(h.holdingDate) === latestDate);
			topHoldings = latestHoldings.slice(0, 10).map((h) => ({
				stockSymbol: h.stockSymbol,
				stockName: h.stockName,
				sector: h.sector,
				holdingPercentage: Number(h.holdingPercentage),
				holdingDate: String(h.holdingDate),
			}));
			const sectorMap = new Map<string, number>();
			for (const h of latestHoldings) {
				const sec = h.sector || "Other";
				sectorMap.set(sec, (sectorMap.get(sec) || 0) + Number(h.holdingPercentage || 0));
			}
			sectorAllocation = Array.from(sectorMap.entries())
				.map(([sector, weightPct]) => ({ sector, weightPct: Number(weightPct.toFixed(2)) }))
				.sort((a, b) => b.weightPct - a.weightPct)
				.slice(0, 6);
		} else {
			warnings.push("Underlying stock look-through holdings unavailable for this scheme.");
		}

		navHistory = navRows
			.map((n) => ({ date: String(n.navDate), nav: Number(n.nav) }))
			.reverse();
		if (navHistory.length === 0) {
			warnings.push("Historical NAV series not materialized locally.");
		}

		categoryPeers = peerRows.map((p) => ({
			schemeCode: p.schemeCode,
			schemeName: p.schemeName,
			returns1y: toNum(p.returns1y),
			returns3y: toNum(p.returns3y),
			expenseRatio: toNum(p.expenseRatio),
			sharpeRatio: toNum(p.sharpeRatio),
			aum: toNum(p.aum),
		}));

		const ret3y = toNum(fund.returns3y);
		const sharpe = toNum(fund.sharpeRatio);
		const alpha = toNum(fund.alpha);
		const expRatio = toNum(fund.expenseRatio);

		const returnScore = clamp(ret3y != null ? 40 + ret3y * 2.5 : 50);
		const riskAdjScore = clamp(sharpe != null ? 35 + sharpe * 35 + (alpha != null ? alpha * 3 : 0) : 50);
		const costScore = clamp(expRatio != null ? 95 - expRatio * 28 : 65);
		const overall = clamp(returnScore * 0.35 + riskAdjScore * 0.45 + costScore * 0.2);

		const confidence = clamp(
			50 + (ret3y != null ? 15 : 0) + (sharpe != null ? 15 : 0) + (topHoldings.length > 0 ? 10 : 0),
		);
		const rec = overall >= 72 ? "BUY" : overall >= 52 ? "HOLD" : "UNDERWEIGHT";

		return {
			engine_version: NON_EQUITY_TEARSHEET_VERSION,
			calculation_timestamp: now,
			instrumentType: "mutual_fund",
			identifier: fund.schemeCode,
			name: fund.schemeName,
			subTitle: [fund.category, fund.planType?.toUpperCase(), fund.optionType?.toUpperCase()]
				.filter(Boolean)
				.join(" · "),
			issuerOrAmc: fund.fundHouse,
			category: fund.category,
			isin: lookupIsin,
			riskLevel: fund.riskLevel,
			modelPortfolios: getModelPortfolioBadges(fund.schemeName),
			quantScore: {
				overall,
				label: rec,
				breakdown: [
					{ label: "Risk-Adjusted (Sharpe & Alpha)", score: riskAdjScore, weight: "45%" },
					{ label: "3Y Trailing Performance", score: returnScore, weight: "35%" },
					{ label: "Cost Efficiency (TER)", score: costScore, weight: "20%" },
				],
			},
			mutualFundDetails: {
				schemeCode: fund.schemeCode,
				nav: toNum(fund.nav),
				returns1y: toNum(fund.returns1y),
				returns3y: ret3y,
				returns5y: toNum(fund.returns5y),
				expenseRatio: expRatio,
				aum: toNum(fund.aum),
				benchmarkIndex: fund.benchmarkIndex,
				alpha,
				beta: toNum(fund.beta),
				sharpeRatio: sharpe,
				sortinoRatio: toNum(fund.sortinoRatio),
				treynorRatio: toNum(fund.treynorRatio),
				maxDrawdown: toNum(fund.maxDrawdown),
				standardDeviation: toNum(fund.standardDeviation),
				peRatio: toNum(fund.peRatio),
				pbRatio: toNum(fund.pbRatio),
				portfolioTurnover: toNum(fund.portfolioTurnover),
				crisilRating: toNum(fund.crisilRating),
				crisilPercentile: toNum(fund.crisilPercentile),
				planType: fund.planType,
				optionType: fund.optionType,
				minSipAmount: toNum(fund.minSipAmount),
				minLumpsumAmount: toNum(fund.minLumpsumAmount),
				exitLoadPercent: toNum(fund.exitLoadPercent),
				exitLoadDays: toNum(fund.exitLoadDays),
				topHoldings,
				sectorAllocation,
				categoryPeers,
				navHistory,
			},
			advisoryGovernance: buildGovernance(
				rec,
				confidence,
				["Trailing 3Y CAGR", "Sharpe Ratio & Alpha", "Expense Ratio", "Category Peers"],
				"Mutual Fund investments are subject to market risks. Read all scheme-related documents carefully before investing. SEBI FASP-AI v1.0 analytical support only.",
				now,
			),
			explainability: {
				inputs_used: { returns3y: ret3y, sharpeRatio: sharpe, alpha, expenseRatio: expRatio },
				formula_applied: {
					compositeScore: "0.45 * RiskAdjustedScore + 0.35 * TrailingReturnScore + 0.20 * ExpenseEfficiencyScore",
				},
				intermediate_steps: [
					`Return Score: ${returnScore}/100 (3Y=${ret3y ?? "N/A"}%)`,
					`Risk-Adjusted Score: ${riskAdjScore}/100 (Sharpe=${sharpe ?? "N/A"}, Alpha=${alpha ?? "N/A"})`,
					`Expense Score: ${costScore}/100 (TER=${expRatio ?? "N/A"}%)`,
				],
			},
			warnings,
		};
	}

	if (instrumentType === "bond" || instrumentType === "debt") {
		const [govt] = await db
			.select()
			.from(governmentSecurities)
			.where(or(eq(governmentSecurities.isin, id), eq(governmentSecurities.id, id)))
			.limit(1);
		const [corp] = govt
			? [null]
			: await db
					.select()
					.from(corporateBonds)
					.where(or(eq(corporateBonds.isin, id), eq(corporateBonds.id, id)))
					.limit(1);
		const curated =
			govt || corp
				? null
				: CURATED_BENCHMARK_BONDS.find(
						(b) => b.isin?.toUpperCase() === id.toUpperCase() || b.id === id,
				  ) || null;

		const raw: any = govt || corp || curated;
		if (!raw) return null;

		const isGovt = Boolean(govt) || raw.bondType === "govt";
		const name = raw.bondName || raw.securityName || raw.name || raw.isin;
		const ytm = toNum(raw.yieldToMaturity);
		const coupon = toNum(raw.couponRate);
		const currentPrice = toNum(raw.currentPrice) ?? toNum(raw.faceValue) ?? 1000;
		const faceVal = toNum(raw.faceValue) ?? (isGovt ? 100 : 1000);
		const tenorYears = toNum(raw.tenorYears);
		const modDur = toNum(raw.modifiedDuration) ?? toNum(raw.duration) ?? (tenorYears ? Number((tenorYears * 0.78).toFixed(2)) : 3.5);
		const convexity = toNum(raw.convexity) ?? Number((modDur * modDur * 0.55).toFixed(2));
		const taxStatus = String(raw.taxStatus || "taxable");
		const afterTaxEq =
			ytm != null
				? taxStatus === "taxfree"
					? Number((ytm / 0.7).toFixed(2))
					: Number((ytm * 0.7).toFixed(2))
				: null;

		const rating = String(raw.creditRating || (isGovt ? "SOVEREIGN" : "AA"));
		const shocks = [-100, -50, 0, 50, 100];
		const yieldSensitivity = shocks.map((bps) => {
			const dy = bps / 10000;
			const pctMove = (-modDur * dy + 0.5 * convexity * dy * dy) * 100;
			return {
				shockBps: bps,
				label: bps === 0 ? "Base Case (0 bps)" : `${bps > 0 ? "+" : ""}${bps} bps`,
				estimatedYield: ytm != null ? Number((ytm + bps / 100).toFixed(2)) : bps / 100,
				priceChangePct: Number(pctMove.toFixed(2)),
				estimatedPrice: Number((currentPrice * (1 + pctMove / 100)).toFixed(2)),
			};
		});

		const creditScore = rating.includes("AAA") || rating.includes("SOV")
			? 95
			: rating.startsWith("AA")
				? 84
				: rating.startsWith("A")
					? 72
					: 58;
		const yieldScore = clamp(ytm != null ? 45 + (ytm - 6) * 10 : 60);
		const liquidityScore = clamp(toNum(raw.liquidityScore) ?? (isGovt ? 85 : 62));
		const overall = clamp(creditScore * 0.45 + yieldScore * 0.35 + liquidityScore * 0.2);
		const rec = overall >= 76 ? "ACCUMULATE" : overall >= 58 ? "HOLD" : "SELECTIVE";

		return {
			engine_version: NON_EQUITY_TEARSHEET_VERSION,
			calculation_timestamp: now,
			instrumentType,
			identifier: raw.isin || raw.id,
			name,
			subTitle: `${isGovt ? "Sovereign / G-Sec" : "Corporate Debt"} · Rating ${rating}`,
			issuerOrAmc: raw.issuer || null,
			category: isGovt ? "G-Sec / SDL" : raw.bondType || "Corporate Bond",
			isin: raw.isin || null,
			riskLevel: rating.includes("AAA") || isGovt ? "Low" : "Moderate",
			modelPortfolios: getModelPortfolioBadges(raw.isin || name),
			quantScore: {
				overall,
				label: rec,
				breakdown: [
					{ label: "Credit Safety", score: creditScore, weight: "45%" },
					{ label: "YTM Spread Attractiveness", score: yieldScore, weight: "35%" },
					{ label: "Secondary Liquidity", score: liquidityScore, weight: "20%" },
				],
			},
			bondDetails: {
				bondType: isGovt ? "govt" : "corporate",
				issuer: raw.issuer || "Issuer",
				faceValue: faceVal,
				couponRate: coupon,
				couponType: raw.couponType || "Fixed",
				couponFrequency: raw.couponFrequency || "Annual",
				issueDate: raw.issueDate ? String(raw.issueDate) : null,
				maturityDate: raw.maturityDate ? String(raw.maturityDate) : null,
				tenorYears,
				currentPrice,
				yieldToMaturity: ytm,
				yieldToCall: toNum(raw.yieldToCall),
				afterTaxEquivalentYield30Pct: afterTaxEq,
				creditRating: rating,
				ratingAgency: raw.ratingAgency || null,
				outlookStatus: raw.outlookStatus || null,
				duration: toNum(raw.duration),
				modifiedDuration: modDur,
				convexity,
				minimumInvestment: toNum(raw.minimumInvestment),
				taxStatus,
				taxBenefitSection: raw.taxBenefitSection || null,
				secured: raw.secured ?? (isGovt ? true : null),
				collateralType: raw.collateralType || null,
				isCallable: raw.isCallable ?? false,
				isPuttable: raw.isPuttable ?? false,
				liquidityScore,
				yieldSensitivity,
			},
			advisoryGovernance: buildGovernance(
				rec,
				isGovt ? 85 : 74,
				["Credit Rating", "Yield to Maturity (YTM)", "Modified Duration", "Tax Status"],
				"Fixed Income securities carry interest rate, duration, and credit risks. Tax-equivalent figures assume 30% marginal bracket and are illustrative only.",
				now,
			),
			explainability: {
				inputs_used: { ytm, coupon, creditRating: rating, modifiedDuration: modDur, convexity },
				formula_applied: {
					priceSensitivity: "ΔP/P ≈ -ModifiedDuration × Δy + 0.5 × Convexity × (Δy)²",
					compositeScore: "0.45 * CreditSafety + 0.35 * YieldAttractiveness + 0.20 * Liquidity",
				},
				intermediate_steps: [
					`Modified Duration used: ${modDur} yrs (Convexity: ${convexity})`,
					`Credit Safety score: ${creditScore}/100 for rating ${rating}`,
				],
			},
			warnings,
		};
	}

	if (instrumentType === "reit_invit") {
		const [reit] = await db
			.select()
			.from(reits)
			.where(or(eq(reits.id, id), eq(reits.symbol, id.toUpperCase())))
			.limit(1);
		const [invit] = reit
			? [null]
			: await db
					.select()
					.from(invits)
					.where(or(eq(invits.id, id), eq(invits.symbol, id.toUpperCase())))
					.limit(1);
		const curated =
			reit || invit
				? null
				: CURATED_REITS_INVITS.find(
						(c) => c.symbol.toUpperCase() === id.toUpperCase() || c.id === id,
				  ) || null;

		const raw: any = reit || invit || curated;
		if (!raw) return null;

		const trustType: "REIT" | "InvIT" = invit || raw.trustType === "InvIT" ? "InvIT" : "REIT";
		const distYield = toNum(raw.distributionYield);
		const premDisc = toNum(raw.premiumToNav);
		const dte = toNum(raw.debtToEquity);
		const icr = toNum(raw.interestCoverageRatio);

		const yieldScore = clamp(distYield != null ? 30 + distYield * 7.5 : 55);
		const navScore = clamp(premDisc != null ? 70 - premDisc * 1.8 : 60);
		const balanceScore = clamp((dte != null ? 90 - dte * 40 : 65) * 0.5 + (icr != null ? Math.min(95, icr * 18) : 60) * 0.5);
		const overall = clamp(yieldScore * 0.4 + navScore * 0.3 + balanceScore * 0.3);
		const rec = overall >= 72 ? "BUY" : overall >= 52 ? "HOLD" : "MONITOR";

		return {
			engine_version: NON_EQUITY_TEARSHEET_VERSION,
			calculation_timestamp: now,
			instrumentType: "reit_invit",
			identifier: raw.symbol || raw.id,
			name: raw.name,
			subTitle: `${trustType} · ${raw.sector || "Real Assets"}`,
			issuerOrAmc: raw.sponsor || raw.manager || null,
			category: trustType,
			isin: raw.isinCode || raw.isin || null,
			riskLevel: raw.riskLevel || "moderate",
			modelPortfolios: getModelPortfolioBadges(raw.symbol || raw.name),
			quantScore: {
				overall,
				label: rec,
				breakdown: [
					{ label: "Distribution Yield Attractiveness", score: yieldScore, weight: "40%" },
					{ label: "NAV Premium / Discount Value", score: navScore, weight: "30%" },
					{ label: "Leverage & Interest Coverage", score: balanceScore, weight: "30%" },
				],
			},
			reitInvitDetails: {
				trustType,
				symbol: raw.symbol || id.toUpperCase(),
				sponsor: raw.sponsor || null,
				manager: raw.manager || null,
				trustee: raw.trustee || null,
				sector: raw.sector || null,
				geography: raw.geography || null,
				totalAssets: toNum(raw.totalProperties ?? raw.totalAssets),
				occupancyRate: toNum(raw.occupancyRate),
				totalLeasableArea: toNum(raw.totalLeasableArea),
				concessionLife: toNum(raw.concessionLife),
				currentPrice: toNum(raw.currentPrice),
				nav: toNum(raw.nav),
				premiumToNav: premDisc,
				weekHigh52: toNum(raw.weekHigh52),
				weekLow52: toNum(raw.weekLow52),
				marketCap: toNum(raw.marketCap),
				distributionYield: distYield,
				dividendFrequency: raw.dividendFrequency || "quarterly",
				lastDividend: toNum(raw.lastDividend),
				returns1M: toNum(raw.returns1M),
				returns3M: toNum(raw.returns3M),
				returns6M: toNum(raw.returns6M),
				returns1Y: toNum(raw.returns1Y),
				returns3Y: toNum(raw.returns3Y),
				debtToEquity: dte,
				interestCoverageRatio: icr,
				cashFlowMetricLabel: trustType === "REIT" ? "Funds From Operations (FFO)" : "Cash Flow From Operations",
				cashFlowMetricValue: toNum(raw.fundsFromOperations ?? raw.cashFlowFromOperations ?? raw.ebitda),
				creditRating: raw.creditRating || null,
				ratingAgency: raw.ratingAgency || null,
				sebiAssetClass: raw.sebiAssetClass || "equity",
				amfiCapCategory: raw.amfiCapCategory || null,
				sebiCircularRef: raw.sebiCircularRef || null,
				aiSignal: raw.aiSignal ? String(raw.aiSignal).toUpperCase() : rec,
				aiTargetPrice: toNum(raw.aiTargetPrice),
				aiRationale: raw.aiRationale || null,
			},
			advisoryGovernance: buildGovernance(
				rec,
				76,
				["Distribution Yield %", "Price vs NAV", "Leverage (D/E & ICR)", "Occupancy / Concession Life"],
				"REIT & InvIT distributions depend on occupancy, toll/tariff realizations, SPV cash flows, and interest rate cycles. Not guaranteed returns.",
				now,
			),
			explainability: {
				inputs_used: { distributionYield: distYield, premiumToNav: premDisc, debtToEquity: dte, icr },
				formula_applied: {
					compositeScore: "0.40 * YieldScore + 0.30 * NAVValuationScore + 0.30 * BalanceSheetScore",
				},
				intermediate_steps: [
					`Yield Score: ${yieldScore}/100 (Dist Yield=${distYield ?? "N/A"}%)`,
					`NAV Valuation Score: ${navScore}/100 (Prem/Disc=${premDisc ?? "N/A"}%)`,
				],
			},
			warnings,
		};
	}

	if (instrumentType === "etf") {
		const sym = id.toUpperCase();
		const [dbEtf] = await db.select().from(listedStocks).where(eq(listedStocks.symbol, sym)).limit(1);
		const curated = dbEtf ? null : CURATED_TOP_ETFS.find((e) => e.symbol.toUpperCase() === sym) || null;
		const raw: any = dbEtf || curated;
		if (!raw) return null;

		const priceRows = await db
			.select({ date: screenerPriceHistory.date, close: screenerPriceHistory.close })
			.from(screenerPriceHistory)
			.where(eq(screenerPriceHistory.symbol, sym))
			.orderBy(desc(screenerPriceHistory.date))
			.limit(90)
			.catch(() => []);

		const ret1y = toNum(raw.returns1Y);
		const ret3y = toNum(raw.returns3Y);
		const trendScore = clamp(ret1y != null ? 50 + ret1y * 1.5 : 55);
		const longScore = clamp(ret3y != null ? 45 + ret3y * 2 : 55);
		const overall = clamp(trendScore * 0.5 + longScore * 0.5);
		const rec = overall >= 68 ? "ACCUMULATE" : "HOLD";

		return {
			engine_version: NON_EQUITY_TEARSHEET_VERSION,
			calculation_timestamp: now,
			instrumentType: "etf",
			identifier: sym,
			name: raw.companyName || raw.name || sym,
			subTitle: `Exchange Traded Fund · ${raw.exchange || "NSE"}`,
			issuerOrAmc: raw.sector || "Index / Commodity ETF",
			category: raw.broadSector || raw.sector || "ETF",
			isin: raw.isin || null,
			riskLevel: "Moderate",
			modelPortfolios: getModelPortfolioBadges(sym),
			quantScore: {
				overall,
				label: rec,
				breakdown: [
					{ label: "1Y Momentum & Tracking", score: trendScore, weight: "50%" },
					{ label: "3Y Compounding Efficiency", score: longScore, weight: "50%" },
				],
			},
			etfDetails: {
				symbol: sym,
				exchange: raw.exchange || "NSE",
				currentPrice: toNum(raw.currentPrice),
				previousClose: toNum(raw.previousClose),
				dayChangePercent: toNum(raw.dayChangePercent),
				marketCap: toNum(raw.marketCapValue ?? raw.marketCap),
				returns1M: toNum(raw.returns1M),
				returns6M: toNum(raw.returns6M),
				returns1Y: ret1y,
				returns3Y: ret3y,
				fiftyTwoWeekHigh: toNum(raw.fiftyTwoWeekHigh),
				fiftyTwoWeekLow: toNum(raw.fiftyTwoWeekLow),
				peRatio: toNum(raw.peRatio),
				dividendYield: toNum(raw.dividendYield),
				priceHistory: priceRows.map((p) => ({ date: String(p.date), close: Number(p.close) })).reverse(),
			},
			advisoryGovernance: buildGovernance(
				rec,
				72,
				["Trailing ETF Returns", "Exchange Liquidity & Market Cap", "Price Position"],
				"ETFs track underlying indices or commodities and are subject to market risk and tracking error.",
				now,
			),
			explainability: {
				inputs_used: { returns1Y: ret1y, returns3Y: ret3y },
				formula_applied: { compositeScore: "0.50 * ShortTermTrend + 0.50 * MediumTermCompounding" },
				intermediate_steps: [`Trend=${trendScore}/100, Compounding=${longScore}/100`],
			},
			warnings,
		};
	}

	return null;
}
