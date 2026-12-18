/**
 * Alpaca Dual-Region Router & Compliance Context Resolver
 *
 * Purpose:
 *   Deterministically resolves whether a FintekPro user/account routes to
 *   Alpaca India (IN_GIFT / IFSCA) or Alpaca Global (US_GLOBAL / SEC-FINRA),
 *   and loads client-level SEBI Reg 22 & IFSCA safeguard state from Drizzle ORM.
 *
 * Compliant with FintekPro GCR v1.0:
 *   - Drizzle ORM only (no raw SQL)
 *   - Structured logs with { event, user_id, latency_ms, status }
 *   - Deterministic residency-to-region routing
 */

import { eq } from "drizzle-orm";
import { db } from "../../../db";
import { alpacaAccounts, users } from "../../../../shared/schema";
import { logger } from "../../../logger";
import {
	ALPACA_POLICY_ENGINE_VERSION,
	ALPACA_REGION_POLICIES,
	AlpacaComplianceError,
	AlpacaRegion,
	SebiEngagementMode,
	normalizeAlpacaRegion,
	normalizeSebiEngagementMode,
	resolveEffectiveCommissionRate,
} from "./alpacaRegionConfig";

export interface OnboardingRegionInput {
	/** ISO-2 country code of tax residency (e.g. 'IN', 'US', 'AE', 'SG') */
	taxResidency?: string | null;
	/** True for Non-Resident Indians / OCIs */
	isNriOrOci?: boolean;
	/** Whether an NRI/OCI explicitly opts into GIFT City vs direct US funding */
	preferGiftCity?: boolean;
	/** Funding source rail for NRI/OCI disambiguation */
	fundingSource?: "INR_LRS" | "GIFT_IBU_NRE" | "NON_LRS_FOREIGN_BANK";
}

export interface AccountComplianceContext {
	alpacaAccountId: string;
	userId: string | null;
	region: AlpacaRegion;
	sebiEngagementMode: SebiEngagementMode;
	tradingFrozen: boolean;
	maxSingleOrderUsd: number | null;
	maxDailyTurnoverUsd: number | null;
	riskDisclosureAcceptedAt: Date | null;
}

/**
 * Deterministically determines the target Alpaca region for a newly onboarding user.
 *
 * Purpose  : Ensure Resident Indians always route through IFSCA GIFT City (IN_GIFT),
 *            while supporting both IN_GIFT and US_GLOBAL for NRIs/OCIs and US_GLOBAL for foreign nationals.
 * Inputs   : OnboardingRegionInput
 * Outputs  : AlpacaRegion ('IN_GIFT' | 'US_GLOBAL')
 * Edge cases: Missing taxResidency defaults conservatively to 'IN_GIFT' for an Indian platform.
 */
export function resolveOnboardingRegion(
	input: OnboardingRegionInput,
): AlpacaRegion {
	const residency = (input.taxResidency || "IN").trim().toUpperCase();

	// Resident Indians MUST route via IFSCA GIFT City (LRS-compliant GAP)
	if (residency === "IN" && !input.isNriOrOci) {
		return "IN_GIFT";
	}

	// NRIs / OCIs can use GIFT City (default) or US Global if funding from a non-LRS foreign bank
	if (input.isNriOrOci) {
		if (
			input.fundingSource === "NON_LRS_FOREIGN_BANK" &&
			input.preferGiftCity === false
		) {
			return "US_GLOBAL";
		}
		return input.preferGiftCity === false ? "US_GLOBAL" : "IN_GIFT";
	}

	// Non-Indian global clients route to Alpaca Global (US)
	return "US_GLOBAL";
}

/**
 * Loads the persisted Alpaca region and IFSCA/SEBI compliance context for an existing account.
 *
 * Purpose  : Provide authoritative region & safeguard state before any trade, funding, or sync call.
 * Inputs   : alpacaAccountId (string)
 * Outputs  : AccountComplianceContext
 * Edge cases: Legacy accounts not yet backfilled into `alpaca_accounts` fall back to `users`
 *             or default to 'US_GLOBAL' so existing production integrations never break.
 */
