/**
 * FintekPro Academy — Deterministic Continuing Education (CE / CPE / CPD) Core Engine
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Pure, deterministic calculations (same input -> same output ALWAYS)
 * - Exposes engine_version, calculation_timestamp, inputs, formula, and intermediate_steps
 * - Covers NISM, AMFI, IRDAI, FPSB CFP®, ICAI, CFA® PL, GARP® CPD & SEBI/PMLA annual refreshers
 */

export const ACADEMY_CE_ENGINE_VERSION = "academy-ce-v1.0.0";

export type CeBodyCode =
	| "NISM"
	| "AMFI"
	| "IRDAI"
	| "FPSB_CFP"
	| "ICAI"
	| "ICSI"
	| "ICMAI"
	| "CFA_PL"
	| "GARP_CPD"
	| "SEBI_PMLA";

export type CredentialType =
	| "NISM"
	| "AMFI_ARN"
	| "EUIN"
	| "IRDAI_POSP"
	| "IRDAI_AGENT"
	| "SEBI_RIA"
	| "SEBI_RA"
	| "ICAI_CA"
	| "ICSI_CS"
	| "ICMAI_CMA"
	| "FPSB_CFP"
	| "CFA"
	| "GARP_FRM";

export type CeCreditCategory = "technical" | "ethics" | "regulatory" | "aml_compliance";

export interface CeRegulatoryFramework {
	bodyCode: CeBodyCode;
	name: string;
	cycleYears: number;
	annualTargetHours: number;
	cycleTotalHours: number;
	ethicsTargetHours: number;
	structuredTargetHours: number;
	cpeWindowDaysBeforeExpiry: number;
	unitLabel: string;
	officialRuleNote: string;
	recommendedTrackSlugs: string[];
}

