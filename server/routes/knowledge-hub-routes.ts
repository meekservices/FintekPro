// @ts-nocheck
import { Router, Request, Response, NextFunction } from "express";
import { logger } from "../logger";
import { knowledgeHubService } from "../services/knowledge-hub-service";
import { nismLmsService } from "../services/nism-lms-service";
import { nismCurriculumService } from "../services/nism-curriculum-service";
import { irdaiPospTrainingService } from "../services/irdai-posp-training-service";
import { amcKnowledgeHubService } from "../services/amc-knowledge-hub-service";
import { getAmcDirectory, getAmcProfileByCode } from "../services/amc-master-directory";
import { knowledgeHubAutoHealSentinel } from "../services/knowledge-hub-auto-heal-sentinel";
import { normalizeBriefRegion } from "../services/market-brief-engine";
import { requireAuth, requireRole } from "../middleware/roleMiddleware";

const router = Router();

const asyncHandler =
	(fn: (req: Request, res: Response, next: NextFunction) => Promise<any>) =>
	(req: Request, res: Response, next: NextFunction) =>
		Promise.resolve(fn(req, res, next)).catch(next);

router.get(
	"/config",
	requireAuth,
	asyncHandler(async (req, res) => {
		const config = await knowledgeHubService.getConfig();
		res.json(config);
	}),
);

router.put(
	"/config",
	requireRole("superadmin", "admin"),
	asyncHandler(async (req, res) => {
		const userId = (req as any).user?.id || "system";
		const result = await knowledgeHubService.updateConfig(userId, req.body);
		res.json(result);
	}),
);

router.get(
	"/dashboard",
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id;
		const stats = await knowledgeHubService.getDashboardStats(agentId);
		res.json(stats);
	}),
);

router.get(
	"/market-brief/today",
	asyncHandler(async (req, res) => {
		const region = normalizeBriefRegion(req.query.region as string);
		const isPurgeOrForce = req.query.purge === "true" || req.query.forceRefresh === "true" || req.query.refresh === "true";
		
		let brief: any;
		if (isPurgeOrForce) {
			brief = await knowledgeHubService.purgeBriefCache(region);
		} else {
			brief = await knowledgeHubService.getTodaysBrief(region);
		}

		if (brief && (req as any).user) {
			knowledgeHubService.logAuditEvent({
				userId: (req as any).user?.id || "anonymous",
				userRole: (req as any).user?.roles?.[0] || "partner",
				eventType: "brief_viewed",
				resourceType: "market_brief",
				resourceId: brief.id,
				contentId: brief.id,
				contentVersion: brief.version,
				ipAddress: req.ip,
				userAgent: req.headers["user-agent"],
			}).catch(() => {});
		}

		const sourceBrief = brief || knowledgeHubService.getFallbackDailyBrief(region);
		const responseBrief = sourceBrief ? { ...sourceBrief } : sourceBrief;
		// Only hydrate if not already hydrated by formatBriefForClient (avoids double hydration & cache mutation)
		if (responseBrief && region === "india" && !responseBrief.meta?.engineVersion) {
			try {
				const { inProcessMarketSnapshotStore, hydrateMarketTokens } = await import("../services/market-brief-engine");
				const snap = await inProcessMarketSnapshotStore.getSnapshot("india");
				if (responseBrief.marketSnapshot) {
					responseBrief.marketSnapshot = hydrateMarketTokens(responseBrief.marketSnapshot, snap, "india");
				}
				if (responseBrief.whatChanged) {
					responseBrief.whatChanged = hydrateMarketTokens(responseBrief.whatChanged, snap, "india");
				}
				if (responseBrief.keyRisks) {
					responseBrief.keyRisks = hydrateMarketTokens(responseBrief.keyRisks, snap, "india");
				}
			} catch {
				/* non-fatal */
			}
		}
		const qualityAudit = knowledgeHubAutoHealSentinel.auditBrief(responseBrief, region);

		res.json({
			...responseBrief,
			qualityAudit,
		});
	}),
);

router.post(
	"/market-brief/purge",
	asyncHandler(async (req, res) => {
		const rawRegion = (req.body?.region as string) || (req.query?.region as string) || "india";
		const region = rawRegion === "all" ? "all" : normalizeBriefRegion(rawRegion);
		logger.info(`[KnowledgeHubRoutes] 🔄 Manual purge and reconstruction requested for region [${region}]`);
		
		// 1. Purge caches and regenerate brief from live feeds
		const freshBrief = await knowledgeHubService.purgeBriefCache(region);

		// 2. Run sentinel auto-heal to audit and cure any residual anomalies
		const healResult = await knowledgeHubAutoHealSentinel.autoHeal(region, {
			force: true,
			reason: "Manual Market Brief Engine Purge & Reconstruction",
		});

		const finalBrief = healResult.healedBrief || freshBrief;
		const qualityAudit = healResult.report || knowledgeHubAutoHealSentinel.auditBrief(finalBrief, region);

		res.json({
			success: true,
			message: `Market brief engine successfully purged and reconstructed for ${region}.`,
			data: {
				...finalBrief,
				qualityAudit,
			},
		});
	}),
);

