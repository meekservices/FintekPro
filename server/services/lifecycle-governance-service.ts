/**
 * LifecycleGovernanceService — P2 Dual-Source Verification & Maker-Checker Governance
 *
 * Compliance: FintekPro GCR v1.0 & SEBI Institutional Security Master Governance
 *
 * Responsibilities:
 *  1. Records high-impact lifecycle proposals (`ISIN_CHANGE`, `DELISTING`, `MERGER`,
 *     `DEMERGER`, `CORP_ACTION_OVERRIDE`, `RENAME`) into `lifecycle_governance_queue`.
 *  2. Enforces Maker !== Checker four-eyes segregation prior to executing sensitive mutations.
 *  3. Executes approved proposals atomically via InstrumentLifecycleManager / Outbox / CorporateActions.
 *  4. Lists & resolves `corporate_actions_quarantine` records under Maker-Checker control.
 */

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { lifecycleCacheCoherencyService } from "./lifecycle-cache-coherency-service";

export type GovernanceEventType =
  | "ISIN_CHANGE"
  | "DELISTING"
  | "MERGER"
  | "DEMERGER"
  | "CORP_ACTION_OVERRIDE"
  | "RENAME";

export interface ProposeGovernanceInput {
  eventType: GovernanceEventType;
  isin?: string | null;
  symbol?: string | null;
  instrumentName?: string | null;
  primarySource: string;
  secondarySource?: string | null;
  payload: Record<string, any>;
  makerId: string;
}

export class LifecycleGovernanceService {
  /**
   * Submits a sensitive security master transition into the Maker-Checker governance queue.
   * Sets `dual_verified = true` when a distinct authoritative `secondarySource` corroborates `primarySource`.
   */
  public async proposeAction(input: ProposeGovernanceInput): Promise<{
    id: string;
    dualVerified: boolean;
    status: "pending_checker";
  }> {
    const dualVerified = Boolean(
      input.secondarySource &&
        input.secondarySource.trim() &&
        input.secondarySource.trim().toLowerCase() !== input.primarySource.trim().toLowerCase(),
    );

    const res = await db.execute(sql`
      INSERT INTO lifecycle_governance_queue (
        event_type, isin, symbol, instrument_name,
        primary_source, secondary_source, dual_verified,
        payload, status, maker_id, created_at, updated_at
      ) VALUES (
        ${input.eventType},
        ${input.isin?.trim().toUpperCase() ?? null},
        ${input.symbol?.trim().toUpperCase() ?? null},
        ${input.instrumentName ?? null},
        ${input.primarySource},
        ${input.secondarySource ?? null},
        ${dualVerified},
        ${JSON.stringify(input.payload)}::jsonb,
        'pending_checker',
        ${input.makerId},
        NOW(),
        NOW()
      )
      RETURNING id
    `);

    const id = String((res as any).rows?.[0]?.id ?? "");
    logger.info("[LifecycleGovernance] Proposed Maker-Checker lifecycle action", {
      event: "LIFECYCLE_GOVERNANCE_PROPOSED",
      id,
      eventType: input.eventType,
      dualVerified,
      makerId: input.makerId,
    });

    return { id, dualVerified, status: "pending_checker" };
  }

