export const CA_THREE_WAY_RECON_ENGINE_VERSION = "CA_THREE_WAY_RECON_V1.0";

export interface ThreeWayBucketInput {
	salary?: number;
	domesticDividends?: number;
	foreignDividends?: number;
	savingsInterest?: number;
	fdRdNcdInterest?: number;
	stcg?: number;
	ltcg?: number;
	lrsRemittance?: number;
	tdsTotal?: number;
	tcsTotal?: number;
}

export interface ThreeWayLineItem {
	key: keyof ThreeWayBucketInput;
	label: string;
	statutoryRef: string;
	aisTisAmount: number;
	form26AsAmount: number;
	booksReportedAmount: number;
	maxGovtAmount: number;
	varianceVsGovt: number;
	status: "MATCH" | "LOW_VARIANCE" | "HIGH_DISCREPANCY" | "OMISSION_ALERT";
	caActionNote: string;
}

export interface ThreeWayReconciliationReport {
	engine_version: string;
	calculation_timestamp: string;
	assessmentYear: string;
	overallStatus: "RECONCILED" | "ATTENTION_REQUIRED" | "HIGH_RISK_MISMATCH";
	inputs: {
		aisTis: ThreeWayBucketInput;
		form26As: ThreeWayBucketInput;
		booksReported: ThreeWayBucketInput;
	};
	formula:
		"varianceVsGovt = booksReported - max(aisTis, form26As); flags OMISSION_ALERT if govt > 0 and books == 0";
	steps: string[];
	summary: {
		totalGovtIncome: number;
		totalBooksIncome: number;
		netIncomeVariance: number;
		omissionAlertsCount: number;
		highDiscrepancyCount: number;
		lrsScheduleFaTriggered: boolean;
		tdsWithoutIncomeAlert: boolean;
	};
	lines: ThreeWayLineItem[];
	disclaimer: string;
}

const BUCKET_META: Array<{
	key: keyof ThreeWayBucketInput;
	label: string;
	statutoryRef: string;
	isIncome: boolean;
}> = [
	{ key: "salary", label: "Salary Income", statutoryRef: "Sec 15 / 192", isIncome: true },
	{ key: "domesticDividends", label: "Domestic Dividends", statutoryRef: "Sec 56 / 194 / 194K", isIncome: true },
	{ key: "foreignDividends", label: "Foreign Dividends", statutoryRef: "Schedule OS / FA / FSI", isIncome: true },
	{ key: "savingsInterest", label: "Savings Bank Interest", statutoryRef: "Sec 56 / 80TTA / 80TTB", isIncome: true },
	{ key: "fdRdNcdInterest", label: "FD / RD / NCD Interest", statutoryRef: "Sec 56 / 194A / 193", isIncome: true },
	{ key: "stcg", label: "Short-Term Capital Gains (STCG)", statutoryRef: "Schedule CG / Sec 111A", isIncome: true },
	{ key: "ltcg", label: "Long-Term Capital Gains (LTCG)", statutoryRef: "Schedule CG / Sec 112 / 112A", isIncome: true },
	{ key: "lrsRemittance", label: "Foreign Remittance (LRS)", statutoryRef: "Sec 206C(1G) / Schedule FA", isIncome: false },
	{ key: "tdsTotal", label: "Total TDS Credit", statutoryRef: "Form 26AS Part I", isIncome: false },
	{ key: "tcsTotal", label: "Total TCS Credit", statutoryRef: "Form 26AS Part VI / 206C", isIncome: false },
];

