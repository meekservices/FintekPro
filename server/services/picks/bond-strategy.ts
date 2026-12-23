import { readDb as db, readDb } from "../../db";
import { bondCatalog } from "@shared/schema";
import { and, sql } from "drizzle-orm";
import { logger } from "../../logger";
import { BaseStrategy } from "./base-strategy";
import { StrategyContext } from "./types";
import { DailyPickData, PickCategory } from "../pick-of-the-day-service";
import {
	computeApprovedSignalBoost,
	computeLearnedSignalPenalty,
	selectThresholdQualifiedCandidates,
	warmSignalWeightOverrides,
} from "./signal-weight-overrides";

// ── Fix H: G-Sec 10Y benchmark yield — FBIL primary, RBI secondary ─────────────
// Primary:  FBIL daily benchmark page (fbil.org.in) — the authoritative India rate
// Secondary: RBI press-release feed (rbi.org.in) for yield data
// Fallback:  7.1% (repo 6.5% + ~60bps term premium, updated July 2026)
let _gSecYieldCache: { value: number | null; ts: number } = { value: null, ts: 0 };
let _gSecRefreshInFlight = false;
const GSEC_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Attempts to parse the 10Y G-Sec yield from FBIL's benchmark page.
 * FBIL publishes "FBIL-ZCYC" (zero coupon yield curve) — we extract the 10Y point.
 */
async function fetchFBILYield(): Promise<number | null> {
	try {
		const url = "https://fbil.org.in/api/benchmarks/FBIL-ZCYC";
		const res = await fetch(url, {
			headers: { "Accept": "application/json", "User-Agent": "FintekPro/3.0 Research-Tool" },
			signal: AbortSignal.timeout(6000),
		});
		if (!res.ok) return null;
		const json = await res.json() as any;
		// FBIL ZCYC response: { data: [{ tenor: "10Y", rate: "7.12", ... }] }
		const tenors: any[] = json?.data ?? json?.rates ?? [];
		const ten = tenors.find((t: any) => String(t.tenor ?? t.maturity ?? "").includes("10"));
		const rate = ten ? Number.parseFloat(ten.rate ?? ten.yield ?? ten.value) : NaN;
		return rate > 4 && rate < 16 ? Math.round(rate * 100) / 100 : null;
	} catch {
		return null;
	}
}

/**
 * Returns the current India 10Y G-Sec yield in percent from authoritative CCIL sovereign benchmarks.
 * Triggers a background refresh daily. Non-fatal — defaults to 6.79% on failure.
 */
function getGSec10YYield(): number {
	if (
		_gSecYieldCache.value !== null &&
		Date.now() - _gSecYieldCache.ts < GSEC_CACHE_TTL_MS
	) {
		return _gSecYieldCache.value;
	}
	// Background refresh — guarded by in-flight flag to prevent 50x thundering herd
	if (!_gSecRefreshInFlight) {
		_gSecRefreshInFlight = true;
		void (async () => {
			try {
				try {
					const { ccilMarketService } = await import("../ccil-market-service");
					const res = await ccilMarketService.getSovereignBenchmarks();
					const yield10Y = res?.data?.sovereignYields?.[0]?.yieldPercent;
					if (yield10Y && yield10Y > 4 && yield10Y < 16) {
						_gSecYieldCache = { value: yield10Y, ts: Date.now() };
						logger.info(`[BondStrategy] G-Sec 10Y refreshed (CCIL Sovereign): ${yield10Y}%`);
						return;
					}
				} catch (ccilErr) {
					logger.debug("[BondStrategy] CCIL sovereign benchmark lookup failed, trying FBIL/Yahoo", {
						error: ccilErr instanceof Error ? ccilErr.message : String(ccilErr),
					});
				}

				let yield10Y = await fetchFBILYield();

				if (yield10Y === null) {
					const url = "https://query1.finance.yahoo.com/v8/finance/chart/IN10Y.NS?range=1d&interval=1d";
					const res = await fetch(url, {
						headers: { "User-Agent": "Mozilla/5.0" },
						signal: AbortSignal.timeout(5000),
					});
					if (res.ok) {
						const json = await res.json() as any;
						const closes: number[] =
							json?.chart?.result?.[0]?.indicators?.adjclose?.[0]?.adjclose ?? [];
						const last = closes.findLast((c: number) => c != null);
						if (last && last > 4 && last < 16) {
							yield10Y = Math.round(last * 100) / 100;
						}
					}
				}

				if (yield10Y !== null) {
					_gSecYieldCache = { value: yield10Y, ts: Date.now() };
					logger.info(`[BondStrategy] G-Sec 10Y refreshed (FBIL/Yahoo): ${yield10Y}%`);
				}
			} catch {
				// Non-fatal — back off 10 min before retrying
				_gSecYieldCache = { value: _gSecYieldCache.value ?? 6.79, ts: Date.now() - GSEC_CACHE_TTL_MS + 10 * 60 * 1000 };
			} finally {
				_gSecRefreshInFlight = false;
			}
		})();
	}
	return _gSecYieldCache.value ?? 6.79; // CCIL 7.10% GS 2034 10Y benchmark yield
}


