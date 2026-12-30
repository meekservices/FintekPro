/**
 * @file itr-cockpit-service.ts
 * @description Service orchestrating FintekPro's 360° Assessee ITR Cockpit, real portfolio tax prefill,
 * pre-filing 3-bucket gate, Computation PDF/DOCX exports, batch Form 16 ingestion, and Audit/Trial Balance JSON parsing.
 *
 * Compliant with FintekPro GCR v1.0 & FASP-AI v1.0 (strict layering, masked PAN logs, ORM-only DB access).
 */

import { and, desc, eq } from "drizzle-orm";
import { PDFParse } from "pdf-parse";
import { db } from "../db";
import { itrPrefilledForms, filingRecords } from "@shared/schema/itr";
import { capitalGainsReports, taxCalculations, taxDocuments } from "@shared/schema";
import { caUdinRegister } from "@shared/schema/ca-portal-wave2";
import { caEntityNotices } from "@shared/schema/ca-company-compliance";
import {
	buildCpcLifecycleTimeline,
	computeTaxCreditReconciliation,
	computeThreeColumnAdvanceTaxPlan,
	computeReturnVersionDiff,
	computeYoYComparison,
	evaluateItrUEligibility,
	getDualActMetadata,
	type AdvanceTaxPlannerInput,
	type ReturnComputationSnapshot,
	type TaxCreditBucket,
} from "../core/itr-cockpit-engine";
import {
	buildComputationDocumentModel,
	renderComputationDocx,
	renderComputationPdf,
	type ComputationExportInput,
	type ComputationRenderOptions,
} from "../core/itr-computation-exporter";
import {
	recommendItrFormDeterministically,
	runPreFilingScrutinyShield,
} from "../core/ca-scrutiny-shield-and-doc-classifier";
import { parseForm16Statement } from "../core/ca-form16-and-domestic-cg-engine";
import { indianTaxCalculator } from "./indian-tax-calculator";
import {
	scrutinyShieldInputSchema,
	type ScrutinyShieldInput,
} from "@shared/ca-wave7-ai-validation";
import { logger } from "../logger";

function maskPan(pan?: string | null): string {
	const cleaned = String(pan || "").trim().toUpperCase();
	if (cleaned.length < 10) return "XXXXX0000X";
	return `${cleaned.slice(0, 2)}XXX${cleaned.slice(5, 9)}${cleaned.slice(9)}`;
}

function n(v: unknown): number {
	const num = Number(v ?? 0);
	return Number.isFinite(num) ? Math.round(num) : 0;
}

function deriveFyFromAy(ay: string): string {
	const start = Number.parseInt(ay.split("-")[0], 10);
	if (!Number.isFinite(start)) return "2025-26";
	return `${start - 1}-${String(start).slice(-2)}`;
}

function previousAyOf(ay: string): string {
	const start = Number.parseInt(ay.split("-")[0], 10);
	if (!Number.isFinite(start)) return "2025-26";
	return `${start - 1}-${String(start).slice(-2)}`;
}

function snapshotFromDraft(
	row: typeof itrPrefilledForms.$inferSelect | undefined,
	ay: string,
): ReturnComputationSnapshot | null {
	if (!row) return null;
	const sal = (row.incomeFromSalary || {}) as Record<string, any>;
	const hp = (row.incomeFromHouseProperty || {}) as Record<string, any>;
	const bp = (row.incomeFromBusinessProfession || {}) as Record<string, any>;
	const cg = (row.incomeFromCapitalGains || {}) as Record<string, any>;
	const os = (row.incomeFromOtherSources || {}) as Record<string, any>;
	const ded = (row.deductionsChapter6A || {}) as Record<string, any>;
	const comp = (row.taxComputation || {}) as Record<string, any>;
	const tds = (row.tdsDetails || {}) as Record<string, any>;
	const adv = (row.advanceTaxDetails || {}) as Record<string, any>;

	return {
		assessmentYear: ay,
		salary: Math.max(0, n(sal.grossSalary) - n(sal.standardDeduction)),
		houseProperty: n(hp.netIncome ?? hp.housePropertyIncome),
		businessProfession: n(bp.netProfit ?? bp.businessIncome),
		depreciation: n(bp.depreciation),
		capitalGains: n(cg.shortTermGains) + n(cg.longTermGains),
		otherSources:
			n(os.interestIncome) + n(os.dividendIncome) + n(os.otherIncome),
		exemptIncome: n(comp.exemptIncome),
		clubbingMinorIncome: n(comp.clubbingMinorIncome),
		deductionsChapter6A:
			n(ded.totalDeductions) ||
			n(ded.section80C) + n(ded.section80D) + n(ded.section80G) + n(ded.section80CCD1B),
		taxPayableOnIncome: n(comp.normalSlabTax) + n(comp.specialRateTax),
		surcharge: n(comp.surchargeAmount ?? comp.surcharge),
		cess: n(comp.healthAndEducationCess ?? comp.cess),
		rebate87AAndAgri: n(comp.rebateSection87A ?? comp.rebate87A),
		tdsTcsTotal: n(tds.tdsSalary) + n(tds.tdsOtherThanSalary) + n(tds.tcsCollected) + n(tds.tdsDeducted),
		advanceTax: n(adv.advanceTaxPaid ?? comp.advanceTaxPaid),
		selfAssessmentTax: n(adv.selfAssessmentTax ?? comp.selfAssessmentTax),
		interest234AndFee: n(comp.totalInterestPenalties),
	};
}

