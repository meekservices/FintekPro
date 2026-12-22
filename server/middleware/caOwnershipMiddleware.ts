/**
 * CA Portal Tenant Isolation & Ownership Middleware
 *
 * Prevents cross-tenant IDOR on `:partnerId` and `:caseId` routes by verifying
 * that the targeted CA partner or ITR case belongs to the authenticated user's
 * CA practice. Admin and superadmin roles retain oversight access.
 */

import { Request, Response, NextFunction } from "express";
import { and, eq, or, sql } from "drizzle-orm";
import { db } from "../db";
import { agentItrCases, partners } from "@shared/schema";
import { logger } from "../logger";

export interface CaAuthUser {
	id: string;
	email?: string;
	role?: string;
	roles?: string[] | null;
}

type CaAuthRequest = Omit<Request, "user"> & {
	user?: CaAuthUser;
};

export interface OwnedCaIdentities {
	partnerIds: string[];
	allCaIds: string[];
}

/**
 * Checks whether the authenticated user holds an admin oversight role.
 *
 * Purpose: Permit platform administrators/superadmins to inspect CA records for audits.
 * Inputs: user - Express req.user object
 * Outputs: boolean indicating admin oversight privilege
 * Edge cases: Normalizes both `role` string and `roles` array, including `super_admin` alias.
 */
export function isAdminOversightUser(
	user?: { role?: string; roles?: string[] | null } | null,
): boolean {
	if (!user) return false;
	const roles = new Set<string>();
	if (Array.isArray(user.roles)) {
		for (const r of user.roles) {
			if (typeof r === "string") roles.add(r.toLowerCase());
		}
	}
	if (typeof user.role === "string") {
		roles.add(user.role.toLowerCase());
	}
	return (
		roles.has("admin") || roles.has("superadmin") || roles.has("super_admin")
	);
}

/**
 * Resolves all CA partner IDs and user/partner identifiers owned by an authenticated user.
 *
 * Purpose: Support both `partners.userId` linkage and legacy `partners.contactEmail` linkage.
 * Inputs: user - `{ id, email }` of the authenticated session user
 * Outputs: `{ partnerIds, allCaIds }` deduplicated identifier arrays
 * Edge cases: Handles empty email safely without matching blank strings.
 */
export async function resolveOwnedCaIdentities(user: {
	id: string;
	email?: string;
}): Promise<OwnedCaIdentities> {
	const emailClean = (user.email || "").trim().toLowerCase();
	const matchCond = emailClean
		? or(
				eq(partners.userId, user.id),
				sql`lower(${partners.contactEmail}) = ${emailClean}`,
			)
		: eq(partners.userId, user.id);

	const rows = await db
		.select({ id: partners.id })
		.from(partners)
		.where(and(eq(partners.partnerType, "chartered_accountant"), matchCond));

	const partnerIds = rows.map((r) => r.id);
	const allCaIds = Array.from(new Set([user.id, ...partnerIds]));
	return { partnerIds, allCaIds };
}

/**
 * Pure ownership evaluation helper for CA partner resources (exported for unit tests).
 *
 * Purpose: Determine whether a target partnerId is owned by the caller.
 * Inputs: targetPartnerId, user, ownedIdentities
 * Outputs: boolean
 * Edge cases: Returns true for admin oversight users even without matching partnerIds.
 */
export function canAccessPartnerId(
	targetPartnerId: string,
	user: { id: string; role?: string; roles?: string[] | null },
	owned: OwnedCaIdentities,
): boolean {
	if (isAdminOversightUser(user)) return true;
	if (!targetPartnerId) return false;
	return (
		targetPartnerId === user.id ||
		owned.partnerIds.includes(targetPartnerId) ||
		owned.allCaIds.includes(targetPartnerId)
	);
}

/**
 * Middleware: Enforce that `:partnerId` (or body fallback keys) belongs to `req.user`.
 *
 * Purpose: Block cross-tenant IDOR reads/mutations across CA practice endpoints.
 * Inputs: paramName (default "partnerId"), bodyFallbackKeys (default ["partnerId", "caPartnerId"])
 * Outputs: Calls next() if authorized; sends 401/400/403 structured error otherwise.
 * Edge cases: Admin/superadmin oversight bypasses tenant check.
 */
