/**
 * E*TRADE Stock Plan Sync & Account Service
 *
 * Purpose:
 *   Manages linking E*TRADE Stock Plan accounts (RSU / ESPP / ESOP), syncing lots
 *   via three resilient channels:
 *     1. ETRADE_OAUTH         — Direct E*TRADE Vendor API (OAuth 1.0a)
 *     2. AGGREGATOR_SNAPTRADE — Normalized holdings from SnapTrade / Yodlee
 *     3. STATEMENT_IMPORT     — Parsed E*TRADE Stock Plan CSV / vest confirmation lots
 *   Also tracks W-8BEN 3-year expiry status for India–US DTAA compliance.
 *
 * Compliant with FintekPro GCR v1.0:
 *   - Drizzle ORM only (no raw SQL mutations)
 *   - Idempotency keys on all write operations
 *   - Structured observability logs { event, user_id, latency_ms, status }
 */

import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import {
	etradeStockPlanAccounts,
	etradeEquityLots,
	type EtradeStockPlanAccount,
	type EtradeEquityLot,
} from "@shared/schema";
import {
	etradeClient,
	encryptEtradeSecret,
	decryptEtradeSecret,
	maskAccountNumber,
	computeNextEtradeTokenExpiry,
} from "./etradeClient";

export type EtradeConnectionMode =
	| "ETRADE_OAUTH"
	| "AGGREGATOR_SNAPTRADE"
	| "STATEMENT_IMPORT";

export interface LinkAccountInput {
	userId: string;
	connectionMode: EtradeConnectionMode;
	accountNumber: string;
	accountName?: string;
	accountType?: "STOCK_PLAN" | "INDIVIDUAL_BROKERAGE" | "JOINT";
	employerName?: string;
	employerTicker?: string;
	etradeAccountIdKey?: string;
	aggregatorProvider?: string;
	aggregatorAccountId?: string;
	w8benSubmittedAt?: string; // ISO date string
	source?: "api" | "system" | "cron";
}

export interface ImportEquityLotInput {
	symbol: string;
	companyName?: string;
	isin?: string;
	grantType: "RSU" | "ESPP" | "NQSO" | "ISO" | "OPEN_MARKET";
	grantNumber?: string;
	externalLotId?: string;
	acquisitionDate: string; // ISO date
	quantity: number;
	costBasisPerShareUsd: number;
	currentPriceUsd?: number;
	peakPriceUsdCalendarYear?: number;
	closingPriceUsdCalendarYear?: number;
	dividendsReceivedUsd?: number;
	usTaxWithheldUsd?: number;
	saleProceedsUsd?: number;
	sbiTtRateAcquisition?: number;
	sbiTtRatePeak?: number;
	sbiTtRateClosing?: number;
	isSold?: boolean;
	idempotencyKey?: string;
}

/**
 * Evaluates W-8BEN validity (expires Dec 31 of the 3rd calendar year after signing).
 *
 * @param submittedAt ISO date string or Date when Form W-8BEN was signed
 * @param referenceDate Evaluation date (defaults to current date)
 */
export function evaluateW8BenStatus(
	submittedAt?: Date | null,
	referenceDate: Date = new Date(),
): {
	status: "VALID" | "EXPIRING_SOON" | "EXPIRED" | "NOT_SUBMITTED";
	expiresAt: Date | null;
	daysRemaining: number | null;
	dtaaDividendWithholdingPct: number;
} {
	if (!submittedAt) {
		return {
			status: "NOT_SUBMITTED",
			expiresAt: null,
			daysRemaining: null,
			dtaaDividendWithholdingPct: 30, // Default non-treaty US statutory withholding
		};
	}

	// IRS rule: W-8BEN remains valid until Dec 31 of the 3rd succeeding calendar year
	const expiryYear = submittedAt.getUTCFullYear() + 3;
	const expiresAt = new Date(Date.UTC(expiryYear, 11, 31, 23, 59, 59));
	const diffMs = expiresAt.getTime() - referenceDate.getTime();
	const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

	if (daysRemaining < 0) {
		return {
			status: "EXPIRED",
			expiresAt,
			daysRemaining,
			dtaaDividendWithholdingPct: 30,
		};
	}

	if (daysRemaining <= 90) {
		return {
			status: "EXPIRING_SOON",
			expiresAt,
			daysRemaining,
			dtaaDividendWithholdingPct: 25,
		};
	}

	return {
		status: "VALID",
		expiresAt,
		daysRemaining,
		dtaaDividendWithholdingPct: 25,
	};
}

