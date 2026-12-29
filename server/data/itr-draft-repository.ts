/**
 * @file itr-draft-repository.ts
 * @description Drizzle ORM PostgreSQL repository for retail ITR drafts backed by `itr_prefilled_forms`.
 * Compliant with FintekPro GCR v1.0 (ORM-only persistence, audit timestamps, graceful fallback).
 */

import { and, desc, eq, lt } from "drizzle-orm";
import { db } from "../db";
import { itrPrefilledForms } from "@shared/schema/itr";
import { logger } from "../logger";
import { rollForwardPriorItrDraftToTargetAy } from "../core/fintekpro-itr-prior-ay-sync-engine";

export interface ItrDraftPayload {
	id?: string | number;
	userId: string;
	pan?: string;
	assessmentYear: string;
	financialYear?: string;
	itrForm?: string;
	taxRegime?: string;
	status?: string;
	acknowledgmentNumber?: string | null;
	personalInfo?: Record<string, unknown>;
	salaryDetails?: Record<string, unknown>;
	housePropertyDetails?: Record<string, unknown>;
	capitalGainsDetails?: Record<string, unknown>;
	otherIncomeDetails?: Record<string, unknown>;
	businessDetails?: Record<string, unknown>;
	deductionDetails?: Record<string, unknown>;
	taxPaymentDetails?: Record<string, unknown>;
	taxComputation?: Record<string, unknown>;
	tdsDetails?: Record<string, unknown>;
	advanceTaxDetails?: Record<string, unknown>;
	itrJsonData?: Record<string, unknown>;
	[key: string]: unknown;
}

export interface PersistedItrDraft extends ItrDraftPayload {
	id: string;
	userId: string;
	assessmentYear: string;
	financialYear: string;
	itrForm: string;
	taxRegime: string;
	status: string;
	createdAt: string;
	updatedAt: string;
	persistenceSource: "postgresql";
}

function deriveFinancialYear(assessmentYear: string): string {
	const start = Number.parseInt(assessmentYear.split("-")[0], 10);
	if (!Number.isFinite(start)) return "2025-26";
	return `${start - 1}-${String(start).slice(-2)}`;
}

function mapRowToDraft(
	row: typeof itrPrefilledForms.$inferSelect,
): PersistedItrDraft {
	const personal = (row.personalInfo || {}) as Record<string, unknown>;
	const rawSnapshot = (personal._rawDraft || {}) as Record<string, unknown>;
	return {
		...rawSnapshot,
		id: row.id,
		userId: row.userId || "",
		pan: typeof personal.pan === "string" ? personal.pan : (rawSnapshot.pan as string | undefined),
		assessmentYear: row.assessmentYear,
		financialYear: row.financialYear,
		itrForm: row.itrForm,
		taxRegime: row.taxRegime || "new",
		status: row.filingStatus || "draft",
		acknowledgmentNumber: row.acknowledgmentNumber,
		personalInfo: personal,
		salaryDetails: (row.incomeFromSalary || rawSnapshot.salaryDetails || {}) as Record<string, unknown>,
		housePropertyDetails: (row.incomeFromHouseProperty || rawSnapshot.housePropertyDetails || {}) as Record<string, unknown>,
		capitalGainsDetails: (row.incomeFromCapitalGains || rawSnapshot.capitalGainsDetails || {}) as Record<string, unknown>,
		otherIncomeDetails: (row.incomeFromOtherSources || rawSnapshot.otherIncomeDetails || {}) as Record<string, unknown>,
		businessDetails: (row.incomeFromBusinessProfession || rawSnapshot.businessDetails || {}) as Record<string, unknown>,
		deductionDetails: (row.deductionsChapter6A || rawSnapshot.deductionDetails || {}) as Record<string, unknown>,
		taxComputation: (row.taxComputation || rawSnapshot.taxComputation || {}) as Record<string, unknown>,
		tdsDetails: (row.tdsDetails || rawSnapshot.tdsDetails || {}) as Record<string, unknown>,
		advanceTaxDetails: (row.advanceTaxDetails || rawSnapshot.advanceTaxDetails || {}) as Record<string, unknown>,
		itrJsonData: (row.itrJsonData || undefined) as Record<string, unknown> | undefined,
		createdAt: row.createdAt ? row.createdAt.toISOString() : new Date().toISOString(),
		updatedAt: row.updatedAt ? row.updatedAt.toISOString() : new Date().toISOString(),
		persistenceSource: "postgresql",
	};
}

