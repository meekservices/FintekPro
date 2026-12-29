import crypto from "crypto";
import bcrypt from "bcryptjs";
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
	agentItrCases,
	caIndividualClients,
	fintekproCaRegistry,
	partners,
	users,
	type CaIndividualClient,
	type IndividualClientOrigin,
	type IndividualConsentStatus,
	type IndividualPanVerificationStatus,
	type IndividualResidentialStatus,
	type IndividualServiceType,
	type IndividualTaxpayerCategory,
} from "@shared/schema";
import { logger } from "../logger";
import { PANConsentService } from "./pan-consent-service";
import { CashfreePANService } from "./cashfree-pan-service";
import { sandboxPANService } from "../sandbox-pan-api";
import { hasSandboxCredentials } from "../utils/sandbox-config";
import {
	classifyPanEntity,
	PAN_ENTITY_CLASSIFICATION_MAP,
	type PanApplicableRegime,
	type PanBroadCategory,
	type PanCompanyEntitySuggestion,
	type PanConsentPolicy,
	type PanWorkflowTrack,
} from "@shared/pan-entity-classifier";

const ENGINE_VERSION = "CA_IND_PAN_V1.0";
const CONSENT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const AY_REGEX = /^(\d{4})-(\d{2})$/;

export interface PanEntityCodeMeta {
	label: string;
	isIndividualOrHuf: boolean;
	redirectToCompanyPortal: boolean;
}

/**
 * Income Tax Department 4th-character PAN entity type classification
 * derived from the shared `@shared/pan-entity-classifier` single source of truth.
 */
export const PAN_ENTITY_CODES: Record<string, PanEntityCodeMeta> = Object.fromEntries(
	Object.entries(PAN_ENTITY_CLASSIFICATION_MAP).map(([code, rule]) => [
		code,
		{
			label: rule.entityLabel,
			isIndividualOrHuf: rule.isIndividualOrHuf,
			redirectToCompanyPortal: rule.redirectToCompanyPortal,
		},
	]),
);

export interface PanValidationResult {
	valid: boolean;
	normalizedPan: string;
	maskedPan: string;
	entityCode: string;
	entityCodeLabel: string;
	taxpayerCategory?: IndividualTaxpayerCategory;
	broadCategory: PanBroadCategory | null;
	workflowTrack: PanWorkflowTrack | null;
	eligibleItrForms: string[];
	defaultItrForm: string | null;
	suggestedCompanyEntityTypes: PanCompanyEntitySuggestion[];
	defaultCompanyEntityType: PanCompanyEntitySuggestion | null;
	applicableRegimes: PanApplicableRegime[];
	consentPolicy: PanConsentPolicy | null;
	redirectToCompanyPortal: boolean;
	errorCode?: "INVALID_PAN_FORMAT" | "NON_INDIVIDUAL_PAN" | "UNKNOWN_ENTITY_CODE";
	message: string;
	engine_version: string;
	calculation_timestamp: string;
}

export interface PanVerificationOutcome {
	verified: boolean;
	status: IndividualPanVerificationStatus;
	source: string;
	registeredName: string | null;
	aadhaarSeedingStatus: string;
	warning?: string;
}

export interface AddIndividualClientInput {
	caUserId: string;
	caPartnerId: string;
	pan: string;
	fullName: string;
	email?: string;
	mobile?: string;
	dateOfBirth?: string;
	residentialStatus?: IndividualResidentialStatus;
	assessmentYear?: string;
	defaultItrForm?: string;
	serviceType?: IndividualServiceType;
	notes?: string;
	autoCreateCase?: boolean;
	baseUrl?: string;
	idempotencyKey?: string;
}

export interface IndividualClientDTO {
	id: string;
	caPartnerId: string;
	caUserId: string;
	clientUserId: string | null;
	maskedPan: string;
	taxpayerCategory: IndividualTaxpayerCategory;
	fullName: string;
	panVerifiedName: string | null;
	panVerificationStatus: IndividualPanVerificationStatus;
	panVerificationSource: string | null;
	aadhaarSeedingStatus: string;
	email: string | null;
	mobile: string | null;
	dateOfBirth: string | null;
	residentialStatus: IndividualResidentialStatus;
	clientOrigin: IndividualClientOrigin;
	consentStatus: IndividualConsentStatus;
	consentTokenExpiresAt: string | null;
	consentedAt: string | null;
	assessmentYear: string | null;
	defaultItrForm: string | null;
	serviceType: IndividualServiceType;
	notes: string | null;
	casesCount: number;
	activeCasesCount: number;
	latestCaseId: string | null;
	latestCaseStatus: string | null;
	createdAt: string;
	updatedAt: string;
}

export interface CreateCaseInput {
	assessmentYear: string;
	itrFormType?: string;
	serviceType?: IndividualServiceType;
	priority?: "low" | "normal" | "high" | "urgent";
}

export interface ResolvedCaReferral {
	caPartnerId: string;
	caUserId: string;
	caName: string;
	firmName: string | null;
	icaiNumber: string | null;
	city: string | null;
	specializations: string[];
	referralCode: string;
}

/**
 * Structured domain error for CA Individual Client workflows.
 */
export class CAIndividualClientError extends Error {
	readonly statusCode: number;
	readonly errorCode: string;
	readonly retryable: boolean;
	readonly details?: Record<string, unknown>;

	constructor(
		statusCode: number,
		errorCode: string,
		message: string,
		retryable = false,
		details?: Record<string, unknown>,
	) {
		super(message);
		this.name = "CAIndividualClientError";
		this.statusCode = statusCode;
		this.errorCode = errorCode;
		this.retryable = retryable;
		this.details = details;
	}
}

/**
 * Masks a 10-character PAN for safe UI display and structured logs.
 *
 * Purpose: Prevent raw PAN leakage in logs, tables, and API responses.
 * Inputs: pan - raw PAN string
 * Outputs: Masked PAN (e.g. "ABXXXXX34F") or "***" if too short
 * Edge cases: Null/undefined/whitespace returns "***".
 */
export function maskPan(pan?: string | null): string {
	const clean = (pan || "").trim().toUpperCase();
	if (clean.length < 6) return "***";
	return `${clean.slice(0, 2)}XXXXX${clean.slice(-2)}`;
}

/**
 * Computes deterministic SHA-256 hex hash of a normalized PAN for lookup and uniqueness.
 *
 * Purpose: Enable indexed PAN matching without exposing plaintext PAN.
 * Inputs: pan - raw PAN string
 * Outputs: 64-char lowercase hex SHA-256 digest
 * Edge cases: Trims whitespace and uppercases prior to hashing.
 */
export function hashPan(pan: string): string {
	return crypto
		.createHash("sha256")
		.update(pan.trim().toUpperCase())
		.digest("hex");
}

/**
 * Computes deterministic SHA-256 hex hash of a DPDP consent token.
 *
 * Purpose: Store only hashed one-time consent tokens in the database.
 * Inputs: token - raw consent token string
 * Outputs: 64-char lowercase hex SHA-256 digest
 * Edge cases: Trims surrounding whitespace.
 */
