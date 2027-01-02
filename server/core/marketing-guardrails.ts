import crypto from "node:crypto";

export const MARKETING_GUARDRAILS_ENGINE_VERSION =
	"marketing-guardrails-v1.0.0";
export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
export const IST_QUIET_START_HOUR = 9;
export const IST_QUIET_END_HOUR = 21;
export const DEFAULT_MAX_WEEKLY_PER_CONTACT = 2;

export type UnifiedAudienceOrigin =
	| "client"
	| "agent_lead"
	| "prospect_client"
	| "prospect_lead"
	| "proposal";

export type MarketingChannel = "whatsapp" | "email" | "sms";

export interface AudienceDedupCandidate {
	name?: string | null;
	email?: string | null;
	phone?: string | null;
	origin: UnifiedAudienceOrigin;
}

export interface EligibilityRecipient {
	id?: string | null;
	phone?: string | null;
	email?: string | null;
	firstName?: string | null;
	lastName?: string | null;
	name?: string | null;
}

export interface EvaluateEligibilityInput<T extends EligibilityRecipient> {
	channel: MarketingChannel;
	templateKey: string;
	recipients: T[];
	optedOutHashes?: Set<string>;
	recent24hDispatchHashes?: Set<string>;
	recent7dContactSendCounts?: Map<string, number>;
	maxWeeklyPerContact?: number;
	forceResend?: boolean;
}

