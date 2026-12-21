/**
 * FintekPro Academy — Tamper-Evident Verifiable Digital Certificates & Registry Service
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Stateless HMAC-SHA256 signed credentials (fail-closed if no signing secret in production)
 * - Backed by persistent `academy_certificates` registry for auditability, revocation & CE transcripts
 * - Zero PII leakage (never embeds PAN/Aadhaar/raw email in token)
 * - Generates official LinkedIn "Add to Profile" certification URL + public /verify/:certId URL
 * - Exposes engine_version, calculation_timestamp & explicit accreditation classification
 */

import crypto from "crypto";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { eq, sql } from "drizzle-orm";
import { academyCertificates } from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";
import { ACADEMY_TRACKS } from "./academy-tracks-service";
import {
	buildOpenBadge3Assertion,
	exportInstitutionalPublicJwks,
	verifyOpenBadge3Assertion,
} from "../core/academy-institutional-engine";

export const ACADEMY_CERT_ENGINE_VERSION = "academy-cert-v1.1.0";
const ACADEMY_PUBLIC_ORIGIN = "https://academy.fintekpro.com";

export type AcademyCeCategory = "technical" | "ethics" | "regulatory" | "aml_compliance";
export type AcademyAccreditationType = "structured_ce" | "unstructured_cpd" | "exam_prep";

export const ACCREDITATION_NOTICES: Record<AcademyAccreditationType, string> = {
	structured_ce:
		"FintekPro Academy Structured Professional Development (Continuing Education). Independent educational credit; not an official NISM/ICAI/FPSB/CFA Institute/IRDAI statutory CPE certificate unless synced via official LTI/xAPI.",
	unstructured_cpd:
		"FintekPro Academy Unstructured CPD / Internal Compliance Learning. Suitable for self-declaration logs where permitted by your certifying body.",
	exam_prep:
		"FintekPro Academy Readiness & Exam-Prep Completion Credential. Independent assessment; official certification exams are conducted solely by the respective statutory body.",
};

export interface IssueAcademyCertificateInput {
	candidateName: string;
	trackSlug: string;
	courseId?: string;
	scorePct: number;
	issuedAt?: string;
	ceHours?: number;
	ceCategory?: AcademyCeCategory;
	accreditationType?: AcademyAccreditationType;
	expiresAt?: string | null;
}

export interface VerifiedAcademyCertificate {
	valid: boolean;
	certId: string;
	displayCode: string;
	candidateName: string;
	trackSlug: string;
	courseId: string;
	courseTitle: string;
	governingBody: string;
	scorePct: number;
	gradeBand: "Distinction" | "Merit" | "Qualified";
	issuedAt: string;
	expiresAt: string | null;
	ceHours: number;
	ceCategory: AcademyCeCategory;
	accreditationType: AcademyAccreditationType;
	accreditationNotice: string;
	revoked: boolean;
	revocationReason: string | null;
	verifyUrl: string;
	linkedinAddUrl: string;
	engine_version: string;
	calculation_timestamp: string;
}

interface CompactCertPayload {
	n: string; // candidateName
	t: string; // trackSlug
	c: string; // courseId
	s: number; // scorePct
	d: string; // YYYY-MM-DD
	h?: number; // ceHours
	k?: AcademyCeCategory; // ceCategory
	a?: AcademyAccreditationType; // accreditationType
}

let certTableBootstrapped = false;

async function ensureCertificatesTable(): Promise<void> {
	if (certTableBootstrapped) return;
	await db.execute(sql`
		CREATE TABLE IF NOT EXISTS academy_certificates (
			id SERIAL PRIMARY KEY,
			cert_id VARCHAR(512) NOT NULL UNIQUE,
			display_code VARCHAR(96) NOT NULL,
			user_id VARCHAR(128),
			candidate_name VARCHAR(120) NOT NULL,
			track_slug VARCHAR(64) NOT NULL,
			course_id VARCHAR(64) NOT NULL,
			course_title VARCHAR(240) NOT NULL,
			governing_body VARCHAR(160) NOT NULL,
			score_pct INTEGER NOT NULL,
			grade_band VARCHAR(24) NOT NULL,
			ce_hours NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
			ce_category VARCHAR(32) NOT NULL DEFAULT 'technical',
			accreditation_type VARCHAR(32) NOT NULL DEFAULT 'exam_prep',
			attempt_session_id VARCHAR(96),
			issued_at VARCHAR(16) NOT NULL,
			expires_at VARCHAR(16),
			revoked_at TIMESTAMPTZ,
			revocation_reason TEXT,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			source VARCHAR(16) NOT NULL DEFAULT 'api'
		)
	`);
	certTableBootstrapped = true;
}

