/**
 * CA White-Label Firm Branding & Automated PBC Document Chasing Service
 *
 * Persisted in PostgreSQL (`ca_firm_branding_profiles`, `ca_pbc_document_requests`).
 * Generates branded WhatsApp / Email escalation reminders (L0–L3).
 */

import { and, desc, eq } from "drizzle-orm";
import { db } from "../db";
import {
	caFirmBrandingProfiles,
	caPbcDocumentRequests,
	type PbcRequestedDoc,
	type PbcRequestStatus,
} from "@shared/schema";
import { logger } from "../logger";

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

	const subject = `[${escalationLabel}] Pending Tax Documents — ${params.assessmentOrFy} | ${params.firmDisplayName}`;
	const emailBody = `Dear ${params.clientName},\n\n${urgencyNote}\n\nPending items for ${params.assessmentOrFy} (Due: ${params.dueDate}):\n${docsBullet}\n\nRegards,\n${params.firmDisplayName}`;
	const whatsAppText = `Dear ${params.clientName},\n\n[${escalationLabel}] From ${params.firmDisplayName}\nPending documents for ${params.assessmentOrFy} (due ${params.dueDate}):\n${docsBullet}\n\n${urgencyNote}`;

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

	async listPbcRequests(partnerId: string) {
		return db
			.select()
			.from(caPbcDocumentRequests)
			.where(eq(caPbcDocumentRequests.caPartnerId, partnerId))
			.orderBy(desc(caPbcDocumentRequests.createdAt));
	}

	async createPbcRequest(
		partnerId: string,
		input: {
			caseId?: string;
			clientName: string;
			clientEmail?: string;
			clientMobile?: string;
			assessmentOrFy?: string;
			dueDate: string;
			documents?: Array<{ docId: string; label: string }>;
			idempotencyKey?: string;
		},
	) {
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

	async triggerPbcChase(
		partnerId: string,
		requestId: string,
		channel: "WHATSAPP" | "EMAIL" | "PORTAL",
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
		});

		logger.info("CA_PBC_CHASE_TRIGGERED", {
			event: "CA_PBC_CHASE_TRIGGERED",
			user_id: partnerId,
			request_id: requestId,
			channel,
			escalation_level: nextEscalation,
			status: "success",
		});

		return { request: updated, message };
	}
}

export const caClientChasingService = new CAClientChasingService();
