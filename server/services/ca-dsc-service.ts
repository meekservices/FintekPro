/**
 * CA Digital Signature Certificate (DSC) Token Registry Service
 *
 * Persisted in PostgreSQL table `ca_entity_dsc_tokens` via Drizzle ORM.
 * Tracks Class 3 DSC validity periods, expiration alerts, and physical USB
 * token custody status (`IN_VAULT`, `CHECKED_OUT`, `LOST`, `RETURNED_TO_CLIENT`).
 */

import { and, desc, eq } from "drizzle-orm";
import { db } from "../db";
import { caEntityDscTokens, type CaEntityDscToken } from "@shared/schema";
import { logger } from "../logger";

export type DscCustodyStatus =
	| "IN_VAULT"
	| "CHECKED_OUT"
	| "LOST"
	| "RETURNED_TO_CLIENT";

export interface DscRecord {
	id: string;
	partnerId: string;
	entityId?: string | null;
	holderName: string;
	holderPanOrDin: string;
	holderType: "CA_PARTNER" | "CORPORATE_DIRECTOR" | "INDIVIDUAL_CLIENT";
	certifyingAuthority:
		| "eMudhra"
		| "Capricorn"
		| "Vsign"
		| "Pantasign"
		| "IDSign";
	serialNumber: string;
	certificateClass: "Class 3 - Individual" | "Class 3 - Organization";
	validFrom: string;
	validTo: string;
	daysRemaining: number;
	status: "ACTIVE" | "EXPIRING_SOON" | "EXPIRED";
	contactEmail?: string | null;
	contactMobile?: string | null;
	renewalOrdered?: boolean;
	custodyStatus: DscCustodyStatus;
	custodyHolder?: string | null;
	lastCheckedOutAt?: string | null;
}

function computeStatus(validTo: string): {
	daysRemaining: number;
	status: "ACTIVE" | "EXPIRING_SOON" | "EXPIRED";
} {
	const today = new Date();
	const expiry = new Date(validTo);
	const diffMs = expiry.getTime() - today.getTime();
	const daysRemaining = Number.isNaN(diffMs)
		? 0
		: Math.ceil(diffMs / (1000 * 60 * 60 * 24));

	let status: "ACTIVE" | "EXPIRING_SOON" | "EXPIRED" = "ACTIVE";
	if (daysRemaining <= 0) {
		status = "EXPIRED";
	} else if (daysRemaining <= 30) {
		status = "EXPIRING_SOON";
	}
	return { daysRemaining, status };
}

function toDscRecord(row: CaEntityDscToken): DscRecord {
	const { daysRemaining, status } = computeStatus(row.validTo);
	return {
		id: row.id,
		partnerId: row.partnerId,
		entityId: row.entityId,
		holderName: row.holderName,
		holderPanOrDin: row.holderPanOrDin,
		holderType: row.holderType as DscRecord["holderType"],
		certifyingAuthority:
			row.certifyingAuthority as DscRecord["certifyingAuthority"],
		serialNumber: row.serialNumber,
		certificateClass: row.certificateClass as DscRecord["certificateClass"],
		validFrom: row.validFrom,
		validTo: row.validTo,
		daysRemaining,
		status,
		contactEmail: row.contactEmail,
		contactMobile: row.contactMobile,
		renewalOrdered: row.renewalOrdered,
		custodyStatus: (row.custodyStatus || "IN_VAULT") as DscCustodyStatus,
		custodyHolder: row.custodyHolder,
		lastCheckedOutAt: row.lastCheckedOutAt
			? row.lastCheckedOutAt.toISOString()
			: null,
	};
}

/**
 * Persistent service managing Class 3 Digital Signature Certificate (DSC) tokens
 * and physical USB custody tracking for CAs and corporate directors.
 */
export class CADscService {
	/**
	 * Lists all registered DSC tokens for a CA partner from PostgreSQL.
	 *
	 * Purpose: Return live token expiry and custody state without hardcoded demo rows.
	 * Inputs: partnerId - CA Partner ID
	 * Outputs: Array of DscRecord with recalculated daysRemaining and status
	 * Edge cases: Returns empty array when partner has no registered DSC tokens.
	 */
	async listTokens(partnerId: string): Promise<DscRecord[]> {
		const start = Date.now();
		const rows = await db
			.select()
			.from(caEntityDscTokens)
			.where(eq(caEntityDscTokens.partnerId, partnerId))
			.orderBy(desc(caEntityDscTokens.createdAt));

		logger.info("CA_DSC_LISTED", {
			event: "CA_DSC_LISTED",
			user_id: partnerId,
			latency_ms: Date.now() - start,
			status: "success",
			count: rows.length,
		});

		return rows.map(toDscRecord);
	}

