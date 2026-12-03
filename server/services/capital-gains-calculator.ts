/**
 * @file capital-gains-calculator.ts
 * @description Capital gains tax computation service for Indian tax regime.
 *   Computes unrealized/realized STCG+LTCG, applies LTCG exemption (₹1.25L),
 *   and generates quarterly advance tax reminders.
 *
 * UPGRADE (Audit #1): Removed @ts-nocheck. holdingsBreakdown is now explicitly
 * typed via HoldingBreakdownItem to prevent silent type drift.
 */
import { db } from "../db";
import {
	portfolioHoldings,
	capitalGainsTaxReminders,
	portfolios,
	mfOrders,
	holdingLotsV2,
} from "@shared/schema";
import { eq, and, sql, inArray, gte, lte } from "drizzle-orm";
import type { InsertCapitalGainsTaxReminder } from "@shared/schema";
import { exitLoadService } from "./exit-load-service";
import { getTaxRatesForAsset, CESS_RATE, type TaxAssetClass } from "./tax-regime-config";
import { logger } from "../logger";
import { Decimal, FinancialMath } from "../core/finance/math-engine";

export const CAPITAL_GAINS_ENGINE_VERSION = "2.0.0-DECIMAL";

/** Helper to safely parse numeric strings/numbers to Decimal (fallback 0 on non-finite) */
function toDecSafe(value: unknown, fallback = 0): Decimal {
	if (value instanceof Decimal) return value.isFinite() ? value : new Decimal(fallback);
	if (typeof value === "number") {
		return Number.isFinite(value) ? FinancialMath.d(value) : new Decimal(fallback);
	}
	if (typeof value === "string") {
		const trimmed = value.trim();
		if (!trimmed) return new Decimal(fallback);
		try {
			const d = new Decimal(trimmed);
			return d.isFinite() ? d : new Decimal(fallback);
		} catch {
			return new Decimal(fallback);
		}
	}
	return new Decimal(fallback);
}

/** Round Decimal money value to 2 decimal places using Banker's Rounding */
function roundMoney(value: Decimal): number {
	return value.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN).toNumber();
}

/** Typed row for the holdings breakdown array */
interface HoldingBreakdownItem {
	symbol: string;
	quantity: number;
	avgPrice: number;
	currentPrice: number;
	priceSource: "market" | "estimate";
	holdingPeriodDays: number;
	type: "STCG" | "LTCG";
	unrealizedGain: number;
	unrealizedTax: number;
}

interface CapitalGainsBreakdown {
	stcgAmount: number;
	ltcgAmount: number;
	stcgTax: number;
	ltcgTax: number;
	totalTaxLiability: number;
	engine_version?: string;
	calculation_timestamp?: string;
	holdings: {
		symbol: string;
		quantity: number;
		avgPrice: number;
		currentPrice: number;
		priceSource: "market" | "estimate";
		holdingPeriodDays: number;
		type: "STCG" | "LTCG";
		unrealizedGain: number;
		unrealizedTax: number;
	}[];
}

interface RealizedGainsBreakdown {
	stcgAmount: number;
	ltcgAmount: number;
	stcgTax: number;
	ltcgTax: number;
	totalTaxLiability: number;
	engine_version?: string;
	calculation_timestamp?: string;
	trades: {
		orderId: string;
		schemeName: string;
		isin?: string;
		saleDate: string;
		type: "STCG" | "LTCG";
		realizedGain: number;
		taxableGain: number;
		estimatedTax: number;
	}[];
}

interface CombinedGainsBreakdown {
	unrealized: CapitalGainsBreakdown;
	realized: RealizedGainsBreakdown;
	combined: {
		stcgAmount: number;
		ltcgAmount: number;
		stcgTax: number;
		ltcgTax: number;
		totalTaxLiability: number;
	};
	fiscalYear: string;
	engine_version?: string;
	calculation_timestamp?: string;
}

interface QuarterlyReminderData {
	quarter: string;
	dueDate: string;
	estimatedSTCG: number;
	estimatedLTCG: number;
	totalTaxLiability: number;
	cumulativePercentage: number;
}