export interface EvaluateEligibilityResult<T extends EligibilityRecipient> {
	eligible: T[];
	skippedUnreachable: number;
	skippedOptOuts: number;
	skippedDuplicates24h: number;
	skippedFrequencyCap: number;
	acceptedDispatchHashes: string[];
	acceptedContactHashes: string[];
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Purpose: Normalize an Indian/international phone number to its canonical last 10 digits.
 * Inputs: phone - raw phone string (nullable).
 * Outputs: 10-digit string, or "" if missing, masked (+XXXX...), or fewer than 10 digits.
 * Edge cases: Strips spaces, dashes, +91 prefixes; rejects masked JustDial-style strings.
 */
export function normalizePhoneLast10(phone?: string | null): string {
	if (!phone || typeof phone !== "string") return "";
	const trimmed = phone.trim();
	if (!trimmed || trimmed.startsWith("+XXXX") || /[xX*]{4}/.test(trimmed)) {
		return "";
	}
	const digits = trimmed.replace(/\D/g, "");
	return digits.length >= 10 ? digits.slice(-10) : "";
}

/**
 * Purpose: Normalize an email address for deterministic comparison and hashing.
 * Inputs: email - raw email string (nullable).
 * Outputs: trimmed lowercase email, or "" if empty/missing.
 * Edge cases: Returns "" for null, undefined, or whitespace-only inputs.
 */
export function normalizeEmail(email?: string | null): string {
	if (!email || typeof email !== "string") return "";
	return email.trim().toLowerCase();
}

/**
 * Purpose: Normalize a contact or company name for case-insensitive deduplication.
 * Inputs: name - raw display name (nullable).
 * Outputs: trimmed, lowercase, whitespace-collapsed string ("" if empty).
 * Edge cases: Collapses double spaces commonly seen in referral imports.
 */
export function normalizeName(name?: string | null): string {
	if (!name || typeof name !== "string") return "";
	return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Purpose: Mask a phone number safely for structured logs without exposing raw PII.
 * Inputs: phone - raw phone string (nullable).
 * Outputs: masked string such as "91******22", or "***" if too short.
 * Edge cases: Returns "missing" if empty.
 */
export function maskPhoneForLog(phone?: string | null): string {
	if (!phone) return "missing";
	const digits = String(phone).replace(/\D/g, "");
	if (digits.length < 4) return "***";
	return `${digits.slice(0, 2)}${"*".repeat(Math.max(2, digits.length - 4))}${digits.slice(-2)}`;
}

/**
 * Purpose: Compute a non-PII SHA-256 hash for a phone number for opt-out/frequency tracking.
 * Inputs: phone - raw phone string (nullable).
 * Outputs: lowercase hex SHA-256 of "wa:<last10>", or "" if phone is invalid/masked.
 * Edge cases: Deterministic across processes and environments.
 */
export function computePhoneHash(phone?: string | null): string {
	const last10 = normalizePhoneLast10(phone);
	if (!last10) return "";
	return crypto.createHash("sha256").update(`wa:${last10}`).digest("hex");
}

/**
 * Purpose: Compute a non-PII SHA-256 hash for an email address for opt-out/frequency tracking.
 * Inputs: email - raw email string (nullable).
 * Outputs: lowercase hex SHA-256 of "em:<lowercase-email>", or "" if invalid.
 * Edge cases: Requires "@" in trimmed string.
 */
export function computeEmailHash(email?: string | null): string {
	const norm = normalizeEmail(email);
	if (!norm || !norm.includes("@")) return "";
	return crypto.createHash("sha256").update(`em:${norm}`).digest("hex");
}

/**
 * Purpose: Compute a deterministic SHA-256 key identifying a channel + template + recipient send.
 * Inputs: channel - whatsapp/email/sms; templateKey - template identifier; contact - phone or email.
 * Outputs: SHA-256 hex digest used for 24-hour double-send prevention, or "" if contact invalid.
 * Edge cases: Returns "" if phone/email cannot be normalized.
 */
export function computeRecipientDispatchHash(
	channel: string,
	templateKey: string,
	contact?: string | null,
): string {
	const normChannel = (channel || "whatsapp").trim().toLowerCase();
	const normTemplate = (templateKey || "default").trim().toLowerCase();
	const normContact =
		normChannel === "email"
			? normalizeEmail(contact)
			: normalizePhoneLast10(contact);
	if (!normContact) return "";
	return crypto
		.createHash("sha256")
		.update(`${normChannel}:${normTemplate}:${normContact}`)
		.digest("hex");
}

/**
 * Purpose: Check whether the given timestamp falls inside IST promotional quiet hours (21:00–08:59 IST).
 * Inputs: now - Date instance (defaults to current time).
 * Outputs: true if IST hour < 9 or >= 21, false during 09:00–20:59 IST.
 * Edge cases: Uses UTC + 5h30m arithmetic so results are invariant to server host timezone.
 */
export function isWithinIstQuietHours(now: Date = new Date()): boolean {
	const istDate = new Date(now.getTime() + IST_OFFSET_MS);
	const istHour = istDate.getUTCHours();
	return istHour < IST_QUIET_START_HOUR || istHour >= IST_QUIET_END_HOUR;
}

/**
 * Purpose: Compute the next timestamp allowed for promotional messaging in IST (09:00 IST).
 * Inputs: now - Date instance (defaults to current time).
 * Outputs: Returns `now` unchanged if already within 09:00–20:59 IST; otherwise exact UTC Date of next 09:00:00.000 IST.
 * Edge cases: Handles UTC day rollover cleanly (09:00 IST == 03:30 UTC).
 */
export function getNextIstAllowedWindow(now: Date = new Date()): Date {
	if (!isWithinIstQuietHours(now)) {
		return new Date(now.getTime());
	}
	const istMs = now.getTime() + IST_OFFSET_MS;
	const istDate = new Date(istMs);
	const istHour = istDate.getUTCHours();

	const targetIst = new Date(
		Date.UTC(
			istDate.getUTCFullYear(),
			istDate.getUTCMonth(),
			istDate.getUTCDate() + (istHour >= IST_QUIET_END_HOUR ? 1 : 0),
			IST_QUIET_START_HOUR,
			0,
			0,
			0,
		),
	);
	return new Date(targetIst.getTime() - IST_OFFSET_MS);
}

/**
 * Purpose: Evaluate recipient eligibility against reachability, opt-outs, 24h double-send guard, and 7d frequency cap.
 * Inputs: channel, templateKey, recipients, opt-out hashes, 24h dispatch hashes, 7d send count map, weekly cap, forceResend.
 * Outputs: Eligible recipients, categorized skip counts, accepted non-PII hashes, engine_version, and timestamp.
 * Edge cases: In-batch duplicates for the same channel+template+contact are also collapsed; forceResend bypasses 24h/weekly caps only (never bypasses opt-outs or unreachable contacts).
 */
export function evaluateRecipientEligibility<T extends EligibilityRecipient>(
	input: EvaluateEligibilityInput<T>,
): EvaluateEligibilityResult<T> {
	const {
		channel,
		templateKey,
		recipients,
		optedOutHashes = new Set<string>(),
		recent24hDispatchHashes = new Set<string>(),
		recent7dContactSendCounts = new Map<string, number>(),
		maxWeeklyPerContact = DEFAULT_MAX_WEEKLY_PER_CONTACT,
		forceResend = false,
	} = input;

	const eligible: T[] = [];
	const acceptedDispatchHashes: string[] = [];
	const acceptedContactHashes: string[] = [];
	const seenInBatch = new Set<string>();

	let skippedUnreachable = 0;
	let skippedOptOuts = 0;
	let skippedDuplicates24h = 0;
	let skippedFrequencyCap = 0;

	for (const r of recipients) {
		const rawContact = channel === "email" ? r.email : r.phone;
		const contactHash =
			channel === "email"
				? computeEmailHash(rawContact)
				: computePhoneHash(rawContact);
		const dispatchHash = computeRecipientDispatchHash(
			channel,
			templateKey,
			rawContact,
		);

		if (!contactHash || !dispatchHash) {
			skippedUnreachable += 1;
			continue;
		}

		// Opt-out is mandatory and never bypassed even with forceResend
		if (optedOutHashes.has(contactHash)) {
			skippedOptOuts += 1;
			continue;
		}

		// Always prevent duplicate sends within the same batch
		if (seenInBatch.has(dispatchHash)) {
			skippedDuplicates24h += 1;
			continue;
		}

		if (!forceResend && recent24hDispatchHashes.has(dispatchHash)) {
			skippedDuplicates24h += 1;
			continue;
		}

		if (
			!forceResend &&
			(recent7dContactSendCounts.get(contactHash) ?? 0) >= maxWeeklyPerContact
		) {
			skippedFrequencyCap += 1;
			continue;
		}

		seenInBatch.add(dispatchHash);
		acceptedDispatchHashes.push(dispatchHash);
		acceptedContactHashes.push(contactHash);
		eligible.push(r);
	}

	return {
		eligible,
		skippedUnreachable,
		skippedOptOuts,
		skippedDuplicates24h,
		skippedFrequencyCap,
		acceptedDispatchHashes,
		acceptedContactHashes,
		engine_version: MARKETING_GUARDRAILS_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}

/**
 * Purpose: Canonical deduplication engine shared across all Partner Portal audience screens.
 * Inputs: Ordered list of candidates (priority order: client -> agent_lead -> prospect_client -> prospect_lead -> proposal).
 * Outputs: Deduplicated array preserving unreachable items for UI-level reachability filtering.
 * Edge cases: Hand-picked `agent_lead` rows only skip on duplicate normalized name so distinct
 *             family/household members sharing a phone number are preserved (36/36).
 */
export function deduplicateUnifiedAudience<T extends AudienceDedupCandidate>(
	items: T[],
): T[] {
	const seenPhones = new Set<string>();
	const seenEmails = new Set<string>();
	const seenNames = new Set<string>();
	const result: T[] = [];

	for (const item of items) {
		const pKey = normalizePhoneLast10(item.phone);
		const eKey = normalizeEmail(item.email);
		const nKey = normalizeName(item.name);

		const isDuplicate =
			item.origin === "agent_lead"
				? !!nKey && seenNames.has(nKey)
				: (!!pKey && seenPhones.has(pKey)) ||
					(!!eKey && seenEmails.has(eKey)) ||
					(!!nKey && seenNames.has(nKey));

		if (isDuplicate) {
			continue;
		}

		if (pKey) seenPhones.add(pKey);
		if (eKey) seenEmails.add(eKey);
		if (nKey) seenNames.add(nKey);
		result.push(item);
	}

	return result;
}

export {
	SEBI_MARKETING_LINTER_VERSION,
	type SebiLintInput,
	type SebiLintResult,
	type SebiLintSeverity,
	type SebiLintViolation,
	lintMarketingCopy,
} from "./sebi-marketing-linter";
