import { Router, Request, Response } from "express";
import { z } from "zod";
import { legalLibraryService } from "../services/legal-library-service";
import { requireAuth, requireCaPortalRole } from "../middleware/roleMiddleware";
import { logger } from "../logger";

const router = Router();

const limitationSchema = z.object({
  causeType: z.enum([
    "ni_138_cheque_dishonour",
    "arbitration_sec34_challenge",
    "civil_money_recovery_suit",
    "specific_performance_suit",
    "consumer_complaint",
    "sat_sebi_appeal",
    "nclat_ibc_appeal",
    "criminal_appeal_sessions_hc",
  ]),
  triggerDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
  noticeReceiptDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
    .optional(),
});

const solveSchema = z.object({
  domain: z.string().min(1),
  partyRole: z.string().min(1),
  stage: z.string().min(1),
  jurisdiction: z.string().optional(),
  factPattern: z.string().min(15, "Provide at least 15 characters describing the facts"),
  reliefSought: z.string().optional(),
});

const draftPleadingSchema = z.object({
  pleadingType: z.enum([
    "legal_notice_recovery",
    "ni_138_demand_notice",
    "anticipatory_bail_bnss_482",
    "regular_bail_bnss_483",
    "quashing_petition_bnss_528",
    "cyber_defreeze_application",
    "arbitration_invocation_sec21",
    "civil_plaint_summary_o37",
    "written_statement",
    "writ_petition_226",
    "custom_pleading",
  ]),
  customTitle: z.string().optional(),
  forum: z.string().min(2),
  petitionerOrClient: z.string().min(2),
  respondentOrOpponent: z.string().min(2),
  factsAndGrounds: z.string().min(15),
  statutes: z.array(z.string()).optional(),
  reliefPrayed: z.string().min(5),
});

const createMatterSchema = z.object({
  title: z.string().min(3),
  domain: z.string().min(2),
  courtForum: z.string().min(2),
  caseNumber: z.string().optional(),
  clientAlias: z.string().optional(),
  opposingParty: z.string().optional(),
  partyRole: z.string().optional(),
  stage: z.string().optional(),
  nextHearingDate: z.string().optional(),
  limitationDeadline: z.string().optional(),
  statutesInvolved: z.array(z.string()).optional(),
  strategyNotes: z.string().optional(),
  aiBriefSummary: z.string().optional(),
});

const updateMatterSchema = z.object({
  stage: z.string().optional(),
  status: z.string().optional(),
  nextHearingDate: z.string().optional(),
  limitationDeadline: z.string().optional(),
  strategyNotes: z.string().optional(),
  aiBriefSummary: z.string().optional(),
});

const requireLegalRefAccess = requireCaPortalRole("advocate", "ca", "cs");
const requireAdvocateAccess = requireCaPortalRole("advocate");

/**
 * GET /api/legal-library/statutes
 * Boolean & keyword search across Bare Acts + BNS/BNSS/BSA <-> IPC/CrPC/IEA Crosswalk
 */
router.get(
  "/statutes",
  requireAuth,
  requireLegalRefAccess,
  async (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === "string" ? req.query.q : undefined;
      const domain = typeof req.query.domain === "string" ? req.query.domain : undefined;
      const actCode = typeof req.query.actCode === "string" ? req.query.actCode : undefined;
      const page = Math.max(1, parseInt(String(req.query.page || "1"), 10));
      const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || "25"), 10)));

      const result = await legalLibraryService.searchStatutes({ q, domain, actCode, page, limit });
      return res.json({
        success: true,
        data: result.statutes,
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          timestamp: new Date().toISOString(),
          version: "1.0",
        },
      });
    } catch (error: any) {
      logger.error(`Error in GET /api/legal-library/statutes: ${error.message}`);
      return res.status(500).json({
        success: false,
        error_code: "LEGAL_STATUTES_ERROR",
        message: "Failed to retrieve legal statutes",
        retryable: true,
      });
    }
  },
);

/**
 * GET /api/legal-library/precedents
 * Search Institutional Case-Law Citator (with treatment status: good_law, followed, distinguished, overruled)
 */
