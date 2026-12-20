/**
 * SEBI WORM Audit Immutability Triggers & Indexes
 *
 * Enforces database-level Write-Once-Read-Many (WORM) protection on regulatory
 * audit tables using PostgreSQL BEFORE UPDATE OR DELETE triggers.
 */
import { pool } from "../db";

export const WORM_PROTECTED_AUDIT_TABLES = [
	"immutable_audit_logs",
	"sebi_audit_logs",
	"platform_audit_logs",
	"ai_governance_audit_logs",
	"ai_advisory_decision_ledger",
] as const;

export const WORM_TRIGGER_FUNCTION_SQL = `
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'WORM_VIOLATION: table % is append-only and cannot be mutated via %',
    TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;
`;

export function buildWormTriggerAttachSql(tableName: string): string {
	return `
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = '${tableName}'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgname = 'trg_${tableName}_worm_immutable'
    ) THEN
      CREATE TRIGGER trg_${tableName}_worm_immutable
      BEFORE UPDATE OR DELETE ON "${tableName}"
      FOR EACH ROW
      EXECUTE FUNCTION prevent_audit_log_mutation();
    END IF;
  END IF;
END;
$$;
`;
}

export async function ensureWormAuditTriggersAndIndexes(): Promise<void> {
	await pool.query(WORM_TRIGGER_FUNCTION_SQL);

	for (const table of WORM_PROTECTED_AUDIT_TABLES) {
		await pool.query(buildWormTriggerAttachSql(table));
	}

	// Ensure missing performance & forensic lookup indexes on immutable_audit_logs
	await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_immutable_audit_timestamp
      ON immutable_audit_logs (timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_immutable_audit_user
      ON immutable_audit_logs (user_id);
    CREATE INDEX IF NOT EXISTS idx_immutable_audit_entity
      ON immutable_audit_logs (entity_type, entity_id);
  `);
}
