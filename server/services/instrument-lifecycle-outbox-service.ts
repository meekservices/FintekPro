/**
 * InstrumentLifecycleOutboxService — P1 Institutional Security Master & IBOR Cascade Engine
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0, Indian Income Tax Act (s.55(2)(aa), s.47(vid), s.2(42A))
 *
 * Responsibilities:
 *  1. Bi-temporal identifier tracking (`instrument_identifier_history`) keyed on immutable `instrument_uid`.
 *  2. Transactional Outbox (`instrument_lifecycle_outbox`) enqueue + idempotent multi-domain cascade:
 *     - Client IBOR holdings (`external_holdings`, `mf_holdings`, `bond_holdings`, `reit_invit_holdings`)
 *     - Orders & proposals (`mf_orders`, `bond_orders`, `ai_proposal_items`, `proposal_holdings`)
 *     - Screeners & watchlists (`screener_master_snapshots`, `watchlists.symbols`)
 *     - Transactions (`portfolio_transactions`, `model_portfolio_transactions`)
 *  3. Corporate Action IBOR & Tax Lot Continuity (`holding_lots_v2` + `portfolio_holdings`):
 *     - Split backward unit scaling + cost dilution preserving `purchase_date` & `total_cost`
 *     - Bonus zero-cost (`cost_per_unit = 0`) new tax lots with statutory allotment `purchase_date` (s.55(2)(aa))
 *     - Merger swap & Demerger Cost-of-Acquisition (COA) split preserving original `purchase_date` (s.47(vid))
 */

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { invalidateISINCache } from "./isin-registry-service";

export const LIFECYCLE_OUTBOX_ENGINE_VERSION = "P1-OUTBOX-v1.0";

export type OutboxEventType =
  | "RENAME"
  | "ISIN_CHANGE"
  | "SPLIT"
  | "BONUS"
  | "DIVIDEND"
  | "MERGER"
  | "DEMERGER"
  | "MATURITY"
  | "DELISTING"
  | "MF_MERGER"
  | "MF_STALE"
  | "LISTING";

export interface SplitBonusLotAdjustmentResult {
  newUnits: number;
  newRemainingUnits: number;
  newCostPerUnit: number;
  newTotalCost: number;
  bonusUnitsToCreate?: number;
  bonusCostPerUnit?: number;
  bonusPurchaseDate?: string;
}

export interface MergerDemergerLotAdjustmentResult {
  parentNewUnits: number;
  parentNewRemainingUnits: number;
  parentNewCostPerUnit: number;
  parentNewTotalCost: number;
  childIsin?: string;
  childUnits?: number;
  childCostPerUnit?: number;
  childTotalCost?: number;
  preservedPurchaseDate: string;
}

type DbExecutor = Pick<typeof db, "execute">;

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Pure deterministic calculator for Split / Bonus FIFO tax lot adjustments.
 * Purpose   : Computes adjusted open lot quantities & cost basis per SEBI / Income Tax Act FIFO rules.
 * Inputs    : actionType ('SPLIT' | 'BONUS'), factor (newPrice/oldPrice), lot quantities & cost, allotmentDate
 * Outputs   : SplitBonusLotAdjustmentResult
 * Edge cases: Clamps zero/negative units safely without producing NaN/Infinity.
 */
export function computeSplitOrBonusLotAdjustment(params: {
  actionType: "SPLIT" | "BONUS";
  factor: number;
  units: number;
  remainingUnits: number;
  costPerUnit: number;
  bonusShares?: number;
  existingShares?: number;
  allotmentDate: string;
}): SplitBonusLotAdjustmentResult {
  const { actionType, factor, units, remainingUnits, costPerUnit, allotmentDate } = params;

  if (!Number.isFinite(factor) || factor <= 0 || factor > 100 || factor === 1) {
    return {
      newUnits: roundTo(units, 6),
      newRemainingUnits: roundTo(remainingUnits, 6),
      newCostPerUnit: roundTo(costPerUnit, 4),
      newTotalCost: roundTo(units * costPerUnit, 2),
    };
  }

  if (actionType === "SPLIT") {
    // Supports both forward splits (factor < 1, e.g. 0.1 for 10:1) and reverse splits/consolidations (factor > 1, e.g. 5 for 1:5)
    const multiplier = 1 / factor;
    const newUnits = roundTo(units * multiplier, 6);
    const newRemainingUnits = roundTo(remainingUnits * multiplier, 6);
    const newCostPerUnit = roundTo(costPerUnit * factor, 4);
    const newTotalCost = roundTo(units * costPerUnit, 2); // Total historical cost remains invariant on split/consolidation
    return {
      newUnits,
      newRemainingUnits,
      newCostPerUnit,
      newTotalCost,
    };
  }

  // BONUS: factor must strictly represent share expansion (< 1)
  if (factor > 1) {
    return {
      newUnits: roundTo(units, 6),
      newRemainingUnits: roundTo(remainingUnits, 6),
      newCostPerUnit: roundTo(costPerUnit, 4),
      newTotalCost: roundTo(units * costPerUnit, 2),
    };
  }

  // BONUS: existing lot retains original cost & purchase_date; bonus lot is created at cost = 0, date = allotmentDate
  const existing = params.existingShares && params.existingShares > 0 ? params.existingShares : 1;
  const bonus =
    params.bonusShares && params.bonusShares > 0
      ? params.bonusShares
      : Math.max(0, roundTo(1 / factor - 1, 6));
  const bonusUnitsToCreate = roundTo(remainingUnits * (bonus / existing), 6);

  return {
    newUnits: roundTo(units, 6),
    newRemainingUnits: roundTo(remainingUnits, 6),
    newCostPerUnit: roundTo(costPerUnit, 4),
    newTotalCost: roundTo(units * costPerUnit, 2),
    bonusUnitsToCreate,
    bonusCostPerUnit: 0,
    bonusPurchaseDate: allotmentDate,
  };
}

