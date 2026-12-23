/**
 * CA Client Computation Approval Service
 *
 * Generates client-facing tax computation summary sheets with DB-persisted,
 * SHA-256-hashed, TTL-bound consent tokens (7 days) and PAN last-4 verification.
 * Replaces volatile in-memory Map storage for Cloud Run multi-instance durability.
 */

import crypto from "crypto";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import {
	agentItrCases,
	caClientApprovalTokens,
	partners,
	users,
} from "@shared/schema";
import { logger } from "../logger";
import { maskPan, verifyPanLast4 } from "./ca-individual-client-service";

const APPROVAL_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/**
 * Computes deterministic SHA-256 hex digest of a raw approval token.
 *
 * Purpose: Store only hashed consent tokens in PostgreSQL (zero plaintext token storage).
 * Inputs: token - raw approval token string
 * Outputs: 64-char lowercase hex SHA-256 digest
 * Edge cases: Trims surrounding whitespace before hashing.
 */
export function hashApprovalToken(token: string): string {
	return crypto
		.createHash("sha256")
		.update((token || "").trim())
		.digest("hex");
}

export interface ComputationSummarySheet {
	approvalToken: string;
	caseId: string;
	assessmentYear: string;
	financialYear: string;
	expiresAt: string;
	client: {
		id: string;
		fullName: string;
		pan: string; // Always masked (e.g. ABXXXXX34F)
		email: string;
		mobile?: string | null;
	};
	ca: {
		firmName: string;
		caName: string;
		icaiNumber?: string | null;
	};
	computation: {
		salaryIncome: number;
		interestIncome: number;
		dividendIncome: number;
		capitalGainsStcg: number;
		capitalGainsLtcg: number;
		businessIncome: number;
		otherIncome: number;
		grossTotalIncome: number;
		totalDeductions: number;
		taxableIncome: number;
		taxRegime: string;
		taxPayable: number;
		totalTaxesPaid: number;
		refundOrDue: number;
		resultType: "REFUND_DUE" | "TAX_PAYABLE" | "NIL_BALANCE";
	};
	statutoryDeclaration: string;
	approvalUrl: string;
	whatsAppShareUrl: string;
	whatsAppMessageText: string;
	generatedAt: string;
	status: "PENDING_APPROVAL" | "APPROVED" | "EXPIRED" | "REVOKED";
	approvedAt?: string;
}

export interface ApprovalPreviewResult {
	status: "PENDING_APPROVAL" | "APPROVED" | "EXPIRED" | "REVOKED";
	isExpired: boolean;
	expiresAt: string;
	approvedAt: string | null;
	requiresPanLast4: boolean;
	assessmentYear: string;
	financialYear: string;
	clientName: string;
	maskedPan: string;
	ca: {
		firmName: string;
		caName: string;
		icaiNumber: string | null;
	};
	computation: ComputationSummarySheet["computation"];
	statutoryDeclaration: string;
}

/**
 * Service managing client computation approval sheets backed by `ca_client_approval_tokens`.
 */
