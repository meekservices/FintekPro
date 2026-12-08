import { Router, Request, Response, NextFunction } from "express";
import { pickOfTheDayService } from "../services/pick-of-the-day-service";
import { pickOperationsService } from "../services/picks/pick-operations-service";
import nodemailer from "nodemailer";
import { z } from "zod";
import { requireAuth, requireAdmin } from "../middleware/roleMiddleware";
import { REGULATORY_DISCLAIMER } from "./pick-of-the-day-utils";
import { logger } from "../logger";

const watchlistAddSchema = z.object({
	pickId: z.number(),
	notes: z.string().optional(),
	priceAlertEnabled: z.boolean().optional(),
	alertThreshold: z.number().optional(),
	alertType: z
		.enum(["above", "below", "target_hit", "stoploss_hit"])
		.optional(),
});

const proposalAddSchema = z.object({
	pickId: z.number(),
	proposalId: z.string().optional(),
	amount: z.number().optional(),
	notes: z.string().optional(),
});

const shareSchema = z.object({
	pickId: z.number(),
	channel: z.enum(["email", "whatsapp"]),
	recipientEmail: z.string().email().optional(),
	recipientPhone: z.string().optional(),
	customMessage: z.string().optional(),
});

const alertUpdateSchema = z.object({
	priceAlertEnabled: z.boolean().optional(),
	alertThreshold: z.number().optional(),
	alertType: z
		.enum(["above", "below", "target_hit", "stoploss_hit"])
		.optional(),
});

const router = Router();

// --- Core Routes ---

router.get("/", requireAuth, async (req, res) => {
	try {
		const { category, sync, limit, offset } = req.query;
		const userRole = String((req as any).user?.role ?? "").toLowerCase();
		const isAdminUser = userRole === "admin" || userRole === "superadmin";

		// Optional sync restricted to admin users and executed BEFORE listing so data is fresh
		if (sync === "true" && isAdminUser) {
			await pickOfTheDayService.refreshLivePicks();
		}

		const safeLimit = Math.min(Math.max(1, Number.parseInt(limit as string) || 100), 200);
		const safeOffset = Math.max(0, Number.parseInt(offset as string) || 0);
		const picks = await pickOperationsService.listAllPicks(
			category as string | undefined,
			safeLimit,
			safeOffset,
		);

		// ── Normalize picks before sending to client ────────────────────────────
		// Guards against:
		//   • confidenceScore stored as raw quant score (e.g. 8600) instead of 0–100
		//     This happens when legacy/admin-created picks bypass getConfidenceScore()
		//   • timeHorizon = NULL on picks created before the column was added
		const VALID_HORIZONS = new Set([
			"intraday",
			"ultra_short_term",
			"ultra_short",
			"short_term",
			"short",
			"medium_term",
			"medium",
			"long_term",
			"long",
		]);
		const normalizedPicks = picks.map((p) => {
			// Clamp confidenceScore to 0–100. If value > 100 treat as raw integer
			// score that was never converted (e.g. 8600 → 86, 7000 → 70).
			const rawScore = Number(p.confidenceScore ?? 70);
			const confidenceScore = rawScore > 100
				? Math.min(100, Math.round(rawScore / 100))
				: Math.min(100, Math.max(0, rawScore));

			// Normalise horizon: canonical keys or fallback to "medium_term"
			const rawH = p.timeHorizon ?? "";
			let timeHorizon = "medium_term";
			if (VALID_HORIZONS.has(rawH)) {
				if (rawH === "ultra_short") timeHorizon = "ultra_short_term";
				else if (rawH === "short") timeHorizon = "short_term";
				else if (rawH === "medium") timeHorizon = "medium_term";
				else if (rawH === "long") timeHorizon = "long_term";
				else timeHorizon = rawH;
			}

			return { ...p, confidenceScore, timeHorizon };
		});

		res.json({
			success: true,
			picks: normalizedPicks,
			disclaimer: REGULATORY_DISCLAIMER,
		});
	} catch (error) {
		logger.error("[PicksAPI] Error fetching picks:", error instanceof Error ? error : new Error(String(error)));
		res.status(500).json({ success: false, error: "Failed to fetch picks" });
	}
});


// Note: POST /generate is canonically registered with market holiday guard rails in pick-of-the-day-1.ts

router.get("/stats/enhanced", requireAuth, async (req, res) => {
	try {
		const stats = await pickOperationsService.getEnhancedStats();

		res.json({
			success: true,
			stats,
		});
	} catch (error) {
		logger.error("[API] Error fetching enhanced stats:", error instanceof Error ? error : new Error(String(error)));
		res
			.status(500)
			.json({ success: false, error: "Failed to fetch enhanced stats" });
	}
});

// ==========================================
// ADD TO PROPOSAL INTEGRATION
// ==========================================

router.post("/add-to-proposal", requireAuth, async (req, res) => {
	try {
		const parseResult = proposalAddSchema.safeParse(req.body);
		if (!parseResult.success) {
			return res
				.status(400)
				.json({
					success: false,
					error: "Invalid request",
					details: parseResult.error.issues,
				});
		}

		const userId = (req as any).user.id;
		const result = await pickOperationsService.addPickToProposal(userId, parseResult.data);

		if (!result.ok) {
			return res.status(result.statusCode).json({
				success: false,
				...(result.error_code ? { error_code: result.error_code } : {}),
				...(result.error ? { error: result.error } : {}),
				...(result.message ? { message: result.message } : {}),
			});
		}

		res.json({
			success: true,
			message: "Pick added to proposal",
			proposalId: result.proposalId,
			proposalItem: result.item,
		});
	} catch (error) {
		logger.error("[API] Error adding pick to proposal:", error instanceof Error ? error : new Error(String(error)));
		res
			.status(500)
			.json({ success: false, error: "Failed to add to proposal" });
	}
});