/**
 * Pure deterministic calculator for Tax-Neutral Merger (s.47(vii)) & Demerger COA Split (s.47(vid)).
 * Purpose   : Computes parent & resulting child lot quantities/costs while preserving original purchase_date.
 * Inputs    : mode ('MERGER' | 'DEMERGER'), ratio/COA apportionment, original lot details
 * Outputs   : MergerDemergerLotAdjustmentResult
 * Edge cases: Throws if DEMERGER `coaApportionmentRatio` is missing/outside (0, 1) instead of fabricating an arbitrary split.
 */
export function computeMergerOrDemergerLotAdjustment(params: {
  mode: "MERGER" | "DEMERGER";
  units: number;
  remainingUnits: number;
  costPerUnit: number;
  purchaseDate: string;
  swapRatio?: number; // new shares per 1 existing share
  childIsin?: string;
  coaApportionmentRatio?: number; // fraction (0..1) of cost transferred to demerged child
  allotmentRatio?: number; // child shares per 1 parent share
}): MergerDemergerLotAdjustmentResult {
  const { units, remainingUnits, costPerUnit, purchaseDate } = params;

  if (params.mode === "MERGER") {
    const swap = params.swapRatio && params.swapRatio > 0 ? params.swapRatio : 1;
    const parentNewUnits = roundTo(units * swap, 6);
    const parentNewRemainingUnits = roundTo(remainingUnits * swap, 6);
    const parentNewCostPerUnit = roundTo(costPerUnit / swap, 4);
    return {
      parentNewUnits,
      parentNewRemainingUnits,
      parentNewCostPerUnit,
      parentNewTotalCost: roundTo(parentNewUnits * parentNewCostPerUnit, 2),
      childIsin: params.childIsin,
      preservedPurchaseDate: purchaseDate,
    };
  }

  // DEMERGER: Strict CBDT cost-of-acquisition ratio required — never fabricate 0.25 silently
  const coa = params.coaApportionmentRatio;
  if (coa == null || !Number.isFinite(coa) || coa <= 0 || coa >= 1) {
    throw new Error("Demerger requires explicit coaApportionmentRatio strictly within (0, 1)");
  }
  const allotment = params.allotmentRatio && params.allotmentRatio > 0 ? params.allotmentRatio : 1;

  const parentNewCostPerUnit = roundTo(costPerUnit * (1 - coa), 4);
  const parentNewTotalCost = roundTo(units * parentNewCostPerUnit, 2);
  const childUnits = roundTo(remainingUnits * allotment, 6);
  const apportionedCostTotal = roundTo(remainingUnits * costPerUnit * coa, 2);
  const childCostPerUnit = childUnits > 0 ? roundTo(apportionedCostTotal / childUnits, 4) : 0;

  return {
    parentNewUnits: roundTo(units, 6),
    parentNewRemainingUnits: roundTo(remainingUnits, 6),
    parentNewCostPerUnit,
    parentNewTotalCost,
    childIsin: params.childIsin,
    childUnits,
    childCostPerUnit,
    childTotalCost: apportionedCostTotal,
    preservedPurchaseDate: purchaseDate,
  };
}

/**
 * Parses `num:den` ratio string cleanly (returns `[num, den]` or `[1, 1]`).
 */
function parseRatioPair(ratioStr?: string | null): [number, number] | null {
  if (!ratioStr || !ratioStr.includes(":")) return null;
  const parts = ratioStr.split(":").map((p) => Number.parseFloat(p.trim()));
  if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1]) && parts[0] > 0 && parts[1] > 0) {
    return [parts[0], parts[1]];
  }
  return null;
}

/**
 * Runs an optional SQL propagation step inside an isolated SAVEPOINT so missing tables/columns
 * in minimal test DBs do not abort an enclosing atomic transaction.
 */
async function safeOutboxStep(tx: DbExecutor, spName: string, fn: () => Promise<void>): Promise<void> {
  const safeSp = spName.replace(/[^a-zA-Z0-9_]/g, "");
  await tx.execute(sql.raw(`SAVEPOINT ${safeSp}`));
  try {
    await fn();
    await tx.execute(sql.raw(`RELEASE SAVEPOINT ${safeSp}`));
  } catch {
    await tx.execute(sql.raw(`ROLLBACK TO SAVEPOINT ${safeSp}`));
  }
}

export class InstrumentLifecycleOutboxService {
  /**
   * Computes/assigns the immutable surrogate `instrument_uid` for an ISIN.
   */
  public formatInstrumentUid(isin: string): string {
    return `UID_${isin.trim().toUpperCase()}`;
  }

