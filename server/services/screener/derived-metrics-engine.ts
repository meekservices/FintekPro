/* eslint-disable no-console */
import { db } from "../../db";
import {
	screenerFinancials,
	screenerDerivedMetrics,
	listedStocks,
	screenerPriceHistory,
} from "@shared/schema";
import { eq, desc, isNotNull, sql, and } from "drizzle-orm";
import {
	computeReturnSeries,
	computeRiskMetrics,
	computePiotroski,
	computeAltmanZ,
} from "./returns-calculator";
import { FinancialMetricsCalculator } from "../financial-metrics-calculator";
import { valuationConeService } from "./valuation-cone-service";
import { telemetryBus } from "../engine-telemetry-bus";

const finCalc = new FinancialMetricsCalculator();

function clamp(val: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, val));
}

function normalize(
	val: number | null | undefined,
	min: number,
	max: number,
): number {
	if (val == null || Number.isNaN(val)) return 50;
	return clamp(((val - min) / (max - min || 1)) * 100, 0, 100);
}

function safeNum(val: any): number | null {
	if (val == null) return null;
	const n = Number(val);
	return Number.isNaN(n) ? null : n;
}

/**
 * Normalizes a ratio that may be stored either as a decimal (0.24) or percentage (24.0)
 * into a canonical decimal fraction (0.24).
 *
 * @param val - Numeric value or null
 * @returns Decimal ratio or null
 */
function toDecimalRatio(val: number | null): number | null {
	if (val == null || !Number.isFinite(val)) return null;
	return Math.abs(val) > 1.5 ? val / 100 : val;
}