/**
 * Resolves the HMAC-SHA256 certificate signing secret.
 * Fail-closed in production to prevent forged credentials.
 *
 * Purpose: Provide deterministic signing secret for Academy digital certificates.
 * Inputs: Reads environment variables ACADEMY_CERT_SECRET, SESSION_SECRET, JWT_SECRET.
 * Outputs: Non-empty signing secret string.
 * Edge cases: Throws explicit error in production when no secret is configured.
 */
function getSigningSecret(): string {
	const configured =
		process.env.ACADEMY_CERT_SECRET ||
		process.env.SESSION_SECRET ||
		process.env.JWT_SECRET;
	if (configured && configured.trim().length > 0) {
		return configured.trim();
	}
	if (process.env.NODE_ENV === "production") {
		throw new Error(
			"CERT_SECRET_MISSING: ACADEMY_CERT_SECRET (or SESSION_SECRET/JWT_SECRET) must be configured in production.",
		);
	}
	return "fintekpro-academy-hmac-signing-v1";
}

function signCompactPayload(encodedPayload: string): string {
	return crypto
		.createHmac("sha256", getSigningSecret())
		.update(encodedPayload)
		.digest("base64url")
		.slice(0, 16);
}

function resolveCourseMeta(trackSlug: string, courseId?: string): {
	trackSlug: string;
	courseId: string;
	courseTitle: string;
	governingBody: string;
	defaultCeHours: number;
	defaultCeCategory: AcademyCeCategory;
	defaultAccreditationType: AcademyAccreditationType;
} | null {
	const normTrack = trackSlug.trim().toLowerCase();
	const track = ACADEMY_TRACKS.find((t) => t.slug === normTrack);
	if (!track) return null;

	const isCeTrack = track.category === "continuing_education";
	const defaultCeHours = track.ceHours ?? (isCeTrack ? 2 : 0);
	const defaultCeCategory: AcademyCeCategory = track.ceCategory ?? "technical";
	const defaultAccreditationType: AcademyAccreditationType = isCeTrack
		? "structured_ce"
		: "exam_prep";

	if (courseId) {
		const normCourse = courseId.trim().toLowerCase();
		const sc = track.subCourses?.find((x) => x.courseId.toLowerCase() === normCourse);
		if (sc) {
			return {
				trackSlug: track.slug,
				courseId: sc.courseId,
				courseTitle: sc.title,
				governingBody: track.governingBody,
				defaultCeHours,
				defaultCeCategory,
				defaultAccreditationType,
			};
		}
	}

	return {
		trackSlug: track.slug,
		courseId: track.courseId,
		courseTitle: track.name,
		governingBody: track.governingBody,
		defaultCeHours,
		defaultCeCategory,
		defaultAccreditationType,
	};
}

function buildLinkedInAddUrl(params: {
	courseTitle: string;
	issuedDate: string;
	certId: string;
	verifyUrl: string;
}): string {
	const [yearStr, monthStr] = params.issuedDate.split("-");
	const year = Number(yearStr) || new Date().getUTCFullYear();
	const month = Number(monthStr) || new Date().getUTCMonth() + 1;
	const qs = new URLSearchParams({
		startTask: "CERTIFICATION_NAME",
		name: `${params.courseTitle} — FintekPro Academy`,
		organizationName: "FintekPro Academy",
		issueYear: String(year),
		issueMonth: String(month),
		certUrl: params.verifyUrl,
		certId: params.certId,
	});
	return `https://www.linkedin.com/profile/add?${qs.toString()}`;
}

function computeGradeBand(scorePct: number): "Distinction" | "Merit" | "Qualified" {
	if (scorePct >= 85) return "Distinction";
	if (scorePct >= 70) return "Merit";
	return "Qualified";
}

