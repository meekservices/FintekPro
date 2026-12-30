/**
 * Pure Deterministic DIY Income Tax Return Assistant Engine (`FintekPro`)
 * (`FINTEKPRO_DIY_ITR_ENGINE_V1.0`)
 *
 * Strictly pure: zero database calls, zero network calls, zero randomness.
 * Designed for everyday taxpayers with zero tax jargon:
 * 1. `recommendDiyFormFromLifeEvents` — plain-English form selector from 6 simple toggles.
 * 2. `parseDiyItdPrefillJson` — parses a taxpayer's downloaded Income Tax `prefill.json`
 *    into normalized DIY wizard state with masked PAN & bank account.
 * 3. `evaluateDiyNoticeSafeReadiness` — checks common rejection/notice triggers
 *    (PAN, Refund Bank IFSC/Account, Sec. 139(9) TDS-without-income, 80C/80TTA caps,
 *    capital gains/foreign assets form eligibility) with FASP-AI v1.0 decision-support metadata.
 */

export const DIY_ITR_ENGINE_VERSION = "FINTEKPRO_DIY_ITR_ENGINE_V1.0";
export const DIY_ITR_FASP_MODEL_VERSION = "fasp-ai-diy-itr-v1.0";

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const BANK_ACC_REGEX = /^[A-Z0-9]{9,18}$/;

export interface DiyLifeEventsInput {
	hasSalary?: boolean;
	hasHouseOrHomeLoan?: boolean;
	hasStocksOrMutualFunds?: boolean;
	hasFreelanceOrBusiness?: boolean;
	isPresumptive44AD44ADA?: boolean;
	hasForeignStocksOrAssets?: boolean;
	totalIncomeInr?: number;
}

export interface DiyLifeEventsRecommendation {
	recommendedForm: "ITR-1" | "ITR-2" | "ITR-3" | "ITR-4";
	plainEnglishReason: string;
	checklistTips: string[];
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: DiyLifeEventsInput;
	formula_applied: string;
	intermediate_steps: string[];
}

export interface DiyParsedPrefillResult {
	panMasked: string;
	pan: string;
	name: string;
	assessmentYear: string;
	salaryDetails: {
		grossSalary: number;
		standardDeduction: number;
	};
	housePropertyDetails: {
		netIncome: number;
	};
	otherIncomeDetails: {
		interestIncome: number;
		dividendIncome: number;
		otherIncome: number;
	};
	deductionDetails: {
		section80C: number;
		section80D: number;
		section80G: number;
		section80TTA: number;
	};
	taxPaymentDetails: {
		tdsCredits: number;
		tcsCredits: number;
		advanceTax: number;
		selfAssessmentTax: number;
	};
	bankDetails: {
		bankName: string;
		ifscCode: string;
		accountNumber: string;
		accountMasked: string;
	};
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: {
		panMasked: string;
		assessmentYear: string;
		sourceShape: "ITR_ENVELOPE" | "PORTAL_PREFILL";
	};
	formula_applied: string;
	intermediate_steps: string[];
}

export interface DiyNoticeSafeCheck {
	id: string;
	label: string;
	code: string;
	severity: "BLOCKER" | "WARNING" | "PASS";
	message: string;
}

export interface DiyNoticeSafeReadinessResult {
	readinessScore: number;
	readyForUpload: boolean;
	blockerCount: number;
	warningCount: number;
	checks: DiyNoticeSafeCheck[];
	verifiedBankName?: string;
	recommendation: string;
	confidence_score: number;
	factors_considered: string[];
	model_version: string;
	timestamp: string;
	disclaimers: string[];
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: {
		itrForm: string;
		assessmentYear: string;
		panMasked: string;
		accountMasked: string | null;
		ifscCode: string | null;
	};
	formula_applied: string;
	intermediate_steps: string[];
}

function n(v: unknown): number {
	const parsed = Number(v ?? 0);
	return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}

