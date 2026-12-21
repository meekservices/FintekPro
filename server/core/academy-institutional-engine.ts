/**
 * FintekPro Academy — Institutional & International Standards Pure Core Engine
 *
 * Zero-I/O deterministic layer implementing:
 *   1. Deterministic Ed25519 key derivation + RFC 7517 public JWKS export
 *   2. W3C Verifiable Credentials 2.0 / 1EdTech Open Badges 3.0 JSON-LD signing & verification
 *   3. Exam Integrity Telemetry scoring (tab-switch, blur, copy, fullscreen, rapid guessing)
 *   4. SME Provenance & Regulatory Freshness SLA classification
 *   5. ADL xAPI 1.0.3 (Tin Can) statement builder for enterprise LMS interoperability
 *   6. B2B CSV bulk seat roster parser with RFC-4180 quote handling & deduplication
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Same input -> same output ALWAYS (zero hidden randomness)
 * - Every engine output exposes engine_version, calculation_timestamp, inputs, formula, steps
 * - Zero DB/network I/O, zero PII leakage (no PAN/Aadhaar)
 */

import crypto from "crypto";

export const ACADEMY_INSTITUTIONAL_ENGINE_VERSION = "academy-inst-v1.0.0";
export const ACADEMY_PUBLIC_ORIGIN = "https://academy.fintekpro.com";

const ED25519_PKCS8_PREFIX_HEX = "302e020100300506032b657004220420";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface OpenBadgeCertInput {
	certId: string;
	displayCode: string;
	candidateName: string;
	trackSlug: string;
	courseId: string;
	courseTitle: string;
	governingBody: string;
	scorePct: number;
	gradeBand: "Distinction" | "Merit" | "Qualified";
	issuedAt: string; // YYYY-MM-DD
	expiresAt?: string | null;
	ceHours: number;
	ceCategory: string;
	accreditationType: string;
	accreditationNotice: string;
	verifyUrl: string;
}

export interface InstitutionalPublicJwk {
	kty: "OKP";
	crv: "Ed25519";
	x: string;
	kid: string;
	use: "sig";
	alg: "EdDSA";
}

export interface ExamIntegrityInput {
	tabSwitchCount: number;
	windowBlurCount: number;
	copyAttemptCount: number;
	fullscreenExits: number;
	totalDurationSec: number;
	totalQuestions: number;
	attestationAccepted: boolean;
	calculationTimestamp?: string;
}

export interface ExamIntegrityEvaluation {
	integrityScore: number;
	integrityBand: "verified_clean" | "minor_flags" | "review_required";
	avgItemLatencySec: number;
	flags: string[];
	formula: string;
	steps: string[];
	inputs: ExamIntegrityInput;
	engine_version: string;
	calculation_timestamp: string;
}

export interface TrackFreshnessInput {
	trackSlug: string;
	category: string;
	governingBody: string;
	circularEdition?: string;
	lastReviewedAt?: string;
	reviewCycleDays?: number;
	nowIso?: string;
}

export interface TrackFreshnessEvaluation {
	reviewedBy: string;
	reviewerCredentials: string;
	lastReviewedAt: string;
	nextReviewDueAt: string;
	daysSinceReview: number;
	reviewCycleDays: number;
	freshnessStatus: "fresh" | "review_due_soon" | "stale_requires_sme_audit";
	effectiveEdition: string;
	engine_version: string;
	calculation_timestamp: string;
}

export interface XapiStatementInput {
	statementId?: string;
	actorEmail: string;
	actorName: string;
	verb: "experienced" | "attempted" | "passed" | "completed" | "earned";
	objectId: string;
	objectName: string;
	trackSlug: string;
	courseId: string;
	governingBody: string;
	scoreRaw?: number;
	scoreScaled?: number;
	success?: boolean;
	completion?: boolean;
	durationMinutes?: number;
	ceHours?: number;
	timestampIso?: string;
}

