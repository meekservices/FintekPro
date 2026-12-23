import { db } from "../db";
import { and, desc, eq, sql } from "drizzle-orm";
import {
	caCompanyEntities,
	caEntityGstins,
	caEntityComplianceFilings,
	caEntityNotices,
	caEntityChangeWorkflows,
	caEntityDscTokens,
	type CaCompanyEntity,
	type CaEntityGstin,
	type CaEntityComplianceFiling,
	type CaEntityNotice,
	type CaEntityChangeWorkflow,
	type CompanyEntityType,
	type ComplianceRegime,
	type ComplianceFilingStatus,
	type NoticeRegime,
	type ChangeWorkflowType,
	type ChangeWorkflowStep,
	type AuthorizedSignatoryInfo,
	type PrimaryBankInfo,
	type CertificateVaultItem,
} from "@shared/schema";
import { logger } from "../logger";
import { PANConsentService } from "./pan-consent-service";
import { hashPan } from "./ca-individual-client-service";

export interface CreateCompanyEntityInput {
	caPartnerId: string;
	clientUserId?: string;
	entityType: CompanyEntityType;
	legalName: string;
	tradeName?: string;
	cinOrLlpin?: string;
	pan: string;
	tan?: string;
	incorporationDate?: string;
	registeredState?: string;
	registeredAddress?: string;
	udyamNumber?: string;
	udyamCategory?: "MICRO" | "SMALL" | "MEDIUM";
	udyamNicCodes?: string[];
	ptecNumber?: string;
	ptrcNumber?: string;
	ptState?: string;
	epfCode?: string;
	esicCode?: string;
	shopsEstabNumber?: string;
	shopsEstabValidTill?: string;
	tradeLicenseNumber?: string;
	gstFilingScheme?: "MONTHLY" | "QRMP" | "COMPOSITION" | "EXEMPT";
	isTaxAuditApplicable?: boolean;
	managedByDesk?: "EXECUTIVE_DESK" | "CA_PRACTICE";
	isOwnCompany?: boolean;
	authorizedSignatories?: AuthorizedSignatoryInfo[];
	primaryBankDetails?: PrimaryBankInfo | null;
	certificateVault?: CertificateVaultItem[];
}

export interface ComplianceHealthScore {
	score: number;
	grade: "EXCELLENT" | "GOOD" | "NEEDS_ATTENTION" | "CRITICAL";
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: {
		totalFilings: number;
		overdueFilings: number;
		openNotices: number;
		urgentNotices: number;
		expiringOrExpiredDscs: number;
		gstinTradeNameMismatch: boolean;
		missingKeyRegistrations: string[];
	};
	formula_applied: string;
	deductions: Array<{ reason: string; points: number }>;
}

export interface GeneratedFilingSpec {
	regime: ComplianceRegime;
	formCode: string;
	title: string;
	statutorySection: string;
	period: string;
	financialYear: string;
	dueDate: string;
	idempotencyKey: string;
}

/**
 * Masks PAN for safe UI display and structured logging (e.g. ABYFM7655C -> ABXXXXX5C).
 *
 * @param pan Raw or already-masked PAN string
 * @returns Masked PAN string
 */
export function maskCompanyPan(pan?: string | null): string {
	const clean = (pan || "").trim().toUpperCase();
	if (!clean || clean.length < 6) return "***";
	if (clean.includes("XXXXX")) return clean;
	return `${clean.slice(0, 2)}XXXXX${clean.slice(-2)}`;
}

function maskPan(pan?: string | null): string {
	return maskCompanyPan(pan);
}

/**
 * Strips sensitive `encryptedPan` blobs and guarantees masked `pan` / `maskedPan`
 * on every outbound company compliance entity DTO.
 */
export function sanitizeCompanyEntityDto(
	entity: CaCompanyEntity,
): Omit<CaCompanyEntity, "encryptedPan"> {
	const safeMasked = entity.maskedPan || maskCompanyPan(entity.pan);
	const { encryptedPan: _omitEncryptedPan, ...rest } = entity;
	return {
		...rest,
		pan: safeMasked,
		maskedPan: safeMasked,
	};
}

/**
 * State-specific Professional Tax (PT) monthly/annual filing schedule metadata.
 */
export const STATE_PT_RULES: Record<
	string,
	{ ptrcDueDay: number; ptecDueMonth: number; ptecDueDay: number; section: string }
> = {
	Karnataka: { ptrcDueDay: 20, ptecDueMonth: 4, ptecDueDay: 30, section: "KTPTC Act, 1976 (Form 5A / PTEC)" },
	Maharashtra: { ptrcDueDay: 30, ptecDueMonth: 3, ptecDueDay: 31, section: "MSTPCE Act, 1975 (Form IIIB / PTEC)" },
	"West Bengal": { ptrcDueDay: 21, ptecDueMonth: 7, ptecDueDay: 31, section: "WBSTPTC Act, 1979 (Form III)" },
	"Tamil Nadu": { ptrcDueDay: 30, ptecDueMonth: 9, ptecDueDay: 30, section: "TN Municipal Laws (Half-Yearly PT)" },
	Gujarat: { ptrcDueDay: 15, ptecDueMonth: 9, ptecDueDay: 30, section: "Gujarat PT Act, 1976 (Form 5)" },
	Telangana: { ptrcDueDay: 10, ptecDueMonth: 6, ptecDueDay: 30, section: "Telangana PT Act, 1987 (Form V)" },
	"Andhra Pradesh": { ptrcDueDay: 10, ptecDueMonth: 6, ptecDueDay: 30, section: "AP PT Act, 1987 (Form V)" },
};

/**
 * Service managing Company & LLP Compliance Master records, multi-state GSTINs,
 * statutory filing schedules (GST, PT, Udyam, ITR, TDS, ROC/MCA, EPF/ESIC),
 * multi-regime notices, and event-driven entity change checklists.
 */
export class CACompanyComplianceService {
	private readonly engineVersion = "CA_COMPANY_COMPLIANCE_V1.0";

