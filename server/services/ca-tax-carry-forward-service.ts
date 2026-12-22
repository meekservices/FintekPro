import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import {
	caClientCarryForwardItems,
	caClientForeignLotDisposals,
	caClientForeignLots,
	caClientScheduleFaSnapshots,
	caCompanyEntities,
	caIndividualClients,
	type CaClientCarryForwardItem,
	type CaClientForeignLot,
	type CaClientForeignLotDisposal,
	type CaClientScheduleFaSnapshot,
	type CarryForwardItemCategory,
	type CarryForwardItemStatus,
	type ForeignLotAssetClass,
	type TaxMemoryOwnerTrack,
} from "@shared/schema";
import {
	type CreateCarryForwardItemInput,
	type CreateForeignLotInput,
	type CreateLotDisposalInput,
	type CreateScheduleFaSnapshotInput,
	type TaxMemoryOwnerInput,
	type UpdateCarryForwardItemInput,
	type UpdateForeignLotInput,
} from "@shared/ca-tax-carry-forward-validation";
import {
	CA_CF_ENGINE_VERSION,
	CarryForwardEngineError,
	computeDisposalInr,
	computeIndiaLongTermDate,
	nextLotStatus,
	resolveOwnerTrack,
	type OwnerTrackProfile,
} from "../core/ca-carry-forward-engine";
import { PANConsentService } from "./pan-consent-service";
import { logger } from "../logger";

/**
 * Structured domain error for CA Tax Memory service operations.
 */
export class CATaxCarryForwardError extends Error {
	readonly statusCode: number;
	readonly errorCode: string;
	readonly retryable: boolean;
	readonly details?: Record<string, unknown>;

	constructor(
		statusCode: number,
		errorCode: string,
		message: string,
		retryable = false,
		details?: Record<string, unknown>,
	) {
		super(message);
		this.name = "CATaxCarryForwardError";
		this.statusCode = statusCode;
		this.errorCode = errorCode;
		this.retryable = retryable;
		this.details = details;
	}
}

export interface TaxMemoryActor {
	userId: string;
	complianceOwnerId: string;
}

export interface ResolvedTaxMemoryOwner {
	caPartnerId: string;
	ownerTrack: TaxMemoryOwnerTrack;
	panEntityCode: string;
	individualClientId: string | null;
	companyEntityId: string | null;
	displayName: string;
	maskedPan: string;
	profile: OwnerTrackProfile;
}

export interface ForeignLotDTO {
	id: string;
	caPartnerId: string;
	ownerTrack: TaxMemoryOwnerTrack;
	panEntityCode: string;
	individualClientId: string | null;
	companyEntityId: string | null;
	assetClass: ForeignLotAssetClass;
	symbol: string;
	issuerName: string;
	countryIso: string;
	custodianName: string;
	custodianAccountMasked: string | null;
	grantId: string | null;
	lotRef: string | null;
	qtyAcquired: number;
	qtyOpen: number;
	acquisitionDate: string;
	acquisitionFmvPerShareFx: number;
	currency: string;
	acquisitionFxRate: number;
	acquisitionCostInr: number;
	perquisiteTaxedInr: number;
	perquisiteFy: string | null;
	indiaLongTermDate: string;
	status: string;
	sourceWorkingPaperId: string | null;
	notes: string | null;
	engineVersion: string;
	createdAt: string;
	updatedAt: string;
}

/**
 * Masks any custodian/brokerage account identifier leaving only the last 4 characters.
 *
 * Purpose: Guarantee zero raw account-number leakage in UI DTOs and logs.
 * Inputs: accountNumber - optional raw account string.
 * Outputs: Masked string such as `***5822` or `null`.
 * Edge cases: Strings of length <= 4 are fully masked except last character.
 */
export function maskAccountNumber(accountNumber?: string | null): string | null {
	const clean = (accountNumber || "").trim();
	if (!clean) return null;
	if (clean.length <= 4) {
		return `***${clean.slice(-1)}`;
	}
	return `***${clean.slice(-4)}`;
}

/**
 * Masks a raw PAN string leaving only the first 2 and last 2 characters.
 *
 * Purpose: Prevent unmasked PAN leakage when projecting company entities into DTOs.
 * Inputs: pan - raw PAN string.
 * Outputs: Masked PAN like `AQXXXXX88J`.
 * Edge cases: Short strings return `***`.
 */
function maskPanDisplay(pan?: string | null): string {
	const clean = (pan || "").trim().toUpperCase();
	if (clean.length < 6) return "***";
	return `${clean.slice(0, 2)}XXXXX${clean.slice(-2)}`;
}

