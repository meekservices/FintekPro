import { Router, Request, Response } from "express";
import { storage } from "../storage";
import multer from "multer";
import { db } from "../db";
import {
	portfolios,
	portfolioHoldings,
	prospectLeads,
	agentLeads,
	prospectClients,
} from "@shared/schema";
import { and, eq, inArray, ne, or, desc as descOrd } from "drizzle-orm";
import {
	agentProspectWizardService,
	ProspectPortfolioHolding,
	ProspectRiskProfile,
	DuplicateCheckResult,
	getListedStocksBySector,
	getAvailableBroadSectors,
	getListedStockRecommendations,
	getUnlistedStocksBySector,
	getAvailableUnlistedSectors,
	getUnlistedStockRecommendations,
	populateUnlistedBroadSectors,
	isSipRestricted,
} from "../services/agent-prospect-wizard-service";
import { schemeGovernanceService } from "../services/scheme-governance-service";
import { z } from "zod";
import { ZohoConnectionResolver } from "../zoho/connection-resolver";
import { unifiedPortfolioImportService } from "../services/unified-portfolio-import-service";
import { assertLotsNotDropped } from "../services/holding-transformer";
import { requireAuth, requireRole } from "../middleware/roleMiddleware";
import { prospectReadinessService } from "../services/prospect-readiness-service";
import { portfolioAnalyticsDataService } from "../services/portfolio-analytics-data-service";
import {
	enrichAndScoreProspect,
	bulkScoreProspects,
	getSectorBenchmarks,
	getBenchmarkForSegment,
	bustBenchmarkCache,
} from "../services/prospect-scoring-engine";
import { prospectScoreHistory } from "@shared/schema";
import {
	getBatchEnrichContactsStatus,
	startAsyncBatchEnrichContacts,
} from "../services/prospect-contact-enricher";
import {
	ProspectServiceError,
	unifiedProspectEditService,
} from "../services/unified-prospect-edit-service";

// Multer setup for CAS file upload
const upload = multer({
	storage: multer.memoryStorage(),
	limits: { fileSize: 15 * 1024 * 1024 },
	fileFilter: (req, file, cb) => {
		if (
			file.mimetype === "application/pdf" ||
			file.mimetype === "application/x-pdf"
		) {
			cb(null, true);
		} else {
			cb(new Error("Only PDF files are allowed"));
		}
	},
});

const router = Router();

const createProspectSchema = z.object({
	name: z.string().min(2),
	email: z
		.string()
		.email()
		.optional()
		.or(z.literal(""))
		.transform((v) => v || undefined),
	mobile: z
		.string()
		.optional()
		.transform((v) => v?.trim() || undefined),
	pan: z
		.string()
		.optional()
		.transform((v) => {
			const trimmed = v?.trim().toUpperCase();
			if (!trimmed || trimmed.length === 0) return undefined;
			if (trimmed.length !== 10) return undefined; // Invalid PAN length, treat as no PAN
			return trimmed;
		}),
	clientType: z.string().optional(),
	indicativeRiskProfile: z.string().optional(),
	notes: z.string().optional(),
});

const riskProfileSchema = z.object({
	riskTolerance: z.enum([
		"conservative",
		"moderate",
		"aggressive",
		"very_aggressive",
	]),
	investmentHorizon: z.enum([
		"3_months",
		"6_months",
		"9_months",
		"1_year",
		"short_term",
		"medium_term",
		"long_term",
	]),
	primaryGoal: z.string(),
	monthlyIncome: z.number().optional(),
	existingInvestments: z.number().optional(),
	liquidityNeeds: z.enum(["low", "medium", "high"]).optional(),
});

const portfolioHoldingSchema = z.object({
	productType: z.string(),
	productName: z.string(),
	quantity: z.number(),
	currentValue: z.number(),
	purchasePrice: z.number().optional(),
	purchaseDate: z.string().optional(),
	isin: z.string().optional(),
	category: z.string().optional(),
});