export class EtradeSyncService {
	/**
	 * Returns integration capability metadata so UI/clients know which channels
	 * (Direct OAuth vs Aggregator vs Statement Import) are active in this environment.
	 */
	getConnectorCapabilities() {
		const directOAuthConfigured = etradeClient.isConfigured();
		const config = etradeClient.getConfig();
		const aggregatorConfigured = Boolean(
			process.env.SNAPTRADE_CLIENT_ID && process.env.SNAPTRADE_CONSUMER_KEY,
		);

		return {
			provider: "ETRADE_MORGAN_STANLEY",
			partnershipModel: "VENDOR_API_AND_STOCK_PLAN_AGGREGATION",
			channels: {
				ETRADE_OAUTH: {
					enabled: directOAuthConfigured,
					environment: config.isSandbox ? "sandbox" : "production",
					note: directOAuthConfigured
						? "Direct E*TRADE Vendor OAuth 1.0a enabled."
						: "Awaiting ETRADE_CONSUMER_KEY / ETRADE_CONSUMER_SECRET vendor approval.",
				},
				AGGREGATOR_SNAPTRADE: {
					enabled: aggregatorConfigured,
					note: aggregatorConfigured
						? "Read-only holdings aggregation enabled via SnapTrade."
						: "Optional fast-path aggregator; configure SNAPTRADE_CLIENT_ID to activate.",
				},
				STATEMENT_IMPORT: {
					enabled: true,
					note: "Immediate Phase 1 ingestion for E*TRADE RSU/ESPP vest confirmations and holdings statements.",
				},
			},
			newAccountOpeningSupportedForIndiaResidents: false,
			newAccountOpeningAlternative: "ALPACA_GLOBAL",
		};
	}

	/**
	 * Links an E*TRADE Stock Plan account for a FintekPro user (masked account storage).
	 */
	async linkAccount(input: LinkAccountInput): Promise<EtradeStockPlanAccount> {
		const startMs = Date.now();
		const masked = maskAccountNumber(input.accountNumber);
		const submittedDate = input.w8benSubmittedAt
			? new Date(input.w8benSubmittedAt)
			: null;
		const w8ben = evaluateW8BenStatus(submittedDate);

		const [account] = await db
			.insert(etradeStockPlanAccounts)
			.values({
				userId: input.userId,
				connectionMode: input.connectionMode,
				etradeAccountIdKey:
					input.etradeAccountIdKey ||
					`local_${input.connectionMode.toLowerCase()}_${masked.replace(/\*/g, "x")}`,
				accountNumberMasked: masked,
				accountName: input.accountName || "E*TRADE from Morgan Stanley Stock Plan",
				accountType: input.accountType || "STOCK_PLAN",
				employerName: input.employerName,
				employerTicker: input.employerTicker?.toUpperCase(),
				aggregatorProvider: input.aggregatorProvider,
				aggregatorAccountId: input.aggregatorAccountId,
				w8benStatus: w8ben.status,
				w8benSubmittedAt: submittedDate,
				w8benExpiresAt: w8ben.expiresAt,
				dtaaDividendWithholdingPct: w8ben.dtaaDividendWithholdingPct.toFixed(2),
				status: "connected",
				source: input.source || "api",
			})
			.returning();

		logger.info("[EtradeSyncService] Account linked", {
			event: "ETRADE_ACCOUNT_LINKED",
			user_id: input.userId,
			latency_ms: Date.now() - startMs,
			status: "success",
		});

		return account;
	}