// ── Knowledge Hub Auto-Heal & Quality Sentinel Routes ─────────────────────────

router.get(
	"/sentinel/health",
	asyncHandler(async (_req, res) => {
		const status = knowledgeHubAutoHealSentinel.getSentinelStatus();
		res.json(status);
	}),
);

router.post(
	"/sentinel/auto-heal",
	asyncHandler(async (req, res) => {
		const region = (req.body?.region as string) || (req.query?.region as string) || "india";
		const reason = (req.body?.reason as string) || "Manual trigger from UI";
		const force = req.body?.force !== false;

		const healResult = await knowledgeHubAutoHealSentinel.autoHeal(region, { force, reason });
		res.json({
			success: true,
			data: healResult,
		});
	}),
);

router.get(
	"/sentinel/audit",
	asyncHandler(async (req, res) => {
		const region = (req.query?.region as string) || "india";
		const brief = await knowledgeHubService.getTodaysBrief(region);
		const audit = knowledgeHubAutoHealSentinel.auditBrief(brief, region);
		res.json({
			success: true,
			data: audit,
		});
	}),
);

router.get(
	"/fbil-benchmarks",
	asyncHandler(async (req, res) => {
		const forceRefresh = req.query.refresh === "true" || req.query.forceRefresh === "true";
		try {
			const { fbilMarketService } = await import("../services/fbil-market-service");
			const result = await fbilMarketService.getFbilBenchmarks(forceRefresh);
			res.json(result);
		} catch (fbilErr: any) {
			logger.warn(`[KnowledgeHubRoutes] FBIL benchmarks fetch warning: ${fbilErr?.message}`);
			res.status(500).json({ success: false, message: "FBIL benchmarks temporarily unavailable" });
		}
	}),
);

router.post(
	"/macro/backfill-history",
	asyncHandler(async (_req, res) => {
		const { macroHistoricalBackfillService } = await import(
			"../services/macro/macro-historical-backfill-service"
		);
		const report = await macroHistoricalBackfillService.runTenYearMacroBackfill();
		res.json(report);
	}),
);

router.get(
	"/market-brief/latest",
	asyncHandler(async (req, res) => {
		const region = (req.query.region as string) || "india";
		const brief = await knowledgeHubService.getLatestApprovedBrief(region);
		res.json(brief || knowledgeHubService.getFallbackDailyBrief(region));
	}),
);

router.get(
	"/market-briefs",
	asyncHandler(async (req, res) => {
		const { region, status, limit } = req.query;
		const briefs = await knowledgeHubService.getMarketBriefs({
			region: region as string,
			status: status as string,
			limit: limit ? Number.parseInt(limit as string, 10) : 10,
		});
		res.json(briefs && briefs.length > 0 ? briefs : [knowledgeHubService.getFallbackDailyBrief((region as string) || "india")]);
	}),
);

router.get(
	"/ccil-benchmarks",
	asyncHandler(async (_req, res) => {
		// Gap 1 fix: Serve CCIL sovereign benchmarks from GoldenPricingEngine SSOT (DB-backed cache)
		// Falls back to direct ccilMarketService call if GPE snapshot is unavailable
		try {
			const { getDailyMarketBriefLiveSnapshot } = await import(
				"../services/golden-pricing/GoldenPricingEngine"
			);
			const snapshot = await getDailyMarketBriefLiveSnapshot("india");
			const fi = snapshot.fixedIncome;
			// Re-hydrate into CcilServiceResult-compatible shape for backwards compatibility
			const data = {
				success: true,
				data: {
					sovereignYields: fi.sovereignYields ?? [],
					tBills: fi.tBills ?? [],
					treps: fi.trepsData ?? { weightedAverageRate: fi.trepsWar, totalVolumeCr: 0, minRate: fi.trepsWar, maxRate: fi.trepsWar },
				},
				meta: { timestamp: new Date().toISOString(), version: snapshot.engine_version, source: "golden_pricing_engine" },
			};
			res.json(data);
		} catch (gpeErr: any) {
			logger.warn(`[KnowledgeHubRoutes] GPE CCIL fallback to direct service: ${gpeErr?.message}`);
			const { ccilMarketService } = await import("../services/ccil-market-service");
			const data = await ccilMarketService.getSovereignBenchmarks();
			res.json(data);
		}
	}),
);