/**
 * Upserts a retail ITR draft in PostgreSQL (`itr_prefilled_forms`).
 *
 * Purpose: Replace volatile in-memory draft storage with durable Drizzle persistence.
 * Inputs: payload containing userId, assessmentYear, and return schedule data.
 * Outputs: `{ draft, created, updated }` when persisted.
 * Edge cases: Preserves full wizard snapshot inside `personal_info._rawDraft` so no field is lost.
 */
export async function upsertDraft(
	payload: ItrDraftPayload,
): Promise<{ draft: PersistedItrDraft; created: boolean; updated: boolean }> {
	const t0 = Date.now();
	const fy = payload.financialYear || deriveFinancialYear(payload.assessmentYear);
	const itrForm = payload.itrForm || "ITR-1";
	const taxRegime = payload.taxRegime || "new";
	const filingStatus = payload.status || "draft";

	const existingRows = await db
		.select()
		.from(itrPrefilledForms)
		.where(
			and(
				eq(itrPrefilledForms.userId, payload.userId),
				eq(itrPrefilledForms.assessmentYear, payload.assessmentYear),
			),
		)
		.orderBy(desc(itrPrefilledForms.updatedAt));

	const matched = existingRows.find((row) => {
		if (!payload.pan) return true;
		const p = (row.personalInfo || {}) as Record<string, unknown>;
		return !p.pan || String(p.pan).toUpperCase() === payload.pan.toUpperCase();
	});

	const personalInfo = {
		...(payload.personalInfo || {}),
		...(payload.pan ? { pan: payload.pan.toUpperCase() } : {}),
		_rawDraft: payload,
	};

	if (matched) {
		const [updatedRow] = await db
			.update(itrPrefilledForms)
			.set({
				financialYear: fy,
				itrForm,
				taxRegime,
				personalInfo,
				incomeFromSalary: payload.salaryDetails ?? matched.incomeFromSalary,
				incomeFromHouseProperty:
					payload.housePropertyDetails ?? matched.incomeFromHouseProperty,
				incomeFromCapitalGains:
					payload.capitalGainsDetails ?? matched.incomeFromCapitalGains,
				incomeFromOtherSources:
					payload.otherIncomeDetails ?? matched.incomeFromOtherSources,
				incomeFromBusinessProfession:
					payload.businessDetails ?? matched.incomeFromBusinessProfession,
				deductionsChapter6A:
					payload.deductionDetails ?? matched.deductionsChapter6A,
				taxComputation: payload.taxComputation ?? matched.taxComputation,
				tdsDetails: payload.tdsDetails ?? matched.tdsDetails,
				advanceTaxDetails:
					payload.advanceTaxDetails ?? matched.advanceTaxDetails,
				itrJsonData: payload.itrJsonData ?? matched.itrJsonData,
				filingStatus,
				acknowledgmentNumber:
					payload.acknowledgmentNumber !== undefined
						? payload.acknowledgmentNumber
						: matched.acknowledgmentNumber,
				updatedAt: new Date(),
			})
			.where(eq(itrPrefilledForms.id, matched.id))
			.returning();

		logger.info("[ItrDraftRepo] Draft updated", {
			event: "ITR_DRAFT_UPDATED",
			user_id: payload.userId,
			latency_ms: Date.now() - t0,
			status: "success",
		});

		return {
			draft: mapRowToDraft(updatedRow),
			created: false,
			updated: true,
		};
	}

	const [insertedRow] = await db
		.insert(itrPrefilledForms)
		.values({
			userId: payload.userId,
			assessmentYear: payload.assessmentYear,
			financialYear: fy,
			itrForm,
			taxRegime,
			personalInfo,
			incomeFromSalary: payload.salaryDetails ?? {},
			incomeFromHouseProperty: payload.housePropertyDetails ?? {},
			incomeFromCapitalGains: payload.capitalGainsDetails ?? {},
			incomeFromOtherSources: payload.otherIncomeDetails ?? {},
			incomeFromBusinessProfession: payload.businessDetails ?? {},
			deductionsChapter6A: payload.deductionDetails ?? {},
			taxComputation: payload.taxComputation ?? {},
			tdsDetails: payload.tdsDetails ?? {},
			advanceTaxDetails: payload.advanceTaxDetails ?? {},
			itrJsonData: payload.itrJsonData ?? null,
			filingStatus,
			acknowledgmentNumber: payload.acknowledgmentNumber ?? null,
			updatedAt: new Date(),
		})
		.returning();

	logger.info("[ItrDraftRepo] Draft created", {
		event: "ITR_DRAFT_CREATED",
		user_id: payload.userId,
		latency_ms: Date.now() - t0,
		status: "success",
	});

	return {
		draft: mapRowToDraft(insertedRow),
		created: true,
		updated: false,
	};
}

