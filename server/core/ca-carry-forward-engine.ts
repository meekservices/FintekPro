import { classifyPanEntity } from "@shared/pan-entity-classifier";
import type {
	CarryForwardItemCategory,
	DisposalIndiaTerm,
	ForeignLotAssetClass,
	ForeignLotStatus,
	TaxMemoryOwnerTrack,
} from "@shared/schema/ca-tax-carry-forward";

export const CA_CF_ENGINE_VERSION = "CA_CF_ENGINE_V1.0";

export type TaxMemoryTabKey =
	| "lots"
	| "schedule_fa"
	| "reinvestment"
	| "carry_forward";

/**
 * Standard explainability envelope returned by every pure engine calculation
 * per FintekPro GCR v1.0.
 */
export interface EngineOutput<T> {
	engine_version: string;
	calculation_timestamp: string;
	inputs: Record<string, unknown>;
	formula: string;
	steps: string[];
	result: T;
}

/**
 * Structured error thrown by the pure Tax Memory engine.
 */
export class CarryForwardEngineError extends Error {
	readonly errorCode: string;
	readonly retryable: boolean;

	constructor(errorCode: string, message: string, retryable = false) {
		super(message);
		this.name = "CarryForwardEngineError";
		this.errorCode = errorCode;
		this.retryable = retryable;
	}
}

export interface OwnerTrackProfile {
	ownerTrack: TaxMemoryOwnerTrack;
	panEntityCode: string;
	entityLabel: string;
	shortLabel: string;
	eligibleItrForms: string[];
	defaultItrForm: string | null;
	allowedLotTypes: ForeignLotAssetClass[];
	allowedItemTypes: CarryForwardItemCategory[];
	defaultTabs: TaxMemoryTabKey[];
	explanation: string;
}

const INDIVIDUAL_ITEMS: CarryForwardItemCategory[] = [
	"SCHEDULE_FA_ROW",
	"CG_LOSS",
	"NEXT_YEAR_INCOME",
	"FLAG_DECISION",
	"EXEMPTION_54F_86",
	"CGAS",
	"FTC",
	"ITR_U",
	"FAST_DS",
	"ADVANCE_TAX",
	"NOTICE",
	"LOT_LT_CONVERSION",
	"HOUSE_LOCKIN",
	"OTHER",
];

const HUF_ITEMS: CarryForwardItemCategory[] = [
	"SCHEDULE_FA_ROW",
	"CG_LOSS",
	"NEXT_YEAR_INCOME",
	"FLAG_DECISION",
	"EXEMPTION_54F_86",
	"CGAS",
	"FTC",
	"ITR_U",
	"FAST_DS",
	"ADVANCE_TAX",
	"NOTICE",
	"LOT_LT_CONVERSION",
	"HOUSE_LOCKIN",
	"OTHER",
];

const COMPANY_ITEMS: CarryForwardItemCategory[] = [
	"BUSINESS_LOSS",
	"UNABSORBED_DEPRECIATION",
	"MAT_CREDIT",
	"CG_LOSS",
	"FTC",
	"NEXT_YEAR_INCOME",
	"FLAG_DECISION",
	"ADVANCE_TAX",
	"NOTICE",
	"ITR_U",
	"OTHER",
];

const FIRM_ITEMS: CarryForwardItemCategory[] = [
	"BUSINESS_LOSS",
	"UNABSORBED_DEPRECIATION",
	"PARTNER_REMUNERATION_NOTE",
	"CG_LOSS",
	"FTC",
	"NEXT_YEAR_INCOME",
	"FLAG_DECISION",
	"ADVANCE_TAX",
	"NOTICE",
	"ITR_U",
	"OTHER",
];

const TRUST_ITEMS: CarryForwardItemCategory[] = [
	"ACCUMULATED_INCOME_11_2",
	"CG_LOSS",
	"NEXT_YEAR_INCOME",
	"FLAG_DECISION",
	"NOTICE",
	"ITR_U",
	"OTHER",
];