class AcademyCertificateService {
	/**
	 * Synchronously issue a cryptographically signed FintekPro Academy digital certificate.
	 *
	 * Purpose: Enable graduates & verified assessment passers to view and share credentials on LinkedIn.
	 * Inputs: candidateName, trackSlug, optional courseId, scorePct (>= 50), optional CE metadata.
	 * Outputs: VerifiedAcademyCertificate with HMAC-signed certId, verifyUrl & LinkedIn URL.
	 * Edge cases: Rejects scores below 50% or unknown tracks; throws in production if secret unset.
	 */
	issueCertificate(input: IssueAcademyCertificateInput): VerifiedAcademyCertificate {
		const safeName = input.candidateName.trim().replace(/\s+/g, " ").slice(0, 80);
		if (safeName.length < 2) {
			throw new Error("INVALID_CERT_INPUT: Candidate name must be at least 2 characters.");
		}
		const score = Math.round(Number(input.scorePct));
		if (!Number.isFinite(score) || score < 50 || score > 100) {
			throw new Error(
				"INVALID_CERT_INPUT: Score must be between 50% and 100% to issue a verified certificate.",
			);
		}

		const meta = resolveCourseMeta(input.trackSlug, input.courseId);
		if (!meta) {
			throw new Error(`INVALID_TRACK: Unknown Academy track '${input.trackSlug}'.`);
		}

		const ceHours = Math.max(0, Math.min(100, Number(input.ceHours ?? meta.defaultCeHours)));
		const ceCategory: AcademyCeCategory = input.ceCategory ?? meta.defaultCeCategory;
		const accreditationType: AcademyAccreditationType =
			input.accreditationType ?? meta.defaultAccreditationType;
		const issuedDate = (input.issuedAt ?? new Date().toISOString()).slice(0, 10);

		const compact: CompactCertPayload = {
			n: safeName,
			t: meta.trackSlug,
			c: meta.courseId,
			s: score,
			d: issuedDate,
			h: ceHours > 0 ? ceHours : undefined,
			k: ceHours > 0 ? ceCategory : undefined,
			a: accreditationType,
		};
		const encodedPayload = Buffer.from(JSON.stringify(compact), "utf8").toString("base64url");
		const sig = signCompactPayload(encodedPayload);
		const certId = `FP-ACAD-${encodedPayload}.${sig}`;
		const displayCode = `FP-${meta.courseId.toUpperCase().replace(/[^A-Z0-9]/g, "")}-${sig.slice(0, 8).toUpperCase()}`;
		const verifyUrl = `${ACADEMY_PUBLIC_ORIGIN}/verify/${certId}`;

		return {
			valid: true,
			certId,
			displayCode,
			candidateName: safeName,
			trackSlug: meta.trackSlug,
			courseId: meta.courseId,
			courseTitle: meta.courseTitle,
			governingBody: meta.governingBody,
			scorePct: score,
			gradeBand: computeGradeBand(score),
			issuedAt: issuedDate,
			expiresAt: input.expiresAt ?? null,
			ceHours,
			ceCategory,
			accreditationType,
			accreditationNotice: ACCREDITATION_NOTICES[accreditationType],
			revoked: false,
			revocationReason: null,
			verifyUrl,
			linkedinAddUrl: buildLinkedInAddUrl({
				courseTitle: meta.courseTitle,
				issuedDate,
				certId: displayCode,
				verifyUrl,
			}),
			engine_version: ACADEMY_CERT_ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		};
	}