/**
 * Fetches real portfolio tax prefill totals for a user from PostgreSQL tables.
 *
 * Purpose: Replace hardcoded mock prefill values with genuine persisted report totals.
 * Inputs: userId and assessmentYear (optional).
 * Outputs: Prefill object with `hasPortfolioData: false` and zeros when no reports exist.
 * Edge cases: Handles DB errors gracefully by returning zeroed empty prefill with a warning.
 */
export async function getPortfolioTaxPrefill(
	userId: string,
	assessmentYear = "2026-27",
) {
	const t0 = Date.now();
	const fy = deriveFyFromAy(assessmentYear);
	try {
		const [cgRows, calcRows] = await Promise.all([
			db
				.select()
				.from(capitalGainsReports)
				.where(
					and(
						eq(capitalGainsReports.userId, userId),
						eq(capitalGainsReports.financialYear, fy),
					),
				)
				.orderBy(desc(capitalGainsReports.generatedAt))
				.limit(10),
			db
				.select()
				.from(taxCalculations)
				.where(
					and(
						eq(taxCalculations.userId, userId),
						eq(taxCalculations.financialYear, fy),
					),
				)
				.orderBy(desc(taxCalculations.updatedAt))
				.limit(1),
		]);

		let stcgEquity111A = 0;
		let ltcgEquity112A = 0;
		let dividendIncome = 0;
		let totalTdsDeducted = 0;

		for (const r of cgRows) {
			stcgEquity111A += Number(r.totalShortTermGains || 0);
			ltcgEquity112A += Number(r.totalLongTermGains || 0);
			dividendIncome += Number(r.totalDividend || 0);
			totalTdsDeducted += Number(r.totalTdsDeducted || 0);
		}

		const latestCalc = calcRows[0];
		const section80C_ELSS = latestCalc
			? Number(latestCalc.section80cDeductions || 0)
			: 0;
		const hasPortfolioData = cgRows.length > 0 || Boolean(latestCalc);

		logger.info("[ItrCockpitService] Portfolio tax prefill loaded", {
			event: "PORTFOLIO_TAX_PREFILL",
			user_id: userId,
			latency_ms: Date.now() - t0,
			status: "success",
		});

		return {
			hasPortfolioData,
			financialYear: fy,
			assessmentYear,
			sourcesCount: cgRows.length,
			capitalGains: {
				stcgEquity111A: Math.round(stcgEquity111A),
				ltcgEquity112A: Math.round(ltcgEquity112A),
				dividendIncome: Math.round(dividendIncome),
			},
			deductions: {
				section80C_ELSS: Math.round(section80C_ELSS),
			},
			taxesPaid: {
				totalTdsDeducted: Math.round(totalTdsDeducted),
			},
		};
	} catch (error) {
		logger.warn("[ItrCockpitService] Portfolio prefill fallback (DB unavailable)", {
			event: "PORTFOLIO_TAX_PREFILL_WARN",
			user_id: userId,
			latency_ms: Date.now() - t0,
			status: "partial",
			error: error instanceof Error ? error.message : String(error),
		});
		return {
			hasPortfolioData: false,
			financialYear: fy,
			assessmentYear,
			sourcesCount: 0,
			capitalGains: {
				stcgEquity111A: 0,
				ltcgEquity112A: 0,
				dividendIncome: 0,
			},
			deductions: {
				section80C_ELSS: 0,
			},
			taxesPaid: {
				totalTdsDeducted: 0,
			},
		};
	}
}

