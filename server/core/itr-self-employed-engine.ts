/**
 * @file itr-self-employed-engine.ts
 * @description Pure deterministic core engine for Self-Employed / Business & Profession (ITR-3 / ITR-4):
 * - Cascading Sector -> CBDT Nature-of-Business code catalog
 * - Multi-business Consolidated Schedule BP across all 6 statutory income types
 * - Virtual Digital Assets (VDA u/s 115BBH) calculator with strict non-set-off of losses
 * - 4-Table Section 32 Income-Tax Depreciation Engine (<180 vs >=180 days & Sec 50 STCG)
 * - Multi-GSTIN vs AIS-GST vs ITR P&L Turnover Reconciliation
 * - Schedule QD (Quantitative Details) validator enforcing CBDT 20-row JSON cap
 * - Domestic Broker F&O / Intraday / Capital Gains P&L parser (CSV & XLSX)
 *
 * Strictly pure: zero DB calls, zero network calls, zero randomness.
 * Compliant with FintekPro GCR v1.0.
 */

import { FinancialMath } from "./finance/math-engine";

export const ITR_SELF_EMPLOYED_ENGINE_VERSION = "ITR_SELF_EMPLOYED_V1.0";

function num(v: unknown): number {
	const parsed = Number(v ?? 0);
	return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}

function round2(v: number): number {
	return FinancialMath.d(v).toDecimalPlaces(2).toNumber();
}

function nowIso(): string {
	return new Date().toISOString();
}

// ── 1. Cascading Sector -> CBDT 5-Digit Business Code Catalog ───────────────

export interface BusinessCodeEntry {
	code: string;
	description: string;
}

export interface BusinessSectorGroup {
	sector: string;
	codes: BusinessCodeEntry[];
}

export const BUSINESS_SECTORS_AND_CODES: BusinessSectorGroup[] = [
	{
		sector: "IT / Software / Digital Services",
		codes: [
			{ code: "14001", description: "Software development & IT consulting" },
			{ code: "14002", description: "IT enabled services (BPO / SaaS / Analytics)" },
			{ code: "14004", description: "Web portal, digital marketing & content creation" },
			{ code: "14008", description: "Cybersecurity, cloud & data processing services" },
		],
	},
	{
		sector: "Professional Services (44ADA Eligible)",
		codes: [
			{ code: "16001", description: "Legal services / Advocates" },
			{ code: "16002", description: "Accounting, auditing & taxation (CA / CS / CMA)" },
			{ code: "16003", description: "Architecture & interior design" },
			{ code: "16004", description: "Engineering & technical consultancy" },
			{ code: "16005", description: "Medical, dental & healthcare professionals" },
			{ code: "16007", description: "Management consultancy & advisory" },
			{ code: "16019", description: "Film artist, author & creative profession" },
		],
	},
	{
		sector: "Trading / Retail / Wholesale",
		codes: [
			{ code: "09001", description: "Wholesale trading — general merchandise" },
			{ code: "09002", description: "Retail trading — electronics & appliances" },
			{ code: "09005", description: "Retail trading — grocery & FMCG" },
			{ code: "09010", description: "Apparel, textiles & footwear retail" },
			{ code: "09028", description: "E-commerce / online marketplace seller" },
		],
	},
	{
		sector: "Financial Services & F&O Trading",
		codes: [
			{ code: "13001", description: "Futures & Options / Securities trading (business)" },
			{ code: "13004", description: "Insurance / Mutual fund / Wealth distribution" },
			{ code: "13006", description: "Commission agent / Financial brokerage" },
			{ code: "13010", description: "Investment & holding activities" },
		],
	},
	{
		sector: "Manufacturing & Processing",
		codes: [
			{ code: "01001", description: "Food & beverage manufacturing" },
			{ code: "02001", description: "Textiles & garment manufacturing" },
			{ code: "04001", description: "Engineering, machinery & auto components" },
			{ code: "05001", description: "Chemicals, pharma & plastics" },
		],
	},
	{
		sector: "Transport & Logistics (44AE Eligible)",
		codes: [
			{ code: "11001", description: "Goods carriage / Road freight transport" },
			{ code: "11002", description: "Passenger transport / Cab & fleet operator" },
			{ code: "11005", description: "Courier, warehousing & supply chain" },
		],
	},
	{
		sector: "Real Estate & Construction",
		codes: [
			{ code: "06001", description: "Civil construction & contracting" },
			{ code: "06005", description: "Real estate development & brokerage" },
			{ code: "06008", description: "Renovation, electrical & MEP works" },
		],
	},
	{
		sector: "E-Commerce, Hospitality & Other Services",
		codes: [
			{ code: "15001", description: "Restaurants, cafes & catering" },
			{ code: "15005", description: "Hotels, homestays & travel agency" },
			{ code: "17001", description: "Coaching, tutoring & ed-tech instruction" },
			{ code: "20001", description: "Other business / service activity" },
		],
	},
];