// Backend format schema for holdings persistence (uses name/assetType/productType)
const backendHoldingSchema = z.object({
	id: z.string().optional(),
	name: z.string(),
	isin: z.string().optional(),
	symbol: z.string().optional(),
	assetType: z.enum([
		"equity",
		"mutual_fund",
		"etf",
		"bond",
		"gold",
		"fd",
		"other",
	]),
	productType: z.string().optional(), // Preserves original type (pms, aif, insurance)
	quantity: z.number(),
	averageCost: z.number().optional(),
	purchasePrice: z.number().optional(),
	purchaseDate: z.string().optional(),
	currentValue: z.number(),
	currentNav: z.number().optional(),
	investedValue: z.number().optional(),
	unrealizedGain: z.number().optional(),
	unrealizedGainPercent: z.number().optional(),
	folioNumber: z.string().optional(),
	broker: z.string().optional(),
	confidenceScore: z.number().optional(),
	category: z.string().optional(),
});

// Lot schema for capital gains tracking - supports multiple date formats from CAS parser
// Note: All date fields are optional for backward compatibility, but at least one should be present for tax calculations
const holdingLotSchema = z.object({
	purchaseDate: z.string().optional(),
	transactionDate: z.union([z.string(), z.date()]).optional(),
	transactionDateStr: z.string().optional(),
	transactionType: z.string().optional(),
	units: z.coerce.number(),
	nav: z.coerce.number(),
	amount: z.coerce.number().optional(),
	stampDuty: z.coerce.number().optional(),
	stt: z.coerce.number().optional(),
	grandfatheredValue: z.coerce.number().optional(),
	isGrandfathered: z.boolean().optional(),
});

// Flexible schema that accepts both frontend (productName/productType) and backend (name/assetType) formats
const flexibleHoldingSchema = z.object({
	id: z.string().optional(),
	name: z.string().optional(),
	productName: z.string().optional(),
	isin: z.string().optional(),
	symbol: z.string().optional(),
	assetType: z
		.enum(["equity", "mutual_fund", "etf", "bond", "gold", "fd", "other"])
		.optional(),
	productType: z.string().optional(),
	quantity: z.coerce.number(),
	averageCost: z.coerce.number().optional(),
	currentValue: z.coerce.number(),
	currentNav: z.coerce.number().optional(),
	investedValue: z.coerce.number().optional(),
	unrealizedGain: z.coerce.number().optional(),
	unrealizedGainPercent: z.coerce.number().optional(),
	purchasePrice: z.coerce.number().optional(),
	purchaseDate: z.string().optional(),
	folioNumber: z.string().optional(),
	broker: z.string().optional(),
	confidenceScore: z.coerce.number().optional(),
	category: z.string().optional(),
	// Lot-level data for capital gains tracking (from CAS parsing)
	firstPurchaseDate: z.string().optional(),
	lots: z.array(holdingLotSchema).optional(),
	holdingTier: z.string().optional(),
	eligibleForTax: z.boolean().optional(),
	amc: z.string().optional(),
});

// Helper to normalize holdings to backend format
function normalizeHoldings(holdings: any[]): any[] {
	return holdings.map((h) => {
		const name = h.name || h.productName || "Unknown";
		let assetType = h.assetType;
		if (!assetType && h.productType) {
			const typeMap: Record<string, string> = {
				mutual_fund: "mutual_fund",
				equity: "equity",
				stock: "equity",
				etf: "etf",
				bond: "bond",
				gold: "gold",
				fd: "fd",
			};
			assetType = typeMap[h.productType.toLowerCase()] || "other";
		}
		return {
			...h,
			name,
			assetType: assetType || "other",
			quantity: h.quantity || 0,
			currentValue: h.currentValue || 0,
		};
	});
}

const customAllocationsSchema = z.object({
	equity: z.number().min(0).max(100).default(0),
	debt: z.number().min(0).max(100).default(0),
	hybrid: z.number().min(0).max(100).default(0),
	gold: z.number().min(0).max(100).default(0),
	silver: z.number().min(0).max(100).default(0),
	index: z.number().min(0).max(100).default(0),
	etf: z.number().min(0).max(100).default(0),
	listed_stocks: z.number().min(0).max(100).default(0),
	unlisted_stocks: z.number().min(0).max(100).default(0),
	reit: z.number().min(0).max(100).default(0),
	invit: z.number().min(0).max(100).default(0),
	bonds: z.number().min(0).max(100).default(0),
	mld: z.number().min(0).max(100).default(0),
	pms: z.number().min(0).max(100).default(0),
	aif: z.number().min(0).max(100).default(0),
	global_advisory: z.number().min(0).max(100).default(0),
	us_markets: z.number().min(0).max(100).default(0),
	europe_markets: z.number().min(0).max(100).default(0),
	asia_pacific_markets: z.number().min(0).max(100).default(0),
	emerging_markets: z.number().min(0).max(100).default(0),
	international: z.number().min(0).max(100).default(0),
});

