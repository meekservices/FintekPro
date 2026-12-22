/**
 * Canonical Shared CA Firm Governance, ISQM 1 / SQC 1 & Peer Review Engine
 *
 * Pure, deterministic, browser-safe TypeScript module (zero Node/DB imports)
 * shared by server (`ca-firm-governance-service.ts`) and client
 * (`ca-firm-governance-panel.tsx`).
 *
 * Covers:
 * - Multi-seat firm RBAC capability matrix (6 institutional roles)
 * - Maker-Checker & EQCR segregation-of-duties state machine
 * - ICAI UDIN 18-char validation, 15-day generation & 60-day revocation SLAs
 * - ISQM 1 / SQC 1 client acceptance & continuance risk scoring
 * - 8-year WORM retention calculation (Companies Act § 128 / SQC 1)
 * - Time, WIP & SAC 998221 GST billing summary
 * - 5-pillar ICAI Peer Review readiness scoring (0–100)
 */

export const CA_GOVERNANCE_ENGINE_VERSION = "CA_GOV_ISQM1_V1.0";

export type FirmSeatRoleKey =
	| "MANAGING_PARTNER"
	| "ENGAGEMENT_PARTNER"
	| "MANAGER"
	| "SENIOR"
	| "ARTICLE_CLERK"
	| "EXTERNAL_REVIEWER";

export interface SeatCapabilities {
	label: string;
	canPrepare: boolean;
	canReview: boolean;
	canPartnerApprove: boolean;
	canPerformEqcr: boolean;
	canIssueUdin: boolean;
	canManageSeats: boolean;
	canLockWorm: boolean;
	canBillClients: boolean;
}

export const FIRM_SEAT_CAPABILITIES: Record<FirmSeatRoleKey, SeatCapabilities> =
	{
		MANAGING_PARTNER: {
			label: "Managing Partner",
			canPrepare: true,
			canReview: true,
			canPartnerApprove: true,
			canPerformEqcr: true,
			canIssueUdin: true,
			canManageSeats: true,
			canLockWorm: true,
			canBillClients: true,
		},
		ENGAGEMENT_PARTNER: {
			label: "Engagement Partner",
			canPrepare: true,
			canReview: true,
			canPartnerApprove: true,
			canPerformEqcr: true,
			canIssueUdin: true,
			canManageSeats: false,
			canLockWorm: true,
			canBillClients: true,
		},
		MANAGER: {
			label: "Manager (CA)",
			canPrepare: true,
			canReview: true,
			canPartnerApprove: false,
			canPerformEqcr: false,
			canIssueUdin: false,
			canManageSeats: false,
			canLockWorm: true,
			canBillClients: false,
		},
		SENIOR: {
			label: "Senior Associate",
			canPrepare: true,
			canReview: true,
			canPartnerApprove: false,
			canPerformEqcr: false,
			canIssueUdin: false,
			canManageSeats: false,
			canLockWorm: false,
			canBillClients: false,
		},
		ARTICLE_CLERK: {
			label: "Article Clerk / Trainee",
			canPrepare: true,
			canReview: false,
			canPartnerApprove: false,
			canPerformEqcr: false,
			canIssueUdin: false,
			canManageSeats: false,
			canLockWorm: false,
			canBillClients: false,
		},
		EXTERNAL_REVIEWER: {
			label: "External EQCR / Peer Reviewer",
			canPrepare: false,
			canReview: true,
			canPartnerApprove: false,
			canPerformEqcr: true,
			canIssueUdin: false,
			canManageSeats: false,
			canLockWorm: false,
			canBillClients: false,
		},
	};

export type SignoffStage =
	| "DRAFT"
	| "PREPARED"
	| "REVIEWED"
	| "EQCR_PENDING"
	| "PARTNER_APPROVED"
	| "REJECTED";

export interface SignoffTransitionInput {
	currentStatus: SignoffStage;
	targetAction:
		| "PREPARE"
		| "REVIEW"
		| "COMPLETE_EQCR"
		| "PARTNER_APPROVE"
		| "REJECT";
	actorId: string;
	actorRole: FirmSeatRoleKey;
	preparerMemberId?: string | null;
	reviewerMemberId?: string | null;
	eqcrRequired: boolean;
	eqcrCompletedAt?: string | Date | null;
	allowSoloOverride?: boolean;
}

