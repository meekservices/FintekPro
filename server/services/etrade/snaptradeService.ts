/**
 * SnapTrade Brokerage Aggregator Service (E*TRADE, Schwab, Fidelity, IBKR, Zerodha)
 *
 * Purpose:
 *   Provides live read-only brokerage account linking and holdings synchronization
 *   via SnapTrade's hosted Connection Portal (`snaptrade-typescript-sdk`).
 *   Synced US holdings are normalized into `etradeStockPlanAccounts` and
 *   `etradeEquityLots` so they flow seamlessly into FintekPro's deterministic
 *   ITR Schedule FA (Table A3), Form 67 DTAA, and FASP-AI Concentration Engine.
 *
 * Security (GCR v1.0):
 *   - Credentials loaded strictly from env: SNAPTRADE_CLIENT_ID, SNAPTRADE_CONSUMER_KEY.
 *   - Per-user SnapTrade `userSecret` encrypted at rest with AES-256-GCM.
 *   - Account numbers masked (****1234); structured logs never expose secrets.
 */

import crypto from "crypto";
import { and, eq } from "drizzle-orm";
import { Snaptrade, SnaptradeAuth } from "snaptrade-typescript-sdk";
import { db } from "../../db";
import { logger } from "../../logger";
import { etradeStockPlanAccounts } from "@shared/schema";
import {
	encryptEtradeSecret,
	decryptEtradeSecret,
	maskAccountNumber,
} from "./etradeClient";
import {
	etradeSyncService,
	type ImportEquityLotInput,
} from "./etradeSyncService";

export const SUPPORTED_SNAPTRADE_BROKERS = [
	"ETRADE",
	"INTERACTIVE-BROKERS",
	"SCHWAB",
	"FIDELITY",
	"ROBINHOOD",
	"VANGUARD",
	"ZERODHA",
] as const;

export type SnaptradeBrokerSlug = (typeof SUPPORTED_SNAPTRADE_BROKERS)[number];

export class SnaptradeService {
	/**
	 * Checks whether SNAPTRADE_CLIENT_ID and SNAPTRADE_CONSUMER_KEY are configured.
	 */
	isConfigured(): boolean {
		return Boolean(
			process.env.SNAPTRADE_CLIENT_ID && process.env.SNAPTRADE_CONSUMER_KEY,
		);
	}

	/**
	 * Instantiates a SnapTrade SDK client using commercial API key authentication.
	 */
	private getClient() {
		const clientId = process.env.SNAPTRADE_CLIENT_ID || "";
		const consumerKey = process.env.SNAPTRADE_CONSUMER_KEY || "";
		if (!clientId || !consumerKey) {
			throw {
				error_code: "SNAPTRADE_NOT_CONFIGURED",
				message:
					"SNAPTRADE_CLIENT_ID and SNAPTRADE_CONSUMER_KEY must be configured in environment variables.",
				retryable: false,
			};
		}

		return new Snaptrade({
			auth: SnaptradeAuth.commercialApiKey({
				clientId,
				consumerKey,
			}),
		});
	}

	/**
	 * Performs a live health/status check against SnapTrade API v1.
	 */
	async checkApiStatus(): Promise<{
		configured: boolean;
		online: boolean;
		clientId: string;
		environment: "test" | "production";
		version?: number;
		timestamp?: string;
		supportedBrokers: readonly string[];
	}> {
		const clientId = process.env.SNAPTRADE_CLIENT_ID || "";
		const environment: "test" | "production" = clientId.includes("-TEST-")
			? "test"
			: "production";

		if (!this.isConfigured()) {
			return {
				configured: false,
				online: false,
				clientId: "",
				environment,
				supportedBrokers: SUPPORTED_SNAPTRADE_BROKERS,
			};
		}

		const client = this.getClient();
		const res = await client.apiStatus.check();
		return {
			configured: true,
			online: Boolean(res.data?.online),
			clientId,
			environment,
			version: res.data?.version,
			timestamp: res.data?.timestamp,
			supportedBrokers: SUPPORTED_SNAPTRADE_BROKERS,
		};
	}