export const CE_REGULATORY_FRAMEWORKS: Record<CeBodyCode, CeRegulatoryFramework> = {
	NISM: {
		bodyCode: "NISM",
		name: "NISM Continuing Professional Education (CPE)",
		cycleYears: 3,
		annualTargetHours: 8,
		cycleTotalHours: 8,
		ethicsTargetHours: 0,
		structuredTargetHours: 8,
		cpeWindowDaysBeforeExpiry: 365,
		unitLabel: "hrs",
		officialRuleNote:
			"NISM certifications carry 3-year validity; 1-day CPE refresher can be completed within 12 months prior to expiry.",
		recommendedTrackSlugs: ["ce-nism-cpe-renewal", "ce-regulatory-circulars-2026"],
	},
	AMFI: {
		bodyCode: "AMFI",
		name: "AMFI ARN / EUIN Renewal (NISM V-A / V-D Aligned)",
		cycleYears: 3,
		annualTargetHours: 8,
		cycleTotalHours: 8,
		ethicsTargetHours: 0,
		structuredTargetHours: 8,
		cpeWindowDaysBeforeExpiry: 365,
		unitLabel: "hrs",
		officialRuleNote:
			"ARN/EUIN renewal requires valid unexpired NISM Series V-A (or V-D for SIF) certification or CPE revalidation.",
		recommendedTrackSlugs: ["ce-nism-cpe-renewal", "nism"],
	},
	IRDAI: {
		bodyCode: "IRDAI",
		name: "IRDAI Agent / POSP / Broker Renewal Training",
		cycleYears: 3,
		annualTargetHours: 5,
		cycleTotalHours: 15,
		ethicsTargetHours: 2,
		structuredTargetHours: 15,
		cpeWindowDaysBeforeExpiry: 180,
		unitLabel: "hrs",
		officialRuleNote:
			"IRDAI licenses require periodic renewal training covering Policyholder Protection 2024 norms and anti-mis-selling ethics.",
		recommendedTrackSlugs: ["irdai", "ce-fiduciary-ethics-practice"],
	},
	FPSB_CFP: {
		bodyCode: "FPSB_CFP",
		name: "FPSB CFP® India Continuing Education (CE)",
		cycleYears: 1,
		annualTargetHours: 15,
		cycleTotalHours: 15,
		ethicsTargetHours: 2,
		structuredTargetHours: 0,
		cpeWindowDaysBeforeExpiry: 90,
		unitLabel: "pts",
		officialRuleNote:
			"CFP® professionals must earn 15 CE points annually including a mandatory minimum of 2 Ethics CE points.",
		recommendedTrackSlugs: ["ce-fiduciary-ethics-practice", "ce-regulatory-circulars-2026"],
	},
	ICAI: {
		bodyCode: "ICAI",
		name: "ICAI Chartered Accountants CPE Hours",
		cycleYears: 1,
		annualTargetHours: 40,
		cycleTotalHours: 40,
		ethicsTargetHours: 0,
		structuredTargetHours: 20,
		cpeWindowDaysBeforeExpiry: 90,
		unitLabel: "hrs",
		officialRuleNote:
			"ICAI practicing CAs target 40 CPE hours/year (typically 20 structured + 20 unstructured learning hours).",
		recommendedTrackSlugs: ["ce-regulatory-circulars-2026", "ce-pmla-aml-cscrf"],
	},
	ICSI: {
		bodyCode: "ICSI",
		name: "ICSI Company Secretaries CPE (FY Apr–Mar)",
		cycleYears: 1,
		annualTargetHours: 20,
		cycleTotalHours: 20,
		ethicsTargetHours: 0,
		structuredTargetHours: 8,
		cpeWindowDaysBeforeExpiry: 90,
		unitLabel: "credits",
		officialRuleNote:
			"PCS (COP) & CS in employment (<60 yrs) require 20 CPE credits per Financial Year (Apr–Mar): min 8 structured + up to 12 unstructured (50% relaxation for 60+).",
		recommendedTrackSlugs: ["ce-icsi-lodr-rpt-pit", "ce-icsi-secretarial-mca-v3"],
	},
	ICMAI: {
		bodyCode: "ICMAI",
		name: "ICMAI Cost & Management Accountants CEP (FY Apr–Mar)",
		cycleYears: 1,
		annualTargetHours: 15,
		cycleTotalHours: 15,
		ethicsTargetHours: 0,
		structuredTargetHours: 10,
		cpeWindowDaysBeforeExpiry: 90,
		unitLabel: "hrs",
		officialRuleNote:
			"ICMAI COP holders (<65 yrs) require 15 CEP hours per Financial Year (Apr–Mar): min 10 structured + up to 5 unstructured.",
		recommendedTrackSlugs: ["ce-icmai-cost-audit-gst", "ce-new-income-tax-act"],
	},
	CFA_PL: {
		bodyCode: "CFA_PL",
		name: "CFA® Institute Professional Learning (PL)",
		cycleYears: 1,
		annualTargetHours: 20,
		cycleTotalHours: 20,
		ethicsTargetHours: 2,
		structuredTargetHours: 0,
		cpeWindowDaysBeforeExpiry: 90,
		unitLabel: "credits",
		officialRuleNote:
			"Recommended 20 PL credits per year including at least 2 Standards, Ethics & Regulations (SER) credits.",
		recommendedTrackSlugs: ["ce-fiduciary-ethics-practice", "ce-regulatory-circulars-2026"],
	},
	GARP_CPD: {
		bodyCode: "GARP_CPD",
		name: "GARP® FRM® Continuing Professional Development (CPD)",
		cycleYears: 2,
		annualTargetHours: 20,
		cycleTotalHours: 40,
		ethicsTargetHours: 0,
		structuredTargetHours: 0,
		cpeWindowDaysBeforeExpiry: 180,
		unitLabel: "credits",
		officialRuleNote:
			"FRM® holders target 40 CPD credits per 2-year cycle (20 annualized credits/year).",
		recommendedTrackSlugs: ["frm", "ce-pmla-aml-cscrf"],
	},
	SEBI_PMLA: {
		bodyCode: "SEBI_PMLA",
		name: "SEBI / PMLA Annual AML & CSCRF Staff Refresher",
		cycleYears: 1,
		annualTargetHours: 4,
		cycleTotalHours: 4,
		ethicsTargetHours: 0,
		structuredTargetHours: 4,
		cpeWindowDaysBeforeExpiry: 60,
		unitLabel: "hrs",
		officialRuleNote:
			"Annual anti-money laundering (PMLA 2002 / FIU-IND), KYC, DPDP & SEBI CSCRF cybersecurity attestation for intermediary teams.",
		recommendedTrackSlugs: ["ce-pmla-aml-cscrf", "ce-fiduciary-ethics-practice"],
	},
};

