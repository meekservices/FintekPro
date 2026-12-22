import crypto from "crypto";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
	caClientRelationships,
	caCompanyEntities,
	caIndividualClients,
	type CaClientRelationship,
	type ClientRelationshipNodeType,
	type CompanyEntityType,
} from "@shared/schema";
import {
	type BulkImportCommitInput,
	type BulkImportPreviewInput,
	type CreateClientRelationshipInput,
} from "@shared/ca-client-onboarding-validation";
import { classifyPanEntity } from "@shared/pan-entity-classifier";
import {
	CA_BULK_IMPORT_ENGINE_VERSION,
	parseClientCsv,
	validateBulkClientRows,
	type ValidatedBulkClientRow,
} from "../core/ca-client-bulk-import-engine";
import {
	caIndividualClientService,
	hashPan,
} from "./ca-individual-client-service";
import {
	caCompanyComplianceService,
	maskCompanyPan,
} from "./ca-company-compliance-service";
import { logger } from "../logger";

/**
 * Structured domain error for CA onboarding, bulk import, and relationship graph.
 */
export class CAClientOnboardingError extends Error {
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
		this.name = "CAClientOnboardingError";
		this.statusCode = statusCode;
		this.errorCode = errorCode;
		this.retryable = retryable;
		this.details = details;
	}
}

export interface OnboardingActor {
	userId: string;
	caPartnerId: string;
	complianceOwnerId: string;
}

export interface BulkPreviewRowDTO {
	rowNumber: number;
	maskedPan: string;
	name: string;
	email?: string;
	mobile?: string;
	registeredState?: string;
	entityType?: string;
	workflowTrack: "INDIVIDUAL_HUF" | "COMPANY_COMPLIANCE" | null;
	panEntityCode: string | null;
	entityLabel: string;
	shortLabel: string;
	defaultItrForm: string | null;
	status: "READY" | "DUPLICATE_IN_BATCH" | "DUPLICATE_IN_DB" | "INVALID";
	duplicateLocation?: "INDIVIDUAL_ROSTER" | "COMPANY_COMPLIANCE";
	issues: string[];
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
				error instanceof CAClientOnboardingError ||
				!isTransientDbError(error) ||
				attempt === maxAttempts
			) {
				throw error;
			}
			await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** (attempt - 1)));
		}
	}
	throw lastError;
}

function extractRawRows(input: {
	csvText?: string;
	rows?: Array<{
		rowNumber?: number;
		pan: string;
		name: string;
		email?: string;
		mobile?: string;
		dateOfBirth?: string;
		registeredState?: string;
		cinOrLlpin?: string;
		tan?: string;
		entityType?: string;
		assessmentYear?: string;
		residentialStatus?: "RESIDENT" | "NRI" | "RNOR";
	}>;
}) {
	if (input.csvText && input.csvText.trim().length > 0) {
		return parseClientCsv(input.csvText).result;
	}
	if (input.rows && input.rows.length > 0) {
		return input.rows.map((r, i) => ({
			...r,
			rowNumber: r.rowNumber ?? i + 1,
			email: r.email || undefined,
		}));
	}
	throw new CAClientOnboardingError(
		400,
		"EMPTY_BULK_IMPORT",
		"Provide either csvText or a non-empty rows array.",
		false,
	);
}

/**
 * Strips raw `normalizedPan` before sending preview rows over the wire.
 */
function toPreviewDto(
	row: ValidatedBulkClientRow,
	duplicateLocation?: "INDIVIDUAL_ROSTER" | "COMPANY_COMPLIANCE",
): BulkPreviewRowDTO {
	const { normalizedPan: _omitPan, taxpayerCategory: _omitTaxCat, ...rest } = row;
	return {
		...rest,
		duplicateLocation,
	};
}

/**
 * Service handling cross-table PAN-hash duplicate checks, PAN-auto-detecting
 * bulk client imports, and the Client Relationship Graph.
 */
