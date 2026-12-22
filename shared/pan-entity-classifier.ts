/**
 * Shared deterministic Indian PAN entity classifier.
 *
 * Zero Node-only imports so both client and server can import `@shared/pan-entity-classifier`
 * to drive adaptive UI forms, ITR form eligibility, statutory regimes, consent policy,
 * and backend API routing directly from the 4th character of a PAN.
 */

export type PanBroadCategory = "INDIVIDUAL" | "HUF" | "NON_INDIVIDUAL";

export type PanWorkflowTrack = "INDIVIDUAL_HUF" | "COMPANY_COMPLIANCE";

export type PanConsentPolicy =
	| "DPDP_INDIVIDUAL_CONSENT"
	| "AUTHORIZED_SIGNATORY_DSC";

export type PanCompanyEntitySuggestion =
	| "LLP"
	| "PRIVATE_LIMITED"
	| "PUBLIC_LIMITED"
	| "OPC"
	| "PARTNERSHIP"
	| "PROPRIETORSHIP"
	| "TRUST"
	| "AOP_BOI";

export type PanApplicableRegime =
	| "INCOME_TAX"
	| "ADVANCE_TAX"
	| "TDS_TCS"
	| "GST"
	| "ROC_MCA"
	| "PROFESSIONAL_TAX"
	| "UDYAM_MSME"
	| "EPF_ESIC";

export interface PanEntityRule {
	code: string;
	entityLabel: string;
	shortLabel: string;
	broadCategory: PanBroadCategory;
	workflowTrack: PanWorkflowTrack;
	isIndividualOrHuf: boolean;
	redirectToCompanyPortal: boolean;
	eligibleItrForms: string[];
	defaultItrForm: string;
	suggestedCompanyEntityTypes: PanCompanyEntitySuggestion[];
	defaultCompanyEntityType: PanCompanyEntitySuggestion | null;
	applicableRegimes: PanApplicableRegime[];
	consentPolicy: PanConsentPolicy;
	requiresCinOrLlpin: boolean;
}

export interface PanEntityClassification {
	valid: boolean;
	formatComplete: boolean;
	partialDetected: boolean;
	normalizedPan: string;
	maskedPan: string;
	entityCode: string;
	entityLabel: string;
	shortLabel: string;
	broadCategory: PanBroadCategory | null;
	workflowTrack: PanWorkflowTrack | null;
	taxpayerCategory?: "INDIVIDUAL" | "HUF";
	isIndividualOrHuf: boolean;
	redirectToCompanyPortal: boolean;
	eligibleItrForms: string[];
	defaultItrForm: string | null;
	suggestedCompanyEntityTypes: PanCompanyEntitySuggestion[];
	defaultCompanyEntityType: PanCompanyEntitySuggestion | null;
	applicableRegimes: PanApplicableRegime[];
	consentPolicy: PanConsentPolicy | null;
	requiresCinOrLlpin: boolean;
	errorCode?: "INVALID_PAN_FORMAT" | "UNKNOWN_ENTITY_CODE";
	message: string;
	engine_version: string;
	calculation_timestamp: string;
}

const PAN_FORMAT_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const CLASSIFIER_VERSION = "PAN_CLASSIFIER_V1.0";

/**
 * Complete Income Tax Department 4th-character PAN entity type matrix.
 */