router.get(
	"/commodity-benchmarks",
	asyncHandler(async (req, res) => {
		// Gap 1 fix: Serve commodity benchmarks from GoldenPricingEngine SSOT (DB-backed cache)
		// Supports ?refresh=true to force a full GPE re-sync
		const forceRefresh = req.query.refresh === "true";
		try {
			const { getDailyMarketBriefLiveSnapshot } = await import(
				"../services/golden-pricing/GoldenPricingEngine"
			);
			const snapshot = await getDailyMarketBriefLiveSnapshot("india", forceRefresh);
			const gc = snapshot.commodities;
			// Re-hydrate into CommodityServiceResult-compatible shape for backwards compatibility
			const data = {
				success: true,
				data: {
					commodities: [
						{ id: "GOLD", name: "Gold", mcxPrice: gc.gold.mcxPriceInr, cmxPrice: gc.gold.cfdPriceUsd, changePercent: gc.gold.changePercent, unit: "10g" },
						{ id: "SILVER", name: "Silver", mcxPrice: gc.silver.mcxPriceInr, cmxPrice: gc.silver.cfdPriceUsd, changePercent: gc.silver.changePercent, unit: "kg" },
						{ id: "CRUDE_OIL", name: "Crude Oil", mcxPrice: gc.brentCrude.mcxPriceInr, cmxPrice: gc.brentCrude.cfdPriceUsd, changePercent: gc.brentCrude.changePercent, unit: "bbl" },
						{ id: "NATURAL_GAS", name: "Natural Gas", mcxPrice: gc.naturalGasInr, cmxPrice: gc.naturalGasCfdUsd ?? 3.75, changePercent: 0, unit: "mmBtu" },
						{ id: "COPPER", name: "Copper", mcxPrice: gc.copperInr, cmxPrice: gc.copperCfdUsd ?? 4.65, changePercent: 0, unit: "kg" },
					],
					crudeOilBreakevenStatus: {
						brentUsd: gc.brentCrude.cfdPriceUsd,
						inflationImpact: gc.brentCrude.cfdPriceUsd > 90 ? "Elevated" : gc.brentCrude.cfdPriceUsd > 80 ? "Moderate" : "Contained",
					},
				},
				meta: { timestamp: new Date().toISOString(), version: snapshot.engine_version, source: "golden_pricing_engine" },
			};
			res.json(data);
		} catch (gpeErr: any) {
			logger.warn(`[KnowledgeHubRoutes] GPE commodity fallback to direct service: ${gpeErr?.message}`);
			const { commodityMarketService } = await import("../services/commodity-market-service");
			if (forceRefresh) await commodityMarketService.flushCache();
			const data = await commodityMarketService.getCommodityBenchmarks();
			res.json(data);
		}
	}),
);

router.post(
	"/market-brief/generate-today",
	requireAuth,
	asyncHandler(async (req, res) => {
		const region = (req.body?.region as string) || "india";
		const brief = await knowledgeHubService.generateAndPublishDailyBrief(region);
		res.json({ success: true, brief });
	}),
);

router.post(
	"/market-brief/eod-cron",
	asyncHandler(async (req, res) => {
		const cronSecret = process.env.CRON_SECRET;
		const providedKey = (req.headers["x-admin-key"] || req.headers["x-cron-key"]) as string | undefined;
		const hasValidSecret = Boolean(cronSecret && providedKey && providedKey === cronSecret);
		const isAdminUser = Boolean((req as any).user?.roles?.some((r: string) => ["superadmin", "admin"].includes(r)));
		if (!isAdminUser && !hasValidSecret && process.env.NODE_ENV === "production") {
			return res.status(403).json({
				error_code: "UNAUTHORIZED_CRON_TRIGGER",
				message: "Admin role or valid CRON_SECRET required",
				retryable: false,
			});
		}
		const region = (req.query.region as string) || (req.body?.region as string) || undefined;
		const { runMarketBriefEodJob } = await import("../cron/market-brief-eod-cron");
		const results = await runMarketBriefEodJob(region);
		res.json({ success: results.every((r) => r.success), results });
	}),
);

router.post(
	"/market-brief/backfill-history",
	requireRole("superadmin", "admin"),
	asyncHandler(async (req, res) => {
		const region = normalizeBriefRegion((req.body?.region as string) || (req.query?.region as string));
		const rawDays = parseInt(String(req.body?.days || req.query?.days || "30"), 10);
		const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(90, rawDays)) : 30;
		const report = await knowledgeHubService.ensureHistoricalBriefsBackfill(region, days);
		res.json({ success: true, report });
	}),
);

router.post(
	"/market-brief",
	requireRole("superadmin", "admin"),
	asyncHandler(async (req, res) => {
		const result = await knowledgeHubService.createMarketBrief(req.body);
		res.json(result[0]);
	}),
);

