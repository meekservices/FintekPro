import { logger } from "../../logger";
import { db } from "../../db";
import { users } from "@shared/schema";
import { eq } from "drizzle-orm";

export type Role =
	| "USER"
	| "CLIENT"
	| "AGENT"
	| "SUB_AGENT"
	| "PARTNER"
	| "CA"
	| "RIA"
	| "COMPLIANCE_OFFICER"
	| "ADMIN"
	| "SUPERADMIN";

export enum Action {
	VIEW_PORTFOLIO = "VIEW_PORTFOLIO",
	EXECUTE_TRADE = "EXECUTE_TRADE",
	APPROVE_KYC = "APPROVE_KYC",
	MANAGE_AGENTS = "MANAGE_AGENTS",
	VIEW_COMMISSION = "VIEW_COMMISSION",
	OVERRIDE_RISK = "OVERRIDE_RISK",
}

export class RbacEngine {
	// Define base policies with Maker-Checker separation (SEBI/RBI governance)
	private policies: Record<Role, Action[]> = {
		USER: [Action.VIEW_PORTFOLIO, Action.EXECUTE_TRADE],
		CLIENT: [Action.VIEW_PORTFOLIO, Action.EXECUTE_TRADE],
		AGENT: [Action.VIEW_PORTFOLIO, Action.VIEW_COMMISSION],
		SUB_AGENT: [Action.VIEW_PORTFOLIO, Action.VIEW_COMMISSION],
		PARTNER: [Action.VIEW_PORTFOLIO, Action.VIEW_COMMISSION, Action.MANAGE_AGENTS],
		CA: [Action.VIEW_PORTFOLIO, Action.VIEW_COMMISSION],
		RIA: [Action.VIEW_PORTFOLIO],
		COMPLIANCE_OFFICER: [Action.VIEW_PORTFOLIO, Action.APPROVE_KYC, Action.OVERRIDE_RISK],
		ADMIN: [
			Action.VIEW_PORTFOLIO,
			Action.APPROVE_KYC,
			Action.MANAGE_AGENTS,
			Action.VIEW_COMMISSION,
		],
		SUPERADMIN: [
			Action.VIEW_PORTFOLIO,
			Action.EXECUTE_TRADE,
			Action.APPROVE_KYC,
			Action.MANAGE_AGENTS,
			Action.VIEW_COMMISSION,
			Action.OVERRIDE_RISK,
		],
	};

	/**
	 * Checks if a user has permission to perform an action
	 */
	async checkPermission(userId: string, action: Action): Promise<boolean> {
		try {
			const [user] = await db
				.select()
				.from(users)
				.where(eq(users.id, userId))
				.limit(1);

			if (!user) {
				logger.warn(`[RBAC] User ${userId} not found during permission check`);
				return false;
			}

			// Normalize DB lowercase role array (e.g. ["admin", "partner"]) to uppercase policy keys
			const rawRoles: string[] =
				Array.isArray(user.roles) && user.roles.length > 0
					? user.roles
					: ["user"];
			const normalizedRoles = rawRoles.map((r) => {
				const upper = String(r).trim().toUpperCase();
				return (upper === "SUPER_ADMIN" ? "SUPERADMIN" : upper) as Role;
			});
			const allowedActionsSet = new Set<Action>();
			let matchedKnownRole = false;
			for (const roleKey of normalizedRoles) {
				const roleActions = this.policies[roleKey];
				if (roleActions) {
					matchedKnownRole = true;
					for (const act of roleActions) {
						allowedActionsSet.add(act);
					}
				}
			}
			if (!matchedKnownRole) {
				logger.warn(
					`[RBAC] Unknown roles "${rawRoles.join(",")}" for user ${userId} — denying ${action}`,
				);
				return false;
			}
			const hasPermission = allowedActionsSet.has(action);
			const primaryRole = normalizedRoles[0] || ("USER" as Role);

			if (!hasPermission) {
				logger.warn(
					`[RBAC] Access denied: User ${userId} (${normalizedRoles.join(",")}) attempted ${action}`,
				);
			} else if (action === Action.OVERRIDE_RISK || action === Action.APPROVE_KYC) {
				logger.info("[RBAC] Privileged compliance check granted", {
					event: "RBAC_PRIVILEGED_CHECK",
					user_id: userId,
					role: primaryRole,
					roles: normalizedRoles,
					action,
					status: "granted",
				});
			}

			return hasPermission;
		} catch (error: any) {
			logger.error(`[RBAC] Error checking permissions`, {
				error: error.message,
			});
			return false; // Secure by default
		}
	}

	/**
	 * For Express middleware
	 */
	requirePermission(action: Action) {
		return async (req: any, res: any, next: any) => {
			const userId = req.user?.id;
			if (!userId) {
				return res.status(401).json({ message: "Unauthorized" });
			}

			const hasPermission = await this.checkPermission(userId, action);
			if (hasPermission) {
				next();
			} else {
				res.status(403).json({ message: "Forbidden" });
			}
		};
	}
}

export const rbacEngine = new RbacEngine();