router.get(
  "/precedents",
  requireAuth,
  requireLegalRefAccess,
  async (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === "string" ? req.query.q : undefined;
      const domain = typeof req.query.domain === "string" ? req.query.domain : undefined;
      const treatmentStatus =
        typeof req.query.treatmentStatus === "string" ? req.query.treatmentStatus : undefined;
      const court = typeof req.query.court === "string" ? req.query.court : undefined;
      const page = Math.max(1, parseInt(String(req.query.page || "1"), 10));
      const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || "25"), 10)));

      const result = await legalLibraryService.searchPrecedents({
        q,
        domain,
        treatmentStatus,
        court,
        page,
        limit,
      });
      return res.json({
        success: true,
        data: result.precedents,
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          timestamp: new Date().toISOString(),
          version: "1.0",
        },
      });
    } catch (error: any) {
      logger.error(`Error in GET /api/legal-library/precedents: ${error.message}`);
      return res.status(500).json({
        success: false,
        error_code: "LEGAL_PRECEDENTS_ERROR",
        message: "Failed to retrieve judicial precedents",
        retryable: true,
      });
    }
  },
);

/**
 * GET /api/legal-library/problem-solvers
 * Retrieve structured litigation & regulatory playbooks across all legal domains
 */
router.get(
  "/problem-solvers",
  requireAuth,
  requireLegalRefAccess,
  async (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === "string" ? req.query.q : undefined;
      const domain = typeof req.query.domain === "string" ? req.query.domain : undefined;
      const result = await legalLibraryService.getProblemSolvers({ q, domain });
      return res.json({
        success: true,
        data: result.playbooks,
        meta: {
          total: result.total,
          timestamp: new Date().toISOString(),
          version: "1.0",
        },
      });
    } catch (error: any) {
      logger.error(`Error in GET /api/legal-library/problem-solvers: ${error.message}`);
      return res.status(500).json({
        success: false,
        error_code: "LEGAL_PLAYBOOKS_ERROR",
        message: "Failed to retrieve problem-solver playbooks",
        retryable: true,
      });
    }
  },
);

/**
 * POST /api/legal-library/limitation-check
 * Deterministic Indian Limitation Act & statutory notice deadline calculator
 */
router.post(
  "/limitation-check",
  requireAuth,
  requireLegalRefAccess,
  (req: Request, res: Response) => {
    try {
      const parsed = limitationSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error_code: "VALIDATION_ERROR",
          message: "Invalid limitation parameters",
          retryable: false,
          details: parsed.error.issues,
        });
      }

      const result = legalLibraryService.calculateLimitation(parsed.data);
      return res.json({
        success: true,
        data: result,
        meta: {
          timestamp: result.calculation_timestamp,
          version: result.engine_version,
        },
      });
    } catch (error: any) {
      return res.status(400).json({
        success: false,
        error_code: "LIMITATION_CALC_ERROR",
        message: error.message || "Failed to calculate limitation",
        retryable: false,
      });
    }
  },
);

/**
 * POST /api/legal-library/solve
 * AI + Precedent-Grounded Problem Solver for Advocates
 */
router.post(
  "/solve",
  requireAuth,
  requireAdvocateAccess,
  async (req: Request, res: Response) => {
    const startTime = Date.now();
    try {
      const parsed = solveSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error_code: "VALIDATION_ERROR",
          message: "Invalid problem solver input",
          retryable: false,
          details: parsed.error.issues,
        });
      }

      const user = req.user as any;
      const result = await legalLibraryService.solveLegalProblem({
        ...parsed.data,
        userId: user?.id,
        userRole: Array.isArray(user?.roles) ? user.roles.join(",") : "advocate",
      });

      logger.info("LEGAL_PROBLEM_SOLVED", {
        event: "LEGAL_PROBLEM_SOLVED",
        user_id: user?.id,
        domain: parsed.data.domain,
        latency_ms: Date.now() - startTime,
        status: "success",
      });

      return res.json({
        success: true,
        data: result,
        meta: {
          timestamp: result.timestamp,
          version: result.model_version,
        },
      });
    } catch (error: any) {
      logger.error("LEGAL_PROBLEM_SOLVER_ERROR", {
        event: "LEGAL_PROBLEM_SOLVER_ERROR",
        latency_ms: Date.now() - startTime,
        status: "error",
        message: error.message,
      });
      return res.status(500).json({
        success: false,
        error_code: "LEGAL_SOLVER_ERROR",
        message: "Failed to analyze legal problem",
        retryable: true,
      });
    }
  },
);