router.post(
	"/market-brief/:id/approve",
	requireRole("superadmin", "admin"),
	asyncHandler(async (req, res) => {
		const { id } = req.params;
		const approverId = (req as any).user?.id || "system";
		const result = await knowledgeHubService.approveMarketBrief(id, approverId);
		res.json(result[0]);
	}),
);

router.post(
	"/market-brief/:id/reject",
	requireRole("superadmin", "admin"),
	asyncHandler(async (req, res) => {
		const { id } = req.params;
		const reviewerId = (req as any).user?.id || "system";
		const { reason } = req.body;
		const result = await knowledgeHubService.rejectMarketBrief(
			id,
			reviewerId,
			reason,
		);
		res.json(result[0]);
	}),
);

router.get(
	"/products",
	asyncHandler(async (req, res) => {
		const { productType, riskProfile, status } = req.query;
		const products = await knowledgeHubService.getProductKnowledge({
			productType: productType as string,
			riskProfile: riskProfile as string,
			status: status as string,
		});

		await knowledgeHubService.logAuditEvent({
			userId: (req as any).user?.id || "anonymous",
			userRole: (req as any).user?.roles?.[0] || "partner",
			eventType: "knowledge_accessed",
			resourceType: "product_knowledge",
			actionDetails: { filter: { productType, riskProfile } },
			ipAddress: req.ip,
			userAgent: req.headers["user-agent"],
		});

		res.json(products);
	}),
);

router.get(
	"/products/:id",
	asyncHandler(async (req, res) => {
		const product = await knowledgeHubService.getProductKnowledgeById(
			req.params.id,
		);
		if (!product) {
			return res.status(404).json({ error: "Product knowledge not found" });
		}

		await knowledgeHubService.logAuditEvent({
			userId: (req as any).user?.id || "anonymous",
			userRole: (req as any).user?.roles?.[0] || "partner",
			eventType: "knowledge_accessed",
			resourceType: "product_knowledge",
			resourceId: product.id,
			contentId: product.id,
			contentVersion: product.version,
			ipAddress: req.ip,
			userAgent: req.headers["user-agent"],
		});

		res.json(product);
	}),
);

router.post(
	"/products",
	requireRole("superadmin", "admin"),
	asyncHandler(async (req, res) => {
		const createdBy = (req as any).user?.id || "system";
		const result = await knowledgeHubService.createProductKnowledge(
			req.body,
			createdBy,
		);
		res.json(result[0]);
	}),
);

router.put(
	"/products/:id",
	requireRole("superadmin", "admin"),
	asyncHandler(async (req, res) => {
		const editedBy = (req as any).user?.id || "system";
		const result = await knowledgeHubService.updateProductKnowledge(
			req.params.id,
			req.body,
			editedBy,
		);
		res.json(result[0]);
	}),
);

router.post(
	"/products/:id/publish",
	requireRole("superadmin", "admin"),
	asyncHandler(async (req, res) => {
		const publishedBy = (req as any).user?.id || "system";
		const result = await knowledgeHubService.publishProductKnowledge(
			req.params.id,
			publishedBy,
		);
		res.json(result[0]);
	}),
);

router.get(
	"/explanations",
	asyncHandler(async (req, res) => {
		const { category } = req.query;
		const templates = await knowledgeHubService.getExplanationTemplates({
			category: category as string,
		});
		res.json(templates);
	}),
);

router.post(
	"/explanations/:id/use",
	requireAuth,
	asyncHandler(async (req, res) => {
		const { id } = req.params;
		await knowledgeHubService.incrementTemplateUsage(id);
		res.json({ success: true });
	}),
);

router.post(
	"/simplify",
	requireAuth,
	asyncHandler(async (req, res) => {
		const { text } = req.body;
		if (!text || typeof text !== "string") {
			return res.status(400).json({ error: "Text is required" });
		}
		const simplified = await knowledgeHubService.simplifyTextWithAI(text);
		res.json({ simplified });
	}),
);

router.get(
	"/explanations/:id",
	asyncHandler(async (req, res) => {
		const template = await knowledgeHubService.getExplanationTemplateById(
			req.params.id,
		);
		if (!template) {
			return res.status(404).json({ error: "Explanation template not found" });
		}
		res.json(template);
	}),
);

router.post(
	"/explanations",
	requireRole("superadmin", "admin"),
	asyncHandler(async (req, res) => {
		const createdBy = (req as any).user?.id || "system";
		const result = await knowledgeHubService.createExplanationTemplate(
			req.body,
			createdBy,
		);
		res.json(result[0]);
	}),
);

