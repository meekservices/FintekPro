import { sql } from "drizzle-orm";
import {
	pgTable,
	text,
	varchar,
	timestamp,
	numeric,
	index,
	uniqueIndex,
	check,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export type ClientRelationshipNodeType = "INDIVIDUAL" | "COMPANY";

export type ClientRelationshipRole =
	| "DIRECTOR"
	| "DESIGNATED_PARTNER"
	| "PARTNER"
	| "SHAREHOLDER"
	| "AUTHORIZED_SIGNATORY"
	| "SPOUSE"
	| "HUF_KARTA"
	| "HUF_COPARCENER"
	| "TRUSTEE"
	| "PROPRIETOR"
	| "FAMILY_MEMBER";

/**
 * CA Portal Client Relationship Graph.
 * Links Individual/HUF clients and Non-Individual entities (directors, partners,
 * spouses, HUF karta/coparceners, trustees, authorized signatories, etc.).
 */
export const caClientRelationships = pgTable(
	"ca_client_relationships",
	{
		id: varchar("id")
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		caPartnerId: varchar("ca_partner_id").notNull(),
		fromType: varchar("from_type", { length: 20 })
			.$type<ClientRelationshipNodeType>()
			.notNull(),
		fromId: varchar("from_id").notNull(),
		toType: varchar("to_type", { length: 20 })
			.$type<ClientRelationshipNodeType>()
			.notNull(),
		toId: varchar("to_id").notNull(),
		relationshipRole: varchar("relationship_role", { length: 40 })
			.$type<ClientRelationshipRole>()
			.notNull(),
		ownershipPercent: numeric("ownership_percent", { precision: 5, scale: 2 }),
		dinOrDpin: varchar("din_or_dpin", { length: 20 }),
		notes: text("notes"),
		idempotencyKey: varchar("idempotency_key", { length: 120 }),
		source: varchar("source", { length: 20 }).notNull().default("api"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		check(
			"chk_ca_rel_no_self_link",
			sql`NOT (${table.fromType} = ${table.toType} AND ${table.fromId} = ${table.toId})`,
		),
		index("idx_ca_rel_partner_from").on(
			table.caPartnerId,
			table.fromType,
			table.fromId,
		),
		index("idx_ca_rel_partner_to").on(
			table.caPartnerId,
			table.toType,
			table.toId,
		),
		uniqueIndex("uq_ca_rel_edge").on(
			table.caPartnerId,
			table.fromType,
			table.fromId,
			table.toType,
			table.toId,
			table.relationshipRole,
		),
		uniqueIndex("uq_ca_rel_partner_idemp").on(
			table.caPartnerId,
			table.idempotencyKey,
		),
	],
);

export const insertCaClientRelationshipSchema = createInsertSchema(
	caClientRelationships,
	{
		fromType: z.enum(["INDIVIDUAL", "COMPANY"]),
		toType: z.enum(["INDIVIDUAL", "COMPANY"]),
		relationshipRole: z.enum([
			"DIRECTOR",
			"DESIGNATED_PARTNER",
			"PARTNER",
			"SHAREHOLDER",
			"AUTHORIZED_SIGNATORY",
			"SPOUSE",
			"HUF_KARTA",
			"HUF_COPARCENER",
			"TRUSTEE",
			"PROPRIETOR",
			"FAMILY_MEMBER",
		]),
	},
).omit({
	id: true,
	createdAt: true,
	updatedAt: true,
});

export type CaClientRelationship = typeof caClientRelationships.$inferSelect;
export type InsertCaClientRelationship =
	typeof caClientRelationships.$inferInsert;