// ── 2. Multi-Business Consolidated Schedule BP (6 Income Types) ─────────────

export type BusinessIncomeCategory =
	| "regular"
	| "presumptive"
	| "speculative"
	| "partner_remuneration"
	| "no_accounts"
	| "specified_35ad";

export interface BusinessRegistryEntry {
	id: string;
	name: string;
	tradeName?: string;
	sector: string;
	businessCode: string;
	description?: string;
	incomeType: BusinessIncomeCategory;
	presumptiveSection?: "44AD" | "44ADA" | "44AE";
	turnover?: number;
	digitalReceiptsPercent?: number;
	netProfit?: number;
	grossProfit?: number;
	expenses?: number;
	vehicleCount?: number;
	// Partner remuneration & exempt share
	partnerRemuneration?: number;
	partnerInterest?: number;
	partnerExemptProfitShare?: number;
	// No-account case balance sheet snapshot
	sundryDebtors?: number;
	sundryCreditors?: number;
	inventories?: number;
	cashInHand?: number;
	// Sec 35AD capital expenditure deduction
	capexDeduction35AD?: number;
}

export interface ConsolidatedScheduleBpResult {
	totalBusinesses: number;
	regularBusinessProfit: number;
	presumptiveProfit: number;
	speculativeProfit: number;
	partnerTaxableIncome: number;
	exemptPartnerProfitToScheduleEI: number;
	noAccountsProfit: number;
	specified35ADNetProfit: number;
	totalNonSpeculativeProfit: number;
	totalTaxableScheduleBP: number;
	requiresItr3: boolean;
	recommendedForm: "ITR-3" | "ITR-4";
	warnings: string[];
	breakdown: Array<{
		id: string;
		name: string;
		incomeType: BusinessIncomeCategory;
		businessCode: string;
		taxableAmount: number;
		exemptAmount: number;
		note: string;
	}>;
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: Record<string, unknown>;
	formula_applied: string;
	intermediate_steps: string[];
}

/**
 * Consolidates multiple businesses across all 6 statutory income types into Schedule BP.
 *
 * Purpose: Unify multi-business self-employed returns with accurate routing of speculative
 *          profits (4-year carry-forward) and exempt firm profit shares (Schedule EI).
 * Inputs: Array of BusinessRegistryEntry.
 * Outputs: ConsolidatedScheduleBpResult.
 * Edge cases: Empty list safely returns zeros; non-presumptive types force ITR-3.
 */
