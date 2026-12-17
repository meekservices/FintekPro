/**
 * E*TRADE Schedule FA (Table A3), Form 67 DTAA & Employer Concentration Risk Engine
 *
 * Purpose:
 *   1. Deterministic Indian ITR Schedule FA (Table A3 — Foreign Equity & Debt Interest)
 *      generator for US RSU / ESPP / ESOP lots held at E*TRADE from Morgan Stanley.
 *   2. India–US DTAA Form 67 Foreign Tax Credit & W-8BEN audit (25% treaty cap vs 30%).
 *   3. FASP-AI v1.0 Employer Stock Concentration Decision-Support Evaluator
 *      (strictly non-autonomous; never executes trades).
 *
 * Financial Logic Integrity (GCR v1.0):
 *   - Pure deterministic math — identical inputs always yield identical outputs.
 *   - Every response includes engine_version, calculation_timestamp, inputs_used,
 *     formula_applied, and intermediate_steps.
 */

import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import { telemetryBus } from "../engine-telemetry-bus";
import {
	etradeEquityLots,
	etradeScheduleFaReports,
	etradeStockPlanAccounts,
	type EtradeEquityLot,
} from "@shared/schema";
import { evaluateW8BenStatus } from "./etradeSyncService";

export const SCHEDULE_FA_ENGINE_VERSION = "ETRADE_SCHEDULE_FA_V1.1.0";
export const CONCENTRATION_MODEL_VERSION = "FASP_RSU_CONCENTRATION_V1.1.0";
const CONFIDENCE_THRESHOLD = 0.75;
const INDIA_US_DTAA_DIVIDEND_CAP_PCT = 25;
export const US_NRA_ESTATE_TAX_EXEMPTION_USD = 60_000;
const US_ESTATE_TAX_TOP_MARGINAL_RATE = 0.4;

export interface UsEstateTaxAudit {
	isExposed: boolean;
	exemptionThresholdUsd: number;
	totalActiveUsSitusUsd: number;
	taxableExcessUsd: number;
	estimatedMaxTaxExposureUsd: number;
	estimatedMaxTaxExposureInr: number;
	riskLevel: "LOW" | "MODERATE" | "HIGH";
	formulaApplied: string;
	advisoryNote: string;
}

/**
 * Pure deterministic evaluator for US Federal Estate Tax exposure on US-situs
 * equities held by Non-Resident Aliens (Indian residents; IRC §§ 2101–2108).
 * India and the United States have no bilateral estate tax treaty.
 */
export function evaluateUsEstateTaxExposure(
	totalActiveUsSitusUsd: number,
	usdInrRate: number,
): UsEstateTaxAudit {
	const roundedTotalUsd = round2(Math.max(0, totalActiveUsSitusUsd));
	const taxableExcessUsd = round2(
		Math.max(0, roundedTotalUsd - US_NRA_ESTATE_TAX_EXEMPTION_USD),
	);
	const estimatedMaxTaxExposureUsd = round2(
		taxableExcessUsd * US_ESTATE_TAX_TOP_MARGINAL_RATE,
	);
	const estimatedMaxTaxExposureInr = round2(
		estimatedMaxTaxExposureUsd * usdInrRate,
	);
	const isExposed = taxableExcessUsd > 0;
	const riskLevel: UsEstateTaxAudit["riskLevel"] =
		taxableExcessUsd > 100_000
			? "HIGH"
			: taxableExcessUsd > 0
				? "MODERATE"
				: "LOW";

	const advisoryNote = isExposed
		? `US-situs equity holdings (USD ${roundedTotalUsd.toLocaleString("en-US")}) exceed the USD 60,000 Non-Resident Alien (NRA) federal estate tax exemption by USD ${taxableExcessUsd.toLocaleString("en-US")}. Because India has no estate tax treaty with the US, excess US-situs shares may face 18%–40% US estate tax (up to USD ${estimatedMaxTaxExposureUsd.toLocaleString("en-US")} / INR ${estimatedMaxTaxExposureInr.toLocaleString("en-IN")}). Discuss mitigation options (e.g., Irish-domiciled UCITS ETFs, gradual diversification, or term-life estate liquidity cover) with a SEBI RIA & cross-border tax advisor.`
		: `Active US-situs equity holdings (USD ${roundedTotalUsd.toLocaleString("en-US")}) are within the USD 60,000 NRA federal estate tax exemption threshold. Monitor as additional RSU tranches vest.`;

	return {
		isExposed,
		exemptionThresholdUsd: US_NRA_ESTATE_TAX_EXEMPTION_USD,
		totalActiveUsSitusUsd: roundedTotalUsd,
		taxableExcessUsd,
		estimatedMaxTaxExposureUsd,
		estimatedMaxTaxExposureInr,
		riskLevel,
		formulaApplied:
			"taxableExcessUsd = max(0, totalActiveUsSitusUsd - 60000); estimatedMaxTaxExposureUsd = taxableExcessUsd * 0.40 (IRC §§ 2101-2108)",
		advisoryNote,
	};
}