const OTHER_NON_INDIVIDUAL_ITEMS: CarryForwardItemCategory[] = [
	"BUSINESS_LOSS",
	"UNABSORBED_DEPRECIATION",
	"CG_LOSS",
	"FTC",
	"NEXT_YEAR_INCOME",
	"FLAG_DECISION",
	"ADVANCE_TAX",
	"NOTICE",
	"ITR_U",
	"OTHER",
];

const INDIVIDUAL_LOTS: ForeignLotAssetClass[] = [
	"RSU",
	"ESPP",
	"PURCHASE",
	"ESOP_EXERCISE",
	"UNLISTED_PRIVATE",
];

const INVESTMENT_ONLY_LOTS: ForeignLotAssetClass[] = [
	"PURCHASE",
	"UNLISTED_PRIVATE",
];

function parseIsoDateUtc(isoDate: string): Date {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((isoDate || "").trim());
	if (!match) {
		throw new CarryForwardEngineError(
			"INVALID_ISO_DATE",
			`Expected YYYY-MM-DD date string, received '${isoDate}'.`,
			false,
		);
	}
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const d = new Date(Date.UTC(year, month - 1, day));
	if (
		d.getUTCFullYear() !== year ||
		d.getUTCMonth() !== month - 1 ||
		d.getUTCDate() !== day
	) {
		throw new CarryForwardEngineError(
			"INVALID_ISO_DATE",
			`Invalid calendar date '${isoDate}'.`,
			false,
		);
	}
	return d;
}

