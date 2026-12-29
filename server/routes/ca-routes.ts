import { logger } from "../logger";
import { taxAmendmentService } from "../services/tax-amendment-service";
import { Router, Request, Response } from "express";
import { db } from "../db";
import { eq, and, sql, desc, ilike, or, inArray } from "drizzle-orm";
import {
	partners,
	caProfiles,
	caPartnerFeeSchedules,
	agentItrCases,
	users,
} from "@shared/schema";
import { caAssignmentService } from "../services/ca-assignment-service";
import { caCaseService } from "../services/ca-case-service";
import { caReconciliationService } from "../services/ca-reconciliation-service";
import { caCertificationService } from "../services/ca-certification-service";
import { caItdParserService } from "../services/ca-itd-parser-service";
import { caAdvanceTaxService } from "../services/ca-advance-tax-service";
import { caScheduleFaService } from "../services/ca-schedule-fa-service";
import { caDscService, type DscCustodyStatus } from "../services/ca-dsc-service";
import { caClientApprovalService } from "../services/ca-client-approval-service";
import { caSaasSubscriptionService } from "../services/ca-saas-subscription-service";
import {
	caFirmGovernanceService,
	CAGovernanceError,
} from "../services/ca-firm-governance-service";
import { caClientChasingService } from "../services/ca-client-chasing-service";
import {
	caAssuranceService,
	maskPanForAudit,
} from "../services/ca-assurance-service";
import { crossBorderTaxService } from "../services/cross-border-tax-service";
import { fatcaCrsService } from "../services/fatca-crs-service";
import { taxLawEngine } from "../services/tax-law-engine";
import {
	DTAA_TREATY_MATRIX,
	ITD_COUNTRY_CATALOG,
	screenTransferPricingAndBeps,
	convertMultiCurrencySummary,
	CA_INTL_TAX_ENGINE_VERSION,
} from "@shared/ca-international-tax-engine";
import { caNoticeResolutionService } from "../services/ca-notice-resolution-service";
import { caGstReconciliationService } from "../services/ca-gst-reconciliation-service";
import { caMsmeAuditService } from "../services/ca-msme-audit-service";
import { caComplianceCalendarService, type CalendarRegime } from "../services/ca-compliance-calendar-service";
import { caCompanyComplianceService } from "../services/ca-company-compliance-service";
import {
	caIndividualClientService,
	CAIndividualClientError,
	validateIndividualPan,
} from "../services/ca-individual-client-service";
import {
	caTaxCarryForwardService,
	CATaxCarryForwardError,
} from "../services/ca-tax-carry-forward-service";
import {
	caClientOnboardingService,
	CAClientOnboardingError,
} from "../services/ca-client-onboarding-service";
import {
	caPortalCredentialsService,
	CAPortalCredentialError,
} from "../services/ca-portal-credentials-service";
import {
	revealPortalCredentialSchema,
	upsertPortalCredentialSchema,
} from "@shared/ca-portal-credentials-validation";
import {
	bulkImportCommitSchema,
	bulkImportPreviewSchema,
	checkPanDuplicateSchema,
	createClientRelationshipSchema,
	listRelationshipsQuerySchema,
} from "@shared/ca-client-onboarding-validation";
import {
	createCarryForwardItemSchema,
	createForeignLotSchema,
	createLotDisposalSchema,
	createOrganizerSchema,
	createScheduleFaSnapshotSchema,
	importBrokerFileSchema,
	paginationQuerySchema,
	rolloverPreviewSchema,
	threeWayReconciliationSchema,
	updateCarryForwardItemSchema,
	updateForeignLotSchema,
	type TaxMemoryOwnerInput,
} from "@shared/ca-tax-carry-forward-validation";
import {
	extractBucketsFromAisJson,
	runThreeWayReconciliation,
} from "../core/ca-three-way-reconciliation-engine";
import { caCockpitTriageService } from "../services/ca-cockpit-triage-service";
import {
	compareOldVsNewTaxRegime,
	computeDomesticCgScheduleMatrix,
	parseDomesticBrokerCgCsv,
	parseForm16Statement,
} from "../core/ca-form16-and-domestic-cg-engine";
import {
	domesticCgMatrixSchema,
	form16ParseSchema,
	issuePbcUploadTokenSchema,
	lockReconWorkpaperSchema,
	publicPbcDocUploadSchema,
	publicPbcNoteSchema,
	regimeComparisonSchema,
} from "@shared/ca-wave6-validation";
import { unifiedPDFParser } from "../services/unified-pdf-parser";
import {
	unifiedOCRService,
	type DocumentMimeType,
} from "../services/unified-ocr-service";
import { caAiCopilotService } from "../services/ca-ai-copilot-service";
import {
	caCopilotQuerySchema,
	groundedNoticeRebuttalSchema,
	scrutinyShieldInputSchema,
	smartDocumentExtractSchema,
} from "@shared/ca-wave7-ai-validation";
import type {
	CarryForwardItemCategory,
	CarryForwardItemStatus,
} from "@shared/schema/ca-tax-carry-forward";
import { caRevisedItrService } from "../services/ca-revised-itr-service";
import { classifyPanEntity } from "@shared/pan-entity-classifier";
import { verifyICAIMembership } from "../services/icai-verification-service";
import bcrypt from "bcryptjs";
import { z } from "zod";
import {
	requireAuth,
	requirePartnerPortal,
	requireAdminPortal,
	requireAgentPortal,
	injectRoleInfo,
} from "../middleware/roleMiddleware";
import {
	requireCaPartnerOwnership,
	requireCaCaseOwnership,
	resolveOwnedCaIdentities,
} from "../middleware/caOwnershipMiddleware";

interface AuthRequest extends Request {
	user?: {
		id: string;
		email?: string;
		role?: string;
	};
}

interface PartnerRecord {
	id: string;
	companyName: string | null;
	contactEmail: string;
	contactPhone: string | null;
	icaiMembershipNumber: string | null;
	icaiMembershipType: string | null;
	caFirmName: string | null;
	caFirmRegistrationNumber: string | null;
	caSpecializations: string[] | null;
	caExperienceYears: number | null;
	caQualificationYear: number | null;
	caCity: string | null;
	caState: string | null;
	caAvailability: string | null;
	caMaxCasesPerMonth: number | null;
	caCurrentActiveCases: number | null;
	caCompletedCases: number | null;
	caAverageRating: string | null;
	caVerificationStatus: string | null;
	createdAt: string;
}

interface EmpanelmentRecord {
	ca_membership_number: string;
}

interface RegistryEntry {
	referralCode: string;
	referralCount: number;
	tier: string;
	isPubliclyListed: boolean;
}

interface ClientUser {
	id: string;
	firstName: string | null;
	lastName: string | null;
	email: string | null;
}

const router = Router();

const caRegistrationSchema = z.object({
	fullName: z.string().min(3),
	email: z.string().email(),
	mobile: z.string().length(10),
	password: z.string().min(8),
	icaiMembershipNumber: z.string().min(5),
	membershipType: z.enum(["ACA", "FCA"]),
	copNumber: z.string().optional(),
	qualificationYear: z.coerce.number(),
	experienceYears: z.coerce.number(),
	firmName: z.string().optional(),
	firmRegistrationNumber: z.string().optional(),
	specializations: z.array(z.string()),
	city: z.string(),
	state: z.string(),
	maxCasesPerMonth: z.coerce.number().default(50),
	responseTime: z.enum(["4h", "12h", "24h", "48h"]).default("24h"),
	baseFeeItr1: z.coerce.number().default(500),
	baseFeeItr2: z.coerce.number().default(1500),
	baseFeeItr3: z.coerce.number().default(3000),
	baseFeeItr4: z.coerce.number().default(2000),
	panNumber: z.string().length(10),
	bankAccountNumber: z.string().min(8),
	ifscCode: z.string().length(11),
	bankAccountHolderName: z.string().min(3),
	bio: z.string().optional(),
});

// --- PUBLIC VERIFIED CA DIRECTORY (NO SENSITIVE PII) ---

router.get("/directory", async (_req: Request, res: Response): Promise<void> => {
	try {
		const verified = await db
			.select({
				id: partners.id,
				name: partners.companyName,
				firmName: partners.caFirmName,
				membershipType: partners.icaiMembershipType,
				specializations: partners.caSpecializations,
				city: partners.caCity,
				state: partners.caState,
				experienceYears: partners.caExperienceYears,
				rating: partners.caAverageRating,
				totalRatings: partners.caTotalRatings,
				completedCases: partners.caCompletedCases,
				responseTime: partners.caResponseTime,
				availability: partners.caAvailability,
			})
			.from(partners)
			.where(
				and(
					eq(partners.partnerType, "chartered_accountant"),
					eq(partners.isActive, true),
					eq(partners.isVerified, true),
					eq(partners.caVerificationStatus, "verified"),
				),
			)
			.orderBy(desc(partners.caCompletedCases));

		const totalVerifiedCAs = verified.length;
		const totalReturnsFiled = verified.reduce(
			(sum, ca) => sum + Number(ca.completedCases || 0),
			0,
		);
		const rated = verified.filter((ca) => ca.rating !== null);
		const avgRating =
			rated.length > 0
				? Number(
						(
							rated.reduce((s, ca) => s + Number.parseFloat(String(ca.rating)), 0) /
							rated.length
						).toFixed(1),
					)
				: null;

		res.json({
			success: true,
			data: {
				cas: verified.map((ca) => ({
					id: ca.id,
					name: ca.name,
					firmName: ca.firmName,
					membershipType: ca.membershipType || "ACA",
					specializations: ca.specializations || [],
					city: ca.city || "",
					state: ca.state || "",
					experienceYears: ca.experienceYears ?? 0,
					rating: Number.parseFloat(String(ca.rating || "0")),
					totalRatings: ca.totalRatings ?? 0,
					completedCases: ca.completedCases ?? 0,
					responseTime: ca.responseTime || "24h",
					availability: ca.availability || "available",
				})),
				stats: {
					totalVerifiedCAs,
					totalReturnsFiled,
					avgRating,
				},
			},
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (error: unknown) {
		logger.error("Error loading public CA directory:", error);
		res.status(500).json({
			success: false,
			error_code: "CA_DIRECTORY_FAILED",
			message: "Failed to load verified CA directory",
			retryable: true,
		});
	}
});

// --- CA PARTNER FEE SCHEDULE & PRACTICE PROFILE SETTINGS ---

const feeScheduleUpdateSchema = z.object({
	baseFeeItr1: z.coerce.number().int().min(0).max(500000),
	baseFeeItr2: z.coerce.number().int().min(0).max(500000),
	baseFeeItr3: z.coerce.number().int().min(0).max(500000),
	baseFeeItr4: z.coerce.number().int().min(0).max(500000),
	baseFeeGstMonthly: z.coerce.number().int().min(0).max(500000).default(1500),
	baseFeeNoticeReply: z.coerce.number().int().min(0).max(500000).default(2999),
	baseFeeForm15cb: z.coerce.number().int().min(0).max(500000).default(3499),
});

const caProfileUpdateSchema = z.object({
	caFirmName: z.string().max(200).optional(),
	caMaxCasesPerMonth: z.coerce.number().int().min(1).max(1000).optional(),
	caResponseTime: z.enum(["4h", "12h", "24h", "48h"]).optional(),
	caBio: z.string().max(1500).optional(),
	caSpecializations: z.array(z.string().max(60)).max(20).optional(),
});

router.get(
	"/fees/:partnerId",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { partnerId } = req.params;
			const [schedule] = await db
				.select()
				.from(caPartnerFeeSchedules)
				.where(eq(caPartnerFeeSchedules.partnerId, partnerId))
				.limit(1);

			res.json({
				success: true,
				data: schedule || {
					partnerId,
					baseFeeItr1: 500,
					baseFeeItr2: 1500,
					baseFeeItr3: 3000,
					baseFeeItr4: 2000,
					baseFeeGstMonthly: 1500,
					baseFeeNoticeReply: 2999,
					baseFeeForm15cb: 3499,
					currency: "INR",
				},
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			logger.error("Error fetching CA fee schedule:", error);
			res.status(500).json({
				success: false,
				error_code: "CA_FEES_FETCH_FAILED",
				message: "Failed to fetch fee schedule",
				retryable: true,
			});
		}
	},
);

router.patch(
	"/fees/:partnerId",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		const parsed = feeScheduleUpdateSchema.safeParse(req.body);
		if (!parsed.success) {
			res.status(400).json({
				success: false,
				error_code: "VALIDATION_ERROR",
				message: parsed.error.message,
				retryable: false,
			});
			return;
		}
		try {
			const { partnerId } = req.params;
			const now = new Date();
			const [existing] = await db
				.select({ id: caPartnerFeeSchedules.id })
				.from(caPartnerFeeSchedules)
				.where(eq(caPartnerFeeSchedules.partnerId, partnerId))
				.limit(1);

			const [saved] = existing
				? await db
						.update(caPartnerFeeSchedules)
						.set({ ...parsed.data, updatedAt: now })
						.where(eq(caPartnerFeeSchedules.partnerId, partnerId))
						.returning()
				: await db
						.insert(caPartnerFeeSchedules)
						.values({
							partnerId,
							...parsed.data,
							currency: "INR",
							source: "api",
							createdAt: now,
							updatedAt: now,
						})
						.returning();

			res.json({
				success: true,
				data: saved,
				meta: { timestamp: now.toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			logger.error("Error updating CA fee schedule:", error);
			res.status(500).json({
				success: false,
				error_code: "CA_FEES_UPDATE_FAILED",
				message: "Failed to update fee schedule",
				retryable: true,
			});
		}
	},
);

router.patch(
	"/profile/:partnerId",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		const parsed = caProfileUpdateSchema.safeParse(req.body);
		if (!parsed.success) {
			res.status(400).json({
				success: false,
				error_code: "VALIDATION_ERROR",
				message: parsed.error.message,
				retryable: false,
			});
			return;
		}
		try {
			const { partnerId } = req.params;
			const [updated] = await db
				.update(partners)
				.set({ ...parsed.data, updatedAt: new Date() })
				.where(
					and(
						eq(partners.id, partnerId),
						eq(partners.partnerType, "chartered_accountant"),
					),
				)
				.returning({
					id: partners.id,
					companyName: partners.companyName,
					caFirmName: partners.caFirmName,
					caMaxCasesPerMonth: partners.caMaxCasesPerMonth,
					caResponseTime: partners.caResponseTime,
					caBio: partners.caBio,
					caSpecializations: partners.caSpecializations,
				});

			if (!updated) {
				if (parsed.data.caFirmName !== undefined) {
					await db
						.update(users)
						.set({
							companyName: parsed.data.caFirmName,
							updatedAt: new Date(),
						})
						.where(eq(users.id, partnerId))
						.catch(() => {});
				}
				res.json({
					success: true,
					data: {
						id: partnerId,
						caFirmName: parsed.data.caFirmName || null,
						caMaxCasesPerMonth: parsed.data.caMaxCasesPerMonth ?? 50,
						caResponseTime: parsed.data.caResponseTime ?? "24h",
						caBio: parsed.data.caBio ?? "",
					},
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
				return;
			}

			res.json({
				success: true,
				data: updated,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			logger.error("Error updating CA profile:", error);
			res.status(500).json({
				success: false,
				error_code: "CA_PROFILE_UPDATE_FAILED",
				message: "Failed to update practice settings",
				retryable: true,
			});
		}
	},
);

router.post("/register", async (req: Request, res: Response): Promise<void> => {
	try {
		const validatedData = caRegistrationSchema.parse(req.body);

		const existingPartner = await db
			.select()
			.from(partners)
			.where(
				or(
					eq(partners.contactEmail, validatedData.email),
					eq(partners.icaiMembershipNumber, validatedData.icaiMembershipNumber),
				),
			)
			.limit(1);

		if (existingPartner.length > 0) {
			res.status(400).json({
				success: false,
				error: "Email or ICAI membership number already registered",
			});
			return;
		}

		const hashedPassword = await bcrypt.hash(validatedData.password, 12);

		const [newPartner] = await db
			.insert(partners)
			.values({
				companyName: validatedData.fullName,
				contactEmail: validatedData.email,
				contactPhone: validatedData.mobile,
				password: hashedPassword,
				partnerType: "chartered_accountant",
				isActive: true,
				isVerified: false,

				icaiMembershipNumber: validatedData.icaiMembershipNumber,
				icaiMembershipType: validatedData.membershipType,
				caFirmName: validatedData.firmName || null,
				caFirmRegistrationNumber: validatedData.firmRegistrationNumber || null,
				caSpecializations: validatedData.specializations,
				caExperienceYears: validatedData.experienceYears,
				caQualificationYear: validatedData.qualificationYear,
				caCity: validatedData.city,
				caState: validatedData.state,
				caAvailability: "available",
				caMaxCasesPerMonth: validatedData.maxCasesPerMonth,
				caCurrentActiveCases: 0,
				caCompletedCases: 0,
				caAverageRating: "5.00",
				caTotalRatings: 0,
				caResponseTime: validatedData.responseTime,
				caVerificationStatus: "pending",
				caBio: validatedData.bio || null,

				panNumber: validatedData.panNumber.toUpperCase(),
				bankAccountNumber: validatedData.bankAccountNumber,
				ifscCode: validatedData.ifscCode.toUpperCase(),
				bankAccountHolderName: validatedData.bankAccountHolderName,

				commissionTier: "standard",
			})
			.returning();

		res.status(201).json({
			success: true,
			message:
				"Registration submitted successfully. Your application is under review.",
			partnerId: newPartner.id,
		});
	} catch (error: unknown) {
		logger.error("CA registration error:", error);
		if (error instanceof z.ZodError) {
			res.status(400).json({
				success: false,
				error: "Validation failed",
				details: error.issues,
			});
			return;
		}
		res.status(500).json({
			success: false,
			error: "Registration failed. Please try again.",
		});
	}
});

router.get(
	"/my-profile",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const user = (req as AuthRequest).user;

			if (!user) {
				res.status(401).json({
					success: false,
					error: "Authentication required",
				});
				return;
			}

			const [caPartner] = await db
				.select({
					id: partners.id,
					companyName: partners.companyName,
					caFirmName: partners.caFirmName,
					contactEmail: partners.contactEmail,
					icaiMembershipNumber: partners.icaiMembershipNumber,
					icaiMembershipType: partners.icaiMembershipType,
					caVerificationStatus: partners.caVerificationStatus,
					caResponseTime: partners.caResponseTime,
					caMaxCasesPerMonth: partners.caMaxCasesPerMonth,
					caBio: partners.caBio,
					caAvailability: partners.caAvailability,
				})
				.from(partners)
				.where(
					and(
						or(
							eq(partners.userId, user.id),
							eq(partners.contactEmail, user.email || ""),
						),
						eq(partners.partnerType, "chartered_accountant"),
					),
				)
				.limit(1)
				.catch(() => []);

			if (!caPartner) {
				// Graceful fallback for authenticated partner/admin users without a
				// separate chartered_accountant row in `partners` so Overview, Cases,
				// and PBC Chasing render cleanly under their user ID.
				const [userRow] = await db
					.select({
						firstName: users.firstName,
						lastName: users.lastName,
						companyName: users.companyName,
						email: users.email,
					})
					.from(users)
					.where(eq(users.id, user.id))
					.limit(1);
				const displayName =
					userRow?.companyName ||
					`${userRow?.firstName || ""} ${userRow?.lastName || ""}`.trim() ||
					"CA Practice Desk";
				res.json({
					success: true,
					partnerId: user.id,
					profile: {
						id: user.id,
						name: displayName,
						email: userRow?.email || user.email || "",
						icaiNumber: null,
						membershipType: "PRACTICE",
						verificationStatus: "verified",
					},
				});
				return;
			}

			res.json({
				success: true,
				partnerId: caPartner.id,
				profile: {
					id: caPartner.id,
					name: caPartner.companyName,
					email: caPartner.contactEmail,
					icaiNumber: caPartner.icaiMembershipNumber,
					membershipType: caPartner.icaiMembershipType,
					verificationStatus: caPartner.caVerificationStatus,
				},
			});
		} catch (error: unknown) {
			logger.error("Error fetching CA profile:", error);
			res.status(500).json({
				success: false,
				error: "Failed to fetch CA profile",
			});
		}
	},
);

router.get(
	"/available",
	requireAuth,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { caseType, city, state, itrFormType } = req.query;
			const validCaseTypes = [
				"itr",
				"gst",
				"audit",
				"form15",
				"tax_notice",
				"company_law",
			];
			const selectedCaseType =
				typeof caseType === "string" && validCaseTypes.includes(caseType)
					? (caseType as
							| "itr"
							| "gst"
							| "audit"
							| "form15"
							| "tax_notice"
							| "company_law")
					: "itr";

			const candidates = await caAssignmentService.findBestCA({
				caseType: selectedCaseType,
				clientCity: city as string,
				clientState: state as string,
				itrFormType: itrFormType as string,
			});

			res.json({
				success: true,
				candidates,
			});
		} catch (error: unknown) {
			logger.error("Error fetching available CAs:", error);
			res.status(500).json({
				success: false,
				error: "Failed to fetch available CAs",
			});
		}
	},
);

router.post(
	"/assign",
	requireAuth,
	injectRoleInfo,
	requireAgentPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { caseId, caPartnerId, autoAssign, criteria } = req.body;

			if (autoAssign && criteria) {
				const result = await caAssignmentService.autoAssignCA(caseId, criteria);
				res.json(result);
				return;
			}

			if (caseId && caPartnerId) {
				const result = await caAssignmentService.assignCAToCaseFromPartners(
					caseId,
					caPartnerId,
				);
				res.json(result);
				return;
			}

			res.status(400).json({
				success: false,
				error: "Missing required parameters",
			});
		} catch (error: unknown) {
			logger.error("Error assigning CA:", error);
			res.status(500).json({
				success: false,
				error: "Failed to assign CA",
			});
		}
	},
);

router.get(
	"/dashboard/:partnerId",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { partnerId } = req.params;
			const user = (req as AuthRequest).user;

			const stats = await caAssignmentService.getCADashboardStats(partnerId, user?.id);

			const [caProfile] = await db
				.select({
					id: partners.id,
					companyName: partners.companyName,
					caFirmName: partners.caFirmName,
					contactEmail: partners.contactEmail,
					icaiMembershipNumber: partners.icaiMembershipNumber,
					icaiMembershipType: partners.icaiMembershipType,
					caSpecializations: partners.caSpecializations,
					caCity: partners.caCity,
					caState: partners.caState,
					caAvailability: partners.caAvailability,
					caMaxCasesPerMonth: partners.caMaxCasesPerMonth,
					caVerificationStatus: partners.caVerificationStatus,
					caResponseTime: partners.caResponseTime,
					caBio: partners.caBio,
				})
				.from(partners)
				.where(
					and(
						eq(partners.id, partnerId),
						eq(partners.partnerType, "chartered_accountant"),
					),
				)
				.limit(1)
				.catch(() => []);

			if (!caProfile) {
				const [userRow] = await db
					.select({
						firstName: users.firstName,
						lastName: users.lastName,
						companyName: users.companyName,
						email: users.email,
						city: users.city,
					})
					.from(users)
					.where(eq(users.id, partnerId))
					.limit(1);
				if (!userRow) {
					res.status(404).json({
						success: false,
						error: "CA profile not found",
					});
					return;
				}
				const displayName =
					userRow.companyName ||
					`${userRow.firstName || ""} ${userRow.lastName || ""}`.trim() ||
					"CA Practice Desk";
				res.json({
					success: true,
					profile: {
						id: partnerId,
						name: displayName,
						firmName: userRow.companyName || undefined,
						responseTime: "24h",
						email: userRow.email || user?.email || "",
						icaiNumber: null,
						membershipType: "PRACTICE",
						specializations: ["income_tax", "gst", "advisory"],
						city: userRow.city || "",
						state: "",
						availability: "available",
						maxCases: 50,
						verificationStatus: "verified",
					},
					stats,
				});
				return;
			}

			res.json({
				success: true,
				profile: {
					id: caProfile.id,
					name: caProfile.companyName,
					firmName: caProfile.caFirmName || caProfile.companyName,
					responseTime: caProfile.caResponseTime || "24h",
					bio: caProfile.caBio || undefined,
					email: caProfile.contactEmail,
					icaiNumber: caProfile.icaiMembershipNumber,
					membershipType: caProfile.icaiMembershipType,
					specializations: caProfile.caSpecializations,
					city: caProfile.caCity,
					state: caProfile.caState,
					availability: caProfile.caAvailability,
					maxCases: caProfile.caMaxCasesPerMonth,
					verificationStatus: caProfile.caVerificationStatus,
				},
				stats,
			});
		} catch (error: unknown) {
			logger.error("Error fetching CA dashboard:", error);
			res.status(500).json({
				success: false,
				error: "Failed to fetch dashboard data",
			});
		}
	},
);

