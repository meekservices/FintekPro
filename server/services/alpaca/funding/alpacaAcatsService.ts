/**
 * Alpaca Inbound ACATS / Cross-Correspondent Stock Transfer Service
 *
 * Purpose:
 *   Enables Indian HNI & NRI clients migrating from INDmoney (Alpaca / DriveWealth),
 *   Vested, Interactive Brokers, E*TRADE, Charles Schwab, or Fidelity to transfer
 *   whole US shares IN-KIND (zero capital gains tax) into their FintekPro–Alpaca account.
 *
 * Compliant with FintekPro GCR v1.0:
 *   - Strict input validation & masked contra account logging
 *   - Pre-flight checklist warnings (whole shares only, $25-$100 outbound fee buffer,
 *     exact title match, combined RBI LRS $250k/FY per PAN reminder)
 *   - Delegates to existing `alpacaClient` (zero hardcoded credentials)
 */

import { eq } from "drizzle-orm";
import { db } from "../../../db";
import { logger } from "../../../logger";
import { users, usBrokerAccounts } from "@shared/schema";
import { alpacaClient } from "../core/alpacaClient";
import { maskAccountNumber } from "../../etrade/etradeClient";

export interface ContraBrokerDirectoryItem {
	id: string;
	name: string;
	dtcNumber: string;
	clearingFirm: string;
	estimatedOutboundFeeUsd: string;
	notes: string;
}

export const CONTRA_BROKER_DTC_DIRECTORY: ContraBrokerDirectoryItem[] = [
	{
		id: "INDMONEY_ALPACA",
		name: "INDmoney (Alpaca-backed US Account)",
		dtcNumber: "3021",
		clearingFirm: "Alpaca Securities LLC",
		estimatedOutboundFeeUsd: "$25–$75",
		notes:
			"Use the official Alpaca account number from your INDmoney monthly US statement (not the app alias). Cross-correspondent transfer; liquidate fractional shares first.",
	},
	{
		id: "INDMONEY_DRIVEWEALTH",
		name: "INDmoney (Legacy DriveWealth Account)",
		dtcNumber: "2402",
		clearingFirm: "DriveWealth LLC",
		estimatedOutboundFeeUsd: "$65–$100",
		notes:
			"Maintain at least $100 cash buffer in INDmoney US wallet for outbound ACATS fee.",
	},
	{
		id: "VESTED_DRIVEWEALTH",
		name: "Vested Finance (DriveWealth)",
		dtcNumber: "2402",
		clearingFirm: "DriveWealth LLC",
		estimatedOutboundFeeUsd: "$75–$100",
		notes:
			"Whole shares transfer in-kind; fractional shares must be sold to cash prior to ACATS.",
	},
	{
		id: "ETRADE_MORGAN_STANLEY",
		name: "E*TRADE from Morgan Stanley (Retail Brokerage)",
		dtcNumber: "0385",
		clearingFirm: "Morgan Stanley Smith Barney LLC (E*TRADE)",
		estimatedOutboundFeeUsd: "$75 (full) / $25 (partial)",
		notes:
			"Applies to vested shares held in individual brokerage. Unvested corporate RSUs cannot transfer via ACATS.",
	},
	{
		id: "INTERACTIVE_BROKERS",
		name: "Interactive Brokers (IBKR)",
		dtcNumber: "0534",
		clearingFirm: "Interactive Brokers LLC",
		estimatedOutboundFeeUsd: "$0",
		notes: "IBKR typically charges $0 for outbound ACATS.",
	},
	{
		id: "CHARLES_SCHWAB",
		name: "Charles Schwab International",
		dtcNumber: "0164",
		clearingFirm: "Charles Schwab & Co., Inc.",
		estimatedOutboundFeeUsd: "$50 (full) / $25 (partial)",
		notes: "Ensure exact name match between Schwab International and FintekPro–Alpaca.",
	},
	{
		id: "FIDELITY",
		name: "Fidelity Brokerage Services",
		dtcNumber: "0226",
		clearingFirm: "National Financial Services LLC",
		estimatedOutboundFeeUsd: "$0",
		notes: "Standard US ACATS typically completes in 5–7 business days.",
	},
];

export interface InboundAcatsAsset {
	symbol: string;
	quantity: number;
}

export interface InboundAcatsRequest {
	userId: string;
	contraBrokerId: string;
	dtcNumber?: string;
	contraAccountNumber: string;
	transferAll: boolean;
	assets?: InboundAcatsAsset[];
	acknowledgedWholeSharesOnly: boolean;
	acknowledgedOutboundFeeBuffer: boolean;
}

export class AlpacaAcatsService {
	/**
	 * Returns supported contra-brokers with DTC numbers & fee guidance.
	 */
	getContraBrokerDirectory(): ContraBrokerDirectoryItem[] {
		return CONTRA_BROKER_DTC_DIRECTORY;
	}

	/**
	 * Resolves the user's active FintekPro–Alpaca account ID.
	 */
	private async resolveUserAlpacaAccountId(userId: string): Promise<string> {
		const [brokerAcct] = await db
			.select({ alpacaAccountId: usBrokerAccounts.alpacaAccountId })
			.from(usBrokerAccounts)
			.where(eq(usBrokerAccounts.clientId, userId))
			.limit(1);

		if (brokerAcct?.alpacaAccountId) {
			return brokerAcct.alpacaAccountId;
		}

		const [user] = await db
			.select({ alpacaAccountId: users.alpacaAccountId })
			.from(users)
			.where(eq(users.id, userId))
			.limit(1);

		if (user?.alpacaAccountId) {
			return user.alpacaAccountId;
		}

		throw {
			error_code: "FINTEKPRO_ALPACA_ACCOUNT_REQUIRED",
			message:
				"Please open and activate your FintekPro US (Alpaca) account first (/us-trading/open-account) before initiating an inbound ACATS stock transfer.",
			retryable: false,
		};
	}