export class CAClientOnboardingService {
	/**
	 * Checks whether a PAN already exists in EITHER `ca_individual_clients` or
	 * `ca_company_entities` using its SHA-256 `panHash`.
	 *
	 * Purpose: Prevent duplicate onboarding across Individual/HUF and Company rosters.
	 * Inputs: actor, pan.
	 * Outputs: Duplicate status, roster location, existing record summary, and PAN classification.
	 * Edge cases: Masks PAN before returning; returns `location: "NONE"` when absent in both tables.
	 */
	async checkCrossTableDuplicate(actor: OnboardingActor, pan: string) {
		const start = Date.now();
		const classification = classifyPanEntity(pan);
		const normalizedPan = classification.normalizedPan;
		const panHash = hashPan(normalizedPan);

		const [indMatches, coMatches] = await withDbRetry(() =>
			Promise.all([
				db
					.select({
						id: caIndividualClients.id,
						fullName: caIndividualClients.fullName,
						maskedPan: caIndividualClients.maskedPan,
						taxpayerCategory: caIndividualClients.taxpayerCategory,
					})
					.from(caIndividualClients)
					.where(
						and(
							eq(caIndividualClients.caUserId, actor.userId),
							eq(caIndividualClients.panHash, panHash),
						),
					)
					.limit(1),
				db
					.select({
						id: caCompanyEntities.id,
						legalName: caCompanyEntities.legalName,
						maskedPan: caCompanyEntities.maskedPan,
						pan: caCompanyEntities.pan,
						entityType: caCompanyEntities.entityType,
					})
					.from(caCompanyEntities)
					.where(
						and(
							eq(caCompanyEntities.caPartnerId, actor.complianceOwnerId),
							eq(caCompanyEntities.panHash, panHash),
						),
					)
					.limit(1),
			]),
		);

		let result: {
			exists: boolean;
			location: "INDIVIDUAL_ROSTER" | "COMPANY_COMPLIANCE" | "NONE";
			existingRecordId: string | null;
			displayName: string | null;
			maskedPan: string;
			classification: Omit<typeof classification, "normalizedPan">;
		};

		const { normalizedPan: _omitNorm, ...safeClassification } = classification;

		if (indMatches[0]) {
			result = {
				exists: true,
				location: "INDIVIDUAL_ROSTER",
				existingRecordId: indMatches[0].id,
				displayName: indMatches[0].fullName,
				maskedPan: indMatches[0].maskedPan,
				classification: safeClassification,
			};
		} else if (coMatches[0]) {
			result = {
				exists: true,
				location: "COMPANY_COMPLIANCE",
				existingRecordId: coMatches[0].id,
				displayName: coMatches[0].legalName,
				maskedPan: coMatches[0].maskedPan || maskCompanyPan(coMatches[0].pan),
				classification: safeClassification,
			};
		} else {
			result = {
				exists: false,
				location: "NONE",
				existingRecordId: null,
				displayName: null,
				maskedPan: classification.maskedPan,
				classification: safeClassification,
			};
		}

		logger.info("CA_PAN_DUPLICATE_CHECKED", {
			event: "CA_PAN_DUPLICATE_CHECKED",
			user_id: actor.userId,
			latency_ms: Date.now() - start,
			status: "success",
		});

		return result;
	}