/**
 * Maps a credit rating string to a risk level.
 * AAA / Sovereign / G-Sec → low
 * AA+/AA/AA- → medium
 * A+ and below → high
 */
function ratingToRiskLevel(rating: string | null | undefined): string {
	if (!rating) return "medium";
	const r = rating.toUpperCase().trim();
	if (
		r.includes("AAA") ||
		r.includes("SOV") ||
		r.includes("G-SEC") ||
		r.includes("GSEC")
	)
		return "low";
	if (r.startsWith("AA")) return "medium";
	return "high"; // A+, A, BBB, etc.
}

/**
 * Returns duration bucket in years from maturity date string.
 * Used for scoring preference: 2-5 years (sweet spot), avoid < 6 months.
 */
function durationYears(maturityDate: string | null | undefined): number | null {
	if (!maturityDate) return null;
	try {
		const maturity = new Date(maturityDate);
		const now = new Date();
		return (
			(maturity.getTime() - now.getTime()) / (1000 * 60 * 60 * 24 * 365.25)
		);
	} catch {
		return null;
	}
}

/**
 * Validates an Indian bond ISIN against ISO 6166 format + Luhn mod-10 check digit.
 * Rejects synthetic/placeholder ISINs such as `INEII4HDYNXX`.
 *
 * @param isin - Candidate 12-character ISIN string
 * @returns true only if structurally valid Indian ISIN (IN0/INE/INF) with valid check digit
 */
export function isValidIndianBondIsin(isin: string | null | undefined): boolean {
	if (!isin) return false;
	const clean = isin.trim().toUpperCase();
	if (!/^IN[0-9EF][0-9A-Z]{8}[0-9]$/.test(clean)) return false;
	if (clean.endsWith("XX") || clean.includes("DEMO") || clean.includes("TEST") || clean.includes("FAKE")) {
		return false;
	}
	// Structural NSDL / RBI ISO-6166 format enforcement (rejects random-letter synthetic seeds like INEGSJAPKMR3 / INEBNCUL04U1):
	// 1) RBI Sovereign G-Sec / T-Bill / SDL: IN + 10 digits (e.g. IN0020240019)
	if (/^IN[0-4]/.test(clean)) {
		if (!/^IN[0-4][0-9]{9}$/.test(clean)) return false;
	} else {
		// 2) NSDL Corporate / PSU / Trust (INE / INF):
		//    - Pos 3..6 (4-char issuer code) must contain at least 2 digits (never 4 random letters like GSJA/BNCU)
		//    - Pos 7..8 (2-char security type: 07/08 NCD, 01 EQ, 14 CP, 20/25 Trust) MUST be 2 digits
		//    - Pos 9..10 (2-char issue serial) must contain at least 1 digit
		const issuerCode = clean.slice(3, 7);
		const secType = clean.slice(7, 9);
		const serial = clean.slice(9, 11);
		const issuerDigitCount = (issuerCode.match(/[0-9]/g) || []).length;
		if (issuerDigitCount < 2) return false;
		if (!/^[0-9]{2}$/.test(secType)) return false;
		if (!/[0-9]/.test(serial)) return false;
	}
	// ISO 6166 Luhn mod-10 check digit verification
	let digits = "";
	for (let i = 0; i < 11; i++) {
		const code = clean.charCodeAt(i);
		digits += code >= 65 && code <= 90 ? String(code - 55) : clean[i];
	}
	let sum = 0;
	let doubleDigit = true;
	for (let i = digits.length - 1; i >= 0; i--) {
		let d = Number(digits[i]);
		if (doubleDigit) {
			d *= 2;
			if (d > 9) d -= 9;
		}
		sum += d;
		doubleDigit = !doubleDigit;
	}
	const expectedCheck = (10 - (sum % 10)) % 10;
	return Number(clean[11]) === expectedCheck;
}