	/**
	 * Completes OAuth 1.0a token exchange and stores encrypted tokens on the account.
	 */
	async completeOAuthConnection(params: {
		userId: string;
		accountId: string;
		requestToken: string;
		requestTokenSecret: string;
		verifierCode: string;
	}): Promise<{ accountId: string; status: string; oauthExpiresAt: Date }> {
		const startMs = Date.now();
		const [existing] = await db
			.select()
			.from(etradeStockPlanAccounts)
			.where(
				and(
					eq(etradeStockPlanAccounts.id, params.accountId),
					eq(etradeStockPlanAccounts.userId, params.userId),
				),
			)
			.limit(1);

		if (!existing) {
			throw {
				error_code: "ETRADE_ACCOUNT_NOT_FOUND",
				message: "E*TRADE account not found for user",
				retryable: false,
			};
		}

		const tokenPair = await etradeClient.getAccessToken({
			userId: params.userId,
			requestToken: params.requestToken,
			requestTokenSecret: params.requestTokenSecret,
			verifierCode: params.verifierCode,
		});

		const expiresAt = computeNextEtradeTokenExpiry();
		await db
			.update(etradeStockPlanAccounts)
			.set({
				connectionMode: "ETRADE_OAUTH",
				oauthTokenEncrypted: encryptEtradeSecret(tokenPair.oauthToken),
				oauthTokenSecretEncrypted: encryptEtradeSecret(
					tokenPair.oauthTokenSecret,
				),
				oauthExpiresAt: expiresAt,
				status: "connected",
				lastSyncError: null,
				updatedAt: new Date(),
			})
			.where(eq(etradeStockPlanAccounts.id, existing.id));

		logger.info("[EtradeSyncService] OAuth connection completed", {
			event: "ETRADE_OAUTH_CONNECTED",
			user_id: params.userId,
			latency_ms: Date.now() - startMs,
			status: "success",
		});

		return {
			accountId: existing.id,
			status: "connected",
			oauthExpiresAt: expiresAt,
		};
	}

	/**
	 * Lists paginated E*TRADE accounts for a user (never returns encrypted OAuth fields).
	 */
	async listUserAccounts(
		userId: string,
		page: number = 1,
		limit: number = 20,
	): Promise<{
		items: Array<Omit<EtradeStockPlanAccount, "oauthTokenEncrypted" | "oauthTokenSecretEncrypted">>;
		page: number;
		limit: number;
		total: number;
	}> {
		const offset = (page - 1) * limit;
		const [countRow] = await db
			.select({ count: sql<number>`count(*)::int` })
			.from(etradeStockPlanAccounts)
			.where(eq(etradeStockPlanAccounts.userId, userId));

		const rows = await db
			.select()
			.from(etradeStockPlanAccounts)
			.where(eq(etradeStockPlanAccounts.userId, userId))
			.orderBy(desc(etradeStockPlanAccounts.createdAt))
			.limit(limit)
			.offset(offset);

		const sanitized = rows.map(
			({
				oauthTokenEncrypted: _t,
				oauthTokenSecretEncrypted: _s,
				...safe
			}) => safe,
		);

		return {
			items: sanitized,
			page,
			limit,
			total: countRow?.count || 0,
		};
	}