export async function calculateDerivedMetrics(symbol: string): Promise<void> {
	const finRows = await db
		.select()
		.from(screenerFinancials)
		.where(eq(screenerFinancials.symbol, symbol))
		.orderBy(desc(screenerFinancials.fiscalYear))
		.limit(2);
	const financials = finRows[0];
	const prevFinancials = finRows[1] ?? null;

	const [stockRow] = await db
		.select()
		.from(listedStocks)
		.where(eq(listedStocks.symbol, symbol))
		.limit(1);

	// Fallback to listed_stocks if screener_financials is not populated yet
	let finObj: any = financials;
	if (!finObj && stockRow) {
		finObj = {
			fiscalYear: new Date().getFullYear(),
			peRatio: stockRow.peRatio,
			pbRatio: stockRow.pbRatio,
			roe: stockRow.roe ? String(Number(stockRow.roe) / 100) : null,
			roce: stockRow.roce ? String(Number(stockRow.roce) / 100) : null,
			dividendYield: stockRow.dividendYield ? String(Number(stockRow.dividendYield) / 100) : null,
			revenueGrowth: null,
			earningsGrowth: null,
			netProfitMargin: null,
			operatingMargin: null,
			debtToEquity: null,
			currentRatio: null,
			roa: null,
		};
	}

	if (!finObj) return;

	const growthRows = await db.execute(
		sql`SELECT * FROM screener_growth_metrics WHERE symbol = ${symbol} ORDER BY date DESC LIMIT 1`,
	);
	const growthData = (growthRows as any).rows?.[0] || null;

	const keyMetricRows = await db.execute(
		sql`SELECT * FROM screener_key_metrics WHERE symbol = ${symbol} ORDER BY date DESC LIMIT 1`,
	);
	const keyMetricData = (keyMetricRows as any).rows?.[0] || null;

	const dcfRows = await db.execute(
		sql`SELECT * FROM screener_dcf_valuations WHERE symbol = ${symbol} ORDER BY date DESC LIMIT 1`,
	);
	const dcfData = (dcfRows as any).rows?.[0] || null;

	const ratingRows = await db.execute(
		sql`SELECT * FROM screener_company_ratings WHERE symbol = ${symbol} ORDER BY date DESC LIMIT 1`,
	);
	const ratingData = (ratingRows as any).rows?.[0] || null;

	const revGrowth =
		safeNum(growthData?.revenue_growth) ?? safeNum(finObj.revenueGrowth);
	const earnGrowth =
		safeNum(growthData?.net_income_growth) ??
		safeNum(finObj.earningsGrowth);
	const fcfGrowth = safeNum(growthData?.free_cash_flow_growth);
	const epsGrowth = safeNum(growthData?.eps_growth);
	// Phase 2b: ret1y/3y/5y removed from screener_financials — always null, real values from OHLCV nightly
	const ret1y = null;
	const ret3y = null;
	const ret5y = null;
	const roe = safeNum(keyMetricData?.roe) ?? safeNum(finObj.roe);
	const roa = safeNum(finObj.roa);
	const roic = safeNum(keyMetricData?.roic);
	const npm = safeNum(finObj.netProfitMargin);
	const opm = safeNum(finObj.operatingMargin);
	const pe = safeNum(keyMetricData?.pe_ratio) ?? safeNum(finObj.peRatio);
	const pb = safeNum(keyMetricData?.pb_ratio) ?? safeNum(finObj.pbRatio);
	const de =
		safeNum(keyMetricData?.debt_to_equity) ?? safeNum(finObj.debtToEquity);
	const cr =
		safeNum(keyMetricData?.current_ratio) ?? safeNum(finObj.currentRatio);
	const divYield =
		safeNum(keyMetricData?.dividend_yield) ?? safeNum(finObj.dividendYield);
	const grahamNumber = safeNum(keyMetricData?.graham_number);

	// Phase 2b: hasReturns now false at this stage; OHLCV pass will overwrite returns nightly
	const hasReturns = false;
	const hasEnrichedGrowth = fcfGrowth != null || epsGrowth != null;
	const hasFundamentals = revGrowth != null || earnGrowth != null;

	let growthScore: number;
	if (hasReturns && hasFundamentals) {
		const retScore = clamp(
			normalize(ret1y, -0.3, 0.5) * 0.4 +
				normalize(ret3y, -0.2, 1.5) * 0.3 +
				normalize(ret5y, -0.1, 3.0) * 0.3,
			0,
			100,
		);
		let fundScore: number;
		if (hasEnrichedGrowth) {
			fundScore = clamp(
				normalize(revGrowth, -0.2, 0.5) * 0.3 +
					normalize(earnGrowth, -0.3, 0.6) * 0.3 +
					normalize(fcfGrowth, -0.3, 0.5) * 0.2 +
					normalize(epsGrowth, -0.3, 0.6) * 0.2,
				0,
				100,
			);
		} else {
			fundScore = clamp(
				normalize(revGrowth, -0.2, 0.5) * 0.5 +
					normalize(earnGrowth, -0.3, 0.6) * 0.5,
				0,
				100,
			);
		}
		growthScore = clamp(fundScore * 0.5 + retScore * 0.5, 0, 100);
	} else if (hasReturns) {
		growthScore = clamp(
			normalize(ret1y, -0.3, 0.5) * 0.4 +
				normalize(ret3y, -0.2, 1.5) * 0.3 +
				normalize(ret5y, -0.1, 3.0) * 0.3,
			0,
			100,
		);
	} else {
		growthScore = clamp(
			normalize(revGrowth, -0.2, 0.5) * 0.5 +
				normalize(earnGrowth, -0.3, 0.6) * 0.5,
			0,
			100,
		);
	}

	const qualityScore =
		roic != null
			? clamp(
					normalize(roe, 0, 0.35) * 0.25 +
						normalize(roa, 0, 0.2) * 0.15 +
						normalize(roic, 0, 0.25) * 0.15 +
						normalize(npm, 0, 0.3) * 0.225 +
						normalize(opm, 0, 0.35) * 0.225,
					0,
					100,
				)
			: clamp(
					normalize(roe, 0, 0.35) * 0.3 +
						normalize(roa, 0, 0.2) * 0.2 +
						normalize(npm, 0, 0.3) * 0.25 +
						normalize(opm, 0, 0.35) * 0.25,
					0,
					100,
				);

	const dcfValue = safeNum(dcfData?.dcf);
	const stockPrice = safeNum(dcfData?.stock_price);
	const dcfUpside =
		dcfValue != null && stockPrice != null && stockPrice > 0
			? (dcfValue - stockPrice) / stockPrice
			: null;

	// Negative P/E = loss-making company → score 0 (not a value pick)
	// Negative P/B = negative book value (distressed) → score 0
	const peScore = pe != null ? (pe <= 0 ? 0 : normalize(50 - pe, -50, 50)) : 50;
	const pbScore = pb != null ? (pb <= 0 ? 0 : normalize(5 - pb, -5, 5)) : 50;
	const dyScore = divYield != null ? normalize(divYield, 0, 0.08) : 50;
	const dcfScore = dcfUpside != null ? normalize(dcfUpside, -0.5, 1.0) : null;

	const valueScore =
		dcfScore != null
			? clamp(
					peScore * 0.3 + pbScore * 0.2 + dyScore * 0.2 + dcfScore * 0.3,
					0,
					100,
				)
			: clamp(peScore * 0.4 + pbScore * 0.3 + dyScore * 0.3, 0, 100);

	const deScore = de != null ? normalize(2 - de, -3, 3) : 50;
	const crScore = cr != null ? normalize(cr, 0, 3) : 50;
	const riskScore = clamp(deScore * 0.5 + crScore * 0.5, 0, 100);

	// Momentum Score (ret1y 60%, ret3m 40% normalized against Indian equity markets)
	let ret1yVal: number | null = null;
	let ret3mVal: number | null = null;
	try {
		const existingRet = await db.execute(
			sql`SELECT return_1y, return_3m FROM screener_derived_metrics WHERE symbol = ${symbol} LIMIT 1`,
		);
		const row = (existingRet as any).rows?.[0];
		if (row) {
			ret1yVal = safeNum(row.return_1y);
			ret3mVal = safeNum(row.return_3m);
		}
	} catch {}

	const m1yScore = ret1yVal != null ? normalize(ret1yVal, -0.20, 0.40) : (revGrowth != null ? normalize(revGrowth, -0.15, 0.35) : 50);
	const m3mScore = ret3mVal != null ? normalize(ret3mVal, -0.10, 0.20) : 50;
	const momentumScore = clamp(m1yScore * 0.60 + m3mScore * 0.40, 0, 100);

	// Unified 5-Pillar Model: Quality 25%, Growth 20%, Value 20%, Momentum 20%, Risk 15% = 100%
	const compositeScore = clamp(
		qualityScore * 0.25 +
			growthScore * 0.20 +
			valueScore * 0.20 +
			momentumScore * 0.20 +
			riskScore * 0.15,
		0,
		100,
	);

	let fintekRating = 3;
	if (compositeScore >= 75) fintekRating = 5;
	else if (compositeScore >= 60) fintekRating = 4;
	else if (compositeScore >= 40) fintekRating = 3;
	else if (compositeScore >= 20) fintekRating = 2;
	else fintekRating = 1;

	// ── Advanced Micro Factors (Forensic, Liquidity, Capital Allocation) ──
	const rawTotalAssets = safeNum(finObj.totalAssets);
	const rawTotalEquity = safeNum(finObj.totalEquity);
	const netIncome = safeNum(finObj.netIncome);
	const ocf = safeNum(finObj.operatingCashFlow);
	const fcf = safeNum(finObj.freeCashFlow);
	const rev = safeNum(finObj.revenue);
	const rawDebt = safeNum(finObj.totalDebt);
	const grossMarginVal = safeNum(finObj.grossMargin);
	const opMarginDecimal = toDecimalRatio(opm);
	const roaDecimal = toDecimalRatio(roa);
	const roeDecimal = toDecimalRatio(roe);
	const marketCapVal = safeNum(stockRow?.marketCapValue);

	// Accounting-identity fallback when total_assets is NULL in screener_financials:
	//   1) Net Income / ROA   (ROA = NI / Total Assets)
	//   2) Equity + Debt      (Equity = totalEquity or NI / ROE; Debt = totalDebt or Equity * D/E)
	const derivedEquity =
		rawTotalEquity ??
		(netIncome != null && netIncome > 0 && roeDecimal != null && roeDecimal > 0
			? netIncome / roeDecimal
			: null);
	const debt =
		rawDebt ??
		(derivedEquity != null && de != null && de >= 0 ? derivedEquity * de : null);
	const totalAssets =
		rawTotalAssets ??
		(netIncome != null && netIncome > 0 && roaDecimal != null && roaDecimal > 0
			? netIncome / roaDecimal
			: derivedEquity != null && derivedEquity > 0
				? derivedEquity + Math.max(0, debt ?? 0)
				: null);

	// 1. Sloan Accrual Ratio = (Net Income - OCF) / Total Assets
	const sloanAccrual = (netIncome != null && ocf != null && totalAssets != null && totalAssets > 0)
		? finCalc.calculateAccrualRatio(netIncome, ocf, totalAssets)
		: null;

	// 2. Cash Flow Conversion = OCF / Net Income (fallback: FCF / Net Income)
	const cashFlowConv = (ocf != null && netIncome != null && netIncome > 0)
		? finCalc.calculateCashFlowConversion(ocf, netIncome)
		: (fcf != null && netIncome != null && netIncome > 0)
			? finCalc.calculateCashFlowConversion(fcf, netIncome)
			: null;

	// 3. CFO to EBITDA
	const ebitdaVal = safeNum(keyMetricData?.ebitda)
		?? (opMarginDecimal != null && rev != null ? opMarginDecimal * rev : null);
	const cfoEbitda = (ocf != null && ebitdaVal != null && ebitdaVal > 0)
		? finCalc.calculateCfoToEbitda(ocf, ebitdaVal)
		: null;

	// 4. EVA Spread = (ROIC or ROCE) - WACC (11.5% India equity hurdle rate), stored as decimal ratio
	const roicOrRoce = toDecimalRatio(roic) ?? toDecimalRatio(safeNum(finObj.roce));
	const evaSpread = roicOrRoce != null
		? Number(clamp(roicOrRoce - 0.115, -9.9999, 9.9999).toFixed(4))
		: null;

	// 5. Beneish M-Score (8-variable forensic model with YoY prior period when available)
	const currentFinData = {
		revenue: rev ?? undefined,
		netIncome: netIncome ?? undefined,
		operatingCashFlow: ocf ?? undefined,
		totalAssets: totalAssets ?? undefined,
		totalDebt: debt ?? undefined,
		currentAssets: cr != null && totalAssets != null ? totalAssets * 0.4 : undefined,
		receivables: safeNum(keyMetricData?.receivables) ?? undefined,
		grossProfit: grossMarginVal != null && rev != null ? (toDecimalRatio(grossMarginVal) ?? grossMarginVal) * rev : undefined,
		depreciation: safeNum(finObj.capitalExpenditure) != null ? safeNum(finObj.capitalExpenditure)! * 0.5 : undefined,
	};
	const prevRev = safeNum(prevFinancials?.revenue);
	const prevAssets = safeNum(prevFinancials?.totalAssets);
	const prevGrossMargin = safeNum(prevFinancials?.grossMargin);
	const prevFinData = prevFinancials && prevRev != null && prevAssets != null
		? {
			revenue: prevRev,
			netIncome: safeNum(prevFinancials.netIncome) ?? undefined,
			operatingCashFlow: safeNum(prevFinancials.operatingCashFlow) ?? undefined,
			totalAssets: prevAssets,
			totalDebt: safeNum(prevFinancials.totalDebt) ?? undefined,
			currentAssets: safeNum(prevFinancials.currentRatio) != null ? prevAssets * 0.4 : undefined,
			grossProfit: prevGrossMargin != null ? (toDecimalRatio(prevGrossMargin) ?? prevGrossMargin) * prevRev : undefined,
			depreciation: safeNum(prevFinancials.capitalExpenditure) != null ? safeNum(prevFinancials.capitalExpenditure)! * 0.5 : undefined,
		}
		: undefined;
	const beneishM = finCalc.calculateBeneishMScore(currentFinData, prevFinData);

	// 6. Piotroski F-Score (0–9, decoupled from OHLCV)
	const hasPiotroskiInputs =
		roa != null || ocf != null || netIncome != null || totalAssets != null || grossMarginVal != null || cr != null;
	const piotroski = hasPiotroskiInputs
		? computePiotroski(
			{
				roa,
				operatingCashFlow: ocf,
				netIncome,
				totalDebt: debt,
				totalAssets,
				currentRatio: cr,
				grossMargin: grossMarginVal,
				revenue: rev,
			},
			{
				roa: safeNum(prevFinancials?.roa),
				totalDebt: safeNum(prevFinancials?.totalDebt),
				totalAssets: prevAssets,
				currentRatio: safeNum(prevFinancials?.currentRatio),
				grossMargin: prevGrossMargin,
				revenue: prevRev,
			},
		)
		: null;

	// 7. Altman Z-Score (unit-safe X4 via P/B / D/E when debt/marketCap scales differ)
	const ebitVal = opMarginDecimal != null && rev != null ? opMarginDecimal * rev : null;
	const mcapToDebtUnitsSafe =
		pb != null && pb > 0 && de != null && de > 0
			? pb / de
			: marketCapVal != null && marketCapVal > 0 && debt != null && debt > 0
				? (totalAssets != null && totalAssets < 1e6 ? (marketCapVal / 1e7) / debt : marketCapVal / debt)
				: null;
	const altmanZ = totalAssets != null && totalAssets > 0 && (rev != null || ebitVal != null)
		? computeAltmanZ({
			workingCapital: null,
			totalAssets,
			retainedEarnings: null,
			ebit: ebitVal,
			marketCap: mcapToDebtUnitsSafe != null && debt != null && debt > 0 ? mcapToDebtUnitsSafe * debt : marketCapVal,
			totalLiabilities: debt,
			revenue: rev,
		})
		: null;

	// Valuation Cone (Phase 2 Trendlyne/Tijori peer parity)
	let valuationConeStatus: string | null = null;
	let peMedian3Y: number | null = null;
	let peMedian5Y: number | null = null;
	try {
		const cone = await valuationConeService.getValuationCone(symbol, false);
		if (cone?.pe3Y) {
			valuationConeStatus = cone.pe3Y.valuationStatus;
			peMedian3Y = cone.pe3Y.median;
		}
		if (cone?.pe5Y) {
			peMedian5Y = cone.pe5Y.median;
		}
	} catch {
		// Non-fatal fallback
	}

	const values = {
		symbol,
		growthScore: growthScore.toFixed(2),
		qualityScore: qualityScore.toFixed(2),
		valueScore: valueScore.toFixed(2),
		riskScore: riskScore.toFixed(2),
		momentumScore: momentumScore.toFixed(2),
		compositeScore: compositeScore.toFixed(2),
		fintekRating,
		revenueGrowth3Y: revGrowth != null ? revGrowth.toFixed(4) : null,
		earningsGrowth3Y: earnGrowth != null ? earnGrowth.toFixed(4) : null,
		...(piotroski != null ? { piotroskiScore: piotroski.score, piotroskiDetails: piotroski.details } : {}),
		...(altmanZ != null ? { altmanZScore: clamp(altmanZ.score, -99.99, 99.99).toFixed(4) } : {}),
		beneishMScore: beneishM != null ? clamp(beneishM, -999.9999, 999.9999).toFixed(4) : null,
		sloanAccrualRatio: sloanAccrual != null ? clamp(sloanAccrual, -999.9999, 999.9999).toFixed(4) : null,
		cashFlowConversionRatio: cashFlowConv != null ? clamp(cashFlowConv, -999.9999, 999.9999).toFixed(4) : null,
		cfoToEbitda: cfoEbitda != null ? clamp(cfoEbitda, -999.9999, 999.9999).toFixed(4) : null,
		evaSpread: evaSpread != null ? evaSpread.toFixed(4) : null,
		scoringMetadata: {
			peScore: Math.round(peScore),
			pbScore: Math.round(pbScore),
			dyScore: Math.round(dyScore),
			valuationStatus: valuationConeStatus,
			peMedian3Y,
			peMedian5Y,
			dcfScore: dcfScore != null ? Math.round(dcfScore) : null,
			dcfUpside: dcfUpside != null ? +(dcfUpside * 100).toFixed(1) : null,
			deScore: Math.round(deScore),
			crScore: Math.round(crScore),
			roicScore: roic != null ? Math.round(normalize(roic, 0, 0.25)) : null,
			fcfGrowthScore:
				fcfGrowth != null ? Math.round(normalize(fcfGrowth, -0.3, 0.5)) : null,
			ret1yScore:
				ret1y != null ? Math.round(normalize(ret1y, -0.3, 0.5)) : null,
			ret3yScore:
				ret3y != null ? Math.round(normalize(ret3y, -0.2, 1.5)) : null,
			ret5yScore:
				ret5y != null ? Math.round(normalize(ret5y, -0.1, 3.0)) : null,
			fmpRating: ratingData?.rating ?? null,
			fmpRatingScore: safeNum(ratingData?.rating_score),
			grahamNumber: grahamNumber,
			hasReturnData: hasReturns,
			hasEnrichedGrowth,
			hasDCF: dcfData != null,
			calculatedAt: new Date().toISOString(),
		},
		lastCalculated: new Date(),
	};

	const [existing] = await db
		.select({ id: screenerDerivedMetrics.id })
		.from(screenerDerivedMetrics)
		.where(eq(screenerDerivedMetrics.symbol, symbol))
		.limit(1);

	if (existing) {
		await db
			.update(screenerDerivedMetrics)
			.set(values)
			.where(eq(screenerDerivedMetrics.id, existing.id));
	} else {
		await db.insert(screenerDerivedMetrics).values(values);
	}
}

