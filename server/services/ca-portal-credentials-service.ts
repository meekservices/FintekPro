import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import {
	caClientPortalCredentials,
	caCompanyEntities,
	caIndividualClients,
	type CaClientPortalCredential,
	type PortalAccessMode,
	type PortalCredentialType,
	type TaxMemoryOwnerTrack,
} from "@shared/schema";
import type { TaxMemoryOwnerInput } from "@shared/ca-tax-carry-forward-validation";
import type { UpsertPortalCredentialInput } from "@shared/ca-portal-credentials-validation";
import {
	CA_CRED_VAULT_ENGINE_VERSION,
	PortalVaultEngineError,
	allowedPortalsForTrack,
	decryptVaultSecret,
	deriveAisPdfPassword,
	encryptVaultSecret,
	maskPortalUsername,
} from "../core/ca-portal-credential-vault-engine";
import {
	caTaxCarryForwardService,
	CATaxCarryForwardError,
	type ResolvedTaxMemoryOwner,
	type TaxMemoryActor,
} from "./ca-tax-carry-forward-service";
import { PANConsentService } from "./pan-consent-service";
import { caAssuranceService } from "./ca-assurance-service";
import { logger } from "../logger";

/**
 * Structured domain error for CA Portal Credential Vault operations.
 */
export class CAPortalCredentialError extends Error {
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
		this.name = "CAPortalCredentialError";
		this.statusCode = statusCode;
		this.errorCode = errorCode;
		this.retryable = retryable;
		this.details = details;
	}
}

export interface PortalCredentialDTO {
	id: string;
	caPartnerId: string;
	ownerTrack: TaxMemoryOwnerTrack;
	panEntityCode: string;
	individualClientId: string | null;
	companyEntityId: string | null;
	portalType: PortalCredentialType;
	accessMode: PortalAccessMode;
	usernameMasked: string | null;
	hasPassword: boolean;
	clientConsentConfirmed: boolean;
	consentConfirmedAt: string | null;
	lastRotatedAt: string | null;
	expiresAt: string | null;
	notes: string | null;
	engineVersion: string;
	createdAt: string;
	updatedAt: string;
}

/**
 * Projects a database credential row into a safe DTO with ZERO encrypted blobs
 * or plaintext secrets.
 *
 * Purpose: Enforce zero-trust output projection on all list/upsert responses.
 * Inputs: row - `CaClientPortalCredential` record.
 * Outputs: Safe `PortalCredentialDTO`.
 * Edge cases: Strips both `usernameEncrypted` and `passwordEncrypted`.
 */
export function toCredentialDto(
	row: CaClientPortalCredential,
): PortalCredentialDTO {
	return {
		id: row.id,
		caPartnerId: row.caPartnerId,
		ownerTrack: row.ownerTrack,
		panEntityCode: row.panEntityCode,
		individualClientId: row.individualClientId,
		companyEntityId: row.companyEntityId,
		portalType: row.portalType,
		accessMode: row.accessMode,
		usernameMasked: row.usernameMasked,
		hasPassword: row.hasPassword,
		clientConsentConfirmed: row.clientConsentConfirmed,
		consentConfirmedAt: row.consentConfirmedAt
			? row.consentConfirmedAt.toISOString()
			: null,
		lastRotatedAt: row.lastRotatedAt ? row.lastRotatedAt.toISOString() : null,
		expiresAt: row.expiresAt ? String(row.expiresAt) : null,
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
				error instanceof CAPortalCredentialError ||
				error instanceof CATaxCarryForwardError ||
				error instanceof PortalVaultEngineError ||
				!isTransientDbError(error) ||
				attempt === maxAttempts
			) {
				throw error;
			}
			await new Promise((resolve) =>
				setTimeout(resolve, 100 * 2 ** (attempt - 1)),
			);
		}
	}
	throw lastError;
}

function ownerWhereClause(resolved: ResolvedTaxMemoryOwner) {
	if (resolved.individualClientId) {
		return and(
			eq(caClientPortalCredentials.caPartnerId, resolved.caPartnerId),
			eq(
				caClientPortalCredentials.individualClientId,
				resolved.individualClientId,
			),
		);
	}
	return and(
		eq(caClientPortalCredentials.caPartnerId, resolved.caPartnerId),
		eq(caClientPortalCredentials.companyEntityId, resolved.companyEntityId!),
	);
}

