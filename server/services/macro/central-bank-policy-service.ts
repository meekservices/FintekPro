/**
 * @file central-bank-policy-service.ts
 * @description Canonical Single Source of Truth (SSOT) for Central Bank Monetary Policy Rates.
 *
 * Maintains authoritative monetary policy decisions (RBI MPC, US FOMC, ECB, BOJ, BOE) in
 * PostgreSQL (`central_bank_policy_rates`) with L1/L2 stateless distributed caching,
 * automated feed synchronization (RBI homepage + US FRED DFF), admin decision recording,
 * and write-through propagation to `golden_prices`, `admin_settings`, and downstream caches.
 *
 * Consumers:
 *   - Domestic Market Intelligence Engine (DMIE)
 *   - Global Market Intelligence Engine (GMIE) & MSCI Country Profiles
 *   - Central Macro Context Bus (CMCB)
 *   - Golden Pricing Engine (GPE)
 *   - CCIL Market Service & Indian Bond Service
 *   - AI Portfolio Optimizer & Market Brief Engine
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0
 */

import { EventEmitter } from "events";
import { db } from "../../db";
import { centralBankPolicyRates, adminSettings } from "@shared/schema";
import { and, desc, eq, sql } from "drizzle-orm";
import { logger } from "../../logger";
import { distributedCache } from "../../utils/distributed-cache";
import { telemetryBus } from "../engine-telemetry-bus";
import type { RbiPolicyStance } from "../indian-bond-service";

export const CBPR_SERVICE_VERSION = "CBPR-v1.0.0";

const CBPR_CACHE_KEY = "market:central_bank:policy_rates:v1";
const CBPR_CACHE_TTL_SECONDS = 900; // 15 minutes
const DMIE_CACHE_KEY = "market:dmie:report:v2";
const CCIL_CACHE_KEY = "market:ccil:sovereign:benchmarks:v1";

export type CentralBankCode = "RBI" | "FED" | "ECB" | "BOJ" | "BOE";

export type PolicyRateSource =
  | "admin_manual"
  | "rbi_scrape"
  | "fred_api"
  | "cron"
  | "api"
  | "system";

export interface CentralBankPolicySnapshot {
  centralBank: CentralBankCode;
  countryCode: string;
  currency: string;
  rateName: string;
  effectiveDate: string;
  policyRatePct: number;
  corridorLowerPct: number | null;
  corridorUpperPct: number | null;
  previousRatePct: number | null;
  changeBps: number;
  crrPct: number | null;
  slrPct: number | null;
  bankRatePct: number | null;
  policyStance: RbiPolicyStance;
  voteSplit: string | null;
  nextMeetingDate: string | null;
  meetingNotes: string | null;
  isCurrent: boolean;
  updatedBy: string;
  source: PolicyRateSource;
  updatedAt: string;
}

export interface RecordPolicyDecisionInput {
  centralBank: CentralBankCode;
  effectiveDate: string; // YYYY-MM-DD
  policyRatePct: number;
  corridorLowerPct?: number | null;
  corridorUpperPct?: number | null;
  previousRatePct?: number | null;
  changeBps?: number;
  crrPct?: number | null;
  slrPct?: number | null;
  bankRatePct?: number | null;
  policyStance: RbiPolicyStance;
  voteSplit?: string | null;
  nextMeetingDate?: string | null;
  meetingNotes?: string | null;
  updatedBy?: string;
  source?: PolicyRateSource;
  metadata?: Record<string, unknown>;
}

/**
 * Authoritative baseline catalog (verified Dec 4, 2026).
 * Auto-seeded into `central_bank_policy_rates` on cold boot and acts as resilient fallback if DB is unreachable.
 */