	/**
	 * Submits an Inbound ACATS / Cross-Correspondent transfer request to Alpaca Broker API.
	 * Moves whole US shares IN-KIND (no sale, zero capital gains tax).
	 */
	async initiateInboundAcats(input: InboundAcatsRequest): Promise<{
		transferId: string;
		status: string;
		contraBrokerName: string;
		dtcNumber: string;
		contraAccountMasked: string;
		transferAll: boolean;
		estimatedCompletionDays: string;
		complianceNotes: string[];
	}> {
		const startMs = Date.now();

		if (!input.acknowledgedWholeSharesOnly || !input.acknowledgedOutboundFeeBuffer) {
			throw {
				error_code: "ACATS_PREFLIGHT_UNCONFIRMED",
				message:
					"Please confirm both ACATS pre-flight checks (whole shares only & outbound fee cash buffer at source broker).",
				retryable: false,
			};
		}

		if (!input.transferAll && (!input.assets || input.assets.length === 0)) {
			throw {
				error_code: "ACATS_ASSETS_REQUIRED",
				message:
					"Partial ACATS transfers require at least one whole-share ticker and integer quantity.",
				retryable: false,
			};
		}

		if (input.assets?.some((a) => !Number.isInteger(a.quantity) || a.quantity <= 0)) {
			throw {
				error_code: "ACATS_WHOLE_SHARES_ONLY",
				message:
					"ACATS only supports whole integer share quantities. Fractional shares must be liquidated at the source broker.",
				retryable: false,
			};
		}

		const directoryEntry = CONTRA_BROKER_DTC_DIRECTORY.find(
			(b) => b.id === input.contraBrokerId,
		);
		const dtcNumber = input.dtcNumber || directoryEntry?.dtcNumber;
		if (!dtcNumber) {
			throw {
				error_code: "ACATS_DTC_REQUIRED",
				message: "Valid 4-digit US DTC participant number is required.",
				retryable: false,
			};
		}

		const alpacaAccountId = await this.resolveUserAlpacaAccountId(input.userId);
		const maskedContra = maskAccountNumber(input.contraAccountNumber);

		const payload: Record<string, unknown> = {
			transfer_type: "acats",
			direction: "INCOMING",
			dtc_number: dtcNumber,
			contra_account_number: input.contraAccountNumber.trim(),
			transfer_all: input.transferAll,
		};

		if (!input.transferAll && input.assets) {
			payload.assets = input.assets.map((a) => ({
				symbol: a.symbol.toUpperCase(),
				quantity: String(a.quantity),
			}));
		}

		const response = await alpacaClient.initiateTransfer(alpacaAccountId, payload);

		logger.info("[AlpacaAcatsService] Inbound ACATS initiated", {
			event: "ALPACA_INBOUND_ACATS_INITIATED",
			user_id: input.userId,
			contra_broker: input.contraBrokerId,
			contra_account_masked: maskedContra,
			latency_ms: Date.now() - startMs,
			status: "success",
		});

		return {
			transferId: String(response?.id || ""),
			status: String(response?.status || "QUEUED"),
			contraBrokerName: directoryEntry?.name || input.contraBrokerId,
			dtcNumber,
			contraAccountMasked: maskedContra,
			transferAll: input.transferAll,
			estimatedCompletionDays: "5–7 US business days",
			complianceNotes: [
				"In-kind ACATS transfer does not trigger a sale or capital gains tax in India or the US.",
				"Preserve original acquisition dates & cost basis from your source broker for Indian ITR Schedule FA (Table A3).",
				"Both the old and new US brokerage accounts must be reported in Schedule FA for the calendar year in which the transfer occurs.",
			],
		};
	}

	/**
	 * Lists recent inbound ACATS transfers for the authenticated user's FintekPro–Alpaca account.
	 */
	async listAcatsTransfers(userId: string): Promise<{
		hasAlpacaAccount: boolean;
		transfers: Array<{
			id: string;
			status: string;
			direction: string;
			createdAt?: string;
			updatedAt?: string;
		}>;
	}> {
		let alpacaAccountId: string;
		try {
			alpacaAccountId = await this.resolveUserAlpacaAccountId(userId);
		} catch {
			return { hasAlpacaAccount: false, transfers: [] };
		}

		const allTransfers = (await alpacaClient.getTransfers(alpacaAccountId)) || [];
		const acats = (Array.isArray(allTransfers) ? allTransfers : [])
			.filter(
				(t: Record<string, unknown>) =>
					String(t.type || t.transfer_type || "").toLowerCase() === "acats",
			)
			.map((t: Record<string, unknown>) => ({
				id: String(t.id || ""),
				status: String(t.status || "UNKNOWN"),
				direction: String(t.direction || "INCOMING"),
				createdAt: typeof t.created_at === "string" ? t.created_at : undefined,
				updatedAt: typeof t.updated_at === "string" ? t.updated_at : undefined,
			}));

		return { hasAlpacaAccount: true, transfers: acats };
	}
}

export const alpacaAcatsService = new AlpacaAcatsService();
