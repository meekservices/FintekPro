/**
 * InstrumentLifecycleManager — v1.0
 *
 * Central orchestrator for all instrument stage transitions across FintekPro.
 * Manages the complete lifecycle:
 *
 *   [unlisted] → [pre_ipo] → [listed]
 *
 * With side-events:
 *   - Name changes   (company renames post-listing or pre-listing)
 *   - ISIN changes   (post-restructuring, rights issues)
 *   - Symbol changes (NSE/BSE ticker renames)
 *
 * Tasks:
 *   A. promoteToPrIpo()      — unlisted → pre_ipo (SEBI/NSE IPO signals)
 *   B. sweepListingTransitions() — pre_ipo → listed (extends UnlistedListingTracker)
 *   C. reconcileNameChanges()— NSE equity master diff → company_rename_log
 *   D. reconcileIsinChanges()— BSE ISIN cross-check → isin_change_log
 *
 * FASP-AI: All lifecycle transitions are audit-logged with full provenance.
 * SEBI: No automated investment action is taken — only advisory pick status updates.
 */

import axios from "axios";
import { db } from "../db";
import { sql, eq, and, or, isNull, ne, inArray } from "drizzle-orm";
import {
	unlistedCompanies,
	unlistedCompanyStatusLog,
	instrumentLifecycleEvents,
	isinChangeLog,
} from "@shared/schema";
import { unlistedListingTracker } from "./unlisted-listing-tracker";
import { logger } from "../logger";

// ── Types ─────────────────────────────────────────────────────────────────────

export type LifecycleStage =
	| "unlisted"
	| "pre_ipo"
	| "ipo"
	| "privately_listed"
	| "listed"
	| "transitioned_to_listed"
	| "delisted"
	| "suspended"
	| "matured"
	| "merged"
	| "inactive"
	| "growth"
	| "mature";

export type TransitionType =
	| "promotion"      // unlisted → pre_ipo
	| "ipo_opening"    // pre_ipo → ipo (Live IPO window active)
	| "listing"        // ipo/pre_ipo → listed
	| "name_change"
	| "isin_change"
	| "symbol_change"
	| "merger"
	| "demerger"
	| "delisting"
	| "maturity"
	| "mf_merger"
	| "mf_stale"
	| "admin_override";

export interface LifecycleTransition {
	instrumentId: string;
	instrumentName: string;
	isin?: string;
	fromStage: LifecycleStage;
	toStage: LifecycleStage;
	transitionType: TransitionType;
	detectedBy: string;
	exchange?: string;
	exchangeSymbol?: string;
	picksExpired: number;
	picksCreated: number;
	notes?: string;
}

export interface NameChangeEvent {
	instrumentId: string;
	oldName: string;
	newName: string;
	oldSymbol?: string;
	newSymbol?: string;
	isin?: string;
	source: string;
}

export interface IsinChangeEvent {
	instrumentId: string;
	instrumentName: string;
	oldIsin: string;
	newIsin: string;
	changeReason: string;
	source: string;
}

export interface KnownCompanyRename {
	isin: string;
	oldIsin?: string;
	symbol: string;
	oldSymbol?: string;
	newSymbol?: string;
	bseCode?: string;
	oldName: string;
	newName: string;
	aliases?: string[];
	effectiveDate: string;
	reason: string;
}

export const KNOWN_COMPANY_RENAMES: KnownCompanyRename[] = [
	{
		isin: "INE416A01051",
		oldIsin: "INE416A01044",
		symbol: "AQYLON",
		oldSymbol: "SABTNL",
		newSymbol: "AQYLON",
		bseCode: "530943",
		oldName: "Sri Adhikari Brothers Television Network Limited",
		newName: "Aqylon Nexus Ltd",
		aliases: ["adhikari brothers", "sri adhikari", "aqylon nexus", "sabtnl"],
		effectiveDate: "2026-02-11",
		reason: "NSE Circular NSE/CML/72650 (Ref 0190/2026, eff. Feb 11 2026): Sri Adhikari Brothers Television Network Limited (SABTNL) renamed to Aqylon Nexus Limited (AQYLON, BSE Scrip Code 530943 / Scrip ID AQYLON); ISIN updated INE416A01044 -> INE416A01051 on 10:1 face value split (NSE/CML/73034, eff. Mar 5 2026)",
	},
	{
		isin: "INE844O01030",
		symbol: "GUJENERGY",
		oldSymbol: "GUJGASLTD",
		newSymbol: "GUJENERGY",
		bseCode: "539336",
		oldName: "Gujarat Gas Ltd.",
		newName: "Gujarat Energy Limited",
		aliases: ["gujarat gas", "gujgasltd"],
		effectiveDate: "2026-07-01",
		reason: "NSE Circular NSE/CML/74850 (Ref 1009/2026): Scheme of Amalgamation & Name/Symbol Change from Gujarat Gas Limited (GUJGASLTD) to Gujarat Energy Limited (GUJENERGY)",
	},
];

// Runtime cache hydrated from company_rename_log for zero-latency canonical resolution
const _runtimeRenameCache: KnownCompanyRename[] = [];

/**
 * Returns all retired legacy equity ticker symbols (where oldSymbol !== newSymbol)
 * from both static KNOWN_COMPANY_RENAMES and the runtime DB rename cache.
 * Used by screener queries and snapshot builders to prevent duplicate entities (e.g. SABTNL alongside AQYLON).
 */
export function getRetiredEquitySymbols(): string[] {
	const retired = new Set<string>();
	for (const entry of [...KNOWN_COMPANY_RENAMES, ..._runtimeRenameCache]) {
		const oldSym = entry.oldSymbol?.trim().toUpperCase();
		const newSym = (entry.newSymbol || entry.symbol)?.trim().toUpperCase();
		if (oldSym && newSym && oldSym !== newSym) {
			retired.add(oldSym);
		}
	}
	return Array.from(retired);
}

/**
 * Resolves the canonical current symbol, company name, and ISIN for an Indian equity,
 * handling NSE/BSE corporate name and ticker migrations (e.g. GUJGASLTD -> GUJENERGY, SABTNL -> Aqylon Nexus Ltd).
 *
 * @param input Identifier hints ({ isin, symbol, name })
 * @returns Canonical identity { isin, symbol, name, oldSymbol, oldName, effectiveDate } or null if no rename applies
 */
export function resolveCanonicalEquityIdentity(input: {
	isin?: string | null;
	symbol?: string | null;
	name?: string | null;
}): {
	isin: string;
	oldIsin?: string;
	symbol: string;
	bseCode?: string;
	name: string;
	oldSymbol: string;
	oldName: string;
	effectiveDate: string;
} | null {
	const isinUpper = input.isin?.trim().toUpperCase();
	const symUpper = input.symbol?.trim().toUpperCase();
	const nameLower = input.name?.trim().toLowerCase() ?? "";

	const allEntries = [...KNOWN_COMPANY_RENAMES, ..._runtimeRenameCache];
	for (const entry of allEntries) {
		const targetOldSym = (entry.oldSymbol || entry.symbol).toUpperCase();
		const targetNewSym = (entry.newSymbol || entry.symbol).toUpperCase();
		const isinMatch = Boolean(
			isinUpper &&
				((entry.isin && isinUpper === entry.isin.toUpperCase()) ||
					(entry.oldIsin && isinUpper === entry.oldIsin.toUpperCase())),
		);
		const symMatch = Boolean(
			symUpper &&
				(symUpper === targetOldSym ||
					symUpper === targetNewSym ||
					(entry.bseCode && symUpper === entry.bseCode.toUpperCase())),
		);
		const aliasMatch = Boolean(
			nameLower &&
				(entry.aliases?.some((a) => nameLower.includes(a.toLowerCase())) ||
					nameLower === entry.oldName.toLowerCase() ||
					nameLower === entry.newName.toLowerCase()),
		);

		if (isinMatch || symMatch || aliasMatch) {
			return {
				isin: entry.isin,
				oldIsin: entry.oldIsin,
				symbol: targetNewSym,
				bseCode: entry.bseCode,
				name: entry.newName,
				oldSymbol: targetOldSym,
				oldName: entry.oldName,
				effectiveDate: entry.effectiveDate,
			};
		}
	}
	return null;
}

// ── NSE upcoming IPO API (public, no auth) ────────────────────────────────────
// Returns companies that have filed for IPO or have an upcoming listing.
// Format: { ipoOpenDate, ipoCloseDate, companyName, isin, symbol, exchange }
const NSE_IPO_URL = "https://www.nseindia.com/api/ipo";
const NSE_HEADERS = {
	"User-Agent":
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
	Accept: "application/json",
	Referer: "https://www.nseindia.com/",
};

// ── SEBI DRHP filings API ─────────────────────────────────────────────────────
// Searches SEBI's public disclosure portal for recent DRHP filings.
// (Best-effort — falls back to name matching)
const SEBI_DRHP_URL =
	"https://www.sebi.gov.in/sebiweb/other/OtherAction.do?doRecognisedFpi=yes&intmId=22";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── Helper: structured log ────────────────────────────────────────────────────
function lifecycleLog(event: string, data: Record<string, any>) {
	logger.info(`[LifecycleManager] ${event}`, {
		event,
		user_id: "system",
		timestamp: new Date().toISOString(),
		...data,
	});
}

// ── Helper: write lifecycle event to DB ──────────────────────────────────────
async function auditLifecycleEvent(
	params: Omit<
		typeof instrumentLifecycleEvents.$inferInsert,
		"id" | "createdAt"
	>,
	executor: Pick<typeof db, "insert"> = db,
): Promise<void> {
	await executor.insert(instrumentLifecycleEvents).values(params);
}

/**
 * Runs an optional relational propagation step inside an isolated PostgreSQL SAVEPOINT
 * so non-existent optional tables/columns in partial schemas do not abort the enclosing transaction.
 */
async function safeTxStep(
	tx: Pick<typeof db, "execute">,
	savepointName: string,
	fn: () => Promise<void>,
): Promise<void> {
	const safeSp = savepointName.replace(/[^a-zA-Z0-9_]/g, "");
	await tx.execute(sql.raw(`SAVEPOINT ${safeSp}`));
	try {
		await fn();
		await tx.execute(sql.raw(`RELEASE SAVEPOINT ${safeSp}`));
	} catch {
		await tx.execute(sql.raw(`ROLLBACK TO SAVEPOINT ${safeSp}`));
	}
}

/**
 * Builds parameterized expiry predicate without string-interpolated `sql.raw` lists
 * or overly broad first-word ILIKE wildcards.
 */
