/**
 * @file fintekpro-itr-prior-ay-sync-engine.ts
 * @description Pure deterministic prior-year ITR roll-forward and CBDT-compatible JSON synthesizer
 *              for FintekPro retail auto-sync and the federated TaxLegal bridge.
 *
 * Complies with FintekPro GCR v1.0:
 * - Zero DB calls, zero network calls, zero randomness
 * - Every output carries `engine_version`, `calculation_timestamp`, inputs, formula & steps
 * - Masks 12-digit Aadhaar values before export/log serialization
 */

export const FINTEKPRO_PRIOR_ITR_SYNC_ENGINE_VERSION =
	"fintekpro-prior-itr-sync-v1.0.0";

const AADHAAR_REGEX = /\b(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})\b/g;

function parseAyStartYear(ay: string): number {
	const m = /^(\d{4})-\d{2}$/.exec(String(ay || "").trim());
	return m ? Number(m[1]) : 2026;
}

function ayToFy(ay: string): string {
	const y = parseAyStartYear(ay);
	return `${y - 1}-${String(y).slice(-2)}`;
}

/**
 * Recursively masks 12-digit Aadhaar strings (`********1234`) while leaving PAN/TAN/IFSC untouched.
 */
export function maskAadhaarInObject<T>(input: T): T {
	if (typeof input === "string") {
		return input.replace(AADHAAR_REGEX, (_m, _a, _b, last4) => `********${last4}`) as unknown as T;
	}
	if (Array.isArray(input)) {
		return input.map((v) => maskAadhaarInObject(v)) as unknown as T;
	}
	if (input && typeof input === "object" && !(input instanceof Date)) {
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
			if (k === "_rawDraft") continue; // never recurse into raw snapshot mirror
			if (/aadhaar|aadhar/i.test(k) && typeof v === "string") {
				const digits = v.replace(/\D/g, "");
				out[k] = digits.length >= 4 ? `********${digits.slice(-4)}` : "********";
			} else {
				out[k] = maskAadhaarInObject(v);
			}
		}
		return out as T;
	}
	return input;
}

export interface PriorItrCarryForwardLossItem {
	lossType: string;
	originAy: string;
	amountInr: number;
	maxYears: number | null;
}

export interface RolledForwardDraftResult {
	targetAy: string;
	targetFy: string;
	sourceAy: string;
	itrForm: string;
	taxRegime: string;
	personalInfo: Record<string, unknown>;
	bankDetails: Record<string, unknown>;
	salaryEmployersCarryForward: Array<{ employerName: string; employerTan: string }>;
	housePropertyStructureCarryForward: Array<Record<string, unknown>>;
	unabsorbedLossesCfl: PriorItrCarryForwardLossItem[];
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: Record<string, unknown>;
	formula_applied: string;
	intermediate_steps: string[];
}

/**
 * Deterministically rolls forward non-volatile master fields, employer TAN skeletons,
 * house property structures, and statutory carry-forward losses (8-AY window / unlimited Sec 32(2))
 * from a prior AY `itr_prefilled_forms` row into `targetAy`.
 */