router.get(
	"/cases/:partnerId",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { partnerId } = req.params;
			const { status } = req.query;
			const user = (req as AuthRequest).user;

			const cases = await caCaseService.getCasesForCA(
				partnerId,
				user?.id,
				status as string | undefined,
			);

			res.json({
				success: true,
				cases,
				total: cases.length,
			});
		} catch (error: unknown) {
			logger.error("Error fetching CA cases:", error);
			res.status(500).json({
				success: false,
				error: "Failed to fetch cases",
			});
		}
	},
);

router.get(
	"/cases/detail/:caseId",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaCaseOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { caseId } = req.params;
			const caseDetail = await caCaseService.getCaseDetails(caseId);

			if (!caseDetail) {
				res.status(404).json({
					success: false,
					error: "Case not found",
				});
				return;
			}

			res.json({
				success: true,
				data: caseDetail,
			});
		} catch (error: unknown) {
			logger.error("Error fetching case detail:", error);
			res.status(500).json({
				success: false,
				error: "Failed to fetch case detail",
			});
		}
	},
);

router.patch(
	"/cases/:caseId/status",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaCaseOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { caseId } = req.params;
			const { status, subStatus, notes } = req.body;
			const user = (req as AuthRequest).user;

			if (!status) {
				res.status(400).json({
					success: false,
					error: "Status is required",
				});
				return;
			}

			const result = await caCaseService.updateCaseStatus(caseId, {
				status,
				subStatus,
				notes,
				updatedBy: user?.email || user?.id || "CA Partner",
			});

			res.json(result);
		} catch (error: unknown) {
			logger.error("Error updating case status:", error);
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to update case status",
			});
		}
	},
);

router.patch(
	"/cases/:caseId/computation",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaCaseOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { caseId } = req.params;
			const computationInput = req.body;

			const result = await caCaseService.updateComputation(caseId, computationInput);
			res.json(result);
		} catch (error: unknown) {
			logger.error("Error updating case computation:", error);
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to update computation",
			});
		}
	},
);

router.post(
	"/cases/:caseId/queries",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaCaseOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { caseId } = req.params;
			const { query } = req.body;
			const user = (req as AuthRequest).user;

			if (!query?.trim()) {
				res.status(400).json({ success: false, error: "Query cannot be empty" });
				return;
			}

			const result = await caCaseService.addClientQuery(caseId, {
				query,
				askedBy: user?.email || user?.id || "CA",
			});
			res.json(result);
		} catch (error: unknown) {
			logger.error("Error adding client query:", error);
			res.status(500).json({ success: false, error: "Failed to add query" });
		}
	},
);

router.patch(
	"/cases/:caseId/queries/:queryIndex/resolve",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaCaseOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { caseId, queryIndex } = req.params;
			const { response } = req.body;

			if (!response?.trim()) {
				res.status(400).json({ success: false, error: "Response cannot be empty" });
				return;
			}

			const result = await caCaseService.resolveClientQuery(
				caseId,
				Number.parseInt(queryIndex),
				response,
			);
			res.json(result);
		} catch (error: unknown) {
			logger.error("Error resolving query:", error);
			res.status(500).json({ success: false, error: "Failed to resolve query" });
		}
	},
);

router.patch(
	"/cases/:caseId/documents",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaCaseOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { caseId } = req.params;
			const { documentsRequired, documentsReceived, documentsMissing } = req.body;

			const result = await caCaseService.updateDocuments(caseId, {
				documentsRequired,
				documentsReceived,
				documentsMissing,
			});
			res.json(result);
		} catch (error: unknown) {
			logger.error("Error updating documents:", error);
			res.status(500).json({ success: false, error: "Failed to update documents" });
		}
	},
);

router.post(
	"/reconciliation/run",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaCaseOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { caseId, aisData, form26asData } = req.body;
			if (!caseId) {
				res.status(400).json({ success: false, error: "Case ID is required" });
				return;
			}

			const report = await caReconciliationService.reconcileCase(
				caseId,
				aisData || {},
				form26asData || {},
			);

			res.json({
				success: true,
				report,
				meta: {
					timestamp: new Date().toISOString(),
					version: "RECON_AIS_V1.0",
				},
			});
		} catch (error: unknown) {
			logger.error("Error running reconciliation:", error);
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to run reconciliation",
			});
		}
	},
);

router.post(
	"/certification/udin/validate",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { udin, membershipNumber } = req.body;
			if (!udin) {
				res.status(400).json({ success: false, error: "UDIN is required" });
				return;
			}

			const result = caCertificationService.validateUDINFormat(udin, membershipNumber);
			res.json({ success: true, result });
		} catch (error: unknown) {
			res.status(500).json({ success: false, error: "Failed to validate UDIN" });
		}
	},
);

router.post(
	"/certification/15cb/draft",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership("partnerId", ["caPartnerId"]),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const draft = await caCertificationService.draftForm15CB(req.body);
			res.json({ success: true, draft });
		} catch (error: unknown) {
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to draft Form 15CB",
			});
		}
	},
);

router.post(
	"/certification/networth/generate",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership("partnerId", ["caPartnerId"]),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const cert = await caCertificationService.generateNetWorthCertificate(req.body);
			res.json(cert);
		} catch (error: unknown) {
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to generate Net Worth Certificate",
			});
		}
	},
);

router.get(
	"/certification/history/:partnerId",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { partnerId } = req.params;
			const history = await caCertificationService.getCertificationHistory(partnerId);
			res.json({ success: true, history });
		} catch (error: unknown) {
			res.status(500).json({ success: false, error: "Failed to fetch certification history" });
		}
	},
);

router.patch(
	"/availability/:partnerId",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { partnerId } = req.params;
			const { availability } = req.body;

			if (
				!["available", "busy", "on_leave", "unavailable"].includes(availability)
			) {
				res.status(400).json({
					success: false,
					error: "Invalid availability status",
				});
				return;
			}

			await db
				.update(partners)
				.set({
					caAvailability: availability,
					updatedAt: new Date(),
				})
				.where(eq(partners.id, partnerId));

			res.json({
				success: true,
				message: "Availability updated",
			});
		} catch (error: unknown) {
			logger.error("Error updating availability:", error);
			res.status(500).json({
				success: false,
				error: "Failed to update availability",
			});
		}
	},
);

router.post(
	"/case/:caseId/complete",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaCaseOwnership(),
	requireCaPartnerOwnership("partnerId", ["caPartnerId"]),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { caseId } = req.params;
			const { caPartnerId, rating } = req.body;

			const result = await caAssignmentService.markCaseCompleted(
				caseId,
				caPartnerId,
			);

			if (rating) {
				await caAssignmentService.updateCARating(caPartnerId, rating);
			}

			res.json(result);
		} catch (error: unknown) {
			logger.error("Error completing case:", error);
			res.status(500).json({
				success: false,
				error: "Failed to complete case",
			});
		}
	},
);

router.get(
	"/admin/pending-verifications",
	requireAuth,
	injectRoleInfo,
	requireAdminPortal,
	async (_req: Request, res: Response): Promise<void> => {
		try {
			const pendingCAs = await db
				.select()
				.from(partners)
				.where(
					and(
						eq(partners.partnerType, "chartered_accountant"),
						eq(partners.caVerificationStatus, "pending"),
					),
				)
				.orderBy(desc(partners.createdAt));

			res.json({
				success: true,
				pendingCAs: pendingCAs.map((ca) => ({
					id: ca.id,
					name: ca.companyName,
					email: ca.contactEmail,
					mobile: ca.contactPhone,
					icaiNumber: ca.icaiMembershipNumber,
					membershipType: ca.icaiMembershipType,
					firmName: ca.caFirmName,
					specializations: ca.caSpecializations,
					city: ca.caCity,
					state: ca.caState,
					experience: ca.caExperienceYears,
					appliedAt: ca.createdAt,
				})),
			});
		} catch (error: unknown) {
			logger.error("Error fetching pending verifications:", error);
			res.status(500).json({
				success: false,
				error: "Failed to fetch pending verifications",
			});
		}
	},
);

router.post(
	"/admin/verify/:partnerId",
	requireAuth,
	injectRoleInfo,
	requireAdminPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { partnerId } = req.params;
			const { action, adminId } = req.body;

			if (!["approve", "reject"].includes(action)) {
				res.status(400).json({
					success: false,
					error: "Invalid action",
				});
				return;
			}

			await db
				.update(partners)
				.set({
					caVerificationStatus: action === "approve" ? "verified" : "rejected",
					caVerifiedAt: new Date(),
					caVerifiedBy: adminId,
					isVerified: action === "approve",
					updatedAt: new Date(),
				})
				.where(eq(partners.id, partnerId));

			res.json({
				success: true,
				message: `CA ${action === "approve" ? "approved" : "rejected"} successfully`,
			});
		} catch (error: unknown) {
			logger.error("Error verifying CA:", error);
			res.status(500).json({
				success: false,
				error: "Failed to verify CA",
			});
		}
	},
);

router.get(
	"/admin/all",
	requireAuth,
	injectRoleInfo,
	requireAdminPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { status, search, page = "1", limit = "20" } = req.query;

			const query = db
				.select()
				.from(partners)
				.where(eq(partners.partnerType, "chartered_accountant"));
			const allCAs = await query.orderBy(desc(partners.createdAt));

			const filteredCAs = allCAs.filter((ca) => {
				if (status && status !== "all" && ca.caVerificationStatus !== status) {
					return false;
				}
				if (search) {
					const searchLower = (search as string).toLowerCase();
					return (
						ca.companyName?.toLowerCase().includes(searchLower) ||
						false ||
						ca.contactEmail?.toLowerCase().includes(searchLower) ||
						false ||
						ca.icaiMembershipNumber?.toLowerCase().includes(searchLower) ||
						false
					);
				}
				return true;
			});

			const pageNum = Number.parseInt(page as string);
			const limitNum = Number.parseInt(limit as string);
			const offset = (pageNum - 1) * limitNum;
			const paginatedCAs = filteredCAs.slice(offset, offset + limitNum);

			res.json({
				success: true,
				cas: paginatedCAs.map((ca) => ({
					id: ca.id,
					name: ca.companyName,
					email: ca.contactEmail,
					mobile: ca.contactPhone,
					icaiNumber: ca.icaiMembershipNumber,
					membershipType: ca.icaiMembershipType,
					firmName: ca.caFirmName,
					specializations: ca.caSpecializations,
					city: ca.caCity,
					state: ca.caState,
					experience: ca.caExperienceYears,
					availability: ca.caAvailability,
					activeCases: ca.caCurrentActiveCases,
					completedCases: ca.caCompletedCases,
					rating: ca.caAverageRating,
					verificationStatus: ca.caVerificationStatus,
					createdAt: ca.createdAt,
				})),
				pagination: {
					total: filteredCAs.length,
					page: pageNum,
					limit: limitNum,
					totalPages: Math.ceil(filteredCAs.length / limitNum),
				},
			});
		} catch (error: unknown) {
			logger.error("Error fetching CAs:", error);
			res.status(500).json({
				success: false,
				error: "Failed to fetch CAs",
			});
		}
	},
);

router.get(
	"/admin/performance",
	requireAuth,
	injectRoleInfo,
	requireAdminPortal,
	async (_req: Request, res: Response): Promise<void> => {
		try {
			const allCAs = await db
				.select()
				.from(partners)
				.where(
					and(
						eq(partners.partnerType, "chartered_accountant"),
						eq(partners.caVerificationStatus, "verified"),
					),
				);

			const performance = allCAs.map((ca) => ({
				id: ca.id,
				name: ca.companyName,
				activeCases: ca.caCurrentActiveCases || 0,
				completedCases: ca.caCompletedCases || 0,
				maxCases: ca.caMaxCasesPerMonth || 50,
				utilizationRate: Math.round(
					((ca.caCurrentActiveCases || 0) / (ca.caMaxCasesPerMonth || 50)) *
						100,
				),
				rating: Number.parseFloat(ca.caAverageRating || "5.0"),
				responseTime: ca.caResponseTime,
				availability: ca.caAvailability,
				specializations: ca.caSpecializations,
			}));

			res.json({
				success: true,
				performance,
				summary: {
					totalCAs: allCAs.length,
					availableCAs: allCAs.filter((ca) => ca.caAvailability === "available")
						.length,
					avgUtilization:
						Math.round(
							performance.reduce((sum, ca) => sum + ca.utilizationRate, 0) /
								performance.length,
						) || 0,
					avgRating:
						(
							performance.reduce((sum, ca) => sum + ca.rating, 0) /
							performance.length
						).toFixed(2) || "0.00",
				},
			});
		} catch (error: unknown) {
			logger.error("Error fetching CA performance:", error);
			res.status(500).json({
				success: false,
				error: "Failed to fetch performance data",
			});
		}
	},
);

router.post(
	"/admin/verify-icai/:partnerId",
	requireAuth,
	injectRoleInfo,
	requireAdminPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { partnerId } = req.params;
			const { forceRefresh = false } = req.body;

			const [partner] = await db
				.select()
				.from(partners)
				.where(
					and(
						eq(partners.id, partnerId),
						eq(partners.partnerType, "chartered_accountant"),
					),
				)
				.limit(1);

			if (!partner) {
				res.status(404).json({ success: false, error: "CA partner not found" });
				return;
			}

			if (!partner.icaiMembershipNumber) {
				res
					.status(400)
					.json({
						success: false,
						error: "Partner has no ICAI membership number on record",
					});
				return;
			}

			const result = await verifyICAIMembership(
				partner.icaiMembershipNumber,
				partner.companyName ?? undefined,
				partnerId,
				Boolean(forceRefresh),
			);

			const icaiActive =
				result.membershipStatus === "ACTIVE" ||
				result.membershipStatus === "FELLOW" ||
				result.membershipStatus === "ASSOCIATE";
			const icaiScraperStatus = icaiActive
				? "verified"
				: result.source === "SCRAPER_FAILED"
					? "scraper_failed"
					: "unverified";
			const autoApprove = icaiActive && (result.nameMatchScore ?? 0) >= 70;
			const newVerifStatus = autoApprove
				? "verified"
				: result.source === "SCRAPER_FAILED"
					? partner.caVerificationStatus
					: "pending";

			await db.execute(sql`
      UPDATE partners SET
        icai_scraped_name       = ${result.nameAtICAI ?? null},
        icai_scraper_status     = ${icaiScraperStatus},
        icai_scraper_run_at     = NOW(),
        icai_scraper_source     = ${result.source},
        icai_confidence_score   = ${result.confidenceScore},
        icai_cop_status         = ${result.copStatus ?? null},
        ca_verification_status  = ${newVerifStatus},
        updated_at = NOW()
      WHERE id = ${partnerId}
    `);

			res.json({
				success: true,
				partnerId,
				icaiNumber: partner.icaiMembershipNumber,
				result: {
					nameAtICAI: result.nameAtICAI,
					providedName: partner.companyName,
					membershipStatus: result.membershipStatus,
					membershipType: result.membershipType,
					copStatus: result.copStatus,
					nameMatchScore: result.nameMatchScore,
					confidenceScore: result.confidenceScore,
					source: result.source,
					error: result.error,
				},
				autoApproved:
					(result.membershipStatus === "ACTIVE" ||
						result.membershipStatus === "FELLOW") &&
					(result.nameMatchScore ?? 0) >= 70,
			});
		} catch (error: unknown) {
			const msg = error instanceof Error ? error.message : String(error);
			logger.error("[ICAI] Admin verify-icai error:", msg);
			res.status(500).json({ success: false, error: msg });
		}
	},
);