async function safeAppendWormEvent(
	caPartnerId: string,
	payload: Parameters<typeof caAssuranceService.appendWormAuditEvent>[1],
): Promise<void> {
	try {
		await caAssuranceService.appendWormAuditEvent(caPartnerId, payload);
	} catch (err) {
		logger.warn("CA_VAULT_WORM_AUDIT_NONFATAL", {
			event: "CA_VAULT_WORM_AUDIT_NONFATAL",
			user_id: payload.actorUserId || "system",
			status: "warning",
			error: err instanceof Error ? err.message : String(err),
		});
	}
}

/**
 * Service managing the Audited Encrypted CA Portal Credential Vault and
 * On-Demand AIS / ITR-V PDF Password Derivation.
 */
export class CAPortalCredentialsService {
	private async resolveDecryptedPanAndDob(
		resolved: ResolvedTaxMemoryOwner,
	): Promise<{ rawPan: string; dateOfBirth: string | null }> {
		if (resolved.individualClientId) {
			const [ind] = await withDbRetry(() =>
				db
					.select({
						encryptedPan: caIndividualClients.encryptedPan,
						dateOfBirth: caIndividualClients.dateOfBirth,
					})
					.from(caIndividualClients)
					.where(eq(caIndividualClients.id, resolved.individualClientId!))
					.limit(1),
			);
			if (!ind) {
				throw new CAPortalCredentialError(
					404,
					"OWNER_NOT_FOUND",
					"Individual client not found.",
					false,
				);
			}
			const rawPan = await PANConsentService.decryptPAN(ind.encryptedPan);
			return { rawPan, dateOfBirth: ind.dateOfBirth };
		}

		const [co] = await withDbRetry(() =>
			db
				.select({
					encryptedPan: caCompanyEntities.encryptedPan,
					pan: caCompanyEntities.pan,
				})
				.from(caCompanyEntities)
				.where(eq(caCompanyEntities.id, resolved.companyEntityId!))
				.limit(1),
		);
		if (!co) {
			throw new CAPortalCredentialError(
				404,
				"OWNER_NOT_FOUND",
				"Company entity not found.",
				false,
			);
		}
		const rawPan = co.encryptedPan
			? await PANConsentService.decryptPAN(co.encryptedPan)
			: co.pan;
		return { rawPan, dateOfBirth: null };
	}

	/**
	 * Lists safe masked portal credential metadata for an owner, along with
	 * PAN-track-appropriate portals and AIS PDF password eligibility.
	 *
	 * Purpose: Render the Vault table without ever exposing encrypted or raw secrets.
	 * Inputs: actor, owner, page, limit.
	 * Outputs: Safe DTO items, pagination, allowedPortals, canDeriveAisPassword, owner summary.
	 * Edge cases: Propagates 404/409 from `resolveOwner`.
	 */
	async listCredentials(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		page = 1,
		limit = 20,
	) {
		const resolved = await caTaxCarryForwardService.resolveOwner(actor, owner);
		const where = ownerWhereClause(resolved);
		const offset = (page - 1) * limit;

		let canDeriveAisPassword = false;
		if (resolved.individualClientId) {
			const [ind] = await withDbRetry(() =>
				db
					.select({ dateOfBirth: caIndividualClients.dateOfBirth })
					.from(caIndividualClients)
					.where(eq(caIndividualClients.id, resolved.individualClientId!))
					.limit(1),
			);
			canDeriveAisPassword = Boolean(ind?.dateOfBirth?.trim());
		}

		const [rows, countResult] = await withDbRetry(() =>
			Promise.all([
				db
					.select()
					.from(caClientPortalCredentials)
					.where(where)
					.orderBy(desc(caClientPortalCredentials.updatedAt))
					.limit(limit)
					.offset(offset),
				db
					.select({ count: sql<number>`count(*)::int` })
					.from(caClientPortalCredentials)
					.where(where),
			]),
		);

		return {
			owner: {
				displayName: resolved.displayName,
				maskedPan: resolved.maskedPan,
				ownerTrack: resolved.ownerTrack,
				panEntityCode: resolved.panEntityCode,
				entityLabel: resolved.profile.entityLabel,
			},
			allowedPortals: allowedPortalsForTrack(resolved.ownerTrack),
			canDeriveAisPassword,
			items: rows.map(toCredentialDto),
			pagination: {
				page,
				limit,
				total: countResult[0]?.count ?? 0,
			},
		};
	}