/**
 * POST /api/legal-library/draft-pleading
 * Draft legal notices, bail applications, quashing petitions, plaints & writ synopses
 */
router.post(
  "/draft-pleading",
  requireAuth,
  requireAdvocateAccess,
  async (req: Request, res: Response) => {
    const startTime = Date.now();
    try {
      const parsed = draftPleadingSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error_code: "VALIDATION_ERROR",
          message: "Invalid pleading drafting input",
          retryable: false,
          details: parsed.error.issues,
        });
      }

      const user = req.user as any;
      const result = await legalLibraryService.draftPleading({
        ...parsed.data,
        userId: user?.id,
        userRole: "advocate",
      });

      logger.info("LEGAL_PLEADING_DRAFTED", {
        event: "LEGAL_PLEADING_DRAFTED",
        user_id: user?.id,
        pleading_type: parsed.data.pleadingType,
        latency_ms: Date.now() - startTime,
        status: "success",
      });

      return res.json({
        success: true,
        data: result,
        meta: {
          timestamp: result.calculation_timestamp,
          version: result.engine_version,
        },
      });
    } catch (error: any) {
      logger.error(`Error in POST /api/legal-library/draft-pleading: ${error.message}`);
      return res.status(500).json({
        success: false,
        error_code: "LEGAL_DRAFT_ERROR",
        message: "Failed to draft pleading",
        retryable: true,
      });
    }
  },
);

/**
 * GET / POST / PATCH /api/legal-library/matters
 * Strictly isolated Advocate Matter & Hearing Diary
 */
router.get(
  "/matters",
  requireAuth,
  requireAdvocateAccess,
  async (req: Request, res: Response) => {
    try {
      const user = req.user as any;
      const domain = typeof req.query.domain === "string" ? req.query.domain : undefined;
      const matters = await legalLibraryService.listAdvocateMatters(user.id, domain);
      return res.json({
        success: true,
        data: matters,
        meta: {
          total: matters.length,
          timestamp: new Date().toISOString(),
          version: "1.0",
        },
      });
    } catch (error: any) {
      logger.error(`Error in GET /api/legal-library/matters: ${error.message}`);
      return res.status(500).json({
        success: false,
        error_code: "MATTER_LIST_ERROR",
        message: "Failed to load advocate matters",
        retryable: true,
      });
    }
  },
);

router.post(
  "/matters",
  requireAuth,
  requireAdvocateAccess,
  async (req: Request, res: Response) => {
    try {
      const parsed = createMatterSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error_code: "VALIDATION_ERROR",
          message: "Invalid matter payload",
          retryable: false,
          details: parsed.error.issues,
        });
      }

      const user = req.user as any;
      const matter = await legalLibraryService.createAdvocateMatter(user.id, parsed.data);
      return res.status(201).json({
        success: true,
        data: matter,
        meta: { timestamp: new Date().toISOString(), version: "1.0" },
      });
    } catch (error: any) {
      logger.error(`Error in POST /api/legal-library/matters: ${error.message}`);
      return res.status(500).json({
        success: false,
        error_code: "MATTER_CREATE_ERROR",
        message: "Failed to create advocate matter",
        retryable: true,
      });
    }
  },
);

router.patch(
  "/matters/:matterId",
  requireAuth,
  requireAdvocateAccess,
  async (req: Request, res: Response) => {
    try {
      const parsed = updateMatterSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error_code: "VALIDATION_ERROR",
          message: "Invalid matter update payload",
          retryable: false,
          details: parsed.error.issues,
        });
      }

      const user = req.user as any;
      const updated = await legalLibraryService.updateAdvocateMatter(
        req.params.matterId,
        user.id,
        parsed.data,
      );
      if (!updated) {
        return res.status(404).json({
          success: false,
          error_code: "MATTER_NOT_FOUND",
          message: "Matter not found or access denied",
          retryable: false,
        });
      }
      return res.json({
        success: true,
        data: updated,
        meta: { timestamp: new Date().toISOString(), version: "1.0" },
      });
    } catch (error: any) {
      logger.error(`Error in PATCH /api/legal-library/matters: ${error.message}`);
      return res.status(500).json({
        success: false,
        error_code: "MATTER_UPDATE_ERROR",
        message: "Failed to update advocate matter",
        retryable: true,
      });
    }
  },
);

export default router;