export function requireCaPartnerOwnership(
	paramName = "partnerId",
	bodyFallbackKeys: string[] = ["partnerId", "caPartnerId"],
) {
	return async (
		req: Request,
		res: Response,
		next: NextFunction,
	): Promise<void> => {
		const user = (req as CaAuthRequest).user;
		if (!user) {
			res.status(401).json({
				success: false,
				error_code: "AUTH_REQUIRED",
				message: "Authentication required",
				retryable: false,
			});
			return;
		}

		if (isAdminOversightUser(user)) {
			next();
			return;
		}

		let targetPartnerId = req.params?.[paramName];
		if (!targetPartnerId && req.body && typeof req.body === "object") {
			for (const key of bodyFallbackKeys) {
				const candidate = req.body[key];
				if (typeof candidate === "string" && candidate.trim()) {
					targetPartnerId = candidate.trim();
					break;
				}
			}
		}

		if (!targetPartnerId) {
			res.status(400).json({
				success: false,
				error_code: "MISSING_PARTNER_ID",
				message: "CA partner identifier is required",
				retryable: false,
			});
			return;
		}

		try {
			const owned = await resolveOwnedCaIdentities(user);
			if (!canAccessPartnerId(targetPartnerId, user, owned)) {
				logger.warn("CA_IDOR_BLOCKED", {
					event: "CA_IDOR_BLOCKED",
					user_id: user.id,
					target_partner_id: targetPartnerId,
					path: req.path,
					status: "forbidden",
				});
				res.status(403).json({
					success: false,
					error_code: "CA_PARTNER_FORBIDDEN",
					message: "Access denied: partner resource belongs to another CA.",
					retryable: false,
				});
				return;
			}
			next();
		} catch (error) {
			logger.error("CA_OWNERSHIP_CHECK_ERROR", {
				event: "CA_OWNERSHIP_CHECK_ERROR",
				user_id: user.id,
				path: req.path,
				status: "error",
				error,
			});
			res.status(500).json({
				success: false,
				error_code: "CA_OWNERSHIP_CHECK_FAILED",
				message: "Failed to verify CA partner ownership",
				retryable: true,
			});
		}
	};
}

/**
 * Middleware: Enforce that `:caseId` (or `req.body.caseId`) is assigned to `req.user`.
 *
 * Purpose: Prevent cross-tenant IDOR on ITR case detail, computation, queries, and completion.
 * Inputs: paramName (default "caseId"), optionalInBody (default false)
 * Outputs: Calls next() if authorized; sends 401/400/403/404 structured error otherwise.
 * Edge cases: When optionalInBody is true and no caseId is provided, permits pass-through.
 */
export function requireCaCaseOwnership(
	paramName = "caseId",
	optionalInBody = false,
) {
	return async (
		req: Request,
		res: Response,
		next: NextFunction,
	): Promise<void> => {
		const user = (req as CaAuthRequest).user;
		if (!user) {
			res.status(401).json({
				success: false,
				error_code: "AUTH_REQUIRED",
				message: "Authentication required",
				retryable: false,
			});
			return;
		}

		const paramCaseId = req.params?.[paramName];
		const bodyCaseId =
			req.body && typeof req.body === "object" && typeof req.body.caseId === "string"
				? req.body.caseId.trim()
				: "";
		const caseId = (paramCaseId || bodyCaseId || "").trim();

		if (!caseId) {
			if (optionalInBody) {
				next();
				return;
			}
			res.status(400).json({
				success: false,
				error_code: "MISSING_CASE_ID",
				message: "Case ID is required",
				retryable: false,
			});
			return;
		}

		if (isAdminOversightUser(user)) {
			next();
			return;
		}

		try {
			const [caseRow] = await db
				.select({ id: agentItrCases.id, caId: agentItrCases.caId })
				.from(agentItrCases)
				.where(eq(agentItrCases.id, caseId))
				.limit(1);

			if (!caseRow) {
				res.status(404).json({
					success: false,
					error_code: "CA_CASE_NOT_FOUND",
					message: "Case not found",
					retryable: false,
				});
				return;
			}

			const owned = await resolveOwnedCaIdentities(user);
			if (!caseRow.caId || !owned.allCaIds.includes(caseRow.caId)) {
				logger.warn("CA_CASE_IDOR_BLOCKED", {
					event: "CA_CASE_IDOR_BLOCKED",
					user_id: user.id,
					case_id: caseId,
					path: req.path,
					status: "forbidden",
				});
				res.status(403).json({
					success: false,
					error_code: "CA_CASE_FORBIDDEN",
					message: "Access denied: case is not assigned to your CA practice.",
					retryable: false,
				});
				return;
			}

			next();
		} catch (error) {
			logger.error("CA_CASE_OWNERSHIP_CHECK_ERROR", {
				event: "CA_CASE_OWNERSHIP_CHECK_ERROR",
				user_id: user.id,
				case_id: caseId,
				path: req.path,
				status: "error",
				error,
			});
			res.status(500).json({
				success: false,
				error_code: "CA_OWNERSHIP_CHECK_FAILED",
				message: "Failed to verify CA case ownership",
				retryable: true,
			});
		}
	};
}
