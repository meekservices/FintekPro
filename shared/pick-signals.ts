/**
 * @module shared/pick-signals
 * @description Deterministic dynamic signal, star rating, investor action guidance,
 * and post-horizon retention window helpers for FintekPro Picks & AI Portfolio Engine.
 *
 * Compliance: GCR v1.0 & FASP-AI v1.0
 * - Same input -> same output ALWAYS (zero hidden randomness).
 * - Decision-support only: surfaces signal, conviction rating, and action cues
 *   for advisor/investor confirmation.
 */

export type DynamicSignalType =
	| "strong_buy"
	| "buy"
	| "hold"
	| "book_profit"
	| "exit_stoploss"
	| "sell";

export type ActionTone =
	| "strong_positive"
	| "positive"
	| "neutral"
	| "profit"
	| "danger";

export interface DynamicSignalInput {
	currentPrice?: number | string | null;
	recoPrice?: number | string | null;
	entryPrice?: number | string | null;
	targetPrice?: number | string | null;
	stoplossPrice?: number | string | null;
	stopLoss?: number | string | null;
	status?: string | null;
	isExpired?: boolean;
	isCreditStrategy?: boolean;
	confidenceScore?: number | string | null;
	confidence?: number | string | null;
	baseSignal?: string | null;
	baseRating?: number | null;
	rsi?: number | null;
	category?: string | null;
}

export interface DynamicSignalResult {
	signal: DynamicSignalType;
	label: string;
	rating: 1 | 2 | 3 | 4 | 5;
	action: string;
	actionTone: ActionTone;
	reason: string;
	progressToTargetPct: number | null;
	remainingUpsidePct: number | null;
	diffFromEntryPct: number | null;
	isTargetAchieved: boolean;
	isStopLossHit: boolean;
}

export const TIME_HORIZON_DAYS: Record<string, number> = {
	intraday: 0,
	intra_day: 0,
	ultra_short_term: 7,
	ultra_short: 7,
	short_term: 30,
	short: 30,
	medium_term: 180,
	medium: 180,
	long_term: 365,
	long: 365,
};

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toPositiveNum(val: unknown): number {
	const n = typeof val === "number" ? val : Number.parseFloat(String(val ?? ""));
	return Number.isFinite(n) && n > 0 ? n : 0;
}

function clampRating(val: number): 1 | 2 | 3 | 4 | 5 {
	const rounded = Math.round(val);
	if (rounded <= 1) return 1;
	if (rounded === 2) return 2;
	if (rounded === 3) return 3;
	if (rounded === 4) return 4;
	return 5;
}

/**
 * Normalizes legacy horizon aliases into canonical horizon keys.
 */
export function normalizeHorizonKey(timeHorizon?: string | null): string {
	const h = String(timeHorizon || "short_term")
		.trim()
		.toLowerCase();
	if (h === "intra_day") return "intraday";
	if (h === "ultra_short") return "ultra_short_term";
	if (h === "short") return "short_term";
	if (h === "medium") return "medium_term";
	if (h === "long") return "long_term";
	return h;
}

/**
 * Returns true if the pick has passed its active recommendation expiry timestamp.
 */
export function isPickExpiredAt(
	expiryDateStr?: string | null,
	timeHorizon?: string | null,
	category?: string | null,
	nowMs: number = Date.now(),
): boolean {
	if (!expiryDateStr) return false;
	const dateOnly = String(expiryDateStr).split("T")[0];
	if (!dateOnly) return false;
	const normalizedH = normalizeHorizonKey(timeHorizon);
	const isIntraday = normalizedH === "intraday";
	const isCdsIrd = category === "currency_derivatives";
	const isDerivative = category === "derivatives";
	const cutoff = isCdsIrd
		? "T17:00:00+05:30"
		: isIntraday || isDerivative
			? "T15:30:00+05:30"
			: "T23:59:59+05:30";
	const expiryTs = new Date(`${dateOnly}${cutoff}`).getTime();
	return Number.isFinite(expiryTs) ? nowMs > expiryTs : false;
}

/**
 * Parses a YYYY-MM-DD or ISO string into UTC midnight Date safely.
 */
function parseDateOnlyUtc(dateStr?: string | null): Date | null {
	if (!dateStr) return null;
	const dateOnly = String(dateStr).split("T")[0];
	const parts = dateOnly.split("-").map((p) => Number.parseInt(p, 10));
	if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
	const [y, m, d] = parts;
	return new Date(Date.UTC(y, m - 1, d));
}