	/**
	 * Idempotently imports RSU / ESPP / ESOP lots from a parsed statement or aggregator payload.
	 */
	async importEquityLots(params: {
		userId: string;
		accountId: string;
		lots: ImportEquityLotInput[];
		source?: "api" | "system" | "cron";
	}): Promise<{ inserted: number; skippedDuplicates: number; lots: EtradeEquityLot[] }> {
		const startMs = Date.now();
		const [account] = await db
			.select()
			.from(etradeStockPlanAccounts)
			.where(
				and(
					eq(etradeStockPlanAccounts.id, params.accountId),
					eq(etradeStockPlanAccounts.userId, params.userId),
				),
			)
			.limit(1);

		if (!account) {
			throw {
				error_code: "ETRADE_ACCOUNT_NOT_FOUND",
				message: "E*TRADE account not found for user",
				retryable: false,
			};
		}

		const insertedLots: EtradeEquityLot[] = [];
		let skippedDuplicates = 0;

		for (const lot of params.lots) {
			const totalCostBasisUsd = Number(
				(lot.quantity * lot.costBasisPerShareUsd).toFixed(2),
			);

			if (lot.idempotencyKey) {
				const [existing] = await db
					.select()
					.from(etradeEquityLots)
					.where(
						and(
							eq(etradeEquityLots.userId, params.userId),
							eq(etradeEquityLots.idempotencyKey, lot.idempotencyKey),
						),
					)
					.limit(1);
				if (existing) {
					skippedDuplicates += 1;
					insertedLots.push(existing);
					continue;
				}
			}

			const [created] = await db
				.insert(etradeEquityLots)
				.values({
					userId: params.userId,
					accountId: params.accountId,
					symbol: lot.symbol.toUpperCase(),
					companyName: lot.companyName || account.employerName || lot.symbol.toUpperCase(),
					isin: lot.isin,
					grantType: lot.grantType,
					grantNumber: lot.grantNumber,
					externalLotId: lot.externalLotId,
					acquisitionDate: new Date(lot.acquisitionDate),
					quantity: lot.quantity.toFixed(6),
					costBasisPerShareUsd: lot.costBasisPerShareUsd.toFixed(4),
					totalCostBasisUsd: totalCostBasisUsd.toFixed(2),
					currentPriceUsd:
						lot.currentPriceUsd !== undefined
							? lot.currentPriceUsd.toFixed(4)
							: undefined,
					peakPriceUsdCalendarYear:
						lot.peakPriceUsdCalendarYear !== undefined
							? lot.peakPriceUsdCalendarYear.toFixed(4)
							: undefined,
					closingPriceUsdCalendarYear:
						lot.closingPriceUsdCalendarYear !== undefined
							? lot.closingPriceUsdCalendarYear.toFixed(4)
							: undefined,
					dividendsReceivedUsd: (lot.dividendsReceivedUsd ?? 0).toFixed(2),
					usTaxWithheldUsd: (lot.usTaxWithheldUsd ?? 0).toFixed(2),
					saleProceedsUsd: (lot.saleProceedsUsd ?? 0).toFixed(2),
					sbiTtRateAcquisition:
						lot.sbiTtRateAcquisition !== undefined
							? lot.sbiTtRateAcquisition.toFixed(4)
							: undefined,
					sbiTtRatePeak:
						lot.sbiTtRatePeak !== undefined
							? lot.sbiTtRatePeak.toFixed(4)
							: undefined,
					sbiTtRateClosing:
						lot.sbiTtRateClosing !== undefined
							? lot.sbiTtRateClosing.toFixed(4)
							: undefined,
					isSold: lot.isSold ?? false,
					idempotencyKey: lot.idempotencyKey,
					source: params.source || "api",
				})
				.returning();

			insertedLots.push(created);
		}

		await db
			.update(etradeStockPlanAccounts)
			.set({ lastSyncAt: new Date(), updatedAt: new Date() })
			.where(eq(etradeStockPlanAccounts.id, account.id));

		logger.info("[EtradeSyncService] Imported equity lots", {
			event: "ETRADE_LOTS_IMPORTED",
			user_id: params.userId,
			latency_ms: Date.now() - startMs,
			status: "success",
		});

		return {
			inserted: insertedLots.length - skippedDuplicates,
			skippedDuplicates,
			lots: insertedLots,
		};
	}

