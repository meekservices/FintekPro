/**
 * IborReconciliationService — P2 Daily IBOR vs Depository/Broker Reconciliation
 *
 * Reconciles internal `portfolio_holdings` against ingested external depository & broker
 * feeds (`external_holdings` — CDSL / NSDL / CAS / broker adapters) to flag unrecorded
 * corporate actions (bonus/split/demerger share allotments appearing externally first)
 * or missing positions into `ibor_reconciliation_breaks`.
 */

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

export interface ReconciliationSummary {
  positionsCompared: number;
  breaksDetected: number;
  unrecordedCorpActionCandidates: number;
  durationMs: number;
}

/**
 * Pure comparator classifying delta between external depository quantity and internal IBOR quantity.
 */
export function classifyReconciliationBreak(params: {
  internalQty: number;
  externalQty: number;
}): {
  hasBreak: boolean;
  breakType: "quantity_mismatch" | "unrecorded_corp_action_credit" | "missing_internal_holding";
  deltaQty: number;
  suspectedRatio: number | null;
} | null {
  const internalQty = Number(params.internalQty || 0);
  const externalQty = Number(params.externalQty || 0);
  const deltaQty = Math.round((externalQty - internalQty) * 10000) / 10000;

  if (Math.abs(deltaQty) < 0.001) {
    return null;
  }

  if (internalQty <= 0 && externalQty > 0) {
    return {
      hasBreak: true,
      breakType: "missing_internal_holding",
      deltaQty,
      suspectedRatio: null,
    };
  }

  const ratio = Math.round((externalQty / internalQty) * 10000) / 10000;
  // Common corporate split/bonus integer/clean multiples (2x, 3x, 5x, 10x, 1.5x)
  const isWholeOrHalfMultiple =
    ratio >= 1.5 && (Math.abs(ratio - Math.round(ratio)) < 0.01 || Math.abs(ratio * 2 - Math.round(ratio * 2)) < 0.01);

  return {
    hasBreak: true,
    breakType: isWholeOrHalfMultiple ? "unrecorded_corp_action_credit" : "quantity_mismatch",
    deltaQty,
    suspectedRatio: ratio,
  };
}