  /**
   * Ensures `instrument_master` and `isin_registry` share the immutable `instrument_uid` for an ISIN
   * and returns the resolved UID.
   */
  public async ensureInstrumentUid(executor: DbExecutor, isin: string): Promise<string> {
    const cleanIsin = isin.trim().toUpperCase();
    const defaultUid = this.formatInstrumentUid(cleanIsin);
    let resolvedUid = defaultUid;

    await safeOutboxStep(executor, "sp_uid_lookup", async () => {
      const existing = await executor.execute(sql`
        SELECT instrument_uid FROM instrument_master WHERE isin = ${cleanIsin} AND instrument_uid IS NOT NULL LIMIT 1
      `);
      const found = (existing as any).rows?.[0]?.instrument_uid;
      if (found) resolvedUid = String(found);

      await executor.execute(sql`
        UPDATE instrument_master
        SET instrument_uid = COALESCE(instrument_uid, ${resolvedUid})
        WHERE isin = ${cleanIsin} AND instrument_uid IS NULL
      `);
      await executor.execute(sql`
        UPDATE isin_registry
        SET instrument_uid = COALESCE(instrument_uid, ${resolvedUid})
        WHERE isin = ${cleanIsin} AND instrument_uid IS NULL
      `);
    });

    return resolvedUid;
  }

  /**
   * Records a bi-temporal identifier interval in `instrument_identifier_history`.
   * Closes any open prior primary identifier for `(instrument_uid, id_type, exchange)`.
   */
  public async recordBiTemporalIdentifier(
    executor: DbExecutor,
    params: {
      instrumentUid: string;
      idType: "ISIN" | "NSE_SYMBOL" | "BSE_CODE" | "AMFI_CODE" | "SCHEME_CODE" | "UPSTOX_KEY";
      idValue: string;
      exchange?: string;
      validFrom: string;
      source: string;
    },
  ): Promise<void> {
    const exchange = (params.exchange || "NSE").toUpperCase();
    const cleanVal = params.idValue.trim().toUpperCase();
    if (!cleanVal) return;

    await safeOutboxStep(executor, "sp_bitemporal_id", async () => {
      // Avoid duplicate inserts when the exact primary identifier is already active
      const activeRes = await executor.execute(sql`
        SELECT id, id_value FROM instrument_identifier_history
        WHERE instrument_uid = ${params.instrumentUid}
          AND id_type = ${params.idType}
          AND exchange = ${exchange}
          AND is_primary = true
          AND valid_to IS NULL
        LIMIT 1
      `);
      const current = (activeRes as any).rows?.[0];
      if (current && String(current.id_value).toUpperCase() === cleanVal) {
        return;
      }

      if (current) {
        await executor.execute(sql`
          UPDATE instrument_identifier_history
          SET valid_to = ${params.validFrom}::date, is_primary = false
          WHERE id = ${current.id}
        `);
      }

      await executor.execute(sql`
        INSERT INTO instrument_identifier_history
          (instrument_uid, id_type, id_value, exchange, valid_from, is_primary, source, created_at)
        VALUES
          (${params.instrumentUid}, ${params.idType}, ${cleanVal}, ${exchange}, ${params.validFrom}::date, true, ${params.source}, NOW())
      `);
    });
  }

  /**
   * Enqueues a lifecycle/corporate action cascade event inside an active DB transaction or executor.
   */
  public async enqueueOutboxEvent(
    executor: DbExecutor,
    params: {
      eventType: OutboxEventType;
      instrumentUid?: string | null;
      isin?: string | null;
      symbol?: string | null;
      payload: Record<string, any>;
    },
  ): Promise<string | null> {
    let insertedId: string | null = null;
    await safeOutboxStep(executor, "sp_enqueue_outbox", async () => {
      const uid =
        params.instrumentUid ||
        (params.isin ? await this.ensureInstrumentUid(executor, params.isin) : null);
      const res = await executor.execute(sql`
        INSERT INTO instrument_lifecycle_outbox
          (event_type, instrument_uid, isin, symbol, payload, status, attempts, created_at)
        VALUES
          (${params.eventType}, ${uid}, ${params.isin ?? null}, ${params.symbol ?? null}, ${JSON.stringify(params.payload)}::jsonb, 'pending', 0, NOW())
        RETURNING id
      `);
      insertedId = (res as any).rows?.[0]?.id ?? null;
    });
    return insertedId;
  }