/**
 * Converts a lot database row into a safe API DTO with zero encrypted blobs or raw accounts.
 *
 * Purpose: Enforce GCR zero-trust output projection.
 * Inputs: row - `CaClientForeignLot` database record.
 * Outputs: `ForeignLotDTO` safe for client rendering.
 * Edge cases: Parses numeric strings safely to finite JavaScript numbers.
 */
export function toLotDto(row: CaClientForeignLot): ForeignLotDTO {
	return {
		id: row.id,
		caPartnerId: row.caPartnerId,
		ownerTrack: row.ownerTrack,
		panEntityCode: row.panEntityCode,
		individualClientId: row.individualClientId,
		companyEntityId: row.companyEntityId,
		assetClass: row.assetClass,
		symbol: row.symbol,
		issuerName: row.issuerName,
		countryIso: row.countryIso,
		custodianName: row.custodianName,
		custodianAccountMasked: row.custodianAccountMasked,
		grantId: row.grantId,
		lotRef: row.lotRef,
		qtyAcquired: Number(row.qtyAcquired),
		qtyOpen: Number(row.qtyOpen),
		acquisitionDate: String(row.acquisitionDate),
		acquisitionFmvPerShareFx: Number(row.acquisitionFmvPerShareFx),
		currency: row.currency,
		acquisitionFxRate: Number(row.acquisitionFxRate),
		acquisitionCostInr: Number(row.acquisitionCostInr),
		perquisiteTaxedInr: Number(row.perquisiteTaxedInr),
		perquisiteFy: row.perquisiteFy,
		indiaLongTermDate: String(row.indiaLongTermDate),
		status: row.status,
		sourceWorkingPaperId: row.sourceWorkingPaperId,
		notes: row.notes,
		engineVersion: row.engineVersion,
		createdAt: row.createdAt.toISOString(),
		updatedAt: row.updatedAt.toISOString(),
	};
}

function isTransientDbError(error: unknown): boolean {
	const msg = error instanceof Error ? error.message.toLowerCase() : "";
	return (
		msg.includes("econnreset") ||
		msg.includes("connection terminated") ||
		msg.includes("deadlock") ||
		msg.includes("timeout") ||
		msg.includes("could not serialize")
	);
}

/**
 * Retries transient database operations up to 3 attempts with exponential backoff.
 *
 * Purpose: Self-healing resilience per GCR v1.0.
 * Inputs: fn - async DB operation; maxAttempts - default 3.
 * Outputs: Resolved operation result.
 * Edge cases: Immediately rethrows domain/validation errors without retrying.
 */
async function withDbRetry<T>(
	fn: () => Promise<T>,
	maxAttempts = 3,
): Promise<T> {
	let lastError: unknown;
	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		try {
			return await fn();
		} catch (error) {
			lastError = error;
			if (
				error instanceof CATaxCarryForwardError ||
				error instanceof CarryForwardEngineError ||
				!isTransientDbError(error) ||
				attempt === maxAttempts
			) {
				throw error;
			}
			const delayMs = 100 * 2 ** (attempt - 1);
			await new Promise((resolve) => setTimeout(resolve, delayMs));
		}
	}
	throw lastError;
}

function ownerWhereClause(
	table:
		| typeof caClientForeignLots
		| typeof caClientScheduleFaSnapshots
		| typeof caClientCarryForwardItems,
	resolved: ResolvedTaxMemoryOwner,
) {
	if (resolved.individualClientId) {
		return and(
			eq(table.caPartnerId, resolved.caPartnerId),
			eq(table.individualClientId, resolved.individualClientId),
		);
	}
	return and(
		eq(table.caPartnerId, resolved.caPartnerId),
		eq(table.companyEntityId, resolved.companyEntityId!),
	);
}

function assertLotTypeAllowed(
	profile: OwnerTrackProfile,
	assetClass: ForeignLotAssetClass,
): void {
	if (!profile.allowedLotTypes.includes(assetClass)) {
		throw new CATaxCarryForwardError(
			400,
			"LOT_TYPE_NOT_ALLOWED_FOR_PAN",
			`Asset class '${assetClass}' is not allowed for ${profile.entityLabel} (code '${profile.panEntityCode}'). Allowed: ${profile.allowedLotTypes.join(", ")}.`,
			false,
			{ allowedLotTypes: profile.allowedLotTypes },
		);
	}
}

function assertItemCategoryAllowed(
	profile: OwnerTrackProfile,
	category: CarryForwardItemCategory,
): void {
	if (!profile.allowedItemTypes.includes(category)) {
		throw new CATaxCarryForwardError(
			400,
			"ITEM_CATEGORY_NOT_ALLOWED_FOR_PAN",
			`Carry-forward category '${category}' is not allowed for ${profile.entityLabel} (code '${profile.panEntityCode}').`,
			false,
			{ allowedItemTypes: profile.allowedItemTypes },
		);
	}
}