export class IborReconciliationService {
  /**
   * Executes a full reconciliation scan comparing latest `external_holdings` by `(user_id, isin)`
   * against aggregated internal `portfolio_holdings` via `portfolios`.
   */
  public async runDailyReconciliation(limit: number = 250): Promise<ReconciliationSummary> {
    const start = Date.now();
    let positionsCompared = 0;
    let breaksDetected = 0;
    let unrecordedCorpActionCandidates = 0;

    try {
      const extRes = await db.execute(sql`
        SELECT eh.user_id,
               UPPER(TRIM(COALESCE(eh.isin, ''))) AS isin,
               UPPER(TRIM(eh.symbol)) AS symbol,
               eh.source AS external_source,
               SUM(COALESCE(eh.quantity, 0)::numeric) AS ext_qty
        FROM external_holdings eh
        WHERE eh.user_id IS NOT NULL
          AND COALESCE(eh.quantity, 0) > 0
          AND (eh.isin IS NOT NULL OR eh.symbol IS NOT NULL)
        GROUP BY eh.user_id, UPPER(TRIM(COALESCE(eh.isin, ''))), UPPER(TRIM(eh.symbol)), eh.source
        LIMIT ${limit}
      `);

      const extRows = (extRes as any).rows ?? [];
      for (const row of extRows) {
        positionsCompared++;
        const userId = String(row.user_id);
        const isin = row.isin ? String(row.isin) : null;
        const symbol = row.symbol ? String(row.symbol) : null;
        const externalQty = Number(row.ext_qty ?? 0);

        const intRes = await db.execute(sql`
          SELECT p.id AS portfolio_id,
                 SUM(COALESCE(ph.quantity, 0)::numeric) AS int_qty
          FROM portfolio_holdings ph
          INNER JOIN portfolios p ON ph.portfolio_id = p.id
          WHERE p.user_id = ${userId}
            AND (
              (${isin ? sql`UPPER(TRIM(COALESCE(ph.isin, ''))) = ${isin}` : sql`false`})
              OR (${symbol ? sql`UPPER(TRIM(COALESCE(ph.symbol, ''))) = ${symbol}` : sql`false`})
            )
          GROUP BY p.id
          LIMIT 1
        `);

        const intRow = (intRes as any).rows?.[0];
        const internalQty = Number(intRow?.int_qty ?? 0);
        const portfolioId = intRow?.portfolio_id ? String(intRow.portfolio_id) : null;

        const classification = classifyReconciliationBreak({ internalQty, externalQty });
        if (!classification) continue;

        breaksDetected++;
        if (classification.breakType === "unrecorded_corp_action_credit") {
          unrecordedCorpActionCandidates++;
        }

        // Upsert/open exception cleanly without duplicating open identical breaks
        const existingOpen = await db.execute(sql`
          SELECT id FROM ibor_reconciliation_breaks
          WHERE user_id = ${userId}
            AND COALESCE(isin, '') = ${isin || ""}
            AND COALESCE(symbol, '') = ${symbol || ""}
            AND status = 'open'
          LIMIT 1
        `);

        if (((existingOpen as any).rows ?? []).length === 0) {
          await db.execute(sql`
            INSERT INTO ibor_reconciliation_breaks (
              user_id, portfolio_id, isin, symbol, break_type, external_source,
              internal_quantity, external_quantity, delta_quantity, suspected_ratio,
              status, detected_at
            ) VALUES (
              ${userId}, ${portfolioId}, ${isin}, ${symbol}, ${classification.breakType},
              ${String(row.external_source || "CAS")},
              ${internalQty}, ${externalQty}, ${classification.deltaQty}, ${classification.suspectedRatio},
              'open', NOW()
            )
          `);
        } else {
          await db.execute(sql`
            UPDATE ibor_reconciliation_breaks
            SET break_type = ${classification.breakType},
                internal_quantity = ${internalQty},
                external_quantity = ${externalQty},
                delta_quantity = ${classification.deltaQty},
                suspected_ratio = ${classification.suspectedRatio}
            WHERE id = ${(existingOpen as any).rows[0].id}
          `);
        }
      }
    } catch (err: any) {
      logger.warn("[IborRecon] Daily IBOR reconciliation skipped", {
        event: "IBOR_RECONCILIATION_SKIP",
        error: err?.message,
      });
    }

    return {
      positionsCompared,
      breaksDetected,
      unrecordedCorpActionCandidates,
      durationMs: Date.now() - start,
    };
  }

  /**
   * Lists IBOR reconciliation breaks with pagination.
   */
  public async listBreaks(params: { status?: string; page?: number; limit?: number }): Promise<{
    items: any[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = Math.max(1, params.page || 1);
    const limit = Math.min(100, Math.max(1, params.limit || 25));
    const offset = (page - 1) * limit;
    const statusFilter = params.status?.trim() || "open";

    const rowsRes = await db.execute(sql`
      SELECT id, user_id, portfolio_id, isin, symbol, break_type, external_source,
             internal_quantity, external_quantity, delta_quantity, suspected_ratio, status, resolution_notes, detected_at
      FROM ibor_reconciliation_breaks
      WHERE status = ${statusFilter}
      ORDER BY detected_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `);

    const countRes = await db.execute(sql`
      SELECT COUNT(*)::int AS total FROM ibor_reconciliation_breaks WHERE status = ${statusFilter}
    `);

    return {
      items: (rowsRes as any).rows ?? [],
      total: Number((countRes as any).rows?.[0]?.total ?? 0),
      page,
      limit,
    };
  }
}

export const iborReconciliationService = new IborReconciliationService();