export interface SignoffTransitionResult {
	allowed: boolean;
	nextStatus: SignoffStage;
	requiresEqcrGate: boolean;
	error?: string;
}

/**
 * Validates a Maker-Checker / EQCR sign-off stage transition enforcing segregation of duties.
 */
export function validateSignoffTransition(
	input: SignoffTransitionInput,
): SignoffTransitionResult {
	const caps = FIRM_SEAT_CAPABILITIES[input.actorRole];
	if (!caps) {
		return {
			allowed: false,
			nextStatus: input.currentStatus,
			requiresEqcrGate: input.eqcrRequired && !input.eqcrCompletedAt,
			error: `Unknown seat role: ${input.actorRole}`,
		};
	}

	if (input.targetAction === "REJECT") {
		if (!caps.canReview && !caps.canPerformEqcr && !caps.canPartnerApprove) {
			return {
				allowed: false,
				nextStatus: input.currentStatus,
				requiresEqcrGate: input.eqcrRequired && !input.eqcrCompletedAt,
				error: "Only reviewers, EQCR reviewers, or partners can reject an engagement sign-off.",
			};
		}
		return {
			allowed: true,
			nextStatus: "REJECTED",
			requiresEqcrGate: input.eqcrRequired && !input.eqcrCompletedAt,
		};
	}

	if (input.targetAction === "PREPARE") {
		if (!caps.canPrepare) {
			return {
				allowed: false,
				nextStatus: input.currentStatus,
				requiresEqcrGate: input.eqcrRequired && !input.eqcrCompletedAt,
				error: `${caps.label} cannot prepare workpapers.`,
			};
		}
		if (
			input.currentStatus !== "DRAFT" &&
			input.currentStatus !== "REJECTED"
		) {
			return {
				allowed: false,
				nextStatus: input.currentStatus,
				requiresEqcrGate: input.eqcrRequired && !input.eqcrCompletedAt,
				error: `Cannot mark PREPARED from status ${input.currentStatus}.`,
			};
		}
		return {
			allowed: true,
			nextStatus: "PREPARED",
			requiresEqcrGate: input.eqcrRequired && !input.eqcrCompletedAt,
		};
	}

	if (input.targetAction === "REVIEW") {
		if (!caps.canReview) {
			return {
				allowed: false,
				nextStatus: input.currentStatus,
				requiresEqcrGate: input.eqcrRequired && !input.eqcrCompletedAt,
				error: `${caps.label} is not authorized to perform Manager/Senior review.`,
			};
		}
		if (input.currentStatus !== "PREPARED") {
			return {
				allowed: false,
				nextStatus: input.currentStatus,
				requiresEqcrGate: input.eqcrRequired && !input.eqcrCompletedAt,
				error: "Engagement must be in PREPARED state before review.",
			};
		}
		if (
			!input.allowSoloOverride &&
			input.preparerMemberId &&
			input.actorId === input.preparerMemberId
		) {
			return {
				allowed: false,
				nextStatus: input.currentStatus,
				requiresEqcrGate: input.eqcrRequired && !input.eqcrCompletedAt,
				error:
					"Segregation of duties violation: Preparer cannot review their own workpaper.",
			};
		}
		const needsEqcr = input.eqcrRequired && !input.eqcrCompletedAt;
		return {
			allowed: true,
			nextStatus: needsEqcr ? "EQCR_PENDING" : "REVIEWED",
			requiresEqcrGate: needsEqcr,
		};
	}

	if (input.targetAction === "COMPLETE_EQCR") {
		if (!caps.canPerformEqcr) {
			return {
				allowed: false,
				nextStatus: input.currentStatus,
				requiresEqcrGate: true,
				error: `${caps.label} is not authorized to perform EQCR sign-off.`,
			};
		}
		if (
			input.currentStatus !== "EQCR_PENDING" &&
			input.currentStatus !== "REVIEWED"
		) {
			return {
				allowed: false,
				nextStatus: input.currentStatus,
				requiresEqcrGate: true,
				error: "EQCR can only be completed after Manager/Senior review.",
			};
		}
		if (
			!input.allowSoloOverride &&
			((input.preparerMemberId && input.actorId === input.preparerMemberId) ||
				(input.reviewerMemberId && input.actorId === input.reviewerMemberId))
		) {
			return {
				allowed: false,
				nextStatus: input.currentStatus,
				requiresEqcrGate: true,
				error:
					"ISQM 1 / SQM 2 violation: EQCR reviewer must be independent of Preparer and Reviewer.",
			};
		}
		return {
			allowed: true,
			nextStatus: "REVIEWED",
			requiresEqcrGate: false,
		};
	}

	// PARTNER_APPROVE
	if (!caps.canPartnerApprove) {
		return {
			allowed: false,
			nextStatus: input.currentStatus,
			requiresEqcrGate: input.eqcrRequired && !input.eqcrCompletedAt,
			error: `${caps.label} cannot grant final Engagement Partner approval.`,
		};
	}
	if (input.eqcrRequired && !input.eqcrCompletedAt) {
		return {
			allowed: false,
			nextStatus: input.currentStatus,
			requiresEqcrGate: true,
			error:
				"EQCR sign-off is mandatory for this engagement before Engagement Partner approval (ISQM 1 / SQM 2).",
		};
	}
	if (input.currentStatus !== "REVIEWED") {
		return {
			allowed: false,
			nextStatus: input.currentStatus,
			requiresEqcrGate: false,
			error: "Engagement must pass review before Engagement Partner approval.",
		};
	}
	return {
		allowed: true,
		nextStatus: "PARTNER_APPROVED",
		requiresEqcrGate: false,
	};
}