	/**
	 * Creates or updates a portal credential entry with case-preserving AES-256-GCM
	 * encryption, auto-defaulting `ITD_EFILING` username to uppercase PAN when omitted,
	 * and logging an immutable WORM audit event.
	 *
	 * Purpose: Store delegation mode or client-consented encrypted portal credentials.
	 * Inputs: actor, owner, validated input, optional idempotency key, clientIp.
	 * Outputs: `{ credential: PortalCredentialDTO, idempotentReplay: boolean }`.
	 * Edge cases: Rejects portals disallowed for the PAN track; preserves existing password on metadata-only update.
	 */
	async upsertCredential(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		input: UpsertPortalCredentialInput,
		headerIdempotencyKey?: string,
		clientIp?: string,
	) {
		const start = Date.now();
		const resolved = await caTaxCarryForwardService.resolveOwner(actor, owner);
		const allowed = allowedPortalsForTrack(resolved.ownerTrack);
		if (!allowed.includes(input.portalType)) {
			throw new CAPortalCredentialError(
				400,
				"PORTAL_NOT_ALLOWED_FOR_PAN_TRACK",
				`Portal '${input.portalType}' is not applicable for ${resolved.profile.entityLabel} (${resolved.ownerTrack}).`,
				false,
				{ allowedPortals: allowed },
			);
		}

		const idempotencyKey = input.idempotencyKey || headerIdempotencyKey || null;
		if (idempotencyKey) {
			const [idempHit] = await withDbRetry(() =>
				db
					.select()
					.from(caClientPortalCredentials)
					.where(
						and(
							eq(caClientPortalCredentials.caPartnerId, resolved.caPartnerId),
							eq(caClientPortalCredentials.idempotencyKey, idempotencyKey),
						),
					)
					.limit(1),
			);
			if (idempHit) {
				return { credential: toCredentialDto(idempHit), idempotentReplay: true };
			}
		}

		let rawUsername = (input.username || "").trim();
		if (!rawUsername && input.portalType === "ITD_EFILING") {
			const { rawPan } = await this.resolveDecryptedPanAndDob(resolved);
			rawUsername = rawPan.toUpperCase();
		} else if (rawUsername && input.portalType === "ITD_EFILING") {
			rawUsername = rawUsername.toUpperCase();
		}

		const usernameEncrypted = rawUsername
			? encryptVaultSecret(rawUsername)
			: null;
		const usernameMasked = maskPortalUsername(input.portalType, rawUsername);

		const newPasswordProvided =
			typeof input.password === "string" && input.password.length > 0;
		const passwordEncrypted = newPasswordProvided
			? encryptVaultSecret(input.password!)
			: null;

		const [existing] = await withDbRetry(() =>
			db
				.select()
				.from(caClientPortalCredentials)
				.where(
					and(
						ownerWhereClause(resolved),
						eq(caClientPortalCredentials.portalType, input.portalType),
					),
				)
				.limit(1),
		);

		const now = new Date();
		let saved: CaClientPortalCredential;

		if (existing) {
			const clearPassword =
				input.accessMode !== "VAULT_CREDENTIAL" && !newPasswordProvided;
			const finalPasswordEncrypted = newPasswordProvided
				? passwordEncrypted
				: clearPassword
					? null
					: existing.passwordEncrypted;
			const finalHasPassword = Boolean(finalPasswordEncrypted);

			const [updated] = await withDbRetry(() =>
				db
					.update(caClientPortalCredentials)
					.set({
						accessMode: input.accessMode,
						usernameEncrypted: usernameEncrypted ?? existing.usernameEncrypted,
						usernameMasked: usernameMasked ?? existing.usernameMasked,
						passwordEncrypted: finalPasswordEncrypted,
						hasPassword: finalHasPassword,
						clientConsentConfirmed:
							input.clientConsentConfirmed || existing.clientConsentConfirmed,
						consentConfirmedAt: input.clientConsentConfirmed
							? existing.consentConfirmedAt || now
							: existing.consentConfirmedAt,
						lastRotatedAt: newPasswordProvided ? now : existing.lastRotatedAt,
						expiresAt:
							input.expiresAt !== undefined
								? input.expiresAt
								: existing.expiresAt,
						notes: input.notes !== undefined ? input.notes : existing.notes,
						idempotencyKey: idempotencyKey ?? existing.idempotencyKey,
						updatedAt: now,
					})
					.where(eq(caClientPortalCredentials.id, existing.id))
					.returning(),
			);
			saved = updated;
		} else {
			const [created] = await withDbRetry(() =>
				db
					.insert(caClientPortalCredentials)
					.values({
						caPartnerId: resolved.caPartnerId,
						ownerTrack: resolved.ownerTrack,
						panEntityCode: resolved.panEntityCode,
						individualClientId: resolved.individualClientId,
						companyEntityId: resolved.companyEntityId,
						portalType: input.portalType,
						accessMode: input.accessMode,
						usernameEncrypted,
						usernameMasked,
						passwordEncrypted,
						hasPassword: Boolean(passwordEncrypted),
						clientConsentConfirmed: input.clientConsentConfirmed,
						consentConfirmedAt: input.clientConsentConfirmed ? now : null,
						lastRotatedAt: passwordEncrypted ? now : null,
						expiresAt: input.expiresAt ?? null,
						notes: input.notes ?? null,
						idempotencyKey,
						engineVersion: CA_CRED_VAULT_ENGINE_VERSION,
						source: "api",
					})
					.returning(),
			);
			saved = created;
		}

		await safeAppendWormEvent(resolved.caPartnerId, {
			actorUserId: actor.userId,
			eventType: "PORTAL_CREDENTIAL_STORED",
			entityType: "CA_PORTAL_CREDENTIAL",
			entityId: saved.id,
			inputContext: {
				portalType: saved.portalType,
				accessMode: saved.accessMode,
				ownerTrack: resolved.ownerTrack,
				maskedPan: resolved.maskedPan,
				usernameMasked: saved.usernameMasked,
				hasPassword: saved.hasPassword,
				clientConsentConfirmed: saved.clientConsentConfirmed,
				clientIp: clientIp || "unknown",
			},
			outputSummary: `Stored ${saved.portalType} (${saved.accessMode}) credential metadata for ${resolved.maskedPan}.`,
			modelVersion: CA_CRED_VAULT_ENGINE_VERSION,
		});

		logger.info("CA_PORTAL_CREDENTIAL_STORED", {
			event: "CA_PORTAL_CREDENTIAL_STORED",
			user_id: actor.userId,
			latency_ms: Date.now() - start,
			status: "success",
		});

		return { credential: toCredentialDto(saved), idempotentReplay: false };
	}