/**
 * Lists all ITR drafts belonging to a user ordered by most recently updated.
 *
 * Purpose: Provide durable draft listings across server restarts.
 * Inputs: userId string.
 * Outputs: Array of PersistedItrDraft.
 * Edge cases: Returns empty array if none exist.
 */
export async function listDraftsByUser(
	userId: string,
): Promise<PersistedItrDraft[]> {
	const rows = await db
		.select()
		.from(itrPrefilledForms)
		.where(eq(itrPrefilledForms.userId, userId))
		.orderBy(desc(itrPrefilledForms.updatedAt));
	return rows.map(mapRowToDraft);
}

/**
 * Fetches a single ITR draft by UUID primary key.
 *
 * Purpose: Durable draft lookup for wizard resume and preview screens.
 * Inputs: draftId string.
 * Outputs: PersistedItrDraft or null if not found.
 * Edge cases: Returns null for non-existent IDs.
 */
export async function getDraftById(
	draftId: string,
): Promise<PersistedItrDraft | null> {
	const rows = await db
		.select()
		.from(itrPrefilledForms)
		.where(eq(itrPrefilledForms.id, draftId))
		.limit(1);
	return rows.length > 0 ? mapRowToDraft(rows[0]) : null;
}

/**
 * Lists up to `limit` prior Assessment Year ITR rows strictly before `beforeAy`.
 */
export async function listPriorAyDraftsForUser(
	userId: string,
	beforeAy: string,
	limit = 8,
): Promise<Array<typeof itrPrefilledForms.$inferSelect>> {
	return db
		.select()
		.from(itrPrefilledForms)
		.where(
			and(
				eq(itrPrefilledForms.userId, userId),
				lt(itrPrefilledForms.assessmentYear, beforeAy),
			),
		)
		.orderBy(desc(itrPrefilledForms.assessmentYear))
		.limit(limit);
}

/**
 * Automatically creates a rolled-forward draft for `targetAy` from the user's latest prior AY
 * `itr_prefilled_forms` row when none exists yet (zero-touch cross-year continuity).
 */
export async function autoSyncFromPriorAyIfMissing(params: {
	userId: string;
	targetAy: string;
	pan?: string;
}) {
	const existing = await db
		.select()
		.from(itrPrefilledForms)
		.where(
			and(
				eq(itrPrefilledForms.userId, params.userId),
				eq(itrPrefilledForms.assessmentYear, params.targetAy),
			),
		)
		.limit(1);

	if (existing[0]) {
		return {
			draft: mapRowToDraft(existing[0]),
			autoSynced: false,
			sourceAy: null as string | null,
			rollForwardMeta: null,
		};
	}

	const priors = await listPriorAyDraftsForUser(params.userId, params.targetAy, 1);
	if (!priors[0]) {
		return {
			draft: null,
			autoSynced: false,
			sourceAy: null as string | null,
			rollForwardMeta: null,
		};
	}

	const rolled = rollForwardPriorItrDraftToTargetAy(
		priors[0] as unknown as Record<string, unknown>,
		params.targetAy,
	);
	const saved = await upsertDraft({
		userId: params.userId,
		pan: params.pan,
		assessmentYear: params.targetAy,
		financialYear: rolled.targetFy,
		itrForm: rolled.itrForm,
		taxRegime: rolled.taxRegime,
		status: "draft",
		personalInfo: rolled.personalInfo,
		salaryDetails: { employers: rolled.salaryEmployersCarryForward },
		housePropertyDetails: { properties: rolled.housePropertyStructureCarryForward },
		taxComputation: { unabsorbedLossesCfl: rolled.unabsorbedLossesCfl },
	});

	return {
		draft: saved.draft,
		autoSynced: true,
		sourceAy: rolled.sourceAy,
		rollForwardMeta: {
			engine_version: rolled.engine_version,
			calculation_timestamp: rolled.calculation_timestamp,
			formula_applied: rolled.formula_applied,
			intermediate_steps: rolled.intermediate_steps,
		},
	};
}

export const itrDraftRepository = {
	upsertDraft,
	listDraftsByUser,
	getDraftById,
	listPriorAyDraftsForUser,
	autoSyncFromPriorAyIfMissing,
};
