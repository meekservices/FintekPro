/**
 * @file indian-transaction-cost-engine.ts
 * @description Institutional Indian Capital Markets Statutory Transaction Cost & FIFO Tax-Lot Engine.
 *
 * Implements SEBI/NSE/Finance Act 2024+ statutory friction stack:
 *  - Equity Delivery (CNC): STT 0.10% (both sides), NSE Txn 0.00325%, SEBI 0.0001%,
 *    Stamp Duty 0.015% (buy-only), GST 18% on (brokerage + txn + SEBI), + half-spread slippage.
 *  - Equity Intraday (MIS): STT 0.025% (sell-only), Stamp Duty 0.003% (buy-only).
 *  - Equity Options (NFO): STT 0.10% (sell-side premium), NSE Txn 0.03503%, SEBI 0.0001%,
 *    Stamp Duty 0.003% (buy-only), GST 18% on (brokerage + txn + SEBI).
 *  - FIFO Tax-Lot Engine: computes realized STCG (20% for holding < 365d) vs LTCG (12.5% for >= 365d).
 *
 * GCR v1.0 Compliance: Deterministic, strictly typed, full explainability payload.
 */

export const INDIAN_COST_ENGINE_VERSION = "1.0.0-sebi-fy25";

export type IndianTradeSegment = "EQUITY_CNC" | "EQUITY_MIS" | "FNO_OPTIONS" | "FNO_FUTURES";

export interface TransactionCostInput {
	segment: IndianTradeSegment;
	side: "BUY" | "SELL";
	notionalInr: number;
	brokerageFlatInr?: number;
	halfSpreadBps?: number;
}

export interface TransactionCostBreakdown {
	engine_version: string;
	calculation_timestamp: string;
	segment: IndianTradeSegment;
	side: "BUY" | "SELL";
	notionalInr: number;
	sttInr: number;
	exchangeTxnInr: number;
	sebiFeeInr: number;
	stampDutyInr: number;
	brokerageInr: number;
	gstInr: number;
	slippageInr: number;
	totalStatutoryChargesInr: number;
	totalAllInCostInr: number;
	totalAllInCostBps: number;
	formula_applied: string;
}

export interface FifoTaxLot {
	lotId: string;
	symbol: string;
	units: number;
	costBasisPerUnit: number;
	purchaseDate: string; // ISO YYYY-MM-DD
}

export interface FifoRealizedResult {
	engine_version: string;
	calculation_timestamp: string;
	symbol: string;
	unitsSold: number;
	sellPrice: number;
	realizedStcgInr: number;
	realizedLtcgInr: number;
	estimatedTaxLiabilityInr: number;
	remainingLots: FifoTaxLot[];
	consumedLots: Array<{
		lotId: string;
		unitsConsumed: number;
		holdingDays: number;
		classification: "STCG" | "LTCG";
		gainInr: number;
	}>;
}

/**
 * Calculates exact Indian statutory transaction charges + half-spread slippage.
 *
 * Purpose: Provide institutional net-of-cost execution accounting for POTD and Model Portfolios.
 * Inputs: TransactionCostInput (segment, side, notionalInr, optional brokerageFlatInr & halfSpreadBps).
 * Outputs: TransactionCostBreakdown with itemized statutory fees and total basis points.
 * Edge cases: Non-positive notional returns zeroed breakdown safely.
 */