	/**
	 * Decrypts a stored portal credential on demand and records an immutable WORM
	 * audit event documenting who revealed it, why, and from which IP.
	 *
	 * Purpose: Provide audited KDK/Winman-style credential access with 15s UI auto-mask.
	 * Inputs: actor, owner, credentialId, reason, clientIp.
	 * Outputs: Decrypted username & password + `autoMaskSeconds: 15` + `audited: true`.
	 * Edge cases: Throws 404 when not owned; never logs plaintext password.
	 */
	async revealCredential(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		credentialId: string,
		reason: string,
		clientIp?: string,
	) {
		const start = Date.now();
		const resolved = await caTaxCarryForwardService.resolveOwner(actor, owner);

		const [row] = await withDbRetry(() =>
			db
				.select()
				.from(caClientPortalCredentials)
				.where(
					and(
						eq(caClientPortalCredentials.id, credentialId),
						ownerWhereClause(resolved),
					),
				)
				.limit(1),
		);
		if (!row) {
			throw new CAPortalCredentialError(
				404,
				"PORTAL_CREDENTIAL_NOT_FOUND",
				"Portal credential entry not found or access denied.",
				false,
			);
		}

		const username = row.usernameEncrypted
			? decryptVaultSecret(row.usernameEncrypted)
			: null;
		const password = row.passwordEncrypted
			? decryptVaultSecret(row.passwordEncrypted)
			: null;

		await safeAppendWormEvent(resolved.caPartnerId, {
			actorUserId: actor.userId,
			eventType: "PORTAL_CREDENTIAL_REVEALED",
			entityType: "CA_PORTAL_CREDENTIAL",
			entityId: row.id,
			inputContext: {
				portalType: row.portalType,
				accessMode: row.accessMode,
				maskedPan: resolved.maskedPan,
				usernameMasked: row.usernameMasked,
				reason,
				clientIp: clientIp || "unknown",
			},
			outputSummary: `Revealed ${row.portalType} vault credential for ${resolved.maskedPan} (reason: ${reason}).`,
			modelVersion: CA_CRED_VAULT_ENGINE_VERSION,
		});

		logger.info("CA_PORTAL_CREDENTIAL_REVEALED", {
			event: "CA_PORTAL_CREDENTIAL_REVEALED",
			user_id: actor.userId,
			latency_ms: Date.now() - start,
			status: "success",
		});

		return {
			id: row.id,
			portalType: row.portalType,
			accessMode: row.accessMode,
			username,
			password,
			autoMaskSeconds: 15,
			audited: true,
		};
	}

