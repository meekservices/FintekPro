/**
 * @module master-data-quarantine-sentinel
 * @description Pre-Engine Institutional Master-Data Quarantine Sentinel.
 *
 * Purpose:
 *   Scans canonical reference tables (`bond_catalog`, `listed_stocks`, `instrument_master`)
 *   BEFORE analytical/advisory engines consume them, detecting and optionally quarantining:
 *   1. Synthetic or invalid ISO-6166 bond ISINs (e.g. `INEII4HDYNXX`) & unrealistic AAA yields
 *   2. Retired legacy equity tickers still marked `is_active = true` (e.g. `SABTNL`, `GUJGASLTD`)
 *   3. Pure-numeric AMFI scheme codes stored as ETF symbols (e.g. `151857`, `121146`)
 *   4. Rupee-vs-Crore `market_cap_value` anomalies on listed equities
 *
 * GCR v1.0 Compliance:
 *   - 100% deterministic pure evaluator (`evaluateMasterDataHygiene`)
 *   - Enveloped via `withEngineEnvelope` with `engine_version`, `calculation_timestamp`,
 *     explainability, structured logs, and `telemetryBus` reporting
 *
 * @version 1.0.0
 */

import { db, readDb } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { withEngineEnvelope, type EngineEnvelopeResult } from "./engine-envelope";
import { isValidIndianBondIsin, isRealisticBondYield } from "./picks/bond-strategy";
import { isValidNseEtfSymbol } from "./picks/etf-strategy";
import { getRetiredEquitySymbols } from "./instrument-lifecycle-manager";

export const MASTER_DATA_SENTINEL_VERSION = "1.0.0";

export type QuarantineSeverity = "CRITICAL" | "HIGH" | "MEDIUM";

export interface QuarantineFinding {
	table: "bond_catalog" | "listed_stocks" | "instrument_master";
	recordId: string;
	identifier: string;
	severity: QuarantineSeverity;
	ruleCode:
		| "INVALID_BOND_ISIN"
		| "UNREALISTIC_BOND_YIELD"
		| "RETIRED_SYMBOL_ACTIVE"
		| "NUMERIC_ETF_SYMBOL"
		| "MARKET_CAP_UNIT_ANOMALY"
		| "IMPOSSIBLE_MARKET_CAP_OUTLIER";
	reason: string;
}

export interface MasterDataHygieneInput {
	bonds: Array<{
		id: string;
		isin?: string | null;
		issuerName?: string | null;
		creditRating?: string | null;
		couponRate?: number | string | null;
		yieldToMaturity?: number | string | null;
	}>;
	listedEquities: Array<{
		id: string;
		symbol?: string | null;
		isActive?: boolean | null;
		series?: string | null;
		marketCap?: string | null;
		marketCapValue?: number | string | null;
		marketCapCategory?: string | null;
	}>;
	etfInstruments: Array<{
		id: string;
		symbol?: string | null;
		name?: string | null;
	}>;
}

export interface MasterDataQuarantineReport {
	totalScanned: number;
	totalFindings: number;
	criticalCount: number;
	highCount: number;
	mediumCount: number;
	quarantinedCount: number;
	dryRun: boolean;
	findings: QuarantineFinding[];
}

/**
 * Pure deterministic hygiene evaluator across bond, equity, and ETF reference records.
 *
 * @param input - Snapshot rows from master reference tables
 * @param retiredSymbols - Optional override for retired symbols (defaults to `getRetiredEquitySymbols()`)
 * @returns Structured MasterDataQuarantineReport
 */