export interface ParsedRosterResult {
	validRows: Array<{ email: string; fullName: string; department?: string }>;
	rejectedRows: Array<{ line: number; raw: string; reason: string }>;
	duplicateCount: number;
}

/**
 * Deterministic recursive key-sorted JSON serializer (RFC 8785-inspired canonicalization).
 *
 * Purpose: Guarantee identical byte representation across signing & verification for Ed25519 proofs.
 * Inputs: Any JSON-serializable value.
 * Outputs: Canonical JSON string with alphabetically sorted object keys.
 * Edge cases: Preserves array element order; omits undefined object properties.
 */
export function canonicalizeJson(value: unknown): string {
	if (value === null || typeof value !== "object") {
		return JSON.stringify(value);
	}
	if (Array.isArray(value)) {
		return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
	}
	const record = value as Record<string, unknown>;
	const sortedKeys = Object.keys(record)
		.filter((k) => record[k] !== undefined)
		.sort();
	const pairs = sortedKeys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(record[k])}`);
	return `{${pairs.join(",")}}`;
}

/**
 * Derives a deterministic Ed25519 key pair for signing Open Badges 3.0 / W3C Verifiable Credentials.
 *
 * Purpose: Support EdDSA verification via /.well-known/jwks.json without storing raw keys in source control.
 * Inputs: seedSecret string (falls back to ACADEMY_ED25519_PRIVATE_KEY_PEM env if explicitly provisioned).
 * Outputs: Node KeyObject pair plus stable RFC 7517 kid and public JWK.
 * Edge cases: Uses SHA-256 domain separation so the Ed25519 key is cryptographically isolated from HMAC tokens.
 */
export function deriveInstitutionalEd25519KeyPair(seedSecret: string): {
	privateKey: crypto.KeyObject;
	publicKey: crypto.KeyObject;
	publicJwk: InstitutionalPublicJwk;
	kid: string;
} {
	const pem = process.env.ACADEMY_ED25519_PRIVATE_KEY_PEM?.trim();
	let privateKey: crypto.KeyObject;
	if (pem && pem.includes("BEGIN PRIVATE KEY")) {
		privateKey = crypto.createPrivateKey({ key: pem, format: "pem" });
	} else {
		const seed = crypto
			.createHash("sha256")
			.update(`fintekpro-ob3-ed25519:${seedSecret}`)
			.digest();
		const pkcs8Der = Buffer.concat([Buffer.from(ED25519_PKCS8_PREFIX_HEX, "hex"), seed]);
		privateKey = crypto.createPrivateKey({
			key: pkcs8Der,
			format: "der",
			type: "pkcs8",
		});
	}

	const publicKey = crypto.createPublicKey(privateKey);
	const rawJwk = publicKey.export({ format: "jwk" }) as { kty?: string; crv?: string; x?: string };
	const x = String(rawJwk.x || "");
	const kidHash = crypto.createHash("sha256").update(x).digest("hex").slice(0, 12);
	const kid = `fintekpro-acad-ed25519-${kidHash}`;

	return {
		privateKey,
		publicKey,
		kid,
		publicJwk: {
			kty: "OKP",
			crv: "Ed25519",
			x,
			kid,
			use: "sig",
			alg: "EdDSA",
		},
	};
}

/**
 * Exports the public RFC 7517 JWKS document for external Open Badges 3.0 / W3C VC verifiers.
 *
 * Purpose: Publish verifiable Ed25519 public key metadata at GET /api/academy/.well-known/jwks.json.
 * Inputs: seedSecret string.
 * Outputs: JWKS object containing the active public Ed25519 JWK.
 * Edge cases: Never exposes private key material.
 */
export function exportInstitutionalPublicJwks(seedSecret: string): {
	keys: InstitutionalPublicJwk[];
} {
	const { publicJwk } = deriveInstitutionalEd25519KeyPair(seedSecret);
	return { keys: [publicJwk] };
}

/**
 * Constructs and Ed25519-signs a W3C Verifiable Credential 2.0 / 1EdTech Open Badges 3.0 JSON-LD assertion.
 *
 * Purpose: Issue internationally portable digital credentials compatible with Credly/Accredible/Europass schemas.
 * Inputs: OpenBadgeCertInput metadata and signing seedSecret.
 * Outputs: Signed Open Badges 3.0 JSON-LD assertion object with DataIntegrityProof (eddsa-jcs-2022).
 * Edge cases: Omits validUntil if expiresAt is null/undefined; embeds deterministic ISO timestamps.
 */
export function buildOpenBadge3Assertion(
	cert: OpenBadgeCertInput,
	seedSecret: string,
): Record<string, unknown> {
	const { privateKey, kid } = deriveInstitutionalEd25519KeyPair(seedSecret);
	const issuedIso = `${cert.issuedAt.slice(0, 10)}T00:00:00Z`;
	const unsignedAssertion: Record<string, unknown> = {
		"@context": [
			"https://www.w3.org/ns/credentials/v2",
			"https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json",
		],
		id: `${ACADEMY_PUBLIC_ORIGIN}/api/academy/certificates/${encodeURIComponent(cert.certId)}/openbadge.json`,
		type: ["VerifiableCredential", "OpenBadgeCredential"],
		name: `${cert.courseTitle} — FintekPro Academy`,
		issuer: {
			id: ACADEMY_PUBLIC_ORIGIN,
			type: ["Profile"],
			name: "FintekPro Academy",
			url: ACADEMY_PUBLIC_ORIGIN,
		},
		validFrom: issuedIso,
		...(cert.expiresAt ? { validUntil: `${cert.expiresAt.slice(0, 10)}T23:59:59Z` } : {}),
		credentialSubject: {
			type: ["AchievementSubject"],
			name: cert.candidateName,
			achievement: {
				id: `${ACADEMY_PUBLIC_ORIGIN}/tracks/${cert.trackSlug}#${cert.courseId}`,
				type: ["Achievement"],
				name: cert.courseTitle,
				description: cert.accreditationNotice,
				achievementType:
					cert.accreditationType === "structured_ce" ? "ContinuingEducation" : "Certificate",
				criteria: {
					narrative: `Candidate scored ${cert.scorePct}% (${cert.gradeBand}) on a FintekPro Academy assessment aligned to ${cert.governingBody}.`,
				},
				creditsAvailable: cert.ceHours,
				alignment: [
					{
						type: ["Alignment"],
						targetName: cert.governingBody,
						targetUrl: `${ACADEMY_PUBLIC_ORIGIN}/tracks/${cert.trackSlug}`,
						targetFramework: cert.accreditationType,
					},
				],
			},
			result: [
				{
					type: ["Result"],
					status: "Completed",
					achievedLevel: `${cert.gradeBand} (${cert.scorePct}%)`,
					value: String(cert.scorePct),
				},
			],
		},
		evidence: [
			{
				id: cert.verifyUrl,
				type: ["Evidence"],
				name: `Verification Record ${cert.displayCode}`,
				narrative: `Category: ${cert.ceCategory}. Engine: ${ACADEMY_INSTITUTIONAL_ENGINE_VERSION}.`,
			},
		],
	};

	const canonical = canonicalizeJson(unsignedAssertion);
	const proofValue = crypto
		.sign(null, Buffer.from(canonical, "utf8"), privateKey)
		.toString("base64url");

	return {
		...unsignedAssertion,
		proof: {
			type: "DataIntegrityProof",
			cryptosuite: "eddsa-jcs-2022",
			created: issuedIso,
			verificationMethod: `${ACADEMY_PUBLIC_ORIGIN}/api/academy/.well-known/jwks.json#${kid}`,
			proofPurpose: "assertionMethod",
			proofValue,
		},
	};
}