export function consolidateScheduleBP(
	businesses: BusinessRegistryEntry[],
): ConsolidatedScheduleBpResult {
	let regularBusinessProfit = 0;
	let presumptiveProfit = 0;
	let speculativeProfit = 0;
	let partnerTaxableIncome = 0;
	let exemptPartnerProfitToScheduleEI = 0;
	let noAccountsProfit = 0;
	let specified35ADNetProfit = 0;
	let requiresItr3 = false;
	const warnings: string[] = [];
	const breakdown: ConsolidatedScheduleBpResult["breakdown"] = [];

	for (const b of businesses) {
		const turnover = Math.max(0, num(b.turnover));
		let taxableAmount = 0;
		let exemptAmount = 0;
		let note = "";

		switch (b.incomeType) {
			case "regular": {
				requiresItr3 = true;
				taxableAmount = num(b.netProfit);
				regularBusinessProfit += taxableAmount;
				note = "Regular books P&L (incl. F&O non-speculative)";
				break;
			}
			case "presumptive": {
				const sec = b.presumptiveSection || "44AD";
				if (sec === "44ADA") {
					const minP = Math.round(turnover * 0.5);
					taxableAmount = Math.max(num(b.netProfit), num(b.netProfit) === 0 ? minP : 0);
					note = `Sec 44ADA presumptive (min 50% = ₹${minP.toLocaleString("en-IN")})`;
				} else if (sec === "44AE") {
					const minP = Math.max(0, num(b.vehicleCount)) * 7500 * 12;
					taxableAmount = Math.max(num(b.netProfit), num(b.netProfit) === 0 ? minP : 0);
					note = `Sec 44AE goods carriage (${num(b.vehicleCount)} vehicle(s))`;
				} else {
					const rate = (b.digitalReceiptsPercent ?? 100) >= 95 ? 0.06 : 0.08;
					const minP = Math.round(turnover * rate);
					taxableAmount = Math.max(num(b.netProfit), num(b.netProfit) === 0 ? minP : 0);
					note = `Sec 44AD presumptive (${Math.round(rate * 100)}% floor = ₹${minP.toLocaleString("en-IN")})`;
				}
				presumptiveProfit += taxableAmount;
				break;
			}
			case "speculative": {
				requiresItr3 = true;
				taxableAmount = num(b.netProfit);
				speculativeProfit += taxableAmount;
				note = "Ring-fenced speculative income (losses carry forward 4 AYs only)";
				if (taxableAmount < 0) {
					warnings.push(
						`${b.name}: Speculative loss (₹${Math.abs(taxableAmount).toLocaleString("en-IN")}) cannot set off against non-speculative income; carry forward up to 4 AYs.`,
					);
				}
				break;
			}
			case "partner_remuneration": {
				requiresItr3 = true;
				taxableAmount = Math.max(0, num(b.partnerRemuneration)) + Math.max(0, num(b.partnerInterest));
				exemptAmount = Math.max(0, num(b.partnerExemptProfitShare));
				partnerTaxableIncome += taxableAmount;
				exemptPartnerProfitToScheduleEI += exemptAmount;
				note = "Remuneration & interest taxed under BP; profit share exempt u/s 10(2A) → Schedule EI";
				break;
			}
			case "no_accounts": {
				requiresItr3 = true;
				const derivedNet = num(b.netProfit) || Math.max(0, num(b.grossProfit) - num(b.expenses));
				taxableAmount = derivedNet;
				noAccountsProfit += taxableAmount;
				note = "No-account case (below Sec 44AA limits; summary P&L + debtors/creditors/stock/cash)";
				break;
			}
			case "specified_35ad": {
				requiresItr3 = true;
				taxableAmount = num(b.netProfit) - Math.max(0, num(b.capexDeduction35AD));
				specified35ADNetProfit += taxableAmount;
				note = "Specified business u/s 35AD (ring-fenced loss rules u/s 73A)";
				break;
			}
		}

		breakdown.push({
			id: b.id,
			name: b.name,
			incomeType: b.incomeType,
			businessCode: b.businessCode,
			taxableAmount,
			exemptAmount,
			note,
		});
	}

	const totalNonSpeculativeProfit =
		regularBusinessProfit +
		presumptiveProfit +
		partnerTaxableIncome +
		noAccountsProfit +
		Math.max(0, specified35ADNetProfit);
	const totalTaxableScheduleBP =
		totalNonSpeculativeProfit + Math.max(0, speculativeProfit);

	return {
		totalBusinesses: businesses.length,
		regularBusinessProfit,
		presumptiveProfit,
		speculativeProfit,
		partnerTaxableIncome,
		exemptPartnerProfitToScheduleEI,
		noAccountsProfit,
		specified35ADNetProfit,
		totalNonSpeculativeProfit,
		totalTaxableScheduleBP,
		requiresItr3,
		recommendedForm: requiresItr3 ? "ITR-3" : "ITR-4",
		warnings,
		breakdown,
		engine_version: ITR_SELF_EMPLOYED_ENGINE_VERSION,
		calculation_timestamp: nowIso(),
		inputs_used: {
			businessCount: businesses.length,
			incomeTypes: businesses.map((x) => x.incomeType),
		},
		formula_applied:
			"Total Schedule BP = Regular + Presumptive + Partner(Rem+Int) + No-Accounts + max(0, 35AD) + max(0, Speculative); exempt partner share routed to Schedule EI",
		intermediate_steps: [
			`Consolidated ${businesses.length} business entry(s)`,
			`Non-speculative profit = ₹${totalNonSpeculativeProfit.toLocaleString("en-IN")}; Speculative = ₹${speculativeProfit.toLocaleString("en-IN")}`,
			`Form requirement: ${requiresItr3 ? "ITR-3" : "ITR-4"}`,
		],
	};
}

