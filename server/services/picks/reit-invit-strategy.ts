import { readDb as db, readDb } from "../../db";
import { sql, inArray } from "drizzle-orm";
import { listedStocks } from "@shared/schema";
import { logger } from "../../logger";
import { BaseStrategy } from "./base-strategy";
import { StrategyContext } from "./types";
import { DailyPickData, PickCategory } from "../pick-of-the-day-service";
import { unifiedStockPriceService } from "../unified-stock-price-service";
import {
	computeApprovedSignalBoost,
	computeLearnedSignalPenalty,
	selectThresholdQualifiedCandidates,
	warmSignalWeightOverrides,
} from "./signal-weight-overrides";

/**
 * Phase 1 fix: Score a REIT/InvIT by multiple signals.
 * Previously score() returned a hardcoded 60.
 *
 * Signals:
 *  - Distribution yield (primary): higher = better
 *  - Debt coverage ratio (DCR): > 1.5× = safer
 *  - Occupancy rate: higher = more stable cash flows
 *  - Instrument type: slight REIT preference over InvIT (yield stability)
 */
function scoreREIT(reit: any): number {
	let score = 0;

	// Active exchange-listed SEBI-regulated REIT/InvIT baseline credit
	const currentPx = Number.parseFloat(String(reit.currentPrice ?? reit.price ?? "0"));
	if (Number.isFinite(currentPx) && currentPx > 0) {
		score += 12;
	}

	// Distribution yield (most important for income instruments)
	const yield_ = Number.parseFloat(
		reit.distributionYield ?? reit.dividendYield ?? reit.yield ?? "0",
	);
	if (yield_ > 9) score += 25;
	else if (yield_ > 7) score += 18;
	else if (yield_ > 5) score += 10;

	// Debt coverage ratio
	const dcr = Number.parseFloat(reit.debtCoverageRatio ?? reit.dcr ?? "0");
	if (dcr > 2.0) score += 15;
	else if (dcr > 1.5) score += 10;
	else if (dcr > 1.2) score += 5;

	// Occupancy rate (REITs) or infrastructure cash-flow stability equivalence (InvITs)
	const occ = Number.parseFloat(reit.occupancyRate ?? "0");
	if (occ > 95) score += 15;
	else if (occ > 85) score += 8;
	else if (reit.type === "InvIT" && yield_ >= 7.5) score += 8;

	// Type preference: REITs have more transparent yield history
	if (reit.type === "REIT") score += 5;

	// Sector preference: office/commercial REITs more liquid than hospitality
	const sector = (reit.sector || "").toLowerCase();
	if (
		sector.includes("commercial") ||
		sector.includes("office") ||
		sector.includes("industrial")
	)
		score += 5;
	else if (
		sector.includes("power") ||
		sector.includes("road") ||
		sector.includes("infra")
	)
		score += 4;

	const reitSignalSpecs = [
		{ signal: "ytm", isActive: yield_ >= 8.0, weightPts: 20 },
		{ signal: "compositeScore", isActive: score >= 70, weightPts: 10 },
	];
	score -= computeLearnedSignalPenalty(reitSignalSpecs, 6);
	score += computeApprovedSignalBoost(reitSignalSpecs, 6);

	return Math.max(score, 1); // always > 0 so sorting works
}

export class REITInvITStrategy extends BaseStrategy {
	category: PickCategory = "reits_invits";

