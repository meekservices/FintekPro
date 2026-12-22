import { sql } from "drizzle-orm";
import {
	pgTable,
	text,
	varchar,
	timestamp,
	numeric,
	date,
	jsonb,
	index,
	uniqueIndex,
	check,
	integer,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { caIndividualClients } from "./ca-individual-clients";
import { caCompanyEntities } from "./ca-company-compliance";

export type TaxMemoryOwnerTrack = "INDIVIDUAL_HUF" | "NON_INDIVIDUAL";

export type TaxMemorySource = "api" | "system" | "cron";

export type ForeignLotAssetClass =
	| "RSU"
	| "ESPP"
	| "PURCHASE"
	| "ESOP_EXERCISE"
	| "UNLISTED_PRIVATE";

export type ForeignLotStatus = "OPEN" | "PARTIAL" | "CLOSED";

export type DisposalIndiaTerm = "ST" | "LT";

export type CarryForwardItemCategory =
	| "SCHEDULE_FA_ROW"
	| "CG_LOSS"
	| "NEXT_YEAR_INCOME"
	| "FLAG_DECISION"
	| "EXEMPTION_54F_86"
	| "CGAS"
	| "FTC"
	| "ITR_U"
	| "FAST_DS"
	| "ADVANCE_TAX"
	| "NOTICE"
	| "LOT_LT_CONVERSION"
	| "HOUSE_LOCKIN"
	| "BUSINESS_LOSS"
	| "UNABSORBED_DEPRECIATION"
	| "MAT_CREDIT"
	| "ACCUMULATED_INCOME_11_2"
	| "PARTNER_REMUNERATION_NOTE"
	| "OTHER";

export type CarryForwardItemStatus = "OPEN" | "DONE" | "WAIVED";

export type CarryForwardItemPriority = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

/**
 * Multi-year foreign & unlisted equity lot register ("Tax Memory").
 * Polymorphic owner via nullable FKs to `ca_individual_clients` or
 * `ca_company_entities`, guarded by a CHECK constraint matching `owner_track`.
 */
export const caClientForeignLots = pgTable(
	"ca_client_foreign_lots",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		ownerTrack: varchar("owner_track", { length: 30 })
			.$type<TaxMemoryOwnerTrack>()
			.notNull(),
		panEntityCode: varchar("pan_entity_code", { length: 1 }).notNull(),
		individualClientId: varchar("individual_client_id").references(
			() => caIndividualClients.id,
		),
		companyEntityId: varchar("company_entity_id").references(
			() => caCompanyEntities.id,
		),

		// Asset & custodian details
		assetClass: varchar("asset_class", { length: 30 })
			.$type<ForeignLotAssetClass>()
			.notNull(),
		symbol: varchar("symbol", { length: 40 }).notNull(),
		issuerName: varchar("issuer_name", { length: 200 }).notNull(),
		countryIso: varchar("country_iso", { length: 3 }).notNull().default("USA"),
		custodianName: varchar("custodian_name", { length: 120 }).notNull(),
		custodianAccountEncrypted: text("custodian_account_encrypted"),
		custodianAccountMasked: varchar("custodian_account_masked", { length: 32 }),
		grantId: varchar("grant_id", { length: 80 }),
		lotRef: varchar("lot_ref", { length: 80 }),

		// Quantities (supports fractional shares such as Alpaca)
		qtyAcquired: numeric("qty_acquired", { precision: 18, scale: 9 }).notNull(),
		qtyOpen: numeric("qty_open", { precision: 18, scale: 9 }).notNull(),

		// Acquisition & Indian cost basis (s.49(2ABA))
		acquisitionDate: date("acquisition_date").notNull(),
		acquisitionFmvPerShareFx: numeric("acquisition_fmv_per_share_fx", {
			precision: 18,
			scale: 6,
		}).notNull(),
		currency: varchar("currency", { length: 3 }).notNull().default("USD"),
		acquisitionFxRate: numeric("acquisition_fx_rate", {
			precision: 14,
			scale: 6,
		}).notNull(),
		acquisitionCostInr: numeric("acquisition_cost_inr", {
			precision: 18,
			scale: 2,
		}).notNull(),
		perquisiteTaxedInr: numeric("perquisite_taxed_inr", {
			precision: 18,
			scale: 2,
		})
			.notNull()
			.default("0"),
		perquisiteFy: varchar("perquisite_fy", { length: 15 }),
		indiaLongTermDate: date("india_long_term_date").notNull(),
		status: varchar("status", { length: 20 })
			.$type<ForeignLotStatus>()
			.notNull()
			.default("OPEN"),
		sourceWorkingPaperId: varchar("source_working_paper_id"),
		notes: text("notes"),

		// Audit & idempotency metadata (GCR v1.0)
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		engineVersion: varchar("engine_version", { length: 40 })
			.notNull()
			.default("CA_CF_ENGINE_V1.0"),
		source: varchar("source", { length: 20 })
			.$type<TaxMemorySource>()
			.notNull()
			.default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		check(
			"chk_ca_cf_lots_owner",
			sql`(${table.ownerTrack} = 'INDIVIDUAL_HUF' AND ${table.individualClientId} IS NOT NULL AND ${table.companyEntityId} IS NULL) OR (${table.ownerTrack} = 'NON_INDIVIDUAL' AND ${table.companyEntityId} IS NOT NULL AND ${table.individualClientId} IS NULL)`,
		),
		index("idx_ca_cf_lots_partner_ind").on(
			table.caPartnerId,
			table.individualClientId,
		),
		index("idx_ca_cf_lots_partner_co").on(
			table.caPartnerId,
			table.companyEntityId,
		),
		index("idx_ca_cf_lots_status").on(table.status),
		uniqueIndex("uq_ca_cf_lots_partner_idemp").on(
			table.caPartnerId,
			table.idempotencyKey,
		),
	],
);