export const AUTHORITATIVE_POLICY_RATES: Record<CentralBankCode, CentralBankPolicySnapshot> = {
  RBI: {
    centralBank: "RBI",
    countryCode: "IN",
    currency: "INR",
    rateName: "Policy Repo Rate",
    effectiveDate: "2026-12-04",
    policyRatePct: 6.00,
    corridorLowerPct: 5.75, // SDF
    corridorUpperPct: 6.25, // MSF
    previousRatePct: 5.50,
    changeBps: 50,
    crrPct: 3.00,
    slrPct: 18.00,
    bankRatePct: 6.25,
    policyStance: "CALIBRATED_TIGHTENING",
    voteSplit: "5-1",
    nextMeetingDate: "2027-02-05",
    meetingNotes: "RBI MPC hiked Policy Repo Rate by +50 bps to 6.00% amid Oct 2026 CPI breach (6.09%) and strong 7.9% Q2 FY27 GDP.",
    isCurrent: true,
    updatedBy: "SYSTEM",
    source: "system",
    updatedAt: "2026-12-04T10:00:00.000Z",
  },
  FED: {
    centralBank: "FED",
    countryCode: "US",
    currency: "USD",
    rateName: "Federal Funds Target Rate",
    effectiveDate: "2026-09-18",
    policyRatePct: 3.875, // Midpoint of 3.75% - 4.00% target range
    corridorLowerPct: 3.75,
    corridorUpperPct: 4.00,
    previousRatePct: 3.625,
    changeBps: 25,
    crrPct: null,
    slrPct: null,
    bankRatePct: null,
    policyStance: "CALIBRATED_TIGHTENING",
    voteSplit: "11-1",
    nextMeetingDate: "2026-12-09",
    meetingNotes: "FOMC target range 3.75%–4.00% following +25 bps hike in Sep 2026; Dec 8–9 FOMC meeting upcoming.",
    isCurrent: true,
    updatedBy: "SYSTEM",
    source: "system",
    updatedAt: "2026-12-04T10:00:00.000Z",
  },
  ECB: {
    centralBank: "ECB",
    countryCode: "EU",
    currency: "EUR",
    rateName: "Deposit Facility Rate",
    effectiveDate: "2026-10-29",
    policyRatePct: 2.50,
    corridorLowerPct: 2.50,
    corridorUpperPct: 2.65, // Main Refinancing Operations
    previousRatePct: 2.50,
    changeBps: 0,
    crrPct: null,
    slrPct: null,
    bankRatePct: null,
    policyStance: "NEUTRAL",
    voteSplit: null,
    nextMeetingDate: "2026-12-17",
    meetingNotes: "ECB Deposit Facility held at 2.50% (MRO 2.65%) in Oct 2026; Dec 17 Governing Council meeting ahead.",
    isCurrent: true,
    updatedBy: "SYSTEM",
    source: "system",
    updatedAt: "2026-12-04T10:00:00.000Z",
  },
  BOJ: {
    centralBank: "BOJ",
    countryCode: "JP",
    currency: "JPY",
    rateName: "Uncollateralized Overnight Call Rate",
    effectiveDate: "2026-10-31",
    policyRatePct: 1.25,
    corridorLowerPct: null,
    corridorUpperPct: null,
    previousRatePct: 1.25,
    changeBps: 0,
    crrPct: null,
    slrPct: null,
    bankRatePct: null,
    policyStance: "CALIBRATED_TIGHTENING",
    voteSplit: null,
    nextMeetingDate: "2026-12-18",
    meetingNotes: "BOJ policy rate at 1.25%; Dec 17–18 MPM meeting closely watched for potential +25 bps normalization.",
    isCurrent: true,
    updatedBy: "SYSTEM",
    source: "system",
    updatedAt: "2026-12-04T10:00:00.000Z",
  },
  BOE: {
    centralBank: "BOE",
    countryCode: "GB",
    currency: "GBP",
    rateName: "Official Bank Rate",
    effectiveDate: "2026-11-05",
    policyRatePct: 4.00,
    corridorLowerPct: null,
    corridorUpperPct: null,
    previousRatePct: 3.75,
    changeBps: 25,
    crrPct: null,
    slrPct: null,
    bankRatePct: null,
    policyStance: "CALIBRATED_TIGHTENING",
    voteSplit: null,
    nextMeetingDate: "2026-12-17",
    meetingNotes: "BOE MPC hiked Bank Rate +25 bps to 4.00% in Nov 2026; Dec 17 meeting upcoming.",
    isCurrent: true,
    updatedBy: "SYSTEM",
    source: "system",
    updatedAt: "2026-12-04T10:00:00.000Z",
  },
};

const BANK_META: Record<CentralBankCode, { countryCode: string; currency: string; rateName: string }> = {
  RBI: { countryCode: "IN", currency: "INR", rateName: "Policy Repo Rate" },
  FED: { countryCode: "US", currency: "USD", rateName: "Federal Funds Target Rate" },
  ECB: { countryCode: "EU", currency: "EUR", rateName: "Deposit Facility Rate" },
  BOJ: { countryCode: "JP", currency: "JPY", rateName: "Uncollateralized Overnight Call Rate" },
  BOE: { countryCode: "GB", currency: "GBP", rateName: "Official Bank Rate" },
};

let _tableEnsured = false;