function parseIsoDayMs(isoDate: string): number {
	const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((isoDate || "").trim());
	if (!m) return NaN;
	return Date.UTC(
		Number.parseInt(m[1], 10),
		Number.parseInt(m[2], 10) - 1,
		Number.parseInt(m[3], 10),
	);
}

function formatUtcIsoDate(ms: number): string {
	const d = new Date(ms);
	const y = d.getUTCFullYear();
	const m = String(d.getUTCMonth() + 1).padStart(2, "0");
	const day = String(d.getUTCDate()).padStart(2, "0");
	return `${y}-${m}-${day}`;
}

export interface UdinSlaResult {
	isValid: boolean;
	udin: string;
	yearPart?: string;
	membershipPart?: string;
	generationLagDays: number;
	lateGenerationFlag: boolean;
	revocationDeadlineDate: string;
	daysLeftToRevoke: number;
	canRevoke: boolean;
	error?: string;
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Validates an ICAI 18-character UDIN and evaluates the 15-day generation
 * and 60-day revocation SLA rules.
 */
export function evaluateUdinSla(input: {
	udin: string;
	expectedMembership?: string;
	documentDate: string;
	udinGeneratedDate: string;
	referenceDate?: Date;
}): UdinSlaResult {
	const clean = (input.udin || "").trim().toUpperCase();
	const timestamp = new Date().toISOString();
	const docMs = parseIsoDayMs(input.documentDate);
	const genMs = parseIsoDayMs(input.udinGeneratedDate);
	const ref = input.referenceDate || new Date();
	const refMs = Date.UTC(
		ref.getUTCFullYear(),
		ref.getUTCMonth(),
		ref.getUTCDate(),
	);

	const msPerDay = 86_400_000;
	const generationLagDays =
		!Number.isNaN(docMs) && !Number.isNaN(genMs)
			? Math.round((genMs - docMs) / msPerDay)
			: 0;
	const lateGenerationFlag = generationLagDays > 15;
	const revokeDeadlineMs = !Number.isNaN(genMs)
		? genMs + 60 * msPerDay
		: refMs + 60 * msPerDay;
	const revocationDeadlineDate = formatUtcIsoDate(revokeDeadlineMs);
	const daysLeftToRevoke = Math.round((revokeDeadlineMs - refMs) / msPerDay);
	const canRevoke = daysLeftToRevoke >= 0;

	if (!/^\d{2}\d{6}[A-Z0-9]{10}$/.test(clean)) {
		return {
			isValid: false,
			udin: clean,
			generationLagDays,
			lateGenerationFlag,
			revocationDeadlineDate,
			daysLeftToRevoke,
			canRevoke,
			error:
				"UDIN must be 18 alphanumeric chars: 2-digit year + 6-digit ICAI membership + 10 alphanumeric chars.",
			engine_version: CA_GOVERNANCE_ENGINE_VERSION,
			calculation_timestamp: timestamp,
		};
	}

	const yearPart = clean.slice(0, 2);
	const membershipPart = clean.slice(2, 8);
	if (
		input.expectedMembership &&
		membershipPart !== input.expectedMembership.trim().padStart(6, "0")
	) {
		return {
			isValid: false,
			udin: clean,
			yearPart,
			membershipPart,
			generationLagDays,
			lateGenerationFlag,
			revocationDeadlineDate,
			daysLeftToRevoke,
			canRevoke,
			error: `UDIN membership (${membershipPart}) does not match expected ICAI membership (${input.expectedMembership}).`,
			engine_version: CA_GOVERNANCE_ENGINE_VERSION,
			calculation_timestamp: timestamp,
		};
	}

	return {
		isValid: true,
		udin: clean,
		yearPart,
		membershipPart,
		generationLagDays,
		lateGenerationFlag,
		revocationDeadlineDate,
		daysLeftToRevoke,
		canRevoke,
		engine_version: CA_GOVERNANCE_ENGINE_VERSION,
		calculation_timestamp: timestamp,
	};
}

export interface ClientAcceptanceRiskInput {
	isListedEntity: boolean;
	hasCrossBorderFema: boolean;
	hasPriorTaxLitigation: boolean;
	isHighRiskSector: boolean;
	feeDependencePercent: number;
	kycAndPanVerified: boolean;
}

export interface ClientAcceptanceRiskResult {
	riskScore: number;
	riskRating: "LOW" | "MEDIUM" | "HIGH" | "PROHIBITED";
	eqcrTriggered: boolean;
	mandatorySafeguards: string[];
	engine_version: string;
	calculation_timestamp: string;
	inputs_used: ClientAcceptanceRiskInput;
	formula_applied: string;
}

/**
 * Deterministic ISQM 1 / SQC 1 Client Acceptance & Continuance Risk Scorer.
 */
export function scoreClientAcceptanceRisk(
	input: ClientAcceptanceRiskInput,
): ClientAcceptanceRiskResult {
	let raw = 0;
	const safeguards: string[] = [];

	if (input.isListedEntity) {
		raw += 30;
		safeguards.push(
			"Listed entity: Mandatory EQCR partner appointment under SQC 1 / SQM 2.",
		);
	}
	if (input.hasCrossBorderFema) {
		raw += 20;
		safeguards.push(
			"Cross-border / FEMA exposure: Require Form 15CB/TRC/MLI PPT & Schedule FA checklist.",
		);
	}
	if (input.hasPriorTaxLitigation) {
		raw += 20;
		safeguards.push(
			"Prior tax litigation: Obtain previous 3 AY assessment orders & contingent liability memo.",
		);
	}
	if (input.isHighRiskSector) {
		raw += 15;
		safeguards.push(
			"High-risk / regulated sector: Perform enhanced AML/beneficial ownership screening.",
		);
	}
	if (input.feeDependencePercent > 15) {
		raw += 20;
		safeguards.push(
			"Fee dependence > 15%: Apply ICAI Code of Ethics independence safeguard & external review.",
		);
	}
	if (!input.kycAndPanVerified) {
		raw += 25;
		safeguards.push(
			"Unverified KYC/PAN: Block engagement commencement until PAN/Aadhaar/entity KYC clears.",
		);
	}

	const riskScore = Math.min(100, Math.max(0, raw));
	const riskRating: ClientAcceptanceRiskResult["riskRating"] =
		riskScore >= 85
			? "PROHIBITED"
			: riskScore >= 60
				? "HIGH"
				: riskScore >= 30
					? "MEDIUM"
					: "LOW";
	const eqcrTriggered = input.isListedEntity || riskScore >= 60;

	if (safeguards.length === 0) {
		safeguards.push(
			"Standard SA 210 engagement letter and annual independence confirmation.",
		);
	}

	return {
		riskScore,
		riskRating,
		eqcrTriggered,
		mandatorySafeguards: safeguards,
		engine_version: CA_GOVERNANCE_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
		inputs_used: input,
		formula_applied:
			"min(100, Listed*30 + CrossBorder*20 + Litigation*20 + HighRiskSector*15 + (FeeDep>15%)*20 + UnverifiedKYC*25)",
	};
}

/**
 * Computes mandatory 8-year WORM retention end date (Companies Act § 128 & ICAI SQC 1).
 * e.g. "2026-27" -> "2035-03-31"
 */
export function computeWormRetentionDate(financialYear: string): string {
	const m = /^(\d{4})/.exec((financialYear || "").trim());
	if (!m) {
		const fallbackYear = new Date().getUTCFullYear() + 8;
		return `${fallbackYear}-03-31`;
	}
	const startYear = Number.parseInt(m[1], 10);
	const fyEndYear = startYear + 1;
	return `${fyEndYear + 8}-03-31`;
}

export interface WipEntryLike {
	durationMinutes: number;
	billable: boolean;
	billableAmountInr: number | string;
	billedStatus: "WIP" | "BILLED" | "WRITTEN_OFF" | string;
}

export interface WipSummaryResult {
	totalHours: number;
	billableHours: number;
	nonBillableHours: number;
	wipAmountInr: number;
	billedAmountInr: number;
	writtenOffAmountInr: number;
	realizationPercent: number;
	sacCode: string;
	gstRatePercent: number;
	isInterstate: boolean;
	wipCgstInr: number;
	wipSgstInr: number;
	wipIgstInr: number;
	wipTotalWithGstInr: number;
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Aggregates time, WIP, realization %, and SAC 998221 (18% GST) proforma billing totals.
 */
export function computeEngagementWipSummary(
	entries: WipEntryLike[],
	options?: { supplierStateCode?: string; clientStateCode?: string },
): WipSummaryResult {
	let totalMins = 0;
	let billableMins = 0;
	let wipAmount = 0;
	let billedAmount = 0;
	let writtenOffAmount = 0;

	for (const e of entries) {
		const mins = Math.max(0, Number(e.durationMinutes || 0));
		const amt = Math.max(0, Number(e.billableAmountInr || 0));
		totalMins += mins;
		if (e.billable) {
			billableMins += mins;
			if (e.billedStatus === "BILLED") billedAmount += amt;
			else if (e.billedStatus === "WRITTEN_OFF") writtenOffAmount += amt;
			else wipAmount += amt;
		}
	}

	const totalBillableValue = wipAmount + billedAmount + writtenOffAmount;
	const realizationPercent =
		totalBillableValue > 0
			? Number(((billedAmount / (billedAmount + writtenOffAmount || 1)) * 100).toFixed(1))
			: 0;

	const supplier = options?.supplierStateCode || "27";
	const client = options?.clientStateCode || "27";
	const isInterstate = supplier !== client;
	const gstAmt = wipAmount * 0.18;
	const wipCgstInr = isInterstate ? 0 : Number((gstAmt / 2).toFixed(2));
	const wipSgstInr = isInterstate ? 0 : Number((gstAmt / 2).toFixed(2));
	const wipIgstInr = isInterstate ? Number(gstAmt.toFixed(2)) : 0;
	const wipTotalWithGstInr = Number((wipAmount + wipCgstInr + wipSgstInr + wipIgstInr).toFixed(2));

	return {
		totalHours: Number((totalMins / 60).toFixed(2)),
		billableHours: Number((billableMins / 60).toFixed(2)),
		nonBillableHours: Number(((totalMins - billableMins) / 60).toFixed(2)),
		wipAmountInr: Number(wipAmount.toFixed(2)),
		billedAmountInr: Number(billedAmount.toFixed(2)),
		writtenOffAmountInr: Number(writtenOffAmount.toFixed(2)),
		realizationPercent:
			billedAmount + writtenOffAmount > 0 ? realizationPercent : 100,
		sacCode: "998221",
		gstRatePercent: 18,
		isInterstate,
		wipCgstInr,
		wipSgstInr,
		wipIgstInr,
		wipTotalWithGstInr,
		engine_version: CA_GOVERNANCE_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}

export interface PeerReviewReadinessMetrics {
	totalEngagements: number;
	executedEngagementLetters: number;
	confirmedIndependenceDecls: number;
	partnerApprovedSignoffs: number;
	validUdins: number;
	lateUdins: number;
	wormLockedWorkpapers: number;
	totalWorkpapers: number;
}

export interface PeerReviewReadinessResult {
	score: number;
	grade:
		| "PEER_REVIEW_READY"
		| "MINOR_OBSERVATIONS"
		| "ACTION_REQUIRED"
		| "HIGH_RISK";
	pillars: Array<{
		key: string;
		label: string;
		score: number;
		maxScore: number;
		detail: string;
	}>;
	remediationActions: string[];
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Computes 5-pillar ICAI Peer Review & ISQM 1 Readiness Score (0–100).
 */
export function computePeerReviewReadiness(
	m: PeerReviewReadinessMetrics,
): PeerReviewReadinessResult {
	const engDenom = Math.max(1, m.totalEngagements);
	const sa210Score =
		m.totalEngagements === 0
			? 0
			: Math.min(20, Math.round((m.executedEngagementLetters / engDenom) * 20));
	const indepScore =
		m.totalEngagements === 0
			? 0
			: Math.min(
					20,
					Math.round((m.confirmedIndependenceDecls / engDenom) * 20),
				);
	const signoffScore =
		m.totalEngagements === 0
			? 0
			: Math.min(20, Math.round((m.partnerApprovedSignoffs / engDenom) * 20));

	let udinScore = 0;
	if (m.validUdins > 0) {
		const rawUdin = Math.min(20, Math.round((m.validUdins / engDenom) * 20));
		udinScore = Math.max(0, rawUdin - m.lateUdins * 5);
	}

	const wpDenom = Math.max(1, m.totalWorkpapers);
	const wormScore =
		m.totalWorkpapers === 0
			? 0
			: Math.min(20, Math.round((m.wormLockedWorkpapers / wpDenom) * 20));

	const score = sa210Score + indepScore + signoffScore + udinScore + wormScore;
	const grade: PeerReviewReadinessResult["grade"] =
		score >= 85
			? "PEER_REVIEW_READY"
			: score >= 65
				? "MINOR_OBSERVATIONS"
				: score >= 40
					? "ACTION_REQUIRED"
					: "HIGH_RISK";

	const remediationActions: string[] = [];
	if (sa210Score < 20)
		remediationActions.push(
			"Execute SA 210 Engagement Letters for all active engagements.",
		);
	if (indepScore < 20)
		remediationActions.push(
			"Collect annual Independence & Conflict-of-Interest Declarations.",
		);
	if (signoffScore < 20)
		remediationActions.push(
			"Complete Maker-Checker / EQCR / Engagement Partner sign-offs.",
		);
	if (m.lateUdins > 0)
		remediationActions.push(
			`Investigate ${m.lateUdins} late UDIN(s) generated after the 15-day ICAI window.`,
		);
	if (udinScore === 0)
		remediationActions.push(
			"Register valid ICAI UDINs for all attested certificates and audit reports.",
		);
	if (wormScore < 20)
		remediationActions.push(
			"Apply 8-year WORM lock to finalized working papers in the vault.",
		);

	return {
		score,
		grade,
		pillars: [
			{
				key: "sa210",
				label: "SA 210 Engagement Letters",
				score: sa210Score,
				maxScore: 20,
				detail: `${m.executedEngagementLetters}/${m.totalEngagements} executed`,
			},
			{
				key: "independence",
				label: "Independence Declarations",
				score: indepScore,
				maxScore: 20,
				detail: `${m.confirmedIndependenceDecls}/${m.totalEngagements} confirmed`,
			},
			{
				key: "maker_checker",
				label: "Maker-Checker & Partner Sign-Off",
				score: signoffScore,
				maxScore: 20,
				detail: `${m.partnerApprovedSignoffs}/${m.totalEngagements} partner approved`,
			},
			{
				key: "udin",
				label: "ICAI UDIN Register Compliance",
				score: udinScore,
				maxScore: 20,
				detail: `${m.validUdins} valid, ${m.lateUdins} late (>15d)`,
			},
			{
				key: "worm_archive",
				label: "8-Year WORM Working Papers",
				score: wormScore,
				maxScore: 20,
				detail: `${m.wormLockedWorkpapers}/${m.totalWorkpapers} WORM locked`,
			},
		],
		remediationActions,
		engine_version: CA_GOVERNANCE_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}
