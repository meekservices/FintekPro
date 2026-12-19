/**
 * E*TRADE from Morgan Stanley — RSU / ESPP Stock Plan & Schedule FA Tax Sync API
 *
 * Endpoints:
 *   GET  /api/etrade-stock-plan/capabilities            - Active connector channels (OAuth / Aggregator / Statement Import)
 *   GET  /api/etrade-stock-plan/accounts                - Paginated list of linked E*TRADE accounts (masked)
 *   POST /api/etrade-stock-plan/accounts/link           - Link an E*TRADE Stock Plan account
 *   POST /api/etrade-stock-plan/oauth/request-token     - Step 1: Begin E*TRADE OAuth 1.0a authorization
 *   POST /api/etrade-stock-plan/oauth/exchange-token    - Step 2: Exchange verifier code & store encrypted tokens
 *   POST /api/etrade-stock-plan/accounts/:id/sync       - Sync live positions via E*TRADE OAuth API
 *   GET  /api/etrade-stock-plan/lots                    - Paginated RSU / ESPP / ESOP lots
 *   POST /api/etrade-stock-plan/accounts/:id/lots/import - Idempotently import RSU/ESPP lots (Statement/Aggregator)
 *   POST /api/etrade-stock-plan/schedule-fa             - Generate deterministic ITR Schedule FA (Table A3) & Form 67 report
 *   POST /api/etrade-stock-plan/advisory/concentration  - FASP-AI v1.0 Employer Concentration Risk Decision-Support
 *
 * Strict layered architecture (GCR v1.0):
 *   Routes perform auth + Zod validation only and delegate all business logic to services.
 */

import { Router, Request, Response } from "express";
import { z } from "zod";
import { logger } from "../logger";
import { etradeClient } from "../services/etrade/etradeClient";
import { etradeSyncService } from "../services/etrade/etradeSyncService";
import { parseEtradeStatementCsv } from "../services/etrade/etradeCsvParser";
import {
	snaptradeService,
	SUPPORTED_SNAPTRADE_BROKERS,
} from "../services/etrade/snaptradeService";
import { requireSnaptradeEntitlement } from "../services/etrade/snaptradeEntitlementGuard";
import { alpacaAcatsService } from "../services/alpaca/funding/alpacaAcatsService";
import {
	etradeScheduleFaEngine,
	SCHEDULE_FA_ENGINE_VERSION,
} from "../services/etrade/etradeScheduleFaEngine";

const router = Router();
const API_VERSION = "1.0.0";

function getAuthenticatedUserId(req: Request): string | null {
	const user = (req as Request & { user?: { id?: string } }).user;
	return user?.id ? String(user.id) : null;
}

function sendSuccess<T>(res: Response, data: T, statusCode = 200) {
	return res.status(statusCode).json({
		success: true,
		data,
		meta: {
			timestamp: new Date().toISOString(),
			version: API_VERSION,
		},
	});
}

function sendError(
	res: Response,
	statusCode: number,
	errorCode: string,
	message: string,
	retryable = false,
) {
	return res.status(statusCode).json({
		success: false,
		error: {
			error_code: errorCode,
			message,
			retryable,
		},
		meta: {
			timestamp: new Date().toISOString(),
			version: API_VERSION,
		},
	});
}

// ==================== ZOD VALIDATION SCHEMAS ====================

const linkAccountSchema = z.object({
	connectionMode: z
		.enum(["ETRADE_OAUTH", "AGGREGATOR_SNAPTRADE", "STATEMENT_IMPORT"])
		.default("STATEMENT_IMPORT"),
	accountNumber: z.string().min(4).max(64),
	accountName: z.string().min(1).max(150).optional(),
	accountType: z
		.enum(["STOCK_PLAN", "INDIVIDUAL_BROKERAGE", "JOINT"])
		.default("STOCK_PLAN"),
	employerName: z.string().max(150).optional(),
	employerTicker: z.string().min(1).max(16).optional(),
	etradeAccountIdKey: z.string().max(128).optional(),
	aggregatorProvider: z.string().max(40).optional(),
	aggregatorAccountId: z.string().max(128).optional(),
	w8benSubmittedAt: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
});

const exchangeTokenSchema = z.object({
	accountId: z.string().min(1),
	requestToken: z.string().min(1),
	requestTokenSecret: z.string().min(1),
	verifierCode: z.string().min(1).max(32),
});

