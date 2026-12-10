/**
 * FintekPro Academy — Tamper-Evident Verifiable Digital Certificates & LinkedIn Share Service
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Stateless HMAC-SHA256 signed credentials (works identically across scaled Cloud Run instances)
 * - Zero storage/egress cost, zero PII leakage (never embeds PAN/Aadhaar/raw email in token)
 * - Generates official LinkedIn "Add to Profile" certification URL + public /verify/:certId URL
 * - Exposes engine_version and calculation_timestamp on every output
 */

import crypto from "crypto";
import { ACADEMY_TRACKS } from "./academy-tracks-service";

export const ACADEMY_CERT_ENGINE_VERSION = "academy-cert-v1.0.0";
const ACADEMY_PUBLIC_ORIGIN = "https://academy.fintekpro.com";

export interface IssueAcademyCertificateInput {
	candidateName: string;
	trackSlug: string;
	courseId?: string;
	scorePct: number;
	issuedAt?: string;
}

export interface VerifiedAcademyCertificate {
	valid: true;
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
}

function getSigningSecret(): string {
	return (
		process.env.ACADEMY_CERT_SECRET ||
		process.env.SESSION_SECRET ||
		process.env.JWT_SECRET ||
		"fintekpro-academy-hmac-signing-v1"
	);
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
} | null {
	const normTrack = trackSlug.trim().toLowerCase();
	const track = ACADEMY_TRACKS.find((t) => t.slug === normTrack);
	if (!track) return null;

	if (courseId) {
		const normCourse = courseId.trim().toLowerCase();
		const sc = track.subCourses?.find((x) => x.courseId.toLowerCase() === normCourse);
		if (sc) {
			return {
				trackSlug: track.slug,
				courseId: sc.courseId,
				courseTitle: sc.title,
				governingBody: track.governingBody,
			};
		}
	}

	return {
		trackSlug: track.slug,
		courseId: track.courseId,
		courseTitle: track.name,
		governingBody: track.governingBody,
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
	 * Issue a cryptographically signed, tamper-evident FintekPro Academy digital certificate.
	 *
	 * Purpose: Enable graduates & high-scoring mock candidates to download and share verified credentials on LinkedIn.
	 * Inputs: candidateName, trackSlug, optional courseId, scorePct (must be >= 50), optional issuedAt ISO date.
	 * Outputs: VerifiedAcademyCertificate with HMAC-signed certId, public verifyUrl, and 1-click LinkedIn URL.
	 * Edge cases: Rejects scores below 50% or unknown tracks; sanitizes candidateName to safe length.
	 */
	issueCertificate(input: IssueAcademyCertificateInput): VerifiedAcademyCertificate {
		const safeName = input.candidateName.trim().replace(/\s+/g, " ").slice(0, 80);
		if (safeName.length < 2) {
			throw new Error("INVALID_CERT_INPUT: Candidate name must be at least 2 characters.");
		}
		const score = Math.round(Number(input.scorePct));
		if (!Number.isFinite(score) || score < 50 || score > 100) {
			throw new Error("INVALID_CERT_INPUT: Score must be between 50% and 100% to issue a verified certificate.");
		}

		const meta = resolveCourseMeta(input.trackSlug, input.courseId);
		if (!meta) {
			throw new Error(`INVALID_TRACK: Unknown Academy track '${input.trackSlug}'.`);
		}

		const issuedDate = (input.issuedAt ?? new Date().toISOString()).slice(0, 10);
		const compact: CompactCertPayload = {
			n: safeName,
			t: meta.trackSlug,
			c: meta.courseId,
			s: score,
			d: issuedDate,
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
	 * Cryptographically verify a FintekPro Academy certificate ID without DB lookup.
	 *
	 * Purpose: Power public /verify/:certId verification page and employer/LinkedIn audits.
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
}

export const academyCertificateService = new AcademyCertificateService();