/**
 * Builds the complete 360° Assessee ITR Cockpit summary payload for an Assessment Year.
 *
 * Purpose: Unify profile insights, sync status, AIS/26AS tax-credit reconciliation,
 *          ITR lifecycle/timelines, Audit Summary, Notices, YoY & multi-return diffs,
 *          and per-filing document vault links in one deterministic API call.
 * Inputs: userId, assessmentYear, optional pan.
 * Outputs: Full cockpit summary object with engine metadata.
 * Edge cases: Returns safe empty states when user has no persisted filings/notices yet.
 */
export async function getCockpitSummary(
	userId: string,
	assessmentYear = "2026-27",
	pan?: string,
) {
	const t0 = Date.now();
	const dualAct = getDualActMetadata(assessmentYear);
	const prevAy = previousAyOf(dualAct.assessmentYear);

	let drafts: Array<typeof itrPrefilledForms.$inferSelect> = [];
	let docs: Array<typeof taxDocuments.$inferSelect> = [];
	let udinRows: Array<typeof caUdinRegister.$inferSelect> = [];
	let noticeRows: Array<typeof caEntityNotices.$inferSelect> = [];

	try {
		[drafts, docs] = await Promise.all([
			db
				.select()
				.from(itrPrefilledForms)
				.where(eq(itrPrefilledForms.userId, userId))
				.orderBy(desc(itrPrefilledForms.updatedAt))
				.limit(20),
			db
				.select()
				.from(taxDocuments)
				.where(eq(taxDocuments.userId, userId))
				.orderBy(desc(taxDocuments.createdAt))
				.limit(30),
		]);
	} catch (err) {
		logger.warn("[ItrCockpitService] Draft/doc lookup degraded", {
			event: "COCKPIT_DRAFT_WARN",
			user_id: userId,
			latency_ms: Date.now() - t0,
			status: "partial",
			error: err instanceof Error ? err.message : String(err),
		});
	}

	try {
		[udinRows, noticeRows] = await Promise.all([
			db
				.select()
				.from(caUdinRegister)
				.where(eq(caUdinRegister.caPartnerId, userId))
				.orderBy(desc(caUdinRegister.createdAt))
				.limit(5),
			db
				.select()
				.from(caEntityNotices)
				.where(eq(caEntityNotices.caPartnerId, userId))
				.orderBy(desc(caEntityNotices.createdAt))
				.limit(10),
		]);
	} catch {
		// Optional CA governance tables may be empty or restricted in retail context
	}

	const currentDraft = drafts.find((d) => d.assessmentYear === dualAct.assessmentYear);
	const previousDraft = drafts.find((d) => d.assessmentYear === prevAy);

	const personal = (currentDraft?.personalInfo || {}) as Record<string, any>;
	const resolvedPan = pan || personal.pan || "";
	const panMasked = maskPan(resolvedPan);

	const curSnapshot = snapshotFromDraft(currentDraft, dualAct.assessmentYear);
	const prevSnapshot = snapshotFromDraft(previousDraft, prevAy);

	const compTds = (currentDraft?.tdsDetails || {}) as Record<string, any>;
	const compAdv = (currentDraft?.advanceTaxDetails || {}) as Record<string, any>;
	const computationCredits: TaxCreditBucket = {
		advanceTax: n(compAdv.advanceTaxPaid),
		selfAssessmentTax: n(compAdv.selfAssessmentTax),
		tdsBySection: {
			"192": n(compTds.tdsSalary),
			"194": n(compTds.tdsDividend),
			"194A": n(compTds.tdsInterest),
			"194J": n(compTds.tdsOtherThanSalary),
		},
		tcs: n(compTds.tcsCollected),
	};

	// Only treat AIS/26AS tax credits as reconciled when an actual AIS snapshot exists
	const hasAisSnapshot = Boolean(
		personal._aisTaxCredits &&
			typeof personal._aisTaxCredits === "object" &&
			Object.keys(personal._aisTaxCredits).length > 0,
	);
	const aisMeta = (hasAisSnapshot ? personal._aisTaxCredits : {}) as TaxCreditBucket;
	const aisCredits: TaxCreditBucket = hasAisSnapshot
		? {
				advanceTax: n(aisMeta.advanceTax),
				selfAssessmentTax: n(aisMeta.selfAssessmentTax),
				tdsBySection: aisMeta.tdsBySection || {},
				tcs: n(aisMeta.tcs),
			}
		: {
				advanceTax: 0,
				selfAssessmentTax: 0,
				tdsBySection: {},
				tcs: 0,
			};

	const rawRecon = computeTaxCreditReconciliation(aisCredits, computationCredits);
	const taxCreditReconciliation = hasAisSnapshot
		? rawRecon
		: {
				...rawRecon,
				hasUnclaimedCreditAlert: false,
				alertMessage:
					"AIS / Form 26AS has not been imported yet. Upload prefill.json or AIS/26AS to reconcile tax credits.",
			};
	const yoyComparison = computeYoYComparison(curSnapshot, prevSnapshot);
	const returnVersionDiff = computeReturnVersionDiff({
		original: curSnapshot,
		revised: null,
		updated: null,
	});

	const buildFilingSummary = (
		ay: string,
		draft?: typeof itrPrefilledForms.$inferSelect,
	) => {
		const itrU = evaluateItrUEligibility(ay);
		const isFiled = draft?.filingStatus === "filed";
		const rows = draft
			? [
					{
						id: draft.id,
						returnType: "Original",
						itrForm: draft.itrForm,
						filingDate: draft.filedAt
							? draft.filedAt.toISOString()
							: draft.updatedAt?.toISOString() || null,
						ackNumber: draft.acknowledgmentNumber || null,
						status: isFiled ? "Filed-Verified" : draft.filingStatus || "Draft",
						cpcStatus: isFiled
							? "Pending CPC Intimation u/s 143(1)"
							: "Draft in progress",
						netTotalIncome: (() => {
							const snap = snapshotFromDraft(draft, ay);
							if (!snap) return 0;
							return Math.max(
								0,
								(snap.salary || 0) +
									(snap.houseProperty || 0) +
									(snap.businessProfession || 0) +
									(snap.capitalGains || 0) +
									(snap.otherSources || 0),
							);
						})(),
						taxRegime: draft.taxRegime || "new",
						timeline: buildCpcLifecycleTimeline({
							filedAt: draft.filedAt?.toISOString() || null,
							verifiedAt: isFiled ? draft.filedAt?.toISOString() || null : null,
							status: isFiled ? "verified" : "draft",
						}),
						documents: [
							{ key: "itr_pdf", label: `${draft.itrForm} PDF`, available: isFiled },
							{ key: "itrv_pdf", label: "ITR-V Acknowledgement PDF", available: isFiled },
							{ key: "comp_pdf", label: "Tax Computation PDF", available: true },
							{ key: "comp_docx", label: "Tax Computation Word (.docx)", available: true },
							{ key: "intimation_143_1", label: "Intimation u/s 143(1) PDF", available: false },
							{ key: "ais_pdf", label: "AIS PDF", available: docs.some((d) => d.documentType === "AIS") },
							{ key: "tis_pdf", label: "TIS PDF", available: docs.some((d) => d.documentType === "TIS") },
							{ key: "form_26as_pdf", label: "Form 26AS PDF", available: docs.some((d) => d.documentType === "26AS") },
						],
					},
				]
			: [];
		return {
			assessmentYear: ay,
			filingsCount: rows.length,
			canFileRevised: isFiled,
			itrUEligibility: itrU,
			filings: rows,
		};
	};

	const historyTimeline = drafts.map((d) => {
		const isFiled = d.filingStatus === "filed";
		return {
			id: d.id,
			assessmentYear: d.assessmentYear,
			itrForm: d.itrForm,
			status: d.filingStatus || "draft",
			itrUEligibility: evaluateItrUEligibility(d.assessmentYear),
			timeline: buildCpcLifecycleTimeline({
				filedAt: d.filedAt?.toISOString() || null,
				verifiedAt: isFiled ? d.filedAt?.toISOString() || null : null,
				status: isFiled ? "verified" : "draft",
			}),
		};
	});

	const incomeVsTaxSeries = drafts.slice(0, 5).map((d) => {
		const snap = snapshotFromDraft(d, d.assessmentYear);
		const gross =
			(snap?.salary || 0) +
			(snap?.houseProperty || 0) +
			(snap?.businessProfession || 0) +
			(snap?.capitalGains || 0) +
			(snap?.otherSources || 0);
		const tax =
			(snap?.taxPayableOnIncome || 0) +
			(snap?.surcharge || 0) +
			(snap?.cess || 0) -
			(snap?.rebate87AAndAgri || 0);
		return {
			assessmentYear: `AY ${d.assessmentYear}`,
			totalIncome: Math.max(0, gross),
			totalTax: Math.max(0, tax),
		};
	});

	const lastSyncIso = currentDraft?.lastDataSync
		? currentDraft.lastDataSync.toISOString()
		: null;

	const linkedBanks = Array.isArray(personal.bankAccounts)
		? personal.bankAccounts.map((b: any) => ({
				bankName: String(b.bankName || "Bank Account"),
				accountMasked: b.accountNumber
					? `XXXX${String(b.accountNumber).slice(-4)}`
					: "XXXX",
				ifsc: String(b.ifscCode || ""),
				isRefundPrimary: b.isPrimary !== false,
			}))
		: [];

	logger.info("[ItrCockpitService] Cockpit summary generated", {
		event: "ITR_COCKPIT_SUMMARY",
		user_id: userId,
		latency_ms: Date.now() - t0,
		status: "success",
	});

	return {
		profile: {
			assesseeName: String(personal.name || personal.firstName || "Assessee"),
			panMasked,
			entityStatus: String(personal.entityType || "Individual"),
			residentialStatus: String(personal.residentialStatus || "Resident"),
			linkedBankAccounts: linkedBanks,
			lastSyncedOn: lastSyncIso,
		},
		dualAct,
		aisSynced: hasAisSnapshot,
		taxCreditReconciliation,
		auditSummary: {
			status: udinRows.length > 0 ? "Audit Completed" : "Audit not started",
			currentAy: dualAct.assessmentYear,
			udinHistory: udinRows.map((u) => ({
				id: u.id,
				udin: u.udin,
				documentType: u.documentCategory,
				status: u.verificationStatus,
				generatedAt: u.createdAt?.toISOString() || null,
			})),
		},
		incomeVsTaxSeries,
		itrSummary: {
			currentAy: buildFilingSummary(dualAct.assessmentYear, currentDraft),
			previousAy: buildFilingSummary(prevAy, previousDraft),
			historyTimeline,
		},
		notices: noticeRows.map((row) => ({
			id: row.id,
			refNo: row.dinOrReferenceNo || row.id.slice(0, 12).toUpperCase(),
			section: row.noticeSection || "143(1)(a)",
			noticeType: row.regime || "Intimation / Compliance Notice",
			assessmentYear: row.assessmentOrTaxPeriod || dualAct.assessmentYear,
			issuedDate: row.issueDate || null,
			dueDate: row.responseDueDate || null,
			status: row.status || "pending",
			rectificationRights: "CPC / Assessing Officer",
		})),
		yoyComparison,
		returnVersionDiff,
		documentsCount: docs.length,
		engine_version: dualAct.engine_version,
		calculation_timestamp: new Date().toISOString(),
	};
}

