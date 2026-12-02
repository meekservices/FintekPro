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
  internalIsin?: string | null;
  externalIsin?: string | null;
}): {
  hasBreak: boolean;
  breakType:
    | "quantity_mismatch"
    | "unrecorded_corp_action_credit"
    | "missing_internal_holding"
    | "missing_external_custody"
    | "isin_mismatch";
  deltaQty: number;
  suspectedRatio: number | null;
} | null {
  const internalQty = Number(params.internalQty || 0);
  const externalQty = Number(params.externalQty || 0);
  const intIsin = params.internalIsin?.trim().toUpperCase() || null;
  const extIsin = params.externalIsin?.trim().toUpperCase() || null;
  const deltaQty = Math.round((externalQty - internalQty) * 10000) / 10000;

  if (intIsin && extIsin && intIsin !== extIsin) {
    return {
      hasBreak: true,
      breakType: "isin_mismatch",
      deltaQty,
      suspectedRatio: internalQty > 0 ? Math.round((externalQty / internalQty) * 10000) / 10000 : null,
    };
  }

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

  if (externalQty <= 0 && internalQty > 0) {
    return {
      hasBreak: true,
      breakType: "missing_external_custody",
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
  private async upsertBreak(params: {
    userId: string;
    portfolioId: string | null;
    isin: string | null;
    symbol: string | null;
    breakType: string;
    externalSource: string;
    internalQty: number;
    externalQty: number;
    deltaQty: number;
    suspectedRatio: number | null;
  }): Promise<void> {
    const existingOpen = await db.execute(sql`
      SELECT id FROM ibor_reconciliation_breaks
      WHERE user_id = ${params.userId}
        AND COALESCE(isin, '') = ${params.isin || ""}
        AND COALESCE(symbol, '') = ${params.symbol || ""}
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
          ${params.userId}, ${params.portfolioId}, ${params.isin}, ${params.symbol}, ${params.breakType},
          ${params.externalSource},
          ${params.internalQty}, ${params.externalQty}, ${params.deltaQty}, ${params.suspectedRatio},
          'open', NOW()
        )
      `);
    } else {
      await db.execute(sql`
        UPDATE ibor_reconciliation_breaks
        SET break_type = ${params.breakType},
            internal_quantity = ${params.internalQty},
            external_quantity = ${params.externalQty},
            delta_quantity = ${params.deltaQty},
            suspected_ratio = ${params.suspectedRatio}
        WHERE id = ${(existingOpen as any).rows[0].id}
      `);
    }
  }

  /**
   * Executes a full 2-way paginated reconciliation scan comparing `external_holdings`
   * against aggregated internal `portfolio_holdings` across ALL portfolios per user.
   */
  public async runDailyReconciliation(batchSize: number = 250): Promise<ReconciliationSummary> {
    const start = Date.now();
    const pageLimit = Math.max(10, Math.min(1000, batchSize || 250));
    const maxTotalRows = 10000;
    let positionsCompared = 0;
    let breaksDetected = 0;
    let unrecordedCorpActionCandidates = 0;

    try {
      // Pass 1 (External -> Internal): paginated loop with no 250-row truncation
      let offset = 0;
      while (offset < maxTotalRows) {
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
          ORDER BY eh.user_id ASC, UPPER(TRIM(COALESCE(eh.isin, ''))) ASC
          LIMIT ${pageLimit} OFFSET ${offset}
        `);

        const extRows = (extRes as any).rows ?? [];
        if (extRows.length === 0) break;

        for (const row of extRows) {
          positionsCompared++;
          const userId = String(row.user_id);
          const isin = row.isin ? String(row.isin) : null;
          const symbol = row.symbol ? String(row.symbol) : null;
          const externalQty = Number(row.ext_qty ?? 0);

          // Aggregate across ALL user portfolios (not LIMIT 1 per portfolio)
          const intRes = await db.execute(sql`
            SELECT (ARRAY_AGG(p.id ORDER BY p.created_at ASC NULLS LAST))[1] AS portfolio_id,
                   MAX(NULLIF(UPPER(TRIM(COALESCE(ph.isin, ''))), '')) AS matched_isin,
                   SUM(COALESCE(ph.quantity, 0)::numeric) AS int_qty
            FROM portfolio_holdings ph
            INNER JOIN portfolios p ON ph.portfolio_id = p.id
            WHERE p.user_id = ${userId}
              AND (
                (${isin ? sql`UPPER(TRIM(COALESCE(ph.isin, ''))) = ${isin}` : sql`false`})
                OR (${symbol ? sql`UPPER(TRIM(COALESCE(ph.symbol, ''))) = ${symbol}` : sql`false`})
              )
          `);

          const intRow = (intRes as any).rows?.[0];
          const internalQty = Number(intRow?.int_qty ?? 0);
          const portfolioId = intRow?.portfolio_id ? String(intRow.portfolio_id) : null;
          const internalIsin = intRow?.matched_isin ? String(intRow.matched_isin) : null;

          const classification = classifyReconciliationBreak({
            internalQty,
            externalQty,
            internalIsin,
            externalIsin: isin,
          });
          if (!classification) continue;

          breaksDetected++;
          if (classification.breakType === "unrecorded_corp_action_credit") {
            unrecordedCorpActionCandidates++;
          }

          await this.upsertBreak({
            userId,
            portfolioId,
            isin: isin || internalIsin,
            symbol,
            breakType: classification.breakType,
            externalSource: String(row.external_source || "CAS"),
            internalQty,
            externalQty,
            deltaQty: classification.deltaQty,
            suspectedRatio: classification.suspectedRatio,
          });
        }

        if (extRows.length < pageLimit) break;
        offset += pageLimit;
      }

      // Pass 2 (Internal -> External): detect ghost internal positions for users with active external custody sync
      let intOffset = 0;
      while (intOffset < maxTotalRows) {
        const ghostRes = await db.execute(sql`
          SELECT p.user_id,
                 (ARRAY_AGG(p.id ORDER BY p.created_at ASC NULLS LAST))[1] AS portfolio_id,
                 UPPER(TRIM(COALESCE(ph.isin, ''))) AS isin,
                 UPPER(TRIM(COALESCE(ph.symbol, ''))) AS symbol,
                 SUM(COALESCE(ph.quantity, 0)::numeric) AS int_qty
          FROM portfolio_holdings ph
          INNER JOIN portfolios p ON ph.portfolio_id = p.id
          WHERE COALESCE(ph.quantity, 0) > 0
            AND EXISTS (
              SELECT 1 FROM external_holdings eh_user
              WHERE eh_user.user_id = p.user_id
                AND COALESCE(eh_user.quantity, 0) > 0
            )
            AND NOT EXISTS (
              SELECT 1 FROM external_holdings eh_match
              WHERE eh_match.user_id = p.user_id
                AND COALESCE(eh_match.quantity, 0) > 0
                AND (
                  (ph.isin IS NOT NULL AND UPPER(TRIM(COALESCE(eh_match.isin, ''))) = UPPER(TRIM(ph.isin)))
                  OR (ph.symbol IS NOT NULL AND UPPER(TRIM(COALESCE(eh_match.symbol, ''))) = UPPER(TRIM(ph.symbol)))
                )
            )
          GROUP BY p.user_id, UPPER(TRIM(COALESCE(ph.isin, ''))), UPPER(TRIM(COALESCE(ph.symbol, '')))
          ORDER BY p.user_id ASC
          LIMIT ${pageLimit} OFFSET ${intOffset}
        `);

        const ghostRows = (ghostRes as any).rows ?? [];
        if (ghostRows.length === 0) break;

        for (const g of ghostRows) {
          positionsCompared++;
          const internalQty = Number(g.int_qty ?? 0);
          const classification = classifyReconciliationBreak({ internalQty, externalQty: 0 });
          if (!classification) continue;

          breaksDetected++;
          await this.upsertBreak({
            userId: String(g.user_id),
            portfolioId: g.portfolio_id ? String(g.portfolio_id) : null,
            isin: g.isin ? String(g.isin) : null,
            symbol: g.symbol ? String(g.symbol) : null,
            breakType: classification.breakType,
            externalSource: "INTERNAL_CUSTODY_CHECK",
            internalQty,
            externalQty: 0,
            deltaQty: classification.deltaQty,
            suspectedRatio: null,
          });
        }

        if (ghostRows.length < pageLimit) break;
        intOffset += pageLimit;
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
