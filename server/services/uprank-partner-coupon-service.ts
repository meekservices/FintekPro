import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import {
	agentPerformanceMetrics,
	clientAgentRelationships,
	customerCareAgents,
	portfolioHoldings,
	portfolios,
	users,
} from "@shared/schema";
import {
	evaluatePartnerUprankEligibility,
	mintUprankPartnerCoupon,
	type MintedUprankCoupon,
	type PartnerUprankEligibility,
} from "../core/uprank-partner-coupon-engine";
import { logger } from "../logger";

const PARTNER_ELIGIBLE_ROLES = new Set([
	"partner",
	"agent",
	"advisor",
	"sub_broker",
	"ria",
	"master_agent",
	"ca",
	"ca_partner",
]);

const MAX_IDEMPOTENCY_CACHE = 500;
const idempotencyCache = new Map<string, MintedUprankCoupon>();

export interface PartnerRoleUser {
	id: string;
	role?: string | null;
	roles?: string[] | null;
}

function isUserPartnerRole(user: PartnerRoleUser): boolean {
	const collected: string[] = [];
	if (typeof user.role === "string") collected.push(user.role.toLowerCase());
	if (Array.isArray(user.roles)) {
		for (const r of user.roles) {
			if (typeof r === "string") collected.push(r.toLowerCase());
		}
	}
	return collected.some((r) => PARTNER_ELIGIBLE_ROLES.has(r));
}

function cacheIssuedCoupon(key: string, value: MintedUprankCoupon): void {
	if (idempotencyCache.size >= MAX_IDEMPOTENCY_CACHE) {
		const oldestKey = idempotencyCache.keys().next().value;
		if (oldestKey) idempotencyCache.delete(oldestKey);
	}
	idempotencyCache.set(key, value);
}

/**
 * Resolves the highest verified managed AUM (INR) for a FintekPro partner via Drizzle ORM.
 *
 * Purpose: Support the ₹5 Cr AUM gate for UpRank CE partner discount coupons using both
 * `agentPerformanceMetrics.totalAumManaged` and live client portfolio holdings.
 * Inputs: `userId` string.
 * Outputs: Verified INR AUM numeric value (0 on missing records or transient DB failure).
 * Edge cases: Gracefully degrades to 0 without crashing the caller.
 */
export async function getVerifiedPartnerAumInr(userId: string): Promise<number> {
	let metricsAum = 0;
	let holdingsAum = 0;

	try {
		const [metricRow] = await db
			.select({ totalAumManaged: agentPerformanceMetrics.totalAumManaged })
			.from(agentPerformanceMetrics)
			.where(eq(agentPerformanceMetrics.agentId, userId))
			.orderBy(desc(agentPerformanceMetrics.periodEnd))
			.limit(1);
		const parsedMetric = Number(metricRow?.totalAumManaged ?? 0);
		if (Number.isFinite(parsedMetric) && parsedMetric > 0) {
			metricsAum = parsedMetric;
		}
	} catch {
		metricsAum = 0;
	}

	try {
		const agentIds = new Set<string>([userId]);
		const [userRow] = await db
			.select({ email: users.email })
			.from(users)
			.where(eq(users.id, userId))
			.limit(1);
		if (userRow?.email) {
			const [careAgent] = await db
				.select({ id: customerCareAgents.id })
				.from(customerCareAgents)
				.where(eq(customerCareAgents.email, userRow.email))
				.limit(1);
			if (careAgent?.id) agentIds.add(careAgent.id);
		}

		const rels = await db
			.select({ clientId: clientAgentRelationships.clientId })
			.from(clientAgentRelationships)
			.where(
				and(
					inArray(clientAgentRelationships.agentId, Array.from(agentIds)),
					eq(clientAgentRelationships.isActive, true),
				),
			);
		const clientIds = rels
			.map((r) => r.clientId)
			.filter((id): id is string => typeof id === "string" && id.length > 0);

		if (clientIds.length > 0) {
			const clientPortfolios = await db
				.select({ id: portfolios.id, totalValue: portfolios.totalValue })
				.from(portfolios)
				.where(inArray(portfolios.userId, clientIds));
			const portfolioIds = clientPortfolios.map((p) => p.id);

			if (portfolioIds.length > 0) {
				const [sumRow] = await db
					.select({
						total: sql<string>`COALESCE(SUM(CAST(${portfolioHoldings.currentValue} AS NUMERIC)), 0)::text`,
					})
					.from(portfolioHoldings)
					.where(inArray(portfolioHoldings.portfolioId, portfolioIds));
				const parsedHoldings = Number(sumRow?.total ?? 0);
				if (Number.isFinite(parsedHoldings) && parsedHoldings > 0) {
					holdingsAum = parsedHoldings;
				}
			}
			const fallbackPortfolioSum = clientPortfolios.reduce((sum, p) => {
				const v = Number(p.totalValue ?? 0);
				return Number.isFinite(v) && v > 0 ? sum + v : sum;
			}, 0);
			holdingsAum = Math.max(holdingsAum, fallbackPortfolioSum);
		}
	} catch {
		holdingsAum = 0;
	}

	return Math.max(metricsAum, holdingsAum);
}