const globalAdvisorySelectionsSchema = z
	.record(z.string(), z.array(z.string()))
	.optional();

const proposalSectionsSchema = z
	.object({
		exitLoadCalendar: z.boolean().default(true),
		capitalGainsSummary: z.boolean().default(true),
		portfolioHealthScore: z.boolean().default(true),
		expenseRatioAnalysis: z.boolean().default(true),
		dividendProjection: z.boolean().default(true),
		riskHeatmap: z.boolean().default(true),
		goalGapAnalysis: z.boolean().default(true),
		benchmarkComparison: z.boolean().default(true),
		priorityRecommendations: z.boolean().default(true),
		sipRecommendations: z.boolean().default(true),
		whatIfSimulator: z.boolean().default(true),
		executiveSummary: z.boolean().default(true),
	})
	.optional();

const generateProposalSchema = z.object({
	prospectId: z.string(),
	prospectData: z.object({
		name: z.string(),
		email: z.string().optional(),
		mobile: z.string().optional(),
		pan: z.string().optional(),
	}),
	holdings: z.array(flexibleHoldingSchema),
	riskProfile: riskProfileSchema,
	freshInvestmentAmount: z.number().min(0),
	customAllocations: customAllocationsSchema.optional(),
	selectedCategories: z.array(z.string()).optional(),
	investmentGoals: z
		.array(
			z.object({
				goalType: z.string(),
				targetAmount: z.number(),
				timelineYears: z.number(),
				monthlyContribution: z.number(),
				priority: z.string().optional(),
			}),
		)
		.optional(),
	globalAdvisorySelections: globalAdvisorySelectionsSchema,
	proposalSections: proposalSectionsSchema,
	analyticsData: z.any().optional(),
});

router.post("/prospects", async (req: Request, res: Response) => {
	try {
		const agentId = (req as any).user?.id;
		if (!agentId) {
			return res
				.status(401)
				.json({ success: false, message: "Authentication required" });
		}

		// Use safeParse so Zod validation errors return user-friendly messages
		// instead of raw JSON ZodError strings reaching the client toast
		const parsed = createProspectSchema.safeParse(req.body);
		if (!parsed.success) {
			const firstError = parsed.error.issues[0];
			const field = firstError?.path?.join(".") || "field";
			const msg = firstError?.message || "Invalid input";
			const fieldLabel: Record<string, string> = {
				name: "Full Name",
				email: "Email Address",
				mobile: "Mobile Number",
				pan: "PAN Number",
			};
			const label = fieldLabel[field] || field;
			return res.status(400).json({
				success: false,
				message: `${label}: ${msg}`,
				code: "VALIDATION_ERROR",
			});
		}
		const data = parsed.data;
		const result = await agentProspectWizardService.createProspect(
			agentId,
			data,
		);

		// Fire notification asynchronously so it never blocks the response
		if (typeof result === "string") {
			storage
				.createAgentNotification({
					agentId,
					title: "New Prospect Added",
					body: `${data.name} has been added as a prospect.`,
					type: "prospect",
					link: `/agent-prospect-wizard?edit=${result}`,
				})
				.catch(() => {});
		}

		// Check if result is a duplicate check response
		if (typeof result === "object" && "isDuplicate" in result) {
			const duplicateResult = result as DuplicateCheckResult;
			return res.status(409).json({
				success: false,
				isDuplicate: true,
				duplicateType: duplicateResult.duplicateType,
				existingRecord: duplicateResult.existingRecord,
				message: duplicateResult.message,
				canRequestMapping: duplicateResult.canRequestMapping,
			});
		}

		// Zoho CRM decommissioned — prospects are stored natively in FintekPro DB
		const zohoLeadId: string | null = null;

		res.json({ success: true, prospectId: result, zohoLeadId });
	} catch (error: any) {
		// eslint-disable-next-line no-console
		console.error("[Agent Wizard] Error creating prospect:", error);
		// Prevent raw Zod JSON from reaching the client
		const message =
			error?.name === "ZodError"
				? "Please check your input and try again."
				: (error?.message ?? "Failed to create prospect.");
		res.status(400).json({ success: false, message });
	}
});