/**
 * Executes the 3-bucket Pre-Filing Gate ("Errors" / "Notice Protect" / "Warnings")
 * and deterministic "WHY ITR-X?" form eligibility explainer.
 */
export function runPreFilingGate(rawPayload: Record<string, unknown>) {
	const parsed = scrutinyShieldInputSchema.safeParse(rawPayload);
	const input: ScrutinyShieldInput = parsed.success
		? parsed.data
		: scrutinyShieldInputSchema.parse({
				assessmentYear:
					typeof rawPayload.assessmentYear === "string"
						? rawPayload.assessmentYear
						: "2026-27",
				grossSalary: n(rawPayload.grossSalary),
				stcg111a: n(rawPayload.stcg111a),
				ltcg112aGross: n(rawPayload.ltcg112aGross),
				otherIncomeSavingsFd: n(rawPayload.otherIncomeSavingsFd),
				dividendIncome: n(rawPayload.dividendIncome),
				sec80C: n(rawPayload.sec80C),
				sec80D: n(rawPayload.sec80D),
				tdsClaimedInItr: n(rawPayload.tdsClaimedInItr),
				tdsIn26As: n(rawPayload.tdsIn26As),
				aisGrossReceiptsOrIncomeTotal: n(
					rawPayload.aisGrossReceiptsOrIncomeTotal,
				),
				itrReportedGrossIncomeTotal: n(
					rawPayload.itrReportedGrossIncomeTotal,
				),
				hasBusinessOrProfessionIncome: Boolean(
					rawPayload.hasBusinessOrProfessionIncome,
				),
				holdsForeignAssetsOrSigningAuthority: Boolean(
					rawPayload.holdsForeignAssetsOrSigningAuthority,
				),
				scheduleFaPopulated: Boolean(rawPayload.scheduleFaPopulated),
			});

	const shield = runPreFilingScrutinyShield(input);
	const eligibility = recommendItrFormDeterministically(input);

	return {
		...shield,
		itrEligibility: eligibility,
	};
}