const importLotsSchema = z.object({
	lots: z
		.array(
			z.object({
				symbol: z.string().min(1).max(16),
				companyName: z.string().max(150).optional(),
				isin: z.string().max(20).optional(),
				grantType: z
					.enum(["RSU", "ESPP", "NQSO", "ISO", "OPEN_MARKET"])
					.default("RSU"),
				grantNumber: z.string().max(64).optional(),
				externalLotId: z.string().max(128).optional(),
				acquisitionDate: z.string().min(8),
				quantity: z.number().positive(),
				costBasisPerShareUsd: z.number().min(0),
				currentPriceUsd: z.number().min(0).optional(),
				peakPriceUsdCalendarYear: z.number().min(0).optional(),
				closingPriceUsdCalendarYear: z.number().min(0).optional(),
				dividendsReceivedUsd: z.number().min(0).optional(),
				usTaxWithheldUsd: z.number().min(0).optional(),
				saleProceedsUsd: z.number().min(0).optional(),
				sbiTtRateAcquisition: z.number().positive().optional(),
				sbiTtRatePeak: z.number().positive().optional(),
				sbiTtRateClosing: z.number().positive().optional(),
				isSold: z.boolean().optional(),
				idempotencyKey: z.string().max(128).optional(),
			}),
		)
		.min(1)
		.max(500),
});

const scheduleFaSchema = z.object({
	calendarYear: z.number().int().min(2020).max(2035),
	defaultSbiTtRateInrPerUsd: z.number().positive().default(85.5),
	accountId: z.string().min(1).optional(),
	persist: z.boolean().default(true),
	idempotencyKey: z.string().max(128).optional(),
});

const concentrationAdvisorySchema = z.object({
	risk_profile: z.enum(["conservative", "moderate", "aggressive"]),
	investment_horizon: z.enum(["short_term", "medium_term", "long_term"]),
	user_segment: z.enum(["retail", "hni", "uhni", "nri"]),
	totalLiquidNetWorthInr: z.number().positive(),
	usdInrRate: z.number().positive().default(85.5),
	accountId: z.string().min(1).optional(),
});

const parseCsvSchema = z.object({
	csvText: z.string().min(10).max(2_000_000),
	defaultSymbol: z.string().min(1).max(16).optional(),
	defaultCompanyName: z.string().max(150).optional(),
	dryRun: z.boolean().default(false),
});

const snaptradeConnectSchema = z.object({
	broker: z.enum(SUPPORTED_SNAPTRADE_BROKERS).optional(),
	customRedirect: z.string().url().optional(),
});

const inboundAcatsSchema = z.object({
	contraBrokerId: z.string().min(2).max(64),
	dtcNumber: z.string().regex(/^\d{4}$/).optional(),
	contraAccountNumber: z.string().min(4).max(64),
	transferAll: z.boolean().default(true),
	assets: z
		.array(
			z.object({
				symbol: z.string().min(1).max(16),
				quantity: z.number().int().positive(),
			}),
		)
		.optional(),
	acknowledgedWholeSharesOnly: z.boolean(),
	acknowledgedOutboundFeeBuffer: z.boolean(),
});

const paginationSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	accountId: z.string().optional(),
});

// ==================== ROUTES ====================

/**
 * GET /api/etrade-stock-plan/capabilities
 * Returns active integration modes and Morgan Stanley / E*TRADE connector readiness.
 */
router.get("/capabilities", (_req: Request, res: Response) => {
	const data = etradeSyncService.getConnectorCapabilities();
	return sendSuccess(res, {
		...data,
		scheduleFaEngineVersion: SCHEDULE_FA_ENGINE_VERSION,
	});
});

/**
 * GET /api/etrade-stock-plan/accounts
 * Paginated list of linked E*TRADE Stock Plan accounts for the authenticated user.
 */
router.get("/accounts", async (req: Request, res: Response) => {
	const userId = getAuthenticatedUserId(req);
	if (!userId) {
		return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
	}

	const parsed = paginationSchema.safeParse(req.query);
	if (!parsed.success) {
		return sendError(
			res,
			400,
			"VALIDATION_ERROR",
			parsed.error.issues.map((i) => i.message).join("; "),
		);
	}

	try {
		const result = await etradeSyncService.listUserAccounts(
			userId,
			parsed.data.page,
			parsed.data.limit,
		);
		return sendSuccess(res, result);
	} catch (err: unknown) {
		logger.error("[EtradeRoutes] Failed to list accounts", {
			event: "ETRADE_LIST_ACCOUNTS_ERROR",
			user_id: userId,
			status: "error",
		});
		return sendError(
			res,
			500,
			"ETRADE_LIST_ACCOUNTS_FAILED",
			err instanceof Error ? err.message : "Failed to retrieve E*TRADE accounts",
			true,
		);
	}
});