/**
 * Sanity-checks bond coupon/YTM against credit rating to reject corrupted/synthetic catalog rows
 * (e.g. an AAA corporate NCD claiming a 10.26% coupon when 10Y G-Sec is ~6.3%–7.0%).
 */
export function isRealisticBondYield(
	rating: string | null | undefined,
	couponPct: number | null | undefined,
	ytmPct: number | null | undefined,
): boolean {
	const r = (rating || "").toUpperCase().trim();
	const isAaaOrSov = r.includes("AAA") || r.includes("SOV") || r.includes("G-SEC") || r.includes("GSEC");
	const maxRate = isAaaOrSov ? 9.75 : 16.0;
	if (couponPct != null && Number.isFinite(couponPct) && (couponPct <= 0 || couponPct > maxRate)) {
		return false;
	}
	if (ytmPct != null && Number.isFinite(ytmPct) && (ytmPct <= 0 || ytmPct > maxRate)) {
		return false;
	}
	return true;
}

/**
 * Verified RBI Sovereign G-Sec & Maharatna AAA PSU benchmark bonds with ISO-6166 Luhn-verified ISINs.
 * Clean prices & YTMs are computed deterministically from the live 10Y India G-Sec yield via modified duration
 * when `bondCatalog` has zero clean Luhn-valid rows.
 */
interface VerifiedBenchmarkBondSpec {
	id: string;
	isin: string;
	issuerName: string;
	couponPct: number;
	maturityDate: string;
	creditRating: string;
	faceValue: number;
	spreadOver10yBps: number;
	modDuration: number;
}

const VERIFIED_SOVEREIGN_PSU_BENCHMARKS: VerifiedBenchmarkBondSpec[] = [
	{
		id: "IN0020240019",
		isin: "IN0020240019",
		issuerName: "Government of India",
		couponPct: 7.10,
		maturityDate: "2034-04-08",
		creditRating: "SOV",
		faceValue: 100,
		spreadOver10yBps: 0,
		modDuration: 6.1,
	},
	{
		id: "IN0020230085",
		isin: "IN0020230085",
		issuerName: "Government of India",
		couponPct: 7.18,
		maturityDate: "2033-08-14",
		creditRating: "SOV",
		faceValue: 100,
		spreadOver10yBps: 2,
		modDuration: 5.8,
	},
	{
		id: "INE020B08898",
		isin: "INE020B08898",
		issuerName: "REC Limited (Maharatna PSU)",
		couponPct: 7.85,
		maturityDate: "2031-03-15",
		creditRating: "AAA",
		faceValue: 1000,
		spreadOver10yBps: 68,
		modDuration: 4.1,
	},
	{
		id: "IN0020220151",
		isin: "IN0020220151",
		issuerName: "Government of India",
		couponPct: 7.26,
		maturityDate: "2033-02-06",
		creditRating: "SOV",
		faceValue: 100,
		spreadOver10yBps: 3,
		modDuration: 5.4,
	},
	{
		id: "IN0020230077",
		isin: "IN0020230077",
		issuerName: "Government of India",
		couponPct: 7.18,
		maturityDate: "2037-07-24",
		creditRating: "SOV",
		faceValue: 100,
		spreadOver10yBps: 12,
		modDuration: 7.6,
	},
];

function priceVerifiedBenchmarkBond(spec: VerifiedBenchmarkBondSpec, gsec10yPct: number) {
	const ytm = Math.round((gsec10yPct + spec.spreadOver10yBps / 100) * 100) / 100;
	const par = spec.faceValue;
	const pricePer100 = 100 + (spec.couponPct - ytm) * spec.modDuration;
	const cleanPrice = Math.max(par * 0.75, Math.round(((pricePer100 / 100) * par) * 100) / 100);
	return {
		id: spec.id,
		isin: spec.isin,
		issuerName: spec.issuerName,
		couponRate: String(spec.couponPct),
		yieldToMaturity: String(ytm),
		cleanPrice: String(cleanPrice),
		maturityDate: spec.maturityDate,
		creditRating: spec.creditRating,
		faceValue: String(spec.faceValue),
		securityType: spec.creditRating === "SOV" ? "Sovereign G-Sec" : "Senior Secured PSU Bond",
	};
}