async function ensureCentralBankPolicyRatesTable(): Promise<void> {
  if (_tableEnsured) return;
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS central_bank_policy_rates (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        central_bank VARCHAR(16) NOT NULL,
        country_code VARCHAR(8) NOT NULL,
        currency VARCHAR(8) NOT NULL,
        rate_name VARCHAR(64) NOT NULL,
        effective_date DATE NOT NULL,
        policy_rate_pct NUMERIC(6, 3) NOT NULL,
        corridor_lower_pct NUMERIC(6, 3),
        corridor_upper_pct NUMERIC(6, 3),
        previous_rate_pct NUMERIC(6, 3),
        change_bps INTEGER NOT NULL DEFAULT 0,
        crr_pct NUMERIC(6, 3),
        slr_pct NUMERIC(6, 3),
        bank_rate_pct NUMERIC(6, 3),
        policy_stance VARCHAR(40) NOT NULL,
        vote_split VARCHAR(24),
        next_meeting_date DATE,
        meeting_notes TEXT,
        is_current BOOLEAN NOT NULL DEFAULT TRUE,
        updated_by VARCHAR(64) DEFAULT 'SYSTEM',
        source VARCHAR(24) NOT NULL DEFAULT 'system',
        metadata JSONB,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_cbpr_bank_effective_unique
        ON central_bank_policy_rates (central_bank, effective_date);
      CREATE INDEX IF NOT EXISTS idx_cbpr_bank_current
        ON central_bank_policy_rates (central_bank, is_current);
      CREATE INDEX IF NOT EXISTS idx_cbpr_effective_date
        ON central_bank_policy_rates (effective_date);
    `);
    _tableEnsured = true;
  } catch (err: any) {
    logger.debug("[CentralBankPolicyService] Table ensure skipped:", { error: err?.message });
  }
}

function rowToSnapshot(r: any): CentralBankPolicySnapshot {
  return {
    centralBank: String(r.centralBank ?? r.central_bank) as CentralBankCode,
    countryCode: String(r.countryCode ?? r.country_code),
    currency: String(r.currency),
    rateName: String(r.rateName ?? r.rate_name),
    effectiveDate: String(r.effectiveDate ?? r.effective_date).slice(0, 10),
    policyRatePct: parseFloat(String(r.policyRatePct ?? r.policy_rate_pct)),
    corridorLowerPct:
      (r.corridorLowerPct ?? r.corridor_lower_pct) != null
        ? parseFloat(String(r.corridorLowerPct ?? r.corridor_lower_pct))
        : null,
    corridorUpperPct:
      (r.corridorUpperPct ?? r.corridor_upper_pct) != null
        ? parseFloat(String(r.corridorUpperPct ?? r.corridor_upper_pct))
        : null,
    previousRatePct:
      (r.previousRatePct ?? r.previous_rate_pct) != null
        ? parseFloat(String(r.previousRatePct ?? r.previous_rate_pct))
        : null,
    changeBps: Number(r.changeBps ?? r.change_bps ?? 0),
    crrPct: (r.crrPct ?? r.crr_pct) != null ? parseFloat(String(r.crrPct ?? r.crr_pct)) : null,
    slrPct: (r.slrPct ?? r.slr_pct) != null ? parseFloat(String(r.slrPct ?? r.slr_pct)) : null,
    bankRatePct:
      (r.bankRatePct ?? r.bank_rate_pct) != null
        ? parseFloat(String(r.bankRatePct ?? r.bank_rate_pct))
        : null,
    policyStance: String(r.policyStance ?? r.policy_stance) as RbiPolicyStance,
    voteSplit: (r.voteSplit ?? r.vote_split) ? String(r.voteSplit ?? r.vote_split) : null,
    nextMeetingDate:
      (r.nextMeetingDate ?? r.next_meeting_date)
        ? String(r.nextMeetingDate ?? r.next_meeting_date).slice(0, 10)
        : null,
    meetingNotes: (r.meetingNotes ?? r.meeting_notes) ? String(r.meetingNotes ?? r.meeting_notes) : null,
    isCurrent: Boolean(r.isCurrent ?? r.is_current),
    updatedBy: String(r.updatedBy ?? r.updated_by ?? "SYSTEM"),
    source: String(r.source ?? "system") as PolicyRateSource,
    updatedAt:
      (r.updatedAt ?? r.updated_at)
        ? new Date(r.updatedAt ?? r.updated_at).toISOString()
        : new Date().toISOString(),
  };
}

export class CentralBankPolicyService extends EventEmitter {
  /**
   * Retrieves the active policy rate snapshot for a single central bank (e.g. "RBI" or "FED").
   *
   * Purpose: Single authoritative lookup for all downstream quant, macro, and pricing engines.
   * Inputs:  centralBank ('RBI' | 'FED' | 'ECB' | 'BOJ' | 'BOE'), forceRefresh (bypass cache).
   * Outputs: CentralBankPolicySnapshot.
   * Edge cases: Falls back deterministically to AUTHORITATIVE_POLICY_RATES when DB is offline.
   */
  async getActiveRate(
    centralBank: CentralBankCode,
    forceRefresh = false
  ): Promise<CentralBankPolicySnapshot> {
    const all = await this.getAllActiveRates(forceRefresh);
    return all[centralBank] ?? AUTHORITATIVE_POLICY_RATES[centralBank];
  }

  /**
   * Retrieves all active central bank policy rates from L1/L2 cache or PostgreSQL.
   * Auto-seeds baseline rates if the table is empty.
   *
   * Purpose: Provides unified global central bank policy table in a single query.
   * Inputs:  forceRefresh (bypass distributed cache).
   * Outputs: Record<CentralBankCode, CentralBankPolicySnapshot>.
   * Edge cases: Offline DB falls back gracefully to AUTHORITATIVE_POLICY_RATES.
   */
  async getAllActiveRates(
    forceRefresh = false
  ): Promise<Record<CentralBankCode, CentralBankPolicySnapshot>> {
    if (!forceRefresh) {
      try {
        const cached =
          await distributedCache.getJson<Record<CentralBankCode, CentralBankPolicySnapshot>>(
            CBPR_CACHE_KEY
          );
        if (cached && cached.RBI && cached.FED) {
          return cached;
        }
      } catch {
        // Proceed to DB
      }
    }

    const result: Record<CentralBankCode, CentralBankPolicySnapshot> = {
      RBI: { ...AUTHORITATIVE_POLICY_RATES.RBI },
      FED: { ...AUTHORITATIVE_POLICY_RATES.FED },
      ECB: { ...AUTHORITATIVE_POLICY_RATES.ECB },
      BOJ: { ...AUTHORITATIVE_POLICY_RATES.BOJ },
      BOE: { ...AUTHORITATIVE_POLICY_RATES.BOE },
    };

    try {
      await ensureCentralBankPolicyRatesTable();
      let rows = await Promise.race([
        db
          .select()
          .from(centralBankPolicyRates)
          .where(eq(centralBankPolicyRates.isCurrent, true))
          .orderBy(desc(centralBankPolicyRates.effectiveDate)),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 600)),
      ]);

      if (rows && rows.length === 0) {
        await this.seedBaselineRates();
        rows = await db
          .select()
          .from(centralBankPolicyRates)
          .where(eq(centralBankPolicyRates.isCurrent, true))
          .orderBy(desc(centralBankPolicyRates.effectiveDate));
      }

      if (rows && rows.length > 0) {
        const seen = new Set<string>();
        for (const row of rows) {
          const code = row.centralBank as CentralBankCode;
          if (!seen.has(code) && code in result) {
            const snap = rowToSnapshot(row);
            // Guard against stale DB rows older than verified catalog baseline unless admin_manual
            const baseline = AUTHORITATIVE_POLICY_RATES[code];
            if (snap.effectiveDate >= baseline.effectiveDate || snap.source === "admin_manual") {
              result[code] = snap;
            }
            seen.add(code);
          }
        }
      }
    } catch (err: any) {
      logger.debug("[CentralBankPolicyService] DB read fallback to authoritative catalog:", {
        error: err?.message,
      });
    }

    await distributedCache.setJson(CBPR_CACHE_KEY, result, CBPR_CACHE_TTL_SECONDS).catch(() => {});
    return result;
  }

  /**
   * Records a new or updated central bank policy rate decision (idempotent on bank + effectiveDate).
   *
   * Purpose: Authoritative write path for both Admin MPC/FOMC updates and automated rate syncs.
   *          Propagates write-through updates to `golden_prices`, `admin_settings`, and invalidates caches.
   * Inputs:  RecordPolicyDecisionInput.
   * Outputs: Persisted CentralBankPolicySnapshot.
   * Edge cases: Validates sane rate bounds (-2% to 25%); computes changeBps from previous decision if omitted.
   */
  async recordPolicyDecision(input: RecordPolicyDecisionInput): Promise<CentralBankPolicySnapshot> {
    const t0 = Date.now();
    const bank = input.centralBank;
    const meta = BANK_META[bank];

    if (!meta) {
      throw new Error(`Unsupported central bank code: ${String(bank)}`);
    }
    if (!Number.isFinite(input.policyRatePct) || input.policyRatePct < -2 || input.policyRatePct > 25) {
      throw new Error(`Invalid policyRatePct (${input.policyRatePct}): must be between -2% and 25%`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveDate)) {
      throw new Error(`Invalid effectiveDate (${input.effectiveDate}): expected YYYY-MM-DD`);
    }

    const updatedBy = input.updatedBy ?? "SYSTEM";
    const source: PolicyRateSource = input.source ?? "admin_manual";

    let previousRate = input.previousRatePct ?? null;
    let changeBps = input.changeBps;

    await ensureCentralBankPolicyRatesTable();

    // Look up prior rate if previousRatePct / changeBps not supplied
    if (previousRate === null || typeof changeBps !== "number") {
      try {
        const priorRows = await db
          .select()
          .from(centralBankPolicyRates)
          .where(eq(centralBankPolicyRates.centralBank, bank))
          .orderBy(desc(centralBankPolicyRates.effectiveDate))
          .limit(2);

        const prior = priorRows.find((r) => String(r.effectiveDate).slice(0, 10) !== input.effectiveDate);
        if (prior) {
          previousRate = previousRate ?? parseFloat(String(prior.policyRatePct));
        } else {
          previousRate = previousRate ?? AUTHORITATIVE_POLICY_RATES[bank].policyRatePct;
        }
      } catch {
        previousRate = previousRate ?? AUTHORITATIVE_POLICY_RATES[bank].policyRatePct;
      }
      if (typeof changeBps !== "number") {
        changeBps = Math.round((input.policyRatePct - previousRate) * 100);
      }
    }

    // Derive default RBI corridor bounds if omitted
    const corridorLower =
      input.corridorLowerPct !== undefined
        ? input.corridorLowerPct
        : bank === "RBI"
          ? Number((input.policyRatePct - 0.25).toFixed(3))
          : null;
    const corridorUpper =
      input.corridorUpperPct !== undefined
        ? input.corridorUpperPct
        : bank === "RBI"
          ? Number((input.policyRatePct + 0.25).toFixed(3))
          : null;
    const bankRate =
      input.bankRatePct !== undefined
        ? input.bankRatePct
        : bank === "RBI"
          ? corridorUpper
          : null;

    const nowIso = new Date().toISOString();

    try {
      // Clear is_current on older records and upsert this decision
      await db
        .update(centralBankPolicyRates)
        .set({ isCurrent: false, updatedAt: new Date() })
        .where(
          and(
            eq(centralBankPolicyRates.centralBank, bank),
            sql`${centralBankPolicyRates.effectiveDate} < ${input.effectiveDate}::date`
          )
        );

      // Determine whether this decision is the latest effective date for this bank
      const latestAfter = await db
        .select({ effectiveDate: centralBankPolicyRates.effectiveDate })
        .from(centralBankPolicyRates)
        .where(eq(centralBankPolicyRates.centralBank, bank))
        .orderBy(desc(centralBankPolicyRates.effectiveDate))
        .limit(1);

      const isLatest =
        latestAfter.length === 0 ||
        input.effectiveDate >= String(latestAfter[0].effectiveDate).slice(0, 10);

      await db
        .insert(centralBankPolicyRates)
        .values({
          centralBank: bank,
          countryCode: meta.countryCode,
          currency: meta.currency,
          rateName: meta.rateName,
          effectiveDate: input.effectiveDate,
          policyRatePct: input.policyRatePct.toFixed(3),
          corridorLowerPct: corridorLower != null ? corridorLower.toFixed(3) : null,
          corridorUpperPct: corridorUpper != null ? corridorUpper.toFixed(3) : null,
          previousRatePct: previousRate != null ? previousRate.toFixed(3) : null,
          changeBps,
          crrPct: input.crrPct != null ? input.crrPct.toFixed(3) : null,
          slrPct: input.slrPct != null ? input.slrPct.toFixed(3) : null,
          bankRatePct: bankRate != null ? bankRate.toFixed(3) : null,
          policyStance: input.policyStance,
          voteSplit: input.voteSplit ?? null,
          nextMeetingDate: input.nextMeetingDate ?? null,
          meetingNotes: input.meetingNotes ?? null,
          isCurrent: isLatest,
          updatedBy,
          source,
          metadata: input.metadata ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [centralBankPolicyRates.centralBank, centralBankPolicyRates.effectiveDate],
          set: {
            policyRatePct: input.policyRatePct.toFixed(3),
            corridorLowerPct: corridorLower != null ? corridorLower.toFixed(3) : null,
            corridorUpperPct: corridorUpper != null ? corridorUpper.toFixed(3) : null,
            previousRatePct: previousRate != null ? previousRate.toFixed(3) : null,
            changeBps,
            crrPct: input.crrPct != null ? input.crrPct.toFixed(3) : null,
            slrPct: input.slrPct != null ? input.slrPct.toFixed(3) : null,
            bankRatePct: bankRate != null ? bankRate.toFixed(3) : null,
            policyStance: input.policyStance,
            voteSplit: input.voteSplit ?? null,
            nextMeetingDate: input.nextMeetingDate ?? null,
            meetingNotes: input.meetingNotes ?? null,
            isCurrent: isLatest,
            updatedBy,
            source,
            metadata: input.metadata ?? null,
            updatedAt: new Date(),
          },
        });
    } catch (dbErr: any) {
      logger.error("[CentralBankPolicyService] Failed to persist policy decision", {
        event: "POLICY_RATE_PERSIST_FAILED",
        user_id: updatedBy,
        central_bank: bank,
        latency_ms: Date.now() - t0,
        status: "error",
        error: dbErr?.message,
      });
      throw dbErr;
    }

    const snapshot: CentralBankPolicySnapshot = {
      centralBank: bank,
      countryCode: meta.countryCode,
      currency: meta.currency,
      rateName: meta.rateName,
      effectiveDate: input.effectiveDate,
      policyRatePct: input.policyRatePct,
      corridorLowerPct: corridorLower,
      corridorUpperPct: corridorUpper,
      previousRatePct: previousRate,
      changeBps,
      crrPct: input.crrPct ?? null,
      slrPct: input.slrPct ?? null,
      bankRatePct: bankRate,
      policyStance: input.policyStance,
      voteSplit: input.voteSplit ?? null,
      nextMeetingDate: input.nextMeetingDate ?? null,
      meetingNotes: input.meetingNotes ?? null,
      isCurrent: true,
      updatedBy,
      source,
      updatedAt: nowIso,
    };

    // Write-through propagation to golden_prices, admin_settings, and downstream caches
    await this.propagateWriteThrough(snapshot).catch((err) => {
      logger.warn("[CentralBankPolicyService] Non-fatal write-through notice:", { error: err?.message });
    });

    const latencyMs = Date.now() - t0;
    logger.info("[CentralBankPolicyService] Policy decision recorded & propagated", {
      event: "POLICY_RATE_UPDATED",
      user_id: updatedBy,
      central_bank: bank,
      policy_rate_pct: snapshot.policyRatePct,
      change_bps: changeBps,
      stance: snapshot.policyStance,
      source,
      latency_ms: latencyMs,
      status: "success",
    });

    this.emit("POLICY_RATE_UPDATED", snapshot);

    telemetryBus.report({
      engineId: "central-bank-policy-service",
      engineName: "Central Bank Policy Rate SSOT",
      category: "Risk & Regime",
      reportedAt: nowIso,
      latencyMs,
      qualityScore: 99,
      itemsProcessed: 1,
      errorCount: 0,
      meta: {
        centralBank: bank,
        policyRatePct: snapshot.policyRatePct,
        changeBps,
        source,
      },
    });

    return snapshot;
  }

  /**
   * Returns paginated historical policy rate decisions for audit and rate-cycle visualization.
   */
  async getRateHistory(
    centralBank?: CentralBankCode,
    page = 1,
    limit = 25
  ): Promise<{ items: CentralBankPolicySnapshot[]; page: number; limit: number; total: number }> {
    const safePage = Math.max(1, Math.floor(page));
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const offset = (safePage - 1) * safeLimit;

    try {
      await ensureCentralBankPolicyRatesTable();
      const whereClause = centralBank ? eq(centralBankPolicyRates.centralBank, centralBank) : undefined;

      const [rows, countRes] = await Promise.all([
        whereClause
          ? db
              .select()
              .from(centralBankPolicyRates)
              .where(whereClause)
              .orderBy(desc(centralBankPolicyRates.effectiveDate))
              .limit(safeLimit)
              .offset(offset)
          : db
              .select()
              .from(centralBankPolicyRates)
              .orderBy(desc(centralBankPolicyRates.effectiveDate))
              .limit(safeLimit)
              .offset(offset),
        whereClause
          ? db
              .select({ count: sql<number>`count(*)::int` })
              .from(centralBankPolicyRates)
              .where(whereClause)
          : db.select({ count: sql<number>`count(*)::int` }).from(centralBankPolicyRates),
      ]);

      return {
        items: rows.map(rowToSnapshot),
        page: safePage,
        limit: safeLimit,
        total: Number(countRes[0]?.count ?? 0),
      };
    } catch {
      const fallbackItems = centralBank
        ? [AUTHORITATIVE_POLICY_RATES[centralBank]]
        : Object.values(AUTHORITATIVE_POLICY_RATES);
      return {
        items: fallbackItems,
        page: safePage,
        limit: safeLimit,
        total: fallbackItems.length,
      };
    }
  }

  /**
   * Automated sync job: checks live RBI homepage scrape and US FRED DFF feed.
   * Only records a new DB entry when a live rate differs from the active stored rate
   * (and never overwrites a same-day or newer `admin_manual` decision).
   */
  async syncAutomatedPolicyRates(): Promise<{
    rbi: CentralBankPolicySnapshot;
    fed: CentralBankPolicySnapshot;
    updatedBanks: CentralBankCode[];
  }> {
    const updatedBanks: CentralBankCode[] = [];
    const current = await this.getAllActiveRates(true);
    let rbiSnap = current.RBI;
    let fedSnap = current.FED;
    const today = new Date().toISOString().split("T")[0];

    // 1. Check live RBI scrape
    try {
      const { indianBondService } = await import("../indian-bond-service");
      const liveRbi = await indianBondService.getRBIPolicyRates(true);
      if (liveRbi.source === "rbi_scrape" && liveRbi.repoRate >= 3.0 && liveRbi.repoRate <= 15.0) {
        const isNewRate = Math.abs(liveRbi.repoRate - rbiSnap.policyRatePct) >= 0.01;
        const canOverride = !(rbiSnap.source === "admin_manual" && rbiSnap.effectiveDate >= today);
        if (isNewRate && canOverride) {
          rbiSnap = await this.recordPolicyDecision({
            centralBank: "RBI",
            effectiveDate: today,
            policyRatePct: liveRbi.repoRate,
            corridorLowerPct: liveRbi.sdfRate ?? Number((liveRbi.repoRate - 0.25).toFixed(2)),
            corridorUpperPct: liveRbi.msfRate,
            crrPct: liveRbi.crr,
            slrPct: liveRbi.slr,
            bankRatePct: liveRbi.bankRate,
            policyStance: liveRbi.stance ?? rbiSnap.policyStance,
            updatedBy: "SYSTEM_RBI_SCRAPER",
            source: "rbi_scrape",
          });
          updatedBanks.push("RBI");
        }
      }
    } catch (err: any) {
      logger.debug("[CentralBankPolicyService] Automated RBI sync notice:", { error: err?.message });
    }

    // 2. Check live US FRED Federal Funds rate
    try {
      const { fredCommodityService } = await import("../fred-commodity-service");
      const fredSnap = await fredCommodityService.getCommodityAndMacroSnapshot(true);
      const liveFed = fredSnap?.fedFundsRate?.rate;
      if (typeof liveFed === "number" && liveFed >= 0 && liveFed <= 15) {
        const isNewRate = Math.abs(liveFed - fedSnap.policyRatePct) >= 0.125;
        const canOverride = !(fedSnap.source === "admin_manual" && fedSnap.effectiveDate >= today);
        if (isNewRate && canOverride) {
          fedSnap = await this.recordPolicyDecision({
            centralBank: "FED",
            effectiveDate: today,
            policyRatePct: Number(liveFed.toFixed(3)),
            corridorLowerPct: Number((Math.floor(liveFed * 4) / 4).toFixed(3)),
            corridorUpperPct: Number((Math.floor(liveFed * 4) / 4 + 0.25).toFixed(3)),
            policyStance: liveFed > fedSnap.policyRatePct ? "CALIBRATED_TIGHTENING" : "ACCOMMODATIVE",
            updatedBy: "SYSTEM_FRED_SYNC",
            source: "fred_api",
          });
          updatedBanks.push("FED");
        }
      }
    } catch (err: any) {
      logger.debug("[CentralBankPolicyService] Automated FED sync notice:", { error: err?.message });
    }

    return { rbi: rbiSnap, fed: fedSnap, updatedBanks };
  }

  private async seedBaselineRates(): Promise<void> {
    for (const snap of Object.values(AUTHORITATIVE_POLICY_RATES)) {
      await db
        .insert(centralBankPolicyRates)
        .values({
          centralBank: snap.centralBank,
          countryCode: snap.countryCode,
          currency: snap.currency,
          rateName: snap.rateName,
          effectiveDate: snap.effectiveDate,
          policyRatePct: snap.policyRatePct.toFixed(3),
          corridorLowerPct: snap.corridorLowerPct != null ? snap.corridorLowerPct.toFixed(3) : null,
          corridorUpperPct: snap.corridorUpperPct != null ? snap.corridorUpperPct.toFixed(3) : null,
          previousRatePct: snap.previousRatePct != null ? snap.previousRatePct.toFixed(3) : null,
          changeBps: snap.changeBps,
          crrPct: snap.crrPct != null ? snap.crrPct.toFixed(3) : null,
          slrPct: snap.slrPct != null ? snap.slrPct.toFixed(3) : null,
          bankRatePct: snap.bankRatePct != null ? snap.bankRatePct.toFixed(3) : null,
          policyStance: snap.policyStance,
          voteSplit: snap.voteSplit,
          nextMeetingDate: snap.nextMeetingDate,
          meetingNotes: snap.meetingNotes,
          isCurrent: true,
          updatedBy: "SYSTEM_SEED",
          source: "system",
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        .onConflictDoNothing();
    }
  }

  private async propagateWriteThrough(snapshot: CentralBankPolicySnapshot): Promise<void> {
    const today = new Date().toISOString().split("T")[0];

    // 1. Invalidate L1/L2 caches across CBPR, DMIE, and CCIL immediately
    await Promise.allSettled([
      distributedCache.del(CBPR_CACHE_KEY),
      distributedCache.del(DMIE_CACHE_KEY),
      distributedCache.del(CCIL_CACHE_KEY),
    ]);

    // 2. Write-through into golden_prices so legacy EOD readers stay in sync
    if (snapshot.centralBank === "RBI") {
      const metadata = {
        indicator: "RBI Benchmark Policy Repo Rate",
        unit: "%",
        sdfRate: snapshot.corridorLowerPct,
        msfRate: snapshot.corridorUpperPct,
        bankRate: snapshot.bankRatePct,
        crr: snapshot.crrPct,
        slr: snapshot.slrPct,
        stance: snapshot.policyStance,
        changeBps: snapshot.changeBps,
        voteSplit: snapshot.voteSplit,
        asOf: snapshot.effectiveDate,
        origin: snapshot.source,
        source: "Reserve Bank of India",
      };
      const gpSource = snapshot.source === "admin_manual" ? "RBI_MPC_POLICY" : "RBI_LIVE_SCRAPE";

      for (const isin of ["MACRO_IN_REPO", "MACRO_RBI_REPO"]) {
        await db.execute(sql`
          INSERT INTO golden_prices (
            isin, symbol, price_date, asset_class, price,
            change_percent, source, confidence_score, is_validated, is_stale,
            is_flagged, currency, metadata, updated_at
          ) VALUES (
            ${isin}, 'REPO_RATE', ${today}, 'rate', ${snapshot.policyRatePct},
            ${snapshot.changeBps / 100}, ${gpSource}, 99,
            true, false, false, 'INR',
            ${JSON.stringify(metadata)}::jsonb, NOW()
          )
          ON CONFLICT (isin, price_date) DO UPDATE SET
            price = EXCLUDED.price,
            change_percent = EXCLUDED.change_percent,
            source = EXCLUDED.source,
            metadata = EXCLUDED.metadata,
            is_stale = false,
            updated_at = NOW();
        `);
      }

      // 3. Keep legacy admin_settings('rbi_repo_rate') decimal in sync for AI Portfolio Optimizer
      try {
        const decimalVal = (snapshot.policyRatePct / 100).toFixed(4);
        await db
          .insert(adminSettings)
          .values({
            key: "rbi_repo_rate",
            value: decimalVal,
            description: `RBI Policy Repo Rate (${snapshot.policyRatePct}% effective ${snapshot.effectiveDate}, ${snapshot.policyStance})`,
            updatedAt: new Date(),
          } as any)
          .onConflictDoUpdate({
            target: adminSettings.key,
            set: {
              value: decimalVal,
              updatedAt: new Date(),
            },
          });
      } catch {
        // Non-fatal if admin_settings schema differs in test/sandbox
      }
    } else if (snapshot.centralBank === "FED") {
      const metadata = {
        indicator: "US Federal Funds Rate Target",
        unit: "%",
        targetLower: snapshot.corridorLowerPct,
        targetUpper: snapshot.corridorUpperPct,
        stance: snapshot.policyStance,
        changeBps: snapshot.changeBps,
        asOf: snapshot.effectiveDate,
        origin: snapshot.source,
        source: "Federal Reserve",
      };
      for (const isin of ["MACRO_US_FED", "MACRO_FED_FUNDS"]) {
        await db.execute(sql`
          INSERT INTO golden_prices (
            isin, symbol, price_date, asset_class, price,
            change_percent, source, confidence_score, is_validated, is_stale,
            is_flagged, currency, metadata, updated_at
          ) VALUES (
            ${isin}, 'FED_FUNDS', ${today}, 'rate', ${snapshot.policyRatePct},
            ${snapshot.changeBps / 100}, 'FED_FOMC_POLICY', 99,
            true, false, false, 'USD',
            ${JSON.stringify(metadata)}::jsonb, NOW()
          )
          ON CONFLICT (isin, price_date) DO UPDATE SET
            price = EXCLUDED.price,
            change_percent = EXCLUDED.change_percent,
            source = EXCLUDED.source,
            metadata = EXCLUDED.metadata,
            is_stale = false,
            updated_at = NOW();
        `);
      }
    }
  }
}

export const centralBankPolicyService = new CentralBankPolicyService();