// Request client mapping (agent endpoint)
router.post("/request-mapping", async (req: Request, res: Response) => {
	try {
		const agentId = (req as any).user?.id;
		const user = (req as any).user;
		if (!agentId) {
			return res
				.status(401)
				.json({ success: false, message: "Authentication required" });
		}

		const {
			clientId,
			pan,
			email,
			mobile,
			name,
			currentAgentId,
			currentAgentName,
			reason,
		} = req.body;
		const agentName =
			[user.firstName, user.lastName].filter(Boolean).join(" ") || user.email;

		const result = await agentProspectWizardService.requestClientMapping(
			agentId,
			agentName,
			{
				clientId,
				pan,
				email,
				mobile,
				name,
				currentAgentId,
				currentAgentName,
				reason,
			},
		);

		res.json({ success: true, ...result });
	} catch (error: any) {
  // eslint-disable-next-line no-console
		console.error("[Agent Wizard] Error requesting mapping:", error);
		res.status(400).json({ success: false, message: error.message });
	}
});

// Admin: Get pending mapping requests
router.get("/admin/mapping-requests", async (req: Request, res: Response) => {
	try {
		const user = (req as any).user;
		if (
			!user?.roles?.includes("admin") &&
			!user?.roles?.includes("superadmin")
		) {
			return res
				.status(403)
				.json({ success: false, message: "Admin access required" });
		}

		const requests =
			await agentProspectWizardService.getPendingMappingRequests();
		res.json({ success: true, requests });
	} catch (error: any) {
  // eslint-disable-next-line no-console
		console.error("[Agent Wizard] Error fetching mapping requests:", error);
		res.status(500).json({ success: false, message: error.message });
	}
});

// Admin: Approve/reject mapping request
router.post(
	"/admin/mapping-requests/:id/:action",
	async (req: Request, res: Response) => {
		try {
			const user = (req as any).user;
			if (
				!user?.roles?.includes("admin") &&
				!user?.roles?.includes("superadmin")
			) {
				return res
					.status(403)
					.json({ success: false, message: "Admin access required" });
			}

			const { id, action } = req.params;
			if (action !== "approve" && action !== "reject") {
				return res
					.status(400)
					.json({ success: false, message: "Invalid action" });
			}

			const { rejectionReason } = req.body;
			const result = await agentProspectWizardService.processMappingRequest(
				id,
				action,
				user.id,
				rejectionReason,
			);
			res.json(result);
		} catch (error: any) {
   // eslint-disable-next-line no-console
			console.error("[Agent Wizard] Error processing mapping request:", error);
			res.status(400).json({ success: false, message: error.message });
		}
	},
);

router.get("/prospects", async (req: Request, res: Response) => {
	try {
		const agentId = (req as any).user?.id;
		if (!agentId) {
			return res
				.status(401)
				.json({ success: false, message: "Authentication required" });
		}

		const prospects =
			await agentProspectWizardService.getAgentProspects(agentId);
		res.json({ success: true, prospects });
	} catch (error: any) {
  // eslint-disable-next-line no-console
		console.error("[Agent Wizard] Error fetching prospects:", error);
		res.status(500).json({ success: false, message: error.message });
	}
});

// ── Static sub-collection routes must come BEFORE /:id wildcard ──────────────

/**
 * GET /api/agent-wizard/prospects/top-ranked
 * Returns top prospects sorted by compositeScore DESC (Upgrade 6).
 * MUST be before /:id to avoid Express capturing "top-ranked" as an id param.
 */