function mapEngineError(error: unknown): never {
	if (error instanceof CarryForwardEngineError) {
		throw new CATaxCarryForwardError(
			400,
			error.errorCode,
			error.message,
			error.retryable,
		);
	}
	throw error;
}

/**
 * Service managing the PAN-type-aware Tax Carry-Forward Register ("Tax Memory").
 */
export class CATaxCarryForwardService {
	/**
	 * Resolves and authorizes an Individual/HUF or Non-Individual owner, verifies
	 * PAN-track alignment, and computes allowed lot/item types from the PAN 4th char.
	 *
	 * Purpose: Single security & track-routing gate for all Tax Memory operations.
	 * Inputs: actor - caller IDs; owner - discriminated owner union.
	 * Outputs: ResolvedTaxMemoryOwner including track profile and masked PAN.
	 * Edge cases: Throws 404 if missing/unowned, 409 `OWNER_TRACK_MISMATCH` if PAN contradicts table.
	 */
	async resolveOwner(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
	): Promise<ResolvedTaxMemoryOwner> {
		if (owner.ownerType === "individual") {
			const [row] = await withDbRetry(() =>
				db
					.select()
					.from(caIndividualClients)
					.where(
						and(
							eq(caIndividualClients.id, owner.individualClientId),
							eq(caIndividualClients.caUserId, actor.userId),
						),
					)
					.limit(1),
			);
			if (!row) {
				throw new CATaxCarryForwardError(
					404,
					"INDIVIDUAL_CLIENT_NOT_FOUND",
					"Individual/HUF client not found or access denied.",
					false,
				);
			}
			const decryptedPan = await PANConsentService.decryptPAN(row.encryptedPan);
			let trackEval;
			try {
				trackEval = resolveOwnerTrack(decryptedPan);
			} catch (err) {
				mapEngineError(err);
			}
			if (trackEval.result.ownerTrack !== "INDIVIDUAL_HUF") {
				throw new CATaxCarryForwardError(
					409,
					"OWNER_TRACK_MISMATCH",
					`Client record is under Individual/HUF roster but PAN code '${trackEval.result.panEntityCode}' maps to '${trackEval.result.ownerTrack}'.`,
					false,
				);
			}
			return {
				caPartnerId: row.caPartnerId,
				ownerTrack: trackEval.result.ownerTrack,
				panEntityCode: trackEval.result.panEntityCode,
				individualClientId: row.id,
				companyEntityId: null,
				displayName: row.fullName,
				maskedPan: row.maskedPan,
				profile: trackEval.result,
			};
		}

		const [company] = await withDbRetry(() =>
			db
				.select()
				.from(caCompanyEntities)
				.where(
					and(
						eq(caCompanyEntities.id, owner.companyEntityId),
						eq(caCompanyEntities.caPartnerId, actor.complianceOwnerId),
					),
				)
				.limit(1),
		);
		if (!company) {
			throw new CATaxCarryForwardError(
				404,
				"COMPANY_ENTITY_NOT_FOUND",
				"Company/Non-Individual entity not found or access denied.",
				false,
			);
		}
		const resolvedCompanyPan = company.encryptedPan
			? await PANConsentService.decryptPAN(company.encryptedPan)
			: company.pan;
		let trackEval;
		try {
			trackEval = resolveOwnerTrack(resolvedCompanyPan);
		} catch (err) {
			mapEngineError(err);
		}
		if (trackEval.result.ownerTrack !== "NON_INDIVIDUAL") {
			throw new CATaxCarryForwardError(
				409,
				"OWNER_TRACK_MISMATCH",
				`Entity record is under Company Compliance roster but PAN code '${trackEval.result.panEntityCode}' maps to '${trackEval.result.ownerTrack}'.`,
				false,
			);
		}
		return {
			caPartnerId: company.caPartnerId,
			ownerTrack: trackEval.result.ownerTrack,
			panEntityCode: trackEval.result.panEntityCode,
			individualClientId: null,
			companyEntityId: company.id,
			displayName: company.legalName,
			maskedPan: company.maskedPan || maskPanDisplay(resolvedCompanyPan),
			profile: trackEval.result,
		};
	}

	/**
	 * Returns the PAN-derived Tax Memory track profile for UI rendering.
	 *
	 * Purpose: Tell the UI which tabs, lot types, and carry-forward categories apply.
	 * Inputs: actor, owner.
	 * Outputs: Profile metadata with masked PAN and engine version.
	 * Edge cases: Propagates 404/409 from `resolveOwner`.
	 */
	async getTrackProfile(actor: TaxMemoryActor, owner: TaxMemoryOwnerInput) {
		const start = Date.now();
		const resolved = await this.resolveOwner(actor, owner);
		logger.info("CA_TAX_MEMORY_PROFILE_FETCHED", {
			event: "CA_TAX_MEMORY_PROFILE_FETCHED",
			user_id: actor.userId,
			latency_ms: Date.now() - start,
			status: "success",
		});
		return {
			ownerType: owner.ownerType,
			ownerId: resolved.individualClientId || resolved.companyEntityId,
			displayName: resolved.displayName,
			maskedPan: resolved.maskedPan,
			engineVersion: CA_CF_ENGINE_VERSION,
			...resolved.profile,
			disclaimer:
				"Decision Support Only: Tax Memory figures and classifications are CA-review drafts and never autonomously execute trades or submit filings.",
		};
	}