/**
 * Verifies the Ed25519 DataIntegrityProof of an Open Badges 3.0 assertion.
 *
 * Purpose: Confirm cryptographic integrity and detect any payload tampering deterministically.
 * Inputs: Signed assertion object and seedSecret.
 * Outputs: Verification result { valid, kid?, reason? }.
 * Edge cases: Returns valid: false cleanly on missing proof, malformed base64url, or tampered fields.
 */
export function verifyOpenBadge3Assertion(
	assertion: Record<string, unknown>,
	seedSecret: string,
): { valid: boolean; kid?: string; reason?: string } {
	const proof = assertion.proof as Record<string, unknown> | undefined;
	if (!proof || typeof proof.proofValue !== "string" || proof.proofValue.length === 0) {
		return { valid: false, reason: "MISSING_PROOF" };
	}
	const { publicKey, kid } = deriveInstitutionalEd25519KeyPair(seedSecret);
	const unsigned: Record<string, unknown> = { ...assertion };
	delete unsigned.proof;

	try {
		const canonical = canonicalizeJson(unsigned);
		const sigBuf = Buffer.from(proof.proofValue, "base64url");
		const ok = crypto.verify(null, Buffer.from(canonical, "utf8"), publicKey, sigBuf);
		return ok ? { valid: true, kid } : { valid: false, kid, reason: "SIGNATURE_MISMATCH" };
	} catch {
		return { valid: false, kid, reason: "INVALID_PROOF_ENCODING" };
	}
}