export async function recalculateAllMetrics(): Promise<{
	processed: number;
	errors: number;
}> {
	const t0 = Date.now();
	let processed = 0;
	let errors = 0;

	try {
		const result = await db.execute(sql`
      INSERT INTO screener_derived_metrics (symbol, growth_score, quality_score, value_score, risk_score, momentum_score, composite_score, fintek_rating, last_calculated)
      SELECT
        sf.symbol,
        ROUND(LEAST(100, GREATEST(0,
          (CASE WHEN sf.revenue_growth IS NOT NULL THEN LEAST(100, GREATEST(0, ((sf.revenue_growth::numeric + 0.2) / 0.7) * 100)) ELSE 50 END) * 0.5 +
          (CASE WHEN sf.earnings_growth IS NOT NULL THEN LEAST(100, GREATEST(0, ((sf.earnings_growth::numeric + 0.3) / 0.9) * 100)) ELSE 50 END) * 0.5
        )), 2) as growth_score,
        ROUND(LEAST(100, GREATEST(0,
          (CASE WHEN sf.roe IS NOT NULL THEN LEAST(100, GREATEST(0, (sf.roe::numeric / 0.35) * 100)) ELSE 50 END) * 0.3 +
          (CASE WHEN sf.roa IS NOT NULL THEN LEAST(100, GREATEST(0, (sf.roa::numeric / 0.2) * 100)) ELSE 50 END) * 0.2 +
          (CASE WHEN sf.net_profit_margin IS NOT NULL THEN LEAST(100, GREATEST(0, (sf.net_profit_margin::numeric / 0.3) * 100)) ELSE 50 END) * 0.25 +
          (CASE WHEN sf.operating_margin IS NOT NULL THEN LEAST(100, GREATEST(0, (sf.operating_margin::numeric / 0.35) * 100)) ELSE 50 END) * 0.25
        )), 2) as quality_score,
        ROUND(LEAST(100, GREATEST(0,
          (CASE WHEN sf.pe_ratio IS NOT NULL AND sf.pe_ratio::numeric > 0 THEN LEAST(100, GREATEST(0, ((50 - sf.pe_ratio::numeric + 50) / 100) * 100)) WHEN sf.pe_ratio IS NOT NULL THEN 0 ELSE 50 END) * 0.4 +
          (CASE WHEN sf.pb_ratio IS NOT NULL AND sf.pb_ratio::numeric > 0 THEN LEAST(100, GREATEST(0, ((5 - sf.pb_ratio::numeric + 5) / 10) * 100)) WHEN sf.pb_ratio IS NOT NULL THEN 0 ELSE 50 END) * 0.3 +
          (CASE WHEN sf.dividend_yield IS NOT NULL THEN LEAST(100, GREATEST(0, (sf.dividend_yield::numeric / 0.08) * 100)) ELSE 50 END) * 0.3
        )), 2) as value_score,
        ROUND(LEAST(100, GREATEST(0,
          (CASE WHEN sf.debt_to_equity IS NOT NULL THEN LEAST(100, GREATEST(0, ((2 - sf.debt_to_equity::numeric + 3) / 6) * 100)) ELSE 50 END) * 0.5 +
          (CASE WHEN sf.current_ratio IS NOT NULL THEN LEAST(100, GREATEST(0, (sf.current_ratio::numeric / 3) * 100)) ELSE 50 END) * 0.5
        )), 2) as risk_score,
        50 as momentum_score,
        50 as composite_score,
        3 as fintek_rating,
        NOW() as last_calculated
      FROM screener_financials sf
      INNER JOIN screener_stocks ss ON ss.symbol = sf.symbol AND ss.is_active = true
      WHERE NOT EXISTS (SELECT 1 FROM screener_derived_metrics dm WHERE dm.symbol = sf.symbol)
    `);
		// Note: The INSERT uses sf.return_1y only as a fallback; the dynamic return
		// computation pass below will overwrite with OHLCV-computed returns.
		const inserted = (result as any)?.rowCount || 0;

		// Bulk UPDATE scores using screener_financials + any existing return data in derived_metrics
		const updateResult = await db.execute(sql`
      UPDATE screener_derived_metrics dm SET
        growth_score = sub.growth_score,
        quality_score = sub.quality_score,
        value_score = sub.value_score,
        risk_score = sub.risk_score,
        momentum_score = sub.momentum_score,
        composite_score = ROUND(sub.quality_score * 0.25 + sub.growth_score * 0.20 + sub.value_score * 0.20 + sub.momentum_score * 0.20 + sub.risk_score * 0.15, 2),
        fintek_rating = CASE
          WHEN (sub.quality_score * 0.25 + sub.growth_score * 0.20 + sub.value_score * 0.20 + sub.momentum_score * 0.20 + sub.risk_score * 0.15) >= 75 THEN 5
          WHEN (sub.quality_score * 0.25 + sub.growth_score * 0.20 + sub.value_score * 0.20 + sub.momentum_score * 0.20 + sub.risk_score * 0.15) >= 60 THEN 4
          WHEN (sub.quality_score * 0.25 + sub.growth_score * 0.20 + sub.value_score * 0.20 + sub.momentum_score * 0.20 + sub.risk_score * 0.15) >= 40 THEN 3
          WHEN (sub.quality_score * 0.25 + sub.growth_score * 0.20 + sub.value_score * 0.20 + sub.momentum_score * 0.20 + sub.risk_score * 0.15) >= 20 THEN 2
          ELSE 1
        END,
        last_calculated = NOW()
      FROM (
        SELECT
          sf.symbol,
          ROUND(LEAST(100, GREATEST(0,
            (CASE WHEN sf.revenue_growth IS NOT NULL THEN LEAST(100, GREATEST(0, ((sf.revenue_growth::numeric + 0.2) / 0.7) * 100)) ELSE 50 END) * 0.5 +
            (CASE WHEN sf.earnings_growth IS NOT NULL THEN LEAST(100, GREATEST(0, ((sf.earnings_growth::numeric + 0.3) / 0.9) * 100)) ELSE 50 END) * 0.5
          )), 2) as growth_score,
          ROUND(LEAST(100, GREATEST(0,
            (CASE WHEN sf.roe IS NOT NULL THEN LEAST(100, GREATEST(0, (sf.roe::numeric / 0.35) * 100)) ELSE 50 END) * 0.3 +
            (CASE WHEN sf.roa IS NOT NULL THEN LEAST(100, GREATEST(0, (sf.roa::numeric / 0.2) * 100)) ELSE 50 END) * 0.2 +
            (CASE WHEN sf.net_profit_margin IS NOT NULL THEN LEAST(100, GREATEST(0, (sf.net_profit_margin::numeric / 0.3) * 100)) ELSE 50 END) * 0.25 +
            (CASE WHEN sf.operating_margin IS NOT NULL THEN LEAST(100, GREATEST(0, (sf.operating_margin::numeric / 0.35) * 100)) ELSE 50 END) * 0.25
          )), 2) as quality_score,
          ROUND(LEAST(100, GREATEST(0,
            (CASE WHEN sf.pe_ratio IS NOT NULL AND sf.pe_ratio::numeric > 0 THEN LEAST(100, GREATEST(0, ((50 - sf.pe_ratio::numeric + 50) / 100) * 100)) WHEN sf.pe_ratio IS NOT NULL THEN 0 ELSE 50 END) * 0.4 +
            (CASE WHEN sf.pb_ratio IS NOT NULL AND sf.pb_ratio::numeric > 0 THEN LEAST(100, GREATEST(0, ((5 - sf.pb_ratio::numeric + 5) / 10) * 100)) WHEN sf.pb_ratio IS NOT NULL THEN 0 ELSE 50 END) * 0.3 +
            (CASE WHEN sf.dividend_yield IS NOT NULL THEN LEAST(100, GREATEST(0, (sf.dividend_yield::numeric / 0.08) * 100)) ELSE 50 END) * 0.3
          )), 2) as value_score,
          ROUND(LEAST(100, GREATEST(0,
            (CASE WHEN sf.debt_to_equity IS NOT NULL THEN LEAST(100, GREATEST(0, ((2 - sf.debt_to_equity::numeric + 3) / 6) * 100)) ELSE 50 END) * 0.5 +
            (CASE WHEN sf.current_ratio IS NOT NULL THEN LEAST(100, GREATEST(0, (sf.current_ratio::numeric / 3) * 100)) ELSE 50 END) * 0.5
          )), 2) as risk_score,
          ROUND(LEAST(100, GREATEST(0,
            (CASE WHEN dm2.return_1y IS NOT NULL THEN LEAST(100, GREATEST(0, ((dm2.return_1y::numeric + 0.20) / 0.60) * 100))
                  WHEN sf.revenue_growth IS NOT NULL THEN LEAST(100, GREATEST(0, ((sf.revenue_growth::numeric + 0.15) / 0.50) * 100))
                  ELSE 50 END) * 0.60 +
            (CASE WHEN dm2.return_3m IS NOT NULL THEN LEAST(100, GREATEST(0, ((dm2.return_3m::numeric + 0.10) / 0.30) * 100))
                  ELSE 50 END) * 0.40
          )), 2) as momentum_score
        FROM screener_financials sf
        INNER JOIN screener_stocks ss ON ss.symbol = sf.symbol AND ss.is_active = true
        LEFT JOIN screener_derived_metrics dm2 ON dm2.symbol = sf.symbol
      ) sub
      WHERE dm.symbol = sub.symbol
    `);
		processed = (updateResult as any)?.rowCount || 0;

		console.log(
			`[DerivedMetrics] Bulk recalculation: ${inserted} inserted, ${processed} updated`,
		);

		// ── Step 1b: Bulk Forensic Metrics Pass (decoupled from OHLCV) ──────────────
		// Populates Piotroski F-Score, Altman Z-Score, Sloan Accrual, Cash Conversion,
		// CFO/EBITDA, and EVA Spread across all symbols with screener_financials/key_metrics.
		try {
			const forensicResult = await db.execute(sql`
				WITH ranked_fin AS (
					SELECT
						symbol,
						roa::numeric AS roa,
						roce::numeric AS roce,
						operating_cash_flow::numeric AS ocf,
						free_cash_flow::numeric AS fcf,
						net_income::numeric AS net_income,
						total_debt::numeric AS total_debt,
						total_assets::numeric AS total_assets,
						current_ratio::numeric AS current_ratio,
						gross_margin::numeric AS gross_margin,
						operating_margin::numeric AS operating_margin,
						revenue::numeric AS revenue,
						ROW_NUMBER() OVER (PARTITION BY symbol ORDER BY fiscal_year DESC NULLS LAST) AS rn
					FROM screener_financials
				),
				latest_km AS (
					SELECT DISTINCT ON (symbol)
						symbol,
						roic::numeric AS roic,
						ebitda::numeric AS ebitda
					FROM screener_key_metrics
					ORDER BY symbol, date DESC
				),
				calc AS (
					SELECT
						c.symbol,
						CASE
							WHEN c.roa IS NOT NULL OR c.ocf IS NOT NULL OR c.net_income IS NOT NULL OR c.total_assets IS NOT NULL THEN
								(CASE WHEN COALESCE(c.roa, 0) > 0 THEN 1 ELSE 0 END)
								+ (CASE WHEN COALESCE(c.ocf, 0) > 0 THEN 1 ELSE 0 END)
								+ (CASE WHEN c.roa IS NOT NULL AND p.roa IS NOT NULL AND c.roa > p.roa THEN 1 ELSE 0 END)
								+ (CASE WHEN c.ocf IS NOT NULL AND c.net_income IS NOT NULL AND c.total_assets > 0 AND (c.ocf / c.total_assets) > (c.net_income / c.total_assets) THEN 1 ELSE 0 END)
								+ (CASE WHEN c.total_debt IS NOT NULL AND p.total_debt IS NOT NULL AND c.total_assets > 0 AND p.total_assets > 0 AND (c.total_debt / c.total_assets) < (p.total_debt / p.total_assets) THEN 1 ELSE 0 END)
								+ (CASE WHEN c.current_ratio IS NOT NULL AND p.current_ratio IS NOT NULL AND c.current_ratio > p.current_ratio THEN 1 ELSE 0 END)
								+ 1
								+ (CASE WHEN c.gross_margin IS NOT NULL AND p.gross_margin IS NOT NULL AND c.gross_margin > p.gross_margin THEN 1 ELSE 0 END)
								+ (CASE WHEN c.revenue IS NOT NULL AND p.revenue IS NOT NULL AND c.total_assets > 0 AND p.total_assets > 0 AND (c.revenue / c.total_assets) > (p.revenue / p.total_assets) THEN 1 ELSE 0 END)
							ELSE NULL
						END AS piotroski_score,
						CASE
							WHEN c.total_assets IS NOT NULL AND c.total_assets > 0 AND (c.revenue IS NOT NULL OR c.operating_margin IS NOT NULL) THEN
								ROUND(LEAST(99.99, GREATEST(-99.99,
									3.3 * COALESCE(
										CASE WHEN c.operating_margin IS NOT NULL AND c.revenue IS NOT NULL
											THEN (CASE WHEN ABS(c.operating_margin) > 1.5 THEN c.operating_margin / 100.0 ELSE c.operating_margin END) * c.revenue / c.total_assets
											ELSE NULL END, 0
									)
									+ 0.6 * COALESCE(
										CASE WHEN ls.market_cap_value::numeric > 0 AND c.total_debt > 0
											THEN ls.market_cap_value::numeric / c.total_debt
											ELSE NULL END, 0
									)
									+ 1.0 * COALESCE(c.revenue / c.total_assets, 0)
								)), 4)
							ELSE NULL
						END AS altman_z_score,
						CASE
							WHEN c.net_income IS NOT NULL AND c.ocf IS NOT NULL AND c.total_assets IS NOT NULL AND c.total_assets > 0 THEN
								ROUND(LEAST(999.9999, GREATEST(-999.9999, (c.net_income - c.ocf) / c.total_assets)), 4)
							ELSE NULL
						END AS sloan_accrual_ratio,
						CASE
							WHEN COALESCE(c.ocf, c.fcf) IS NOT NULL AND c.net_income IS NOT NULL AND c.net_income > 0 THEN
								ROUND(LEAST(999.9999, GREATEST(-999.9999, COALESCE(c.ocf, c.fcf) / c.net_income)), 4)
							ELSE NULL
						END AS cash_flow_conversion_ratio,
						CASE
							WHEN c.ocf IS NOT NULL AND COALESCE(
								km.ebitda,
								CASE WHEN c.operating_margin IS NOT NULL AND c.revenue IS NOT NULL
									THEN (CASE WHEN ABS(c.operating_margin) > 1.5 THEN c.operating_margin / 100.0 ELSE c.operating_margin END) * c.revenue
									ELSE NULL END
							) > 0 THEN
								ROUND(LEAST(999.9999, GREATEST(-999.9999, c.ocf / COALESCE(
									km.ebitda,
									(CASE WHEN ABS(c.operating_margin) > 1.5 THEN c.operating_margin / 100.0 ELSE c.operating_margin END) * c.revenue
								))), 4)
							ELSE NULL
						END AS cfo_to_ebitda,
						CASE
							WHEN COALESCE(km.roic, c.roce, ls.roce::numeric) IS NOT NULL THEN
								ROUND(LEAST(9.9999, GREATEST(-9.9999,
									(CASE WHEN ABS(COALESCE(km.roic, c.roce, ls.roce::numeric)) > 1.5
										THEN COALESCE(km.roic, c.roce, ls.roce::numeric) / 100.0
										ELSE COALESCE(km.roic, c.roce, ls.roce::numeric) END) - 0.115
								)), 4)
							ELSE NULL
						END AS eva_spread
					FROM ranked_fin c
					LEFT JOIN ranked_fin p ON p.symbol = c.symbol AND p.rn = 2
					LEFT JOIN latest_km km ON km.symbol = c.symbol
					LEFT JOIN listed_stocks ls ON ls.symbol = c.symbol
					WHERE c.rn = 1
				)
				UPDATE screener_derived_metrics dm SET
					piotroski_score            = COALESCE(calc.piotroski_score, dm.piotroski_score),
					altman_z_score             = COALESCE(calc.altman_z_score, dm.altman_z_score),
					sloan_accrual_ratio        = COALESCE(calc.sloan_accrual_ratio, dm.sloan_accrual_ratio),
					cash_flow_conversion_ratio = COALESCE(calc.cash_flow_conversion_ratio, dm.cash_flow_conversion_ratio),
					cfo_to_ebitda              = COALESCE(calc.cfo_to_ebitda, dm.cfo_to_ebitda),
					eva_spread                 = COALESCE(calc.eva_spread, dm.eva_spread),
					last_calculated            = NOW()
				FROM calc
				WHERE dm.symbol = calc.symbol
			`);
			const forensicCount = (forensicResult as any)?.rowCount || 0;
			console.log(`[DerivedMetrics] Bulk forensic pass: ${forensicCount} rows updated`);
		} catch (forErr: any) {
			console.error("[DerivedMetrics] Bulk forensic pass error:", forErr?.message);
		}
	} catch (err: any) {
		const pgMsg = err?.cause?.message ?? err?.cause ?? "unknown";
		const pgCode = err?.cause?.code ?? "";
		console.error(`[DerivedMetrics] Bulk recalculation error [PG ${pgCode}]: ${pgMsg}`);
		errors++;
	}

	// ── Step 2: Normalize market_cap_category ─────────────────────────────────────────────
	// Fixes: 'Micro Cap' → 'micro', 'Small Cap' → 'small', etc. (listed_stocks seed uses
	// title-case labels; FMP enrichment uses lowercase codes). Also recomputes from
	// market_cap_value for rows where category is NULL or still wrong.
	try {
		await db.execute(sql`
      UPDATE listed_stocks SET market_cap_category =
        CASE
          WHEN LOWER(market_cap_category) IN ('mega cap','mega')    THEN 'mega'
          WHEN LOWER(market_cap_category) IN ('large cap','large')  THEN 'large'
          WHEN LOWER(market_cap_category) IN ('mid cap','mid')      THEN 'mid'
          WHEN LOWER(market_cap_category) IN ('small cap','small')  THEN 'small'
          WHEN LOWER(market_cap_category) IN ('micro cap','micro')  THEN 'micro'
          -- Recompute from market_cap_value for NULL or unrecognised labels
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >= 1000000000000 THEN 'mega'
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >= 200000000000  THEN 'large'
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >= 50000000000   THEN 'mid'
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >= 5000000000    THEN 'small'
          WHEN market_cap_value IS NOT NULL AND market_cap_value::numeric >  0             THEN 'micro'
          ELSE market_cap_category
        END
      WHERE is_active = true
        AND (
          -- Already wrong case
          market_cap_category ~ '[A-Z ]'
          -- Or missing and we have the value to compute it
          OR (market_cap_category IS NULL AND market_cap_value IS NOT NULL)
        )
    `);
		console.log("[DerivedMetrics] market_cap_category normalization complete");
	} catch (normErr: any) {
		console.error("[DerivedMetrics] market_cap_category normalization error:", normErr?.message);
	}

	telemetryBus.report({
		engineId: "derived-metrics-engine",
		engineName: "Screener Derived Metrics Engine",
		category: "Data Quality",
		reportedAt: new Date().toISOString(),
		latencyMs: Date.now() - t0,
		qualityScore: errors === 0 ? 96 : Math.max(40, 96 - errors * 15),
		itemsProcessed: processed,
		errorCount: errors,
		meta: { phase: "runMagicFormulaAndCAGRPass" },
	});

	return { processed, errors };
}