	/**
	 * Lists foreign/unlisted equity lots for an owner with pagination.
	 *
	 * Purpose: Provide paginated Lot Register view.
	 * Inputs: actor, owner, page, limit.
	 * Outputs: `{ items: ForeignLotDTO[], pagination: { page, limit, total } }`.
	 * Edge cases: Never returns raw or encrypted custodian account numbers.
	 */
	async listLots(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		page = 1,
		limit = 20,
	) {
		const resolved = await this.resolveOwner(actor, owner);
		const where = ownerWhereClause(caClientForeignLots, resolved);
		const offset = (page - 1) * limit;

		const [rows, countResult] = await withDbRetry(() =>
			Promise.all([
				db
					.select()
					.from(caClientForeignLots)
					.where(where)
					.orderBy(desc(caClientForeignLots.acquisitionDate))
					.limit(limit)
					.offset(offset),
				db
					.select({ count: sql<number>`count(*)::int` })
					.from(caClientForeignLots)
					.where(where),
			]),
		);

		return {
			items: rows.map(toLotDto),
			pagination: {
				page,
				limit,
				total: countResult[0]?.count ?? 0,
			},
		};
	}

	/**
	 * Creates a foreign/unlisted equity lot after checking PAN-type lot eligibility.
	 *
	 * Purpose: Persist acquisition cost basis, Rule 115 FX rate, and India LT date.
	 * Inputs: actor, owner, input, optional header idempotency key.
	 * Outputs: `{ lot: ForeignLotDTO, idempotentReplay: boolean }`.
	 * Edge cases: Rejects disallowed asset classes (e.g., RSU for Company/HUF); encrypts account no.
	 */
	async createLot(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		input: CreateForeignLotInput,
		headerIdempotencyKey?: string,
	) {
		const start = Date.now();
		const resolved = await this.resolveOwner(actor, owner);
		assertLotTypeAllowed(resolved.profile, input.assetClass);

		const idempotencyKey = input.idempotencyKey || headerIdempotencyKey || null;
		if (idempotencyKey) {
			const [existing] = await withDbRetry(() =>
				db
					.select()
					.from(caClientForeignLots)
					.where(
						and(
							eq(caClientForeignLots.caPartnerId, resolved.caPartnerId),
							eq(caClientForeignLots.idempotencyKey, idempotencyKey),
						),
					)
					.limit(1),
			);
			if (existing) {
				return { lot: toLotDto(existing), idempotentReplay: true };
			}
		}

		let ltDateEval;
		try {
			ltDateEval = computeIndiaLongTermDate(
				input.assetClass,
				input.acquisitionDate,
			);
		} catch (err) {
			mapEngineError(err);
		}

		const acquisitionCostInr =
			input.acquisitionCostInr ??
			Math.round(
				(input.qtyAcquired *
					input.acquisitionFmvPerShareFx *
					input.acquisitionFxRate +
					Number.EPSILON) *
					100,
			) / 100;

		const encryptedAccount = input.custodianAccount
			? await PANConsentService.encryptPAN(input.custodianAccount)
			: null;
		const maskedAccount = maskAccountNumber(input.custodianAccount);

		const [created] = await withDbRetry(() =>
			db
				.insert(caClientForeignLots)
				.values({
					caPartnerId: resolved.caPartnerId,
					ownerTrack: resolved.ownerTrack,
					panEntityCode: resolved.panEntityCode,
					individualClientId: resolved.individualClientId,
					companyEntityId: resolved.companyEntityId,
					assetClass: input.assetClass,
					symbol: input.symbol.toUpperCase(),
					issuerName: input.issuerName,
					countryIso: input.countryIso.toUpperCase(),
					custodianName: input.custodianName,
					custodianAccountEncrypted: encryptedAccount,
					custodianAccountMasked: maskedAccount,
					grantId: input.grantId ?? null,
					lotRef: input.lotRef ?? null,
					qtyAcquired: String(input.qtyAcquired),
					qtyOpen: String(input.qtyAcquired),
					acquisitionDate: input.acquisitionDate,
					acquisitionFmvPerShareFx: String(input.acquisitionFmvPerShareFx),
					currency: input.currency.toUpperCase(),
					acquisitionFxRate: String(input.acquisitionFxRate),
					acquisitionCostInr: String(acquisitionCostInr),
					perquisiteTaxedInr: String(input.perquisiteTaxedInr),
					perquisiteFy: input.perquisiteFy ?? null,
					indiaLongTermDate: ltDateEval.result,
					status: "OPEN",
					sourceWorkingPaperId: input.sourceWorkingPaperId ?? null,
					notes: input.notes ?? null,
					idempotencyKey,
					engineVersion: CA_CF_ENGINE_VERSION,
					source: "api",
				})
				.returning(),
		);

		logger.info("CA_TAX_MEMORY_LOT_CREATED", {
			event: "CA_TAX_MEMORY_LOT_CREATED",
			user_id: actor.userId,
			latency_ms: Date.now() - start,
			status: "success",
		});
		return { lot: toLotDto(created), idempotentReplay: false };
	}