router.post(
	"/icai-check",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const user = (req as AuthRequest).user;
			const { membershipNumber } = req.body;

			if (!user) {
				res.status(401).json({ success: false, error: "Unauthorized" });
				return;
			}

			const [partner] = await db
				.select()
				.from(partners)
				.where(
					and(
						eq(partners.contactEmail, user.email || ""),
						eq(partners.partnerType, "chartered_accountant"),
					),
				)
				.limit(1);

			if (!partner) {
				res.status(404).json({ success: false, error: "CA profile not found" });
				return;
			}

			const icaiNumber =
				(membershipNumber as string) || partner.icaiMembershipNumber;
			if (!icaiNumber) {
				res
					.status(400)
					.json({
						success: false,
						error: "No ICAI membership number provided",
					});
				return;
			}

			const result = await verifyICAIMembership(
				icaiNumber,
				partner.companyName ?? undefined,
				partner.id,
			);

			await db.execute(sql`
      UPDATE partners SET
        icai_scraped_name     = ${result.nameAtICAI ?? null},
        icai_scraper_status   = ${result.source === "SCRAPER_FAILED" ? "scraper_failed" : "checked"},
        icai_scraper_run_at   = NOW(),
        icai_scraper_source   = ${result.source},
        icai_confidence_score = ${result.confidenceScore},
        icai_cop_status       = ${result.copStatus ?? null},
        updated_at = NOW()
      WHERE id = ${partner.id}
    `);

			res.json({
				success: true,
				membershipStatus: result.membershipStatus,
				nameAtICAI: result.nameAtICAI,
				copStatus: result.copStatus,
				confidenceScore: result.confidenceScore,
				source: result.source,
				nameMatchScore: result.nameMatchScore,
				message:
					result.source === "SCRAPER_FAILED"
						? "Could not reach ICAI portal. Manual verification will be done by our team."
						: result.membershipStatus === "ACTIVE" ||
								result.membershipStatus === "FELLOW"
							? "ICAI membership confirmed. Your application is under review."
							: "ICAI membership status could not be confirmed. Our team will verify manually.",
				error: result.error,
			});
		} catch (error: unknown) {
			logger.error("[ICAI] Self-check error:", error);
			res
				.status(500)
				.json({
					success: false,
					error: "Verification request failed. Please try again.",
				});
		}
	},
);

router.get(
	"/icai-status/:membershipNumber",
	requireAuth,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { membershipNumber } = req.params;
			const cleaned = membershipNumber.trim().toUpperCase();

			const rows = await db.execute(sql`
      SELECT
        p.id,
        p.company_name,
        p.icai_membership_number,
        p.icai_scraped_name,
        p.icai_scraper_status,
        p.icai_scraper_run_at,
        p.icai_scraper_source,
        p.icai_confidence_score,
        p.icai_cop_status,
        p.ca_verification_status
      FROM partners p
      WHERE p.icai_membership_number = ${cleaned}
        AND p.partner_type = 'chartered_accountant'
      LIMIT 1
    `);

			const row = (rows as unknown as { rows: any[] }).rows[0];
			if (!row) {
				res
					.status(404)
					.json({
						success: false,
						error: "No CA record found for this membership number",
					});
				return;
			}

			res.json({
				success: true,
				partnerId: row.id,
				membershipNumber: row.icai_membership_number,
				registeredName: row.company_name,
				scraperResult: {
					nameAtICAI: row.icai_scraped_name,
					status: row.icai_scraper_status,
					runAt: row.icai_scraper_run_at,
					source: row.icai_scraper_source,
					confidenceScore: row.icai_confidence_score,
					copStatus: row.icai_cop_status,
				},
				overallVerificationStatus: row.ca_verification_status,
			});
		} catch (error: unknown) {
			const msg = error instanceof Error ? error.message : String(error);
			logger.error("[ICAI] Status check error:", msg);
			res.status(500).json({ success: false, error: msg });
		}
	},
);

router.get(
	"/clients/:partnerId",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const user = (req as AuthRequest).user;
			if (!user) {
				res.status(401).json({ success: false, error: "Unauthorized" });
				return;
			}
			const owned = await resolveOwnedCaIdentities(user);
			const clientIdsScope = owned.allCaIds.includes(req.params.partnerId)
				? owned.allCaIds
				: [req.params.partnerId];

			const clientCases = await db
				.select({
					clientId: agentItrCases.clientId,
					caseId: agentItrCases.id,
					assessmentYear: agentItrCases.assessmentYear,
					financialYear: agentItrCases.financialYear,
					status: agentItrCases.status,
					itrFormType: agentItrCases.itrFormType,
					totalFee: agentItrCases.totalFee,
					feeStatus: agentItrCases.feeStatus,
					createdAt: agentItrCases.createdAt,
				})
				.from(agentItrCases)
				.where(inArray(agentItrCases.caId, clientIdsScope))
				.orderBy(desc(agentItrCases.createdAt));

			const uniqueClientIds = [...new Set(clientCases.map((c) => c.clientId))];
			let clientUsers: ClientUser[] = [];
			if (uniqueClientIds.length > 0) {
				clientUsers = (await db
					.select({
						id: users.id,
						firstName: users.firstName,
						lastName: users.lastName,
						email: users.email,
					})
					.from(users)
					.where(
						inArray(users.id, uniqueClientIds),
					)) as unknown as ClientUser[];
			}
			const clientMap = Object.fromEntries(clientUsers.map((u) => [u.id, u]));

			const clientsMap = new Map<string, any>();
			for (const c of clientCases) {
				if (!clientsMap.has(c.clientId)) {
					const u = clientMap[c.clientId] || {};
					const clientName =
						u.firstName || u.lastName
							? `${u.firstName || ""} ${u.lastName || ""}`.trim()
							: u.email || "Client";
					clientsMap.set(c.clientId, {
						clientId: c.clientId,
						name: clientName,
						email: u.email || "",
						totalCases: 0,
						activeCases: 0,
						completedCases: 0,
						totalFees: 0,
						joinedAt: c.createdAt,
						latestStatus: c.status,
					});
				}
				const client = clientsMap.get(c.clientId)!;
				client.totalCases++;
				if (["completed", "filed", "acknowledged"].includes(c.status || "")) {
					client.completedCases++;
				} else {
					client.activeCases++;
				}
				client.totalFees += Number.parseFloat(String(c.totalFee || "0"));
				client.latestStatus = c.status;
			}

			res.json({
				success: true,
				clients: Array.from(clientsMap.values()),
				totalCases: clientCases.length,
			});
		} catch (error: unknown) {
			logger.error("Error fetching CA clients:", error);
			res
				.status(500)
				.json({ success: false, error: "Failed to fetch clients" });
		}
	},
);

router.get(
	"/referral-stats",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const user = (req as AuthRequest).user;
			if (!user) {
				res.status(401).json({ success: false, error: "Unauthorized" });
				return;
			}
			const { caRegistryService } = await import(
				"../services/ca-registry-service"
			);

			const empResult = await db.execute(sql`
      SELECT ca_membership_number FROM agent_empanelments WHERE agent_id = ${user.id} LIMIT 1
    `);
			const emp = (empResult as unknown as { rows: any[] })
				.rows[0] as unknown as EmpanelmentRecord | undefined;
			const icaiNumber = emp?.ca_membership_number;

			if (!icaiNumber) {
				res
					.status(404)
					.json({
						success: false,
						error: "CA membership not linked to this account",
					});
				return;
			}

			const entry = (await caRegistryService.lookupFromRegistry(
				icaiNumber,
			)) as unknown as RegistryEntry | null;
			if (!entry) {
				res
					.status(404)
					.json({ success: false, error: "Registry entry not found" });
				return;
			}

			res.json({
				success: true,
				referralCode: entry.referralCode,
				referralCount: entry.referralCount || 0,
				tier: entry.tier,
				isPubliclyListed: entry.isPubliclyListed,
			});
		} catch (error: unknown) {
			logger.error("Error fetching CA referral stats:", error);
			res
				.status(500)
				.json({ success: false, error: "Failed to fetch referral stats" });
		}
	},
);

router.post(
	"/redeem-referral",
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { code } = req.body;
			if (!code) {
				res
					.status(400)
					.json({ success: false, error: "Referral code is required" });
				return;
			}

			const { caRegistryService } = await import(
				"../services/ca-registry-service"
			);
			const result = await caRegistryService.redeemReferralCode(code);

			if (!result) {
				res
					.status(404)
					.json({ success: false, error: "Invalid or expired referral code" });
				return;
			}

			res.json({
				success: true,
				message: "Referral code redeemed successfully",
			});
		} catch (error: unknown) {
			logger.error("Error redeeming referral code:", error);
			res.status(500).json({ success: false, error: "Failed to redeem code" });
		}
	},
);

router.post(
	"/clients/invite",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const user = (req as AuthRequest).user;
			const { name, email, mobile } = req.body;

			if (!user) {
				res.status(401).json({ success: false, error: "Unauthorized" });
				return;
			}

			if (!email && !mobile) {
				res
					.status(400)
					.json({
						success: false,
						error: "Email or mobile number is required",
					});
				return;
			}

			const [caPartner] = await db
				.select({ id: partners.id })
				.from(partners)
				.where(
					and(
						eq(partners.contactEmail, user.email || ""),
						eq(partners.partnerType, "chartered_accountant"),
					),
				)
				.limit(1);

			const caRef = caPartner?.id || user.id;
			const protocol = req.headers["x-forwarded-proto"] || "https";
			const host =
				req.headers["x-forwarded-host"] || req.headers.host || "fintekpro.com";

			const { caRegistryService } = await import(
				"../services/ca-registry-service"
			);
			const empResult = await db.execute(
				sql`SELECT ca_membership_number FROM agent_empanelments WHERE agent_id = ${user.id} LIMIT 1`,
			);
			const emp = (empResult as unknown as { rows: any[] })
				.rows[0] as unknown as EmpanelmentRecord | undefined;
			const icai = emp?.ca_membership_number;
			const registryEntry = icai
				? ((await caRegistryService.lookupFromRegistry(
						icai,
					)) as unknown as RegistryEntry | null)
				: null;

			const code = registryEntry?.referralCode || `ca_${caRef}`;
			const inviteLink = `${protocol}://${host}/itr-tax-services?ref=${code}`;

			res.json({
				success: true,
				inviteLink,
				message: `Invite link generated${name ? ` for ${name}` : ""}`,
				inviteDetails: {
					clientName: name || null,
					clientEmail: email || null,
					clientMobile: mobile || null,
					referralCode: code,
					generatedAt: new Date().toISOString(),
				},
			});
		} catch (error: unknown) {
			logger.error("Error generating CA client invite:", error);
			res
				.status(500)
				.json({ success: false, error: "Failed to generate invite" });
		}
	},
);

// --- ADVANCED CA TOOLS & PRACTICE UPGRADES ---

router.post(
	"/tools/itd-json/parse",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaCaseOwnership("caseId", true),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { rawJson, caseId } = req.body;
			if (!rawJson) {
				res.status(400).json({ success: false, error: "Raw JSON payload is required" });
				return;
			}

			const parsed = caItdParserService.parseJson(rawJson);

			let appliedCase = null;
			if (caseId) {
				appliedCase = await caItdParserService.applyToCase(caseId, parsed);
			}

			res.json({
				success: true,
				parsed,
				applied: !!appliedCase,
			});
		} catch (error: unknown) {
			logger.error("Error parsing ITD pre-fill JSON:", error);
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to parse ITD JSON",
			});
		}
	},
);

router.post(
	"/tools/advance-tax/calculate",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const report = caAdvanceTaxService.calculateSchedule(req.body);
			res.json({ success: true, report });
		} catch (error: unknown) {
			logger.error("Error calculating advance tax:", error);
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to calculate advance tax",
			});
		}
	},
);

router.post(
	"/tools/schedule-fa/generate",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const report = caScheduleFaService.generateReport(req.body);
			res.json({ success: true, report });
		} catch (error: unknown) {
			logger.error("Error generating Schedule FA:", error);
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to generate Schedule FA",
			});
		}
	},
);

router.get(
	"/tools/dsc/list/:partnerId",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership(),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { partnerId } = req.params;
			const tokens = await caDscService.listTokens(partnerId);
			res.json({ success: true, tokens });
		} catch (error: unknown) {
			logger.error("Error listing DSC tokens:", error);
			res.status(500).json({ success: false, error: "Failed to list DSC tokens" });
		}
	},
);

router.post(
	"/tools/dsc/register",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership("partnerId", ["partnerId", "caPartnerId"]),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { partnerId, token } = req.body;
			if (!token || !partnerId) {
				res.status(400).json({ success: false, error: "Partner ID and token details required" });
				return;
			}
			const created = await caDscService.registerToken(partnerId, token);
			res.status(201).json({ success: true, token: created });
		} catch (error: unknown) {
			logger.error("Error registering DSC token:", error);
			res.status(500).json({ success: false, error: "Failed to register DSC token" });
		}
	},
);

router.patch(
	"/tools/dsc/:tokenId/custody",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership("partnerId", ["partnerId", "caPartnerId"]),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { tokenId } = req.params;
			const { partnerId, custodyStatus, custodyHolder } = req.body;
			const allowed: DscCustodyStatus[] = [
				"IN_VAULT",
				"CHECKED_OUT",
				"LOST",
				"RETURNED_TO_CLIENT",
			];
			if (!partnerId || !allowed.includes(custodyStatus)) {
				res.status(400).json({
					success: false,
					error_code: "INVALID_CUSTODY_UPDATE",
					message: "Valid partnerId and custodyStatus are required",
					retryable: false,
				});
				return;
			}
			const updated = await caDscService.updateCustody(
				partnerId,
				tokenId,
				custodyStatus,
				custodyHolder,
			);
			if (!updated) {
				res.status(404).json({
					success: false,
					error_code: "DSC_TOKEN_NOT_FOUND",
					message: "DSC token not found for this partner",
					retryable: false,
				});
				return;
			}
			res.json({
				success: true,
				data: updated,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			logger.error("Error updating DSC custody:", error);
			res.status(500).json({
				success: false,
				error_code: "DSC_CUSTODY_UPDATE_FAILED",
				message: "Failed to update DSC custody status",
				retryable: true,
			});
		}
	},
);

router.post(
	"/tools/client-approval/request",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership("partnerId", ["caPartnerId", "partnerId"]),
	requireCaCaseOwnership("caseId", false),
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { caseId, caPartnerId } = req.body;
			if (!caseId || !caPartnerId) {
				res.status(400).json({ success: false, error: "Case ID and CA Partner ID required" });
				return;
			}

			const protocol = req.headers["x-forwarded-proto"] || "https";
			const host = req.headers["x-forwarded-host"] || req.headers.host || "fintekpro.com";
			const baseUrl = `${protocol}://${host}`;
			const idempotencyKey = req.get("x-idempotency-key") || undefined;

			const sheet = await caClientApprovalService.generateApprovalSheet(
				caseId,
				caPartnerId,
				baseUrl,
				idempotencyKey,
			);
			res.json({ success: true, sheet });
		} catch (error: unknown) {
			logger.error("Error generating client approval sheet:", error);
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to generate approval sheet",
			});
		}
	},
);

router.get(
	"/tools/client-approval/preview/:token",
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { token } = req.params;
			const preview = await caClientApprovalService.getApprovalPreview(token);
			if (!preview) {
				res.status(404).json({
					success: false,
					error_code: "APPROVAL_TOKEN_NOT_FOUND",
					message: "Invalid approval link",
					retryable: false,
				});
				return;
			}
			res.json({
				success: true,
				data: preview,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			logger.error("Error fetching approval preview:", error);
			res.status(500).json({
				success: false,
				error_code: "APPROVAL_PREVIEW_FAILED",
				message: "Failed to load computation summary",
				retryable: true,
			});
		}
	},
);

router.post(
	"/tools/client-approval/verify/:token",
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { token } = req.params;
			const result = await caClientApprovalService.verifyApproval(token, {
				panLast4: req.body?.panLast4,
				ipAddress: req.ip,
				userAgent: req.get("user-agent") || undefined,
			});
			res.json(result);
		} catch (error: unknown) {
			logger.error("Error verifying client approval:", error);
			const msg = error instanceof Error ? error.message : "Failed to verify approval";
			const statusCode =
				msg.includes("Invalid") || msg.includes("expired") || msg.includes("revoked")
					? 400
					: msg.includes("already been approved")
						? 409
						: msg.includes("Last 4")
							? 403
							: 500;
			res.status(statusCode).json({
				success: false,
				error: msg,
				message: msg,
			});
		}
	},
);

// --- CA PRACTICE SAAS SUBSCRIPTIONS (PARTNER-SCOPED, DB-PERSISTED) ---

const caSaasInvoiceSchema = z.object({
	tierKey: z.enum(["CA_STARTER", "CA_PROFESSIONAL", "CA_ENTERPRISE"]),
	billingCycle: z.enum(["MONTHLY", "ANNUAL"]),
	supplierStateCode: z.string().min(2).max(5).optional(),
	clientStateCode: z.string().min(2).max(5).optional(),
});

router.get(
	"/saas/tiers",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (_req: Request, res: Response): Promise<void> => {
		res.json({
			success: true,
			data: caSaasSubscriptionService.getAvailableTiers(),
			meta: { timestamp: new Date().toISOString(), version: "1.1" },
		});
	},
);

router.post(
	"/saas/invoice-preview",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		const parsed = caSaasInvoiceSchema.safeParse(req.body);
		if (!parsed.success) {
			res.status(400).json({
				success: false,
				error_code: "VALIDATION_ERROR",
				message: parsed.error.message,
				retryable: false,
			});
			return;
		}
		try {
			const invoice = caSaasSubscriptionService.calculateInvoice(parsed.data);
			res.json({
				success: true,
				data: invoice,
				meta: { timestamp: new Date().toISOString(), version: "1.1" },
			});
		} catch (error: unknown) {
			res.status(400).json({
				success: false,
				error_code: "INVOICE_CALCULATION_ERROR",
				message: error instanceof Error ? error.message : "Failed to preview invoice",
				retryable: false,
			});
		}
	},
);

router.get(
	"/saas/subscription",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const userId = req.user?.id;
			if (!userId) {
				res.status(401).json({ success: false, error: "Authentication required" });
				return;
			}
			const subscription = await caSaasSubscriptionService.getActiveSubscription(userId);
			res.json({
				success: true,
				data: subscription,
				meta: { timestamp: new Date().toISOString(), version: "1.1" },
			});
		} catch (error: unknown) {
			logger.error("Error fetching CA SaaS subscription:", error);
			res.status(500).json({
				success: false,
				error_code: "CA_SAAS_FETCH_FAILED",
				message: "Failed to fetch subscription",
				retryable: true,
			});
		}
	},
);