router.get(
	"/prospects/top-ranked",
	requireAuth,
	async (req: Request, res: Response) => {
		try {
			const userId = (req as any).user?.id as string | undefined;
			const limit = Math.min(
				Math.max(1, Number.parseInt(String(req.query.limit || "200")) || 200),
				500,
			);
			const { isNotNull: isNotNullStatic } = await import("drizzle-orm");

			const [b2bRows, manualRows, wizardRows] = await Promise.all([
				db
					.select({
						id: prospectLeads.id,
						cin: prospectLeads.cin,
						companyName: prospectLeads.companyName,
						primaryContactName: prospectLeads.primaryContactName,
						primaryContactDesignation: prospectLeads.primaryContactDesignation,
						primaryEmail: prospectLeads.primaryEmail,
						primaryMobile: prospectLeads.primaryMobile,
						city: prospectLeads.city,
						state: prospectLeads.state,
						industrySegment: prospectLeads.industrySegment,
						compositeScore: prospectLeads.compositeScore,
						wealthScore: prospectLeads.wealthScore,
						activityScore: prospectLeads.activityScore,
						relationshipScore: prospectLeads.relationshipScore,
						estimatedNetworth: prospectLeads.estimatedNetworth,
						investableSurplus: prospectLeads.investableSurplus,
						leadQuality: prospectLeads.leadQuality,
						leadScore: prospectLeads.leadScore,
						status: prospectLeads.status,
						notes: prospectLeads.notes,
						assignedTo: prospectLeads.assignedTo,
						scoredAt: prospectLeads.scoredAt,
					})
					.from(prospectLeads)
					.where(
						and(
							ne(prospectLeads.status, "rejected"),
							userId
								? or(
										isNotNullStatic(prospectLeads.compositeScore),
										eq(prospectLeads.assignedTo, userId),
									)
								: isNotNullStatic(prospectLeads.compositeScore),
						),
					)
					.orderBy(descOrd(prospectLeads.compositeScore))
					.limit(limit),
				userId
					? db
							.select({
								id: agentLeads.id,
								name: agentLeads.name,
								email: agentLeads.email,
								phone: agentLeads.phone,
								stage: agentLeads.stage,
								source: agentLeads.source,
								potentialValue: agentLeads.potentialValue,
								score: agentLeads.score,
								notes: agentLeads.notes,
								agentId: agentLeads.agentId,
								createdAt: agentLeads.createdAt,
							})
							.from(agentLeads)
							.where(eq(agentLeads.agentId, userId))
							.limit(500)
					: Promise.resolve([]),
				userId
					? db
							.select({
								id: prospectClients.id,
								name: prospectClients.name,
								email: prospectClients.email,
								mobile: prospectClients.mobile,
								pan: prospectClients.pan,
								state: prospectClients.state,
								clientType: prospectClients.clientType,
								investmentGoals: prospectClients.investmentGoals,
								agentId: prospectClients.agentId,
								createdAt: prospectClients.createdAt,
							})
							.from(prospectClients)
							.where(
								and(
									eq(prospectClients.agentId, userId),
									ne(prospectClients.state, "inactive"),
								),
							)
							.limit(500)
					: Promise.resolve([]),
			]);

			const seenPhones = new Set<string>();
			const seenEmails = new Set<string>();
			const seenNames = new Set<string>();

			const normalizePhone = (ph?: string | null) => {
				if (!ph || ph.startsWith("+XXXX")) return "";
				const digits = ph.replace(/\D/g, "");
				return digits.length >= 10 ? digits.slice(-10) : "";
			};
			const normalizeEmail = (em?: string | null) =>
				(em || "").trim().toLowerCase();
			const normalizeName = (nm?: string | null) =>
				(nm || "").trim().toLowerCase();

			const registerKeys = (
				ph?: string | null,
				em?: string | null,
				nm?: string | null,
			) => {
				const pKey = normalizePhone(ph);
				const eKey = normalizeEmail(em);
				const nKey = normalizeName(nm);
				if (pKey) seenPhones.add(pKey);
				if (eKey) seenEmails.add(eKey);
				if (nKey) seenNames.add(nKey);
			};
			const hasSeen = (
				ph?: string | null,
				em?: string | null,
				nm?: string | null,
			) => {
				const pKey = normalizePhone(ph);
				const eKey = normalizeEmail(em);
				const nKey = normalizeName(nm);
				return (
					(!!pKey && seenPhones.has(pKey)) ||
					(!!eKey && seenEmails.has(eKey)) ||
					(!!nKey && seenNames.has(nKey))
				);
			};
			const toTier = (cs: number) =>
				cs >= 80
					? "platinum"
					: cs >= 60
						? "gold"
						: cs >= 40
							? "silver"
							: "bronze";

			const unified: any[] = [];

			for (const r of b2bRows) {
				if (hasSeen(r.primaryMobile, r.primaryEmail, r.companyName)) continue;
				registerKeys(r.primaryMobile, r.primaryEmail, r.companyName);
				const cs = Number.parseFloat(String(r.compositeScore || "0"));
				unified.push({
					...r,
					origin: "prospect_lead",
					primaryContactName: r.primaryContactName ?? null,
					primaryContactDesignation: r.primaryContactDesignation ?? null,
					primaryEmail: r.primaryEmail ?? null,
					primaryMobile: r.primaryMobile ?? null,
					notes: r.notes ?? null,
					compositeScore: cs,
					wealthScore: Number.parseFloat(String(r.wealthScore || "0")),
					activityScore: Number.parseFloat(String(r.activityScore || "0")),
					relationshipScore: Number.parseFloat(
						String(r.relationshipScore || "0"),
					),
					estimatedNetworth: Number.parseFloat(
						String(r.estimatedNetworth || "0"),
					),
					investableSurplus: Number.parseFloat(
						String(r.investableSurplus || "0"),
					),
					scoreTier: toTier(cs),
				});
			}

			for (const l of manualRows) {
				const nKey = normalizeName(l.name);
				if (nKey && seenNames.has(nKey)) continue;
				registerKeys(l.phone, l.email, l.name);
				const cs = Number(l.score ?? 60);
				const potVal = Number(l.potentialValue) || 0;
				unified.push({
					id: l.id,
					origin: "agent_lead",
					cin: null,
					companyName: l.name,
					primaryContactName: l.name,
					primaryContactDesignation: null,
					primaryEmail: l.email ?? null,
					primaryMobile: l.phone ?? null,
					pan: null,
					notes: l.notes ?? null,
					city: null,
					state: null,
					industrySegment: `Direct Lead (${l.source || "manual"})`,
					compositeScore: cs,
					wealthScore: potVal >= 5000000 ? 75 : 50,
					activityScore: 50,
					relationshipScore: 70,
					estimatedNetworth: potVal,
					investableSurplus: potVal,
					leadQuality: cs >= 80 ? "hot" : cs >= 50 ? "warm" : "cold",
					leadScore: cs,
					status: l.stage || "new",
					assignedTo: l.agentId,
					scoredAt: l.createdAt,
					scoreTier: toTier(cs),
				});
			}

			for (const p of wizardRows) {
				if (hasSeen(p.mobile, p.email, p.name)) continue;
				registerKeys(p.mobile, p.email, p.name);
				const cs = 55;
				unified.push({
					id: p.id,
					origin: "prospect_client",
					cin: null,
					companyName: p.name,
					primaryContactName: p.name,
					primaryContactDesignation: null,
					primaryEmail: p.email ?? null,
					primaryMobile: p.mobile ?? null,
					pan: p.pan ?? null,
					notes: p.investmentGoals ?? null,
					city: null,
					state: null,
					industrySegment: `Prospect (${p.clientType || "individual"})`,
					compositeScore: cs,
					wealthScore: 50,
					activityScore: 50,
					relationshipScore: 60,
					estimatedNetworth: 0,
					investableSurplus: 0,
					leadQuality: "warm",
					leadScore: cs,
					status: p.state || "prospect",
					assignedTo: p.agentId,
					scoredAt: p.createdAt,
					scoreTier: toTier(cs),
				});
			}

			unified.sort((a, b) => b.compositeScore - a.compositeScore);

			res.json({
				success: true,
				prospects: unified.slice(0, limit),
			});
		} catch (error: any) {
   // eslint-disable-next-line no-console
			console.error("[Top Ranked] Error:", error);
			res.status(500).json({ success: false, error: error.message });
		}
	},
);