/**
 * Disposals recorded against a foreign/unlisted equity lot.
 * Scoped through `lot_id` foreign key to `ca_client_foreign_lots`.
 */
export const caClientForeignLotDisposals = pgTable(
	"ca_client_foreign_lot_disposals",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		lotId: varchar("lot_id")
			.notNull()
			.references(() => caClientForeignLots.id, { onDelete: "cascade" }),
		saleDate: date("sale_date").notNull(),
		qty: numeric("qty", { precision: 18, scale: 9 }).notNull(),
		proceedsFx: numeric("proceeds_fx", { precision: 18, scale: 6 }).notNull(),
		rule115FxRate: numeric("rule115_fx_rate", {
			precision: 14,
			scale: 6,
		}).notNull(),
		proceedsInr: numeric("proceeds_inr", { precision: 18, scale: 2 }).notNull(),
		costInr: numeric("cost_inr", { precision: 18, scale: 2 }).notNull(),
		gainInr: numeric("gain_inr", { precision: 18, scale: 2 }).notNull(),
		indiaTerm: varchar("india_term", { length: 4 })
			.$type<DisposalIndiaTerm>()
			.notNull(),
		taxYear: varchar("tax_year", { length: 15 }).notNull(),
		reportedCaseId: varchar("reported_case_id"),
		ackNo: varchar("ack_no", { length: 30 }),
		explainabilityJsonb: jsonb("explainability_jsonb")
			.$type<Record<string, unknown>>()
			.notNull()
			.default({}),

		// Audit & idempotency metadata (GCR v1.0)
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		engineVersion: varchar("engine_version", { length: 40 })
			.notNull()
			.default("CA_CF_ENGINE_V1.0"),
		source: varchar("source", { length: 20 })
			.$type<TaxMemorySource>()
			.notNull()
			.default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		index("idx_ca_cf_disposals_lot").on(table.lotId),
		index("idx_ca_cf_disposals_tax_year").on(table.taxYear),
		uniqueIndex("uq_ca_cf_disposals_lot_idemp").on(
			table.lotId,
			table.idempotencyKey,
		),
	],
);