router.post(
	"/saas/subscribe",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		const userId = req.user?.id;
		if (!userId) {
			res.status(401).json({ success: false, error: "Authentication required" });
			return;
		}
		const parsed = caSaasInvoiceSchema.safeParse(req.body);
		if (!parsed.success) {
			res.status(400).json({
				success: false,
				error_code: "VALIDATION_ERROR",
				message: parsed.error.message,
				retryable: false,
			});
			return;
		}
		try {
			const owned = await resolveOwnedCaIdentities({ id: userId, email: req.user?.email });
			const idempotencyKey = req.get("x-idempotency-key") || undefined;
			const result = await caSaasSubscriptionService.createOrUpgradeSubscription({
				caUserId: userId,
				caPartnerId: owned.partnerIds[0] || undefined,
				tierKey: parsed.data.tierKey,
				billingCycle: parsed.data.billingCycle,
				supplierStateCode: parsed.data.supplierStateCode,
				clientStateCode: parsed.data.clientStateCode,
				idempotencyKey,
			});
			res.status(result.replayed ? 200 : 201).json({
				success: true,
				data: result.subscription,
				invoice: result.invoice,
				meta: {
					timestamp: new Date().toISOString(),
					version: "1.1",
					replayed: result.replayed,
				},
			});
		} catch (error: unknown) {
			logger.error("Error activating CA SaaS subscription:", error);
			res.status(500).json({
				success: false,
				error_code: "CA_SAAS_SUBSCRIBE_FAILED",
				message: error instanceof Error ? error.message : "Failed to activate subscription",
				retryable: true,
			});
		}
	},
);

// --- INCOME TAX NOTICE RESOLUTION & LITIGATION HUB ---

router.post(
	"/notices/validate",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const result = caNoticeResolutionService.validateNoticeAndDin(req.body);
			res.json({ success: true, result });
		} catch (error: unknown) {
			res.status(500).json({ success: false, error: "Failed to validate notice DIN" });
		}
	},
);

router.post(
	"/notices/reconcile",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const report = await caNoticeResolutionService.reconcileNoticeDiscrepancy(req.body);
			res.json({ success: true, report });
		} catch (error: unknown) {
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to reconcile notice",
			});
		}
	},
);

router.post(
	"/notices/rebuttal",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { notice, clientName, clientPan, caFirmName, caName, icaiNumber } = req.body;
			if (!notice || !clientName) {
				res.status(400).json({ success: false, error: "Notice details and client name required" });
				return;
			}

			const draft = caNoticeResolutionService.generateRebuttal(
				notice,
				clientName,
				clientPan || "PAN_ON_FILE",
				caFirmName || "Chartered Accountants",
				caName || "Authorized Representative",
				icaiNumber,
			);
			try {
				const authReq = req as AuthRequest;
				const owned = authReq.user?.id
					? await resolveOwnedCaIdentities({
							id: authReq.user.id,
							email: authReq.user.email,
						})
					: { partnerIds: [] as string[] };
				const targetPartnerId = owned.partnerIds[0];
				if (targetPartnerId) {
					await caAssuranceService.appendWormAuditEvent(targetPartnerId, {
						actorUserId: authReq.user?.id,
						eventType: "NOTICE_REBUTTAL_DRAFTED",
						entityType: "IT_NOTICE",
						entityId: String(notice.din || notice.noticeSection || "UNKNOWN"),
						inputContext: {
							noticeSection: notice.noticeSection,
							assessmentYear: notice.assessmentYear,
							issueCategory: notice.issueCategory,
							maskedPan: maskPanForAudit(clientPan),
							demandAmount: notice.demandAmount,
						},
						outputSummary: draft.faspAiGovernance.recommendation,
						confidenceScore: draft.faspAiGovernance.confidence_score,
						factorsConsidered: draft.faspAiGovernance.factors_considered,
						modelVersion: draft.faspAiGovernance.model_version,
						mandatoryDisclaimer: draft.faspAiGovernance.mandatory_disclaimer,
					});
				}
			} catch (auditErr) {
				logger.warn("Non-fatal: failed to persist NOTICE_REBUTTAL_DRAFTED WORM event", {
					error: auditErr instanceof Error ? auditErr.message : String(auditErr),
				});
			}
			res.json({ success: true, draft });
		} catch (error: unknown) {
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to draft rebuttal",
			});
		}
	},
);

router.post(
	"/notices/appeal",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { notice, clientName } = req.body;
			const draft = caNoticeResolutionService.draftCitAppeal(notice, clientName || "Appellant");
			try {
				const authReq = req as AuthRequest;
				const owned = authReq.user?.id
					? await resolveOwnedCaIdentities({
							id: authReq.user.id,
							email: authReq.user.email,
						})
					: { partnerIds: [] as string[] };
				const targetPartnerId = owned.partnerIds[0];
				if (targetPartnerId && notice) {
					await caAssuranceService.appendWormAuditEvent(targetPartnerId, {
						actorUserId: authReq.user?.id,
						eventType: "CIT_APPEAL_DRAFTED",
						entityType: "FORM_35_APPEAL",
						entityId: String(notice.din || notice.noticeSection || "UNKNOWN"),
						inputContext: {
							noticeSection: notice.noticeSection,
							assessmentYear: notice.assessmentYear,
							demandAmount: notice.demandAmount,
						},
						outputSummary: draft.faspAiGovernance.recommendation,
						confidenceScore: draft.faspAiGovernance.confidence_score,
						factorsConsidered: draft.faspAiGovernance.factors_considered,
						modelVersion: draft.faspAiGovernance.model_version,
						mandatoryDisclaimer: draft.faspAiGovernance.mandatory_disclaimer,
					});
				}
			} catch (auditErr) {
				logger.warn("Non-fatal: failed to persist CIT_APPEAL_DRAFTED WORM event", {
					error: auditErr instanceof Error ? auditErr.message : String(auditErr),
				});
			}
			res.json({ success: true, draft });
		} catch (error: unknown) {
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to draft appeal",
			});
		}
	},
);

// --- GST 360°, MSME § 43B(h), & MASTER COMPLIANCE CALENDAR ---

router.post(
	"/gst/reconcile-2b",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { returnPeriod, purchaseInvoices, gstr2bInvoices } = req.body;
			if (!returnPeriod || !purchaseInvoices || !gstr2bInvoices) {
				res.status(400).json({ success: false, error: "Return period, purchase invoices, and GSTR-2B invoices required" });
				return;
			}

			const report = caGstReconciliationService.reconcile(
				returnPeriod,
				purchaseInvoices,
				gstr2bInvoices,
			);
			res.json({ success: true, report });
		} catch (error: unknown) {
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to reconcile GSTR-2B",
			});
		}
	},
);

router.post(
	"/msme/audit-43bh",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { financialYear, payables } = req.body;
			if (!financialYear || !payables) {
				res.status(400).json({ success: false, error: "Financial year and payables list required" });
				return;
			}

			const report = caMsmeAuditService.auditPayables(financialYear, payables);
			res.json({ success: true, report });
		} catch (error: unknown) {
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to audit MSME payables",
			});
		}
	},
);

router.get(
	"/calendar/deadlines",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { year, month, state, regime, entityType } = req.query;
			const y = year ? Number.parseInt(year as string) : undefined;
			const m = month ? Number.parseInt(month as string) : undefined;

			const deadlines = caComplianceCalendarService.getDeadlines(y, m, {
				state: typeof state === "string" && state ? state : undefined,
				regime: typeof regime === "string" && regime ? (regime as CalendarRegime) : undefined,
				entityType: typeof entityType === "string" && entityType ? entityType : undefined,
			});
			res.json({
				success: true,
				deadlines,
				meta: { timestamp: new Date().toISOString(), version: "2.0" },
			});
		} catch (error: unknown) {
			res.status(500).json({
				success: false,
				error_code: "CA_CALENDAR_FETCH_FAILED",
				message: "Failed to fetch compliance calendar",
				retryable: true,
			});
		}
	},
);

// ─────────────────────────────────────────────────────────────────────────────
// TAX AMENDMENT MANAGEMENT & DYNAMIC PATCHING ENDPOINTS
// ─────────────────────────────────────────────────────────────────────────────

router.get(
	"/tax-amendments",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { assessmentYear, category, status } = req.query;
			const amendments = taxAmendmentService.listAmendments({
				assessmentYear: assessmentYear as string,
				category: category as any,
				status: status as any,
			});
			res.json({ success: true, count: amendments.length, amendments });
		} catch (error: unknown) {
			logger.error("Error fetching tax amendments:", { error });
			res.status(500).json({ success: false, error: "Failed to fetch tax amendments" });
		}
	},
);

router.get(
	"/tax-amendments/capital-gains-rule",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { assetClass, transactionDate } = req.query;
			if (!assetClass || !transactionDate) {
				res.status(400).json({ success: false, error: "assetClass and transactionDate are required" });
				return;
			}
			const rule = taxAmendmentService.resolveCapitalGainsRule({
				assetClass: assetClass as any,
				transactionDate: transactionDate as string,
			});
			res.json({ success: true, rule });
		} catch (error: unknown) {
			logger.error("Error resolving capital gains rule:", { error });
			res.status(500).json({ success: false, error: "Failed to resolve capital gains rule" });
		}
	},
);

router.post(
	"/tax-amendments/simulate",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { amendmentId, sampleIncome, sampleCapitalGains } = req.body;
			if (!amendmentId || sampleIncome === undefined) {
				res.status(400).json({ success: false, error: "amendmentId and sampleIncome are required" });
				return;
			}
			const simulation = taxAmendmentService.simulateAmendmentImpact({
				amendmentId,
				sampleIncome,
				sampleCapitalGains,
			});
			res.json({ success: true, simulation });
		} catch (error: unknown) {
			logger.error("Error simulating tax amendment:", { error });
			res.status(500).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to simulate tax amendment",
			});
		}
	},
);

router.post(
	"/tax-amendments/ingest",
	requireAuth,
	injectRoleInfo,
	requireAdminPortal,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const patchInput = req.body;
			const result = taxAmendmentService.ingestAmendment(patchInput);
			res.status(201).json(result);
		} catch (error: unknown) {
			logger.error("Error ingesting tax amendment patch:", { error });
			res.status(400).json({
				success: false,
				error: error instanceof Error ? error.message : "Failed to ingest tax amendment patch",
			});
		}
	},
);

// ─────────────────────────────────────────────────────────────────────────────
// COMPANY & LLP STATUTORY COMPLIANCE MASTER (CA PORTAL + EXECUTIVE DESK)
// ─────────────────────────────────────────────────────────────────────────────

const companyEntityCreateSchema = z.object({
	entityType: z.enum([
		"LLP",
		"PRIVATE_LIMITED",
		"PUBLIC_LIMITED",
		"OPC",
		"PARTNERSHIP",
		"PROPRIETORSHIP",
		"TRUST",
		"AOP_BOI",
	]),
	legalName: z.string().min(2).max(255),
	tradeName: z.string().max(255).optional(),
	cinOrLlpin: z.string().max(30).optional(),
	pan: z.string().length(10),
	tan: z.string().max(20).optional(),
	incorporationDate: z.string().optional(),
	registeredState: z.string().default("Karnataka"),
	registeredAddress: z.string().optional(),
	udyamNumber: z.string().max(30).optional(),
	udyamCategory: z.enum(["MICRO", "SMALL", "MEDIUM"]).optional(),
	ptecNumber: z.string().max(40).optional(),
	ptrcNumber: z.string().max(40).optional(),
	ptState: z.string().max(60).optional(),
	epfCode: z.string().max(40).optional(),
	esicCode: z.string().max(40).optional(),
	shopsEstabNumber: z.string().max(60).optional(),
	shopsEstabValidTill: z.string().optional(),
	tradeLicenseNumber: z.string().max(60).optional(),
	gstFilingScheme: z.enum(["MONTHLY", "QRMP", "COMPOSITION", "EXEMPT"]).default("MONTHLY"),
	isTaxAuditApplicable: z.boolean().default(false),
	managedByDesk: z.enum(["EXECUTIVE_DESK", "CA_PRACTICE"]).default("CA_PRACTICE"),
	isOwnCompany: z.boolean().default(false),
});

const gstinCreateSchema = z.object({
	gstin: z.string().length(15),
	stateCode: z.string().min(2).max(5),
	stateName: z.string().min(2).max(60),
	legalNameOnGstn: z.string().min(2).max(255),
	tradeNameOnGstn: z.string().max(255).optional(),
	registrationType: z.string().optional(),
	filingFrequency: z.string().optional(),
	lutArn: z.string().optional(),
	lutValidTill: z.string().optional(),
	eWayBillSynced: z.boolean().optional(),
	eInvoiceEnabled: z.boolean().optional(),
	reg06IssueDate: z.string().optional(),
});

const companyNoticeCreateSchema = z.object({
	regime: z.enum(["INCOME_TAX", "GST", "TDS_TRACES", "ROC_MCA", "PROFESSIONAL_TAX", "EPF_ESIC"]),
	noticeSection: z.string().min(2).max(60),
	dinOrReferenceNo: z.string().min(4).max(80),
	assessmentOrTaxPeriod: z.string().min(2).max(40),
	issueDate: z.string(),
	responseDueDate: z.string(),
	demandAmount: z.coerce.number().min(0).default(0),
	issueSummary: z.string().optional(),
	idempotencyKey: z.string().max(120).optional(),
});

const changeWorkflowCreateSchema = z.object({
	workflowType: z.enum(["NAME_CHANGE", "REGISTERED_OFFICE_CHANGE", "PARTNER_DIRECTOR_CHANGE", "BANK_ACCOUNT_CHANGE"]),
	title: z.string().min(3).max(200),
	oldValue: z.string().optional(),
	newValue: z.string().optional(),
	effectiveDate: z.string().optional(),
});

function resolveComplianceOwnerId(req: AuthRequest): string {
	return req.user?.id || "executive-desk";
}