/**
 * GET /api/agent-wizard/prospects/benchmarks/sector
 * Returns average scores by industry segment (Upgrade 8).
 * Placed before /:id for safety (3-segment path, but consistent ordering is good practice).
 */
router.get(
	"/prospects/benchmarks/sector",
	requireAuth,
	async (_req: Request, res: Response) => {
		try {
			const benchmarks = await getSectorBenchmarks();
			res.json({ success: true, benchmarks });
		} catch (error: any) {
   // eslint-disable-next-line no-console
			console.error("[Sector Benchmarks] Error:", error);
			res.status(500).json({ success: false, error: error.message });
		}
	},
);

/**
 * GET /api/agent-wizard/prospects/enrich-contacts/status
 * Poll live progress of the partner's async contact-enrichment job.
 * Placed BEFORE /:id wildcard.
 */
router.get(
	"/prospects/enrich-contacts/status",
	requireAuth,
	async (req: Request, res: Response) => {
		const user = (req as { user?: { id?: string; roles?: string[]; role?: string } }).user;
		if (!user?.id) {
			return res
				.status(401)
				.json({ success: false, message: "Authentication required" });
		}
		const roles = user.roles || [user.role || "user"];
		const isAdmin = roles.some((r) =>
			["admin", "superadmin", "master_agent"].includes(r),
		);
		const status = getBatchEnrichContactsStatus(isAdmin ? undefined : user.id);
		res.json({
			success: true,
			data: status,
			meta: {
				timestamp: status.calculation_timestamp,
				version: status.engine_version,
			},
		});
	},
);