	/**
	 * Builds the ordered step template for an entity change workflow.
	 *
	 * @param workflowType Type of corporate change event
	 * @param entityType Entity constitution type
	 * @returns Ordered array of ChangeWorkflowStep
	 */
	buildChangeWorkflowTemplate(
		workflowType: ChangeWorkflowType,
		entityType: CompanyEntityType,
	): ChangeWorkflowStep[] {
		if (workflowType === "NAME_CHANGE") {
			const mcaPortalLabel =
				entityType === "LLP" ? "MCA v3 (RUN-LLP & Form 5)" : "MCA v3 (RUN, MGT-14 & INC-24)";
			return [
				{ stepKey: "mca_coi", label: "MCA Name Change & Fresh COI", portal: mcaPortalLabel, order: 1, status: "PENDING" },
				{ stepKey: "pan_update", label: "Income Tax PAN Name Update", portal: "NSDL / Protean / UTIITSL", order: 2, status: "PENDING" },
				{ stepKey: "bank_update", label: "Bank Account Name & New Cheque Book", portal: "Corporate Banking Branch", order: 3, status: "PENDING" },
				{ stepKey: "gst_legal_name", label: "GST Legal Name Amendment (REG-14)", portal: "gst.gov.in (Non-Core + OTP)", order: 4, status: "PENDING" },
				{ stepKey: "gst_trade_name", label: "GST Trade Name Amendment & New REG-06", portal: "gst.gov.in (Non-Core)", order: 5, status: "PENDING" },
				{ stepKey: "udyam_update", label: "Udyam / MSME Certificate Name Update", portal: "udyamregistration.gov.in", order: 6, status: "PENDING" },
				{ stepKey: "pt_update", label: "Professional Tax (PTEC & PTRC) Update", portal: "State Commercial Taxes Portal", order: 7, status: "PENDING" },
				{ stepKey: "epf_esic_update", label: "EPF & ESIC Establishment Name Update", portal: "EPFO / ESIC Portal", order: 8, status: "PENDING" },
				{ stepKey: "shops_estab_update", label: "Shops & Establishment / Trade License Update", portal: "State Labour / Municipal Portal", order: 9, status: "PENDING" },
				{ stepKey: "eway_einvoice_sync", label: "Sync e-Way Bill & e-Invoice (IRP) Portals", portal: "ewaybillgst.gov.in / einvoice1.gst.gov.in", order: 10, status: "PENDING" },
			];
		}

		if (workflowType === "REGISTERED_OFFICE_CHANGE") {
			return [
				{ stepKey: "mca_address", label: "MCA Registered Office Filing (Form 15 / INC-22)", portal: "MCA v3 Portal", order: 1, status: "PENDING" },
				{ stepKey: "gst_ppob_core", label: "GST Principal Place of Business (Core REG-14)", portal: "gst.gov.in (Core Fields)", order: 2, status: "PENDING" },
				{ stepKey: "bank_address", label: "Bank Account Address Update", portal: "Bank Branch", order: 3, status: "PENDING" },
				{ stepKey: "udyam_address", label: "Udyam Address Update", portal: "udyamregistration.gov.in", order: 4, status: "PENDING" },
				{ stepKey: "pt_shops_address", label: "Professional Tax & Shops & Estab. Update", portal: "State Portals", order: 5, status: "PENDING" },
			];
		}

		return [
			{ stepKey: "mca_filing", label: "MCA Statutory Filing (DIR-12 / Form 4)", portal: "MCA v3 Portal", order: 1, status: "PENDING" },
			{ stepKey: "gst_signatory", label: "GST Authorized Signatory / Partner Update", portal: "gst.gov.in (Non-Core)", order: 2, status: "PENDING" },
			{ stepKey: "bank_mandate", label: "Bank Mandate & Board Resolution Update", portal: "Bank Branch", order: 3, status: "PENDING" },
			{ stepKey: "dsc_update", label: "DSC Token Issuance / Revocation", portal: "Certifying Authority + MCA/GST/ITD", order: 4, status: "PENDING" },
		];
	}

