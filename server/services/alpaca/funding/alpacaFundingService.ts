import { logger } from "../../../logger";
import { db } from "../../../db";
import { users } from "../../../../shared/schema";
import { eq } from "drizzle-orm";
import { getAlpacaClient } from "../core/alpacaClient";
import {
	ALPACA_REGION_POLICIES,
	assertRegionCapability,
	normalizeAlpacaRegion,
} from "../core/alpacaRegionConfig";

function maskPan(pan?: string | null): string {
	if (!pan || pan.length < 4) return "ON_FILE";
	return `${"*".repeat(Math.max(0, pan.length - 4))}${pan.slice(-4)}`;
}

export class AlpacaFundingService {
	/**
	 * Links a bank account using a Plaid processor token (US_GLOBAL only).
	 */
	async linkBankWithPlaid(
		userId: string,
		processorToken: string,
		_bankName: string,
	) {
		logger.info(
			`[AlpacaFundingService] Linking bank for user ${userId} via Plaid token`,
		);

		const user = await db.query.users.findFirst({
			where: eq(users.id, userId),
		});

		if (!user?.alpacaAccountId) {
			throw new Error("User does not have an active Alpaca account.");
		}

		const region = normalizeAlpacaRegion(user.alpacaRegion, "US_GLOBAL");
		assertRegionCapability(region, "plaidAch");
		const client = getAlpacaClient(region);

		const achData = {
			processor_token: processorToken,
			bank_account_type: "checking", // Default for Plaid integration
		};

		try {
			const relationship = await client.createAchRelationship(
				user.alpacaAccountId,
				achData,
			);
			logger.info(
				`[AlpacaFundingService] ACH relationship created: ${relationship.id}`,
			);
			return relationship;
		} catch (error: any) {
			logger.error(
				`[AlpacaFundingService] Failed to link bank`,
				error.response?.data || error.message,
			);
			throw new Error(
				`Bank linking failed: ${error.response?.data?.message || error.message}`,
			);
		}
	}

	/**
	 * Initiates a deposit from linked bank account to Alpaca
	 */
	async depositFunds(userId: string, amount: number) {
		logger.info(
			`[AlpacaFundingService] User ${userId} initiating deposit: $${amount}`,
		);

		const user = await db.query.users.findFirst({
			where: eq(users.id, userId),
		});

		if (!user?.alpacaAccountId) {
			throw new Error("User does not have an active Alpaca account.");
		}

		const region = normalizeAlpacaRegion(user.alpacaRegion, "US_GLOBAL");
		assertRegionCapability(region, "plaidAch");
		const client = getAlpacaClient(region);

		// Get active ACH relationship
		const relationships = await client.getAchRelationships(
			user.alpacaAccountId,
		);
		const primaryRelationship = (relationships as any[]).find(
			(r) => r.status === "APPROVED",
		);

		if (!primaryRelationship) {
			throw new Error(
				"No approved ACH relationship found. Please link a bank account first.",
			);
		}

		const transferData = {
			relationship_id: primaryRelationship.id,
			amount: amount.toString(),
			direction: "INCOMING",
			timing: "immediate",
		};

		try {
			const transfer = await client.initiateTransfer(
				user.alpacaAccountId,
				transferData,
			);
			logger.info(`[AlpacaFundingService] Transfer initiated: ${transfer.id}`);
			return transfer;
		} catch (error: any) {
			logger.error(
				`[AlpacaFundingService] Transfer failed`,
				error.response?.data || error.message,
			);
			throw new Error(
				`Transfer failed: ${error.response?.data?.message || error.message}`,
			);
		}
	}