// ── 3. VDA (Virtual Digital Assets) Schedule u/s 115BBH ─────────────────────

export interface VdaTransferInput {
	id?: string;
	assetName?: string;
	acquisitionDate: string;
	transferDate: string;
	costOfAcquisition: number;
	saleConsideration: number;
}

export interface VdaTransferRow {
	id: string;
	assetName: string;
	acquisitionDate: string;
	transferDate: string;
	costOfAcquisition: number;
	saleConsideration: number;
	rawGainOrLoss: number;
	taxableGain: number;
	isLossDisallowed: boolean;
}

export interface VdaSchedule115BBHResult {
	rows: VdaTransferRow[];
	totalTaxableVdaIncome: number;
	totalDisallowedLosses: number;
	flatTax30Percent: number;
	cess4Percent: number;
	totalTaxPayable: number;
	statutoryNote: string;
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Computes Schedule VDA u/s 115BBH enforcing flat 30% tax and zero inter-transfer loss set-off.
 *
 * Purpose: Separate crypto/VDA reporting cleanly from standard business income.
 * Inputs: Array of VdaTransferInput.
 * Outputs: VdaSchedule115BBHResult.
 * Edge cases: Negative transfer results are floored to 0 taxable gain and tracked as disallowed losses.
 */
export function computeVdaSchedule115BBH(
	entries: VdaTransferInput[],
): VdaSchedule115BBHResult {
	let totalTaxableVdaIncome = 0;
	let totalDisallowedLosses = 0;

	const rows: VdaTransferRow[] = entries.map((e, idx) => {
		const cost = Math.max(0, num(e.costOfAcquisition));
		const consideration = Math.max(0, num(e.saleConsideration));
		const raw = consideration - cost;
		const taxableGain = Math.max(0, raw);
		if (raw < 0) {
			totalDisallowedLosses += Math.abs(raw);
		}
		totalTaxableVdaIncome += taxableGain;
		return {
			id: e.id || `vda_${idx + 1}`,
			assetName: e.assetName || `VDA Asset ${idx + 1}`,
			acquisitionDate: e.acquisitionDate,
			transferDate: e.transferDate,
			costOfAcquisition: cost,
			saleConsideration: consideration,
			rawGainOrLoss: raw,
			taxableGain,
			isLossDisallowed: raw < 0,
		};
	});

	const flatTax30Percent = Math.round(totalTaxableVdaIncome * 0.3);
	const cess4Percent = Math.round(flatTax30Percent * 0.04);
	return {
		rows,
		totalTaxableVdaIncome,
		totalDisallowedLosses,
		flatTax30Percent,
		cess4Percent,
		totalTaxPayable: flatTax30Percent + cess4Percent,
		statutoryNote:
			"Sec 115BBH: Flat 30% tax + 4% cess. Only cost of acquisition is deductible; losses on one VDA transfer cannot offset gains on another or any other head.",
		engine_version: ITR_SELF_EMPLOYED_ENGINE_VERSION,
		calculation_timestamp: nowIso(),
	};
}

// ── 4. 4-Table Section 32 Depreciation Engine (<180 vs >=180 days) ──────────

export interface Sec32BlockInput {
	id: string;
	blockName: string;
	ratePercent: number;
	openingWdv: number;
	sec115BacAdjustment?: number;
	goodwillExclusion?: number;
	additionsGe180Days: number;
	additionsLt180Days: number;
	saleValue: number;
	disposalFromLt180Days?: boolean;
	additionalDepEligible?: boolean;
}

export interface Sec32BlockResult {
	id: string;
	blockName: string;
	ratePercent: number;
	adjustedOpeningWdv: number;
	additionsGe180Days: number;
	additionsLt180Days: number;
	saleValue: number;
	eligibleForFullRate: number;
	eligibleForHalfRate: number;
	depreciationFullRate: number;
	depreciationHalfRate: number;
	additionalDepreciation: number;
	totalAllowableDepreciation: number;
	closingWdv: number;
	sec50ShortTermCapitalGain: number;
}

export interface Sec32DepreciationScheduleResult {
	blocks: Sec32BlockResult[];
	totalOpeningWdv: number;
	totalAdditions: number;
	totalDisposals: number;
	totalAllowableDepreciation: number;
	totalClosingWdv: number;
	totalSec50Stcg: number;
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Computes synchronized 4-table Income Tax Depreciation (Sec 32 / Form 3CD Clause 18).
 *
 * Purpose: Correctly split additions into full-rate (>=180 days) and half-rate (<180 days)
 *          and detect Sec 50 short-term capital gains when disposals exceed block value.
 * Inputs: Array of Sec32BlockInput.
 * Outputs: Sec32DepreciationScheduleResult.
 * Edge cases: Adjusts `<180 days` base first when `disposalFromLt180Days` is flagged.
 */
export function computeSec32DepreciationSchedule(
	inputs: Sec32BlockInput[],
): Sec32DepreciationScheduleResult {
	let totalOpeningWdv = 0;
	let totalAdditions = 0;
	let totalDisposals = 0;
	let totalAllowableDepreciation = 0;
	let totalClosingWdv = 0;
	let totalSec50Stcg = 0;

	const blocks: Sec32BlockResult[] = inputs.map((b) => {
		const rate = Math.max(0, Number(b.ratePercent || 0)) / 100;
		const adjustedOpeningWdv = Math.max(
			0,
			num(b.openingWdv) + num(b.sec115BacAdjustment) - num(b.goodwillExclusion),
		);
		const addGe = Math.max(0, num(b.additionsGe180Days));
		const addLt = Math.max(0, num(b.additionsLt180Days));
		const sale = Math.max(0, num(b.saleValue));
		const blockBeforeDep = adjustedOpeningWdv + addGe + addLt;

		if (sale >= blockBeforeDep) {
			const stcg50 = sale - blockBeforeDep;
			totalOpeningWdv += adjustedOpeningWdv;
			totalAdditions += addGe + addLt;
			totalDisposals += sale;
			totalSec50Stcg += stcg50;
			return {
				id: b.id,
				blockName: b.blockName,
				ratePercent: b.ratePercent,
				adjustedOpeningWdv,
				additionsGe180Days: addGe,
				additionsLt180Days: addLt,
				saleValue: sale,
				eligibleForFullRate: 0,
				eligibleForHalfRate: 0,
				depreciationFullRate: 0,
				depreciationHalfRate: 0,
				additionalDepreciation: 0,
				totalAllowableDepreciation: 0,
				closingWdv: 0,
				sec50ShortTermCapitalGain: stcg50,
			};
		}

		let eligibleForHalfRate = addLt;
		let eligibleForFullRate = adjustedOpeningWdv + addGe;
		if (b.disposalFromLt180Days) {
			const usedFromLt = Math.min(sale, eligibleForHalfRate);
			eligibleForHalfRate -= usedFromLt;
			eligibleForFullRate = Math.max(0, eligibleForFullRate - (sale - usedFromLt));
		} else {
			const usedFromFull = Math.min(sale, eligibleForFullRate);
			eligibleForFullRate -= usedFromFull;
			eligibleForHalfRate = Math.max(0, eligibleForHalfRate - (sale - usedFromFull));
		}

		const depreciationFullRate = Math.round(eligibleForFullRate * rate);
		const depreciationHalfRate = Math.round(eligibleForHalfRate * (rate / 2));
		const additionalDepreciation = b.additionalDepEligible
			? Math.round(addGe * 0.2 + addLt * 0.1)
			: 0;
		const depTotal =
			depreciationFullRate + depreciationHalfRate + additionalDepreciation;
		const closingWdv = Math.max(0, blockBeforeDep - sale - depTotal);

		totalOpeningWdv += adjustedOpeningWdv;
		totalAdditions += addGe + addLt;
		totalDisposals += sale;
		totalAllowableDepreciation += depTotal;
		totalClosingWdv += closingWdv;

		return {
			id: b.id,
			blockName: b.blockName,
			ratePercent: b.ratePercent,
			adjustedOpeningWdv,
			additionsGe180Days: addGe,
			additionsLt180Days: addLt,
			saleValue: sale,
			eligibleForFullRate,
			eligibleForHalfRate,
			depreciationFullRate,
			depreciationHalfRate,
			additionalDepreciation,
			totalAllowableDepreciation: depTotal,
			closingWdv,
			sec50ShortTermCapitalGain: 0,
		};
	});

	return {
		blocks,
		totalOpeningWdv,
		totalAdditions,
		totalDisposals,
		totalAllowableDepreciation,
		totalClosingWdv,
		totalSec50Stcg,
		engine_version: ITR_SELF_EMPLOYED_ENGINE_VERSION,
		calculation_timestamp: nowIso(),
	};
}

// ── 5. Multi-GSTIN vs AIS-GST vs ITR Turnover Reconciliation ────────────────

export interface GstTurnoverEntry {
	gstin: string;
	state?: string;
	gstReturnTurnover: number;
	aisGstTurnover: number;
}

export function reconcileGstVsAisTurnover(
	entries: GstTurnoverEntry[],
	itrReportedTurnover: number,
) {
	const rows = entries.map((e) => {
		const gst = num(e.gstReturnTurnover);
		const ais = num(e.aisGstTurnover);
		const diff = gst - ais;
		const pct = ais > 0 ? Math.abs(diff / ais) * 100 : gst > 0 ? 100 : 0;
		const status: "MATCH" | "MINOR_VARIANCE" | "HIGH_VARIANCE" =
			Math.abs(diff) <= 1000
				? "MATCH"
				: pct <= 5
					? "MINOR_VARIANCE"
					: "HIGH_VARIANCE";
		return {
			gstin: e.gstin.toUpperCase(),
			state: e.state || "",
			gstReturnTurnover: gst,
			aisGstTurnover: ais,
			variance: diff,
			status,
		};
	});

	const totalGstReturn = rows.reduce((s, r) => s + r.gstReturnTurnover, 0);
	const totalAisGst = rows.reduce((s, r) => s + r.aisGstTurnover, 0);
	const itrTurnover = num(itrReportedTurnover);
	const varianceVsItr = itrTurnover - Math.max(totalGstReturn, totalAisGst);

	return {
		rows,
		totalGstReturn,
		totalAisGst,
		itrReportedTurnover: itrTurnover,
		varianceVsItr,
		hasHighVariance:
			rows.some((r) => r.status === "HIGH_VARIANCE") ||
			Math.abs(varianceVsItr) > 10000,
		engine_version: ITR_SELF_EMPLOYED_ENGINE_VERSION,
		calculation_timestamp: nowIso(),
	};
}

// ── 6. Schedule QD (Quantitative Details) Validator (20-Row JSON Cap) ───────

export interface ScheduleQdTradingRow {
	itemName: string;
	unit: string;
	openingStock: number;
	purchases: number;
	sales: number;
	closingStock: number;
}

export interface ScheduleQdRawMaterialRow {
	itemName: string;
	unit: string;
	openingStock: number;
	purchases: number;
	closingStock: number;
	finishedGoodsYield: number;
}

export interface ScheduleQdFinishedRow {
	itemName: string;
	unit: string;
	openingStock: number;
	qtyManufactured: number;
	sales: number;
	closingStock: number;
}

export const SCHEDULE_QD_JSON_ROW_LIMIT = 20;

export function validateScheduleQD(input: {
	trading?: ScheduleQdTradingRow[];
	rawMaterials?: ScheduleQdRawMaterialRow[];
	finishedGoods?: ScheduleQdFinishedRow[];
}) {
	const trading = (input.trading || []).map((r, idx) => ({
		...r,
		exceedsJsonLimit: idx >= SCHEDULE_QD_JSON_ROW_LIMIT,
	}));
	const rawMaterials = (input.rawMaterials || []).map((r, idx) => {
		const consumption = Math.max(
			0,
			Number(r.openingStock || 0) +
				Number(r.purchases || 0) -
				Number(r.closingStock || 0),
		);
		const yieldPercent =
			consumption > 0
				? round2((Number(r.finishedGoodsYield || 0) / consumption) * 100)
				: 0;
		return {
			...r,
			consumption: round2(consumption),
			yieldPercent,
			exceedsJsonLimit: idx >= SCHEDULE_QD_JSON_ROW_LIMIT,
		};
	});
	const finishedGoods = (input.finishedGoods || []).map((r, idx) => ({
		...r,
		exceedsJsonLimit: idx >= SCHEDULE_QD_JSON_ROW_LIMIT,
	}));

	const overflowCount =
		trading.filter((r) => r.exceedsJsonLimit).length +
		rawMaterials.filter((r) => r.exceedsJsonLimit).length +
		finishedGoods.filter((r) => r.exceedsJsonLimit).length;

	return {
		trading,
		rawMaterials,
		finishedGoods,
		overflowCount,
		jsonRowLimit: SCHEDULE_QD_JSON_ROW_LIMIT,
		warning:
			overflowCount > 0
				? `${overflowCount} row(s) exceed the CBDT 20-row ITR JSON limit per table and will be excluded from exported JSON.`
				: null,
		engine_version: ITR_SELF_EMPLOYED_ENGINE_VERSION,
		calculation_timestamp: nowIso(),
	};
}

// ── 7. Domestic Broker F&O / Intraday / CG P&L Parser (CSV & XLSX) ──────────

export function getBlankBrokerPnlCsvTemplate(): string {
	return [
		"Segment,Symbol,BuyDate,SellDate,Quantity,BuyValue,SellValue,Charges",
		"FNO,NIFTY26DEC25000CE,2026-12-01,2026-12-10,75,12000,18500,120",
		"INTRADAY,RELIANCE,2026-12-05,2026-12-05,10,25000,25800,45",
		"STCG,TCS,2026-08-01,2026-11-15,5,19000,21000,35",
		"LTCG,INFY,2024-06-01,2026-10-01,10,14000,18500,40",
	].join("\n");
}

function splitCsvLine(line: string): string[] {
	const out: string[] = [];
	let cur = "";
	let inQuote = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === '"') {
			inQuote = !inQuote;
		} else if (ch === "," && !inQuote) {
			out.push(cur.trim());
			cur = "";
		} else {
			cur += ch;
		}
	}
	out.push(cur.trim());
	return out;
}