export interface CredentialRenewalInput {
	credentialType: CredentialType | string;
	seriesOrSubtype?: string | null;
	expiryDate?: string | null;
}

export type RenewalStatusBand =
	| "expired"
	| "critical_30d"
	| "warning_90d"
	| "upcoming_180d"
	| "active"
	| "no_expiry";

export interface CredentialRenewalEvaluation {
	daysRemaining: number | null;
	status: RenewalStatusBand;
	inCpeWindow: boolean;
	mappedBodyCode: CeBodyCode;
	recommendedTrackSlugs: string[];
	inputs: Record<string, unknown>;
	formula: string;
	intermediate_steps: string[];
	engine_version: string;
	calculation_timestamp: string;
}

export function mapCredentialTypeToBody(credentialType: string): CeBodyCode {
	switch (credentialType.trim().toUpperCase()) {
		case "NISM":
			return "NISM";
		case "AMFI_ARN":
		case "EUIN":
			return "AMFI";
		case "IRDAI_POSP":
		case "IRDAI_AGENT":
			return "IRDAI";
		case "FPSB_CFP":
			return "FPSB_CFP";
		case "ICAI_CA":
			return "ICAI";
		case "ICSI_CS":
			return "ICSI";
		case "ICMAI_CMA":
			return "ICMAI";
		case "CFA":
			return "CFA_PL";
		case "GARP_FRM":
			return "GARP_CPD";
		case "SEBI_RIA":
		case "SEBI_RA":
		default:
			return "SEBI_PMLA";
	}
}

/**
 * Deterministically evaluates renewal urgency and CPE eligibility window for a license.
 *
 * Purpose: Drive the Renewal Radar countdown badges and one-click CPE recommendations.
 * Inputs: credential (type, subtype, expiryDate YYYY-MM-DD or ISO), optional referenceDateIso.
 * Outputs: CredentialRenewalEvaluation with daysRemaining, status band, inCpeWindow, and explainability steps.
 * Edge cases: Handles missing/malformed expiryDate gracefully as `no_expiry`.
 */
export function evaluateCredentialRenewalStatus(
	credential: CredentialRenewalInput,
	referenceDateIso?: string,
): CredentialRenewalEvaluation {
	const calcTs = referenceDateIso ?? new Date().toISOString();
	const mappedBodyCode = mapCredentialTypeToBody(credential.credentialType);
	const framework = CE_REGULATORY_FRAMEWORKS[mappedBodyCode];

	const recommendedTrackSlugs = [...framework.recommendedTrackSlugs];
	if (credential.credentialType === "SEBI_RIA" || credential.credentialType === "SEBI_RA") {
		if (!recommendedTrackSlugs.includes("ce-nism-cpe-renewal")) {
			recommendedTrackSlugs.push("ce-nism-cpe-renewal");
		}
	}

	const rawExpiry = credential.expiryDate?.trim() || "";
	const refDate = new Date(`${calcTs.slice(0, 10)}T00:00:00.000Z`);
	const expDate = rawExpiry ? new Date(`${rawExpiry.slice(0, 10)}T00:00:00.000Z`) : null;

	if (!expDate || Number.isNaN(expDate.getTime()) || Number.isNaN(refDate.getTime())) {
		return {
			daysRemaining: null,
			status: "no_expiry",
			inCpeWindow: false,
			mappedBodyCode,
			recommendedTrackSlugs,
			inputs: {
				credentialType: credential.credentialType,
				expiryDate: rawExpiry || null,
				referenceDate: calcTs.slice(0, 10),
			},
			formula: "daysRemaining = floor((expiryDate - referenceDate) / 86_400_000)",
			intermediate_steps: ["No valid expiry date recorded; ongoing annual CE rules still apply."],
			engine_version: ACADEMY_CE_ENGINE_VERSION,
			calculation_timestamp: calcTs,
		};
	}

	const daysRemaining = Math.floor((expDate.getTime() - refDate.getTime()) / 86_400_000);
	let status: RenewalStatusBand = "active";
	if (daysRemaining < 0) status = "expired";
	else if (daysRemaining <= 30) status = "critical_30d";
	else if (daysRemaining <= 90) status = "warning_90d";
	else if (daysRemaining <= 180) status = "upcoming_180d";

	const inCpeWindow =
		mappedBodyCode === "NISM" || mappedBodyCode === "AMFI"
			? daysRemaining <= 365
			: mappedBodyCode === "IRDAI"
				? daysRemaining <= 180
				: daysRemaining <= framework.cpeWindowDaysBeforeExpiry;

	return {
		daysRemaining,
		status,
		inCpeWindow,
		mappedBodyCode,
		recommendedTrackSlugs,
		inputs: {
			credentialType: credential.credentialType,
			seriesOrSubtype: credential.seriesOrSubtype ?? null,
			expiryDate: rawExpiry.slice(0, 10),
			referenceDate: calcTs.slice(0, 10),
		},
		formula:
			"daysRemaining = floor((expiryDate - referenceDate) / 86_400_000); status mapped via 0/30/90/180-day bands",
		intermediate_steps: [
			`Reference date: ${calcTs.slice(0, 10)}, Expiry date: ${rawExpiry.slice(0, 10)}`,
			`Days remaining: ${daysRemaining} days -> status '${status}'`,
			`CPE window threshold for ${mappedBodyCode}: ${framework.cpeWindowDaysBeforeExpiry} days -> inCpeWindow=${String(inCpeWindow)}`,
		],
		engine_version: ACADEMY_CE_ENGINE_VERSION,
		calculation_timestamp: calcTs,
	};
}

