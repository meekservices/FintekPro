/**
 * Thin stateless REST routes for DIY Easy ITR Filing (`FintekPro`).
 * Mounted at `/api/tax/diy` in `server/routes.ts`.
 * Strictly zero business logic inside route handlers — delegates to `diyItrAssistantService`
 * and pure `diy-itr-notice-safe-engine.ts`.
 */

import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
	DIY_ITR_ENGINE_VERSION,
	recommendDiyFormFromLifeEvents,
} from "../core/diy-itr-notice-safe-engine";
import { diyItrAssistantService } from "../services/diy-itr-assistant-service";

const router = Router();

const lifeEventsSchema = z.object({
	hasSalary: z.boolean().optional(),
	hasHouseOrHomeLoan: z.boolean().optional(),
	hasStocksOrMutualFunds: z.boolean().optional(),
	hasFreelanceOrBusiness: z.boolean().optional(),
	isPresumptive44AD44ADA: z.boolean().optional(),
	hasForeignStocksOrAssets: z.boolean().optional(),
	totalIncomeInr: z.number().finite().min(0).optional(),
});

const noticeSafeSchema = z.object({
	itrForm: z.string().min(4).max(10),
	assessmentYear: z.string().min(4).max(12),
	pan: z.string().default(""),
	grossTotalIncome: z.number().finite().min(0).default(0),
	tdsCredits: z.number().finite().min(0).default(0),
	section80C: z.number().finite().min(0).optional(),
	section80TTA: z.number().finite().min(0).optional(),
	hasCapitalGains: z.boolean().optional(),
	hasForeignAssets: z.boolean().optional(),
	bankDetails: z
		.object({
			ifscCode: z.string().optional(),
			accountNumber: z.string().optional(),
		})
		.optional(),
});

function getUserId(req: Request): string {
	return String((req as any).user?.id || "anonymous");
}

function ok(res: Response, data: unknown) {
	return res.json({
		success: true,
		data,
		meta: {
			timestamp: new Date().toISOString(),
			version: DIY_ITR_ENGINE_VERSION,
		},
	});
}

function fail(res: Response, status: number, errorCode: string, message: string, retryable = false) {
	return res.status(status).json({
		success: false,
		error_code: errorCode,
		message,
		retryable,
	});
}

router.post("/life-events-recommend", (req: Request, res: Response) => {
	const parsed = lifeEventsSchema.safeParse(req.body ?? {});
	if (!parsed.success) {
		return fail(res, 400, "DIY_INVALID_EVENTS", parsed.error.issues[0]?.message || "Invalid input.");
	}
	return ok(res, recommendDiyFormFromLifeEvents(parsed.data));
});

router.post("/import-prefill-json", (req: Request, res: Response) => {
	const rawJson = req.body?.rawJson;
	if (!rawJson) {
		return fail(res, 400, "DIY_PREFILL_EMPTY", "Upload a valid Income Tax prefill.json file.");
	}
	try {
		return ok(res, diyItrAssistantService.parseUploadedPrefillJson(rawJson, getUserId(req)));
	} catch (err) {
		return fail(
			res,
			400,
			"DIY_PREFILL_PARSE_ERROR",
			err instanceof Error ? err.message : "Could not read prefill.json file.",
		);
	}
});

router.post("/notice-safe-check", async (req: Request, res: Response) => {
	const parsed = noticeSafeSchema.safeParse(req.body ?? {});
	if (!parsed.success) {
		return fail(res, 400, "DIY_CHECK_INVALID_INPUT", parsed.error.issues[0]?.message || "Invalid check payload.");
	}
	try {
		const data = await diyItrAssistantService.runDiyNoticeSafePreflight(parsed.data, getUserId(req));
		return ok(res, data);
	} catch (err) {
		return fail(
			res,
			500,
			"DIY_CHECK_FAILED",
			err instanceof Error ? err.message : "Pre-upload safety check failed.",
			true,
		);
	}
});

router.get("/companion-extension.zip", (_req: Request, res: Response) => {
	try {
		const pkg = diyItrAssistantService.packageDiyCompanionExtensionZip();
		res.setHeader("Content-Type", "application/zip");
		res.setHeader("Content-Disposition", `attachment; filename="${pkg.fileName}"`);
		return res.send(pkg.buffer);
	} catch (err) {
		return fail(
			res,
			500,
			"COMPANION_ZIP_ERROR",
			err instanceof Error ? err.message : "Could not package Chrome assistant.",
			true,
		);
	}
});

export default router;