export async function parseDomesticBrokerPnl(
	buffer: Buffer,
	fileName: string,
) {
	let rows: Array<Record<string, string>> = [];
	const lowerName = fileName.toLowerCase();

	if (lowerName.endsWith(".xlsx") || lowerName.endsWith(".xls")) {
		const ExcelJS = await import("exceljs");
		const wb = new ExcelJS.Workbook();
		await wb.xlsx.load(buffer as unknown as ArrayBuffer);
		const sheet = wb.worksheets[0];
		if (sheet) {
			let headers: string[] = [];
			sheet.eachRow((row, rowNumber) => {
				const vals = row.values as unknown[];
				const cells = vals.slice(1).map((v) => String(v ?? "").trim());
				if (rowNumber === 1) {
					headers = cells.map((h) => h.toLowerCase());
				} else if (cells.some((c) => c.length > 0)) {
					const obj: Record<string, string> = {};
					headers.forEach((h, i) => {
						obj[h] = cells[i] || "";
					});
					rows.push(obj);
				}
			});
		}
	} else {
		const text = buffer.toString("utf-8");
		const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
		if (lines.length > 1) {
			const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
			rows = lines.slice(1).map((line) => {
				const cells = splitCsvLine(line);
				const obj: Record<string, string> = {};
				headers.forEach((h, i) => {
					obj[h] = cells[i] || "";
				});
				return obj;
			});
		}
	}

	let fnoNetPnl = 0;
	let fnoTurnover = 0;
	let intradaySpeculativePnl = 0;
	let stcg = 0;
	let ltcg = 0;

	const pick = (r: Record<string, string>, keys: string[]) => {
		for (const k of keys) {
			for (const rk of Object.keys(r)) {
				if (rk.includes(k)) return r[rk];
			}
		}
		return "";
	};

	for (const r of rows) {
		const seg = pick(r, ["segment", "type", "category"]).toUpperCase();
		const buy = Number(pick(r, ["buyvalue", "buy value", "cost"])) || 0;
		const sell = Number(pick(r, ["sellvalue", "sell value", "proceeds", "sale"])) || 0;
		const charges = Number(pick(r, ["charge", "brokerage", "stt", "fee"])) || 0;
		const explicitPnl = pick(r, ["pnl", "p&l", "profit", "realized"]);
		const pnl = explicitPnl !== "" ? Number(explicitPnl) || 0 : sell - buy - charges;

		if (seg.includes("FNO") || seg.includes("F&O") || seg.includes("FUT") || seg.includes("OPT")) {
			fnoNetPnl += pnl;
			fnoTurnover += Math.abs(pnl);
		} else if (seg.includes("INTRA") || seg.includes("SPEC")) {
			intradaySpeculativePnl += pnl;
		} else if (seg.includes("LTCG") || seg.includes("LONG")) {
			ltcg += pnl;
		} else {
			stcg += pnl;
		}
	}

	return {
		fileName,
		detectedRows: rows.length,
		fnoNonSpeculativePnl: Math.round(fnoNetPnl),
		fnoTurnover: Math.round(fnoTurnover),
		intradaySpeculativePnl: Math.round(intradaySpeculativePnl),
		stcg: Math.round(stcg),
		ltcg: Math.round(ltcg),
		engine_version: ITR_SELF_EMPLOYED_ENGINE_VERSION,
		calculation_timestamp: nowIso(),
	};
}