router.post(
	"/explanations/:id/share",
	requireAuth,
	asyncHandler(async (req, res) => {
		const { clientId, clientName, shareMethod } = req.body;
		const template = await knowledgeHubService.getExplanationTemplateById(
			req.params.id,
		);

		if (!template) {
			return res.status(404).json({ error: "Template not found" });
		}

		await knowledgeHubService.logAuditEvent({
			userId: (req as any).user?.id || "anonymous",
			userRole: (req as any).user?.roles?.[0] || "partner",
			eventType: "explanation_shared",
			resourceType: "explanation_template",
			resourceId: template.id,
			clientId,
			clientName,
			actionDetails: { shareMethod },
			ipAddress: req.ip,
			userAgent: req.headers["user-agent"],
		});

		res.json({
			success: true,
			message: "Explanation shared and logged for compliance",
		});
	}),
);

router.get(
	"/asset-insights",
	asyncHandler(async (req, res) => {
		const { assetClass } = req.query;
		const insights = await knowledgeHubService.getAssetClassInsights(
			assetClass as string,
		);
		res.json(insights);
	}),
);

router.post(
	"/seed-defaults",
	asyncHandler(async (req, res) => {
		const result = await knowledgeHubService.seedDefaultKnowledgeHubData();
		res.json(result);
	}),
);

router.get(
	"/disclaimers",
	asyncHandler(async (req, res) => {
		const { category } = req.query;
		const disclaimers = await knowledgeHubService.getDisclaimers(
			category as string,
		);
		res.json(disclaimers);
	}),
);

router.get(
	"/disclaimers/active/:category",
	asyncHandler(async (req, res) => {
		const disclaimer = await knowledgeHubService.getActiveDisclaimer(
			req.params.category,
		);
		res.json(disclaimer);
	}),
);

router.post(
	"/disclaimers",
	requireRole("superadmin", "admin"),
	asyncHandler(async (req, res) => {
		const createdBy = (req as any).user?.id || "system";
		const result = await knowledgeHubService.createDisclaimer(
			req.body,
			createdBy,
		);
		res.json(result[0]);
	}),
);

router.get(
	"/certifications",
	requireAuth,
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id;
		const certifications =
			await knowledgeHubService.getAgentCertifications(agentId);
		res.json(certifications);
	}),
);

router.get(
	"/certifications/my",
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id;
		if (!agentId) {
			return res.json([]);
		}
		const certifications =
			await knowledgeHubService.getAgentCertifications(agentId);
		res.json(certifications || []);
	}),
);

router.post(
	"/certifications",
	requireAuth,
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id;
		const result = await knowledgeHubService.addAgentCertification(
			agentId,
			req.body,
		);

		await knowledgeHubService.logAuditEvent({
			userId: agentId,
			userRole: (req as any).user?.roles?.[0] || "partner",
			eventType: "certification_updated",
			resourceType: "agent_certification",
			resourceId: result[0].id,
			actionDetails: { certificationType: req.body.certificationType },
			ipAddress: req.ip,
			userAgent: req.headers["user-agent"],
		});

		res.json(result[0]);
	}),
);

router.get(
	"/quizzes",
	asyncHandler(async (req, res) => {
		const { level } = req.query;
		const quizzes = await knowledgeHubService.getCertificationQuizzes(
			level as string,
		);
		res.json(quizzes || []);
	}),
);

router.post(
	"/quizzes/:id/submit",
	requireAuth,
	asyncHandler(async (req, res) => {
		const { answers } = req.body;
		const agentId = (req as any).user?.id;
		const quizId = req.params.id;

		if (!answers || typeof answers !== "object") {
			return res.status(400).json({ error: "Answers are required" });
		}

		const result = await knowledgeHubService.scoreAndSubmitQuizAttempt(
			quizId,
			agentId,
			answers,
		);

		await knowledgeHubService.logAuditEvent({
			userId: agentId,
			userRole: (req as any).user?.roles?.[0] || "partner",
			eventType: "certification_updated",
			resourceType: "quiz_attempt",
			resourceId: result.attemptId,
			actionDetails: { quizId, score: result.score, passed: result.passed },
			ipAddress: req.ip,
			userAgent: req.headers["user-agent"],
		});

		res.json(result);
	}),
);

router.get(
	"/quizzes/attempts",
	requireAuth,
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id;
		const { quizId } = req.query;
		const attempts = await knowledgeHubService.getQuizAttempts(
			agentId,
			quizId as string,
		);
		res.json(attempts);
	}),
);

router.get(
	"/audit-logs",
	requireRole("superadmin", "admin"),
	asyncHandler(async (req, res) => {
		const { userId, eventType, startDate, endDate, limit } = req.query;
		const logs = await knowledgeHubService.getAuditLogs({
			userId: userId as string,
			eventType: eventType as string,
			startDate: startDate ? new Date(startDate as string) : undefined,
			endDate: endDate ? new Date(endDate as string) : undefined,
			limit: limit ? Number.parseInt(limit as string, 10) : 100,
		});
		res.json(logs);
	}),
);

// ── NISM E-Learning LMS (LTI 1.3 / xAPI) Routes ─────────────────────────────

