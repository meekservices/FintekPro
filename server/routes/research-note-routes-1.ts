// @ts-nocheck
/* eslint-disable no-console */
import { Router, Request, Response } from "express";
import { resolveCompany, searchExternal } from "../modules/research/resolver";
import { getFinancialData } from "../modules/research/dataService";
import {
	momentumSignal,
	priceLevels,
	weekRange52Position,
} from "../modules/research/technicalEngine";
import {
	valuationSummary,
	priceToTargetUpside,
} from "../modules/research/valuationEngine";
import { computeRating } from "../modules/research/recommendationEngine";
import {
	generatePPT,
	generatePDF,
	generateOnePager,
	ReportData,
} from "../modules/research/reportService";
import {
	computePriceTarget,
	computePEG,
} from "../modules/research/pricingEngine";
import {
	generateThesis,
	generateRisks,
	generateManagementNote,
} from "../modules/research/thesisEngine";
import {
	fetchShareholding,
	fetchPeersAndAverage,
} from "../modules/research/ownershipService";
import { generateCommentary } from "../modules/research/aiCommentaryService";
import { runUnlistedAnalytics } from "../modules/research/unlistedAnalyticsEngine";
import type { CredhiveFinancialStatement } from "../services/credhive-service";
import { credhiveService } from "../services/credhive-service";
import { db } from "../db";
import { sql, eq, desc } from "drizzle-orm";
import { unlistedCompanies, companyFinancials } from "@shared/schema";
import { objectStorageClient } from "../objectStorage";
import { buildUnlistedReportData } from "./research-note-routes-2";
import { isListedEntity } from "../utils/listed-entity-registry";
import { resolveCanonicalEquityIdentity } from "../services/instrument-lifecycle-manager";
import { unifiedInstrumentConsensusService } from "../services/unified-instrument-consensus-service";
import { telemetryBus } from "../services/engine-telemetry-bus";
import { faspAiGuardrailService } from "../services/fasp-ai-guardrail-service";
import { aiGovernanceEngine } from "../services/ai-governance";
import { centralMacroContextBus } from "../services/macro/central-macro-context-bus";
import { getInstitutionalTearSheet } from "../services/screener/institutional-tearsheet-service";
import { resolveReportBranding } from "../modules/research/brandingResolver";

const REPORT_BUCKET =
	process.env.PRIVATE_OBJECT_DIR?.split("/")[1] ||
	"replit-objstore-7b306d6a-5cfa-4282-bce0-65a5f8cd4c06";
const REPORT_PREFIX = ".private/research-reports/";

async function storeReportInObjectStorage(
	safeName: string,
	buffer: Buffer,
	label: string,
): Promise<string | null> {
	try {
		const key = `${REPORT_PREFIX}${safeName}_${Date.now()}.pdf`;
		const bucket = objectStorageClient.bucket(REPORT_BUCKET);
		const file = bucket.file(key);
		await file.save(buffer, {
			metadata: {
				contentType: "application/pdf",
				metadata: { label, generatedAt: new Date().toISOString() },
			},
		});
		return key;
	} catch (_) {
		return null;
	}
}

const router = Router();

