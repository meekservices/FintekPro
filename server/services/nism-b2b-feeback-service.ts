/**
 * FintekPro Academy — 100% Partner Fee-Back & B2B Corporate/College Seat Portal Service
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - Drizzle ORM only (zero raw SQL mutations)
 * - Deterministic ₹5,00,000 AUM milestone eligibility evaluation
 * - Idempotent seat redemption and fee-back claims
 * - Structured JSON logs: { event, user_id, latency_ms, status }
 */

import crypto from "crypto";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import {
	nismB2bOrgs,
	nismB2bSeatAssignments,
	nismFeebackClaims,
	nismPassOrders,
	nismQuestionAttempts,
	nismUserEntitlements,
	type NismB2bOrgRow,
	type NismFeebackClaimRow,
} from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";

export const PARTNER_FEEBACK_AUM_THRESHOLD_INR = 500000; // ₹5 lakh verified AUM/SIP mobilization

export interface FeebackEvaluationResult {
	eligible: boolean;
	status: "pending_aum" | "approved";
	creditAmountInr: number;
	verifiedAumInr: number;
	aumShortfallInr: number;
	thresholdInr: number;
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Deterministically evaluate 100% Exam-Prep Fee-Back milestone readiness.
 *
 * Purpose: Transparent, reproducible credit qualification rule (₹5L AUM mobilization after NISM pass).
 * Inputs: baseFeePaidInr, verifiedAumInr, digilockerVerified, optional calculationTimestamp.
 * Outputs: FeebackEvaluationResult with shortfall and status.
 * Edge cases: Negative inputs clamped to 0; DigiLocker verification required before auto-approval.
 */
export function evaluatePartnerFeebackEligibility(params: {
	baseFeePaidInr: number;
	verifiedAumInr: number;
	digilockerVerified: boolean;
	calculationTimestamp?: string;
}): FeebackEvaluationResult {
	const fee = Math.max(0, Math.round(params.baseFeePaidInr * 100) / 100);
	const aum = Math.max(0, Math.round(params.verifiedAumInr * 100) / 100);
	const shortfall = Math.max(0, PARTNER_FEEBACK_AUM_THRESHOLD_INR - aum);
	const approved = params.digilockerVerified && aum >= PARTNER_FEEBACK_AUM_THRESHOLD_INR && fee > 0;

	return {
		eligible: fee > 0,
		status: approved ? "approved" : "pending_aum",
		creditAmountInr: fee,
		verifiedAumInr: aum,
		aumShortfallInr: shortfall,
		thresholdInr: PARTNER_FEEBACK_AUM_THRESHOLD_INR,
		engine_version: "nism-feeback-v1.0.0",
		calculation_timestamp: params.calculationTimestamp ?? new Date().toISOString(),
	};
}

class NismB2bAndFeebackService {
	/**
	 * Fetch a user's Fee-Back eligible orders and submitted claims.
	 *
	 * Purpose: Show partners how to claim 100% of their NISM prep fee back upon empanelment.
	 * Inputs: userId.
	 * Outputs: Eligible entitlements + existing fee-back claims + ₹5L threshold metadata.
	 * Edge cases: Gracefully returns empty arrays if DB is unavailable.
	 */
	async getFeebackStatus(userId: string): Promise<{
		thresholdInr: number;
		eligiblePasses: Array<{
			orderRef: string;
			courseId: string;
			planCode: string;
			claimed: boolean;
		}>;
		claims: NismFeebackClaimRow[];
	}> {
		try {
			const [ents, claims] = await Promise.all([
				db
					.select()
					.from(nismUserEntitlements)
					.where(
						and(
							eq(nismUserEntitlements.userId, userId),
							eq(nismUserEntitlements.feebackEligible, true),
						),
					)
					.orderBy(desc(nismUserEntitlements.createdAt)),
				db
					.select()
					.from(nismFeebackClaims)
					.where(eq(nismFeebackClaims.userId, userId))
					.orderBy(desc(nismFeebackClaims.createdAt)),
			]);

			const seenOrders = new Set<string>();
			const eligiblePasses: Array<{
				orderRef: string;
				courseId: string;
				planCode: string;
				claimed: boolean;
			}> = [];
			for (const e of ents) {
				if (!e.orderRef || seenOrders.has(e.orderRef)) continue;
				seenOrders.add(e.orderRef);
				eligiblePasses.push({
					orderRef: e.orderRef,
					courseId: e.courseId,
					planCode: e.planCode,
					claimed: Boolean(e.feebackClaimedAt),
				});
			}

			return {
				thresholdInr: PARTNER_FEEBACK_AUM_THRESHOLD_INR,
				eligiblePasses,
				claims,
			};
		} catch {
			return {
				thresholdInr: PARTNER_FEEBACK_AUM_THRESHOLD_INR,
				eligiblePasses: [],
				claims: [],
			};
		}
	}