/**
 * Adds whole calendar months to a UTC Date while clamping month-end overflow
 * (e.g., Jan 31 + 1 month -> Feb 28/29).
 */
function addCalendarMonthsUtc(date: Date, months: number): Date {
	const year = date.getUTCFullYear();
	const month = date.getUTCMonth();
	const day = date.getUTCDate();
	const targetMonthStart = new Date(Date.UTC(year, month + months, 1));
	const lastDayOfTargetMonth = new Date(
		Date.UTC(
			targetMonthStart.getUTCFullYear(),
			targetMonthStart.getUTCMonth() + 1,
			0,
		),
	).getUTCDate();
	return new Date(
		Date.UTC(
			targetMonthStart.getUTCFullYear(),
			targetMonthStart.getUTCMonth(),
			Math.min(day, lastDayOfTargetMonth),
		),
	);
}

/**
 * Computes the post-expiry visibility cutoff date string (YYYY-MM-DD IST):
 * max(expiryDate, recoDate + timeHorizonDays) + 1 calendar month.
 * Ensures expired recommendations remain inspectable through (horizon + 1 month).
 */
export function getPickVisibilityEndDate(
	recoDateStr?: string | null,
	expiryDateStr?: string | null,
	timeHorizon?: string | null,
): string | null {
	const expiryUtc = parseDateOnlyUtc(expiryDateStr);
	const recoUtc = parseDateOnlyUtc(recoDateStr);
	const horizonDays =
		TIME_HORIZON_DAYS[normalizeHorizonKey(timeHorizon)] ?? 30;

	let horizonEndUtc: Date | null = null;
	if (recoUtc) {
		horizonEndUtc = new Date(
			recoUtc.getTime() + horizonDays * 24 * 60 * 60 * 1000,
		);
	}

	let baseEndUtc: Date | null = expiryUtc;
	if (horizonEndUtc && (!baseEndUtc || horizonEndUtc > baseEndUtc)) {
		baseEndUtc = horizonEndUtc;
	}
	if (!baseEndUtc) return null;

	const retainedUntilUtc = addCalendarMonthsUtc(baseEndUtc, 1);
	return retainedUntilUtc.toISOString().split("T")[0];
}

/**
 * Returns true when a pick is still within its visibility window:
 * from recoDate through (recommended horizon / expiryDate + 1 calendar month).
 */
export function isWithinHorizonPlusOneMonth(
	pick: {
		recoDate?: string | null;
		expiryDate?: string | null;
		timeHorizon?: string | null;
		status?: string | null;
	},
	nowMs: number = Date.now(),
): boolean {
	const visibilityEndDate = getPickVisibilityEndDate(
		pick.recoDate,
		pick.expiryDate,
		pick.timeHorizon,
	);
	if (!visibilityEndDate) return true;
	const cutoffTs = new Date(`${visibilityEndDate}T23:59:59+05:30`).getTime();
	if (!Number.isFinite(cutoffTs)) return true;
	return nowMs <= cutoffTs;
}

/**
 * Formats an IST date string (YYYY-MM-DD) cleanly for retention UI badges.
 */
export function todayISTDateString(nowMs: number = Date.now()): string {
	return new Date(nowMs + IST_OFFSET_MS).toISOString().split("T")[0];
}

/**
 * Computes a deterministic dynamic Signal, 1-5 Star Rating, and Action Cue
 * for both DailyPicks and AI Stock Portfolio recommendations based on live LTP,
 * entry/target/stop-loss geometry, expiry/outcome status, RSI, and conviction.
 */