	/**
	 * Generates institutional RBI LRS wire transfer instructions for an Indian resident
	 * remitting funds to their individual Alpaca US brokerage account.
	 * Complies with RBI FEMA Master Directions (LRS) & Form A2.
	 */
	async getLrsWireInstructions(userId: string) {
		logger.info(
			`[AlpacaFundingService] Generating LRS wire instructions for user ${userId}`,
		);

		const user = await db.query.users.findFirst({
			where: eq(users.id, userId),
		});

		if (!user) {
			throw new Error("User not found.");
		}

		// Check us_broker_accounts for canonical Alpaca account number
		const { usBrokerAccounts } = await import("@shared/schema");
		const [usAccount] = await db
			.select()
			.from(usBrokerAccounts)
			.where(eq(usBrokerAccounts.clientId, userId))
			.limit(1);

		const alpacaAccountId = user.alpacaAccountId || usAccount?.alpacaAccountId;
		const alpacaAccountNumber =
			usAccount?.alpacaAccountNumber || user.alpacaAccountId || "PENDING";
		const fullName =
			`${user.firstName || ""} ${user.lastName || ""}`.trim() ||
			user.email?.split("@")[0] ||
			"Investor";

		const wireRef = `${alpacaAccountNumber} / ${fullName}`;
		const region = normalizeAlpacaRegion(user.alpacaRegion, "IN_GIFT");
		const policy = ALPACA_REGION_POLICIES[region];

		let giftPspFundingDetails: unknown = null;
		if (region === "IN_GIFT" && alpacaAccountId) {
			try {
				giftPspFundingDetails = await getAlpacaClient("IN_GIFT").getFundingInstructions(
					alpacaAccountId,
				);
			} catch (err: unknown) {
				logger.warn(
					"[AlpacaFundingService] GIFT City live funding endpoint unavailable; returning standard LRS template",
					{
						event: "ALPACA_GIFT_FUNDING_FALLBACK",
						user_id: userId,
						region,
						status: "fallback",
						error: err instanceof Error ? err.message : String(err),
					},
				);
			}
		}

		return {
			region,
			complianceRegime: policy.complianceRegime,
			giftPspFundingDetails,
			beneficiaryBank: {
				bankName: "BMO Harris Bank N.A.",
				swiftBic: "HATRUS44",
				abaRoutingNumber: "071000288",
				bankAddress: "111 W Monroe St, Chicago, IL 60603, USA",
			},
			beneficiaryAccount: {
				accountName:
					region === "IN_GIFT"
						? "Alpaca Securities India IFSC Pvt Ltd (via GIFT IBU / PSP)"
						: "Alpaca Securities LLC",
				accountNumber: "383-492-1",
				address:
					region === "IN_GIFT"
						? "GIFT City IFSC, Gandhinagar, Gujarat, India"
						: "3200 Ash St, Palo Alto, CA 94306, USA",
			},
			remittanceDetails: {
				alpacaAccountId: alpacaAccountId || null,
				alpacaAccountNumber,
				investorName: fullName,
				remittanceReference: wireRef,
				remittanceMemoInstructions:
					"MANDATORY: You MUST include this exact reference in Field 70 (Remittance Information / Beneficiary Reference) of your outward wire so your account is automatically credited.",
			},
			femaCompliance: {
				regulatoryScheme: "RBI Liberalised Remittance Scheme (LRS)",
				purposeCode: "S0001",
				purposeDescription:
					"Indian portfolio investment abroad in equity shares",
				annualLrsLimitUsd: 250000,
				lrsUsedUsd: Number(usAccount?.lrsUsedUsd || 0),
				lrsRemainingUsd: Math.max(
					0,
					250000 - Number(usAccount?.lrsUsedUsd || 0),
				),
				currentFinancialYear: usAccount?.lrsFinancialYear || "2026-27",
				tcsThresholdInr: 1_000_000,
				tcsDisclosure:
					"As per Section 206C(1G) of the Income Tax Act, 0% TCS applies up to INR 10,00,000 aggregate LRS remittance per financial year, and 20% TCS applies above INR 10,00,000 (claimable as credit/refund in ITR).",
				mandatoryDisclosures: policy.mandatoryDisclosures,
				eligibleBanks: [
					"HDFC Bank (RemitNow)",
					"ICICI Bank (Money2World)",
					"State Bank of India (SBI LRS NetBanking)",
					"Axis Bank (Outward Remittance)",
					"Kotak Mahindra Bank",
				],
			},
			formA2Guide: {
				field32A_currency: "USD",
				field50_orderingCustomer: `${fullName} (PAN: ${maskPan(user.panNumber)})`,
				field57_beneficiaryBank: "BMO Harris Bank N.A. (SWIFT: HATRUS44)",
				field59_beneficiary:
					region === "IN_GIFT"
						? "Alpaca Securities India IFSC Pvt Ltd (GIFT IBU / PSP)"
						: "Alpaca Securities LLC (A/C: 383-492-1)",
				field70_remittanceInfo: wireRef,
			},
		};
	}
}

export const alpacaFundingService = new AlpacaFundingService();