router.get("/search", async (req: Request, res: Response) => {
	try {
		const q = ((req.query.q as string) || "").trim();
		if (!q || q.length < 2) return res.json([]);

		const pattern = `%${q.toUpperCase()}%`;

		// Run local DB queries + external search in parallel
		const [listedRows, unlistedRows, preIpoRows, externalResults] = await Promise.all([
			db.execute(sql`
        SELECT
          symbol,
          isin,
          company_name,
          sector,
          nse_code,
          bse_code,
          cin,
          'listed' AS type,
          NULL AS unlisted_id,
          'listed' AS listing_stage
        FROM listed_stocks
        WHERE is_active = true
          AND (
            UPPER(company_name) LIKE ${pattern}
            OR UPPER(symbol) LIKE ${pattern}
            OR UPPER(isin) LIKE ${pattern}
            OR UPPER(COALESCE(nse_code, '')) LIKE ${pattern}
            OR UPPER(COALESCE(cin, '')) LIKE ${pattern}
          )
        ORDER BY
          CASE WHEN UPPER(symbol) = ${q.toUpperCase()} THEN 0
               WHEN UPPER(symbol) LIKE ${q.toUpperCase() + "%"} THEN 1
               ELSE 2 END,
          company_name
        LIMIT 8
      `),
			db.execute(sql`
        SELECT
          COALESCE(cin, id) AS symbol,
          isin,
          name AS company_name,
          sector,
          NULL AS nse_code,
          NULL AS bse_code,
          cin,
          'unlisted' AS type,
          id AS unlisted_id,
          listing_stage
        FROM unlisted_companies
        WHERE (status = 'active' OR status = 'pre_ipo')
          AND (
            UPPER(name) LIKE ${pattern}
            OR UPPER(COALESCE(cin, '')) LIKE ${pattern}
            OR UPPER(COALESCE(isin, '')) LIKE ${pattern}
            OR UPPER(COALESCE(tags::text, '')) LIKE ${pattern}
          )
        ORDER BY
          CASE WHEN UPPER(COALESCE(cin,'')) = ${q.toUpperCase()} THEN 0
               WHEN UPPER(name) LIKE ${q.toUpperCase() + "%"} THEN 1
               ELSE 2 END,
          name
        LIMIT 7
      `),
			db.execute(sql`
        SELECT
          id AS symbol,
          NULL AS isin,
          company_name,
          sector,
          NULL AS nse_code,
          NULL AS bse_code,
          NULL AS cin,
          'unlisted' AS type,
          id AS unlisted_id,
          COALESCE(ipo_status, 'pre_ipo') AS listing_stage
        FROM pre_ipo_companies
        WHERE UPPER(company_name) LIKE ${pattern} OR UPPER(COALESCE(sector, '')) LIKE ${pattern}
        LIMIT 5
      `).catch(() => ({ rows: [] })),
			// External search runs in parallel — never blocks local results
			searchExternal(q).catch(() => [] as any[]),
		]);

		const listed = (listedRows.rows || listedRows) as any[];
		const unlisted = (unlistedRows.rows || unlistedRows) as any[];
		const preIpos = ((preIpoRows as any)?.rows || preIpoRows || []) as any[];
		const external = externalResults as any[];

		// Merge: local listed → local unlisted → preIpos → external, dedup by both symbol and company_name
		const seenSym = new Set<string>();
		const seenName = new Set<string>();
		const merged: any[] = [];

		for (const r of [...listed, ...unlisted, ...preIpos]) {
			const symKey = (r.symbol || "").toUpperCase();
			const nameKey = (r.company_name || "").toUpperCase();
			if (!seenSym.has(symKey) && !seenName.has(nameKey)) {
				seenSym.add(symKey);
				seenName.add(nameKey);
				merged.push(r);
			}
		}

		// Append external results only for symbols not already covered locally
		for (const r of external) {
			const symKey = (r.symbol || "").toUpperCase();
			const nameKey = (r.company_name || "").toUpperCase();
			if (!seenSym.has(symKey) && !seenName.has(nameKey)) {
				seenSym.add(symKey);
				seenName.add(nameKey);
				merged.push(r);
			}
		}

		// Intelligent ranking: exact symbol > exact name > acronym/parentheses > prefix > word match > substring
		const qUpper = q.toUpperCase();
		const scoreResult = (r: any): number => {
			const sym = (r.symbol || "").toUpperCase();
			const name = (r.company_name || "").toUpperCase();
			if (sym === qUpper) return 1000;
			if (name === qUpper) return 950;
			if (name.includes(`(${qUpper})`)) return 900; // e.g. "National Stock Exchange (NSE)"
			if (name.startsWith(qUpper + " ")) return 850;
			if (sym.startsWith(qUpper)) return 800;
			const words = name.split(/[\s,.-]+/);
			if (words.includes(qUpper)) return 750;
			if (name.includes(qUpper)) return 400;
			return 100;
		};

		merged.sort((a, b) => scoreResult(b) - scoreResult(a));

		res.json(merged.slice(0, 15));
	} catch (err: any) {
		res.status(500).json({ error: err.message });
	}
});

interface CompanyInfo {
	symbol: string;
	name: string;
	exchange: string;
	isin?: string;
	sector?: string | null;
	industry?: string | null;
	broadSector?: string | null;
}

async function resolveFromDB(input: string): Promise<CompanyInfo | null> {
	const upper = input.toUpperCase().trim();
	const rows = await db.execute(sql`
    SELECT symbol, company_name, isin, sector, industry, broad_sector, nse_code, bse_code
    FROM listed_stocks
    WHERE is_active = true
      AND (UPPER(isin) = ${upper} OR UPPER(symbol) = ${upper})
    LIMIT 1
  `);
	const r = (rows.rows || rows)[0] as any;
	if (!r) return null;
	// BSE-only stocks have no nse_code but have a bse_code
	const isBseOnly = !r.nse_code && !!r.bse_code;
	const exchange = isBseOnly ? "BSE" : "NSE";
	const suffix = isBseOnly ? ".BO" : ".NS";
	return {
		symbol: r.symbol + suffix,
		name: r.company_name,
		exchange,
		isin: r.isin,
		sector: r.sector ?? null,
		industry: r.industry ?? null,
		broadSector: r.broad_sector ?? null,
	};
}

/**
 * Enriches listed_stocks with all fields available from a live research session.
 * Works for BOTH externally-resolved (new symbols) AND existing DB rows (stale data).
 * Fire-and-forget — never throws.
 *
 * @param opts - Symbol metadata and live financial data from the research engine
 */