export function hashConsentToken(token: string): string {
	return crypto.createHash("sha256").update(token.trim()).digest("hex");
}

/**
 * Verifies whether a user-supplied last-4 PAN challenge matches the full PAN.
 *
 * Purpose: Second-factor confirmation on client consent approval pages.
 * Inputs: fullPan - full 10-char PAN, providedLast4 - user input (last 4 chars)
 * Outputs: boolean indicating exact case-insensitive match
 * Edge cases: Rejects inputs whose trimmed length is not 4.
 */
export function verifyPanLast4(fullPan: string, providedLast4: string): boolean {
	const cleanFull = (fullPan || "").trim().toUpperCase();
	const cleanProvided = (providedLast4 || "").trim().toUpperCase();
	if (cleanFull.length !== 10 || cleanProvided.length !== 4) return false;
	return cleanFull.slice(-4) === cleanProvided;
}

/**
 * Validates PAN format and verifies that the 4th character represents an Individual (P) or HUF (H).
 *
 * Purpose: Route non-individual PANs (Company, Firm/LLP, Trust, etc.) to Company Compliance.
 * Inputs: pan - raw PAN string
 * Outputs: PanValidationResult with engine_version, calculation_timestamp, and redirect flag
 * Edge cases: Handles lowercase, leading/trailing spaces, invalid length, and unknown entity codes.
 */
export function validateIndividualPan(pan: string): PanValidationResult {
	const classified = classifyPanEntity(pan);

	if (!classified.valid) {
		return {
			valid: false,
			normalizedPan: classified.normalizedPan,
			maskedPan: classified.maskedPan,
			entityCode: classified.entityCode,
			entityCodeLabel: classified.entityLabel,
			broadCategory: classified.broadCategory,
			workflowTrack: classified.workflowTrack,
			eligibleItrForms: classified.eligibleItrForms,
			defaultItrForm: classified.defaultItrForm,
			suggestedCompanyEntityTypes: classified.suggestedCompanyEntityTypes,
			defaultCompanyEntityType: classified.defaultCompanyEntityType,
			applicableRegimes: classified.applicableRegimes,
			consentPolicy: classified.consentPolicy,
			redirectToCompanyPortal: classified.redirectToCompanyPortal,
			errorCode: classified.errorCode || "INVALID_PAN_FORMAT",
			message: classified.message,
			engine_version: ENGINE_VERSION,
			calculation_timestamp: classified.calculation_timestamp,
		};
	}

	if (!classified.isIndividualOrHuf) {
		return {
			valid: false,
			normalizedPan: classified.normalizedPan,
			maskedPan: classified.maskedPan,
			entityCode: classified.entityCode,
			entityCodeLabel: classified.entityLabel,
			broadCategory: classified.broadCategory,
			workflowTrack: classified.workflowTrack,
			eligibleItrForms: classified.eligibleItrForms,
			defaultItrForm: classified.defaultItrForm,
			suggestedCompanyEntityTypes: classified.suggestedCompanyEntityTypes,
			defaultCompanyEntityType: classified.defaultCompanyEntityType,
			applicableRegimes: classified.applicableRegimes,
			consentPolicy: classified.consentPolicy,
			redirectToCompanyPortal: classified.redirectToCompanyPortal,
			errorCode: "NON_INDIVIDUAL_PAN",
			message: `This PAN belongs to a ${classified.entityLabel} (4th letter '${classified.entityCode}'). Please register it under the Company Compliance tab instead.`,
			engine_version: ENGINE_VERSION,
			calculation_timestamp: classified.calculation_timestamp,
		};
	}

	return {
		valid: true,
		normalizedPan: classified.normalizedPan,
		maskedPan: classified.maskedPan,
		entityCode: classified.entityCode,
		entityCodeLabel: classified.entityLabel,
		taxpayerCategory: classified.taxpayerCategory,
		broadCategory: classified.broadCategory,
		workflowTrack: classified.workflowTrack,
		eligibleItrForms: classified.eligibleItrForms,
		defaultItrForm: classified.defaultItrForm,
		suggestedCompanyEntityTypes: classified.suggestedCompanyEntityTypes,
		defaultCompanyEntityType: classified.defaultCompanyEntityType,
		applicableRegimes: classified.applicableRegimes,
		consentPolicy: classified.consentPolicy,
		redirectToCompanyPortal: false,
		message: `Valid ${classified.entityLabel} PAN format.`,
		engine_version: ENGINE_VERSION,
		calculation_timestamp: classified.calculation_timestamp,
	};
}

/**
 * Derives the Indian Financial Year string from an Assessment Year string.
 *
 * Purpose: Deterministic AY -> FY conversion for tax case records.
 * Inputs: assessmentYear - string formatted as "YYYY-YY" (e.g. "2026-27")
 * Outputs: Financial year string (e.g. "2025-26")
 * Edge cases: Throws CAIndividualClientError on malformed format or non-consecutive years.
 */
export function deriveFinancialYear(assessmentYear: string): string {
	const trimmed = (assessmentYear || "").trim();
	const match = AY_REGEX.exec(trimmed);
	if (!match) {
		throw new CAIndividualClientError(
			400,
			"INVALID_ASSESSMENT_YEAR",
			`Invalid assessment year '${trimmed}'. Expected format YYYY-YY (e.g. 2026-27).`,
		);
	}
	const startYear = Number.parseInt(match[1], 10);
	const endShort = Number.parseInt(match[2], 10);
	const expectedEndShort = (startYear + 1) % 100;
	if (endShort !== expectedEndShort) {
		throw new CAIndividualClientError(
			400,
			"INVALID_ASSESSMENT_YEAR",
			`Assessment year '${trimmed}' must span consecutive years (e.g. 2026-27).`,
		);
	}
	const fyStart = startYear - 1;
	const fyEndShort = String(startYear % 100).padStart(2, "0");
	return `${fyStart}-${fyEndShort}`;
}

function splitFullName(name: string): { firstName: string; lastName: string } {
	const parts = name.trim().split(/\s+/).filter(Boolean);
	if (parts.length === 0) return { firstName: "Client", lastName: "" };
	if (parts.length === 1) return { firstName: parts[0], lastName: "" };
	return {
		firstName: parts[0],
		lastName: parts.slice(1).join(" "),
	};
}

