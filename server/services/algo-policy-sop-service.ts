/**
 * @file server/services/algo-policy-sop-service.ts
 * @description Serves canonical, strictly separated Algorithmic Trading Policy & SOP documents:
 *              - Proprietary / Own Account (`FINTEK-POL-PRO-ALGO-2026-01`) -> Admin Portal only (`admin.fintekpro.com`)
 *              - Client-Facing (`FINTEK-POL-CLI-ALGO-2026-01`) -> Main Client Portal (`fintekpro.com`)
 *
 * Compliance (FintekPro GCR v1.0):
 *   - Strict Chinese Wall separation between PRO and CLI document accessors
 *   - Zero dynamic path interpolation (hard allow-list of canonical filenames)
 *   - Deterministic SHA-256 content hash for audit trail & version verification
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";
import { logger } from "../logger";

export const ALGO_POLICY_SOP_SERVICE_VERSION = "1.0.0";

export type AlgoPolicyScope = "proprietary" | "client";

export interface AlgoPolicySopDocument {
	scope: AlgoPolicyScope;
	documentCode: string;
	version: string;
	effectiveDate: string;
	portalBoundary: string;
	accountClassification: "PRO" | "CLI";
	title: string;
	filename: string;
	sha256: string;
	markdown: string;
	serviceVersion: string;
	loadedAt: string;
}

const CANONICAL_DOCS: Record<
	AlgoPolicyScope,
	{
		filename: string;
		documentCode: string;
		version: string;
		effectiveDate: string;
		portalBoundary: string;
		accountClassification: "PRO" | "CLI";
		title: string;
	}
> = {
	proprietary: {
		filename: "POLICY_AND_SOP_PROPRIETARY_ALGO_TRADING.md",
		documentCode: "FINTEK-POL-PRO-ALGO-2026-01",
		version: "POL-PRO-ALGO-1.2.0",
		effectiveDate: "December 2026",
		portalBoundary: "https://admin.fintekpro.com (Admin Portal Only)",
		accountClassification: "PRO",
		title: "Policy & SOP: Proprietary Algorithmic Trading (Self-Account)",
	},
	client: {
		filename: "POLICY_AND_SOP_CLIENT_ALGO_TRADING.md",
		documentCode: "FINTEK-POL-CLI-ALGO-2026-01",
		version: "POL-CLI-ALGO-1.2.0",
		effectiveDate: "December 2026",
		portalBoundary: "https://fintekpro.com (Main Client Portal Only)",
		accountClassification: "CLI",
		title: "Policy & SOP: Client-Facing Algorithmic Trading",
	},
};

class AlgoPolicySopService {
	private cache = new Map<AlgoPolicyScope, AlgoPolicySopDocument>();

	/**
	 * Loads a canonical Policy & SOP document from the workspace `docs/` directory.
	 *
	 * Inputs: scope ("proprietary" | "client")
	 * Outputs: AlgoPolicySopDocument with full markdown and SHA-256 checksum
	 * Edge cases: checks both process.cwd()/docs and relative fallback; throws if missing.
	 */
	private loadDocument(scope: AlgoPolicyScope): AlgoPolicySopDocument {
		const cached = this.cache.get(scope);
		if (cached) return cached;

		const meta = CANONICAL_DOCS[scope];
		const candidatePaths = [
			path.resolve(process.cwd(), "docs", meta.filename),
			path.resolve(process.cwd(), "..", "docs", meta.filename),
		];

		let resolvedPath: string | null = null;
		for (const candidate of candidatePaths) {
			if (fs.existsSync(candidate)) {
				resolvedPath = candidate;
				break;
			}
		}

		if (!resolvedPath) {
			logger.error("[AlgoPolicySopService] Canonical SOP document not found", {
				event: "ALGO_SOP_MISSING",
				scope,
				filename: meta.filename,
				status: "error",
			});
			throw new Error(`Canonical SOP document not found: ${meta.filename}`);
		}

		const markdown = fs.readFileSync(resolvedPath, "utf8");
		const sha256 = crypto.createHash("sha256").update(markdown, "utf8").digest("hex");

		const doc: AlgoPolicySopDocument = {
			scope,
			documentCode: meta.documentCode,
			version: meta.version,
			effectiveDate: meta.effectiveDate,
			portalBoundary: meta.portalBoundary,
			accountClassification: meta.accountClassification,
			title: meta.title,
			filename: meta.filename,
			sha256,
			markdown,
			serviceVersion: ALGO_POLICY_SOP_SERVICE_VERSION,
			loadedAt: new Date().toISOString(),
		};

		this.cache.set(scope, doc);
		return doc;
	}

	/**
	 * Returns the Proprietary Algorithmic Trading Policy & SOP (`FINTEK-POL-PRO-ALGO-2026-01`).
	 * Intended strictly for Admin Portal (`admin.fintekpro.com`) routes behind `requireAdmin`.
	 */
	getProprietaryPolicySop(): AlgoPolicySopDocument {
		return this.loadDocument("proprietary");
	}

	/**
	 * Returns the Client-Facing Algorithmic Trading Policy & SOP (`FINTEK-POL-CLI-ALGO-2026-01`).
	 * Safe for public & authenticated client display on `fintekpro.com`.
	 */
	getClientPolicySop(): AlgoPolicySopDocument {
		return this.loadDocument("client");
	}
}

export const algoPolicySopService = new AlgoPolicySopService();