export async function resolveAccountComplianceContext(
	alpacaAccountId: string,
): Promise<AccountComplianceContext> {
	const t0 = Date.now();
	try {
		const [accountRow] = await db
			.select()
			.from(alpacaAccounts)
			.where(eq(alpacaAccounts.alpacaAccountId, alpacaAccountId))
			.limit(1);

		if (accountRow) {
			return {
				alpacaAccountId,
				userId: accountRow.userId,
				region: normalizeAlpacaRegion(accountRow.alpacaRegion, "US_GLOBAL"),
				sebiEngagementMode: normalizeSebiEngagementMode(
					accountRow.sebiEngagementMode,
					"DISTRIBUTION",
				),
				tradingFrozen: Boolean(accountRow.tradingFrozen),
				maxSingleOrderUsd: accountRow.maxSingleOrderUsd
					? Number(accountRow.maxSingleOrderUsd)
					: null,
				maxDailyTurnoverUsd: accountRow.maxDailyTurnoverUsd
					? Number(accountRow.maxDailyTurnoverUsd)
					: null,
				riskDisclosureAcceptedAt: accountRow.riskDisclosureAcceptedAt ?? null,
			};
		}

		// Fallback to users table for legacy accounts created before alpaca_accounts sync
		const [userRow] = await db
			.select()
			.from(users)
			.where(eq(users.alpacaAccountId, alpacaAccountId))
			.limit(1);

		if (userRow) {
			return {
				alpacaAccountId,
				userId: userRow.id,
				region: normalizeAlpacaRegion(userRow.alpacaRegion, "US_GLOBAL"),
				sebiEngagementMode: normalizeSebiEngagementMode(
					userRow.sebiEngagementMode,
					"DISTRIBUTION",
				),
				tradingFrozen: false,
				maxSingleOrderUsd: null,
				maxDailyTurnoverUsd: null,
				riskDisclosureAcceptedAt: null,
			};
		}
	} catch (error: unknown) {
		logger.warn(
			"[AlpacaRegionRouter] DB lookup unavailable; falling back to US_GLOBAL default",
			{
				event: "ALPACA_REGION_LOOKUP_FALLBACK",
				user_id: alpacaAccountId,
				latency_ms: Date.now() - t0,
				status: "fallback",
				error: error instanceof Error ? error.message : String(error),
			},
		);
	}

	return {
		alpacaAccountId,
		userId: null,
		region: "US_GLOBAL",
		sebiEngagementMode: "DISTRIBUTION",
		tradingFrozen: false,
		maxSingleOrderUsd: null,
		maxDailyTurnoverUsd: null,
		riskDisclosureAcceptedAt: null,
	};
}

/**
 * Resolves the Alpaca region for a FintekPro userId.
 */
export async function resolveUserAlpacaRegion(
	userId: string,
): Promise<{ region: AlpacaRegion; sebiEngagementMode: SebiEngagementMode }> {
	const userRow = await db.query.users.findFirst({
		where: eq(users.id, userId),
	});

	if (!userRow) {
		throw new AlpacaComplianceError({
			error_code: "USER_NOT_FOUND",
			message: `User not found for Alpaca region resolution: ${userId}`,
			region: "IN_GIFT",
			statusCode: 404,
		});
	}

	return {
		region: normalizeAlpacaRegion(userRow.alpacaRegion, "US_GLOBAL"),
		sebiEngagementMode: normalizeSebiEngagementMode(
			userRow.sebiEngagementMode,
			"DISTRIBUTION",
		),
	};
}

/**
 * Toggles the IFSCA-mandated client-side Kill Switch for an Alpaca account.
 *
 * Purpose  : Allow clients to immediately freeze or (post re-auth) unfreeze trading.
 * Inputs   : userId, alpacaAccountId, frozen (boolean)
 * Outputs  : Updated kill-switch state with timestamp
 * Edge cases: Throws if account does not belong to userId.
 */