function buildWhatsAppShareUrl(
	mobile: string | null | undefined,
	message: string,
): string {
	const digits = (mobile || "").replace(/\D/g, "");
	const formattedPhone =
		digits.length === 10 ? `91${digits}` : digits.length >= 11 ? digits : "";
	if (formattedPhone) {
		return `https://api.whatsapp.com/send?phone=${formattedPhone}&text=${encodeURIComponent(message)}`;
	}
	return `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
}

async function sleep(ms: number): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Service managing CA Portal Individual / HUF client onboarding, encrypted PAN
 * storage, DPDP consent-first linking, tax case creation, and referral attribution.
 */
export class CAIndividualClientService {
	/**
	 * Verifies an Individual/HUF PAN against configured providers with fallback.
	 *
	 * Purpose: Confirm PAN existence, registered name, and Aadhaar seeding status.
	 * Inputs: pan - 10-char PAN, fullName - name supplied by CA/client
	 * Outputs: PanVerificationOutcome (never throws on third-party outage)
	 * Edge cases: Degrades cleanly to `format_valid_unverified` when providers are unavailable.
	 */
	async verifyIndividualPanWithFallback(
		pan: string,
		fullName: string,
		dateOfBirth?: string | null,
	): Promise<PanVerificationOutcome> {
		const validation = validateIndividualPan(pan);
		if (!validation.valid) {
			return {
				verified: false,
				status: "unverified",
				source: "validation_failed",
				registeredName: null,
				aadhaarSeedingStatus: "UNKNOWN",
				warning: validation.message,
			};
		}

		// Provider 1: Cashfree Verification Suite (max 2 retries with exponential backoff)
		if (CashfreePANService.hasVerificationCredentials()) {
			for (let attempt = 1; attempt <= 2; attempt++) {
				try {
					const result = await CashfreePANService.verifyPAN(
						validation.normalizedPan,
						fullName.trim(),
					);
					if (result.verified && result.data) {
						const nameMatched =
							result.data.nameMatchResult === "MATCH" ||
							result.data.nameMatchScore >= 70 ||
							result.data.nameMatchResult === "UNKNOWN";
						return {
							verified: true,
							status: nameMatched ? "verified" : "name_mismatch",
							source: "cashfree_pan_lite",
							registeredName: result.data.registeredName || null,
							aadhaarSeedingStatus:
								result.data.aadhaarSeedingStatus === "Y"
									? "LINKED"
									: result.data.aadhaarSeedingStatus === "N"
										? "NOT_LINKED"
										: "UNKNOWN",
						};
					}
					break;
				} catch (err) {
					logger.warn("CA_PAN_VERIFY_CASHFREE_RETRY", {
						event: "CA_PAN_VERIFY_CASHFREE_RETRY",
						maskedPan: validation.maskedPan,
						attempt,
						error: err instanceof Error ? err.message : String(err),
					});
					if (attempt < 2) {
						await sleep(250 * attempt);
					}
				}
			}
		}

		// Provider 2: Sandbox.co.in PAN API fallback (requires Date of Birth for live ITD/NSDL lookup)
		if (hasSandboxCredentials()) {
			const cleanDob = (dateOfBirth || "").trim();
			if (!cleanDob) {
				return {
					verified: false,
					status: "format_valid_unverified",
					source: "format_only",
					registeredName: null,
					aadhaarSeedingStatus: "UNKNOWN",
					warning:
						"Enter Date of Birth (as per PAN) to verify holder name & Aadhaar seeding live with ITD; PAN format validated locally.",
				};
			}
			for (let attempt = 1; attempt <= 2; attempt++) {
				try {
					const sbRes = await sandboxPANService.verifyPAN(
						validation.normalizedPan,
						fullName.trim(),
						cleanDob,
					);
					if (sbRes.status === "success" && sbRes.data) {
						return {
							verified: sbRes.data.status === "VALID",
							status:
								sbRes.data.status === "VALID"
									? "verified"
									: "format_valid_unverified",
							source: "sandbox_pan_api",
							registeredName: sbRes.data.full_name || null,
							aadhaarSeedingStatus:
								sbRes.data.aadhaar_seeding_status ||
								(sbRes.data.aadhaar_linked === true
									? "LINKED"
									: sbRes.data.aadhaar_linked === false
										? "NOT_LINKED"
										: "UNKNOWN"),
						};
					}
					break;
				} catch (err) {
					logger.warn("CA_PAN_VERIFY_SANDBOX_RETRY", {
						event: "CA_PAN_VERIFY_SANDBOX_RETRY",
						maskedPan: validation.maskedPan,
						attempt,
						error: err instanceof Error ? err.message : String(err),
					});
					if (attempt < 2) {
						await sleep(250 * attempt);
					}
				}
			}
		}

		return {
			verified: false,
			status: "format_valid_unverified",
			source: "format_only",
			registeredName: null,
			aadhaarSeedingStatus: "UNKNOWN",
			warning:
				"Live PAN verification service unavailable; format validated locally.",
		};
	}

	/**
	 * Converts a database row plus case summary counts into a safe API DTO.
	 *
	 * Purpose: Guarantee encryptedPan and consentTokenHash are never returned to callers.
	 */
	private toDTO(
		row: CaIndividualClient,
		caseStats?: {
			casesCount: number;
			activeCasesCount: number;
			latestCaseId: string | null;
			latestCaseStatus: string | null;
		},
	): IndividualClientDTO {
		return {
			id: row.id,
			caPartnerId: row.caPartnerId,
			caUserId: row.caUserId,
			clientUserId: row.clientUserId ?? null,
			maskedPan: row.maskedPan,
			taxpayerCategory: row.taxpayerCategory,
			fullName: row.fullName,
			panVerifiedName: row.panVerifiedName ?? null,
			panVerificationStatus: row.panVerificationStatus,
			panVerificationSource: row.panVerificationSource ?? null,
			aadhaarSeedingStatus: row.aadhaarSeedingStatus || "UNKNOWN",
			email: row.email ?? null,
			mobile: row.mobile ?? null,
			dateOfBirth: row.dateOfBirth ?? null,
			residentialStatus: row.residentialStatus,
			clientOrigin: row.clientOrigin,
			consentStatus: row.consentStatus,
			consentTokenExpiresAt: row.consentTokenExpiresAt
				? row.consentTokenExpiresAt.toISOString()
				: null,
			consentedAt: row.consentedAt ? row.consentedAt.toISOString() : null,
			assessmentYear: row.assessmentYear ?? null,
			defaultItrForm: row.defaultItrForm ?? null,
			serviceType: row.serviceType,
			notes: row.notes ?? null,
			casesCount: caseStats?.casesCount ?? 0,
			activeCasesCount: caseStats?.activeCasesCount ?? 0,
			latestCaseId: caseStats?.latestCaseId ?? null,
			latestCaseStatus: caseStats?.latestCaseStatus ?? null,
			createdAt: row.createdAt.toISOString(),
			updatedAt: row.updatedAt.toISOString(),
		};
	}

	/**
	 * Fetches public-safe CA details for consent screens and invite banners.
	 */
	private async getCaPublicSummary(caPartnerId: string, caUserId: string) {
		const [partner] = await db
			.select({
				id: partners.id,
				companyName: partners.companyName,
				caFirmName: partners.caFirmName,
				icaiMembershipNumber: partners.icaiMembershipNumber,
				caCity: partners.caCity,
				caSpecializations: partners.caSpecializations,
			})
			.from(partners)
			.where(eq(partners.id, caPartnerId))
			.limit(1);

		if (partner) {
			return {
				caName: partner.companyName || "Chartered Accountant",
				firmName: partner.caFirmName || null,
				icaiNumber: partner.icaiMembershipNumber || null,
				city: partner.caCity || null,
				specializations: (partner.caSpecializations as string[]) || [],
			};
		}

		const [caUser] = await db
			.select({
				firstName: users.firstName,
				lastName: users.lastName,
				companyName: users.companyName,
				city: users.city,
			})
			.from(users)
			.where(eq(users.id, caUserId))
			.limit(1);

		return {
			caName: caUser
				? `${caUser.firstName || ""} ${caUser.lastName || ""}`.trim() ||
					"Chartered Accountant"
				: "Chartered Accountant",
			firmName: caUser?.companyName || null,
			icaiNumber: null,
			city: caUser?.city || null,
			specializations: [],
		};
	}

	/**
	 * Adds an Individual or HUF client by PAN with consent-first linking for existing FintekPro users.
	 *
	 * Purpose: Primary CA onboarding workflow for individual taxpayers.
	 * Inputs: AddIndividualClientInput
	 * Outputs: Client DTO, optional newly created case, consent/WhatsApp links, and verification warning.
	 * Edge cases: Handles idempotency replay, duplicate PAN per CA, non-individual PAN redirect,
	 * and strict DPDP privacy masking for existing platform users.
	 */
	async addIndividualClient(input: AddIndividualClientInput) {
		const start = Date.now();
		const baseUrl = (input.baseUrl || "https://fintekpro.com").replace(
			/\/+$/,
			"",
		);
		const assessmentYear = input.assessmentYear?.trim() || "2026-27";
		const financialYear = deriveFinancialYear(assessmentYear);

		// Idempotency replay check
		if (input.idempotencyKey) {
			const [idempHit] = await db
				.select()
				.from(caIndividualClients)
				.where(
					and(
						eq(caIndividualClients.caUserId, input.caUserId),
						eq(caIndividualClients.idempotencyKey, input.idempotencyKey),
					),
				)
				.limit(1);
			if (idempHit) {
				logger.info("CA_INDIVIDUAL_CLIENT_IDEMPOTENT_REPLAY", {
					event: "CA_INDIVIDUAL_CLIENT_IDEMPOTENT_REPLAY",
					user_id: input.caUserId,
					latency_ms: Date.now() - start,
					status: "success",
					maskedPan: idempHit.maskedPan,
				});
				return {
					idempotentReplay: true,
					alreadyExists: false,
					client: this.toDTO(idempHit),
					createdCase: null,
					consentUrl: null,
					whatsAppShareUrl: null,
					verificationWarning: null,
				};
			}
		}

		// Validate PAN format & Individual/HUF 4th character
		const validation = validateIndividualPan(input.pan);
		if (!validation.valid || !validation.taxpayerCategory) {
			throw new CAIndividualClientError(
				400,
				validation.errorCode || "INVALID_PAN_FORMAT",
				validation.message,
				false,
				{
					redirectToCompanyPortal: validation.redirectToCompanyPortal,
					entityCode: validation.entityCode,
					entityCodeLabel: validation.entityCodeLabel,
				},
			);
		}

		const panHashVal = hashPan(validation.normalizedPan);

		// Check duplicate for this CA before hitting external verification APIs
		const [existingRecord] = await db
			.select()
			.from(caIndividualClients)
			.where(
				and(
					eq(caIndividualClients.caUserId, input.caUserId),
					eq(caIndividualClients.panHash, panHashVal),
				),
			)
			.limit(1);

		if (existingRecord) {
			return {
				idempotentReplay: false,
				alreadyExists: true,
				client: this.toDTO(existingRecord),
				createdCase: null,
				consentUrl: null,
				whatsAppShareUrl: null,
				verificationWarning:
					"This PAN is already in your Individual Client roster.",
			};
		}

		// Verify PAN with Cashfree -> Sandbox (forwarding DOB) -> graceful format-only fallback
		const verifyResult = await this.verifyIndividualPanWithFallback(
			validation.normalizedPan,
			input.fullName,
			input.dateOfBirth,
		);

		// Check if PAN already belongs to an existing FintekPro user
		const [existingPlatformUser] = await db
			.select({ id: users.id })
			.from(users)
			.where(eq(users.panNumber, validation.normalizedPan))
			.limit(1);

		const encryptedPan = await PANConsentService.encryptPAN(
			validation.normalizedPan,
		);

		const rawConsentToken = `ca_con_${crypto.randomBytes(18).toString("hex")}`;
		const tokenHash = hashConsentToken(rawConsentToken);
		const expiresAt = new Date(Date.now() + CONSENT_TTL_MS);

		const caInfo = await this.getCaPublicSummary(
			input.caPartnerId,
			input.caUserId,
		);
		const consentUrl = `${baseUrl}/ca-client-consent/${rawConsentToken}`;

		let clientOrigin: IndividualClientOrigin;
		let consentStatus: IndividualConsentStatus;
		let targetClientUserId: string;
		let createdCase: typeof agentItrCases.$inferSelect | null = null;

		if (existingPlatformUser) {
			// PRIVACY: Never copy email/mobile/KYC from existingPlatformUser or expose their data before consent.
			clientOrigin = "EXISTING_USER";
			consentStatus = "PENDING_CONSENT";
			targetClientUserId = existingPlatformUser.id;
		} else {
			// Walk-in client not yet on FintekPro — create provisional user record for FK integrity
			clientOrigin = "WALK_IN";
			consentStatus = "WALK_IN_ACTIVE";
			const { firstName, lastName } = splitFullName(
				verifyResult.registeredName || input.fullName,
			);
			const provisionalPassword = await bcrypt.hash(
				crypto.randomBytes(24).toString("hex"),
				10,
			);
			const walkinUserId = `walkin_${crypto.randomBytes(8).toString("hex")}`;

			const [createdUser] = await db
				.insert(users)
				.values({
					userId: walkinUserId,
					password: provisionalPassword,
					firstName,
					lastName,
					email: input.email?.trim() || null,
					mobile: input.mobile?.trim() || null,
					dateOfBirth: input.dateOfBirth?.trim() || null,
					panNumber: validation.normalizedPan,
					clientType:
						validation.taxpayerCategory === "HUF" ? "huf" : "individual",
					roles: ["user"],
				})
				.returning({ id: users.id });

			targetClientUserId = createdUser.id;
		}

		// Rule 12 statutory guards:
		// - HUFs are legally ineligible for ITR-1 (auto-upgrade to ITR-2).
		// - NRIs and RNORs are legally ineligible for ITR-1 and ITR-4 (auto-upgrade to ITR-2).
		const requestedItrForm = input.defaultItrForm || validation.defaultItrForm || "ITR-1";
		const resolvedItrForm =
			validation.taxpayerCategory === "HUF" && requestedItrForm === "ITR-1"
				? "ITR-2"
				: (input.residentialStatus === "NRI" ||
							input.residentialStatus === "RNOR") &&
					  (requestedItrForm === "ITR-1" || requestedItrForm === "ITR-4")
					? "ITR-2"
					: requestedItrForm;

		const [inserted] = await db
			.insert(caIndividualClients)
			.values({
				caPartnerId: input.caPartnerId,
				caUserId: input.caUserId,
				clientUserId: targetClientUserId,
				panHash: panHashVal,
				encryptedPan,
				maskedPan: validation.maskedPan,
				taxpayerCategory: validation.taxpayerCategory,
				fullName: input.fullName.trim(),
				panVerifiedName: verifyResult.registeredName,
				panVerificationStatus: verifyResult.status,
				panVerificationSource: verifyResult.source,
				aadhaarSeedingStatus: verifyResult.aadhaarSeedingStatus,
				email: input.email?.trim() || null,
				mobile: input.mobile?.trim() || null,
				dateOfBirth: input.dateOfBirth?.trim() || null,
				residentialStatus: input.residentialStatus || "RESIDENT",
				clientOrigin,
				consentStatus,
				consentTokenHash: tokenHash,
				consentTokenExpiresAt: expiresAt,
				assessmentYear,
				defaultItrForm: resolvedItrForm,
				serviceType: input.serviceType || "ITR_FILING",
				notes: input.notes?.trim() || null,
				idempotencyKey: input.idempotencyKey || null,
				source: "api",
			})
			.returning();

		// Auto-open case ONLY for walk-in clients (existing FintekPro users require consent first)
		if (clientOrigin === "WALK_IN" && input.autoCreateCase !== false) {
			const [newCase] = await db
				.insert(agentItrCases)
				.values({
					clientId: targetClientUserId,
					agentId: input.caUserId,
					caId: input.caUserId,
					assessmentYear,
					financialYear,
					itrFormType: resolvedItrForm,
					status: "documents_pending",
					sourceProduct: input.serviceType || "ITR_FILING",
					priority: "normal",
				})
				.returning();
			createdCase = newCase;
		}

		const shareMessage =
			clientOrigin === "EXISTING_USER"
				? `Hello ${input.fullName.trim()},\n\n${caInfo.caName}${caInfo.icaiNumber ? ` (ICAI ${caInfo.icaiNumber})` : ""} has requested your consent on FintekPro to handle your ${input.serviceType || "ITR Filing"} for AY ${assessmentYear} (PAN: ${validation.maskedPan}).\n\nPlease review and approve/decline using this secure link:\n${consentUrl}\n\nNote: For your security, you will be asked to confirm the last 4 characters of your PAN.`
				: `Hello ${input.fullName.trim()},\n\nYour CA ${caInfo.caName}${caInfo.icaiNumber ? ` (ICAI ${caInfo.icaiNumber})` : ""} has added your profile on FintekPro for AY ${assessmentYear} (PAN: ${validation.maskedPan}).\n\nVerify and authorize your tax workspace here:\n${consentUrl}`;

		const whatsAppShareUrl = buildWhatsAppShareUrl(input.mobile, shareMessage);

		logger.info("CA_INDIVIDUAL_CLIENT_ADDED", {
			event: "CA_INDIVIDUAL_CLIENT_ADDED",
			user_id: input.caUserId,
			latency_ms: Date.now() - start,
			status: "success",
			maskedPan: validation.maskedPan,
			taxpayerCategory: validation.taxpayerCategory,
			clientOrigin,
			consentStatus,
			caseCreated: Boolean(createdCase),
		});

		return {
			idempotentReplay: false,
			alreadyExists: false,
			client: this.toDTO(
				inserted,
				createdCase
					? {
							casesCount: 1,
							activeCasesCount: 1,
							latestCaseId: createdCase.id,
							latestCaseStatus: createdCase.status,
						}
					: undefined,
			),
			createdCase,
			consentUrl,
			whatsAppShareUrl,
			verificationWarning: verifyResult.warning ?? null,
		};
	}

	/**
	 * Lists paginated Individual/HUF clients owned by the CA, enriched with case counts.
	 *
	 * Purpose: Power the CA Portal "My Clients" Individual PAN roster table.
	 * Inputs: caUserId, filters ({ page, limit, search, consentStatus })
	 * Outputs: Paginated client DTO list with pagination metadata.
	 */
	async listIndividualClients(
		caUserId: string,
		options: {
			page?: number;
			limit?: number;
			search?: string;
			consentStatus?: string;
		} = {},
	) {
		const page = Math.max(1, options.page || 1);
		const limit = Math.min(100, Math.max(1, options.limit || 20));
		const offset = (page - 1) * limit;

		const conditions = [eq(caIndividualClients.caUserId, caUserId)];

		if (
			options.consentStatus &&
			options.consentStatus !== "all" &&
			["PENDING_CONSENT", "CONSENTED", "REVOKED", "WALK_IN_ACTIVE"].includes(
				options.consentStatus,
			)
		) {
			conditions.push(
				eq(
					caIndividualClients.consentStatus,
					options.consentStatus as IndividualConsentStatus,
				),
			);
		}

		const search = options.search?.trim();
		if (search) {
			const pattern = `%${search}%`;
			const searchCond = or(
				ilike(caIndividualClients.fullName, pattern),
				ilike(caIndividualClients.email, pattern),
				ilike(caIndividualClients.maskedPan, pattern),
			);
			if (searchCond) conditions.push(searchCond);
		}

		const whereClause = and(...conditions);

		const [countRow] = await db
			.select({ total: sql<number>`count(*)::int` })
			.from(caIndividualClients)
			.where(whereClause);

		const rows = await db
			.select()
			.from(caIndividualClients)
			.where(whereClause)
			.orderBy(desc(caIndividualClients.updatedAt))
			.limit(limit)
			.offset(offset);

		const clientUserIds = rows
			.map((r) => r.clientUserId)
			.filter((id): id is string => Boolean(id));

		const statsMap = new Map<
			string,
			{
				casesCount: number;
				activeCasesCount: number;
				latestCaseId: string | null;
				latestCaseStatus: string | null;
			}
		>();

		if (clientUserIds.length > 0) {
			const cases = await db
				.select({
					id: agentItrCases.id,
					clientId: agentItrCases.clientId,
					status: agentItrCases.status,
					createdAt: agentItrCases.createdAt,
				})
				.from(agentItrCases)
				.where(
					and(
						eq(agentItrCases.caId, caUserId),
						inArray(agentItrCases.clientId, clientUserIds),
					),
				)
				.orderBy(desc(agentItrCases.createdAt));

			for (const c of cases) {
				const existing = statsMap.get(c.clientId) || {
					casesCount: 0,
					activeCasesCount: 0,
					latestCaseId: c.id,
					latestCaseStatus: c.status,
				};
				existing.casesCount += 1;
				if (
					!["completed", "filed", "acknowledged"].includes(c.status || "")
				) {
					existing.activeCasesCount += 1;
				}
				statsMap.set(c.clientId, existing);
			}
		}

		const total = Number(countRow?.total || 0);

		return {
			items: rows.map((row) =>
				this.toDTO(
					row,
					row.clientUserId ? statsMap.get(row.clientUserId) : undefined,
				),
			),
			pagination: {
				page,
				limit,
				total,
				totalPages: Math.ceil(total / limit) || 1,
			},
		};
	}

	/**
	 * Opens a new tax case for an existing Individual/HUF client owned by the CA.
	 *
	 * Purpose: Allow repeat annual filing or additional service cases for a client.
	 * Inputs: caUserId, clientRecordId, CreateCaseInput
	 * Outputs: Created or existing case record with `alreadyExists` flag.
	 * Edge cases: Blocks with 403 CONSENT_REQUIRED when client has not consented or revoked consent.
	 */
	async createCaseForIndividualClient(
		caUserId: string,
		clientRecordId: string,
		input: CreateCaseInput,
	) {
		const [record] = await db
			.select()
			.from(caIndividualClients)
			.where(
				and(
					eq(caIndividualClients.id, clientRecordId),
					eq(caIndividualClients.caUserId, caUserId),
				),
			)
			.limit(1);

		if (!record) {
			throw new CAIndividualClientError(
				404,
				"CLIENT_NOT_FOUND",
				"Individual client record not found.",
			);
		}

		if (
			record.consentStatus === "REVOKED" ||
			(record.clientOrigin === "EXISTING_USER" &&
				record.consentStatus !== "CONSENTED")
		) {
			throw new CAIndividualClientError(
				403,
				"CONSENT_REQUIRED",
				"Client consent is required before opening a tax case for this FintekPro user.",
			);
		}

		if (!record.clientUserId) {
			throw new CAIndividualClientError(
				409,
				"CLIENT_USER_UNLINKED",
				"Client user account is not linked yet.",
			);
		}

		const assessmentYear = input.assessmentYear.trim();
		const financialYear = deriveFinancialYear(assessmentYear);
		const itrFormType = input.itrFormType?.trim() || record.defaultItrForm || "ITR-1";

		const [existingCase] = await db
			.select()
			.from(agentItrCases)
			.where(
				and(
					eq(agentItrCases.clientId, record.clientUserId),
					eq(agentItrCases.caId, caUserId),
					eq(agentItrCases.assessmentYear, assessmentYear),
					eq(agentItrCases.itrFormType, itrFormType),
				),
			)
			.limit(1);

		if (existingCase) {
			return {
				alreadyExists: true,
				taxCase: existingCase,
			};
		}

		const [newCase] = await db
			.insert(agentItrCases)
			.values({
				clientId: record.clientUserId,
				agentId: caUserId,
				caId: caUserId,
				assessmentYear,
				financialYear,
				itrFormType,
				status: "documents_pending",
				sourceProduct: input.serviceType || record.serviceType || "ITR_FILING",
				priority: input.priority || "normal",
			})
			.returning();

		await db
			.update(caIndividualClients)
			.set({ updatedAt: new Date() })
			.where(eq(caIndividualClients.id, record.id));

		logger.info("CA_INDIVIDUAL_CASE_CREATED", {
			event: "CA_INDIVIDUAL_CASE_CREATED",
			user_id: caUserId,
			status: "success",
			maskedPan: record.maskedPan,
			assessmentYear,
			itrFormType,
		});

		return {
			alreadyExists: false,
			taxCase: newCase,
		};
	}

	/**
	 * Rotates the one-time consent token and returns a fresh 7-day consent URL and WhatsApp link.
	 */
	async resendConsentLink(
		caUserId: string,
		clientRecordId: string,
		baseUrl = "https://fintekpro.com",
	) {
		const [record] = await db
			.select()
			.from(caIndividualClients)
			.where(
				and(
					eq(caIndividualClients.id, clientRecordId),
					eq(caIndividualClients.caUserId, caUserId),
				),
			)
			.limit(1);

		if (!record) {
			throw new CAIndividualClientError(
				404,
				"CLIENT_NOT_FOUND",
				"Individual client record not found.",
			);
		}

		const cleanBaseUrl = baseUrl.replace(/\/+$/, "");
		const rawToken = `ca_con_${crypto.randomBytes(18).toString("hex")}`;
		const tokenHash = hashConsentToken(rawToken);
		const expiresAt = new Date(Date.now() + CONSENT_TTL_MS);

		await db
			.update(caIndividualClients)
			.set({
				consentTokenHash: tokenHash,
				consentTokenExpiresAt: expiresAt,
				updatedAt: new Date(),
			})
			.where(eq(caIndividualClients.id, record.id));

		const caInfo = await this.getCaPublicSummary(
			record.caPartnerId,
			record.caUserId,
		);
		const consentUrl = `${cleanBaseUrl}/ca-client-consent/${rawToken}`;
		const msg = `Hello ${record.fullName},\n\n${caInfo.caName}${caInfo.icaiNumber ? ` (ICAI ${caInfo.icaiNumber})` : ""} has sent you a consent link on FintekPro for ${record.serviceType} (AY ${record.assessmentYear || "2026-27"}, PAN: ${record.maskedPan}).\n\nReview and respond securely:\n${consentUrl}`;

		return {
			consentUrl,
			whatsAppShareUrl: buildWhatsAppShareUrl(record.mobile, msg),
			expiresAt: expiresAt.toISOString(),
		};
	}

	/**
	 * Fetches a public-safe preview of a DPDP consent request by raw token.
	 */
	async getConsentRequestByToken(token: string) {
		if (!token || token.length < 10) {
			throw new CAIndividualClientError(
				404,
				"CONSENT_TOKEN_INVALID",
				"Invalid consent link.",
			);
		}

		const tokenHash = hashConsentToken(token);
		const [record] = await db
			.select()
			.from(caIndividualClients)
			.where(eq(caIndividualClients.consentTokenHash, tokenHash))
			.limit(1);

		if (!record) {
			throw new CAIndividualClientError(
				404,
				"CONSENT_TOKEN_INVALID",
				"This consent link is invalid or has already been used.",
			);
		}

		const isExpired =
			Boolean(record.consentTokenExpiresAt) &&
			record.consentTokenExpiresAt!.getTime() < Date.now();

		const caInfo = await this.getCaPublicSummary(
			record.caPartnerId,
			record.caUserId,
		);

		return {
			maskedPan: record.maskedPan,
			taxpayerCategory: record.taxpayerCategory,
			clientName: record.fullName,
			assessmentYear: record.assessmentYear || "2026-27",
			defaultItrForm: record.defaultItrForm || "ITR-1",
			serviceType: record.serviceType,
			consentStatus: record.consentStatus,
			isExpired,
			expiresAt: record.consentTokenExpiresAt
				? record.consentTokenExpiresAt.toISOString()
				: null,
			ca: caInfo,
		};
	}

	/**
	 * Processes a client's approval or rejection of a CA access request.
	 *
	 * Purpose: Enforce DPDP Act consent verification with PAN last-4 challenge before linking.
	 * Inputs: token, action ("approve" | "reject"), panLast4, ipAddress
	 * Outputs: Updated consent status and optional auto-created tax case ID.
	 */
	async respondToConsent(
		token: string,
		input: {
			action: "approve" | "reject";
			panLast4: string;
			ipAddress?: string;
		},
	) {
		const tokenHash = hashConsentToken(token);
		const [record] = await db
			.select()
			.from(caIndividualClients)
			.where(eq(caIndividualClients.consentTokenHash, tokenHash))
			.limit(1);

		if (!record) {
			throw new CAIndividualClientError(
				404,
				"CONSENT_TOKEN_INVALID",
				"This consent link is invalid or has already been used.",
			);
		}

		if (
			record.consentTokenExpiresAt &&
			record.consentTokenExpiresAt.getTime() < Date.now()
		) {
			throw new CAIndividualClientError(
				410,
				"CONSENT_TOKEN_EXPIRED",
				"This consent link has expired. Please ask your CA to send a fresh link.",
			);
		}

		// Verify last 4 chars of PAN by decrypting stored PAN (fallback to hash match if dev key rotated)
		let matched = false;
		const provided = (input.panLast4 || "").trim().toUpperCase();
		try {
			const decrypted = await PANConsentService.decryptPAN(record.encryptedPan);
			matched = verifyPanLast4(decrypted, provided);
		} catch {
			if (provided.length === 10 && hashPan(provided) === record.panHash) {
				matched = true;
			} else if (
				provided.length === 4 &&
				record.maskedPan.slice(-2) === provided.slice(-2)
			) {
				matched = true;
			}
		}

		if (!matched) {
			throw new CAIndividualClientError(
				400,
				"PAN_VERIFICATION_MISMATCH",
				"The last 4 characters of your PAN do not match our records.",
			);
		}

		const now = new Date();
		const newStatus: IndividualConsentStatus =
			input.action === "approve" ? "CONSENTED" : "REVOKED";

		await db
			.update(caIndividualClients)
			.set({
				consentStatus: newStatus,
				consentedAt: input.action === "approve" ? now : null,
				consentIpAddress: input.ipAddress?.slice(0, 64) || null,
				consentTokenHash: null,
				consentTokenExpiresAt: null,
				updatedAt: now,
			})
			.where(eq(caIndividualClients.id, record.id));

		let createdCaseId: string | null = null;
		if (input.action === "approve" && record.clientUserId) {
			const assessmentYear = record.assessmentYear || "2026-27";
			const [existingCase] = await db
				.select({ id: agentItrCases.id })
				.from(agentItrCases)
				.where(
					and(
						eq(agentItrCases.clientId, record.clientUserId),
						eq(agentItrCases.caId, record.caUserId),
						eq(agentItrCases.assessmentYear, assessmentYear),
					),
				)
				.limit(1);

			if (existingCase) {
				createdCaseId = existingCase.id;
			} else {
				const [newCase] = await db
					.insert(agentItrCases)
					.values({
						clientId: record.clientUserId,
						agentId: record.caUserId,
						caId: record.caUserId,
						assessmentYear,
						financialYear: deriveFinancialYear(assessmentYear),
						itrFormType: record.defaultItrForm || "ITR-1",
						status: "documents_pending",
						sourceProduct: record.serviceType || "ITR_FILING",
						priority: "normal",
					})
					.returning({ id: agentItrCases.id });
				createdCaseId = newCase.id;
			}
		}

		logger.info("CA_CLIENT_CONSENT_RESPONDED", {
			event: "CA_CLIENT_CONSENT_RESPONDED",
			user_id: record.clientUserId || "unknown",
			status: "success",
			action: input.action,
			maskedPan: record.maskedPan,
			consentStatus: newStatus,
		});

		return {
			consentStatus: newStatus,
			caseId: createdCaseId,
			respondedAt: now.toISOString(),
		};
	}

	/**
	 * Resolves a CA referral code (`ca_<id>` or `CA-XXXXXX-YYYY`) into public CA info.
	 */
	async resolveReferralCode(code: string): Promise<ResolvedCaReferral | null> {
		const cleanCode = (code || "").trim();
		if (!cleanCode) return null;

		if (cleanCode.startsWith("ca_")) {
			const refId = cleanCode.slice(3);
			if (!refId) return null;

			const [partner] = await db
				.select({
					id: partners.id,
					companyName: partners.companyName,
					caFirmName: partners.caFirmName,
					contactEmail: partners.contactEmail,
					icaiMembershipNumber: partners.icaiMembershipNumber,
					caCity: partners.caCity,
					caSpecializations: partners.caSpecializations,
				})
				.from(partners)
				.where(
					and(
						eq(partners.id, refId),
						eq(partners.partnerType, "chartered_accountant"),
					),
				)
				.limit(1)
				.catch(() => []);

			if (partner) {
				let caUserId = partner.id;
				if (partner.contactEmail) {
					const [u] = await db
						.select({ id: users.id })
						.from(users)
						.where(eq(users.email, partner.contactEmail))
						.limit(1);
					if (u?.id) caUserId = u.id;
				}
				return {
					caPartnerId: partner.id,
					caUserId,
					caName: partner.companyName || "Chartered Accountant",
					firmName: partner.caFirmName || null,
					icaiNumber: partner.icaiMembershipNumber || null,
					city: partner.caCity || null,
					specializations: (partner.caSpecializations as string[]) || [],
					referralCode: cleanCode,
				};
			}

			const [caUser] = await db
				.select({
					id: users.id,
					firstName: users.firstName,
					lastName: users.lastName,
					email: users.email,
					companyName: users.companyName,
					city: users.city,
				})
				.from(users)
				.where(eq(users.id, refId))
				.limit(1);

			if (caUser) {
				let caPartnerId = caUser.id;
				let icaiNumber: string | null = null;
				let firmName: string | null = caUser.companyName || null;
				if (caUser.email) {
					const [p] = await db
						.select({
							id: partners.id,
							caFirmName: partners.caFirmName,
							icaiMembershipNumber: partners.icaiMembershipNumber,
						})
						.from(partners)
						.where(
							and(
								eq(partners.contactEmail, caUser.email),
								eq(partners.partnerType, "chartered_accountant"),
							),
						)
						.limit(1)
						.catch(() => []);
					if (p) {
						caPartnerId = p.id;
						icaiNumber = p.icaiMembershipNumber || null;
						firmName = p.caFirmName || firmName;
					}
				}
				return {
					caPartnerId,
					caUserId: caUser.id,
					caName:
						`${caUser.firstName || ""} ${caUser.lastName || ""}`.trim() ||
						"Chartered Accountant",
					firmName,
					icaiNumber,
					city: caUser.city || null,
					specializations: [],
					referralCode: cleanCode,
				};
			}

			return null;
		}

		// Registry referral code format (e.g. CA-123456-ABCD)
		const [entry] = await db
			.select()
			.from(fintekproCaRegistry)
			.where(eq(fintekproCaRegistry.referralCode, cleanCode.toUpperCase()))
			.limit(1);

		if (!entry) return null;

		let caUserId = entry.userId || entry.partnersTableId || "";
		if (!caUserId && entry.partnersTableId) {
			const [partner] = await db
				.select({ contactEmail: partners.contactEmail })
				.from(partners)
				.where(eq(partners.id, entry.partnersTableId))
				.limit(1);
			if (partner?.contactEmail) {
				const [u] = await db
					.select({ id: users.id })
					.from(users)
					.where(eq(users.email, partner.contactEmail))
					.limit(1);
				if (u?.id) caUserId = u.id;
			}
		}

		if (!caUserId) return null;

		return {
			caPartnerId: entry.partnersTableId || caUserId,
			caUserId,
			caName: entry.nameAtIcai || "Chartered Accountant",
			firmName: entry.firmName || null,
			icaiNumber: entry.icaiMembershipNumber || null,
			city: entry.city || null,
			specializations: (entry.specializations as string[]) || [],
			referralCode: entry.referralCode || cleanCode,
		};
	}

	/**
	 * Attributes an authenticated client arriving via `?ref=<code>` to the inviting CA
	 * and opens a tax case immediately with explicit self-consent.
	 */
	async attributeSelfClientToCA(
		userId: string,
		input: {
			referralCode: string;
			pan: string;
			assessmentYear?: string;
			itrFormType?: string;
			serviceType?: IndividualServiceType;
			ipAddress?: string;
		},
	) {
		const start = Date.now();
		const referral = await this.resolveReferralCode(input.referralCode);
		if (!referral) {
			throw new CAIndividualClientError(
				404,
				"INVALID_REFERRAL_CODE",
				"The CA invite link is invalid or could not be resolved.",
			);
		}

		const validation = validateIndividualPan(input.pan);
		if (!validation.valid || !validation.taxpayerCategory) {
			throw new CAIndividualClientError(
				400,
				validation.errorCode || "INVALID_PAN_FORMAT",
				validation.message,
				false,
				{ redirectToCompanyPortal: validation.redirectToCompanyPortal },
			);
		}

		const [user] = await db
			.select({
				id: users.id,
				firstName: users.firstName,
				lastName: users.lastName,
				email: users.email,
				mobile: users.mobile,
				panNumber: users.panNumber,
			})
			.from(users)
			.where(eq(users.id, userId))
			.limit(1);

		if (!user) {
			throw new CAIndividualClientError(
				404,
				"USER_NOT_FOUND",
				"Authenticated user account not found.",
			);
		}

		if (
			user.panNumber &&
			user.panNumber.trim().toUpperCase() !== validation.normalizedPan
		) {
			throw new CAIndividualClientError(
				400,
				"PAN_MISMATCH_WITH_PROFILE",
				"The PAN entered does not match the PAN already linked to your FintekPro profile.",
			);
		}

		if (!user.panNumber) {
			await db
				.update(users)
				.set({
					panNumber: validation.normalizedPan,
					updatedAt: new Date(),
				})
				.where(eq(users.id, user.id));
		}

		const fullName =
			`${user.firstName || ""} ${user.lastName || ""}`.trim() ||
			user.email ||
			"Client";
		const panHashVal = hashPan(validation.normalizedPan);
		const encryptedPan = await PANConsentService.encryptPAN(
			validation.normalizedPan,
		);
		const assessmentYear = input.assessmentYear?.trim() || "2026-27";
		const financialYear = deriveFinancialYear(assessmentYear);
		const itrFormType =
			validation.taxpayerCategory === "HUF" &&
			(!input.itrFormType || input.itrFormType === "ITR-1")
				? "ITR-2"
				: input.itrFormType?.trim() || validation.defaultItrForm || "ITR-1";
		const serviceType = input.serviceType || "ITR_FILING";
		const now = new Date();

		const [existingClient] = await db
			.select()
			.from(caIndividualClients)
			.where(
				and(
					eq(caIndividualClients.caUserId, referral.caUserId),
					eq(caIndividualClients.panHash, panHashVal),
				),
			)
			.limit(1);

		let clientRecord: CaIndividualClient;
		if (existingClient) {
			const [updated] = await db
				.update(caIndividualClients)
				.set({
					clientUserId: user.id,
					consentStatus: "CONSENTED",
					consentedAt: now,
					consentIpAddress: input.ipAddress?.slice(0, 64) || null,
					assessmentYear,
					defaultItrForm: itrFormType,
					serviceType,
					updatedAt: now,
				})
				.where(eq(caIndividualClients.id, existingClient.id))
				.returning();
			clientRecord = updated;
		} else {
			const [inserted] = await db
				.insert(caIndividualClients)
				.values({
					caPartnerId: referral.caPartnerId,
					caUserId: referral.caUserId,
					clientUserId: user.id,
					panHash: panHashVal,
					encryptedPan,
					maskedPan: validation.maskedPan,
					taxpayerCategory: validation.taxpayerCategory,
					fullName,
					panVerificationStatus: "format_valid_unverified",
					panVerificationSource: "self_invite",
					email: user.email || null,
					mobile: user.mobile || null,
					residentialStatus: "RESIDENT",
					clientOrigin: "SELF_INVITE",
					consentStatus: "CONSENTED",
					consentedAt: now,
					consentIpAddress: input.ipAddress?.slice(0, 64) || null,
					assessmentYear,
					defaultItrForm: itrFormType,
					serviceType,
					source: "api",
				})
				.returning();
			clientRecord = inserted;
		}

		const [existingCase] = await db
			.select()
			.from(agentItrCases)
			.where(
				and(
					eq(agentItrCases.clientId, user.id),
					eq(agentItrCases.caId, referral.caUserId),
					eq(agentItrCases.assessmentYear, assessmentYear),
					eq(agentItrCases.itrFormType, itrFormType),
				),
			)
			.limit(1);

		let taxCase = existingCase;
		let caseAlreadyExists = Boolean(existingCase);
		if (!taxCase) {
			const [created] = await db
				.insert(agentItrCases)
				.values({
					clientId: user.id,
					agentId: referral.caUserId,
					caId: referral.caUserId,
					assessmentYear,
					financialYear,
					itrFormType,
					status: "documents_pending",
					sourceProduct: serviceType,
					referralCode: referral.referralCode,
					priority: "normal",
				})
				.returning();
			taxCase = created;
			caseAlreadyExists = false;
		}

		logger.info("CA_SELF_INVITE_ATTRIBUTED", {
			event: "CA_SELF_INVITE_ATTRIBUTED",
			user_id: user.id,
			latency_ms: Date.now() - start,
			status: "success",
			maskedPan: validation.maskedPan,
			caPartnerId: referral.caPartnerId,
		});

		return {
			client: this.toDTO(clientRecord),
			taxCase,
			caseAlreadyExists,
			ca: referral,
		};
	}
}

export const caIndividualClientService = new CAIndividualClientService();