/**
 * Auto-hydrates statutory tax summary and slab breakdown when caller passes zeroed tax fields
 * alongside non-zero income heads.
 */
function hydrateComputationInput(
	input: ComputationExportInput,
): ComputationExportInput {
	const needsHydration =
		(input.taxSummary.grossTaxLiability === 0 &&
			input.taxSummary.grossTotalIncome > 0) ||
		!input.slabBreakdown ||
		input.slabBreakdown.length === 0;
	if (!needsHydration) return input;

	const ay =
		input.assessmentYear === "2024-25" ||
		input.assessmentYear === "2025-26" ||
		input.assessmentYear === "2026-27"
			? input.assessmentYear
			: "2026-27";

	const h = input.incomeHeads;
	const ded80C =
		input.deductionsChapter6A.find((d) => d.section.toUpperCase().includes("80C"))
			?.claimed || 0;
	const ded80D =
		input.deductionsChapter6A.find((d) => d.section.toUpperCase().includes("80D"))
			?.claimed || 0;
	const otherDed = Math.max(
		0,
		input.taxSummary.totalDeductions - ded80C - ded80D,
	);

	const calc = indianTaxCalculator.calculateComprehensive({
		assessmentYear: ay,
		regime: input.taxRegime === "old" ? "old" : "new",
		entityType: "individual",
		ageCategory: "below_60",
		salary: {
			basicSalary: Math.max(0, h.grossSalary),
			dearnessAllowance: 0,
			hraReceived: 0,
			rentPaidPerYear: 0,
			isMetroCity: false,
			specialAllowance: 0,
			ltaReceived: 0,
			employerNps80CCD2: 0,
			otherAllowances: 0,
			perquisites: 0,
			professionalTax: 0,
		},
		houseProperty: {
			isSelfOccupied: h.houseProperty < 0,
			grossAnnualRent: Math.max(0, h.houseProperty),
			municipalTaxesPaid: 0,
			homeLoanInterestSec24b: Math.max(0, -h.houseProperty),
		},
		capitalGains: {
			stcgEquity111A: Math.max(0, h.capitalGainsStcg),
			ltcgEquity112A: Math.max(0, h.capitalGainsLtcg),
			stcgSlabRate: 0,
			ltcgNormal20: 0,
			ltcgNormal12_5: 0,
		},
		business: {
			netProfit: h.businessProfession,
			presumptiveSection: "none",
			grossReceiptsOrTurnover: Math.max(0, h.businessProfession),
		},
		otherSources: {
			savingsBankInterest: 0,
			fixedDepositInterest: Math.max(0, h.otherSources),
			dividendIncome: 0,
			familyPension: 0,
			lotteryWinningsSec115BB: 0,
			vdaCryptoSec115BBH: 0,
			anyOtherIncome: 0,
		},
		deductions: {
			section80C: ded80C,
			section80DSelf: ded80D,
			section80DParents: 0,
			isParentsSeniorCitizen: false,
			section80CCD1B_NPS: 0,
			section80E_EducationLoan: 0,
			section80G_Donations: 0,
			section80TTA_Savings: 0,
			section80TTB_SeniorSavings: 0,
			otherDeductions: otherDed,
		},
		taxesPaid: {
			tdsSalary: Math.max(0, input.taxSummary.tdsTcsCredit),
			tdsOtherThanSalary: 0,
			tcsDeducted: 0,
			advanceTaxQ1: Math.round(input.taxSummary.advanceTaxPaid * 0.15),
			advanceTaxQ2: Math.round(input.taxSummary.advanceTaxPaid * 0.3),
			advanceTaxQ3: Math.round(input.taxSummary.advanceTaxPaid * 0.3),
			advanceTaxQ4: Math.round(input.taxSummary.advanceTaxPaid * 0.25),
			selfAssessmentTax: Math.max(0, input.taxSummary.selfAssessmentTaxPaid),
		},
	});

	const r = calc.data;
	return {
		...input,
		slabBreakdown: r.slabBreakdown.map((s) => ({
			slabRange: s.slabRange,
			ratePercent: s.ratePercent,
			taxableAmount: s.taxableAmountInSlab,
			taxAmount: s.taxAmount,
		})),
		taxSummary: {
			grossTotalIncome: r.grossTotalIncome,
			totalDeductions: r.totalEligibleDeductions,
			totalIncomeRounded288A: Math.round(r.totalTaxableIncome / 10) * 10,
			normalSlabTax: r.normalSlabTax,
			specialRateTax: r.specialRateTax,
			rebate87A: r.rebateSection87A,
			surcharge: r.surchargeAmount,
			cess: r.healthAndEducationCess,
			grossTaxLiability: r.totalTaxLiability,
			tdsTcsCredit: input.taxSummary.tdsTcsCredit,
			advanceTaxPaid: input.taxSummary.advanceTaxPaid,
			selfAssessmentTaxPaid: input.taxSummary.selfAssessmentTaxPaid,
			interest234A: r.interestSec234A,
			interest234B: r.interestSec234B,
			interest234C: r.interestSec234C,
			fee234F: r.feeSec234F || 0,
			netTaxPayable: r.netTaxPayable,
			netRefundDue: r.netRefundDue,
		},
	};
}