function maskPan(pan?: string): string {
	const clean = String(pan || "").trim().toUpperCase();
	if (clean.length === 10) return `${clean.slice(0, 5)}****${clean.slice(9)}`;
	return "****";
}

function maskAccount(acc?: string): string {
	const clean = String(acc || "").trim();
	if (!clean) return "";
	if (clean.length <= 4) return "****";
	return `****${clean.slice(-4)}`;
}

/**
 * Recommends the correct Income Tax Return form in plain English from everyday life-event toggles.
 *
 * Purpose: Let a first-time taxpayer pick the right ITR form without knowing Income Tax section numbers.
 * Inputs: `events` flags and optional `totalIncomeInr`, plus optional deterministic timestamp.
 * Outputs: `DiyLifeEventsRecommendation` with plain-English explanation and checklist tips.
 * Edge cases: Foreign stocks/assets or income > ₹50L upgrade simple salary filers from ITR-1 to ITR-2.
 */
export function recommendDiyFormFromLifeEvents(
	events: DiyLifeEventsInput,
	calculationTimestamp?: string,
): DiyLifeEventsRecommendation {
	const ts = calculationTimestamp || new Date().toISOString();
	const totalIncome = Math.max(0, n(events.totalIncomeInr));
	const hasBiz = Boolean(events.hasFreelanceOrBusiness);
	const hasCg = Boolean(events.hasStocksOrMutualFunds);
	const hasForeign = Boolean(events.hasForeignStocksOrAssets);
	const tips: string[] = [];

	let recommendedForm: "ITR-1" | "ITR-2" | "ITR-3" | "ITR-4" = "ITR-1";
	let reason =
		"ITR-1 (Sahaj) fits salaried residents with simple interest income, up to 1 house property, and total income up to ₹50 lakh.";

	if (hasBiz) {
		if (
			events.isPresumptive44AD44ADA &&
			!hasCg &&
			!hasForeign &&
			totalIncome <= 5_000_000
		) {
			recommendedForm = "ITR-4";
			reason =
				"ITR-4 (Sugam) fits freelancers or small businesses opting for simplified presumptive income with no capital gains or foreign assets.";
			tips.push("Keep your annual bank/digital receipts summary handy.");
		} else {
			recommendedForm = "ITR-3";
			reason =
				"ITR-3 is required when freelance/business income is combined with stocks/mutual fund capital gains, foreign assets, or income above ₹50 lakh.";
			tips.push("Review Profit & Loss summary before submitting.");
		}
	} else if (hasForeign || hasCg || totalIncome > 5_000_000) {
		recommendedForm = "ITR-2";
		const reasons: string[] = [];
		if (hasCg) reasons.push("stocks or mutual fund gains");
		if (hasForeign) reasons.push("foreign/US stocks or overseas assets");
		if (totalIncome > 5_000_000) reasons.push("total income above ₹50 lakh");
		reason = `ITR-2 is recommended because you selected ${reasons.join(", ")}.`;
	}

	if (events.hasSalary) tips.push("Keep your Form 16 PDF or Income Tax prefill.json ready.");
	if (events.hasHouseOrHomeLoan) tips.push("Keep your bank home-loan interest certificate handy.");
	if (hasCg) tips.push("Use 'Pull My FintekPro Stocks & MF Gains' to avoid manual gain math.");
	if (hasForeign) tips.push("Remember to declare overseas holdings under Schedule FA.");

	return {
		recommendedForm,
		plainEnglishReason: reason,
		checklistTips: tips,
		engine_version: DIY_ITR_ENGINE_VERSION,
		calculation_timestamp: ts,
		inputs_used: events,
		formula_applied:
			"IF freelance/business -> (presumptive & no CG/FA & <=50L ? ITR-4 : ITR-3); ELSE IF CG/FA/>50L -> ITR-2; ELSE -> ITR-1",
		intermediate_steps: [
			`Evaluated life-event flags (salary=${Boolean(events.hasSalary)}, cg=${hasCg}, biz=${hasBiz}, foreign=${hasForeign}).`,
			`Total income proxy: ₹${totalIncome.toLocaleString("en-IN")}.`,
			`Selected ${recommendedForm}.`,
		],
	};
}