async function persistResearchData(opts: {
	symbol: string;
	name: string;
	exchange: string;
	sector: string | null;
	industry: string | null;
	isin: string | null;
	price: number | null;
	marketCap: number | null;
	pe: number | null;
	dividendYield: number | null;
	resolvedExternally: boolean;
}): Promise<void> {
	try {
		const isBse = opts.exchange?.toUpperCase() === "BSE";
		await db.execute(sql`
      INSERT INTO listed_stocks (
        symbol, company_name, sector, industry,
        nse_code, bse_code, isin,
        current_price, previous_close,
        market_cap_value, pe_ratio, dividend_yield,
        is_active, data_source, last_updated, created_at
      ) VALUES (
        ${opts.symbol},
        ${opts.name},
        ${opts.sector},
        ${opts.industry},
        ${isBse ? null : "EQ"},
        ${isBse ? opts.symbol : null},
        ${opts.isin},
        ${opts.price},
        ${opts.price},
        ${opts.marketCap},
        ${opts.pe},
        ${opts.dividendYield},
        true,
        'auto_discovered',
        NOW(),
        NOW()
      )
      ON CONFLICT (symbol) DO UPDATE SET
        company_name      = EXCLUDED.company_name,
        sector            = COALESCE(listed_stocks.sector,            EXCLUDED.sector),
        industry          = COALESCE(listed_stocks.industry,          EXCLUDED.industry),
        isin              = COALESCE(listed_stocks.isin,              EXCLUDED.isin),
        current_price     = COALESCE(EXCLUDED.current_price,          listed_stocks.current_price),
        market_cap_value  = COALESCE(EXCLUDED.market_cap_value,       listed_stocks.market_cap_value),
        pe_ratio          = COALESCE(EXCLUDED.pe_ratio,               listed_stocks.pe_ratio),
        dividend_yield    = COALESCE(EXCLUDED.dividend_yield,         listed_stocks.dividend_yield),
        data_source       = CASE
                              WHEN listed_stocks.data_source = 'auto_discovered' THEN 'auto_discovered'
                              ELSE listed_stocks.data_source
                            END,
        last_updated      = NOW()
    `);
		console.log(
			`[ResearchNote] Persisted ${opts.resolvedExternally ? "new" : "enriched"} listing: ${opts.symbol} (${opts.name})`,
		);
	} catch (e: any) {
		console.warn(
			`[ResearchNote] persistResearchData skipped for ${opts.symbol}:`,
			e?.message?.slice(0, 80),
		);
	}
}

/**
 * Upserts live fundamentals into financial_instruments_cache.
 * Ensures screener, dividend-yield compute, and other consumers always have
 * fresh data for stocks researched via the Research Note tool.
 * Fire-and-forget — never throws.
 */
async function upsertInstrumentCache(opts: {
	symbol: string;
	name: string;
	exchange: string;
	sector: string | null;
	isin: string | null;
	price: number | null;
	previousClose: number | null;
	marketCap: number | null;
	pe: number | null;
	dividendYield: number | null;
	returns1M: number | null;
	returns3M: number | null;
	returns6M: number | null;
	returns1Y: number | null;
}): Promise<void> {
	try {
		await db.execute(sql`
      INSERT INTO financial_instruments_cache (
        id, instrument_type, symbol, isin, name,
        exchange, currency, country,
        current_price, previous_close,
        market_cap, pe_ratio, dividend_yield,
        return_1m, return_3m, return_6m, return_1y,
        fetched_at, updated_at, created_at
      ) VALUES (
        gen_random_uuid(),
        'EQUITY',
        ${opts.symbol},
        ${opts.isin},
        ${opts.name},
        ${opts.exchange ?? 'NSE'},
        'INR', 'IN',
        ${opts.price},
        ${opts.previousClose},
        ${opts.marketCap},
        ${opts.pe},
        ${opts.dividendYield},
        ${opts.returns1M},
        ${opts.returns3M},
        ${opts.returns6M},
        ${opts.returns1Y},
        NOW(), NOW(), NOW()
      )
      ON CONFLICT (instrument_type, symbol, exchange)
      DO UPDATE SET
        name           = EXCLUDED.name,
        isin           = COALESCE(EXCLUDED.isin,           financial_instruments_cache.isin),
        current_price  = COALESCE(EXCLUDED.current_price,  financial_instruments_cache.current_price),
        previous_close = COALESCE(EXCLUDED.previous_close, financial_instruments_cache.previous_close),
        market_cap     = COALESCE(EXCLUDED.market_cap,     financial_instruments_cache.market_cap),
        pe_ratio       = COALESCE(EXCLUDED.pe_ratio,       financial_instruments_cache.pe_ratio),
        dividend_yield = COALESCE(EXCLUDED.dividend_yield, financial_instruments_cache.dividend_yield),
        return_1m      = COALESCE(EXCLUDED.return_1m,      financial_instruments_cache.return_1m),
        return_3m      = COALESCE(EXCLUDED.return_3m,      financial_instruments_cache.return_3m),
        return_6m      = COALESCE(EXCLUDED.return_6m,      financial_instruments_cache.return_6m),
        return_1y      = COALESCE(EXCLUDED.return_1y,      financial_instruments_cache.return_1y),
        fetched_at     = NOW(),
        updated_at     = NOW()
    `);
		console.log(`[ResearchNote] upsertInstrumentCache: ${opts.symbol}`);
	} catch (e: any) {
		console.warn(
			`[ResearchNote] upsertInstrumentCache skipped for ${opts.symbol}:`,
			e?.message?.slice(0, 80),
		);
	}
}