export interface CeLedgerEntryForCalc {
	bodyCode: string;
	cycleYear: number;
	ceHours: number;
	category: string;
	verificationSource: string;
}

export type CeComplianceStatus = "compliant" | "on_track" | "at_risk" | "deficient";

export interface CeCycleProgressResult {
	bodyCode: CeBodyCode;
	frameworkName: string;
	cycleYear: number;
	unitLabel: string;
	targetTotalHours: number;
	targetEthicsHours: number;
	targetStructuredHours: number;
	totalHoursEarned: number;
	ethicsHoursEarned: number;
	structuredHoursEarned: number;
	remainingTotalHours: number;
	remainingEthicsHours: number;
	completionPct: number;
	complianceStatus: CeComplianceStatus;
	officialRuleNote: string;
	recommendedTrackSlugs: string[];
	inputs: Record<string, unknown>;
	formula: string;
	intermediate_steps: string[];
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Deterministically calculates CE/CPE compliance progress for a given regulatory body & year.
 *
 * Purpose: Enforce both total CE hours AND mandatory Ethics/SER sub-quotas (e.g., FPSB CFP®, CFA® PL).
 * Inputs: bodyCode, array of ledger entries, cycleYear, optional referenceDateIso.
 * Outputs: CeCycleProgressResult with totals, shortfalls, percentage & compliance status.
 * Edge cases: Clamps negative hours to 0; handles empty ledgers cleanly.
 */
export function evaluateCeCycleProgress(
	bodyCode: CeBodyCode,
	ledgerEntries: CeLedgerEntryForCalc[],
	cycleYear: number,
	referenceDateIso?: string,
): CeCycleProgressResult {
	const calcTs = referenceDateIso ?? new Date().toISOString();
	const framework = CE_REGULATORY_FRAMEWORKS[bodyCode];
	const relevant = ledgerEntries.filter(
		(e) => e.bodyCode.toUpperCase() === bodyCode && e.cycleYear === cycleYear,
	);

	let totalHoursEarned = 0;
	let ethicsHoursEarned = 0;
	let structuredHoursEarned = 0;

	for (const entry of relevant) {
		const hrs = Math.max(0, Number(entry.ceHours) || 0);
		totalHoursEarned += hrs;
		if (entry.category.toLowerCase() === "ethics") {
			ethicsHoursEarned += hrs;
		}
		if (
			entry.verificationSource === "fintekpro_ce" ||
			entry.verificationSource === "nism_xapi" ||
			entry.verificationSource === "digilocker"
		) {
			structuredHoursEarned += hrs;
		}
	}

	totalHoursEarned = Math.round(totalHoursEarned * 100) / 100;
	ethicsHoursEarned = Math.round(ethicsHoursEarned * 100) / 100;
	structuredHoursEarned = Math.round(structuredHoursEarned * 100) / 100;

	const targetTotalHours = framework.annualTargetHours;
	const targetEthicsHours = framework.ethicsTargetHours;
	const remainingTotalHours = Math.max(0, Math.round((targetTotalHours - totalHoursEarned) * 100) / 100);
	const remainingEthicsHours = Math.max(0, Math.round((targetEthicsHours - ethicsHoursEarned) * 100) / 100);

	const totalRatio = targetTotalHours > 0 ? Math.min(1, totalHoursEarned / targetTotalHours) : 1;
	const completionPct = Math.round(totalRatio * 100);

	const refDate = new Date(calcTs);
	const currentYear = refDate.getUTCFullYear();
	const monthProgress =
		currentYear > cycleYear ? 1 : currentYear < cycleYear ? 0 : (refDate.getUTCMonth() + 1) / 12;

	let complianceStatus: CeComplianceStatus;
	if (remainingTotalHours === 0 && remainingEthicsHours === 0) {
		complianceStatus = "compliant";
	} else if (currentYear > cycleYear) {
		complianceStatus = "deficient";
	} else if (remainingTotalHours === 0 && remainingEthicsHours > 0) {
		// Met total hours but still missing mandatory ethics quota
		complianceStatus = monthProgress >= 0.75 ? "at_risk" : "on_track";
	} else if (totalRatio >= monthProgress * 0.75) {
		complianceStatus = "on_track";
	} else {
		complianceStatus = "at_risk";
	}

	return {
		bodyCode,
		frameworkName: framework.name,
		cycleYear,
		unitLabel: framework.unitLabel,
		targetTotalHours,
		targetEthicsHours,
		targetStructuredHours: framework.structuredTargetHours,
		totalHoursEarned,
		ethicsHoursEarned,
		structuredHoursEarned,
		remainingTotalHours,
		remainingEthicsHours,
		completionPct,
		complianceStatus,
		officialRuleNote: framework.officialRuleNote,
		recommendedTrackSlugs: framework.recommendedTrackSlugs,
		inputs: {
			bodyCode,
			cycleYear,
			entryCount: relevant.length,
			referenceMonthProgress: Math.round(monthProgress * 100) / 100,
		},
		formula:
			"compliant iff totalHoursEarned >= targetTotalHours AND ethicsHoursEarned >= targetEthicsHours",
		intermediate_steps: [
			`Matched ${relevant.length} credit entry(ies) for ${bodyCode} cycle ${cycleYear}`,
			`Earned ${totalHoursEarned}/${targetTotalHours} ${framework.unitLabel} (shortfall: ${remainingTotalHours})`,
			`Ethics quota: ${ethicsHoursEarned}/${targetEthicsHours} ${framework.unitLabel} (shortfall: ${remainingEthicsHours})`,
			`Resolved compliance status: '${complianceStatus}'`,
		],
		engine_version: ACADEMY_CE_ENGINE_VERSION,
		calculation_timestamp: calcTs,
	};
}

export interface CeTranscriptCsvRow {
	earnedAt: string;
	bodyCode: string;
	cycleYear: number;
	moduleTitle: string;
	category: string;
	ceHours: number;
	seatTimeMinutes: number;
	circularReference?: string | null;
	verificationSource: string;
	certificateId?: string | null;
}

/**
 * Escapes a single CSV field and neutralizes spreadsheet formula injection (=, +, -, @, \t, \r).
 *
 * Purpose: Prevent CSV injection when exported transcripts are opened in Excel or Google Sheets.
 * Inputs: Raw field value.
 * Outputs: Safely quoted RFC-4180 CSV cell string.
 * Edge cases: Converts null/undefined to empty quoted cell.
 */
function escapeCsvCell(value: string | number | null | undefined): string {
	let str = value === null || value === undefined ? "" : String(value);
	if (/^[=+\-@\t\r]/.test(str)) {
		str = `'${str}`;
	}
	return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Formats Continuing Education ledger rows into an RFC-4180 compliant CSV transcript.
 *
 * Purpose: 1-click export for ICAI, FPSB, CFA Institute & SEBI/AMFI audit self-declaration portals.
 * Inputs: Array of CeTranscriptCsvRow.
 * Outputs: UTF-8 CSV string with header row.
 * Edge cases: Safe on empty row array (returns header only).
 */
export function formatCeTranscriptCsv(rows: CeTranscriptCsvRow[]): string {
	const header = [
		"Earned Date",
		"Body Code",
		"Cycle Year",
		"Module / Course Title",
		"Category",
		"CE Hours / Credits",
		"Seat Time (Min)",
		"Circular Reference",
		"Verification Source",
		"Certificate ID",
	]
		.map(escapeCsvCell)
		.join(",");

	const lines = rows.map((r) =>
		[
			r.earnedAt.slice(0, 10),
			r.bodyCode,
			r.cycleYear,
			r.moduleTitle,
			r.category,
			r.ceHours.toFixed(2),
			r.seatTimeMinutes,
			r.circularReference ?? "",
			r.verificationSource,
			r.certificateId ?? "",
		]
			.map(escapeCsvCell)
			.join(","),
	);

	return [header, ...lines].join("\r\n");
}

// =========================================================================
// Anti-Skipping Verified CE Seat-Time Engine (Deterministic)
// =========================================================================

export const CE_MIN_HEARTBEAT_INTERVAL_SEC = 45;

export interface SeatTimeHeartbeatInput {
	previousVerifiedMinutes: number;
	requiredMinutes: number;
	lastHeartbeatAtIso?: string | null;
	currentTimestampIso?: string;
	tabVisible: boolean;
	attentionChallengePassed?: boolean;
}

export interface SeatTimeHeartbeatEvaluation {
	accepted: boolean;
	reason: "OK" | "TAB_NOT_VISIBLE" | "HEARTBEAT_TOO_FREQUENT";
	deltaMinutes: number;
	newVerifiedMinutes: number;
	requiredMinutes: number;
	seatTimePct: number;
	isCompleted: boolean;
	retryAfterSec: number;
	inputs: Record<string, unknown>;
	formula: string;
	intermediate_steps: string[];
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Deterministically evaluates a CE seat-time heartbeat for anti-skipping compliance.
 *
 * Purpose: Prevent rapid replay or background-tab farming when accruing verified CE study minutes.
 * Inputs: previousVerifiedMinutes, requiredMinutes, lastHeartbeatAtIso, currentTimestampIso, tabVisible, attentionChallengePassed.
 * Outputs: SeatTimeHeartbeatEvaluation with accepted flag, deltaMinutes (0 or 1), newVerifiedMinutes, seatTimePct, isCompleted.
 * Edge cases: Clamps negative previous minutes to 0 and guards against zero requiredMinutes.
 */
export function evaluateSeatTimeHeartbeat(
	params: SeatTimeHeartbeatInput,
): SeatTimeHeartbeatEvaluation {
	const calcTs = params.currentTimestampIso ?? new Date().toISOString();
	const prev = Math.max(0, Math.floor(params.previousVerifiedMinutes || 0));
	const reqMin = Math.max(1, Math.floor(params.requiredMinutes || 1));

	const baseInputs: Record<string, unknown> = {
		previousVerifiedMinutes: prev,
		requiredMinutes: reqMin,
		lastHeartbeatAtIso: params.lastHeartbeatAtIso ?? null,
		tabVisible: params.tabVisible,
		attentionChallengePassed: Boolean(params.attentionChallengePassed),
	};

	if (!params.tabVisible) {
		const seatTimePct = Math.min(100, Math.round((prev / reqMin) * 100));
		return {
			accepted: false,
			reason: "TAB_NOT_VISIBLE",
			deltaMinutes: 0,
			newVerifiedMinutes: prev,
			requiredMinutes: reqMin,
			seatTimePct,
			isCompleted: prev >= reqMin,
			retryAfterSec: 60,
			inputs: baseInputs,
			formula: "accepted = tabVisible AND (elapsedSec >= 45 OR firstHeartbeat)",
			intermediate_steps: [
				"Browser tab is hidden/inactive -> heartbeat rejected (0 minutes credited).",
				`Verified minutes unchanged at ${prev}/${reqMin} (${seatTimePct}%).`,
			],
			engine_version: ACADEMY_CE_ENGINE_VERSION,
			calculation_timestamp: calcTs,
		};
	}

	if (params.lastHeartbeatAtIso) {
		const lastMs = new Date(params.lastHeartbeatAtIso).getTime();
		const nowMs = new Date(calcTs).getTime();
		if (Number.isFinite(lastMs) && Number.isFinite(nowMs)) {
			const elapsedSec = (nowMs - lastMs) / 1000;
			if (elapsedSec < CE_MIN_HEARTBEAT_INTERVAL_SEC) {
				const retryAfterSec = Math.max(1, Math.ceil(CE_MIN_HEARTBEAT_INTERVAL_SEC - elapsedSec));
				const seatTimePct = Math.min(100, Math.round((prev / reqMin) * 100));
				return {
					accepted: false,
					reason: "HEARTBEAT_TOO_FREQUENT",
					deltaMinutes: 0,
					newVerifiedMinutes: prev,
					requiredMinutes: reqMin,
					seatTimePct,
					isCompleted: prev >= reqMin,
					retryAfterSec,
					inputs: { ...baseInputs, elapsedSec: Math.round(elapsedSec * 100) / 100 },
					formula: "accepted = tabVisible AND (elapsedSec >= 45 OR firstHeartbeat)",
					intermediate_steps: [
						`Elapsed ${Math.round(elapsedSec)}s < minimum ${CE_MIN_HEARTBEAT_INTERVAL_SEC}s interval.`,
						`Heartbeat rejected; retry after ${retryAfterSec}s.`,
					],
					engine_version: ACADEMY_CE_ENGINE_VERSION,
					calculation_timestamp: calcTs,
				};
			}
		}
	}

	const newVerifiedMinutes = prev + 1;
	const seatTimePct = Math.min(100, Math.round((newVerifiedMinutes / reqMin) * 100));
	const isCompleted = newVerifiedMinutes >= reqMin;

	return {
		accepted: true,
		reason: "OK",
		deltaMinutes: 1,
		newVerifiedMinutes,
		requiredMinutes: reqMin,
		seatTimePct,
		isCompleted,
		retryAfterSec: 0,
		inputs: baseInputs,
		formula: "newVerifiedMinutes = previousVerifiedMinutes + 1; seatTimePct = min(100, round(new/req * 100))",
		intermediate_steps: [
			"Active visible tab confirmed and minimum heartbeat interval satisfied.",
			`Credited +1 verified minute -> ${newVerifiedMinutes}/${reqMin} (${seatTimePct}%).`,
			`Completion status: ${String(isCompleted)}.`,
		],
		engine_version: ACADEMY_CE_ENGINE_VERSION,
		calculation_timestamp: calcTs,
	};
}

// =========================================================================
// B2B Firm Compliance Officer Audit Pack CSV Formatter
// =========================================================================

export interface FirmComplianceAuditCsvRow {
	orgCode: string;
	cycleYear: number;
	seatCode: string;
	learnerName: string;
	learnerEmail: string;
	seatStatus: string;
	ceHoursEarned: number;
	ethicsHoursEarned: number;
	mandatoryCompleted: number;
	mandatoryAssigned: number;
	mandatoryOverdue: number;
	expiringCredentialsCount: number;
	earliestExpiryDate: string | null;
	complianceStatus: string;
}

/**
 * Formats B2B firm compliance matrix rows into an RFC-4180 CSV inspection pack.
 *
 * Purpose: 1-click audit export for SEBI, AMFI, IRDAI & Principal Officer reviews.
 * Inputs: Array of FirmComplianceAuditCsvRow.
 * Outputs: Safely escaped UTF-8 CSV string (formula-injection neutralized).
 * Edge cases: Returns header row cleanly on empty cohort.
 */
export function formatFirmComplianceAuditCsv(rows: FirmComplianceAuditCsvRow[]): string {
	const header = [
		"Org Code",
		"Cycle Year",
		"Seat Code",
		"Learner Name",
		"Learner Email",
		"Seat Status",
		"CE Hours Earned",
		"Ethics Hours Earned",
		"Mandatory Completed",
		"Mandatory Assigned",
		"Mandatory Overdue",
		"Expiring Credentials (<=90d)",
		"Earliest Expiry",
		"Compliance Status",
	]
		.map(escapeCsvCell)
		.join(",");

	const lines = rows.map((r) =>
		[
			r.orgCode,
			r.cycleYear,
			r.seatCode,
			r.learnerName,
			r.learnerEmail,
			r.seatStatus,
			r.ceHoursEarned.toFixed(2),
			r.ethicsHoursEarned.toFixed(2),
			r.mandatoryCompleted,
			r.mandatoryAssigned,
			r.mandatoryOverdue,
			r.expiringCredentialsCount,
			r.earliestExpiryDate ?? "",
			r.complianceStatus,
		]
			.map(escapeCsvCell)
			.join(","),
	);

	return [header, ...lines].join("\r\n");
}