/**
 * POST /api/agent-wizard/prospects/enrich-contacts
 * Starts async batch enrichment of missing emails and mobile numbers (202 Accepted immediately).
 * Placed BEFORE /:id wildcard.
 */
router.post(
	"/prospects/enrich-contacts",
	requireAuth,
	async (req: Request, res: Response) => {
		try {
			const user = (req as { user?: { id?: string; roles?: string[]; role?: string } }).user;
			if (!user?.id) {
				return res
					.status(401)
					.json({ success: false, message: "Authentication required" });
			}
			const roles = user.roles || [user.role || "user"];
			const isAdmin = roles.some((r) =>
				["admin", "superadmin", "master_agent"].includes(r),
			);
			const requestedLimit = Number(req.body?.limit) || 50;
			const job = startAsyncBatchEnrichContacts({
				agentId: isAdmin ? undefined : user.id,
				limit: Math.min(100, Math.max(1, requestedLimit)),
			});
			res.status(202).json({
				success: true,
				data: job,
				meta: {
					timestamp: job.calculation_timestamp,
					version: job.engine_version,
				},
			});
		} catch (error: unknown) {
			const msg =
				error instanceof Error
					? error.message
					: "Failed to start contact enrichment";
			res.status(500).json({
				success: false,
				error_code: "BATCH_ENRICH_FAILED",
				message: msg,
				retryable: true,
			});
		}
	},
);

// ── Per-prospect routes (/prospects/:id and sub-paths) ────────────────────────

/**
 * PATCH / PUT /api/agent-wizard/prospects/:id
 * Unified partner edit endpoint covering prospect_clients, prospect_leads, and agent_leads.
 */
const handleProspectUpdate = async (req: Request, res: Response) => {
	try {
		const user = (req as { user?: { id?: string; roles?: string[]; role?: string } }).user;
		if (!user?.id) {
			return res
				.status(401)
				.json({ success: false, message: "Authentication required" });
		}
		const roles = user.roles || [user.role || "user"];
		const isAdmin = roles.some((r) =>
			["admin", "superadmin", "master_agent"].includes(r),
		);

		const updated = await unifiedProspectEditService.updateProspect({
			userId: user.id,
			isAdmin,
			id: req.params.id,
			patch: req.body ?? {},
		});

		res.json({
			success: true,
			prospect: updated,
			data: updated,
			meta: {
				timestamp: new Date().toISOString(),
				version: "1.0",
			},
		});
	} catch (error: unknown) {
		if (error instanceof ProspectServiceError) {
			return res.status(error.statusCode).json({
				success: false,
				error_code: error.error_code,
				message: error.message,
				retryable: false,
			});
		}
		const msg =
			error instanceof Error ? error.message : "Failed to update prospect";
		res.status(500).json({
			success: false,
			error_code: "PROSPECT_UPDATE_FAILED",
			message: msg,
			retryable: false,
		});
	}
};

router.patch("/prospects/:id", requireAuth, handleProspectUpdate);
router.put("/prospects/:id", requireAuth, handleProspectUpdate);

/**
 * POST /api/agent-wizard/prospects/:id/enrich-contact
 * Runs single-record non-destructive email & mobile enrichment for any prospect/lead.
 */