	/**
	 * Updates mutable metadata on an existing lot owned by the caller.
	 *
	 * Purpose: Attach working paper links, Form 12BA perquisite FY, or notes.
	 * Inputs: actor, owner, lotId, patch.
	 * Outputs: Updated `ForeignLotDTO`.
	 * Edge cases: Throws 404 when lot does not belong to the resolved owner.
	 */
	async updateLot(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		lotId: string,
		patch: UpdateForeignLotInput,
	) {
		const resolved = await this.resolveOwner(actor, owner);
		const [updated] = await withDbRetry(() =>
			db
				.update(caClientForeignLots)
				.set({
					...(patch.lotRef !== undefined ? { lotRef: patch.lotRef } : {}),
					...(patch.grantId !== undefined ? { grantId: patch.grantId } : {}),
					...(patch.perquisiteTaxedInr !== undefined
						? { perquisiteTaxedInr: String(patch.perquisiteTaxedInr) }
						: {}),
					...(patch.perquisiteFy !== undefined
						? { perquisiteFy: patch.perquisiteFy }
						: {}),
					...(patch.sourceWorkingPaperId !== undefined
						? { sourceWorkingPaperId: patch.sourceWorkingPaperId }
						: {}),
					...(patch.notes !== undefined ? { notes: patch.notes } : {}),
					updatedAt: new Date(),
				})
				.where(
					and(
						eq(caClientForeignLots.id, lotId),
						ownerWhereClause(caClientForeignLots, resolved),
					),
				)
				.returning(),
		);
		if (!updated) {
			throw new CATaxCarryForwardError(
				404,
				"LOT_NOT_FOUND",
				"Foreign/unlisted lot not found for this client.",
				false,
			);
		}
		return toLotDto(updated);
	}

	/**
	 * Lists recorded disposals for a specific lot owned by the caller.
	 *
	 * Purpose: Provide audit history of partial/full sales against a lot.
	 * Inputs: actor, owner, lotId, page, limit.
	 * Outputs: Paginated disposal records.
	 * Edge cases: Throws 404 when parent lot is missing or unauthorized.
	 */
	async listDisposals(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		lotId: string,
		page = 1,
		limit = 20,
	) {
		const resolved = await this.resolveOwner(actor, owner);
		const [lot] = await withDbRetry(() =>
			db
				.select({ id: caClientForeignLots.id })
				.from(caClientForeignLots)
				.where(
					and(
						eq(caClientForeignLots.id, lotId),
						ownerWhereClause(caClientForeignLots, resolved),
					),
				)
				.limit(1),
		);
		if (!lot) {
			throw new CATaxCarryForwardError(
				404,
				"LOT_NOT_FOUND",
				"Foreign/unlisted lot not found for this client.",
				false,
			);
		}
		const offset = (page - 1) * limit;
		const [rows, countResult] = await withDbRetry(() =>
			Promise.all([
				db
					.select()
					.from(caClientForeignLotDisposals)
					.where(eq(caClientForeignLotDisposals.lotId, lotId))
					.orderBy(desc(caClientForeignLotDisposals.saleDate))
					.limit(limit)
					.offset(offset),
				db
					.select({ count: sql<number>`count(*)::int` })
					.from(caClientForeignLotDisposals)
					.where(eq(caClientForeignLotDisposals.lotId, lotId)),
			]),
		);
		return {
			items: rows,
			pagination: { page, limit, total: countResult[0]?.count ?? 0 },
		};
	}