	/**
	 * Retrieves or creates the FintekPro user's SnapTrade registration (`userId` + encrypted `userSecret`).
	 */
	private async getOrRegisterSnaptradeUser(userId: string): Promise<{
		snaptradeUserId: string;
		userSecret: string;
		profileAccountId: string;
	}> {
		const snaptradeUserId = `fintekpro_${userId}`;
		const profileKey = `snaptrade_profile_${userId}`;

		const [existing] = await db
			.select()
			.from(etradeStockPlanAccounts)
			.where(
				and(
					eq(etradeStockPlanAccounts.userId, userId),
					eq(etradeStockPlanAccounts.etradeAccountIdKey, profileKey),
				),
			)
			.limit(1);

		if (existing?.oauthTokenSecretEncrypted) {
			return {
				snaptradeUserId,
				userSecret: decryptEtradeSecret(existing.oauthTokenSecretEncrypted),
				profileAccountId: existing.id,
			};
		}

		const client = this.getClient();
		const reg = await client.authentication.registerSnapTradeUser({
			userId: snaptradeUserId,
		});

		const userSecret = reg.data?.userSecret;
		if (!userSecret) {
			throw {
				error_code: "SNAPTRADE_REGISTER_FAILED",
				message: "SnapTrade did not return a userSecret during registration.",
				retryable: true,
			};
		}

		const [created] = await db
			.insert(etradeStockPlanAccounts)
			.values({
				userId,
				connectionMode: "AGGREGATOR_SNAPTRADE",
				etradeAccountIdKey: profileKey,
				accountNumberMasked: "****SYNC",
				accountName: "SnapTrade Global Brokerage Hub",
				accountType: "INDIVIDUAL_BROKERAGE",
				aggregatorProvider: "SNAPTRADE",
				aggregatorAccountId: snaptradeUserId,
				oauthTokenSecretEncrypted: encryptEtradeSecret(userSecret),
				status: "connected",
				source: "api",
			})
			.returning();

		return {
			snaptradeUserId,
			userSecret,
			profileAccountId: created.id,
		};
	}

	/**
	 * Generates a SnapTrade hosted Connection Portal URL so the user can securely
	 * link E*TRADE, Charles Schwab, Fidelity, Interactive Brokers, or Zerodha.
	 */
	async createConnectionPortalUrl(params: {
		userId: string;
		broker?: SnaptradeBrokerSlug;
		customRedirect?: string;
	}): Promise<{
		redirectUrl: string;
		sessionId?: string;
		broker: string;
		connectionType: "read";
	}> {
		const startMs = Date.now();
		const { snaptradeUserId, userSecret } =
			await this.getOrRegisterSnaptradeUser(params.userId);

		const client = this.getClient();
		const res = await client.authentication.loginSnapTradeUser({
			userId: snaptradeUserId,
			userSecret,
			broker: params.broker,
			connectionType: "read",
			customRedirect: params.customRedirect,
		});

		const payload = res.data as { redirectURI?: string; sessionId?: string };
		if (!payload?.redirectURI) {
			throw {
				error_code: "SNAPTRADE_PORTAL_URL_FAILED",
				message: "SnapTrade did not return a Connection Portal redirectURI.",
				retryable: true,
			};
		}

		logger.info("[SnaptradeService] Generated Connection Portal URL", {
			event: "SNAPTRADE_CONNECT_URL_CREATED",
			user_id: params.userId,
			latency_ms: Date.now() - startMs,
			status: "success",
		});

		return {
			redirectUrl: payload.redirectURI,
			sessionId: payload.sessionId,
			broker: params.broker || "ALL_SUPPORTED",
			connectionType: "read",
		};
	}