	private async analyzeBulkRows(
		actor: OnboardingActor,
		input: BulkImportPreviewInput,
	) {
		let rawRows;
		try {
			rawRows = extractRawRows(input);
		} catch (error) {
			throw new CAClientOnboardingError(
				400,
				"BULK_CSV_PARSE_ERROR",
				error instanceof Error ? error.message : "Failed to parse bulk import input.",
				false,
			);
		}

		let evaluated;
		try {
			evaluated = validateBulkClientRows(rawRows);
		} catch (error) {
			throw new CAClientOnboardingError(
				400,
				"BULK_VALIDATION_ERROR",
				error instanceof Error ? error.message : "Bulk validation failed.",
				false,
			);
		}

		const candidateHashes = Array.from(
			new Set(
				evaluated.result.rows
					.filter((r) => r.status === "READY")
					.map((r) => hashPan(r.normalizedPan)),
			),
		);

		const indDupHashes = new Set<string>();
		const coDupHashes = new Set<string>();

		if (candidateHashes.length > 0) {
			const [indRows, coRows] = await withDbRetry(() =>
				Promise.all([
					db
						.select({ panHash: caIndividualClients.panHash })
						.from(caIndividualClients)
						.where(
							and(
								eq(caIndividualClients.caUserId, actor.userId),
								inArray(caIndividualClients.panHash, candidateHashes),
							),
						),
					db
						.select({ panHash: caCompanyEntities.panHash })
						.from(caCompanyEntities)
						.where(
							and(
								eq(caCompanyEntities.caPartnerId, actor.complianceOwnerId),
								inArray(caCompanyEntities.panHash, candidateHashes),
							),
						),
				]),
			);
			indRows.forEach((r) => indDupHashes.add(r.panHash));
			coRows.forEach((r) => {
				if (r.panHash) coDupHashes.add(r.panHash);
			});
		}

		let duplicateInDb = 0;
		let ready = 0;
		let individualHufCount = 0;
		let companyComplianceCount = 0;

		const annotated = evaluated.result.rows.map((row) => {
			if (row.status !== "READY") {
				return { row, duplicateLocation: undefined };
			}
			const panHash = hashPan(row.normalizedPan);
			if (indDupHashes.has(panHash)) {
				duplicateInDb++;
				return {
					row: {
						...row,
						status: "DUPLICATE_IN_DB" as const,
						issues: [
							...row.issues,
							`PAN (${row.maskedPan}) already exists in Individual/HUF roster.`,
						],
					},
					duplicateLocation: "INDIVIDUAL_ROSTER" as const,
				};
			}
			if (coDupHashes.has(panHash)) {
				duplicateInDb++;
				return {
					row: {
						...row,
						status: "DUPLICATE_IN_DB" as const,
						issues: [
							...row.issues,
							`PAN (${row.maskedPan}) already exists in Company Compliance roster.`,
						],
					},
					duplicateLocation: "COMPANY_COMPLIANCE" as const,
				};
			}
			ready++;
			if (row.workflowTrack === "INDIVIDUAL_HUF") individualHufCount++;
			else if (row.workflowTrack === "COMPANY_COMPLIANCE") companyComplianceCount++;
			return { row, duplicateLocation: undefined };
		});

		return {
			engineVersion: CA_BULK_IMPORT_ENGINE_VERSION,
			calculationTimestamp: evaluated.calculation_timestamp,
			annotated,
			summary: {
				total: evaluated.result.summary.total,
				ready,
				invalid: evaluated.result.summary.invalid,
				duplicateInBatch: evaluated.result.summary.duplicateInBatch,
				duplicateInDb,
				individualHufCount,
				companyComplianceCount,
			},
		};
	}

	/**
	 * Previews a bulk CSV/JSON client import with PAN auto-detection and cross-table deduplication.
	 *
	 * Purpose: Let CA review track assignments and errors before writing any records.
	 * Inputs: actor, input (`csvText` or `rows`).
	 * Outputs: Masked preview rows and summary counts.
	 * Edge cases: Never returns raw PAN values in preview responses.
	 */
	async previewBulkImport(
		actor: OnboardingActor,
		input: BulkImportPreviewInput,
	) {
		const start = Date.now();
		const analysis = await this.analyzeBulkRows(actor, input);
		logger.info("CA_BULK_IMPORT_PREVIEWED", {
			event: "CA_BULK_IMPORT_PREVIEWED",
			user_id: actor.userId,
			latency_ms: Date.now() - start,
			status: "success",
		});
		return {
			engine_version: analysis.engineVersion,
			calculation_timestamp: analysis.calculationTimestamp,
			summary: analysis.summary,
			rows: analysis.annotated.map(({ row, duplicateLocation }) =>
				toPreviewDto(row, duplicateLocation),
			),
		};
	}