export function computeDynamicInstrumentSignal(
	input: DynamicSignalInput,
): DynamicSignalResult {
	const entry = toPositiveNum(input.entryPrice ?? input.recoPrice);
	const live = toPositiveNum(input.currentPrice) || entry;
	const target = toPositiveNum(input.targetPrice);
	const sl = toPositiveNum(input.stopLoss ?? input.stoplossPrice);

	const rawConf = Number(input.confidenceScore ?? input.confidence ?? 0);
	const confidence = Number.isFinite(rawConf)
		? Math.max(0, Math.min(100, rawConf > 100 ? Math.round(rawConf / 100) : rawConf))
		: 70;

	const isCredit =
		Boolean(input.isCreditStrategy) ||
		(input.category === "derivatives" && entry > 0 && target > 0 && target < entry);

	const diffFromEntryPct =
		entry > 0 && live > 0
			? Number(
					(
						(isCredit ? (entry - live) / entry : (live - entry) / entry) * 100
					).toFixed(2),
				)
			: null;

	const remainingUpsidePct =
		live > 0 && target > 0
			? Number(
					(
						(isCredit ? (live - target) / live : (target - live) / live) * 100
					).toFixed(2),
				)
			: null;

	let progressToTargetPct: number | null = null;
	if (entry > 0 && target > 0 && Math.abs(target - entry) > 0.0001) {
		const denom = isCredit ? entry - target : target - entry;
		const num = isCredit ? entry - live : live - entry;
		progressToTargetPct = Number(((num / denom) * 100).toFixed(1));
	}

	const isTargetAchieved =
		input.status === "target_hit" ||
		(target > 0 &&
			live > 0 &&
			(isCredit ? live <= target : live >= target));

	const isPrincipalProtected =
		input.category === "fixed_deposits" ||
		(!isCredit && entry > 0 && sl >= entry);

	const isStopLossHit =
		input.status === "stoploss_hit" ||
		(!isPrincipalProtected &&
			sl > 0 &&
			live > 0 &&
			(isCredit ? live >= sl : live <= sl));

	// 1. Terminal Risk / Stop-Loss Breached
	if (isStopLossHit) {
		return {
			signal: "exit_stoploss",
			label: "Exit · SL Hit",
			rating: 1,
			action: "Exit / Stop-Loss Breached",
			actionTone: "danger",
			reason:
				"Market price breached stop-loss threshold — review capital protection exit.",
			progressToTargetPct,
			remainingUpsidePct,
			diffFromEntryPct,
			isTargetAchieved: false,
			isStopLossHit: true,
		};
	}

	// 2. Target Achieved -> Book Profit / Trail Stop
	if (isTargetAchieved) {
		return {
			signal: "book_profit",
			label: "Book Profit",
			rating: input.isExpired || input.status === "expired" ? 4 : 5,
			action: input.isExpired
				? "Target Hit · Gains Locked"
				: "Book Profit / Trail SL",
			actionTone: "profit",
			reason:
				"Price reached target objective — consider booking partial/full profits or trailing stop-loss.",
			progressToTargetPct:
				progressToTargetPct !== null ? Math.max(100, progressToTargetPct) : 100,
			remainingUpsidePct: 0,
			diffFromEntryPct,
			isTargetAchieved: true,
			isStopLossHit: false,
		};
	}

	// 3. Expired Pick Still Within (+1 Month) Retention Window
	if (input.isExpired || input.status === "expired") {
		const ret = diffFromEntryPct ?? 0;
		const prog = progressToTargetPct ?? 0;
		if (ret >= 5 || prog >= 60) {
			return {
				signal: "book_profit",
				label: "Expired · Gains",
				rating: 4,
				action: "Horizon Ended · Book / Trail Gains",
				actionTone: "profit",
				reason: `Positive return (+${ret.toFixed(1)}%) after horizon close — evaluate profit booking.`,
				progressToTargetPct,
				remainingUpsidePct,
				diffFromEntryPct,
				isTargetAchieved: false,
				isStopLossHit: false,
			};
		}
		if (ret <= -3) {
			return {
				signal: "sell",
				label: "Expired · Review",
				rating: 2,
				action: "Horizon Ended · Review / Exit",
				actionTone: "danger",
				reason: `Trade remains ${ret.toFixed(1)}% below reco after horizon close — reassess thesis or switch capital.`,
				progressToTargetPct,
				remainingUpsidePct,
				diffFromEntryPct,
				isTargetAchieved: false,
				isStopLossHit: false,
			};
		}
		return {
			signal: "hold",
			label: "Expired · Monitor",
			rating: 3,
			action: "Horizon Ended · Hold / Review",
			actionTone: "neutral",
			reason:
				"Recommendation horizon concluded near entry — review fresh technical setup before continuing.",
			progressToTargetPct,
			remainingUpsidePct,
			diffFromEntryPct,
			isTargetAchieved: false,
			isStopLossHit: false,
		};
	}

	// 4. Respect explicit bearish baseSignal from AI / Consensus (unless already handled above)
	const baseSig = String(input.baseSignal || "").toLowerCase();
	if (baseSig === "strong_sell") {
		return {
			signal: "sell",
			label: "↓↓ Strong Sell",
			rating: 1,
			action: "Avoid / Exit Exposure",
			actionTone: "danger",
			reason: "Quantitative and consensus signals indicate high downside risk.",
			progressToTargetPct,
			remainingUpsidePct,
			diffFromEntryPct,
			isTargetAchieved: false,
			isStopLossHit: false,
		};
	}
	if (baseSig === "sell") {
		return {
			signal: "sell",
			label: "↓ Sell",
			rating: 2,
			action: "Reduce / Trim Position",
			actionTone: "danger",
			reason: "Technical/fundamental factors tilted bearish relative to benchmark.",
			progressToTargetPct,
			remainingUpsidePct,
			diffFromEntryPct,
			isTargetAchieved: false,
			isStopLossHit: false,
		};
	}

	// 5. Yield / Principal-Protected Fixed Deposits (never treat sl === entry as stop-loss breach)
	if (input.category === "fixed_deposits") {
		return {
			signal: confidence >= 80 ? "strong_buy" : "buy",
			label: confidence >= 80 ? "↑↑ Lock Rate" : "↑ Allocate · FD",
			rating: confidence >= 80 ? 5 : 4,
			action: "Lock Assured FD Rate",
			actionTone: confidence >= 80 ? "strong_positive" : "positive",
			reason:
				"Principal-protected fixed deposit offering stable accrued interest over selected tenure.",
			progressToTargetPct,
			remainingUpsidePct,
			diffFromEntryPct,
			isTargetAchieved: false,
			isStopLossHit: false,
		};
	}

	// 5b. Yield / Non-Spread Instruments (Bonds, Pre-IPO without directional spread)
	const hasDirectionalSpread =
		target > 0 && entry > 0 && Math.abs(target - entry) / entry >= 0.005;
	if (!hasDirectionalSpread) {
		if (confidence >= 82 || (input.baseRating ?? 0) >= 5) {
			return {
				signal: "strong_buy",
				label: "↑↑ Strong Buy",
				rating: 5,
				action: "Strong Buy · High Conviction",
				actionTone: "strong_positive",
				reason: "High conviction rating with strong income/fundamental parameters.",
				progressToTargetPct,
				remainingUpsidePct,
				diffFromEntryPct,
				isTargetAchieved: false,
				isStopLossHit: false,
			};
		}
		if (confidence >= 65 || (input.baseRating ?? 0) === 4) {
			return {
				signal: "buy",
				label: "↑ Buy",
				rating: 4,
				action: "Accumulate / Allocate",
				actionTone: "positive",
				reason: "Favorable risk-adjusted profile within target allocation limits.",
				progressToTargetPct,
				remainingUpsidePct,
				diffFromEntryPct,
				isTargetAchieved: false,
				isStopLossHit: false,
			};
		}
		return {
			signal: "hold",
			label: "↔ Hold",
			rating: 3,
			action: "Hold · Moderate Conviction",
			actionTone: "neutral",
			reason: "Maintain existing allocation; wait for stronger spread or yield catalyst.",
			progressToTargetPct,
			remainingUpsidePct,
			diffFromEntryPct,
			isTargetAchieved: false,
			isStopLossHit: false,
		};
	}

	// 6. Active Price-Tracked Instruments: Dynamic Zone + R:R + Conviction Analysis
	const prog = progressToTargetPct ?? 0;
	const remUp = remainingUpsidePct ?? 0;
	const diff = diffFromEntryPct ?? 0;
	const rsi = input.rsi != null && Number.isFinite(input.rsi) ? input.rsi : null;

	// Near Target (>= 82% of move complete, or >= 50% complete with < 2.5% upside remaining)
	if (prog >= 82 || (prog >= 50 && remUp > 0 && remUp < 2.5)) {
		if (prog >= 92 || (rsi !== null && rsi >= 74)) {
			return {
				signal: "book_profit",
				label: "Book Profit",
				rating: confidence >= 75 ? 4 : 3,
				action: isCredit
					? "Buy Back Spread · Lock Profit"
					: "Book Partial Profit · Trail SL",
				actionTone: "profit",
				reason: `${prog.toFixed(0)}% of target captured with ${remUp.toFixed(1)}% upside remaining — tighten trailing stop-loss.`,
				progressToTargetPct,
				remainingUpsidePct,
				diffFromEntryPct,
				isTargetAchieved: false,
				isStopLossHit: false,
			};
		}
		return {
			signal: "hold",
			label: "↔ Hold · Trail",
			rating: confidence >= 75 ? 4 : 3,
			action: isCredit
				? "Hold Short Spread · Trail SL"
				: "Hold · Trail Stop-Loss Higher",
			actionTone: "neutral",
			reason: `Strong run-up (+${diff.toFixed(1)}%) — hold existing position with a raised stop-loss rather than chasing fresh entry.`,
			progressToTargetPct,
			remainingUpsidePct,
			diffFromEntryPct,
			isTargetAchieved: false,
			isStopLossHit: false,
		};
	}

	// Check risk buffer above stop-loss (skip for principal-protected instruments)
	let slBufferSafe = true;
	if (!isPrincipalProtected && sl > 0 && entry > 0 && live > 0) {
		const initialRisk = isCredit ? Math.abs(sl - entry) : Math.abs(entry - sl);
		const remainingRisk = isCredit ? sl - live : live - sl;
		if (initialRisk > 0 && remainingRisk / initialRisk < 0.25) {
			slBufferSafe = false;
		}
	}

	// Near Stop-Loss Caution (< 25% of SL buffer remaining)
	if (!slBufferSafe) {
		return {
			signal: "hold",
			label: "↔ Caution · SL Near",
			rating: 2,
			action: isCredit
				? "Defend Spread · Near Stop-Loss"
				: "Hold Carefully · Near Stop-Loss",
			actionTone: "danger",
			reason: isCredit
				? "Spread cost-to-close is approaching stop-loss threshold — do not add short legs."
				: "Price is approaching stop-loss buffer — avoid averaging down unless support holds firmly.",
			progressToTargetPct,
			remainingUpsidePct,
			diffFromEntryPct,
			isTargetAchieved: false,
			isStopLossHit: false,
		};
	}

	// Derivative-Specific Risk Discipline (never advise equity-style "Accumulate on Dip" on F&O)
	if (input.category === "derivatives") {
		if (diff <= -5) {
			return {
				signal: "hold",
				label: isCredit ? "↔ Monitor · Spread Wide" : "↔ Hold · Watch SL",
				rating: diff <= -20 ? 2 : 3,
				action: isCredit
					? "Do Not Add · Respect Stop-Loss"
					: "Hold · Respect Stop-Loss (No Averaging)",
				actionTone: diff <= -15 ? "danger" : "neutral",
				reason: isCredit
					? `Credit spread moved ${diff.toFixed(1)}% against entry — monitor cost-to-close strictly versus stop-loss.`
					: `Option spread is ${diff.toFixed(1)}% below entry — never average down decaying F&O premiums.`,
				progressToTargetPct,
				remainingUpsidePct,
				diffFromEntryPct,
				isTargetAchieved: false,
				isStopLossHit: false,
			};
		}
		if (prog >= 35) {
			return {
				signal: "hold",
				label: isCredit ? "↔ Hold · Theta Decay" : "↔ Hold · In Profit",
				rating: 4,
				action: isCredit
					? "Hold Short Spread · Trail SL"
					: "Ride Spread · Trail Stop-Loss",
				actionTone: "positive",
				reason: isCredit
					? `Theta decay progressing (${prog.toFixed(0)}% of credit target captured) — hold with trailing stop-loss.`
					: `Spread moving favorably (${prog.toFixed(0)}% of target captured) — trail stop-loss to protect gains.`,
				progressToTargetPct,
				remainingUpsidePct,
				diffFromEntryPct,
				isTargetAchieved: false,
				isStopLossHit: false,
			};
		}
		if (isCredit) {
			return {
				signal: confidence >= 78 ? "strong_buy" : "buy",
				label: confidence >= 78 ? "⚡ Initiate · Credit" : "⚡ Sell Spread",
				rating: confidence >= 78 ? 5 : 4,
				action: "Initiate Credit Spread (1 Lot)",
				actionTone: confidence >= 78 ? "strong_positive" : "positive",
				reason: `Defined-risk credit spread (${Math.round(confidence)}% conviction) with positive theta decay profile.`,
				progressToTargetPct,
				remainingUpsidePct,
				diffFromEntryPct,
				isTargetAchieved: false,
				isStopLossHit: false,
			};
		}
		return {
			signal: confidence >= 78 ? "strong_buy" : "buy",
			label: confidence >= 78 ? "↑↑ Buy Spread" : "↑ Buy Spread",
			rating: confidence >= 78 ? 5 : 4,
			action: "Enter Debit Spread · Strict SL",
			actionTone: confidence >= 78 ? "strong_positive" : "positive",
			reason: `Defined-risk debit spread (${Math.round(confidence)}% conviction) in entry zone with strict combined SL.`,
			progressToTargetPct,
			remainingUpsidePct,
			diffFromEntryPct,
			isTargetAchieved: false,
			isStopLossHit: false,
		};
	}

	// Value Pullback / Entry Dip (-1.5% or more below entry, with safe SL buffer & healthy target upside)
	if (diff <= -1.5 && remUp >= 6) {
		if (confidence >= 76 && (rsi === null || rsi <= 65)) {
			return {
				signal: "strong_buy",
				label: "↑↑ Strong Buy",
				rating: 5,
				action: "Strong Buy · Value Dip Zone",
				actionTone: "strong_positive",
				reason: `Pullback of ${diff.toFixed(1)}% offers improved ${remUp.toFixed(1)}% upside above intact SL support.`,
				progressToTargetPct,
				remainingUpsidePct,
				diffFromEntryPct,
				isTargetAchieved: false,
				isStopLossHit: false,
			};
		}
		if (confidence >= 58) {
			return {
				signal: "buy",
				label: "↑ Buy · Dip",
				rating: 4,
				action: "Accumulate on Dip",
				actionTone: "positive",
				reason: `Available ${Math.abs(diff).toFixed(1)}% below reco price with ${remUp.toFixed(1)}% upside to target.`,
				progressToTargetPct,
				remainingUpsidePct,
				diffFromEntryPct,
				isTargetAchieved: false,
				isStopLossHit: false,
			};
		}
		return {
			signal: "hold",
			label: "↔ Hold",
			rating: 3,
			action: "Watch Support Before Adding",
			actionTone: "neutral",
			reason: "Below reco entry with moderate conviction — wait for reversal confirmation.",
			progressToTargetPct,
			remainingUpsidePct,
			diffFromEntryPct,
			isTargetAchieved: false,
			isStopLossHit: false,
		};
	}

	// Mid Run-Up (45% to 82% of target achieved)
	if (prog >= 45) {
		if (confidence >= 76 && remUp >= 7) {
			return {
				signal: "buy",
				label: "↑ Buy · Trend",
				rating: 4,
				action: "Ride Trend · Add on Dips",
				actionTone: "positive",
				reason: `Trend progressing well (+${diff.toFixed(1)}%) with +${remUp.toFixed(1)}% remaining target headroom.`,
				progressToTargetPct,
				remainingUpsidePct,
				diffFromEntryPct,
				isTargetAchieved: false,
				isStopLossHit: false,
			};
		}
		return {
			signal: "hold",
			label: "↔ Hold",
			rating: confidence >= 78 ? 4 : 3,
			action: "Hold · Trail Stop-Loss",
			actionTone: "neutral",
			reason: `${prog.toFixed(0)}% towards target (+${diff.toFixed(1)}% from entry) — hold core position.`,
			progressToTargetPct,
			remainingUpsidePct,
			diffFromEntryPct,
			isTargetAchieved: false,
			isStopLossHit: false,
		};
	}

	// Prime Entry Zone (within ±1.5% or early run < 45%)
	if (confidence >= 78 && remUp >= 10 && baseSig !== "hold") {
		return {
			signal: "strong_buy",
			label: "↑↑ Strong Buy",
			rating: 5,
			action: "Strong Buy · Prime Entry Zone",
			actionTone: "strong_positive",
			reason: `High conviction (${Math.round(confidence)}%) with +${remUp.toFixed(1)}% upside in active entry zone.`,
			progressToTargetPct,
			remainingUpsidePct,
			diffFromEntryPct,
			isTargetAchieved: false,
			isStopLossHit: false,
		};
	}

	if (confidence >= 60 && remUp >= 5 && baseSig !== "hold") {
		return {
			signal: "buy",
			label: "↑ Buy",
			rating: confidence >= 74 ? 4 : clampRating(input.baseRating ?? 4),
			action: Math.abs(diff) <= 1.5 ? "Buy · In Entry Zone" : "Buy / Accumulate",
			actionTone: "positive",
			reason: `Positive setup (${Math.round(confidence)}% confidence) with +${remUp.toFixed(1)}% target upside.`,
			progressToTargetPct,
			remainingUpsidePct,
			diffFromEntryPct,
			isTargetAchieved: false,
			isStopLossHit: false,
		};
	}

	return {
		signal: "hold",
		label: "↔ Hold",
		rating: confidence >= 75 ? 4 : confidence >= 55 ? 3 : 2,
		action: "Hold · Wait for Breakout",
		actionTone: "neutral",
		reason: "Balanced risk-reward; hold existing exposure pending stronger momentum confirmation.",
		progressToTargetPct,
		remainingUpsidePct,
		diffFromEntryPct,
		isTargetAchieved: false,
		isStopLossHit: false,
	};
}
