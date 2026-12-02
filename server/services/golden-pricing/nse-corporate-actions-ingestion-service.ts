/**
 * Automated NSE Corporate Actions Ingestion Service
 *
 * Compliance: FintekPro GCR v1.0 & FASP-AI v1.0
 * Purpose: Ingests upcoming and historical corporate action announcements (Splits, Bonuses, Dividends, Rights)
 * from official NSE feeds, parses their economic ratios and ex-dates, records them in `corporate_actions`,
 * and immediately triggers the `CorporateActionsAdjustmentWorker` to apply backward price adjustments to `golden_prices`.
 *
 * Architecture:
 *   [NSE API / Archives Feed / Fallback]
 *                │
 *                ▼
 *      [NseCorporateActionsIngestionService]
 *                │
 *                ├─► Resolves Symbol -> ISIN
 *                ├─► Computes Canonical Adjustment Factor (F)
 *                ├─► Upserts into `corporate_actions`
 *                │
 *                ▼
 *      [CorporateActionsAdjustmentWorker]
 *                │
 *                └─► Backward-adjusts `golden_prices` & logs in `price_adjustments`
 */

import { pool } from "../../db";
import { logger } from "../../logger";
import { withDistributedLock } from "../../utils/distributed-lock";
import { resolveCanonicalEquityIdentity } from "../instrument-lifecycle-manager";
import { corporateActionsAdjustmentWorker } from "./corporate-actions-adjustment-worker";

export interface NseRawCorporateAction {
	symbol: string;
	series?: string;
	ind?: string;
	faceVal?: string;
	subject: string;
	exDate: string;
	recDate?: string;
	bcStartDate?: string;
	bcEndDate?: string;
	ndStartDate?: string;
	ndEndDate?: string;
	caBroadcastDate?: string;
}

export interface ParsedCorporateAction {
	symbol: string;
	isin: string;
	actionType: "SPLIT" | "BONUS" | "DIVIDEND" | "RIGHTS" | "BUYBACK" | "MERGER" | "DEMERGER" | "OTHER";
	exDate: string; // YYYY-MM-DD
	recordDate?: string; // YYYY-MM-DD
	ratio?: string;
	adjustmentFactor: number;
	dividendAmount?: number;
	purpose: string;
	source: string;
}

export interface IngestionResult {
	success: boolean;
	totalFetched: number;
	actionsUpserted: number;
	actionsApplied: number;
	durationMs: number;
	source: string;
	error?: string;
}

const NSE_CORP_ACTIONS_URL = "https://www.nseindia.com/api/corporates-corporateActions?index=equities";
const NSE_ARCHIVES_CSV_URL = "https://nsearchives.nseindia.com/content/equities/actions.csv";
const NSE_HOMEPAGE_URL = "https://www.nseindia.com";

const BROWSER_HEADERS: Record<string, string> = {
	"User-Agent":
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 (FintekPro Market Engine)",
	Accept: "application/json, text/plain, text/csv, */*",
	"Accept-Language": "en-US,en;q=0.9",
	Referer: "https://www.nseindia.com/companies-listing/corporate-filings-actions",
};

const ISO_ISIN_REGEX = /^[A-Z]{2}[A-Z0-9]{10}$/;

function isValidCanonicalIsin(val?: string | null): val is string {
	if (!val) return false;
	const clean = val.trim().toUpperCase();
	return ISO_ISIN_REGEX.test(clean) && !clean.startsWith("INE_NSE_");
}

function splitCsvLine(line: string): string[] {
	const cols: string[] = [];
	let current = "";
	let inQuotes = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === "\"") {
			if (inQuotes && line[i + 1] === "\"") {
				current += "\"";
				i++;
			} else {
				inQuotes = !inQuotes;
			}
		} else if (ch === "," && !inQuotes) {
			cols.push(current.trim());
			current = "";
		} else {
			current += ch;
		}
	}
	cols.push(current.trim());
	return cols;
}

/**
 * Computes milliseconds until the next occurrence of `hourIst:minuteIst` in IST (UTC+05:30).
 */