export const PAN_ENTITY_CLASSIFICATION_MAP: Record<string, PanEntityRule> = {
	P: {
		code: "P",
		entityLabel: "Individual",
		shortLabel: "IND",
		broadCategory: "INDIVIDUAL",
		workflowTrack: "INDIVIDUAL_HUF",
		isIndividualOrHuf: true,
		redirectToCompanyPortal: false,
		eligibleItrForms: ["ITR-1", "ITR-2", "ITR-3", "ITR-4"],
		defaultItrForm: "ITR-1",
		suggestedCompanyEntityTypes: ["PROPRIETORSHIP"],
		defaultCompanyEntityType: "PROPRIETORSHIP",
		applicableRegimes: ["INCOME_TAX", "ADVANCE_TAX"],
		consentPolicy: "DPDP_INDIVIDUAL_CONSENT",
		requiresCinOrLlpin: false,
	},
	H: {
		code: "H",
		entityLabel: "Hindu Undivided Family (HUF)",
		shortLabel: "HUF",
		broadCategory: "HUF",
		workflowTrack: "INDIVIDUAL_HUF",
		isIndividualOrHuf: true,
		redirectToCompanyPortal: false,
		eligibleItrForms: ["ITR-2", "ITR-3", "ITR-4"],
		defaultItrForm: "ITR-2",
		suggestedCompanyEntityTypes: [],
		defaultCompanyEntityType: null,
		applicableRegimes: ["INCOME_TAX", "ADVANCE_TAX"],
		consentPolicy: "DPDP_INDIVIDUAL_CONSENT",
		requiresCinOrLlpin: false,
	},
	C: {
		code: "C",
		entityLabel: "Company",
		shortLabel: "COMPANY",
		broadCategory: "NON_INDIVIDUAL",
		workflowTrack: "COMPANY_COMPLIANCE",
		isIndividualOrHuf: false,
		redirectToCompanyPortal: true,
		eligibleItrForms: ["ITR-6"],
		defaultItrForm: "ITR-6",
		suggestedCompanyEntityTypes: ["PRIVATE_LIMITED", "PUBLIC_LIMITED", "OPC"],
		defaultCompanyEntityType: "PRIVATE_LIMITED",
		applicableRegimes: [
			"INCOME_TAX",
			"TDS_TCS",
			"GST",
			"ROC_MCA",
			"PROFESSIONAL_TAX",
			"EPF_ESIC",
		],
		consentPolicy: "AUTHORIZED_SIGNATORY_DSC",
		requiresCinOrLlpin: true,
	},
	F: {
		code: "F",
		entityLabel: "Partnership Firm / LLP",
		shortLabel: "FIRM/LLP",
		broadCategory: "NON_INDIVIDUAL",
		workflowTrack: "COMPANY_COMPLIANCE",
		isIndividualOrHuf: false,
		redirectToCompanyPortal: true,
		eligibleItrForms: ["ITR-5"],
		defaultItrForm: "ITR-5",
		suggestedCompanyEntityTypes: ["LLP", "PARTNERSHIP"],
		defaultCompanyEntityType: "LLP",
		applicableRegimes: [
			"INCOME_TAX",
			"TDS_TCS",
			"GST",
			"ROC_MCA",
			"PROFESSIONAL_TAX",
			"UDYAM_MSME",
		],
		consentPolicy: "AUTHORIZED_SIGNATORY_DSC",
		requiresCinOrLlpin: false,
	},
	T: {
		code: "T",
		entityLabel: "Trust",
		shortLabel: "TRUST",
		broadCategory: "NON_INDIVIDUAL",
		workflowTrack: "COMPANY_COMPLIANCE",
		isIndividualOrHuf: false,
		redirectToCompanyPortal: true,
		eligibleItrForms: ["ITR-7"],
		defaultItrForm: "ITR-7",
		suggestedCompanyEntityTypes: ["TRUST"],
		defaultCompanyEntityType: "TRUST",
		applicableRegimes: ["INCOME_TAX", "TDS_TCS"],
		consentPolicy: "AUTHORIZED_SIGNATORY_DSC",
		requiresCinOrLlpin: false,
	},
	A: {
		code: "A",
		entityLabel: "Association of Persons (AOP)",
		shortLabel: "AOP",
		broadCategory: "NON_INDIVIDUAL",
		workflowTrack: "COMPANY_COMPLIANCE",
		isIndividualOrHuf: false,
		redirectToCompanyPortal: true,
		eligibleItrForms: ["ITR-5", "ITR-7"],
		defaultItrForm: "ITR-5",
		suggestedCompanyEntityTypes: ["AOP_BOI"],
		defaultCompanyEntityType: "AOP_BOI",
		applicableRegimes: ["INCOME_TAX", "TDS_TCS", "GST"],
		consentPolicy: "AUTHORIZED_SIGNATORY_DSC",
		requiresCinOrLlpin: false,
	},
	B: {
		code: "B",
		entityLabel: "Body of Individuals (BOI)",
		shortLabel: "BOI",
		broadCategory: "NON_INDIVIDUAL",
		workflowTrack: "COMPANY_COMPLIANCE",
		isIndividualOrHuf: false,
		redirectToCompanyPortal: true,
		eligibleItrForms: ["ITR-5", "ITR-7"],
		defaultItrForm: "ITR-5",
		suggestedCompanyEntityTypes: ["AOP_BOI"],
		defaultCompanyEntityType: "AOP_BOI",
		applicableRegimes: ["INCOME_TAX", "TDS_TCS", "GST"],
		consentPolicy: "AUTHORIZED_SIGNATORY_DSC",
		requiresCinOrLlpin: false,
	},
	L: {
		code: "L",
		entityLabel: "Local Authority",
		shortLabel: "LOCAL_AUTH",
		broadCategory: "NON_INDIVIDUAL",
		workflowTrack: "COMPANY_COMPLIANCE",
		isIndividualOrHuf: false,
		redirectToCompanyPortal: true,
		eligibleItrForms: ["ITR-5", "ITR-7"],
		defaultItrForm: "ITR-5",
		suggestedCompanyEntityTypes: ["AOP_BOI"],
		defaultCompanyEntityType: "AOP_BOI",
		applicableRegimes: ["INCOME_TAX", "TDS_TCS", "GST"],
		consentPolicy: "AUTHORIZED_SIGNATORY_DSC",
		requiresCinOrLlpin: false,
	},
	J: {
		code: "J",
		entityLabel: "Artificial Juridical Person",
		shortLabel: "AJP",
		broadCategory: "NON_INDIVIDUAL",
		workflowTrack: "COMPANY_COMPLIANCE",
		isIndividualOrHuf: false,
		redirectToCompanyPortal: true,
		eligibleItrForms: ["ITR-5", "ITR-7"],
		defaultItrForm: "ITR-5",
		suggestedCompanyEntityTypes: ["AOP_BOI"],
		defaultCompanyEntityType: "AOP_BOI",
		applicableRegimes: ["INCOME_TAX", "TDS_TCS", "GST"],
		consentPolicy: "AUTHORIZED_SIGNATORY_DSC",
		requiresCinOrLlpin: false,
	},
	G: {
		code: "G",
		entityLabel: "Government",
		shortLabel: "GOVT",
		broadCategory: "NON_INDIVIDUAL",
		workflowTrack: "COMPANY_COMPLIANCE",
		isIndividualOrHuf: false,
		redirectToCompanyPortal: true,
		eligibleItrForms: ["ITR-5", "ITR-7"],
		defaultItrForm: "ITR-5",
		suggestedCompanyEntityTypes: ["AOP_BOI"],
		defaultCompanyEntityType: "AOP_BOI",
		applicableRegimes: ["INCOME_TAX", "TDS_TCS", "GST"],
		consentPolicy: "AUTHORIZED_SIGNATORY_DSC",
		requiresCinOrLlpin: false,
	},
};

