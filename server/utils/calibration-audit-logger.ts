import crypto from "crypto";
import { logger } from "../logger";

export interface EngineCalibrationAuditParams {
	action: string;
	entityType: string;
	entityId: string;
	previousState: unknown;
	newState: unknown;
	metadata?: Record<string, unknown>;
}

/**
 * Appends a tamper-evident, WORM-protected audit record for engine calibration mutations.
 *
 * Purpose   : Maintain 7-year SEBI forensic lineage whenever automated learning loops
 *             mutate scorer thresholds, signal weight overrides, or category gates.
 * Inputs    : action, entityType, entityId, previousState, newState, optional metadata
 * Outputs   : Promise<void> (best-effort; never throws so caller/tests remain resilient)
 * Edge cases: Computes deterministic SHA-256 checksum over canonicalized payload fields;
 *             gracefully logs a warning if DB is unavailable (e.g., offline unit tests).
 */
export async function appendEngineCalibrationAuditLog(
	params: EngineCalibrationAuditParams,
): Promise<void> {
	const timestamp = new Date();
	const timestampIso = timestamp.toISOString();
	const checksumPayload = JSON.stringify({
		action: params.action,
		entityType: params.entityType,
		entityId: params.entityId,
		previousState: params.previousState ?? null,
		newState: params.newState ?? null,
		timestamp: timestampIso,
	});
	const checksum = crypto
		.createHash("sha256")
		.update(checksumPayload)
		.digest("hex");

	try {
		const [{ db }, { immutableAuditLogs }] = await Promise.all([
			import("../db"),
			import("@shared/schema"),
		]);
		await db.insert(immutableAuditLogs).values({
			timestamp,
			eventType: "ENGINE_CALIBRATION",
			action: params.action,
			userId: "SYSTEM",
			userRole: "system",
			entityType: params.entityType,
			entityId: params.entityId,
			previousState: params.previousState ?? null,
			newState: params.newState ?? null,
			metadata: {
				...(params.metadata ?? {}),
				recorded_at: timestampIso,
			},
			checksum,
			previousChecksum: null,
		});
	} catch (err) {
		logger.warn(
			"[CalibrationAuditLogger] Failed to append immutable calibration audit log (non-fatal)",
			{
				event: "ENGINE_CALIBRATION_AUDIT_WRITE_FAILED",
				user_id: "SYSTEM",
				latency_ms: 0,
				status: "warning",
				action: params.action,
				entityType: params.entityType,
				entityId: params.entityId,
				error: err instanceof Error ? err.message : String(err),
			},
		);
	}
}