// GET /api/knowledge-hub/nism/courses — list accredited NISM courses with progress
router.get(
	"/nism/courses",
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id || "guest-advisor";
		const courses = await nismLmsService.getCoursesWithAgentStatus(agentId);
		res.json({ success: true, courses });
	}),
);

// POST /api/knowledge-hub/nism/courses/:courseId/enroll — enroll in course
router.post(
	"/nism/courses/:courseId/enroll",
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id || "guest-advisor";
		const { courseId } = req.params;
		const result = await nismLmsService.enrollAgent(agentId, courseId);
		res.json(result);
	}),
);

// POST /api/knowledge-hub/nism/courses/:courseId/launch — LTI 1.3 SSO launch
router.post(
	"/nism/courses/:courseId/launch",
	asyncHandler(async (req, res) => {
		const user = (req as any).user;
		const agentId = user?.id || "guest-advisor";
		const agentName = `${user?.firstName || "Advisor"} ${user?.lastName || ""}`.trim();
		const agentEmail = user?.email || "advisor@fintekpro.com";
		const { courseId } = req.params;

		const launchData = await nismLmsService.generateLtiLaunch(
			agentId,
			courseId,
			agentName,
			agentEmail,
		);

		if (user) {
			knowledgeHubService.logAuditEvent({
				userId: agentId,
				userRole: user?.roles?.[0] || "partner",
				eventType: "nism_course_launched",
				resourceType: "nism_lms_course",
				resourceId: courseId,
				actionDetails: { courseId, launchUrl: launchData.launchUrl },
				ipAddress: req.ip,
				userAgent: req.headers["user-agent"],
			}).catch(() => {});
		}

		res.json({ success: true, ...launchData });
	}),
);

// POST /api/knowledge-hub/nism/xapi/statements — Ingest xAPI / TinCan statement webhook
router.post(
	"/nism/xapi/statements",
	asyncHandler(async (req, res) => {
		const statement = req.body;
		if (!statement?.actor || !statement.verb || !statement.object) {
			return res.status(400).json({ error: "Invalid xAPI statement format" });
		}

		const result = await nismLmsService.ingestXApiStatement(statement);
		res.json(result);
	}),
);

// POST /api/knowledge-hub/nism/video-telemetry — Track IEEE xAPI video events (played, paused, seeked, completed)
router.post(
	"/nism/video-telemetry",
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id || req.body?.agentId || "guest-advisor";
		const { courseId, chapterNumber, verb, currentTimeSec, durationSec, playbackSpeed, sessionMetadata } = req.body;

		if (!courseId || typeof chapterNumber !== "number" || !verb) {
			return res.status(400).json({
				success: false,
				error: "Missing required fields: courseId, chapterNumber, verb",
			});
		}

		const result = await nismLmsService.recordVideoTelemetry({
			agentId,
			courseId,
			chapterNumber,
			verb,
			currentTimeSec: Number(currentTimeSec) || 0,
			durationSec: Number(durationSec) || 0,
			playbackSpeed: Number(playbackSpeed) || 1,
			sessionMetadata,
		});

		res.json(result);
	}),
);

// GET /api/knowledge-hub/nism/summary — NISM metrics and CPE summary
router.get(
	"/nism/summary",
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id || "guest-advisor";
		const summary = await nismLmsService.getAgentSummary(agentId);
		res.json({ success: true, summary });
	}),
);

// GET /api/knowledge-hub/nism/courses/:courseId/practice-test — fetch interactive practice test MCQs
router.get(
	"/nism/courses/:courseId/practice-test",
	asyncHandler(async (req, res) => {
		const { courseId } = req.params;
		const mode = (req.query.mode as string) || (req.query.count ? String(req.query.count) : undefined);
		const paperId = req.query.paperId as string;
		const chapter = req.query.chapter ? Number.parseInt(req.query.chapter as string, 10) : undefined;
		const testType = req.query.testType as "exam" | "practice";
		const count = req.query.count ? Number.parseInt(req.query.count as string, 10) : undefined;

		const data = nismLmsService.getPracticeQuestions(courseId, {
			mode,
			paperId,
			chapter,
			testType,
			count,
		});
		res.json({ success: true, ...data });
	}),
);

// GET /api/knowledge-hub/nism/courses/:courseId/curriculum — official 22-chapter curriculum & study notes
router.get(
	"/nism/courses/:courseId/curriculum",
	asyncHandler(async (req, res) => {
		const { courseId } = req.params;
		const curriculum = nismCurriculumService.getCurriculum(courseId);
		if (!curriculum) {
			return res.status(404).json({ error: `Curriculum not found for course ${courseId}` });
		}
		res.json({ success: true, curriculum });
	}),
);