function num(v: unknown): number {
	const n = Number(v ?? 0);
	return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/**
 * Extracts normalized income/tax buckets from a raw ITD AIS/TIS JSON export
 * (supports both ITD portal `aisData`/`tisData` array structures and flat key-value objects).
 *
 * Purpose: Allow CAs to upload or paste ITD AIS/TIS JSON directly into the 3-way reconciler.
 * Inputs: rawJson - parsed JSON object from ITD AIS/TIS export.
 * Outputs: ThreeWayBucketInput.
 * Edge cases: Ignores unknown categories cleanly; sums multiple entries per category.
 */
export function extractBucketsFromAisJson(
	rawJson: Record<string, unknown>,
): ThreeWayBucketInput {
	const out: ThreeWayBucketInput = {
		salary: num(rawJson.salary),
		domesticDividends: num(rawJson.domesticDividends),
		foreignDividends: num(rawJson.foreignDividends),
		savingsInterest: num(rawJson.savingsInterest),
		fdRdNcdInterest: num(rawJson.fdRdNcdInterest),
		stcg: num(rawJson.stcg),
		ltcg: num(rawJson.ltcg),
		lrsRemittance: num(rawJson.lrsRemittance),
		tdsTotal: num(rawJson.tdsTotal),
		tcsTotal: num(rawJson.tcsTotal),
	};

	const entries = Array.isArray(rawJson.tisData)
		? rawJson.tisData
		: Array.isArray(rawJson.aisData)
			? rawJson.aisData
			: Array.isArray(rawJson.categories)
				? rawJson.categories
				: [];

	for (const entry of entries) {
		if (!entry || typeof entry !== "object") continue;
		const rec = entry as Record<string, unknown>;
		const code = String(
			rec.informationCode || rec.code || rec.category || rec.description || "",
		).toUpperCase();
		const amt = num(
			rec.derivedValue ?? rec.processedValue ?? rec.reportedValue ?? rec.amount,
		);
		if (amt <= 0) continue;

		if (code.includes("SALARY") || code.includes("192")) {
			out.salary = num((out.salary || 0) + amt);
		} else if (code.includes("DIVIDEND") || code.includes("194K") || code.includes("SFT-015")) {
			out.domesticDividends = num((out.domesticDividends || 0) + amt);
		} else if (code.includes("SAVING") || code.includes("SFT-016")) {
			out.savingsInterest = num((out.savingsInterest || 0) + amt);
		} else if (code.includes("DEPOSIT") || code.includes("194A") || code.includes("193") || code.includes("INTEREST")) {
			out.fdRdNcdInterest = num((out.fdRdNcdInterest || 0) + amt);
		} else if (code.includes("STCG") || code.includes("SHORT TERM")) {
			out.stcg = num((out.stcg || 0) + amt);
		} else if (code.includes("LTCG") || code.includes("LONG TERM") || code.includes("SFT-017")) {
			out.ltcg = num((out.ltcg || 0) + amt);
		} else if (code.includes("LRS") || code.includes("REMITTANCE") || code.includes("206C")) {
			out.lrsRemittance = num((out.lrsRemittance || 0) + amt);
		}
	}

	return out;
}

/**
 * Deterministically runs a 3-Way Reconciliation across AIS/TIS, Form 26AS,
 * and Books / Reported ITR figures, flagging omissions, s.143(1)(a) defect risks,
 * and LRS-to-Schedule FA triggers.
 *
 * Purpose: Provide enterprise-grade pre-filing mismatch detection for CA sign-off.
 * Inputs: assessmentYear, aisTis, form26As, booksReported.
 * Outputs: ThreeWayReconciliationReport with full explainability envelope.
 * Edge cases: Flags `OMISSION_ALERT` whenever AIS/26AS reports income > ₹100 but Books reports ₹0.
 */
export function runThreeWayReconciliation(params: {
	assessmentYear: string;
	aisTis: ThreeWayBucketInput;
	form26As: ThreeWayBucketInput;
	booksReported: ThreeWayBucketInput;
}): ThreeWayReconciliationReport {
	const lines: ThreeWayLineItem[] = [];
	let totalGovtIncome = 0;
	let totalBooksIncome = 0;
	let omissionAlertsCount = 0;
	let highDiscrepancyCount = 0;

	for (const meta of BUCKET_META) {
		const aisVal = num(params.aisTis[meta.key]);
		const f26Val = num(params.form26As[meta.key]);
		const booksVal = num(params.booksReported[meta.key]);
		const maxGovt = Math.max(aisVal, f26Val);
		const variance = num(booksVal - maxGovt);
		const absVar = Math.abs(variance);

		if (meta.isIncome) {
			totalGovtIncome = num(totalGovtIncome + maxGovt);
			totalBooksIncome = num(totalBooksIncome + booksVal);
		}

		let status: ThreeWayLineItem["status"] = "MATCH";
		let caActionNote = "Reconciled within tolerance.";

		if (meta.key === "lrsRemittance") {
			if (maxGovt > 0) {
				status = booksVal > 0 ? "MATCH" : "LOW_VARIANCE";
				caActionNote =
					"Foreign LRS remittance detected in AIS/26AS — verify Schedule FA (A1/A2/A3) & TCS credit u/s 206C(1G).";
			}
		} else if (meta.isIncome && maxGovt > 100 && booksVal === 0) {
			status = "OMISSION_ALERT";
			omissionAlertsCount++;
			caActionNote = `OMISSION RISK: Govt records report ₹${maxGovt.toLocaleString("en-IN")} for ${meta.label}, but Books/ITR is ₹0. High s.143(1)(a) / AIS compliance notice risk.`;
		} else if (absVar > 10_000 || (maxGovt > 0 && absVar / maxGovt > 0.05 && absVar > 500)) {
			status = "HIGH_DISCREPANCY";
			highDiscrepancyCount++;
			caActionNote =
				variance < 0
					? `Under-reported by ₹${absVar.toLocaleString("en-IN")} vs AIS/26AS. Verify TIS / bank certificates or submit AIS feedback.`
					: `Books exceed AIS/26AS by ₹${absVar.toLocaleString("en-IN")}. Ensure full disclosure & retain supporting schedules.`;
		} else if (absVar > 100) {
			status = "LOW_VARIANCE";
			caActionNote = `Minor rounding / timing variance of ₹${absVar.toLocaleString("en-IN")} vs AIS/26AS.`;
		}

		lines.push({
			key: meta.key,
			label: meta.label,
			statutoryRef: meta.statutoryRef,
			aisTisAmount: aisVal,
			form26AsAmount: f26Val,
			booksReportedAmount: booksVal,
			maxGovtAmount: maxGovt,
			varianceVsGovt: variance,
			status,
			caActionNote,
		});
	}

	const lrsScheduleFaTriggered =
		Math.max(num(params.aisTis.lrsRemittance), num(params.form26As.lrsRemittance)) > 0;
	const otherSourcesBooks =
		num(params.booksReported.domesticDividends) +
		num(params.booksReported.foreignDividends) +
		num(params.booksReported.savingsInterest) +
		num(params.booksReported.fdRdNcdInterest);
	const otherSourcesGovt =
		Math.max(num(params.aisTis.domesticDividends), num(params.form26As.domesticDividends)) +
		Math.max(num(params.aisTis.fdRdNcdInterest), num(params.form26As.fdRdNcdInterest));
	const tdsWithoutIncomeAlert =
		num(params.booksReported.tdsTotal) > 0 &&
		otherSourcesGovt > 0 &&
		otherSourcesBooks === 0;

	const overallStatus: ThreeWayReconciliationReport["overallStatus"] =
		omissionAlertsCount > 0 || highDiscrepancyCount > 0 || tdsWithoutIncomeAlert
			? "HIGH_RISK_MISMATCH"
			: lines.some((l) => l.status === "LOW_VARIANCE")
				? "ATTENTION_REQUIRED"
				: "RECONCILED";

	const steps = [
		`Compared ${lines.length} statutory buckets across AIS/TIS, Form 26AS, and Books/ITR for AY ${params.assessmentYear}.`,
		`Detected ${omissionAlertsCount} omission alert(s) and ${highDiscrepancyCount} high discrepancy item(s).`,
		lrsScheduleFaTriggered
			? "Foreign LRS remittance detected — flagged Schedule FA verification."
			: "No LRS foreign remittance detected in inputs.",
	];

	return {
		engine_version: CA_THREE_WAY_RECON_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		assessmentYear: params.assessmentYear,
		overallStatus,
		inputs: {
			aisTis: params.aisTis,
			form26As: params.form26As,
			booksReported: params.booksReported,
		},
		formula:
			"varianceVsGovt = booksReported - max(aisTis, form26As); flags OMISSION_ALERT if govt > 0 and books == 0",
		steps,
		summary: {
			totalGovtIncome,
			totalBooksIncome,
			netIncomeVariance: num(totalBooksIncome - totalGovtIncome),
			omissionAlertsCount,
			highDiscrepancyCount,
			lrsScheduleFaTriggered,
			tdsWithoutIncomeAlert,
		},
		lines,
		disclaimer:
			"Decision Support Only: CA must verify AIS feedback, bank certificates, and Form 26AS before filing or revising any return.",
	};
}