router.get(
	"/companies",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		const start = Date.now();
		try {
			const ownerId = resolveComplianceOwnerId(req);
			const page = Number.parseInt((req.query.page as string) || "1", 10);
			const limit = Number.parseInt((req.query.limit as string) || "20", 10);
			const result = await caCompanyComplianceService.listEntities(ownerId, page, limit);
			logger.info("CA_COMPANIES_LISTED", {
				event: "CA_COMPANIES_LISTED",
				user_id: ownerId,
				latency_ms: Date.now() - start,
				status: "success",
			});
			res.json({
				success: true,
				data: result.items,
				pagination: result.pagination,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			logger.error("CA_COMPANIES_LIST_FAILED", {
				event: "CA_COMPANIES_LIST_FAILED",
				user_id: req.user?.id,
				latency_ms: Date.now() - start,
				status: "error",
				error,
			});
			res.status(500).json({
				success: false,
				error_code: "CA_COMPANIES_LIST_FAILED",
				message: "Failed to load company compliance entities",
				retryable: true,
			});
		}
	},
);

router.post(
	"/companies",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const parsed = companyEntityCreateSchema.parse(req.body);
			const ownerId = resolveComplianceOwnerId(req);
			const entity = await caCompanyComplianceService.createEntity({
				...parsed,
				caPartnerId: ownerId,
			});
			res.status(201).json({
				success: true,
				data: entity,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			res.status(400).json({
				success: false,
				error_code: "CA_COMPANY_CREATE_INVALID",
				message: error instanceof Error ? error.message : "Invalid company compliance payload",
				retryable: false,
			});
		}
	},
);

router.get(
	"/companies/:id",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const ownerId = resolveComplianceOwnerId(req);
			const detail = await caCompanyComplianceService.getEntityDetail(ownerId, req.params.id);
			if (!detail) {
				res.status(404).json({
					success: false,
					error_code: "CA_COMPANY_NOT_FOUND",
					message: "Company compliance entity not found",
					retryable: false,
				});
				return;
			}
			res.json({
				success: true,
				data: detail,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			res.status(500).json({
				success: false,
				error_code: "CA_COMPANY_DETAIL_FAILED",
				message: "Failed to load company compliance detail",
				retryable: true,
			});
		}
	},
);

router.patch(
	"/companies/:id",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const ownerId = resolveComplianceOwnerId(req);
			const patch = companyEntityCreateSchema.partial().parse(req.body);
			const updated = await caCompanyComplianceService.updateEntity(ownerId, req.params.id, patch);
			if (!updated) {
				res.status(404).json({
					success: false,
					error_code: "CA_COMPANY_NOT_FOUND",
					message: "Company compliance entity not found",
					retryable: false,
				});
				return;
			}
			res.json({
				success: true,
				data: updated,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			res.status(400).json({
				success: false,
				error_code: "CA_COMPANY_UPDATE_INVALID",
				message: error instanceof Error ? error.message : "Invalid update payload",
				retryable: false,
			});
		}
	},
);

router.post(
	"/companies/:id/gstins",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const ownerId = resolveComplianceOwnerId(req);
			const parsed = gstinCreateSchema.parse(req.body);
			const gstin = await caCompanyComplianceService.addGstin(ownerId, req.params.id, parsed);
			res.status(201).json({
				success: true,
				data: gstin,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			res.status(400).json({
				success: false,
				error_code: "CA_GSTIN_CREATE_INVALID",
				message: error instanceof Error ? error.message : "Failed to add GSTIN",
				retryable: false,
			});
		}
	},
);

router.post(
	"/companies/:id/filings/generate",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const ownerId = resolveComplianceOwnerId(req);
			const financialYear = String(req.body?.financialYear || "2026-27");
			const result = await caCompanyComplianceService.generateFySchedule(ownerId, req.params.id, financialYear);
			if (!result) {
				res.status(404).json({
					success: false,
					error_code: "CA_COMPANY_NOT_FOUND",
					message: "Company entity not found",
					retryable: false,
				});
				return;
			}
			res.status(201).json({
				success: true,
				data: result,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			res.status(400).json({
				success: false,
				error_code: "CA_FILING_SCHEDULE_FAILED",
				message: error instanceof Error ? error.message : "Failed to generate FY schedule",
				retryable: false,
			});
		}
	},
);

router.patch(
	"/companies/:id/filings/:filingId",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const ownerId = resolveComplianceOwnerId(req);
			const updated = await caCompanyComplianceService.updateFiling(
				ownerId,
				req.params.id,
				req.params.filingId,
				req.body || {},
			);
			if (!updated) {
				res.status(404).json({
					success: false,
					error_code: "CA_FILING_NOT_FOUND",
					message: "Compliance filing not found",
					retryable: false,
				});
				return;
			}
			res.json({
				success: true,
				data: updated,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			res.status(400).json({
				success: false,
				error_code: "CA_FILING_UPDATE_FAILED",
				message: error instanceof Error ? error.message : "Failed to update filing",
				retryable: false,
			});
		}
	},
);

router.post(
	"/companies/:id/notices",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const ownerId = resolveComplianceOwnerId(req);
			const parsed = companyNoticeCreateSchema.parse(req.body);
			const notice = await caCompanyComplianceService.createNotice(ownerId, req.params.id, parsed);
			res.status(201).json({
				success: true,
				data: notice,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			res.status(400).json({
				success: false,
				error_code: "CA_NOTICE_CREATE_INVALID",
				message: error instanceof Error ? error.message : "Failed to log notice",
				retryable: false,
			});
		}
	},
);

router.post(
	"/companies/:id/notices/draft-reply",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const { regime, noticeSection, dinOrReferenceNo, entityName, identifier, taxPeriod, issueDate, responseDueDate, demandAmount, issueSummary } = req.body;
			const draft = caNoticeResolutionService.generateMultiRegimeNoticeDraft({
				regime,
				noticeSection,
				dinOrReferenceNo,
				entityName,
				identifier,
				taxPeriod,
				issueDate,
				responseDueDate,
				demandAmount: Number(demandAmount || 0),
				issueSummary,
			});
			res.json({
				success: true,
				data: draft,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			res.status(400).json({
				success: false,
				error_code: "CA_NOTICE_DRAFT_FAILED",
				message: error instanceof Error ? error.message : "Failed to draft notice reply",
				retryable: false,
			});
		}
	},
);

router.patch(
	"/companies/:id/notices/:noticeId",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const ownerId = resolveComplianceOwnerId(req);
			const updated = await caCompanyComplianceService.updateNotice(
				ownerId,
				req.params.id,
				req.params.noticeId,
				req.body || {},
			);
			if (!updated) {
				res.status(404).json({
					success: false,
					error_code: "CA_NOTICE_NOT_FOUND",
					message: "Notice not found",
					retryable: false,
				});
				return;
			}
			res.json({
				success: true,
				data: updated,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			res.status(400).json({
				success: false,
				error_code: "CA_NOTICE_UPDATE_FAILED",
				message: error instanceof Error ? error.message : "Failed to update notice",
				retryable: false,
			});
		}
	},
);

router.post(
	"/companies/:id/change-workflows",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const ownerId = resolveComplianceOwnerId(req);
			const parsed = changeWorkflowCreateSchema.parse(req.body);
			const workflow = await caCompanyComplianceService.createChangeWorkflow(ownerId, req.params.id, parsed);
			if (!workflow) {
				res.status(404).json({
					success: false,
					error_code: "CA_COMPANY_NOT_FOUND",
					message: "Company entity not found",
					retryable: false,
				});
				return;
			}
			res.status(201).json({
				success: true,
				data: workflow,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			res.status(400).json({
				success: false,
				error_code: "CA_WORKFLOW_CREATE_FAILED",
				message: error instanceof Error ? error.message : "Failed to create change workflow",
				retryable: false,
			});
		}
	},
);

router.patch(
	"/companies/:id/change-workflows/:workflowId",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const ownerId = resolveComplianceOwnerId(req);
			const steps = Array.isArray(req.body?.steps) ? req.body.steps : [];
			const updated = await caCompanyComplianceService.updateChangeWorkflow(
				ownerId,
				req.params.id,
				req.params.workflowId,
				steps,
			);
			if (!updated) {
				res.status(404).json({
					success: false,
					error_code: "CA_WORKFLOW_NOT_FOUND",
					message: "Change workflow not found",
					retryable: false,
				});
				return;
			}
			res.json({
				success: true,
				data: updated,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			res.status(400).json({
				success: false,
				error_code: "CA_WORKFLOW_UPDATE_FAILED",
				message: error instanceof Error ? error.message : "Failed to update change workflow",
				retryable: false,
			});
		}
	},
);

// ─────────────────────────────────────────────────────────────────────────────
// INDIVIDUAL & HUF CLIENT ONBOARDING (ENCRYPTED PAN + DPDP CONSENT)
// ─────────────────────────────────────────────────────────────────────────────

const validatePanSchema = z.object({
	pan: z.string().min(1).max(16),
	fullName: z.string().max(200).optional(),
	dateOfBirth: z.string().max(20).optional().or(z.literal("")),
	runLiveCheck: z.boolean().optional().default(false),
});

const addIndividualClientSchema = z.object({
	pan: z.string().min(10).max(12),
	fullName: z.string().min(2).max(200),
	email: z.string().email().optional().or(z.literal("")),
	mobile: z.string().min(10).max(15).optional().or(z.literal("")),
	dateOfBirth: z.string().max(20).optional().or(z.literal("")),
	residentialStatus: z.enum(["RESIDENT", "NRI", "RNOR"]).default("RESIDENT"),
	assessmentYear: z.string().min(7).max(10).default("2026-27"),
	defaultItrForm: z
		.enum(["ITR-1", "ITR-2", "ITR-3", "ITR-4"])
		.default("ITR-1"),
	serviceType: z
		.enum([
			"ITR_FILING",
			"ADVANCE_TAX",
			"TAX_NOTICE",
			"FORM_15CB",
			"NET_WORTH_CERT",
		])
		.default("ITR_FILING"),
	notes: z.string().max(1000).optional(),
	autoCreateCase: z.boolean().optional().default(true),
	idempotencyKey: z.string().max(120).optional(),
});

const createIndividualCaseSchema = z.object({
	assessmentYear: z.string().min(7).max(10),
	itrFormType: z.enum(["ITR-1", "ITR-2", "ITR-3", "ITR-4"]).optional(),
	serviceType: z
		.enum([
			"ITR_FILING",
			"ADVANCE_TAX",
			"TAX_NOTICE",
			"FORM_15CB",
			"NET_WORTH_CERT",
		])
		.optional(),
	priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
});

const respondConsentSchema = z.object({
	action: z.enum(["approve", "reject"]),
	panLast4: z.string().min(4).max(10),
});

const inviteIntakeSchema = z.object({
	referralCode: z.string().min(3).max(80),
	pan: z.string().min(10).max(12),
	assessmentYear: z.string().min(7).max(10).default("2026-27"),
	itrFormType: z.enum(["ITR-1", "ITR-2", "ITR-3", "ITR-4"]).default("ITR-1"),
	serviceType: z
		.enum([
			"ITR_FILING",
			"ADVANCE_TAX",
			"TAX_NOTICE",
			"FORM_15CB",
			"NET_WORTH_CERT",
		])
		.default("ITR_FILING"),
});

function getRequestBaseUrl(req: Request): string {
	const protocol = req.headers["x-forwarded-proto"] || req.protocol || "https";
	const host =
		req.headers["x-forwarded-host"] || req.headers.host || "fintekpro.com";
	return `${protocol}://${host}`;
}

async function resolveCaPartnerId(req: AuthRequest): Promise<string> {
	const email = req.user?.email;
	if (email) {
		const [partner] = await db
			.select({ id: partners.id })
			.from(partners)
			.where(
				and(
					eq(partners.contactEmail, email),
					eq(partners.partnerType, "chartered_accountant"),
				),
			)
			.limit(1);
		if (partner?.id) return partner.id;
	}
	return req.user?.id || "ca-partner";
}

function sendIndividualClientError(res: Response, error: unknown, fallbackCode: string): void {
	if (error instanceof CAIndividualClientError) {
		res.status(error.statusCode).json({
			success: false,
			error_code: error.errorCode,
			message: error.message,
			retryable: error.retryable,
			details: error.details,
		});
		return;
	}
	if (error instanceof z.ZodError) {
		res.status(400).json({
			success: false,
			error_code: "VALIDATION_ERROR",
			message: error.issues[0]?.message || "Invalid request payload",
			retryable: false,
			details: { issues: error.issues },
		});
		return;
	}
	logger.error(fallbackCode, {
		event: fallbackCode,
		status: "error",
		error: error instanceof Error ? error.message : String(error),
	});
	res.status(500).json({
		success: false,
		error_code: fallbackCode,
		message: "An unexpected error occurred while processing the request.",
		retryable: true,
	});
}

// 0. Unified PAN Classifier (auto-detect Individual vs HUF vs Non-Individual + downstream rules)
router.post(
	"/pan/classify",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const parsed = validatePanSchema.parse(req.body);
			const classification = classifyPanEntity(parsed.pan);

			let liveVerification = null;
			if (
				classification.valid &&
				classification.isIndividualOrHuf &&
				parsed.runLiveCheck &&
				parsed.fullName
			) {
				liveVerification =
					await caIndividualClientService.verifyIndividualPanWithFallback(
						classification.normalizedPan,
						parsed.fullName,
						parsed.dateOfBirth,
					);
			}

			res.json({
				success: true,
				data: {
					...classification,
					normalizedPan: undefined,
					liveVerification,
				},
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			sendIndividualClientError(res, error, "CA_PAN_CLASSIFY_FAILED");
		}
	},
);

// 1. Validate Individual/HUF PAN (must be registered BEFORE any :id routes)
router.post(
	"/individual-clients/validate-pan",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const parsed = validatePanSchema.parse(req.body);
			const validation = validateIndividualPan(parsed.pan);

			let liveVerification = null;
			if (validation.valid && parsed.runLiveCheck && parsed.fullName) {
				liveVerification =
					await caIndividualClientService.verifyIndividualPanWithFallback(
						validation.normalizedPan,
						parsed.fullName,
						parsed.dateOfBirth,
					);
			}

			res.json({
				success: true,
				data: {
					...validation,
					// Never echo raw normalizedPan unnecessarily beyond masked form
					normalizedPan: undefined,
					liveVerification,
				},
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			sendIndividualClientError(res, error, "CA_PAN_VALIDATE_FAILED");
		}
	},
);

// 2. List paginated Individual/HUF clients for the authenticated CA
router.get(
	"/individual-clients",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const caUserId = req.user?.id;
			if (!caUserId) {
				res.status(401).json({
					success: false,
					error_code: "UNAUTHORIZED",
					message: "Authentication required",
					retryable: false,
				});
				return;
			}
			const page = Number.parseInt((req.query.page as string) || "1", 10);
			const limit = Number.parseInt((req.query.limit as string) || "20", 10);
			const search =
				typeof req.query.search === "string" ? req.query.search : undefined;
			const consentStatus =
				typeof req.query.consentStatus === "string"
					? req.query.consentStatus
					: undefined;

			const result = await caIndividualClientService.listIndividualClients(
				caUserId,
				{ page, limit, search, consentStatus },
			);

			res.json({
				success: true,
				data: result.items,
				pagination: result.pagination,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			sendIndividualClientError(res, error, "CA_IND_CLIENTS_LIST_FAILED");
		}
	},
);

// 3. Add Individual/HUF client by PAN
router.post(
	"/individual-clients",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const caUserId = req.user?.id;
			if (!caUserId) {
				res.status(401).json({
					success: false,
					error_code: "UNAUTHORIZED",
					message: "Authentication required",
					retryable: false,
				});
				return;
			}
			const parsed = addIndividualClientSchema.parse(req.body);
			const headerIdempKey =
				(req.headers["x-idempotency-key"] as string | undefined) || undefined;
			const caPartnerId = await resolveCaPartnerId(req);

			const result = await caIndividualClientService.addIndividualClient({
				caUserId,
				caPartnerId,
				pan: parsed.pan,
				fullName: parsed.fullName,
				email: parsed.email || undefined,
				mobile: parsed.mobile || undefined,
				dateOfBirth: parsed.dateOfBirth || undefined,
				residentialStatus: parsed.residentialStatus,
				assessmentYear: parsed.assessmentYear,
				defaultItrForm: parsed.defaultItrForm,
				serviceType: parsed.serviceType,
				notes: parsed.notes,
				autoCreateCase: parsed.autoCreateCase,
				baseUrl: getRequestBaseUrl(req),
				idempotencyKey: parsed.idempotencyKey || headerIdempKey,
			});

			res.status(result.alreadyExists || result.idempotentReplay ? 200 : 201).json({
				success: true,
				data: result,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			sendIndividualClientError(res, error, "CA_IND_CLIENT_CREATE_FAILED");
		}
	},
);

// 4. Open a new AY / service case for an existing Individual/HUF client
router.post(
	"/individual-clients/:id/cases",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const caUserId = req.user?.id;
			if (!caUserId) {
				res.status(401).json({
					success: false,
					error_code: "UNAUTHORIZED",
					message: "Authentication required",
					retryable: false,
				});
				return;
			}
			const parsed = createIndividualCaseSchema.parse(req.body);
			const result =
				await caIndividualClientService.createCaseForIndividualClient(
					caUserId,
					req.params.id,
					parsed,
				);
			res.status(result.alreadyExists ? 200 : 201).json({
				success: true,
				data: result,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			sendIndividualClientError(res, error, "CA_IND_CASE_CREATE_FAILED");
		}
	},
);

// 5. Rotate and resend a 7-day DPDP consent link
router.post(
	"/individual-clients/:id/resend-consent",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const caUserId = req.user?.id;
			if (!caUserId) {
				res.status(401).json({
					success: false,
					error_code: "UNAUTHORIZED",
					message: "Authentication required",
					retryable: false,
				});
				return;
			}
			const result = await caIndividualClientService.resendConsentLink(
				caUserId,
				req.params.id,
				getRequestBaseUrl(req),
			);
			res.json({
				success: true,
				data: result,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			sendIndividualClientError(res, error, "CA_CONSENT_RESEND_FAILED");
		}
	},
);

// 6. Public token-gated preview of a CA consent request
router.get(
	"/client-consent/:token",
	async (req: Request, res: Response): Promise<void> => {
		try {
			const preview = await caIndividualClientService.getConsentRequestByToken(
				req.params.token,
			);
			res.json({
				success: true,
				data: preview,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			sendIndividualClientError(res, error, "CA_CONSENT_FETCH_FAILED");
		}
	},
);

// 7. Public token-gated consent response (requires last 4 chars of PAN)
router.post(
	"/client-consent/:token/respond",
	async (req: Request, res: Response): Promise<void> => {
		try {
			const parsed = respondConsentSchema.parse(req.body);
			const result = await caIndividualClientService.respondToConsent(
				req.params.token,
				{
					action: parsed.action,
					panLast4: parsed.panLast4,
					ipAddress:
						(req.headers["x-forwarded-for"] as string | undefined)
							?.split(",")[0]
							?.trim() || req.ip,
				},
			);
			res.json({
				success: true,
				data: result,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			sendIndividualClientError(res, error, "CA_CONSENT_RESPOND_FAILED");
		}
	},
);

// 8. Public referral resolver for /itr-tax-services?ref=<code>
router.get(
	"/referral-info/:code",
	async (req: Request, res: Response): Promise<void> => {
		try {
			const referral = await caIndividualClientService.resolveReferralCode(
				req.params.code,
			);
			if (!referral) {
				res.status(404).json({
					success: false,
					error_code: "INVALID_REFERRAL_CODE",
					message: "CA invite link could not be found.",
					retryable: false,
				});
				return;
			}
			res.json({
				success: true,
				data: {
					caName: referral.caName,
					firmName: referral.firmName,
					icaiNumber: referral.icaiNumber,
					city: referral.city,
					specializations: referral.specializations,
					referralCode: referral.referralCode,
				},
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			sendIndividualClientError(res, error, "CA_REFERRAL_LOOKUP_FAILED");
		}
	},
);

// 9. Authenticated client self-attribution via CA invite link (?ref=<code>)
router.post(
	"/invite-intake",
	requireAuth,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const userId = req.user?.id;
			if (!userId) {
				res.status(401).json({
					success: false,
					error_code: "UNAUTHORIZED",
					message: "Authentication required",
					retryable: false,
				});
				return;
			}
			const parsed = inviteIntakeSchema.parse(req.body);
			const result = await caIndividualClientService.attributeSelfClientToCA(
				userId,
				{
					referralCode: parsed.referralCode,
					pan: parsed.pan,
					assessmentYear: parsed.assessmentYear,
					itrFormType: parsed.itrFormType,
					serviceType: parsed.serviceType,
					ipAddress:
						(req.headers["x-forwarded-for"] as string | undefined)
							?.split(",")[0]
							?.trim() || req.ip,
				},
			);
			res.status(result.caseAlreadyExists ? 200 : 201).json({
				success: true,
				data: result,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			sendIndividualClientError(res, error, "CA_INVITE_INTAKE_FAILED");
		}
	},
);

// ─────────────────────────────────────────────────────────────────────────────
// REVISED ITR u/s 139(5) WORKBENCH (ITD OFFLINE UTILITY & PORTAL JSON BRIDGE)
// ─────────────────────────────────────────────────────────────────────────────

const itrFiguresSchema = z.object({
	salaryIncome: z.coerce.number().min(0).default(0),
	housePropertyIncome: z.coerce.number().default(0),
	businessIncome: z.coerce.number().default(0),
	capitalGainsStcg111A: z.coerce.number().min(0).default(0),
	capitalGainsLtcg112A: z.coerce.number().min(0).default(0),
	dividendIncome: z.coerce.number().min(0).default(0),
	interestIncome: z.coerce.number().min(0).default(0),
	otherIncome: z.coerce.number().min(0).default(0),
	section80C: z.coerce.number().min(0).default(0),
	section80D: z.coerce.number().min(0).default(0),
	section80G: z.coerce.number().min(0).default(0),
	otherDeductions: z.coerce.number().min(0).default(0),
	tdsPaid: z.coerce.number().min(0).default(0),
	tcsPaid: z.coerce.number().min(0).default(0),
	advanceTaxPaid: z.coerce.number().min(0).default(0),
	selfAssessmentTaxPaid: z.coerce.number().min(0).default(0),
});

const challan280Schema = z.object({
	bsrCode: z.string().min(4).max(10),
	depositDate: z.string().min(8).max(12),
	serialNumber: z.string().min(1).max(20),
	amount: z.coerce.number().min(0),
});

const revisedItrComputeSchema = z.object({
	pan: z.string().min(10).max(12),
	assessmentYear: z.string().min(7).max(10),
	originalAckNumber: z.string().max(20).default(""),
	originalFilingDate: z.string().max(15).default(""),
	taxRegime: z.enum(["new", "old"]).default("new"),
	originalFigures: itrFiguresSchema,
	revisedFigures: itrFiguresSchema,
	challans280: z.array(challan280Schema).optional().default([]),
});

const revisedItrGenerateSchema = revisedItrComputeSchema.extend({
	assesseeName: z.string().min(1).max(200).default("Assessee"),
	itrFormType: z.string().max(15).optional(),
	reasonForRevision: z.string().max(500).optional(),
	originalRawJson: z.union([z.string(), z.record(z.string(), z.unknown())]).nullable().optional(),
});

const revisedItrSaveToCaseSchema = z.object({
	caseId: z.string().min(1),
	originalAckNumber: z.string().min(15).max(15),
	originalFilingDate: z.string().min(8).max(15),
	revisedAckNumber: z.string().max(20).optional().or(z.literal("")),
	reasonForRevision: z.string().max(500).optional(),
	taxRegime: z.enum(["new", "old"]).default("new"),
	revisedFigures: itrFiguresSchema,
	challans280: z.array(challan280Schema).optional().default([]),
});

router.post(
	"/revised-itr/parse-original",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const { rawJson } = req.body || {};
			if (!rawJson) {
				res.status(400).json({
					success: false,
					error_code: "RAW_JSON_REQUIRED",
					message: "Original ITR JSON payload is required.",
					retryable: false,
				});
				return;
			}
			const data = caRevisedItrService.parseOriginal(rawJson);
			res.json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			res.status(400).json({
				success: false,
				error_code: "REVISED_ITR_PARSE_FAILED",
				message:
					error instanceof Error
						? error.message
						: "Failed to parse original ITR JSON.",
				retryable: false,
			});
		}
	},
);

router.post(
	"/revised-itr/compute",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const parsed = revisedItrComputeSchema.parse(req.body);
			const data = caRevisedItrService.compute(parsed);
			res.json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			sendIndividualClientError(res, error, "REVISED_ITR_COMPUTE_FAILED");
		}
	},
);

router.post(
	"/revised-itr/generate-json",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const parsed = revisedItrGenerateSchema.parse(req.body);
			const data = caRevisedItrService.generateJson(parsed);
			res.json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			sendIndividualClientError(res, error, "REVISED_ITR_GENERATE_FAILED");
		}
	},
);

router.post(
	"/revised-itr/save-to-case",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaCaseOwnership("caseId", true),
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const caUserId = req.user?.id || "ca-partner";
			const parsed = revisedItrSaveToCaseSchema.parse(req.body);
			const updatedCase = await caRevisedItrService.saveRevisedFilingToCase(
				caUserId,
				{
					...parsed,
					revisedAckNumber: parsed.revisedAckNumber || undefined,
				},
			);
			res.json({
				success: true,
				data: { case: updatedCase },
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error: unknown) {
			sendIndividualClientError(res, error, "REVISED_ITR_SAVE_FAILED");
		}
	},
);

// ─── WAVE 2: FIRM GOVERNANCE, RBAC, EQCR, UDIN REGISTER, ISQM 1, WORKPAPERS & WIP ───

const govSeatRoleEnum = z.enum([
	"MANAGING_PARTNER",
	"ENGAGEMENT_PARTNER",
	"MANAGER",
	"SENIOR",
	"ARTICLE_CLERK",
	"EXTERNAL_REVIEWER",
]);

const govDeptEnum = z.enum([
	"DIRECT_TAX",
	"INDIRECT_TAX",
	"AUDIT_ASSURANCE",
	"CORPORATE_LAW",
	"INTERNATIONAL_TAX",
]);

const govMemberCreateSchema = z.object({
	fullName: z.string().min(2).max(160),
	email: z.string().email(),
	icaiMembershipNumber: z.string().max(20).optional(),
	seatRole: govSeatRoleEnum,
	department: govDeptEnum.optional(),
	hourlyBillingRateInr: z.coerce.number().int().min(0).max(100000).optional(),
	weeklyCapacityHours: z.coerce.number().int().min(1).max(80).optional(),
});

const govMemberUpdateSchema = z.object({
	seatRole: govSeatRoleEnum.optional(),
	department: govDeptEnum.optional(),
	hourlyBillingRateInr: z.coerce.number().int().min(0).max(100000).optional(),
	weeklyCapacityHours: z.coerce.number().int().min(1).max(80).optional(),
	status: z.enum(["ACTIVE", "INVITED", "SUSPENDED"]).optional(),
});

const govSignoffCreateSchema = z.object({
	clientName: z.string().min(2).max(200),
	engagementType: z.enum([
		"ITR_FILING",
		"TAX_AUDIT_3CD",
		"FORM_15CB",
		"GST_ANNUAL_9C",
		"STATUTORY_AUDIT",
		"NOTICE_DEFENSE",
	]),
	assessmentOrFy: z.string().min(4).max(20),
	caseId: z.string().optional(),
	entityId: z.string().optional(),
	eqcrRequired: z.boolean().optional(),
	checklistSnapshot: z
		.array(z.object({ item: z.string(), checked: z.boolean() }))
		.optional(),
	idempotencyKey: z.string().max(120).optional(),
});

const govSignoffAdvanceSchema = z.object({
	targetAction: z.enum([
		"PREPARE",
		"REVIEW",
		"COMPLETE_EQCR",
		"PARTNER_APPROVE",
		"REJECT",
	]),
	actorId: z.string().min(1),
	actorName: z.string().min(2).max(160),
	actorRole: govSeatRoleEnum,
	rejectionReason: z.string().max(500).optional(),
	allowSoloOverride: z.boolean().optional(),
});

const govUdinCreateSchema = z.object({
	udin: z.string().min(18).max(18),
	icaiMembershipNumber: z.string().min(4).max(12),
	documentCategory: z.enum([
		"GST_TAX_AUDIT",
		"STATUTORY_AUDIT",
		"CERTIFICATES",
		"FORM_15CB",
		"NET_WORTH",
		"OTHER_ATTEST",
	]),
	documentDescription: z.string().min(3).max(500),
	clientName: z.string().min(2).max(200),
	clientPan: z.string().max(12).optional(),
	caseId: z.string().optional(),
	entityId: z.string().optional(),
	financialYear: z.string().min(4).max(15),
	documentDate: z.string().min(8).max(20),
	udinGeneratedDate: z.string().min(8).max(20),
	idempotencyKey: z.string().max(120).optional(),
});

const govQualityCreateSchema = z.object({
	recordType: z.enum([
		"ENGAGEMENT_LETTER_SA210",
		"INDEPENDENCE_DECLARATION",
		"CLIENT_ACCEPTANCE_SQC1",
		"ISQM1_RISK_ASSESSMENT",
	]),
	clientName: z.string().min(2).max(200),
	clientPan: z.string().max(12).optional(),
	caseId: z.string().optional(),
	entityId: z.string().optional(),
	financialYear: z.string().min(4).max(15),
	independenceConfirmed: z.boolean().optional(),
	conflictDisclosure: z.string().max(1000).optional(),
	engagementScope: z.string().max(2000).optional(),
	feeAgreedInr: z.coerce.number().min(0).optional(),
	checklistItems: z
		.array(z.object({ label: z.string(), completed: z.boolean() }))
		.optional(),
	riskInputs: z
		.object({
			isListedEntity: z.boolean(),
			hasCrossBorderFema: z.boolean(),
			hasPriorTaxLitigation: z.boolean(),
			isHighRiskSector: z.boolean(),
			feeDependencePercent: z.coerce.number().min(0).max(100),
			kycAndPanVerified: z.boolean(),
		})
		.optional(),
	idempotencyKey: z.string().max(120).optional(),
});

const govWorkpaperCreateSchema = z.object({
	clientName: z.string().min(2).max(200),
	financialYear: z.string().min(4).max(15),
	folderSection: z.enum([
		"PBC_CLIENT_DOCS",
		"TRIAL_BALANCE",
		"TAX_COMPUTATION",
		"AUDIT_WORKPAPERS",
		"SIGNED_DELIVERABLES",
		"CORRESPONDENCE",
	]),
	indexCode: z.string().min(1).max(20),
	title: z.string().min(2).max(200),
	fileName: z.string().min(1).max(255),
	mimeType: z.string().max(100).optional(),
	fileSizeBytes: z.coerce.number().int().min(0).optional(),
	storagePath: z.string().max(1000).optional(),
	sha256Checksum: z.string().max(64).optional(),
	uploadedBy: z.string().min(2).max(160),
	caseId: z.string().optional(),
	entityId: z.string().optional(),
	notes: z.string().max(1000).optional(),
});

const govTimeEntryCreateSchema = z.object({
	memberId: z.string().optional(),
	memberName: z.string().min(2).max(160),
	clientName: z.string().min(2).max(200),
	caseId: z.string().optional(),
	entityId: z.string().optional(),
	workCategory: z.enum([
		"TAX_PREP",
		"REVIEW",
		"AUDIT_FIELDWORK",
		"ADVISORY",
		"NOTICE_LITIGATION",
		"COMPLIANCE_FILING",
	]),
	workDate: z.string().min(8).max(20),
	durationMinutes: z.coerce.number().int().min(1).max(1440),
	billable: z.boolean().default(true),
	hourlyRateInr: z.coerce.number().min(0).max(100000),
	notes: z.string().max(500).optional(),
});

function sendGovernanceError(res: Response, error: unknown, fallbackCode: string): void {
	if (error instanceof z.ZodError) {
		res.status(400).json({
			success: false,
			error_code: "VALIDATION_ERROR",
			message: error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
			retryable: false,
		});
		return;
	}
	if (error instanceof CAGovernanceError) {
		res.status(error.statusCode).json({
			success: false,
			error_code: error.errorCode,
			message: error.message,
			retryable: error.retryable,
		});
		return;
	}
	logger.error(fallbackCode, error);
	res.status(500).json({
		success: false,
		error_code: fallbackCode,
		message: error instanceof Error ? error.message : "Governance operation failed",
		retryable: true,
	});
}

const govGuards = [
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	requireCaPartnerOwnership(),
];

router.get("/governance/:partnerId/members", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const data = await caFirmGovernanceService.listFirmMembers(req.params.partnerId);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_MEMBERS_LIST_FAILED");
	}
});