	/**
	 * Issue and persist a signed certificate into `academy_certificates` for audit & revocation support.
	 *
	 * Purpose: Store authoritative issuance record linked to authenticated userId and attempt session.
	 * Inputs: IssueAcademyCertificateInput + userId + optional attemptSessionId.
	 * Outputs: VerifiedAcademyCertificate.
	 * Edge cases: Gracefully logs warning and still returns signed cert if DB registry is unavailable.
	 */
	async issueAndPersistCertificate(
		input: IssueAcademyCertificateInput & { userId: string; attemptSessionId?: string },
	): Promise<VerifiedAcademyCertificate> {
		const start = Date.now();
		const cert = this.issueCertificate(input);
		try {
			await ensureCertificatesTable();
			await db
				.insert(academyCertificates)
				.values({
					certId: cert.certId,
					displayCode: cert.displayCode,
					userId: input.userId,
					candidateName: cert.candidateName,
					trackSlug: cert.trackSlug,
					courseId: cert.courseId,
					courseTitle: cert.courseTitle,
					governingBody: cert.governingBody,
					scorePct: cert.scorePct,
					gradeBand: cert.gradeBand,
					ceHours: cert.ceHours.toFixed(2),
					ceCategory: cert.ceCategory,
					accreditationType: cert.accreditationType,
					attemptSessionId: input.attemptSessionId ?? null,
					issuedAt: cert.issuedAt,
					expiresAt: cert.expiresAt,
					source: "api",
				})
				.onConflictDoNothing();

			logger.info("ACADEMY_CERT_PERSISTED", {
				event: "ACADEMY_CERT_PERSISTED",
				user_id: input.userId,
				display_code: cert.displayCode,
				track_slug: cert.trackSlug,
				ce_hours: cert.ceHours,
				latency_ms: Date.now() - start,
				status: "ok",
			});
		} catch (err) {
			logger.warn("ACADEMY_CERT_PERSIST_FALLBACK", {
				event: "ACADEMY_CERT_PERSIST_FALLBACK",
				user_id: input.userId,
				error: err instanceof Error ? err.message : "DB write failed",
				latency_ms: Date.now() - start,
				status: "degraded",
			});
		}
		return cert;
	}

	/**
	 * Synchronously verify the HMAC-SHA256 signature of a FintekPro Academy certificate ID.
	 *
	 * Purpose: Fast cryptographic authenticity verification (tamper check).
	 * Inputs: certId string.
	 * Outputs: VerifiedAcademyCertificate if authentic, or null if invalid/tampered.
	 * Edge cases: Uses timing-safe comparison to prevent HMAC timing attacks.
	 */
	verifyCertificate(certId: string): VerifiedAcademyCertificate | null {
		const raw = (certId || "").trim();
		if (!raw.startsWith("FP-ACAD-") || !raw.includes(".")) return null;
		const body = raw.slice("FP-ACAD-".length);
		const dotIdx = body.lastIndexOf(".");
		if (dotIdx <= 0) return null;

		const encodedPayload = body.slice(0, dotIdx);
		const providedSig = body.slice(dotIdx + 1);
		const expectedSig = signCompactPayload(encodedPayload);

		if (providedSig.length !== expectedSig.length) return null;
		const a = Buffer.from(providedSig, "utf8");
		const b = Buffer.from(expectedSig, "utf8");
		if (!crypto.timingSafeEqual(a, b)) return null;

		try {
			const decoded = JSON.parse(
				Buffer.from(encodedPayload, "base64url").toString("utf8"),
			) as Partial<CompactCertPayload>;
			if (
				typeof decoded.n !== "string" ||
				typeof decoded.t !== "string" ||
				typeof decoded.c !== "string" ||
				typeof decoded.s !== "number" ||
				typeof decoded.d !== "string"
			) {
				return null;
			}
			const meta = resolveCourseMeta(decoded.t, decoded.c);
			if (!meta) return null;

			const ceHours = typeof decoded.h === "number" ? decoded.h : meta.defaultCeHours;
			const ceCategory: AcademyCeCategory =
				decoded.k && ["technical", "ethics", "regulatory", "aml_compliance"].includes(decoded.k)
					? decoded.k
					: meta.defaultCeCategory;
			const accreditationType: AcademyAccreditationType =
				decoded.a && ["structured_ce", "unstructured_cpd", "exam_prep"].includes(decoded.a)
					? decoded.a
					: meta.defaultAccreditationType;

			const displayCode = `FP-${meta.courseId.toUpperCase().replace(/[^A-Z0-9]/g, "")}-${providedSig.slice(0, 8).toUpperCase()}`;
			const verifyUrl = `${ACADEMY_PUBLIC_ORIGIN}/verify/${raw}`;

			return {
				valid: true,
				certId: raw,
				displayCode,
				candidateName: decoded.n,
				trackSlug: meta.trackSlug,
				courseId: meta.courseId,
				courseTitle: meta.courseTitle,
				governingBody: meta.governingBody,
				scorePct: decoded.s,
				gradeBand: computeGradeBand(decoded.s),
				issuedAt: decoded.d,
				expiresAt: null,
				ceHours,
				ceCategory,
				accreditationType,
				accreditationNotice: ACCREDITATION_NOTICES[accreditationType],
				revoked: false,
				revocationReason: null,
				verifyUrl,
				linkedinAddUrl: buildLinkedInAddUrl({
					courseTitle: meta.courseTitle,
					issuedDate: decoded.d,
					certId: displayCode,
					verifyUrl,
				}),
				engine_version: ACADEMY_CERT_ENGINE_VERSION,
				calculation_timestamp: new Date().toISOString(),
			};
		} catch {
			return null;
		}
	}