	/**
	 * Commits valid rows from a bulk CSV/JSON client import, auto-routing each row
	 * to `ca_individual_clients` or `ca_company_entities` based on its PAN 4th character.
	 *
	 * Purpose: One-click bulk onboarding with partial-failure resilience and idempotency.
	 * Inputs: actor, input, baseUrl, optional header idempotency key.
	 * Outputs: `{ createdCount, skippedDuplicateCount, failedCount, results }`.
	 * Edge cases: Per-row failures are captured without aborting the entire batch.
	 */
	async commitBulkImport(
		actor: OnboardingActor,
		input: BulkImportCommitInput,
		baseUrl?: string,
		headerIdempotencyKey?: string,
	) {
		const start = Date.now();
		const batchKey =
			input.idempotencyKey ||
			headerIdempotencyKey ||
			crypto.createHash("sha256").update(`${actor.userId}:${Date.now()}`).digest("hex").slice(0, 16);

		const analysis = await this.analyzeBulkRows(actor, input);
		let createdCount = 0;
		let skippedDuplicateCount = 0;
		let failedCount = 0;

		const results: Array<{
			rowNumber: number;
			maskedPan: string;
			name: string;
			workflowTrack: string | null;
			outcome: "CREATED" | "SKIPPED_DUPLICATE" | "FAILED";
			createdId?: string;
			message: string;
		}> = [];

		for (const { row } of analysis.annotated) {
			if (
				row.status === "DUPLICATE_IN_DB" ||
				row.status === "DUPLICATE_IN_BATCH"
			) {
				skippedDuplicateCount++;
				results.push({
					rowNumber: row.rowNumber,
					maskedPan: row.maskedPan,
					name: row.name,
					workflowTrack: row.workflowTrack,
					outcome: "SKIPPED_DUPLICATE",
					message: row.issues[0] || "Duplicate PAN skipped.",
				});
				continue;
			}
			if (row.status === "INVALID") {
				failedCount++;
				results.push({
					rowNumber: row.rowNumber,
					maskedPan: row.maskedPan,
					name: row.name,
					workflowTrack: row.workflowTrack,
					outcome: "FAILED",
					message: row.issues.join("; "),
				});
				continue;
			}

			const rowIdempKey = `bulk-${batchKey}-r${row.rowNumber}`;
			try {
				if (row.workflowTrack === "INDIVIDUAL_HUF") {
					const created = await caIndividualClientService.addIndividualClient({
						caUserId: actor.userId,
						caPartnerId: actor.caPartnerId,
						pan: row.normalizedPan,
						fullName: row.name,
						email: row.email,
						mobile: row.mobile,
						dateOfBirth: row.dateOfBirth,
						residentialStatus: row.residentialStatus || "RESIDENT",
						assessmentYear: row.assessmentYear || "2026-27",
						defaultItrForm: row.defaultItrForm || "ITR-1",
						autoCreateCase: false,
						baseUrl,
						idempotencyKey: rowIdempKey,
					});
					createdCount++;
					results.push({
						rowNumber: row.rowNumber,
						maskedPan: row.maskedPan,
						name: row.name,
						workflowTrack: row.workflowTrack,
						outcome: "CREATED",
						createdId: created.client.id,
						message: created.idempotentReplay
							? "Idempotent replay — client already imported."
							: `Added to Individual/HUF roster (${row.shortLabel}).`,
					});
				} else if (row.workflowTrack === "COMPANY_COMPLIANCE") {
					const created = await caCompanyComplianceService.createEntity({
						caPartnerId: actor.complianceOwnerId,
						entityType: (row.entityType || "PRIVATE_LIMITED") as CompanyEntityType,
						legalName: row.name,
						pan: row.normalizedPan,
						cinOrLlpin: row.cinOrLlpin,
						tan: row.tan,
						registeredState: row.registeredState || "Karnataka",
					});
					createdCount++;
					results.push({
						rowNumber: row.rowNumber,
						maskedPan: row.maskedPan,
						name: row.name,
						workflowTrack: row.workflowTrack,
						outcome: "CREATED",
						createdId: created.id,
						message: `Added to Company Compliance roster (${row.entityType || row.shortLabel}).`,
					});
				}
			} catch (err) {
				failedCount++;
				results.push({
					rowNumber: row.rowNumber,
					maskedPan: row.maskedPan,
					name: row.name,
					workflowTrack: row.workflowTrack,
					outcome: "FAILED",
					message: err instanceof Error ? err.message : "Import row failed.",
				});
			}
		}

		logger.info("CA_BULK_IMPORT_COMMITTED", {
			event: "CA_BULK_IMPORT_COMMITTED",
			user_id: actor.userId,
			latency_ms: Date.now() - start,
			status: failedCount > 0 && createdCount === 0 ? "error" : "success",
		});

		return {
			engine_version: analysis.engineVersion,
			createdCount,
			skippedDuplicateCount,
			failedCount,
			summary: analysis.summary,
			results,
		};
	}