/**
 * Generates Computation preview model, PDF buffer, or DOCX buffer.
 */
export function buildComputationPreview(input: ComputationExportInput) {
	return buildComputationDocumentModel(hydrateComputationInput(input));
}

export async function exportComputationFile(
	input: ComputationExportInput,
	format: "pdf" | "docx",
	options: ComputationRenderOptions,
): Promise<{ buffer: Buffer; mimeType: string; fileName: string }> {
	const model = buildComputationDocumentModel(hydrateComputationInput(input));
	const cleanAy = model.assessmentYear.replace(/[^0-9-]/g, "");
	if (format === "docx") {
		const buffer = renderComputationDocx(model, options);
		return {
			buffer,
			mimeType:
				"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
			fileName: `Computation_AY${cleanAy}_${options.mode || "main"}.docx`,
		};
	}
	const buffer = await renderComputationPdf(model, options);
	return {
		buffer,
		mimeType: "application/pdf",
		fileName: `Computation_AY${cleanAy}_${options.mode || "main"}.pdf`,
	};
}

/**
 * Parses a batch of uploaded Form 16 files (PDF or TXT), deduplicates by employer TAN,
 * and returns consolidated salary/TDS totals for multi-employer carousels.
 */
export async function parseForm16Batch(
	files: Array<{ originalname: string; mimetype: string; buffer: Buffer }>,
	defaultAy = "2026-27",
) {
	const employers: Array<Record<string, unknown>> = [];
	const seenTans = new Set<string>();
	const warnings: string[] = [];

	for (const file of files) {
		try {
			let text = "";
			const isPdf =
				file.mimetype === "application/pdf" ||
				file.originalname.toLowerCase().endsWith(".pdf");
			if (isPdf) {
				const parser = new PDFParse({ data: file.buffer });
				const extracted = await parser.getText();
				text = extracted.text || "";
			} else {
				text = file.buffer.toString("utf-8");
			}

			const parsed = parseForm16Statement(text, defaultAy);
			const tanKey = parsed.employerTan || file.originalname;
			if (seenTans.has(tanKey)) {
				warnings.push(`Skipped duplicate Form 16 for TAN/file: ${tanKey}`);
				continue;
			}
			seenTans.add(tanKey);

			employers.push({
				fileName: file.originalname,
				employerTan: parsed.employerTan,
				employerName: parsed.employerName,
				employeeMaskedPan: parsed.employeeMaskedPan,
				assessmentYear: parsed.assessmentYear,
				grossSalary: parsed.grossSalarySec17_1,
				perquisites: parsed.perquisitesSec17_2,
				profitsInLieu: parsed.profitsInLieuSec17_3,
				exemptAllowancesSec10: parsed.exemptAllowancesSec10,
				standardDeduction: parsed.standardDeductionSec16ia,
				professionalTax: parsed.professionalTaxSec16iii,
				tdsDeducted: parsed.tdsDeductedSec192,
				warnings: parsed.warnings,
			});
		} catch (err) {
			warnings.push(
				`Failed to parse ${file.originalname}: ${err instanceof Error ? err.message : "unknown error"}`,
			);
		}
	}

	const totals = employers.reduce<{
		grossSalary: number;
		perquisites: number;
		exemptAllowancesSec10: number;
		standardDeduction: number;
		professionalTax: number;
		tdsDeducted: number;
	}>(
		(acc, e) => ({
			grossSalary: acc.grossSalary + n(e.grossSalary),
			perquisites: acc.perquisites + n(e.perquisites),
			exemptAllowancesSec10:
				acc.exemptAllowancesSec10 + n(e.exemptAllowancesSec10),
			standardDeduction: Math.max(
				acc.standardDeduction,
				n(e.standardDeduction),
			),
			professionalTax: acc.professionalTax + n(e.professionalTax),
			tdsDeducted: acc.tdsDeducted + n(e.tdsDeducted),
		}),
		{
			grossSalary: 0,
			perquisites: 0,
			exemptAllowancesSec10: 0,
			standardDeduction: 0,
			professionalTax: 0,
			tdsDeducted: 0,
		},
	);

	return {
		employersCount: employers.length,
		employers,
		totals,
		warnings,
		calculation_timestamp: new Date().toISOString(),
	};
}

