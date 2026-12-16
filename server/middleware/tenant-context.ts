/**
 * Multi-Tenant PostgreSQL RLS Context Middleware & Transaction Helper
 *
 * Purpose:
 *   Resolves the authenticated tenant/organization ID on incoming requests and
 *   provides `withTenantTransaction()` to bind `app.tenant_id` via PostgreSQL
 *   `set_config(..., true)` (transaction-local) so Row-Level Security policies
 *   enforce hard database-level tenant isolation across B2B / white-label RIAs.
 */

import type { NextFunction, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db";

const TENANT_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Validates and normalizes a tenant identifier to prevent SQL/header injection.
 *
 * @param raw - Candidate tenant ID from authenticated principal or B2B client
 * @returns Sanitized tenant ID (defaults to "default")
 */
export function normalizeTenantId(raw?: string | null): string {
	const candidate = (raw || "").trim();
	if (!candidate) return "default";
	if (!TENANT_ID_RE.test(candidate)) {
		throw new Error(`INVALID_TENANT_ID: Tenant identifier "${candidate}" contains illegal characters.`);
	}
	return candidate;
}

/**
 * Express middleware that attaches `req.tenantId` derived strictly from trusted
 * server-side auth context (B2B client record or user organizationId — never untrusted headers).
 */
export function attachTenantContext(
	req: Request,
	_res: Response,
	next: NextFunction,
): void {
	const authReq = req as any;
	const rawTenant =
		authReq.b2bClient?.id ||
		authReq.user?.organizationId ||
		authReq.user?.tenantId ||
		"default";
	try {
		authReq.tenantId = normalizeTenantId(rawTenant);
		next();
	} catch (err) {
		next(err);
	}
}

/**
 * Executes a Drizzle database transaction with PostgreSQL `app.tenant_id` bound
 * locally to the transaction, activating Row-Level Security isolation policies.
 *
 * @param tenantId - Trusted tenant identifier
 * @param fn - Transaction callback receiving the Drizzle transaction client
 */
export async function withTenantTransaction<T>(
	tenantId: string,
	fn: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>,
): Promise<T> {
	const safeTenantId = normalizeTenantId(tenantId);
	return db.transaction(async (tx) => {
		await tx.execute(
			sql`SELECT set_config('app.tenant_id', ${safeTenantId}, true)`,
		);
		return fn(tx);
	});
}