export interface ScheduleFaRowA3 {
	lotId: string;
	countryName: "United States of America";
	countryCodeItr: "2";
	entityName: string;
	symbol: string;
	natureOfEntity: "Listed Foreign Company";
	grantType: string;
	dateOfAcquiringInterest: string; // YYYY-MM-DD
	quantity: number;
	initialValueUsd: number;
	initialValueInr: number;
	peakValueUsd: number;
	peakValueInr: number;
	closingValueUsd: number;
	closingValueInr: number;
	grossDividendsUsd: number;
	grossDividendsInr: number;
	usTaxWithheldUsd: number;
	usTaxWithheldInr: number;
	eligibleDtaaCreditInr: number;
	excessWithholdingWarning: string | null;
	grossSaleProceedsUsd: number;
	grossSaleProceedsInr: number;
	fxRatesApplied: {
		acquisitionSbiTtRate: number;
		peakSbiTtRate: number;
		closingSbiTtRate: number;
	};
}

export interface ScheduleFaComputationResult {
	engine_version: string;
	calculation_timestamp: string;
	calendarYear: number;
	assessmentYear: string;
	inputs_used: {
		userId: string;
		accountId: string | null;
		lotsCount: number;
		defaultSbiTtRateInrPerUsd: number;
	};
	formula_applied: {
		initialValueInr: "quantity * costBasisPerShareUsd * sbiTtRateAcquisition";
		peakValueInr: "quantity * peakPriceUsdCalendarYear * sbiTtRatePeak";
		closingValueInr: "isSold ? 0 : quantity * closingPriceUsdCalendarYear * sbiTtRateClosing";
		form67DtaaCreditCap: "min(usTaxWithheldInr, grossDividendsInr * 0.25) per India-US DTAA Article 10(2)(b) & Article 25";
	};
	intermediate_steps: string[];
	summary: {
		totalInitialValueInr: number;
		totalPeakValueInr: number;
		totalClosingValueInr: number;
		totalDividendsInr: number;
		totalUsTaxWithheldInr: number;
		eligibleForm67CreditInr: number;
		totalSaleProceedsInr: number;
	};
	tableA3Rows: ScheduleFaRowA3[];
	complianceAlerts: string[];
	usEstateTaxAudit: UsEstateTaxAudit;
	w8benAudit: {
		status: string;
		expiresAt: string | null;
		daysRemaining: number | null;
		dtaaDividendWithholdingPct: number;
	} | null;
	persistedReportId?: string;
}

export interface ConcentrationAdvisoryInput {
	userId: string;
	risk_profile: "conservative" | "moderate" | "aggressive";
	investment_horizon: "short_term" | "medium_term" | "long_term";
	user_segment: "retail" | "hni" | "uhni" | "nri";
	totalLiquidNetWorthInr: number;
	usdInrRate: number;
	accountId?: string;
}

export interface ConcentrationAdvisoryOutput {
	engine_version: string;
	model_version: string;
	timestamp: string;
	calculation_timestamp: string;
	risk_profile: ConcentrationAdvisoryInput["risk_profile"];
	investment_horizon: ConcentrationAdvisoryInput["investment_horizon"];
	user_segment: ConcentrationAdvisoryInput["user_segment"];
	recommendation: string;
	action_requires_confirmation: true;
	human_advisor_review_recommended: boolean;
	confidence_score: number;
	factors_considered: string[];
	inputs_used: {
		totalEtradeEmployerEquityInr: number;
		totalLiquidNetWorthInr: number;
		concentrationPct: number;
		policyThresholdPct: number;
		usdInrRate: number;
		activeLotsCount: number;
	};
	formula_applied: string;
	intermediate_steps: string[];
	disclaimers: {
		advisory_nature: string;
		market_volatility: string;
		tax_and_regulatory: string;
	};
}