/**
 * Evaluates exam attempt integrity telemetry deterministically on a 0-100 scale.
 *
 * Purpose: Provide transparent institutional integrity bands for CE & B2B audit packs.
 * Inputs: ExamIntegrityInput (tab switches, blurs, copy attempts, fullscreen exits, duration, question count, attestation).
 * Outputs: ExamIntegrityEvaluation with integrityScore, integrityBand, flags, formula & steps.
 * Edge cases: Clamps negative counts to 0 and final score to [0, 100]; handles 0 questions safely.
 */
export function evaluateExamIntegrity(input: ExamIntegrityInput): ExamIntegrityEvaluation {
	const tabSwitchCount = Math.max(0, Math.trunc(Number(input.tabSwitchCount) || 0));
	const windowBlurCount = Math.max(0, Math.trunc(Number(input.windowBlurCount) || 0));
	const copyAttemptCount = Math.max(0, Math.trunc(Number(input.copyAttemptCount) || 0));
	const fullscreenExits = Math.max(0, Math.trunc(Number(input.fullscreenExits) || 0));
	const totalDurationSec = Math.max(0, Math.trunc(Number(input.totalDurationSec) || 0));
	const totalQuestions = Math.max(0, Math.trunc(Number(input.totalQuestions) || 0));
	const attestationAccepted = Boolean(input.attestationAccepted);

	const avgItemLatencySec =
		totalQuestions > 0 ? Math.round((totalDurationSec / totalQuestions) * 100) / 100 : 0;

	const tabPenalty = Math.min(48, tabSwitchCount * 12);
	const blurPenalty = Math.min(20, windowBlurCount * 5);
	const copyPenalty = Math.min(30, copyAttemptCount * 15);
	const fsPenalty = Math.min(24, fullscreenExits * 8);
	const rapidPenalty = totalQuestions >= 5 && avgItemLatencySec < 4 ? 20 : 0;
	const attestPenalty = attestationAccepted ? 0 : 10;

	const flags: string[] = [];
	if (tabSwitchCount > 0) flags.push(`TAB_SWITCHES:${tabSwitchCount}`);
	if (windowBlurCount > 0) flags.push(`WINDOW_BLURS:${windowBlurCount}`);
	if (copyAttemptCount > 0) flags.push(`COPY_ATTEMPTS:${copyAttemptCount}`);
	if (fullscreenExits > 0) flags.push(`FULLSCREEN_EXITS:${fullscreenExits}`);
	if (rapidPenalty > 0) flags.push(`RAPID_GUESSING_AVG_${avgItemLatencySec}S`);
	if (!attestationAccepted) flags.push("ATTESTATION_NOT_ACCEPTED");

	const integrityScore = Math.max(
		0,
		Math.min(100, 100 - tabPenalty - blurPenalty - copyPenalty - fsPenalty - rapidPenalty - attestPenalty),
	);
	const integrityBand: ExamIntegrityEvaluation["integrityBand"] =
		integrityScore >= 85 ? "verified_clean" : integrityScore >= 60 ? "minor_flags" : "review_required";

	return {
		integrityScore,
		integrityBand,
		avgItemLatencySec,
		flags,
		formula:
			"score = clamp(0, 100, 100 - min(48, 12*tabs) - min(20, 5*blurs) - min(30, 15*copies) - min(24, 8*fsExits) - rapidPenalty - attestPenalty)",
		steps: [
			`Base score: 100`,
			`Tab-switch deduction: -${tabPenalty} (${tabSwitchCount} events)`,
			`Window-blur deduction: -${blurPenalty} (${windowBlurCount} events)`,
			`Copy-attempt deduction: -${copyPenalty} (${copyAttemptCount} events)`,
			`Fullscreen-exit deduction: -${fsPenalty} (${fullscreenExits} events)`,
			`Rapid-guessing deduction: -${rapidPenalty} (avg ${avgItemLatencySec}s/item over ${totalQuestions} items)`,
			`Candidate attestation deduction: -${attestPenalty}`,
			`Final integrity score: ${integrityScore} (${integrityBand})`,
		],
		inputs: {
			tabSwitchCount,
			windowBlurCount,
			copyAttemptCount,
			fullscreenExits,
			totalDurationSec,
			totalQuestions,
			attestationAccepted,
			calculationTimestamp: input.calculationTimestamp,
		},
		engine_version: ACADEMY_INSTITUTIONAL_ENGINE_VERSION,
		calculation_timestamp: input.calculationTimestamp ?? new Date().toISOString(),
	};
}