	/**
	 * Verify certificate HMAC signature AND enrich with live DB registry revocation/expiry status.
	 *
	 * Purpose: Power public /verify/:certId endpoint with real-time revocation awareness.
	 * Inputs: certId string.
	 * Outputs: VerifiedAcademyCertificate (with valid=false, revoked=true if revoked) or null if tampered.
	 * Edge cases: Falls back cleanly to HMAC verification if DB registry is unavailable.
	 */
	async verifyCertificateWithRegistry(certId: string): Promise<VerifiedAcademyCertificate | null> {
		const base = this.verifyCertificate(certId);
		if (!base) return null;

		try {
			await ensureCertificatesTable();
			const [row] = await db
				.select()
				.from(academyCertificates)
				.where(eq(academyCertificates.certId, base.certId))
				.limit(1);

			if (!row) return base;

			const revoked = Boolean(row.revokedAt);
			const accreditationType = (["structured_ce", "unstructured_cpd", "exam_prep"].includes(
				row.accreditationType,
			)
				? row.accreditationType
				: base.accreditationType) as AcademyAccreditationType;
			const ceCategory = (["technical", "ethics", "regulatory", "aml_compliance"].includes(
				row.ceCategory,
			)
				? row.ceCategory
				: base.ceCategory) as AcademyCeCategory;

			return {
				...base,
				valid: !revoked,
				revoked,
				revocationReason: row.revocationReason ?? null,
				expiresAt: row.expiresAt ?? null,
				ceHours: Number(row.ceHours ?? base.ceHours),
				ceCategory,
				accreditationType,
				accreditationNotice: ACCREDITATION_NOTICES[accreditationType],
			};
		} catch {
			return base;
		}
	}

	/**
	 * Revoke an issued certificate in the persistent registry (admin/superadmin only).
	 *
	 * Purpose: Invalidate erroneously issued or fraudulent certificates immediately on /verify/:certId.
	 * Inputs: certId, reason string, revokedByUserId.
	 * Outputs: Boolean true if matching registry record was revoked.
	 * Edge cases: Returns false if certificate not present in registry.
	 */
	async revokeCertificate(
		certId: string,
		reason: string,
		revokedByUserId: string,
	): Promise<{ revoked: boolean; certId: string }> {
		const start = Date.now();
		await ensureCertificatesTable();
		const safeReason = reason.trim().slice(0, 500) || "Revoked by FintekPro Academy administrator";
		const updated = await db
			.update(academyCertificates)
			.set({
				revokedAt: new Date(),
				revocationReason: safeReason,
				updatedAt: new Date(),
				source: "api",
			})
			.where(eq(academyCertificates.certId, certId.trim()))
			.returning({ id: academyCertificates.id });

		const didRevoke = updated.length > 0;
		logger.info("ACADEMY_CERT_REVOKED", {
			event: "ACADEMY_CERT_REVOKED",
			user_id: revokedByUserId,
			revoked: didRevoke,
			latency_ms: Date.now() - start,
			status: didRevoke ? "ok" : "not_found",
		});
		return { revoked: didRevoke, certId: certId.trim() };
	}

	/**
	 * Exports the public RFC 7517 Ed25519 JWKS for external Open Badges 3.0 / W3C VC verifiers.
	 *
	 * Purpose: Serve verifiable public key metadata at GET /api/academy/.well-known/jwks.json.
	 * Inputs: None (uses configured signing secret / optional Ed25519 PEM).
	 * Outputs: Public JWKS JSON object.
	 * Edge cases: Throws in production if no signing secret is configured.
	 */
	getPublicJwks() {
		return exportInstitutionalPublicJwks(getSigningSecret());
	}

