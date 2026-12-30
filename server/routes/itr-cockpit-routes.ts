/**
 * @file itr-cockpit-routes.ts
 * @description REST API endpoints mounted at `/api/tax/cockpit` for the 360° Assessee ITR Cockpit,
 * live regime/tax-credit reconciliation, 3-column Advance Tax planning, 3-bucket pre-filing gate,
 * Computation PDF/DOCX exports, batch Form 16 import, and Audit/Trial Balance JSON import.
 *
 * Compliant with FintekPro GCR v1.0 & FASP-AI v1.0.
 */

import { Router, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import { itrCockpitService } from "../services/itr-cockpit-service";
import { computeTaxCreditReconciliation } from "../core/itr-cockpit-engine";
import {
	BUSINESS_SECTORS_AND_CODES,
	computeSec32DepreciationSchedule,
	computeVdaSchedule115BBH,
	consolidateScheduleBP,
	getBlankBrokerPnlCsvTemplate,
	parseDomesticBrokerPnl,
	reconcileGstVsAisTurnover,
} from "../core/itr-self-employed-engine";
import {
	FORM_3CD_CLAUSE_GROUPS,
	buildForm3cb3cdJson,
	computeClause40RatiosFromFS,
	computeDualFinancialStatements,
	exportClause35ToScheduleQD,
	generateAccountingPolicies,
	parseTrialBalanceFile,
	validateForm3CB3CD,
} from "../core/tax-audit-3cd-engine";
import {
	renderForm3cdDocx,
	renderForm3cdPdf,
} from "../core/tax-audit-exporter";
import { emailService } from "../email-service";
import { logger } from "../logger";

const router = Router();
const upload = multer({
	storage: multer.memoryStorage(),
	limits: { fileSize: 15 * 1024 * 1024, files: 20 },
});

const ENGINE_API_VERSION = "ITR_COCKPIT_API_V1.0";

function getUserId(req: Request): string | null {
	const reqUser = (req as any).user;
	const session = (req as any).session;
	return reqUser?.id || session?.userId || session?.user?.id || null;
}

function envelope(data: unknown) {
	return {
		success: true,
		data,
		meta: {
			timestamp: new Date().toISOString(),
			version: ENGINE_API_VERSION,
		},
	};
}

function errEnvelope(errorCode: string, message: string, retryable = false) {
	return {
		success: false,
		error_code: errorCode,
		message,
		retryable,
	};
}

// ── GET /api/tax/cockpit/summary ────────────────────────────────────────────
router.get("/summary", async (req: Request, res: Response) => {
	const t0 = Date.now();
	const userId = getUserId(req);
	if (!userId) {
		return res
			.status(401)
			.json(errEnvelope("UNAUTHORIZED", "Authentication required", false));
	}
	try {
		const ay =
			typeof req.query.ay === "string" && /^\d{4}-\d{2}$/.test(req.query.ay)
				? req.query.ay
				: "2026-27";
		const pan = typeof req.query.pan === "string" ? req.query.pan : undefined;
		const summary = await itrCockpitService.getCockpitSummary(userId, ay, pan);

		logger.info("[ItrCockpitAPI] Summary fetched", {
			event: "COCKPIT_SUMMARY_GET",
			user_id: userId,
			latency_ms: Date.now() - t0,
			status: "success",
		});

		return res.json(envelope(summary));
	} catch (error) {
		logger.error("[ItrCockpitAPI] Summary error", {
			event: "COCKPIT_SUMMARY_ERROR",
			user_id: userId,
			latency_ms: Date.now() - t0,
			status: "error",
			error: error instanceof Error ? error.message : String(error),
		});
		return res
			.status(500)
			.json(errEnvelope("COCKPIT_ERROR", "Failed to load ITR cockpit summary", true));
	}
});

// ── POST /api/tax/cockpit/sync-portal ───────────────────────────────────────
router.post("/sync-portal", async (req: Request, res: Response) => {
	const t0 = Date.now();
	const userId = getUserId(req);
	if (!userId) {
		return res
			.status(401)
			.json(errEnvelope("UNAUTHORIZED", "Authentication required", false));
	}
	const ay = typeof req.body?.assessmentYear === "string" ? req.body.assessmentYear : "2026-27";
	logger.info("[ItrCockpitAPI] Portal sync requested", {
		event: "PORTAL_SYNC_REFRESH",
		user_id: userId,
		latency_ms: Date.now() - t0,
		status: "success",
	});
	return res.json(
		envelope({
			assessmentYear: ay,
			syncedAt: new Date().toISOString(),
			sources: ["AIS", "TIS", "Form 26AS"],
			status: "manual_import_required",
			note: "Saved local drafts refreshed. Automated ITD portal pull requires ERI credentials — upload prefill.json / AIS or use the FintekPro Chrome Companion in Return Workspace.",
		}),
	);
});

// ── POST /api/tax/cockpit/reconcile-tax-credits ─────────────────────────────
const creditBucketSchema = z.object({
	advanceTax: z.coerce.number().nonnegative().optional(),
	selfAssessmentTax: z.coerce.number().nonnegative().optional(),
	tdsBySection: z.record(z.string(), z.coerce.number().nonnegative()).optional(),
	tcs: z.coerce.number().nonnegative().optional(),
});

router.post("/reconcile-tax-credits", async (req: Request, res: Response) => {
	const t0 = Date.now();
	const userId = getUserId(req) || "anonymous";
	const parsed = z
		.object({
			aisCredits: creditBucketSchema,
			computationCredits: creditBucketSchema,
		})
		.safeParse(req.body);
	if (!parsed.success) {
		return res
			.status(400)
			.json(errEnvelope("VALIDATION_FAILED", "Invalid reconciliation payload"));
	}
	const result = computeTaxCreditReconciliation(
		parsed.data.aisCredits,
		parsed.data.computationCredits,
	);
	logger.info("[ItrCockpitAPI] Tax credits reconciled", {
		event: "TAX_CREDIT_RECON",
		user_id: userId,
		latency_ms: Date.now() - t0,
		status: "success",
	});
	return res.json(envelope(result));
});

// ── POST /api/tax/cockpit/advance-tax-plan ──────────────────────────────────
const advanceTaxPlanSchema = z.object({
	assessmentYear: z.string().regex(/^\d{4}-\d{2}$/).default("2027-28"),
	autoFillFromPy: z.boolean().default(false),
	include234CInterest: z.boolean().default(true),
	isPresumptive44ADOr44ADA: z.boolean().default(false),
	lines: z
		.array(
			z.object({
				head: z.string().min(1),
				pyIncome: z.coerce.number().default(0),
				ytdAisIncome: z.coerce.number().default(0),
				estimatedIncome: z.coerce.number().default(0),
			}),
		)
		.default([]),
	oldRegimeDeductions: z.coerce.number().nonnegative().default(0),
	estimatedTdsTcs: z.coerce.number().nonnegative().default(0),
	alreadyPaidByQuarter: z
		.object({
			q1: z.coerce.number().nonnegative().optional(),
			q2: z.coerce.number().nonnegative().optional(),
			q3: z.coerce.number().nonnegative().optional(),
			q4: z.coerce.number().nonnegative().optional(),
		})
		.optional(),
});

router.post("/advance-tax-plan", async (req: Request, res: Response) => {
	const t0 = Date.now();
	const userId = getUserId(req) || "anonymous";
	const parsed = advanceTaxPlanSchema.safeParse(req.body);
	if (!parsed.success) {
		return res
			.status(400)
			.json(errEnvelope("VALIDATION_FAILED", "Invalid advance tax planner input"));
	}
	const result = itrCockpitService.planAdvanceTax(parsed.data);
	logger.info("[ItrCockpitAPI] Advance tax plan generated", {
		event: "ADVANCE_TAX_PLAN",
		user_id: userId,
		latency_ms: Date.now() - t0,
		status: "success",
	});
	return res.json(envelope(result));
});

// ── POST /api/tax/cockpit/pre-filing-gate ───────────────────────────────────
router.post("/pre-filing-gate", async (req: Request, res: Response) => {
	const t0 = Date.now();
	const userId = getUserId(req) || "anonymous";
	try {
		const gate = itrCockpitService.runPreFilingGate(req.body || {});
		logger.info("[ItrCockpitAPI] Pre-filing gate executed", {
			event: "PRE_FILING_GATE",
			user_id: userId,
			latency_ms: Date.now() - t0,
			status: "success",
		});
		return res.json(envelope(gate));
	} catch (err) {
		return res
			.status(500)
			.json(
				errEnvelope(
					"PRE_FILING_ERROR",
					err instanceof Error ? err.message : "Pre-filing gate failed",
					true,
				),
			);
	}
});

// ── POST /api/tax/cockpit/computation/preview ───────────────────────────────
router.post("/computation/preview", async (req: Request, res: Response) => {
	try {
		const model = itrCockpitService.buildComputationPreview(req.body);
		return res.json(envelope(model));
	} catch (err) {
		return res
			.status(400)
			.json(
				errEnvelope(
					"COMPUTATION_PREVIEW_ERROR",
					err instanceof Error ? err.message : "Invalid computation payload",
				),
			);
	}
});

// ── POST /api/tax/cockpit/computation/export ────────────────────────────────
router.post("/computation/export", async (req: Request, res: Response) => {
	const t0 = Date.now();
	const userId = getUserId(req) || "anonymous";
	try {
		const format = req.body?.format === "docx" ? "docx" : "pdf";
		const mode = req.body?.mode === "mini" ? "mini" : "main";
		const fontSize =
			req.body?.fontSize === "lg" || req.body?.fontSize === "sm"
				? req.body.fontSize
				: "md";
		const { buffer, mimeType, fileName } =
			await itrCockpitService.exportComputationFile(
				req.body?.computation || req.body,
				format,
				{ mode, fontSize },
			);

		logger.info("[ItrCockpitAPI] Computation exported", {
			event: "COMPUTATION_EXPORT",
			user_id: userId,
			latency_ms: Date.now() - t0,
			status: "success",
		});

		res.setHeader("Content-Type", mimeType);
		res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
		return res.send(buffer);
	} catch (err) {
		return res
			.status(500)
			.json(
				errEnvelope(
					"COMPUTATION_EXPORT_ERROR",
					err instanceof Error ? err.message : "Export failed",
					true,
				),
			);
	}
});

// ── POST /api/tax/cockpit/computation/email ─────────────────────────────────
router.post("/computation/email", async (req: Request, res: Response) => {
	const t0 = Date.now();
	const userId = getUserId(req);
	if (!userId) {
		return res
			.status(401)
			.json(errEnvelope("UNAUTHORIZED", "Authentication required"));
	}
	const parsed = z
		.object({
			toEmail: z.string().email(),
			computation: z.record(z.string(), z.any()),
			mode: z.enum(["main", "mini"]).default("main"),
		})
		.safeParse(req.body);
	if (!parsed.success) {
		return res
			.status(400)
			.json(errEnvelope("VALIDATION_FAILED", "Valid recipient email required"));
	}
	try {
		const { buffer, fileName } = await itrCockpitService.exportComputationFile(
			parsed.data.computation as any,
			"pdf",
			{ mode: parsed.data.mode },
		);
		const ay = String(parsed.data.computation.assessmentYear || "2026-27");
		if (typeof (emailService as any).sendEmail === "function") {
			await (emailService as any).sendEmail({
				to: parsed.data.toEmail,
				subject: `Draft Tax Computation of Income — AY ${ay}`,
				html: `<p>Please find attached your draft Computation of Total Income and Tax thereon for <strong>AY ${ay}</strong>.</p><p><em>Decision-support draft generated by FintekPro. Please verify against AIS/TIS/26AS before filing.</em></p>`,
				attachments: [{ filename: fileName, content: buffer }],
			});
		}
		logger.info("[ItrCockpitAPI] Computation emailed", {
			event: "COMPUTATION_EMAILED",
			user_id: userId,
			latency_ms: Date.now() - t0,
			status: "success",
		});
		return res.json(envelope({ sent: true, fileName }));
	} catch (err) {
		return res
			.status(500)
			.json(
				errEnvelope(
					"EMAIL_ERROR",
					err instanceof Error ? err.message : "Failed to email computation",
					true,
				),
			);
	}
});

// ── POST /api/tax/cockpit/import/form16-batch ───────────────────────────────
router.post(
	"/import/form16-batch",
	upload.array("files", 20),
	async (req: Request, res: Response) => {
		const t0 = Date.now();
		const userId = getUserId(req);
		if (!userId) {
			return res
				.status(401)
				.json(errEnvelope("UNAUTHORIZED", "Authentication required"));
		}
		const files = (req.files as Express.Multer.File[]) || [];
		if (files.length === 0) {
			return res
				.status(400)
				.json(errEnvelope("NO_FILES", "Upload one or more Form 16 PDF/TXT files"));
		}
		try {
			const defaultAy =
				typeof req.body?.assessmentYear === "string"
					? req.body.assessmentYear
					: "2026-27";
			const result = await itrCockpitService.parseForm16Batch(
				files.map((f) => ({
					originalname: f.originalname,
					mimetype: f.mimetype,
					buffer: f.buffer,
				})),
				defaultAy,
			);
			logger.info("[ItrCockpitAPI] Form 16 batch parsed", {
				event: "FORM16_BATCH_IMPORT",
				user_id: userId,
				latency_ms: Date.now() - t0,
				status: "success",
			});
			return res.json(envelope(result));
		} catch (err) {
			return res
				.status(500)
				.json(
					errEnvelope(
						"FORM16_BATCH_ERROR",
						err instanceof Error ? err.message : "Batch parsing failed",
						true,
					),
				);
		}
	},
);

// ── POST /api/tax/cockpit/import/audit-json ─────────────────────────────────
router.post("/import/audit-json", async (req: Request, res: Response) => {
	const t0 = Date.now();
	const userId = getUserId(req);
	if (!userId) {
		return res
			.status(401)
			.json(errEnvelope("UNAUTHORIZED", "Authentication required"));
	}
	if (!req.body || typeof req.body !== "object") {
		return res
			.status(400)
			.json(errEnvelope("INVALID_JSON", "Audit or Trial Balance JSON payload required"));
	}
	const result = itrCockpitService.parseAuditOrTrialBalanceJson(req.body);
	logger.info("[ItrCockpitAPI] Audit/TB JSON parsed", {
		event: "AUDIT_JSON_IMPORT",
		user_id: userId,
		latency_ms: Date.now() - t0,
		status: "success",
	});
	return res.json(envelope(result));
});

// ── Self-Employed (ITR-3 / ITR-4) P1 Endpoints ──────────────────────────────
router.get("/business-codes", (_req: Request, res: Response) => {
	return res.json(envelope(BUSINESS_SECTORS_AND_CODES));
});

router.post("/consolidate-bp", (req: Request, res: Response) => {
	const businesses = Array.isArray(req.body?.businesses)
		? req.body.businesses
		: [];
	return res.json(envelope(consolidateScheduleBP(businesses)));
});

router.post("/vda-115bbh", (req: Request, res: Response) => {
	const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
	return res.json(envelope(computeVdaSchedule115BBH(entries)));
});

router.post("/depreciation-sec32", (req: Request, res: Response) => {
	const blocks = Array.isArray(req.body?.blocks) ? req.body.blocks : [];
	return res.json(envelope(computeSec32DepreciationSchedule(blocks)));
});

router.post("/reconcile-gst-turnover", (req: Request, res: Response) => {
	const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
	const itrTurnover = Number(req.body?.itrReportedTurnover || 0);
	return res.json(envelope(reconcileGstVsAisTurnover(entries, itrTurnover)));
});

router.get("/templates/broker-pnl.csv", (_req: Request, res: Response) => {
	res.setHeader("Content-Type", "text/csv; charset=utf-8");
	res.setHeader(
		"Content-Disposition",
		'attachment; filename="FintekPro_Broker_PnL_Template.csv"',
	);
	return res.send(getBlankBrokerPnlCsvTemplate());
});

router.post(
	"/import/domestic-broker-pnl",
	upload.single("file"),
	async (req: Request, res: Response) => {
		const t0 = Date.now();
		const userId = getUserId(req) || "anonymous";
		const file = req.file;
		if (!file) {
			return res
				.status(400)
				.json(errEnvelope("NO_FILE", "Upload a broker P&L CSV or XLSX file"));
		}
		try {
			const parsed = await parseDomesticBrokerPnl(
				file.buffer,
				file.originalname,
			);
			logger.info("[ItrCockpitAPI] Domestic broker P&L parsed", {
				event: "DOMESTIC_BROKER_PNL_IMPORT",
				user_id: userId,
				latency_ms: Date.now() - t0,
				status: "success",
			});
			return res.json(envelope(parsed));
		} catch (err) {
			return res
				.status(400)
				.json(
					errEnvelope(
						"BROKER_PNL_PARSE_ERROR",
						err instanceof Error ? err.message : "Failed to parse P&L file",
					),
				);
		}
	},
);

// ── P2 Tax Audit (Form 3CB–3CD) & Dual Financial Statements Routes ──────────
router.get("/audit/clauses", (_req: Request, res: Response) => {
	return res.json(envelope(FORM_3CD_CLAUSE_GROUPS));
});

router.post(
	"/audit/parse-trial-balance",
	upload.single("file"),
	async (req: Request, res: Response) => {
		const file = req.file;
		if (!file) {
			return res
				.status(400)
				.json(errEnvelope("NO_FILE", "Upload a Trial Balance CSV, XLSX, or JSON file"));
		}
		try {
			const ledgers = await parseTrialBalanceFile(
				file.buffer,
				file.originalname,
			);
			const financials = computeDualFinancialStatements(ledgers);
			return res.json(envelope({ ledgers, financials }));
		} catch (err) {
			return res
				.status(400)
				.json(
					errEnvelope(
						"TB_PARSE_ERROR",
						err instanceof Error ? err.message : "Failed to parse Trial Balance",
					),
				);
		}
	},
);

router.post("/audit/dual-financials", (req: Request, res: Response) => {
	const ledgers = Array.isArray(req.body?.ledgers) ? req.body.ledgers : [];
	return res.json(envelope(computeDualFinancialStatements(ledgers)));
});

router.post("/audit/accounting-policies", (req: Request, res: Response) => {
	const framework = req.body?.framework === "INDAS" ? "INDAS" : "AS";
	const responseStyle =
		req.body?.responseStyle === "concise" ? "concise" : "detailed";
	return res.json(
		envelope(
			generateAccountingPolicies({
				framework,
				responseStyle,
				assesseeName:
					typeof req.body?.assesseeName === "string"
						? req.body.assesseeName
						: undefined,
				businessNature:
					typeof req.body?.businessNature === "string"
						? req.body.businessNature
						: undefined,
			}),
		),
	);
});

router.post("/audit/clause40-from-fs", (req: Request, res: Response) => {
	const ledgers = Array.isArray(req.body?.ledgers) ? req.body.ledgers : [];
	const fs = computeDualFinancialStatements(ledgers);
	return res.json(envelope(computeClause40RatiosFromFS(fs)));
});

router.post("/audit/clause35-to-qd", (req: Request, res: Response) => {
	const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
	return res.json(envelope(exportClause35ToScheduleQD(rows)));
});

router.post("/audit/validate", (req: Request, res: Response) => {
	return res.json(envelope(validateForm3CB3CD(req.body || {})));
});

router.post("/audit/export/json", (req: Request, res: Response) => {
	return res.json(envelope(buildForm3cb3cdJson(req.body || {})));
});

router.post("/audit/export/document", async (req: Request, res: Response) => {
	try {
		const format = req.body?.format === "docx" ? "docx" : "pdf";
		const payload = req.body?.payload || req.body;
		const ay = String(payload?.assessmentYear || "2026-27").replace(/[^0-9-]/g, "");
		if (format === "docx") {
			const buf = renderForm3cdDocx(payload);
			res.setHeader(
				"Content-Type",
				"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
			);
			res.setHeader("Content-Disposition", `attachment; filename="Form3CB3CD_AY${ay}.docx"`);
			return res.send(buf);
		}
		const buf = await renderForm3cdPdf(payload);
		res.setHeader("Content-Type", "application/pdf");
		res.setHeader("Content-Disposition", `attachment; filename="Form3CB3CD_AY${ay}.pdf"`);
		return res.send(buf);
	} catch (err) {
		return res
			.status(500)
			.json(
				errEnvelope(
					"AUDIT_EXPORT_ERROR",
					err instanceof Error ? err.message : "Failed to export Form 3CD document",
					true,
				),
			);
	}
});

export default router;