/**
 * POST /api/etrade-stock-plan/accounts/link
 * Links an E*TRADE Stock Plan account (OAuth, Aggregator, or Statement Import).
 */
router.post("/accounts/link", async (req: Request, res: Response) => {
	const userId = getAuthenticatedUserId(req);
	if (!userId) {
		return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
	}

	const parsed = linkAccountSchema.safeParse(req.body);
	if (!parsed.success) {
		return sendError(
			res,
			400,
			"VALIDATION_ERROR",
			parsed.error.issues.map((i) => i.message).join("; "),
		);
	}

	try {
		const account = await etradeSyncService.linkAccount({
			userId,
			...parsed.data,
			source: "api",
		});
		return sendSuccess(
			res,
			{
				id: account.id,
				connectionMode: account.connectionMode,
				accountNumberMasked: account.accountNumberMasked,
				accountName: account.accountName,
				accountType: account.accountType,
				employerName: account.employerName,
				employerTicker: account.employerTicker,
				w8benStatus: account.w8benStatus,
				w8benExpiresAt: account.w8benExpiresAt,
				status: account.status,
			},
			201,
		);
	} catch (err: unknown) {
		return sendError(
			res,
			500,
			"ETRADE_LINK_FAILED",
			err instanceof Error ? err.message : "Failed to link E*TRADE account",
			true,
		);
	}
});

/**
 * POST /api/etrade-stock-plan/oauth/request-token
 * Initiates E*TRADE OAuth 1.0a authorization flow (requires E*TRADE Vendor API keys).
 */
router.post("/oauth/request-token", async (req: Request, res: Response) => {
	const userId = getAuthenticatedUserId(req);
	if (!userId) {
		return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
	}

	try {
		const tokenInfo = await etradeClient.getRequestToken(userId);
		return sendSuccess(res, tokenInfo);
	} catch (err: unknown) {
		const e = err as { error_code?: string; message?: string; retryable?: boolean };
		const statusCode = e.error_code === "ETRADE_NOT_CONFIGURED" ? 503 : 502;
		return sendError(
			res,
			statusCode,
			e.error_code || "ETRADE_OAUTH_INIT_FAILED",
			e.message || "Failed to initiate E*TRADE OAuth",
			Boolean(e.retryable),
		);
	}
});

/**
 * POST /api/etrade-stock-plan/oauth/exchange-token
 * Exchanges OAuth 1.0a verifier code for daily access token (encrypted at rest).
 */
router.post("/oauth/exchange-token", async (req: Request, res: Response) => {
	const userId = getAuthenticatedUserId(req);
	if (!userId) {
		return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
	}

	const parsed = exchangeTokenSchema.safeParse(req.body);
	if (!parsed.success) {
		return sendError(
			res,
			400,
			"VALIDATION_ERROR",
			parsed.error.issues.map((i) => i.message).join("; "),
		);
	}

	try {
		const result = await etradeSyncService.completeOAuthConnection({
			userId,
			...parsed.data,
		});
		return sendSuccess(res, result);
	} catch (err: unknown) {
		const e = err as { error_code?: string; message?: string; retryable?: boolean };
		const statusCode =
			e.error_code === "ETRADE_ACCOUNT_NOT_FOUND" ? 404 : 502;
		return sendError(
			res,
			statusCode,
			e.error_code || "ETRADE_OAUTH_EXCHANGE_FAILED",
			e.message || "Failed to complete E*TRADE OAuth connection",
			Boolean(e.retryable),
		);
	}
});

/**
 * POST /api/etrade-stock-plan/accounts/:id/sync
 * Syncs live positions from E*TRADE Vendor API (gracefully degrades if token expired).
 */