	/**
	 * Records a disposal against a lot atomically, computing Indian ST/LT term and INR gain.
	 *
	 * Purpose: Decrement `qtyOpen`, update lot status, and store full explainability.
	 * Inputs: actor, owner, lotId, disposal input, optional idempotency key.
	 * Outputs: `{ disposal, lot: ForeignLotDTO, idempotentReplay }`.
	 * Edge cases: Rejects over-selling (`qty > qtyOpen`) and idempotently replays duplicates.
	 */
	async recordDisposal(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		lotId: string,
		input: CreateLotDisposalInput,
		headerIdempotencyKey?: string,
	) {
		const start = Date.now();
		const resolved = await this.resolveOwner(actor, owner);
		const idempotencyKey = input.idempotencyKey || headerIdempotencyKey || null;

		const outcome = await withDbRetry(() =>
			db.transaction(async (tx) => {
				const [lot] = await tx
					.select()
					.from(caClientForeignLots)
					.where(
						and(
							eq(caClientForeignLots.id, lotId),
							ownerWhereClause(caClientForeignLots, resolved),
						),
					)
					.limit(1);

				if (!lot) {
					throw new CATaxCarryForwardError(
						404,
						"LOT_NOT_FOUND",
						"Foreign/unlisted lot not found for this client.",
						false,
					);
				}

				if (idempotencyKey) {
					const [existing] = await tx
						.select()
						.from(caClientForeignLotDisposals)
						.where(
							and(
								eq(caClientForeignLotDisposals.lotId, lotId),
								eq(caClientForeignLotDisposals.idempotencyKey, idempotencyKey),
							),
						)
						.limit(1);
					if (existing) {
						return {
							disposal: existing,
							lot: toLotDto(lot),
							idempotentReplay: true,
						};
					}
				}

				const qtyOpen = Number(lot.qtyOpen);
				if (input.qty > qtyOpen + 1e-9) {
					throw new CATaxCarryForwardError(
						400,
						"DISPOSAL_EXCEEDS_OPEN_QTY",
						`Disposal qty (${input.qty}) exceeds open qty (${qtyOpen}).`,
						false,
					);
				}

				let calc;
				try {
					calc = computeDisposalInr(
						{
							assetClass: lot.assetClass,
							acquisitionDate: String(lot.acquisitionDate),
							indiaLongTermDate: String(lot.indiaLongTermDate),
							qtyAcquired: Number(lot.qtyAcquired),
							acquisitionCostInr: Number(lot.acquisitionCostInr),
							acquisitionFmvPerShareFx: Number(lot.acquisitionFmvPerShareFx),
							acquisitionFxRate: Number(lot.acquisitionFxRate),
						},
						{
							saleDate: input.saleDate,
							qty: input.qty,
							proceedsFx: input.proceedsFx,
						},
						input.rule115FxRate,
					);
				} catch (err) {
					mapEngineError(err);
				}

				const newQtyOpen = Math.max(0, qtyOpen - input.qty);
				const newStatus = nextLotStatus(Number(lot.qtyAcquired), newQtyOpen);

				const [disposal] = await tx
					.insert(caClientForeignLotDisposals)
					.values({
						lotId,
						saleDate: input.saleDate,
						qty: String(input.qty),
						proceedsFx: String(input.proceedsFx),
						rule115FxRate: String(input.rule115FxRate),
						proceedsInr: String(calc.result.proceedsInr),
						costInr: String(calc.result.costInr),
						gainInr: String(calc.result.gainInr),
						indiaTerm: calc.result.indiaTerm,
						taxYear: calc.result.taxYear,
						reportedCaseId: input.reportedCaseId ?? null,
						ackNo: input.ackNo ?? null,
						explainabilityJsonb: {
							engine_version: calc.engine_version,
							calculation_timestamp: calc.calculation_timestamp,
							formula: calc.formula,
							steps: calc.steps,
							rule115RateDate: calc.result.rule115RateDate,
							equityComponentInr: calc.result.equityComponentInr,
							fxComponentInr: calc.result.fxComponentInr,
						},
						idempotencyKey,
						engineVersion: CA_CF_ENGINE_VERSION,
						source: "api",
					})
					.returning();

				const [updatedLot] = await tx
					.update(caClientForeignLots)
					.set({
						qtyOpen: String(newQtyOpen),
						status: newStatus,
						updatedAt: new Date(),
					})
					.where(eq(caClientForeignLots.id, lotId))
					.returning();

				return {
					disposal,
					lot: toLotDto(updatedLot),
					idempotentReplay: false,
				};
			}),
		);

		logger.info("CA_TAX_MEMORY_DISPOSAL_RECORDED", {
			event: "CA_TAX_MEMORY_DISPOSAL_RECORDED",
			user_id: actor.userId,
			latency_ms: Date.now() - start,
			status: "success",
		});
		return outcome;
	}