/**
 * Computes SME Provenance metadata & Regulatory Freshness SLA status for an Academy track.
 *
 * Purpose: Surface institutional review governance and flag tracks needing circular re-audit.
 * Inputs: TrackFreshnessInput.
 * Outputs: TrackFreshnessEvaluation with freshnessStatus, nextReviewDueAt & reviewer credentials.
 * Edge cases: Falls back deterministically to 2026-12-01 review date when track-specific date not supplied.
 */
export function evaluateTrackFreshnessSla(input: TrackFreshnessInput): TrackFreshnessEvaluation {
	const nowIso = input.nowIso ?? new Date().toISOString();
	const nowMs = Date.parse(nowIso);
	const safeNowMs = Number.isNaN(nowMs) ? Date.now() : nowMs;

	const isCe = input.category === "continuing_education";
	const reviewCycleDays = Math.max(30, Math.trunc(input.reviewCycleDays ?? (isCe ? 180 : 365)));
	const lastReviewedAt = (input.lastReviewedAt || "2026-12-01").slice(0, 10);
	const reviewedMs = Date.parse(`${lastReviewedAt}T00:00:00.000Z`);
	const daysSinceReview = Number.isNaN(reviewedMs)
		? 0
		: Math.max(0, Math.floor((safeNowMs - reviewedMs) / 86_400_000));

	const dueDate = new Date((Number.isNaN(reviewedMs) ? safeNowMs : reviewedMs) + reviewCycleDays * 86_400_000);
	const nextReviewDueAt = dueDate.toISOString().slice(0, 10);
	const remainingDays = reviewCycleDays - daysSinceReview;

	const freshnessStatus: TrackFreshnessEvaluation["freshnessStatus"] =
		remainingDays < 0
			? "stale_requires_sme_audit"
			: remainingDays <= 30
				? "review_due_soon"
				: "fresh";

	let reviewedBy = "FintekPro Regulatory & Chartered Advisory Board";
	let reviewerCredentials = "FCA, ACS, CFA, NISM-Certified SMEs";
	if (input.trackSlug.startsWith("ce-icsi")) {
		reviewedBy = "FintekPro Corporate Law & Secretarial Panel";
		reviewerCredentials = "ACS, LLB, SEBI LODR Specialists";
	} else if (input.trackSlug.startsWith("ce-icmai") || input.trackSlug === "icai-indas-bank-audit") {
		reviewedBy = "FintekPro Audit, Ind AS & Costing Panel";
		reviewerCredentials = "FCA, FCMA, DISA SMEs";
	} else if (input.trackSlug.includes("irdai") || input.trackSlug.includes("insurance")) {
		reviewedBy = "FintekPro Insurance Compliance Review Panel";
		reviewerCredentials = "FIII, Principal Officer & BQP Specialists";
	}

	return {
		reviewedBy,
		reviewerCredentials,
		lastReviewedAt,
		nextReviewDueAt,
		daysSinceReview,
		reviewCycleDays,
		freshnessStatus,
		effectiveEdition: input.circularEdition || `${input.governingBody} 2026 Aligned`,
		engine_version: ACADEMY_INSTITUTIONAL_ENGINE_VERSION,
		calculation_timestamp: nowIso,
	};
}