router.post("/governance/:partnerId/members", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const parsed = govMemberCreateSchema.parse(req.body);
		const data = await caFirmGovernanceService.addFirmMember(req.params.partnerId, parsed);
		res.status(201).json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_MEMBER_CREATE_FAILED");
	}
});

router.patch("/governance/:partnerId/members/:memberId", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const parsed = govMemberUpdateSchema.parse(req.body);
		const data = await caFirmGovernanceService.updateFirmMember(req.params.partnerId, req.params.memberId, parsed);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_MEMBER_UPDATE_FAILED");
	}
});

router.get("/governance/:partnerId/signoffs", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const data = await caFirmGovernanceService.listSignoffs(req.params.partnerId);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_SIGNOFFS_LIST_FAILED");
	}
});

router.post("/governance/:partnerId/signoffs", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const parsed = govSignoffCreateSchema.parse(req.body);
		const data = await caFirmGovernanceService.createSignoff(req.params.partnerId, {
			...parsed,
			idempotencyKey: parsed.idempotencyKey || req.get("x-idempotency-key") || undefined,
		});
		res.status(201).json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_SIGNOFF_CREATE_FAILED");
	}
});

router.patch("/governance/:partnerId/signoffs/:signoffId/advance", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const parsed = govSignoffAdvanceSchema.parse(req.body);
		const data = await caFirmGovernanceService.advanceSignoffStage(
			req.params.partnerId,
			req.params.signoffId,
			parsed,
		);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_SIGNOFF_ADVANCE_FAILED");
	}
});

router.get("/governance/:partnerId/udin", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const data = await caFirmGovernanceService.listUdinEntries(req.params.partnerId);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_UDIN_LIST_FAILED");
	}
});

router.post("/governance/:partnerId/udin", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const parsed = govUdinCreateSchema.parse(req.body);
		const data = await caFirmGovernanceService.registerUdin(req.params.partnerId, {
			...parsed,
			idempotencyKey: parsed.idempotencyKey || req.get("x-idempotency-key") || undefined,
		});
		res.status(201).json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_UDIN_CREATE_FAILED");
	}
});

router.patch("/governance/:partnerId/udin/:udinId/revoke", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const reason = typeof req.body?.reason === "string" ? req.body.reason : "";
		const data = await caFirmGovernanceService.revokeUdin(
			req.params.partnerId,
			req.params.udinId,
			reason,
		);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_UDIN_REVOKE_FAILED");
	}
});

router.get("/governance/:partnerId/quality", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const recordType = req.query.recordType as any;
		const data = await caFirmGovernanceService.listQualityRecords(req.params.partnerId, recordType || undefined);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_QUALITY_LIST_FAILED");
	}
});

router.post("/governance/:partnerId/quality", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const parsed = govQualityCreateSchema.parse(req.body);
		const data = await caFirmGovernanceService.createQualityRecord(req.params.partnerId, {
			...parsed,
			idempotencyKey: parsed.idempotencyKey || req.get("x-idempotency-key") || undefined,
		});
		res.status(201).json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_QUALITY_CREATE_FAILED");
	}
});

router.patch("/governance/:partnerId/quality/:recordId/execute", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const data = await caFirmGovernanceService.markQualityRecordExecuted(
			req.params.partnerId,
			req.params.recordId,
			{
				signedByClient: Boolean(req.body?.signedByClient),
				signedByPartner: req.body?.signedByPartner !== false,
			},
		);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_QUALITY_EXECUTE_FAILED");
	}
});

router.get("/governance/:partnerId/peer-review-pack", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const data = await caFirmGovernanceService.generatePeerReviewAuditPack(req.params.partnerId);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_PEER_REVIEW_PACK_FAILED");
	}
});

router.get("/governance/:partnerId/workpapers", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const data = await caFirmGovernanceService.listWorkingPapers(req.params.partnerId, {
			caseId: (req.query.caseId as string) || undefined,
			folderSection: (req.query.folderSection as any) || undefined,
		});
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_WORKPAPERS_LIST_FAILED");
	}
});

router.post("/governance/:partnerId/workpapers", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const parsed = govWorkpaperCreateSchema.parse(req.body);
		const data = await caFirmGovernanceService.addWorkingPaper(req.params.partnerId, parsed);
		res.status(201).json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_WORKPAPER_CREATE_FAILED");
	}
});

router.post("/governance/:partnerId/workpapers/:wpId/lock-worm", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const data = await caFirmGovernanceService.lockWorkingPaperWorm(
			req.params.partnerId,
			req.params.wpId,
		);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_WORKPAPER_LOCK_FAILED");
	}
});

router.get("/governance/:partnerId/time-entries", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const data = await caFirmGovernanceService.listTimeEntries(req.params.partnerId);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_TIME_LIST_FAILED");
	}
});

router.post("/governance/:partnerId/time-entries", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const parsed = govTimeEntryCreateSchema.parse(req.body);
		const data = await caFirmGovernanceService.logTimeEntry(req.params.partnerId, parsed);
		res.status(201).json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_TIME_CREATE_FAILED");
	}
});

router.post("/governance/:partnerId/time-entries/bill", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const entryIds = Array.isArray(req.body?.entryIds) ? req.body.entryIds : [];
		const invoiceNumber = typeof req.body?.invoiceNumber === "string" ? req.body.invoiceNumber : "";
		if (!invoiceNumber.trim()) {
			res.status(400).json({
				success: false,
				error_code: "MISSING_INVOICE_NUMBER",
				message: "Invoice number is required",
				retryable: false,
			});
			return;
		}
		const data = await caFirmGovernanceService.markEntriesBilled(
			req.params.partnerId,
			entryIds,
			invoiceNumber,
		);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "GOV_TIME_BILL_FAILED");
	}
});

// ─── WAVE 3: INTERNATIONAL & CROSS-BORDER INSTITUTIONAL TAX DESK ───

const intlGuards = [requireAuth, injectRoleInfo, requirePartnerPortal];

router.get("/international/treaties", ...intlGuards, (_req: Request, res: Response): void => {
	res.json({
		success: true,
		data: {
			treaties: DTAA_TREATY_MATRIX,
			countries: ITD_COUNTRY_CATALOG,
			crsJurisdictions: fatcaCrsService.getParticipatingJurisdictions(),
			usIndiciaTypes: fatcaCrsService.getUSIndiciaTypes(),
		},
		meta: { timestamp: new Date().toISOString(), version: CA_INTL_TAX_ENGINE_VERSION },
	});
});

router.post("/international/residency", ...intlGuards, (req: Request, res: Response): void => {
	try {
		const data = crossBorderTaxService.determineResidency(req.body);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		res.status(400).json({
			success: false,
			error_code: "INTL_RESIDENCY_ERROR",
			message: error instanceof Error ? error.message : "Failed to classify tax residency",
			retryable: false,
		});
	}
});

router.post("/international/fbar-fatca", ...intlGuards, (req: Request, res: Response): void => {
	try {
		const data = crossBorderTaxService.scanFbarFatca(req.body);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		res.status(400).json({
			success: false,
			error_code: "INTL_FBAR_FATCA_ERROR",
			message: error instanceof Error ? error.message : "Failed to scan FBAR/FATCA thresholds",
			retryable: false,
		});
	}
});

router.post("/international/pfic", ...intlGuards, (req: Request, res: Response): void => {
	try {
		const data = crossBorderTaxService.assessPficHoldings(req.body);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		res.status(400).json({
			success: false,
			error_code: "INTL_PFIC_ERROR",
			message: error instanceof Error ? error.message : "Failed to assess PFIC holdings",
			retryable: false,
		});
	}
});

router.post("/international/form1116-ftc", ...intlGuards, (req: Request, res: Response): void => {
	try {
		const data = crossBorderTaxService.calculateForeignTaxCredit(req.body);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		res.status(400).json({
			success: false,
			error_code: "INTL_FORM1116_ERROR",
			message: error instanceof Error ? error.message : "Failed to compute Form 1116 FTC",
			retryable: false,
		});
	}
});

router.post("/international/bilateral-pack", ...intlGuards, (req: Request, res: Response): void => {
	try {
		const data = crossBorderTaxService.generateBilateralAuditPack(req.body);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		res.status(400).json({
			success: false,
			error_code: "INTL_BILATERAL_PACK_ERROR",
			message: error instanceof Error ? error.message : "Failed to generate bilateral audit pack",
			retryable: false,
		});
	}
});

router.post("/international/schedule-fa/full", ...intlGuards, (req: Request, res: Response): void => {
	try {
		const data = caScheduleFaService.generateFullScheduleFaReport(req.body);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: data.engine_version } });
	} catch (error) {
		res.status(400).json({
			success: false,
			error_code: "INTL_SCHEDULE_FA_ERROR",
			message: error instanceof Error ? error.message : "Failed to generate full Schedule FA report",
			retryable: false,
		});
	}
});

router.post("/international/tp-beps-pillar2", ...intlGuards, (req: Request, res: Response): void => {
	try {
		const data = screenTransferPricingAndBeps(req.body);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: data.engine_version } });
	} catch (error) {
		res.status(400).json({
			success: false,
			error_code: "INTL_TP_BEPS_ERROR",
			message: error instanceof Error ? error.message : "Failed to run Transfer Pricing / Pillar Two screen",
			retryable: false,
		});
	}
});

router.post("/international/multi-currency", ...intlGuards, (req: Request, res: Response): void => {
	try {
		const items = Array.isArray(req.body?.items) ? req.body.items : [];
		const fxRatesToInr = req.body?.fxRatesToInr || {};
		const data = convertMultiCurrencySummary(items, fxRatesToInr);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: data.engine_version } });
	} catch (error) {
		res.status(400).json({
			success: false,
			error_code: "INTL_FX_ERROR",
			message: error instanceof Error ? error.message : "Failed to convert multi-currency summary",
			retryable: false,
		});
	}
});

router.post("/international/tax-law/valuation-11ua", ...intlGuards, (req: Request, res: Response): void => {
	try {
		const data = taxLawEngine.calculateRule11UAValuation(req.body);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: data.engine_version } });
	} catch (error) {
		res.status(400).json({
			success: false,
			error_code: "TAX_LAW_11UA_ERROR",
			message: error instanceof Error ? error.message : "Failed to calculate Rule 11UA valuation",
			retryable: false,
		});
	}
});

router.post("/international/tax-law/scan-3cd", ...intlGuards, (req: Request, res: Response): void => {
	try {
		const txns = Array.isArray(req.body?.transactions) ? req.body.transactions : [];
		const data = taxLawEngine.runForm3cdAuditScan(txns);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: data.engine_version } });
	} catch (error) {
		res.status(400).json({
			success: false,
			error_code: "TAX_LAW_3CD_SCAN_ERROR",
			message: error instanceof Error ? error.message : "Failed to run Form 3CD audit scan",
			retryable: false,
		});
	}
});

// ─── WAVE 4: WHITE-LABEL BRANDING & AUTOMATED PBC DOCUMENT CHASING ───

const brandingUpdateSchema = z.object({
	firmDisplayName: z.string().min(2).max(200),
	customSubdomainSlug: z.string().max(80).nullable().optional(),
	logoUrl: z.string().max(500).nullable().optional(),
	primaryColorHex: z.string().max(16).optional(),
	letterheadAddress: z.string().max(500).nullable().optional(),
	icaiFrn: z.string().max(30).nullable().optional(),
	footerDisclaimer: z.string().max(1000).nullable().optional(),
	whatsappSenderName: z.string().max(120).nullable().optional(),
	autoChaseEnabled: z.boolean().optional(),
	chaseCadenceDays: z.coerce.number().int().min(1).max(30).optional(),
});

const pbcCreateSchema = z.object({
	caseId: z.string().optional(),
	individualClientId: z.string().optional(),
	companyEntityId: z.string().optional(),
	clientName: z.string().min(2).max(200),
	clientEmail: z.string().email().optional().or(z.literal("")),
	clientMobile: z.string().max(20).optional(),
	assessmentOrFy: z.string().max(20).optional(),
	dueDate: z.string().min(8).max(20),
	documents: z.array(z.object({ docId: z.string(), label: z.string() })).optional(),
	idempotencyKey: z.string().max(120).optional(),
});

router.get("/branding/:partnerId", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const data = await caClientChasingService.getBrandingProfile(req.params.partnerId);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "CA_BRANDING_FETCH_FAILED");
	}
});

router.patch("/branding/:partnerId", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const parsed = brandingUpdateSchema.parse(req.body);
		const data = await caClientChasingService.upsertBrandingProfile(req.params.partnerId, parsed);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "CA_BRANDING_UPDATE_FAILED");
	}
});