router.post("/accounts/:id/sync", async (req: Request, res: Response) => {
	const userId = getAuthenticatedUserId(req);
	if (!userId) {
		return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
	}

	try {
		const result = await etradeSyncService.syncOAuthPortfolio(
			userId,
			req.params.id,
		);
		return sendSuccess(res, result);
	} catch (err: unknown) {
		const e = err as { error_code?: string; message?: string; retryable?: boolean };
		const statusCode =
			e.error_code === "ETRADE_ACCOUNT_NOT_FOUND" ? 404 : 500;
		return sendError(
			res,
			statusCode,
			e.error_code || "ETRADE_SYNC_FAILED",
			e.message || "Failed to sync E*TRADE account",
			Boolean(e.retryable),
		);
	}
});

/**
 * GET /api/etrade-stock-plan/lots
 * Paginated list of RSU / ESPP / ESOP lots across the user's E*TRADE accounts.
 */
router.get("/lots", async (req: Request, res: Response) => {
	const userId = getAuthenticatedUserId(req);
	if (!userId) {
		return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
	}

	const parsed = paginationSchema.safeParse(req.query);
	if (!parsed.success) {
		return sendError(
			res,
			400,
			"VALIDATION_ERROR",
			parsed.error.issues.map((i) => i.message).join("; "),
		);
	}

	try {
		const result = await etradeSyncService.listUserLots({
			userId,
			accountId: parsed.data.accountId,
			page: parsed.data.page,
			limit: parsed.data.limit,
		});
		return sendSuccess(res, result);
	} catch (err: unknown) {
		return sendError(
			res,
			500,
			"ETRADE_LIST_LOTS_FAILED",
			err instanceof Error ? err.message : "Failed to retrieve equity lots",
			true,
		);
	}
});

/**
 * POST /api/etrade-stock-plan/accounts/:id/lots/import
 * Idempotently imports RSU/ESPP/ESOP lots from E*TRADE statement exports or aggregators.
 */
router.post("/accounts/:id/lots/import", async (req: Request, res: Response) => {
	const userId = getAuthenticatedUserId(req);
	if (!userId) {
		return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
	}

	const parsed = importLotsSchema.safeParse(req.body);
	if (!parsed.success) {
		return sendError(
			res,
			400,
			"VALIDATION_ERROR",
			parsed.error.issues.map((i) => i.message).join("; "),
		);
	}

	try {
		const result = await etradeSyncService.importEquityLots({
			userId,
			accountId: req.params.id,
			lots: parsed.data.lots,
			source: "api",
		});
		return sendSuccess(res, result, 201);
	} catch (err: unknown) {
		const e = err as { error_code?: string; message?: string; retryable?: boolean };
		const statusCode =
			e.error_code === "ETRADE_ACCOUNT_NOT_FOUND" ? 404 : 500;
		return sendError(
			res,
			statusCode,
			e.error_code || "ETRADE_IMPORT_FAILED",
			e.message || "Failed to import E*TRADE equity lots",
			Boolean(e.retryable),
		);
	}
});

/**
 * POST /api/etrade-stock-plan/accounts/:id/lots/parse-csv
 * Parses an E*TRADE Benefit History or Gain & Loss CSV export and optionally imports lots idempotently.
 */
router.post(
	"/accounts/:id/lots/parse-csv",
	async (req: Request, res: Response) => {
		const userId = getAuthenticatedUserId(req);
		if (!userId) {
			return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
		}

		const parsed = parseCsvSchema.safeParse(req.body);
		if (!parsed.success) {
			return sendError(
				res,
				400,
				"VALIDATION_ERROR",
				parsed.error.issues.map((i) => i.message).join("; "),
			);
		}

		try {
			const csvResult = parseEtradeStatementCsv(parsed.data.csvText, {
				accountId: req.params.id,
				defaultSymbol: parsed.data.defaultSymbol,
				defaultCompanyName: parsed.data.defaultCompanyName,
			});

			if (parsed.data.dryRun || csvResult.lots.length === 0) {
				return sendSuccess(res, {
					dryRun: true,
					...csvResult,
					imported: 0,
					skippedDuplicates: 0,
				});
			}

			const importResult = await etradeSyncService.importEquityLots({
				userId,
				accountId: req.params.id,
				lots: csvResult.lots,
				source: "api",
			});

			return sendSuccess(
				res,
				{
					dryRun: false,
					...csvResult,
					imported: importResult.inserted,
					skippedDuplicates: importResult.skippedDuplicates,
				},
				201,
			);
		} catch (err: unknown) {
			const e = err as {
				error_code?: string;
				message?: string;
				retryable?: boolean;
			};
			const statusCode =
				e.error_code === "ETRADE_ACCOUNT_NOT_FOUND" ? 404 : 500;
			return sendError(
				res,
				statusCode,
				e.error_code || "ETRADE_CSV_IMPORT_FAILED",
				e.message || "Failed to parse and import E*TRADE CSV statement",
				Boolean(e.retryable),
			);
		}
	},
);