	/**
	 * Generates an Ed25519-signed W3C Verifiable Credential / Open Badges 3.0 JSON-LD assertion.
	 *
	 * Purpose: Provide portable machine-verifiable credentials compatible with Credly/Accredible/Europass.
	 * Inputs: certId token string.
	 * Outputs: Status discriminated result ("invalid" | "revoked" | "valid") with signed assertion.
	 * Edge cases: Rejects tampered or revoked certificates before returning assertion.
	 */
	async getOpenBadge3ForCertificate(certId: string): Promise<
		| { status: "invalid" }
		| { status: "revoked"; cert: VerifiedAcademyCertificate }
		| { status: "valid"; cert: VerifiedAcademyCertificate; assertion: Record<string, unknown> }
	> {
		const cert = await this.verifyCertificateWithRegistry(certId);
		if (!cert) return { status: "invalid" };
		if (cert.revoked) return { status: "revoked", cert };
		const assertion = buildOpenBadge3Assertion(cert, getSigningSecret());
		return { status: "valid", cert, assertion };
	}

	/**
	 * Verifies an Open Badges 3.0 assertion signature against the active institutional Ed25519 key.
	 *
	 * Purpose: Programmatic verification helper for tests & partner verifiers.
	 * Inputs: Signed assertion JSON-LD object.
	 * Outputs: { valid, kid?, reason? }.
	 * Edge cases: Returns valid: false cleanly on tampered payloads.
	 */
	verifyOpenBadge3(assertion: Record<string, unknown>) {
		return verifyOpenBadge3Assertion(assertion, getSigningSecret());
	}