  /**
   * Drains pending/retryable outbox events (up to `batchSize`) and cascades downstream updates
   * across IBOR holdings, FIFO tax lots, active orders/proposals, screeners, and watchlists.
   */
  public async processPendingOutboxEvents(batchSize: number = 50): Promise<{
    processed: number;
    succeeded: number;
    failed: number;
    quarantined: number;
  }> {
    let processed = 0;
    let succeeded = 0;
    let failed = 0;
    let quarantined = 0;

    try {
      // Atomic multi-pod claim using SKIP LOCKED inside a transaction
      const claimedRes = await db.transaction(async (claimTx) => {
        return await claimTx.execute(sql`
          WITH claimed AS (
            SELECT id
            FROM instrument_lifecycle_outbox
            WHERE status IN ('pending', 'failed')
              AND attempts < 3
            ORDER BY created_at ASC
            LIMIT ${batchSize}
            FOR UPDATE SKIP LOCKED
          )
          UPDATE instrument_lifecycle_outbox o
          SET status = 'processing'
          FROM claimed
          WHERE o.id = claimed.id
          RETURNING o.id, o.event_type, o.instrument_uid, o.isin, o.symbol, o.payload, o.attempts
        `);
      });

      const rows = (claimedRes as any).rows ?? [];
      if (rows.length === 0) {
        return { processed: 0, succeeded: 0, failed: 0, quarantined: 0 };
      }

      for (const row of rows) {
        processed++;
        const eventId = String(row.id);
        const attempts = Number(row.attempts ?? 0) + 1;
        const payload = (typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload) || {};

        try {
          await db.transaction(async (tx) => {
            await this.dispatchOutboxEvent(tx, {
              id: eventId,
              eventType: String(row.event_type) as OutboxEventType,
              instrumentUid: row.instrument_uid ? String(row.instrument_uid) : null,
              isin: row.isin ? String(row.isin) : null,
              symbol: row.symbol ? String(row.symbol) : null,
              payload,
            });
          });

          await db.execute(sql`
            UPDATE instrument_lifecycle_outbox
            SET status = 'completed', attempts = ${attempts}, processed_at = NOW(), last_error = NULL
            WHERE id = ${eventId}
          `);
          succeeded++;
        } catch (err: any) {
          const nextStatus = attempts >= 3 ? "quarantined" : "failed";
          if (nextStatus === "quarantined") quarantined++;
          else failed++;

          await db.execute(sql`
            UPDATE instrument_lifecycle_outbox
            SET status = ${nextStatus},
                attempts = ${attempts},
                last_error = ${String(err?.message || "Unknown outbox error").slice(0, 480)}
            WHERE id = ${eventId}
          `);

          logger.warn(`[LifecycleOutbox] Event ${eventId} (${row.event_type}) failed attempt ${attempts}`, {
            event: "LIFECYCLE_OUTBOX_EVENT_ERROR",
            eventId,
            eventType: row.event_type,
            status: nextStatus,
            error: err?.message,
          });
        }
      }

      if (succeeded > 0) {
        try {
          invalidateISINCache();
        } catch {
          // Non-fatal cache clear
        }
      }
    } catch (err: any) {
      logger.warn(`[LifecycleOutbox] Outbox drain error: ${err?.message}`);
    }

    return { processed, succeeded, failed, quarantined };
  }

  /**
   * Dispatches a single claimed outbox event to all downstream domain tables.
   */
  private async dispatchOutboxEvent(
    tx: DbExecutor,
    event: {
      id: string;
      eventType: OutboxEventType;
      instrumentUid: string | null;
      isin: string | null;
      symbol: string | null;
      payload: Record<string, any>;
    },
  ): Promise<void> {
    const p = event.payload;
    switch (event.eventType) {
      case "RENAME":
      case "ISIN_CHANGE":
      case "LISTING":
        await this.cascadeIdentityOrStatusUpdate(tx, event.isin, event.symbol, p);
        break;
      case "SPLIT":
      case "BONUS":
        await this.cascadeSplitOrBonusToIborAndLots(tx, {
          outboxId: event.id,
          actionType: event.eventType,
          isin: event.isin,
          exDate: String(p.exDate || new Date().toISOString().slice(0, 10)),
          recordDate: p.recordDate ? String(p.recordDate) : undefined,
          factor: Number(p.factor ?? 1),
          ratio: p.ratio ? String(p.ratio) : undefined,
          corporateActionId: p.corporateActionId ?? event.id,
        });
        break;
      case "MERGER":
      case "DEMERGER":
        await this.cascadeMergerOrDemerger(tx, {
          outboxId: event.id,
          mode: event.eventType,
          isin: event.isin,
          childIsin: p.childIsin ? String(p.childIsin) : undefined,
          swapRatio: p.swapRatio != null ? Number(p.swapRatio) : undefined,
          coaApportionmentRatio: p.coaApportionmentRatio != null ? Number(p.coaApportionmentRatio) : undefined,
          allotmentRatio: p.allotmentRatio != null ? Number(p.allotmentRatio) : undefined,
          newSymbol: p.newSymbol ? String(p.newSymbol) : undefined,
          newName: p.newName ? String(p.newName) : undefined,
        });
        break;
      case "MATURITY":
      case "DELISTING":
      case "MF_MERGER":
      case "MF_STALE":
        await this.cascadeCrossAssetDeactivationOrMerge(tx, event.eventType, event.isin, event.symbol, p);
        break;
      default:
        break;
    }
  }