/**
 * GET /api/etrade-stock-plan/snaptrade/status
 * Checks live SnapTrade API connectivity and environment (test vs production).
 */
router.get("/snaptrade/status", async (_req: Request, res: Response) => {
	try {
		const status = await snaptradeService.checkApiStatus();
		return sendSuccess(res, status);
	} catch (err: unknown) {
		return sendError(
			res,
			502,
			"SNAPTRADE_STATUS_CHECK_FAILED",
			err instanceof Error ? err.message : "Failed to reach SnapTrade API",
			true,
		);
	}
});

/**
 * POST /api/etrade-stock-plan/snaptrade/connect-url
 * Generates a hosted SnapTrade Connection Portal URL (gated by paid-tier entitlement).
 */
router.post(
	"/snaptrade/connect-url",
	requireSnaptradeEntitlement,
	async (req: Request, res: Response) => {
	const userId = getAuthenticatedUserId(req);
	if (!userId) {
		return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
	}

	const parsed = snaptradeConnectSchema.safeParse(req.body || {});
	if (!parsed.success) {
		return sendError(
			res,
			400,
			"VALIDATION_ERROR",
			parsed.error.issues.map((i) => i.message).join("; "),
		);
	}

	try {
		const portal = await snaptradeService.createConnectionPortalUrl({
			userId,
			broker: parsed.data.broker,
			customRedirect: parsed.data.customRedirect,
		});
		return sendSuccess(res, portal);
	} catch (err: unknown) {
		const e = err as { error_code?: string; message?: string; retryable?: boolean };
		const statusCode = e.error_code === "SNAPTRADE_NOT_CONFIGURED" ? 503 : 502;
		return sendError(
			res,
			statusCode,
			e.error_code || "SNAPTRADE_CONNECT_FAILED",
			e.message || "Failed to generate SnapTrade Connection Portal URL",
			Boolean(e.retryable),
		);
	}
});

/**
 * POST /api/etrade-stock-plan/snaptrade/sync
 * Pulls live accounts & positions from SnapTrade (gated by paid-tier entitlement).
 */
router.post(
	"/snaptrade/sync",
	requireSnaptradeEntitlement,
	async (req: Request, res: Response) => {
	const userId = getAuthenticatedUserId(req);
	if (!userId) {
		return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
	}

	try {
		const result = await snaptradeService.syncConnectedHoldings(userId);
		return sendSuccess(res, result);
	} catch (err: unknown) {
		const e = err as { error_code?: string; message?: string; retryable?: boolean };
		return sendError(
			res,
			502,
			e.error_code || "SNAPTRADE_SYNC_FAILED",
			e.message || "Failed to sync holdings from SnapTrade",
			Boolean(e.retryable),
		);
	}
});

/**
 * DELETE /api/etrade-stock-plan/snaptrade/disconnect
 * Deletes the user's SnapTrade registration to release paid per-user seat / test slot.
 */
router.delete("/snaptrade/disconnect", async (req: Request, res: Response) => {
	const userId = getAuthenticatedUserId(req);
	if (!userId) {
		return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
	}

	try {
		const result = await snaptradeService.disconnectUser(userId);
		return sendSuccess(res, result);
	} catch (err: unknown) {
		return sendError(
			res,
			500,
			"SNAPTRADE_DISCONNECT_FAILED",
			err instanceof Error
				? err.message
				: "Failed to disconnect SnapTrade account",
			true,
		);
	}
});

/**
 * GET /api/etrade-stock-plan/acats/brokers
 * Returns DTC participant directory for INDmoney, Vested, E*TRADE, IBKR, Schwab, Fidelity.
 */
router.get("/acats/brokers", (_req: Request, res: Response) => {
	return sendSuccess(res, {
		brokers: alpacaAcatsService.getContraBrokerDirectory(),
	});
});

/**
 * GET /api/etrade-stock-plan/acats/transfers
 * Lists inbound ACATS transfers for the authenticated user's FintekPro–Alpaca account.
 */
