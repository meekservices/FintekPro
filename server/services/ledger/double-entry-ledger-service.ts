/**
 * Institutional Double-Entry Ledger Service (IBOR / ABOR)
 *
 * Purpose:
 *   Posts balanced, idempotent, multi-currency double-entry accounting journals
 *   using exact Decimal.js arithmetic via the Money value object.
 *
 * Compliance:
 *   - FintekPro GCR v1.0 (Financial Logic Integrity, Idempotency, Drizzle ORM)
 *   - Append-only WORM entries (reversals posted as new compensating journals)
 */

import Decimal from "decimal.js";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import {
	ledgerAccounts,
	ledgerEntries,
	ledgerJournals,
} from "../../../shared/schema/ledger";
import { Money, normalizeCurrency, type CurrencyCode } from "../../core/finance/money";

export const LEDGER_ENGINE_VERSION = "ledger-v1.0.0";

export type LedgerDirection = "DEBIT" | "CREDIT";

export interface JournalLegInput {
	accountId: string;
	direction: LedgerDirection;
	amount: Decimal.Value;
	currency: CurrencyCode;
	fxRateToBase?: Decimal.Value;
	baseCurrency?: CurrencyCode;
}

export interface PostJournalRequest {
	tenantId?: string;
	idempotencyKey: string;
	referenceType: string;
	referenceId: string;
	description: string;
	effectiveDate?: Date;
	postedBy?: string;
	source?: "api" | "system" | "cron";
	metadata?: Record<string, unknown>;
	legs: JournalLegInput[];
}

export interface ValidatedLeg {
	accountId: string;
	direction: LedgerDirection;
	money: Money;
	fxRateToBase?: string;
	baseCurrency?: CurrencyCode;
	baseAmount?: string;
}

export interface JournalValidationResult {
	valid: true;
	legs: ValidatedLeg[];
	totalsByCurrency: Record<string, { debits: string; credits: string }>;
	engine_version: string;
	calculation_timestamp: string;
}