	/**
	 * Renders a print-grade landscape A4 PDF certificate with embedded scannable QR code.
	 *
	 * Purpose: Give professionals an audit-ready downloadable PDF for ICAI/ICSI/ICMAI/HR filings.
	 * Inputs: VerifiedAcademyCertificate.
	 * Outputs: Buffer containing valid PDF bytes.
	 * Edge cases: Embeds QR code pointing to public verifyUrl; omits raw PII (PAN/Aadhaar/email).
	 */
	async renderCertificatePdfBuffer(cert: VerifiedAcademyCertificate): Promise<Buffer> {
		const qrBuffer = await QRCode.toBuffer(cert.verifyUrl, {
			width: 160,
			margin: 1,
			color: { dark: "#0F172A", light: "#FFFFFF" },
		});

		return new Promise<Buffer>((resolve, reject) => {
			const doc = new PDFDocument({
				size: "A4",
				layout: "landscape",
				margin: 40,
			});
			const chunks: Buffer[] = [];
			doc.on("data", (chunk: Buffer) => chunks.push(chunk));
			doc.on("end", () => resolve(Buffer.concat(chunks)));
			doc.on("error", reject);

			const pageW = doc.page.width; // 841.89
			const pageH = doc.page.height; // 595.28

			// Outer navy backdrop card with crisp gold double border
			doc.rect(0, 0, pageW, pageH).fill("#0B1324");
			doc.lineWidth(3).strokeColor("#D4AF37").rect(22, 22, pageW - 44, pageH - 44).stroke();
			doc.lineWidth(0.9).strokeColor("#475569").rect(30, 30, pageW - 60, pageH - 60).stroke();

			// Top institutional header
			doc
				.fillColor("#D4AF37")
				.font("Helvetica-Bold")
				.fontSize(12)
				.text("FINTEKPRO ACADEMY", 56, 54, { characterSpacing: 2 });

			const accredLabel =
				cert.accreditationType === "structured_ce"
					? "STRUCTURED CONTINUING EDUCATION (CE / CPE)"
					: cert.accreditationType === "unstructured_cpd"
						? "UNSTRUCTURED CPD / COMPLIANCE LEARNING"
						: "EXAM-PREP READINESS CREDENTIAL";

			doc
				.fillColor("#CBD5E1")
				.font("Helvetica")
				.fontSize(9.5)
				.text(accredLabel, 56, 72);

			// Top-right authenticity pill
			doc.roundedRect(pageW - 236, 52, 180, 26, 6).fill("#10B981");
			doc
				.fillColor("#06281E")
				.font("Helvetica-Bold")
				.fontSize(9.5)
				.text(`VERIFIED • ${cert.gradeBand.toUpperCase()}`, pageW - 236, 60, {
					width: 180,
					align: "center",
				});

			// Divider
			doc
				.moveTo(56, 100)
				.lineTo(pageW - 56, 100)
				.lineWidth(0.75)
				.strokeColor("#334155")
				.stroke();

			// Main certificate text
			doc
				.fillColor("#94A3B8")
				.font("Helvetica")
				.fontSize(10.5)
				.text("THIS CERTIFIES THAT", 56, 132, {
					width: pageW - 112,
					align: "center",
					characterSpacing: 2,
				});

			doc
				.fillColor("#F8FAFC")
				.font("Helvetica-Bold")
				.fontSize(34)
				.text(cert.candidateName, 56, 158, {
					width: pageW - 112,
					align: "center",
				});

			doc
				.fillColor("#CBD5E1")
				.font("Helvetica")
				.fontSize(11)
				.text("has successfully completed and demonstrated proficiency in", 56, 214, {
					width: pageW - 112,
					align: "center",
				});

			doc
				.fillColor("#FDE68A")
				.font("Helvetica-Bold")
				.fontSize(19)
				.text(cert.courseTitle, 76, 240, {
					width: pageW - 152,
					align: "center",
				});

			doc
				.fillColor("#6EE7B7")
				.font("Helvetica-Bold")
				.fontSize(10)
				.text(`Aligned to: ${cert.governingBody}`, 56, 294, {
					width: pageW - 112,
					align: "center",
				});

			// 4-column metrics strip
			const boxY = 330;
			const boxW = (pageW - 112 - 36) / 4;
			const metrics = [
				{ label: "VERIFIED SCORE", value: `${cert.scorePct}% (${cert.gradeBand})` },
				{
					label: "CE HOURS / CATEGORY",
					value:
						cert.ceHours > 0
							? `${cert.ceHours.toFixed(1)} hrs • ${cert.ceCategory.replace("_", " ").toUpperCase()}`
							: "Exam Prep",
				},
				{
					label: "ISSUE DATE",
					value: cert.expiresAt ? `${cert.issuedAt} (Exp: ${cert.expiresAt})` : cert.issuedAt,
				},
				{ label: "CREDENTIAL CODE", value: cert.displayCode },
			];

			metrics.forEach((m, i) => {
				const bx = 56 + i * (boxW + 12);
				doc.roundedRect(bx, boxY, boxW, 58, 6).fillAndStroke("#111C34", "#334155");
				doc
					.fillColor("#94A3B8")
					.font("Helvetica-Bold")
					.fontSize(7.5)
					.text(m.label, bx + 8, boxY + 11, { width: boxW - 16, align: "center" });
				doc
					.fillColor("#FFFFFF")
					.font("Helvetica-Bold")
					.fontSize(9.5)
					.text(m.value, bx + 8, boxY + 28, { width: boxW - 16, align: "center" });
			});

			// Bottom disclosure & QR verification block
			doc
				.moveTo(56, 416)
				.lineTo(pageW - 56, 416)
				.lineWidth(0.75)
				.strokeColor("#334155")
				.stroke();

			doc
				.fillColor("#94A3B8")
				.font("Helvetica")
				.fontSize(7.8)
				.text(cert.accreditationNotice, 56, 434, {
					width: pageW - 245,
					lineGap: 2,
				});

			doc
				.fillColor("#6EE7B7")
				.font("Helvetica-Bold")
				.fontSize(8)
				.text(
					`W3C Open Badges 3.0 (Ed25519) + HMAC-SHA256 Verified | ${cert.engine_version}`,
					56,
					490,
					{ width: pageW - 245 },
				);

			doc
				.fillColor("#64748B")
				.font("Helvetica")
				.fontSize(7.2)
				.text(cert.verifyUrl, 56, 506, { width: pageW - 245 });

			// Right side white-framed QR block
			const qrSize = 96;
			const qrX = pageW - 56 - qrSize - 10;
			const qrY = 430;
			doc.roundedRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 24, 6).fill("#FFFFFF");
			doc.image(qrBuffer, qrX, qrY, { width: qrSize, height: qrSize });
			doc
				.fillColor("#0F172A")
				.font("Helvetica-Bold")
				.fontSize(7.5)
				.text("Scan to Verify", qrX - 6, qrY + qrSize + 4, {
					width: qrSize + 12,
					align: "center",
				});

			doc.end();
		});
	}
}

export const academyCertificateService = new AcademyCertificateService();