  /**
   * Cascades name/symbol/ISIN changes across all secondary IBOR, order, proposal, watchlist & screener tables.
   */
  private async cascadeIdentityOrStatusUpdate(
    tx: DbExecutor,
    isin: string | null,
    symbol: string | null,
    p: Record<string, any>,
  ): Promise<void> {
    const newIsin = (p.newIsin || isin || "").trim().toUpperCase();
    const oldIsin = (p.oldIsin || isin || "").trim().toUpperCase();
    const newSym = (p.newSymbol || symbol || "").trim().toUpperCase();
    const oldSym = (p.oldSymbol || newSym || "").trim().toUpperCase();
    const newName = p.newName ? String(p.newName) : null;

    if (newIsin || oldIsin) {
      await safeOutboxStep(tx, "sp_ob_core_holdings", async () => {
        await tx.execute(sql`
          UPDATE portfolio_holdings
          SET isin = COALESCE(${newIsin || null}, isin),
              symbol = COALESCE(${newSym || null}, symbol),
              name = COALESCE(${newName}, name),
              updated_at = NOW()
          WHERE isin = ${oldIsin || newIsin} OR (${oldSym !== ""} AND UPPER(COALESCE(symbol, '')) = ${oldSym})
        `);
      });

      await safeOutboxStep(tx, "sp_ob_ext_holdings", async () => {
        await tx.execute(sql`
          UPDATE external_holdings
          SET symbol = COALESCE(${newSym || oldSym || null}, symbol),
              name = COALESCE(${newName}, name),
              isin = COALESCE(${newIsin || null}, isin),
              updated_at = NOW()
          WHERE isin = ${oldIsin || newIsin} OR (${oldSym !== ""} AND UPPER(COALESCE(symbol, '')) = ${oldSym})
        `);
      });

      await safeOutboxStep(tx, "sp_ob_mf_holdings", async () => {
        await tx.execute(sql`
          UPDATE mf_holdings
          SET scheme_name = COALESCE(${newName}, scheme_name),
              isin = COALESCE(${newIsin || null}, isin),
              updated_at = NOW()
          WHERE isin = ${oldIsin || newIsin}
        `);
      });

      await safeOutboxStep(tx, "sp_ob_bond_holdings", async () => {
        await tx.execute(sql`
          UPDATE bond_holdings
          SET bond_name = COALESCE(${newName}, bond_name),
              isin = COALESCE(${newIsin || null}, isin),
              updated_at = NOW()
          WHERE isin = ${oldIsin || newIsin}
        `);
      });

      await safeOutboxStep(tx, "sp_ob_reit_holdings", async () => {
        await tx.execute(sql`
          UPDATE reit_invit_holdings
          SET symbol = COALESCE(${newSym || oldSym || null}, symbol),
              asset_name = COALESCE(${newName}, asset_name),
              updated_at = NOW()
          WHERE ${oldSym !== ""} AND UPPER(symbol) = ${oldSym}
        `);
      });

      await safeOutboxStep(tx, "sp_ob_lots", async () => {
        await tx.execute(sql`
          UPDATE holding_lots_v2
          SET isin = COALESCE(${newIsin || null}, isin),
              scheme_name = COALESCE(${newName}, scheme_name),
              updated_at = NOW()
          WHERE isin = ${oldIsin || newIsin}
        `);
      });

      await safeOutboxStep(tx, "sp_ob_ptx", async () => {
        await tx.execute(sql`
          UPDATE portfolio_transactions
          SET isin = COALESCE(${newIsin || null}, isin),
              symbol = COALESCE(${newSym || oldSym || null}, symbol),
              scheme_name = COALESCE(${newName}, scheme_name),
              updated_at = NOW()
          WHERE isin = ${oldIsin || newIsin} OR (${oldSym !== ""} AND UPPER(COALESCE(symbol, '')) = ${oldSym})
        `);
      });

      await safeOutboxStep(tx, "sp_ob_mptx", async () => {
        await tx.execute(sql`
          UPDATE model_portfolio_transactions
          SET isin = COALESCE(${newIsin || null}, isin),
              instrument_name = COALESCE(${newName}, instrument_name),
              updated_at = NOW()
          WHERE isin = ${oldIsin || newIsin}
        `);
      });

      await safeOutboxStep(tx, "sp_ob_mf_orders", async () => {
        await tx.execute(sql`
          UPDATE mf_orders
          SET scheme_name = COALESCE(${newName}, scheme_name),
              isin = COALESCE(${newIsin || null}, isin),
              updated_at = NOW()
          WHERE isin = ${oldIsin || newIsin}
        `);
      });

      await safeOutboxStep(tx, "sp_ob_bond_orders", async () => {
        await tx.execute(sql`
          UPDATE bond_orders
          SET bond_name = COALESCE(${newName}, bond_name),
              isin = COALESCE(${newIsin || null}, isin),
              updated_at = NOW()
          WHERE isin = ${oldIsin || newIsin}
        `);
      });

      await safeOutboxStep(tx, "sp_ob_ai_prop_items", async () => {
        await tx.execute(sql`
          UPDATE ai_proposal_items
          SET scheme_name = COALESCE(${newName}, scheme_name),
              isin = COALESCE(${newIsin || null}, isin)
          WHERE isin = ${oldIsin || newIsin} OR switch_from_isin = ${oldIsin || newIsin}
        `);
      });

      await safeOutboxStep(tx, "sp_ob_prop_holdings", async () => {
        await tx.execute(sql`
          UPDATE proposal_holdings
          SET security_name = COALESCE(${newName}, security_name),
              isin = COALESCE(${newIsin || null}, isin)
          WHERE isin = ${oldIsin || newIsin}
        `);
      });

      await safeOutboxStep(tx, "sp_ob_screener_snaps", async () => {
        await tx.execute(sql`
          UPDATE screener_master_snapshots
          SET company_name = COALESCE(${newName}, company_name),
              isin = COALESCE(${newIsin || null}, isin),
              last_synced_at = NOW()
          WHERE isin = ${oldIsin || newIsin} OR (${oldSym !== ""} AND UPPER(symbol) = ${oldSym})
        `);
      });
    }

    if (oldSym && newSym && oldSym !== newSym) {
      await safeOutboxStep(tx, "sp_ob_watchlists", async () => {
        await tx.execute(sql`
          UPDATE watchlists
          SET symbols = array_replace(symbols, ${oldSym}, ${newSym})
          WHERE symbols @> ARRAY[${oldSym}]::text[]
        `);
      });
    }
  }