function round2(n: number): number {
	return Math.round((n + Number.EPSILON) * 100) / 100;
}

export class EtradeScheduleFaEngine {
	/**
	 * Generates a deterministic Indian ITR Schedule FA (Table A3) & Form 67 report
	 * for all E*TRADE equity lots held during the specified Calendar Year (Jan 1 – Dec 31).
	 *
	 * Edge cases:
	 * - Lots acquired after Dec 31 of calendarYear are excluded from that year's Schedule FA.
	 * - Missing lot-level SBI TT Buying Rate falls back to `defaultSbiTtRateInrPerUsd` and emits a compliance alert.
	 * - If `persist` is true and `idempotencyKey` matches an existing report, returns the existing snapshot.
	 */
	async generateScheduleFaReport(params: {
		userId: string;
		calendarYear: number;
		defaultSbiTtRateInrPerUsd: number;
		accountId?: string;
		persist?: boolean;
		idempotencyKey?: string;
		source?: "api" | "system" | "cron";
	}): Promise<ScheduleFaComputationResult> {
		const startMs = Date.now();
		const calculationTimestamp = new Date().toISOString();
		const assessmentYear = `${params.calendarYear + 1}-${String(
			(params.calendarYear + 2) % 100,
		).padStart(2, "0")}`;

		// Idempotency check if persisting
		if (params.persist && params.idempotencyKey) {
			const [existingReport] = await db
				.select()
				.from(etradeScheduleFaReports)
				.where(
					and(
						eq(etradeScheduleFaReports.userId, params.userId),
						eq(etradeScheduleFaReports.idempotencyKey, params.idempotencyKey),
					),
				)
				.limit(1);

			if (existingReport) {
				const cached = existingReport.reportPayload as ScheduleFaComputationResult;
				return {
					...cached,
					persistedReportId: existingReport.id,
				};
			}
		}

		const whereClause = params.accountId
			? and(
					eq(etradeEquityLots.userId, params.userId),
					eq(etradeEquityLots.accountId, params.accountId),
				)
			: eq(etradeEquityLots.userId, params.userId);

		const allLots: EtradeEquityLot[] = await db
			.select()
			.from(etradeEquityLots)
			.where(whereClause);

		const cyEnd = new Date(Date.UTC(params.calendarYear, 11, 31, 23, 59, 59));
		const eligibleLots = allLots.filter(
			(lot) => new Date(lot.acquisitionDate).getTime() <= cyEnd.getTime(),
		);

		let w8benAudit: ScheduleFaComputationResult["w8benAudit"] = null;
		if (params.accountId) {
			const [acct] = await db
				.select()
				.from(etradeStockPlanAccounts)
				.where(
					and(
						eq(etradeStockPlanAccounts.id, params.accountId),
						eq(etradeStockPlanAccounts.userId, params.userId),
					),
				)
				.limit(1);
			if (acct) {
				const evalRes = evaluateW8BenStatus(acct.w8benSubmittedAt);
				w8benAudit = {
					status: evalRes.status,
					expiresAt: evalRes.expiresAt ? evalRes.expiresAt.toISOString() : null,
					daysRemaining: evalRes.daysRemaining,
					dtaaDividendWithholdingPct: evalRes.dtaaDividendWithholdingPct,
				};
			}
		}

		const complianceAlerts: string[] = [];
		const intermediateSteps: string[] = [
			`Filtered ${eligibleLots.length} of ${allLots.length} lots acquired on or before ${params.calendarYear}-12-31 for ITR Schedule FA (AY ${assessmentYear}).`,
		];

		let usedFallbackFxCount = 0;
		const tableA3Rows: ScheduleFaRowA3[] = [];

		let totalInitialValueInr = 0;
		let totalPeakValueInr = 0;
		let totalClosingValueInr = 0;
		let totalClosingValueUsd = 0;
		let totalDividendsInr = 0;
		let totalUsTaxWithheldInr = 0;
		let eligibleForm67CreditInr = 0;
		let totalSaleProceedsInr = 0;

		for (const lot of eligibleLots) {
			const qty = Number(lot.quantity);
			const costPerShare = Number(lot.costBasisPerShareUsd);
			const currentPrice = Number(lot.currentPriceUsd ?? costPerShare);
			const peakPrice = Number(
				lot.peakPriceUsdCalendarYear ?? Math.max(costPerShare, currentPrice),
			);
			const closingPrice = Number(lot.closingPriceUsdCalendarYear ?? currentPrice);

			const acqFx = lot.sbiTtRateAcquisition
				? Number(lot.sbiTtRateAcquisition)
				: params.defaultSbiTtRateInrPerUsd;
			const peakFx = lot.sbiTtRatePeak
				? Number(lot.sbiTtRatePeak)
				: params.defaultSbiTtRateInrPerUsd;
			const closingFx = lot.sbiTtRateClosing
				? Number(lot.sbiTtRateClosing)
				: params.defaultSbiTtRateInrPerUsd;

			if (
				!lot.sbiTtRateAcquisition ||
				!lot.sbiTtRatePeak ||
				!lot.sbiTtRateClosing
			) {
				usedFallbackFxCount += 1;
			}

			const initialValueUsd = round2(qty * costPerShare);
			const initialValueInr = round2(initialValueUsd * acqFx);

			const peakValueUsd = round2(qty * peakPrice);
			const peakValueInr = round2(peakValueUsd * peakFx);

			const closingValueUsd = lot.isSold ? 0 : round2(qty * closingPrice);
			const closingValueInr = lot.isSold ? 0 : round2(closingValueUsd * closingFx);

			const grossDividendsUsd = round2(Number(lot.dividendsReceivedUsd || 0));
			const grossDividendsInr = round2(grossDividendsUsd * closingFx);

			const usTaxWithheldUsd = round2(Number(lot.usTaxWithheldUsd || 0));
			const usTaxWithheldInr = round2(usTaxWithheldUsd * closingFx);

			const dtaaCapInr = round2(
				grossDividendsInr * (INDIA_US_DTAA_DIVIDEND_CAP_PCT / 100),
			);
			const eligibleCreditInr = round2(Math.min(usTaxWithheldInr, dtaaCapInr));

			let excessWithholdingWarning: string | null = null;
			if (usTaxWithheldInr > dtaaCapInr + 1) {
				excessWithholdingWarning = `US tax withheld (INR ${usTaxWithheldInr}) exceeds India-US DTAA 25% cap (INR ${dtaaCapInr}). Check Form W-8BEN status on E*TRADE; excess 5% must be claimed via US Form 1040-NR, not Indian Form 67.`;
			}

			const grossSaleProceedsUsd = round2(Number(lot.saleProceedsUsd || 0));
			const grossSaleProceedsInr = round2(grossSaleProceedsUsd * closingFx);

			totalInitialValueInr = round2(totalInitialValueInr + initialValueInr);
			totalPeakValueInr = round2(totalPeakValueInr + peakValueInr);
			totalClosingValueInr = round2(totalClosingValueInr + closingValueInr);
			totalClosingValueUsd = round2(totalClosingValueUsd + closingValueUsd);
			totalDividendsInr = round2(totalDividendsInr + grossDividendsInr);
			totalUsTaxWithheldInr = round2(totalUsTaxWithheldInr + usTaxWithheldInr);
			eligibleForm67CreditInr = round2(
				eligibleForm67CreditInr + eligibleCreditInr,
			);
			totalSaleProceedsInr = round2(totalSaleProceedsInr + grossSaleProceedsInr);

			tableA3Rows.push({
				lotId: lot.id,
				countryName: "United States of America",
				countryCodeItr: "2",
				entityName: lot.companyName || lot.symbol,
				symbol: lot.symbol,
				natureOfEntity: "Listed Foreign Company",
				grantType: lot.grantType,
				dateOfAcquiringInterest: new Date(lot.acquisitionDate)
					.toISOString()
					.slice(0, 10),
				quantity: qty,
				initialValueUsd,
				initialValueInr,
				peakValueUsd,
				peakValueInr,
				closingValueUsd,
				closingValueInr,
				grossDividendsUsd,
				grossDividendsInr,
				usTaxWithheldUsd,
				usTaxWithheldInr,
				eligibleDtaaCreditInr: eligibleCreditInr,
				excessWithholdingWarning,
				grossSaleProceedsUsd,
				grossSaleProceedsInr,
				fxRatesApplied: {
					acquisitionSbiTtRate: acqFx,
					peakSbiTtRate: peakFx,
					closingSbiTtRate: closingFx,
				},
			});
		}

		if (usedFallbackFxCount > 0) {
			complianceAlerts.push(
				`${usedFallbackFxCount} lot(s) used default SBI TT Buying Rate (${params.defaultSbiTtRateInrPerUsd} INR/USD). Verify exact month-end SBI TT Buying Rates under Income Tax Rule 115 before filing ITR-2/ITR-3.`,
			);
		}

		if (w8benAudit && (w8benAudit.status === "EXPIRED" || w8benAudit.status === "NOT_SUBMITTED")) {
			complianceAlerts.push(
				`Form W-8BEN is ${w8benAudit.status}. Renew W-8BEN on E*TRADE immediately to prevent 30% statutory / backup US withholding instead of the 25% India-US DTAA rate.`,
			);
		} else if (w8benAudit && w8benAudit.status === "EXPIRING_SOON") {
			complianceAlerts.push(
				`Form W-8BEN expires in ${w8benAudit.daysRemaining} day(s). Schedule renewal on E*TRADE before Dec 31.`,
			);
		}

		const usEstateTaxAudit = evaluateUsEstateTaxExposure(
			totalClosingValueUsd,
			params.defaultSbiTtRateInrPerUsd,
		);
		if (usEstateTaxAudit.isExposed) {
			complianceAlerts.push(usEstateTaxAudit.advisoryNote);
		}

		complianceAlerts.push(
			"Mandatory ROR Disclosure: Resident and Ordinarily Resident (ROR) Indian taxpayers must disclose all foreign equity lots in Schedule FA (Table A3) even if zero tax is payable. Omission attracts penalty up to INR 10,00,000 under Section 43 of the Black Money Act, 2015.",
		);

		intermediateSteps.push(
			`Computed INR totals: Initial=INR ${totalInitialValueInr}, Peak=INR ${totalPeakValueInr}, Closing=INR ${totalClosingValueInr}, Eligible Form 67 Credit=INR ${eligibleForm67CreditInr}.`,
		);

		const result: ScheduleFaComputationResult = {
			engine_version: SCHEDULE_FA_ENGINE_VERSION,
			calculation_timestamp: calculationTimestamp,
			calendarYear: params.calendarYear,
			assessmentYear,
			inputs_used: {
				userId: params.userId,
				accountId: params.accountId || null,
				lotsCount: eligibleLots.length,
				defaultSbiTtRateInrPerUsd: params.defaultSbiTtRateInrPerUsd,
			},
			formula_applied: {
				initialValueInr:
					"quantity * costBasisPerShareUsd * sbiTtRateAcquisition",
				peakValueInr: "quantity * peakPriceUsdCalendarYear * sbiTtRatePeak",
				closingValueInr:
					"isSold ? 0 : quantity * closingPriceUsdCalendarYear * sbiTtRateClosing",
				form67DtaaCreditCap:
					"min(usTaxWithheldInr, grossDividendsInr * 0.25) per India-US DTAA Article 10(2)(b) & Article 25",
			},
			intermediate_steps: intermediateSteps,
			summary: {
				totalInitialValueInr,
				totalPeakValueInr,
				totalClosingValueInr,
				totalDividendsInr,
				totalUsTaxWithheldInr,
				eligibleForm67CreditInr,
				totalSaleProceedsInr,
			},
			tableA3Rows,
			complianceAlerts,
			usEstateTaxAudit,
			w8benAudit,
		};

		if (params.persist) {
			const [saved] = await db
				.insert(etradeScheduleFaReports)
				.values({
					userId: params.userId,
					accountId: params.accountId || null,
					calendarYear: params.calendarYear,
					assessmentYear,
					engineVersion: SCHEDULE_FA_ENGINE_VERSION,
					totalInitialValueInr: totalInitialValueInr.toFixed(2),
					totalPeakValueInr: totalPeakValueInr.toFixed(2),
					totalClosingValueInr: totalClosingValueInr.toFixed(2),
					totalDividendsInr: totalDividendsInr.toFixed(2),
					totalUsTaxWithheldInr: totalUsTaxWithheldInr.toFixed(2),
					eligibleForm67CreditInr: eligibleForm67CreditInr.toFixed(2),
					reportPayload: result,
					idempotencyKey: params.idempotencyKey,
					source: params.source || "api",
				})
				.returning();
			result.persistedReportId = saved.id;
		}

		const latencyMs = Date.now() - startMs;
		logger.info("[EtradeScheduleFaEngine] Schedule FA generated", {
			event: "ETRADE_SCHEDULE_FA_GENERATED",
			user_id: params.userId,
			latency_ms: latencyMs,
			status: "success",
		});

		telemetryBus.report({
			engineId: "etrade-schedule-fa-engine",
			engineName: "E*TRADE Schedule FA & US Estate Tax Engine",
			category: "Compliance",
			reportedAt: result.calculation_timestamp,
			latencyMs,
			qualityScore: 98,
			itemsProcessed: result.tableA3Rows.length,
			errorCount: 0,
			meta: {
				engineVersion: SCHEDULE_FA_ENGINE_VERSION,
				assessmentYear,
				estateTaxExposureUsd: result.usEstateTaxAudit.taxableExcessUsd,
			},
		});

		return result;
	}