/**
 * Checks a partner's ₹5 Cr AUM eligibility for an UpRank CE discount coupon.
 *
 * Purpose: Read-only eligibility check backing the Partner Knowledge Hub card.
 * Inputs: `user` object (`{ id, role, roles }`).
 * Outputs: `PartnerUprankEligibility`.
 * Edge cases: Emits structured observability logs without exposing PII or secrets.
 */
export async function checkPartnerUprankEligibility(
	user: PartnerRoleUser,
): Promise<PartnerUprankEligibility> {
	const t0 = Date.now();
	const isPartnerRole = isUserPartnerRole(user);
	const verifiedAumInr = isPartnerRole ? await getVerifiedPartnerAumInr(user.id) : 0;
	const result = evaluatePartnerUprankEligibility({ verifiedAumInr, isPartnerRole });

	logger.info("UPRANK_PARTNER_COUPON_ELIGIBILITY_CHECKED", {
		event: "UPRANK_PARTNER_COUPON_ELIGIBILITY_CHECKED",
		user_id: user.id,
		latency_ms: Date.now() - t0,
		status: result.eligible ? "eligible" : "ineligible",
		reason_code: result.reasonCode,
	});
	return result;
}

/**
 * Issues an idempotent, zero-PII signed UpRank coupon for partners with ≥₹5 Cr verified AUM.
 *
 * Purpose: Keep FintekPro and UpRank strictly decoupled (no SSO, no shared DB) while granting
 * high-AUM partners a verifiable 40% discount on uprank.fintekpro.com.
 * Inputs: `user` object, optional `idempotencyKey`.
 * Outputs: `MintedUprankCoupon` or throws typed error codes.
 * Edge cases: Replays identical coupon for repeat `idempotencyKey`; never logs coupon signing secret.
 */
export async function issuePartnerUprankCoupon(
	user: PartnerRoleUser,
	idempotencyKey?: string,
): Promise<MintedUprankCoupon> {
	const t0 = Date.now();
	const scopedKey = idempotencyKey?.trim() ? `${user.id}::${idempotencyKey.trim()}` : null;
	if (scopedKey && idempotencyCache.has(scopedKey)) {
		return idempotencyCache.get(scopedKey)!;
	}

	const isPartnerRole = isUserPartnerRole(user);
	if (!isPartnerRole) {
		logger.info("UPRANK_PARTNER_COUPON_DENIED", {
			event: "UPRANK_PARTNER_COUPON_DENIED",
			user_id: user.id,
			latency_ms: Date.now() - t0,
			status: "denied",
			reason: "PARTNER_ROLE_REQUIRED",
		});
		throw new Error("PARTNER_ROLE_REQUIRED");
	}

	const verifiedAumInr = await getVerifiedPartnerAumInr(user.id);
	const secret = process.env.UPRANK_COUPON_SIGNING_SECRET?.trim() ?? "";

	try {
		const minted = mintUprankPartnerCoupon({
			verifiedAumInr,
			isPartnerRole,
			secret,
		});
		if (scopedKey) {
			cacheIssuedCoupon(scopedKey, minted);
		}
		logger.info("UPRANK_PARTNER_COUPON_ISSUED", {
			event: "UPRANK_PARTNER_COUPON_ISSUED",
			user_id: user.id,
			latency_ms: Date.now() - t0,
			status: "ok",
			discount_pct: minted.discountPct,
			expires_on: minted.expiresOn,
		});
		return minted;
	} catch (err) {
		const code = err instanceof Error ? err.message : "COUPON_ISSUE_FAILED";
		logger.warn("UPRANK_PARTNER_COUPON_DENIED", {
			event: "UPRANK_PARTNER_COUPON_DENIED",
			user_id: user.id,
			latency_ms: Date.now() - t0,
			status: "denied",
			reason: code,
		});
		throw err;
	}
}