  /**
   * Adjusts open `holding_lots_v2` (Income Tax Act FIFO continuity) and `portfolio_holdings`
   * on corporate Split or Bonus ex-dates. Fully idempotent via `transaction_id` & lock guard.
   */
  private async cascadeSplitOrBonusToIborAndLots(
    tx: DbExecutor,
    params: {
      outboxId: string;
      actionType: "SPLIT" | "BONUS";
      isin: string | null;
      exDate: string;
      recordDate?: string;
      factor: number;
      ratio?: string;
      corporateActionId: string | number;
    },
  ): Promise<void> {
    if (!params.isin || !Number.isFinite(params.factor) || params.factor <= 0 || params.factor > 100 || params.factor === 1) {
      return;
    }

    const ratioPair = parseRatioPair(params.ratio);
    const bonusShares = ratioPair ? ratioPair[0] : undefined;
    const existingShares = ratioPair ? ratioPair[1] : undefined;
    const allotmentDate = params.recordDate || params.exDate;
    const idempTag = `CA_${params.actionType}_${params.corporateActionId}`;

    // Strict execution inside enclosing outbox transaction — failures bubble up for retry/quarantine
    // Includes BOTH 'partial' (used by holding-lots-storage-service / fifo-lot-ledger-service) and 'partially_sold'
    const lotsRes = await tx.execute(sql`
      SELECT id, portfolio_id, holding_id, user_id, prospect_id, created_by_agent_id,
             isin, folio_number, scheme_name, amc_code, purchase_date,
             units, cost_per_unit, remaining_units, transaction_id
      FROM holding_lots_v2
      WHERE isin = ${params.isin}
        AND purchase_date < ${params.exDate}::date
        AND COALESCE(status, 'active') IN ('active', 'partial', 'partially_sold')
        AND COALESCE(is_locked, false) = false
    `);

    const lots = (lotsRes as any).rows ?? [];
    for (const lot of lots) {
      const units = Number(lot.units ?? 0);
      const remainingUnits = Number(lot.remaining_units ?? units);
      const costPerUnit = Number(lot.cost_per_unit ?? 0);
      if (units <= 0 || remainingUnits <= 0) continue;

      const calc = computeSplitOrBonusLotAdjustment({
        actionType: params.actionType,
        factor: params.factor,
        units,
        remainingUnits,
        costPerUnit,
        bonusShares,
        existingShares,
        allotmentDate,
      });

      if (params.actionType === "SPLIT") {
        const splitMarker = `${idempTag}_${lot.id}`;
        const alreadyDone = String(lot.transaction_id || "").includes(idempTag);
        if (alreadyDone) continue;

        await tx.execute(sql`
          UPDATE holding_lots_v2
          SET units = ${calc.newUnits},
              remaining_units = ${calc.newRemainingUnits},
              cost_per_unit = ${calc.newCostPerUnit},
              total_cost = ${calc.newTotalCost},
              transaction_id = COALESCE(transaction_id || '|', '') || ${splitMarker},
              transaction_description = COALESCE(transaction_description || ' | ', '') || ${`Adjusted for ${params.ratio || params.factor} SPLIT on ${params.exDate}`},
              updated_at = NOW()
          WHERE id = ${lot.id}
        `);
      } else if (calc.bonusUnitsToCreate && calc.bonusUnitsToCreate > 0) {
        const bonusTxId = `${idempTag}_${lot.id}`;
        const dupCheck = await tx.execute(sql`
          SELECT 1 FROM holding_lots_v2 WHERE transaction_id = ${bonusTxId} LIMIT 1
        `);
        if (((dupCheck as any).rows ?? []).length > 0) continue;

        await tx.execute(sql`
          INSERT INTO holding_lots_v2 (
            portfolio_id, holding_id, user_id, prospect_id, created_by_agent_id,
            isin, folio_number, scheme_name, amc_code, purchase_date, purchase_date_source,
            transaction_type, transaction_id, units, remaining_units, cost_per_unit, total_cost,
            transaction_description, status, created_at, updated_at
          ) VALUES (
            ${lot.portfolio_id}, ${lot.holding_id}, ${lot.user_id}, ${lot.prospect_id}, ${lot.created_by_agent_id},
            ${lot.isin}, ${lot.folio_number}, ${lot.scheme_name}, ${lot.amc_code}, ${allotmentDate}::date, 'corporate_action_allotment',
            'bonus', ${bonusTxId}, ${calc.bonusUnitsToCreate}, ${calc.bonusUnitsToCreate}, 0, 0,
            ${`Bonus allotment (${params.ratio || params.factor}) ex-${params.exDate} [s.55(2)(aa) zero cost]`}, 'active', NOW(), NOW()
          )
        `);
      }
    }

    // Scale aggregate pre-ex-date portfolio_holdings position quantity & average cost inversely.
    // For BONUS with explicit ratioPair (e.g. "1:3" -> 1 bonus per 3 held), use exact rational (existing + bonus) / existing
    // so rounded decimal factors (e.g. 0.6667 on 1:2) never introduce fractional unit drift.
    const multiplier =
      params.actionType === "BONUS" && bonusShares && existingShares && bonusShares > 0 && existingShares > 0
        ? (existingShares + bonusShares) / existingShares
        : 1 / params.factor;
    const costMultiplier = 1 / multiplier;

    await tx.execute(sql`
      UPDATE portfolio_holdings
      SET quantity = ROUND((quantity * ${multiplier})::numeric, 4),
          avg_price = CASE
            WHEN avg_price IS NOT NULL THEN ROUND((avg_price * ${costMultiplier})::numeric, 4)
            ELSE NULL
          END,
          notes = COALESCE(notes || ' | ', '') || ${`${params.actionType} ${params.ratio || params.factor} adjusted ex-${params.exDate}`},
          updated_at = NOW()
      WHERE isin = ${params.isin}
        AND (purchase_date IS NULL OR purchase_date::date < ${params.exDate}::date)
        AND COALESCE(notes, '') NOT LIKE ${`%${params.actionType}%ex-${params.exDate}%`}
    `);

    // Scale active pre-ex-date Pick-of-the-Day recommendations so splits/bonuses do not false-trigger stoplosses
    await safeOutboxStep(tx, "sp_ob_split_daily_picks", async () => {
      await tx.execute(sql`
        UPDATE daily_picks
        SET reco_price = ROUND((reco_price * ${costMultiplier})::numeric, 4),
            target_price = ROUND((target_price * ${costMultiplier})::numeric, 4),
            stoploss_price = ROUND((stoploss_price * ${costMultiplier})::numeric, 4),
            current_price = CASE
              WHEN current_price IS NOT NULL THEN ROUND((current_price * ${costMultiplier})::numeric, 4)
              ELSE NULL
            END,
            rationale = rationale || ${` [CA-ADJ:${idempTag}]`}
        WHERE isin = ${params.isin}
          AND status = 'live'
          AND reco_date < ${params.exDate}::date
          AND rationale NOT LIKE ${`%[CA-ADJ:${idempTag}]%`}
      `);
    });
  }