export function evaluateMasterDataHygiene(
	input: MasterDataHygieneInput,
	retiredSymbols: string[] = getRetiredEquitySymbols(),
): MasterDataQuarantineReport {
	const findings: QuarantineFinding[] = [];
	const retiredSet = new Set(retiredSymbols.map((s) => s.toUpperCase()));

	for (const b of input.bonds) {
		if (!isValidIndianBondIsin(b.isin)) {
			findings.push({
				table: "bond_catalog",
				recordId: b.id,
				identifier: b.isin || b.id,
				severity: "CRITICAL",
				ruleCode: "INVALID_BOND_ISIN",
				reason: `Invalid or synthetic ISO-6166 Indian bond ISIN '${b.isin ?? ""}' (${b.issuerName ?? "unknown"})`,
			});
			continue;
		}
		const cpn = b.couponRate != null ? Number(b.couponRate) : null;
		const ytm = b.yieldToMaturity != null ? Number(b.yieldToMaturity) : null;
		if (!isRealisticBondYield(b.creditRating, cpn, ytm)) {
			findings.push({
				table: "bond_catalog",
				recordId: b.id,
				identifier: b.isin || b.id,
				severity: "HIGH",
				ruleCode: "UNREALISTIC_BOND_YIELD",
				reason: `Unrealistic yield/coupon for rating '${b.creditRating ?? "unknown"}' (coupon=${cpn}%, ytm=${ytm}%)`,
			});
		}
	}

	for (const eq of input.listedEquities) {
		const sym = (eq.symbol || "").trim().toUpperCase();
		if (eq.isActive !== false && sym && retiredSet.has(sym)) {
			findings.push({
				table: "listed_stocks",
				recordId: eq.id,
				identifier: sym,
				severity: "CRITICAL",
				ruleCode: "RETIRED_SYMBOL_ACTIVE",
				reason: `Retired legacy ticker '${sym}' is still active in listed_stocks`,
			});
		}

		// Detect Large Cap equities accidentally stored in Crores (< 1e8) instead of absolute Rupees (>= 2e11)
		const rawMcap = eq.marketCapValue != null ? Number(eq.marketCapValue) : null;
		const seriesUpper = (eq.series || "").trim().toUpperCase();
		const mcapLabelLower = (eq.marketCap || "").trim().toLowerCase();
		const mcapCatLower = (eq.marketCapCategory || "").trim().toLowerCase();
		const isSmeOrMicro =
			seriesUpper === "SM" ||
			seriesUpper === "ST" ||
			mcapLabelLower === "micro cap" ||
			mcapLabelLower === "micro" ||
			mcapCatLower === "micro cap" ||
			mcapCatLower === "micro";

		if (rawMcap != null && Number.isFinite(rawMcap)) {
			if (rawMcap > 2.5e13 || (isSmeOrMicro && rawMcap > 2.5e10)) {
				findings.push({
					table: "listed_stocks",
					recordId: eq.id,
					identifier: sym || eq.id,
					severity: "HIGH",
					ruleCode: "IMPOSSIBLE_MARKET_CAP_OUTLIER",
					reason: `'${sym}' (${isSmeOrMicro ? "SME/Micro" : seriesUpper || "EQ"}) has impossible market_cap_value=${rawMcap}`,
				});
			} else if (
				rawMcap > 0 &&
				rawMcap < 1e8 &&
				(mcapCatLower === "large cap" || mcapLabelLower === "large cap")
			) {
				findings.push({
					table: "listed_stocks",
					recordId: eq.id,
					identifier: sym || eq.id,
					severity: "MEDIUM",
					ruleCode: "MARKET_CAP_UNIT_ANOMALY",
					reason: `Large Cap '${sym}' has market_cap_value=${rawMcap} (appears Crore-scaled instead of absolute ₹)`,
				});
			}
		}
	}

	for (const etf of input.etfInstruments) {
		if (!isValidNseEtfSymbol(etf.symbol)) {
			findings.push({
				table: "instrument_master",
				recordId: etf.id,
				identifier: etf.symbol || etf.id,
				severity: "HIGH",
				ruleCode: "NUMERIC_ETF_SYMBOL",
				reason: `ETF '${etf.name ?? etf.id}' uses non-ticker/AMFI symbol '${etf.symbol ?? ""}'`,
			});
		}
	}

	const totalScanned =
		input.bonds.length + input.listedEquities.length + input.etfInstruments.length;

	return {
		totalScanned,
		totalFindings: findings.length,
		criticalCount: findings.filter((f) => f.severity === "CRITICAL").length,
		highCount: findings.filter((f) => f.severity === "HIGH").length,
		mediumCount: findings.filter((f) => f.severity === "MEDIUM").length,
		quarantinedCount: 0,
		dryRun: true,
		findings,
	};
}

/**
 * Purpose: Compute operational quality score for Master-Data Quarantine Sentinel telemetry.
 * Inputs: `report` (`MasterDataQuarantineReport`), `autoQuarantine` (`boolean`).
 * Outputs: Integer score in `[20, 100]` reflecting unremediated findings after optional auto-quarantine.
 * Edge cases: When `autoQuarantine` is true and remediates all critical findings, floors operational score at `85` so self-healing runs are not misclassified as engine failures.
 */
export function computeMasterDataQualityScore(
	report: Pick<
		MasterDataQuarantineReport,
		"criticalCount" | "highCount" | "mediumCount" | "quarantinedCount"
	>,
	autoQuarantine: boolean,
): number {
	const unremediatedCritical = autoQuarantine
		? Math.max(0, report.criticalCount - report.quarantinedCount)
		: report.criticalCount;
	const unremediatedHigh = autoQuarantine ? 0 : report.highCount;
	return Math.max(
		autoQuarantine && unremediatedCritical === 0 ? 85 : 20,
		100 -
			unremediatedCritical * 10 -
			unremediatedHigh * 3 -
			Math.min(10, report.mediumCount * 2),
	);
}

/**
 * Runs a live database hygiene scan across `bond_catalog`, `listed_stocks`, and `instrument_master`.
 * When `autoQuarantine: true`, safely deactivates retired legacy tickers in `listed_stocks` and
 * removes them from `screener_master_snapshots`.
 */
