/**
 * CA White-Label Firm Branding & Automated PBC Document Chasing Service
 *
 * Persisted in PostgreSQL (`ca_firm_branding_profiles`, `ca_pbc_document_requests`).
 * Generates branded WhatsApp / Email escalation reminders (L0–L3).
 */

import crypto from "crypto";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "../db";
import {
	caFirmBrandingProfiles,
	caPbcDocumentRequests,
	type PbcClientNote,
	type PbcDocAiVerification,
	type PbcRequestedDoc,
	type PbcRequestStatus,
} from "@shared/schema";
import { caFirmGovernanceService } from "./ca-firm-governance-service";
import { caAssuranceService } from "./ca-assurance-service";
import { unifiedPDFParser } from "./unified-pdf-parser";
import {
	unifiedOCRService,
	type DocumentMimeType,
} from "./unified-ocr-service";
import {
	classifyAndExtractStructuredTaxDoc,
	verifyPbcSlotMatch,
} from "../core/ca-scrutiny-shield-and-doc-classifier";
import { logger } from "../logger";

function hashPortalToken(rawToken: string): string {
	return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export const DEFAULT_PBC_DOCUMENTS: Array<{ docId: string; label: string }> = [
	{ docId: "form_16", label: "Form 16 (Part A & B)" },
	{ docId: "ais_tis", label: "AIS / TIS Statement (JSON or PDF)" },
	{ docId: "form_26as", label: "Form 26AS Tax Credit Statement" },
	{ docId: "broker_pnl", label: "Capital Gains / Broker P&L Report" },
	{ docId: "bank_interest", label: "Bank & FD Interest Certificates" },
	{ docId: "deduction_proofs", label: "80C / 80D / Home Loan Proofs (if Old Regime)" },
];

/**
 * Pure helper generating white-labeled PBC chasing messages across escalation levels 0–3.
 */
export function buildPbcChaseMessage(params: {
	firmDisplayName: string;
	clientName: string;
	clientMobile?: string | null;
	assessmentOrFy: string;
	pendingDocs: string[];
	dueDate: string;
	escalationLevel: number;
	uploadUrl?: string | null;
}): {
	subject: string;
	emailBody: string;
	whatsAppText: string;
	whatsAppUrl: string;
	escalationLabel: string;
} {
	const level = Math.min(3, Math.max(0, params.escalationLevel));
	const escalationLabel =
		level === 0
			? "Initial Request"
			: level === 1
				? "Gentle Reminder (L1)"
				: level === 2
					? "Urgent Follow-Up (L2)"
					: "Final Statutory Escalation (L3)";

	const docsBullet = params.pendingDocs
		.map((d) => `• ${d}`)
		.join("\n");

	const urgencyNote =
		level >= 3
			? "Immediate action is required to avoid late filing fees u/s 234F and statutory interest u/s 234A/B/C."
			: level === 2
				? "Please prioritize sharing these pending records to meet the scheduled filing timeline."
				: "Kindly share these documents at your earliest convenience so we can finalize your computation.";

	const uploadSuffix = params.uploadUrl
		? `\n\nSecure Document Upload Portal:\n${params.uploadUrl}`
		: "";

	const subject = `[${escalationLabel}] Pending Tax Documents — ${params.assessmentOrFy} | ${params.firmDisplayName}`;
	const emailBody = `Dear ${params.clientName},\n\n${urgencyNote}\n\nPending items for ${params.assessmentOrFy} (Due: ${params.dueDate}):\n${docsBullet}${uploadSuffix}\n\nRegards,\n${params.firmDisplayName}`;
	const whatsAppText = `Dear ${params.clientName},\n\n[${escalationLabel}] From ${params.firmDisplayName}\nPending documents for ${params.assessmentOrFy} (due ${params.dueDate}):\n${docsBullet}\n\n${urgencyNote}${uploadSuffix}`;

	const digits = (params.clientMobile || "").replace(/[^0-9]/g, "");
	const whatsAppUrl = digits
		? `https://api.whatsapp.com/send?phone=${digits}&text=${encodeURIComponent(whatsAppText)}`
		: `https://api.whatsapp.com/send?text=${encodeURIComponent(whatsAppText)}`;

	return { subject, emailBody, whatsAppText, whatsAppUrl, escalationLabel };
}

export class CAClientChasingService {
	async getBrandingProfile(partnerId: string) {
		const [row] = await db
			.select()
			.from(caFirmBrandingProfiles)
			.where(eq(caFirmBrandingProfiles.partnerId, partnerId))
			.limit(1);
		return row || null;
	}

	async upsertBrandingProfile(
		partnerId: string,
		input: {
			firmDisplayName: string;
			customSubdomainSlug?: string | null;
			logoUrl?: string | null;
			primaryColorHex?: string;
			letterheadAddress?: string | null;
			icaiFrn?: string | null;
			footerDisclaimer?: string | null;
			whatsappSenderName?: string | null;
			autoChaseEnabled?: boolean;
			chaseCadenceDays?: number;
		},
	) {
		const now = new Date();
		const [existing] = await db
			.select({ id: caFirmBrandingProfiles.id })
			.from(caFirmBrandingProfiles)
			.where(eq(caFirmBrandingProfiles.partnerId, partnerId))
			.limit(1);

		const values = {
			firmDisplayName: input.firmDisplayName.trim(),
			customSubdomainSlug: input.customSubdomainSlug?.trim().toLowerCase() || null,
			logoUrl: input.logoUrl?.trim() || null,
			primaryColorHex: input.primaryColorHex || "#4f46e5",
			letterheadAddress: input.letterheadAddress || null,
			icaiFrn: input.icaiFrn?.trim() || null,
			footerDisclaimer: input.footerDisclaimer || null,
			whatsappSenderName: input.whatsappSenderName?.trim() || null,
			autoChaseEnabled: input.autoChaseEnabled ?? true,
			chaseCadenceDays: input.chaseCadenceDays ?? 3,
			updatedAt: now,
		};

		const [saved] = existing
			? await db
					.update(caFirmBrandingProfiles)
					.set(values)
					.where(eq(caFirmBrandingProfiles.partnerId, partnerId))
					.returning()
			: await db
					.insert(caFirmBrandingProfiles)
					.values({
						partnerId,
						...values,
						source: "api",
						createdAt: now,
					})
					.returning();

		return saved;
	}

	async listPbcRequests(
		partnerId: string,
		filters?: {
			individualClientId?: string;
			companyEntityId?: string;
			caseId?: string;
		},
	) {
		const conds = [eq(caPbcDocumentRequests.caPartnerId, partnerId)];
		if (filters?.individualClientId) {
			conds.push(
				eq(
					caPbcDocumentRequests.individualClientId,
					filters.individualClientId,
				),
			);
		}
		if (filters?.companyEntityId) {
			conds.push(
				eq(caPbcDocumentRequests.companyEntityId, filters.companyEntityId),
			);
		}
		if (filters?.caseId) {
			conds.push(eq(caPbcDocumentRequests.caseId, filters.caseId));
		}
		return db
			.select()
			.from(caPbcDocumentRequests)
			.where(and(...conds))
			.orderBy(desc(caPbcDocumentRequests.createdAt));
	}

	async createPbcRequest(
		partnerId: string,
		input: {
			caseId?: string;
			individualClientId?: string;
			companyEntityId?: string;
			clientName: string;
			clientEmail?: string;
			clientMobile?: string;
			assessmentOrFy?: string;
			dueDate: string;
			documents?: Array<{ docId: string; label: string }>;
			idempotencyKey?: string;
		},
	) {
		if (input.idempotencyKey) {
			const [existing] = await db
				.select()
				.from(caPbcDocumentRequests)
				.where(
					and(
						eq(caPbcDocumentRequests.caPartnerId, partnerId),
						eq(caPbcDocumentRequests.idempotencyKey, input.idempotencyKey),
					),
				)
				.limit(1);
			if (existing) return existing;
		}

		const docs: PbcRequestedDoc[] = (
			input.documents && input.documents.length > 0
				? input.documents
				: DEFAULT_PBC_DOCUMENTS
		).map((d) => ({ docId: d.docId, label: d.label, received: false }));

		const [created] = await db
			.insert(caPbcDocumentRequests)
			.values({
				caPartnerId: partnerId,
				caseId: input.caseId || null,
				individualClientId: input.individualClientId || null,
				companyEntityId: input.companyEntityId || null,
				clientName: input.clientName.trim(),
				clientEmail: input.clientEmail?.trim() || null,
				clientMobile: input.clientMobile?.trim() || null,
				assessmentOrFy: input.assessmentOrFy || "AY 2026-27",
				requestedDocuments: docs,
				dueDate: input.dueDate,
				status: "OPEN",
				idempotencyKey: input.idempotencyKey || null,
				source: "api",
			})
			.returning();

		return created;
	}

	async updatePbcDocumentReceipt(
		partnerId: string,
		requestId: string,
		docId: string,
		received: boolean,
	) {
		const [row] = await db
			.select()
			.from(caPbcDocumentRequests)
			.where(
				and(
					eq(caPbcDocumentRequests.id, requestId),
					eq(caPbcDocumentRequests.caPartnerId, partnerId),
				),
			)
			.limit(1);

		if (!row) return null;

		const updatedDocs = (row.requestedDocuments || []).map((d) =>
			d.docId === docId
				? {
						...d,
						received,
						receivedAt: received ? new Date().toISOString() : undefined,
					}
				: d,
		);
		const receivedCount = updatedDocs.filter((d) => d.received).length;
		const status: PbcRequestStatus =
			receivedCount === updatedDocs.length && updatedDocs.length > 0
				? "COMPLETED"
				: receivedCount > 0
					? "PARTIALLY_RECEIVED"
					: "OPEN";

		const [updated] = await db
			.update(caPbcDocumentRequests)
			.set({
				requestedDocuments: updatedDocs,
				status,
				updatedAt: new Date(),
			})
			.where(
				and(
					eq(caPbcDocumentRequests.id, requestId),
					eq(caPbcDocumentRequests.caPartnerId, partnerId),
				),
			)
			.returning();

		return updated;
	}

	/**
	 * Issues or rotates a time-bounded magic link token for a client's self-serve PBC upload portal.
	 *
	 * Purpose: Allows walk-in and existing clients to upload requested checklist docs without logging in.
	 * Inputs: `partnerId`, `requestId`, `baseUrl`, `expiresInDays` (default 14), optional `actorUserId`.
	 * Outputs: Upload portal URL, WhatsApp share link, and expiry timestamp (raw token is never persisted).
	 * Edge cases: Returns `null` if the PBC request does not belong to `partnerId`.
	 */
	async issuePbcUploadToken(
		partnerId: string,
		requestId: string,
		baseUrl: string,
		expiresInDays = 14,
		actorUserId?: string,
	) {
		const startMs = Date.now();
		const [row] = await db
			.select()
			.from(caPbcDocumentRequests)
			.where(
				and(
					eq(caPbcDocumentRequests.id, requestId),
					eq(caPbcDocumentRequests.caPartnerId, partnerId),
				),
			)
			.limit(1);

		if (!row) return null;

		const rawToken = crypto.randomBytes(24).toString("base64url");
		const tokenHash = hashPortalToken(rawToken);
		const expiresAt = new Date(
			Date.now() + Math.min(30, Math.max(1, expiresInDays)) * 86_400_000,
		);

		await db
			.update(caPbcDocumentRequests)
			.set({
				uploadTokenHash: tokenHash,
				uploadTokenExpiresAt: expiresAt,
				updatedAt: new Date(),
			})
			.where(
				and(
					eq(caPbcDocumentRequests.id, requestId),
					eq(caPbcDocumentRequests.caPartnerId, partnerId),
				),
			);

		const cleanBase = baseUrl.replace(/\/+$/, "");
		const uploadUrl = `${cleanBase}/ca-pbc-upload/${rawToken}`;
		const branding = await this.getBrandingProfile(partnerId);
		const firmName =
			branding?.whatsappSenderName ||
			branding?.firmDisplayName ||
			"Your Chartered Accountant";
		const pendingCount = (row.requestedDocuments || []).filter(
			(d) => !d.received,
		).length;
		const waText = `Dear ${row.clientName},\n\nPlease upload your ${pendingCount} pending document(s) for ${row.assessmentOrFy} securely using this link (valid until ${expiresAt.toISOString().split("T")[0]}):\n${uploadUrl}\n\nRegards,\n${firmName}`;
		const digits = (row.clientMobile || "").replace(/[^0-9]/g, "");
		const whatsAppShareUrl = digits
			? `https://api.whatsapp.com/send?phone=${digits}&text=${encodeURIComponent(waText)}`
			: `https://api.whatsapp.com/send?text=${encodeURIComponent(waText)}`;

		try {
			await caAssuranceService.appendWormAuditEvent(partnerId, {
				actorUserId: actorUserId || partnerId,
				eventType: "PBC_PORTAL_TOKEN_ISSUED",
				entityType: "PBC_REQUEST",
				entityId: requestId,
				inputContext: { expiresAt: expiresAt.toISOString(), expiresInDays },
				outputSummary: `Self-serve PBC upload portal link issued for ${row.assessmentOrFy}`,
				modelVersion: "CA_PBC_PORTAL_V1.0",
			});
		} catch {
			// Non-blocking audit log fallback
		}

		logger.info("CA_PBC_UPLOAD_TOKEN_ISSUED", {
			event: "CA_PBC_UPLOAD_TOKEN_ISSUED",
			user_id: actorUserId || partnerId,
			request_id: requestId,
			latency_ms: Date.now() - startMs,
			status: "success",
		});

		return {
			requestId,
			uploadUrl,
			whatsAppShareUrl,
			expiresAt: expiresAt.toISOString(),
		};
	}

	/**
	 * Fetches sanitized PBC checklist and white-label firm branding for a public upload token.
	 */
	async getPublicPbcPortal(rawToken: string) {
		const tokenHash = hashPortalToken(rawToken);
		const [row] = await db
			.select()
			.from(caPbcDocumentRequests)
			.where(
				and(
					eq(caPbcDocumentRequests.uploadTokenHash, tokenHash),
					isNotNull(caPbcDocumentRequests.uploadTokenHash),
				),
			)
			.limit(1);

		if (!row) return null;

		const isExpired =
			Boolean(row.uploadTokenExpiresAt) &&
			new Date(row.uploadTokenExpiresAt!).getTime() < Date.now();
		const branding = await this.getBrandingProfile(row.caPartnerId);

		return {
			requestId: row.id,
			clientName: row.clientName,
			assessmentOrFy: row.assessmentOrFy,
			dueDate: row.dueDate,
			status: row.status,
			isExpired,
			expiresAt: row.uploadTokenExpiresAt
				? new Date(row.uploadTokenExpiresAt).toISOString()
				: null,
			requestedDocuments: row.requestedDocuments || [],
			clientNotes: row.clientNotes || [],
			firm: {
				displayName:
					branding?.firmDisplayName || "Chartered Accountant Practice Desk",
				icaiFrn: branding?.icaiFrn || null,
				primaryColorHex: branding?.primaryColorHex || "#4f46e5",
				footerDisclaimer:
					branding?.footerDisclaimer ||
					"Documents uploaded here are checksum-verified and retained securely inside your CA's 8-year working-paper vault.",
			},
		};
	}

	/**
	 * Records a client-uploaded PBC document via magic link token, stores a working paper
	 * record in `ca_working_papers`, and marks the checklist item as received.
	 */
	async submitPublicPbcDocument(
		rawToken: string,
		payload: {
			docId: string;
			fileName: string;
			mimeType: string;
			fileSizeBytes: number;
			sha256Checksum?: string;
			clientRemark?: string;
			fileBase64?: string;
		},
	) {
		const startMs = Date.now();
		const tokenHash = hashPortalToken(rawToken);
		const [row] = await db
			.select()
			.from(caPbcDocumentRequests)
			.where(eq(caPbcDocumentRequests.uploadTokenHash, tokenHash))
			.limit(1);

		if (!row) {
			return { errorCode: "TOKEN_NOT_FOUND" as const, status: 404 };
		}
		if (
			row.uploadTokenExpiresAt &&
			new Date(row.uploadTokenExpiresAt).getTime() < Date.now()
		) {
			return { errorCode: "TOKEN_EXPIRED" as const, status: 410 };
		}

		const targetDoc = (row.requestedDocuments || []).find(
			(d) => d.docId === payload.docId,
		);
		if (!targetDoc) {
			return { errorCode: "DOC_NOT_IN_CHECKLIST" as const, status: 400 };
		}

		const sanitizedFileName = payload.fileName
			.replace(/[/\\<>:"|?*]/g, "_")
			.slice(0, 200);
		const indexCode = `PBC-${payload.docId
			.replace(/[^a-zA-Z0-9]/g, "")
			.slice(0, 10)
			.toUpperCase()}`;

		const workingPaper = await caFirmGovernanceService.addWorkingPaper(
			row.caPartnerId,
			{
				clientName: row.clientName,
				financialYear: row.assessmentOrFy,
				folderSection: "PBC_CLIENT_DOCS",
				indexCode,
				title: `${targetDoc.label} (Client Upload)`,
				fileName: sanitizedFileName,
				mimeType: payload.mimeType,
				fileSizeBytes: payload.fileSizeBytes,
				sha256Checksum: payload.sha256Checksum,
				uploadedBy: "CLIENT_PORTAL",
				caseId: row.caseId || undefined,
				entityId: row.companyEntityId || undefined,
				notes: payload.clientRemark || undefined,
			},
		);

		// Non-blocking AI document verification when base64 payload (<= 5 MB) is attached
		let aiVerification: PbcDocAiVerification | undefined;
		if (
			payload.fileBase64 &&
			payload.fileSizeBytes <= 5 * 1024 * 1024 &&
			(payload.mimeType === "application/pdf" ||
				payload.mimeType.startsWith("image/"))
		) {
			try {
				const rawB64 =
					payload.fileBase64.startsWith("data:") &&
					payload.fileBase64.includes(",")
						? payload.fileBase64.slice(payload.fileBase64.indexOf(",") + 1)
						: payload.fileBase64;
				const buf = Buffer.from(rawB64.trim(), "base64");
				let text = "";
				let ocrProvider: PbcDocAiVerification["ocrProvider"] = "none";
				let confidence: PbcDocAiVerification["confidence"] = "unknown";

				if (payload.mimeType === "application/pdf") {
					const ex = await unifiedPDFParser.extractTextSafe(buf, {
						enableOCRFallback: true,
						ocrHint: "tax_document",
					});
					if (ex.success && ex.result?.text) {
						text = ex.result.text;
						ocrProvider = ex.ocrFallbackUsed ? "gemini" : "pdf_text";
						confidence = ex.ocrConfidence || "high";
					} else if (ex.isPasswordProtected) {
						aiVerification = {
							verified: false,
							status: "NEEDS_CA_REVIEW",
							detectedDocType: "UNKNOWN",
							detectedAssessmentYear: null,
							detectedMaskedPan: null,
							confidence: "unknown",
							ocrProvider: "none",
							warnings: [
								"Uploaded PDF is password-protected; CA should unlock using lowercase(PAN)+DDMMYYYY.",
							],
							verifiedAt: new Date().toISOString(),
						};
					}
				} else {
					const ocr = await unifiedOCRService.extractText(
						buf,
						payload.mimeType as DocumentMimeType,
						"tax_document",
					);
					if (ocr.success && ocr.text) {
						text = ocr.text;
						ocrProvider = ocr.provider === "gemini" ? "gemini" : "none";
						confidence = ocr.confidence;
					}
				}

				if (!aiVerification && text.trim().length > 0) {
					const classification = classifyAndExtractStructuredTaxDoc(
						text,
						"AUTO",
						row.assessmentOrFy.match(/\d{4}-\d{2}/)?.[0] || "2026-27",
					);
					aiVerification = verifyPbcSlotMatch({
						slotLabel: targetDoc.label,
						expectedAy: row.assessmentOrFy,
						classification,
						ocrProvider,
						confidence,
					});
				}
			} catch (err) {
				logger.warn("CA_PBC_AI_VERIFY_SKIPPED", {
					event: "CA_PBC_AI_VERIFY_SKIPPED",
					user_id: "client_portal",
					error: err instanceof Error ? err.message : String(err),
				});
				aiVerification = {
					verified: false,
					status: "SKIPPED",
					detectedDocType: "UNKNOWN",
					detectedAssessmentYear: null,
					detectedMaskedPan: null,
					confidence: "unknown",
					ocrProvider: "none",
					warnings: ["Automated verification skipped; queued for manual CA review."],
					verifiedAt: new Date().toISOString(),
				};
			}
		}

		const nowIso = new Date().toISOString();
		const updatedDocs: PbcRequestedDoc[] = (row.requestedDocuments || []).map(
			(d) =>
				d.docId === payload.docId
					? {
							...d,
							received: true,
							receivedAt: nowIso,
							workingPaperId: workingPaper.id,
							uploadedFileName: sanitizedFileName,
							uploadedBy: "CLIENT",
							sha256Checksum: workingPaper.sha256Checksum,
							fileSizeBytes: payload.fileSizeBytes,
							clientRemark: payload.clientRemark,
							...(aiVerification ? { aiVerification } : {}),
						}
					: d,
		);
		const receivedCount = updatedDocs.filter((d) => d.received).length;
		const status: PbcRequestStatus =
			receivedCount === updatedDocs.length && updatedDocs.length > 0
				? "COMPLETED"
				: receivedCount > 0
					? "PARTIALLY_RECEIVED"
					: "OPEN";

		await db
			.update(caPbcDocumentRequests)
			.set({
				requestedDocuments: updatedDocs,
				status,
				updatedAt: new Date(),
			})
			.where(eq(caPbcDocumentRequests.id, row.id));

		try {
			await caAssuranceService.appendWormAuditEvent(row.caPartnerId, {
				actorUserId: "client_portal",
				eventType: "PBC_CLIENT_DOC_UPLOADED",
				entityType: "WORKING_PAPER",
				entityId: workingPaper.id,
				inputContext: {
					requestId: row.id,
					docId: payload.docId,
					fileName: sanitizedFileName,
					fileSizeBytes: payload.fileSizeBytes,
				},
				outputSummary: `Client uploaded ${targetDoc.label} (${sanitizedFileName}) via self-serve PBC portal`,
				modelVersion: "CA_PBC_PORTAL_V1.0",
			});
			if (aiVerification) {
				await caAssuranceService.appendWormAuditEvent(row.caPartnerId, {
					actorUserId: "client_portal",
					eventType: "PBC_AI_DOC_VERIFIED",
					entityType: "WORKING_PAPER",
					entityId: workingPaper.id,
					inputContext: {
						requestId: row.id,
						docId: payload.docId,
						status: aiVerification.status,
						detectedDocType: aiVerification.detectedDocType,
						detectedAssessmentYear: aiVerification.detectedAssessmentYear,
						detectedMaskedPan: aiVerification.detectedMaskedPan,
						ocrProvider: aiVerification.ocrProvider,
					},
					outputSummary: `AI PBC slot check: ${aiVerification.status} (${aiVerification.detectedDocType})`,
					confidenceScore:
						aiVerification.confidence === "high"
							? 90
							: aiVerification.confidence === "medium"
								? 72
								: 50,
					modelVersion: "CA_DOC_EXTRACTOR_V1.0",
				});
			}
		} catch {
			// Non-blocking audit fallback
		}

		logger.info("CA_PBC_CLIENT_DOC_UPLOADED", {
			event: "CA_PBC_CLIENT_DOC_UPLOADED",
			user_id: "client_portal",
			request_id: row.id,
			working_paper_id: workingPaper.id,
			latency_ms: Date.now() - startMs,
			status: "success",
		});

		const portal = await this.getPublicPbcPortal(rawToken);
		return {
			status: 200 as const,
			portal,
			workingPaperId: workingPaper.id,
			aiVerification: aiVerification || null,
		};
	}

	/**
	 * Appends a client note/question to a PBC request via public upload token.
	 */
	async addPublicPbcClientNote(rawToken: string, message: string) {
		const tokenHash = hashPortalToken(rawToken);
		const [row] = await db
			.select()
			.from(caPbcDocumentRequests)
			.where(eq(caPbcDocumentRequests.uploadTokenHash, tokenHash))
			.limit(1);

		if (!row) return { errorCode: "TOKEN_NOT_FOUND" as const, status: 404 };
		if (
			row.uploadTokenExpiresAt &&
			new Date(row.uploadTokenExpiresAt).getTime() < Date.now()
		) {
			return { errorCode: "TOKEN_EXPIRED" as const, status: 410 };
		}

		const existing: PbcClientNote[] = row.clientNotes || [];
		const nextNote: PbcClientNote = {
			id: crypto.randomUUID(),
			author: "CLIENT",
			message: message.trim().slice(0, 1000),
			createdAt: new Date().toISOString(),
		};
		const updatedNotes = [...existing, nextNote].slice(-50);

		await db
			.update(caPbcDocumentRequests)
			.set({ clientNotes: updatedNotes, updatedAt: new Date() })
			.where(eq(caPbcDocumentRequests.id, row.id));

		return { status: 200 as const, clientNotes: updatedNotes };
	}

	async triggerPbcChase(
		partnerId: string,
		requestId: string,
		channel: "WHATSAPP" | "EMAIL" | "PORTAL",
		baseUrl?: string,
	) {
		const [row] = await db
			.select()
			.from(caPbcDocumentRequests)
			.where(
				and(
					eq(caPbcDocumentRequests.id, requestId),
					eq(caPbcDocumentRequests.caPartnerId, partnerId),
				),
			)
			.limit(1);

		if (!row) return null;

		let uploadUrl: string | null = null;
		if (baseUrl) {
			const issued = await this.issuePbcUploadToken(
				partnerId,
				requestId,
				baseUrl,
				14,
				partnerId,
			);
			uploadUrl = issued?.uploadUrl || null;
		}

		const branding = await this.getBrandingProfile(partnerId);
		const firmDisplayName =
			branding?.whatsappSenderName ||
			branding?.firmDisplayName ||
			"Your Chartered Accountant";
		const pendingDocs = (row.requestedDocuments || [])
			.filter((d) => !d.received)
			.map((d) => d.label);

		const nextEscalation = Math.min(3, (row.escalationLevel || 0) + 1);
		const nextCount = (row.chaseCount || 0) + 1;
		const now = new Date();

		const [updated] = await db
			.update(caPbcDocumentRequests)
			.set({
				escalationLevel: nextEscalation,
				chaseCount: nextCount,
				lastChasedAt: now,
				lastChannel: channel,
				updatedAt: now,
			})
			.where(
				and(
					eq(caPbcDocumentRequests.id, requestId),
					eq(caPbcDocumentRequests.caPartnerId, partnerId),
				),
			)
			.returning();

		const message = buildPbcChaseMessage({
			firmDisplayName,
			clientName: row.clientName,
			clientMobile: row.clientMobile,
			assessmentOrFy: row.assessmentOrFy,
			pendingDocs: pendingDocs.length > 0 ? pendingDocs : ["Final sign-off confirmation"],
			dueDate: row.dueDate,
			escalationLevel: nextEscalation,
			uploadUrl,
		});

		logger.info("CA_PBC_CHASE_TRIGGERED", {
			event: "CA_PBC_CHASE_TRIGGERED",
			user_id: partnerId,
			request_id: requestId,
			channel,
			escalation_level: nextEscalation,
			status: "success",
		});

		return { request: updated, message, uploadUrl };
	}
}

export const caClientChasingService = new CAClientChasingService();