/**
 * Filed/draft Schedule FA snapshots captured per calendar & assessment year.
 */
export const caClientScheduleFaSnapshots = pgTable(
	"ca_client_schedule_fa_snapshots",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		ownerTrack: varchar("owner_track", { length: 30 })
			.$type<TaxMemoryOwnerTrack>()
			.notNull(),
		panEntityCode: varchar("pan_entity_code", { length: 1 }).notNull(),
		individualClientId: varchar("individual_client_id").references(
			() => caIndividualClients.id,
		),
		companyEntityId: varchar("company_entity_id").references(
			() => caCompanyEntities.id,
		),

		calendarYear: integer("calendar_year").notNull(),
		assessmentYear: varchar("assessment_year", { length: 15 }).notNull(),
		rowsJsonb: jsonb("rows_jsonb")
			.$type<Record<string, unknown>>()
			.notNull()
			.default({}),
		totalsJsonb: jsonb("totals_jsonb")
			.$type<Record<string, unknown>>()
			.notNull()
			.default({}),
		ackNo: varchar("ack_no", { length: 30 }),
		filedAt: timestamp("filed_at"),
		sourceWorkingPaperId: varchar("source_working_paper_id"),

		// Audit & idempotency metadata (GCR v1.0)
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		engineVersion: varchar("engine_version", { length: 40 })
			.notNull()
			.default("CA_CF_ENGINE_V1.0"),
		source: varchar("source", { length: 20 })
			.$type<TaxMemorySource>()
			.notNull()
			.default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		check(
			"chk_ca_cf_fa_owner",
			sql`(${table.ownerTrack} = 'INDIVIDUAL_HUF' AND ${table.individualClientId} IS NOT NULL AND ${table.companyEntityId} IS NULL) OR (${table.ownerTrack} = 'NON_INDIVIDUAL' AND ${table.companyEntityId} IS NOT NULL AND ${table.individualClientId} IS NULL)`,
		),
		index("idx_ca_cf_fa_partner_ind").on(
			table.caPartnerId,
			table.individualClientId,
		),
		index("idx_ca_cf_fa_partner_co").on(
			table.caPartnerId,
			table.companyEntityId,
		),
		index("idx_ca_cf_fa_cy_ay").on(table.calendarYear, table.assessmentYear),
		uniqueIndex("uq_ca_cf_fa_partner_idemp").on(
			table.caPartnerId,
			table.idempotencyKey,
		),
	],
);

/**
 * Cross-year carry-forward checklist items (losses, depreciation, MAT credit,
 * s.54F/86 exemptions, CGAS, FTC, FAST-DS, ITR-U, advance tax, notices, etc.).
 */