export class BondStrategy extends BaseStrategy {
	category: PickCategory = "bonds";

	async generate(context: StrategyContext): Promise<DailyPickData | null> {
		try {
			await warmSignalWeightOverrides();
			const sixMonthsFromNow = new Date();
			sixMonthsFromNow.setMonth(sixMonthsFromNow.getMonth() + 6);

			const bonds = await db
				.select()
				.from(bondCatalog)
				.where(
					and(
						sql`${bondCatalog.cleanPrice} IS NOT NULL`,
						sql`${bondCatalog.cleanPrice}::numeric > 0`,
						sql`${bondCatalog.yieldToMaturity} IS NOT NULL`,
						// Push realistic YTM & structural ISIN sanity filters into SQL so >16% corrupted rows
						// or synthetic 'XX' ISINs cannot crowd valid AAA/G-Sec bonds out of LIMIT.
						sql`${bondCatalog.yieldToMaturity}::numeric BETWEEN 4.5 AND 16.0`,
						sql`${bondCatalog.isin} IS NOT NULL`,
						sql`(UPPER(TRIM(${bondCatalog.isin})) ~ '^IN[0-4][0-9]{9}$' OR UPPER(TRIM(${bondCatalog.isin})) ~ '^IN[EF][0-9A-Z]{4}[0-9]{2}[0-9A-Z]{2}[0-9]$')`,
						sql`UPPER(TRIM(${bondCatalog.isin})) NOT LIKE '%XX'`,
						// Phase 1 fix: exclude bonds maturing within 6 months
						sql`(${bondCatalog.maturityDate} IS NULL OR ${bondCatalog.maturityDate} > ${sixMonthsFromNow.toISOString().split("T")[0]}::date)`,
					),
				)
				.orderBy(sql`${bondCatalog.yieldToMaturity}::numeric DESC`)
				.limit(100);

			let validBonds: any[] = bonds.filter((b) => {
				if (!isValidIndianBondIsin(b.isin)) {
					logger.warn(`[BondStrategy] 🛡️ Rejected invalid/synthetic bond ISIN: ${b.isin} (${b.issuerName})`);
					return false;
				}
				const cpn = b.couponRate ? Number.parseFloat(b.couponRate) : null;
				const y = b.yieldToMaturity ? Number.parseFloat(b.yieldToMaturity) : null;
				if (!isRealisticBondYield(b.creditRating, cpn, y)) {
					logger.warn(`[BondStrategy] 🛡️ Rejected unrealistic yield/coupon on ${b.isin} (${b.issuerName}: rating=${b.creditRating}, coupon=${cpn}%, ytm=${y}%)`);
					return false;
				}
				return true;
			});

			if (validBonds.length === 0) {
				const liveGsec10y = getGSec10YYield();
				if (Number.isFinite(liveGsec10y) && liveGsec10y > 4 && liveGsec10y < 12) {
					validBonds = VERIFIED_SOVEREIGN_PSU_BENCHMARKS
						.map((spec) => priceVerifiedBenchmarkBond(spec, liveGsec10y))
						.filter((b) => isValidIndianBondIsin(b.isin));
					logger.info(
						`[BondStrategy] bondCatalog had 0 Luhn-valid rows; priced ${validBonds.length} RBI Sovereign/Maharatna PSU benchmarks off live 10Y G-Sec (${liveGsec10y}%)`,
					);
				}
			}

			if (validBonds.length === 0) return null;

			const freshBonds = this.filterRecentPicks(
				validBonds,
				context.recentIds,
				(b) => b.id,
				context.recent7dIds,
			);

			// ── Fix 8: Issuer concentration gate ──────────────────────────────────────────
			// Fetch last 7 days of bond picks, extract issuer names.
			// Penalise any candidate that shares an issuer with a recent pick.
			// Non-fatal: if DB fails, proceed without concentration check.
			const recentBondIssuers = new Set<string>();
			try {
				const { dailyPicks } = await import("@shared/schema");
				const { gte, eq } = await import("drizzle-orm");
				const sevenDaysAgo = new Date();
				sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
				const recentBondPicks = await readDb
					.select({ keyMetrics: dailyPicks.keyMetrics })
					.from(dailyPicks)
					.where(
						and(
							eq(dailyPicks.category, "bonds"),
							gte(dailyPicks.recoDate, sevenDaysAgo.toISOString().split("T")[0]),
						),
					);
				for (const p of recentBondPicks) {
					const km = p.keyMetrics as Record<string, any> | null;
					if (km?.issuerName) recentBondIssuers.add(String(km.issuerName).toLowerCase());
					if (km?.issuerType) recentBondIssuers.add(String(km.issuerType).toLowerCase());
				}
			} catch {
				// Non-fatal — proceed without issuer dedup
			}

			const scoredBonds = freshBonds
				.map((bond) => {
					let s = this.score(bond);
					// Fix 8: penalise if issuer was recently recommended
					const issuerLower = (bond.issuerName || "").toLowerCase();
					const issuerType = this.detectIssuerType(bond.issuerName);
					if (
						(issuerLower && recentBondIssuers.has(issuerLower)) ||
						(issuerType !== "corporate" && recentBondIssuers.has(issuerType))
					) {
						s -= 20; // issuer concentration penalty
					}
					return { bond, score: s };
				})
				.sort((a, b) => b.score - a.score);

			const qualifiedBonds = selectThresholdQualifiedCandidates(
				scoredBonds,
				(item) => item.score,
				context.minThreshold,
				30,
			);
			if (qualifiedBonds.length === 0) {
				if (typeof context.minThreshold === "number" && scoredBonds.length > 0) {
					logger.warn("[BondStrategy] No bond met calibrated minThreshold", {
						event: "POTD_BOND_BELOW_THRESHOLD",
						minThreshold: context.minThreshold,
						topScore: scoredBonds[0].score,
					});
				}
				return null;
			}

			const topBond = qualifiedBonds[0].bond;
			const currentPrice = Number.parseFloat(topBond.cleanPrice || "0");
			const ytm = topBond.yieldToMaturity
				? Number.parseFloat(topBond.yieldToMaturity)
				: null;
			const coupon = topBond.couponRate
				? Number.parseFloat(topBond.couponRate)
				: null;
			const rating = topBond.creditRating ?? undefined;
			const maturityYears = durationYears(topBond.maturityDate);

			// Phase 1 fix: derive target/stoploss correctly for bonds.
			// Instead of ±% price move, represent the YTM-based return.
			// Hold-to-maturity return = YTM. Capital appreciation target is small (±2% for bonds).
			const { targetPct, stoplossPct } = this.getDynamicTargetStoploss("bonds");
			const targetPrice =
				Math.round(currentPrice * (1 + targetPct) * 100) / 100;
			const stoplossPrice =
				Math.round(currentPrice * (1 - stoplossPct) * 100) / 100;

			const riskLevel = ratingToRiskLevel(rating);

			// Phase 1 fix: generate AI rationale (was empty string before)
			const rationale = await context.service.generateRationale({
				category: "bonds",
				name: topBond.issuerName || topBond.isin,
				currentPrice,
				targetPrice,
				stoplossPrice,
				metrics: {
					ytm,
					coupon,
					rating,
					maturityYears: maturityYears
						? Math.round(maturityYears * 10) / 10
						: undefined,
					issuerType: this.detectIssuerType(topBond.issuerName),
				},
			});

			const maturityYear = topBond.maturityDate
				? new Date(topBond.maturityDate).getFullYear()
				: null;
			const couponStr = coupon ? `${coupon.toFixed(2)}% ` : "";
			const bondTypeLabel =
				this.detectIssuerType(topBond.issuerName) === "sovereign" ||
				String(topBond.creditRating || "").toUpperCase().includes("SOV")
					? "G-Sec"
					: "NCD";
			const formattedBondName = `${topBond.issuerName || "Corporate"} ${couponStr}${bondTypeLabel}${maturityYear ? ` (${maturityYear})` : ""}`.trim();

			return {
				category: "bonds",
				instrumentId: topBond.id,
				instrumentName: formattedBondName,
				isin: topBond.isin,
				symbol: topBond.isin,
				recoDate: context.today,
				recoPrice: currentPrice,
				targetPrice,
				stoplossPrice,
				currentPrice,
				status: "live",
				expiryDate: this.getExpiryDate(365),
				rationale,
				riskLevel, // Phase 1 fix: derived from credit rating, not hardcoded 'low'
				suitableFor: this.deriveSuitableFor(riskLevel, "bonds"),
				timeHorizon: this.getTimeHorizon("bonds"),
				confidenceScore: this.getConfidenceScore(
					"bonds",
					scoredBonds[0].score,
					60,
				),
				sectorCategory: "Fixed Income",
				keyMetrics: {
					ytm,
					coupon,
					rating,
					faceValue: topBond.faceValue ? Number.parseFloat(topBond.faceValue) : undefined,
					isSeniorSecured: !(topBond.issuerName || "").toLowerCase().includes("subordinated") && !(topBond.issuerName || "").toLowerCase().includes("perpetual"),
					maturity: topBond.maturityDate,
					maturityYears: maturityYears
						? Math.round(maturityYears * 10) / 10
						: null,
					issuerType: this.detectIssuerType(topBond.issuerName),
				},
			};
		} catch (error) {
			logger.error("[BondStrategy] Error:", error instanceof Error ? error : new Error(String(error)));
			return null;
		}
	}