	/**
	 * Submit an idempotent 100% Partner Fee-Back claim linked to a paid NISM Exam Pass order.
	 *
	 * Purpose: Convert successful NISM exam passers into empaneled FintekPro wealth partners.
	 * Inputs: userId, orderRef, courseId, certificateNumber, digilockerVerified, verifiedAumInr.
	 * Outputs: Persisted claim row + deterministic evaluation.
	 * Edge cases: Re-submitting for the same (userId, orderRef) returns the existing claim cleanly.
	 */
	async submitFeebackClaim(params: {
		userId: string;
		orderRef: string;
		courseId: string;
		certificateNumber: string;
		digilockerVerified?: boolean;
		verifiedAumInr?: number;
	}): Promise<{
		claim: NismFeebackClaimRow;
		evaluation: FeebackEvaluationResult;
		idempotentReplay: boolean;
	}> {
		const start = Date.now();
		const [existing] = await db
			.select()
			.from(nismFeebackClaims)
			.where(
				and(
					eq(nismFeebackClaims.userId, params.userId),
					eq(nismFeebackClaims.orderRef, params.orderRef),
				),
			)
			.limit(1);

		if (existing) {
			return {
				claim: existing,
				evaluation: evaluatePartnerFeebackEligibility({
					baseFeePaidInr: Number(existing.creditAmountInr),
					verifiedAumInr: Number(existing.verifiedAumInr),
					digilockerVerified: existing.digilockerVerified,
				}),
				idempotentReplay: true,
			};
		}

		const [order] = await db
			.select()
			.from(nismPassOrders)
			.where(
				and(
					eq(nismPassOrders.orderRef, params.orderRef),
					eq(nismPassOrders.userId, params.userId),
					eq(nismPassOrders.status, "paid"),
				),
			)
			.limit(1);

		if (!order) {
			throw new Error("ORDER_NOT_FOUND: Paid NISM Exam Pass order not found for fee-back claim.");
		}

		const creditAmount = Number(order.taxableInr);
		const evaluation = evaluatePartnerFeebackEligibility({
			baseFeePaidInr: creditAmount,
			verifiedAumInr: params.verifiedAumInr ?? 0,
			digilockerVerified: Boolean(params.digilockerVerified),
		});

		const [inserted] = await db
			.insert(nismFeebackClaims)
			.values({
				userId: params.userId,
				orderRef: params.orderRef,
				courseId: params.courseId.trim().toLowerCase(),
				certificateNumber: params.certificateNumber.trim().toUpperCase(),
				digilockerVerified: Boolean(params.digilockerVerified),
				verifiedAumInr: evaluation.verifiedAumInr.toFixed(2),
				creditAmountInr: evaluation.creditAmountInr.toFixed(2),
				status: evaluation.status,
				source: "api",
			})
			.returning();

		await db
			.update(nismUserEntitlements)
			.set({ feebackClaimedAt: new Date(), updatedAt: new Date() })
			.where(
				and(
					eq(nismUserEntitlements.userId, params.userId),
					eq(nismUserEntitlements.orderRef, params.orderRef),
				),
			);

		logger.info("NISM_FEEBACK_CLAIM_SUBMITTED", {
			event: "NISM_FEEBACK_CLAIM_SUBMITTED",
			user_id: params.userId,
			latency_ms: Date.now() - start,
			status: "ok",
			order_ref: params.orderRef,
			claim_status: evaluation.status,
		});

		return { claim: inserted, evaluation, idempotentReplay: false };
	}