router.post(
	"/prospects/:id/enrich-contact",
	requireAuth,
	async (req: Request, res: Response) => {
		try {
			const user = (req as { user?: { id?: string; roles?: string[]; role?: string } }).user;
			if (!user?.id) {
				return res
					.status(401)
					.json({ success: false, message: "Authentication required" });
			}
			const roles = user.roles || [user.role || "user"];
			const isAdmin = roles.some((r) =>
				["admin", "superadmin", "master_agent"].includes(r),
			);

			const result = await unifiedProspectEditService.enrichSingleProspect(
				user.id,
				isAdmin,
				req.params.id,
			);
			res.json({
				success: true,
				data: result,
				meta: {
					timestamp: result.calculation_timestamp,
					version: result.engine_version,
				},
			});
		} catch (error: unknown) {
			if (error instanceof ProspectServiceError) {
				return res.status(error.statusCode).json({
					success: false,
					error_code: error.error_code,
					message: error.message,
					retryable: false,
				});
			}
			const msg =
				error instanceof Error
					? error.message
					: "Failed to enrich prospect contact";
			res.status(500).json({
				success: false,
				error_code: "PROSPECT_ENRICH_FAILED",
				message: msg,
				retryable: true,
			});
		}
	},
);

router.get("/prospects/:id", async (req: Request, res: Response) => {
	try {
		const agentId = (req as any).user?.id;
		if (!agentId) {
			return res
				.status(401)
				.json({ success: false, message: "Authentication required" });
		}

		const prospect = await agentProspectWizardService.getProspect(
			req.params.id,
		);
		if (!prospect) {
			return res
				.status(404)
				.json({ success: false, message: "Prospect not found" });
		}
		if (prospect.agentId !== agentId) {
			return res.status(403).json({ success: false, message: "Access denied" });
		}
		res.json({ success: true, prospect });
	} catch (error: any) {
  // eslint-disable-next-line no-console
		console.error("[Agent Wizard] Error fetching prospect:", error);
		res.status(500).json({ success: false, message: error.message });
	}
});

router.put("/prospects/:id/portfolio", async (req: Request, res: Response) => {
	try {
		const agentId = (req as any).user?.id;
		if (!agentId) {
			return res
				.status(401)
				.json({ success: false, message: "Authentication required" });
		}

		const prospect = await agentProspectWizardService.getProspect(
			req.params.id,
		);
		if (!prospect || prospect.agentId !== agentId) {
			return res.status(403).json({ success: false, message: "Access denied" });
		}

		const flexibleHoldings = z
			.array(flexibleHoldingSchema)
			.parse(req.body.holdings);
		const holdings = normalizeHoldings(flexibleHoldings);
		await agentProspectWizardService.updateProspectPortfolio(
			req.params.id,
			holdings,
		);
		res.json({ success: true });
	} catch (error: any) {
  // eslint-disable-next-line no-console
		console.error("[Agent Wizard] Error updating portfolio:", error);
		res.status(400).json({ success: false, message: error.message });
	}
});

// ============ PROSPECT READINESS ENDPOINTS ============

router.get("/prospects/:id/readiness", async (req: Request, res: Response) => {
	try {
		const agentId = (req as any).user?.id;
		if (!agentId) {
			return res
				.status(401)
				.json({ success: false, message: "Authentication required" });
		}

		const readiness = await prospectReadinessService.checkReadiness(
			req.params.id,
		);
		res.json({ success: true, readiness });
	} catch (error: any) {
  // eslint-disable-next-line no-console
		console.error("[Agent Wizard] Error checking readiness:", error);
		res.status(400).json({ success: false, message: error.message });
	}
});

router.post(
	"/prospects/:id/evaluate-readiness",
	async (req: Request, res: Response) => {
		try {
			const agentId = (req as any).user?.id;
			if (!agentId) {
				return res
					.status(401)
					.json({ success: false, message: "Authentication required" });
			}

			const readiness =
				await prospectReadinessService.evaluateAndAdvanceToReady(req.params.id);
			res.json({ success: true, readiness });
		} catch (error: any) {
   // eslint-disable-next-line no-console
			console.error("[Agent Wizard] Error evaluating readiness:", error);
			res.status(400).json({ success: false, message: error.message });
		}
	},
);

export default router;