export async function setClientKillSwitch(
	userId: string,
	alpacaAccountId: string,
	frozen: boolean,
): Promise<{ alpacaAccountId: string; tradingFrozen: boolean; updatedAt: string }> {
	const t0 = Date.now();
	const now = new Date();

	const [existing] = await db
		.select()
		.from(alpacaAccounts)
		.where(eq(alpacaAccounts.alpacaAccountId, alpacaAccountId))
		.limit(1);

	if (!existing || existing.userId !== userId) {
		throw new AlpacaComplianceError({
			error_code: "ALPACA_ACCOUNT_ACCESS_DENIED",
			message: "Alpaca account not found or does not belong to this user.",
			region: "IN_GIFT",
			statusCode: 403,
		});
	}

	await db
		.update(alpacaAccounts)
		.set({
			tradingFrozen: frozen,
			tradingFrozenAt: frozen ? now : null,
			updatedAt: now,
		})
		.where(eq(alpacaAccounts.alpacaAccountId, alpacaAccountId));

	logger.info("[AlpacaRegionRouter] Client kill switch updated", {
		event: frozen ? "ALPACA_KILL_SWITCH_ENGAGED" : "ALPACA_KILL_SWITCH_RELEASED",
		user_id: userId,
		alpaca_account_id: alpacaAccountId,
		region: existing.alpacaRegion,
		latency_ms: Date.now() - t0,
		status: "success",
	});

	return {
		alpacaAccountId,
		tradingFrozen: frozen,
		updatedAt: now.toISOString(),
	};
}

/**
 * Returns full resolved region policy, SEBI Reg 22 segregation state,
 * allowed capabilities, mandatory disclosures, and IFSCA safeguard status for a user.
 */
export async function getUserCompliancePolicySummary(userId: string) {
	const userRow = await db.query.users.findFirst({
		where: eq(users.id, userId),
	});

	if (!userRow) {
		throw new AlpacaComplianceError({
			error_code: "USER_NOT_FOUND",
			message: `User not found: ${userId}`,
			region: "IN_GIFT",
			statusCode: 404,
		});
	}

	const region = normalizeAlpacaRegion(userRow.alpacaRegion, "US_GLOBAL");
	const sebiEngagementMode = normalizeSebiEngagementMode(
		userRow.sebiEngagementMode,
		"DISTRIBUTION",
	);
	const policy = ALPACA_REGION_POLICIES[region];
	const accountContext = userRow.alpacaAccountId
		? await resolveAccountComplianceContext(userRow.alpacaAccountId)
		: null;
	const commissionRule = resolveEffectiveCommissionRate({
		sebiEngagementMode,
		configuredCommissionRate: 0,
	});

	return {
		region,
		entityName: policy.entityName,
		complianceRegime: policy.complianceRegime,
		regulator: policy.regulator,
		sebiEngagementMode,
		sebiSegregationApplied: commissionRule.segregationApplied,
		capabilities: policy.capabilities,
		mandatoryDisclosures: policy.mandatoryDisclosures,
		safeguards: {
			tradingFrozen: accountContext?.tradingFrozen ?? false,
			maxSingleOrderUsd: accountContext?.maxSingleOrderUsd ?? null,
			maxDailyTurnoverUsd: accountContext?.maxDailyTurnoverUsd ?? null,
			riskDisclosureAcceptedAt: accountContext?.riskDisclosureAcceptedAt ?? null,
		},
		engine_version: ALPACA_POLICY_ENGINE_VERSION,
	};
}

/**
 * Resolves the user's linked Alpaca account and toggles the IFSCA client-side Kill Switch.
 */
export async function toggleUserKillSwitch(userId: string, frozen: boolean) {
	const userRow = await db.query.users.findFirst({
		where: eq(users.id, userId),
	});

	if (!userRow?.alpacaAccountId) {
		throw new AlpacaComplianceError({
			error_code: "ALPACA_ACCOUNT_NOT_FOUND",
			message: "No active Alpaca account linked to this user.",
			region: "IN_GIFT",
			statusCode: 404,
		});
	}

	return setClientKillSwitch(userId, userRow.alpacaAccountId, frozen);
}