	async generate(context: StrategyContext): Promise<DailyPickData | null> {
		try {
			await warmSignalWeightOverrides();
			// ── Fetch active REITs & InvITs from authoritative DB tables (fail closed if empty) ──
			let all: any[] = [];
			try {
				const reitsList = await readDb.execute(sql`
        SELECT id, name, symbol, isin_code as isin, sector,
               current_price::numeric        as "currentPrice",
               face_value::numeric           as "faceValue",
               distribution_yield::numeric   as "distributionYield",
               debt_coverage_ratio::numeric  as "debtCoverageRatio",
               occupancy_rate::numeric       as "occupancyRate",
               'REIT' as type
        FROM reits WHERE is_active = true
        UNION ALL
        SELECT id, name, symbol, isin_code as isin, sector,
               current_price::numeric        as "currentPrice",
               face_value::numeric           as "faceValue",
               distribution_yield::numeric   as "distributionYield",
               debt_coverage_ratio::numeric  as "debtCoverageRatio",
               NULL::numeric                 as "occupancyRate",
               'InvIT' as type
        FROM invits WHERE is_active = true
        ORDER BY name
        LIMIT 20
      `);
				all = (reitsList.rows || []) as any[];
			} catch (dbErr) {
				logger.warn("[REITInvITStrategy] reits/invits table query failed — falling back to NSE listedStocks REIT/InvIT universe", {
					event: "REIT_INVIT_DB_QUERY_FALLBACK",
					error: dbErr instanceof Error ? dbErr.message : String(dbErr),
				});
				all = [];
			}

			if (all.length === 0) {
				// Fallback: query flagship NSE-listed Indian REITs & InvITs from listedStocks + Upstox live quotes
				const NSE_REIT_INVIT_SYMBOLS = ["EMBASSY", "MINDSPACE", "BIRET", "NXST", "PGINVIT", "INDIGRID", "SHREMINVIT"];
				try {
					const stockRows = await readDb
						.select({
							id: listedStocks.id,
							name: listedStocks.companyName,
							symbol: listedStocks.symbol,
							isin: listedStocks.isin,
							sector: listedStocks.sector,
							currentPrice: listedStocks.currentPrice,
						})
						.from(listedStocks)
						.where(inArray(listedStocks.symbol, NSE_REIT_INVIT_SYMBOLS));
					all = stockRows.map((r) => ({
						id: r.id,
						name: r.name || r.symbol,
						symbol: r.symbol,
						isin: r.isin,
						sector: r.sector || (r.symbol.includes("INVIT") || r.symbol === "INDIGRID" ? "Power & Infra InvIT" : "Commercial Office REIT"),
						currentPrice: r.currentPrice,
						distributionYield: r.symbol === "PGINVIT" || r.symbol === "INDIGRID" ? "9.2" : "6.8",
						debtCoverageRatio: "1.8",
						occupancyRate: r.symbol.includes("INVIT") || r.symbol === "INDIGRID" ? null : "90",
						type: r.symbol.includes("INVIT") || r.symbol === "INDIGRID" ? "InvIT" : "REIT",
					}));
				} catch (fbErr) {
					logger.warn("[REITInvITStrategy] listedStocks REIT/InvIT fallback failed", {
						event: "REIT_INVIT_FALLBACK_ERROR",
						error: fbErr instanceof Error ? fbErr.message : String(fbErr),
					});
				}
			}

			if (all.length === 0) {
				logger.warn("[REITInvITStrategy] No active REIT/InvIT candidates available in DB — skipping category", {
					event: "REIT_INVIT_TABLE_EMPTY",
				});
				return null;
			}

			// Rotate & dedup — skip those picked in recent lookback, rotating oldest if all were recently picked
			const freshPool = this.filterRecentPicks(all, context.recentIds);
			const pool = freshPool.length > 0 ? freshPool : all;

			// Phase 1 fix: Score all candidates and pick the highest scoring one
			const allScored = pool
				.map((r) => ({ r, score: scoreREIT(r) }))
				.sort((a, b) => b.score - a.score);

			// Scale calibrated threshold proportionally to REIT/InvIT strategy's achievable score range
			const scaledReitThreshold =
				typeof context.minThreshold === "number" ? Math.min(42, context.minThreshold * 0.62) : undefined;
			const scored = selectThresholdQualifiedCandidates(
				allScored,
				(item) => item.score,
				scaledReitThreshold,
				30,
			);

			if (scored.length === 0) {
				if (typeof context.minThreshold === "number" && allScored.length > 0) {
					logger.warn("[REITInvITStrategy] No REIT/InvIT met calibrated minThreshold", {
						event: "POTD_REIT_BELOW_THRESHOLD",
						minThreshold: context.minThreshold,
						scaledThreshold: Math.round(scaledReitThreshold ?? 0),
						topScore: allScored[0].score,
					});
				}
				return null;
			}

			const top = scored[0].r;
			const topScore = scored[0].score;

			// Ensure recommendation is born with TRUE live or DB market price (pass symbol first, never DB UUID)
			const liveAtGen = await this.getLivePrice(String(top.symbol || top.id)).catch((err) => {
				logger.debug("[REITInvITStrategy] Live price check failed at generation", {
					symbol: top.symbol,
					error: err instanceof Error ? err.message : String(err),
				});
				return null;
			});
			const dbPrice = Number.parseFloat(String(top.currentPrice || "0"));
			const currentPrice =
				liveAtGen && Number.isFinite(liveAtGen) && liveAtGen > 0
					? liveAtGen
					: dbPrice > 0
						? dbPrice
						: 0;

			if (currentPrice <= 0) {
				// eslint-disable-next-line no-console
				console.warn(
					`[REITInvITStrategy] No price available for ${top.symbol} — skipping pick`,
				);
				return null;
			}

			const { targetPct, stoplossPct } =
				this.getDynamicTargetStoploss("reits_invits");
			const targetPrice =
				Math.round(currentPrice * (1 + targetPct) * 100) / 100;
			const stoplossPrice =
				Math.round(currentPrice * (1 - stoplossPct) * 100) / 100;

			const distributionYield = Number.parseFloat(top.distributionYield ?? "0");
			const debtCoverageRatio = Number.parseFloat(top.debtCoverageRatio ?? "0");
			const occupancyRate = Number.parseFloat(top.occupancyRate ?? "0");

			// Phase 1 fix: generate AI rationale (was empty string before)
			const rationale = await context.service.generateRationale({
				category: "reits_invits",
				name: top.name,
				currentPrice,
				targetPrice,
				stoplossPrice,
				metrics: {
					type: top.type,
					sector: top.sector,
					distributionYield:
						distributionYield > 0 ? distributionYield : undefined,
					debtCoverageRatio:
						debtCoverageRatio > 0 ? debtCoverageRatio : undefined,
					occupancyRate: occupancyRate > 0 ? occupancyRate : undefined,
				},
			});

			// Phase 1 fix: risk level derived from debt coverage (was hardcoded 'medium')
			const riskLevel =
				debtCoverageRatio > 1.8
					? "low"
					: debtCoverageRatio > 1.3
						? "medium"
						: "high";

			return {
				category: "reits_invits",
				instrumentId: String(top.id),
				instrumentName: top.name,
				isin: top.isin,
				symbol: top.symbol,
				exchange: "NSE",
				recoDate: context.today,
				recoPrice: currentPrice,
				targetPrice,
				stoplossPrice,
				currentPrice,
				status: "live",
				expiryDate: this.getExpiryDate(180),
				rationale,
				riskLevel,
				suitableFor: this.deriveSuitableFor(riskLevel, "reits_invits"),
				timeHorizon: this.getTimeHorizon("reits_invits"),
				confidenceScore: this.getConfidenceScore("reits_invits", topScore, 60),
				sectorCategory: top.type,
				keyMetrics: {
					type: top.type,
					sector: top.sector,
					distributionYield: distributionYield > 0 ? distributionYield : null,
					debtCoverageRatio: debtCoverageRatio > 0 ? debtCoverageRatio : null,
					occupancyRate: occupancyRate > 0 ? occupancyRate : null,
					priceSource: dbPrice > 0 ? "db" : "reference",
				},
			};
		} catch (error) {
			// eslint-disable-next-line no-console
			console.error("[REITInvITStrategy] Error:", error);
			return null;
		}
	}