/**
 * Parses a taxpayer's downloaded Income Tax portal `prefill.json` (or `ITR.ITR1..4` envelope)
 * into normalized DIY wizard fields so everyday users do not have to re-type Form 16 or TDS rows.
 *
 * Purpose: Zero-typing DIY auto-fill directly from official government prefill JSON.
 * Inputs: `rawJson` (object or JSON string) and optional deterministic timestamp.
 * Outputs: `DiyParsedPrefillResult` with masked PAN and bank account metadata.
 * Edge cases: Throws descriptive error on malformed JSON or empty non-object input.
 */
export function parseDiyItdPrefillJson(
	rawJson: unknown,
	calculationTimestamp?: string,
): DiyParsedPrefillResult {
	const ts = calculationTimestamp || new Date().toISOString();
	let doc: any = rawJson;
	if (typeof rawJson === "string") {
		doc = JSON.parse(rawJson);
	}
	if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
		throw new Error("Please upload a valid Income Tax prefill.json file.");
	}

	const itrEnv = doc.ITR && typeof doc.ITR === "object" ? doc.ITR : null;
	const formKey = itrEnv
		? (["ITR1", "ITR2", "ITR3", "ITR4"].find((k) => itrEnv[k]) as string | undefined)
		: undefined;
	const root: any = formKey ? itrEnv[formKey] : doc;
	const sourceShape = formKey ? "ITR_ENVELOPE" : "PORTAL_PREFILL";

	const pInfo =
		root.PersonalInfo || root.PartA_GEN1?.PersonalInfo || root.personalInfo || doc.personalInfo || {};
	const nameObj = pInfo.AssesseeName || pInfo.assesseeName || {};
	const name =
		[nameObj.FirstName || nameObj.firstName, nameObj.SurNameOrOrgName || nameObj.lastName]
			.filter(Boolean)
			.join(" ")
			.trim() || String(pInfo.name || "Taxpayer").trim();

	const rawPan = String(pInfo.PAN || pInfo.pan || "").trim().toUpperCase();
	const pan = PAN_REGEX.test(rawPan) ? rawPan : "";
	const panMasked = pan ? maskPan(pan) : "****";

	const meta = (formKey && root[`Form_${formKey}`]) || {};
	const rawAy = String(meta.AssessmentYear || root.assessmentYear || doc.assessmentYear || "2026-27").trim();
	const assessmentYear = /^\d{4}$/.test(rawAy)
		? `${rawAy}-${String((Number(rawAy) + 1) % 100).padStart(2, "0")}`
		: rawAy;

	const tdsSalNode = root.TDSonSalaries || root.tdsOnSalaries;
	const tdsSalArr = Array.isArray(tdsSalNode?.TDSonSalary)
		? tdsSalNode.TDSonSalary
		: Array.isArray(tdsSalNode)
			? tdsSalNode
			: [];
	const salFromTds = tdsSalArr.reduce(
		(s: number, r: any) => s + Math.max(0, n(r?.IncChrgSal ?? r?.incomeChargeableSal)),
		0,
	);
	const grossSalary = Math.max(
		n(root.IncomeDeductions?.GrossSalary ?? root.PartB_TI?.Salaries ?? doc.insights?.salaryIncome),
		salFromTds,
	);
	const standardDeduction = n(root.IncomeDeductions?.DeductionUs16ia ?? (grossSalary > 0 ? 75000 : 0));

	const hpNet = n(
		root.IncomeDeductions?.TotalIncomeOfHP ?? root.ScheduleHP?.TotalIncomeOfHP ?? root.PartB_TI?.IncFromHP,
	);
	const interestIncome = n(root.ScheduleOS?.IntrstFrmSavBank ?? doc.insights?.interestIncome);
	const dividendIncome = n(root.ScheduleOS?.DividendInc ?? doc.insights?.dividendIncome);
	const otherIncome = Math.max(
		0,
		n(root.IncomeDeductions?.IncomeOthSrc ?? root.PartB_TI?.IncFromOS) - interestIncome - dividendIncome,
	);

	const via = root.IncomeDeductions?.DeductUndChapVIA || root.PartB_TI?.DeductionsUnderScheduleVIA || root.deductions || {};
	const tdsFromSal =
		n(tdsSalNode?.TotalTDSonSalaries) ||
		tdsSalArr.reduce((s: number, r: any) => s + Math.max(0, n(r?.TotalTDSSal ?? r?.tdsDeducted)), 0);
	const taxesNode = root.PartB_TTI?.TaxPaid?.TaxesPaid || {};
	const tdsCredits = Math.max(n(taxesNode.TDS ?? root.taxPayments?.tdsPaid), tdsFromSal);
	const tcsCredits = n(taxesNode.TCS ?? root.ScheduleTCS?.TotalSchTCS);
	const advanceTax = n(taxesNode.AdvanceTax ?? root.taxPayments?.advanceTaxPaid);
	const selfAssessmentTax = n(taxesNode.SelfAssessmentTax ?? root.taxPayments?.selfAssessmentTaxPaid);

	const bankArr = root.BankAccountDtls?.AddnlBankDetails || root.bankAccountDtls || doc.bankAccounts || [];
	const banks = Array.isArray(bankArr) ? bankArr : [];
	const prefBank = banks.find((b: any) => b?.UseForRefund === "Y" || b?.useForRefund === true) || banks[0] || {};
	const accountNumber = String(prefBank.BankAccountNo || prefBank.accountNumber || "").trim();

	return {
		panMasked,
		pan,
		name,
		assessmentYear,
		salaryDetails: { grossSalary, standardDeduction },
		housePropertyDetails: { netIncome: hpNet },
		otherIncomeDetails: { interestIncome, dividendIncome, otherIncome },
		deductionDetails: {
			section80C: n(via.Section80C ?? via.section80C),
			section80D: n(via.Section80D ?? via.section80D),
			section80G: n(via.Section80G ?? via.section80G),
			section80TTA: n(via.Section80TTA ?? via.section80TTA),
		},
		taxPaymentDetails: { tdsCredits, tcsCredits, advanceTax, selfAssessmentTax },
		bankDetails: {
			bankName: String(prefBank.BankName || prefBank.bankName || "").trim(),
			ifscCode: String(prefBank.IFSCCode || prefBank.ifscCode || "").trim().toUpperCase(),
			accountNumber,
			accountMasked: maskAccount(accountNumber),
		},
		engine_version: DIY_ITR_ENGINE_VERSION,
		calculation_timestamp: ts,
		inputs_used: { panMasked, assessmentYear, sourceShape },
		formula_applied: "Extracted PersonalInfo, Income, VI-A Deductions, TDS/Advance Tax, and primary refund bank account.",
		intermediate_steps: [
			`Parsed ${sourceShape} for AY ${assessmentYear} (${panMasked}).`,
			`Gross salary detected: ₹${grossSalary.toLocaleString("en-IN")}.`,
			`TDS credits detected: ₹${tdsCredits.toLocaleString("en-IN")}.`,
		],
	};
}