	/**
	 * Provision a B2B Corporate or College bulk seat organization cohort.
	 *
	 * Purpose: Enable broking houses, banks, AMCs, and MBA colleges to manage bulk NISM exam seats.
	 * Inputs: adminUserId, orgName, optional gstin, optional orderRef, seatsPurchased, validityDays.
	 * Outputs: Created NismB2bOrgRow with unique orgCode.
	 * Edge cases: Enforces seatsPurchased in [5, 1000] and positive validityDays.
	 */
	async createB2bOrgCohort(params: {
		adminUserId: string;
		orgName: string;
		gstin?: string;
		orderRef?: string;
		seatsPurchased?: number;
		validityDays?: number;
	}): Promise<NismB2bOrgRow> {
		const start = Date.now();
		const seats = Math.min(1000, Math.max(5, Math.floor(params.seatsPurchased ?? 25)));
		const validityDays = Math.min(365, Math.max(30, Math.floor(params.validityDays ?? 90)));
		const slugPrefix = params.orgName
			.toUpperCase()
			.replace(/[^A-Z0-9]/g, "")
			.slice(0, 6) || "CORP";
		const orgCode = `${slugPrefix}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
		const expiresAt = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000);

		const [org] = await db
			.insert(nismB2bOrgs)
			.values({
				orgCode,
				orgName: params.orgName.trim(),
				adminUserId: params.adminUserId,
				gstin: params.gstin?.trim().toUpperCase() || null,
				planCode: "nism_b2b_25",
				orderRef: params.orderRef || null,
				seatsPurchased: seats,
				seatsAssigned: 0,
				expiresAt,
				isActive: true,
				source: "api",
			})
			.returning();

		logger.info("NISM_B2B_ORG_CREATED", {
			event: "NISM_B2B_ORG_CREATED",
			user_id: params.adminUserId,
			latency_ms: Date.now() - start,
			status: "ok",
			org_code: orgCode,
			seats_purchased: seats,
		});

		return org;
	}

	/**
	 * Bulk-assign redeemable NISM Pro seat codes to corporate employees or college students.
	 *
	 * Purpose: Generate unique FP-SEAT codes without exceeding seatsPurchased capacity.
	 * Inputs: orgCode, adminUserId, assignees array (email, optional name, optional courseId).
	 * Outputs: Newly issued seat codes + remaining seat capacity.
	 * Edge cases: Rejects assignment if requested batch exceeds remaining capacity or admin mismatch.
	 */
	async assignBulkSeats(params: {
		orgCode: string;
		adminUserId: string;
		assignees: Array<{ email: string; name?: string; courseId?: string }>;
	}): Promise<{
		orgCode: string;
		assignedCount: number;
		seatsRemaining: number;
		seats: Array<{ seatCode: string; assigneeEmail: string; courseId: string }>;
	}> {
		const start = Date.now();
		const [org] = await db
			.select()
			.from(nismB2bOrgs)
			.where(
				and(
					eq(nismB2bOrgs.orgCode, params.orgCode.trim().toUpperCase()),
					eq(nismB2bOrgs.adminUserId, params.adminUserId),
					eq(nismB2bOrgs.isActive, true),
				),
			)
			.limit(1);

		if (!org) {
			throw new Error("ORG_NOT_FOUND: B2B organization cohort not found or unauthorized.");
		}

		const remaining = org.seatsPurchased - org.seatsAssigned;
		if (params.assignees.length > remaining) {
			throw new Error(
				`SEAT_CAPACITY_EXCEEDED: Requested ${params.assignees.length} seats but only ${remaining} remain.`,
			);
		}

		const created: Array<{ seatCode: string; assigneeEmail: string; courseId: string }> = [];
		for (const person of params.assignees) {
			const seatCode = `FP-SEAT-${crypto.randomBytes(2).toString("hex").toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
			const cid = (person.courseId || "*").trim().toLowerCase();
			await db.insert(nismB2bSeatAssignments).values({
				orgId: org.id,
				seatCode,
				assigneeEmail: person.email.trim().toLowerCase(),
				assigneeName: person.name?.trim() || null,
				courseId: cid,
				status: "invited",
				source: "api",
			});
			created.push({
				seatCode,
				assigneeEmail: person.email.trim().toLowerCase(),
				courseId: cid,
			});
		}

		await db
			.update(nismB2bOrgs)
			.set({
				seatsAssigned: sql`${nismB2bOrgs.seatsAssigned} + ${created.length}`,
				updatedAt: new Date(),
			})
			.where(eq(nismB2bOrgs.id, org.id));

		logger.info("NISM_B2B_SEATS_ASSIGNED", {
			event: "NISM_B2B_SEATS_ASSIGNED",
			user_id: params.adminUserId,
			latency_ms: Date.now() - start,
			status: "ok",
			org_code: org.orgCode,
			assigned_count: created.length,
		});

		return {
			orgCode: org.orgCode,
			assignedCount: created.length,
			seatsRemaining: remaining - created.length,
			seats: created,
		};
	}