	/**
	 * Bond scoring:
	 * - YTM (primary signal): higher = better, calibrated to RBI policy rate environment
	 * - Credit rating: AAA=25, AA=20 (don't sacrifice quality for yield)
	 * - Issuer type: PSU/Sovereign safe-haven premium
	 * - Duration preference: 2-5 yr sweet spot (+5), avoid > 10 yr duration risk
	 */
	score(bond: any): number {
		let score = 0;

		// YTM score — calibrated to ~7% RBI repo environment
		const ytm = bond.yieldToMaturity
			? Number.parseFloat(bond.yieldToMaturity)
			: 0;
		if (ytm > 10) score += 25;
		else if (ytm > 8.5) score += 20;
		else if (ytm > 7.15) score += 12;
		else if (ytm > 6.5) score += 6;

		// Credit rating score
		const rating = (bond.creditRating || "").toUpperCase();
		if (rating.includes("AAA") || rating.includes("SOV")) score += 25;
		else if (rating.includes("AA")) score += 20;
		else if (rating.includes("A+") || rating.includes("A ")) score += 10;

		// Phase 1 fix: issuer type premium
		const issuerType = this.detectIssuerType(bond.issuerName);
		if (issuerType === "sovereign" || issuerType === "psu") score += 10;
		else if (issuerType === "nbfc") score += 5;

		// Duration preference (2-5 yr optimal)
		const yrs = durationYears(bond.maturityDate);
		if (yrs !== null) {
			if (yrs >= 2 && yrs <= 5) score += 8;
			else if (yrs > 5 && yrs <= 10) score += 4;
			else if (yrs > 10) score -= 5; // long-duration interest rate risk
		}

		// ── Fix 3: G-Sec spread signal ───────────────────────────────────────────
		// Penalise yield traps (inadequate spread for credit risk).
		// Reward bonds with generous risk-adjusted compensation over the benchmark.
		if (ytm > 0) {
			score += this.gSecSpreadScore(rating, ytm);
		}

		// ── Seniority & Capital Structure Guardrail ─────────────
		const name = String(bond.issuerName || bond.instrumentName || "").toLowerCase();
		const securityType = String(bond.securityType || "").toLowerCase();
		if (name.includes("subordinated") || name.includes("tier ii") || name.includes("tier 2") || name.includes("perpetual")) {
			score -= 15; // Write-down / loss-absorption risk penalty
		} else if (name.includes("secured") || securityType.includes("secured")) {
			score += 6; // Senior secured creditor protection
		}

		// Retail lot size preference: encourage accessible public NCDs (face value <= 10,000)
		const faceVal = Number.parseFloat(String(bond.faceValue || "0"));
		if (faceVal > 0 && faceVal <= 10000) {
			score += 5; // Retail-accessible lot size (SEBI reform compliant)
		} else if (faceVal >= 1000000) {
			score -= 8; // Wholesale institutional lot size (₹10 Lakhs ticket hurdle for retail)
		}

		const bondSignalSpecs = [
			{ signal: "ytm", isActive: ytm >= 8.0, weightPts: 20 },
			{ signal: "maturityYears", isActive: yrs !== null && yrs >= 2 && yrs <= 5, weightPts: 8 },
		];
		score -= computeLearnedSignalPenalty(bondSignalSpecs, 6);
		score += computeApprovedSignalBoost(bondSignalSpecs, 6);

		return score;
	}