export class CAClientApprovalService {
	/**
	 * Generates a branded computation summary sheet and persists a hashed 7-day token in PostgreSQL.
	 *
	 * Purpose: Create an auditable client sign-off request prior to ITR filing.
	 * Inputs: caseId, caPartnerId, baseUrl, optional idempotencyKey
	 * Outputs: ComputationSummarySheet with raw approvalUrl returned once to the CA
	 * Edge cases: Masks PAN so raw PAN is never returned or logged.
	 */
	async generateApprovalSheet(
		caseId: string,
		caPartnerId: string,
		baseUrl: string = "https://fintekpro.com",
		idempotencyKey?: string,
	): Promise<ComputationSummarySheet> {
		const [caseRecord] = await db
			.select()
			.from(agentItrCases)
			.where(eq(agentItrCases.id, caseId))
			.limit(1);

		if (!caseRecord) {
			throw new Error("Case record not found");
		}

		const [client] = await db
			.select()
			.from(users)
			.where(eq(users.id, caseRecord.clientId))
			.limit(1);

		const [caPartner] = await db
			.select({
				id: partners.id,
				companyName: partners.companyName,
				caFirmName: partners.caFirmName,
				icaiMembershipNumber: partners.icaiMembershipNumber,
			})
			.from(partners)
			.where(eq(partners.id, caPartnerId))
			.limit(1)
			.catch(() => []);

		const token = `comp_${crypto.randomBytes(24).toString("hex")}`;
		const tokenHash = hashApprovalToken(token);
		const now = new Date();
		const expiresAt = new Date(now.getTime() + APPROVAL_TTL_MS);

		const salary = Number(caseRecord.salaryIncome || 0);
		const interest = Number(caseRecord.interestIncome || 0);
		const dividend = Number(caseRecord.dividendIncome || 0);
		const stcg = Number(caseRecord.capitalGainsStcg || 0);
		const ltcg = Number(caseRecord.capitalGainsLtcg || 0);
		const business = Number(caseRecord.businessIncome || 0);
		const other = Number(caseRecord.otherIncome || 0);
		const gross =
			salary + interest + dividend + stcg + ltcg + business + other;

		const deductions = Number(caseRecord.totalDeductions || 0);
		const taxable = Number(caseRecord.taxableIncome || 0);
		const taxPayable = Number(caseRecord.taxPayable || 0);
		const tds = Number(caseRecord.tdsPaid || 0);
		const adv = Number(caseRecord.advanceTaxPaid || 0);
		const sa = Number(caseRecord.selfAssessmentTax || 0);
		const totalPaid = tds + adv + sa;
		const refundOrDue = Number(caseRecord.refundOrDue || 0);

		const resultType =
			refundOrDue < 0
				? "REFUND_DUE"
				: refundOrDue > 0
					? "TAX_PAYABLE"
					: "NIL_BALANCE";
		const clientName = client
			? `${client.firstName || ""} ${client.lastName || ""}`.trim() ||
				client.email ||
				"Client"
			: "Client";
		const masked = maskPan(client?.panNumber);
		const caName = caPartner?.companyName || "Chartered Accountant";
		const caFirm = caPartner?.caFirmName || caName;
		const statutoryDeclaration =
			"I hereby confirm that I have verified the income, deductions, and tax calculation presented in this summary and authorize my Chartered Accountant to submit this return to the Income Tax Department.";

		const computation: ComputationSummarySheet["computation"] = {
			salaryIncome: salary,
			interestIncome: interest,
			dividendIncome: dividend,
			capitalGainsStcg: stcg,
			capitalGainsLtcg: ltcg,
			businessIncome: business,
			otherIncome: other,
			grossTotalIncome: gross,
			totalDeductions: deductions,
			taxableIncome: taxable,
			taxRegime: caseRecord.taxRegime || "new",
			taxPayable,
			totalTaxesPaid: totalPaid,
			refundOrDue,
			resultType,
		};

		const snapshot = {
			assessmentYear: caseRecord.assessmentYear,
			financialYear: caseRecord.financialYear,
			clientName,
			maskedPan: masked,
			requiresPanLast4: Boolean(
				client?.panNumber && client.panNumber.trim().length === 10,
			),
			ca: {
				firmName: caFirm,
				caName,
				icaiNumber: caPartner?.icaiMembershipNumber || null,
			},
			computation,
		};

		await db.insert(caClientApprovalTokens).values({
			caseId,
			caPartnerId,
			tokenHash,
			computationSnapshot: snapshot,
			statutoryDeclaration,
			status: "PENDING_APPROVAL",
			expiresAt,
			idempotencyKey: idempotencyKey || null,
			source: "api",
		});

		const approvalUrl = `${baseUrl}/tax-approval/${token}`;
		const outcomeStr =
			resultType === "REFUND_DUE"
				? `Refund Due: ₹${Math.abs(refundOrDue).toLocaleString("en-IN")}`
				: resultType === "TAX_PAYABLE"
					? `Net Tax Due: ₹${refundOrDue.toLocaleString("en-IN")}`
					: "Nil Balance (No Tax Due / Refund)";

		const messageText = `Dear ${clientName},\n\nYour Income Tax Return computation for Assessment Year ${caseRecord.assessmentYear} (${caseRecord.itrFormType || "ITR"}) has been finalized by ${caFirm}.\n\nSummary:\n• Gross Income: ₹${gross.toLocaleString("en-IN")}\n• Taxable Income: ₹${taxable.toLocaleString("en-IN")}\n• ${outcomeStr}\n\nPlease review your computation and click the link below to provide your approval before we submit to the Income Tax Department:\n\n${approvalUrl}\n\nThank you,\n${caFirm}`;

		const mobileNumber = client?.mobile
			? client.mobile.replace(/[^0-9]/g, "")
			: "";
		const whatsAppShareUrl = mobileNumber
			? `https://api.whatsapp.com/send?phone=${mobileNumber}&text=${encodeURIComponent(messageText)}`
			: `https://api.whatsapp.com/send?text=${encodeURIComponent(messageText)}`;

		logger.info("CA_APPROVAL_TOKEN_CREATED", {
			event: "CA_APPROVAL_TOKEN_CREATED",
			user_id: caPartnerId,
			case_id: caseId,
			status: "success",
		});

		return {
			approvalToken: token,
			caseId,
			assessmentYear: caseRecord.assessmentYear,
			financialYear: caseRecord.financialYear,
			expiresAt: expiresAt.toISOString(),
			client: {
				id: caseRecord.clientId,
				fullName: clientName,
				pan: masked,
				email: client?.email || "",
				mobile: client?.mobile,
			},
			ca: {
				firmName: caFirm,
				caName,
				icaiNumber: caPartner?.icaiMembershipNumber,
			},
			computation,
			statutoryDeclaration,
			approvalUrl,
			whatsAppShareUrl,
			whatsAppMessageText: messageText,
			generatedAt: now.toISOString(),
			status: "PENDING_APPROVAL",
		};
	}