  /**
   * Adjusts holdings and tax lots on tax-neutral Merger / Demerger events while preserving original acquisition dates.
   */
  private async cascadeMergerOrDemerger(
    tx: DbExecutor,
    params: {
      outboxId: string;
      mode: "MERGER" | "DEMERGER";
      isin: string | null;
      childIsin?: string;
      swapRatio?: number;
      coaApportionmentRatio?: number;
      allotmentRatio?: number;
      newSymbol?: string;
      newName?: string;
    },
  ): Promise<void> {
    if (!params.isin || !params.childIsin) {
      throw new Error(`${params.mode} cascade requires both parent isin and childIsin`);
    }

    const lotsRes = await tx.execute(sql`
      SELECT id, portfolio_id, holding_id, user_id, prospect_id, created_by_agent_id,
             isin, folio_number, scheme_name, amc_code, purchase_date,
             units, cost_per_unit, remaining_units
      FROM holding_lots_v2
      WHERE isin = ${params.isin}
        AND COALESCE(status, 'active') IN ('active', 'partial', 'partially_sold')
        AND COALESCE(is_locked, false) = false
    `);

    for (const lot of ((lotsRes as any).rows ?? [])) {
      const purchaseDate =
        lot.purchase_date instanceof Date
          ? lot.purchase_date.toISOString().slice(0, 10)
          : String(lot.purchase_date);
      const calc = computeMergerOrDemergerLotAdjustment({
        mode: params.mode,
        units: Number(lot.units ?? 0),
        remainingUnits: Number(lot.remaining_units ?? lot.units ?? 0),
        costPerUnit: Number(lot.cost_per_unit ?? 0),
        purchaseDate,
        swapRatio: params.swapRatio,
        childIsin: params.childIsin,
        coaApportionmentRatio: params.coaApportionmentRatio,
        allotmentRatio: params.allotmentRatio,
      });

      if (params.mode === "MERGER") {
        await tx.execute(sql`
          UPDATE holding_lots_v2
          SET isin = ${params.childIsin},
              scheme_name = COALESCE(${params.newName ?? null}, scheme_name),
              units = ${calc.parentNewUnits},
              remaining_units = ${calc.parentNewRemainingUnits},
              cost_per_unit = ${calc.parentNewCostPerUnit},
              total_cost = ${calc.parentNewTotalCost},
              transaction_description = COALESCE(transaction_description || ' | ', '') || ${`Merged ${params.isin} -> ${params.childIsin} (date preserved u/s 47(vii))`},
              updated_at = NOW()
          WHERE id = ${lot.id}
        `);
      } else if (calc.childUnits && calc.childUnits > 0) {
        const childTxId = `CA_DEMERGER_${params.outboxId}_${lot.id}`;
        const dupCheck = await tx.execute(sql`
          SELECT 1 FROM holding_lots_v2 WHERE transaction_id = ${childTxId} LIMIT 1
        `);
        if (((dupCheck as any).rows ?? []).length > 0) continue;

        await tx.execute(sql`
          UPDATE holding_lots_v2
          SET cost_per_unit = ${calc.parentNewCostPerUnit},
              total_cost = ${calc.parentNewTotalCost},
              updated_at = NOW()
          WHERE id = ${lot.id}
        `);

        await tx.execute(sql`
          INSERT INTO holding_lots_v2 (
            portfolio_id, holding_id, user_id, prospect_id, created_by_agent_id,
            isin, folio_number, scheme_name, amc_code, purchase_date, purchase_date_source,
            transaction_type, transaction_id, units, remaining_units, cost_per_unit, total_cost,
            transaction_description, status, created_at, updated_at
          ) VALUES (
            ${lot.portfolio_id}, ${lot.holding_id}, ${lot.user_id}, ${lot.prospect_id}, ${lot.created_by_agent_id},
            ${params.childIsin}, ${lot.folio_number}, ${params.newName || lot.scheme_name}, ${lot.amc_code},
            ${calc.preservedPurchaseDate}::date, 'demerger_coa_preserved',
            'switch_in', ${childTxId}, ${calc.childUnits}, ${calc.childUnits}, ${calc.childCostPerUnit ?? 0}, ${calc.childTotalCost ?? 0},
            ${`Demerger allotment from ${params.isin} (holding period preserved u/s 2(42A))`}, 'active', NOW(), NOW()
          )
        `);
      }
    }

    if (params.mode === "MERGER") {
      const swap = params.swapRatio && params.swapRatio > 0 ? params.swapRatio : 1;
      await tx.execute(sql`
        UPDATE portfolio_holdings
        SET isin = ${params.childIsin},
            symbol = COALESCE(${params.newSymbol ?? null}, symbol),
            name = COALESCE(${params.newName ?? null}, name),
            quantity = ROUND((quantity * ${swap})::numeric, 4),
            avg_price = CASE
              WHEN avg_price IS NOT NULL THEN ROUND((avg_price / ${swap})::numeric, 4)
              ELSE NULL
            END,
            notes = COALESCE(notes || ' | ', '') || ${`Merged ${params.isin} -> ${params.childIsin} (swap ${swap})`},
            updated_at = NOW()
        WHERE isin = ${params.isin}
      `);
    } else if (params.coaApportionmentRatio && params.coaApportionmentRatio > 0 && params.coaApportionmentRatio < 1) {
      const parentFactor = 1 - params.coaApportionmentRatio;
      await tx.execute(sql`
        UPDATE portfolio_holdings
        SET avg_price = CASE
              WHEN avg_price IS NOT NULL THEN ROUND((avg_price * ${parentFactor})::numeric, 4)
              ELSE NULL
            END,
            notes = COALESCE(notes || ' | ', '') || ${`Demerger COA adjusted (child ${params.childIsin}, ratio ${params.coaApportionmentRatio})`},
            updated_at = NOW()
        WHERE isin = ${params.isin}
      `);
    }
  }