	private async resolveNodeSummary(
		actor: OnboardingActor,
		nodeType: ClientRelationshipNodeType,
		nodeId: string,
	): Promise<{ displayName: string; maskedPan: string }> {
		if (nodeType === "INDIVIDUAL") {
			const [row] = await withDbRetry(() =>
				db
					.select({
						id: caIndividualClients.id,
						fullName: caIndividualClients.fullName,
						maskedPan: caIndividualClients.maskedPan,
					})
					.from(caIndividualClients)
					.where(
						and(
							eq(caIndividualClients.id, nodeId),
							eq(caIndividualClients.caUserId, actor.userId),
						),
					)
					.limit(1),
			);
			if (!row) {
				throw new CAClientOnboardingError(
					404,
					"RELATIONSHIP_NODE_NOT_FOUND",
					`Individual/HUF client '${nodeId}' not found or access denied.`,
					false,
				);
			}
			return { displayName: row.fullName, maskedPan: row.maskedPan };
		}

		const [company] = await withDbRetry(() =>
			db
				.select({
					id: caCompanyEntities.id,
					legalName: caCompanyEntities.legalName,
					maskedPan: caCompanyEntities.maskedPan,
					pan: caCompanyEntities.pan,
				})
				.from(caCompanyEntities)
				.where(
					and(
						eq(caCompanyEntities.id, nodeId),
						eq(caCompanyEntities.caPartnerId, actor.complianceOwnerId),
					),
				)
				.limit(1),
		);
		if (!company) {
			throw new CAClientOnboardingError(
				404,
				"RELATIONSHIP_NODE_NOT_FOUND",
				`Company/Entity '${nodeId}' not found or access denied.`,
				false,
			);
		}
		return {
			displayName: company.legalName,
			maskedPan: company.maskedPan || maskCompanyPan(company.pan),
		};
	}

	/**
	 * Lists all relationship edges involving a given Individual or Company node,
	 * hydrated with masked counterparty names & PANs.
	 *
	 * Purpose: Show connected Directors, Partners, Spouses, HUF Karta, Trustees, etc.
	 * Inputs: actor, nodeType, nodeId, page, limit.
	 * Outputs: Paginated hydrated relationship edges.
	 * Edge cases: Throws 404 when the requested node does not belong to the caller.
	 */
	async listRelationships(
		actor: OnboardingActor,
		nodeType: ClientRelationshipNodeType,
		nodeId: string,
		page = 1,
		limit = 20,
	) {
		await this.resolveNodeSummary(actor, nodeType, nodeId);

		const where = and(
			eq(caClientRelationships.caPartnerId, actor.complianceOwnerId),
			or(
				and(
					eq(caClientRelationships.fromType, nodeType),
					eq(caClientRelationships.fromId, nodeId),
				),
				and(
					eq(caClientRelationships.toType, nodeType),
					eq(caClientRelationships.toId, nodeId),
				),
			),
		);
		const offset = (page - 1) * limit;

		const [rows, countResult] = await withDbRetry(() =>
			Promise.all([
				db
					.select()
					.from(caClientRelationships)
					.where(where)
					.orderBy(desc(caClientRelationships.createdAt))
					.limit(limit)
					.offset(offset),
				db
					.select({ count: sql<number>`count(*)::int` })
					.from(caClientRelationships)
					.where(where),
			]),
		);

		const hydrated = await Promise.all(
			rows.map(async (edge: CaClientRelationship) => {
				const isOutgoing = edge.fromType === nodeType && edge.fromId === nodeId;
				const otherType = isOutgoing ? edge.toType : edge.fromType;
				const otherId = isOutgoing ? edge.toId : edge.fromId;
				let otherName = "Linked Record";
				let otherMaskedPan = "***";
				try {
					const info = await this.resolveNodeSummary(actor, otherType, otherId);
					otherName = info.displayName;
					otherMaskedPan = info.maskedPan;
				} catch {
					// Preserve edge even if counterpart was archived/unlinked
				}
				return {
					...edge,
					direction: isOutgoing ? "OUTGOING" : "INCOMING",
					counterpartType: otherType,
					counterpartId: otherId,
					counterpartName: otherName,
					counterpartMaskedPan: otherMaskedPan,
				};
			}),
		);

		return {
			items: hydrated,
			pagination: {
				page,
				limit,
				total: countResult[0]?.count ?? 0,
			},
		};
	}