	/**
	 * Fetches a public, masked computation approval preview by raw token.
	 *
	 * Purpose: Power `/tax-approval/:token` without exposing raw PAN or client email.
	 * Inputs: token - raw URL token
	 * Outputs: ApprovalPreviewResult or null if token does not exist
	 * Edge cases: Auto-marks overdue pending tokens as EXPIRED.
	 */
	async getApprovalPreview(
		token: string,
	): Promise<ApprovalPreviewResult | null> {
		if (!token || !token.trim()) return null;
		const tokenHash = hashApprovalToken(token);

		const [row] = await db
			.select()
			.from(caClientApprovalTokens)
			.where(eq(caClientApprovalTokens.tokenHash, tokenHash))
			.limit(1);

		if (!row) return null;

		const isExpired =
			row.status === "PENDING_APPROVAL" &&
			row.expiresAt.getTime() < Date.now();
		if (isExpired) {
			await db
				.update(caClientApprovalTokens)
				.set({ status: "EXPIRED", updatedAt: new Date() })
				.where(eq(caClientApprovalTokens.id, row.id));
		}

		const snap = row.computationSnapshot as {
			assessmentYear?: string;
			financialYear?: string;
			clientName?: string;
			maskedPan?: string;
			requiresPanLast4?: boolean;
			ca?: { firmName: string; caName: string; icaiNumber: string | null };
			computation: ComputationSummarySheet["computation"];
		};

		return {
			status: isExpired ? "EXPIRED" : row.status,
			isExpired: isExpired || row.status === "EXPIRED",
			expiresAt: row.expiresAt.toISOString(),
			approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
			requiresPanLast4: Boolean(snap.requiresPanLast4),
			assessmentYear: snap.assessmentYear || "",
			financialYear: snap.financialYear || "",
			clientName: snap.clientName || "Taxpayer",
			maskedPan: snap.maskedPan || "***",
			ca: snap.ca || {
				firmName: "Chartered Accountant",
				caName: "Chartered Accountant",
				icaiNumber: null,
			},
			computation: snap.computation,
			statutoryDeclaration: row.statutoryDeclaration,
		};
	}