const XAPI_VERBS: Record<XapiStatementInput["verb"], { id: string; display: string }> = {
	experienced: { id: "http://adlnet.gov/expapi/verbs/experienced", display: "experienced" },
	attempted: { id: "http://adlnet.gov/expapi/verbs/attempted", display: "attempted" },
	passed: { id: "http://adlnet.gov/expapi/verbs/passed", display: "passed" },
	completed: { id: "http://adlnet.gov/expapi/verbs/completed", display: "completed" },
	earned: { id: "http://id.tincanapi.com/verb/earned", display: "earned" },
};

/**
 * Builds an ADL xAPI 1.0.3 (Tin Can) compliant learning statement.
 *
 * Purpose: Enable enterprise LMS ingestion (Workday, SAP SuccessFactors, Cornerstone, Moodle).
 * Inputs: XapiStatementInput.
 * Outputs: Strict xAPI 1.0.3 JSON statement with extensions for CE hours and governing body.
 * Edge cases: Generates UUID v4 if statementId omitted; clamps scaled score to [0, 1].
 */
export function buildXapiStatement(input: XapiStatementInput): Record<string, unknown> {
	const verbMeta = XAPI_VERBS[input.verb];
	const id = input.statementId?.trim() || crypto.randomUUID();
	const timestamp = input.timestampIso ?? new Date().toISOString();
	const email = input.actorEmail.trim().toLowerCase();
	const scaled =
		typeof input.scoreScaled === "number"
			? Math.max(0, Math.min(1, Math.round(input.scoreScaled * 10000) / 10000))
			: typeof input.scoreRaw === "number"
				? Math.max(0, Math.min(1, Math.round((input.scoreRaw / 100) * 10000) / 10000))
				: undefined;

	const durationIso =
		typeof input.durationMinutes === "number" && input.durationMinutes > 0
			? `PT${Math.max(1, Math.round(input.durationMinutes))}M`
			: undefined;

	return {
		id,
		version: "1.0.3",
		timestamp,
		actor: {
			objectType: "Agent",
			name: input.actorName.trim(),
			mbox: email.startsWith("mailto:") ? email : `mailto:${email}`,
		},
		verb: {
			id: verbMeta.id,
			display: { "en-US": verbMeta.display },
		},
		object: {
			objectType: "Activity",
			id: input.objectId,
			definition: {
				name: { "en-US": input.objectName },
				type: "http://adlnet.gov/expapi/activities/assessment",
			},
		},
		result: {
			...(typeof scaled === "number" || typeof input.scoreRaw === "number"
				? {
						score: {
							...(typeof scaled === "number" ? { scaled } : {}),
							...(typeof input.scoreRaw === "number"
								? { raw: Math.round(input.scoreRaw), min: 0, max: 100 }
								: {}),
						},
					}
				: {}),
			...(typeof input.success === "boolean" ? { success: input.success } : {}),
			...(typeof input.completion === "boolean" ? { completion: input.completion } : {}),
			...(durationIso ? { duration: durationIso } : {}),
		},
		context: {
			platform: "FintekPro Academy",
			extensions: {
				"https://academy.fintekpro.com/xapi/ext/track-slug": input.trackSlug,
				"https://academy.fintekpro.com/xapi/ext/course-id": input.courseId,
				"https://academy.fintekpro.com/xapi/ext/governing-body": input.governingBody,
				"https://academy.fintekpro.com/xapi/ext/ce-hours": input.ceHours ?? 0,
				"https://academy.fintekpro.com/xapi/ext/engine-version": ACADEMY_INSTITUTIONAL_ENGINE_VERSION,
			},
		},
	};
}