export interface PostJournalResult {
	journalId: string;
	idempotentReplay: boolean;
	entryCount: number;
	totalsByCurrency: Record<string, { debits: string; credits: string }>;
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Deterministically validates a proposed double-entry journal before persistence.
 * Enforces:
 *   1. At least 2 legs
 *   2. Every leg has a strictly positive finite amount and valid ISO-4217 currency
 *   3. SUM(DEBIT) === SUM(CREDIT) independently for every currency present
 *
 * @param legs - Proposed debit and credit legs
 * @returns Validated legs and per-currency balance totals
 * @throws Error with structured code if unbalanced or malformed
 */
export function validateBalancedJournal(
	legs: JournalLegInput[],
): JournalValidationResult {
	if (!Array.isArray(legs) || legs.length < 2) {
		throw new Error("LEDGER_INVALID_JOURNAL: A journal requires at least 2 legs.");
	}

	const totals = new Map<CurrencyCode, { debits: Decimal; credits: Decimal }>();
	const validatedLegs: ValidatedLeg[] = [];

	for (const leg of legs) {
		if (!leg.accountId || !leg.accountId.trim()) {
			throw new Error("LEDGER_INVALID_ACCOUNT: Every leg must specify an accountId.");
		}
		if (leg.direction !== "DEBIT" && leg.direction !== "CREDIT") {
			throw new Error(`LEDGER_INVALID_DIRECTION: Invalid direction "${leg.direction}".`);
		}

		const currency = normalizeCurrency(leg.currency);
		const money = Money.of(leg.amount, currency);
		if (!money.isPositive()) {
			throw new Error(
				`LEDGER_NON_POSITIVE_AMOUNT: Leg amount must be strictly > 0, received ${money.toString()}.`,
			);
		}

		let fxRateToBase: string | undefined;
		let baseCurrency: CurrencyCode | undefined;
		let baseAmount: string | undefined;

		if (leg.baseCurrency && leg.fxRateToBase !== undefined) {
			baseCurrency = normalizeCurrency(leg.baseCurrency);
			const converted = money.convertTo(baseCurrency, leg.fxRateToBase);
			fxRateToBase = new Decimal(leg.fxRateToBase).toFixed(10);
			baseAmount = converted.amount.toFixed(8);
		}

		const bucket = totals.get(currency) ?? {
			debits: new Decimal(0),
			credits: new Decimal(0),
		};
		if (leg.direction === "DEBIT") {
			bucket.debits = bucket.debits.plus(money.amount);
		} else {
			bucket.credits = bucket.credits.plus(money.amount);
		}
		totals.set(currency, bucket);

		validatedLegs.push({
			accountId: leg.accountId.trim(),
			direction: leg.direction,
			money,
			fxRateToBase,
			baseCurrency,
			baseAmount,
		});
	}

	const totalsByCurrency: Record<string, { debits: string; credits: string }> = {};

	for (const [currency, { debits, credits }] of totals.entries()) {
		if (!debits.equals(credits)) {
			throw new Error(
				`LEDGER_UNBALANCED_JOURNAL: Currency ${currency} is out of balance (debits=${debits.toFixed(8)}, credits=${credits.toFixed(8)}).`,
			);
		}
		totalsByCurrency[currency] = {
			debits: debits.toFixed(8),
			credits: credits.toFixed(8),
		};
	}

	return {
		valid: true,
		legs: validatedLegs,
		totalsByCurrency,
		engine_version: LEDGER_ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}

class DoubleEntryLedgerService {
	/**
	 * Posts a balanced double-entry journal atomically inside a PostgreSQL transaction.
	 * Safe to retry: duplicate (tenantId, idempotencyKey) requests return the existing journal.
	 */
	async postJournal(request: PostJournalRequest): Promise<PostJournalResult> {
		const t0 = Date.now();
		const tenantId = request.tenantId || "default";
		const source = request.source || "system";

		if (!request.idempotencyKey?.trim()) {
			throw new Error("LEDGER_MISSING_IDEMPOTENCY_KEY: idempotencyKey is mandatory.");
		}

		const validation = validateBalancedJournal(request.legs);

		const result = await db.transaction(async (tx) => {
			// Idempotency replay check inside transaction
			const existing = await tx
				.select({ id: ledgerJournals.id })
				.from(ledgerJournals)
				.where(
					and(
						eq(ledgerJournals.tenantId, tenantId),
						eq(ledgerJournals.idempotencyKey, request.idempotencyKey),
					),
				)
				.limit(1);

			if (existing.length > 0) {
				return {
					journalId: existing[0].id,
					idempotentReplay: true,
					entryCount: validation.legs.length,
				};
			}

			const [journal] = await tx
				.insert(ledgerJournals)
				.values({
					tenantId,
					idempotencyKey: request.idempotencyKey,
					referenceType: request.referenceType,
					referenceId: request.referenceId,
					description: request.description,
					effectiveDate: request.effectiveDate ?? new Date(),
					postedBy: request.postedBy ?? "system",
					engineVersion: LEDGER_ENGINE_VERSION,
					metadata: request.metadata ?? {},
					source,
				})
				.returning({ id: ledgerJournals.id });

			await tx.insert(ledgerEntries).values(
				validation.legs.map((leg) => ({
					journalId: journal.id,
					accountId: leg.accountId,
					direction: leg.direction,
					amount: leg.money.amount.toFixed(8),
					currency: leg.money.currency,
					fxRateToBase: leg.fxRateToBase,
					baseCurrency: leg.baseCurrency,
					baseAmount: leg.baseAmount,
					source,
				})),
			);

			return {
				journalId: journal.id,
				idempotentReplay: false,
				entryCount: validation.legs.length,
			};
		});

		logger.info("[DoubleEntryLedger] Journal posted", {
			event: result.idempotentReplay ? "LEDGER_JOURNAL_REPLAYED" : "LEDGER_JOURNAL_POSTED",
			journal_id: result.journalId,
			tenant_id: tenantId,
			reference_type: request.referenceType,
			reference_id: request.referenceId,
			entry_count: result.entryCount,
			latency_ms: Date.now() - t0,
			status: "success",
		});

		return {
			...result,
			totalsByCurrency: validation.totalsByCurrency,
			engine_version: validation.engine_version,
			calculation_timestamp: validation.calculation_timestamp,
		};
	}

	/**
	 * Computes the exact net balance of a ledger account in its native currency.
	 * Uses normal-balance convention: ASSET/EXPENSE = debits - credits;
	 * LIABILITY/EQUITY/REVENUE = credits - debits.
	 */
	async getAccountBalance(accountId: string): Promise<{
		accountId: string;
		accountType: string;
		currency: CurrencyCode;
		debits: string;
		credits: string;
		netBalance: string;
		engine_version: string;
		calculation_timestamp: string;
	}> {
		const [account] = await db
			.select()
			.from(ledgerAccounts)
			.where(eq(ledgerAccounts.id, accountId))
			.limit(1);

		if (!account) {
			throw new Error(`LEDGER_ACCOUNT_NOT_FOUND: Account "${accountId}" does not exist.`);
		}

		const rows = await db
			.select({
				direction: ledgerEntries.direction,
				total: sql<string>`COALESCE(SUM(${ledgerEntries.amount}), 0)::text`,
			})
			.from(ledgerEntries)
			.where(eq(ledgerEntries.accountId, accountId))
			.groupBy(ledgerEntries.direction);

		let debits = new Decimal(0);
		let credits = new Decimal(0);
		for (const row of rows) {
			if (row.direction === "DEBIT") debits = new Decimal(row.total);
			if (row.direction === "CREDIT") credits = new Decimal(row.total);
		}

		const isDebitNormal =
			account.accountType === "ASSET" || account.accountType === "EXPENSE";
		const net = isDebitNormal ? debits.minus(credits) : credits.minus(debits);

		return {
			accountId: account.id,
			accountType: account.accountType,
			currency: normalizeCurrency(account.currency),
			debits: debits.toFixed(8),
			credits: credits.toFixed(8),
			netBalance: net.toFixed(8),
			engine_version: LEDGER_ENGINE_VERSION,
			calculation_timestamp: new Date().toISOString(),
		};
	}
}

export const doubleEntryLedgerService = new DoubleEntryLedgerService();