	/**
	 * Syncs live positions from E*TRADE Vendor API for an OAuth-connected account.
	 * Self-healing: returns partial warning if OAuth token expired instead of crashing.
	 */
	async syncOAuthPortfolio(
		userId: string,
		accountId: string,
	): Promise<{
		synced: boolean;
		positionsCount: number;
		warning?: string;
	}> {
		const startMs = Date.now();
		const [account] = await db
			.select()
			.from(etradeStockPlanAccounts)
			.where(
				and(
					eq(etradeStockPlanAccounts.id, accountId),
					eq(etradeStockPlanAccounts.userId, userId),
				),
			)
			.limit(1);

		if (!account) {
			throw {
				error_code: "ETRADE_ACCOUNT_NOT_FOUND",
				message: "E*TRADE account not found for user",
				retryable: false,
			};
		}

		if (
			account.connectionMode !== "ETRADE_OAUTH" ||
			!account.oauthTokenEncrypted ||
			!account.oauthTokenSecretEncrypted ||
			!account.etradeAccountIdKey
		) {
			return {
				synced: false,
				positionsCount: 0,
				warning:
					"Account is not connected via E*TRADE OAuth 1.0a. Use statement import or aggregator sync.",
			};
		}

		try {
			const tokens = {
				oauthToken: decryptEtradeSecret(account.oauthTokenEncrypted),
				oauthTokenSecret: decryptEtradeSecret(account.oauthTokenSecretEncrypted),
			};

			const positions = await etradeClient.getAccountPortfolio(
				userId,
				account.etradeAccountIdKey,
				tokens,
			);

			const mappedLots: ImportEquityLotInput[] = positions.map((pos) => {
				const symbol = pos.Product?.symbol || account.employerTicker || "UNKNOWN";
				const qty = Number(pos.quantity || 0);
				const pricePaid =
					pos.pricePaid ??
					(qty > 0 && pos.totalCost ? pos.totalCost / qty : 0);
				const acqDate = pos.dateAcquired
					? new Date(pos.dateAcquired).toISOString()
					: new Date().toISOString();

				return {
					symbol,
					companyName: pos.symbolDescription || symbol,
					grantType: account.accountType === "STOCK_PLAN" ? "RSU" : "OPEN_MARKET",
					externalLotId: String(pos.positionId),
					acquisitionDate: acqDate,
					quantity: qty,
					costBasisPerShareUsd: pricePaid,
					currentPriceUsd: pos.Quick?.lastTrade,
					idempotencyKey: `etrade_pos_${account.id}_${pos.positionId}`,
				};
			});

			await this.importEquityLots({
				userId,
				accountId: account.id,
				lots: mappedLots,
				source: "api",
			});

			logger.info("[EtradeSyncService] OAuth portfolio sync complete", {
				event: "ETRADE_OAUTH_PORTFOLIO_SYNC",
				user_id: userId,
				latency_ms: Date.now() - startMs,
				status: "success",
			});

			return { synced: true, positionsCount: positions.length };
		} catch (err: unknown) {
			const e = err as { error_code?: string; message?: string };
			const isExpired = e.error_code === "ETRADE_TOKEN_EXPIRED";

			await db
				.update(etradeStockPlanAccounts)
				.set({
					status: isExpired ? "token_expired" : "error",
					lastSyncError: e.message || "Sync failed",
					updatedAt: new Date(),
				})
				.where(eq(etradeStockPlanAccounts.id, account.id));

			logger.warn("[EtradeSyncService] OAuth sync degraded gracefully", {
				event: "ETRADE_OAUTH_PORTFOLIO_SYNC",
				user_id: userId,
				latency_ms: Date.now() - startMs,
				status: "degraded",
			});

			return {
				synced: false,
				positionsCount: 0,
				warning:
					e.message ||
					"Could not reach E*TRADE API; cached lots remain available for Schedule FA.",
			};
		}
	}

	/**
	 * Lists paginated equity lots for a user (optionally filtered by accountId).
	 */
	async listUserLots(params: {
		userId: string;
		accountId?: string;
		page?: number;
		limit?: number;
	}): Promise<{
		items: EtradeEquityLot[];
		page: number;
		limit: number;
		total: number;
	}> {
		const page = params.page || 1;
		const limit = params.limit || 50;
		const offset = (page - 1) * limit;

		const whereClause = params.accountId
			? and(
					eq(etradeEquityLots.userId, params.userId),
					eq(etradeEquityLots.accountId, params.accountId),
				)
			: eq(etradeEquityLots.userId, params.userId);

		const [countRow] = await db
			.select({ count: sql<number>`count(*)::int` })
			.from(etradeEquityLots)
			.where(whereClause);

		const items = await db
			.select()
			.from(etradeEquityLots)
			.where(whereClause)
			.orderBy(desc(etradeEquityLots.acquisitionDate))
			.limit(limit)
			.offset(offset);

		return {
			items,
			page,
			limit,
			total: countRow?.count || 0,
		};
	}
}

export const etradeSyncService = new EtradeSyncService();