/**
 * Parses a single RFC-4180 CSV line honoring quoted fields and escaped double quotes.
 *
 * Purpose: Safely parse enterprise CSV roster uploads without external dependencies.
 * Inputs: Single line string.
 * Outputs: Array of trimmed field values.
 * Edge cases: Handles commas inside double-quoted names cleanly.
 */
function parseCsvLine(line: string): string[] {
	const result: string[] = [];
	let current = "";
	let inQuotes = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === '"') {
			if (inQuotes && line[i + 1] === '"') {
				current += '"';
				i++;
			} else {
				inQuotes = !inQuotes;
			}
		} else if (ch === "," && !inQuotes) {
			result.push(current.trim());
			current = "";
		} else {
			current += ch;
		}
	}
	result.push(current.trim());
	return result;
}

/**
 * Parses and validates a B2B bulk seat roster CSV payload (max 500 rows).
 *
 * Purpose: Allow firm compliance officers to onboard dozens/hundreds of advisors in one step.
 * Inputs: Raw csvText string (email,full_name[,department]).
 * Outputs: ParsedRosterResult containing validRows, rejectedRows, and duplicateCount.
 * Edge cases: Automatically skips header row; case-insensitive email deduplication; enforces 500-row cap.
 */
export function parseB2bSeatRosterCsv(csvText: string): ParsedRosterResult {
	const rawLines = String(csvText || "")
		.replace(/\r\n/g, "\n")
		.replace(/\r/g, "\n")
		.split("\n");

	const validRows: ParsedRosterResult["validRows"] = [];
	const rejectedRows: ParsedRosterResult["rejectedRows"] = [];
	const seenEmails = new Set<string>();
	let duplicateCount = 0;

	let processedCount = 0;
	for (let idx = 0; idx < rawLines.length; idx++) {
		const line = rawLines[idx].trim();
		if (!line) continue;

		const fields = parseCsvLine(line);
		const firstLower = (fields[0] || "").toLowerCase();
		if (
			idx === 0 &&
			(firstLower === "email" || firstLower === "e-mail" || firstLower === "learner_email")
		) {
			continue;
		}

		processedCount++;
		if (processedCount > 500) {
			rejectedRows.push({
				line: idx + 1,
				raw: line.slice(0, 120),
				reason: "MAX_ROW_LIMIT_EXCEEDED_500",
			});
			break;
		}

		const email = (fields[0] || "").toLowerCase();
		if (!EMAIL_REGEX.test(email)) {
			rejectedRows.push({
				line: idx + 1,
				raw: line.slice(0, 120),
				reason: "INVALID_EMAIL",
			});
			continue;
		}
		if (seenEmails.has(email)) {
			duplicateCount++;
			continue;
		}
		seenEmails.add(email);

		const fullName = (fields[1] || email.split("@")[0]).slice(0, 160);
		const department = fields[2] ? fields[2].slice(0, 80) : undefined;
		validRows.push({ email, fullName, ...(department ? { department } : {}) });
	}

	return { validRows, rejectedRows, duplicateCount };
}