export const caClientCarryForwardItems = pgTable(
	"ca_client_carry_forward_items",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		ownerTrack: varchar("owner_track", { length: 30 })
			.$type<TaxMemoryOwnerTrack>()
			.notNull(),
		panEntityCode: varchar("pan_entity_code", { length: 1 }).notNull(),
		individualClientId: varchar("individual_client_id").references(
			() => caIndividualClients.id,
		),
		companyEntityId: varchar("company_entity_id").references(
			() => caCompanyEntities.id,
		),

		originTaxYear: varchar("origin_tax_year", { length: 15 }).notNull(),
		targetTaxYear: varchar("target_tax_year", { length: 15 }).notNull(),
		category: varchar("category", { length: 40 })
			.$type<CarryForwardItemCategory>()
			.notNull(),
		title: varchar("title", { length: 240 }).notNull(),
		description: text("description"),
		amountInr: numeric("amount_inr", { precision: 18, scale: 2 }),
		dueDate: date("due_date"),
		reminderOffsetsDays: jsonb("reminder_offsets_days")
			.$type<number[]>()
			.notNull()
			.default([30, 7, 1]),
		lastRemindedAt: timestamp("last_reminded_at"),
		status: varchar("status", { length: 20 })
			.$type<CarryForwardItemStatus>()
			.notNull()
			.default("OPEN"),
		priority: varchar("priority", { length: 20 })
			.$type<CarryForwardItemPriority>()
			.notNull()
			.default("MEDIUM"),
		resolvedCaseId: varchar("resolved_case_id"),
		sourceWorkingPaperId: varchar("source_working_paper_id"),
		payloadJsonb: jsonb("payload_jsonb")
			.$type<Record<string, unknown>>()
			.notNull()
			.default({}),

		// Audit & idempotency metadata (GCR v1.0)
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		engineVersion: varchar("engine_version", { length: 40 })
			.notNull()
			.default("CA_CF_ENGINE_V1.0"),
		source: varchar("source", { length: 20 })
			.$type<TaxMemorySource>()
			.notNull()
			.default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		check(
			"chk_ca_cf_items_owner",
			sql`(${table.ownerTrack} = 'INDIVIDUAL_HUF' AND ${table.individualClientId} IS NOT NULL AND ${table.companyEntityId} IS NULL) OR (${table.ownerTrack} = 'NON_INDIVIDUAL' AND ${table.companyEntityId} IS NOT NULL AND ${table.individualClientId} IS NULL)`,
		),
		index("idx_ca_cf_items_partner_ind").on(
			table.caPartnerId,
			table.individualClientId,
		),
		index("idx_ca_cf_items_partner_co").on(
			table.caPartnerId,
			table.companyEntityId,
		),
		index("idx_ca_cf_items_target_status").on(table.targetTaxYear, table.status),
		uniqueIndex("uq_ca_cf_items_partner_idemp").on(
			table.caPartnerId,
			table.idempotencyKey,
		),
	],
);

export const insertCaClientForeignLotSchema = createInsertSchema(
	caClientForeignLots,
	{
		ownerTrack: z.enum(["INDIVIDUAL_HUF", "NON_INDIVIDUAL"]),
		assetClass: z.enum([
			"RSU",
			"ESPP",
			"PURCHASE",
			"ESOP_EXERCISE",
			"UNLISTED_PRIVATE",
		]),
		status: z.enum(["OPEN", "PARTIAL", "CLOSED"]).optional(),
		source: z.enum(["api", "system", "cron"]).optional(),
	},
).omit({ id: true, createdAt: true, updatedAt: true });

export const insertCaClientCarryForwardItemSchema = createInsertSchema(
	caClientCarryForwardItems,
	{
		ownerTrack: z.enum(["INDIVIDUAL_HUF", "NON_INDIVIDUAL"]),
		status: z.enum(["OPEN", "DONE", "WAIVED"]).optional(),
		priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
		source: z.enum(["api", "system", "cron"]).optional(),
	},
).omit({ id: true, createdAt: true, updatedAt: true });

export type CaClientForeignLot = typeof caClientForeignLots.$inferSelect;
export type InsertCaClientForeignLot = typeof caClientForeignLots.$inferInsert;
export type CaClientForeignLotDisposal =
	typeof caClientForeignLotDisposals.$inferSelect;
export type InsertCaClientForeignLotDisposal =
	typeof caClientForeignLotDisposals.$inferInsert;
export type CaClientScheduleFaSnapshot =
	typeof caClientScheduleFaSnapshots.$inferSelect;
export type InsertCaClientScheduleFaSnapshot =
	typeof caClientScheduleFaSnapshots.$inferInsert;
export type CaClientCarryForwardItem =
	typeof caClientCarryForwardItems.$inferSelect;
export type InsertCaClientCarryForwardItem =
	typeof caClientCarryForwardItems.$inferInsert;