/**
 * Evaluates plain-English DIY Notice-Safe Readiness checks before the user downloads
 * or attaches their offline ITR JSON on the Income Tax Department portal.
 *
 * Purpose: Catch common self-filing rejections (PAN, IFSC, 80C cap, Sec. 139(9) TDS-without-income)
 *          while attaching mandatory FASP-AI v1.0 decision-support disclaimers.
 * Inputs: Taxpayer form summary + optional live IFSC evidence from Sandbox.
 * Outputs: `DiyNoticeSafeReadinessResult`.
 * Edge cases: Zero autonomous filing — always instructs human review & portal confirmation.
 */
export function evaluateDiyNoticeSafeReadiness(input: {
	itrForm: string;
	assessmentYear: string;
	pan: string;
	grossTotalIncome: number;
	tdsCredits: number;
	section80C?: number;
	section80TTA?: number;
	hasCapitalGains?: boolean;
	hasForeignAssets?: boolean;
	bankDetails?: { ifscCode?: string; accountNumber?: string };
	ifscEvidence?: {
		status: "VERIFIED_LIVE" | "NOT_FOUND_LIVE" | "FORMAT_VALID_FALLBACK";
		bankName?: string;
		branch?: string;
	};
	calculationTimestamp?: string;
}): DiyNoticeSafeReadinessResult {
	const ts = input.calculationTimestamp || new Date().toISOString();
	const cleanPan = String(input.pan || "").trim().toUpperCase();
	const panMasked = maskPan(cleanPan);
	const cleanIfsc = String(input.bankDetails?.ifscCode || "").trim().toUpperCase();
	const cleanAcc = String(input.bankDetails?.accountNumber || "").trim().toUpperCase();
	const accMasked = maskAccount(cleanAcc) || null;
	const checks: DiyNoticeSafeCheck[] = [];
	const factors: string[] = [];

	if (!PAN_REGEX.test(cleanPan)) {
		checks.push({
			id: "PAN_CHECK",
			label: "PAN Format",
			code: "INVALID_PAN",
			severity: "BLOCKER",
			message: "Enter a valid 10-character PAN (example: ABCPD1234F).",
		});
	} else {
		checks.push({
			id: "PAN_CHECK",
			label: "PAN Format",
			code: "PAN_OK",
			severity: "PASS",
			message: `PAN ${panMasked} format looks valid.`,
		});
		factors.push(`PAN verified (${panMasked})`);
	}

	if (input.tdsCredits > 0 && input.grossTotalIncome <= 0) {
		checks.push({
			id: "TDS_INCOME_CHECK",
			label: "TDS vs Income Match",
			code: "DEFECTIVE_139_9_TDS_WITHOUT_INCOME",
			severity: "BLOCKER",
			message:
				"You entered TDS tax credits, but total income is ₹0. Add the matching salary/interest income to avoid a defective-return notice.",
		});
	} else {
		checks.push({
			id: "TDS_INCOME_CHECK",
			label: "TDS vs Income Match",
			code: "TDS_INCOME_OK",
			severity: "PASS",
			message: "Income and TDS credit entries are consistent.",
		});
	}

	if (input.itrForm === "ITR-1" && (input.hasCapitalGains || input.hasForeignAssets)) {
		checks.push({
			id: "FORM_MATCH",
			label: "Right ITR Form Check",
			code: "ITR1_COMPLEX_INCOME",
			severity: "BLOCKER",
			message:
				"ITR-1 cannot include stock/mutual fund capital gains or foreign assets. Switch to ITR-2 to prevent portal rejection.",
		});
	} else {
		checks.push({
			id: "FORM_MATCH",
			label: "Right ITR Form Check",
			code: "FORM_MATCH_OK",
			severity: "PASS",
			message: `${input.itrForm} matches your selected income types.`,
		});
	}

	if (n(input.section80C) > 150000) {
		checks.push({
			id: "CAP_80C",
			label: "Section 80C Limit",
			code: "SEC_80C_OVER_LIMIT",
			severity: "BLOCKER",
			message: "Section 80C deduction is capped at ₹1,50,000 per year.",
		});
	}

	if (n(input.section80TTA) > 10000) {
		checks.push({
			id: "CAP_80TTA",
			label: "Section 80TTA Limit",
			code: "SEC_80TTA_OVER_LIMIT",
			severity: "WARNING",
			message: "Section 80TTA savings-interest deduction is capped at ₹10,000 (use 80TTB for senior citizens).",
		});
	}

	let verifiedBankName: string | undefined;
	if (cleanIfsc || cleanAcc) {
		if (!IFSC_REGEX.test(cleanIfsc) || !BANK_ACC_REGEX.test(cleanAcc)) {
			checks.push({
				id: "REFUND_BANK",
				label: "Refund Bank Details",
				code: "INVALID_REFUND_BANK",
				severity: "BLOCKER",
				message: "Enter both a valid 11-character IFSC code and a 9–18 character bank account number.",
			});
		} else if (input.ifscEvidence?.status === "NOT_FOUND_LIVE") {
			checks.push({
				id: "REFUND_BANK",
				label: "Refund Bank Details",
				code: "IFSC_NOT_FOUND",
				severity: "BLOCKER",
				message: `IFSC ${cleanIfsc} was not found in the bank master directory.`,
			});
		} else if (input.ifscEvidence?.status === "VERIFIED_LIVE" && input.ifscEvidence.bankName) {
			verifiedBankName = input.ifscEvidence.branch
				? `${input.ifscEvidence.bankName} (${input.ifscEvidence.branch})`
				: input.ifscEvidence.bankName;
			checks.push({
				id: "REFUND_BANK",
				label: "Refund Bank Details",
				code: "BANK_IFSC_VERIFIED",
				severity: "PASS",
				message: `Refund bank IFSC verified: ${verifiedBankName} (${accMasked}).`,
			});
			factors.push(`Verified bank IFSC ${cleanIfsc}`);
		} else {
			checks.push({
				id: "REFUND_BANK",
				label: "Refund Bank Details",
				code: "BANK_FORMAT_OK",
				severity: "PASS",
				message: `Refund bank format looks valid (${cleanIfsc}, ${accMasked}).`,
			});
		}
	} else {
		checks.push({
			id: "REFUND_BANK",
			label: "Refund Bank Details",
			code: "BANK_MISSING_WARNING",
			severity: "WARNING",
			message: "Add your bank account and IFSC code so any tax refund reaches you without delay.",
		});
	}

	const blockerCount = checks.filter((c) => c.severity === "BLOCKER").length;
	const warningCount = checks.filter((c) => c.severity === "WARNING").length;
	const rawScore = Math.max(0, Math.min(100, 100 - blockerCount * 45 - warningCount * 8));
	const readinessScore = blockerCount > 0 ? Math.min(49, rawScore) : rawScore;
	const readyForUpload = blockerCount === 0;
	const confidenceScore = readyForUpload ? (warningCount === 0 ? 92 : 76) : 45;

	return {
		readinessScore,
		readyForUpload,
		blockerCount,
		warningCount,
		checks,
		verifiedBankName,
		recommendation: readyForUpload
			? "Your return passed pre-upload safety checks. Review all numbers carefully before uploading on the Income Tax Department portal."
			: "Fix the highlighted blocker(s) above — or hand off your draft to a verified Chartered Accountant before uploading.",
		confidence_score: confidenceScore,
		factors_considered:
			factors.length > 0 ? factors : ["PAN format", "Income vs TDS match", "ITR form rules"],
		model_version: DIY_ITR_FASP_MODEL_VERSION,
		timestamp: ts,
		disclaimers: [
			"FASP-AI v1.0 Decision Support Only: This tool prepares and checks your return draft; it never files returns autonomously.",
			"Tax computations depend on accurate taxpayer disclosures and current Income Tax Act rules. Consult a practicing Chartered Accountant for complex income, foreign assets, or notice responses.",
		],
		engine_version: DIY_ITR_ENGINE_VERSION,
		calculation_timestamp: ts,
		inputs_used: {
			itrForm: input.itrForm,
			assessmentYear: input.assessmentYear,
			panMasked,
			accountMasked: accMasked,
			ifscCode: cleanIfsc || null,
		},
		formula_applied:
			"score = clamp(100 - 45*blockers - 8*warnings, 0, 100); if blockers > 0 then min(49, score)",
		intermediate_steps: [
			`Checked ${checks.length} plain-English filing safety gates for ${input.itrForm} AY ${input.assessmentYear}.`,
			`Found ${blockerCount} blocker(s) and ${warningCount} warning(s).`,
			`Final DIY readinessScore = ${readinessScore}/100.`,
		],
	};
}