	/**
	 * Lists Schedule FA snapshots for an owner with pagination.
	 *
	 * Purpose: Retrieve historical calendar-year Schedule FA filings/drafts.
	 * Inputs: actor, owner, page, limit.
	 * Outputs: Paginated snapshots.
	 * Edge cases: Scoped strictly to resolved owner and partner.
	 */
	async listScheduleFaSnapshots(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		page = 1,
		limit = 20,
	) {
		const resolved = await this.resolveOwner(actor, owner);
		const where = ownerWhereClause(caClientScheduleFaSnapshots, resolved);
		const offset = (page - 1) * limit;

		const [rows, countResult] = await withDbRetry(() =>
			Promise.all([
				db
					.select()
					.from(caClientScheduleFaSnapshots)
					.where(where)
					.orderBy(desc(caClientScheduleFaSnapshots.calendarYear))
					.limit(limit)
					.offset(offset),
				db
					.select({ count: sql<number>`count(*)::int` })
					.from(caClientScheduleFaSnapshots)
					.where(where),
			]),
		);

		return {
			items: rows as CaClientScheduleFaSnapshot[],
			pagination: { page, limit, total: countResult[0]?.count ?? 0 },
		};
	}

	/**
	 * Saves a Schedule FA snapshot for a calendar/assessment year.
	 *
	 * Purpose: Freeze Schedule FA A1/A2/A3 rows for future year rollover diffs.
	 * Inputs: actor, owner, input, optional idempotency key.
	 * Outputs: `{ snapshot, idempotentReplay }`.
	 * Edge cases: Rejects duplicate idempotency key cleanly by replaying stored snapshot.
	 */
	async createScheduleFaSnapshot(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		input: CreateScheduleFaSnapshotInput,
		headerIdempotencyKey?: string,
	) {
		const resolved = await this.resolveOwner(actor, owner);
		const idempotencyKey = input.idempotencyKey || headerIdempotencyKey || null;

		if (idempotencyKey) {
			const [existing] = await withDbRetry(() =>
				db
					.select()
					.from(caClientScheduleFaSnapshots)
					.where(
						and(
							eq(caClientScheduleFaSnapshots.caPartnerId, resolved.caPartnerId),
							eq(caClientScheduleFaSnapshots.idempotencyKey, idempotencyKey),
						),
					)
					.limit(1),
			);
			if (existing) {
				return { snapshot: existing, idempotentReplay: true };
			}
		}

		const [created] = await withDbRetry(() =>
			db
				.insert(caClientScheduleFaSnapshots)
				.values({
					caPartnerId: resolved.caPartnerId,
					ownerTrack: resolved.ownerTrack,
					panEntityCode: resolved.panEntityCode,
					individualClientId: resolved.individualClientId,
					companyEntityId: resolved.companyEntityId,
					calendarYear: input.calendarYear,
					assessmentYear: input.assessmentYear,
					rowsJsonb: input.rowsJsonb,
					totalsJsonb: input.totalsJsonb,
					ackNo: input.ackNo ?? null,
					filedAt: input.filedAt ? new Date(input.filedAt) : null,
					sourceWorkingPaperId: input.sourceWorkingPaperId ?? null,
					idempotencyKey,
					engineVersion: CA_CF_ENGINE_VERSION,
					source: "api",
				})
				.returning(),
		);

		return { snapshot: created, idempotentReplay: false };
	}

	/**
	 * Lists carry-forward items for an owner with optional filters and pagination.
	 *
	 * Purpose: Display cross-year obligations, losses, MAT credits, and deadlines.
	 * Inputs: actor, owner, filters (`status`, `category`, `targetTaxYear`), page, limit.
	 * Outputs: Paginated `CaClientCarryForwardItem` rows.
	 * Edge cases: Scoped strictly to resolved owner and partner.
	 */
	async listCarryForwardItems(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		filters: {
			status?: CarryForwardItemStatus;
			category?: CarryForwardItemCategory;
			targetTaxYear?: string;
		} = {},
		page = 1,
		limit = 20,
	) {
		const resolved = await this.resolveOwner(actor, owner);
		const conditions = [ownerWhereClause(caClientCarryForwardItems, resolved)];
		if (filters.status) {
			conditions.push(eq(caClientCarryForwardItems.status, filters.status));
		}
		if (filters.category) {
			conditions.push(eq(caClientCarryForwardItems.category, filters.category));
		}
		if (filters.targetTaxYear) {
			conditions.push(
				eq(caClientCarryForwardItems.targetTaxYear, filters.targetTaxYear),
			);
		}
		const where = and(...conditions);
		const offset = (page - 1) * limit;

		const [rows, countResult] = await withDbRetry(() =>
			Promise.all([
				db
					.select()
					.from(caClientCarryForwardItems)
					.where(where)
					.orderBy(desc(caClientCarryForwardItems.createdAt))
					.limit(limit)
					.offset(offset),
				db
					.select({ count: sql<number>`count(*)::int` })
					.from(caClientCarryForwardItems)
					.where(where),
			]),
		);

		return {
			items: rows as CaClientCarryForwardItem[],
			pagination: { page, limit, total: countResult[0]?.count ?? 0 },
		};
	}