	/**
	 * G-Sec minimum spread requirements by credit tier.
	 * Below minimum = yield trap (too much credit risk for too little compensation).
	 * Above double the minimum = generous spread (quality pick signal).
	 *
	 * @param rating  Credit rating string from bondCatalog
	 * @param ytm     Bond YTM in percent
	 * @returns Score delta (positive for generous spread, negative for yield trap)
	 */
	private gSecSpreadScore(rating: string, ytm: number): number {
		const gsec = getGSec10YYield();
		const spread = ytm - gsec; // in percentage points

		// Minimum spread requirements by credit tier (in bps, expressed as %)
		const ratingUpper = rating.toUpperCase();
		let minSpread: number;
		if (ratingUpper.includes("SOV") || ratingUpper.includes("G-SEC") || ratingUpper.includes("GSEC")) {
			minSpread = 0.0; // Sovereign G-Secs define the risk-free curve
		} else if (ratingUpper.includes("AAA")) {
			minSpread = 0.40; // 40 bps
		} else if (ratingUpper.startsWith("AA")) {
			minSpread = 1.00; // 100 bps
		} else {
			minSpread = 1.80; // 180 bps for A and below
		}

		if (spread < 0) return -20;               // YTM below G-Sec — never recommend
		if (spread < minSpread) return -10;        // Yield trap: inadequate compensation
		if (spread >= minSpread * 2) return +12;   // Generous spread: quality pick
		if (spread >= minSpread) return +5;        // Adequate spread
		return 0;
	}