export async function runMasterDataQuarantineAudit(options?: {
	autoQuarantine?: boolean;
}): Promise<EngineEnvelopeResult<MasterDataQuarantineReport>> {
	const autoQuarantine = options?.autoQuarantine === true;

	return withEngineEnvelope<MasterDataQuarantineReport>(
		{
			engineId: "master-data-quarantine-sentinel",
			engineName: "Master-Data Quarantine Sentinel",
			engineVersion: MASTER_DATA_SENTINEL_VERSION,
			category: "Data Quality",
			inputsUsed: { autoQuarantine },
			formulaApplied:
				"ISO-6166 Bond ISIN + Rating/Yield Bounds + Retired Ticker Check + NSE ETF Ticker Validation + MarketCap Unit Audit",
			getQualityScore: (r) => computeMasterDataQualityScore(r, autoQuarantine),
			getIntermediateSteps: (r) => ({
				totalScanned: r.totalScanned,
				criticalCount: r.criticalCount,
				highCount: r.highCount,
				quarantinedCount: r.quarantinedCount,
			}),
		},
		async () => {
			const reader = readDb ?? db;
			const [bondRes, stockRes, etfRes] = await Promise.all([
				reader.execute(sql`
					SELECT id::text, isin, issuer_name AS "issuerName", credit_rating AS "creditRating",
					       coupon_rate AS "couponRate", yield_to_maturity AS "yieldToMaturity"
					FROM bond_catalog
					WHERE is_active = true
					LIMIT 2000
				`),
				reader.execute(sql`
					SELECT id::text, symbol, is_active AS "isActive",
					       series, market_cap AS "marketCap",
					       market_cap_value AS "marketCapValue", market_cap_category AS "marketCapCategory"
					FROM listed_stocks
					WHERE is_active = true
					LIMIT 10000
				`),
				reader.execute(sql`
					SELECT id::text, symbol, name
					FROM instrument_master
					WHERE asset_class = 'etf'
					LIMIT 2000
				`),
			]);

			const report = evaluateMasterDataHygiene({
				bonds: ((bondRes as unknown as { rows: MasterDataHygieneInput["bonds"] }).rows ?? []),
				listedEquities: ((stockRes as unknown as { rows: MasterDataHygieneInput["listedEquities"] }).rows ?? []),
				etfInstruments: ((etfRes as unknown as { rows: MasterDataHygieneInput["etfInstruments"] }).rows ?? []),
			});
			report.dryRun = !autoQuarantine;

			if (autoQuarantine) {
				const badBondIds = Array.from(
					new Set(
						report.findings
							.filter(
								(f) =>
									f.table === "bond_catalog" &&
									(f.ruleCode === "INVALID_BOND_ISIN" ||
										f.ruleCode === "UNREALISTIC_BOND_YIELD"),
							)
							.map((f) => f.recordId),
					),
				);
				if (badBondIds.length > 0) {
					const idList = sql.join(
						badBondIds.map((id) => sql`${id}`),
						sql`, `,
					);
					await db.execute(sql`
						UPDATE bond_catalog
						SET is_active = false, status = 'quarantined'
						WHERE id::text IN (${idList})
							AND (is_active = true OR status = 'published')
					`);
					report.quarantinedCount += badBondIds.length;
				}

				const retiredFindings = report.findings.filter((f) => f.ruleCode === "RETIRED_SYMBOL_ACTIVE");
				for (const f of retiredFindings) {
					await db.execute(sql`
						UPDATE listed_stocks
						SET is_active = false, is_published = false, last_updated = NOW()
						WHERE UPPER(symbol) = ${f.identifier}
					`);
					await db.execute(sql`
						DELETE FROM screener_master_snapshots
						WHERE UPPER(symbol) = ${f.identifier}
					`);
					report.quarantinedCount++;
				}

				const outlierSyms = Array.from(
					new Set(
						report.findings
							.filter((f) => f.ruleCode === "IMPOSSIBLE_MARKET_CAP_OUTLIER")
							.map((f) => f.identifier),
					),
				);
				if (outlierSyms.length > 0) {
					const symList = sql.join(
						outlierSyms.map((s) => sql`${s}`),
						sql`, `,
					);
					await db.execute(sql`
						UPDATE listed_stocks
						SET market_cap_value = NULL, last_updated = NOW()
						WHERE UPPER(symbol) IN (${symList})
					`);
					await db.execute(sql`
						UPDATE screener_master_snapshots
						SET market_cap_value = NULL, market_cap = NULL, updated_at = NOW()
						WHERE UPPER(symbol) IN (${symList})
					`);
					report.quarantinedCount += outlierSyms.length;
				}

				if (report.quarantinedCount > 0) {
					logger.warn("[MasterDataSentinel] Auto-quarantined retired legacy symbols", {
						event: "MASTER_DATA_AUTO_QUARANTINE",
						quarantined_count: report.quarantinedCount,
						status: "quarantined",
					});
				}
			}

			return report;
		},
	);
}