function maskPanPreview(pan: string): string {
	const clean = (pan || "").trim().toUpperCase();
	if (clean.length < 6) return "***";
	return `${clean.slice(0, 2)}XXXXX${clean.slice(-2)}`;
}

/**
 * Deterministically classifies an Indian PAN (or partial 4+ character prefix) into
 * Individual / HUF / Non-Individual metadata and downstream statutory workflow rules.
 *
 * Purpose: Drive adaptive forms, ITR eligibility, statutory regimes, consent policy,
 * and backend API routing directly from the PAN number.
 * Inputs: pan - raw PAN string (supports partial 4-9 char live preview)
 * Outputs: PanEntityClassification with `engine_version` and `calculation_timestamp`
 * Edge cases: Returns `partialDetected: true` when length is 4-9 and 4th char is known;
 * flags `UNKNOWN_ENTITY_CODE` when 4th char is not in ITD's 10 valid codes.
 */
export function classifyPanEntity(pan: string): PanEntityClassification {
	const timestamp = new Date().toISOString();
	const normalizedPan = (pan || "").trim().toUpperCase();
	const maskedPan = maskPanPreview(normalizedPan);
	const formatComplete = PAN_FORMAT_REGEX.test(normalizedPan);
	const entityCode = normalizedPan.length >= 4 ? normalizedPan.charAt(3) : "";
	const rule = entityCode ? PAN_ENTITY_CLASSIFICATION_MAP[entityCode] : undefined;

	// Partial preview while user is typing (4 to 9 chars)
	if (!formatComplete && normalizedPan.length >= 4 && normalizedPan.length < 10) {
		if (rule) {
			return {
				valid: false,
				formatComplete: false,
				partialDetected: true,
				normalizedPan,
				maskedPan,
				entityCode: rule.code,
				entityLabel: rule.entityLabel,
				shortLabel: rule.shortLabel,
				broadCategory: rule.broadCategory,
				workflowTrack: rule.workflowTrack,
				taxpayerCategory:
					rule.code === "P"
						? "INDIVIDUAL"
						: rule.code === "H"
							? "HUF"
							: undefined,
				isIndividualOrHuf: rule.isIndividualOrHuf,
				redirectToCompanyPortal: rule.redirectToCompanyPortal,
				eligibleItrForms: rule.eligibleItrForms,
				defaultItrForm: rule.defaultItrForm,
				suggestedCompanyEntityTypes: rule.suggestedCompanyEntityTypes,
				defaultCompanyEntityType: rule.defaultCompanyEntityType,
				applicableRegimes: rule.applicableRegimes,
				consentPolicy: rule.consentPolicy,
				requiresCinOrLlpin: rule.requiresCinOrLlpin,
				message: `Detected ${rule.entityLabel} (code '${rule.code}'). Complete all 10 characters to proceed.`,
				engine_version: CLASSIFIER_VERSION,
				calculation_timestamp: timestamp,
			};
		}
		return {
			valid: false,
			formatComplete: false,
			partialDetected: false,
			normalizedPan,
			maskedPan,
			entityCode,
			entityLabel: "Unknown",
			shortLabel: "UNKNOWN",
			broadCategory: null,
			workflowTrack: null,
			isIndividualOrHuf: false,
			redirectToCompanyPortal: false,
			eligibleItrForms: [],
			defaultItrForm: null,
			suggestedCompanyEntityTypes: [],
			defaultCompanyEntityType: null,
			applicableRegimes: [],
			consentPolicy: null,
			requiresCinOrLlpin: false,
			errorCode: "UNKNOWN_ENTITY_CODE",
			message: `Unrecognized PAN entity code '${entityCode}' at position 4.`,
			engine_version: CLASSIFIER_VERSION,
			calculation_timestamp: timestamp,
		};
	}

	if (!formatComplete) {
		return {
			valid: false,
			formatComplete: false,
			partialDetected: false,
			normalizedPan,
			maskedPan,
			entityCode,
			entityLabel: "Incomplete",
			shortLabel: "INVALID",
			broadCategory: null,
			workflowTrack: null,
			isIndividualOrHuf: false,
			redirectToCompanyPortal: false,
			eligibleItrForms: [],
			defaultItrForm: null,
			suggestedCompanyEntityTypes: [],
			defaultCompanyEntityType: null,
			applicableRegimes: [],
			consentPolicy: null,
			requiresCinOrLlpin: false,
			errorCode: "INVALID_PAN_FORMAT",
			message:
				"Invalid PAN format. Enter a 10-character PAN such as ABCDE1234F.",
			engine_version: CLASSIFIER_VERSION,
			calculation_timestamp: timestamp,
		};
	}

	if (!rule) {
		return {
			valid: false,
			formatComplete: true,
			partialDetected: false,
			normalizedPan,
			maskedPan,
			entityCode,
			entityLabel: "Unknown",
			shortLabel: "UNKNOWN",
			broadCategory: null,
			workflowTrack: null,
			isIndividualOrHuf: false,
			redirectToCompanyPortal: false,
			eligibleItrForms: [],
			defaultItrForm: null,
			suggestedCompanyEntityTypes: [],
			defaultCompanyEntityType: null,
			applicableRegimes: [],
			consentPolicy: null,
			requiresCinOrLlpin: false,
			errorCode: "UNKNOWN_ENTITY_CODE",
			message: `Unrecognized PAN entity code '${entityCode}' at position 4.`,
			engine_version: CLASSIFIER_VERSION,
			calculation_timestamp: timestamp,
		};
	}

	return {
		valid: true,
		formatComplete: true,
		partialDetected: false,
		normalizedPan,
		maskedPan,
		entityCode: rule.code,
		entityLabel: rule.entityLabel,
		shortLabel: rule.shortLabel,
		broadCategory: rule.broadCategory,
		workflowTrack: rule.workflowTrack,
		taxpayerCategory:
			rule.code === "P" ? "INDIVIDUAL" : rule.code === "H" ? "HUF" : undefined,
		isIndividualOrHuf: rule.isIndividualOrHuf,
		redirectToCompanyPortal: rule.redirectToCompanyPortal,
		eligibleItrForms: rule.eligibleItrForms,
		defaultItrForm: rule.defaultItrForm,
		suggestedCompanyEntityTypes: rule.suggestedCompanyEntityTypes,
		defaultCompanyEntityType: rule.defaultCompanyEntityType,
		applicableRegimes: rule.applicableRegimes,
		consentPolicy: rule.consentPolicy,
		requiresCinOrLlpin: rule.requiresCinOrLlpin,
		message: rule.isIndividualOrHuf
			? `Detected ${rule.entityLabel} PAN. Eligible ITR forms: ${rule.eligibleItrForms.join(", ")}.`
			: `Detected Non-Individual (${rule.entityLabel}) PAN. Default filing: ${rule.defaultItrForm} via Company Compliance Master.`,
		engine_version: CLASSIFIER_VERSION,
		calculation_timestamp: timestamp,
	};
}