/**
 * Phase 2: OHLCV-based returns + risk metrics + Piotroski score.
 * Processes all symbols that have price history. Takes 2-4 min for ~2500 symbols.
 * Call this as a fire-and-forget after Phase 1 (recalculateAllMetrics) returns.
 */
export async function runOHLCVReturnPass(): Promise<{ processed: number; errors: number }> {
	let returnPassProcessed = 0;
	let returnPassErrors = 0;

	// ── Phase 2: OHLCV-based returns + risk + Piotroski ──────────────────
	// Fetch symbols that have price history and compute all dynamic metrics.
	try {
			const symbolsWithHistory = await db.execute(sql`
        SELECT DISTINCT symbol FROM screener_price_history
        ORDER BY symbol
      `);
			const symbols: string[] = ((symbolsWithHistory as any).rows || []).map(
				(r: any) => r.symbol,
			);

			// Pre-fetch Nifty50 benchmark closes (symbol = '^NSEI') for beta computation.
			// Indexed by date string (YYYY-MM-DD) for O(1) alignment per stock.
			const niftyRows = await db.execute(sql`
        SELECT date, close FROM screener_price_history
        WHERE symbol = '^NSEI'
        ORDER BY date ASC
        LIMIT 1300
      `);
			const niftyByDate = new Map<string, number>(
				((niftyRows as any).rows || []).map((r: any) => [
					String(r.date).substring(0, 10),
					Number(r.close),
				])
			);

			for (const symbol of symbols) {
				try {
					// Fetch last 5 years of OHLCV
					const histRows = await db.execute(sql`
            SELECT date, close, volume FROM screener_price_history
            WHERE symbol = ${symbol}
            ORDER BY date ASC
            LIMIT 1300
          `);
					const rows = (histRows as any).rows || [];
					if (rows.length < 22) continue; // Need at least 1 month of data

					const closes = rows.map((r: any) => Number(r.close));
					const dates = rows.map((r: any) => String(r.date).substring(0, 10));

					// Amihud Illiquidity Ratio (60-day window)
					const last60 = rows.slice(-60);
					const dReturns: number[] = [];
					const dTurnovers: number[] = [];
					for (let i = 1; i < last60.length; i++) {
						const prevC = Number(last60[i - 1].close);
						const currC = Number(last60[i].close);
						const vol = Number(last60[i].volume || 0);
						if (prevC > 0) {
							dReturns.push((currC - prevC) / prevC);
							dTurnovers.push((currC * vol) / 100000); // ₹ Lakhs
						}
					}
					const amihudVal = finCalc.calculateAmihudIlliquidity(dReturns, dTurnovers);

					// Build date-aligned parallel arrays for beta computation.
					// IMPORTANT: alignedStockCloses[i] and alignedNiftyCloses[i] MUST correspond
					// to the same trading date. Filtering niftyCloses alone (without filtering
					// closes in parallel) would cause index offset → wrong beta values.
					const alignedStockCloses: number[] = [];
					const alignedNiftyCloses: number[] = [];
					if (niftyByDate.size > 0) {
						for (let i = 0; i < dates.length; i++) {
							const nc = niftyByDate.get(dates[i] as string);
							if (nc !== undefined && !isNaN(nc)) {
								alignedStockCloses.push(closes[i]);
								alignedNiftyCloses.push(nc);
							}
						}
					}
					// Use aligned arrays for risk (beta), full closes for return series
					const stockClosesForRisk = alignedStockCloses.length >= 22 ? alignedStockCloses : closes;

					const returns = computeReturnSeries(closes, dates);
					const risk = computeRiskMetrics(stockClosesForRisk, alignedNiftyCloses);

					// Fetch financials for Piotroski (if available)
					const [fin] = await db
						.select()
						.from(screenerFinancials)
						.where(eq(screenerFinancials.symbol, symbol))
						.orderBy(desc(screenerFinancials.fiscalYear))
						.limit(1);

					const piotroski = fin ? computePiotroski(
						{
							roa: fin.roa ? Number(fin.roa) : null,
							operatingCashFlow: fin.operatingCashFlow ? Number(fin.operatingCashFlow) : null,
							netIncome: fin.netIncome ? Number(fin.netIncome) : null,
							totalDebt: fin.totalDebt ? Number(fin.totalDebt) : null,
							totalAssets: fin.totalAssets ? Number(fin.totalAssets) : null,
							currentRatio: fin.currentRatio ? Number(fin.currentRatio) : null,
							grossMargin: fin.grossMargin ? Number(fin.grossMargin) : null,
							revenue: fin.revenue ? Number(fin.revenue) : null,
						},
						// prev-year data not available in single-row fetch; YoY criteria default 0
						{ roa: null, totalDebt: null, totalAssets: null, currentRatio: null, grossMargin: null, revenue: null },
					) : null;

					// Upsert into derived metrics (handles new symbols + existing)
					await db.execute(sql`
						INSERT INTO screener_derived_metrics (
							symbol,
							return_1w,
							return_1m,
							return_3m,
							return_6m,
							return_1y,
							return_2y,
							return_3y,
							return_5y,
							return_ytd,
							beta,
							sharpe_ratio_1y,
							sortino_ratio_1y,
							max_drawdown_1y,
							volatility_30d,
							return_vs_nifty_1y,
							return_vs_sector_1y,
							piotroski_score,
							amihud_illiquidity,
							last_calculated
						) VALUES (
							${symbol},
							${returns.return1W},
							${returns.return1M},
							${returns.return3M},
							${returns.return6M},
							${returns.return1Y},
							${returns.return2Y},
							${returns.return3Y},
							${returns.return5Y},
							${returns.returnYTD},
							${risk.beta},
							${risk.sharpeRatio1Y},
							${risk.sortinoRatio1Y},
							${risk.maxDrawdown1Y},
							${risk.volatility30D},
							${risk.returnVsNifty1Y},
							${risk.returnVsSector1Y},
							${piotroski?.score ?? null},
							${amihudVal != null ? amihudVal : null},
							NOW()
						)
						ON CONFLICT (symbol) DO UPDATE SET
							return_1w           = EXCLUDED.return_1w,
							return_1m           = EXCLUDED.return_1m,
							return_3m           = EXCLUDED.return_3m,
							return_6m           = EXCLUDED.return_6m,
							return_1y           = EXCLUDED.return_1y,
							return_2y           = EXCLUDED.return_2y,
							return_3y           = EXCLUDED.return_3y,
							return_5y           = EXCLUDED.return_5y,
							return_ytd          = EXCLUDED.return_ytd,
							beta                = EXCLUDED.beta,
							sharpe_ratio_1y     = EXCLUDED.sharpe_ratio_1y,
							sortino_ratio_1y    = EXCLUDED.sortino_ratio_1y,
							max_drawdown_1y     = EXCLUDED.max_drawdown_1y,
							volatility_30d      = EXCLUDED.volatility_30d,
							return_vs_nifty_1y  = EXCLUDED.return_vs_nifty_1y,
							return_vs_sector_1y = EXCLUDED.return_vs_sector_1y,
							piotroski_score     = COALESCE(EXCLUDED.piotroski_score, screener_derived_metrics.piotroski_score),
							amihud_illiquidity  = COALESCE(EXCLUDED.amihud_illiquidity, screener_derived_metrics.amihud_illiquidity),
							last_calculated     = NOW();
					`);
					returnPassProcessed++;
				} catch (symErr: any) {
					returnPassErrors++;
					if (returnPassErrors <= 5) {
						console.warn(`[DerivedMetrics] Return pass error for ${symbol}:`, symErr?.message);
					}
				}
			}

			console.log(
				`[DerivedMetrics] OHLCV return pass: ${returnPassProcessed} symbols updated, ${returnPassErrors} errors`,
			);
		} catch (phase2Err: any) {
			console.warn("[DerivedMetrics] OHLCV return pass failed (non-fatal):", phase2Err?.message);
		}

	await runMagicFormulaAndCAGRPass();

	return { processed: returnPassProcessed, errors: returnPassErrors };
}