	/**
	 * Creates a carry-forward item after verifying category eligibility for the PAN type.
	 *
	 * Purpose: Persist cross-year reminders/losses/credits for the next filing cycle.
	 * Inputs: actor, owner, input, optional header idempotency key.
	 * Outputs: `{ item, idempotentReplay }`.
	 * Edge cases: Rejects disallowed categories (e.g., `MAT_CREDIT` for Individual `P`).
	 */
	async createCarryForwardItem(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		input: CreateCarryForwardItemInput,
		headerIdempotencyKey?: string,
	) {
		const start = Date.now();
		const resolved = await this.resolveOwner(actor, owner);
		assertItemCategoryAllowed(resolved.profile, input.category);

		const idempotencyKey = input.idempotencyKey || headerIdempotencyKey || null;
		if (idempotencyKey) {
			const [existing] = await withDbRetry(() =>
				db
					.select()
					.from(caClientCarryForwardItems)
					.where(
						and(
							eq(caClientCarryForwardItems.caPartnerId, resolved.caPartnerId),
							eq(caClientCarryForwardItems.idempotencyKey, idempotencyKey),
						),
					)
					.limit(1),
			);
			if (existing) {
				return { item: existing, idempotentReplay: true };
			}
		}

		const [created] = await withDbRetry(() =>
			db
				.insert(caClientCarryForwardItems)
				.values({
					caPartnerId: resolved.caPartnerId,
					ownerTrack: resolved.ownerTrack,
					panEntityCode: resolved.panEntityCode,
					individualClientId: resolved.individualClientId,
					companyEntityId: resolved.companyEntityId,
					originTaxYear: input.originTaxYear,
					targetTaxYear: input.targetTaxYear,
					category: input.category,
					title: input.title,
					description: input.description ?? null,
					amountInr:
						input.amountInr !== undefined ? String(input.amountInr) : null,
					dueDate: input.dueDate ?? null,
					reminderOffsetsDays: input.reminderOffsetsDays,
					status: "OPEN",
					priority: input.priority,
					resolvedCaseId: input.resolvedCaseId ?? null,
					sourceWorkingPaperId: input.sourceWorkingPaperId ?? null,
					payloadJsonb: input.payloadJsonb,
					idempotencyKey,
					engineVersion: CA_CF_ENGINE_VERSION,
					source: "api",
				})
				.returning(),
		);

		logger.info("CA_TAX_MEMORY_ITEM_CREATED", {
			event: "CA_TAX_MEMORY_ITEM_CREATED",
			user_id: actor.userId,
			latency_ms: Date.now() - start,
			status: "success",
		});
		return { item: created, idempotentReplay: false };
	}

	/**
	 * Updates status/details of a carry-forward item owned by the caller.
	 *
	 * Purpose: Mark obligations DONE/WAIVED or adjust amounts/due dates.
	 * Inputs: actor, owner, itemId, patch.
	 * Outputs: Updated `CaClientCarryForwardItem`.
	 * Edge cases: Throws 404 if item does not belong to resolved owner.
	 */
	async updateCarryForwardItem(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		itemId: string,
		patch: UpdateCarryForwardItemInput,
	) {
		const resolved = await this.resolveOwner(actor, owner);
		const [updated] = await withDbRetry(() =>
			db
				.update(caClientCarryForwardItems)
				.set({
					...(patch.title !== undefined ? { title: patch.title } : {}),
					...(patch.description !== undefined
						? { description: patch.description }
						: {}),
					...(patch.amountInr !== undefined
						? {
								amountInr:
									patch.amountInr === null ? null : String(patch.amountInr),
							}
						: {}),
					...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
					...(patch.status !== undefined ? { status: patch.status } : {}),
					...(patch.priority !== undefined ? { priority: patch.priority } : {}),
					...(patch.resolvedCaseId !== undefined
						? { resolvedCaseId: patch.resolvedCaseId }
						: {}),
					...(patch.payloadJsonb !== undefined
						? { payloadJsonb: patch.payloadJsonb }
						: {}),
					updatedAt: new Date(),
				})
				.where(
					and(
						eq(caClientCarryForwardItems.id, itemId),
						ownerWhereClause(caClientCarryForwardItems, resolved),
					),
				)
				.returning(),
		);
		if (!updated) {
			throw new CATaxCarryForwardError(
				404,
				"CARRY_FORWARD_ITEM_NOT_FOUND",
				"Carry-forward item not found for this client.",
				false,
			);
		}
		return updated;
	}
}

export const caTaxCarryForwardService = new CATaxCarryForwardService();
export type { CaClientForeignLotDisposal };