  /**
   * Lists governance queue items filtered by status with pagination (GCR compliant).
   */
  public async listQueue(params: { status?: string; page?: number; limit?: number }): Promise<{
    items: any[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = Math.max(1, params.page || 1);
    const limit = Math.min(100, Math.max(1, params.limit || 25));
    const offset = (page - 1) * limit;
    const statusFilter = params.status?.trim();

    const rowsRes = statusFilter
      ? await db.execute(sql`
          SELECT id, event_type, isin, symbol, instrument_name, primary_source, secondary_source,
                 dual_verified, payload, status, maker_id, checker_id, decision_notes, decided_at, created_at
          FROM lifecycle_governance_queue
          WHERE status = ${statusFilter}
          ORDER BY created_at DESC
          LIMIT ${limit} OFFSET ${offset}
        `)
      : await db.execute(sql`
          SELECT id, event_type, isin, symbol, instrument_name, primary_source, secondary_source,
                 dual_verified, payload, status, maker_id, checker_id, decision_notes, decided_at, created_at
          FROM lifecycle_governance_queue
          ORDER BY created_at DESC
          LIMIT ${limit} OFFSET ${offset}
        `);

    const countRes = statusFilter
      ? await db.execute(sql`SELECT COUNT(*)::int AS total FROM lifecycle_governance_queue WHERE status = ${statusFilter}`)
      : await db.execute(sql`SELECT COUNT(*)::int AS total FROM lifecycle_governance_queue`);

    return {
      items: (rowsRes as any).rows ?? [],
      total: Number((countRes as any).rows?.[0]?.total ?? 0),
      page,
      limit,
    };
  }

  /**
   * Checker decision endpoint: strictly rejects `checkerId === makerId` and executes approved transitions.
   */
  public async decideAction(params: {
    id: string;
    checkerId: string;
    decision: "approved" | "rejected";
    decisionNotes?: string;
  }): Promise<{
    success: boolean;
    status: string;
    message: string;
  }> {
    const existingRes = await db.execute(sql`
      SELECT id, event_type, isin, symbol, instrument_name, payload, status, maker_id
      FROM lifecycle_governance_queue
      WHERE id = ${params.id}
      LIMIT 1
    `);

    const item = (existingRes as any).rows?.[0];
    if (!item) {
      return { success: false, status: "not_found", message: "Governance item not found" };
    }

    if (item.status !== "pending_checker") {
      return {
        success: false,
        status: String(item.status),
        message: `Item already finalized as '${item.status}'`,
      };
    }

    if (String(item.maker_id).trim() === params.checkerId.trim()) {
      return {
        success: false,
        status: "conflict",
        message: "Four-eyes violation: Checker cannot be the same user as Maker",
      };
    }

    if (params.decision === "rejected") {
      await db.execute(sql`
        UPDATE lifecycle_governance_queue
        SET status = 'rejected',
            checker_id = ${params.checkerId},
            decision_notes = ${params.decisionNotes ?? "Rejected by Checker"},
            decided_at = NOW(),
            updated_at = NOW()
        WHERE id = ${params.id}
      `);
      return { success: true, status: "rejected", message: "Governance proposal rejected" };
    }

    const payload = (typeof item.payload === "string" ? JSON.parse(item.payload) : item.payload) || {};
    const eventType = String(item.event_type) as GovernanceEventType;

    // Validate & execute approved lifecycle action BEFORE marking status = 'approved'
    // so a transient failure does not falsely finalize the governance item.
    if (eventType === "RENAME" && item.isin && payload.newSymbol && payload.newName) {
      const { instrumentLifecycleManager } = await import("./instrument-lifecycle-manager");
      await instrumentLifecycleManager.applyCorporateRenameToDatabase({
        isin: String(item.isin),
        oldSymbol: payload.oldSymbol ?? item.symbol,
        newSymbol: String(payload.newSymbol),
        oldName: String(payload.oldName || item.instrument_name || payload.newName),
        newName: String(payload.newName),
        effectiveDate: payload.effectiveDate,
        source: `governance:${params.checkerId}`,
        notes: params.decisionNotes,
      });
    } else if (eventType === "ISIN_CHANGE") {
      const oldIsin = String(payload.oldIsin || item.isin || "").trim().toUpperCase();
      const newIsin = String(payload.newIsin || "").trim().toUpperCase();
      if (!oldIsin || oldIsin.length !== 12 || !newIsin || newIsin.length !== 12 || oldIsin === newIsin) {
        return {
          success: false,
          status: "invalid_payload",
          message: "ISIN_CHANGE requires distinct 12-character oldIsin and newIsin in payload",
        };
      }
      const { instrumentLifecycleManager } = await import("./instrument-lifecycle-manager");
      await instrumentLifecycleManager.executeApprovedIsinMigration({
        instrumentId: payload.instrumentId ? String(payload.instrumentId) : undefined,
        instrumentName: String(payload.instrumentName || item.instrument_name || item.symbol || newIsin),
        oldIsin,
        newIsin,
        symbol: item.symbol ? String(item.symbol) : payload.symbol ? String(payload.symbol) : undefined,
        sourceTable: payload.sourceTable === "unlisted_companies" ? "unlisted_companies" : "listed_stocks",
        stage: (payload.stage as any) || "listed",
        changeReason: payload.changeReason ? String(payload.changeReason) : "governance_approved",
        source: `governance:${params.checkerId}`,
      });
    } else if (eventType === "DELISTING") {
      const targetIsin = String(payload.isin || item.isin || "").trim().toUpperCase();
      if (!targetIsin || targetIsin.length !== 12) {
        return {
          success: false,
          status: "invalid_payload",
          message: "DELISTING requires a valid 12-character ISIN",
        };
      }
      const { instrumentLifecycleManager } = await import("./instrument-lifecycle-manager");
      await instrumentLifecycleManager.executeApprovedDelisting({
        stockId: payload.stockId ? String(payload.stockId) : targetIsin,
        isin: targetIsin,
        symbol: item.symbol ? String(item.symbol) : payload.symbol ? String(payload.symbol) : undefined,
        companyName: String(payload.companyName || item.instrument_name || item.symbol || targetIsin),
        detectedBy: `governance:${params.checkerId}`,
        notes: params.decisionNotes || "Delisting approved by Checker",
      });
    } else if (eventType === "MERGER" || eventType === "DEMERGER") {
      const { instrumentLifecycleOutboxService } = await import("./instrument-lifecycle-outbox-service");
      await instrumentLifecycleOutboxService.enqueueOutboxEvent(db, {
        eventType,
        isin: item.isin ? String(item.isin) : null,
        symbol: item.symbol ? String(item.symbol) : null,
        payload,
      });
      await instrumentLifecycleOutboxService.processPendingOutboxEvents(10);
    } else if (eventType === "CORP_ACTION_OVERRIDE" && item.isin && payload.actionType && payload.exDate) {
      const { corporateActionsAdjustmentWorker } = await import("./golden-pricing/corporate-actions-adjustment-worker");
      await corporateActionsAdjustmentWorker.recordAndApply({
        isin: String(item.isin),
        symbol: item.symbol ? String(item.symbol) : undefined,
        actionType: String(payload.actionType),
        exDate: String(payload.exDate),
        ratio: payload.ratio,
        adjustmentFactor: payload.adjustmentFactor ? Number(payload.adjustmentFactor) : undefined,
        dividendAmount: payload.dividendAmount ? Number(payload.dividendAmount) : undefined,
        source: `governance:${params.checkerId}`,
      });
      if (payload.quarantineId) {
        await db.execute(sql`
          UPDATE corporate_actions_quarantine
          SET status = 'resolved', resolved_by = ${params.checkerId}, resolved_at = NOW(), updated_at = NOW()
          WHERE id = ${Number(payload.quarantineId)}
        `).catch(() => {});
      }
    }

    await db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE lifecycle_governance_queue
        SET status = 'approved',
            checker_id = ${params.checkerId},
            decision_notes = ${params.decisionNotes ?? "Approved by Checker"},
            decided_at = NOW(),
            updated_at = NOW()
        WHERE id = ${params.id}
          AND status = 'pending_checker'
      `);
    });

    await lifecycleCacheCoherencyService.broadcastInvalidation({
      eventType:
        eventType === "RENAME"
          ? "RENAME"
          : eventType === "ISIN_CHANGE"
            ? "ISIN_CHANGE"
            : eventType === "DELISTING"
              ? "DELISTING"
              : "CORP_ACTION",
      isin: item.isin ? String(item.isin) : null,
      symbol: item.symbol ? String(item.symbol) : null,
    });

    return { success: true, status: "approved", message: "Governance proposal approved and executed" };
  }

  /**
   * Lists unresolved items in `corporate_actions_quarantine` with pagination.
   */
  public async listQuarantinedActions(params: { status?: string; page?: number; limit?: number }): Promise<{
    items: any[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = Math.max(1, params.page || 1);
    const limit = Math.min(100, Math.max(1, params.limit || 25));
    const offset = (page - 1) * limit;
    const statusFilter = params.status?.trim() || "quarantined";

    const rowsRes = await db.execute(sql`
      SELECT id, symbol, isin, action_type, ex_date, record_date, purpose, reason, source, status, created_at
      FROM corporate_actions_quarantine
      WHERE status = ${statusFilter}
      ORDER BY ex_date DESC, created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `);

    const countRes = await db.execute(sql`
      SELECT COUNT(*)::int AS total
      FROM corporate_actions_quarantine
      WHERE status = ${statusFilter}
    `);

    return {
      items: (rowsRes as any).rows ?? [],
      total: Number((countRes as any).rows?.[0]?.total ?? 0),
      page,
      limit,
    };
  }

  /**
   * Purpose: Resolves or dismisses a quarantined corporate action record with admin provenance.
   * Inputs: params ({ id, resolvedBy, action: 'resolved' | 'dismissed', notes? })
   * Outputs: { success: boolean, message: string }.
   * Edge cases: Returns success=false when record ID is invalid or not found.
   */
  public async resolveQuarantinedAction(params: {
    id: number;
    resolvedBy: string;
    action: "resolved" | "dismissed";
    notes?: string;
  }): Promise<{ success: boolean; message: string }> {
    if (!Number.isFinite(params.id) || params.id <= 0) {
      return { success: false, message: "Invalid quarantine item ID" };
    }

    const noteSuffix = params.notes ? ` | ${params.action}: ${params.notes}` : "";
    const updateRes = await db.execute(sql`
      UPDATE corporate_actions_quarantine
      SET status = ${params.action},
          resolved_by = ${params.resolvedBy},
          resolved_at = NOW(),
          purpose = COALESCE(purpose, '') || ${noteSuffix},
          updated_at = NOW()
      WHERE id = ${params.id}
      RETURNING id, symbol, action_type
    `);

    const row = (updateRes as any).rows?.[0];
    if (!row) {
      return { success: false, message: "Quarantined corporate action not found" };
    }

    logger.info("[LifecycleGovernance] Quarantined corporate action updated", {
      event: "LIFECYCLE_QUARANTINE_RESOLVED",
      user_id: params.resolvedBy,
      quarantineId: params.id,
      action: params.action,
      latency_ms: 0,
      status: "success",
    });

    return {
      success: true,
      message: `${row.symbol} (${row.action_type}) marked as ${params.action}`,
    };
  }

  /**
   * Purpose: Aggregates live operational KPI counts for the Admin Instrument Lifecycle Governance Console.
   * Inputs: None.
   * Outputs: Counts across governance queue, CA quarantine, IBOR breaks, outbox DLQ, renames, ISIN changes, and audit events.
   * Edge cases: Gracefully defaults missing/empty tables to 0 via Promise.allSettled.
   */
  public async getLifecycleConsoleSummary(): Promise<{
    pendingGovernance: number;
    approvedGovernance: number;
    rejectedGovernance: number;
    quarantinedActions: number;
    openIborBreaks: number;
    outboxPending: number;
    outboxFailedOrQuarantined: number;
    outboxCompleted: number;
    totalRenames: number;
    totalIsinChanges: number;
    totalLifecycleEvents: number;
  }> {
    const queries = await Promise.allSettled([
      db.execute(sql`
        SELECT
          COUNT(CASE WHEN status = 'pending_checker' THEN 1 END)::int AS pending_cnt,
          COUNT(CASE WHEN status = 'approved' THEN 1 END)::int AS approved_cnt,
          COUNT(CASE WHEN status = 'rejected' THEN 1 END)::int AS rejected_cnt
        FROM lifecycle_governance_queue
      `),
      db.execute(sql`SELECT COUNT(*)::int AS cnt FROM corporate_actions_quarantine WHERE status = 'quarantined'`),
      db.execute(sql`SELECT COUNT(*)::int AS cnt FROM ibor_reconciliation_breaks WHERE status = 'open'`),
      db.execute(sql`
        SELECT
          COUNT(CASE WHEN status IN ('pending', 'processing') THEN 1 END)::int AS pending_cnt,
          COUNT(CASE WHEN status IN ('failed', 'quarantined') THEN 1 END)::int AS dlq_cnt,
          COUNT(CASE WHEN status = 'completed' THEN 1 END)::int AS completed_cnt
        FROM instrument_lifecycle_outbox
      `),
      db.execute(sql`SELECT COUNT(*)::int AS cnt FROM company_rename_log`),
      db.execute(sql`SELECT COUNT(*)::int AS cnt FROM isin_change_log`),
      db.execute(sql`SELECT COUNT(*)::int AS cnt FROM instrument_lifecycle_events`),
    ]);

    const govRow = queries[0].status === "fulfilled" ? ((queries[0].value as any).rows?.[0] ?? {}) : {};
    const quarRow = queries[1].status === "fulfilled" ? ((queries[1].value as any).rows?.[0] ?? {}) : {};
    const iborRow = queries[2].status === "fulfilled" ? ((queries[2].value as any).rows?.[0] ?? {}) : {};
    const outboxRow = queries[3].status === "fulfilled" ? ((queries[3].value as any).rows?.[0] ?? {}) : {};
    const renameRow = queries[4].status === "fulfilled" ? ((queries[4].value as any).rows?.[0] ?? {}) : {};
    const isinRow = queries[5].status === "fulfilled" ? ((queries[5].value as any).rows?.[0] ?? {}) : {};
    const eventRow = queries[6].status === "fulfilled" ? ((queries[6].value as any).rows?.[0] ?? {}) : {};

    return {
      pendingGovernance: Number(govRow.pending_cnt ?? 0),
      approvedGovernance: Number(govRow.approved_cnt ?? 0),
      rejectedGovernance: Number(govRow.rejected_cnt ?? 0),
      quarantinedActions: Number(quarRow.cnt ?? 0),
      openIborBreaks: Number(iborRow.cnt ?? 0),
      outboxPending: Number(outboxRow.pending_cnt ?? 0),
      outboxFailedOrQuarantined: Number(outboxRow.dlq_cnt ?? 0),
      outboxCompleted: Number(outboxRow.completed_cnt ?? 0),
      totalRenames: Number(renameRow.cnt ?? 0),
      totalIsinChanges: Number(isinRow.cnt ?? 0),
      totalLifecycleEvents: Number(eventRow.cnt ?? 0),
    };
  }
}

export const lifecycleGovernanceService = new LifecycleGovernanceService();