function msUntilNextIstTime(hourIst: number, minuteIst: number): number {
	const nowMs = Date.now();
	const istOffsetMs = 5.5 * 60 * 60 * 1000;
	const istNow = new Date(nowMs + istOffsetMs);
	const targetIst = new Date(
		Date.UTC(
			istNow.getUTCFullYear(),
			istNow.getUTCMonth(),
			istNow.getUTCDate(),
			hourIst,
			minuteIst,
			0,
			0,
		),
	);
	let delta = targetIst.getTime() - istOffsetMs - nowMs;
	if (delta <= 0) {
		delta += 24 * 60 * 60 * 1000;
	}
	return delta;
}

export class NseCorporateActionsIngestionService {
	private isIngesting: boolean = false;
	private timeoutHandle: NodeJS.Timeout | null = null;
	private intervalHandle: NodeJS.Timeout | null = null;
	private cookieJar: string | null = null;
	private cookieExpiresAt: number = 0;

	// In-memory symbol -> ISIN cache for fast batch lookups (validated 12-char ISINs only)
	private symbolToIsinMap = new Map<string, string>();

	/**
	 * Pre-warms or refreshes the NSE session cookie.
	 */
	private async getFreshNseCookie(): Promise<string | null> {
		if (this.cookieJar && Date.now() < this.cookieExpiresAt) {
			return this.cookieJar;
		}

		try {
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), 6000);
			const resp = await fetch(NSE_HOMEPAGE_URL, {
				headers: BROWSER_HEADERS,
				signal: controller.signal,
			});
			clearTimeout(timeout);