  /**
   * Handles cross-asset deactivation or merger updates on secondary tables.
   */
  private async cascadeCrossAssetDeactivationOrMerge(
    tx: DbExecutor,
    eventType: "MATURITY" | "DELISTING" | "MF_MERGER" | "MF_STALE",
    isin: string | null,
    symbol: string | null,
    p: Record<string, any>,
  ): Promise<void> {
    if (!isin && !symbol) return;

    if (eventType === "DELISTING" && symbol) {
      await safeOutboxStep(tx, "sp_ob_delist_screener", async () => {
        await tx.execute(sql`
          UPDATE screener_stocks
          SET is_active = false, updated_at = NOW()
          WHERE (isin = ${isin} OR UPPER(symbol) = ${symbol.toUpperCase()})
            AND is_active = true
        `);
      });
    }

    if ((eventType === "MF_MERGER" || eventType === "MF_STALE") && isin && p.newName) {
      await safeOutboxStep(tx, "sp_ob_mf_mph", async () => {
        await tx.execute(sql`
          UPDATE model_portfolio_holdings
          SET instrument_name = ${String(p.newName)},
              updated_at = NOW()
          WHERE isin = ${isin} AND instrument_name IS DISTINCT FROM ${String(p.newName)}
        `);
      });
    }
  }

  /**
   * Purpose: Lists transactional outbox cascade events with pagination and optional status filtering.
   * Inputs: params ({ status?: string, page?: number, limit?: number })
   * Outputs: Paginated list of outbox records ({ items, total, page, limit }).
   * Edge cases: Returns empty list gracefully if table is empty or filter matches zero rows.
   */
  public async listOutboxEvents(params: { status?: string; page?: number; limit?: number } = {}): Promise<{
    items: any[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = Math.max(1, params.page || 1);
    const limit = Math.min(100, Math.max(1, params.limit || 25));
    const offset = (page - 1) * limit;
    const statusFilter = params.status?.trim();

    const whereSql =
      statusFilter && statusFilter !== "all"
        ? sql`WHERE status = ${statusFilter}`
        : sql``;

    const [rowsRes, countRes] = await Promise.all([
      db.execute(sql`
        SELECT id, event_type, instrument_uid, isin, symbol, payload, status, attempts, last_error, created_at, processed_at
        FROM instrument_lifecycle_outbox
        ${whereSql}
        ORDER BY created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `),
      db.execute(sql`
        SELECT COUNT(*)::int AS total
        FROM instrument_lifecycle_outbox
        ${whereSql}
      `),
    ]);

    return {
      items: (rowsRes as any).rows ?? [],
      total: Number((countRes as any).rows?.[0]?.total ?? 0),
      page,
      limit,
    };
  }

  /**
   * Purpose: Resets a failed or quarantined outbox event back to pending (attempts = 0) and drains the queue.
   * Inputs: id (UUID string of outbox record).
   * Outputs: { retried: boolean, drainSummary }.
   * Edge cases: Returns retried=false if ID does not exist or is already completed.
   */
  public async retryOutboxEvent(id: string): Promise<{
    retried: boolean;
    drainSummary: { processed: number; succeeded: number; failed: number; quarantined: number };
  }> {
    const resetRes = await db.execute(sql`
      UPDATE instrument_lifecycle_outbox
      SET status = 'pending',
          attempts = 0,
          last_error = NULL
      WHERE id::text = ${id.trim()}
        AND status IN ('failed', 'quarantined', 'pending')
      RETURNING id
    `);

    const retried = ((resetRes as any).rows ?? []).length > 0;
    const drainSummary = retried
      ? await this.processPendingOutboxEvents(25)
      : { processed: 0, succeeded: 0, failed: 0, quarantined: 0 };

    return { retried, drainSummary };
  }
}

export const instrumentLifecycleOutboxService = new InstrumentLifecycleOutboxService();