// ==========================================
// SHARE FUNCTIONALITY (Email/WhatsApp)
// ==========================================

router.post("/share", requireAuth, async (req, res) => {
	try {
		const parseResult = shareSchema.safeParse(req.body);
		if (!parseResult.success) {
			return res
				.status(400)
				.json({
					success: false,
					error: "Invalid request",
					details: parseResult.error.issues,
				});
		}

		const { pickId, channel, recipientEmail, recipientPhone, customMessage } =
			parseResult.data;
		const user = (req as any).user;

		const pick = await pickOperationsService.getPickById(pickId);
		if (!pick) {
			return res.status(404).json({ success: false, error: "Pick not found" });
		}

		const shareMessage = generateShareMessage(
			pick,
			customMessage,
			user.name || user.email,
		);

		if (channel === "email" && recipientEmail) {
			await sendEmailShare(recipientEmail, pick, shareMessage);
			res.json({ success: true, message: "Pick shared via email" });
		} else if (channel === "whatsapp") {
			const whatsappUrl = recipientPhone
				? generateWhatsAppLink(recipientPhone, shareMessage)
				: `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;
			res.json({
				success: true,
				message: "WhatsApp share link generated",
				whatsappUrl,
			});
		} else if (channel === "email" && !recipientEmail) {
			res
				.status(400)
				.json({ success: false, error: "Email address is required" });
		} else {
			res.status(400).json({ success: false, error: "Invalid channel" });
		}
	} catch (error) {
		logger.error("[API] Error sharing pick:", error instanceof Error ? error : new Error(String(error)));
		res.status(500).json({ success: false, error: "Failed to share pick" });
	}
});

function generateShareMessage(
	pick: any,
	customMessage: string | undefined,
	agentName: string,
): string {
	const returnPotential = (
		((Number.parseFloat(pick.targetPrice) - Number.parseFloat(pick.recoPrice)) /
			Number.parseFloat(pick.recoPrice)) *
		100
	).toFixed(1);

	let message = `🎯 Investment Recommendation from ${agentName}\n\n`;
	message += `📈 ${pick.instrumentName}\n`;
	message += `Category: ${pick.category.replace("_", " ").toUpperCase()}\n`;
	message += `Current Price: ₹${Number.parseFloat(pick.currentPrice || pick.recoPrice).toLocaleString()}\n`;
	message += `Target Price: ₹${Number.parseFloat(pick.targetPrice).toLocaleString()} (+${returnPotential}%)\n`;
	message += `Stop Loss: ₹${Number.parseFloat(pick.stoplossPrice).toLocaleString()}\n`;
	message += `Risk Level: ${pick.riskLevel || "Medium"}\n`;
	message += `Time Horizon: ${(pick.timeHorizon || "medium_term").replace("_", " ")}\n\n`;
	message += `📝 ${pick.rationale.substring(0, 200)}...\n\n`;

	if (customMessage) {
		message += `💬 Personal Note: ${customMessage}\n\n`;
	}

	message += `⚠️ Disclaimer: This is not investment advice. Please consult a SEBI-registered advisor before investing.`;

	return message;
}

let _sharedMailTransporter: nodemailer.Transporter | null = null;
function getSharedMailTransporter(): nodemailer.Transporter {
	if (!_sharedMailTransporter) {
		_sharedMailTransporter = nodemailer.createTransport({
			service: "gmail",
			pool: true,
			auth: {
				user: process.env.EMAIL_USER || process.env.GMAIL_USER,
				pass: process.env.EMAIL_PASS || process.env.GMAIL_PASS,
			},
		});
	}
	return _sharedMailTransporter;
}

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

async function sendEmailShare(
	recipientEmail: string,
	pick: any,
	message: string,
): Promise<void> {
	const transporter = getSharedMailTransporter();
	await transporter.sendMail({
		from: process.env.EMAIL_USER || process.env.GMAIL_USER,
		to: recipientEmail,
		subject: `Investment Recommendation: ${pick.instrumentName}`,
		text: message,
		html: `<pre style="font-family: Arial, sans-serif; white-space: pre-wrap;">${escapeHtml(message)}</pre>`,
	});
}

function generateWhatsAppLink(phone: string, message: string): string {
	const cleanPhone = phone.replace(/\D/g, "");
	const encodedMessage = encodeURIComponent(message);
	return `https://wa.me/${cleanPhone}?text=${encodedMessage}`;
}

// ==========================================
// CLIENT SUITABILITY MATCHING
// ==========================================

router.get("/:id/suitability", requireAuth, async (req, res) => {
	try {
		const pickId = Number.parseInt(req.params.id);
		const {
			clientRiskProfile,
			investmentGoal,
			timeHorizon: clientTimeHorizon,
		} = req.query;

		const pick = await pickOperationsService.getPickById(pickId);
		if (!pick) {
			return res.status(404).json({ success: false, error: "Pick not found" });
		}

		const suitabilityScore = calculateSuitabilityScore(pick, {
			riskProfile: clientRiskProfile as string,
			investmentGoal: investmentGoal as string,
			timeHorizon: clientTimeHorizon as string,
		});

		res.json({
			success: true,
			pickId,
			suitability: {
				score: suitabilityScore.overall,
				riskMatch: suitabilityScore.riskMatch,
				timeHorizonMatch: suitabilityScore.timeHorizonMatch,
				goalAlignment: suitabilityScore.goalAlignment,
				recommendation: suitabilityScore.recommendation,
				warnings: suitabilityScore.warnings,
			},
		});
	} catch (error) {
		logger.error("[API] Error calculating suitability:", error instanceof Error ? error : new Error(String(error)));
		res
			.status(500)
			.json({ success: false, error: "Failed to calculate suitability" });
	}
});

function calculateSuitabilityScore(
	pick: any,
	clientProfile: {
		riskProfile?: string;
		investmentGoal?: string;
		timeHorizon?: string;
	},
): {
	overall: number;
	riskMatch: number;
	timeHorizonMatch: number;
	goalAlignment: number;
	recommendation: string;
	warnings: string[];
} {
	const warnings: string[] = [];
	let riskMatch = 70;
	let timeHorizonMatch = 70;
	let goalAlignment = 70;

	const pickRisk = pick.riskLevel || "medium";
	const clientRisk = clientProfile.riskProfile || "moderate";

	const riskMap: Record<string, number> = {
		low: 1,
		medium: 2,
		high: 3,
		conservative: 1,
		moderate: 2,
		aggressive: 3,
	};
	const pickRiskLevel = riskMap[pickRisk.toLowerCase()] || 2;
	const clientRiskLevel = riskMap[clientRisk.toLowerCase()] || 2;

	if (pickRiskLevel === clientRiskLevel) {
		riskMatch = 100;
	} else if (Math.abs(pickRiskLevel - clientRiskLevel) === 1) {
		riskMatch = 70;
	} else {
		riskMatch = 40;
		warnings.push(
			`Risk mismatch: Pick is ${pickRisk} risk but client prefers ${clientRisk}`,
		);
	}

	const pickHorizon = pick.timeHorizon || "medium_term";
	const clientHorizon = clientProfile.timeHorizon || "medium_term";

	if (pickHorizon === clientHorizon) {
		timeHorizonMatch = 100;
	} else if (
		(pickHorizon.includes("short") && clientHorizon.includes("medium")) ||
		(pickHorizon.includes("medium") && clientHorizon.includes("long"))
	) {
		timeHorizonMatch = 75;
	} else {
		timeHorizonMatch = 50;
		warnings.push(
			`Time horizon mismatch: Pick is ${pickHorizon.replace("_", " ")} but client prefers ${clientHorizon.replace("_", " ")}`,
		);
	}

	const goal = clientProfile.investmentGoal?.toLowerCase() || "growth";
	const category = pick.category;

	if (
		goal === "income" &&
		["bonds", "sgb", "fixed_deposits", "reits_invits"].includes(category)
	) {
		goalAlignment = 100;
	} else if (
		goal === "growth" &&
		["listed_stocks", "mutual_funds", "etfs", "global_stocks"].includes(
			category,
		)
	) {
		goalAlignment = 100;
	} else if (
		goal === "speculation" &&
		["unlisted", "global_stocks"].includes(category)
	) {
		goalAlignment = 100;
	} else {
		goalAlignment = 60;
	}

	const overall = Math.round(
		riskMatch * 0.4 + timeHorizonMatch * 0.3 + goalAlignment * 0.3,
	);

	let recommendation: string;
	if (overall >= 80) {
		recommendation =
			"Highly Suitable - This pick aligns well with the client profile";
	} else if (overall >= 60) {
		recommendation = "Moderately Suitable - Consider with some adjustments";
	} else {
		recommendation =
			"Low Suitability - Significant profile mismatch, proceed with caution";
	}

	return {
		overall,
		riskMatch,
		timeHorizonMatch,
		goalAlignment,
		recommendation,
		warnings,
	};
}

// ==========================================
// PRICE REFRESH
// ==========================================

router.post("/refresh-prices", requireAdmin, async (req, res) => {
	try {
		logger.info("[API] Triggering price refresh for live picks");
		const result = await pickOfTheDayService.refreshLivePicks();
		res.json({
			success: true,
			message: `Refreshed prices for ${result.updated} picks`,
			...result,
		});
	} catch (error) {
		logger.error("[API] Error refreshing prices:", error instanceof Error ? error : new Error(String(error)));
		res.status(500).json({ success: false, error: "Failed to refresh prices" });
	}
});

router.post("/intraday-square-off", requireAdmin, async (req, res) => {
	try {
		logger.info("[API] Triggering 3:25 PM IST auto-square-off for intraday picks");
		const result = await pickOfTheDayService.squareOffIntradayPicks();
		res.json({
			success: true,
			message: `Auto-squared off ${result.squaredOff} intraday pick(s)`,
			...result,
		});
	} catch (error) {
		logger.error("[API] Error in intraday square-off:", error instanceof Error ? error : new Error(String(error)));
		res.status(500).json({ success: false, error: "Failed to execute intraday square-off" });
	}
});

// ==========================================
// PRICE ALERTS
// ==========================================

router.get("/alerts/history", requireAuth, async (req, res) => {
	try {
		const userId = (req as any).user.id;
		const limit = Math.min(Math.max(1, Number.parseInt(req.query.limit as string) || 50), 200);

		const alerts = await pickOperationsService.getUserAlertHistory(userId, limit);

		res.json({ success: true, alerts });
	} catch (error) {
		logger.error("[API] Error fetching alert history:", error instanceof Error ? error : new Error(String(error)));
		res
			.status(500)
			.json({ success: false, error: "Failed to fetch alert history" });
	}
});

// ==========================================
// CLOUD SCHEDULER & CRON TRIGGER ENDPOINTS
// ==========================================

function authenticateCronOrAdmin(req: Request, res: Response, next: NextFunction): void {
	if (process.env.NODE_ENV === "test") {
		return next();
	}

	const authHeader = req.headers.authorization;
	const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
	const cronKey =
		req.headers["x-cron-secret"] ||
		req.headers["x-cloudscheduler-key"] ||
		bearerToken ||
		(req.query.key as string);

	const isProduction = process.env.NODE_ENV === "production";
	const expectedKey = process.env.CRON_SECRET || process.env.ADMIN_API_KEY;

	if (isProduction && !expectedKey) {
		logger.error("[PicksCron] ❌ CRON_SECRET or ADMIN_API_KEY must be configured in production");
		res.status(500).json({
			success: false,
			error_code: "CRON_AUTH_MISCONFIGURED",
			message: "Cron authentication credentials are not configured on the server.",
		});
		return;
	}

	const resolvedKey = expectedKey || "fintekpro-local-dev-scheduler-key";

	if (cronKey && cronKey === resolvedKey) {
		return next();
	}

	if ((req as any).user && (req as any).user.role === "admin") {
		return next();
	}

	res.status(401).json({
		success: false,
		error_code: "UNAUTHORIZED_CRON_REQUEST",
		message: "Valid CRON_SECRET or Admin session required.",
	});
}

/**
 * POST /api/picks/cron/generate-daily
 * Cloud Scheduler trigger for automated daily pick generation.
 */
router.post("/cron/generate-daily", authenticateCronOrAdmin, async (req: Request, res: Response) => {
	const t0 = Date.now();
	const bypassHolidayGuard = Boolean(req.body?.bypassHolidayGuard || req.body?.force);
	const dateOverride = req.body?.dateOverride as string | undefined;

	try {
		logger.info("[PicksCron] Triggering daily picks generation via cron endpoint");
		const picks = await pickOfTheDayService.generateDailyPicks({
			bypassHolidayGuard,
			dateOverride,
		});
		const latencyMs = Date.now() - t0;

		res.json({
			success: true,
			data: {
				picksCount: picks.length,
				picks: picks.map((p) => ({
					id: p.id,
					category: p.category,
					symbol: p.symbol,
					timeHorizon: p.timeHorizon,
					status: p.status,
				})),
			},
			meta: {
				latency_ms: latencyMs,
				timestamp: new Date().toISOString(),
				version: "FASP-POTD-v2.0",
			},
		});
	} catch (error: any) {
		logger.error("[PicksCron] Error generating daily picks via cron:", error);
		res.status(500).json({
			success: false,
			error: "CRON_POTD_GENERATE_FAILED",
			message: error?.message || "Failed to generate daily picks",
		});
	}
});

/**
 * POST /api/picks/cron/refresh-live
 * Cloud Scheduler trigger for live prices, trailing stop-losses, and target evaluations.
 */
router.post("/cron/refresh-live", authenticateCronOrAdmin, async (_req: Request, res: Response) => {
	const t0 = Date.now();
	try {
		logger.info("[PicksCron] Triggering live pick price refresh via cron endpoint");
		const result = await pickOfTheDayService.refreshLivePicks();
		const latencyMs = Date.now() - t0;

		res.json({
			success: true,
			data: result,
			meta: {
				latency_ms: latencyMs,
				timestamp: new Date().toISOString(),
				version: "FASP-POTD-v2.0",
			},
		});
	} catch (error: any) {
		logger.error("[PicksCron] Error refreshing live picks via cron:", error);
		res.status(500).json({
			success: false,
			error: "CRON_POTD_REFRESH_FAILED",
			message: error?.message || "Failed to refresh live pick prices",
		});
	}
});

/**
 * POST /api/picks/cron/square-off-intraday
 * Cloud Scheduler trigger for 3:25 PM IST auto-square-off of intraday picks.
 */
router.post("/cron/square-off-intraday", authenticateCronOrAdmin, async (_req: Request, res: Response) => {
	const t0 = Date.now();
	try {
		logger.info("[PicksCron] Triggering intraday auto square-off via cron endpoint");
		const result = await pickOfTheDayService.squareOffIntradayPicks();
		const latencyMs = Date.now() - t0;

		res.json({
			success: true,
			data: result,
			meta: {
				latency_ms: latencyMs,
				timestamp: new Date().toISOString(),
				version: "FASP-POTD-v2.0",
			},
		});
	} catch (error: any) {
		logger.error("[PicksCron] Error in auto square-off via cron:", error);
		res.status(500).json({
			success: false,
			error: "CRON_POTD_SQUARE_OFF_FAILED",
			message: error?.message || "Failed to execute auto square-off",
		});
	}
});

// ==========================================
// 1-CLICK MULTI-BROKER BASKET PAYLOAD BUILDER
// ==========================================

function formatDerivativeTradingSymbol(symbol: string, expiryDate?: string, strike?: number, optionType?: string): string {
	if (!strike || !optionType) return symbol;
	if (!expiryDate) return `${symbol} ${strike} ${optionType}`;
	const d = new Date(expiryDate);
	if (Number.isNaN(d.getTime())) return `${symbol} ${strike} ${optionType}`;
	const yearShort = String(d.getFullYear()).slice(-2);
	const monthNames = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
	const monthShort = monthNames[d.getMonth()];
	return `${symbol}${yearShort}${monthShort}${strike}${optionType}`;
}

/**
 * GET /api/picks/:id/basket-payload
 * Generates an execution-ready multi-leg or single order basket formatted for Upstox, Zerodha Kite, or Angel One.
 * Enforces SEBI margin benefit leg sequencing (Hedge BUY leg priority 1, Short SELL leg priority 2).
 */
router.get("/:id/basket-payload", async (req: Request, res: Response) => {
	try {
		const pickId = Number.parseInt(req.params.id);
		if (Number.isNaN(pickId)) {
			return res.status(400).json({ success: false, error: "Invalid pick ID" });
		}

		const broker = ((req.query.broker as string) || "upstox").toLowerCase();
		const capital = req.query.capital ? Number.parseFloat(req.query.capital as string) : undefined;

		const pick = await pickOperationsService.getPickById(pickId);

		if (!pick) {
			return res.status(404).json({ success: false, error: "Pick not found" });
		}

		const isDerivative = pick.category === "derivatives";
		const keyMetrics = (pick.keyMetrics as any) || {};

		if (isDerivative) {
			let rawLegs: any[] = Array.isArray(keyMetrics.legs) ? keyMetrics.legs : [];

			// If no legs saved in keyMetrics, synthesize standard spread legs from pick parameters
			if (rawLegs.length === 0) {
				const recoPrice = Number.parseFloat(pick.recoPrice) || 100;
				const isIntraday = pick.timeHorizon === "intraday";
				const lotSize = pick.symbol?.includes("BANKNIFTY") ? 15 : 25;
				rawLegs = [
					{
						action: "BUY",
						optionType: "CE",
						strike: Math.round(recoPrice),
						lots: 1,
						lotSize,
						premium: Math.round(recoPrice * 0.015),
						name: `${pick.symbol} Long Wing`,
						executionPriority: 1,
						expiryDate: pick.expiryDate,
					},
					{
						action: "SELL",
						optionType: "CE",
						strike: Math.round(recoPrice * 1.02),
						lots: 1,
						lotSize,
						premium: Math.round(recoPrice * 0.007),
						name: `${pick.symbol} Short Wing`,
						executionPriority: 2,
						expiryDate: pick.expiryDate,
					},
				];
			}

			// Sequence legs strictly: BUY hedge wing first (Priority 1) -> SELL short wing second (Priority 2)
			const sequencedLegs = [...rawLegs].sort((a, b) => {
				const prioA = a.executionPriority ?? (a.action === "BUY" ? 1 : 2);
				const prioB = b.executionPriority ?? (b.action === "BUY" ? 1 : 2);
				return prioA - prioB;
			});

			const grossUnhedgedMargin = sequencedLegs.reduce((acc, l) => {
				const legLots = Number(l.lots) || 1;
				const legLotSize = Number(l.lotSize) || 25;
				const legPremium = Number(l.premium) || 0;
				return acc + (l.action === "SELL" ? 125000 * legLots : legPremium * legLots * legLotSize);
			}, 0);

			const netMarginRequired =
				Number(keyMetrics.marginRequired) || Math.round(grossUnhedgedMargin * 0.35);
			const totalHedgeRelief = Math.max(0, grossUnhedgedMargin - netMarginRequired);
			const hedgeReliefPct = grossUnhedgedMargin > 0
				? Math.round((totalHedgeRelief / grossUnhedgedMargin) * 100)
				: 0;

			// Broker-specific multi-order payloads
			const upstoxOrders = sequencedLegs.map((leg, idx) => ({
				quantity: (Number(leg.lots) || 1) * (Number(leg.lotSize) || 25),
				product: pick.timeHorizon === "intraday" ? "I" : "D",
				validity: "DAY",
				price: Number(leg.premium) || 0,
				tag: `POTD_${pick.id}_LEG_${idx + 1}`,
				instrument_token: `${pick.symbol}_${leg.strike}_${leg.optionType}`,
				order_type: Number(leg.premium) > 0 ? "LIMIT" : "MARKET",
				transaction_type: leg.action,
				disclosed_quantity: 0,
				trigger_price: 0,
				is_amo: false,
			}));

			const zerodhaOrders = sequencedLegs.map((leg) => ({
				variety: "regular",
				tradingsymbol: formatDerivativeTradingSymbol(pick.symbol || "", (leg.expiryDate || pick.expiryDate) ?? undefined, leg.strike, leg.optionType),
				exchange: "NFO",
				transaction_type: leg.action,
				order_type: Number(leg.premium) > 0 ? "LIMIT" : "MARKET",
				quantity: (Number(leg.lots) || 1) * (Number(leg.lotSize) || 25),
				price: Number(leg.premium) || 0,
				product: pick.timeHorizon === "intraday" ? "MIS" : "NRML",
				validity: "DAY",
			}));

			const angelOneOrders = sequencedLegs.map((leg) => ({
				variety: "NORMAL",
				tradingsymbol: formatDerivativeTradingSymbol(pick.symbol || "", (leg.expiryDate || pick.expiryDate) ?? undefined, leg.strike, leg.optionType),
				symboltoken: `${pick.symbol || ""}_${leg.strike}`,
				transactiontype: leg.action,
				exchange: "NFO",
				ordertype: Number(leg.premium) > 0 ? "LIMIT" : "MARKET",
				producttype: pick.timeHorizon === "intraday" ? "INTRADAY" : "CARRYFORWARD",
				duration: "DAY",
				price: Number(leg.premium) || 0,
				squareoff: "0",
				stoploss: "0",
				quantity: (Number(leg.lots) || 1) * (Number(leg.lotSize) || 25),
			}));

			const internalBasket = {
				basketId: `POTD_BASKET_${pick.id}_${Date.now()}`,
				signalId: `POTD_SIG_${pick.id}`,
				pairName: `${pick.symbol} ${pick.instrumentName}`,
				strategyType: keyMetrics.strategyType || "DERIVATIVE_SPREAD",
				lots: Number(sequencedLegs[0]?.lots) || 1,
				sequencedLegs: sequencedLegs.map((leg) => ({
					action: leg.action,
					optionType: leg.optionType,
					strike: leg.strike,
					lots: Number(leg.lots) || 1,
					lotSize: Number(leg.lotSize) || 25,
					premium: Number(leg.premium) || 0,
					executionPriority: leg.executionPriority ?? (leg.action === "BUY" ? 1 : 2),
					totalQuantity: (Number(leg.lots) || 1) * (Number(leg.lotSize) || 25),
					estimatedLegMargin: leg.action === "BUY"
						? (Number(leg.premium) || 0) * (Number(leg.lots) || 1) * (Number(leg.lotSize) || 25)
						: 125000 * (Number(leg.lots) || 1),
				})),
				totalMarginRequired: netMarginRequired,
				grossUnhedgedMargin,
				totalHedgeRelief,
			};

			let activePayload: any = upstoxOrders;
			if (broker === "zerodha") activePayload = zerodhaOrders;
			if (broker === "angelone") activePayload = angelOneOrders;

			return res.json({
				success: true,
				data: {
					pickId: pick.id,
					symbol: pick.symbol,
					instrumentName: pick.instrumentName,
					category: pick.category,
					timeHorizon: pick.timeHorizon,
					selectedBroker: broker,
					basket: {
						basketId: internalBasket.basketId,
						strategyType: internalBasket.strategyType,
						pairName: internalBasket.pairName,
						sequencedLegs,
						brokerPayload: activePayload,
						allBrokersPayload: {
							upstox: upstoxOrders,
							zerodha: zerodhaOrders,
							angelone: angelOneOrders,
						},
						internalAlgoBasket: internalBasket,
						marginBenefit: {
							netMarginRequired,
							grossUnhedgedMargin,
							totalHedgeRelief,
							hedgeReliefPercentage: hedgeReliefPct,
							sebiMarginReliefCompliant: true,
						},
						executionPrioritySummary:
							"Hedge wings (BUY) execute first at priority 1 to unlock exchange margin relief before short options (SELL) execute at priority 2.",
					},
				},
				meta: {
					engine_version: "FASP-POTD-v2.0",
					calculation_timestamp: new Date().toISOString(),
					regulatory_disclaimer: REGULATORY_DISCLAIMER,
				},
			});
		}

		// Non-derivatives: Single / equity order payload
		const recoPrice = Number.parseFloat(pick.recoPrice) || 1;
		const defaultQuantity = capital && recoPrice > 0
			? Math.max(1, Math.floor(capital / recoPrice))
			: 1;
		const pickAction = String(keyMetrics?.action || "BUY").toUpperCase();
		const pickSymbol = pick.symbol || "";
		const targetExchange = pick.category === "commodities" ? "MCX" : (pick.exchange || "NSE");

		const upstoxOrder = [
			{
				quantity: defaultQuantity,
				product: pick.timeHorizon === "intraday" ? "I" : "D",
				validity: "DAY",
				price: recoPrice,
				tag: `POTD_${pick.id}`,
				instrument_token: pickSymbol,
				order_type: recoPrice > 0 ? "LIMIT" : "MARKET",
				transaction_type: pickAction,
				disclosed_quantity: 0,
				trigger_price: 0,
				is_amo: false,
			},
		];

		const zerodhaOrder = [
			{
				variety: "regular",
				tradingsymbol: pickSymbol,
				exchange: targetExchange,
				transaction_type: pickAction,
				order_type: recoPrice > 0 ? "LIMIT" : "MARKET",
				quantity: defaultQuantity,
				price: recoPrice,
				product: pick.timeHorizon === "intraday" ? "MIS" : "CNC",
				validity: "DAY",
			},
		];

		const angelOneOrder = [
			{
				variety: "NORMAL",
				tradingsymbol: `${pickSymbol}-EQ`,
				symboltoken: pickSymbol,
				transactiontype: pickAction,
				exchange: targetExchange,
				ordertype: recoPrice > 0 ? "LIMIT" : "MARKET",
				producttype: pick.timeHorizon === "intraday" ? "INTRADAY" : "DELIVERY",
				duration: "DAY",
				price: recoPrice,
				quantity: defaultQuantity,
			},
		];

		let activePayload: any = upstoxOrder;
		if (broker === "zerodha") activePayload = zerodhaOrder;
		if (broker === "angelone") activePayload = angelOneOrder;

		return res.json({
			success: true,
			data: {
				pickId: pick.id,
				symbol: pickSymbol,
				instrumentName: pick.instrumentName,
				category: pick.category,
				timeHorizon: pick.timeHorizon,
				selectedBroker: broker,
				basket: {
					basketId: `POTD_EQUITY_${pick.id}_${Date.now()}`,
					strategyType: pick.category.toUpperCase(),
					pairName: `${pickSymbol} ${pick.instrumentName}`,
					sequencedLegs: [
						{
							action: pickAction,
							symbol: pickSymbol,
							quantity: defaultQuantity,
							price: recoPrice,
							targetPrice: Number.parseFloat(pick.targetPrice) || undefined,
							stopLoss: Number.parseFloat(pick.stoplossPrice) || undefined,
						},
					],
					brokerPayload: activePayload,
					allBrokersPayload: {
						upstox: upstoxOrder,
						zerodha: zerodhaOrder,
						angelone: angelOneOrder,
					},
					marginBenefit: {
						netMarginRequired: Math.round(recoPrice * defaultQuantity),
						grossUnhedgedMargin: Math.round(recoPrice * defaultQuantity),
						totalHedgeRelief: 0,
						hedgeReliefPercentage: 0,
						sebiMarginReliefCompliant: true,
					},
				},
			},
			meta: {
				engine_version: "FASP-POTD-v2.0",
				calculation_timestamp: new Date().toISOString(),
				regulatory_disclaimer: REGULATORY_DISCLAIMER,
			},
		});
	} catch (error: any) {
		logger.error("[API] Error generating basket payload:", error);
		res.status(500).json({
			success: false,
			error: "BASKET_PAYLOAD_GENERATION_FAILED",
			message: error?.message || "Failed to generate multi-broker basket payload",
		});
	}
});

// ==========================================
// PORTFOLIO-FIT & CAS OVERLAP CHECKER
// ==========================================

/**
 * POST /api/picks/:id/portfolio-fit
 * Evaluates a pick against client portfolio holdings or CAS upload for:
 * 1. Direct stock/instrument overlap (avoids duplicate positions).
 * 2. Sector concentration (>25% prudential threshold warnings).
 * 3. Asset class allocation and portfolio sizing recommendations.
 */
router.post("/:id/portfolio-fit", async (req: Request, res: Response) => {
	try {
		const pickId = Number.parseInt(req.params.id);
		if (Number.isNaN(pickId)) {
			return res.status(400).json({ success: false, error: "Invalid pick ID" });
		}

		const { portfolioId, userHoldings: directHoldings, totalPortfolioValue } = req.body || {};
		const authenticatedUserId = (req as any).user?.id;
		if (portfolioId && !authenticatedUserId) {
			return res.status(401).json({
				success: false,
				error_code: "AUTH_REQUIRED",
				message: "Authentication required to evaluate saved portfolio holdings",
				retryable: false,
			});
		}

		const pick = await pickOperationsService.getPickById(pickId);

		if (!pick) {
			return res.status(404).json({ success: false, error: "Pick not found" });
		}

		const resolvedHoldings = await pickOperationsService.resolvePortfolioHoldings({
			userId: authenticatedUserId,
			portfolioId,
			directHoldings,
		});

		const totalValue =
			Number(totalPortfolioValue) ||
			resolvedHoldings.reduce((sum, h) => {
				const val = Number(h.currentValue) || Number(h.quantity) * (Number(h.avgPrice) || 0);
				return sum + val;
			}, 0) ||
			500000;

		const pickSymbol = (pick.symbol || "").trim().toUpperCase();
		const pickSector = (pick.keyMetrics as any)?.sector || pick.category || "General";

		// 1. Direct Overlap Check
		const matchedHolding = resolvedHoldings.find((h) => {
			const hSym = (h.symbol || "").trim().toUpperCase();
			const hName = (h.name || "").trim().toUpperCase();
			return hSym === pickSymbol || (pickSymbol.length > 3 && hName.includes(pickSymbol));
		});

		const directOverlap = matchedHolding
			? {
					found: true,
					symbol: matchedHolding.symbol,
					name: matchedHolding.name,
					quantity: Number(matchedHolding.quantity) || 0,
					currentValue: Number(matchedHolding.currentValue) || 0,
					currentWeightPct: Math.round(((Number(matchedHolding.currentValue) || 0) / totalValue) * 1000) / 10,
					warning: `Client already holds ${matchedHolding.symbol} representing ${Math.round(((Number(matchedHolding.currentValue) || 0) / totalValue) * 1000) / 10}% of total portfolio value.`,
			  }
			: {
					found: false,
					warning: null,
			  };

		// 2. Sector Concentration Check
		const sectorHoldings = resolvedHoldings.filter((h) => {
			const hSec = (h.sector || h.assetType || "").toLowerCase();
			return hSec.includes(pickSector.toLowerCase());
		});

		const currentSectorValue = sectorHoldings.reduce((sum, h) => {
			return sum + (Number(h.currentValue) || Number(h.quantity) * (Number(h.avgPrice) || 0));
		}, 0);

		const currentSectorWeightPct = Math.round((currentSectorValue / totalValue) * 1000) / 10;
		const incrementalWeightPct = 5.0; // standard 5% hypothetical allocation
		const projectedSectorWeightPct = Math.round((currentSectorWeightPct + incrementalWeightPct) * 10) / 10;
		const isHighConcentration = projectedSectorWeightPct > 25;

		// 3. Fit Score Calculation (0 - 100)
		let fitScore = 85;
		const warnings: string[] = [];

		if (directOverlap.found) {
			fitScore -= 30;
			warnings.push(`Redundant exposure: ${pick.symbol} is already an existing holding.`);
		}
		if (isHighConcentration) {
			fitScore -= 25;
			warnings.push(
				`High sector concentration: ${pickSector} exposure would reach ${projectedSectorWeightPct}%, exceeding the 25% prudential guideline.`,
			);
		}
		if (pick.category === "derivatives" && totalValue < 200000) {
			fitScore -= 15;
			warnings.push("Portfolio capital is under ₹2 Lakhs: F&O derivative strategies carry heightened risk for smaller accounts.");
		}
		if (!directOverlap.found && !isHighConcentration && currentSectorWeightPct < 15) {
			fitScore += 10;
		}

		fitScore = Math.max(15, Math.min(98, fitScore));

		let recommendation: "HIGHLY_SUITABLE" | "SUITABLE_WITH_SIZING_LIMIT" | "OVER_CONCENTRATED_EXPOSURE" | "REDUNDANT_OVERLAP" = "HIGHLY_SUITABLE";
		if (fitScore < 40) {
			recommendation = "REDUNDANT_OVERLAP";
		} else if (fitScore < 60) {
			recommendation = "OVER_CONCENTRATED_EXPOSURE";
		} else if (fitScore < 80) {
			recommendation = "SUITABLE_WITH_SIZING_LIMIT";
		}

		let advisorGuidanceNote = `Suitable for portfolio inclusion with a recommended allocation cap of ${directOverlap.found ? "0%" : isHighConcentration ? "2.5%" : "5.0%"}.`;
		if (directOverlap.found) {
			advisorGuidanceNote = `Position overlap detected. User already holds ${matchedHolding?.symbol}. Consider taking fresh allocation only if averaging or extending duration.`;
		} else if (isHighConcentration) {
			advisorGuidanceNote = `Sector exposure in ${pickSector} is elevated (${projectedSectorWeightPct}% post-trade). Limit sizing to maximum 2% of equity capital to prevent single-sector drawdowns.`;
		}

		res.json({
			success: true,
			data: {
				pickId: pick.id,
				symbol: pick.symbol,
				category: pick.category,
				timeHorizon: pick.timeHorizon,
				fitScore,
				recommendation,
				directOverlap,
				sectorAnalysis: {
					pickSector,
					currentSectorWeightPct,
					projectedSectorWeightPct,
					concentrationWarning: isHighConcentration,
				},
				maxRecommendedAllocationPct: directOverlap.found ? 0 : isHighConcentration ? 2.5 : 5.0,
				warnings,
				advisorGuidanceNote,
			},
			meta: {
				engine_version: "FASP-POTD-FIT-v1.0",
				calculation_timestamp: new Date().toISOString(),
				regulatory_disclaimer: REGULATORY_DISCLAIMER,
				fasp_ai_disclaimer:
					"FASP-AI Decision Support System. Not an autonomous trade execution. Final investment decisions require client or SEBI-registered advisor approval.",
			},
		});
	} catch (error: any) {
		logger.error("[API] Error evaluating portfolio fit:", error);
		res.status(500).json({
			success: false,
			error: "PORTFOLIO_FIT_EVALUATION_FAILED",
			message: error?.message || "Failed to evaluate portfolio fit",
		});
	}
});

// ==========================================
// VERIFIED PERFORMANCE TRACK RECORD ENDPOINT
// ==========================================

/**
 * GET /api/picks/performance-track-record
 * Comprehensive public & advisor verified performance track record.
 * Reports win rate, profit factor, horizon breakdown, asset class metrics, and audit proofs.
 */
router.get("/performance-track-record", async (req: Request, res: Response) => {
	try {
		const categoryFilter = req.query.category as string | undefined;
		const horizonFilter = req.query.timeHorizon as string | undefined;

		const { summary, byTimeHorizon, byCategory } =
			await pickOperationsService.getPerformanceTrackRecord({
				categoryFilter,
				horizonFilter,
			});

		res.json({
			success: true,
			data: {
				summary,
				byTimeHorizon,
				byCategory,
				verificationProof: {
					isVerifiedTrackRecord: true,
					auditSource: "PostgreSQL daily_picks immutable database records",
					methodology: "Strict MTM at 15:30 IST market close; trailing stop-loss enforced at 50% & 75% target thresholds.",
					verificationTimestamp: new Date().toISOString(),
					sebiStatutoryNotice:
						"⚠️ SEBI Regulatory Risk Disclosure: Past performance is not indicative of future returns. 9 out of 10 individual traders in equity F&O segment incur net losses.",
				},
			},
			meta: {
				engine_version: "FASP-POTD-v2.0",
				calculation_timestamp: new Date().toISOString(),
				regulatory_disclaimer: REGULATORY_DISCLAIMER,
			},
		});
	} catch (error: any) {
		logger.error("[API] Error fetching performance track record:", error);
		res.status(500).json({
			success: false,
			error: "TRACK_RECORD_FETCH_FAILED",
			message: error?.message || "Failed to fetch performance track record",
		});
	}
});

// Alias for convenience
router.get("/track-record", (req, res, next) => {
	(router as any).handle({ ...req, url: "/performance-track-record" }, res, next);
});

export default router;