/**
 * Parses an uploaded Tax Audit JSON (Form 3CA/3CB/3CD) or Trial Balance JSON.
 */
export function parseAuditOrTrialBalanceJson(rawJson: Record<string, any>) {
	const root =
		rawJson.form3CD || rawJson.Form3CD || rawJson.auditReport || rawJson;
	const udin = String(root.udin || root.UDIN || "").trim() || null;
	const section =
		String(root.auditSection || root.section || "44AB").trim() || "44AB";
	const auditDate =
		String(root.auditDate || root.reportDate || "").trim() || null;

	const trialBalanceRows: Array<{
		group: string;
		debit: number;
		credit: number;
		mappedItrSchedule: string;
	}> = [];
	const tbSource = Array.isArray(rawJson.trialBalance)
		? rawJson.trialBalance
		: Array.isArray(rawJson.ledgers)
			? rawJson.ledgers
			: [];

	for (const row of tbSource.slice(0, 200)) {
		const group = String(row.group || row.name || "General Ledger");
		const gLower = group.toLowerCase();
		const mappedItrSchedule = gLower.includes("sale") || gLower.includes("revenue")
			? "Part A-P&L (Revenue)"
			: gLower.includes("expense") || gLower.includes("salary")
				? "Part A-P&L (Expenses)"
				: gLower.includes("asset") || gLower.includes("bank") || gLower.includes("cash")
					? "Part A-BS (Assets)"
					: gLower.includes("capital") || gLower.includes("liab") || gLower.includes("loan")
						? "Part A-BS (Equity & Liabilities)"
						: "Schedule BP";
		trialBalanceRows.push({
			group,
			debit: n(row.debit),
			credit: n(row.credit),
			mappedItrSchedule,
		});
	}

	return {
		detectedType: trialBalanceRows.length > 0 ? "TRIAL_BALANCE" : "TAX_AUDIT_JSON",
		auditSection: section,
		auditDate,
		udin,
		turnover: n(root.turnover || root.grossReceipts),
		netProfit: n(root.netProfit || root.profitBeforeTax),
		trialBalanceCount: trialBalanceRows.length,
		trialBalanceRows,
		calculation_timestamp: new Date().toISOString(),
	};
}

export function planAdvanceTax(input: AdvanceTaxPlannerInput) {
	return computeThreeColumnAdvanceTaxPlan(input);
}

export const itrCockpitService = {
	getPortfolioTaxPrefill,
	getCockpitSummary,
	runPreFilingGate,
	buildComputationPreview,
	exportComputationFile,
	parseForm16Batch,
	parseAuditOrTrialBalanceJson,
	planAdvanceTax,
};