	/**
	 * FASP-AI v1.0 Decision-Support Evaluator for Employer Stock (RSU/ESPP) Concentration Risk.
	 *
	 * Guardrails:
	 * - Never executes trades or promises returns.
	 * - Ties output to risk_profile, investment_horizon, and user_segment.
	 * - Downgrades recommendation and flags human SEBI RIA / CA review if confidence < 0.75.
	 * - Emits mandatory AI_ADVICE_GENERATED audit log.
	 */
	async evaluateEmployerConcentrationRisk(
		input: ConcentrationAdvisoryInput,
	): Promise<ConcentrationAdvisoryOutput> {
		const startMs = Date.now();
		const timestamp = new Date().toISOString();

		const whereClause = input.accountId
			? and(
					eq(etradeEquityLots.userId, input.userId),
					eq(etradeEquityLots.accountId, input.accountId),
					eq(etradeEquityLots.isSold, false),
				)
			: and(
					eq(etradeEquityLots.userId, input.userId),
					eq(etradeEquityLots.isSold, false),
				);

		const activeLots = await db
			.select()
			.from(etradeEquityLots)
			.where(whereClause);

		let totalEmployerEquityUsd = 0;
		let missingPriceCount = 0;

		for (const lot of activeLots) {
			const qty = Number(lot.quantity);
			if (!lot.currentPriceUsd) missingPriceCount += 1;
			const price = Number(lot.currentPriceUsd ?? lot.costBasisPerShareUsd);
			totalEmployerEquityUsd += qty * price;
		}

		const totalEtradeEmployerEquityInr = round2(
			totalEmployerEquityUsd * input.usdInrRate,
		);
		const denominator = Math.max(
			input.totalLiquidNetWorthInr,
			totalEtradeEmployerEquityInr,
			1,
		);
		const concentrationPct = round2(
			(totalEtradeEmployerEquityInr / denominator) * 100,
		);

		// Risk-profile-calibrated single-stock employer concentration policy threshold
		const thresholdByProfile: Record<
			ConcentrationAdvisoryInput["risk_profile"],
			number
		> = {
			conservative: 10,
			moderate: 15,
			aggressive: 25,
		};
		const policyThresholdPct = thresholdByProfile[input.risk_profile];

		// Deterministic confidence score penalized if lots are empty or lack live prices
		let confidenceScore = 0.92;
		if (activeLots.length === 0) {
			confidenceScore = 0.5;
		} else if (missingPriceCount > 0) {
			confidenceScore = round2(
				Math.max(0.55, 0.92 - (missingPriceCount / activeLots.length) * 0.3),
			);
		}

		const belowConfidenceThreshold = confidenceScore < CONFIDENCE_THRESHOLD;
		let recommendation: string;

		if (belowConfidenceThreshold) {
			recommendation =
				"Data completeness is below the automated advisory confidence threshold (missing live market quotes or synced lots). Recommendation downgraded: please refresh E*TRADE holdings and review diversification plans with a SEBI-registered Investment Advisor (RIA) and Chartered Accountant.";
		} else if (concentrationPct > policyThresholdPct) {
			recommendation = `Single-employer equity exposure (${concentrationPct}%) exceeds the ${policyThresholdPct}% guideline for a ${input.risk_profile} risk profile (${input.investment_horizon} horizon). Consider discussing a staged, tax-aware diversification plan (evaluating Indian LTCG 24-month holding period for unlisted/foreign shares and employer trading windows) with your SEBI RIA / CA before manually placing any sale order on E*TRADE.`;
		} else {
			recommendation = `Current E*TRADE employer equity exposure (${concentrationPct}%) is within the ${policyThresholdPct}% concentration guideline for a ${input.risk_profile} risk profile. Continue periodic quarterly monitoring and maintain W-8BEN and Schedule FA compliance.`;
		}

		const factorsConsidered = [
			`risk_profile=${input.risk_profile} (policy_threshold=${policyThresholdPct}%)`,
			`investment_horizon=${input.investment_horizon}`,
			`user_segment=${input.user_segment}`,
			`active_etrade_lots=${activeLots.length}`,
			`employer_equity_concentration_pct=${concentrationPct}%`,
			"correlated_human_capital_risk (salary + employer equity tied to same issuer)",
		];

		const output: ConcentrationAdvisoryOutput = {
			engine_version: SCHEDULE_FA_ENGINE_VERSION,
			model_version: CONCENTRATION_MODEL_VERSION,
			timestamp,
			calculation_timestamp: timestamp,
			risk_profile: input.risk_profile,
			investment_horizon: input.investment_horizon,
			user_segment: input.user_segment,
			recommendation,
			action_requires_confirmation: true,
			human_advisor_review_recommended:
				belowConfidenceThreshold || concentrationPct > policyThresholdPct,
			confidence_score: confidenceScore,
			factors_considered: factorsConsidered,
			inputs_used: {
				totalEtradeEmployerEquityInr,
				totalLiquidNetWorthInr: input.totalLiquidNetWorthInr,
				concentrationPct,
				policyThresholdPct,
				usdInrRate: input.usdInrRate,
				activeLotsCount: activeLots.length,
			},
			formula_applied:
				"concentrationPct = (sum(activeLot.quantity * priceUsd) * usdInrRate) / max(totalLiquidNetWorthInr, totalEtradeEmployerEquityInr) * 100",
			intermediate_steps: [
				`Summed ${activeLots.length} active E*TRADE lot(s) = USD ${round2(totalEmployerEquityUsd)} (INR ${totalEtradeEmployerEquityInr} at ${input.usdInrRate}).`,
				`Concentration ratio = ${concentrationPct}% vs ${input.risk_profile} policy limit of ${policyThresholdPct}%.`,
				`Confidence score = ${confidenceScore} (threshold=${CONFIDENCE_THRESHOLD}).`,
			],
			disclaimers: {
				advisory_nature:
					"FintekPro AI is a Decision Support System only. It does not execute trades on E*TRADE or guarantee financial outcomes. All sale or rebalancing actions require explicit client confirmation and advisor/CA approval.",
				market_volatility:
					"Investments in international equities and foreign currencies (USD/INR) are subject to market volatility, concentration risk, and exchange-rate fluctuations. Past performance is not indicative of future results.",
				tax_and_regulatory:
					"Cross-border RSU/ESPP sales involve Indian capital gains tax, FEMA/LRS repatriation rules, and US withholding/DTAA provisions. Consult a qualified Chartered Accountant before acting.",
			},
		};

		// Mandatory FASP-AI v1.0 audit log
		logger.info("[EtradeScheduleFaEngine] AI_ADVICE_GENERATED", {
			event: "AI_ADVICE_GENERATED",
			user_id: input.userId,
			input_context: {
				risk_profile: input.risk_profile,
				investment_horizon: input.investment_horizon,
				user_segment: input.user_segment,
				concentration_pct: concentrationPct,
			},
			output_summary: recommendation.slice(0, 180),
			model_version: CONCENTRATION_MODEL_VERSION,
			timestamp,
			latency_ms: Date.now() - startMs,
			status: "success",
		});

		return output;
	}
}

export const etradeScheduleFaEngine = new EtradeScheduleFaEngine();
