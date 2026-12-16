import { STATE_PT_RULES } from "./ca-company-compliance-service";

export type CalendarRegime =
	| "GST"
	| "INCOME_TAX"
	| "TDS_TCS"
	| "ROC_MCA"
	| "PROFESSIONAL_TAX"
	| "UDYAM_MSME"
	| "EPF_ESIC"
	| "STATE_LICENSE";

export interface ComplianceDeadlineItem {
	id: string;
	title: string;
	regime: CalendarRegime;
	formOrChallan: string;
	statutorySection: string;
	dueDate: string;
	period: string;
	applicability: string;
	daysRemaining: number;
	urgency: "OVERDUE" | "DUE_TODAY" | "DUE_THIS_WEEK" | "UPCOMING";
	penaltyConsequence: string;
	clientReminderTemplate: string;
}

export interface ComplianceCalendarFilter {
	state?: string;
	regime?: CalendarRegime;
	entityType?: string;
}

/**
 * Service providing the Master Statutory Compliance Radar for CAs,
 * dynamically computing GST, Income Tax, TDS/TCS, ROC/MCA, Professional Tax,
 * EPF/ESIC, and Udyam MSME deadlines with automated client reminder templates.
 */
export class CAComplianceCalendarService {
	/**
	 * Generates compliance events for a given month and year with optional state/regime/entity filters.
	 *
	 * @param year Reference year (defaults to current year)
	 * @param month Reference month (1-12, defaults to current month)
	 * @param filter Optional state, regime, or entityType filter
	 * @returns Array of ComplianceDeadlineItem sorted by due date
	 */
	getDeadlines(
		year?: number,
		month?: number,
		filter?: ComplianceCalendarFilter,
	): ComplianceDeadlineItem[] {
		const now = new Date();
		const currentYear = year || now.getFullYear();
		const currentMonth = month || now.getMonth() + 1; // 1-12
		const mStr = currentMonth.toString().padStart(2, "0");
		const state = filter?.state || "Karnataka";
		const ptRule = STATE_PT_RULES[state] || STATE_PT_RULES.Karnataka;

		const rawEvents: Array<{
			id: string;
			title: string;
			regime: CalendarRegime;
			formOrChallan: string;
			statutorySection: string;
			day: number;
			period: string;
			applicability: string;
			penalty: string;
		}> = [
			{
				id: `tds-deposit-${currentYear}-${mStr}`,
				title: "Monthly TDS / TCS Payment Deposit",
				regime: "TDS_TCS",
				formOrChallan: "Challan ITNS 281",
				statutorySection: "Section 200(1) / Rule 30",
				day: 7,
				period: `Tax deducted during ${currentMonth === 1 ? 12 : currentMonth - 1}/${currentMonth === 1 ? currentYear - 1 : currentYear}`,
				applicability: "All corporate, LLP & business deductors who withheld tax",
				penalty: "1.5% interest per month u/s 201(1A) from deduction date till deposit",
			},
			{
				id: `gstr-1-${currentYear}-${mStr}`,
				title: "GSTR-1 (Outward Supplies Return)",
				regime: "GST",
				formOrChallan: "Form GSTR-1",
				statutorySection: "Section 37 / Rule 59",
				day: 11,
				period: "Outward sales of previous month",
				applicability: "Regular monthly GST registered taxpayers (Turnover > ₹5 Cr or monthly scheme)",
				penalty: "Late fee ₹50/day (₹20/day for Nil return) up to ₹10,000 max under Section 47",
			},
			{
				id: `epf-esic-${currentYear}-${mStr}`,
				title: "Monthly EPF (ECR) & ESIC Contribution Deposit",
				regime: "EPF_ESIC",
				formOrChallan: "EPF ECR & ESIC Challan",
				statutorySection: "EPF & MP Act, 1952 / ESI Act, 1948",
				day: 15,
				period: `Payroll for ${currentMonth === 1 ? 12 : currentMonth - 1}/${currentMonth === 1 ? currentYear - 1 : currentYear}`,
				applicability: "Establishments with ≥ 20 employees (EPF) or ≥ 10 employees (ESIC)",
				penalty: "12% p.a. statutory interest u/s 7Q + damages up to 25% p.a. u/s 14B",
			},
			{
				id: `gstr-3b-${currentYear}-${mStr}`,
				title: "GSTR-3B (Summary Return & Tax Payment)",
				regime: "GST",
				formOrChallan: "Form GSTR-3B",
				statutorySection: "Section 39 / Rule 61",
				day: 20,
				period: "Tax liability & ITC for previous month",
				applicability: "All regular GST registered taxpayers",
				penalty: "Late fee ₹50/day + 18% p.a. interest u/s 50 on net cash tax liability",
			},
			{
				id: `ptrc-monthly-${state.toLowerCase().replace(/\s+/g, "-")}-${currentYear}-${mStr}`,
				title: `Monthly Professional Tax Return & Payment (PTRC - ${state})`,
				regime: "PROFESSIONAL_TAX",
				formOrChallan: `State PTRC (${state})`,
				statutorySection: ptRule.section,
				day: Math.min(28, ptRule.ptrcDueDay),
				period: `Salary PT deducted for previous month (${state})`,
				applicability: `Employers registered under Professional Tax in ${state}`,
				penalty: "1.25%–2% interest per month + statutory late filing penalty under State PT Act",
			},
		];

		// Annual PTEC Professional Tax (state-specific month)
		if (currentMonth === ptRule.ptecDueMonth) {
			rawEvents.push({
				id: `ptec-annual-${state.toLowerCase().replace(/\s+/g, "-")}-${currentYear}`,
				title: `Annual Professional Tax Enrollment (PTEC - ${state})`,
				regime: "PROFESSIONAL_TAX",
				formOrChallan: `PTEC Challan (${state})`,
				statutorySection: ptRule.section,
				day: Math.min(28, ptRule.ptecDueDay),
				period: `FY ${currentYear}-${(currentYear + 1).toString().slice(-2)}`,
				applicability: `Companies, LLPs, Partners & Directors enrolled for PTEC in ${state}`,
				penalty: "Interest + statutory penalty under State Professional Tax Act",
			});
		}

		// Quarterly Advance Tax (Mar, Jun, Sep, Dec)
		if ([3, 6, 9, 12].includes(currentMonth)) {
			const installmentNo =
				currentMonth === 6
					? "Q1 (15%)"
					: currentMonth === 9
						? "Q2 (45%)"
						: currentMonth === 12
							? "Q3 (75%)"
							: "Q4 (100%)";
			rawEvents.push({
				id: `advance-tax-${currentYear}-${mStr}`,
				title: `Advance Tax Installment ${installmentNo}`,
				regime: "INCOME_TAX",
				formOrChallan: "Challan ITNS 280",
				statutorySection: "Section 208 / 211",
				day: 15,
				period: `FY ${currentYear}-${(currentYear + 1).toString().slice(-2)}`,
				applicability: "All taxpayers with assessed tax liability ≥ ₹10,000",
				penalty: "1% per month deferment interest under Section 234C on shortfall",
			});
		}

		// Quarterly TDS Returns (May 31, Jul 31, Oct 31, Jan 31)
		if ([1, 5, 7, 10].includes(currentMonth)) {
			const qLabel =
				currentMonth === 7 ? "Q1" : currentMonth === 10 ? "Q2" : currentMonth === 1 ? "Q3" : "Q4";
			rawEvents.push({
				id: `tds-return-${qLabel}-${currentYear}`,
				title: `Quarterly TDS Return Filing (Form 24Q / 26Q / 27Q - ${qLabel})`,
				regime: "TDS_TCS",
				formOrChallan: "Form 24Q / 26Q / 27Q",
				statutorySection: "Section 200(3) / Rule 31A",
				day: 31,
				period: `${qLabel} FY ${currentYear}-${(currentYear + 1).toString().slice(-2)}`,
				applicability: "All TAN holders who deducted TDS during the quarter",
				penalty: "₹200/day late fee u/s 234E + penalty ₹10,000–₹1,00,000 u/s 271H",
			});
		}

		// Month-specific Annual Statutory Deadlines
		if (currentMonth === 3) {
			rawEvents.push({
				id: `gst-lut-renewal-${currentYear}`,
				title: "GST Letter of Undertaking (LUT) Renewal (Form RFD-11)",
				regime: "GST",
				formOrChallan: "Form GST RFD-11",
				statutorySection: "Rule 96A of CGST Rules",
				day: 31,
				period: `For FY ${currentYear}-${(currentYear + 1).toString().slice(-2)}`,
				applicability: "Exporters of goods/services & SEZ suppliers",
				penalty: "Cannot export without IGST payment until LUT is renewed",
			});
		}

		if (currentMonth === 4) {
			rawEvents.push({
				id: `mca-msme-1-h2-${currentYear}`,
				title: "MCA Half-Yearly MSME Payables Return (Form MSME-1)",
				regime: "ROC_MCA",
				formOrChallan: "e-Form MSME-1",
				statutorySection: "Section 405 of Companies Act, 2013",
				day: 30,
				period: `Oct–Mar FY ${currentYear - 1}-${currentYear.toString().slice(-2)}`,
				applicability: "Companies with overdue payables > 45 days to Micro/Small enterprises",
				penalty: "₹20,000 + ₹1,000/day continuing default up to ₹3,00,000",
			});
		}

		if (currentMonth === 5) {
			rawEvents.push({
				id: `llp-form-11-${currentYear}`,
				title: "LLP Annual Return (Form 11)",
				regime: "ROC_MCA",
				formOrChallan: "e-Form LLP-11",
				statutorySection: "Section 35 of LLP Act, 2008",
				day: 30,
				period: `FY ${currentYear - 1}-${currentYear.toString().slice(-2)}`,
				applicability: "All registered Limited Liability Partnerships (LLPs)",
				penalty: "Additional fee ₹100/day with no upper cap",
			});
		}

		if (currentMonth === 6) {
			rawEvents.push({
				id: `udyam-annual-sync-${currentYear}`,
				title: "Udyam (MSME) Annual Turnover & Classification Verification",
				regime: "UDYAM_MSME",
				formOrChallan: "Udyam Registration Portal",
				statutorySection: "MSMED Act, 2006 (Composite Criteria)",
				day: 30,
				period: `FY ${currentYear - 1}-${currentYear.toString().slice(-2)}`,
				applicability: "All Udyam-registered Micro, Small & Medium Enterprises",
				penalty: "Loss of MSME 43B(h) protection or incorrect enterprise classification",
			});
		}

		if (currentMonth === 7) {
			rawEvents.push({
				id: `itr-non-audit-${currentYear}`,
				title: "Income Tax Return (ITR) Filing (Non-Audit)",
				regime: "INCOME_TAX",
				formOrChallan: "ITR-1, ITR-2, ITR-4, ITR-5 (Non-Audit)",
				statutorySection: "Section 139(1)",
				day: 31,
				period: `AY ${currentYear}-${(currentYear + 1).toString().slice(-2)}`,
				applicability: "Individuals, HUFs, and non-audit LLPs / business entities",
				penalty: "Late fee ₹5,000 u/s 234F (₹1,000 if income < ₹5L) + 1% p.m. interest u/s 234A",
			});
		}

		if (currentMonth === 9) {
			rawEvents.push(
				{
					id: `tax-audit-${currentYear}`,
					title: "Tax Audit Report Submission (Form 3CA/3CD)",
					regime: "INCOME_TAX",
					formOrChallan: "Form 3CA/3CD & Form 3CB/3CD",
					statutorySection: "Section 44AB",
					day: 30,
					period: `AY ${currentYear}-${(currentYear + 1).toString().slice(-2)}`,
					applicability: "Businesses turnover > ₹1 Cr (or ₹10 Cr if cash < 5%) & Professionals > ₹50L",
					penalty: "0.5% of turnover up to ₹1,50,000 under Section 271B",
				},
				{
					id: `dir-3-kyc-${currentYear}`,
					title: "Director / Designated Partner KYC (DIR-3 KYC)",
					regime: "ROC_MCA",
					formOrChallan: "e-Form DIR-3 KYC / Web KYC",
					statutorySection: "Rule 12A of Companies (Appointment and Qualification of Directors) Rules",
					day: 30,
					period: `FY ${currentYear - 1}-${currentYear.toString().slice(-2)}`,
					applicability: "Every person holding an active DIN/DPIN as on 31st March",
					penalty: "Mandatory penalty of ₹5,000 per DIN + deactivation of DIN",
				},
			);
		}

		if (currentMonth === 10) {
			rawEvents.push(
				{
					id: `llp-form-8-${currentYear}`,
					title: "LLP Statement of Account & Solvency (Form 8)",
					regime: "ROC_MCA",
					formOrChallan: "e-Form LLP-8",
					statutorySection: "Section 34(2) of LLP Act, 2008",
					day: 30,
					period: `FY ${currentYear - 1}-${currentYear.toString().slice(-2)}`,
					applicability: "All registered Limited Liability Partnerships (LLPs)",
					penalty: "Additional fee ₹100/day with no upper cap",
				},
				{
					id: `mca-aoc-4-${currentYear}`,
					title: "Company Financial Statements Filing (AOC-4)",
					regime: "ROC_MCA",
					formOrChallan: "e-Form AOC-4",
					statutorySection: "Section 137 of Companies Act, 2013",
					day: 30,
					period: `FY ${currentYear - 1}-${currentYear.toString().slice(-2)}`,
					applicability: "All Private Limited & Public Limited Companies",
					penalty: "Additional fee ₹100/day from due date",
				},
				{
					id: `itr-audit-company-${currentYear}`,
					title: "Income Tax Return — Companies & Audit Cases (ITR-5 / ITR-6)",
					regime: "INCOME_TAX",
					formOrChallan: "ITR-5 / ITR-6",
					statutorySection: "Section 139(1)",
					day: 31,
					period: `AY ${currentYear}-${(currentYear + 1).toString().slice(-2)}`,
					applicability: "All Companies & Audit-applicable LLPs/Firms",
					penalty: "Late fee ₹5,000 u/s 234F + loss carry-forward disallowed u/s 80",
				},
			);
		}

		if (currentMonth === 11) {
			rawEvents.push({
				id: `mca-mgt-7-${currentYear}`,
				title: "Company Annual Return (MGT-7 / MGT-7A)",
				regime: "ROC_MCA",
				formOrChallan: "e-Form MGT-7 / MGT-7A",
				statutorySection: "Section 92 of Companies Act, 2013",
				day: 29,
				period: `FY ${currentYear - 1}-${currentYear.toString().slice(-2)}`,
				applicability: "All Private Limited, OPC & Public Limited Companies",
				penalty: "Additional fee ₹100/day from due date",
			});
		}

		if (currentMonth === 12) {
			rawEvents.push({
				id: `gstr-9-${currentYear}`,
				title: "GSTR-9 / GSTR-9C Annual GST Return & Reconciliation",
				regime: "GST",
				formOrChallan: "Form GSTR-9 & GSTR-9C",
				statutorySection: "Section 44 / Rule 80",
				day: 31,
				period: `FY ${currentYear - 1}-${currentYear.toString().slice(-2)}`,
				applicability: "GST taxpayers with turnover > ₹2 Cr (GSTR-9) / > ₹5 Cr (GSTR-9C)",
				penalty: "Late fee ₹50–₹200/day capped at 0.04%–0.50% of turnover u/s 47(2)",
			});
		}

		const today = new Date();
		today.setHours(0, 0, 0, 0);

		let items = rawEvents.map((evt) => {
			const dueDate = new Date(currentYear, currentMonth - 1, evt.day);
			dueDate.setHours(0, 0, 0, 0);

			const diffMs = dueDate.getTime() - today.getTime();
			const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

			let urgency: "OVERDUE" | "DUE_TODAY" | "DUE_THIS_WEEK" | "UPCOMING" = "UPCOMING";
			if (daysRemaining < 0) {
				urgency = "OVERDUE";
			} else if (daysRemaining === 0) {
				urgency = "DUE_TODAY";
			} else if (daysRemaining <= 7) {
				urgency = "DUE_THIS_WEEK";
			}

			const dateStr = `${currentYear}-${mStr}-${evt.day.toString().padStart(2, "0")}`;
			const reminderMsg = `Dear Client,\n\nThis is an advance statutory reminder from your Chartered Accountant. The due date for ${evt.title} (${evt.formOrChallan}) is ${dateStr} (${daysRemaining > 0 ? `${daysRemaining} days left` : daysRemaining === 0 ? "DUE TODAY" : `${Math.abs(daysRemaining)} days overdue`}).\n\nPlease submit all pending invoices, challans, or records to avoid statutory interest and late fees (${evt.penalty}).\n\nThank you.`;

			return {
				id: evt.id,
				title: evt.title,
				regime: evt.regime,
				formOrChallan: evt.formOrChallan,
				statutorySection: evt.statutorySection,
				dueDate: dateStr,
				period: evt.period,
				applicability: evt.applicability,
				daysRemaining,
				urgency,
				penaltyConsequence: evt.penalty,
				clientReminderTemplate: reminderMsg,
			};
		});

		if (filter?.regime) {
			items = items.filter((i) => i.regime === filter.regime);
		}

		return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
	}
}

export const caComplianceCalendarService = new CAComplianceCalendarService();