export function calculateIndianTransactionCost(input: TransactionCostInput): TransactionCostBreakdown {
	const calculation_timestamp = new Date().toISOString();
	const notional = Math.max(0, Number.isFinite(input.notionalInr) ? input.notionalInr : 0);
	if (notional <= 0) {
		return {
			engine_version: INDIAN_COST_ENGINE_VERSION,
			calculation_timestamp,
			segment: input.segment,
			side: input.side,
			notionalInr: 0,
			sttInr: 0,
			exchangeTxnInr: 0,
			sebiFeeInr: 0,
			stampDutyInr: 0,
			brokerageInr: 0,
			gstInr: 0,
			slippageInr: 0,
			totalStatutoryChargesInr: 0,
			totalAllInCostInr: 0,
			totalAllInCostBps: 0,
			formula_applied: "Zero notional — no charges",
		};
	}

	let sttRate = 0;
	let txnRate = 0.0000325; // 0.00325% NSE equity cash
	const sebiRate = 0.000001; // ₹10 per crore (0.0001%)
	let stampRate = 0;
	let defaultBrokerage = 0;
	let defaultHalfSpreadBps = 5;

	switch (input.segment) {
		case "EQUITY_CNC":
			sttRate = 0.001; // 0.1% both BUY & SELL
			txnRate = 0.0000325;
			stampRate = input.side === "BUY" ? 0.00015 : 0; // 0.015% buy-only
			defaultBrokerage = 0;
			defaultHalfSpreadBps = 5;
			break;
		case "EQUITY_MIS":
			sttRate = input.side === "SELL" ? 0.00025 : 0;
			txnRate = 0.0000325;
			stampRate = input.side === "BUY" ? 0.00003 : 0;
			defaultBrokerage = Math.min(20, notional * 0.0003);
			defaultHalfSpreadBps = 4;
			break;
		case "FNO_OPTIONS":
			sttRate = input.side === "SELL" ? 0.001 : 0; // 0.1% on sell-side option premium (FY25+)
			txnRate = 0.0003503; // 0.03503% NSE options premium
			stampRate = input.side === "BUY" ? 0.00003 : 0;
			defaultBrokerage = 20;
			defaultHalfSpreadBps = 15;
			break;
		case "FNO_FUTURES":
			sttRate = input.side === "SELL" ? 0.0002 : 0; // 0.02% on sell-side futures
			txnRate = 0.0000173;
			stampRate = input.side === "BUY" ? 0.00002 : 0;
			defaultBrokerage = 20;
			defaultHalfSpreadBps = 3;
			break;
	}

	const brokerageInr = input.brokerageFlatInr ?? defaultBrokerage;
	const sttInr = notional * sttRate;
	const exchangeTxnInr = notional * txnRate;
	const sebiFeeInr = notional * sebiRate;
	const stampDutyInr = notional * stampRate;
	const gstInr = 0.18 * (brokerageInr + exchangeTxnInr + sebiFeeInr);
	const halfSpreadBps = input.halfSpreadBps ?? defaultHalfSpreadBps;
	const slippageInr = (notional * halfSpreadBps) / 10_000;

	const totalStatutoryChargesInr = sttInr + exchangeTxnInr + sebiFeeInr + stampDutyInr + brokerageInr + gstInr;
	const totalAllInCostInr = totalStatutoryChargesInr + slippageInr;
	const totalAllInCostBps = (totalAllInCostInr / notional) * 10_000;

	const round2 = (v: number) => Math.round(v * 100) / 100;
	return {
		engine_version: INDIAN_COST_ENGINE_VERSION,
		calculation_timestamp,
		segment: input.segment,
		side: input.side,
		notionalInr: round2(notional),
		sttInr: round2(sttInr),
		exchangeTxnInr: round2(exchangeTxnInr),
		sebiFeeInr: round2(sebiFeeInr),
		stampDutyInr: round2(stampDutyInr),
		brokerageInr: round2(brokerageInr),
		gstInr: round2(gstInr),
		slippageInr: round2(slippageInr),
		totalStatutoryChargesInr: round2(totalStatutoryChargesInr),
		totalAllInCostInr: round2(totalAllInCostInr),
		totalAllInCostBps: round2(totalAllInCostBps),
		formula_applied: `${input.segment} ${input.side}: STT + NSE_Txn + SEBI + Stamp + Brokerage + 18%_GST + HalfSpread(${halfSpreadBps}bps)`,
	};
}

/**
 * Evaluates FIFO tax-lot disposal for Indian equities (STCG 20% < 365d, LTCG 12.5% >= 365d).
 *
 * Purpose: Track exact realized capital gains and remaining tax lots on Model Portfolio trims/sells.
 * Inputs: lots (FIFO ordered), unitsToSell, sellPrice, sellDateIso.
 * Outputs: FifoRealizedResult with STCG/LTCG split, estimated tax liability, and remaining lots.
 * Edge cases: Overselling beyond available units caps at total held units safely.
 */
export function processFifoSale(params: {
	symbol: string;
	lots: FifoTaxLot[];
	unitsToSell: number;
	sellPrice: number;
	sellDateIso: string;
}): FifoRealizedResult {
	const calculation_timestamp = new Date().toISOString();
	const sortedLots = [...params.lots]
		.filter((l) => l.units > 0)
		.sort((a, b) => new Date(a.purchaseDate).getTime() - new Date(b.purchaseDate).getTime());

	const sellMs = new Date(params.sellDateIso).getTime();
	let remainingToSell = Math.max(0, params.unitsToSell);
	let unitsSold = 0;
	let realizedStcgInr = 0;
	let realizedLtcgInr = 0;
	const remainingLots: FifoTaxLot[] = [];
	const consumedLots: FifoRealizedResult["consumedLots"] = [];

	for (const lot of sortedLots) {
		if (remainingToSell <= 0) {
			remainingLots.push({ ...lot });
			continue;
		}
		const consume = Math.min(lot.units, remainingToSell);
		const holdingDays = Math.max(
			0,
			Math.floor((sellMs - new Date(lot.purchaseDate).getTime()) / (1000 * 60 * 60 * 24)),
		);
		const classification: "STCG" | "LTCG" = holdingDays >= 365 ? "LTCG" : "STCG";
		const gainInr = (params.sellPrice - lot.costBasisPerUnit) * consume;

		if (classification === "LTCG") realizedLtcgInr += gainInr;
		else realizedStcgInr += gainInr;

		consumedLots.push({
			lotId: lot.lotId,
			unitsConsumed: Math.round(consume * 10000) / 10000,
			holdingDays,
			classification,
			gainInr: Math.round(gainInr * 100) / 100,
		});

		unitsSold += consume;
		remainingToSell -= consume;
		const leftover = lot.units - consume;
		if (leftover > 1e-6) {
			remainingLots.push({ ...lot, units: Math.round(leftover * 10000) / 10000 });
		}
	}

	const stcgTax = Math.max(0, realizedStcgInr) * 0.20;
	const ltcgTax = Math.max(0, realizedLtcgInr) * 0.125;

	return {
		engine_version: INDIAN_COST_ENGINE_VERSION,
		calculation_timestamp,
		symbol: params.symbol,
		unitsSold: Math.round(unitsSold * 10000) / 10000,
		sellPrice: params.sellPrice,
		realizedStcgInr: Math.round(realizedStcgInr * 100) / 100,
		realizedLtcgInr: Math.round(realizedLtcgInr * 100) / 100,
		estimatedTaxLiabilityInr: Math.round((stcgTax + ltcgTax) * 100) / 100,
		remainingLots,
		consumedLots,
	};
}