export function rollForwardPriorItrDraftToTargetAy(
	prior: Record<string, unknown>,
	targetAy: string,
): RolledForwardDraftResult {
	const sourceAy = String(prior.assessmentYear || prior.assessment_year || "2025-26");
	const targetYear = parseAyStartYear(targetAy);
	const rawPersonal = maskAadhaarInObject(
		((prior.personalInfo || prior.personal_info || {}) as Record<string, unknown>),
	);
	const rawSalary = (prior.salaryDetails || prior.incomeFromSalary || {}) as Record<string, unknown>;
	const rawHp = (prior.housePropertyDetails || prior.incomeFromHouseProperty || {}) as Record<string, unknown>;
	const rawComp = (prior.taxComputation || prior.tax_computation || {}) as Record<string, unknown>;

	// Master bank details carried forward
	const bankDetails = maskAadhaarInObject(
		((prior.bankDetails || rawPersonal.bankDetails || {}) as Record<string, unknown>),
	);

	// Employer TAN skeletons only (zero out current-year salary & TDS amounts)
	const employersRaw = Array.isArray(rawSalary.employers)
		? (rawSalary.employers as Array<Record<string, unknown>>)
		: rawSalary.employerName || rawSalary.employerTan
			? [rawSalary]
			: [];
	const salaryEmployersCarryForward = employersRaw
		.map((emp) => ({
			employerName: String(emp.employerName || emp.name || "").trim(),
			employerTan: String(emp.employerTan || emp.tan || "").trim().toUpperCase(),
		}))
		.filter((e) => e.employerName || e.employerTan);

	// House property structural skeleton (reset current-year rent/interest to 0)
	const hpRaw = Array.isArray(rawHp.properties)
		? (rawHp.properties as Array<Record<string, unknown>>)
		: rawHp.address || rawHp.propertyAddress
			? [rawHp]
			: [];
	const housePropertyStructureCarryForward = hpRaw.map((p) => ({
		address: String(p.address || p.propertyAddress || "").trim(),
		ownershipPercent: Number(p.ownershipPercent || 100),
		lenderPan: p.lenderPan ? String(p.lenderPan).toUpperCase() : null,
		coOwnerPan: p.coOwnerPan ? String(p.coOwnerPan).toUpperCase() : null,
		annualRentInr: 0,
		interestBorrowedCapitalInr: 0,
	}));

	// Statutory carry-forward losses within 8-AY window (unlimited for unabsorbed depreciation s.32(2))
	const rawLosses = Array.isArray(rawComp.unabsorbedLossesCfl)
		? (rawComp.unabsorbedLossesCfl as Array<Record<string, unknown>>)
		: Array.isArray(prior.losses)
			? (prior.losses as Array<Record<string, unknown>>)
			: [];
	const unabsorbedLossesCfl: PriorItrCarryForwardLossItem[] = [];
	for (const l of rawLosses) {
		const lossType = String(l.lossType || "").toUpperCase();
		const originAy = String(l.originAy || sourceAy);
		const amountInr = Math.max(0, Number(l.amountInr || 0));
		if (amountInr <= 0) continue;
		const originYear = parseAyStartYear(originAy);
		const isUnabsorbedDep = lossType.includes("DEPRECIATION") || lossType.includes("32(2)");
		const maxYears = isUnabsorbedDep ? null : 8;
		const age = targetYear - originYear;
		if (age >= 0 && (maxYears === null || age <= maxYears)) {
			unabsorbedLossesCfl.push({ lossType, originAy, amountInr, maxYears });
		}
	}

	const personalClean: Record<string, unknown> = { ...rawPersonal };
	delete personalClean._rawDraft;

	return {
		targetAy,
		targetFy: ayToFy(targetAy),
		sourceAy,
		itrForm: String(prior.itrForm || "ITR-1"),
		taxRegime: String(prior.taxRegime || "new"),
		personalInfo: personalClean,
		bankDetails,
		salaryEmployersCarryForward,
		housePropertyStructureCarryForward,
		unabsorbedLossesCfl,
		engine_version: FINTEKPRO_PRIOR_ITR_SYNC_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs_used: {
			sourceAy,
			targetAy,
			employerCount: salaryEmployersCarryForward.length,
			housePropertyCount: housePropertyStructureCarryForward.length,
			priorLossesCount: rawLosses.length,
		},
		formula_applied:
			"Carry forward master info, bank IFSC, employer TAN skeletons (amounts=0), HP ownership/lender structure (rent/interest=0), and Schedule CFL losses where (targetAY - originAY) <= 8 (unlimited for u/s 32(2)).",
		intermediate_steps: [
			`Cloned sanitized personal & bank master from AY ${sourceAy}`,
			`Carried ${salaryEmployersCarryForward.length} employer TAN skeleton(s) with zeroed current-year amounts`,
			`Retained ${unabsorbedLossesCfl.length} eligible carry-forward loss item(s) for AY ${targetAy}`,
		],
	};
}

export interface PriorItrRowForSynthesis {
	assessmentYear: string;
	itrForm: string;
	filingStatus?: string | null;
	acknowledgmentNumber?: string | null;
	filedAt?: Date | string | null;
	personalInfo?: unknown;
	incomeFromSalary?: unknown;
	incomeFromHouseProperty?: unknown;
	incomeFromCapitalGains?: unknown;
	incomeFromBusinessProfession?: unknown;
	incomeFromOtherSources?: unknown;
	deductionsChapter6A?: unknown;
	taxComputation?: unknown;
	itrJsonData?: unknown;
}

/**
 * Produces a CBDT-compatible `ITR` root JSON object (masked of Aadhaar) consumable directly
 * by TaxLegal's `parseFiledItrJson` parser (`server/core/itr-history-parse-engine.ts`).
 */
