import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  boolean,
  integer,
  jsonb,
  decimal,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { users } from "./users";

/**
 * Institutional Legal Library: Bare Acts & Statutory Provisions
 * Covers Criminal (BNS/BNSS/BSA + IPC/CrPC/IEA crosswalk), Civil, Commercial,
 * Constitutional, Arbitration, Insolvency, Consumer, Family, Labour & SEBI/Regulatory.
 */
export const legalStatutes = pgTable(
  "legal_statutes",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    actCode: varchar("act_code", { length: 60 }).notNull(),
    actName: text("act_name").notNull(),
    sectionNumber: varchar("section_number", { length: 80 }).notNull(),
    title: text("title").notNull(),
    domain: varchar("domain", { length: 40 }).notNull(),
    legacyEquivalent: varchar("legacy_equivalent", { length: 160 }),
    summary: text("summary").notNull(),
    fullText: text("full_text").notNull(),
    ingredients: jsonb("ingredients").$type<string[]>().default([]),
    punishmentOrRelief: text("punishment_or_relief"),
    cognizableStatus: varchar("cognizable_status", { length: 60 }),
    bailableStatus: varchar("bailable_status", { length: 60 }),
    triableBy: varchar("triable_by", { length: 120 }),
    limitationPeriod: varchar("limitation_period", { length: 160 }),
    tags: jsonb("tags").$type<string[]>().default([]),
    isActive: boolean("is_active").default(true),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    index("idx_legal_statutes_domain").on(table.domain),
    index("idx_legal_statutes_act").on(table.actCode),
  ],
);

/**
 * Institutional Case-Law Citator & Judicial Precedents
 */
export const legalPrecedents = pgTable(
  "legal_precedents",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    caseTitle: text("case_title").notNull(),
    citation: varchar("citation", { length: 180 }).notNull().unique(),
    equivalentCitations: jsonb("equivalent_citations").$type<string[]>().default([]),
    court: varchar("court", { length: 140 }).notNull(),
    benchStrength: varchar("bench_strength", { length: 80 }),
    judgementDate: varchar("judgement_date", { length: 20 }),
    domain: varchar("domain", { length: 40 }).notNull(),
    statutesInvoked: jsonb("statutes_invoked").$type<string[]>().default([]),
    ratioDecidendi: text("ratio_decidendi").notNull(),
    headnotes: text("headnotes").notNull(),
    treatmentStatus: varchar("treatment_status", { length: 40 })
      .notNull()
      .default("good_law"),
    citedByCount: integer("cited_by_count").default(0),
    keyPrinciples: jsonb("key_principles").$type<string[]>().default([]),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    index("idx_legal_precedents_domain").on(table.domain),
    index("idx_legal_precedents_treatment").on(table.treatmentStatus),
  ],
);

/**
 * Institutional Legal Problem-Solver Playbooks
 * Step-by-step procedural & evidentiary decision matrices across civil, criminal,
 * commercial, constitutional, arbitration, and regulatory disputes.
 */
export const legalProblemSolvers = pgTable(
  "legal_problem_solvers",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    playbookCode: varchar("playbook_code", { length: 80 }).notNull().unique(),
    title: text("title").notNull(),
    domain: varchar("domain", { length: 40 }).notNull(),
    subCategory: varchar("sub_category", { length: 80 }).notNull(),
    applicableFor: varchar("applicable_for", { length: 60 }).notNull().default("both"),
    jurisdictionForum: text("jurisdiction_forum").notNull(),
    limitationSummary: text("limitation_summary").notNull(),
    statutesInvolved: jsonb("statutes_involved").$type<string[]>().default([]),
    essentialElements: jsonb("essential_elements").$type<string[]>().default([]),
    proceduralSteps: jsonb("procedural_steps").$type<string[]>().default([]),
    evidenceChecklist: jsonb("evidence_checklist").$type<string[]>().default([]),
    defenseOrCounterAngles: jsonb("defense_or_counter_angles").$type<string[]>().default([]),
    commonPitfalls: jsonb("common_pitfalls").$type<string[]>().default([]),
    linkedCitations: jsonb("linked_citations").$type<string[]>().default([]),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [index("idx_legal_playbooks_domain").on(table.domain)],
);

/**
 * Advocate Private Matter & Hearing Workspace (Strictly isolated per Advocate)
 */
export const legalAdvocateMatters = pgTable(
  "legal_advocate_matters",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    advocateUserId: varchar("advocate_user_id")
      .references(() => users.id)
      .notNull(),
    matterNumber: varchar("matter_number", { length: 60 }).notNull().unique(),
    title: text("title").notNull(),
    domain: varchar("domain", { length: 40 }).notNull(),
    courtForum: varchar("court_forum", { length: 180 }).notNull(),
    caseNumber: varchar("case_number", { length: 120 }),
    clientAlias: varchar("client_alias", { length: 180 }),
    opposingParty: varchar("opposing_party", { length: 180 }),
    partyRole: varchar("party_role", { length: 60 }).default("petitioner"),
    stage: varchar("stage", { length: 120 }).default("intake"),
    nextHearingDate: varchar("next_hearing_date", { length: 20 }),
    limitationDeadline: varchar("limitation_deadline", { length: 20 }),
    statutesInvolved: jsonb("statutes_involved").$type<string[]>().default([]),
    strategyNotes: text("strategy_notes"),
    aiBriefSummary: text("ai_brief_summary"),
    status: varchar("status", { length: 40 }).notNull().default("active"),
    source: varchar("source", { length: 20 }).notNull().default("api"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    index("idx_advocate_matters_owner").on(table.advocateUserId),
    index("idx_advocate_matters_domain").on(table.domain),
  ],
);

/**
 * Legal AI Problem Solver & Pleading Audit Logs (FASP-AI v1.0)
 */
export const legalResearchLogs = pgTable("legal_research_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id),
  userRole: varchar("user_role", { length: 30 }).notNull().default("advocate"),
  toolType: varchar("tool_type", { length: 40 }).notNull(),
  domain: varchar("domain", { length: 40 }),
  queryPrompt: text("query_prompt").notNull(),
  statutesCited: jsonb("statutes_cited").$type<string[]>().default([]),
  precedentsCited: jsonb("precedents_cited").$type<string[]>().default([]),
  outputSummary: text("output_summary").notNull(),
  confidenceScore: decimal("confidence_score", { precision: 5, scale: 2 }).notNull(),
  modelVersion: varchar("model_version", { length: 60 })
    .notNull()
    .default("FASP-LEGAL-AI-v1.0"),
  mandatoryDisclaimer: text("mandatory_disclaimer").notNull(),
  timestamp: timestamp("timestamp").defaultNow(),
});

export const insertLegalStatuteSchema = createInsertSchema(legalStatutes);
export const insertLegalPrecedentSchema = createInsertSchema(legalPrecedents);
export const insertLegalProblemSolverSchema = createInsertSchema(legalProblemSolvers);
export const insertLegalAdvocateMatterSchema = createInsertSchema(legalAdvocateMatters);
export const insertLegalResearchLogSchema = createInsertSchema(legalResearchLogs);

export type LegalStatute = typeof legalStatutes.$inferSelect;
export type LegalPrecedent = typeof legalPrecedents.$inferSelect;
export type LegalProblemSolver = typeof legalProblemSolvers.$inferSelect;
export type LegalAdvocateMatter = typeof legalAdvocateMatters.$inferSelect;
export type LegalResearchLog = typeof legalResearchLogs.$inferSelect;