	/**
	 * Verifies client approval using the hashed token, optional PAN last-4 factor,
	 * and records immutable IP / User-Agent audit metadata in PostgreSQL.
	 *
	 * Purpose: Record DPDP-compliant taxpayer authorization before ITR filing.
	 * Inputs: token, optional `{ panLast4, ipAddress, userAgent }`
	 * Outputs: `{ success, caseId, approvedAt, panLast4Verified }`
	 * Edge cases: Throws structured Error on invalid, expired, already-used, or mismatched PAN last-4.
	 */
	async verifyApproval(
		token: string,
		opts?: { panLast4?: string; ipAddress?: string; userAgent?: string },
	) {
		const tokenHash = hashApprovalToken(token);
		const [row] = await db
			.select()
			.from(caClientApprovalTokens)
			.where(eq(caClientApprovalTokens.tokenHash, tokenHash))
			.limit(1);

		if (!row) {
			throw new Error("Invalid or expired approval token");
		}
		if (row.status === "APPROVED") {
			throw new Error("This computation summary has already been approved");
		}
		if (row.status === "REVOKED") {
			throw new Error("This approval link has been revoked by the CA");
		}
		if (row.status === "EXPIRED" || row.expiresAt.getTime() < Date.now()) {
			await db
				.update(caClientApprovalTokens)
				.set({ status: "EXPIRED", updatedAt: new Date() })
				.where(eq(caClientApprovalTokens.id, row.id));
			throw new Error("This approval link has expired");
		}

		const [currentCase] = await db
			.select()
			.from(agentItrCases)
			.where(eq(agentItrCases.id, row.caseId))
			.limit(1);

		let panLast4Verified = false;
		if (currentCase) {
			const [client] = await db
				.select({ panNumber: users.panNumber })
				.from(users)
				.where(eq(users.id, currentCase.clientId))
				.limit(1);

			if (
				client?.panNumber &&
				client.panNumber.trim().length === 10 &&
				opts?.panLast4
			) {
				if (!verifyPanLast4(client.panNumber, opts.panLast4)) {
					throw new Error("Last 4 characters of PAN do not match our records");
				}
				panLast4Verified = true;
			}
		}

		const approvedAt = new Date();
		const approvedAtIso = approvedAt.toISOString();

		await db.transaction(async (tx) => {
			await tx
				.update(caClientApprovalTokens)
				.set({
					status: "APPROVED",
					approvedAt,
					approverIp: opts?.ipAddress || null,
					approverUserAgent: opts?.userAgent || null,
					panLast4Verified,
					updatedAt: approvedAt,
				})
				.where(
					and(
						eq(caClientApprovalTokens.id, row.id),
						eq(caClientApprovalTokens.status, "PENDING_APPROVAL"),
					),
				);

			if (currentCase) {
				const notes: Array<{ note: string; by: string; at: string }> =
					Array.isArray(currentCase.internalNotes)
						? (currentCase.internalNotes as Array<{
								note: string;
								by: string;
								at: string;
							}>)
						: [];
				notes.push({
					note: `Client provided statutory consent on Tax Computation Summary Sheet via secure link${panLast4Verified ? " (PAN last-4 verified)" : ""}.`,
					by: "Client (Verified)",
					at: approvedAtIso,
				});

				await tx
					.update(agentItrCases)
					.set({
						internalNotes: notes,
						status: "draft_ready",
						subStatus: "client_approved",
						updatedAt: approvedAt,
					})
					.where(eq(agentItrCases.id, row.caseId));
			}
		});

		logger.info("CA_APPROVAL_VERIFIED", {
			event: "CA_APPROVAL_VERIFIED",
			case_id: row.caseId,
			pan_last4_verified: panLast4Verified,
			status: "success",
		});

		return {
			success: true,
			caseId: row.caseId,
			approvedAt: approvedAtIso,
			panLast4Verified,
		};
	}
}

export const caClientApprovalService = new CAClientApprovalService();