	/**
	 * Deterministically generates all applicable statutory filing specs for an entity for a given Financial Year.
	 * Pure function (no hidden randomness) — same inputs always produce identical filings.
	 *
	 * @param entity Company compliance entity record
	 * @param financialYear Financial Year string (e.g., "2026-27")
	 * @returns Ordered list of GeneratedFilingSpec
	 */
	buildFyFilingSpecs(entity: CaCompanyEntity, financialYear: string): GeneratedFilingSpec[] {
		const startYear = Number.parseInt(financialYear.split("-")[0], 10);
		if (Number.isNaN(startYear)) {
			throw new Error(`Invalid financialYear format: ${financialYear}. Expected YYYY-YY (e.g., 2026-27).`);
		}
		const endYear = startYear + 1;
		const specs: GeneratedFilingSpec[] = [];
		const months = [
			{ y: startYear, m: 4, label: `Apr ${startYear}` },
			{ y: startYear, m: 5, label: `May ${startYear}` },
			{ y: startYear, m: 6, label: `Jun ${startYear}` },
			{ y: startYear, m: 7, label: `Jul ${startYear}` },
			{ y: startYear, m: 8, label: `Aug ${startYear}` },
			{ y: startYear, m: 9, label: `Sep ${startYear}` },
			{ y: startYear, m: 10, label: `Oct ${startYear}` },
			{ y: startYear, m: 11, label: `Nov ${startYear}` },
			{ y: startYear, m: 12, label: `Dec ${startYear}` },
			{ y: endYear, m: 1, label: `Jan ${endYear}` },
			{ y: endYear, m: 2, label: `Feb ${endYear}` },
			{ y: endYear, m: 3, label: `Mar ${endYear}` },
		];

		const pad = (n: number) => n.toString().padStart(2, "0");
		const nextMonthDate = (y: number, m: number, day: number) => {
			const ny = m === 12 ? y + 1 : y;
			const nm = m === 12 ? 1 : m + 1;
			return `${ny}-${pad(nm)}-${pad(day)}`;
		};

		// 1. GST Filings (if not EXEMPT)
		if (entity.gstFilingScheme && entity.gstFilingScheme !== "EXEMPT") {
			if (entity.gstFilingScheme === "MONTHLY") {
				for (const mo of months) {
					specs.push({
						regime: "GST",
						formCode: "GSTR-1",
						title: `GSTR-1 Outward Supplies (${mo.label})`,
						statutorySection: "Section 37 / Rule 59",
						period: mo.label,
						financialYear,
						dueDate: nextMonthDate(mo.y, mo.m, 11),
						idempotencyKey: `${entity.id}:GST:GSTR-1:${mo.y}-${pad(mo.m)}`,
					});
					specs.push({
						regime: "GST",
						formCode: "GSTR-3B",
						title: `GSTR-3B Summary Return (${mo.label})`,
						statutorySection: "Section 39 / Rule 61",
						period: mo.label,
						financialYear,
						dueDate: nextMonthDate(mo.y, mo.m, 20),
						idempotencyKey: `${entity.id}:GST:GSTR-3B:${mo.y}-${pad(mo.m)}`,
					});
				}
			} else if (entity.gstFilingScheme === "QRMP") {
				const quarters = [
					{ q: "Q1 (Apr-Jun)", y: startYear, m: 6 },
					{ q: "Q2 (Jul-Sep)", y: startYear, m: 9 },
					{ q: "Q3 (Oct-Dec)", y: startYear, m: 12 },
					{ q: "Q4 (Jan-Mar)", y: endYear, m: 3 },
				];
				for (const qt of quarters) {
					specs.push({
						regime: "GST",
						formCode: "GSTR-1 (QRMP)",
						title: `GSTR-1 Quarterly (${qt.q})`,
						statutorySection: "Section 37 / QRMP Scheme",
						period: qt.q,
						financialYear,
						dueDate: nextMonthDate(qt.y, qt.m, 13),
						idempotencyKey: `${entity.id}:GST:GSTR-1-QRMP:${qt.q}:${financialYear}`,
					});
					specs.push({
						regime: "GST",
						formCode: "GSTR-3B (QRMP)",
						title: `GSTR-3B Quarterly (${qt.q})`,
						statutorySection: "Section 39 / QRMP Scheme",
						period: qt.q,
						financialYear,
						dueDate: nextMonthDate(qt.y, qt.m, 22),
						idempotencyKey: `${entity.id}:GST:GSTR-3B-QRMP:${qt.q}:${financialYear}`,
					});
				}
			}
			// Annual GST Return
			specs.push({
				regime: "GST",
				formCode: "GSTR-9",
				title: `GSTR-9 Annual GST Return (FY ${financialYear})`,
				statutorySection: "Section 44 / Rule 80",
				period: `FY ${financialYear}`,
				financialYear,
				dueDate: `${endYear}-12-31`,
				idempotencyKey: `${entity.id}:GST:GSTR-9:${financialYear}`,
			});
		}

		// 2. Professional Tax (State-wise PTEC & PTRC)
		const ptState = entity.ptState || entity.registeredState || "Karnataka";
		const ptRule = STATE_PT_RULES[ptState] || STATE_PT_RULES.Karnataka;
		if (entity.ptecNumber) {
			specs.push({
				regime: "PROFESSIONAL_TAX",
				formCode: "PTEC",
				title: `Annual Professional Tax Enrollment (PTEC - ${ptState})`,
				statutorySection: ptRule.section,
				period: `FY ${financialYear}`,
				financialYear,
				dueDate: `${ptRule.ptecDueMonth >= 4 ? startYear : endYear}-${pad(ptRule.ptecDueMonth)}-${pad(ptRule.ptecDueDay)}`,
				idempotencyKey: `${entity.id}:PT:PTEC:${financialYear}`,
			});
		}
		if (entity.ptrcNumber) {
			for (const mo of months) {
				specs.push({
					regime: "PROFESSIONAL_TAX",
					formCode: "PTRC",
					title: `Monthly Professional Tax Return (PTRC - ${ptState}, ${mo.label})`,
					statutorySection: ptRule.section,
					period: mo.label,
					financialYear,
					dueDate: nextMonthDate(mo.y, mo.m, Math.min(28, ptRule.ptrcDueDay)),
					idempotencyKey: `${entity.id}:PT:PTRC:${mo.y}-${pad(mo.m)}`,
				});
			}
		}

		// 3. Income Tax (Advance Tax + ITR + Tax Audit)
		const advQuarters = [
			{ q: "Q1 (15%)", date: `${startYear}-06-15` },
			{ q: "Q2 (45%)", date: `${startYear}-09-15` },
			{ q: "Q3 (75%)", date: `${startYear}-12-15` },
			{ q: "Q4 (100%)", date: `${endYear}-03-15` },
		];
		for (const aq of advQuarters) {
			specs.push({
				regime: "INCOME_TAX",
				formCode: "ITNS-280",
				title: `Advance Tax ${aq.q} (FY ${financialYear})`,
				statutorySection: "Section 208 / 211",
				period: aq.q,
				financialYear,
				dueDate: aq.date,
				idempotencyKey: `${entity.id}:IT:ADVTAX:${aq.q}:${financialYear}`,
			});
		}

		const itrForm =
			entity.entityType === "LLP" ||
			entity.entityType === "PARTNERSHIP" ||
			entity.entityType === "AOP_BOI"
				? "ITR-5"
				: entity.entityType === "PRIVATE_LIMITED" ||
						entity.entityType === "PUBLIC_LIMITED" ||
						entity.entityType === "OPC"
					? "ITR-6"
					: entity.entityType === "TRUST"
						? "ITR-7"
						: "ITR-3/ITR-4";
		const itrDueDate =
			entity.isTaxAuditApplicable ||
			["PRIVATE_LIMITED", "PUBLIC_LIMITED", "OPC"].includes(entity.entityType)
				? `${endYear}-10-31`
				: `${endYear}-07-31`;

		specs.push({
			regime: "INCOME_TAX",
			formCode: itrForm,
			title: `Annual Income Tax Return (${itrForm} - FY ${financialYear})`,
			statutorySection: "Section 139(1)",
			period: `AY ${endYear}-${(endYear + 1).toString().slice(-2)}`,
			financialYear,
			dueDate: itrDueDate,
			idempotencyKey: `${entity.id}:IT:${itrForm}:${financialYear}`,
		});

		if (entity.isTaxAuditApplicable) {
			specs.push({
				regime: "INCOME_TAX",
				formCode: "3CA/3CB-3CD",
				title: `Tax Audit Report (FY ${financialYear})`,
				statutorySection: "Section 44AB",
				period: `AY ${endYear}-${(endYear + 1).toString().slice(-2)}`,
				financialYear,
				dueDate: `${endYear}-09-30`,
				idempotencyKey: `${entity.id}:IT:TAXAUDIT:${financialYear}`,
			});
		}

		// 4. TDS Quarterly Returns (if TAN exists)
		if (entity.tan) {
			const tdsQuarters = [
				{ q: "Q1 (Apr-Jun)", dueDate: `${startYear}-07-31` },
				{ q: "Q2 (Jul-Sep)", dueDate: `${startYear}-10-31` },
				{ q: "Q3 (Oct-Dec)", dueDate: `${endYear}-01-31` },
				{ q: "Q4 (Jan-Mar)", dueDate: `${endYear}-05-31` },
			];
			for (const tq of tdsQuarters) {
				specs.push({
					regime: "TDS_TCS",
					formCode: "24Q/26Q",
					title: `Quarterly TDS Return 24Q/26Q (${tq.q})`,
					statutorySection: "Section 200(3) / Rule 31A",
					period: tq.q,
					financialYear,
					dueDate: tq.dueDate,
					idempotencyKey: `${entity.id}:TDS:24Q26Q:${tq.q}:${financialYear}`,
				});
			}
		}

		// 5. ROC / MCA Filings (LLP vs Company)
		if (entity.entityType === "LLP") {
			specs.push(
				{
					regime: "ROC_MCA",
					formCode: "LLP Form 11",
					title: `LLP Annual Return (Form 11 - FY ${financialYear})`,
					statutorySection: "Section 35 of LLP Act, 2008",
					period: `FY ${financialYear}`,
					financialYear,
					dueDate: `${endYear}-05-30`,
					idempotencyKey: `${entity.id}:ROC:LLP-FORM-11:${financialYear}`,
				},
				{
					regime: "ROC_MCA",
					formCode: "LLP Form 8",
					title: `LLP Statement of Account & Solvency (Form 8 - FY ${financialYear})`,
					statutorySection: "Section 34(2) of LLP Act, 2008",
					period: `FY ${financialYear}`,
					financialYear,
					dueDate: `${endYear}-10-30`,
					idempotencyKey: `${entity.id}:ROC:LLP-FORM-8:${financialYear}`,
				},
				{
					regime: "ROC_MCA",
					formCode: "DIR-3 KYC",
					title: `Designated Partner DIR-3 KYC (FY ${financialYear})`,
					statutorySection: "Rule 12A Companies (Appointment of Directors) Rules",
					period: `FY ${financialYear}`,
					financialYear,
					dueDate: `${endYear}-09-30`,
					idempotencyKey: `${entity.id}:ROC:DIR-3-KYC:${financialYear}`,
				},
			);
		} else if (["PRIVATE_LIMITED", "PUBLIC_LIMITED", "OPC"].includes(entity.entityType)) {
			specs.push(
				{
					regime: "ROC_MCA",
					formCode: "AOC-4",
					title: `Financial Statements Filing (AOC-4 - FY ${financialYear})`,
					statutorySection: "Section 137 of Companies Act, 2013",
					period: `FY ${financialYear}`,
					financialYear,
					dueDate: `${endYear}-10-30`,
					idempotencyKey: `${entity.id}:ROC:AOC-4:${financialYear}`,
				},
				{
					regime: "ROC_MCA",
					formCode: "MGT-7/7A",
					title: `Company Annual Return (MGT-7/7A - FY ${financialYear})`,
					statutorySection: "Section 92 of Companies Act, 2013",
					period: `FY ${financialYear}`,
					financialYear,
					dueDate: `${endYear}-11-29`,
					idempotencyKey: `${entity.id}:ROC:MGT-7:${financialYear}`,
				},
				{
					regime: "ROC_MCA",
					formCode: "DIR-3 KYC",
					title: `Director Annual KYC (DIR-3 KYC - FY ${financialYear})`,
					statutorySection: "Rule 12A Companies (Appointment of Directors) Rules",
					period: `FY ${financialYear}`,
					financialYear,
					dueDate: `${endYear}-09-30`,
					idempotencyKey: `${entity.id}:ROC:DIR-3-KYC:${financialYear}`,
				},
				{
					regime: "ROC_MCA",
					formCode: "MSME-1",
					title: `Half-Yearly MSME Payables Return (MSME-1 H2)`,
					statutorySection: "Section 405 of Companies Act, 2013",
					period: `Oct-Mar FY ${financialYear}`,
					financialYear,
					dueDate: `${endYear}-04-30`,
					idempotencyKey: `${entity.id}:ROC:MSME-1-H2:${financialYear}`,
				},
			);
		}

		// 6. Udyam / MSME Annual Reclassification Check
		if (entity.udyamNumber) {
			specs.push({
				regime: "UDYAM_MSME",
				formCode: "UDYAM-VERIFY",
				title: `Udyam MSME Classification & Turnover Sync (FY ${financialYear})`,
				statutorySection: "MSMED Act, 2006 (Auto PAN-ITR-GST Sync)",
				period: `FY ${financialYear}`,
				financialYear,
				dueDate: `${endYear}-06-30`,
				idempotencyKey: `${entity.id}:UDYAM:VERIFY:${financialYear}`,
			});
		}

		// 7. EPF / ESIC Monthly Challans (15th of next month)
		if (entity.epfCode || entity.esicCode) {
			for (const mo of months) {
				specs.push({
					regime: "EPF_ESIC",
					formCode: entity.epfCode && entity.esicCode ? "EPF-ECR & ESIC" : entity.epfCode ? "EPF-ECR" : "ESIC",
					title: `Monthly EPF/ESIC Contribution (${mo.label})`,
					statutorySection: "EPF & MP Act, 1952 / ESI Act, 1948",
					period: mo.label,
					financialYear,
					dueDate: nextMonthDate(mo.y, mo.m, 15),
					idempotencyKey: `${entity.id}:EPF_ESIC:MONTHLY:${mo.y}-${pad(mo.m)}`,
				});
			}
		}

		return specs.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
	}

