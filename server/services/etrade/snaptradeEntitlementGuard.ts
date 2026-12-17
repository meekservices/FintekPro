/**
 * SnapTrade Entitlement & Cost-Control Guard
 *
 * Purpose:
 *   Prevents free/non-paying users from consuming paid SnapTrade per-user seats
 *   (INR 99/user/mo at INR 99/USD) or exhausting the 5-connection free Test quota.
 *
 * Policy:
 *   - Admin, Superadmin, CA, RIA, Agent, and Partner roles are always entitled.
 *   - Paid client tiers (pro, global_wealth_pro, hni, uhni, wealth, enterprise)
 *     are entitled.
 *   - During Phase 0 beta testing, setting `SNAPTRADE_ALLOW_BETA_ALL=true` allows
 *     authenticated beta testers up to `SNAPTRADE_MAX_ACTIVE_CONNECTIONS` (default 5 in test).
 */

import { Request, Response, NextFunction } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { etradeStockPlanAccounts } from "@shared/schema";
import { hasRole } from "../../middleware/auth";

const PAID_TIERS = new Set([
	"pro",
	"global_wealth_pro",
	"wealth",
	"hni",
	"uhni",
	"enterprise",
	"ca_assisted",
	"ria_client",
]);

export interface SnaptradeEntitlementResult {
	allowed: boolean;
	reason?: string;
	tier: string;
	isTestMode: boolean;
	activeSnaptradeUsers: number;
	maxSnaptradeUsers: number | null;
}

/**
 * Evaluates whether a user is entitled to create/sync a paid SnapTrade connection.
 */
export async function checkSnaptradeEntitlement(user: {
	id: string;
	role?: string;
	roles?: string[];
	subscriptionTier?: string;
	plan?: string;
}): Promise<SnaptradeEntitlementResult> {
	const clientId = process.env.SNAPTRADE_CLIENT_ID || "";
	const isTestMode = clientId.includes("-TEST-");
	const allowBetaAll = process.env.SNAPTRADE_ALLOW_BETA_ALL === "true";

	const maxFromEnv = process.env.SNAPTRADE_MAX_ACTIVE_CONNECTIONS
		? Number(process.env.SNAPTRADE_MAX_ACTIVE_CONNECTIONS)
		: isTestMode
			? 5
			: null;

	const isPrivilegedRole = hasRole(user, [
		"admin",
		"superadmin",
		"master_agent",
		"agent",
		"partner",
		"ca",
		"ria",
	]);

	const rawTier = String(
		user.subscriptionTier || user.plan || (isPrivilegedRole ? "advisor" : "free"),
	).toLowerCase();

	const hasPaidTier = isPrivilegedRole || PAID_TIERS.has(rawTier) || allowBetaAll;

	// Count distinct users with an active SnapTrade profile
	const [countRow] = await db
		.select({
			count: sql<number>`count(distinct ${etradeStockPlanAccounts.userId})::int`,
		})
		.from(etradeStockPlanAccounts)
		.where(
			and(
				eq(etradeStockPlanAccounts.connectionMode, "AGGREGATOR_SNAPTRADE"),
				eq(etradeStockPlanAccounts.status, "connected"),
			),
		);

	const activeSnaptradeUsers = countRow?.count || 0;

	if (!hasPaidTier) {
		return {
			allowed: false,
			reason:
				"Live brokerage auto-sync via SnapTrade requires Global Wealth Pro (INR 4,999–5,999/yr), CA-Assisted, or RIA advisory tier. Free users can use the zero-cost E*TRADE CSV Statement Import.",
			tier: rawTier,
			isTestMode,
			activeSnaptradeUsers,
			maxSnaptradeUsers: maxFromEnv,
		};
	}

	if (maxFromEnv !== null && activeSnaptradeUsers >= maxFromEnv) {
		// Allow existing already-connected user to continue syncing
		const [alreadyConnected] = await db
			.select({ id: etradeStockPlanAccounts.id })
			.from(etradeStockPlanAccounts)
			.where(
				and(
					eq(etradeStockPlanAccounts.userId, user.id),
					eq(etradeStockPlanAccounts.connectionMode, "AGGREGATOR_SNAPTRADE"),
					eq(etradeStockPlanAccounts.status, "connected"),
				),
			)
			.limit(1);

		if (!alreadyConnected) {
			return {
				allowed: false,
				reason: `SnapTrade ${isTestMode ? "Test" : "configured"} connection cap (${maxFromEnv}) reached. Disconnect an inactive user or upgrade SnapTrade plan.`,
				tier: rawTier,
				isTestMode,
				activeSnaptradeUsers,
				maxSnaptradeUsers: maxFromEnv,
			};
		}
	}

	return {
		allowed: true,
		tier: rawTier,
		isTestMode,
		activeSnaptradeUsers,
		maxSnaptradeUsers: maxFromEnv,
	};
}

/**
 * Express middleware enforcing paid-tier entitlement on SnapTrade connect/sync routes.
 */
export async function requireSnaptradeEntitlement(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	const user = (
		req as Request & {
			user?: {
				id?: string;
				role?: string;
				roles?: string[];
				subscriptionTier?: string;
				plan?: string;
			};
		}
	).user;

	if (!user?.id) {
		return res.status(401).json({
			success: false,
			error: {
				error_code: "UNAUTHORIZED",
				message: "Authentication required",
				retryable: false,
			},
			meta: { timestamp: new Date().toISOString(), version: "1.0.0" },
		});
	}

	try {
		const entitlement = await checkSnaptradeEntitlement({
			id: String(user.id),
			role: user.role,
			roles: user.roles,
			subscriptionTier: user.subscriptionTier,
			plan: user.plan,
		});

		if (!entitlement.allowed) {
			return res.status(402).json({
				success: false,
				error: {
					error_code: "SNAPTRADE_UPGRADE_REQUIRED",
					message: entitlement.reason || "Paid subscription required for live SnapTrade sync",
					retryable: false,
				},
				data: {
					tier: entitlement.tier,
					upgradePath: "/pricing?feature=global-wealth-pro",
					freeAlternative: "STATEMENT_IMPORT",
				},
				meta: { timestamp: new Date().toISOString(), version: "1.0.0" },
			});
		}

		return next();
	} catch (err: unknown) {
		return res.status(500).json({
			success: false,
			error: {
				error_code: "ENTITLEMENT_CHECK_FAILED",
				message:
					err instanceof Error
						? err.message
						: "Failed to verify SnapTrade entitlement",
				retryable: true,
			},
			meta: { timestamp: new Date().toISOString(), version: "1.0.0" },
		});
	}
}