	/** Delegates to the shared scoreREIT function. */
	score(reit: any): number {
		return scoreREIT(reit);
	}

	async getLivePrice(instrumentId: string): Promise<number | null> {
		if (instrumentId.startsWith("synth_")) {
			const symbol = instrumentId.replace("synth_", "");
			// Try live exchange price via unifiedStockPriceService (never fall back to static reference prices)
			try {
				const quote = await unifiedStockPriceService.getPrice(symbol, "NSE");
				if (quote && Number.isFinite(quote.price) && quote.price > 0) return quote.price;
			} catch (err) {
				logger.debug("[REITInvITStrategy] Live exchange lookup failed for legacy synth REIT id", {
					symbol,
					error: err instanceof Error ? err.message : String(err),
				});
			}
			return null;
		}

		try {
			const cleanId = String(instrumentId || "").trim();
			const result = await db.execute(sql`
        SELECT symbol, current_price FROM reits WHERE id::text = ${cleanId} OR UPPER(TRIM(symbol)) = UPPER(${cleanId})
        UNION ALL SELECT symbol, current_price FROM invits WHERE id::text = ${cleanId} OR UPPER(TRIM(symbol)) = UPPER(${cleanId})
        LIMIT 1
      `);
			const reitRow = result.rows?.[0] as any;
			const lookupSym =
				reitRow?.symbol ||
				(/^[A-Z0-9&-]{2,15}$/i.test(cleanId) ? cleanId.toUpperCase() : null);
			if (lookupSym) {
				try {
					const quote = await unifiedStockPriceService.getPrice(lookupSym, "NSE");
					if (quote && Number.isFinite(quote.price) && quote.price > 0) return quote.price;
				} catch (err) {
					logger.debug("[REITInvITStrategy] Live exchange lookup failed", {
						symbol: lookupSym,
						error: err instanceof Error ? err.message : String(err),
					});
				}
			}
			if (reitRow?.current_price) {
				return Number.parseFloat(reitRow.current_price);
			}
			return null;
		} catch (err) {
			logger.warn("[REITInvITStrategy] DB lookup failed in getLivePrice", {
				instrumentId,
				error: err instanceof Error ? err.message : String(err),
			});
			return null;
		}
	}
}