// POST /api/knowledge-hub/nism/courses/:courseId/generate-paper — AI-synthesized NISM questions from study material
router.post(
	"/nism/courses/:courseId/generate-paper",
	asyncHandler(async (req, res) => {
		const { courseId } = req.params;
		const { topicOrChapter, count, difficulty } = req.body;
		const result = await nismLmsService.generateNismQuestionPaperFromCurriculum({
			courseId,
			topicOrChapter,
			count: count ? Number.parseInt(String(count), 10) : 10,
			difficulty: difficulty === "advanced" ? "advanced" : "standard",
		});
		res.json(result);
	}),
);

// POST /api/knowledge-hub/nism/courses/:courseId/practice-test/submit — evaluate practice test
router.post(
	"/nism/courses/:courseId/practice-test/submit",
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id || "guest-advisor";
		const { courseId } = req.params;
		const { answers, questionIds } = req.body;

		if (!answers || typeof answers !== "object") {
			return res.status(400).json({ error: "Answers object is required" });
		}

		const result = await nismLmsService.submitPracticeTest(
			courseId,
			answers,
			agentId,
			Array.isArray(questionIds) ? questionIds : undefined,
		);

		const user = (req as any).user;
		if (user) {
			knowledgeHubService.logAuditEvent({
				userId: agentId,
				userRole: user?.roles?.[0] || "partner",
				eventType: "nism_practice_test_submitted",
				resourceType: "nism_practice_test",
				resourceId: courseId,
				actionDetails: {
					courseId,
					scorePercentage: result.scorePercentage,
					passed: result.passed,
				},
				ipAddress: req.ip,
				userAgent: req.headers["user-agent"],
			}).catch(() => {});
		}

		res.json(result);
	}),
);

// ── IRDAI POSP 15-Hour Mandatory Training Routes ─────────────────────────────

// GET /api/knowledge-hub/irdai/modules — list 15-hr POSP modules & training summary
router.get(
	"/irdai/modules",
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id || "guest-advisor";
		const data = await irdaiPospTrainingService.getModulesWithProgress(agentId);
		res.json({ success: true, ...data });
	}),
);

// POST /api/knowledge-hub/irdai/heartbeat — record 60-second verified engagement
router.post(
	"/irdai/heartbeat",
	requireAuth,
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id;
		const { moduleId } = req.body;
		if (!moduleId) {
			return res.status(400).json({ error: "moduleId is required" });
		}
		const result = await irdaiPospTrainingService.recordHeartbeat(agentId, moduleId);
		res.json(result);
	}),
);

// GET /api/knowledge-hub/irdai/exam/questions — fetch 50 MCQs
router.get(
	"/irdai/exam/questions",
	requireAuth,
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id;
		const data = await irdaiPospTrainingService.getExamQuestions(agentId);
		res.json(data);
	}),
);

// POST /api/knowledge-hub/irdai/exam/submit — submit POSP exam
router.post(
	"/irdai/exam/submit",
	requireAuth,
	asyncHandler(async (req, res) => {
		const user = (req as any).user;
		const agentId = user?.id;
		const candidateName = `${user?.firstName || "Candidate"} ${user?.lastName || ""}`.trim();
		const { answers } = req.body;

		if (!answers || typeof answers !== "object") {
			return res.status(400).json({ error: "Answers object is required" });
		}

		const result = await irdaiPospTrainingService.submitExam(agentId, answers, candidateName);

		await knowledgeHubService.logAuditEvent({
			userId: agentId,
			userRole: user?.roles?.[0] || "agent",
			eventType: "irdai_posp_exam_submitted",
			resourceType: "irdai_posp_examination",
			resourceId: result.certificateNumber || "attempt",
			actionDetails: {
				scorePercentage: result.scorePercentage,
				passed: result.passed,
				certificateNumber: result.certificateNumber,
			},
			ipAddress: req.ip,
			userAgent: req.headers["user-agent"],
		});

		res.json(result);
	}),
);

// GET /api/knowledge-hub/irdai/practice-test — fetch IRDAI practice questions
router.get(
	"/irdai/practice-test",
	asyncHandler(async (req, res) => {
		const paperId = req.query.paperId as string;
		const data = irdaiPospTrainingService.getPracticeQuestions(paperId);
		res.json({ success: true, ...data });
	}),
);

// POST /api/knowledge-hub/irdai/practice-test/submit — evaluate IRDAI practice test
router.post(
	"/irdai/practice-test/submit",
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id || "guest-advisor";
		const { answers, paperId } = req.body;

		if (!answers || typeof answers !== "object") {
			return res.status(400).json({ error: "Answers object is required" });
		}

		const result = await irdaiPospTrainingService.submitPracticeTest(answers, agentId, paperId);

		const user = (req as any).user;
		if (user) {
			knowledgeHubService.logAuditEvent({
				userId: agentId,
				userRole: user?.roles?.[0] || "partner",
				eventType: "irdai_practice_test_submitted",
				resourceType: "irdai_practice_test",
				resourceId: "irdai-posp",
				actionDetails: {
					scorePercentage: result.scorePercentage,
					passed: result.passed,
				},
				ipAddress: req.ip,
				userAgent: req.headers["user-agent"],
			}).catch(() => {});
		}

		res.json(result);
	}),
);