	/**
	 * Pulls all connected brokerage accounts and live equity positions from SnapTrade
	 * and idempotently upserts them into FintekPro's `etradeStockPlanAccounts` & `etradeEquityLots`.
	 */
	async syncConnectedHoldings(userId: string): Promise<{
		accountsSynced: number;
		lotsImported: number;
		duplicatesSkipped: number;
		warnings: string[];
	}> {
		const startMs = Date.now();
		const { snaptradeUserId, userSecret } =
			await this.getOrRegisterSnaptradeUser(userId);

		const client = this.getClient();
		const accountsRes = await client.accountInformation.listAllUserAccounts({
			userId: snaptradeUserId,
			userSecret,
		});

		const remoteAccounts = accountsRes.data?.results || [];
		let accountsSynced = 0;
		let lotsImported = 0;
		let duplicatesSkipped = 0;
		const warnings: string[] = [];

		for (const remote of remoteAccounts) {
			if (!remote.id) continue;
			const accountKey = `snaptrade_acct_${remote.id}`;
			const remoteObj = remote as Record<string, unknown>;
			const accountNumRaw =
				typeof remoteObj.number === "string" ? remoteObj.number : remote.id;
			const masked = maskAccountNumber(accountNumRaw);
			const institution =
				typeof remoteObj.institution_name === "string"
					? remoteObj.institution_name
					: "SnapTrade Brokerage";
			const remoteName =
				typeof remoteObj.name === "string"
					? remoteObj.name
					: `${institution} Account`;
			const isStockPlan = remote.kind === "stock_plan";

			const [existingAcct] = await db
				.select()
				.from(etradeStockPlanAccounts)
				.where(
					and(
						eq(etradeStockPlanAccounts.userId, userId),
						eq(etradeStockPlanAccounts.etradeAccountIdKey, accountKey),
					),
				)
				.limit(1);

			let localAccountId: string;
			if (existingAcct) {
				localAccountId = existingAcct.id;
				await db
					.update(etradeStockPlanAccounts)
					.set({
						accountName: remoteName,
						accountType: isStockPlan ? "STOCK_PLAN" : "INDIVIDUAL_BROKERAGE",
						lastSyncAt: new Date(),
						updatedAt: new Date(),
					})
					.where(eq(etradeStockPlanAccounts.id, existingAcct.id));
			} else {
				const [inserted] = await db
					.insert(etradeStockPlanAccounts)
					.values({
						userId,
						connectionMode: "AGGREGATOR_SNAPTRADE",
						etradeAccountIdKey: accountKey,
						accountNumberMasked: masked,
						accountName: remoteName,
						accountType: isStockPlan ? "STOCK_PLAN" : "INDIVIDUAL_BROKERAGE",
						employerName: institution,
						aggregatorProvider: "SNAPTRADE",
						aggregatorAccountId: remote.id,
						status: "connected",
						lastSyncAt: new Date(),
						source: "api",
					})
					.returning();
				localAccountId = inserted.id;
			}

			accountsSynced += 1;

			try {
				const posRes = await client.accountInformation.getAllAccountPositions({
					userId: snaptradeUserId,
					userSecret,
					accountId: remote.id,
				});

				const positions = posRes.data?.results || [];
				const mappedLots: ImportEquityLotInput[] = [];

				for (const pos of positions) {
					const inst = pos.instrument as Record<string, unknown> | undefined;
					const rawSymbol =
						(typeof inst?.symbol === "string" && inst.symbol) ||
						(typeof inst?.raw_symbol === "string" && inst.raw_symbol) ||
						(typeof inst?.ticker === "string" && inst.ticker) ||
						"UNKNOWN";
					const qty = Number(pos.units || 0);
					if (qty <= 0) continue;

					const avgCost = Number(pos.cost_basis ?? pos.price ?? 0);
					const currentPrice =
						pos.price !== undefined && pos.price !== null
							? Number(pos.price)
							: undefined;

					const fingerprint = `snaptrade|${remote.id}|${rawSymbol}|${qty.toFixed(6)}|${avgCost.toFixed(4)}`;
					const idempotencyKey = `st_${crypto
						.createHash("sha256")
						.update(fingerprint)
						.digest("hex")
						.slice(0, 32)}`;

					mappedLots.push({
						symbol: rawSymbol.toUpperCase(),
						companyName:
							(typeof inst?.description === "string" && inst.description) ||
							rawSymbol,
						grantType: isStockPlan ? "RSU" : "OPEN_MARKET",
						externalLotId: `${remote.id}_${rawSymbol}`,
						acquisitionDate: new Date().toISOString().slice(0, 10),
						quantity: qty,
						costBasisPerShareUsd: avgCost,
						currentPriceUsd: currentPrice,
						closingPriceUsdCalendarYear: currentPrice,
						idempotencyKey,
					});
				}

				if (mappedLots.length > 0) {
					const importRes = await etradeSyncService.importEquityLots({
						userId,
						accountId: localAccountId,
						lots: mappedLots,
						source: "api",
					});
					lotsImported += importRes.inserted;
					duplicatesSkipped += importRes.skippedDuplicates;
				}
			} catch (err: unknown) {
				warnings.push(
					`Partial sync warning for ${institution} (${masked}): ${
						err instanceof Error ? err.message : "Failed to fetch positions"
					}`,
				);
			}
		}

		logger.info("[SnaptradeService] Synced connected brokerage holdings", {
			event: "SNAPTRADE_HOLDINGS_SYNCED",
			user_id: userId,
			latency_ms: Date.now() - startMs,
			status: warnings.length > 0 ? "partial" : "success",
		});

		return {
			accountsSynced,
			lotsImported,
			duplicatesSkipped,
			warnings,
		};
	}

	/**
	 * Deletes the user's SnapTrade registration (`deleteSnapTradeUser`) and marks
	 * local SnapTrade accounts disconnected so inactive/churned users do not incur
	 * monthly SnapTrade per-user fees (INR 99/user/mo).
	 */
	async disconnectUser(userId: string): Promise<{
		disconnected: boolean;
		remoteDeleted: boolean;
	}> {
		const startMs = Date.now();
		const snaptradeUserId = `fintekpro_${userId}`;
		let remoteDeleted = false;

		if (this.isConfigured()) {
			try {
				const client = this.getClient();
				await client.authentication.deleteSnapTradeUser({
					userId: snaptradeUserId,
				});
				remoteDeleted = true;
			} catch (err: unknown) {
				logger.warn("[SnaptradeService] Remote user delete skipped/failed", {
					event: "SNAPTRADE_DISCONNECT_WARN",
					user_id: userId,
					latency_ms: Date.now() - startMs,
					status: "degraded",
					message: err instanceof Error ? err.message : "unknown",
				});
			}
		}

		await db
			.update(etradeStockPlanAccounts)
			.set({
				status: "disconnected",
				oauthTokenSecretEncrypted: null,
				updatedAt: new Date(),
			})
			.where(
				and(
					eq(etradeStockPlanAccounts.userId, userId),
					eq(etradeStockPlanAccounts.connectionMode, "AGGREGATOR_SNAPTRADE"),
				),
			);

		logger.info("[SnaptradeService] User disconnected from SnapTrade", {
			event: "SNAPTRADE_USER_DISCONNECTED",
			user_id: userId,
			latency_ms: Date.now() - startMs,
			status: "success",
		});

		return {
			disconnected: true,
			remoteDeleted,
		};
	}
}

export const snaptradeService = new SnaptradeService();