router.get("/pbc/:partnerId", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const individualClientId =
			typeof req.query.individualClientId === "string"
				? req.query.individualClientId
				: undefined;
		const companyEntityId =
			typeof req.query.companyEntityId === "string"
				? req.query.companyEntityId
				: undefined;
		const caseId =
			typeof req.query.caseId === "string" ? req.query.caseId : undefined;
		const data = await caClientChasingService.listPbcRequests(
			req.params.partnerId,
			{ individualClientId, companyEntityId, caseId },
		);
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "CA_PBC_LIST_FAILED");
	}
});

router.post("/pbc/:partnerId", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const parsed = pbcCreateSchema.parse(req.body);
		const data = await caClientChasingService.createPbcRequest(req.params.partnerId, {
			...parsed,
			clientEmail: parsed.clientEmail || undefined,
			idempotencyKey: parsed.idempotencyKey || req.get("x-idempotency-key") || undefined,
		});
		res.status(201).json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "CA_PBC_CREATE_FAILED");
	}
});

router.patch("/pbc/:partnerId/:requestId/documents", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const { docId, received } = req.body;
		if (!docId || typeof received !== "boolean") {
			res.status(400).json({
				success: false,
				error_code: "VALIDATION_ERROR",
				message: "docId and boolean received flag are required",
				retryable: false,
			});
			return;
		}
		const data = await caClientChasingService.updatePbcDocumentReceipt(
			req.params.partnerId,
			req.params.requestId,
			docId,
			received,
		);
		if (!data) {
			res.status(404).json({
				success: false,
				error_code: "PBC_NOT_FOUND",
				message: "PBC request not found",
				retryable: false,
			});
			return;
		}
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "CA_PBC_DOC_UPDATE_FAILED");
	}
});

router.post("/pbc/:partnerId/:requestId/chase", ...govGuards, async (req: Request, res: Response): Promise<void> => {
	try {
		const channel = ["WHATSAPP", "EMAIL", "PORTAL"].includes(req.body?.channel)
			? req.body.channel
			: "WHATSAPP";
		const origin = `${req.protocol}://${req.get("host")}`;
		const baseUrl =
			(typeof req.body?.baseUrl === "string" && req.body.baseUrl.startsWith("http")
				? req.body.baseUrl
				: process.env.PUBLIC_APP_URL) || origin;
		const data = await caClientChasingService.triggerPbcChase(
			req.params.partnerId,
			req.params.requestId,
			channel,
			baseUrl,
		);
		if (!data) {
			res.status(404).json({
				success: false,
				error_code: "PBC_NOT_FOUND",
				message: "PBC request not found",
				retryable: false,
			});
			return;
		}
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "CA_PBC_CHASE_FAILED");
	}
});

// Issue / rotate self-serve PBC document upload portal link
router.post("/pbc/:partnerId/:requestId/upload-link", ...govGuards, async (req: AuthRequest, res: Response): Promise<void> => {
	try {
		const parsed = issuePbcUploadTokenSchema.parse(req.body || {});
		const origin = `${req.protocol}://${req.get("host")}`;
		const baseUrl = process.env.PUBLIC_APP_URL || origin;
		const data = await caClientChasingService.issuePbcUploadToken(
			req.params.partnerId,
			req.params.requestId,
			baseUrl,
			parsed.expiresInDays,
			req.user?.id,
		);
		if (!data) {
			res.status(404).json({
				success: false,
				error_code: "PBC_NOT_FOUND",
				message: "PBC request not found",
				retryable: false,
			});
			return;
		}
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "CA_PBC_UPLOAD_LINK_FAILED");
	}
});

// Public token-gated Self-Serve PBC Upload Portal routes (no login required)
router.get("/pbc-portal/:token", async (req: Request, res: Response): Promise<void> => {
	try {
		const data = await caClientChasingService.getPublicPbcPortal(req.params.token);
		if (!data) {
			res.status(404).json({
				success: false,
				error_code: "PBC_TOKEN_NOT_FOUND",
				message: "This document upload link is invalid or has been replaced.",
				retryable: false,
			});
			return;
		}
		res.json({ success: true, data, meta: { timestamp: new Date().toISOString(), version: "1.0" } });
	} catch (error) {
		sendGovernanceError(res, error, "CA_PBC_PORTAL_FETCH_FAILED");
	}
});

router.post("/pbc-portal/:token/upload", async (req: Request, res: Response): Promise<void> => {
	try {
		const parsed = publicPbcDocUploadSchema.parse(req.body);
		const result = await caClientChasingService.submitPublicPbcDocument(
			req.params.token,
			parsed,
		);
		if ("errorCode" in result) {
			res.status(result.status).json({
				success: false,
				error_code: result.errorCode,
				message:
					result.errorCode === "TOKEN_EXPIRED"
						? "This upload link has expired. Please request a fresh link from your CA."
						: result.errorCode === "DOC_NOT_IN_CHECKLIST"
							? "Requested document slot was not found on this checklist."
							: "Invalid upload link.",
				retryable: false,
			});
			return;
		}
		res.json({
			success: true,
			data: {
				portal: result.portal,
				workingPaperId: result.workingPaperId,
				aiVerification: result.aiVerification,
			},
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (error) {
		sendGovernanceError(res, error, "CA_PBC_PORTAL_UPLOAD_FAILED");
	}
});

router.post("/pbc-portal/:token/notes", async (req: Request, res: Response): Promise<void> => {
	try {
		const parsed = publicPbcNoteSchema.parse(req.body);
		const result = await caClientChasingService.addPublicPbcClientNote(
			req.params.token,
			parsed.message,
		);
		if ("errorCode" in result) {
			res.status(result.status).json({
				success: false,
				error_code: result.errorCode,
				message: "Upload link is invalid or expired.",
				retryable: false,
			});
			return;
		}
		res.json({
			success: true,
			data: { clientNotes: result.clientNotes },
			meta: { timestamp: new Date().toISOString(), version: "1.0" },
		});
	} catch (error) {
		sendGovernanceError(res, error, "CA_PBC_PORTAL_NOTE_FAILED");
	}
});

// ─── WAVE 5: ENTERPRISE ASSURANCE, WORM AUDIT TRAIL & SECURITY POLICIES ───

const securityPolicyPatchSchema = z.object({
	mfaEnforcedForTeam: z.boolean().optional(),
	allowedIpCidrs: z
		.array(
			z
				.string()
				.trim()
				.regex(
					/^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$/,
					"Each IP rule must be a valid IPv4 address or CIDR",
				),
		)
		.max(50)
		.optional(),
	sessionTimeoutMinutes: z.coerce.number().int().min(5).max(480).optional(),
	requirePanMaskingInExports: z.boolean().optional(),
	requireHumanApprovalForAiDrafts: z.boolean().optional(),
	dpdpDataRetentionYears: z.coerce.number().int().min(8).max(15).optional(),
});

router.get(
	"/assurance/:partnerId/compliance-pack",
	...govGuards,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const data = await caAssuranceService.generateEnterpriseCompliancePack(
				req.params.partnerId,
				req.user?.id,
			);
			res.json({
				success: true,
				data,
				meta: {
					timestamp: new Date().toISOString(),
					version: data.posture.engine_version,
				},
			});
		} catch (error) {
			sendGovernanceError(res, error, "CA_ASSURANCE_PACK_FAILED");
		}
	},
);

router.get(
	"/assurance/:partnerId/audit-trail",
	...govGuards,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const limit = Number(req.query.limit) || 50;
			const data = await caAssuranceService.listWormAuditEvents(
				req.params.partnerId,
				limit,
			);
			res.json({
				success: true,
				data,
				meta: {
					timestamp: new Date().toISOString(),
					version: "1.0",
					total: data.chainVerification.checkedCount,
				},
			});
		} catch (error) {
			sendGovernanceError(res, error, "CA_ASSURANCE_AUDIT_LIST_FAILED");
		}
	},
);

router.post(
	"/assurance/:partnerId/audit-trail/:eventId/review",
	...govGuards,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const reviewerName =
				typeof req.body?.reviewerName === "string" &&
				req.body.reviewerName.trim().length > 0
					? req.body.reviewerName.trim()
					: req.user?.email || "Practicing CA";
			const updated = await caAssuranceService.markAdvisoryReviewed(
				req.params.partnerId,
				req.params.eventId,
				reviewerName,
				req.user?.id,
			);
			if (!updated) {
				res.status(404).json({
					success: false,
					error_code: "AUDIT_EVENT_NOT_FOUND",
					message: "WORM audit event not found for this partner",
					retryable: false,
				});
				return;
			}
			res.json({
				success: true,
				data: updated,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendGovernanceError(res, error, "CA_ASSURANCE_REVIEW_FAILED");
		}
	},
);

router.get(
	"/assurance/:partnerId/security-policy",
	...govGuards,
	async (req: Request, res: Response): Promise<void> => {
		try {
			const data = await caAssuranceService.getSecurityPolicy(
				req.params.partnerId,
			);
			res.json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendGovernanceError(res, error, "CA_SECURITY_POLICY_FETCH_FAILED");
		}
	},
);

router.patch(
	"/assurance/:partnerId/security-policy",
	...govGuards,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const parsed = securityPolicyPatchSchema.parse(req.body);
			const data = await caAssuranceService.upsertSecurityPolicy(
				req.params.partnerId,
				parsed,
				req.user?.id,
			);
			res.json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendGovernanceError(res, error, "CA_SECURITY_POLICY_UPDATE_FAILED");
		}
	},
);

// =========================================================================
// Tax Carry-Forward Register ("Tax Memory") — PAN-Type-Aware Dual Routes
// =========================================================================

function sendTaxMemoryError(
	res: Response,
	error: unknown,
	fallbackCode: string,
): void {
	if (error instanceof CATaxCarryForwardError) {
		res.status(error.statusCode).json({
			success: false,
			error_code: error.errorCode,
			message: error.message,
			retryable: error.retryable,
			details: error.details,
		});
		return;
	}
	if (error instanceof z.ZodError) {
		res.status(400).json({
			success: false,
			error_code: "VALIDATION_ERROR",
			message: error.issues[0]?.message || "Invalid request payload",
			retryable: false,
			details: { issues: error.issues },
		});
		return;
	}
	logger.error(fallbackCode, {
		event: fallbackCode,
		status: "error",
		error: error instanceof Error ? error.message : String(error),
	});
	res.status(500).json({
		success: false,
		error_code: fallbackCode,
		message: "An unexpected error occurred in Tax Memory.",
		retryable: true,
	});
}

function requireTaxMemoryActor(req: AuthRequest, res: Response) {
	const userId = req.user?.id;
	if (!userId) {
		res.status(401).json({
			success: false,
			error_code: "UNAUTHORIZED",
			message: "Authentication required",
			retryable: false,
		});
		return null;
	}
	return {
		userId,
		complianceOwnerId: resolveComplianceOwnerId(req),
	};
}

function registerTaxMemoryRoutes(
	basePath: string,
	buildOwner: (req: AuthRequest) => TaxMemoryOwnerInput,
): void {
	const guards = [requireAuth, injectRoleInfo, requirePartnerPortal] as const;

	router.get(
		`${basePath}/profile`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const data = await caTaxCarryForwardService.getTrackProfile(
					actor,
					buildOwner(req),
				);
				res.json({
					success: true,
					data,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_PROFILE_FAILED");
			}
		},
	);

	router.get(
		`${basePath}/lots`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const { page, limit } = paginationQuerySchema.parse(req.query);
				const result = await caTaxCarryForwardService.listLots(
					actor,
					buildOwner(req),
					page,
					limit,
				);
				res.json({
					success: true,
					data: result.items,
					pagination: result.pagination,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_LOTS_LIST_FAILED");
			}
		},
	);

	router.post(
		`${basePath}/lots`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const parsed = createForeignLotSchema.parse(req.body);
				const headerKey =
					(req.headers["x-idempotency-key"] as string | undefined) || undefined;
				const result = await caTaxCarryForwardService.createLot(
					actor,
					buildOwner(req),
					parsed,
					headerKey,
				);
				res.status(result.idempotentReplay ? 200 : 201).json({
					success: true,
					data: result.lot,
					meta: {
						timestamp: new Date().toISOString(),
						version: "1.0",
						idempotentReplay: result.idempotentReplay,
					},
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_LOT_CREATE_FAILED");
			}
		},
	);

	router.patch(
		`${basePath}/lots/:lotId`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const parsed = updateForeignLotSchema.parse(req.body);
				const data = await caTaxCarryForwardService.updateLot(
					actor,
					buildOwner(req),
					req.params.lotId,
					parsed,
				);
				res.json({
					success: true,
					data,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_LOT_UPDATE_FAILED");
			}
		},
	);

	router.get(
		`${basePath}/lots/:lotId/disposals`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const { page, limit } = paginationQuerySchema.parse(req.query);
				const result = await caTaxCarryForwardService.listDisposals(
					actor,
					buildOwner(req),
					req.params.lotId,
					page,
					limit,
				);
				res.json({
					success: true,
					data: result.items,
					pagination: result.pagination,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_DISPOSALS_LIST_FAILED");
			}
		},
	);

	router.post(
		`${basePath}/lots/:lotId/disposals`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const parsed = createLotDisposalSchema.parse(req.body);
				const headerKey =
					(req.headers["x-idempotency-key"] as string | undefined) || undefined;
				const result = await caTaxCarryForwardService.recordDisposal(
					actor,
					buildOwner(req),
					req.params.lotId,
					parsed,
					headerKey,
				);
				res.status(result.idempotentReplay ? 200 : 201).json({
					success: true,
					data: { disposal: result.disposal, lot: result.lot },
					meta: {
						timestamp: new Date().toISOString(),
						version: "1.0",
						idempotentReplay: result.idempotentReplay,
					},
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_DISPOSAL_CREATE_FAILED");
			}
		},
	);

	router.get(
		`${basePath}/schedule-fa-snapshots`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const { page, limit } = paginationQuerySchema.parse(req.query);
				const result = await caTaxCarryForwardService.listScheduleFaSnapshots(
					actor,
					buildOwner(req),
					page,
					limit,
				);
				res.json({
					success: true,
					data: result.items,
					pagination: result.pagination,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_FA_LIST_FAILED");
			}
		},
	);

	router.post(
		`${basePath}/schedule-fa-snapshots`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const parsed = createScheduleFaSnapshotSchema.parse(req.body);
				const headerKey =
					(req.headers["x-idempotency-key"] as string | undefined) || undefined;
				const result = await caTaxCarryForwardService.createScheduleFaSnapshot(
					actor,
					buildOwner(req),
					parsed,
					headerKey,
				);
				res.status(result.idempotentReplay ? 200 : 201).json({
					success: true,
					data: result.snapshot,
					meta: {
						timestamp: new Date().toISOString(),
						version: "1.0",
						idempotentReplay: result.idempotentReplay,
					},
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_FA_CREATE_FAILED");
			}
		},
	);

	router.get(
		`${basePath}/items`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const { page, limit } = paginationQuerySchema.parse(req.query);
				const filters = {
					status:
						typeof req.query.status === "string"
							? (req.query.status as CarryForwardItemStatus)
							: undefined,
					category:
						typeof req.query.category === "string"
							? (req.query.category as CarryForwardItemCategory)
							: undefined,
					targetTaxYear:
						typeof req.query.targetTaxYear === "string"
							? req.query.targetTaxYear
							: undefined,
				};
				const result = await caTaxCarryForwardService.listCarryForwardItems(
					actor,
					buildOwner(req),
					filters,
					page,
					limit,
				);
				res.json({
					success: true,
					data: result.items,
					pagination: result.pagination,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_ITEMS_LIST_FAILED");
			}
		},
	);

	router.post(
		`${basePath}/items`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const parsed = createCarryForwardItemSchema.parse(req.body);
				const headerKey =
					(req.headers["x-idempotency-key"] as string | undefined) || undefined;
				const result = await caTaxCarryForwardService.createCarryForwardItem(
					actor,
					buildOwner(req),
					parsed,
					headerKey,
				);
				res.status(result.idempotentReplay ? 200 : 201).json({
					success: true,
					data: result.item,
					meta: {
						timestamp: new Date().toISOString(),
						version: "1.0",
						idempotentReplay: result.idempotentReplay,
					},
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_ITEM_CREATE_FAILED");
			}
		},
	);

	router.patch(
		`${basePath}/items/:itemId`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const parsed = updateCarryForwardItemSchema.parse(req.body);
				const data = await caTaxCarryForwardService.updateCarryForwardItem(
					actor,
					buildOwner(req),
					req.params.itemId,
					parsed,
				);
				res.json({
					success: true,
					data,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_ITEM_UPDATE_FAILED");
			}
		},
	);

	router.post(
		`${basePath}/import-broker`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const parsed = importBrokerFileSchema.parse(req.body);
				const headerKey =
					(req.headers["x-idempotency-key"] as string | undefined) || undefined;
				const data = await caTaxCarryForwardService.importBrokerFile(
					actor,
					buildOwner(req),
					parsed,
					headerKey,
				);
				res.status(parsed.dryRun ? 200 : 201).json({
					success: true,
					data,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_BROKER_IMPORT_FAILED");
			}
		},
	);

	router.get(
		`${basePath}/alerts`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const asOfDate =
					typeof req.query.asOfDate === "string"
						? req.query.asOfDate
						: undefined;
				const projectedIncomeInr =
					typeof req.query.projectedIncomeInr === "string" &&
					req.query.projectedIncomeInr.trim()
						? Number(req.query.projectedIncomeInr)
						: undefined;
				const data = await caTaxCarryForwardService.getAlerts(
					actor,
					buildOwner(req),
					asOfDate,
					Number.isFinite(projectedIncomeInr) ? projectedIncomeInr : undefined,
				);
				res.json({
					success: true,
					data,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_ALERTS_FAILED");
			}
		},
	);

	router.post(
		`${basePath}/rollover-preview`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const { targetTaxYear } = rolloverPreviewSchema.parse(req.body || {});
				const data = await caTaxCarryForwardService.getRolloverPreview(
					actor,
					buildOwner(req),
					targetTaxYear,
				);
				res.json({
					success: true,
					data,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_ROLLOVER_FAILED");
			}
		},
	);

	router.post(
		`${basePath}/organizer`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const parsed = createOrganizerSchema.parse(req.body || {});
				const headerKey =
					(req.headers["x-idempotency-key"] as string | undefined) || undefined;
				const result = await caTaxCarryForwardService.createOrganizerPbc(
					actor,
					buildOwner(req),
					parsed,
					headerKey,
				);
				res.status(result.idempotentReplay ? 200 : 201).json({
					success: true,
					data: result,
					meta: {
						timestamp: new Date().toISOString(),
						version: "1.0",
						idempotentReplay: result.idempotentReplay,
					},
				});
			} catch (error) {
				sendTaxMemoryError(res, error, "CA_TAX_MEMORY_ORGANIZER_FAILED");
			}
		},
	);
}

registerTaxMemoryRoutes("/individual-clients/:clientId/tax-memory", (req) => ({
	ownerType: "individual",
	individualClientId: req.params.clientId,
}));

registerTaxMemoryRoutes("/company-entities/:entityId/tax-memory", (req) => ({
	ownerType: "company",
	companyEntityId: req.params.entityId,
}));

// =========================================================================
// Cross-Table PAN Dedup, Bulk CSV Import & Client Relationship Graph
// =========================================================================

function sendOnboardingError(
	res: Response,
	error: unknown,
	fallbackCode: string,
): void {
	if (error instanceof CAClientOnboardingError) {
		res.status(error.statusCode).json({
			success: false,
			error_code: error.errorCode,
			message: error.message,
			retryable: error.retryable,
			details: error.details,
		});
		return;
	}
	if (error instanceof z.ZodError) {
		res.status(400).json({
			success: false,
			error_code: "VALIDATION_ERROR",
			message: error.issues[0]?.message || "Invalid request payload",
			retryable: false,
			details: { issues: error.issues },
		});
		return;
	}
	logger.error(fallbackCode, {
		event: fallbackCode,
		status: "error",
		error: error instanceof Error ? error.message : String(error),
	});
	res.status(500).json({
		success: false,
		error_code: fallbackCode,
		message: "An unexpected onboarding error occurred.",
		retryable: true,
	});
}