// ── Regulatory Compliance, Omnisearch, Pitch Generator & Flashcards ─────────

// GET /api/knowledge-hub/cpe-expiry-status — 3-year expiry countdown & CPE tracking
router.get(
	"/cpe-expiry-status",
	asyncHandler(async (req, res) => {
		const agentId = (req as any).user?.id || "guest-advisor";
		const data = await knowledgeHubService.getCpeAndExpiryStatus(agentId);
		res.json({ success: true, ...data });
	}),
);

// GET /api/knowledge-hub/omnisearch — unified cross-hub search
router.get(
	"/omnisearch",
	asyncHandler(async (req, res) => {
		const query = (req.query.q as string) || "";
		const results = await knowledgeHubService.omnisearch(query);
		res.json({ success: true, ...results });
	}),
);

// POST /api/knowledge-hub/generate-pitch — FASP-AI client pitch generator
router.post(
	"/generate-pitch",
	asyncHandler(async (req, res) => {
		const { productTitle, productType, persona, channel, keyFeatures, riskProfile } = req.body;
		if (!productTitle) {
			return res.status(400).json({ error: "productTitle is required" });
		}

		const result = await knowledgeHubService.generateClientPitch({
			productTitle,
			productType,
			persona: persona || "young_wealth_builder",
			channel: channel || "whatsapp",
			keyFeatures,
			riskProfile,
		});

		res.json({ success: true, ...result });
	}),
);

// GET /api/knowledge-hub/flashcards — spaced repetition flashcard decks
router.get(
	"/flashcards",
	asyncHandler(async (req, res) => {
		const category = req.query.category as string;
		const cards = knowledgeHubService.getHighYieldFlashcards(category);
		res.json({ success: true, count: cards.length, flashcards: cards });
	}),
);

// ── AMC Integration Endpoints ───────────────────────────────────────────────

// GET /api/knowledge-hub/amc/directory — master directory of all 52 SEBI & IFSCA registered AMCs
router.get(
	"/amc/directory",
	asyncHandler(async (req, res) => {
		const tier = req.query.tier as string | undefined;
		const search = req.query.search as string | undefined;
		const amcs = getAmcDirectory({ tier, search });
		res.json({
			success: true,
			total: amcs.length,
			amcs,
			meta: {
				timestamp: new Date().toISOString(),
				version: "1.1",
			},
		});
	}),
);

// GET /api/knowledge-hub/amc/insights — fetch market commentaries & strategist outlooks from top AMCs
router.get(
	"/amc/insights",
	asyncHandler(async (req, res) => {
		const tier = req.query.tier as string | undefined;
		const search = req.query.search as string | undefined;
		const insights = amcKnowledgeHubService.getAmcStrategistInsights({ tier, search });
		res.json({
			success: true,
			count: insights.length,
			insights,
			meta: {
				timestamp: new Date().toISOString(),
				version: "1.1",
				providers: insights.map((i) => i.amcName),
			},
		});
	}),
);

// GET /api/knowledge-hub/amc/schemes/:code/factsheet — get rich AMC scheme factsheet
router.get(
	"/amc/schemes/:code/factsheet",
	asyncHandler(async (req, res) => {
		const { code } = req.params;
		const factsheet = await amcKnowledgeHubService.getSchemeFactsheet(code);
		if (!factsheet) {
			return res.status(404).json({
				success: false,
				error: "Scheme factsheet not found",
				code: "SCHEME_NOT_FOUND",
			});
		}
		res.json({
			success: true,
			factsheet,
			meta: {
				timestamp: new Date().toISOString(),
				source: "AMC_RTA_ACCORD",
			},
		});
	}),
);

// POST /api/knowledge-hub/amc/sync — admin-triggered synchronization of AMC factsheets & explanation templates
router.post(
	"/amc/sync",
	requireRole("superadmin", "admin", "master_agent", "partner", "partner_ops", "agent", "sub_agent"),
	asyncHandler(async (req, res) => {
		const userId = (req as any).user?.id || "system";
		const [productsResult, templatesResult] = await Promise.all([
			amcKnowledgeHubService.syncAmcProductsToKnowledgeHub(userId),
			amcKnowledgeHubService.syncAmcExplanationTemplates(userId),
		]);

		res.json({
			success: true,
			message: "AMC Knowledge Hub synchronization complete",
			products: productsResult,
			templates: templatesResult,
			meta: {
				timestamp: new Date().toISOString(),
				syncedBy: userId,
			},
		});
	}),
);

export default router;