	/**
	 * Registers a new or renewed DSC token in PostgreSQL.
	 *
	 * Purpose: Persist DSC lifecycle metadata with default IN_VAULT custody state.
	 * Inputs: partnerId, token details
	 * Outputs: Created DscRecord
	 * Edge cases: Sets source="api" and computes expiry status deterministically.
	 */
	async registerToken(
		partnerId: string,
		token: Omit<
			DscRecord,
			"id" | "daysRemaining" | "status" | "custodyStatus" | "lastCheckedOutAt"
		> & {
			custodyStatus?: DscCustodyStatus;
		},
	): Promise<DscRecord> {
		const [created] = await db
			.insert(caEntityDscTokens)
			.values({
				partnerId,
				entityId: token.entityId || null,
				holderName: token.holderName,
				holderPanOrDin: token.holderPanOrDin,
				holderType: token.holderType,
				certifyingAuthority: token.certifyingAuthority,
				serialNumber: token.serialNumber,
				certificateClass: token.certificateClass,
				validFrom: token.validFrom,
				validTo: token.validTo,
				contactEmail: token.contactEmail || null,
				contactMobile: token.contactMobile || null,
				renewalOrdered: Boolean(token.renewalOrdered),
				custodyStatus: token.custodyStatus || "IN_VAULT",
				custodyHolder: token.custodyHolder || null,
				source: "api",
			})
			.returning();

		logger.info("CA_DSC_REGISTERED", {
			event: "CA_DSC_REGISTERED",
			user_id: partnerId,
			token_id: created.id,
			status: "success",
		});

		return toDscRecord(created);
	}

	/**
	 * Updates physical USB token custody status scoped strictly to the owning CA partner.
	 *
	 * Purpose: Maintain ICAI Peer Review auditability for physical DSC token movement.
	 * Inputs: partnerId, tokenId, custodyStatus, optional custodyHolder
	 * Outputs: Updated DscRecord or null if token not found for partner
	 * Edge cases: Sets lastCheckedOutAt when transitioning to CHECKED_OUT.
	 */
	async updateCustody(
		partnerId: string,
		tokenId: string,
		custodyStatus: DscCustodyStatus,
		custodyHolder?: string,
	): Promise<DscRecord | null> {
		const now = new Date();
		const [updated] = await db
			.update(caEntityDscTokens)
			.set({
				custodyStatus,
				custodyHolder: custodyHolder || null,
				lastCheckedOutAt:
					custodyStatus === "CHECKED_OUT" ? now : undefined,
				updatedAt: now,
			})
			.where(
				and(
					eq(caEntityDscTokens.id, tokenId),
					eq(caEntityDscTokens.partnerId, partnerId),
				),
			)
			.returning();

		if (!updated) {
			return null;
		}

		logger.info("CA_DSC_CUSTODY_UPDATED", {
			event: "CA_DSC_CUSTODY_UPDATED",
			user_id: partnerId,
			token_id: tokenId,
			custody_status: custodyStatus,
			status: "success",
		});

		return toDscRecord(updated);
	}

	/**
	 * Generates a WhatsApp renewal reminder template string for an expiring DSC.
	 *
	 * @param token Target DSC record
	 * @param caFirmName CA firm or advisor name
	 */
	generateWhatsAppAlertText(token: DscRecord, caFirmName: string): string {
		return `Dear ${token.holderName},\n\nThis is an urgent compliance reminder from ${caFirmName}. Your Class 3 Digital Signature Certificate (DSC Serial: ${token.serialNumber}) is due to expire on ${token.validTo} (${token.daysRemaining > 0 ? `${token.daysRemaining} days left` : "EXPIRED"}).\n\nPlease initiate renewal immediately to prevent disruptions in statutory ROC filings and Income Tax return signing.\n\nReply to this message or contact us to renew with token USB delivery in 24 hours.`;
	}
}

export const caDscService = new CADscService();