			const rawCookie = resp.headers.get("set-cookie");
			if (rawCookie) {
				// Extract cookie tokens
				const cookies = rawCookie
					.split(",")
					.map((c) => c.split(";")[0].trim())
					.filter(Boolean)
					.join("; ");
				this.cookieJar = cookies;
				this.cookieExpiresAt = Date.now() + 15 * 60 * 1000; // 15 mins
				return this.cookieJar;
			}
		} catch (err: any) {
			logger.warn("[NseCorpActions] Could not acquire direct NSE session cookie", {
				error: err?.message,
			});
		}
		return null;
	}

	/**
	 * Resolves an NSE Symbol to its canonical 12-char ISO ISIN from authoritative tables.
	 * Never fabricates synthetic `INE_NSE_*` pseudo-ISINs. Returns null when unresolved.
	 */
	public async resolveIsin(symbol: string): Promise<string | null> {
		const cleanSym = symbol.trim().toUpperCase();
		if (!cleanSym) return null;

		const cached = this.symbolToIsinMap.get(cleanSym);
		if (cached && isValidCanonicalIsin(cached)) {
			return cached;
		}

		try {
			// Check canonical lookup chain:
			// isin_registry -> symbol_mapping -> company_rename_log -> listed_stocks -> golden_prices
			const queries = [
				`SELECT isin FROM isin_registry WHERE UPPER(nse_symbol) = $1 AND is_active = true AND isin IS NOT NULL LIMIT 1`,
				`SELECT isin FROM symbol_mapping WHERE UPPER(provider_symbol) = $1 AND is_active = true AND isin IS NOT NULL LIMIT 1`,
				`SELECT isin FROM company_rename_log WHERE (UPPER(old_symbol) = $1 OR UPPER(new_symbol) = $1) AND isin IS NOT NULL ORDER BY detected_at DESC LIMIT 1`,
				`SELECT isin FROM listed_stocks WHERE UPPER(symbol) = $1 AND isin IS NOT NULL LIMIT 1`,
				`SELECT isin FROM golden_prices WHERE UPPER(symbol) = $1 AND isin IS NOT NULL LIMIT 1`,
			];

			for (const q of queries) {
				try {
					const res = await pool.query(q, [cleanSym]);
					const candidate = res.rows[0]?.isin;
					if (isValidCanonicalIsin(candidate)) {
						const canonicalIsin = candidate.trim().toUpperCase();
						this.symbolToIsinMap.set(cleanSym, canonicalIsin);
						return canonicalIsin;
					}
				} catch {
					// Continue down authoritative fallback chain if table absent
				}
			}
		} catch {
			// Non-fatal DB lookup error
		}

		// Final deterministic check against KNOWN_COMPANY_RENAMES / runtime rename cache
		const renameMatch = resolveCanonicalEquityIdentity({ symbol: cleanSym });
		if (renameMatch && isValidCanonicalIsin(renameMatch.isin)) {
			const canonicalIsin = renameMatch.isin.trim().toUpperCase();
			this.symbolToIsinMap.set(cleanSym, canonicalIsin);
			return canonicalIsin;
		}

		return null;
	}

	/**
	 * Parses standard NSE date format (e.g. "14-Nov-2026", "14-11-2026", "2026-11-14") to ISO YYYY-MM-DD.
	 */
	public parseNseDate(dateStr?: string | null): string | null {
		if (!dateStr || dateStr.trim() === "-" || dateStr.trim() === "") return null;
		const clean = dateStr.trim();

		// Check ISO YYYY-MM-DD
		if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;

		// Check DD-MM-YYYY
		const ddmmyyyy = clean.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
		if (ddmmyyyy) {
			const day = ddmmyyyy[1].padStart(2, "0");
			const month = ddmmyyyy[2].padStart(2, "0");
			const year = ddmmyyyy[3];
			return `${year}-${month}-${day}`;
		}

		// Check DD-Mon-YYYY (e.g. "14-Nov-2026")
		const months: Record<string, string> = {
			JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06",
			JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12",
		};
		const ddMonYyyy = clean.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
		if (ddMonYyyy) {
			const day = ddMonYyyy[1].padStart(2, "0");
			const monKey = ddMonYyyy[2].toUpperCase();
			const month = months[monKey] || "01";
			const year = ddMonYyyy[3];
			return `${year}-${month}-${day}`;
		}

		// Fallback native Date parse
		const parsed = new Date(clean);
		if (!isNaN(parsed.getTime())) {
			return parsed.toISOString().slice(0, 10);
		}

		return null;
	}

	/**
	 * Parses announcement subject/purpose to extract Action Type, economic ratio, and adjustment factor.
	 */
	public parsePurpose(subject: string): {
		actionType: "SPLIT" | "BONUS" | "DIVIDEND" | "RIGHTS" | "BUYBACK" | "MERGER" | "DEMERGER" | "OTHER";
		ratio?: string;
		adjustmentFactor: number;
		dividendAmount?: number;
		unparsedRatio?: boolean;
		requiresGovernanceReview?: boolean;
	} {
		const s = subject.toLowerCase();
		const isConsolidation = s.includes("consolidation") || s.includes("reverse split") || s.includes("reverse-split");

		// 1. Stock Split / Sub-Division / Reverse Split Consolidation
		if (isConsolidation || s.includes("split") || s.includes("sub-division") || s.includes("sub division") || s.includes("face value")) {
			// Pattern A: "Face value from Rs 10 to Rs 2" OR reverse split "from Rs 1 to Rs 10"
			const fvMatch = s.match(/(?:from|fv)?\s*rs\.?\s*(\d+(?:\.\d+)?)\s*(?:\/-)?(?:\s*each)?\s*(?:to|-|into)\s*rs\.?\s*(\d+(?:\.\d+)?)/i);
			if (fvMatch) {
				const oldFv = parseFloat(fvMatch[1]);
				const newFv = parseFloat(fvMatch[2]);
				if (oldFv > 0 && newFv > 0 && oldFv !== newFv) {
					// Forward split (oldFv > newFv): factor < 1; Reverse split/consolidation (oldFv < newFv): factor > 1
					const factor = Math.round((newFv / oldFv) * 100000000) / 100000000;
					const ratio = `${oldFv}:${newFv}`;
					return { actionType: "SPLIT", ratio, adjustmentFactor: factor };
				}
			}

			// Pattern B: "Split 1:2", "10:1", or "Consolidation 1:5"
			const ratioMatch = s.match(/(\d+)\s*[:/]\s*(\d+)/);
			if (ratioMatch) {
				const num = parseFloat(ratioMatch[1]);
				const den = parseFloat(ratioMatch[2]);
				if (num > 0 && den > 0) {
					const workerType = isConsolidation ? "REVERSE_SPLIT" : "SPLIT";
					const factor = corporateActionsAdjustmentWorker.calculateAdjustmentFactor(workerType, `${num}:${den}`);
					return { actionType: "SPLIT", ratio: `${num}:${den}`, adjustmentFactor: factor };
				}
			}

			// Never guess split ratio when unparsed — leave factor at 1.0 so worker quarantines for manual review
			return { actionType: "SPLIT", ratio: undefined, adjustmentFactor: 1.0, unparsedRatio: true, requiresGovernanceReview: true };
		}

		// 2. Bonus Issue
		if (s.includes("bonus")) {
			const bMatch = s.match(/bonus(?:\s+issue)?\s+(\d+)\s*[:/]\s*(\d+)/i) || s.match(/(\d+)\s*[:/]\s*(\d+)/);
			if (bMatch) {
				const num = parseFloat(bMatch[1]);
				const den = parseFloat(bMatch[2]);
				if (num > 0 && den > 0) {
					const factor = corporateActionsAdjustmentWorker.calculateAdjustmentFactor("BONUS", `${num}:${den}`);
					return { actionType: "BONUS", ratio: `${num}:${den}`, adjustmentFactor: factor };
				}
			}
			// Never guess 1:1 bonus when unparsed — leave factor at 1.0 for Maker-Checker review
			return { actionType: "BONUS", ratio: undefined, adjustmentFactor: 1.0, unparsedRatio: true, requiresGovernanceReview: true };
		}

		// 3. Dividend
		if (s.includes("dividend")) {
			// Extract dividend per share amount e.g. "Rs 28 Per Share" or "Rs. 4.50"
			const divMatch = s.match(/rs\.?\s*(\d+(?:\.\d+)?)/i) || s.match(/(\d+(?:\.\d+)?)\s*(?:per\s+share|\/-)/i);
			let amount = 0;
			if (divMatch) {
				amount = parseFloat(divMatch[1]);
			}
			return { actionType: "DIVIDEND", dividendAmount: amount, adjustmentFactor: 1.0 };
		}

		// 4. Rights Issue (parse ratio + optional subscription price for TERP computation)
		if (s.includes("rights")) {
			const rMatch = s.match(/(\d+)\s*[:/]\s*(\d+)/);
			const ratio = rMatch ? `${rMatch[1]}:${rMatch[2]}` : undefined;
			const priceMatch = s.match(/(?:@|at|price(?:\s+of)?)\s*rs\.?\s*(\d+(?:\.\d+)?)/i) || s.match(/rs\.?\s*(\d+(?:\.\d+)?)/i);
			const rightsPrice = priceMatch ? parseFloat(priceMatch[1]) : undefined;
			return {
				actionType: "RIGHTS",
				ratio,
				dividendAmount: rightsPrice && rightsPrice > 0 ? rightsPrice : undefined,
				adjustmentFactor: 1.0,
				requiresGovernanceReview: !(ratio && rightsPrice && rightsPrice > 0),
			};
		}

		// 5. Buyback
		if (s.includes("buyback")) {
			return { actionType: "BUYBACK", adjustmentFactor: 1.0 };
		}

		// 6. Demerger / Spin-off vs Merger / Amalgamation (always requires Maker-Checker COA/swap ratio)
		if (s.includes("demerger") || s.includes("spin-off") || s.includes("spinoff")) {
			return { actionType: "DEMERGER", adjustmentFactor: 1.0, requiresGovernanceReview: true };
		}
		if (s.includes("amalgamation") || s.includes("merger") || s.includes("arrangement")) {
			return { actionType: "MERGER", adjustmentFactor: 1.0, requiresGovernanceReview: true };
		}

		return { actionType: "OTHER", adjustmentFactor: 1.0 };
	}

	/**
	 * Tier 1: Fetches live corporate actions from the official NSE JSON API.
	 */
	public async fetchFromNseJsonApi(): Promise<NseRawCorporateAction[]> {
		const cookie = await this.getFreshNseCookie();
		const headers: Record<string, string> = {
			...BROWSER_HEADERS,
			...(cookie ? { Cookie: cookie } : {}),
		};

		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 8000);

		try {
			const resp = await fetch(NSE_CORP_ACTIONS_URL, {
				headers,
				signal: controller.signal,
			});
			clearTimeout(timeout);

			if (!resp.ok) {
				throw new Error(`NSE JSON API returned HTTP ${resp.status}`);
			}

			const data = (await resp.json()) as any;
			if (Array.isArray(data)) {
				return data;
			}
			if (data && Array.isArray(data.data)) {
				return data.data;
			}
			return [];
		} catch (err: any) {
			clearTimeout(timeout);
			throw err;
		}
	}

	/**
	 * Tier 2: Fetches corporate actions from the high-availability NSE Archives CSV endpoint.
	 */
	public async fetchFromNseArchivesCsv(): Promise<NseRawCorporateAction[]> {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 8000);

		try {
			const resp = await fetch(NSE_ARCHIVES_CSV_URL, {
				headers: BROWSER_HEADERS,
				signal: controller.signal,
			});
			clearTimeout(timeout);

			if (!resp.ok) {
				throw new Error(`NSE Archives CSV returned HTTP ${resp.status}`);
			}

			const text = await resp.text();
			const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
			if (lines.length <= 1) return [];

			// Quote-safe CSV header + row parsing (handles commas inside quoted company/subject strings)
			const header = splitCsvLine(lines[0]).map((h) => h.toUpperCase());
			const symIdx = header.findIndex((h) => h.includes("SYMBOL") || h.includes("SECURITY CODE"));
			const purpIdx = header.findIndex((h) => h.includes("PURPOSE") || h.includes("SUBJECT"));
			const exDateIdx = header.findIndex((h) => h.includes("EX-DATE") || h.includes("EX_DATE"));
			const recDateIdx = header.findIndex((h) => h.includes("RECORD DATE"));

			const rawList: NseRawCorporateAction[] = [];

			for (let i = 1; i < lines.length; i++) {
				const row = splitCsvLine(lines[i]);
				const symbol = row[symIdx !== -1 ? symIdx : 0];
				const subject = row[purpIdx !== -1 ? purpIdx : 4] || "";
				const exDate = row[exDateIdx !== -1 ? exDateIdx : 5] || "";
				const recDate = row[recDateIdx !== -1 ? recDateIdx : 6] || "";

				if (symbol && exDate && exDate !== "-") {
					rawList.push({
						symbol,
						subject,
						exDate,
						recDate,
					});
				}
			}

			return rawList;
		} catch (err: any) {
			clearTimeout(timeout);
			throw err;
		}
	}

	/**
	 * Main ingestion orchestrator: fetches from NSE, parses economic ratios,
	 * upserts into `corporate_actions`, and triggers the adjustment worker.
	 */
	public async ingestAndTriggerAdjustments(): Promise<IngestionResult> {
		if (this.isIngesting) {
			logger.warn("[NseCorpActions] Ingestion already in progress, skipping concurrent run", {
				event: "NSE_CORP_ACTIONS_SKIP_CONCURRENT",
			});
			return {
				success: false,
				totalFetched: 0,
				actionsUpserted: 0,
				actionsApplied: 0,
				durationMs: 0,
				source: "none",
				error: "Already in progress",
			};
		}

		this.isIngesting = true;
		const startTime = Date.now();
		let rawList: NseRawCorporateAction[] = [];
		let sourceUsed = "NSE_JSON";

		try {
			// Attempt Tier 1: NSE JSON API (skip when running on Cloud Run datacenter IPs where nseindia.com blocks)
			if (process.env.K_SERVICE) {
				sourceUsed = "NSE_ARCHIVES_CSV";
				rawList = await this.fetchFromNseArchivesCsv();
				logger.info(`[NseCorpActions] Fetched ${rawList.length} items from NSE Archives CSV (Cloud Run mode)`, {
					event: "NSE_CSV_FETCH_SUCCESS",
					count: rawList.length,
				});
			} else {
				try {
					rawList = await this.fetchFromNseJsonApi();
					logger.info(`[NseCorpActions] Fetched ${rawList.length} items from NSE JSON API`, {
						event: "NSE_JSON_FETCH_SUCCESS",
						count: rawList.length,
					});
				} catch (tier1Err: any) {
					logger.warn(`[NseCorpActions] Tier 1 JSON API failed (${tier1Err?.message}), trying Tier 2 Archives CSV...`, {
						event: "NSE_TIER1_FALLBACK",
					});
					sourceUsed = "NSE_ARCHIVES_CSV";
					rawList = await this.fetchFromNseArchivesCsv();
					logger.info(`[NseCorpActions] Fetched ${rawList.length} items from NSE Archives CSV`, {
						event: "NSE_CSV_FETCH_SUCCESS",
						count: rawList.length,
					});
				}
			}

			if (rawList.length === 0) {
				return {
					success: true,
					totalFetched: 0,
					actionsUpserted: 0,
					actionsApplied: 0,
					durationMs: Date.now() - startTime,
					source: sourceUsed,
				};
			}

			// Process and parse items
			const parsedActions: ParsedCorporateAction[] = [];
			let unresolvedCount = 0;
			const persistQuarantine = async (params: {
				symbol: string;
				isin: string | null;
				actionType: string;
				exDateIso: string;
				recordDateIso: string | null;
				subject: string;
				reason: string;
				raw: NseRawCorporateAction;
			}) => {
				try {
					await pool.query(
						`INSERT INTO corporate_actions_quarantine
							(symbol, isin, action_type, ex_date, record_date, purpose, reason, source, raw_payload, status, created_at, updated_at)
						 VALUES ($1, $2, $3, $4::date, $5::date, $6, $7, $8, $9::jsonb, 'quarantined', NOW(), NOW())
						 ON CONFLICT (symbol, ex_date, action_type) DO UPDATE SET
							isin = COALESCE(EXCLUDED.isin, corporate_actions_quarantine.isin),
							purpose = EXCLUDED.purpose,
							reason = EXCLUDED.reason,
							raw_payload = EXCLUDED.raw_payload,
							updated_at = NOW()`,
						[
							params.symbol,
							params.isin,
							params.actionType,
							params.exDateIso,
							params.recordDateIso,
							params.subject,
							params.reason,
							sourceUsed,
							JSON.stringify(params.raw),
						],
					);
				} catch {
					// Non-fatal in minimal test schemas
				}
			};

			for (const raw of rawList) {
				const symbol = (raw.symbol || "").trim().toUpperCase();
				const exDateIso = this.parseNseDate(raw.exDate);
				if (!symbol || !exDateIso) continue;

				const recordDateIso = this.parseNseDate(raw.recDate);
				const parsed = this.parsePurpose(raw.subject || "");
				const isin = await this.resolveIsin(symbol);

				if (parsed.unparsedRatio || parsed.requiresGovernanceReview) {
					const qReason = parsed.unparsedRatio
						? "unparsed_ratio"
						: parsed.actionType === "RIGHTS"
							? "rights_missing_subscription_price"
							: "ma_requires_coa_or_swap_ratio";
					logger.warn(`[NseCorpActions] ${parsed.actionType} for ${symbol} (${exDateIso}) requires Maker-Checker review (${qReason}) — quarantined`, {
						event: "NSE_CORP_ACTION_QUARANTINED",
						symbol,
						exDate: exDateIso,
						actionType: parsed.actionType,
						reason: qReason,
						subject: raw.subject,
					});
					await persistQuarantine({
						symbol,
						isin,
						actionType: parsed.actionType,
						exDateIso,
						recordDateIso,
						subject: raw.subject || "",
						reason: qReason,
						raw,
					});
				}

				if (!isin) {
					unresolvedCount++;
					logger.warn(`[NseCorpActions] Quarantining corporate action for unresolved symbol ${symbol} (no canonical ISIN)`, {
						event: "NSE_CORP_ACTION_UNRESOLVED_ISIN",
						symbol,
						exDate: exDateIso,
						subject: raw.subject,
					});
					await persistQuarantine({
						symbol,
						isin: null,
						actionType: parsed.actionType,
						exDateIso,
						recordDateIso,
						subject: raw.subject || "",
						reason: "unresolved_isin",
						raw,
					});
					continue;
				}

				parsedActions.push({
					symbol,
					isin,
					actionType: parsed.actionType,
					exDate: exDateIso,
					recordDate: recordDateIso || undefined,
					ratio: parsed.ratio,
					adjustmentFactor: parsed.adjustmentFactor,
					dividendAmount: parsed.dividendAmount,
					purpose: raw.subject || parsed.actionType,
					source: sourceUsed,
				});
			}

			if (unresolvedCount > 0) {
				logger.warn(`[NseCorpActions] Skipped ${unresolvedCount} corporate actions with unresolved ISINs`, {
					event: "NSE_CORP_ACTIONS_UNRESOLVED_SUMMARY",
					unresolvedCount,
				});
			}

			// Upsert into corporate_actions table
			let upsertedCount = 0;
			const client = await pool.connect();

			try {
				for (const act of parsedActions) {
					const upsertQuery = `
						INSERT INTO corporate_actions (
							isin, symbol, action_type, ex_date, record_date, ratio, adjustment_factor,
							dividend_amount, purpose, source, is_applied_to_golden_prices, created_at, updated_at
						) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, false, NOW(), NOW())
						ON CONFLICT (isin, ex_date, action_type) DO UPDATE SET
							symbol = EXCLUDED.symbol,
							ratio = COALESCE(EXCLUDED.ratio, corporate_actions.ratio),
							adjustment_factor = EXCLUDED.adjustment_factor,
							dividend_amount = COALESCE(EXCLUDED.dividend_amount, corporate_actions.dividend_amount),
							purpose = EXCLUDED.purpose,
							source = EXCLUDED.source,
							updated_at = NOW()
						WHERE corporate_actions.is_applied_to_golden_prices = false
						RETURNING id
					`;

					const uRes = await client.query(upsertQuery, [
						act.isin,
						act.symbol,
						act.actionType,
						act.exDate,
						act.recordDate || null,
						act.ratio || null,
						act.adjustmentFactor,
						act.dividendAmount || null,
						act.purpose,
						act.source,
					]);

					if (uRes.rowCount && uRes.rowCount > 0) {
						upsertedCount++;
					}
				}
			} finally {
				client.release();
			}

			// Trigger corporate actions adjustment worker immediately for due actions
			const adjustmentResults = await corporateActionsAdjustmentWorker.processPendingCorporateActions();
			const appliedCount = adjustmentResults.filter((r) => r.success && r.rowsAdjusted > 0).length;

			const durationMs = Date.now() - startTime;
			logger.info("[NseCorpActions] Completed automated NSE corporate actions ingestion", {
				event: "NSE_CORP_ACTIONS_INGESTION_COMPLETE",
				total_fetched: rawList.length,
				actions_upserted: upsertedCount,
				actions_applied: appliedCount,
				source: sourceUsed,
				latency_ms: durationMs,
				status: "SUCCESS",
			});

			return {
				success: true,
				totalFetched: rawList.length,
				actionsUpserted: upsertedCount,
				actionsApplied: appliedCount,
				durationMs,
				source: sourceUsed,
			};
		} catch (err: any) {
			const durationMs = Date.now() - startTime;
			logger.error("[NseCorpActions] Automated corporate actions ingestion failed", {
				event: "NSE_CORP_ACTIONS_INGESTION_ERROR",
				error: err?.message,
				source: sourceUsed,
				latency_ms: durationMs,
			});

			return {
				success: false,
				totalFetched: rawList.length,
				actionsUpserted: 0,
				actionsApplied: 0,
				durationMs,
				source: sourceUsed,
				error: err?.message,
			};
		} finally {
			this.isIngesting = false;
		}
	}

	/**
	 * Starts the automated daily NSE corporate actions crawler.
	 * Schedules execution at 07:30 AM IST (cluster-locked across Cloud Run pods),
	 * plus a startup warm sweep when no lock contention is active.
	 */
	public startDailyScheduler(): void {
		if (this.timeoutHandle || this.intervalHandle) return;

		const runLocked = () => {
			void withDistributedLock("cron:nse-corp-actions-ingest", 3600, async () => {
				await this.ingestAndTriggerAdjustments();
			});
		};

		const delayMs = msUntilNextIstTime(7, 30);
		this.timeoutHandle = setTimeout(() => {
			this.timeoutHandle = null;
			runLocked();
			this.intervalHandle = setInterval(runLocked, 24 * 60 * 60 * 1000);
			this.intervalHandle.unref?.();
		}, delayMs);
		this.timeoutHandle.unref?.();

		logger.info("[NseCorpActions] Daily corporate actions crawler scheduled for 07:30 IST", {
			event: "NSE_CORP_ACTIONS_SCHEDULER_STARTED",
			nextRunInMinutes: Math.round(delayMs / 60000),
		});
	}

	/**
	 * Stops the crawler scheduler.
	 */
	public stopDailyScheduler(): void {
		if (this.timeoutHandle) {
			clearTimeout(this.timeoutHandle);
			this.timeoutHandle = null;
		}
		if (this.intervalHandle) {
			clearInterval(this.intervalHandle);
			this.intervalHandle = null;
		}
	}
}

export const nseCorporateActionsIngestionService = new NseCorporateActionsIngestionService();