function formatIsoDateUtc(date: Date): string {
	const y = date.getUTCFullYear();
	const m = String(date.getUTCMonth() + 1).padStart(2, "0");
	const d = String(date.getUTCDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

function roundTo(value: number, decimals: number): number {
	const factor = 10 ** decimals;
	return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Resolves Tax Memory track, allowed lot asset classes, carry-forward item categories,
 * and default UI tabs strictly from the 4th character of an Indian PAN.
 *
 * Purpose: Drive PAN-type-aware branching across Individual (`P`), HUF (`H`), and
 *   Non-Individual (`C`, `F`, `T`, `A`, `B`, `L`, `J`, `G`) taxpayers.
 * Inputs: pan - raw 10-character PAN string (never echoed unmasked in output).
 * Outputs: EngineOutput<OwnerTrackProfile> with full explainability envelope.
 * Edge cases: Throws `PAN_TYPE_UNSUPPORTED` (non-retryable) on invalid format or unknown 4th char.
 */
export function resolveOwnerTrack(pan: string): EngineOutput<OwnerTrackProfile> {
	const classification = classifyPanEntity(pan);
	if (!classification.valid || !classification.workflowTrack) {
		throw new CarryForwardEngineError(
			"PAN_TYPE_UNSUPPORTED",
			classification.message || "Unsupported or invalid PAN entity type.",
			false,
		);
	}

	const code = classification.entityCode;
	let profile: OwnerTrackProfile;

	if (code === "P") {
		profile = {
			ownerTrack: "INDIVIDUAL_HUF",
			panEntityCode: "P",
			entityLabel: classification.entityLabel,
			shortLabel: classification.shortLabel,
			eligibleItrForms: classification.eligibleItrForms,
			defaultItrForm: classification.defaultItrForm,
			allowedLotTypes: INDIVIDUAL_LOTS,
			allowedItemTypes: INDIVIDUAL_ITEMS,
			defaultTabs: ["lots", "schedule_fa", "reinvestment", "carry_forward"],
			explanation:
				"Individual (P) enables full foreign equity lot tracking (RSU/ESPP/ESOP/Purchase/Unlisted), Schedule FA snapshots, s.54F/86 reinvestment items, and cross-year carry-forward checklist.",
		};
	} else if (code === "H") {
		profile = {
			ownerTrack: "INDIVIDUAL_HUF",
			panEntityCode: "H",
			entityLabel: classification.entityLabel,
			shortLabel: classification.shortLabel,
			eligibleItrForms: classification.eligibleItrForms,
			defaultItrForm: classification.defaultItrForm,
			allowedLotTypes: INVESTMENT_ONLY_LOTS,
			allowedItemTypes: HUF_ITEMS,
			defaultTabs: ["lots", "schedule_fa", "reinvestment", "carry_forward"],
			explanation:
				"HUF (H) excludes salary-linked lot classes (RSU/ESPP/ESOP_EXERCISE) and ITR-1 while retaining investment lots, Schedule FA snapshots, reinvestment, and carry-forward tracking.",
		};
	} else if (code === "C") {
		profile = {
			ownerTrack: "NON_INDIVIDUAL",
			panEntityCode: "C",
			entityLabel: classification.entityLabel,
			shortLabel: classification.shortLabel,
			eligibleItrForms: classification.eligibleItrForms,
			defaultItrForm: classification.defaultItrForm,
			allowedLotTypes: INVESTMENT_ONLY_LOTS,
			allowedItemTypes: COMPANY_ITEMS,
			defaultTabs: ["carry_forward", "lots"],
			explanation:
				"Company (C) enables business loss, unabsorbed depreciation, MAT credit (115JAA), CG loss/FTC carry-forwards, and investment-only foreign/unlisted lots.",
		};
	} else if (code === "F") {
		profile = {
			ownerTrack: "NON_INDIVIDUAL",
			panEntityCode: "F",
			entityLabel: classification.entityLabel,
			shortLabel: classification.shortLabel,
			eligibleItrForms: classification.eligibleItrForms,
			defaultItrForm: classification.defaultItrForm,
			allowedLotTypes: INVESTMENT_ONLY_LOTS,
			allowedItemTypes: FIRM_ITEMS,
			defaultTabs: ["carry_forward", "lots"],
			explanation:
				"Firm / LLP (F) enables business loss, unabsorbed depreciation, partner remuneration notes, CG loss/FTC carry-forwards, and investment-only lots.",
		};
	} else if (code === "T") {
		profile = {
			ownerTrack: "NON_INDIVIDUAL",
			panEntityCode: "T",
			entityLabel: classification.entityLabel,
			shortLabel: classification.shortLabel,
			eligibleItrForms: classification.eligibleItrForms,
			defaultItrForm: classification.defaultItrForm,
			allowedLotTypes: INVESTMENT_ONLY_LOTS,
			allowedItemTypes: TRUST_ITEMS,
			defaultTabs: ["carry_forward", "lots"],
			explanation:
				"Trust (T) focuses on accumulated income u/s 11(2)/12AB, capital gain/notice carry-forwards, and investment-only lots.",
		};
	} else {
		profile = {
			ownerTrack: "NON_INDIVIDUAL",
			panEntityCode: code,
			entityLabel: classification.entityLabel,
			shortLabel: classification.shortLabel,
			eligibleItrForms: classification.eligibleItrForms,
			defaultItrForm: classification.defaultItrForm,
			allowedLotTypes: INVESTMENT_ONLY_LOTS,
			allowedItemTypes: OTHER_NON_INDIVIDUAL_ITEMS,
			defaultTabs: ["carry_forward", "lots"],
			explanation: `${classification.entityLabel} (${code}) uses the Non-Individual track with business/CG carry-forward items and investment-only lots.`,
		};
	}

	return {
		engine_version: CA_CF_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs: { maskedPan: classification.maskedPan, entityCode: code },
		formula: "classifyPanEntity(pan) -> TrackMatrix[entityCode]",
		steps: [
			`Classified PAN entity code '${code}' as ${classification.entityLabel}.`,
			`Assigned track '${profile.ownerTrack}' with ${profile.allowedLotTypes.length} lot types and ${profile.allowedItemTypes.length} carry-forward categories.`,
			`Enabled UI tabs: ${profile.defaultTabs.join(", ")}.`,
		],
		result: profile,
	};
}

/**
 * Adds a whole number of calendar months to a YYYY-MM-DD date string,
 * clamping the day-of-month to the last valid day of the destination month.
 *
 * Purpose: Deterministic month arithmetic for holding-period boundaries.
 * Inputs: isoDate (YYYY-MM-DD), months (integer).
 * Outputs: YYYY-MM-DD string.
 * Edge cases: Clamps Jan 31 + 1m -> Feb 28/29 and leap-year Feb 29 + 24m -> Feb 28.
 */
export function addMonthsClamped(isoDate: string, months: number): string {
	const d = parseIsoDateUtc(isoDate);
	const origDay = d.getUTCDate();
	const totalMonths = d.getUTCFullYear() * 12 + d.getUTCMonth() + months;
	const targetYear = Math.floor(totalMonths / 12);
	const targetMonth = ((totalMonths % 12) + 12) % 12;
	const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
	const targetDay = Math.min(origDay, lastDay);
	return formatIsoDateUtc(new Date(Date.UTC(targetYear, targetMonth, targetDay)));
}

/**
 * Computes the earliest sale date on which a lot qualifies as Long-Term Capital Asset
 * under Indian Income Tax law.
 *
 * Purpose: Replace unreliable US broker "Long" flags with deterministic Indian dates.
 * Inputs: assetClass - lot asset class; acquisitionDate - YYYY-MM-DD vest/purchase/exercise date;
 *   holdingPeriodMonths - defaults to 24 (foreign/unlisted equity under s.2(42A)).
 * Outputs: EngineOutput<string> containing `indiaLongTermDate` (YYYY-MM-DD).
 * Edge cases: Adds +1 day after the full holding window so strictly ">24 months" is enforced.
 */
export function computeIndiaLongTermDate(
	assetClass: ForeignLotAssetClass,
	acquisitionDate: string,
	holdingPeriodMonths = 24,
): EngineOutput<string> {
	const windowEnd = addMonthsClamped(acquisitionDate, holdingPeriodMonths);
	const windowEndDate = parseIsoDateUtc(windowEnd);
	windowEndDate.setUTCDate(windowEndDate.getUTCDate() + 1);
	const ltDate = formatIsoDateUtc(windowEndDate);

	return {
		engine_version: CA_CF_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs: { assetClass, acquisitionDate, holdingPeriodMonths },
		formula: "addMonthsClamped(acquisitionDate, holdingPeriodMonths) + 1 day",
		steps: [
			`Base acquisition date: ${acquisitionDate} (${assetClass}).`,
			`End of ${holdingPeriodMonths}-month holding window: ${windowEnd}.`,
			`First strictly long-term sale date (>${holdingPeriodMonths} months): ${ltDate}.`,
		],
		result: ltDate,
	};
}

/**
 * Deterministically classifies a disposal as Indian Short-Term (`ST`) or Long-Term (`LT`).
 *
 * Purpose: Enforce Indian Income Tax holding period regardless of foreign broker labels.
 * Inputs: acquisitionDate, saleDate (YYYY-MM-DD), assetClass, optional holdingPeriodMonths (24).
 * Outputs: EngineOutput<{ indiaTerm: DisposalIndiaTerm; indiaLongTermDate: string }>.
 * Edge cases: Rejects saleDate earlier than acquisitionDate with `SALE_BEFORE_ACQUISITION`.
 */
export function classifyDisposal(
	lot: {
		assetClass: ForeignLotAssetClass;
		acquisitionDate: string;
		indiaLongTermDate?: string;
	},
	saleDate: string,
	holdingPeriodMonths = 24,
): EngineOutput<{ indiaTerm: DisposalIndiaTerm; indiaLongTermDate: string }> {
	const acq = parseIsoDateUtc(lot.acquisitionDate);
	const sale = parseIsoDateUtc(saleDate);
	if (sale.getTime() < acq.getTime()) {
		throw new CarryForwardEngineError(
			"SALE_BEFORE_ACQUISITION",
			`Sale date (${saleDate}) cannot precede acquisition date (${lot.acquisitionDate}).`,
			false,
		);
	}
	const indiaLongTermDate =
		lot.indiaLongTermDate ||
		computeIndiaLongTermDate(
			lot.assetClass,
			lot.acquisitionDate,
			holdingPeriodMonths,
		).result;
	const term: DisposalIndiaTerm = saleDate >= indiaLongTermDate ? "LT" : "ST";

	return {
		engine_version: CA_CF_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs: {
			assetClass: lot.assetClass,
			acquisitionDate: lot.acquisitionDate,
			saleDate,
			indiaLongTermDate,
		},
		formula: "saleDate >= indiaLongTermDate ? 'LT' : 'ST'",
		steps: [
			`India LT threshold date: ${indiaLongTermDate}.`,
			`Compared sale date ${saleDate} against ${indiaLongTermDate} -> ${term}.`,
		],
		result: { indiaTerm: term, indiaLongTermDate },
	};
}

/**
 * Computes the Income Tax Rule 115 TTBR reference date for a foreign-currency event:
 * the last day of the month immediately preceding the month of transfer/dividend/credit.
 *
 * Purpose: Provide deterministic SBI TTBR lookup date for Schedule CG / OS / FA.
 * Inputs: eventDate (YYYY-MM-DD).
 * Outputs: EngineOutput<string> (YYYY-MM-DD).
 * Edge cases: January events resolve to December 31 of the prior calendar year.
 */
export function rule115RateDateFor(eventDate: string): EngineOutput<string> {
	const d = parseIsoDateUtc(eventDate);
	const prevMonthLastDay = new Date(
		Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0),
	);
	const rateDate = formatIsoDateUtc(prevMonthLastDay);

	return {
		engine_version: CA_CF_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs: { eventDate },
		formula: "lastDayOfPreviousMonth(eventDate)",
		steps: [
			`Event occurred in ${eventDate.slice(0, 7)}.`,
			`Rule 115 TTBR reference date is last day of preceding month: ${rateDate}.`,
		],
		result: rateDate,
	};
}

/**
 * Derives the Indian Financial Year (`FY YYYY-YY`) for a given calendar date.
 *
 * Purpose: Map sale/event dates consistently into April–March Indian tax years.
 * Inputs: isoDate (YYYY-MM-DD).
 * Outputs: String formatted like `FY 2025-26`.
 * Edge cases: 31-Mar belongs to the ending FY; 01-Apr starts the next FY.
 */
export function deriveIndianFinancialYear(isoDate: string): string {
	const d = parseIsoDateUtc(isoDate);
	const year = d.getUTCFullYear();
	const month = d.getUTCMonth() + 1;
	const startYear = month >= 4 ? year : year - 1;
	const endYearShort = String(startYear + 1).slice(-2);
	return `FY ${startYear}-${endYearShort}`;
}

export interface DisposalInrResult {
	proceedsInr: number;
	costInr: number;
	gainInr: number;
	indiaTerm: DisposalIndiaTerm;
	indiaLongTermDate: string;
	rule115RateDate: string;
	taxYear: string;
	equityComponentInr: number;
	fxComponentInr: number;
}

/**
 * Computes deterministic INR proceeds, cost basis, capital gain, and equity-vs-FX
 * attribution for a lot disposal.
 *
 * Purpose: Ensure reproducible Schedule CG numbers with full explainability.
 * Inputs: lot quantities/cost basis, sale details (date, qty, proceedsFx), rule115FxRate.
 * Outputs: EngineOutput<DisposalInrResult>.
 * Edge cases: Rejects qty <= 0, non-positive FX rates, or saleDate < acquisitionDate.
 */
export function computeDisposalInr(
	lot: {
		assetClass: ForeignLotAssetClass;
		acquisitionDate: string;
		indiaLongTermDate?: string;
		qtyAcquired: number;
		acquisitionCostInr: number;
		acquisitionFmvPerShareFx: number;
		acquisitionFxRate: number;
	},
	sale: {
		saleDate: string;
		qty: number;
		proceedsFx: number;
	},
	rule115FxRate: number,
): EngineOutput<DisposalInrResult> {
	if (lot.qtyAcquired <= 0) {
		throw new CarryForwardEngineError(
			"INVALID_LOT_QTY",
			"Lot acquired quantity must be greater than zero.",
			false,
		);
	}
	if (sale.qty <= 0 || sale.qty > lot.qtyAcquired) {
		throw new CarryForwardEngineError(
			"INVALID_DISPOSAL_QTY",
			`Disposal quantity (${sale.qty}) must be > 0 and <= acquired quantity (${lot.qtyAcquired}).`,
			false,
		);
	}
	if (rule115FxRate <= 0) {
		throw new CarryForwardEngineError(
			"INVALID_FX_RATE",
			"Rule 115 FX rate must be positive.",
			false,
		);
	}

	const termEval = classifyDisposal(lot, sale.saleDate);
	const rateDateEval = rule115RateDateFor(sale.saleDate);
	const perShareCostInr = lot.acquisitionCostInr / lot.qtyAcquired;
	const proceedsInr = roundTo(sale.proceedsFx * rule115FxRate, 2);
	const costInr = roundTo(perShareCostInr * sale.qty, 2);
	const gainInr = roundTo(proceedsInr - costInr, 2);

	const costFx = lot.acquisitionFmvPerShareFx * sale.qty;
	const equityComponentInr = roundTo(
		(sale.proceedsFx - costFx) * lot.acquisitionFxRate,
		2,
	);
	const fxComponentInr = roundTo(gainInr - equityComponentInr, 2);
	const taxYear = deriveIndianFinancialYear(sale.saleDate);

	return {
		engine_version: CA_CF_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs: {
			assetClass: lot.assetClass,
			acquisitionDate: lot.acquisitionDate,
			saleDate: sale.saleDate,
			qty: sale.qty,
			proceedsFx: sale.proceedsFx,
			rule115FxRate,
			perShareCostInr: roundTo(perShareCostInr, 6),
		},
		formula:
			"gainInr = round(proceedsFx * rule115FxRate, 2) - round((acquisitionCostInr / qtyAcquired) * qty, 2)",
		steps: [
			`Per-share INR cost basis: ${roundTo(perShareCostInr, 4)}.`,
			`Proceeds INR = ${sale.proceedsFx} * ${rule115FxRate} = ${proceedsInr}.`,
			`Cost INR = ${roundTo(perShareCostInr, 4)} * ${sale.qty} = ${costInr}.`,
			`Net gain INR = ${gainInr} (Term: ${termEval.result.indiaTerm}, Tax Year: ${taxYear}).`,
			`Attribution: equity ${equityComponentInr} INR, FX translation ${fxComponentInr} INR.`,
		],
		result: {
			proceedsInr,
			costInr,
			gainInr,
			indiaTerm: termEval.result.indiaTerm,
			indiaLongTermDate: termEval.result.indiaLongTermDate,
			rule115RateDate: rateDateEval.result,
			taxYear,
			equityComponentInr,
			fxComponentInr,
		},
	};
}

/**
 * Determines lot lifecycle status from acquired vs remaining open quantities.
 *
 * Purpose: Keep lot status consistent across partial and full disposals.
 * Inputs: qtyAcquired, qtyOpen (numeric).
 * Outputs: `OPEN` | `PARTIAL` | `CLOSED`.
 * Edge cases: Treats remaining open qty <= 1e-9 as `CLOSED` to handle floating precision.
 */
export function nextLotStatus(
	qtyAcquired: number,
	qtyOpen: number,
): ForeignLotStatus {
	if (qtyOpen <= 1e-9) return "CLOSED";
	if (qtyOpen + 1e-9 < qtyAcquired) return "PARTIAL";
	return "OPEN";
}