export async function expirePicks(
	instrumentId: string,
	instrumentName: string,
	categories: string[],
	isin?: string | null,
): Promise<number> {
	if (categories.length === 0) return 0;
	const cleanIsin = isin?.trim().toUpperCase();
	const cleanName = instrumentName.trim();
	const categoryPred = sql`category::text IN (${sql.join(categories.map((c) => sql`${c}`), sql`, `)})`;
	const matchPred =
		cleanIsin && cleanIsin.length === 12
			? sql`(instrument_id = ${instrumentId} OR isin = ${cleanIsin} OR (${cleanName} <> '' AND LOWER(TRIM(instrument_name)) = LOWER(${cleanName})))`
			: sql`(instrument_id = ${instrumentId} OR (${cleanName} <> '' AND LOWER(TRIM(instrument_name)) = LOWER(${cleanName})))`;

	const result = await db.execute(sql`
    UPDATE daily_picks
    SET    status = 'expired', updated_at = NOW()
    WHERE  status = 'live'
      AND  ${categoryPred}
      AND  ${matchPred}
  `);
	return (result as any).rowCount ?? 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// InstrumentLifecycleManager
// ─────────────────────────────────────────────────────────────────────────────
export class InstrumentLifecycleManager {
	// ── Task A: Detect unlisted → pre_ipo promotions ───────────────────────────
	/**
	 * Checks active unlisted companies against NSE upcoming IPO list and SEBI
	 * DRHP filings. When a match is found, promotes the company to pre_ipo and
	 * emits a new pre_ipo daily pick.
	 *
	 * @returns List of companies promoted to pre_ipo
	 */
	async promoteToPreIpo(): Promise<LifecycleTransition[]> {
		const promoted: LifecycleTransition[] = [];
		const sweepStart = Date.now();

		lifecycleLog("LIFECYCLE_PREIPO_SWEEP_START", { status: "started" });

		try {
			// 1. Fetch unlisted companies eligible for promotion
			//    (excludes those already in pre_ipo / listed / inactive)
			const candidates = await db
				.select()
				.from(unlistedCompanies)
				.where(
					and(
						eq(unlistedCompanies.status, "active"),
						or(
							isNull(unlistedCompanies.listingStage),
							eq(unlistedCompanies.listingStage, "unlisted"),
							eq(unlistedCompanies.listingStage, "growth"),
							eq(unlistedCompanies.listingStage, "mature"),
						),
					),
				)
				.limit(200);

			if (candidates.length === 0) return [];

			// 2. Fetch NSE upcoming IPO list (public API)
			const nseIpoNames = await this.fetchNseUpcomingIpos();

			// 3. Match each candidate against IPO signals
			for (const company of candidates) {
				try {
					const matched = this.matchIpoSignal(company, nseIpoNames);
					if (!matched) continue;

					// 4. Promote: update listing_stage
					await db
						.update(unlistedCompanies)
						.set({
							listingStage: "pre_ipo",
							updatedAt: new Date(),
						})
						.where(eq(unlistedCompanies.id, company.id));

					// 5. Expire any live unlisted pick for this company
					const picksExpired = await expirePicks(
						company.id,
						company.name,
						["unlisted"],
						company.isin,
					);

					// 6. Insert a new pre_ipo pick directly
					const picksCreated = await this.insertPreIpoPick(company);

					// 7. Audit log — unlisted_company_status_log
					await db.insert(unlistedCompanyStatusLog).values({
						companyId: company.id,
						previousStatus: company.listingStage ?? "unlisted",
						newStatus: "pre_ipo",
						statusSource: matched.source,
						notes: `Auto-promoted | Signal: ${matched.signal} | Source: ${matched.source}`,
					} as any);

					// 8. Lifecycle event
					await auditLifecycleEvent({
						instrumentId: company.id,
						instrumentName: company.name,
						isin: company.isin ?? undefined,
						sourceTable: "unlisted_companies",
						fromStage: company.listingStage ?? "unlisted",
						toStage: "pre_ipo",
						transitionType: "promotion",
						detectedBy: matched.source,
						picksExpired,
						picksCreated,
						notes: `Signal: ${matched.signal}`,
					});

					const transition: LifecycleTransition = {
						instrumentId: company.id,
						instrumentName: company.name,
						isin: company.isin ?? undefined,
						fromStage: (company.listingStage ?? "unlisted") as LifecycleStage,
						toStage: "pre_ipo",
						transitionType: "promotion",
						detectedBy: matched.source,
						picksExpired,
						picksCreated,
						notes: matched.signal,
					};
					promoted.push(transition);

					lifecycleLog("LIFECYCLE_PROMOTED_TO_PREIPO", {
						status: "success",
						instrumentId: company.id,
						instrumentName: company.name,
						signal: matched.signal,
						picksExpired,
						picksCreated,
					});

					await sleep(500);
				} catch (err: any) {
					lifecycleLog("LIFECYCLE_PROMOTION_ERROR", {
						status: "error",
						instrumentId: company.id,
						instrumentName: company.name,
						error: err?.message,
					});
				}
			}
		} catch (err: any) {
			lifecycleLog("LIFECYCLE_PREIPO_SWEEP_ERROR", {
				status: "error",
				error: err?.message,
			});
		}

		lifecycleLog("LIFECYCLE_PREIPO_SWEEP_DONE", {
			status: "success",
			promoted: promoted.length,
			latency_ms: Date.now() - sweepStart,
		});

		return promoted;
	}

	// ── Task B: pre_ipo → listed (extends UnlistedListingTracker) ──────────────
	/**
	 * Sweeps pre_ipo companies for listing using BSE/NSE APIs.
	 * On listing detection:
	 *   - Updates listing_stage = 'listed', status = 'inactive'
	 *   - Expires BOTH unlisted AND pre_ipo picks
	 *   - Handles name/ISIN changes discovered during listing check
	 */
	async sweepPreIpoListings(): Promise<LifecycleTransition[]> {
		const transitions: LifecycleTransition[] = [];

		// The existing UnlistedListingTracker handles the exchange API calls.
		// We extend it by also sweeping pre_ipo companies here.
		const preIpoCandidates = await db
			.select()
			.from(unlistedCompanies)
			.where(
				and(
					eq(unlistedCompanies.status, "active"),
					eq(unlistedCompanies.listingStage, "pre_ipo"),
				),
			)
			.limit(50);

		for (const company of preIpoCandidates) {
			try {
				// Re-use the existing single-company check in the UnlistedListingTracker
				const result = await unlistedListingTracker.checkSingleCompany(
					company.id,
				);
				if (!result) continue;

				// The tracker already expired `unlisted` picks — also expire `pre_ipo`
				const preIpoExpired = await expirePicks(
					company.id,
					company.name,
					["pre_ipo"],
					company.isin,
				);

				// Auto-seed newly graduated equity into listed_stocks & instrument_master so catalog stays cohesive
				const listedSymbol = (result.nseSymbol || "").trim().toUpperCase();
				const listedIsin = (company.isin || "").trim().toUpperCase();
				if (listedSymbol && listedIsin.length === 12) {
					try {
						const uid = `UID_${listedIsin}`;
						await db.execute(sql`
							INSERT INTO listed_stocks (symbol, isin, company_name, sector, is_active, data_source, last_updated)
							VALUES (${listedSymbol}, ${listedIsin}, ${company.name}, ${company.sector || "Diversified"}, true, 'lifecycle_ipo_graduation', NOW())
							ON CONFLICT (symbol) DO UPDATE SET
								isin = COALESCE(listed_stocks.isin, EXCLUDED.isin),
								company_name = EXCLUDED.company_name,
								is_active = true,
								last_updated = NOW()
						`);
						await db.execute(sql`
							INSERT INTO instrument_master
								(isin, instrument_uid, symbol, name, asset_class, category, is_active, source, created_at, updated_at)
							VALUES
								(${listedIsin}, ${uid}, ${listedSymbol}, ${company.name}, 'equity', ${company.sector || "Diversified"}, true, 'lifecycle_ipo_graduation', NOW(), NOW())
							ON CONFLICT (isin) DO UPDATE SET
								instrument_uid = COALESCE(instrument_master.instrument_uid, EXCLUDED.instrument_uid),
								symbol = EXCLUDED.symbol,
								name = EXCLUDED.name,
								is_active = true,
								updated_at = NOW()
						`);
					} catch (seedErr: any) {
						lifecycleLog("LIFECYCLE_IPO_CATALOG_UPSERT_WARN", {
							status: "warn",
							instrumentId: company.id,
							symbol: listedSymbol,
							error: seedErr?.message,
						});
					}
				}

				// Audit the pre_ipo → listed lifecycle event
				await auditLifecycleEvent({
					instrumentId: company.id,
					instrumentName: company.name,
					isin: company.isin ?? undefined,
					sourceTable: "unlisted_companies",
					fromStage: "pre_ipo",
					toStage: "listed",
					transitionType: "listing",
					detectedBy: result.detectedBy,
					exchange: result.exchange,
					exchangeSymbol: result.nseSymbol,
					picksExpired: preIpoExpired + result.picksExpired,
					picksCreated: 0,
					effectiveDate: result.listedOn,
					notes: `Exchange: ${result.exchange} | Symbol: ${result.nseSymbol}`,
				});

				transitions.push({
					instrumentId: company.id,
					instrumentName: company.name,
					fromStage: "pre_ipo",
					toStage: "listed",
					transitionType: "listing",
					detectedBy: result.detectedBy,
					exchange: result.exchange,
					exchangeSymbol: result.nseSymbol,
					picksExpired: preIpoExpired + result.picksExpired,
					picksCreated: 0,
				});

				await sleep(1200);
			} catch (err: any) {
				lifecycleLog("LIFECYCLE_LISTING_ERROR", {
					status: "error",
					instrumentId: company.id,
					error: err?.message,
				});
			}
		}

		// Also run overlap sweep against listed_stocks
		const overlapTransitions = await this.sweepListedStockOverlap();
		transitions.push(...overlapTransitions);

		return transitions;
	}

	/**
	 * Sweep to detect unlisted companies that already exist in listed_stocks.
	 * Any active unlisted company that has graduated (e.g. Swiggy, ANANTAM, Roadstar, etc.):
	 * 1. Has status updated to 'inactive', listingStage to 'transitioned_to_listed'
	 * 2. All active unlisted/pre_ipo picks for that instrument are expired
	 * 3. All unlisted/pre_ipo picks with price <= 0 are expired as irregularities
	 */
	async sweepListedStockOverlap(): Promise<LifecycleTransition[]> {
		const transitions: LifecycleTransition[] = [];
		const sweepStart = Date.now();

		try {
			// Find unlisted companies that exist in listed_stocks
			const overlapResult = await db.execute(sql`
				SELECT u.id, u.name, u.listing_stage, u.isin, l.symbol, l.company_name as listed_name
				FROM unlisted_companies u
				JOIN listed_stocks l ON (
					LOWER(u.name) = LOWER(l.company_name)
					OR LOWER(u.name) = LOWER(l.symbol)
					OR (u.isin IS NOT NULL AND u.isin != '' AND u.isin = l.isin)
				)
				WHERE u.status = 'active'
			`);

			const overlapRows = (overlapResult as any).rows ?? [];

			for (const row of overlapRows) {
				try {
					// 1. Mark unlisted record as transitioned_to_listed and inactive
					await db
						.update(unlistedCompanies)
						.set({
							status: "inactive",
							listingStage: "transitioned_to_listed",
							updatedAt: new Date(),
						})
						.where(eq(unlistedCompanies.id, row.id));

					// 2. Expire all live picks in unlisted and pre_ipo categories
					const expiredPicks = await expirePicks(row.id, row.name, ["unlisted", "pre_ipo"], row.isin);

					// 3. Log status change
					await db.insert(unlistedCompanyStatusLog).values({
						companyId: row.id,
						previousStatus: row.listing_stage ?? "unlisted",
						newStatus: "transitioned_to_listed",
						statusSource: "LISTED_STOCKS_OVERLAP_SWEEP",
						exchangeSymbol: row.symbol,
						exchangeName: "NSE",
						notes: `Auto-graduated | Exists in listed_stocks as ${row.symbol} (${row.listed_name})`,
					} as any);

					const transition: LifecycleTransition = {
						instrumentId: row.id,
						instrumentName: row.name,
						isin: row.isin ?? undefined,
						fromStage: (row.listing_stage ?? "unlisted") as LifecycleStage,
						toStage: "listed",
						transitionType: "listing",
						detectedBy: "LISTED_STOCKS_OVERLAP_SWEEP",
						exchange: "NSE",
						exchangeSymbol: row.symbol,
						picksExpired: expiredPicks,
						picksCreated: 0,
						notes: `Graduated to listed stock: ${row.symbol}`,
					};
					transitions.push(transition);

					lifecycleLog("LIFECYCLE_OVERLAP_TRANSITIONED", {
						companyId: row.id,
						name: row.name,
						symbol: row.symbol,
						picksExpired: expiredPicks,
					});
				} catch (err: any) {
					lifecycleLog("LIFECYCLE_OVERLAP_ERROR", {
						companyId: row.id,
						error: err?.message,
					});
				}
			}

			// 4. Also clean up any zero-price or negative-price picks in daily_picks
			const zeroPriceExpired = await db.execute(sql`
				UPDATE daily_picks
				SET status = 'expired', updated_at = NOW()
				WHERE category::text IN ('unlisted', 'pre_ipo')
				  AND status = 'live'
				  AND (reco_price <= 0 OR reco_price IS NULL OR current_price <= 0 OR current_price IS NULL)
			`);
			const zeroCount = (zeroPriceExpired as any).rowCount ?? 0;
			if (zeroCount > 0) {
				lifecycleLog("LIFECYCLE_ZERO_PRICE_PICKS_EXPIRED", { count: zeroCount });
			}
		} catch (err: any) {
			lifecycleLog("LIFECYCLE_OVERLAP_SWEEP_FAILED", { error: err?.message });
		}

		lifecycleLog("LIFECYCLE_OVERLAP_SWEEP_DONE", {
			transitioned: transitions.length,
			latency_ms: Date.now() - sweepStart,
		});

		return transitions;
	}

	// ── Task C: Name & symbol change reconciliation ───────────────────────────
	/**
	 * Atomically propagates a corporate name and/or NSE/BSE symbol rename across:
	 * daily_picks, listed_stocks, instrument_master, isin_registry, golden_prices,
	 * unlisted_companies, portfolio_holdings, comprehensive_holdings, model_portfolio_holdings,
	 * research_list_items, screener_stocks, company_rename_log, and instrument_lifecycle_events,
	 * then rotates active symbol mappings and invalidates pricing/vendor caches.
	 */
	async applyCorporateRenameToDatabase(params: {
		isin: string;
		oldIsin?: string | null;
		bseCode?: string | null;
		oldSymbol?: string | null;
		newSymbol: string;
		oldName: string;
		newName: string;
		aliases?: string[];
		effectiveDate?: string;
		source: string;
		notes?: string;
	}): Promise<{ updated: boolean }> {
		const newIsin = params.isin.trim().toUpperCase();
		const oldIsin = params.oldIsin ? params.oldIsin.trim().toUpperCase() : null;
		const oldSym = (params.oldSymbol || params.newSymbol).trim().toUpperCase();
		const newSym = params.newSymbol.trim().toUpperCase();
		const bseCode = params.bseCode?.trim() || null;
		const effectiveDate = params.effectiveDate || new Date().toISOString().split("T")[0];
		const symbolChanged = oldSym !== newSym;
		const isinChanged = Boolean(oldIsin && oldIsin !== newIsin);
		const aliasPatterns = (params.aliases || []).filter(Boolean).map((a) => `%${a}%`);

		const isNewEvent = await db.transaction(async (tx) => {
			// 1. Update daily_picks (instrument_name, symbol, and canonical ISIN)
			if (aliasPatterns.length > 0) {
				for (const pat of aliasPatterns) {
					await tx.execute(sql`
						UPDATE daily_picks
						SET instrument_name = ${params.newName},
						    symbol = ${newSym},
						    isin = ${newIsin},
						    updated_at = NOW()
						WHERE (isin = ${newIsin} OR (${oldIsin}::text IS NOT NULL AND isin = ${oldIsin}) OR UPPER(symbol) = ${oldSym} OR instrument_name ILIKE ${pat})
						  AND (instrument_name IS DISTINCT FROM ${params.newName} OR UPPER(COALESCE(symbol, '')) != ${newSym} OR UPPER(COALESCE(isin, '')) != ${newIsin})
					`);
				}
			} else {
				await tx.execute(sql`
					UPDATE daily_picks
					SET instrument_name = ${params.newName},
					    symbol = ${newSym},
					    isin = ${newIsin},
					    updated_at = NOW()
					WHERE (isin = ${newIsin} OR (${oldIsin}::text IS NOT NULL AND isin = ${oldIsin}) OR UPPER(symbol) = ${oldSym})
					  AND (instrument_name IS DISTINCT FROM ${params.newName} OR UPPER(COALESCE(symbol, '')) != ${newSym} OR UPPER(COALESCE(isin, '')) != ${newIsin})
				`);
			}

			// 2. Update listed_stocks (retire duplicate oldSymbol row if canonical newSymbol already exists)
			await safeTxStep(tx, "sp_listed_stocks", async () => {
				if (symbolChanged) {
					await tx.execute(sql`
						UPDATE listed_stocks
						SET is_active = false,
						    is_published = false,
						    last_updated = NOW()
						WHERE UPPER(symbol) = ${oldSym}
						  AND EXISTS (
						    SELECT 1 FROM listed_stocks canonical
						    WHERE UPPER(canonical.symbol) = ${newSym}
						  )
					`);
				}
				await tx.execute(sql`
					UPDATE listed_stocks
					SET company_name = ${params.newName},
					    symbol = CASE
					      WHEN EXISTS (
					        SELECT 1 FROM listed_stocks other
					        WHERE UPPER(other.symbol) = ${newSym}
					          AND other.isin IS DISTINCT FROM ${newIsin}
					          AND (${oldIsin}::text IS NULL OR other.isin IS DISTINCT FROM ${oldIsin})
					      ) THEN symbol
					      ELSE ${newSym}
					    END,
					    isin = CASE
					      WHEN EXISTS (
					        SELECT 1 FROM listed_stocks other
					        WHERE UPPER(other.isin) = ${newIsin}
					          AND UPPER(other.symbol) NOT IN (${oldSym}, ${newSym})
					      ) THEN isin
					      ELSE ${newIsin}
					    END,
					    bse_code = COALESCE(NULLIF(bse_code, ''), ${bseCode}),
					    last_updated = NOW()
					WHERE (isin = ${newIsin} OR (${oldIsin}::text IS NOT NULL AND isin = ${oldIsin}) OR UPPER(symbol) = ${oldSym})
					  AND is_active = true
					  AND (company_name IS DISTINCT FROM ${params.newName} OR UPPER(symbol) != ${newSym} OR UPPER(COALESCE(isin, '')) != ${newIsin} OR (${bseCode}::text IS NOT NULL AND COALESCE(bse_code, '') = ''))
				`);
			});

			// 3. Update instrument_master
			await safeTxStep(tx, "sp_instrument_master", async () => {
				await tx.execute(sql`
					UPDATE instrument_master
					SET name = ${params.newName},
					    symbol = ${newSym},
					    isin = ${newIsin},
					    updated_at = NOW()
					WHERE (isin = ${newIsin} OR (${oldIsin}::text IS NOT NULL AND isin = ${oldIsin}) OR UPPER(COALESCE(symbol, '')) = ${oldSym})
					  AND (name IS DISTINCT FROM ${params.newName} OR UPPER(COALESCE(symbol, '')) != ${newSym} OR UPPER(COALESCE(isin, '')) != ${newIsin})
				`);
			});

			// 4. Update isin_registry (uses canonical_name + nse_symbol)
			await safeTxStep(tx, "sp_isin_registry", async () => {
				await tx.execute(sql`
					UPDATE isin_registry
					SET canonical_name = ${params.newName},
					    nse_symbol = ${newSym},
					    bse_code = COALESCE(bse_code, CASE WHEN ${bseCode}::text ~ '^\d+$' THEN ${bseCode}::integer ELSE NULL END),
					    updated_at = NOW()
					WHERE isin = ${newIsin}
					  AND (canonical_name IS DISTINCT FROM ${params.newName} OR UPPER(COALESCE(nse_symbol, '')) != ${newSym})
				`);
				if (isinChanged && oldIsin) {
					await tx.execute(sql`
						UPDATE isin_registry
						SET isin = ${newIsin},
						    canonical_name = ${params.newName},
						    nse_symbol = ${newSym},
						    bse_code = COALESCE(bse_code, CASE WHEN ${bseCode}::text ~ '^\d+$' THEN ${bseCode}::integer ELSE NULL END),
						    updated_at = NOW()
						WHERE isin = ${oldIsin}
						  AND NOT EXISTS (SELECT 1 FROM isin_registry existing WHERE existing.isin = ${newIsin})
					`);
				}
			});

			// 5. Update golden_prices.symbol & isin so time-series stays unified across ticker/ISIN migration
			if (symbolChanged || isinChanged) {
				await safeTxStep(tx, "sp_golden_prices", async () => {
					await tx.execute(sql`
						UPDATE golden_prices
						SET symbol = ${newSym},
						    isin = ${newIsin},
						    updated_at = NOW()
						WHERE (isin = ${newIsin} OR (${oldIsin}::text IS NOT NULL AND isin = ${oldIsin}))
						  AND (UPPER(COALESCE(symbol, '')) != ${newSym} OR UPPER(COALESCE(isin, '')) != ${newIsin})
					`);
				});
			}

			// 6. Update unlisted_companies if applicable
			await safeTxStep(tx, "sp_unlisted_companies", async () => {
				await tx.execute(sql`
					UPDATE unlisted_companies
					SET name = ${params.newName}, isin = ${newIsin}, updated_at = NOW()
					WHERE (isin = ${newIsin} OR (${oldIsin}::text IS NOT NULL AND isin = ${oldIsin}))
					  AND (name IS DISTINCT FROM ${params.newName} OR isin IS DISTINCT FROM ${newIsin})
				`);
			});

			// 7. Propagate across client IBOR, model portfolios, research lists, and screeners
			await safeTxStep(tx, "sp_portfolio_holdings", async () => {
				await tx.execute(sql`
					UPDATE portfolio_holdings
					SET symbol = ${newSym},
					    name = ${params.newName},
					    isin = ${newIsin},
					    updated_at = NOW()
					WHERE (isin = ${newIsin} OR (${oldIsin}::text IS NOT NULL AND isin = ${oldIsin}) OR UPPER(COALESCE(symbol, '')) = ${oldSym})
					  AND (name IS DISTINCT FROM ${params.newName} OR UPPER(COALESCE(symbol, '')) != ${newSym} OR UPPER(COALESCE(isin, '')) != ${newIsin})
				`);
			});

			await safeTxStep(tx, "sp_comprehensive_holdings", async () => {
				await tx.execute(sql`
					UPDATE comprehensive_holdings
					SET symbol = ${newSym},
					    asset_name = ${params.newName},
					    isin = ${newIsin},
					    updated_at = NOW()
					WHERE (isin = ${newIsin} OR (${oldIsin}::text IS NOT NULL AND isin = ${oldIsin}) OR UPPER(COALESCE(symbol, '')) = ${oldSym})
					  AND (asset_name IS DISTINCT FROM ${params.newName} OR UPPER(COALESCE(symbol, '')) != ${newSym} OR UPPER(COALESCE(isin, '')) != ${newIsin})
				`);
			});

			await safeTxStep(tx, "sp_model_portfolio_holdings", async () => {
				await tx.execute(sql`
					UPDATE model_portfolio_holdings
					SET symbol = ${newSym},
					    instrument_name = ${params.newName},
					    isin = ${newIsin},
					    updated_at = NOW()
					WHERE (isin = ${newIsin} OR (${oldIsin}::text IS NOT NULL AND isin = ${oldIsin}) OR UPPER(COALESCE(symbol, '')) = ${oldSym})
					  AND (instrument_name IS DISTINCT FROM ${params.newName} OR UPPER(COALESCE(symbol, '')) != ${newSym} OR UPPER(COALESCE(isin, '')) != ${newIsin})
				`);
			});

			await safeTxStep(tx, "sp_research_list_items", async () => {
				await tx.execute(sql`
					UPDATE research_list_items
					SET instrument_symbol = ${newSym},
					    instrument_name = ${params.newName},
					    instrument_isin = ${newIsin},
					    updated_at = NOW()
					WHERE (instrument_isin = ${newIsin} OR (${oldIsin}::text IS NOT NULL AND instrument_isin = ${oldIsin}) OR UPPER(COALESCE(instrument_symbol, '')) = ${oldSym})
					  AND (instrument_name IS DISTINCT FROM ${params.newName} OR UPPER(COALESCE(instrument_symbol, '')) != ${newSym} OR UPPER(COALESCE(instrument_isin, '')) != ${newIsin})
				`);
			});

			await safeTxStep(tx, "sp_screener_stocks", async () => {
				if (symbolChanged) {
					await tx.execute(sql`
						UPDATE screener_stocks
						SET is_active = false,
						    updated_at = NOW()
						WHERE UPPER(symbol) = ${oldSym}
						  AND EXISTS (
						    SELECT 1 FROM screener_stocks canonical
						    WHERE UPPER(canonical.symbol) = ${newSym}
						  )
					`);
				}
				await tx.execute(sql`
					UPDATE screener_stocks
					SET company_name = ${params.newName},
					    symbol = CASE
					      WHEN EXISTS (
					        SELECT 1 FROM screener_stocks other
					        WHERE UPPER(other.symbol) = ${newSym}
					          AND other.isin IS DISTINCT FROM ${newIsin}
					          AND (${oldIsin}::text IS NULL OR other.isin IS DISTINCT FROM ${oldIsin})
					      ) THEN symbol
					      ELSE ${newSym}
					    END,
					    isin = CASE
					      WHEN EXISTS (
					        SELECT 1 FROM screener_stocks other
					        WHERE UPPER(other.isin) = ${newIsin}
					          AND UPPER(other.symbol) NOT IN (${oldSym}, ${newSym})
					      ) THEN isin
					      ELSE ${newIsin}
					    END,
					    updated_at = NOW()
					WHERE (isin = ${newIsin} OR (${oldIsin}::text IS NOT NULL AND isin = ${oldIsin}) OR UPPER(symbol) = ${oldSym})
					  AND is_active = true
					  AND (company_name IS DISTINCT FROM ${params.newName} OR UPPER(symbol) != ${newSym} OR UPPER(COALESCE(isin, '')) != ${newIsin})
				`);
			});

			// 7b. Remove retired old symbol from screener_master_snapshots so renamed equities never appear twice
			if (symbolChanged) {
				await safeTxStep(tx, "sp_screener_master_snapshots", async () => {
					await tx.execute(sql`
						DELETE FROM screener_master_snapshots
						WHERE UPPER(symbol) = ${oldSym}
					`);
				});
			}

			// 8. Audit log in company_rename_log + instrument_lifecycle_events + bi-temporal/outbox (idempotent)
			const existingLog = await tx.execute(sql`
				SELECT 1 FROM company_rename_log
				WHERE isin = ${newIsin}
				  AND new_name = ${params.newName}
				  AND COALESCE(new_symbol, '') = ${newSym}
				LIMIT 1
			`);

			const insertedNew = ((existingLog as any).rows ?? []).length === 0;
			if (insertedNew) {
				await tx.execute(sql`
					INSERT INTO company_rename_log (isin, old_symbol, new_symbol, old_name, new_name, exchange, effective_date, source, detected_at)
					VALUES (${newIsin}, ${oldSym}, ${newSym}, ${params.oldName}, ${params.newName}, 'NSE', ${effectiveDate}::date, ${params.source}, NOW())
				`);

				await safeTxStep(tx, "sp_audit_lifecycle_event", async () => {
					await auditLifecycleEvent(
						{
							instrumentId: newIsin,
							instrumentName: params.newName,
							isin: newIsin,
							sourceTable: "listed_stocks",
							fromStage: "listed",
							toStage: "listed",
							transitionType: symbolChanged ? "symbol_change" : "name_change",
							detectedBy: params.source,
							oldValue: `${params.oldName} (${oldSym})`,
							newValue: `${params.newName} (${newSym})`,
							notes: params.notes || `${params.oldName} (${oldSym}) → ${params.newName} (${newSym})`,
						},
						tx,
					);
				});

				const { instrumentLifecycleOutboxService } = await import("./instrument-lifecycle-outbox-service");
				const uid = await instrumentLifecycleOutboxService.ensureInstrumentUid(tx, newIsin);
				await instrumentLifecycleOutboxService.recordBiTemporalIdentifier(tx, {
					instrumentUid: uid,
					idType: "ISIN",
					idValue: newIsin,
					exchange: "NSE",
					validFrom: effectiveDate,
					source: params.source,
				});
				await instrumentLifecycleOutboxService.recordBiTemporalIdentifier(tx, {
					instrumentUid: uid,
					idType: "NSE_SYMBOL",
					idValue: newSym,
					exchange: "NSE",
					validFrom: effectiveDate,
					source: params.source,
				});
				if (bseCode) {
					await instrumentLifecycleOutboxService.recordBiTemporalIdentifier(tx, {
						instrumentUid: uid,
						idType: "BSE_CODE",
						idValue: bseCode,
						exchange: "BSE",
						validFrom: effectiveDate,
						source: params.source,
					});
				}
				await instrumentLifecycleOutboxService.enqueueOutboxEvent(tx, {
					eventType: "RENAME",
					instrumentUid: uid,
					isin: newIsin,
					symbol: newSym,
					payload: {
						oldSymbol: oldSym,
						newSymbol: newSym,
						oldIsin,
						newIsin,
						bseCode,
						oldName: params.oldName,
						newName: params.newName,
						effectiveDate,
					},
				});
			}

			return insertedNew;
		});

		// Post-commit symbol mapping rotation, outbox drain & multi-layer cache invalidation
		await this.postMutationSyncAndCacheInvalidation({
			isin: newIsin,
			oldIsin: oldIsin ?? undefined,
			oldSymbol: oldSym,
			newSymbol: symbolChanged ? newSym : undefined,
			bseCode: bseCode ?? undefined,
			newName: params.newName,
			drainOutbox: isNewEvent,
		});

		return { updated: isNewEvent };
	}

	/**
	 * Rotates active symbol mapping entries, drains P1 outbox cascades,
	 * and invalidates pricing & vendor identity caches after an atomic commit.
	 */
	private async postMutationSyncAndCacheInvalidation(params: {
		isin: string;
		oldSymbol?: string;
		newSymbol?: string;
		bseCode?: string;
		newName?: string;
		oldIsin?: string;
		drainOutbox?: boolean;
	}): Promise<void> {
		if (params.drainOutbox) {
			try {
				const { instrumentLifecycleOutboxService } = await import("./instrument-lifecycle-outbox-service");
				await instrumentLifecycleOutboxService.processPendingOutboxEvents(25);
			} catch {
				// Non-fatal in minimal test DBs
			}
		}

		if (params.newSymbol && params.oldSymbol !== params.newSymbol) {
			try {
				const { symbolMappingService } = await import("./symbol-mapping-service");
				await symbolMappingService.rotateSymbol(
					params.isin,
					"NSE",
					params.newSymbol,
					params.newName ?? null,
				);
				if (params.bseCode) {
					await symbolMappingService.rotateSymbol(
						params.isin,
						"BSE",
						params.bseCode,
						params.newName ?? null,
					);
				}
			} catch {
				// Non-fatal in minimal test DBs
			}
		}

		try {
			const { lifecycleCacheCoherencyService } = await import("./lifecycle-cache-coherency-service");
			await lifecycleCacheCoherencyService.broadcastInvalidation({
				eventType: params.oldIsin ? "ISIN_CHANGE" : "RENAME",
				isin: params.isin,
				oldIsin: params.oldIsin,
				symbol: params.newSymbol,
				oldSymbol: params.oldSymbol,
			});
		} catch {
			// Fallback to direct local cache clears
			try {
				const { invalidateISINCache } = await import("./isin-registry-service");
				invalidateISINCache();
			} catch {
				// Non-fatal
			}

			const keys = [params.isin, params.oldIsin, params.oldSymbol, params.newSymbol].filter(
				(v): v is string => Boolean(v && v.trim()),
			);

			try {
				const { goldenPricingEngine } = await import("./golden-pricing/GoldenPricingEngine");
				for (const k of keys) {
					goldenPricingEngine.invalidateCache(k);
				}
			} catch {
				// Non-fatal
			}

			try {
				const { multiVendorInstrumentMasterService } = await import("./multi-vendor-instrument-master-service");
				multiVendorInstrumentMasterService.clearCache();
			} catch {
				// Non-fatal
			}

			try {
				const { upstoxMarketDataService } = await import("./upstox-market-data-service");
				upstoxMarketDataService.clearCaches(keys);
			} catch {
				// Non-fatal
			}
		}
	}

	/**
	 * Loads persisted company_rename_log entries into the runtime resolver cache
	 * so APIs resolve newly discovered NSE/admin renames immediately without restart.
	 */
	async syncRenameCacheFromDb(): Promise<void> {
		try {
			const rows = await db.execute(sql`
				SELECT isin, old_symbol, new_symbol, old_name, new_name, effective_date, source
				FROM company_rename_log
				WHERE isin IS NOT NULL AND new_name IS NOT NULL
				ORDER BY detected_at DESC
				LIMIT 200
			`);
			_runtimeRenameCache.length = 0;
			for (const r of ((rows as any).rows ?? [])) {
				if (!r.isin || !r.new_name) continue;
				const alreadyKnown = KNOWN_COMPANY_RENAMES.some(
					(k) => k.isin.toUpperCase() === String(r.isin).toUpperCase() && k.newName === r.new_name,
				);
				if (alreadyKnown) continue;
				_runtimeRenameCache.push({
					isin: String(r.isin),
					symbol: String(r.new_symbol || r.old_symbol || ""),
					oldSymbol: r.old_symbol ? String(r.old_symbol) : undefined,
					newSymbol: r.new_symbol ? String(r.new_symbol) : undefined,
					oldName: String(r.old_name || ""),
					newName: String(r.new_name),
					effectiveDate: r.effective_date ? String(r.effective_date).slice(0, 10) : new Date().toISOString().split("T")[0],
					reason: String(r.source || "company_rename_log"),
				});
			}
		} catch {
			// Non-fatal when DB unavailable in unit tests
		}
	}

	/**
	 * Cross-checks stored instruments against KNOWN_COMPANY_RENAMES and NSE's live equity
	 * master list (detecting BOTH company name changes AND NSE ticker/symbol changes for the same ISIN).
	 * Writes new detections into company_rename_log & propagates to daily_picks, listed_stocks,
	 * instrument_master, isin_registry, and golden_prices.
	 *
	 * @returns List of name and symbol change events
	 */
	async reconcileNameChanges(): Promise<NameChangeEvent[]> {
		const changes: NameChangeEvent[] = [];

		try {
			// 1. Process canonical corporate renames & symbol migrations (amalgamations, IBC resolutions, NSE circulars)
			for (const rename of KNOWN_COMPANY_RENAMES) {
				const oldSym = rename.oldSymbol || rename.symbol;
				const newSym = rename.newSymbol || rename.symbol;
				try {
					await this.applyCorporateRenameToDatabase({
						isin: rename.isin,
						oldIsin: rename.oldIsin,
						bseCode: rename.bseCode,
						oldSymbol: oldSym,
						newSymbol: newSym,
						oldName: rename.oldName,
						newName: rename.newName,
						aliases: rename.aliases,
						effectiveDate: rename.effectiveDate,
						source: "corporate_action_ibc",
						notes: rename.reason,
					});

					changes.push({
						instrumentId: rename.isin,
						oldName: rename.oldName,
						newName: rename.newName,
						oldSymbol: oldSym,
						newSymbol: newSym,
						isin: rename.isin,
						source: "corporate_action_ibc",
					});

					lifecycleLog("LIFECYCLE_KNOWN_RENAME_APPLIED", {
						oldSymbol: oldSym,
						newSymbol: newSym,
						oldName: rename.oldName,
						newName: rename.newName,
					});
				} catch (err: any) {
					lifecycleLog("LIFECYCLE_KNOWN_RENAME_ERROR", {
						symbol: oldSym,
						error: err?.message,
					});
				}
			}

			// Refresh runtime rename cache from DB
			await this.syncRenameCacheFromDb();

			// Helper: name normalizer
			const normalize = (s: string) =>
				s
					.toLowerCase()
					.replace(/\b(limited|ltd|private|pvt|india|inc|corp)\b/g, "")
					.replace(/[^a-z0-9]/g, "")
					.trim();

			// 2. Fetch NSE equity master list (API JSON -> official EQUITY_L.csv fallback)
			const nseEquityMaster = await this.fetchNseEquityMaster();
			if (nseEquityMaster.length > 0) {
				const nseByIsin = new Map<string, { companyName: string; symbol: string }>();
				for (const row of nseEquityMaster) {
					if (row.isin && row.companyName) {
						nseByIsin.set(row.isin.trim().toUpperCase(), {
							companyName: row.companyName.trim(),
							symbol: row.symbol?.trim().toUpperCase() || "",
						});
					}
				}

				// Check ALL active listed_stocks with known ISINs
				const listedCheck = await db.execute(sql`
					SELECT id, symbol, isin, company_name
					FROM listed_stocks
					WHERE isin IS NOT NULL AND isin != ''
				`);
				const listedRows = (listedCheck as any).rows ?? [];
				for (const stock of listedRows) {
					const nseEntry = nseByIsin.get(String(stock.isin).trim().toUpperCase());
					if (!nseEntry) continue;

					const nameChanged = normalize(nseEntry.companyName) !== normalize(stock.company_name || "");
					const targetSymbol = nseEntry.symbol || stock.symbol;
					const symbolChanged = Boolean(nseEntry.symbol && stock.symbol && nseEntry.symbol !== String(stock.symbol).trim().toUpperCase());

					if (!nameChanged && !symbolChanged) continue;

					try {
						await this.applyCorporateRenameToDatabase({
							isin: String(stock.isin),
							oldSymbol: String(stock.symbol),
							newSymbol: String(targetSymbol),
							oldName: String(stock.company_name),
							newName: nameChanged ? nseEntry.companyName : String(stock.company_name),
							source: "nse_master",
							notes: `Auto-detected from NSE equity master: ${stock.company_name} (${stock.symbol}) -> ${nseEntry.companyName} (${targetSymbol})`,
						});

						changes.push({
							instrumentId: stock.id,
							oldName: stock.company_name,
							newName: nameChanged ? nseEntry.companyName : stock.company_name,
							oldSymbol: stock.symbol,
							newSymbol: targetSymbol,
							isin: stock.isin,
							source: "nse_master",
						});
					} catch (err: any) {
						lifecycleLog("LIFECYCLE_LISTED_NAME_CHANGE_ERROR", {
							symbol: stock.symbol,
							error: err?.message,
						});
					}
				}

				// Check unlisted companies with known ISINs
				const companies = await db
					.select()
					.from(unlistedCompanies)
					.where(
						and(
							ne(unlistedCompanies.listingStage ?? "", "listed"),
						),
					)
					.limit(500);

				for (const company of companies) {
					if (!company.isin) continue;
					const nseEntry = nseByIsin.get(company.isin.trim().toUpperCase());
					if (!nseEntry) continue;

					if (normalize(nseEntry.companyName) === normalize(company.name)) continue;

					try {
						await this.applyCorporateRenameToDatabase({
							isin: company.isin,
							oldSymbol: nseEntry.symbol || company.name,
							newSymbol: nseEntry.symbol || company.name,
							oldName: company.name,
							newName: nseEntry.companyName,
							source: "nse_master",
							notes: "Auto-detected from NSE equity master",
						});

						changes.push({
							instrumentId: company.id,
							oldName: company.name,
							newName: nseEntry.companyName,
							oldSymbol: nseEntry.symbol,
							newSymbol: nseEntry.symbol,
							isin: company.isin,
							source: "nse_master",
						});

						lifecycleLog("LIFECYCLE_NAME_CHANGE_DETECTED", {
							status: "success",
							instrumentId: company.id,
							oldName: company.name,
							newName: nseEntry.companyName,
							isin: company.isin,
						});
					} catch (err: any) {
						lifecycleLog("LIFECYCLE_NAME_CHANGE_ERROR", {
							status: "error",
							instrumentId: company.id,
							error: err?.message,
						});
					}
				}
			}
		} catch (err: any) {
			lifecycleLog("LIFECYCLE_NAME_RECONCILE_ERROR", {
				status: "error",
				error: err?.message,
			});
		}

		return changes;
	}

	// ── Task D: ISIN change reconciliation & Checker execution ────────────────
	/**
	 * Executes an approved or dual-source-verified ISIN migration transactionally
	 * across security master, picks, holdings, bi-temporal identifiers, and outbox.
	 */
	async executeApprovedIsinMigration(params: {
		instrumentId?: string;
		instrumentName: string;
		oldIsin: string;
		newIsin: string;
		symbol?: string;
		sourceTable?: "unlisted_companies" | "listed_stocks";
		stage?: LifecycleStage;
		changeReason?: string;
		source?: string;
	}): Promise<void> {
		const oldIsin = params.oldIsin.trim().toUpperCase();
		const newIsin = params.newIsin.trim().toUpperCase();
		const instrumentId = params.instrumentId || oldIsin;
		const sourceTable = params.sourceTable ?? "listed_stocks";
		const stage: LifecycleStage = params.stage ?? "listed";
		const changeReason = params.changeReason ?? "restructuring";
		const source = params.source ?? "bse_api";

		await db.transaction(async (tx) => {
			await tx.insert(isinChangeLog).values({
				instrumentId,
				instrumentName: params.instrumentName,
				oldIsin,
				newIsin,
				changeReason,
				source,
				reconciled: true,
				reconciledAt: new Date(),
			});

			if (sourceTable === "unlisted_companies" && params.instrumentId) {
				await tx
					.update(unlistedCompanies)
					.set({ isin: newIsin, updatedAt: new Date() })
					.where(eq(unlistedCompanies.id, params.instrumentId));
			}

			await safeTxStep(tx, "sp_isin_listed_stocks", async () => {
				await tx.execute(sql`
					UPDATE listed_stocks
					SET isin = ${newIsin}, last_updated = NOW()
					WHERE isin = ${oldIsin}
				`);
			});

			await safeTxStep(tx, "sp_isin_master", async () => {
				await tx.execute(sql`
					UPDATE instrument_master
					SET isin = ${newIsin}, updated_at = NOW()
					WHERE isin = ${oldIsin}
				`);
			});

			await safeTxStep(tx, "sp_isin_registry", async () => {
				await tx.execute(sql`
					UPDATE isin_registry
					SET isin = ${newIsin}, updated_at = NOW()
					WHERE isin = ${oldIsin}
				`);
			});

			await safeTxStep(tx, "sp_isin_daily_picks", async () => {
				await tx.execute(sql`
					UPDATE daily_picks
					SET isin = ${newIsin}, updated_at = NOW()
					WHERE isin = ${oldIsin}
				`);
			});

			await safeTxStep(tx, "sp_isin_portfolio_holdings", async () => {
				await tx.execute(sql`
					UPDATE portfolio_holdings
					SET isin = ${newIsin}, updated_at = NOW()
					WHERE isin = ${oldIsin}
				`);
			});

			await safeTxStep(tx, "sp_isin_audit", async () => {
				await auditLifecycleEvent(
					{
						instrumentId,
						instrumentName: params.instrumentName,
						isin: newIsin,
						sourceTable,
						fromStage: stage,
						toStage: stage,
						transitionType: "isin_change",
						detectedBy: source,
						oldValue: oldIsin,
						newValue: newIsin,
						notes: changeReason,
					},
					tx,
				);
			});

			const { instrumentLifecycleOutboxService } = await import("./instrument-lifecycle-outbox-service");
			const uid = await instrumentLifecycleOutboxService.ensureInstrumentUid(tx, newIsin);
			await instrumentLifecycleOutboxService.recordBiTemporalIdentifier(tx, {
				instrumentUid: uid,
				idType: "ISIN",
				idValue: newIsin,
				exchange: "NSE",
				validFrom: new Date().toISOString().slice(0, 10),
				source,
			});
			await instrumentLifecycleOutboxService.enqueueOutboxEvent(tx, {
				eventType: "ISIN_CHANGE",
				instrumentUid: uid,
				isin: newIsin,
				symbol: params.symbol ?? null,
				payload: {
					oldIsin,
					newIsin,
					newName: params.instrumentName,
				},
			});
		});

		await this.postMutationSyncAndCacheInvalidation({
			isin: newIsin,
			oldIsin,
			newName: params.instrumentName,
			newSymbol: params.symbol,
			drainOutbox: true,
		});
	}

	/**
	 * Detects ISIN changes by cross-checking BSE ISIN API against stored ISINs.
	 * Uncorroborated single-source listed ISIN transitions are routed through Maker-Checker
	 * (`lifecycleGovernanceService.proposeAction`) instead of mutating client IBOR directly.
	 *
	 * @returns List of ISIN change events
	 */
	async reconcileIsinChanges(): Promise<IsinChangeEvent[]> {
		const changes: IsinChangeEvent[] = [];

		try {
			const candidateList: Array<{
				id: string;
				name: string;
				symbol?: string;
				isin: string;
				sourceTable: "unlisted_companies" | "listed_stocks";
				stage: LifecycleStage;
			}> = [];

			// 1. Check unlisted / pre-IPO companies
			const companies = await db
				.select()
				.from(unlistedCompanies)
				.where(
					and(
						eq(unlistedCompanies.status, "active"),
						ne(unlistedCompanies.listingStage ?? "", "listed"),
					),
				)
				.limit(50);

			for (const c of companies) {
				if (c.isin) {
					candidateList.push({
						id: c.id,
						name: c.name,
						isin: c.isin.trim().toUpperCase(),
						sourceTable: "unlisted_companies",
						stage: (c.listingStage ?? "unlisted") as LifecycleStage,
					});
				}
			}

			// 2. Check least-recently-synced active listed_stocks with ISINs
			try {
				const listedSample = await db.execute(sql`
					SELECT id, company_name, symbol, isin
					FROM listed_stocks
					WHERE is_active = true
					  AND isin IS NOT NULL
					  AND LENGTH(TRIM(isin)) = 12
					ORDER BY last_updated ASC NULLS FIRST
					LIMIT 25
				`);
				for (const r of ((listedSample as any).rows ?? [])) {
					candidateList.push({
						id: String(r.id),
						name: String(r.company_name || ""),
						symbol: r.symbol ? String(r.symbol).trim().toUpperCase() : undefined,
						isin: String(r.isin).trim().toUpperCase(),
						sourceTable: "listed_stocks",
						stage: "listed",
					});
				}
			} catch {
				// Non-fatal if listed_stocks not present
			}

			// Preload secondary active exchange master for dual-source verification of listed ISIN shifts
			let secondaryActiveIsins = new Set<string>();
			try {
				const masterRows = await this.fetchNseEquityMaster();
				secondaryActiveIsins = new Set(masterRows.map((m) => m.isin.trim().toUpperCase()));
			} catch {
				// Non-fatal; listed single-source hits will route to Maker-Checker governance
			}

			const checkedUnchangedListedIds: string[] = [];

			for (const company of candidateList) {
				try {
					const bseData = await this.checkBseIsin(company.isin);
					if (!bseData) {
						if (company.sourceTable === "listed_stocks") {
							checkedUnchangedListedIds.push(company.id);
						}
						continue;
					}

					const nextIsin = bseData.newIsin?.trim().toUpperCase();
					if (nextIsin && nextIsin !== company.isin && nextIsin.length === 12) {
						const dualVerifiedListed =
							company.sourceTable === "listed_stocks" && secondaryActiveIsins.has(nextIsin);

						if (company.sourceTable === "listed_stocks" && !dualVerifiedListed) {
							// Route single-source listed ISIN mutation to Maker-Checker queue
							const { lifecycleGovernanceService } = await import("./lifecycle-governance-service");
							const existingPending = await db.execute(sql`
								SELECT id FROM lifecycle_governance_queue
								WHERE event_type = 'ISIN_CHANGE'
								  AND isin = ${company.isin}
								  AND status = 'pending_checker'
								LIMIT 1
							`).catch(() => ({ rows: [] }));

							if (!((existingPending as any).rows?.length > 0)) {
								await lifecycleGovernanceService.proposeAction({
									eventType: "ISIN_CHANGE",
									isin: company.isin,
									symbol: company.symbol ?? null,
									instrumentName: company.name,
									primarySource: "bse_api",
									secondarySource: null,
									payload: {
										instrumentId: company.id,
										instrumentName: company.name,
										symbol: company.symbol ?? null,
										oldIsin: company.isin,
										newIsin: nextIsin,
										sourceTable: company.sourceTable,
										stage: company.stage,
										changeReason: bseData.changeReason ?? "restructuring",
									},
									makerId: "system:instrument_lifecycle_reconciler",
								});
							}
							checkedUnchangedListedIds.push(company.id);
							await sleep(300);
							continue;
						}

						await this.executeApprovedIsinMigration({
							instrumentId: company.id,
							instrumentName: company.name,
							oldIsin: company.isin,
							newIsin: nextIsin,
							symbol: company.symbol,
							sourceTable: company.sourceTable,
							stage: company.stage,
							changeReason: bseData.changeReason ?? "restructuring",
							source: dualVerifiedListed ? "bse_api+exchange_master" : "bse_api",
						});

						changes.push({
							instrumentId: company.id,
							instrumentName: company.name,
							oldIsin: company.isin,
							newIsin: nextIsin,
							changeReason: bseData.changeReason ?? "restructuring",
							source: dualVerifiedListed ? "bse_api+exchange_master" : "bse_api",
						});

						lifecycleLog("LIFECYCLE_ISIN_CHANGE_DETECTED", {
							status: "success",
							instrumentId: company.id,
							oldIsin: company.isin,
							newIsin: nextIsin,
						});
					} else if (company.sourceTable === "listed_stocks") {
						checkedUnchangedListedIds.push(company.id);
					}

					await sleep(300);
				} catch {
					// Non-fatal per-company error
					if (company.sourceTable === "listed_stocks") {
						checkedUnchangedListedIds.push(company.id);
					}
				}
			}

			// Rotate checked listed_stocks timestamps so the 25-row sample advances across the full universe
			if (checkedUnchangedListedIds.length > 0) {
				try {
					for (const stockId of checkedUnchangedListedIds) {
						await db.execute(sql`
							UPDATE listed_stocks
							SET last_updated = NOW()
							WHERE id::text = ${stockId}
						`);
					}
				} catch {
					// Non-fatal timestamp rotation
				}
			}
		} catch (err: any) {
			lifecycleLog("LIFECYCLE_ISIN_RECONCILE_ERROR", {
				status: "error",
				error: err?.message,
			});
		}

		return changes;
	}

	// ── Admin override: force a stage transition ──────────────────────────────
	/**
	 * Allows an admin to manually promote or demote an instrument's stage.
	 * This is the escape hatch when APIs don't detect a change automatically.
	 *
	 * @param instrumentId  ID in unlisted_companies
	 * @param toStage       Target stage
	 * @param adminUserId   Admin who triggered the override
	 * @param notes         Reason for manual override
	 */
	async adminOverride(
		instrumentId: string,
		toStage: LifecycleStage,
		adminUserId: string,
		notes: string,
	): Promise<{ success: boolean; message: string }> {
		const company = await db
			.select()
			.from(unlistedCompanies)
			.where(eq(unlistedCompanies.id, instrumentId))
			.limit(1);

		if (!company[0]) {
			// Fallback: support manual lifecycle overrides (suspended / delisted / reactivated) on listed_stocks by ID, ISIN, or symbol
			const key = instrumentId.trim();
			const listedRes = await db.execute(sql`
				SELECT id, symbol, isin, company_name, is_active
				FROM listed_stocks
				WHERE id::text = ${key}
				   OR UPPER(COALESCE(isin, '')) = ${key.toUpperCase()}
				   OR UPPER(symbol) = ${key.toUpperCase()}
				LIMIT 1
			`);
			const listedStock = (listedRes as any).rows?.[0];
			if (!listedStock) {
				return { success: false, message: "Instrument not found in unlisted_companies or listed_stocks" };
			}

			const stockId = String(listedStock.id);
			const stockSymbol = String(listedStock.symbol || "").trim().toUpperCase();
			const stockIsin = String(listedStock.isin || "").trim().toUpperCase();
			const stockName = String(listedStock.company_name || stockSymbol || stockId);
			const fromListedStage: LifecycleStage = listedStock.is_active ? "listed" : "inactive";

			if (toStage === "delisted" && stockIsin.length === 12) {
				await this.executeApprovedDelisting({
					stockId,
					isin: stockIsin,
					symbol: stockSymbol,
					companyName: stockName,
					detectedBy: `admin:${adminUserId}`,
					notes,
				});
				return {
					success: true,
					message: `${stockName} (${stockSymbol}): ${fromListedStage} → delisted`,
				};
			}

			const nextActive = toStage === "listed";
			await db.execute(sql`
				UPDATE listed_stocks
				SET is_active = ${nextActive}, last_updated = NOW()
				WHERE id::text = ${stockId}
			`);
			if (stockIsin) {
				await db.execute(sql`
					UPDATE instrument_master
					SET is_active = ${nextActive}, updated_at = NOW()
					WHERE isin = ${stockIsin}
				`).catch(() => {});
			}

			let listedPicksExpired = 0;
			if (!nextActive) {
				listedPicksExpired = await expirePicks(stockId, stockName, ["stocks"], stockIsin || undefined);
			}

			await auditLifecycleEvent({
				instrumentId: stockId,
				instrumentName: stockName,
				isin: stockIsin || undefined,
				sourceTable: "listed_stocks",
				fromStage: fromListedStage,
				toStage,
				transitionType: "admin_override",
				detectedBy: `admin:${adminUserId}`,
				exchangeSymbol: stockSymbol || undefined,
				picksExpired: listedPicksExpired,
				picksCreated: 0,
				notes,
			});

			try {
				const { lifecycleCacheCoherencyService } = await import("./lifecycle-cache-coherency-service");
				await lifecycleCacheCoherencyService.broadcastInvalidation({
					eventType: nextActive ? "FULL_CLEAR" : "DELISTING",
					isin: stockIsin || null,
					symbol: stockSymbol || null,
				});
			} catch {
				// Non-fatal
			}

			return {
				success: true,
				message: `${stockName} (${stockSymbol}): ${fromListedStage} → ${toStage} (${listedPicksExpired} picks expired)`,
			};
		}

		const fromStage = (company[0].listingStage ?? "unlisted") as LifecycleStage;

		await db
			.update(unlistedCompanies)
			.set({
				listingStage: toStage,
				status: toStage === "listed" ? "inactive" : "active",
				updatedAt: new Date(),
			})
			.where(eq(unlistedCompanies.id, instrumentId));

		let picksExpired = 0;
		if (toStage === "listed") {
			picksExpired = await expirePicks(
				company[0].id,
				company[0].name,
				["unlisted", "pre_ipo", "ipo"],
				company[0].isin,
			);
		} else if (toStage === "ipo") {
			// Pre-IPO/Unlisted -> Live IPO: expire older unlisted / pre_ipo picks
			picksExpired = await expirePicks(
				company[0].id,
				company[0].name,
				["unlisted", "pre_ipo"],
				company[0].isin,
			);
		} else if (toStage === "pre_ipo" && fromStage !== "pre_ipo") {
			picksExpired = await expirePicks(
				company[0].id,
				company[0].name,
				["unlisted"],
				company[0].isin,
			);
		}

		await auditLifecycleEvent({
			instrumentId,
			instrumentName: company[0].name,
			isin: company[0].isin ?? undefined,
			sourceTable: "unlisted_companies",
			fromStage,
			toStage,
			transitionType: "admin_override",
			detectedBy: `admin:${adminUserId}`,
			picksExpired,
			picksCreated: 0,
			notes,
		});

		lifecycleLog("LIFECYCLE_ADMIN_OVERRIDE", {
			status: "success",
			instrumentId,
			fromStage,
			toStage,
			adminUserId,
			picksExpired,
			notes,
		});

		return {
			success: true,
			message: `${company[0].name}: ${fromStage} → ${toStage} (${picksExpired} picks expired)`,
		};
	}

	// ── Private helpers ───────────────────────────────────────────────────────

	/**
	 * Fetches upcoming IPO list from NSE public API with Cloud-Run-safe fallbacks
	 * (IndianAPI.in IPO feed + BSE Public Issue endpoint) when `K_SERVICE` blocks nseindia.com.
	 */
	private async fetchNseUpcomingIpos(): Promise<
		Array<{ name: string; isin?: string; symbol?: string; source: string }>
	> {
		if (!process.env.K_SERVICE) {
			try {
				const response = await axios.get(NSE_IPO_URL, {
					headers: NSE_HEADERS,
					timeout: 8000,
				});
				const data = response.data;
				if (Array.isArray(data) && data.length > 0) {
					return data.map((item: any) => ({
						name: item.companyName ?? item.name ?? "",
						isin: item.isin,
						symbol: item.symbol,
						source: "nse_ipo_api",
					}));
				}
			} catch {
				lifecycleLog("LIFECYCLE_NSE_IPO_FETCH_FAILED", {
					status: "warn",
					message: "NSE IPO API unavailable — attempting Cloud-Run-safe IPO fallbacks",
				});
			}
		}

		const fallbackItems: Array<{ name: string; isin?: string; symbol?: string; source: string }> = [];

		// Fallback 1: IndianAPI.in IPO calendar (Cloud Run datacenter IP safe)
		if (process.env.INDIAN_API_KEY) {
			try {
				const res = await axios.get("https://stock.indianapi.in/ipo", {
					headers: { "X-Api-Key": process.env.INDIAN_API_KEY },
					timeout: 8000,
				});
				const payload = res.data || {};
				const buckets = [
					...(Array.isArray(payload.upcoming) ? payload.upcoming : []),
					...(Array.isArray(payload.active) ? payload.active : []),
					...(Array.isArray(payload.open) ? payload.open : []),
				];
				for (const item of buckets) {
					const name = String(item?.name ?? item?.company_name ?? item?.companyName ?? "").trim();
					if (name) {
						fallbackItems.push({
							name,
							isin: item?.isin ? String(item.isin).trim().toUpperCase() : undefined,
							symbol: item?.symbol ? String(item.symbol).trim().toUpperCase() : undefined,
							source: "indian_api_ipo",
						});
					}
				}
				if (fallbackItems.length > 0) {
					return fallbackItems;
				}
			} catch {
				// Proceed to BSE public issue fallback
			}
		}

		// Fallback 2: BSE Public Issue watch API (Cloud Run datacenter IP safe)
		try {
			const bseRes = await axios.get("https://api.bseindia.com/BseIndiaAPI/api/GetPublicIssue_par/w", {
				headers: {
					"User-Agent": NSE_HEADERS["User-Agent"],
					Accept: "application/json",
					Referer: "https://www.bseindia.com/",
				},
				timeout: 8000,
			});
			const rows = Array.isArray(bseRes.data?.Table)
				? bseRes.data.Table
				: Array.isArray(bseRes.data)
					? bseRes.data
					: [];
			for (const row of rows) {
				const name = String(row?.Comp_Name ?? row?.CompanyName ?? row?.Scrip_Name ?? "").trim();
				if (name) {
					fallbackItems.push({
						name,
						symbol: row?.Scrip_id ? String(row.Scrip_id).trim().toUpperCase() : undefined,
						source: "bse_public_issue_api",
					});
				}
			}
		} catch {
			// Non-fatal
		}

		return fallbackItems;
	}

	/**
	 * Fetches authoritative equity master list:
	 *   Tier 1: Upstox BOD `complete.json.gz` (NSE_EQ + BSE_EQ — Cloud Run safe)
	 *   Tier 2: Official NSE static `EQUITY_L.csv` archive (EQ/BE/SM/ST series)
	 *   Tier 3: Direct NSE JSON API (local/non-GCP fallback only)
	 */
	private async fetchNseEquityCsvOnly(): Promise<
		Array<{ isin: string; companyName: string; symbol: string }>
	> {
		try {
			const csvRes = await axios.get(
				"https://archives.nseindia.com/content/equities/EQUITY_L.csv",
				{ headers: { "User-Agent": NSE_HEADERS["User-Agent"], Accept: "text/csv,*/*" }, timeout: 12000 },
			);
			const text = typeof csvRes.data === "string" ? csvRes.data : "";
			if (!text) return [];

			const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
			if (lines.length < 2) return [];

			// Columns: SYMBOL,NAME OF COMPANY,SERIES,DATE OF LISTING,PAID UP VALUE,MARKET LOT,ISIN NUMBER,FACE VALUE
			const rows: Array<{ isin: string; companyName: string; symbol: string }> = [];
			const allowedSeries = new Set(["EQ", "BE", "BZ", "SM", "ST"]);
			for (let i = 1; i < lines.length; i++) {
				const cols = lines[i].match(/(".*?"|[^",]+)(?=\s*,|\s*$)/g);
				if (!cols || cols.length < 7) continue;
				const symbol = cols[0].replace(/^"|"$/g, "").trim();
				const companyName = cols[1].replace(/^"|"$/g, "").trim();
				const series = (cols[2] || "").replace(/^"|"$/g, "").trim().toUpperCase();
				const isin = cols[6].replace(/^"|"$/g, "").trim().toUpperCase();
				if (
					(!series || allowedSeries.has(series)) &&
					(isin.startsWith("INE") || isin.startsWith("INF")) &&
					isin.length === 12 &&
					symbol &&
					companyName
				) {
					rows.push({ isin, companyName, symbol });
				}
			}
			return rows;
		} catch {
			return [];
		}
	}

	private async fetchNseEquityMaster(): Promise<
		Array<{ isin: string; companyName: string; symbol: string }>
	> {
		// Tier 1: Upstox BOD complete.json.gz (prefers NSE_EQ over BSE_EQ per ISIN)
		try {
			const { upstoxMarketDataService } = await import("./upstox-market-data-service");
			const bodRows = await upstoxMarketDataService.getUpstoxExchangeEquitiesMaster(["NSE_EQ", "BSE_EQ"]);
			if (bodRows.length > 0) {
				const byIsin = new Map<string, { isin: string; companyName: string; symbol: string }>();
				for (const r of bodRows) {
					if (r.exchange === "BSE" && !byIsin.has(r.isin)) {
						byIsin.set(r.isin, { isin: r.isin, companyName: r.companyName, symbol: r.symbol });
					}
				}
				for (const r of bodRows) {
					if (r.exchange === "NSE") {
						byIsin.set(r.isin, { isin: r.isin, companyName: r.companyName, symbol: r.symbol });
					}
				}
				if (byIsin.size > 0) {
					return Array.from(byIsin.values());
				}
			}
		} catch {
			// Fall back to NSE EQUITY_L.csv
		}

		// Tier 2: NSE static EQUITY_L.csv archive (does not require browser cookies)
		const csvRows = await this.fetchNseEquityCsvOnly();
		if (csvRows.length > 0) return csvRows;

		// Tier 3: Direct NSE JSON API (blocked on Cloud Run datacenter IPs)
		if (process.env.K_SERVICE) {
			return [];
		}

		try {
			const response = await axios.get(
				"https://www.nseindia.com/api/equity-master",
				{ headers: NSE_HEADERS, timeout: 10000 },
			);
			const data = response.data;
			if (Array.isArray(data) && data.length > 0) {
				return data
					.filter((r: any) => r.isin && r.companyName)
					.map((r: any) => ({
						isin: r.isin,
						companyName: r.companyName,
						symbol: r.symbol,
					}));
			}
		} catch {
			// Non-fatal
		}
		return [];
	}

	/**
	 * Checks BSE ISIN API for a given ISIN. Returns null if not listed.
	 * If BSE returns a successor ISIN, returns the new ISIN.
	 */
	private async checkBseIsin(
		isin: string,
	): Promise<{ newIsin?: string; changeReason?: string } | null> {
		try {
			const url = `https://api.bseindia.com/BseIndiaAPI/api/ComHeadernew/w?quotetype=EQ&scripcode=&isinno=${encodeURIComponent(isin)}`;
			const response = await axios.get(url, {
				timeout: 6000,
				headers: {
					"User-Agent": NSE_HEADERS["User-Agent"],
					Referer: "https://www.bseindia.com/",
					Accept: "application/json",
				},
			});
			const data = response.data;
			const returnedIsin = String(data?.ISIN || data?.Isin || "").trim().toUpperCase();
			if (!returnedIsin || returnedIsin.length !== 12) return null;

			// If BSE returns a different ISIN for the same company
			if (returnedIsin !== isin.toUpperCase()) {
				return {
					newIsin: returnedIsin,
					changeReason: data?.ReasonForChange ?? "restructuring",
				};
			}
			return null;
		} catch {
			return null;
		}
	}

	/**
	 * Matches an unlisted company against IPO signal sources.
	 * Returns match details if found, null if no signal.
	 */
	private matchIpoSignal(
		company: any,
		nseIpos: Array<{ name: string; isin?: string; symbol?: string; source: string }>,
	): { signal: string; source: string } | null {
		const normalize = (s: string) =>
			s
				.toLowerCase()
				.replace(/\b(limited|ltd|private|pvt|india|inc|corp)\b/g, "")
				.replace(/[^a-z0-9\s]/g, "")
				.trim();

		const companyNorm = normalize(company.name);

		// 1. ISIN match (most reliable)
		if (company.isin) {
			const isinMatch = nseIpos.find((i) => i.isin === company.isin);
			if (isinMatch) {
				return { signal: `ISIN match: ${company.isin}`, source: isinMatch.source };
			}
		}

		// 2. Name overlap (≥70% Jaccard similarity)
		for (const ipo of nseIpos) {
			const ipoNorm = normalize(ipo.name);
			const tokA = new Set(companyNorm.split(/\s+/).filter(Boolean));
			const tokB = new Set(ipoNorm.split(/\s+/).filter(Boolean));
			const intersection = [...tokA].filter((t) => tokB.has(t)).length;
			const union = new Set([...tokA, ...tokB]).size;
			const jaccard = union === 0 ? 0 : intersection / union;
			if (jaccard >= 0.7) {
				return {
					signal: `Name match (${Math.round(jaccard * 100)}%): ${ipo.name}`,
					source: ipo.source,
				};
			}
		}

		return null;
	}

	/**
	 * Creates a pre_ipo pick in daily_picks for the newly promoted company.
	 * Returns 1 if created, 0 if skipped (no price available).
	 */
	private async insertPreIpoPick(company: any): Promise<number> {
		const price = Number.parseFloat(
			company.publishedBuyPrice || company.draftBuyPrice || "0",
		);
		if (!price || price <= 0) return 0;

		try {
			// Guard: verify company does not already exist in listed_stocks
			const listedCheck = await db.execute(sql`
				SELECT id FROM listed_stocks
				WHERE LOWER(company_name) = LOWER(${company.name})
				   OR LOWER(symbol) = LOWER(${company.name})
				   OR (${company.isin ? sql`isin = ${company.isin}` : sql`false`})
				LIMIT 1
			`);
			if (((listedCheck as any).rows ?? []).length > 0) {
				logger.warn(`[LifecycleManager] Skipped inserting pre_ipo pick for ${company.name} — already in listed_stocks`);
				return 0;
			}

			const today = new Date().toISOString().split("T")[0];
			const targetPrice = Math.round(price * 1.3 * 100) / 100;
			const stoplossPrice = Math.round(price * 0.85 * 100) / 100;
			const expiry = new Date();
			expiry.setDate(expiry.getDate() + 180);

			await db.execute(sql`
        INSERT INTO daily_picks (
          category, instrument_id, instrument_name, isin,
          reco_date, reco_price, target_price, stoploss_price, current_price,
          status, expiry_date, rationale, risk_level, suitable_for,
          time_horizon, confidence_score, sector_category, key_metrics,
          created_at, updated_at
        ) VALUES (
          'pre_ipo', ${company.id}, ${company.name}, ${company.isin ?? null},
          ${today}, ${price}, ${targetPrice}, ${stoplossPrice}, ${price},
          'live', ${expiry.toISOString().split("T")[0]},
          ${"Pre-IPO opportunity: " + company.name + " — promoted from unlisted stage following IPO signal detection. High-risk, illiquid investment for Aggressive/HNI investors. SEBI: Speculative, total capital loss possible."},
          'high', ARRAY['Aggressive'],
          'Long Term (1+ year)', 72, ${company.sector ?? null},
          ${JSON.stringify({
						listingStage: "pre_ipo",
						sector: company.sector,
						isIlliquid: true,
						isSpeculative: true,
						requiresAccreditedInvestor: true,
						autoPromoted: true,
					})},
          NOW(), NOW()
        )
        ON CONFLICT DO NOTHING
      `);
			return 1;
		} catch {
			return 0;
		}
	}

	// ── Full sweep: runs all tasks ────────────────────────────────────────────
	/**
	 * Marks expired derivative contracts (NSE_FO, NCD_FO, BCD_FO, MCX_FO) inactive
	 * and counts T-2 rollover candidates for CDS/IRD risk management.
	 */
	async sweepExpiredDerivatives(): Promise<{ deactivatedCount: number; t2RolloverCount: number }> {
		const today = new Date().toISOString().slice(0, 10);
		const t2Date = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
		try {
			const { derivativeContracts } = await import("@shared/schema");
			const { lt, lte, gte } = await import("drizzle-orm");

			const deactivated = await db
				.update(derivativeContracts)
				.set({ isActive: false, updatedAt: new Date() })
				.where(and(eq(derivativeContracts.isActive, true), lt(derivativeContracts.expiryDate, today)))
				.returning({ id: derivativeContracts.id });

			const t2Rows = await db
				.select({ id: derivativeContracts.id })
				.from(derivativeContracts)
				.where(
					and(
						eq(derivativeContracts.isActive, true),
						inArray(derivativeContracts.exchange, ["NCD_FO", "BCD_FO"]),
						gte(derivativeContracts.expiryDate, today),
						lte(derivativeContracts.expiryDate, t2Date)
					)
				);

			return {
				deactivatedCount: deactivated.length,
				t2RolloverCount: t2Rows.length,
			};
		} catch (err: any) {
			logger.warn(`[InstrumentLifecycle] Derivative expiry sweep skipped: ${err?.message}`);
			return { deactivatedCount: 0, t2RolloverCount: 0 };
		}
	}

	/**
	 * Cross-Asset Maturity Sweep (P1):
	 * Retires matured fixed-income securities (`bond_catalog` / `instrument_master`),
	 * expires active picks in fixed-income categories, emits audit + outbox events,
	 * and counts T-7 upcoming maturities for advisor notifications.
	 */
	async sweepMaturedBondsAndFds(): Promise<{ maturedCount: number; upcomingT7Count: number }> {
		let maturedCount = 0;
		let upcomingT7Count = 0;

		try {
			const maturedBonds = await db.execute(sql`
				SELECT id, isin, bond_name, instrument_type, maturity_date, status
				FROM bond_catalog
				WHERE maturity_date IS NOT NULL
				  AND maturity_date < CURRENT_DATE
				  AND status NOT IN ('archived', 'unpublished')
				LIMIT 100
			`);

			for (const b of ((maturedBonds as any).rows ?? [])) {
				try {
					const isin = String(b.isin || "").trim().toUpperCase();
					const bondName = String(b.bond_name || isin);
					const matDate = b.maturity_date instanceof Date ? b.maturity_date.toISOString().slice(0, 10) : String(b.maturity_date);

					await db.transaction(async (tx) => {
						await tx.execute(sql`
							UPDATE bond_catalog
							SET status = 'archived',
							    unpublish_reason = ${`Matured on ${matDate}`},
							    unpublished_at = NOW(),
							    updated_at = NOW()
							WHERE id = ${b.id}
						`);

						if (isin) {
							await safeTxStep(tx, "sp_mat_im", async () => {
								await tx.execute(sql`
									UPDATE instrument_master
									SET is_active = false, updated_at = NOW()
									WHERE isin = ${isin} AND is_active = true
								`);
							});
						}

						await safeTxStep(tx, "sp_mat_audit", async () => {
							await auditLifecycleEvent(
								{
									instrumentId: String(b.id),
									instrumentName: bondName,
									isin: isin || undefined,
									sourceTable: "bond_catalog",
									fromStage: "listed",
									toStage: "matured",
									transitionType: "maturity",
									detectedBy: "maturity_sweep",
									effectiveDate: matDate,
									notes: `Fixed-income instrument matured on ${matDate}`,
								},
								tx,
							);
						});

						const { instrumentLifecycleOutboxService } = await import("./instrument-lifecycle-outbox-service");
						await instrumentLifecycleOutboxService.enqueueOutboxEvent(tx, {
							eventType: "MATURITY",
							isin: isin || null,
							payload: { bondId: b.id, bondName, maturityDate: matDate },
						});
					});

					await expirePicks(String(b.id), bondName, ["bonds", "sgb", "fd"], isin);
					maturedCount++;
				} catch {
					// Continue processing remaining matured bonds
				}
			}

			// Count T-7 upcoming maturities
			const t7Res = await db.execute(sql`
				SELECT COUNT(*)::int AS cnt
				FROM bond_catalog
				WHERE maturity_date >= CURRENT_DATE
				  AND maturity_date <= CURRENT_DATE + INTERVAL '7 days'
				  AND status = 'published'
			`);
			upcomingT7Count = Number((t7Res as any).rows?.[0]?.cnt ?? 0);
		} catch (err: any) {
			logger.warn(`[InstrumentLifecycle] Bond/FD maturity sweep skipped: ${err?.message}`);
		}

		return { maturedCount, upcomingT7Count };
	}

	/**
	 * Cross-Asset Mutual Fund Lifecycle Sweep (P1):
	 * Propagates AMFI scheme renames from `scheme_rename_log` and stale/wound-up statuses
	 * from `mutual_funds` to `instrument_master`, `isin_registry`, `daily_picks`, and IBOR outbox.
	 */
	async sweepMutualFundLifecycle(): Promise<{ renamesPropagated: number; staleRetired: number }> {
		let renamesPropagated = 0;
		let staleRetired = 0;

		try {
			// 1. Propagate recent AMFI scheme renames detected by mf-sync-scheduler
			const recentRenames = await db.execute(sql`
				SELECT DISTINCT ON (scheme_code) id, isin, scheme_code, old_name, new_name, detected_at
				FROM scheme_rename_log
				WHERE detected_at >= NOW() - INTERVAL '30 days'
				ORDER BY scheme_code, detected_at DESC
				LIMIT 100
			`);

			for (const r of ((recentRenames as any).rows ?? [])) {
				const isin = r.isin ? String(r.isin).trim().toUpperCase() : null;
				const newName = String(r.new_name || "").trim();
				const schemeCode = String(r.scheme_code || "").trim();
				if (!newName || (!isin && !schemeCode)) continue;

				try {
					const updRes = await db.execute(sql`
						UPDATE instrument_master
						SET name = ${newName}, updated_at = NOW()
						WHERE (${isin ? sql`isin = ${isin}` : sql`false`} OR symbol = ${schemeCode})
						  AND name IS DISTINCT FROM ${newName}
					`);
					if (((updRes as any).rowCount ?? 0) > 0) {
						if (isin) {
							await db.execute(sql`
								UPDATE isin_registry
								SET canonical_name = ${newName}, updated_at = NOW()
								WHERE isin = ${isin} AND canonical_name IS DISTINCT FROM ${newName}
							`).catch(() => {});
						}
						const { instrumentLifecycleOutboxService } = await import("./instrument-lifecycle-outbox-service");
						await instrumentLifecycleOutboxService.enqueueOutboxEvent(db, {
							eventType: "MF_MERGER",
							isin,
							symbol: schemeCode,
							payload: { oldName: r.old_name, newName, schemeCode },
						});
						renamesPropagated++;
					}
				} catch {
					// Continue
				}
			}

			// 2. Retire stale/wound-up/merged mutual fund schemes from active catalogs & live picks
			const inactiveMfs = await db.execute(sql`
				SELECT mf.scheme_code, mf.scheme_name, mf.isin, mf.scheme_status
				FROM mutual_funds mf
				WHERE LOWER(COALESCE(mf.scheme_status, 'active')) IN ('stale', 'wound_up', 'merged', 'closed')
				  AND mf.isin IS NOT NULL
				  AND EXISTS (
				    SELECT 1 FROM instrument_master im
				    WHERE im.isin = mf.isin AND im.is_active = true
				  )
				LIMIT 100
			`);

			for (const mf of ((inactiveMfs as any).rows ?? [])) {
				try {
					const isin = String(mf.isin).trim().toUpperCase();
					const schemeName = String(mf.scheme_name || isin);
					const schemeCode = String(mf.scheme_code || "");

					await db.transaction(async (tx) => {
						await safeTxStep(tx, "sp_mf_im", async () => {
							await tx.execute(sql`
								UPDATE instrument_master SET is_active = false, updated_at = NOW()
								WHERE isin = ${isin} AND is_active = true
							`);
						});
						await safeTxStep(tx, "sp_mf_ir", async () => {
							await tx.execute(sql`
								UPDATE isin_registry SET is_active = false, updated_at = NOW()
								WHERE isin = ${isin} AND is_active = true
							`);
						});
						await safeTxStep(tx, "sp_mf_audit", async () => {
							await auditLifecycleEvent(
								{
									instrumentId: schemeCode || isin,
									instrumentName: schemeName,
									isin,
									sourceTable: "mutual_funds",
									fromStage: "listed",
									toStage: String(mf.scheme_status) === "merged" ? "merged" : "inactive",
									transitionType: String(mf.scheme_status) === "merged" ? "mf_merger" : "mf_stale",
									detectedBy: "mf_lifecycle_sweep",
									notes: `MF scheme status transitioned to ${mf.scheme_status}`,
								},
								tx,
							);
						});
					});

					await expirePicks(schemeCode || isin, schemeName, ["mutual_funds"], isin);
					staleRetired++;
				} catch {
					// Continue
				}
			}
		} catch (err: any) {
			logger.warn(`[InstrumentLifecycle] MF lifecycle sweep skipped: ${err?.message}`);
		}

		return { renamesPropagated, staleRetired };
	}

	/**
	 * Executes an approved or dual-source-verified listed equity/ETF/REIT/InvIT delisting
	 * atomically across listed_stocks, instrument_master, consensus records, picks, and outbox.
	 */
	async executeApprovedDelisting(params: {
		stockId: string;
		isin: string;
		symbol?: string;
		companyName: string;
		detectedBy?: string;
		notes?: string;
	}): Promise<void> {
		const isin = params.isin.trim().toUpperCase();
		const symbol = (params.symbol || "").trim().toUpperCase();
		const companyName = params.companyName || symbol || isin;

		await db.transaction(async (tx) => {
			await tx.execute(sql`
				UPDATE listed_stocks
				SET is_active = false, last_updated = NOW()
				WHERE isin = ${isin}
			`);

			await safeTxStep(tx, "sp_delist_im", async () => {
				await tx.execute(sql`
					UPDATE instrument_master
					SET is_active = false, updated_at = NOW()
					WHERE isin = ${isin} AND is_active = true
				`);
			});

			await safeTxStep(tx, "sp_delist_isin_reg", async () => {
				await tx.execute(sql`
					UPDATE isin_registry
					SET is_active = false, updated_at = NOW()
					WHERE isin = ${isin} AND is_active = true
				`);
			});

			await safeTxStep(tx, "sp_delist_snapshots", async () => {
				await tx.execute(sql`
					DELETE FROM screener_master_snapshots
					WHERE isin = ${isin}
					   OR (${symbol !== ""} AND UPPER(symbol) = ${symbol})
				`);
			});

			await safeTxStep(tx, "sp_delist_real_assets", async () => {
				await tx.execute(sql`
					UPDATE reits SET is_active = false, last_updated = NOW()
					WHERE isin_code = ${isin} AND COALESCE(is_active, true) = true
				`);
				await tx.execute(sql`
					UPDATE invits SET is_active = false, last_updated = NOW()
					WHERE isin_code = ${isin} AND COALESCE(is_active, true) = true
				`);
			});

			await safeTxStep(tx, "sp_delist_icr", async () => {
				await tx.execute(sql`
					UPDATE instrument_consensus_records
					SET consensus_status = 'under_review',
					    quarantine_reason = ${params.notes || "Absent from active NSE/BSE BOD master and stale >5d"},
					    updated_at = NOW()
					WHERE isin = ${isin}
				`);
			});

			await safeTxStep(tx, "sp_delist_audit", async () => {
				await auditLifecycleEvent(
					{
						instrumentId: params.stockId,
						instrumentName: companyName,
						isin,
						sourceTable: "listed_stocks",
						fromStage: "listed",
						toStage: "delisted",
						transitionType: "delisting",
						detectedBy: params.detectedBy || "upstox_bod_delist_sweep",
						exchange: "NSE",
						exchangeSymbol: symbol || undefined,
						notes: params.notes || `Inactive >5d and absent from NSE_EQ/BSE_EQ active master (${symbol})`,
					},
					tx,
				);
			});

			const { instrumentLifecycleOutboxService } = await import("./instrument-lifecycle-outbox-service");
			await instrumentLifecycleOutboxService.enqueueOutboxEvent(tx, {
				eventType: "DELISTING",
				isin,
				symbol: symbol || null,
				payload: { stockId: params.stockId, symbol, companyName },
			});
		});

		if (symbol) {
			try {
				const { symbolMappingService } = await import("./symbol-mapping-service");
				await symbolMappingService.deactivateMapping(isin, "NSE");
			} catch {
				// Non-fatal
			}
		}

		await expirePicks(params.stockId, companyName, ["stocks"], isin);

		try {
			const { lifecycleCacheCoherencyService } = await import("./lifecycle-cache-coherency-service");
			await lifecycleCacheCoherencyService.broadcastInvalidation({
				eventType: "DELISTING",
				isin,
				symbol: symbol || null,
			});
		} catch {
			// Non-fatal
		}
	}

	/**
	 * Listed Equity & ETF/REIT/InvIT Delisting & Suspension Sweep (P1/P2):
	 * Compares active `listed_stocks` (`INE*` equities & `INF*` ETFs/REITs/InvITs stale >5d)
	 * against Upstox BOD `NSE_EQ`/`BSE_EQ` (`>= 1000` instruments) and secondary NSE `EQUITY_L.csv`.
	 * Single-source detections route to `lifecycle_governance_queue` (Maker-Checker) rather than auto-delisting.
	 */
	async sweepDelistedEquities(): Promise<{ quarantinedOrDelistedCount: number }> {
		let quarantinedOrDelistedCount = 0;

		try {
			const { upstoxMarketDataService } = await import("./upstox-market-data-service");
			const bodRows = await upstoxMarketDataService.getUpstoxExchangeEquitiesMaster(["NSE_EQ", "BSE_EQ"]);
			// Strict safety gate: never evaluate delisting against partial/failed BOD downloads
			if (bodRows.length < 1000) {
				return { quarantinedOrDelistedCount: 0 };
			}

			const activeBodIsins = new Set(bodRows.map((r) => r.isin.trim().toUpperCase()));
			const nseCsvRows = await this.fetchNseEquityCsvOnly();
			const nseCsvIsins = new Set(nseCsvRows.map((r) => r.isin.trim().toUpperCase()));

			const staleListed = await db.execute(sql`
				SELECT id, symbol, isin, company_name
				FROM listed_stocks
				WHERE is_active = true
				  AND isin IS NOT NULL
				  AND (isin LIKE 'INE%' OR isin LIKE 'INF%')
				  AND LENGTH(TRIM(isin)) = 12
				  AND (last_updated IS NULL OR last_updated < NOW() - INTERVAL '5 days')
				LIMIT 150
			`);

			for (const stock of ((staleListed as any).rows ?? [])) {
				const isin = String(stock.isin).trim().toUpperCase();
				if (activeBodIsins.has(isin)) continue;

				const symbol = String(stock.symbol || "").trim().toUpperCase();
				const companyName = String(stock.company_name || symbol);
				const stillInNseCsv = nseCsvIsins.has(isin);
				// Dual-source confirmed delisting:
				// - INE* equities: absent from Upstox BOD (>=1000) AND absent from NSE EQUITY_L.csv (>=1000)
				// - INF* trusts/ETFs: absent from Upstox BOD (>=1000), absent from NSE CSV, and not active in reits/invits/mutual_funds
				let dualSourceConfirmed =
					isin.startsWith("INE") && nseCsvIsins.size >= 1000 && !stillInNseCsv;
				if (!dualSourceConfirmed && isin.startsWith("INF") && nseCsvIsins.size >= 1000 && !stillInNseCsv) {
					const activeTrustCheck = await db.execute(sql`
						SELECT 1 FROM reits WHERE isin_code = ${isin} AND COALESCE(is_active, true) = true
						UNION ALL
						SELECT 1 FROM invits WHERE isin_code = ${isin} AND COALESCE(is_active, true) = true
						UNION ALL
						SELECT 1 FROM mutual_funds WHERE isin = ${isin} AND COALESCE(is_active, true) = true
						LIMIT 1
					`).catch(() => ({ rows: [1] }));
					dualSourceConfirmed = ((activeTrustCheck as any).rows ?? []).length === 0;
				}

				try {
					if (!dualSourceConfirmed) {
						const { lifecycleGovernanceService } = await import("./lifecycle-governance-service");
						const existingPending = await db.execute(sql`
							SELECT id FROM lifecycle_governance_queue
							WHERE event_type = 'DELISTING'
							  AND isin = ${isin}
							  AND status = 'pending_checker'
							LIMIT 1
						`).catch(() => ({ rows: [] }));

						if (!((existingPending as any).rows?.length > 0)) {
							await lifecycleGovernanceService.proposeAction({
								eventType: "DELISTING",
								isin,
								symbol: symbol || null,
								instrumentName: companyName,
								primarySource: "upstox_bod",
								secondarySource: null,
								payload: {
									stockId: String(stock.id),
									isin,
									symbol,
									companyName,
									stillInNseCsv,
								},
								makerId: "system:delisting_sweep",
							});
						}
					} else {
						await this.executeApprovedDelisting({
							stockId: String(stock.id),
							isin,
							symbol,
							companyName,
							detectedBy: "upstox_bod+nse_csv_delist_sweep",
						});
					}
					quarantinedOrDelistedCount++;
					if (quarantinedOrDelistedCount >= 50) break;
				} catch {
					// Continue
				}
			}
		} catch (err: any) {
			logger.warn(`[InstrumentLifecycle] Delisting sweep skipped: ${err?.message}`);
		}

		return { quarantinedOrDelistedCount };
	}

	async runFullSweep(): Promise<{
		promoted: LifecycleTransition[];
		listed: LifecycleTransition[];
		nameChanges: NameChangeEvent[];
		isinChanges: IsinChangeEvent[];
		derivatives: { deactivatedCount: number; t2RolloverCount: number };
		fixedIncome: { maturedCount: number; upcomingT7Count: number };
		mutualFunds: { renamesPropagated: number; staleRetired: number };
		delistings: { quarantinedOrDelistedCount: number };
		outbox: { processed: number; succeeded: number; failed: number; quarantined: number };
		iborReconciliation: { positionsCompared: number; breaksDetected: number; unrecordedCorpActionCandidates: number };
		latencyMs: number;
	}> {
		const start = Date.now();

		lifecycleLog("LIFECYCLE_FULL_SWEEP_START", { status: "started" });

		const [promoted, listed, nameChanges, isinChanges, derivatives, fixedIncome, mutualFunds, delistings] =
			await Promise.allSettled([
				this.promoteToPreIpo(),
				this.sweepPreIpoListings(),
				this.reconcileNameChanges(),
				this.reconcileIsinChanges(),
				this.sweepExpiredDerivatives(),
				this.sweepMaturedBondsAndFds(),
				this.sweepMutualFundLifecycle(),
				this.sweepDelistedEquities(),
			]);

		let outboxResult = { processed: 0, succeeded: 0, failed: 0, quarantined: 0 };
		try {
			const { instrumentLifecycleOutboxService } = await import("./instrument-lifecycle-outbox-service");
			outboxResult = await instrumentLifecycleOutboxService.processPendingOutboxEvents(100);
		} catch {
			// Non-fatal
		}

		let iborReconResult = { positionsCompared: 0, breaksDetected: 0, unrecordedCorpActionCandidates: 0 };
		try {
			const { iborReconciliationService } = await import("./ibor-reconciliation-service");
			const summary = await iborReconciliationService.runDailyReconciliation();
			iborReconResult = {
				positionsCompared: summary.positionsCompared,
				breaksDetected: summary.breaksDetected,
				unrecordedCorpActionCandidates: summary.unrecordedCorpActionCandidates,
			};
		} catch {
			// Non-fatal
		}

		const derivResult =
			derivatives.status === "fulfilled"
				? derivatives.value
				: { deactivatedCount: 0, t2RolloverCount: 0 };
		const fiResult =
			fixedIncome.status === "fulfilled"
				? fixedIncome.value
				: { maturedCount: 0, upcomingT7Count: 0 };
		const mfResult =
			mutualFunds.status === "fulfilled"
				? mutualFunds.value
				: { renamesPropagated: 0, staleRetired: 0 };
		const delistResult =
			delistings.status === "fulfilled"
				? delistings.value
				: { quarantinedOrDelistedCount: 0 };

		const result = {
			promoted: promoted.status === "fulfilled" ? promoted.value : [],
			listed: listed.status === "fulfilled" ? listed.value : [],
			nameChanges: nameChanges.status === "fulfilled" ? nameChanges.value : [],
			isinChanges: isinChanges.status === "fulfilled" ? isinChanges.value : [],
			derivatives: derivResult,
			fixedIncome: fiResult,
			mutualFunds: mfResult,
			delistings: delistResult,
			outbox: outboxResult,
			iborReconciliation: iborReconResult,
			latencyMs: Date.now() - start,
		};

		lifecycleLog("LIFECYCLE_FULL_SWEEP_DONE", {
			status: "success",
			promoted: result.promoted.length,
			listed: result.listed.length,
			nameChanges: result.nameChanges.length,
			isinChanges: result.isinChanges.length,
			derivativesDeactivated: derivResult.deactivatedCount,
			bondsMatured: fiResult.maturedCount,
			mfRenames: mfResult.renamesPropagated,
			mfStaleRetired: mfResult.staleRetired,
			equitiesDelisted: delistResult.quarantinedOrDelistedCount,
			outboxProcessed: outboxResult.succeeded,
			iborBreaksDetected: iborReconResult.breaksDetected,
			latency_ms: result.latencyMs,
		});

		return result;
	}
}

export const instrumentLifecycleManager = new InstrumentLifecycleManager();