export class CapitalGainsCalculatorService {
	private readonly QUARTERLY_SCHEDULE = [
		{ quarter: "Q1", dueDate: "06-15", percentage: 0.15 },
		{ quarter: "Q2", dueDate: "09-15", percentage: 0.45 },
		{ quarter: "Q3", dueDate: "12-15", percentage: 0.75 },
		{ quarter: "Q4", dueDate: "03-15", percentage: 1.0 },
	];

	async getTaxRates(
		assetClass: TaxAssetClass = "equity",
		transactionDate: Date = new Date(),
	): Promise<{ stcgRate: number; ltcgRate: number; thresholdDays: number }> {
		const rates = getTaxRatesForAsset(assetClass, transactionDate);
		return {
			stcgRate: rates.stcg,
			ltcgRate: rates.ltcg,
			thresholdDays: rates.ltcgThresholdDays,
		};
	}

	async calculatePortfolioGains(
		userId: string,
	): Promise<CapitalGainsBreakdown> {
		try {
			// Get all portfolios for the user
			const userPortfolios = await db
				.select()
				.from(portfolios)
				.where(eq(portfolios.userId, userId));

			if (userPortfolios.length === 0) {
				return {
					stcgAmount: 0,
					ltcgAmount: 0,
					stcgTax: 0,
					ltcgTax: 0,
					totalTaxLiability: 0,
					holdings: [],
				};
			}

			// Get all holdings for user's portfolios
			const allHoldings = await Promise.all(
				userPortfolios.map((portfolio) =>
					db
						.select()
						.from(portfolioHoldings)
						.where(eq(portfolioHoldings.portfolioId, portfolio.id)),
				),
			);

			const flattenedHoldings = allHoldings.flat();

			if (flattenedHoldings.length === 0) {
				return {
					stcgAmount: 0,
					ltcgAmount: 0,
					stcgTax: 0,
					ltcgTax: 0,
					totalTaxLiability: 0,
					holdings: [],
				};
			}

			const { stcgRate, ltcgRate, thresholdDays } = await this.getTaxRates();

			// Tier-1 Institutional FIFO Source: load open tax lots from `holding_lots_v2`
			// so corporate actions (bonus/split/demerger COA & preserved dates) govern CGT per tax lot.
			const lotsByPortfolioIsin = new Map<string, any[]>();
			const lotsByHoldingId = new Map<string, any[]>();
			const portfolioIds = userPortfolios.map((p) => p.id).filter(Boolean);
			if (holdingLotsV2 && portfolioIds.length > 0) {
				try {
					const lotRows = await db
						.select()
						.from(holdingLotsV2)
						.where(
							and(
								inArray(holdingLotsV2.portfolioId, portfolioIds),
								inArray(holdingLotsV2.status, ["active", "partial", "partially_sold"]),
							),
						);
					for (const lot of lotRows) {
						const rem = Number.parseFloat(String(lot.remainingUnits ?? lot.units ?? "0"));
						if (!Number.isFinite(rem) || rem <= 0) continue;
						const pKey = `${lot.portfolioId}::${String(lot.isin || "").trim().toUpperCase()}`;
						const arr = lotsByPortfolioIsin.get(pKey) || [];
						arr.push(lot);
						lotsByPortfolioIsin.set(pKey, arr);
						if (lot.holdingId) {
							const hArr = lotsByHoldingId.get(String(lot.holdingId)) || [];
							hArr.push(lot);
							lotsByHoldingId.set(String(lot.holdingId), hArr);
						}
					}
				} catch {
					// Fall back cleanly to portfolio_holdings summary if lot table is unavailable
				}
			}

			let totalSTCG = new Decimal(0);
			let totalLTCG = new Decimal(0);
			const stcgRateDec = FinancialMath.d(stcgRate);
			const ltcgRateDec = FinancialMath.d(ltcgRate);
			const holdingsBreakdown: HoldingBreakdownItem[] = [];

			for (const holding of flattenedHoldings) {
				const quantityDec = toDecSafe(holding.quantity?.toString() || "0");
				const avgPriceDec = toDecSafe(holding.avgPrice?.toString() || "0");
				const quantity = quantityDec.toNumber();
				const avgPrice = avgPriceDec.toNumber();

				// Schema stores current value as 'currentValue' (not 'currentPrice')
				const dbCurrentPriceDec =
					(holding as any).currentPrice != null
						? toDecSafe((holding as any).currentPrice)
						: holding.currentValue != null
							? toDecSafe(holding.currentValue.toString()).dividedBy(
									Decimal.max(quantityDec, 1),
								)
							: null;
				const hasMarketPrice =
					dbCurrentPriceDec !== null && dbCurrentPriceDec.gt(0);
				const currentPriceDec = hasMarketPrice ? dbCurrentPriceDec : avgPriceDec;
				const currentPrice = currentPriceDec.toNumber();
				const priceSource: "market" | "estimate" = hasMarketPrice
					? "market"
					: "estimate";

				const isinKey = `${holding.portfolioId}::${String(holding.isin || "").trim().toUpperCase()}`;
				const matchedLots =
					lotsByHoldingId.get(String(holding.id)) ||
					(holding.isin ? lotsByPortfolioIsin.get(isinKey) : undefined) ||
					[];

				if (matchedLots.length > 0) {
					let lotQtySum = new Decimal(0);
					let lotCostSum = new Decimal(0);
					let weightedDaysSum = new Decimal(0);
					let holdingUnrealizedGain = new Decimal(0);
					let holdingUnrealizedTax = new Decimal(0);
					let stcgGainForHolding = new Decimal(0);
					let ltcgGainForHolding = new Decimal(0);

					for (const lot of matchedLots) {
						const lQty = toDecSafe(lot.remainingUnits ?? lot.units ?? "0");
						if (!lQty.isFinite() || lQty.lte(0)) continue;
						const lCost = toDecSafe(lot.costPerUnit ?? avgPrice ?? "0");
						const lPurchaseDate = lot.purchaseDate
							? new Date(lot.purchaseDate)
							: new Date();
						const lDays = Math.floor(
							(Date.now() - lPurchaseDate.getTime()) / (1000 * 60 * 60 * 24),
						);
						const lIsStcg = lDays <= thresholdDays;
						const lGain = hasMarketPrice
							? currentPriceDec.minus(lCost).times(lQty)
							: new Decimal(0);
						const lTax =
							hasMarketPrice && lGain.gt(0)
								? lGain.times(lIsStcg ? stcgRateDec : ltcgRateDec)
								: new Decimal(0);

						lotQtySum = lotQtySum.plus(lQty);
						lotCostSum = lotCostSum.plus(lCost.times(lQty));
						weightedDaysSum = weightedDaysSum.plus(lQty.times(lDays));
						holdingUnrealizedGain = holdingUnrealizedGain.plus(lGain);
						holdingUnrealizedTax = holdingUnrealizedTax.plus(lTax);

						if (hasMarketPrice && lGain.gt(0)) {
							if (lIsStcg) {
								stcgGainForHolding = stcgGainForHolding.plus(lGain);
								totalSTCG = totalSTCG.plus(lGain);
							} else {
								ltcgGainForHolding = ltcgGainForHolding.plus(lGain);
								totalLTCG = totalLTCG.plus(lGain);
							}
						}
					}

					const effectiveQty = lotQtySum.gt(0) ? lotQtySum.toNumber() : quantity;
					const effectiveAvgPrice = lotQtySum.gt(0)
						? lotCostSum
								.dividedBy(lotQtySum)
								.toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN)
								.toNumber()
						: avgPrice;
					const effectiveDays = lotQtySum.gt(0)
						? weightedDaysSum
								.dividedBy(lotQtySum)
								.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN)
								.toNumber()
						: 0;

					holdingsBreakdown.push({
						symbol: holding.symbol ?? "",
						quantity: effectiveQty,
						avgPrice: effectiveAvgPrice,
						currentPrice,
						priceSource,
						holdingPeriodDays: effectiveDays,
						type:
							stcgGainForHolding.gte(ltcgGainForHolding) &&
							effectiveDays <= thresholdDays
								? "STCG"
								: "LTCG",
						unrealizedGain: roundMoney(holdingUnrealizedGain),
						unrealizedTax: roundMoney(holdingUnrealizedTax),
					});
					continue;
				}

				const unrealizedGainDec = hasMarketPrice
					? currentPriceDec.minus(avgPriceDec).times(quantityDec)
					: new Decimal(0);

				const purchaseDate = holding.purchaseDate
					? new Date(holding.purchaseDate)
					: holding.updatedAt
						? new Date(holding.updatedAt)
						: new Date();
				const holdingPeriodDays = Math.floor(
					(Date.now() - purchaseDate.getTime()) / (1000 * 60 * 60 * 24),
				);

				const isSTCG = holdingPeriodDays <= thresholdDays;
				const taxRateDec = isSTCG ? stcgRateDec : ltcgRateDec;
				const unrealizedTaxDec =
					hasMarketPrice && unrealizedGainDec.gt(0)
						? unrealizedGainDec.times(taxRateDec)
						: new Decimal(0);

				if (hasMarketPrice && unrealizedGainDec.gt(0)) {
					if (isSTCG) {
						totalSTCG = totalSTCG.plus(unrealizedGainDec);
					} else {
						totalLTCG = totalLTCG.plus(unrealizedGainDec);
					}
				}

				holdingsBreakdown.push({
					symbol: holding.symbol ?? "",
					quantity,
					avgPrice,
					currentPrice,
					priceSource,
					holdingPeriodDays,
					type: isSTCG ? ("STCG" as const) : ("LTCG" as const),
					unrealizedGain: roundMoney(unrealizedGainDec),
					unrealizedTax: roundMoney(unrealizedTaxDec),
				});
			}