	/**
	 * Computes a deterministic, explainable compliance health score (0-100) for a company entity.
	 *
	 * @param entity Company entity record
	 * @param gstins Associated GSTIN records
	 * @param filings Associated compliance filings
	 * @param notices Associated notices
	 * @param dscs Associated DSC tokens
	 * @returns ComplianceHealthScore with inputs, formula, and deductions
	 */
	computeComplianceHealthScore(
		entity: CaCompanyEntity,
		gstins: CaEntityGstin[],
		filings: CaEntityComplianceFiling[],
		notices: CaEntityNotice[],
		dscs: Array<{ validTo: string }>,
	): ComplianceHealthScore {
		const today = new Date();
		today.setHours(0, 0, 0, 0);

		const overdueFilings = filings.filter(
			(f) =>
				f.status === "OVERDUE" ||
				(["UPCOMING", "IN_PROGRESS", "PENDING_OTP"].includes(f.status) && new Date(f.dueDate) < today),
		).length;

		const openNotices = notices.filter((n) => n.status !== "CLOSED").length;
		const urgentNotices = notices.filter((n) => {
			if (n.status === "CLOSED") return false;
			const daysLeft = Math.ceil((new Date(n.responseDueDate).getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
			return daysLeft <= 7;
		}).length;

		const expiringOrExpiredDscs = dscs.filter((d) => {
			const daysLeft = Math.ceil((new Date(d.validTo).getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
			return daysLeft <= 30;
		}).length;

		const gstinTradeNameMismatch = gstins.some(
			(g) =>
				g.legalNameOnGstn.trim().toUpperCase() !== entity.legalName.trim().toUpperCase() ||
				(entity.tradeName &&
					g.tradeNameOnGstn &&
					g.tradeNameOnGstn.trim().toUpperCase() !== entity.tradeName.trim().toUpperCase()),
		);

		const missingKeyRegistrations: string[] = [];
		if (!entity.tan) missingKeyRegistrations.push("TAN");
		if (!entity.ptecNumber) missingKeyRegistrations.push("PTEC (Professional Tax)");
		if (!entity.udyamNumber) missingKeyRegistrations.push("Udyam (MSME)");

		const deductions: Array<{ reason: string; points: number }> = [];
		let score = 100;

		if (overdueFilings > 0) {
			const pts = Math.min(40, overdueFilings * 12);
			score -= pts;
			deductions.push({ reason: `${overdueFilings} overdue statutory filing(s)`, points: -pts });
		}
		if (urgentNotices > 0) {
			const pts = Math.min(25, urgentNotices * 15);
			score -= pts;
			deductions.push({ reason: `${urgentNotices} urgent notice(s) due within 7 days`, points: -pts });
		} else if (openNotices > 0) {
			const pts = Math.min(15, openNotices * 5);
			score -= pts;
			deductions.push({ reason: `${openNotices} open regulatory notice(s)`, points: -pts });
		}
		if (expiringOrExpiredDscs > 0) {
			const pts = Math.min(15, expiringOrExpiredDscs * 8);
			score -= pts;
			deductions.push({ reason: `${expiringOrExpiredDscs} DSC token(s) expired or expiring within 30 days`, points: -pts });
		}
		if (gstinTradeNameMismatch) {
			score -= 8;
			deductions.push({ reason: "GSTIN Legal/Trade Name differs from Company Master", points: -8 });
		}
		if (missingKeyRegistrations.length > 0) {
			const pts = Math.min(12, missingKeyRegistrations.length * 4);
			score -= pts;
			deductions.push({ reason: `Missing registration IDs: ${missingKeyRegistrations.join(", ")}`, points: -pts });
		}

		score = Math.max(0, Math.min(100, score));
		const grade =
			score >= 85 ? "EXCELLENT" : score >= 70 ? "GOOD" : score >= 50 ? "NEEDS_ATTENTION" : "CRITICAL";

		return {
			score,
			grade,
			engine_version: this.engineVersion,
			calculation_timestamp: new Date().toISOString(),
			inputs_used: {
				totalFilings: filings.length,
				overdueFilings,
				openNotices,
				urgentNotices,
				expiringOrExpiredDscs,
				gstinTradeNameMismatch,
				missingKeyRegistrations,
			},
			formula_applied:
				"100 - min(40, overdue*12) - min(25, urgentNotices*15) - min(15, expiringDsc*8) - gstinMismatch(8) - min(12, missingRegs*4)",
			deductions,
		};
	}

	/**
	 * Seeds FINTEKPRO FINANCIAL SERVICES LLP once if the CA partner currently has no company entities.
	 * Strictly idempotent.
	 *
	 * @param caPartnerId CA Partner ID
	 */
	async ensureDefaultSeedEntity(caPartnerId: string): Promise<void> {
		const start = Date.now();
		const existing = await db
			.select({ id: caCompanyEntities.id })
			.from(caCompanyEntities)
			.where(eq(caCompanyEntities.caPartnerId, caPartnerId))
			.limit(1);

		if (existing.length > 0) return;

		const seedPan = "ABYFM7655C";
		const seedPanHash = hashPan(seedPan);
		const seedEncryptedPan = await PANConsentService.encryptPAN(seedPan);
		const seedMaskedPan = maskCompanyPan(seedPan);

		const [entity] = await db
			.insert(caCompanyEntities)
			.values({
				caPartnerId,
				entityType: "LLP",
				legalName: "FINTEKPRO FINANCIAL SERVICES LLP",
				tradeName: "FINTEKPRO FINANCIAL SERVICES LLP",
				cinOrLlpin: "ACD6942",
				tan: "BLRM45653G",
				pan: seedMaskedPan,
				panHash: seedPanHash,
				encryptedPan: seedEncryptedPan,
				maskedPan: seedMaskedPan,
				incorporationDate: "2023-10-31",
				registeredState: "Karnataka",
				udyamNumber: "UDYAM-KR-03-0332619",
				udyamCategory: "MICRO",
				ptState: "Karnataka",
				gstFilingScheme: "MONTHLY",
				isTaxAuditApplicable: false,
				managedByDesk: "EXECUTIVE_DESK",
				isOwnCompany: true,
				authorizedSignatories: [
					{
						name: "Swagatika Mohanty",
						role: "Designated Partner & Primary Authorized Signatory",
						email: "meekservices@gmail.com",
						isPrimary: true,
					},
					{
						name: "Soumya Sripada Mohanty",
						role: "Designated Partner",
						email: "soumyasripadam@gmail.com",
						isPrimary: false,
					},
				],
				primaryBankDetails: {
					bankName: "AXIS BANK",
					branch: "Hebbagodi, Electronic City, Bangalore 560100",
					accountType: "CURRENT",
					accountNumberMasked: "XXXX-XXXX-5267",
					nameUpdated: true,
				},
				certificateVault: [
					{
						type: "UDYAM",
						label: "Udyam Registration Certificate (Updated Name)",
						issueDate: "2026-12-23",
						arnOrReference: "UDYAM-KR-03-0332619",
					},
					{
						type: "TAN",
						label: "TAN Change Request Acknowledgement (Name Update)",
						issueDate: "2026-12-23",
						arnOrReference: "88302941018972",
					},
					{
						type: "GST_REG_06",
						label: "GST Registration Certificate (Legal Name + 4 Trade Names)",
						issueDate: "2026-12-23",
						arnOrReference: "AA291226077854P",
					},
					{
						type: "GST_REG_06",
						label: "GST Registration Certificate (Updated Legal Name)",
						issueDate: "2026-12-16",
						arnOrReference: "AA291226049300G",
					},
				],
				source: "system",
			})
			.returning();

		await db.insert(caEntityGstins).values({
			entityId: entity.id,
			caPartnerId,
			gstin: "29ABYFM7655C1ZJ",
			stateCode: "29",
			stateName: "Karnataka",
			legalNameOnGstn: "FINTEKPRO FINANCIAL SERVICES LLP",
			tradeNameOnGstn: "FINTEKPRO FINANCIAL SERVICES LLP",
			registrationType: "REGULAR",
			filingFrequency: "MONTHLY",
			reg06IssueDate: "2026-12-23",
			status: "ACTIVE",
			source: "system",
		});

		const steps = this.buildChangeWorkflowTemplate("NAME_CHANGE", "LLP").map((s) => {
			if (s.stepKey === "mca_coi") return { ...s, status: "COMPLETED" as const, completedAt: "2026-12-10" };
			if (s.stepKey === "pan_update") return { ...s, status: "COMPLETED" as const, completedAt: "2026-12-14" };
			if (s.stepKey === "bank_update") return { ...s, status: "COMPLETED" as const, completedAt: "2026-12-15" };
			if (s.stepKey === "gst_legal_name") {
				return {
					...s,
					status: "COMPLETED" as const,
					arnOrReference: "AA291226049300G",
					completedAt: "2026-12-16",
					notes: "Approved via Non-Core REG-14 + OTP Verification",
				};
			}
			if (s.stepKey === "gst_trade_name") {
				return {
					...s,
					status: "COMPLETED" as const,
					arnOrReference: "AA291226077854P",
					completedAt: "2026-12-23",
					notes: "Approved: FINTEKPRO FINANCIAL SERVICES LLP + Gurukul by Fintekpro, UpRank by Fintekpro, Fintekpro",
				};
			}
			if (s.stepKey === "udyam_update") {
				return {
					...s,
					status: "COMPLETED" as const,
					arnOrReference: "UDYAM-KR-03-0332619",
					completedAt: "2026-12-23",
					notes: "Enterprise Name & Unit Name updated to FINTEKPRO FINANCIAL SERVICES LLP",
				};
			}
			if (s.stepKey === "pt_update") {
				return {
					...s,
					status: "IN_PROGRESS" as const,
					notes: "Next portal in queue (ptax.karnataka.gov.in)",
				};
			}
			return s;
		});

		await db.insert(caEntityChangeWorkflows).values({
			entityId: entity.id,
			caPartnerId,
			workflowType: "NAME_CHANGE",
			title: "LLP Name Change: MS FINTEKPRO ADVISORS LLP → FINTEKPRO FINANCIAL SERVICES LLP",
			oldValue: "MS FINTEKPRO ADVISORS LLP",
			newValue: "FINTEKPRO FINANCIAL SERVICES LLP",
			effectiveDate: "2026-12-16",
			steps,
			status: "IN_PROGRESS",
			source: "system",
		});

		// Seed FY 2026-27 filings
		const fySpecs = this.buildFyFilingSpecs(entity, "2026-27");
		if (fySpecs.length > 0) {
			await db
				.insert(caEntityComplianceFilings)
				.values(
					fySpecs.map((spec) => ({
						entityId: entity.id,
						caPartnerId,
						regime: spec.regime,
						formCode: spec.formCode,
						title: spec.title,
						statutorySection: spec.statutorySection,
						period: spec.period,
						financialYear: spec.financialYear,
						dueDate: spec.dueDate,
						status: "UPCOMING" as ComplianceFilingStatus,
						idempotencyKey: spec.idempotencyKey,
						source: "system",
					})),
				)
				.onConflictDoNothing();
		}

		logger.info("CA_COMPANY_SEED_CREATED", {
			event: "CA_COMPANY_SEED_CREATED",
			user_id: caPartnerId,
			entity_id: entity.id,
			pan_masked: maskPan(entity.pan),
			latency_ms: Date.now() - start,
			status: "success",
		});
	}

	/**
	 * Lists all company compliance entities for a CA partner with pagination and health scores.
	 *
	 * @param caPartnerId CA Partner ID
	 * @param page Page number (1-indexed)
	 * @param limit Items per page
	 */
	async listEntities(caPartnerId: string, page = 1, limit = 20) {
		await this.ensureDefaultSeedEntity(caPartnerId);
		const offset = (Math.max(1, page) - 1) * Math.min(100, Math.max(1, limit));
		const safeLimit = Math.min(100, Math.max(1, limit));

		const [countRow] = await db
			.select({ total: sql<number>`count(*)::int` })
			.from(caCompanyEntities)
			.where(eq(caCompanyEntities.caPartnerId, caPartnerId));

		const entities = await db
			.select()
			.from(caCompanyEntities)
			.where(eq(caCompanyEntities.caPartnerId, caPartnerId))
			.orderBy(desc(caCompanyEntities.updatedAt))
			.limit(safeLimit)
			.offset(offset);

		const enriched = await Promise.all(
			entities.map(async (entity) => {
				const [gstins, filings, notices, workflows, dscs] = await Promise.all([
					db.select().from(caEntityGstins).where(eq(caEntityGstins.entityId, entity.id)),
					db
						.select()
						.from(caEntityComplianceFilings)
						.where(eq(caEntityComplianceFilings.entityId, entity.id))
						.orderBy(caEntityComplianceFilings.dueDate),
					db
						.select()
						.from(caEntityNotices)
						.where(eq(caEntityNotices.entityId, entity.id))
						.orderBy(desc(caEntityNotices.createdAt)),
					db
						.select()
						.from(caEntityChangeWorkflows)
						.where(eq(caEntityChangeWorkflows.entityId, entity.id))
						.orderBy(desc(caEntityChangeWorkflows.createdAt)),
					db.select().from(caEntityDscTokens).where(eq(caEntityDscTokens.entityId, entity.id)),
				]);

				const health = this.computeComplianceHealthScore(entity, gstins, filings, notices, dscs);
				return {
					...sanitizeCompanyEntityDto(entity),
					gstins,
					filingsCount: filings.length,
					openNoticesCount: notices.filter((n) => n.status !== "CLOSED").length,
					activeWorkflowsCount: workflows.filter((w) => w.status !== "COMPLETED").length,
					health,
				};
			}),
		);

		return {
			items: enriched,
			pagination: {
				page: Math.max(1, page),
				limit: safeLimit,
				total: countRow?.total || 0,
			},
		};
	}

	/**
	 * Fetches full compliance detail for a single company entity.
	 *
	 * @param caPartnerId CA Partner ID
	 * @param entityId Entity UUID
	 */
	async getEntityDetail(caPartnerId: string, entityId: string) {
		const [entity] = await db
			.select()
			.from(caCompanyEntities)
			.where(and(eq(caCompanyEntities.id, entityId), eq(caCompanyEntities.caPartnerId, caPartnerId)))
			.limit(1);

		if (!entity) return null;

		const [gstins, filings, notices, workflows, dscs] = await Promise.all([
			db.select().from(caEntityGstins).where(eq(caEntityGstins.entityId, entity.id)),
			db
				.select()
				.from(caEntityComplianceFilings)
				.where(eq(caEntityComplianceFilings.entityId, entity.id))
				.orderBy(caEntityComplianceFilings.dueDate),
			db
				.select()
				.from(caEntityNotices)
				.where(eq(caEntityNotices.entityId, entity.id))
				.orderBy(desc(caEntityNotices.createdAt)),
			db
				.select()
				.from(caEntityChangeWorkflows)
				.where(eq(caEntityChangeWorkflows.entityId, entity.id))
				.orderBy(desc(caEntityChangeWorkflows.createdAt)),
			db.select().from(caEntityDscTokens).where(eq(caEntityDscTokens.entityId, entity.id)),
		]);

		const health = this.computeComplianceHealthScore(entity, gstins, filings, notices, dscs);
		return {
			entity: sanitizeCompanyEntityDto(entity),
			gstins,
			filings,
			notices,
			workflows,
			dscs,
			health,
		};
	}

	/**
	 * Creates a new company/LLP compliance entity.
	 *
	 * @param input Validated entity creation payload
	 */
	async createEntity(
		input: CreateCompanyEntityInput,
	): Promise<Omit<CaCompanyEntity, "encryptedPan">> {
		const start = Date.now();
		const normalizedPan = input.pan.trim().toUpperCase();
		const panHash = hashPan(normalizedPan);
		const maskedPan = maskCompanyPan(normalizedPan);

		const [existing] = await db
			.select({ id: caCompanyEntities.id })
			.from(caCompanyEntities)
			.where(
				and(
					eq(caCompanyEntities.caPartnerId, input.caPartnerId),
					eq(caCompanyEntities.panHash, panHash),
				),
			)
			.limit(1);
		if (existing) {
			throw new Error(
				"A company/entity with this PAN already exists in your compliance roster.",
			);
		}

		const encryptedPan = await PANConsentService.encryptPAN(normalizedPan);

		const [created] = await db
			.insert(caCompanyEntities)
			.values({
				...input,
				pan: maskedPan,
				panHash,
				encryptedPan,
				maskedPan,
				tan: input.tan?.trim().toUpperCase(),
				cinOrLlpin: input.cinOrLlpin?.trim().toUpperCase(),
				udyamNumber: input.udyamNumber?.trim().toUpperCase(),
				registeredState: input.registeredState || "Karnataka",
				ptState: input.ptState || input.registeredState || "Karnataka",
				source: "api",
			})
			.returning();

		logger.info("CA_COMPANY_ENTITY_CREATED", {
			event: "CA_COMPANY_ENTITY_CREATED",
			user_id: input.caPartnerId,
			entity_id: created.id,
			pan_masked: maskedPan,
			latency_ms: Date.now() - start,
			status: "success",
		});

		return sanitizeCompanyEntityDto(created);
	}

	/**
	 * Updates fields on an existing company compliance entity.
	 *
	 * @param caPartnerId CA Partner ID
	 * @param entityId Entity ID
	 * @param patch Partial entity fields
	 */
	async updateEntity(
		caPartnerId: string,
		entityId: string,
		patch: Partial<CreateCompanyEntityInput>,
	): Promise<Omit<CaCompanyEntity, "encryptedPan"> | null> {
		let panUpdate: Partial<typeof caCompanyEntities.$inferInsert> = {};
		if (patch.pan) {
			const normalizedPan = patch.pan.trim().toUpperCase();
			const maskedPan = maskCompanyPan(normalizedPan);
			panUpdate = {
				pan: maskedPan,
				panHash: hashPan(normalizedPan),
				encryptedPan: await PANConsentService.encryptPAN(normalizedPan),
				maskedPan,
			};
		}

		const [updated] = await db
			.update(caCompanyEntities)
			.set({
				...patch,
				...panUpdate,
				tan: patch.tan ? patch.tan.trim().toUpperCase() : undefined,
				updatedAt: new Date(),
			})
			.where(and(eq(caCompanyEntities.id, entityId), eq(caCompanyEntities.caPartnerId, caPartnerId)))
			.returning();

		return updated ? sanitizeCompanyEntityDto(updated) : null;
	}

	/**
	 * Adds a GSTIN registration to a company entity.
	 */
	async addGstin(
		caPartnerId: string,
		entityId: string,
		input: {
			gstin: string;
			stateCode: string;
			stateName: string;
			legalNameOnGstn: string;
			tradeNameOnGstn?: string;
			registrationType?: string;
			filingFrequency?: string;
			lutArn?: string;
			lutValidTill?: string;
			eWayBillSynced?: boolean;
			eInvoiceEnabled?: boolean;
			reg06IssueDate?: string;
		},
	): Promise<CaEntityGstin> {
		const [created] = await db
			.insert(caEntityGstins)
			.values({
				entityId,
				caPartnerId,
				gstin: input.gstin.trim().toUpperCase(),
				stateCode: input.stateCode,
				stateName: input.stateName,
				legalNameOnGstn: input.legalNameOnGstn,
				tradeNameOnGstn: input.tradeNameOnGstn,
				registrationType: input.registrationType || "REGULAR",
				filingFrequency: input.filingFrequency || "MONTHLY",
				lutArn: input.lutArn,
				lutValidTill: input.lutValidTill,
				eWayBillSynced: input.eWayBillSynced ?? false,
				eInvoiceEnabled: input.eInvoiceEnabled ?? false,
				reg06IssueDate: input.reg06IssueDate,
				source: "api",
			})
			.returning();
		return created;
	}

	/**
	 * Generates and persists all applicable FY statutory filings for a company entity (idempotent).
	 */
	async generateFySchedule(caPartnerId: string, entityId: string, financialYear: string) {
		const [entity] = await db
			.select()
			.from(caCompanyEntities)
			.where(and(eq(caCompanyEntities.id, entityId), eq(caCompanyEntities.caPartnerId, caPartnerId)))
			.limit(1);

		if (!entity) return null;

		const specs = this.buildFyFilingSpecs(entity, financialYear);
		if (specs.length > 0) {
			await db
				.insert(caEntityComplianceFilings)
				.values(
					specs.map((spec) => ({
						entityId: entity.id,
						caPartnerId,
						regime: spec.regime,
						formCode: spec.formCode,
						title: spec.title,
						statutorySection: spec.statutorySection,
						period: spec.period,
						financialYear: spec.financialYear,
						dueDate: spec.dueDate,
						status: "UPCOMING" as ComplianceFilingStatus,
						idempotencyKey: spec.idempotencyKey,
						source: "api",
					})),
				)
				.onConflictDoNothing();
		}

		const allFilings = await db
			.select()
			.from(caEntityComplianceFilings)
			.where(
				and(
					eq(caEntityComplianceFilings.entityId, entity.id),
					eq(caEntityComplianceFilings.financialYear, financialYear),
				),
			)
			.orderBy(caEntityComplianceFilings.dueDate);

		return {
			engine_version: this.engineVersion,
			calculation_timestamp: new Date().toISOString(),
			financialYear,
			generatedCount: specs.length,
			filings: allFilings,
		};
	}

	/**
	 * Updates a statutory filing's status, ARN/Ack, challan, or tax paid amount.
	 */
	async updateFiling(
		caPartnerId: string,
		entityId: string,
		filingId: string,
		patch: {
			status?: ComplianceFilingStatus;
			filedDate?: string;
			arnOrAckNumber?: string;
			challanNumber?: string;
			taxPaidAmount?: string;
			lateFeeAmount?: string;
			notes?: string;
			documentUrl?: string;
		},
	): Promise<CaEntityComplianceFiling | null> {
		const [updated] = await db
			.update(caEntityComplianceFilings)
			.set({ ...patch, updatedAt: new Date() })
			.where(
				and(
					eq(caEntityComplianceFilings.id, filingId),
					eq(caEntityComplianceFilings.entityId, entityId),
					eq(caEntityComplianceFilings.caPartnerId, caPartnerId),
				),
			)
			.returning();
		return updated || null;
	}

	/**
	 * Logs a multi-regime regulatory notice for a company entity (ITD, GST, TDS/TRACES, ROC, PT, EPF/ESIC).
	 */
	async createNotice(
		caPartnerId: string,
		entityId: string,
		input: {
			regime: NoticeRegime;
			noticeSection: string;
			dinOrReferenceNo: string;
			assessmentOrTaxPeriod: string;
			issueDate: string;
			responseDueDate: string;
			demandAmount?: number;
			issueSummary?: string;
			idempotencyKey?: string;
		},
	): Promise<CaEntityNotice> {
		const [created] = await db
			.insert(caEntityNotices)
			.values({
				entityId,
				caPartnerId,
				regime: input.regime,
				noticeSection: input.noticeSection,
				dinOrReferenceNo: input.dinOrReferenceNo.trim().toUpperCase(),
				assessmentOrTaxPeriod: input.assessmentOrTaxPeriod,
				issueDate: input.issueDate,
				responseDueDate: input.responseDueDate,
				demandAmount: String(input.demandAmount ?? 0),
				issueSummary: input.issueSummary,
				idempotencyKey: input.idempotencyKey,
				status: "OPEN",
				source: "api",
			})
			.returning();
		return created;
	}

	/**
	 * Updates a multi-regime notice status, rebuttal draft, or reply acknowledgement.
	 */
	async updateNotice(
		caPartnerId: string,
		entityId: string,
		noticeId: string,
		patch: {
			status?: string;
			rebuttalDraft?: string;
			replyAckNumber?: string;
			attachmentUrl?: string;
		},
	): Promise<CaEntityNotice | null> {
		const [updated] = await db
			.update(caEntityNotices)
			.set({ ...patch, updatedAt: new Date() })
			.where(
				and(
					eq(caEntityNotices.id, noticeId),
					eq(caEntityNotices.entityId, entityId),
					eq(caEntityNotices.caPartnerId, caPartnerId),
				),
			)
			.returning();
		return updated || null;
	}

	/**
	 * Creates a new event-driven entity change checklist workflow (e.g., NAME_CHANGE).
	 */
	async createChangeWorkflow(
		caPartnerId: string,
		entityId: string,
		input: {
			workflowType: ChangeWorkflowType;
			title: string;
			oldValue?: string;
			newValue?: string;
			effectiveDate?: string;
		},
	): Promise<CaEntityChangeWorkflow | null> {
		const [entity] = await db
			.select()
			.from(caCompanyEntities)
			.where(and(eq(caCompanyEntities.id, entityId), eq(caCompanyEntities.caPartnerId, caPartnerId)))
			.limit(1);
		if (!entity) return null;

		const steps = this.buildChangeWorkflowTemplate(input.workflowType, entity.entityType);
		const [created] = await db
			.insert(caEntityChangeWorkflows)
			.values({
				entityId,
				caPartnerId,
				workflowType: input.workflowType,
				title: input.title,
				oldValue: input.oldValue,
				newValue: input.newValue,
				effectiveDate: input.effectiveDate,
				steps,
				status: "IN_PROGRESS",
				source: "api",
			})
			.returning();
		return created;
	}

	/**
	 * Updates steps or overall status on an entity change workflow.
	 */
	async updateChangeWorkflow(
		caPartnerId: string,
		entityId: string,
		workflowId: string,
		steps: ChangeWorkflowStep[],
	): Promise<CaEntityChangeWorkflow | null> {
		const allDone = steps.every((s) => s.status === "COMPLETED" || s.status === "NOT_APPLICABLE");
		const [updated] = await db
			.update(caEntityChangeWorkflows)
			.set({
				steps,
				status: allDone ? "COMPLETED" : "IN_PROGRESS",
				updatedAt: new Date(),
			})
			.where(
				and(
					eq(caEntityChangeWorkflows.id, workflowId),
					eq(caEntityChangeWorkflows.entityId, entityId),
					eq(caEntityChangeWorkflows.caPartnerId, caPartnerId),
				),
			)
			.returning();
		return updated || null;
	}
}

export const caCompanyComplianceService = new CACompanyComplianceService();