	/**
	 * Derives the standard ITD AIS / ITR-V PDF open password (`lowercase(PAN) + DDMMYYYY`)
	 * in memory for an Individual/HUF client and logs an immutable WORM audit event.
	 *
	 * Purpose: Eliminate manual password construction when opening AIS/TIS/ITR-V PDFs.
	 * Inputs: actor, owner, reason, clientIp.
	 * Outputs: Derived PDF password + `formatRule` + `autoMaskSeconds: 15` + `audited: true`.
	 * Edge cases: Rejects Non-Individual owners or clients missing `dateOfBirth`.
	 */
	async deriveAndRevealAisPassword(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		reason: string,
		clientIp?: string,
	) {
		const start = Date.now();
		const resolved = await caTaxCarryForwardService.resolveOwner(actor, owner);
		if (!resolved.individualClientId) {
			throw new CAPortalCredentialError(
				400,
				"AIS_PASSWORD_INDIVIDUAL_ONLY",
				"AIS / ITR-V PDF password derivation (PAN + DOB) applies to Individual/HUF clients.",
				false,
			);
		}
		const { rawPan, dateOfBirth } =
			await this.resolveDecryptedPanAndDob(resolved);
		if (!dateOfBirth) {
			throw new CAPortalCredentialError(
				400,
				"DOB_MISSING_FOR_AIS_PASSWORD",
				"Client Date of Birth is required on file to derive the AIS / ITR-V PDF password.",
				false,
			);
		}

		let derived;
		try {
			derived = deriveAisPdfPassword(rawPan, dateOfBirth);
		} catch (err) {
			if (err instanceof PortalVaultEngineError) {
				throw new CAPortalCredentialError(
					400,
					err.errorCode,
					err.message,
					false,
				);
			}
			throw err;
		}

		await safeAppendWormEvent(resolved.caPartnerId, {
			actorUserId: actor.userId,
			eventType: "AIS_PDF_PASSWORD_REVEALED",
			entityType: "CA_INDIVIDUAL_CLIENT",
			entityId: resolved.individualClientId,
			inputContext: {
				maskedPan: resolved.maskedPan,
				reason,
				clientIp: clientIp || "unknown",
			},
			outputSummary: `Derived AIS / ITR-V PDF open password in memory for ${resolved.maskedPan}.`,
			modelVersion: CA_CRED_VAULT_ENGINE_VERSION,
		});

		logger.info("CA_AIS_PDF_PASSWORD_REVEALED", {
			event: "CA_AIS_PDF_PASSWORD_REVEALED",
			user_id: actor.userId,
			latency_ms: Date.now() - start,
			status: "success",
		});

		return {
			password: derived.result.password,
			formatRule: derived.result.formatRule,
			engineVersion: derived.engine_version,
			autoMaskSeconds: 15,
			audited: true,
		};
	}

	/**
	 * Permanently removes a stored portal credential entry and logs a WORM event.
	 *
	 * Purpose: Support right-to-erasure (DPDP) and credential revocation.
	 * Inputs: actor, owner, credentialId, clientIp.
	 * Outputs: Deleted entry ID and portalType.
	 * Edge cases: Throws 404 when missing or unauthorized.
	 */
	async deleteCredential(
		actor: TaxMemoryActor,
		owner: TaxMemoryOwnerInput,
		credentialId: string,
		clientIp?: string,
	) {
		const resolved = await caTaxCarryForwardService.resolveOwner(actor, owner);
		const [deleted] = await withDbRetry(() =>
			db
				.delete(caClientPortalCredentials)
				.where(
					and(
						eq(caClientPortalCredentials.id, credentialId),
						ownerWhereClause(resolved),
					),
				)
				.returning({
					id: caClientPortalCredentials.id,
					portalType: caClientPortalCredentials.portalType,
				}),
		);
		if (!deleted) {
			throw new CAPortalCredentialError(
				404,
				"PORTAL_CREDENTIAL_NOT_FOUND",
				"Portal credential entry not found or access denied.",
				false,
			);
		}

		await safeAppendWormEvent(resolved.caPartnerId, {
			actorUserId: actor.userId,
			eventType: "PORTAL_CREDENTIAL_DELETED",
			entityType: "CA_PORTAL_CREDENTIAL",
			entityId: deleted.id,
			inputContext: {
				portalType: deleted.portalType,
				maskedPan: resolved.maskedPan,
				clientIp: clientIp || "unknown",
			},
			outputSummary: `Deleted ${deleted.portalType} credential from vault for ${resolved.maskedPan}.`,
			modelVersion: CA_CRED_VAULT_ENGINE_VERSION,
		});

		return deleted;
	}
}

export const caPortalCredentialsService = new CAPortalCredentialsService();
