import { logger } from "../../../logger";
import { db } from "../../../db";
import { alpacaAccounts, users } from "../../../../shared/schema";
import { eq } from "drizzle-orm";
import { getAlpacaClient } from "../core/alpacaClient";
import {
	AlpacaRegion,
	SebiEngagementMode,
	assertRegionCapability,
	normalizeSebiEngagementMode,
} from "../core/alpacaRegionConfig";
import { resolveOnboardingRegion } from "../core/alpacaRegionRouter";
import { alpacaKycMapper } from "./alpacaKycMapper";
import { referralService } from "../../social/referralService";

export interface OnboardingOptions {
	regionOverride?: AlpacaRegion;
	sebiEngagementMode?: SebiEngagementMode;
	isNriOrOci?: boolean;
	preferGiftCity?: boolean;
	fundingSource?: "INR_LRS" | "GIFT_IBU_NRE" | "NON_LRS_FOREIGN_BANK";
	riskDisclosureAcceptedAt?: Date;
}

export class AlpacaAccountCreator {
	/**
	 * Orchestrates the creation of a region-aware Alpaca account (IN_GIFT or US_GLOBAL)
	 * from a local FintekPro user with SEBI Reg 22 & FEMA LRS compliance enforcement.
	 *
	 * Purpose  : Provision a Broker API account and optionally record referral attribution.
	 * Inputs   : userId (FintekPro), ipAddress, referredByCode, options (OnboardingOptions)
	 * Outputs  : Alpaca account ID (string)
	 * Edge cases: Already has account → returns existing ID; omnibus on IN_GIFT → hard-rejected under FEMA/IFSCA.
	 */
	async createAccountForUser(
		userId: string,
		ipAddress: string = "127.0.0.1",
		referredByCode?: string,
		options?: OnboardingOptions,
	) {
		logger.info(
			`[AlpacaAccountCreator] Initiating Alpaca onboarding for user: ${userId} from IP: ${ipAddress}`,
		);

		// Fetch user and profile from DB
		const userRecord = await db.query.users.findFirst({
			where: eq(users.id, userId),
		});

		const profileRecord = await db.query.userProfiles.findFirst({
			where: eq(users.userId, userId),
		});

		if (!userRecord || !profileRecord) {
			throw new Error(`User or Profile not found for ID: ${userId}`);
		}

		if (userRecord.alpacaAccountId) {
			logger.info(
				`[AlpacaAccountCreator] User ${userId} already has an Alpaca Account: ${userRecord.alpacaAccountId}`,
			);
			return userRecord.alpacaAccountId;
		}

		// Deterministically resolve target region (Resident Indian -> IN_GIFT; Global -> US_GLOBAL)
		const targetRegion: AlpacaRegion =
			options?.regionOverride ||
			resolveOnboardingRegion({
				taxResidency: (profileRecord as any)?.countryOfTaxResidency || (profileRecord as any)?.country || "IN",
				isNriOrOci:
					options?.isNriOrOci ??
					Boolean(
						(profileRecord as any)?.residentStatus === "NRI" ||
							(profileRecord as any)?.residentStatus === "OCI",
					),
				preferGiftCity: options?.preferGiftCity,
				fundingSource: options?.fundingSource,
			});

		// Resolve SEBI Reg 22 client-level engagement mode (ADVISORY vs DISTRIBUTION)
		const engagementMode: SebiEngagementMode = normalizeSebiEngagementMode(
			options?.sebiEngagementMode || userRecord.sebiEngagementMode,
			"DISTRIBUTION",
		);

		// Handle Omnibus account type (strictly prohibited for IN_GIFT / Resident Indian LRS)
		if (userRecord.alpacaAccountType === "omnibus") {
			assertRegionCapability(targetRegion, "omnibus");
			logger.info(
				`[AlpacaAccountCreator] User ${userId} flagged for OMNIBUS [${targetRegion}]. Linking to platform account.`,
			);

			// Fetch platform omnibus account ID from settings or env
			const omnibusId = process.env.ALPACA_OMNIBUS_ACCOUNT_ID;
			if (!omnibusId) {
				throw new Error(
					"ALPACA_OMNIBUS_ACCOUNT_ID is not configured for omnibus onboarding.",
				);
			}

			await db
				.update(users)
				.set({
					alpacaAccountId: omnibusId,
					alpacaRegion: targetRegion,
					sebiEngagementMode: engagementMode,
					updatedAt: new Date(),
				})
				.where(eq(users.id, userId));

			return omnibusId;
		}

		// Map KYC with real IP
		const payload = alpacaKycMapper.mapToAlpacaSchema(
			userRecord as any,
			profileRecord as any,
			ipAddress,
		);

		try {
			// Call region-scoped Alpaca Broker API
			const regionClient = getAlpacaClient(targetRegion);
			const alpacaAccount = await regionClient.createAccount(payload);

			logger.info(
				`[AlpacaAccountCreator] Successfully created Alpaca Account ${alpacaAccount.id} [${targetRegion}] for user ${userId}`,
				{
					event: "ALPACA_ACCOUNT_CREATED",
					user_id: userId,
					alpaca_account_id: alpacaAccount.id,
					region: targetRegion,
					sebi_engagement_mode: engagementMode,
					status: "success",
				},
			);

			const now = new Date();
			// Link in users table
			await db
				.update(users)
				.set({
					alpacaAccountId: alpacaAccount.id,
					alpacaRegion: targetRegion,
					sebiEngagementMode: engagementMode,
					updatedAt: now,
				})
				.where(eq(users.id, userId));

			// Persist canonical region & compliance record in alpaca_accounts
			await db
				.insert(alpacaAccounts)
				.values({
					userId,
					alpacaAccountId: alpacaAccount.id,
					alpacaRegion: targetRegion,
					sebiEngagementMode: engagementMode,
					status: alpacaAccount.status || "SUBMITTED",
					accountNumber: alpacaAccount.account_number || null,
					currency: alpacaAccount.currency || "USD",
					riskDisclosureAcceptedAt: options?.riskDisclosureAcceptedAt || now,
					source: "api",
				})
				.onConflictDoUpdate({
					target: alpacaAccounts.alpacaAccountId,
					set: {
						alpacaRegion: targetRegion,
						sebiEngagementMode: engagementMode,
						status: alpacaAccount.status || "SUBMITTED",
						updatedAt: now,
					},
				});

			// ── HOOK 3: Referral Attribution ──────────────────────────────────────
			// If this user was referred, record their attribution by generating their
			// own referral code and noting the referrer in logs (extend schema to store
			// referredByUserId if needed in future DB migration).
			if (referredByCode) {
				try {
					const referrer = await db.query.users.findFirst({
						where: eq(users.referralCode, referredByCode),
					});
					if (referrer) {
						// Generate new user's own code immediately so they can refer others
						await referralService.generateReferralCode(userId);
						logger.info(
							"[AlpacaAccountCreator] Referral attribution recorded",
							{
								event: "ALPACA_REFERRAL_ATTRIBUTION",
								new_user_id: userId,
								referred_by_user_id: referrer.id,
								referral_code: referredByCode,
								alpaca_account_id: alpacaAccount.id,
								status: "success",
								latency_ms: 0,
							},
						);
					} else {
						logger.warn(
							"[AlpacaAccountCreator] Referral code not found — attribution skipped",
							{
								event: "ALPACA_REFERRAL_CODE_NOT_FOUND",
								referral_code: referredByCode,
								new_user_id: userId,
								status: "warning",
							},
						);
					}
				} catch (refErr: any) {
					// Non-fatal — account creation already succeeded
					logger.error(
						"[AlpacaAccountCreator] Referral attribution failed (non-fatal)",
						{
							event: "ALPACA_REFERRAL_ATTRIBUTION_ERROR",
							error: refErr.message,
							new_user_id: userId,
							referral_code: referredByCode,
							retryable: false,
							status: "error",
						},
					);
				}
			}

			return alpacaAccount.id;
		} catch (error: any) {
			logger.error(
				`[AlpacaAccountCreator] Alpaca onboarding failed for user ${userId}`,
				error.response?.data || error.message,
			);
			// Fallback: If creation fails due to strict rules, flag for manual review
			// In a real system, you might trigger an admin alert here
			throw new Error(
				`Alpaca Onboarding Failed: ${error.response?.data?.message || error.message}`,
			);
		}
	}
}

export const alpacaAccountCreator = new AlpacaAccountCreator();