/**
 * Phase 5: Magic Formula Rank + Revenue/EPS CAGR 3Y.
 *
 * Magic Formula (Greenblatt):
 *   - Rank all stocks by ROIC descending (higher ROIC = better rank)
 *   - Rank all stocks by Earnings Yield (EBIT/EV) descending
 *   - Sum both ranks; sort ascending = best combined value+quality
 *   - Final rank 1 = most attractive; stored as magic_formula_rank
 *
 * CAGR 3Y:
 *   - Uses screener_growth_metrics.three_y_revenue_growth_per_share
 *     and three_y_net_income_growth_per_share (already annualised by FMP)
 *
 * Safe to run on every nightly batch after OHLCV pass.
 * @returns {{ processed: number; errors: number }}
 */
export async function runMagicFormulaAndCAGRPass(): Promise<{ processed: number; errors: number }> {
	const t0 = Date.now();
	let processed = 0;
	let errors = 0;

	// ── Step 1: Upsert Revenue CAGR 3Y + EPS CAGR 3Y ──────────────────────────
	// Primary source: screener_growth_metrics (FMP 3Y CAGR)
	// Fallback source: screener_financials (revenue_growth, earnings_growth)
	try {
		const cagrResult = await db.execute(sql`
			INSERT INTO screener_derived_metrics (symbol, revenue_cagr_3y, eps_cagr_3y, last_calculated)
			SELECT
				COALESCE(gm.symbol, sf.symbol) AS symbol,
				COALESCE(
					gm.three_y_revenue_growth_per_share::numeric,
					sf.revenue_growth::numeric
				) AS revenue_cagr_3y,
				COALESCE(
					gm.three_y_net_income_growth_per_share::numeric,
					sf.earnings_growth::numeric
				) AS eps_cagr_3y,
				NOW()
			FROM (
				SELECT DISTINCT ON (symbol)
					symbol, three_y_revenue_growth_per_share, three_y_net_income_growth_per_share
				FROM screener_growth_metrics
				WHERE three_y_revenue_growth_per_share IS NOT NULL
				   OR three_y_net_income_growth_per_share IS NOT NULL
				ORDER BY symbol, date DESC
			) gm
			FULL OUTER JOIN (
				SELECT DISTINCT ON (symbol)
					symbol, revenue_growth, earnings_growth
				FROM screener_financials
				WHERE revenue_growth IS NOT NULL OR earnings_growth IS NOT NULL
				ORDER BY symbol, fiscal_year DESC NULLS LAST
			) sf ON sf.symbol = gm.symbol
			WHERE COALESCE(gm.symbol, sf.symbol) IS NOT NULL
			ON CONFLICT (symbol) DO UPDATE SET
				revenue_cagr_3y = COALESCE(EXCLUDED.revenue_cagr_3y, screener_derived_metrics.revenue_cagr_3y),
				eps_cagr_3y     = COALESCE(EXCLUDED.eps_cagr_3y, screener_derived_metrics.eps_cagr_3y),
				last_calculated = NOW()
		`);
		const cagrRows = (cagrResult as any)?.rowCount ?? 0;
		console.log(`[DerivedMetrics] CAGR 3Y pass: ${cagrRows} rows upserted`);
		processed += cagrRows;
	} catch (cagrErr: any) {
		console.error(`[DerivedMetrics] CAGR 3Y pass error: ${cagrErr?.message}`);
		errors++;
	}

	// ── Step 2: Magic Formula Rank (Greenblatt) ────────────────────────────────
	// Rank 1 = best company (highest ROIC/ROCE + highest Earnings Yield)
	// Primary: screener_key_metrics (pre-computed roic & earnings_yield)
	// Fallback: screener_financials (roce/roe + 1/pe_ratio)
	try {
		const mfResult = await db.execute(sql`
			WITH pool AS (
				SELECT
					ls.symbol,
					COALESCE(
						km.roic::numeric,
						sf.roce::numeric,
						sf.roe::numeric
					) AS roic_val,
					COALESCE(
						km.earnings_yield::numeric,
						CASE WHEN sf.pe_ratio::numeric > 0 THEN (1.0 / sf.pe_ratio::numeric) ELSE NULL END,
						CASE WHEN ls.pe_ratio::numeric > 0 THEN (1.0 / ls.pe_ratio::numeric) ELSE NULL END
					) AS ey_val
				FROM listed_stocks ls
				LEFT JOIN (
					SELECT DISTINCT ON (symbol) symbol, roic, earnings_yield
					FROM screener_key_metrics
					WHERE roic IS NOT NULL OR earnings_yield IS NOT NULL
					ORDER BY symbol, date DESC
				) km ON km.symbol = ls.symbol
				LEFT JOIN (
					SELECT DISTINCT ON (symbol) symbol, roce, roe, pe_ratio
					FROM screener_financials
					ORDER BY symbol, fiscal_year DESC NULLS LAST
				) sf ON sf.symbol = ls.symbol
				WHERE ls.is_active = TRUE
			),
			ranked AS (
				SELECT
					p.symbol,
					ROW_NUMBER() OVER (ORDER BY p.roic_val DESC NULLS LAST) AS roic_rank,
					ROW_NUMBER() OVER (ORDER BY p.ey_val DESC NULLS LAST)   AS ey_rank
				FROM pool p
				WHERE p.roic_val IS NOT NULL AND p.ey_val IS NOT NULL
			),
			combined AS (
				SELECT
					symbol,
					ROW_NUMBER() OVER (ORDER BY (roic_rank + ey_rank) ASC) AS magic_formula_rank
				FROM ranked
			)
			INSERT INTO screener_derived_metrics (symbol, magic_formula_rank, last_calculated)
			SELECT symbol, magic_formula_rank::integer, NOW()
			FROM combined
			ON CONFLICT (symbol) DO UPDATE SET
				magic_formula_rank = EXCLUDED.magic_formula_rank,
				last_calculated    = NOW()
		`);
		const mfRows = (mfResult as any)?.rowCount ?? 0;
		console.log(`[DerivedMetrics] Magic Formula rank pass: ${mfRows} stocks ranked`);
		processed += mfRows;
	} catch (mfErr: any) {
		console.error(`[DerivedMetrics] Magic Formula rank error: ${mfErr?.message}`);
		errors++;
	}

	telemetryBus.report({
		engineId: "derived-metrics-engine",
		engineName: "Screener Derived Metrics Engine",
		category: "Data Quality",
		reportedAt: new Date().toISOString(),
		latencyMs: Date.now() - t0,
		qualityScore: errors === 0 ? 96 : Math.max(40, 96 - errors * 15),
		itemsProcessed: processed,
		errorCount: errors,
		meta: { phase: "runMagicFormulaAndCAGRPass" },
	});

	return { processed, errors };
}