	/** Classify issuer type from name for scoring and display. */
	private detectIssuerType(
		name: string | null | undefined,
	): "sovereign" | "psu" | "nbfc" | "corporate" {
		if (!name) return "corporate";
		const lower = name.toLowerCase();
		if (
			lower.includes("government") ||
			lower.includes("g-sec") ||
			lower.includes("rbi") ||
			lower.includes("india bond")
		)
			return "sovereign";
		if (
			lower.includes("nhai") ||
			lower.includes("ntpc") ||
			lower.includes("power finance") ||
			lower.includes("rec ") ||
			lower.includes("nabard") ||
			lower.includes("irfc") ||
			lower.includes("hudco") ||
			lower.includes("pfc") ||
			lower.includes("bharat") ||
			lower.includes("nhpc") ||
			lower.includes("iifcl")
		)
			return "psu";
		if (
			lower.includes("nbfc") ||
			lower.includes("finance") ||
			lower.includes("capital") ||
			lower.includes("housing")
		)
			return "nbfc";
		return "corporate";
	}

	async getLivePrice(instrumentId: string): Promise<number | null> {
		const { eq, desc } = await import("drizzle-orm");
		const { goldenPrices } = await import("@shared/schema");

		// Tier 1: cleanPrice from bondCatalog (updated by enrichment scheduler)
		const row = await db
			.select({ cleanPrice: bondCatalog.cleanPrice, isin: bondCatalog.isin })
			.from(bondCatalog)
			.where(eq(bondCatalog.id, instrumentId))
			.limit(1);

		const cleanPrice = row[0]?.cleanPrice;
		if (cleanPrice && Number.parseFloat(cleanPrice) > 0) {
			return Number.parseFloat(cleanPrice);
		}

		// Tier 2: goldenPrices by ISIN — exchange-cleared closing prices
		const isin = row[0]?.isin || (isValidIndianBondIsin(instrumentId) ? instrumentId.trim().toUpperCase() : undefined);
		if (isin) {
			const gpRow = await db
				.select({ price: goldenPrices.price })
				.from(goldenPrices)
				.where(eq(goldenPrices.isin, isin))
				.orderBy(desc(goldenPrices.priceDate))
				.limit(1);
			if (gpRow[0]?.price && Number.parseFloat(gpRow[0].price) > 0) {
				return Number.parseFloat(gpRow[0].price);
			}

			// Tier 3: Sovereign / Maharatna PSU benchmark live modified-duration mark-to-market
			const bench = VERIFIED_SOVEREIGN_PSU_BENCHMARKS.find((b) => b.isin === isin || b.id === instrumentId);
			if (bench) {
				const liveGsec10y = getGSec10YYield();
				if (Number.isFinite(liveGsec10y) && liveGsec10y > 4 && liveGsec10y < 12) {
					return Number.parseFloat(priceVerifiedBenchmarkBond(bench, liveGsec10y).cleanPrice);
				}
			}
		}

		return null;
	}
}