	/**
	 * Redeem a Corporate/College seat token (FP-SEAT-XXXX-XXXX) to unlock Pro NISM access immediately.
	 *
	 * Purpose: Zero-friction learner onboarding for B2B corporate & campus cohorts.
	 * Inputs: userId, seatCode.
	 * Outputs: Activated entitlement details (orgName, courseId, expiresAt).
	 * Edge cases: Re-redeeming by the same user is idempotent; redeeming another user's active seat throws cleanly.
	 */
	async redeemSeatCode(params: {
		userId: string;
		seatCode: string;
	}): Promise<{
		seatCode: string;
		orgName: string;
		courseId: string;
		expiresAt: string;
		idempotentReplay: boolean;
	}> {
		const start = Date.now();
		const code = params.seatCode.trim().toUpperCase();
		const [seat] = await db
			.select()
			.from(nismB2bSeatAssignments)
			.where(eq(nismB2bSeatAssignments.seatCode, code))
			.limit(1);

		if (!seat || seat.status === "revoked") {
			throw new Error("INVALID_SEAT_CODE: Seat code is invalid or revoked.");
		}

		const [org] = await db
			.select()
			.from(nismB2bOrgs)
			.where(
				and(
					eq(nismB2bOrgs.id, seat.orgId),
					eq(nismB2bOrgs.isActive, true),
					gt(nismB2bOrgs.expiresAt, new Date()),
				),
			)
			.limit(1);

		if (!org) {
			throw new Error("SEAT_EXPIRED: Corporate/College seat cohort has expired.");
		}

		if (seat.status === "active") {
			if (seat.assigneeUserId === params.userId) {
				return {
					seatCode: seat.seatCode,
					orgName: org.orgName,
					courseId: seat.courseId,
					expiresAt: org.expiresAt.toISOString(),
					idempotentReplay: true,
				};
			}
			throw new Error("SEAT_ALREADY_CLAIMED: This seat code has already been redeemed.");
		}

		await db
			.update(nismB2bSeatAssignments)
			.set({
				assigneeUserId: params.userId,
				status: "active",
				activatedAt: new Date(),
				updatedAt: new Date(),
			})
			.where(eq(nismB2bSeatAssignments.id, seat.id));

		await db.insert(nismUserEntitlements).values({
			userId: params.userId,
			courseId: seat.courseId,
			planCode: org.planCode,
			orderRef: org.orderRef ?? seat.seatCode,
			grantSource: "b2b_seat",
			startsAt: new Date(),
			expiresAt: org.expiresAt,
			feebackEligible: false,
			source: "api",
		});

		logger.info("NISM_B2B_SEAT_REDEEMED", {
			event: "NISM_B2B_SEAT_REDEEMED",
			user_id: params.userId,
			latency_ms: Date.now() - start,
			status: "ok",
			org_code: org.orgCode,
			seat_code: code,
		});

		return {
			seatCode: seat.seatCode,
			orgName: org.orgName,
			courseId: seat.courseId,
			expiresAt: org.expiresAt.toISOString(),
			idempotentReplay: false,
		};
	}