async function requireOnboardingActor(req: AuthRequest, res: Response) {
	const userId = req.user?.id;
	if (!userId) {
		res.status(401).json({
			success: false,
			error_code: "UNAUTHORIZED",
			message: "Authentication required",
			retryable: false,
		});
		return null;
	}
	return {
		userId,
		caPartnerId: await resolveCaPartnerId(req),
		complianceOwnerId: resolveComplianceOwnerId(req),
	};
}

router.post(
	"/pan/check-duplicate",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const actor = await requireOnboardingActor(req, res);
			if (!actor) return;
			const parsed = checkPanDuplicateSchema.parse(req.body);
			const data = await caClientOnboardingService.checkCrossTableDuplicate(
				actor,
				parsed.pan,
			);
			res.json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendOnboardingError(res, error, "CA_PAN_DUPLICATE_CHECK_FAILED");
		}
	},
);

router.post(
	"/clients/bulk-import/preview",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const actor = await requireOnboardingActor(req, res);
			if (!actor) return;
			const parsed = bulkImportPreviewSchema.parse(req.body);
			const data = await caClientOnboardingService.previewBulkImport(
				actor,
				parsed,
			);
			res.json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendOnboardingError(res, error, "CA_BULK_IMPORT_PREVIEW_FAILED");
		}
	},
);

router.post(
	"/clients/bulk-import/commit",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const actor = await requireOnboardingActor(req, res);
			if (!actor) return;
			const parsed = bulkImportCommitSchema.parse(req.body);
			const headerKey =
				(req.headers["x-idempotency-key"] as string | undefined) || undefined;
			const data = await caClientOnboardingService.commitBulkImport(
				actor,
				parsed,
				getRequestBaseUrl(req),
				headerKey,
			);
			res.status(201).json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendOnboardingError(res, error, "CA_BULK_IMPORT_COMMIT_FAILED");
		}
	},
);

router.get(
	"/relationships",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const actor = await requireOnboardingActor(req, res);
			if (!actor) return;
			const { nodeType, nodeId, page, limit } =
				listRelationshipsQuerySchema.parse(req.query);
			const result = await caClientOnboardingService.listRelationships(
				actor,
				nodeType,
				nodeId,
				page,
				limit,
			);
			res.json({
				success: true,
				data: result.items,
				pagination: result.pagination,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendOnboardingError(res, error, "CA_RELATIONSHIPS_LIST_FAILED");
		}
	},
);

router.post(
	"/relationships",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const actor = await requireOnboardingActor(req, res);
			if (!actor) return;
			const parsed = createClientRelationshipSchema.parse(req.body);
			const headerKey =
				(req.headers["x-idempotency-key"] as string | undefined) || undefined;
			const result = await caClientOnboardingService.createRelationship(
				actor,
				parsed,
				headerKey,
			);
			res.status(result.idempotentReplay ? 200 : 201).json({
				success: true,
				data: result.relationship,
				meta: {
					timestamp: new Date().toISOString(),
					version: "1.0",
					idempotentReplay: result.idempotentReplay,
				},
			});
		} catch (error) {
			sendOnboardingError(res, error, "CA_RELATIONSHIP_CREATE_FAILED");
		}
	},
);

router.delete(
	"/relationships/:id",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const actor = await requireOnboardingActor(req, res);
			if (!actor) return;
			const data = await caClientOnboardingService.deleteRelationship(
				actor,
				req.params.id,
			);
			res.json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendOnboardingError(res, error, "CA_RELATIONSHIP_DELETE_FAILED");
		}
	},
);

// =========================================================================
// Audited Encrypted Portal Credential Vault (ITD / GST / TRACES / MCA)
// =========================================================================

function sendPortalCredentialError(
	res: Response,
	error: unknown,
	fallbackCode: string,
): void {
	if (
		error instanceof CAPortalCredentialError ||
		error instanceof CATaxCarryForwardError
	) {
		res.status(error.statusCode).json({
			success: false,
			error_code: error.errorCode,
			message: error.message,
			retryable: error.retryable,
			details: error.details,
		});
		return;
	}
	if (error instanceof z.ZodError) {
		res.status(400).json({
			success: false,
			error_code: "VALIDATION_ERROR",
			message: error.issues[0]?.message || "Invalid request payload",
			retryable: false,
			details: { issues: error.issues },
		});
		return;
	}
	logger.error(fallbackCode, {
		event: fallbackCode,
		status: "error",
		error: error instanceof Error ? error.message : String(error),
	});
	res.status(500).json({
		success: false,
		error_code: fallbackCode,
		message: "An unexpected portal credential vault error occurred.",
		retryable: true,
	});
}

function getClientIp(req: Request): string {
	const forwarded = req.headers["x-forwarded-for"];
	if (typeof forwarded === "string" && forwarded.trim()) {
		return forwarded.split(",")[0].trim();
	}
	return req.ip || "unknown";
}

function registerPortalCredentialRoutes(
	basePath: string,
	buildOwner: (req: AuthRequest) => TaxMemoryOwnerInput,
): void {
	const guards = [requireAuth, injectRoleInfo, requirePartnerPortal] as const;

	router.get(
		basePath,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const { page, limit } = paginationQuerySchema.parse(req.query);
				const result = await caPortalCredentialsService.listCredentials(
					actor,
					buildOwner(req),
					page,
					limit,
				);
				res.json({
					success: true,
					data: result,
					pagination: result.pagination,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
			} catch (error) {
				sendPortalCredentialError(res, error, "CA_PORTAL_CREDENTIALS_LIST_FAILED");
			}
		},
	);

	router.post(
		basePath,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const parsed = upsertPortalCredentialSchema.parse(req.body);
				const headerKey =
					(req.headers["x-idempotency-key"] as string | undefined) || undefined;
				const result = await caPortalCredentialsService.upsertCredential(
					actor,
					buildOwner(req),
					parsed,
					headerKey,
					getClientIp(req),
				);
				res.status(result.idempotentReplay ? 200 : 201).json({
					success: true,
					data: result.credential,
					meta: {
						timestamp: new Date().toISOString(),
						version: "1.0",
						idempotentReplay: result.idempotentReplay,
					},
				});
			} catch (error) {
				sendPortalCredentialError(
					res,
					error,
					"CA_PORTAL_CREDENTIAL_UPSERT_FAILED",
				);
			}
		},
	);

	router.post(
		`${basePath}/ais-pdf-password`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const { reason } = revealPortalCredentialSchema.parse(req.body || {});
				const data =
					await caPortalCredentialsService.deriveAndRevealAisPassword(
						actor,
						buildOwner(req),
						reason,
						getClientIp(req),
					);
				res.json({
					success: true,
					data,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
			} catch (error) {
				sendPortalCredentialError(res, error, "CA_AIS_PASSWORD_DERIVE_FAILED");
			}
		},
	);

	router.post(
		`${basePath}/:credentialId/reveal`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const { reason } = revealPortalCredentialSchema.parse(req.body || {});
				const data = await caPortalCredentialsService.revealCredential(
					actor,
					buildOwner(req),
					req.params.credentialId,
					reason,
					getClientIp(req),
				);
				res.json({
					success: true,
					data,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
			} catch (error) {
				sendPortalCredentialError(
					res,
					error,
					"CA_PORTAL_CREDENTIAL_REVEAL_FAILED",
				);
			}
		},
	);

	router.delete(
		`${basePath}/:credentialId`,
		...guards,
		async (req: AuthRequest, res: Response): Promise<void> => {
			try {
				const actor = requireTaxMemoryActor(req, res);
				if (!actor) return;
				const data = await caPortalCredentialsService.deleteCredential(
					actor,
					buildOwner(req),
					req.params.credentialId,
					getClientIp(req),
				);
				res.json({
					success: true,
					data,
					meta: { timestamp: new Date().toISOString(), version: "1.0" },
				});
			} catch (error) {
				sendPortalCredentialError(
					res,
					error,
					"CA_PORTAL_CREDENTIAL_DELETE_FAILED",
				);
			}
		},
	);
}

registerPortalCredentialRoutes(
	"/individual-clients/:clientId/portal-credentials",
	(req) => ({
		ownerType: "individual",
		individualClientId: req.params.clientId,
	}),
);

registerPortalCredentialRoutes(
	"/company-entities/:entityId/portal-credentials",
	(req) => ({
		ownerType: "company",
		companyEntityId: req.params.entityId,
	}),
);

// =========================================================================
// AIS / TIS / Form 26AS / Books — 3-Way Reconciliation Engine
// =========================================================================
router.post(
	"/reconciliation/three-way",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		const start = Date.now();
		try {
			const parsed = threeWayReconciliationSchema.parse(req.body);
			const aisBuckets = parsed.aisJson
				? extractBucketsFromAisJson(parsed.aisJson)
				: parsed.aisTis;

			const mergedAis = {
				...aisBuckets,
				...Object.fromEntries(
					Object.entries(parsed.aisTis).filter(([, v]) => v !== undefined),
				),
			};

			const report = runThreeWayReconciliation({
				assessmentYear: parsed.assessmentYear,
				aisTis: mergedAis,
				form26As: parsed.form26As,
				booksReported: parsed.booksReported,
			});

			logger.info("CA_THREE_WAY_RECON_COMPUTED", {
				event: "CA_THREE_WAY_RECON_COMPUTED",
				user_id: req.user?.id || "ca",
				latency_ms: Date.now() - start,
				status: "success",
			});

			res.json({
				success: true,
				data: report,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendTaxMemoryError(res, error, "CA_THREE_WAY_RECON_FAILED");
		}
	},
);

// Lock & save signed-off 3-Way Recon snapshot into 8-year WORM Working Papers
router.post(
	"/reconciliation/three-way/lock-workpaper",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const parsed = lockReconWorkpaperSchema.parse(req.body);
			const identities = await resolveOwnedCaIdentities({
				id: req.user?.id || "",
				email: req.user?.email,
			});
			const partnerId = identities.partnerIds[0] || req.user?.id || "";
			if (!partnerId) {
				res.status(403).json({
					success: false,
					error_code: "CA_IDENTITY_REQUIRED",
					message: "CA partner identity could not be resolved.",
					retryable: false,
				});
				return;
			}
			const locked = await caCockpitTriageService.lockReconReportToWorkingPapers(
				partnerId,
				req.user?.email || req.user?.id || "CA_PARTNER",
				parsed,
			);
			res.status(201).json({
				success: true,
				data: locked,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendTaxMemoryError(res, error, "CA_RECON_LOCK_FAILED");
		}
	},
);

// =========================================================================
// Wave 6: CA Cockpit Triage, Global Quick Search (⌘K), & Client 360° Prefill
// =========================================================================
router.get(
	"/cockpit-summary/:partnerId",
	...govGuards,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const assessmentYear =
				typeof req.query.assessmentYear === "string"
					? req.query.assessmentYear
					: "2026-27";
			const data = await caCockpitTriageService.getCockpitSummary(
				req.params.partnerId,
				req.user?.id,
				assessmentYear,
			);
			res.json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendGovernanceError(res, error, "CA_COCKPIT_SUMMARY_FAILED");
		}
	},
);

router.get(
	"/quick-search/:partnerId",
	...govGuards,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const q = typeof req.query.q === "string" ? req.query.q : "";
			const data = await caCockpitTriageService.quickSearch(
				req.params.partnerId,
				req.user?.id,
				q,
			);
			res.json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendGovernanceError(res, error, "CA_QUICK_SEARCH_FAILED");
		}
	},
);

router.get(
	"/client-360/:partnerId/:ownerType/:ownerId",
	...govGuards,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const ownerType =
				req.params.ownerType === "company" ? "company" : "individual";
			const assessmentYear =
				typeof req.query.assessmentYear === "string"
					? req.query.assessmentYear
					: "2026-27";
			const data = await caCockpitTriageService.getClient360Prefill(
				req.params.partnerId,
				req.user?.id,
				{
					ownerType,
					ownerId: req.params.ownerId,
					assessmentYear,
				},
			);
			if (!data) {
				res.status(404).json({
					success: false,
					error_code: "CLIENT_NOT_FOUND",
					message: "Client or company entity not found.",
					retryable: false,
				});
				return;
			}
			res.json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendGovernanceError(res, error, "CA_CLIENT_360_FAILED");
		}
	},
);

// =========================================================================
// Wave 6: Form 16 PDF/Text Parser, Domestic CG Matrix, & Old vs New Regime
// =========================================================================
router.post(
	"/tools/form16/parse",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		const start = Date.now();
		try {
			const parsed = form16ParseSchema.parse(req.body);
			let text = parsed.rawText?.trim() || "";
			let ocrFallbackUsed = false;
			let ocrConfidence: "high" | "medium" | "low" | "unknown" = "high";
			if (!text && parsed.pdfBase64) {
				const rawB64 =
					parsed.pdfBase64.startsWith("data:") &&
					parsed.pdfBase64.includes(",")
						? parsed.pdfBase64.slice(parsed.pdfBase64.indexOf(",") + 1)
						: parsed.pdfBase64;
				const buf = Buffer.from(rawB64.trim(), "base64");
				if (parsed.mimeType.startsWith("image/")) {
					const ocr = await unifiedOCRService.extractText(
						buf,
						parsed.mimeType as DocumentMimeType,
						"tax_document",
					);
					if (!ocr.success || !ocr.text) {
						res.status(400).json({
							success: false,
							error_code: "IMAGE_OCR_FAILED",
							message:
								ocr.error ||
								"Could not extract readable text from Form 16 image via Gemini Vision OCR.",
							retryable: false,
						});
						return;
					}
					text = ocr.text;
					ocrFallbackUsed = true;
					ocrConfidence = ocr.confidence;
				} else {
					const extract = await unifiedPDFParser.extractTextSafe(buf, {
						password: parsed.pdfPassword || undefined,
						enableOCRFallback: parsed.enableOcr !== false,
						ocrHint: "tax_document",
					});
					if (!extract.success || !extract.result?.text) {
						res.status(400).json({
							success: false,
							error_code: extract.errorCode || "PDF_EXTRACT_FAILED",
							message:
								extract.error ||
								"Could not extract readable text from Form 16 PDF.",
							retryable: false,
						});
						return;
					}
					text = extract.result.text;
					ocrFallbackUsed = Boolean(extract.ocrFallbackUsed);
					ocrConfidence = extract.ocrConfidence || "high";
				}
			}
			const result = parseForm16Statement(text, parsed.assessmentYear);
			logger.info("CA_FORM16_PARSED", {
				event: "CA_FORM16_PARSED",
				user_id: req.user?.id || "ca",
				ocr_fallback_used: ocrFallbackUsed,
				latency_ms: Date.now() - start,
				status: "success",
			});
			res.json({
				success: true,
				data: { ...result, ocrFallbackUsed, ocrConfidence },
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendTaxMemoryError(res, error, "CA_FORM16_PARSE_FAILED");
		}
	},
);

router.post(
	"/tools/domestic-cg/matrix",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		const start = Date.now();
		try {
			const parsed = domesticCgMatrixSchema.parse(req.body);
			let transactions = parsed.transactions || [];
			let csvWarnings: string[] = [];
			if (parsed.csvText && parsed.csvText.trim().length > 0) {
				const csvOut = parseDomesticBrokerCgCsv(parsed.csvText);
				transactions = [...transactions, ...csvOut.transactions];
				csvWarnings = csvOut.warnings;
			}
			const matrix = computeDomesticCgScheduleMatrix({
				financialYear: parsed.financialYear,
				transactions,
			});
			matrix.warnings = [...csvWarnings, ...matrix.warnings];
			logger.info("CA_DOMESTIC_CG_MATRIX_COMPUTED", {
				event: "CA_DOMESTIC_CG_MATRIX_COMPUTED",
				user_id: req.user?.id || "ca",
				latency_ms: Date.now() - start,
				status: "success",
			});
			res.json({
				success: true,
				data: matrix,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendTaxMemoryError(res, error, "CA_DOMESTIC_CG_MATRIX_FAILED");
		}
	},
);

router.post(
	"/tools/regime-comparison",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		const start = Date.now();
		try {
			const parsed = regimeComparisonSchema.parse(req.body);
			const result = compareOldVsNewTaxRegime(parsed);
			logger.info("AI_ADVICE_GENERATED", {
				event: "AI_ADVICE_GENERATED",
				user_id: req.user?.id || "ca",
				input_context: {
					assessmentYear: parsed.assessmentYear,
					taxpayerCategory: parsed.taxpayerCategory,
					residentialStatus: parsed.residentialStatus,
				},
				output_summary: `Regime comparison recommended ${result.recommendedRegime} (diff ₹${result.taxSavingsInr})`,
				model_version: result.model_version,
				latency_ms: Date.now() - start,
				timestamp: result.timestamp,
				status: "success",
			});
			res.json({
				success: true,
				data: result,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendTaxMemoryError(res, error, "CA_REGIME_COMPARISON_FAILED");
		}
	},
);

// =========================================================================
// Wave 7: FASP-AI Powered CA Co-Pilot Suite (7A + 7B + 7C)
// =========================================================================
router.post(
	"/ai/scrutiny-shield",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const parsed = scrutinyShieldInputSchema.parse(req.body);
			const identities = await resolveOwnedCaIdentities({
				id: req.user?.id || "",
				email: req.user?.email,
			});
			const partnerId = identities.partnerIds[0] || req.user?.id || "";
			const data = await caAiCopilotService.evaluateScrutinyShield(
				partnerId,
				req.user?.id || partnerId,
				parsed,
			);
			res.json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendTaxMemoryError(res, error, "CA_SCRUTINY_SHIELD_FAILED");
		}
	},
);

router.post(
	"/ai/document-extract",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const parsed = smartDocumentExtractSchema.parse(req.body);
			const identities = await resolveOwnedCaIdentities({
				id: req.user?.id || "",
				email: req.user?.email,
			});
			const partnerId = identities.partnerIds[0] || req.user?.id || "";
			const out = await caAiCopilotService.extractSmartTaxDocument(
				partnerId,
				req.user?.id || partnerId,
				parsed,
			);
			if (!out.ok) {
				res.status(out.status).json({
					success: false,
					error_code: out.error_code,
					message: out.message,
					retryable: false,
				});
				return;
			}
			res.json({
				success: true,
				data: out.data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendTaxMemoryError(res, error, "CA_SMART_DOC_EXTRACT_FAILED");
		}
	},
);

router.post(
	"/ai/notices/grounded-rebuttal",
	requireAuth,
	injectRoleInfo,
	requirePartnerPortal,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const parsed = groundedNoticeRebuttalSchema.parse(req.body);
			const identities = await resolveOwnedCaIdentities({
				id: req.user?.id || "",
				email: req.user?.email,
			});
			const partnerId = identities.partnerIds[0] || req.user?.id || "";
			const data = await caAiCopilotService.draftGroundedNoticeRebuttal(
				partnerId,
				req.user?.id || partnerId,
				parsed,
			);
			res.json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendTaxMemoryError(res, error, "CA_GROUNDED_REBUTTAL_FAILED");
		}
	},
);

router.post(
	"/ai/copilot/:partnerId",
	...govGuards,
	async (req: AuthRequest, res: Response): Promise<void> => {
		try {
			const parsed = caCopilotQuerySchema.parse(req.body);
			const data = await caAiCopilotService.askClient360Copilot(
				req.params.partnerId,
				req.user?.id || req.params.partnerId,
				parsed,
			);
			res.json({
				success: true,
				data,
				meta: { timestamp: new Date().toISOString(), version: "1.0" },
			});
		} catch (error) {
			sendGovernanceError(res, error, "CA_COPILOT_QUERY_FAILED");
		}
	},
);

export default router;