export async function buildReportData(
	rawSymbol: string,
): Promise<ReportData & { dataQuality: any }> {
	const t0 = Date.now();
	const canonicalIdentity = resolveCanonicalEquityIdentity({ symbol: rawSymbol });
	const symbol = canonicalIdentity?.symbol || rawSymbol;
	const dbResult = await resolveFromDB(symbol);
	const resolvedExternally = !dbResult;
	const company = dbResult ?? (await resolveCompany(symbol));

	const nseSymbol = (company as CompanyInfo).symbol ?? symbol;
	const sector = (company as CompanyInfo).sector ?? null;
	const industry = (company as CompanyInfo).industry ?? null;
	const broadSector = (company as CompanyInfo).broadSector ?? null;
	const cleanSym = nseSymbol.replace(/\.(NS|BO)$/i, "").toUpperCase();

	// Step 1: Fetch financial data first (needed for live sector average computation)
	const financialsResult = await getFinancialData(nseSymbol).catch((e: any) => {
		throw e;
	});
	const financials = financialsResult;
	const fundamentalsSource = (financialsResult as any)._fundamentalsSource ?? {
		source: "UNKNOWN",
		scrapedAt: null,
		ageHours: null,
	};

	// Step 1b: Resolve sector via Yahoo Finance quoteSummary when DB has no sector
	// assetProfile module reliably returns sector+industry for NSE/BSE stocks
	let effectiveSector: string | null = sector;
	if (!effectiveSector) {
		try {
			const yahooSym = nseSymbol.includes(".") ? nseSymbol : `${nseSymbol}.NS`;
			const profileUrl = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${yahooSym}?modules=assetProfile`;
			const profileRes = await fetch(profileUrl, {
				headers: { "User-Agent": "Mozilla/5.0" },
				signal: AbortSignal.timeout(6000),
			});
			if (profileRes.ok) {
				const profileJson = (await profileRes.json()) as any;
				const profile =
					profileJson?.quoteSummary?.result?.[0]?.assetProfile;
				const yahoSector: string | null =
					profile?.sector ?? profile?.industry ?? null;
				if (yahoSector) {
					effectiveSector = yahoSector;
					// Persist sector back to DB for future fast lookups
					db.execute(sql`
						UPDATE listed_stocks
						SET sector = ${yahoSector}, last_updated = NOW()
						WHERE UPPER(symbol) = ${cleanSym} AND (sector IS NULL OR sector = '')
					`).catch(() => {});
				}
			}
		} catch {
			// non-critical — proceed with null sector
		}
	}

	// ── Post-research persistence: runs for ALL symbols (new + existing) ──────
	// Fires after financials are available so we always persist live data.
	// Both calls are fire-and-forget — never block the response.
	if (financials.price !== null) {
		const isin = (company as CompanyInfo).isin ?? null;
		persistResearchData({
			symbol: cleanSym,
			name: company.name,
			exchange: company.exchange ?? "NSE",
			sector: effectiveSector,
			industry: industry ?? null,
			isin,
			price: financials.price,
			marketCap: financials.marketCap ?? null,
			pe: financials.pe ?? null,
			dividendYield: financials.dividendYield ?? null,
			resolvedExternally,
		}).catch(() => {});
		upsertInstrumentCache({
			symbol: cleanSym,
			name: company.name,
			exchange: company.exchange ?? "NSE",
			sector: effectiveSector,
			isin,
			price: financials.price,
			previousClose: financials.previousClose ?? null,
			marketCap: financials.marketCap ?? null,
			pe: financials.pe ?? null,
			dividendYield: financials.dividendYield ?? null,
			returns1M: financials.returns1M ?? null,
			returns3M: financials.returns3M ?? null,
			returns6M: financials.returns6M ?? null,
			returns1Y: financials.returns1Y ?? null,
		}).catch(() => {});
	}

	// Step 2: Fetch peers (with live sector average), shareholding and commentary in parallel
	// Pass target stock's own ROE/PE/PB so sector average includes it
	const [peersAndAvgResult, shareholdingResult, tearSheetResult] = await Promise.allSettled([
		fetchPeersAndAverage(
			effectiveSector,
			nseSymbol,
			financials.roe,
			financials.pe,
			(financials as any).pbRatio ?? null,
		),
		fetchShareholding(nseSymbol),
		Promise.race([
			getInstitutionalTearSheet(cleanSym),
			new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
		]),
	]);

	const peersAndAvg =
		peersAndAvgResult.status === "fulfilled"
			? peersAndAvgResult.value
			: { peers: [], sectorAvg: null };
	const peers = peersAndAvg.peers;
	const sectorAvg = peersAndAvg.sectorAvg;
	const shareholding =
		shareholdingResult.status === "fulfilled" ? shareholdingResult.value : null;
	const tearSheet =
		tearSheetResult.status === "fulfilled" ? tearSheetResult.value : null;

	// AI commentary (non-blocking)
	let commentary = null;
	try {
		commentary = await generateCommentary(
			company.name,
			sector,
			industry,
			financials,
		);
	} catch {}

	const momentum = momentumSignal(
		financials.price,
		financials.fiftyTwoWeekHigh,
		financials.fiftyTwoWeekLow,
	);
	const upside = priceToTargetUpside(
		financials.price,
		financials.targetMeanPrice,
	);
	const rating = computeRating({
		pe: financials.pe,
		roe: financials.roe,
		debtToEquity: financials.debtToEquity,
		revenueGrowth: financials.revenueGrowth,
		earningsGrowth: financials.earningsGrowth,
		momentumScore: momentum,
		upsidePotential: upside,
	});
	if (tearSheet?.unifiedSignal) {
		rating.score = tearSheet.unifiedSignal.unifiedScore;
		rating.rating = tearSheet.rating.rating;
	}

	// Cross-Engine Sync: Register Research rating in UICS (ASQB Quarantine) & enforce governance/guardrails
	const macroCtx = centralMacroContextBus.getSynchronousSnapshot();
	const sharedRegime = telemetryBus.getLatestRegime();
	const consensusEval = await unifiedInstrumentConsensusService
		.evaluateConsensus({
			symbol: cleanSym,
			isin: (company as any)?.isin || canonicalIdentity?.isin || undefined,
			instrumentName: company.name,
			signals: {
				research: {
					rating: rating.rating,
					score: rating.score,
					rationale: rating.rationale,
					updatedAt: new Date().toISOString(),
				},
			},
		})
		.catch(() => null);

	if (consensusEval && !consensusEval.isBuyAllowed && (rating.rating === "BUY" || rating.rating === "STRONG BUY")) {
		rating.rating = "HOLD";
		rating.rationale = `${rating.rationale} [UICS ASQB Quarantine: ${consensusEval.quarantineReason || "Cross-desk divergence capped at HOLD"}]`;
	}

	const auditedRationale = faspAiGuardrailService.auditOutbound(rating.rationale, {
		userId: "research-desk",
		riskProfile: "medium",
		factorsConsidered: ["Fundamentals", "Valuation", "Momentum", macroCtx.macroRegime],
		confidenceScore: rating.score,
		modelVersion: "research-note-v2.0",
	});
	rating.rationale = auditedRationale.scrubbedText;

	const govDecision = await aiGovernanceEngine.validateAndResolve({
		user_id: "research-desk",
		query: `Research Note rating for ${cleanSym}`,
		ai_output: {
			recommendation: `${rating.rating}: ${rating.rationale}`,
			confidence_score: Math.min(1, Math.max(0, rating.score / 100)),
			factors_considered: ["Fundamentals", "Valuation", "Momentum", macroCtx.macroRegime],
			model_version: "research-note-v2.0",
		},
		user_profile: { risk_profile: "medium", investment_horizon: "long" },
	});
	if (govDecision.decision === "BLOCK" && (rating.rating === "BUY" || rating.rating === "STRONG BUY")) {
		rating.rating = "HOLD";
	}

	const levels = financials.price
		? priceLevels(financials.price)
		: {
				support: 0,
				resistance: 0,
				stopLoss: 0,
				target1: 0,
				target2: 0,
			};

	const rangePos = weekRange52Position(
		financials.price,
		financials.fiftyTwoWeekLow,
		financials.fiftyTwoWeekHigh,
	);

	const valSummary = valuationSummary(
		financials.pe,
		financials.roe,
		financials.debtToEquity,
		financials.revenueGrowth,
		(financials as any).pbRatio ?? null,
	);

	const priceTarget = computePriceTarget(financials);
	const peg = computePEG(financials.pe, financials.earningsGrowth);
	const thesis = generateThesis(financials, rating.rating, priceTarget);
	const risks = generateRisks(financials);
	const managementNote = generateManagementNote(
		company.name,
		shareholding?.promoterChange ?? null,
		shareholding?.pledgedPct ?? null,
	);

	// Marquee Brokerage Views & Quoting Reference
	let marqueeBrokerageViews: any = null;
	try {
		const { marqueeBrokerageService } = await import("../services/screener/marquee-brokerage-service");
		marqueeBrokerageViews = await marqueeBrokerageService.getMarqueeReference(nseSymbol, financials.currentPrice);
		if (marqueeBrokerageViews?.quotingSummary) {
			thesis.push(`Institutional Consensus: ${marqueeBrokerageViews.quotingSummary}`);
		}
	} catch {
		// Non-blocking fallback
	}

	// Data quality metadata for audit trail
	const dataQuality = {
		price: {
			source: "NSE_LIVE",
			fetchedAt: new Date().toISOString(),
		},
		fundamentals: {
			source: fundamentalsSource.source,
			scrapedAt: fundamentalsSource.scrapedAt,
			ageHours: fundamentalsSource.ageHours,
		},
		peers: {
			source: peers.length > 0 ? "SCREENER_LIVE" : "DB_ONLY",
			enrichedAt: new Date().toISOString(),
			count: peers.length,
		},
		shareholding: {
			source: shareholding ? "NSE_LIVE" : "UNAVAILABLE",
		},
		sectorAvg: {
			source: "LIVE_COMPUTED",
			stockCount: sectorAvg?.stockCount ?? 0,
		},
	};

	// Extract historical data from screener result (stored on the financials source object)
	const screenerData = (financialsResult as any)._screenerData ?? null;

	telemetryBus.report({
		engineId: "research-metrics-engine",
		engineName: "Research Note & Valuation Engine",
		category: "Alpha Generation",
		reportedAt: new Date().toISOString(),
		latencyMs: Date.now() - t0,
		qualityScore: financials.price ? 95 : 65,
		itemsProcessed: 1,
		errorCount: 0,
		meta: {
			symbol: cleanSym,
			rating: rating.rating,
			score: rating.score,
			uicsBuyAllowed: consensusEval?.isBuyAllowed ?? true,
			sharedRegime,
			macroRegime: macroCtx.macroRegime,
			governanceDecision: govDecision.decision,
		},
	});

	return {
		symbol: nseSymbol,
		companyName: company.name,
		exchange: company.exchange,
		sector: effectiveSector,
		industry,
		broadSector,
		financials,
		rating,
		levels,
		weekRange52Position: rangePos,
		valuationSummary: valSummary,
		generatedAt: new Date().toLocaleDateString("en-IN", {
			day: "2-digit",
			month: "long",
			year: "numeric",
		}),
		priceTarget: priceTarget.blended ? priceTarget : null,
		peg,
		thesis,
		risks,
		shareholding,
		peers,
		sectorAvg,
		commentary,
		managementNote,
		dataQuality,
		companyDescription: screenerData?.companyDescription ?? null,
		plHistory: screenerData?.plHistory ?? null,
		bsHistory: screenerData?.bsHistory ?? null,
		cfHistory: screenerData?.cfHistory ?? null,
		ratiosHistory: screenerData?.ratiosHistory ?? null,
		quarterlyHistory: screenerData?.quarterlyHistory ?? null,
		salesCagr3Y: screenerData?.salesCagr3Y ?? null,
		salesCagr5Y: screenerData?.salesCagr5Y ?? null,
		profitCagr3Y: screenerData?.profitCagr3Y ?? null,
		profitCagr5Y: screenerData?.profitCagr5Y ?? null,
		marqueeBrokerageViews,
		institutionalPack: tearSheet
			? {
					unifiedScore: tearSheet.unifiedSignal.unifiedScore,
					valuationSignal: tearSheet.unifiedSignal.valuationSignal,
					confidenceScore: tearSheet.advisoryGovernance.confidence_score,
					forensics: {
						piotroskiScore: tearSheet.forensics.piotroskiScore,
						altmanZScore: tearSheet.forensics.altmanZScore,
						beneishMScore: tearSheet.forensics.beneishMScore,
						cashFlowConversionRatio: tearSheet.forensics.cashFlowConversionRatio,
						cfoToEbitda: tearSheet.forensics.cfoToEbitda,
						evaSpread: tearSheet.forensics.evaSpread,
					},
					valuationCone3Y: tearSheet.valuationCone?.pe3Y
						? {
								currentMultiple: tearSheet.valuationCone.pe3Y.currentMultiple,
								median: tearSheet.valuationCone.pe3Y.median,
								valuationStatus: tearSheet.valuationCone.pe3Y.valuationStatus,
								percentileRank: tearSheet.valuationCone.pe3Y.percentileRank,
							}
						: null,
					institutionalFlow: {
						score: tearSheet.institutionalFlow.institutionalSentimentScore,
						classification: tearSheet.institutionalFlow.classification,
						netBlockFlowCr: tearSheet.institutionalFlow.blockDealSummary.netBlockFlowCr,
					},
				}
			: undefined,
		keyPoints: {
			pros: screenerData?.pros ?? [],
			cons: screenerData?.cons ?? [],
		},
	};
}

router.post("/preview", async (req: Request, res: Response) => {
	try {
		const { symbol } = req.body;
		if (!symbol?.trim())
			return res.status(400).json({ error: "Symbol is required" });

		const upperSym = symbol.trim().toUpperCase();
		const isCinPattern = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/i.test(upperSym);

		// Check if entity is known to have graduated to live exchange listing (e.g. NSE listed on BSE on 24 Sep 2026)
		const isGraduatedToListed = isListedEntity({ name: upperSym, cin: req.body.cin || upperSym });

		const isExplicitUnlisted = Boolean(
			req.body.isUnlisted ||
			req.body.cin ||
			isCinPattern ||
			upperSym.startsWith("PRE-") ||
			upperSym.startsWith("UNLISTED-")
		);

		if (isExplicitUnlisted && !isGraduatedToListed) {
			const targetCin = req.body.cin || (upperSym === "PRE-NSE-01" ? "U67120MH1992PLC069769" : upperSym);
			const unlistedData = await buildUnlistedReportData(targetCin);
			return res.json(unlistedData);
		}

		if (!isGraduatedToListed) {
			// Check if symbol belongs to an unlisted company in DB before attempting external listed lookup
			const unlistedCheck = await db.execute(sql`
				SELECT cin, id, name, isin FROM unlisted_companies
				WHERE UPPER(cin) = ${upperSym} OR UPPER(id) = ${upperSym} OR UPPER(name) = ${upperSym}
				LIMIT 1
			`).catch(() => null);
			const unlistedRow = unlistedCheck ? ((unlistedCheck.rows || unlistedCheck) as any[])[0] : null;
			if (unlistedRow && !isListedEntity({ name: unlistedRow.name, isin: unlistedRow.isin, cin: unlistedRow.cin })) {
				const unlistedData = await buildUnlistedReportData(unlistedRow.cin || unlistedRow.id);
				return res.json(unlistedData);
			}
		}

		// Hard 55-second timeout — Cloud Run's load balancer cuts connections at 60s
		// and returns a raw 502. By timing out at 55s we return a clean 504 JSON
		// instead, which the frontend can handle gracefully.
		const timeoutMs = 55_000;
		const timeoutPromise = new Promise<never>((_, reject) =>
			setTimeout(
				() => reject(Object.assign(new Error("REPORT_TIMEOUT"), { isTimeout: true })),
				timeoutMs,
			),
		);

		const data = await Promise.race([buildReportData(symbol.trim()), timeoutPromise]);

		res.json({
			symbol: data.symbol,
			companyName: data.companyName,
			exchange: data.exchange,
			sector: data.sector,
			industry: data.industry,
			financials: data.financials,
			rating: data.rating,
			levels: data.levels,
			weekRange52Position: data.weekRange52Position,
			valuationSummary: data.valuationSummary,
			generatedAt: data.generatedAt,
			priceTarget: data.priceTarget,
			peg: data.peg,
			thesis: data.thesis,
			risks: data.risks,
			shareholding: data.shareholding,
			peers: data.peers,
			sectorAvg: data.sectorAvg,
			commentary: data.commentary,
			managementNote: data.managementNote,
			dataQuality: data.dataQuality,
			companyDescription: data.companyDescription,
			plHistory: data.plHistory,
			bsHistory: data.bsHistory,
			cfHistory: data.cfHistory,
			ratiosHistory: data.ratiosHistory,
			quarterlyHistory: data.quarterlyHistory,
			salesCagr3Y: data.salesCagr3Y,
			salesCagr5Y: data.salesCagr5Y,
			profitCagr3Y: data.profitCagr3Y,
			profitCagr5Y: data.profitCagr5Y,
			marqueeBrokerageViews: data.marqueeBrokerageViews,
			institutionalPack: data.institutionalPack,
			keyPoints: (data as any).keyPoints ?? { pros: [], cons: [] },
		});
	} catch (err: any) {
		// Timeout: return 504 so frontend shows "generating, please retry" instead of blank
		if (err?.isTimeout) {
   // eslint-disable-next-line no-console
			console.warn(`[ResearchNote] /preview timed out after 55s for ${req.body?.symbol}`);
			return res.status(504).json({
				success: false,
				error: "REPORT_TIMEOUT",
				message:
					"Report data is taking longer than expected. Please try again in a moment.",
				retryable: true,
				retryAfter: 10,
			});
		}

		// Detect when all AI providers are exhausted (rate-limited) — return 503
		// with a retryAfter hint so the client can show a friendly "try again" message
		// instead of a cryptic 500 error.
		const isProviderExhaustion =
			err?.message?.includes("All providers failed") ||
			err?.message?.toLowerCase().includes("rate limit") ||
			err?.message?.includes("429") ||
			err?.message?.toLowerCase().includes("quota");

		if (isProviderExhaustion) {
   // eslint-disable-next-line no-console
			console.warn(
				`[ResearchNote] AI provider exhaustion on /preview — returning 503 retryAfter`,
			);
			return res.status(503).json({
				success: false,
				error: "AI_PROVIDERS_BUSY",
				message:
					"All AI inference providers are currently rate-limited. Please retry in a few minutes.",
				retryable: true,
				retryAfter: 120, // seconds
				meta: {
					timestamp: new Date().toISOString(),
					version: "1.0",
				},
			});
		}

		res
			.status(500)
			.json({ error: err.message || "Failed to generate research data" });
	}
});

router.post("/generate/ppt", async (req: Request, res: Response) => {
	try {
		const { symbol } = req.body;
		if (!symbol?.trim())
			return res.status(400).json({ error: "Symbol is required" });
		const [data, branding] = await Promise.all([
			buildReportData(symbol.trim()),
			resolveReportBranding(req),
		]);
		if (branding) data.branding = branding;
		const buffer = await generatePPT(data);
		const safeName = data.companyName.replace(/[^a-zA-Z0-9]/g, "_");
		res.setHeader(
			"Content-Type",
			"application/vnd.openxmlformats-officedocument.presentationml.presentation",
		);
		res.setHeader(
			"Content-Disposition",
			`attachment; filename="${safeName}_Research.pptx"`,
		);
		res.send(buffer);
	} catch (err: any) {
		res.status(500).json({ error: err.message || "Failed to generate PPT" });
	}
});

router.post("/generate/pdf", async (req: Request, res: Response) => {
	try {
		const { symbol } = req.body;
		if (!symbol?.trim())
			return res.status(400).json({ error: "Symbol is required" });
		const [data, branding] = await Promise.all([
			buildReportData(symbol.trim()),
			resolveReportBranding(req),
		]);
		if (branding) data.branding = branding;
		const buffer = await generatePDF(data);
		const safeName = data.companyName.replace(/[^a-zA-Z0-9]/g, "_");
		storeReportInObjectStorage(
			safeName,
			buffer,
			`${data.companyName} Research Report`,
		);
		res.setHeader("Content-Type", "application/pdf");
		res.setHeader(
			"Content-Disposition",
			`attachment; filename="${safeName}_Report.pdf"`,
		);
		res.send(buffer);
	} catch (err: any) {
		res.status(500).json({ error: err.message || "Failed to generate PDF" });
	}
});

router.get("/stored", async (_req: Request, res: Response) => {
	try {
		const bucket = objectStorageClient.bucket(REPORT_BUCKET);
		const [files] = await bucket.getFiles({
			prefix: REPORT_PREFIX,
			maxResults: 50,
		});
		const reports = await Promise.all(
			files
				.filter((f) => f.name.endsWith(".pdf"))
				.sort((a, b) =>
					(b.metadata.updated || "").localeCompare(a.metadata.updated || ""),
				)
				.slice(0, 30)
				.map(async (f) => {
					const meta = f.metadata?.metadata as
						| Record<string, string>
						| undefined;
					const namePart = f.name
						.replace(REPORT_PREFIX, "")
						.replace(/\.pdf$/, "");
					const [cleanName] = namePart.split("_").slice(0, -1);
					return {
						key: f.name,
						label: meta?.label || cleanName || namePart,
						generatedAt: meta?.generatedAt || f.metadata.updated || null,
						sizeKb: f.metadata.size
							? Math.round(Number(f.metadata.size) / 1024)
							: null,
					};
				}),
		);
		res.json(reports);
	} catch (err: any) {
		res
			.status(500)
			.json({ error: err.message || "Failed to list stored reports" });
	}
});

router.get("/stored/download", async (req: Request, res: Response) => {
	try {
		const key = req.query.key as string;
		if (!key || !key.startsWith(REPORT_PREFIX))
			return res.status(400).json({ error: "Invalid key" });
		const bucket = objectStorageClient.bucket(REPORT_BUCKET);
		const file = bucket.file(key);
		const [exists] = await file.exists();
		if (!exists) return res.status(404).json({ error: "Report not found" });
		const [contents] = await file.download();
		const fileName = key.split("/").pop() || "report.pdf";
		res.setHeader("Content-Type", "application/pdf");
		res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
		res.send(contents);
	} catch (err: any) {
		res.status(500).json({ error: err.message || "Failed to download report" });
	}
});

export default router;