router.get("/acats/transfers", async (req: Request, res: Response) => {
	const userId = getAuthenticatedUserId(req);
	if (!userId) {
		return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
	}

	try {
		const data = await alpacaAcatsService.listAcatsTransfers(userId);
		return sendSuccess(res, data);
	} catch (err: unknown) {
		return sendError(
			res,
			502,
			"ACATS_LIST_FAILED",
			err instanceof Error ? err.message : "Failed to load ACATS transfers",
			true,
		);
	}
});

/**
 * POST /api/etrade-stock-plan/acats/inbound
 * Initiates a tax-free in-kind inbound ACATS / Cross-Correspondent transfer to FintekPro–Alpaca.
 */
router.post("/acats/inbound", async (req: Request, res: Response) => {
	const userId = getAuthenticatedUserId(req);
	if (!userId) {
		return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
	}

	const parsed = inboundAcatsSchema.safeParse(req.body);
	if (!parsed.success) {
		return sendError(
			res,
			400,
			"VALIDATION_ERROR",
			parsed.error.issues.map((i) => i.message).join("; "),
		);
	}

	try {
		const result = await alpacaAcatsService.initiateInboundAcats({
			userId,
			...parsed.data,
		});
		return sendSuccess(res, result, 201);
	} catch (err: unknown) {
		const e = err as { error_code?: string; message?: string; retryable?: boolean };
		const statusCode =
			e.error_code === "FINTEKPRO_ALPACA_ACCOUNT_REQUIRED"
				? 412
				: e.error_code?.startsWith("ACATS_")
					? 400
					: 502;
		return sendError(
			res,
			statusCode,
			e.error_code || "ACATS_TRANSFER_FAILED",
			e.message || "Failed to initiate inbound ACATS transfer",
			Boolean(e.retryable),
		);
	}
});

/**
 * POST /api/etrade-stock-plan/schedule-fa
 * Generates deterministic Indian ITR Schedule FA (Table A3) & Form 67 DTAA report.
 */
router.post("/schedule-fa", async (req: Request, res: Response) => {
	const userId = getAuthenticatedUserId(req);
	if (!userId) {
		return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
	}

	const parsed = scheduleFaSchema.safeParse(req.body);
	if (!parsed.success) {
		return sendError(
			res,
			400,
			"VALIDATION_ERROR",
			parsed.error.issues.map((i) => i.message).join("; "),
		);
	}

	try {
		const headerIdempotencyKey = req.header("Idempotency-Key") || undefined;
		const report = await etradeScheduleFaEngine.generateScheduleFaReport({
			userId,
			calendarYear: parsed.data.calendarYear,
			defaultSbiTtRateInrPerUsd: parsed.data.defaultSbiTtRateInrPerUsd,
			accountId: parsed.data.accountId,
			persist: parsed.data.persist,
			idempotencyKey: parsed.data.idempotencyKey || headerIdempotencyKey,
			source: "api",
		});
		return sendSuccess(res, report);
	} catch (err: unknown) {
		return sendError(
			res,
			500,
			"SCHEDULE_FA_GENERATION_FAILED",
			err instanceof Error ? err.message : "Failed to generate Schedule FA report",
			true,
		);
	}
});

/**
 * POST /api/etrade-stock-plan/advisory/concentration
 * FASP-AI v1.0 Decision-Support evaluation for single-employer RSU concentration risk.
 */
router.post("/advisory/concentration", async (req: Request, res: Response) => {
	const userId = getAuthenticatedUserId(req);
	if (!userId) {
		return sendError(res, 401, "UNAUTHORIZED", "Authentication required");
	}

	const parsed = concentrationAdvisorySchema.safeParse(req.body);
	if (!parsed.success) {
		return sendError(
			res,
			400,
			"VALIDATION_ERROR",
			parsed.error.issues.map((i) => i.message).join("; "),
		);
	}

	try {
		const advisory =
			await etradeScheduleFaEngine.evaluateEmployerConcentrationRisk({
				userId,
				...parsed.data,
			});
		return sendSuccess(res, advisory);
	} catch (err: unknown) {
		return sendError(
			res,
			500,
			"CONCENTRATION_ADVISORY_FAILED",
			err instanceof Error
				? err.message
				: "Failed to evaluate employer concentration risk",
			true,
		);
	}
});

export default router;