	/**
	 * Build an HR / Branch-Head Exam Readiness Dashboard for a B2B organization cohort.
	 *
	 * Purpose: Show real-time seat utilization and employee/student mock readiness before paying NISM exam fees.
	 * Inputs: orgCode, adminUserId.
	 * Outputs: Cohort utilization + per-learner mock attempts, accuracy %, and readiness band.
	 * Edge cases: Handles zero-attempt learners cleanly as "Not Started".
	 */
	async getOrgReadinessDashboard(
		orgCode: string,
		adminUserId: string,
	): Promise<{
		orgCode: string;
		orgName: string;
		seatsPurchased: number;
		seatsAssigned: number;
		seatsActivated: number;
		expiresAt: string;
		learners: Array<{
			seatCode: string;
			assigneeEmail: string;
			assigneeName: string | null;
			status: string;
			totalAttempts: number;
			accuracyPct: number;
			readinessBand: "Exam-Ready" | "Building Momentum" | "Needs Revision" | "Not Started";
		}>;
	}> {
		const [org] = await db
			.select()
			.from(nismB2bOrgs)
			.where(
				and(
					eq(nismB2bOrgs.orgCode, orgCode.trim().toUpperCase()),
					eq(nismB2bOrgs.adminUserId, adminUserId),
				),
			)
			.limit(1);

		if (!org) {
			throw new Error("ORG_NOT_FOUND: B2B organization cohort not found or unauthorized.");
		}

		const seats = await db
			.select()
			.from(nismB2bSeatAssignments)
			.where(eq(nismB2bSeatAssignments.orgId, org.id))
			.orderBy(desc(nismB2bSeatAssignments.createdAt));

		const learners = [];
		for (const s of seats) {
			let totalAttempts = 0;
			let accuracyPct = 0;
			let readinessBand: "Exam-Ready" | "Building Momentum" | "Needs Revision" | "Not Started" =
				"Not Started";

			if (s.assigneeUserId) {
				const attempts = await db
					.select()
					.from(nismQuestionAttempts)
					.where(eq(nismQuestionAttempts.userId, s.assigneeUserId));
				totalAttempts = attempts.length;
				if (totalAttempts > 0) {
					const correct = attempts.filter((a) => a.isCorrect).length;
					accuracyPct = Math.round((correct / totalAttempts) * 10000) / 100;
					readinessBand =
						accuracyPct >= 75 && totalAttempts >= 25
							? "Exam-Ready"
							: accuracyPct >= 55
								? "Building Momentum"
								: "Needs Revision";
				}
			}

			learners.push({
				seatCode: s.seatCode,
				assigneeEmail: s.assigneeEmail,
				assigneeName: s.assigneeName,
				status: s.status,
				totalAttempts,
				accuracyPct,
				readinessBand,
			});
		}

		return {
			orgCode: org.orgCode,
			orgName: org.orgName,
			seatsPurchased: org.seatsPurchased,
			seatsAssigned: org.seatsAssigned,
			seatsActivated: seats.filter((s) => s.status === "active").length,
			expiresAt: org.expiresAt.toISOString(),
			learners,
		};
	}
}

export const nismB2bAndFeebackService = new NismB2bAndFeebackService();