			const equityRates = getTaxRatesForAsset("equity");
			const zero = new Decimal(0);
			const ltcgExemption = Decimal.min(
				FinancialMath.d(equityRates.ltcgExemption),
				Decimal.max(zero, totalLTCG),
			);
			const taxableLTCG = Decimal.max(zero, totalLTCG.minus(ltcgExemption));
			const cessMultiplier = new Decimal(1).plus(FinancialMath.d(CESS_RATE));
			const baseStcgTax = totalSTCG.times(stcgRateDec);
			const baseLtcgTax = taxableLTCG.times(ltcgRateDec);
			const stcgTax = baseStcgTax.times(cessMultiplier);
			const ltcgTax = baseLtcgTax.times(cessMultiplier);
			const totalTaxLiability = stcgTax.plus(ltcgTax);

			return {
				stcgAmount: roundMoney(totalSTCG),
				ltcgAmount: roundMoney(totalLTCG),
				stcgTax: roundMoney(stcgTax),
				ltcgTax: roundMoney(ltcgTax),
				totalTaxLiability: roundMoney(totalTaxLiability),
				engine_version: CAPITAL_GAINS_ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
				holdings: holdingsBreakdown,
			};
		} catch (error) {
			logger.error("[CapitalGains] Error calculating portfolio gains:", error instanceof Error ? error : new Error(String(error)));
			throw new Error("Failed to calculate capital gains");
		}
	}

	getCurrentFiscalYear(): string {
		const now = new Date();
		const year = now.getFullYear();
		const month = now.getMonth() + 1;
		return month >= 4
			? `${year}-${(year + 1).toString().slice(-2)}`
			: `${year - 1}-${year.toString().slice(-2)}`;
	}

	getFiscalYearDates(fiscalYear: string): { start: Date; end: Date } {
		const [startYear] = fiscalYear.split("-").map(Number);
		return {
			start: new Date(startYear, 3, 1),
			end: new Date(startYear + 1, 2, 31),
		};
	}

	async calculateRealizedGains(
		userId: string,
		fiscalYear?: string,
	): Promise<RealizedGainsBreakdown> {
		try {
			const fy = fiscalYear || this.getCurrentFiscalYear();
			const { start, end } = this.getFiscalYearDates(fy);

			const { stcgRate, ltcgRate } = await this.getTaxRates();

			const settledSellOrders = await db
				.select()
				.from(mfOrders)
				.where(
					and(
						eq(mfOrders.userId, userId),
						inArray(mfOrders.orderType, ["sell", "redeem", "switch"]),
						eq(mfOrders.status, "settled"),
						gte(mfOrders.settledAt, start),
						lte(mfOrders.settledAt, end),
					),
				);

			let totalSTCG = new Decimal(0);
			let totalLTCG = new Decimal(0);
			const trades: RealizedGainsBreakdown["trades"] = [];

			for (const order of settledSellOrders) {
				const realizedGainDec = toDecSafe(order.realizedGain?.toString() || "0");
				const taxableGainDec = toDecSafe(order.taxableGain?.toString() || "0");
				const estimatedTaxDec = toDecSafe(order.estimatedTax?.toString() || "0");
				const gainType = (order.gainType || "STCG") as "STCG" | "LTCG";

				if (gainType === "STCG") {
					totalSTCG = totalSTCG.plus(realizedGainDec);
				} else {
					totalLTCG = totalLTCG.plus(realizedGainDec);
				}

				trades.push({
					orderId: order.id,
					schemeName: order.schemeName,
					isin: order.isin || undefined,
					saleDate: order.settledAt?.toISOString().split("T")[0] || "",
					type: gainType,
					realizedGain: roundMoney(realizedGainDec),
					taxableGain: roundMoney(taxableGainDec),
					estimatedTax: roundMoney(estimatedTaxDec),
				});
			}

			const zero = new Decimal(0);
			const stcgRateDec = FinancialMath.d(stcgRate);
			const ltcgRateDec = FinancialMath.d(ltcgRate);
			const baseStcgTax = totalSTCG.gt(0) ? totalSTCG.times(stcgRateDec) : zero;
			const equityRates = getTaxRatesForAsset("equity");
			const ltcgExemption = Decimal.min(
				FinancialMath.d(equityRates.ltcgExemption),
				Decimal.max(zero, totalLTCG),
			);
			const baseLtcgTax = Decimal.max(zero, totalLTCG.minus(ltcgExemption)).times(
				ltcgRateDec,
			);
			const cessMultiplier = new Decimal(1).plus(FinancialMath.d(CESS_RATE));
			const stcgTax = baseStcgTax.times(cessMultiplier);
			const ltcgTax = baseLtcgTax.times(cessMultiplier);

			return {
				stcgAmount: roundMoney(totalSTCG),
				ltcgAmount: roundMoney(totalLTCG),
				stcgTax: roundMoney(stcgTax),
				ltcgTax: roundMoney(ltcgTax),
				totalTaxLiability: roundMoney(stcgTax.plus(ltcgTax)),
				engine_version: CAPITAL_GAINS_ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
				trades,
			};
		} catch (error) {
			logger.error("[CapitalGains] Error calculating realized gains:", error instanceof Error ? error : new Error(String(error)));
			throw new Error("Failed to calculate realized capital gains");
		}
	}

	async getCombinedGains(
		userId: string,
		fiscalYear?: string,
	): Promise<CombinedGainsBreakdown> {
		const fy = fiscalYear || this.getCurrentFiscalYear();

		const [unrealized, realized] = await Promise.all([
			this.calculatePortfolioGains(userId),
			this.calculateRealizedGains(userId, fy),
		]);

		const zero = new Decimal(0);
		const totalStcg = FinancialMath.add(unrealized.stcgAmount, realized.stcgAmount);
		const totalLtcg = FinancialMath.add(unrealized.ltcgAmount, realized.ltcgAmount);
		const { stcgRate, ltcgRate } = await this.getTaxRates();
		const equityRates = getTaxRatesForAsset("equity");
		const cessMultiplier = new Decimal(1).plus(FinancialMath.d(CESS_RATE));

		// Unified single ₹1.25L exemption applied across the combined portfolio for the FY
		const ltcgExemption = Decimal.min(
			FinancialMath.d(equityRates.ltcgExemption),
			Decimal.max(zero, totalLtcg),
		);
		const taxableCombinedLtcg = Decimal.max(zero, totalLtcg.minus(ltcgExemption));
		const combinedStcgTax = Decimal.max(zero, totalStcg)
			.times(FinancialMath.d(stcgRate))
			.times(cessMultiplier);
		const combinedLtcgTax = taxableCombinedLtcg
			.times(FinancialMath.d(ltcgRate))
			.times(cessMultiplier);
		const combinedTotalTax = roundMoney(combinedStcgTax) + roundMoney(combinedLtcgTax);

		return {
			unrealized,
			realized,
			combined: {
				stcgAmount: roundMoney(totalStcg),
				ltcgAmount: roundMoney(totalLtcg),
				stcgTax: roundMoney(combinedStcgTax),
				ltcgTax: roundMoney(combinedLtcgTax),
				totalTaxLiability: roundMoney(FinancialMath.d(combinedTotalTax)),
			},
			fiscalYear: fy,
			engine_version: CAPITAL_GAINS_ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		};
	}

	async generateQuarterlyReminders(
		userId: string,
		subscriptionId: string,
		financialYear: string,
	): Promise<QuarterlyReminderData[]> {
		try {
			// Calculate total annual tax liability
			const gainsBreakdown = await this.calculatePortfolioGains(userId);
			const annualTaxLiability = gainsBreakdown.totalTaxLiability;

			if (annualTaxLiability <= 0) {
				logger.info(
					`[CapitalGains] No tax liability for user ${userId}, skipping reminder generation`,
				);
				return [];
			}

			// Parse financial year (e.g., "2024-25")
			const [startYear] = financialYear.split("-");
			const fyStartYear = Number.parseInt(startYear);
			const fyEndYear = fyStartYear + 1;

			const reminders: QuarterlyReminderData[] = [];
			const reminderRecords: InsertCapitalGainsTaxReminder[] = [];

			for (const schedule of this.QUARTERLY_SCHEDULE) {
				// Determine the year for the due date
				const [month, day] = schedule.dueDate.split("-");
				const dueMonth = Number.parseInt(month);
				const dueYear = dueMonth <= 3 ? fyEndYear : fyStartYear;
				const dueDate = `${dueYear}-${month}-${day}`;

				// Calculate cumulative tax liability for this quarter in Decimal precision
				const pctDec = FinancialMath.d(schedule.percentage);
				const cumulativeTaxDec = FinancialMath.d(annualTaxLiability).times(pctDec);
				const estStcgDec = FinancialMath.d(gainsBreakdown.stcgAmount).times(pctDec);
				const estLtcgDec = FinancialMath.d(gainsBreakdown.ltcgAmount).times(pctDec);

				const reminderData: QuarterlyReminderData = {
					quarter: schedule.quarter,
					dueDate,
					estimatedSTCG: roundMoney(estStcgDec),
					estimatedLTCG: roundMoney(estLtcgDec),
					totalTaxLiability: roundMoney(cumulativeTaxDec),
					cumulativePercentage: pctDec.times(100).toNumber(),
				};

				reminders.push(reminderData);

				// Create database record (stored in paisa string)
				reminderRecords.push({
					userId,
					subscriptionId,
					quarter: schedule.quarter,
					financialYear,
					dueDate,
					estimatedSTCG: estStcgDec
						.times(100)
						.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN)
						.toFixed(0),
					estimatedLTCG: estLtcgDec
						.times(100)
						.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN)
						.toFixed(0),
					totalTaxLiability: cumulativeTaxDec
						.times(100)
						.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN)
						.toFixed(0),
					status: "pending",
				});
			}

			// Insert all reminders in a transaction
			if (reminderRecords.length > 0) {
				await db.insert(capitalGainsTaxReminders).values(reminderRecords);
				logger.info(
					`[CapitalGains] Created ${reminderRecords.length} quarterly reminders for user ${userId}`,
				);
			}

			return reminders;
		} catch (error) {
			logger.error("[CapitalGains] Error generating quarterly reminders:", error instanceof Error ? error : new Error(String(error)));
			throw new Error("Failed to generate quarterly reminders");
		}
	}

	async getRemindersForUser(userId: string): Promise<any[]> {
		try {
			const reminders = await db
				.select()
				.from(capitalGainsTaxReminders)
				.where(eq(capitalGainsTaxReminders.userId, userId))
				.orderBy(capitalGainsTaxReminders.dueDate);

			return reminders;
		} catch (error) {
			logger.error("[CapitalGains] Error fetching reminders for user:", error instanceof Error ? error : new Error(String(error)));
			throw new Error("Failed to fetch reminders");
		}
	}

	async updateReminderStatus(
		reminderId: string,
		status: string,
	): Promise<void> {
		try {
			await db
				.update(capitalGainsTaxReminders)
				.set({
					status,
					reminderSentAt: status === "sent" ? new Date() : undefined,
					updatedAt: new Date(),
				})
				.where(eq(capitalGainsTaxReminders.id, reminderId));
		} catch (error) {
			logger.error("[CapitalGains] Error updating reminder status:", error instanceof Error ? error : new Error(String(error)));
			throw new Error("Failed to update reminder status");
		}
	}

	/**
	 * FIX SPEC SECTION 4.4: HARD BLOCKERS - FAIL CLOSED
	 * Validate lots before computing capital gains
	 */
	validateLotsForTax(
		lots: Array<{ purchaseDate: string | Date | null; units: number }>,
	): {
		isValid: boolean;
		capitalGainsEnabled: boolean;
		exitLoadEnabled: boolean;
		validationErrors: string[];
		disabledReason: string | null;
	} {
		const errors: string[] = [];

		if (!lots || lots.length === 0) {
			return {
				isValid: false,
				capitalGainsEnabled: false,
				exitLoadEnabled: false,
				validationErrors: ["No transaction lots available"],
				disabledReason:
					"No transaction-level data from CAS statement. Tax and exit load calculations disabled.",
			};
		}

		let lotsWithMissingDates = 0;
		let lotsWithInvalidDates = 0;

		for (const lot of lots) {
			if (!lot.purchaseDate) {
				lotsWithMissingDates++;
				errors.push(`Lot with ${lot.units} units has no purchase date`);
			} else {
				const date = new Date(lot.purchaseDate);
				if (Number.isNaN(date.getTime())) {
					lotsWithInvalidDates++;
					errors.push(
						`Lot with ${lot.units} units has invalid date: ${lot.purchaseDate}`,
					);
				}
			}
		}

		if (lotsWithMissingDates > 0 || lotsWithInvalidDates > 0) {
			return {
				isValid: false,
				capitalGainsEnabled: false,
				exitLoadEnabled: false,
				validationErrors: errors,
				disabledReason: `${lotsWithMissingDates + lotsWithInvalidDates} lot(s) have missing or invalid dates. Tax calculations require verified transaction dates.`,
			};
		}

		return {
			isValid: true,
			capitalGainsEnabled: true,
			exitLoadEnabled: true,
			validationErrors: [],
			disabledReason: null,
		};
	}

	/**
	 * FIX SPEC SECTION 4.2: Tax Calculation Validation
	 * Returns LTCG/STCG units breakdown for lot-wise validation
	 * @param lots Array of lots with purchaseDate and units
	 * @param saleDate Optional sale/redemption date (defaults to today)
	 */
	validateTaxCalculation(
		lots: Array<{ purchaseDate: string; units: number }>,
		saleDate?: string | Date,
	): {
		ltcgUnits: number;
		stcgUnits: number;
		lotsBreakdown: Array<{
			date: string;
			units: number;
			type: "LTCG" | "STCG";
			holdingDays: number;
		}>;
		referenceDate: string;
	} {
		// Allow passing a sale date for accurate STCG/LTCG calculation at redemption time
		const referenceDate = saleDate ? new Date(saleDate) : new Date();
		let ltcgUnitsDec = new Decimal(0);
		let stcgUnitsDec = new Decimal(0);
		const breakdown: Array<{
			date: string;
			units: number;
			type: "LTCG" | "STCG";
			holdingDays: number;
		}> = [];

		for (const lot of lots) {
			const purchaseDate = new Date(lot.purchaseDate);
			const holdingDays = Math.floor(
				(referenceDate.getTime() - purchaseDate.getTime()) /
					(1000 * 60 * 60 * 24),
			);
			const type: "LTCG" | "STCG" = holdingDays >= 365 ? "LTCG" : "STCG";
			const lotUnitsDec = FinancialMath.d(lot.units);

			if (type === "LTCG") {
				ltcgUnitsDec = ltcgUnitsDec.plus(lotUnitsDec);
			} else {
				stcgUnitsDec = stcgUnitsDec.plus(lotUnitsDec);
			}

			breakdown.push({
				date: lot.purchaseDate,
				units: lot.units,
				type,
				holdingDays,
			});
		}

		return {
			ltcgUnits: ltcgUnitsDec.toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toNumber(),
			stcgUnits: stcgUnitsDec.toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toNumber(),
			lotsBreakdown: breakdown,
			referenceDate: referenceDate.toISOString().split("T")[0],
		};
	}

	/**
	 * FIX SPEC SECTION 5.2: FIFO Partial Redemption Simulation
	 * Uses centralized ExitLoadService for ISIN-specific exit load lookup.
	 */
	async simulateFIFORedemption(
		lots: Array<{
			purchaseDate: string;
			units: number;
			nav: number;
			isin?: string;
			schemeName?: string;
		}>,
		redemptionAmount: number,
		currentNav: number,
		isin?: string,
		category?: string,
	): Promise<{
		unitsToRedeem: number;
		consumedLots: Array<{
			purchaseDate: string;
			units: number;
			taxType: "LTCG" | "STCG";
			hasExitLoad: boolean;
			exitLoadAmount: number;
			exitLoadSource: "database" | "generic";
		}>;
		totalExitLoad: number;
		ltcgAmount: number;
		stcgAmount: number;
	}> {
		const today = new Date();
		const currentNavDec = FinancialMath.d(currentNav);
		const unitsToRedeemDec = currentNavDec.gt(0)
			? FinancialMath.d(redemptionAmount).dividedBy(currentNavDec)
			: new Decimal(0);
		let remainingUnits = unitsToRedeemDec;

		const consumedLots: Array<{
			purchaseDate: string;
			units: number;
			taxType: "LTCG" | "STCG";
			hasExitLoad: boolean;
			exitLoadAmount: number;
			exitLoadSource: "database" | "generic";
		}> = [];

		let totalExitLoadDec = new Decimal(0);
		let ltcgAmountDec = new Decimal(0);
		let stcgAmountDec = new Decimal(0);

		const sortedLots = [...lots].sort(
			(a, b) =>
				new Date(a.purchaseDate).getTime() - new Date(b.purchaseDate).getTime(),
		);

		for (const lot of sortedLots) {
			if (remainingUnits.lte(0)) break;

			const lotUnitsDec = FinancialMath.d(lot.units);
			const unitsFromThisLotDec = Decimal.min(remainingUnits, lotUnitsDec);
			const purchaseDate = new Date(lot.purchaseDate);
			const holdingDays = Math.floor(
				(today.getTime() - purchaseDate.getTime()) / (1000 * 60 * 60 * 24),
			);
			const taxType: "LTCG" | "STCG" = holdingDays >= 365 ? "LTCG" : "STCG";

			const lotValue = roundMoney(unitsFromThisLotDec.times(currentNavDec));
			let exitLoadAmount = 0;
			let hasExitLoad = false;
			let exitLoadSource: "database" | "generic" = "generic";

			const lookupIsin = lot.isin || isin;
			try {
				const exitResult = await exitLoadService.getExitLoad({
					isin: lookupIsin,
					holdingDays,
					redemptionAmount: lotValue,
					category,
					schemeName: lot.schemeName,
				});
				exitLoadAmount = exitResult.exitLoadAmount;
				hasExitLoad = exitLoadAmount > 0;
				exitLoadSource = exitResult.source;
			} catch (error) {
				logger.warn(
					`[CapitalGains FIFO] Exit load lookup failed for lot ${lot.purchaseDate}, using zero: ${error}`,
				);
			}

			const gainDec = currentNavDec
				.minus(FinancialMath.d(lot.nav))
				.times(unitsFromThisLotDec);
			if (gainDec.gt(0)) {
				if (taxType === "LTCG") {
					ltcgAmountDec = ltcgAmountDec.plus(gainDec);
				} else {
					stcgAmountDec = stcgAmountDec.plus(gainDec);
				}
			}

			consumedLots.push({
				purchaseDate: lot.purchaseDate,
				units: unitsFromThisLotDec.toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toNumber(),
				taxType,
				hasExitLoad,
				exitLoadAmount,
				exitLoadSource,
			});

			totalExitLoadDec = totalExitLoadDec.plus(FinancialMath.d(exitLoadAmount));
			remainingUnits = remainingUnits.minus(unitsFromThisLotDec);
		}

		return {
			unitsToRedeem: unitsToRedeemDec.toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toNumber(),
			consumedLots,
			totalExitLoad: roundMoney(totalExitLoadDec),
			ltcgAmount: roundMoney(ltcgAmountDec),
			stcgAmount: roundMoney(stcgAmountDec),
		};
	}
}

export const capitalGainsCalculator = new CapitalGainsCalculatorService();