	/**
	 * Creates a relationship link after verifying ownership of BOTH endpoints.
	 *
	 * Purpose: Maintain family/group/director/partner graph across client rosters.
	 * Inputs: actor, input, optional header idempotency key.
	 * Outputs: `{ relationship, idempotentReplay }`.
	 * Edge cases: Rejects self-links and duplicate edges cleanly.
	 */
	async createRelationship(
		actor: OnboardingActor,
		input: CreateClientRelationshipInput,
		headerIdempotencyKey?: string,
	) {
		const start = Date.now();
		await Promise.all([
			this.resolveNodeSummary(actor, input.fromType, input.fromId),
			this.resolveNodeSummary(actor, input.toType, input.toId),
		]);

		const idempotencyKey = input.idempotencyKey || headerIdempotencyKey || null;
		if (idempotencyKey) {
			const [existing] = await withDbRetry(() =>
				db
					.select()
					.from(caClientRelationships)
					.where(
						and(
							eq(caClientRelationships.caPartnerId, actor.complianceOwnerId),
							eq(caClientRelationships.idempotencyKey, idempotencyKey),
						),
					)
					.limit(1),
			);
			if (existing) {
				return { relationship: existing, idempotentReplay: true };
			}
		}

		const [created] = await withDbRetry(() =>
			db
				.insert(caClientRelationships)
				.values({
					caPartnerId: actor.complianceOwnerId,
					fromType: input.fromType,
					fromId: input.fromId,
					toType: input.toType,
					toId: input.toId,
					relationshipRole: input.relationshipRole,
					ownershipPercent:
						input.ownershipPercent !== undefined
							? String(input.ownershipPercent)
							: null,
					dinOrDpin: input.dinOrDpin?.trim().toUpperCase() || null,
					notes: input.notes || null,
					idempotencyKey,
					source: "api",
				})
				.returning(),
		);

		logger.info("CA_CLIENT_RELATIONSHIP_CREATED", {
			event: "CA_CLIENT_RELATIONSHIP_CREATED",
			user_id: actor.userId,
			latency_ms: Date.now() - start,
			status: "success",
		});

		return { relationship: created, idempotentReplay: false };
	}

	/**
	 * Deletes a relationship edge owned by the caller.
	 *
	 * Purpose: Remove outdated director/partner/family links.
	 * Inputs: actor, relationshipId.
	 * Outputs: Deleted edge ID.
	 * Edge cases: Throws 404 when not found or unauthorized.
	 */
	async deleteRelationship(actor: OnboardingActor, relationshipId: string) {
		const [deleted] = await withDbRetry(() =>
			db
				.delete(caClientRelationships)
				.where(
					and(
						eq(caClientRelationships.id, relationshipId),
						eq(caClientRelationships.caPartnerId, actor.complianceOwnerId),
					),
				)
				.returning({ id: caClientRelationships.id }),
		);
		if (!deleted) {
			throw new CAClientOnboardingError(
				404,
				"RELATIONSHIP_NOT_FOUND",
				"Relationship link not found or access denied.",
				false,
			);
		}
		return deleted;
	}
}

export const caClientOnboardingService = new CAClientOnboardingService();