export function synthesizeCbdtCompatiblePriorItrJson(
	row: PriorItrRowForSynthesis,
): Record<string, unknown> {
	// Return existing CBDT JSON if already present and structured
	if (
		row.itrJsonData &&
		typeof row.itrJsonData === "object" &&
		"ITR" in (row.itrJsonData as Record<string, unknown>)
	) {
		return maskAadhaarInObject(row.itrJsonData as Record<string, unknown>);
	}

	const normForm = String(row.itrForm || "ITR-1").toUpperCase();
	const formKey =
		normForm === "ITR-2"
			? "ITR2"
			: normForm === "ITR-3"
				? "ITR3"
				: normForm === "ITR-4"
					? "ITR4"
					: "ITR1";
	const ayYear = parseAyStartYear(row.assessmentYear);
	const personal = maskAadhaarInObject(
		((row.personalInfo || {}) as Record<string, unknown>),
	);
	const comp = (row.taxComputation || {}) as Record<string, unknown>;
	const rawSalary = (row.incomeFromSalary || {}) as Record<string, unknown>;
	const rawCg = (row.incomeFromCapitalGains || {}) as Record<string, unknown>;
	const rawOs = (row.incomeFromOtherSources || {}) as Record<string, unknown>;
	const rawDed = (row.deductionsChapter6A || {}) as Record<string, unknown>;

	const nameStr = String(
		personal.name ||
			personal.fullName ||
			[personal.firstName, personal.lastName].filter(Boolean).join(" ") ||
			"Taxpayer",
	).trim();
	const pan = String(personal.pan || "").trim().toUpperCase();
	const filedOnIso = row.filedAt
		? new Date(row.filedAt).toISOString().slice(0, 10)
		: undefined;

	const totalIncome = Number(
		comp.totalIncome || comp.totalTaxableIncome || comp.taxableIncome || 0,
	);
	const grossTotalIncome = Number(
		comp.grossTotalIncome ||
			Number(rawSalary.netSalary || rawSalary.grossSalary || 0) +
				Number(rawCg.totalCapitalGains || rawCg.stcg || 0) +
				Number(rawOs.totalOtherSources || rawOs.interestIncome || 0) ||
			totalIncome,
	);
	const totalTax = Number(comp.totalTaxLiability || comp.taxLiability || 0);
	const dedTotal = Number(rawDed.totalDeductions || rawDed.section80C || 0);

	return {
		ITR: {
			[formKey]: {
				CreationInfo: {
					SWVersionNo: FINTEKPRO_PRIOR_ITR_SYNC_ENGINE_VERSION,
					SWCreatedBy: "FINTEKPRO_BRIDGE",
					JSONCreationDate: new Date().toISOString().slice(0, 10),
				},
				Form_ITR1: formKey === "ITR1" ? { FormName: "ITR-1", AssessmentYear: String(ayYear) } : undefined,
				[`Form_${formKey}`]: {
					FormName: normForm,
					AssessmentYear: String(ayYear),
					SchemaVer: "Ver1.0",
				},
				PartA_GEN1: {
					PersonalInfo: {
						AssesseeName: { FirstName: nameStr },
						PAN: pan,
						...(personal.dateOfBirth ? { DOB: String(personal.dateOfBirth) } : {}),
					},
					FilingStatus: {
						ReturnFileSec: 11,
						...(row.acknowledgmentNumber
							? { OrigRetFiledAckNo: String(row.acknowledgmentNumber) }
							: {}),
						...(filedOnIso ? { OrigRetFiledDate: filedOnIso } : {}),
					},
				},
				ITR1_IncomeDeductions:
					formKey === "ITR1"
						? {
								GrossTotIncome: grossTotalIncome,
								TotalIncome: totalIncome,
								DeductUndChapVIA: { TotalChapVIADeductions: dedTotal },
							}
						: undefined,
				"PartB-TI": {
					GrossTotalIncome: grossTotalIncome,
					DeductionsUnderScheduleVIA: dedTotal,
					TotalIncome: totalIncome,
					GrossTotalIncomeOfIncome: grossTotalIncome,
				},
				"PartB_TTI": {
					ComputationOfTaxLiability: {
						AggregateTaxInterestLiability: totalTax,
						TotalTaxPayable: totalTax,
					},
				},
			},
		},
		_fintekproMeta: {
			assessmentYear: row.assessmentYear,
			itrForm: normForm,
			filingStatus: row.filingStatus || "filed",
			acknowledgmentNumber: row.acknowledgmentNumber || null,
			filedOn: filedOnIso || null,
			engine_version: FINTEKPRO_PRIOR_ITR_SYNC_ENGINE_VERSION,
		},
	};
}
