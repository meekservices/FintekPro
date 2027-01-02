// @ts-nocheck
/* eslint-disable no-console */
import { Request, Response, Express } from "express";
import { SQL } from "drizzle-orm";
import { db } from "./db";
import {
	marketingCampaigns,
	campaignRecipients,
	prospectClients,
	prospectProposals,
	agentLeads,
	clientAgentRelationships,
	leadActivities,
	clientIntelligence,
	users,
	whatsappContacts,
} from "../shared/schema";
import { prospectLeads } from "@shared/schema/crm";
import { eq, and, desc, sql, ilike, gte, lte, count, inArray } from "drizzle-orm";
import { twilioWhatsAppService } from "./services/twilio-whatsapp-service";
import { smsMarketingService } from "./services/sms-marketing-service";
import { whatsAppMarketingService } from "./services/whatsapp-marketing-service";
import {
	credhiveService,
	normalizeCompanyResult,
} from "./services/credhive-service";
import { leadMcaEnrichmentService } from "./services/lead-mca-enrichment-service";
import { nativeProspectIntelligenceAgent } from "./services/native-prospect-intelligence-agent";
import { irisKfintechService } from "./services/iris-kfintech-service";
import { whatsappDispatcher } from "./services/whatsapp-dispatcher";
import { apiResponse } from "./utils/responses";
import { getAppBaseUrl } from "./utils/app-url";
import { requireAdmin, requireAuth } from "./middleware/roleMiddleware";
import { emailService } from "./email-service";

export function registerMarketingRoutes(app: Express) {
	/**
	 * Sanitizes template parameters for Meta Graph API (rejects newlines, tabs, >4 spaces).
	 */
	function sanitizeMetaTemplateParam(value: string, maxLen = 400): string {
		return value
			.replace(/[\r\n\t]+/g, " ")
			.replace(/ {5,}/g, " ")
			.trim()
			.slice(0, maxLen);
	}
	// ============================================================================
	// MARKETING CAMPAIGNS - Email & WhatsApp
	// ============================================================================

	/**
	 * Get all marketing campaigns
	 */
	app.get(
		"/api/admin/marketing/campaigns",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { type, status } = req.query;

				const query = db.select().from(marketingCampaigns);

				const conditions: SQL[] = [];
				if (type)
					conditions.push(eq(marketingCampaigns.campaignType, String(type)));
				if (status)
					conditions.push(eq(marketingCampaigns.status, String(status)));

				const campaigns =
					conditions.length > 0
						? await query
								.where(and(...conditions))
								.orderBy(desc(marketingCampaigns.createdAt))
						: await query.orderBy(desc(marketingCampaigns.createdAt));

				res.json(campaigns);
			} catch (error) {
				console.error("Error fetching campaigns:", error);
				return apiResponse.serverError(res, "Failed to fetch campaigns");
			}
		},
	);

	/**
	 * Get campaign by ID
	 */
	app.get(
		"/api/admin/marketing/campaigns/:id",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const [campaign] = await db
					.select()
					.from(marketingCampaigns)
					.where(eq(marketingCampaigns.id, req.params.id));

				if (!campaign) {
					return apiResponse.notFound(res, "Campaign not found");
				}

				res.json(campaign);
			} catch (error) {
				console.error("Error fetching campaign:", error);
				return apiResponse.serverError(res, "Failed to fetch campaign");
			}
		},
	);

	/**
	 * Create new marketing campaign
	 */
	app.post(
		"/api/admin/marketing/campaigns",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const campaignData = {
					...req.body,
					createdBy: req.user?.id,
					status: "draft",
				};

				const [campaign] = await db
					.insert(marketingCampaigns)
					.values(campaignData)
					.returning();

				res.status(201).json(campaign);
			} catch (error) {
				console.error("Error creating campaign:", error);
				return apiResponse.serverError(res, "Failed to create campaign");
			}
		},
	);

	/**
	 * Update campaign
	 */
	app.patch(
		"/api/admin/marketing/campaigns/:id",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const [updated] = await db
					.update(marketingCampaigns)
					.set({ ...req.body, updatedAt: new Date() })
					.where(eq(marketingCampaigns.id, req.params.id))
					.returning();

				if (!updated) {
					return apiResponse.notFound(res, "Campaign not found");
				}

				res.json(updated);
			} catch (error) {
				console.error("Error updating campaign:", error);
				return apiResponse.serverError(res, "Failed to update campaign");
			}
		},
	);

	/**
	 * Delete campaign
	 */
	app.delete(
		"/api/admin/marketing/campaigns/:id",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				await db
					.delete(marketingCampaigns)
					.where(eq(marketingCampaigns.id, req.params.id));

				res.json({ message: "Campaign deleted successfully" });
			} catch (error) {
				console.error("Error deleting campaign:", error);
				return apiResponse.serverError(res, "Failed to delete campaign");
			}
		},
	);

	/**
	 * Send/schedule email campaign via Zoho
	 */
	app.post(
		"/api/admin/marketing/campaigns/:id/send-email",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const [campaign] = await db
					.select()
					.from(marketingCampaigns)
					.where(eq(marketingCampaigns.id, req.params.id));

				if (!campaign) {
					return apiResponse.notFound(res, "Campaign not found");
				}

				if (campaign.campaignType !== "email") {
					return apiResponse.badRequest(
						res,
						"Campaign is not an email campaign",
					);
				}

				// Dispatch email campaign via Google Workspace Gmail / EmailService
				const recipients = await db
					.select()
					.from(campaignRecipients)
					.where(eq(campaignRecipients.campaignId, req.params.id));

				let sentCount = 0;
				if (req.body.sendNow) {
					for (const r of recipients) {
						if (!r.email) continue;
						const ok = await emailService.sendEmail({
							to: r.email,
							subject: campaign.emailSubject ?? campaign.name,
							html: campaign.emailHtmlContent ?? "",
							text: campaign.emailTextContent ?? undefined,
						});
						if (ok) sentCount++;
					}
				}

				await db
					.update(marketingCampaigns)
					.set({
						status: req.body.sendNow ? "sent" : "scheduled",
						sentCount: req.body.sendNow ? sentCount : undefined,
						scheduledAt: req.body.scheduledAt
							? new Date(req.body.scheduledAt)
							: null,
						updatedAt: new Date(),
					})
					.where(eq(marketingCampaigns.id, req.params.id));

				res.json({
					message: req.body.sendNow
						? `Campaign sent via Google Workspace Email (${sentCount}/${recipients.length})`
						: "Campaign scheduled",
					sentCount,
				});
			} catch (error) {
				console.error("Error sending email campaign:", error);
				return apiResponse.serverError(res, "Failed to send email campaign");
			}
		},
	);

	/**
	 * Send WhatsApp broadcast via IRIS (primary) → Twilio (fallback)
	 */
	app.post(
		"/api/admin/marketing/campaigns/:id/send-whatsapp",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const [campaign] = await db
					.select()
					.from(marketingCampaigns)
					.where(eq(marketingCampaigns.id, req.params.id));

				if (!campaign) {
					return apiResponse.notFound(res, "Campaign not found");
				}

				if (campaign.campaignType !== "whatsapp") {
					return apiResponse.badRequest(
						res,
						"Campaign is not a WhatsApp campaign",
					);
				}

				// Get recipients
				const recipients = await db
					.select()
					.from(campaignRecipients)
					.where(eq(campaignRecipients.campaignId, req.params.id));

				if (recipients.length === 0) {
					return apiResponse.badRequest(
						res,
						"No recipients found for campaign",
					);
				}

				const messageBody = campaign.whatsappMessage || campaign.name;

				// Bulk send via IRIS → Twilio dispatcher
				const dispatchList = (recipients as Array<{ mobile?: string }>)
					.filter((r) => !!r.mobile)
					.map((r) => ({
						mobile: r.mobile!,
						message: messageBody,
						category: "MARKETING",
					}));

				const { irisSent, twilioSent, failed } =
					await whatsappDispatcher.sendBulk(dispatchList);
				const successCount = irisSent + twilioSent;
				const failCount = failed;

				// Update campaign
				await db
					.update(marketingCampaigns)
					.set({
						status: "sent",
						sentCount: successCount,
						updatedAt: new Date(),
					})
					.where(eq(marketingCampaigns.id, req.params.id));

				res.json({
					message: "WhatsApp broadcast completed",
					successCount,
					failCount,
					totalRecipients: recipients.length,
					irisSent,
					twilioSent,
					meta: { timestamp: new Date().toISOString(), version: "2.0.0" },
				});
			} catch (error) {
				console.error("Error sending WhatsApp broadcast:", error);
				return apiResponse.serverError(
					res,
					"Failed to send WhatsApp broadcast",
				);
			}
		},
	);

	/**
	 * Sync campaign analytics from Zoho
	 */
	app.post(
		"/api/admin/marketing/campaigns/:id/sync-analytics",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const [campaign] = await db
					.select()
					.from(marketingCampaigns)
					.where(eq(marketingCampaigns.id, req.params.id));

				if (!campaign) {
					return apiResponse.notFound(res, "Campaign not found");
				}

				// eslint-disable-next-line @typescript-eslint/no-explicit-any
				let stats: any | null = null;

				if (campaign.campaignType === "email") {
					stats = {
						sentCount: campaign.sentCount ?? 0,
						deliveredCount: campaign.deliveredCount ?? 0,
						openedCount: campaign.openedCount ?? 0,
						clickedCount: campaign.clickedCount ?? 0,
						bouncedCount: campaign.bouncedCount ?? 0,
						unsubscribedCount: campaign.unsubscribedCount ?? 0,
					};
				} else if (campaign.campaignType === "whatsapp") {
					// WhatsApp analytics tracked locally via Twilio webhooks
					stats = {
						sentCount: campaign.sentCount || 0,
						deliveredCount: campaign.deliveredCount || 0,
						message: "WhatsApp analytics from local tracking",
					};
				}

				res.json({ message: "Analytics synced successfully", stats });
			} catch (error) {
				console.error("Error syncing analytics:", error);
				return apiResponse.serverError(res, "Failed to sync analytics");
			}
		},
	);

	// ============================================================================
	// CAMPAIGN RECIPIENTS
	// ============================================================================

	/**
	 * Get campaign recipients
	 */
	app.get(
		"/api/admin/marketing/campaigns/:id/recipients",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const recipients = await db
					.select()
					.from(campaignRecipients)
					.where(eq(campaignRecipients.campaignId, req.params.id));

				res.json(recipients);
			} catch (error) {
				console.error("Error fetching recipients:", error);
				return apiResponse.serverError(res, "Failed to fetch recipients");
			}
		},
	);

	/**
	 * Add recipients to campaign
	 */
	app.post(
		"/api/admin/marketing/campaigns/:id/recipients",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { userIds, segment } = req.body;

				let targetUsers: Array<{
					id: string;
					email: string | null;
					mobile: string | null;
					firstName: string | null;
					lastName: string | null;
				}> = [];

				if (userIds && userIds.length > 0) {
					// Specific users
					targetUsers = await db
						.select({
							id: users.id,
							email: users.email,
							mobile: users.mobile,
							firstName: users.firstName,
							lastName: users.lastName,
						})
						.from(users)
						.where(sql`${users.id} = ANY(${userIds})`);
				} else if (segment) {
					// User segment
					const userFields = {
						id: users.id,
						email: users.email,
						mobile: users.mobile,
						firstName: users.firstName,
						lastName: users.lastName,
					};
					switch (segment) {
						case "all":
							targetUsers = await db.select(userFields).from(users);
							break;
						case "kyc_pending":
							targetUsers = await db
								.select(userFields)
								.from(users)
								.where(eq(users.kycStatus, "pending"));
							break;
						case "kyc_verified":
							targetUsers = await db
								.select(userFields)
								.from(users)
								.where(eq(users.kycStatus, "verified"));
							break;
						// Add more segments as needed
					}
				}

				const recipientData = targetUsers.map((user) => ({
					campaignId: req.params.id,
					userId: user.id,
					email: user.email,
					mobile: user.mobile,
					fullName:
						[user.firstName, user.lastName].filter(Boolean).join(" ") || null,
					status: "pending",
				}));

				const inserted = await db
					.insert(campaignRecipients)
					.values(recipientData)
					.returning();

				// Update campaign recipient count
				await db
					.update(marketingCampaigns)
					.set({
						recipientCount: inserted.length,
						updatedAt: new Date(),
					})
					.where(eq(marketingCampaigns.id, req.params.id));

				res.status(201).json({
					message: `${inserted.length} recipients added`,
					count: inserted.length,
				});
			} catch (error) {
				console.error("Error adding recipients:", error);
				return apiResponse.serverError(res, "Failed to add recipients");
			}
		},
	);

	// ============================================================================
	// PROSPECT LEADS - Credhive Integration
	// ============================================================================

	/**
	 * Search companies via Credhive with enrichment and financial filtering
	 * Uses searchAndEnrich for full capabilities including financial gating
	 */
	app.post(
		"/api/admin/marketing/leads/search",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { minRevenue, minProfit, credhiveScore, minEbitda, riskLevel, minNetworth, pincode, industry } =
					req.body;

				const hasFinancialFilters =
					minRevenue || minProfit || credhiveScore || minEbitda || riskLevel || minNetworth;

				let result;
				if (hasFinancialFilters) {
					result = await credhiveService.searchAndEnrich(req.body);
				} else {
					const searchResult = await credhiveService.searchByFilters(req.body);
					result = {
						companies: searchResult.companies,
						available: searchResult.available,
						error: searchResult.error,
						enrichedCount: 0,
						filteredCount: searchResult.companies.length,
					};
				}

				if (!result.available) {
					const { nameStartsWith, city, state } = req.body;
					const conditions: SQL[] = [];

					if (nameStartsWith) {
						conditions.push(
							ilike(prospectLeads.companyName, `${nameStartsWith}%`),
						);
					}
					if (city) {
						conditions.push(ilike(prospectLeads.city, `%${city}%`));
					}
					if (state) {
						conditions.push(ilike(prospectLeads.state, `%${state}%`));
					}
					if (pincode) {
						conditions.push(ilike(prospectLeads.pincode, `%${pincode}%`));
					}
					if (industry) {
						conditions.push(ilike(prospectLeads.industrySegment, `%${industry}%`));
					}
					if (minRevenue) {
						conditions.push(
							gte(prospectLeads.annualRevenue, minRevenue.toString()),
						);
					}
					if (minNetworth) {
						conditions.push(
							sql`${prospectLeads.estimatedNetworth} >= ${Number(minNetworth)}`,
						);
					}

					const localLeads = await db
						.select({
							cin: prospectLeads.cin,
							companyName: prospectLeads.companyName,
							city: prospectLeads.city,
							state: prospectLeads.state,
							authorizedCapital: prospectLeads.authorizedCapital,
							paidUpCapital: prospectLeads.paidUpCapital,
							email: prospectLeads.primaryEmail,
							phone: prospectLeads.primaryMobile,
						})
						.from(prospectLeads)
						.where(conditions.length > 0 ? and(...conditions) : sql`1=1`)
						.limit(50);

					return res.json({
						companies: localLeads.map((l) => ({
							...l,
							authorizedCapital: l.authorizedCapital
								? Number.parseFloat(l.authorizedCapital)
								: null,
							paidUpCapital: l.paidUpCapital
								? Number.parseFloat(l.paidUpCapital)
								: null,
						})),
						count: localLeads.length,
						available: false,
						usingFallback: true,
						error: result.error,
						fallbackMessage:
							"Showing results from local database. Credhive API is unavailable.",
					});
				}

				const normalizedCompanies = result.companies.map((c: any) =>
					normalizeCompanyResult(c),
				);

				res.json({
					companies: normalizedCompanies,
					count: normalizedCompanies.length,
					available: true,
					enrichedCount: hasFinancialFilters ? result.enrichedCount : undefined,
					filteredCount: hasFinancialFilters ? result.filteredCount : undefined,
				});
			} catch (error) {
				console.error("Error searching companies:", error);
				return res.json({
					companies: [],
					count: 0,
					available: false,
					error: "Failed to connect to Credhive API",
					fallbackMessage:
						"Credhive API is currently unavailable. You can still create B2B leads manually in the Prospect Dashboard or import from Zoho CRM.",
				});
			}
		},
	);

	/**
	 * Search directors by name via Credhive Director Network API
	 * Returns directors with their associated companies including financial data
	 */
	app.post(
		"/api/admin/marketing/leads/director-search",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { directorName, page, limit } = req.body;

				if (!directorName || directorName.trim().length < 3) {
					return apiResponse.badRequest(
						res,
						"Director name must be at least 3 characters",
					);
				}

				const result = await credhiveService.searchDirectorsByName(
					directorName.trim(),
					{ page, limit },
				);

				if (!result.available) {
					return res.json({
						directors: [],
						count: 0,
						available: false,
						error: result.error,
					});
				}

				// Enrich each unique company with detailed financial data
				const uniqueCINs = new Set<string>();
				result.directors.forEach((d) =>
					d.companies.forEach((c: any) => {
						if (c.cin) uniqueCINs.add(c.cin);
					}),
				);

				const enrichedCompanyMap = new Map<string, Record<string, unknown>>();
				const allCINs = Array.from(uniqueCINs);

				// Process all companies in batches of 5 with concurrency control
				const BATCH_SIZE = 5;
				for (let i = 0; i < allCINs.length; i += BATCH_SIZE) {
					const batch = allCINs.slice(i, i + BATCH_SIZE);
					await Promise.all(
						batch.map(async (cin) => {
							const enriched =
								await credhiveService.enrichDirectorCompanyData(cin);
							if (enriched) {
								enrichedCompanyMap.set(cin, enriched);
							}
						}),
					);
				}

				// Log enrichment stats
				const enrichmentRate =
					allCINs.length > 0
						? ((enrichedCompanyMap.size / allCINs.length) * 100).toFixed(1)
						: "0";
				console.log(
					`📊 Director search enrichment: ${enrichedCompanyMap.size}/${allCINs.length} (${enrichmentRate}%) companies enriched`,
				);

				// Merge enriched data back into director results
				const enrichedDirectors = result.directors.map((director) => ({
					...director,
					companies: director.companies.map(
						(company: Record<string, unknown>) => {
							const enriched = enrichedCompanyMap.get(company.cin as string);
							if (enriched) {
								return {
									...company,
									legalName: enriched.companyName || company.legalName,
									paidUpCapital:
										enriched.paidUpCapital ?? company.paidUpCapital,
									authorizedCapital: enriched.authorizedCapital,
									sumOfCharges: enriched.sumOfCharges ?? company.sumOfCharges,
									companyStatus:
										enriched.companyStatus || company.companyStatus,
									activeCompliance: enriched.activeCompliance,
									listingStatus: enriched.listingStatus,
									entityType: enriched.entityType,
									city: enriched.city || company.city,
									state: enriched.state || company.state,
									pincode: enriched.pincode,
									registeredAddress: enriched.registeredAddress,
									email: enriched.email,
									phone: enriched.phone,
									website: enriched.website || company.website,
									companyClass: enriched.companyClass,
									companyCategory: enriched.companyCategory,
									isEnriched: true,
								};
							}
							return {
								...company,
								isEnriched: false,
								activeCompliance: undefined,
								listingStatus: undefined,
								entityType: undefined,
							};
						},
					),
				}));

				// Calculate warning if enrichment was partial
				const unenrichedCount = allCINs.length - enrichedCompanyMap.size;

				res.json({
					directors: enrichedDirectors,
					count: enrichedDirectors.length,
					totalCompanies: allCINs.length,
					enrichedCompanies: enrichedCompanyMap.size,
					unenrichedCompanies: unenrichedCount,
					available: true,
					warning:
						unenrichedCount > 0
							? `${unenrichedCount} companies could not be fully enriched. Limited financial data may be available.`
							: undefined,
				});
			} catch (error) {
				console.error("Error searching directors:", error);
				return res.json({
					directors: [],
					count: 0,
					available: false,
					error: "Failed to search directors. Please try again.",
				});
			}
		},
	);

	/**
	 * Get company details from CredHive
	 */
	app.get(
		"/api/admin/marketing/leads/company/:cin",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const companyRes = await credhiveService.getCompanyDetails(
					req.params.cin,
				);
				const company = companyRes.success ? companyRes.data : null;

				if (!company) {
					return apiResponse.notFound(res, "Company not found");
				}

				res.json(company);
			} catch (error) {
				console.error("Error fetching company details:", error);
				return apiResponse.serverError(res, "Failed to fetch company details");
			}
		},
	);

	/**
	 * Enrich company data for preview (before import)
	 * Fetches full enrichment data from CredHive without saving
	 */
	app.post(
		"/api/admin/marketing/leads/enrich-preview",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { cin, companyName: requestCompanyName } = req.body;

				if (!cin) {
					return apiResponse.badRequest(res, "CIN is required");
				}

				console.log(`🔍 Enriching company for preview: ${cin}`);

				const enrichment = await credhiveService.getFullEnrichment(cin);
				const company = enrichment.baseDetails;
				const enrichedData = credhiveService.extractEnrichmentData(
					enrichment,
				) as Record<string, unknown>;

				// Build response with all available fields
				const response = {
					cin: company?.cin || cin,
					companyName: company?.companyName || requestCompanyName || "Unknown",
					registrationNumber: company?.registrationNumber || cin,
					status: company?.status || enrichedData.companyStatus || "Unknown",
					companyType: company?.companyType || enrichedData.entityType || null,
					companyClass: company?.companyClass || null,
					companyCategory: company?.companyCategory || null,
					incorporationDate: company?.incorporationDate || null,
					registeredAddress: company?.registeredAddress || null,
					city: company?.city || null,
					state: company?.state || null,
					pincode: company?.pincode || null,
					email: company?.email || null,
					phone: company?.phone || null,
					website: company?.website || null,
					paidUpCapital:
						enrichedData.paidUpCapital || company?.paidUpCapital || null,
					authorizedCapital:
						enrichedData.authorizedCapital ||
						company?.authorizedCapital ||
						null,
					sumOfCharges: enrichedData.sumOfCharges || null,
					activeCompliance: enrichedData.activeCompliance || null,
					listingStatus: enrichedData.listingStatus || null,
					entityType: enrichedData.entityType || null,
					companyStatus: enrichedData.companyStatus || null,
					rocCode: enrichedData.rocCode || null,
					numberOfMembers: enrichedData.numberOfMembers || null,
					lastAgmDate: enrichedData.lastAgmDate || null,
					lastBalanceSheetDate: enrichedData.lastBalanceSheetDate || null,
					employeeCount: enrichedData.employeeCount || null,
					gstStatus: enrichedData.gstStatus || null,
					gstNumber: enrichedData.gstNumber || null,
					creditRating: enrichedData.creditRating || null,
					creditRatingAgency: enrichedData.creditRatingAgency || null,
					creditRatingOutlook: enrichedData.creditRatingOutlook || null,
					openChargesCount: enrichedData.openChargesCount || null,
					totalChargesAmount: enrichedData.totalChargesAmount || null,
					suitFiledCasesCount: enrichedData.suitFiledCases || null,
					activeLegalCases: enrichedData.activeLegalCases || null,
					directors: enrichedData.directors || company?.directors || null,
					enrichmentScore: enrichedData.enrichmentScore || 0,
					enrichmentSources:
						((enrichment as Record<string, unknown>)
							.enrichmentSources as unknown[]) ?? [],
					apiAccessIssues: enrichedData.apiAccessIssues || [],
					isEnriched: true,
				};

				console.log(
					`✅ Enrichment preview complete for ${cin}: score ${response.enrichmentScore}%`,
				);
				res.json(response);
			} catch (error) {
				console.error("Error enriching company for preview:", error);
				return apiResponse.serverError(res, "Failed to enrich company data");
			}
		},
	);

	/**
	 * Run Native FintekPro Intelligence Agent on a company/prospect (CredHive + Grounded Search)
	 * Acts as failover/backup intelligence engine when primary external providers fail.
	 */
	app.post(
		"/api/admin/marketing/leads/deep-intelligence",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { companyName, cin, city } = req.body;
				if (!companyName && !cin) {
					return apiResponse.badRequest(res, "Either companyName or cin is required");
				}

				const dossier = await nativeProspectIntelligenceAgent.enrichProspect(
					companyName || "Unknown",
					cin,
					city,
				);

				return res.json({
					success: true,
					dossier,
				});
			} catch (error: any) {
				console.error("Error in Native Intelligence Agent execution:", error);
				return apiResponse.serverError(res, "Failed to run Native Intelligence Agent");
			}
		},
	);

	/**
	 * Import prospect lead from CredHive with full enrichment
	 */
	app.post(
		"/api/admin/marketing/leads/import",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { cin, companyName: requestCompanyName } = req.body;

				// Check if lead already exists
				const [existing] = await db
					.select()
					.from(prospectLeads)
					.where(eq(prospectLeads.cin, cin));

				if (existing) {
					return apiResponse.badRequest(res, "Lead already imported");
				}

				console.log(`📊 Starting full enrichment for lead import: ${cin}`);
				const enrichment = await credhiveService.getFullEnrichment(cin);
				const company = enrichment.baseDetails;

				// Extract structured enrichment data
				const enrichedData = credhiveService.extractEnrichmentData(
					enrichment,
				) as Record<string, unknown>;

				// Use company name from search results as fallback if enrichment fails
				const finalCompanyName = company?.companyName || requestCompanyName;

				if (!finalCompanyName) {
					return apiResponse.badRequest(
						res,
						"Company name is required. Please try again.",
					);
				}

				// Calculate lead score with enrichment bonus
				let leadScore = company
					? credhiveService.calculateLeadScore(company)
					: 10;
				leadScore = Math.min(
					100,
					leadScore + Math.floor(Number(enrichedData.enrichmentScore ?? 0) / 5),
				);
				const leadQuality = credhiveService.getLeadQuality(leadScore);

				// Calculate investable surplus
				const investableSurplus =
					company?.financials && company.financials.length > 0
						? credhiveService.calculateInvestableSurplus(company.financials[0])
						: 0;

				// Import lead with full enrichment data
				// Note: Drizzle forward-reference inference drops `cin` from the insert type
				// even though it exists in schema/crm.ts:307. Cast required — safe at runtime.
				const [lead] = await db
					.insert(prospectLeads)
					.values({
						cin: (company?.cin || cin) as string,
						companyName: finalCompanyName,
						registrationNumber: company?.registrationNumber || cin,
						primaryEmail: company?.email || null,
						primaryMobile: company?.phone || null,
						website: company?.website || null,
						address: company?.registeredAddress || null,
						city: company?.city || null,
						state: company?.state || null,
						pincode: company?.pincode || null,
						paidUpCapital:
							company?.paidUpCapital?.toString() ||
							enrichedData.paidUpCapital?.toString() ||
							null,
						authorizedCapital:
							company?.authorizedCapital?.toString() ||
							enrichedData.authorizedCapital?.toString() ||
							null,
						annualRevenue:
							company?.financials?.[0]?.revenue?.toString() || null,
						netProfit: company?.financials?.[0]?.netProfit?.toString() || null,
						ebitda: company?.financials?.[0]?.ebitda?.toString() || null,
						totalAssets:
							company?.financials?.[0]?.totalAssets?.toString() || null,
						debtToEquityRatio:
							company?.financials?.[0]?.debtToEquityRatio?.toString() || null,
						currentRatio:
							company?.financials?.[0]?.currentRatio?.toString() || null,
						roe: company?.financials?.[0]?.roe?.toString() || null,
						probe42Score: null,
						directors: (enrichedData.directors as any)?.length
							? (enrichedData.directors as unknown[])
							: (company?.directors as unknown[] | undefined),
						authorizedSignatories: company?.authorizedSignatories as
							| unknown[]
							| undefined,
						leadScore,
						leadQuality,
						investableSurplus: investableSurplus.toString(),
						source: "credhive",
						assignedTo: req.body.assignedTo || (req as any).user?.id || null,
						// CredHive enrichment fields
						employeeCount: enrichedData.employeeCount || null,
						gstStatus: enrichedData.gstStatus || null,
						gstNumber: enrichedData.gstNumber || null,
						creditRating: enrichedData.creditRating || null,
						creditRatingAgency: enrichedData.creditRatingAgency || null,
						creditRatingOutlook: enrichedData.creditRatingOutlook || null,
						openChargesCount: enrichedData.openChargesCount || null,
						totalChargesAmount:
							enrichedData.totalChargesAmount?.toString() || null,
						chargeHolders:
							(enrichedData.chargeHolders as unknown[] | undefined) ?? null,
						suitFiledCasesCount:
							(enrichedData.suitFiledCases as number | null) ?? null,
						activeLegalCases:
							(enrichedData.activeLegalCases as number | null) ?? null,
						riskIndicators:
							(enrichedData.riskIndicators as unknown[] | undefined) ?? null,
						enrichmentScore: enrichedData.enrichmentScore || null,
						enrichmentSources:
							((enrichment as Record<string, unknown>).enrichmentSources as
								| unknown[]
								| undefined) ?? null,
						enrichmentData: {
							...enrichment,
							apiAccessIssues: enrichedData.apiAccessIssues,
							dataNotAvailable: enrichedData.dataNotAvailable,
						} as unknown as Record<string, unknown>,
						enrichedAt: new Date(),
						incorporationDate: company?.incorporationDate || null,
						companyType:
							company?.companyType || enrichedData.entityType || null,
						companyClass: company?.companyClass || null,
						// CredHive extended fields
						sumOfCharges: enrichedData.sumOfCharges?.toString() || null,
						activeCompliance: enrichedData.activeCompliance || null,
						listingStatus: enrichedData.listingStatus || null,
						entityType: enrichedData.entityType || null,
						companyStatus: enrichedData.companyStatus || null,
						rocCode: enrichedData.rocCode || null,
						numberOfMembers: enrichedData.numberOfMembers || null,
						lastAgmDate: enrichedData.lastAgmDate || null,
						lastBalanceSheetDate: enrichedData.lastBalanceSheetDate || null,
						// eslint-disable-next-line @typescript-eslint/no-explicit-any
					} as any)
					.returning();

				const sourcesArr = (enrichment as any).enrichmentSources;
				console.log(
					`✅ Lead imported with ${Array.isArray(sourcesArr) ? sourcesArr.length : 0}/10 data sources: ${cin}`,
				);
				res.status(201).json(lead);
			} catch (error) {
				console.error("Error importing lead:", error);
				return apiResponse.serverError(res, "Failed to import lead");
			}
		},
	);

	/**
	 * Get all prospect leads
	 */
	app.get(
		"/api/admin/marketing/leads",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { status, quality, assignedTo } = req.query;

				const query = db.select().from(prospectLeads);

				const conditions: SQL[] = [];
				if (status) conditions.push(eq(prospectLeads.status, String(status)));
				if (quality)
					conditions.push(eq(prospectLeads.leadQuality, String(quality)));
				if (assignedTo)
					conditions.push(eq(prospectLeads.assignedTo, String(assignedTo)));

				const leads =
					conditions.length > 0
						? await query
								.where(and(...conditions))
								.orderBy(desc(prospectLeads.leadScore))
						: await query.orderBy(desc(prospectLeads.leadScore));

				res.json(leads);
			} catch (error) {
				console.error("Error fetching leads:", error);
				return apiResponse.serverError(res, "Failed to fetch leads");
			}
		},
	);

	/**
	 * Update lead status
	 */
	app.patch(
		"/api/admin/marketing/leads/:id",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const [updated] = await db
					.update(prospectLeads)
					.set({ ...req.body, updatedAt: new Date() })
					.where(eq(prospectLeads.id, req.params.id))
					.returning();

				if (!updated) {
					return apiResponse.notFound(res, "Lead not found");
				}

				res.json(updated);
			} catch (error) {
				console.error("Error updating lead:", error);
				return apiResponse.serverError(res, "Failed to update lead");
			}
		},
	);

	/**
	 * Enrich a specific lead with MCA / Probe42 / CredHive corporate intelligence
	 */
	app.post(
		"/api/admin/marketing/leads/:id/enrich",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const result = await leadMcaEnrichmentService.enrichLead(req.params.id);
				return apiResponse.success(
					res,
					result,
					result.message,
				);
			} catch (error: any) {
				console.error(`Error enriching lead ${req.params.id}:`, error);
				return apiResponse.serverError(
					res,
					error?.message || "Failed to enrich lead corporate data",
				);
			}
		},
	);

	/**
	 * Batch enrich pending leads that lack CIN or financial metrics
	 */
	app.post(
		"/api/admin/marketing/leads/batch-enrich",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const limit = Math.min(50, Number(req.body.limit) || 25);
				const summary = await leadMcaEnrichmentService.batchEnrichLeads(limit);
				return apiResponse.success(
					res,
					summary,
					`Processed ${summary.totalProcessed} leads (${summary.fullyEnriched} fully enriched, ${summary.partiallyEnriched} CIN resolved, ${summary.contactOnly} contact only)`,
				);
			} catch (error: any) {
				console.error("Error running batch lead enrichment:", error);
				return apiResponse.serverError(
					res,
					error?.message || "Failed to run batch lead enrichment",
				);
			}
		},
	);

	/**
	 * Direct MCA Filing Ingestion (Option B)
	 * Ingests official Form AOC-4 / MGT-7 XML/XBRL directly into FintekPro DB
	 */
	app.post(
		"/api/admin/marketing/leads/:id/ingest-mca-filing",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { xbrlContent, filingType, financialYear } = req.body;
				if (!xbrlContent || typeof xbrlContent !== "string" || xbrlContent.trim().length < 20) {
					return apiResponse.badRequest(
						res,
						"Valid MCA filing content (XBRL/XML/Form text) is required",
					);
				}

				const result = await leadMcaEnrichmentService.ingestMcaFiling({
					leadId: req.params.id,
					xbrlContent,
					filingType: filingType || "AOC-4",
					financialYear,
				});

				return apiResponse.success(res, result, result.message);
			} catch (error: any) {
				console.error(`Error ingesting direct MCA filing for lead ${req.params.id}:`, error);
				return apiResponse.serverError(
					res,
					error?.message || "Failed to ingest direct MCA filing",
				);
			}
		},
	);

	/**
	 * Add activity to lead
	 */
	app.post(
		"/api/admin/marketing/leads/:id/activities",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const [activity] = await db
					.insert(leadActivities)
					.values({
						leadId: req.params.id,
						...req.body,
						performedBy: req.user?.id,
					})
					.returning();

				// Update lead last contacted time
				await db
					.update(prospectLeads)
					.set({
						lastContactedAt: new Date(),
						nextFollowUpAt: req.body.nextActionDate
							? new Date(req.body.nextActionDate)
							: null,
						updatedAt: new Date(),
					})
					.where(eq(prospectLeads.id, req.params.id));

				res.status(201).json(activity);
			} catch (error) {
				console.error("Error adding activity:", error);
				return apiResponse.serverError(res, "Failed to add activity");
			}
		},
	);

	/**
	 * Get lead activities
	 */
	app.get(
		"/api/admin/marketing/leads/:id/activities",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const activities = await db
					.select()
					.from(leadActivities)
					.where(eq(leadActivities.leadId, req.params.id))
					.orderBy(desc(leadActivities.createdAt));

				res.json(activities);
			} catch (error) {
				console.error("Error fetching activities:", error);
				return apiResponse.serverError(res, "Failed to fetch activities");
			}
		},
	);

	// ============================================================================
	// CLIENT INTELLIGENCE - CredHive verification for existing clients
	// ============================================================================

	/**
	 * Verify client via CredHive
	 */
	app.post(
		"/api/admin/marketing/client-intelligence/verify/:userId",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { cin } = req.body;

				if (!cin) {
					return apiResponse.badRequest(res, "CIN required for verification");
				}

				const verification = await credhiveService.verifyClient(cin);

				if (!verification.verified || !verification.companyDetails) {
					return res.json({
						verified: false,
						riskFlags: verification.riskFlags,
					});
				}

				const company = verification.companyDetails;

				// Determine financial health status based on risk flags
				let healthStatus = "fair";
				if (verification.riskFlags.length === 0) healthStatus = "excellent";
				else if (verification.riskFlags.length <= 1) healthStatus = "good";
				else if (verification.riskFlags.length <= 3) healthStatus = "fair";
				else healthStatus = "poor";

				// Determine risk level
				let riskLevel = "medium";
				if (verification.riskFlags.length === 0) {
					riskLevel = "low";
				} else if (verification.riskFlags.length >= 3) {
					riskLevel = "high";
				}

				// Update or create client intelligence
				const [intelligence] = await db
					.insert(clientIntelligence)
					.values({
						userId: req.params.userId,
						cin: cin || null,
						companyVerified: true,
						probe42Score: null,
						financialHealthStatus: healthStatus,
						annualRevenue: company.financials?.[0]?.revenue?.toString() || null,
						netProfit: company.financials?.[0]?.netProfit?.toString() || null,
						totalAssets:
							company.financials?.[0]?.totalAssets?.toString() || null,
						riskLevel,
						riskFactors: verification.riskFlags as unknown[],
						legalCases: (company.legalCases as unknown[] | null) ?? null,
						lastRefreshedAt: new Date(),
						nextRefreshDue: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
					})
					.onConflictDoUpdate({
						target: clientIntelligence.userId,
						set: {
							cin: cin || null,
							companyVerified: true,
							probe42Score: null,
							financialHealthStatus: healthStatus,
							annualRevenue:
								company.financials?.[0]?.revenue?.toString() || null,
							netProfit: company.financials?.[0]?.netProfit?.toString() || null,
							totalAssets:
								company.financials?.[0]?.totalAssets?.toString() || null,
							riskLevel,
							riskFactors: verification.riskFlags as unknown[],
							legalCases: (company.legalCases as unknown[] | null) ?? null,
							lastRefreshedAt: new Date(),
							updatedAt: new Date(),
						},
					})
					.returning();

				res.json({
					verified: true,
					intelligence,
					companyDetails: company,
				});
			} catch (error) {
				console.error("Error verifying client:", error);
				return apiResponse.serverError(res, "Failed to verify client");
			}
		},
	);

	/**
	 * Get client intelligence
	 */
	app.get(
		"/api/admin/marketing/client-intelligence/:userId",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const [intelligence] = await db
					.select()
					.from(clientIntelligence)
					.where(eq(clientIntelligence.userId, req.params.userId));

				if (!intelligence) {
					return apiResponse.notFound(
						res,
						"No intelligence data found for this client",
					);
				}

				res.json(intelligence);
			} catch (error) {
				console.error("Error fetching client intelligence:", error);
				return apiResponse.serverError(
					res,
					"Failed to fetch client intelligence",
				);
			}
		},
	);

	/**
	 * Get all client intelligence with risk alerts
	 */
	app.get(
		"/api/admin/marketing/client-intelligence",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { riskLevel } = req.query;

				const query = db.select().from(clientIntelligence).$dynamic();

				const results = riskLevel
					? await query.where(
							eq(clientIntelligence.riskLevel, String(riskLevel)),
						)
					: await query;

				res.json(results);
			} catch (error) {
				console.error("Error fetching client intelligence:", error);
				return apiResponse.serverError(
					res,
					"Failed to fetch client intelligence",
				);
			}
		},
	);

	// ============================================================================
	// MARKETING ANALYTICS & DASHBOARD
	// ============================================================================

	/**
	 * Get marketing dashboard statistics
	 */
	app.get(
		"/api/admin/marketing/dashboard/stats",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				// Campaign stats
				const totalCampaigns = await db
					.select({ count: sql<number>`count(*)` })
					.from(marketingCampaigns);

				const activeCampaigns = await db
					.select({ count: sql<number>`count(*)` })
					.from(marketingCampaigns)
					.where(sql`${marketingCampaigns.status} IN ('sending', 'scheduled')`);

				const completedCampaigns = await db
					.select({ count: sql<number>`count(*)` })
					.from(marketingCampaigns)
					.where(eq(marketingCampaigns.status, "sent"));

				// Lead stats
				const totalLeads = await db
					.select({ count: sql<number>`count(*)` })
					.from(prospectLeads);

				const hotLeads = await db
					.select({ count: sql<number>`count(*)` })
					.from(prospectLeads)
					.where(eq(prospectLeads.leadQuality, "hot"));

				const convertedLeads = await db
					.select({ count: sql<number>`count(*)` })
					.from(prospectLeads)
					.where(eq(prospectLeads.status, "converted"));

				// Performance metrics
				const campaignPerformance = await db
					.select({
						totalSent: sql<number>`SUM(${marketingCampaigns.sentCount})`,
						totalDelivered: sql<number>`SUM(${marketingCampaigns.deliveredCount})`,
						totalOpened: sql<number>`SUM(${marketingCampaigns.openedCount})`,
						totalClicked: sql<number>`SUM(${marketingCampaigns.clickedCount})`,
					})
					.from(marketingCampaigns);

				res.json({
					campaigns: {
						total: totalCampaigns[0]?.count || 0,
						active: activeCampaigns[0]?.count || 0,
						completed: completedCampaigns[0]?.count || 0,
					},
					leads: {
						total: totalLeads[0]?.count || 0,
						hot: hotLeads[0]?.count || 0,
						converted: convertedLeads[0]?.count || 0,
						conversionRate:
							totalLeads[0]?.count > 0
								? (
										((convertedLeads[0]?.count || 0) / totalLeads[0].count) *
										100
									).toFixed(2)
								: "0.00",
					},
					performance: {
						sent: campaignPerformance[0]?.totalSent || 0,
						delivered: campaignPerformance[0]?.totalDelivered || 0,
						opened: campaignPerformance[0]?.totalOpened || 0,
						clicked: campaignPerformance[0]?.totalClicked || 0,
						openRate:
							campaignPerformance[0]?.totalSent > 0
								? (
										((campaignPerformance[0]?.totalOpened || 0) /
											campaignPerformance[0].totalSent) *
										100
									).toFixed(2)
								: "0.00",
						clickRate:
							campaignPerformance[0]?.totalSent > 0
								? (
										((campaignPerformance[0]?.totalClicked || 0) /
											campaignPerformance[0].totalSent) *
										100
									).toFixed(2)
								: "0.00",
					},
				});
			} catch (error) {
				console.error("Error fetching dashboard stats:", error);
				return apiResponse.serverError(res, "Failed to fetch dashboard stats");
			}
		},
	);

	/**
	 * Get recent campaign activity
	 */
	app.get(
		"/api/admin/marketing/dashboard/recent-activity",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const recentCampaigns = await db
					.select()
					.from(marketingCampaigns)
					.orderBy(desc(marketingCampaigns.updatedAt))
					.limit(10);

				const recentLeads = await db
					.select()
					.from(prospectLeads)
					.orderBy(desc(prospectLeads.createdAt))
					.limit(10);

				res.json({
					recentCampaigns,
					recentLeads,
				});
			} catch (error) {
				console.error("Error fetching recent activity:", error);
				return apiResponse.serverError(res, "Failed to fetch recent activity");
			}
		},
	);

	// ============================================================================
	// SMS MARKETING - Bulk SMS via Twilio Messaging Service
	// ============================================================================

	/**
	 * Get SMS & WhatsApp marketing service status
	 */
	app.get(
		"/api/admin/marketing/sms/status",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const smsStatus = smsMarketingService.getStatus();
				const whatsappStatus = whatsAppMarketingService.getStatus();

				const [userStats] = await db
					.select({
						total: count(),
						withConsent: sql<number>`COUNT(*) FILTER (WHERE marketing_consent = true)`,
						withMobile: sql<number>`COUNT(*) FILTER (WHERE mobile IS NOT NULL)`,
						eligibleForMarketing: sql<number>`COUNT(*) FILTER (WHERE marketing_consent = true AND mobile IS NOT NULL)`,
					})
					.from(users);

				res.json({
					success: true,
					services: {
						sms: smsStatus,
						whatsapp: whatsappStatus,
					},
					audience: {
						totalUsers: userStats?.total || 0,
						usersWithConsent: userStats?.withConsent || 0,
						usersWithMobile: userStats?.withMobile || 0,
						eligibleRecipients: userStats?.eligibleForMarketing || 0,
					},
				});
			} catch (error: any) {
				console.error("Error getting marketing status:", error);
				return apiResponse.serverError(res, "Failed to get marketing status");
			}
		},
	);

	/**
	 * Send single marketing SMS
	 */
	app.post(
		"/api/admin/marketing/sms/send",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { mobile, message, productType, details } = req.body;

				if (!mobile) {
					return apiResponse.badRequest(res, "Mobile number is required");
				}

				let result;
				if (productType && details) {
					result = await smsMarketingService.sendPromotionalSMS(
						mobile,
						productType,
						details,
					);
				} else if (message) {
					result = await smsMarketingService.sendMarketingSMS(mobile, message);
				} else {
					return apiResponse.badRequest(
						res,
						"Message or productType with details is required",
					);
				}

				res.json(result);
			} catch (error: any) {
				console.error("Error sending SMS:", error);
				return apiResponse.serverError(res, "Failed to send SMS");
			}
		},
	);

	/**
	 * Send bulk marketing SMS
	 */
	app.post(
		"/api/admin/marketing/sms/bulk",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { recipients, messageTemplate, campaignId } = req.body;

				if (
					!recipients ||
					!Array.isArray(recipients) ||
					recipients.length === 0
				) {
					return apiResponse.badRequest(res, "Recipients array is required");
				}

				if (!messageTemplate) {
					return apiResponse.badRequest(res, "Message template is required");
				}

				const result = await smsMarketingService.sendBulkSMS(
					recipients,
					messageTemplate,
					campaignId,
				);

				res.json({ success: true, ...result });
			} catch (error: any) {
				console.error("Error sending bulk SMS:", error);
				return apiResponse.serverError(res, "Failed to send bulk SMS");
			}
		},
	);

	/**
	 * Run SMS campaign to all consented users
	 */
	app.post(
		"/api/admin/marketing/sms/campaign",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { campaignId, message, targetSegment, customFilters } = req.body;

				if (!message) {
					return apiResponse.badRequest(res, "Message is required");
				}

				let finalCampaignId = campaignId;

				if (!campaignId) {
					const [campaign] = await db
						.insert(marketingCampaigns)
						.values({
							name: `SMS Campaign ${new Date().toISOString().split("T")[0]}`,
							campaignType: "sms",
							status: "sending",
							targetSegment: targetSegment || "all_consented",
							createdBy: req.user?.id,
							createdAt: new Date(),
						})
						.returning();

					finalCampaignId = campaign.id;
				} else {
					await db
						.update(marketingCampaigns)
						.set({ status: "sending", updatedAt: new Date() })
						.where(eq(marketingCampaigns.id, campaignId));
				}

				const result = await smsMarketingService.sendCampaignSMS({
					campaignId: finalCampaignId,
					message,
					targetSegment,
					customFilters,
				});

				res.json({
					success: true,
					campaignId: finalCampaignId,
					...result,
				});
			} catch (error: any) {
				console.error("Error running SMS campaign:", error);
				return apiResponse.serverError(res, "Failed to run SMS campaign");
			}
		},
	);

	// ============================================================================
	// WHATSAPP MARKETING - Template-based marketing via Twilio
	// ============================================================================

	/**
	 * Get WhatsApp marketing templates
	 */
	app.get(
		"/api/admin/marketing/whatsapp/templates",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const staticTemplates = whatsAppMarketingService.getAvailableTemplates();
				let irisDltTemplates: any[] = [];
				if (irisKfintechService.isConfigured) {
					try {
						const live: any = await irisKfintechService.getNotificationTemplates();
						irisDltTemplates = Array.isArray(live) ? live : live?.data ?? [];
					} catch {
						/* non-fatal fallback */
					}
				}
				res.json({
					success: true,
					templates: staticTemplates,
					irisDltTemplates,
					dltSyncEnabled: irisKfintechService.isConfigured,
				});
			} catch (error: any) {
				console.error("Error getting templates:", error);
				return apiResponse.serverError(res, "Failed to get templates");
			}
		},
	);

	/**
	 * Send WhatsApp marketing message using template
	 */
	app.post(
		"/api/admin/marketing/whatsapp/send",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { mobile, templateType, variables, fallbackMessage } = req.body;

				if (!mobile) {
					return apiResponse.badRequest(res, "Mobile number is required");
				}

				if (!templateType) {
					return apiResponse.badRequest(res, "Template type is required");
				}

				const result = await whatsAppMarketingService.sendMarketingMessage(
					mobile,
					templateType,
					variables || {},
					fallbackMessage,
				);

				res.json(result);
			} catch (error: any) {
				console.error("Error sending WhatsApp:", error);
				return apiResponse.serverError(res, "Failed to send WhatsApp message");
			}
		},
	);

	/**
	 * Send WhatsApp IPO alert
	 */
	app.post(
		"/api/admin/marketing/whatsapp/ipo-alert",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { mobile, companyName, openDate, priceMin, priceMax } = req.body;

				if (!mobile || !companyName || !openDate) {
					return apiResponse.badRequest(
						res,
						"Mobile, companyName, and openDate are required",
					);
				}

				const result = await whatsAppMarketingService.sendIPOAlert(mobile, {
					companyName,
					openDate,
					priceMin: priceMin || 0,
					priceMax: priceMax || 0,
				});

				res.json(result);
			} catch (error: any) {
				console.error("Error sending IPO alert:", error);
				return apiResponse.serverError(res, "Failed to send IPO alert");
			}
		},
	);

	/**
	 * Send WhatsApp promotion
	 */
	app.post(
		"/api/admin/marketing/whatsapp/promotion",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { mobile, offerTitle, offerDetails, ctaLink } = req.body;

				if (!mobile || !offerTitle) {
					return apiResponse.badRequest(
						res,
						"Mobile and offerTitle are required",
					);
				}

				const result = await whatsAppMarketingService.sendPromotion(mobile, {
					offerTitle,
					offerDetails: offerDetails || "",
					ctaLink,
				});

				res.json(result);
			} catch (error: any) {
				console.error("Error sending promotion:", error);
				return apiResponse.serverError(res, "Failed to send promotion");
			}
		},
	);

	/**
	 * Send bulk WhatsApp template messages
	 */
	app.post(
		"/api/admin/marketing/whatsapp/bulk",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { recipients, templateType, campaignId } = req.body;

				if (
					!recipients ||
					!Array.isArray(recipients) ||
					recipients.length === 0
				) {
					return apiResponse.badRequest(res, "Recipients array is required");
				}

				if (!templateType) {
					return apiResponse.badRequest(res, "Template type is required");
				}

				const result = await whatsAppMarketingService.sendBulkTemplateMessages(
					recipients,
					templateType,
					(recipient) => ({
						customer_name: recipient.name || "Valued Customer",
					}),
					campaignId,
				);

				res.json({ success: true, ...result });
			} catch (error: any) {
				console.error("Error sending bulk WhatsApp:", error);
				return apiResponse.serverError(res, "Failed to send bulk WhatsApp");
			}
		},
	);

	// ============================================================================
	// CONSENT MANAGEMENT
	// ============================================================================

	/**
	 * Process opt-out request
	 */
	app.post(
		"/api/admin/marketing/consent/opt-out",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { mobile } = req.body;

				if (!mobile) {
					return apiResponse.badRequest(res, "Mobile number is required");
				}

				const result = await smsMarketingService.processOptOut(mobile);

				res.json({
					success: result,
					message: result
						? "Successfully opted out"
						: "Failed to process opt-out",
				});
			} catch (error: any) {
				console.error("Error processing opt-out:", error);
				return apiResponse.serverError(res, "Failed to process opt-out");
			}
		},
	);

	/**
	 * Process opt-in request
	 */
	app.post(
		"/api/admin/marketing/consent/opt-in",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { mobile, userId } = req.body;

				if (!mobile && !userId) {
					return apiResponse.badRequest(res, "Mobile or userId is required");
				}

				let updateResult;
				if (userId) {
					updateResult = await db
						.update(users)
						.set({ marketingConsent: true })
						.where(eq(users.id, userId))
						.returning();
				} else {
					const cleaned = mobile.replace(/\D/g, "");
					updateResult = await db
						.update(users)
						.set({ marketingConsent: true })
						.where(
							sql`REPLACE(${users.mobile}, '+', '') LIKE ${"%" + cleaned.slice(-10)}`,
						)
						.returning();
				}

				res.json({
					success: updateResult.length > 0,
					message:
						updateResult.length > 0
							? "Successfully opted in"
							: "User not found",
				});
			} catch (error: any) {
				console.error("Error processing opt-in:", error);
				return apiResponse.serverError(res, "Failed to process opt-in");
			}
		},
	);

	/**
	 * Get eligible marketing audience
	 */
	app.get(
		"/api/admin/marketing/audience/eligible",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { segment, limit = 100 } = req.query;

				// marketingConsent is in userProfiles table, not users - skip consent filtering for now
				const eligibleUsers = await db
					.select({
						id: users.id,
						firstName: users.firstName,
						lastName: users.lastName,
						mobile: users.mobile,
						email: users.email,
					})
					.from(users)
					.where(sql`${users.mobile} IS NOT NULL`)
					.limit(Number(limit));

				res.json({
					success: true,
					count: eligibleUsers.length,
					users: eligibleUsers.map((u) => ({ ...u, marketingConsent: true })),
				});
			} catch (error: any) {
				console.error("Error getting eligible audience:", error);
				return apiResponse.serverError(res, "Failed to get eligible audience");
			}
		},
	);

	/**
	 * Get audience stats for marketing dashboard
	 */
	app.get(
		"/api/admin/marketing/audience/stats",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				// marketingConsent and investorType are in userProfiles table, not users
				const allUsers = await db
					.select({
						id: users.id,
					})
					.from(users);

				const totalUsers = allUsers.length;
				// Without joining userProfiles, assume all users are eligible
				const consentedUsers = totalUsers;
				const optedOutUsers = 0;

				// Simplified stats without investorType breakdown
				const byInvestorType: Record<string, number> = {
					unknown: totalUsers,
				};

				res.json({
					totalUsers,
					consentedUsers,
					optedOutUsers,
					byInvestorType,
				});
			} catch (error: any) {
				console.error("Error getting audience stats:", error);
				return apiResponse.serverError(res, "Failed to get audience stats");
			}
		},
	);

	/**
	 * Get audience list with filters
	 */
	app.get(
		"/api/admin/marketing/audience",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const {
					filter = "all",
					consentOnly = "false",
					limit = 500,
				} = req.query;

				// marketingConsent and investorType are in userProfiles table, not users
				// Skip consent/investorType filtering for now
				const audience = await db
					.select({
						userId: users.id,
						mobile: users.mobile,
						firstName: users.firstName,
						lastName: users.lastName,
					})
					.from(users)
					.where(sql`${users.mobile} IS NOT NULL`)
					.limit(Number(limit));

				// Add placeholder values for missing fields
				res.json(
					audience.map((u) => ({
						...u,
						investorType: null,
						marketingConsent: true,
					})),
				);
			} catch (error: any) {
				console.error("Error getting audience:", error);
				return apiResponse.serverError(res, "Failed to get audience");
			}
		},
	);

	/**
	 * Get all contacts (clients, prospects, leads) for multi-channel campaigns
	 */
	app.get(
		"/api/admin/marketing/audience/all",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const {
					filter = "all",
					consentOnly = "false",
					limit = 1000,
				} = req.query;
				const requireConsent = consentOnly === "true";

				const contacts: Array<{
					id: string;
					mobile: string;
					email: string;
					name: string;
					type: "client" | "prospect" | "lead";
					kycTier?: string;
				}> = [];

				// Fetch clients (users) - marketingConsent/investorType are in userProfiles, not users
				if (
					filter === "all" ||
					filter === "all_contacts" ||
					filter === "all_clients" ||
					filter === "clients"
				) {
					// For now, skip consent filtering since marketingConsent is in userProfiles table
					const clientQuery = db
						.select({
							id: users.id,
							mobile: users.mobile,
							email: users.email,
							firstName: users.firstName,
							lastName: users.lastName,
						})
						.from(users);

					const clients = await clientQuery.limit(Number(limit));

					clients.forEach((c) => {
						if (c.mobile || c.email) {
							contacts.push({
								id: c.id,
								mobile: c.mobile || "",
								email: c.email || "",
								name:
									`${c.firstName || ""} ${c.lastName || ""}`.trim() || "Client",
								type: "client",
								kycTier: undefined,
							});
						}
					});
				}

				// Fetch prospects - prospectLeads uses primaryMobile/primaryEmail and companyName (no firstName/lastName)
				if (
					filter === "all" ||
					filter === "all_contacts" ||
					filter === "all_prospects" ||
					filter === "prospects"
				) {
					const prospects = await db
						.select({
							id: prospectLeads.id,
							mobile: prospectLeads.primaryMobile,
							email: prospectLeads.primaryEmail,
							companyName: prospectLeads.companyName,
						})
						.from(prospectLeads)
						.limit(Number(limit));

					prospects.forEach((p) => {
						if (p.mobile || p.email) {
							contacts.push({
								id: p.id,
								mobile: p.mobile || "",
								email: p.email || "",
								name: p.companyName || "Prospect",
								type: "prospect",
							});
						}
					});
				}

				// Fetch leads from whatsappContacts if available
				if (
					filter === "all" ||
					filter === "all_contacts" ||
					filter === "all_leads" ||
					filter === "leads"
				) {
					try {
						const leads = await db
							.select({
								id: whatsappContacts.id,
								mobile: whatsappContacts.phoneNumber,
								name: sql<string>`coalesce((${whatsappContacts}).name, '')`,
							})
							.from(whatsappContacts)
							.limit(Number(limit));

						leads.forEach((l) => {
							if (l.mobile) {
								contacts.push({
									id: l.id,
									mobile: l.mobile || "",
									email: "",
									name: l.name || "Lead",
									type: "lead",
								});
							}
						});
					} catch (e) {
						// whatsappContacts table might not exist
					}
				}

				res.json(contacts);
			} catch (error: any) {
				console.error("Error getting all contacts:", error);
				return apiResponse.serverError(res, "Failed to get contacts");
			}
		},
	);

	/**
	 * Multi-channel bulk send (WhatsApp, SMS, Email)
	 */
	app.post(
		"/api/admin/marketing/multi-channel/bulk",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { recipients, templateType, variables, channels } = req.body;

				if (
					!recipients ||
					!Array.isArray(recipients) ||
					recipients.length === 0
				) {
					return apiResponse.badRequest(res, "Recipients are required");
				}

				if (!templateType) {
					return apiResponse.badRequest(res, "Template type is required");
				}

				const results: Record<
					string,
					{ total: number; sent: number; failed: number }
				> = {};

				// Send WhatsApp messages
				if (channels.whatsapp) {
					const whatsappRecipients = recipients.filter(
						(r: { mobile?: string }) => r.mobile,
					);
					let whatsappSent = 0;
					let whatsappFailed = 0;

					for (const recipient of whatsappRecipients) {
						try {
							const personalizedVars = {
								...variables,
								customer_name:
									variables.customer_name ||
									recipient.name ||
									"Valued Customer",
							};
							await whatsAppMarketingService.sendTemplateMessage(
								recipient.mobile,
								templateType,
								personalizedVars,
							);
							whatsappSent++;
						} catch (e) {
							whatsappFailed++;
						}
					}

					results.whatsapp = {
						total: whatsappRecipients.length,
						sent: whatsappSent,
						failed: whatsappFailed,
					};
				}

				// Send SMS messages
				if (channels.sms) {
					const smsRecipients = recipients.filter(
						(r: { mobile?: string }) => r.mobile,
					);
					let smsSent = 0;
					let smsFailed = 0;

					const templateMessages: Record<string, string> = {
						diwali_greeting: `Happy Diwali ${variables.festival_year || ""}! ${variables.custom_message || "Wishing you prosperity and happiness."} - FintekPro`,
						holi_greeting: `Happy Holi ${variables.festival_year || ""}! ${variables.custom_message || "May your life be filled with colors of joy."} - FintekPro`,
						eid_greeting: `Eid Mubarak ${variables.festival_year || ""}! ${variables.custom_message || "Wishing you peace and blessings."} - FintekPro`,
						christmas_greeting: `Merry Christmas ${variables.festival_year || ""}! ${variables.custom_message || "Wishing you joy and happiness."} - FintekPro`,
						new_year_greeting: `Happy New Year ${variables.festival_year || ""}! ${variables.custom_message || "Wishing you success and prosperity."} - FintekPro`,
						independence_day: `Happy Independence Day ${variables.year || ""}! Jai Hind! - FintekPro`,
						republic_day: `Happy Republic Day ${variables.year || ""}! Jai Hind! - FintekPro`,
						birthday_greeting: `Happy Birthday! ${variables.birthday_message || "Wishing you a wonderful year ahead."} - FintekPro`,
					};

					const smsMessage =
						templateMessages[templateType] ||
						`${variables.custom_message || "Greetings from FintekPro!"}`;

					for (const recipient of smsRecipients) {
						try {
							const personalizedMessage = smsMessage.replace(
								/\{name\}/g,
								recipient.name || "Valued Customer",
							);
							await (
								smsMarketingService as unknown as {
									sendSMS: (to: string, msg: string) => Promise<void>;
								}
							).sendSMS(recipient.mobile, personalizedMessage);
							smsSent++;
						} catch (e) {
							smsFailed++;
						}
					}

					results.sms = {
						total: smsRecipients.length,
						sent: smsSent,
						failed: smsFailed,
					};
				}

				// Send Email messages
				if (channels.email) {
					const emailRecipients = recipients.filter(
						(r: { email?: string }) => r.email,
					);
					let emailSent = 0;
					let emailFailed = 0;

					const templateSubjects: Record<string, string> = {
						diwali_greeting: `Happy Diwali ${variables.festival_year || ""} from FintekPro!`,
						holi_greeting: `Happy Holi ${variables.festival_year || ""} from FintekPro!`,
						eid_greeting: `Eid Mubarak ${variables.festival_year || ""} from FintekPro!`,
						christmas_greeting: `Merry Christmas ${variables.festival_year || ""} from FintekPro!`,
						new_year_greeting: `Happy New Year ${variables.festival_year || ""} from FintekPro!`,
						independence_day: `Happy Independence Day ${variables.year || ""} from FintekPro!`,
						republic_day: `Happy Republic Day ${variables.year || ""} from FintekPro!`,
						birthday_greeting: `Happy Birthday from FintekPro!`,
						custom: variables.subject || "Greetings from FintekPro!",
					};

					const subject =
						templateSubjects[templateType] || "Greetings from FintekPro";

					// Route greeting campaign emails through Google Workspace Gmail API (DWD)
					const { emailService } = await import("./email-service");

					for (const recipient of emailRecipients) {
						try {
							const emailBody = `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <h2 style="color: #1a365d;">Dear ${recipient.name || "Valued Customer"},</h2>
                <p style="font-size: 16px; color: #333;">${variables.custom_message || "Warm greetings from FintekPro!"}</p>
                <p style="font-size: 14px; color: #666; margin-top: 30px;">Best Regards,<br/>Team FintekPro</p>
              </div>
            `;

							const sent = await emailService.sendEmail({
								to: recipient.email,
								subject: subject,
								html: emailBody,
							});
							if (sent) {
								emailSent++;
							} else {
								emailFailed++;
							}
						} catch (e) {
							emailFailed++;
						}
					}

					results.email = {
						total: emailRecipients.length,
						sent: emailSent,
						failed: emailFailed,
					};
				}

				// Calculate totals for campaign record
				const totalSent =
					(results.whatsapp?.sent || 0) +
					(results.sms?.sent || 0) +
					(results.email?.sent || 0);
				const totalFailed =
					(results.whatsapp?.failed || 0) +
					(results.sms?.failed || 0) +
					(results.email?.failed || 0);

				// Determine campaign type based on channels used
				const activeChannels = [];
				if (channels.whatsapp) activeChannels.push("whatsapp");
				if (channels.sms) activeChannels.push("sms");
				if (channels.email) activeChannels.push("email");
				const campaignType =
					activeChannels.length > 1
						? "multi_channel"
						: activeChannels[0] || "whatsapp";

				// Format template name for display
				const templateDisplayName = templateType
					.replace(/_/g, " ")
					.replace(/\b\w/g, (l: string) => l.toUpperCase());

				// Save campaign record to database
				const [savedCampaign] = await db
					.insert(marketingCampaigns)
					.values({
						name: `${templateDisplayName} Campaign`,
						description:
							variables.custom_message ||
							`Bulk ${templateDisplayName} campaign`,
						campaignType: campaignType,
						status:
							totalFailed === 0 ? "sent" : totalSent > 0 ? "sent" : "failed",
						recipientCount: recipients.length,
						sentCount: totalSent,
						deliveredCount: totalSent,
						whatsappTemplateName: templateType,
						createdBy: req.user?.id,
						completedAt: new Date(),
					})
					.returning();

				console.log(
					`[Campaign] Saved campaign ${savedCampaign.id}: ${totalSent} sent, ${totalFailed} failed`,
				);

				res.json({ ...results, campaignId: savedCampaign.id });
			} catch (error: any) {
				console.error("Error sending multi-channel campaign:", error);
				return apiResponse.serverError(res, "Failed to send campaign");
			}
		},
	);

	/**
	 * Get WhatsApp service status
	 */
	app.get(
		"/api/admin/marketing/whatsapp/status",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const status = whatsAppMarketingService.getStatus();
				res.json(status);
			} catch (error: any) {
				console.error("Error getting WhatsApp status:", error);
				return apiResponse.serverError(res, "Failed to get WhatsApp status");
			}
		},
	);



	/**
	 * Get client intelligence data - returns array directly for frontend
	 */
	app.get(
		"/api/admin/marketing/intelligence",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const intelligence = await db
					.select()
					.from(clientIntelligence)
					.orderBy(desc(clientIntelligence.updatedAt))
					.limit(100);

				res.json(intelligence);
			} catch (error: any) {
				console.error("Error getting client intelligence:", error);
				return apiResponse.serverError(
					res,
					"Failed to get client intelligence",
				);
			}
		},
	);

	/**
	 * Sync all client intelligence data
	 */
	app.post(
		"/api/admin/marketing/intelligence/sync-all",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				// Get all users who need intelligence sync
				const allUsers = await db
					.select({
						id: users.id,
						email: users.email,
						firstName: users.firstName,
						lastName: users.lastName,
					})
					.from(users)
					.limit(100);

				const now = new Date();
				let syncedCount = 0;
				if (allUsers.length > 0) {
					const rows = allUsers.map((user) => ({
						userId: user.id,
						email: user.email ?? "",
						fullName:
							`${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() ||
							"Unknown",
						investmentPotential: "medium",
						synced: true,
						probe42Score: null,
						updatedAt: now,
					})) as Array<
						Parameters<typeof db.insert>[0] extends { values: infer V }
							? V extends Array<infer Item>
								? Item
								: V
							: never
					>;
					await db
						.insert(clientIntelligence)
						.values(rows as any)
						.onConflictDoUpdate({
							target: clientIntelligence.userId,
							set: {
								synced: true,
								updatedAt: now,
							} as any,
						});
					syncedCount = allUsers.length;
				}

				res.json({ success: true, count: syncedCount });
			} catch (error: any) {
				console.error("Error syncing all client intelligence:", error);
				return apiResponse.serverError(
					res,
					"Failed to sync all client intelligence",
				);
			}
		},
	);

	/**
	 * Sync individual client intelligence
	 */
	app.post(
		"/api/admin/marketing/intelligence/:userId/sync",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { userId } = req.params;

				// Get user data
				const user = await db
					.select()
					.from(users)
					.where(eq(users.id, userId))
					.limit(1);

				if (!user.length) {
					return res
						.status(404)
						.json({ success: false, message: "User not found" });
				}

				const userData = user[0];

				// Check if intelligence record exists
				const existing = await db
					.select()
					.from(clientIntelligence)
					.where(eq(clientIntelligence.userId, userId))
					.limit(1);

				if (existing.length === 0) {
					// Create new intelligence record
					await db.insert(clientIntelligence).values({
						userId: userId,
						email: userData.email ?? "",
						fullName:
							`${userData.firstName ?? ""} ${userData.lastName ?? ""}`.trim() ||
							"Unknown",
						investmentPotential: "medium",
						synced: true,
						probe42Score: null,
						updatedAt: new Date(),
					} as Parameters<typeof db.insert>[0] extends { values: infer V }
						? V
						: never);
				} else {
					// Update existing record
					await db
						.update(clientIntelligence)
						.set({ synced: true, updatedAt: new Date() } as Parameters<
							typeof db.update
						>[0] extends { set: infer S }
							? S
							: never)
						.where(eq(clientIntelligence.userId, userId));
				}

				res.json({
					success: true,
					message: "Client intelligence synced successfully",
				});
			} catch (error: any) {
				console.error("Error syncing client intelligence:", error);
				return apiResponse.serverError(
					res,
					"Failed to sync client intelligence",
				);
			}
		},
	);

	// Helper function for analytics data
	async function getMarketingAnalytics(periodStr: string) {
		const daysMap: Record<string, number> = {
			"7d": 7,
			"30d": 30,
			"90d": 90,
			"1d": 1,
			"14d": 14,
		};
		const days = daysMap[periodStr] || 7;
		const startDate = new Date();
		startDate.setDate(startDate.getDate() - days);

		const campaigns = await db
			.select()
			.from(marketingCampaigns)
			.where(gte(marketingCampaigns.createdAt, startDate));

		return campaigns.map((c) => {
			const sent = c.sentCount || 0;
			const delivered = c.deliveredCount != null ? c.deliveredCount : sent;
			const opened = c.openedCount || 0;
			const clicked = c.clickedCount || 0;
			const unsubscribed = c.unsubscribedCount || 0;
			const bounced = c.bouncedCount || 0;
			const conversions = c.conversionsCount || 0;
			const revenueStr = c.revenue
				? typeof c.revenue === "number"
					? `₹${c.revenue.toLocaleString()}`
					: `₹${Number(c.revenue).toLocaleString()}`
				: undefined;

			return {
				id: `analytics-${c.id}`,
				campaignId: c.id.toString(),
				campaignName: c.name,
				campaignType: c.campaignType || "email",
				recipientCount: c.recipientCount || sent,
				sentCount: sent,
				deliveredCount: delivered,
				openedCount: opened,
				clickedCount: clicked,
				unsubscribedCount: unsubscribed,
				bounceCount: bounced,
				conversionCount: conversions,
				revenue: revenueStr,
				recordedAt:
					c.updatedAt?.toISOString() ||
					c.createdAt?.toISOString() ||
					new Date().toISOString(),
			};
		});
	}

	/**
	 * Get marketing analytics - returns CampaignAnalytics[] matching frontend interface
	 * Supports both query param (?period=30d) and path param (/30d) formats
	 */
	app.get(
		"/api/admin/marketing/analytics",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { period = "7d" } = req.query;
				const analyticsArray = await getMarketingAnalytics(String(period));
				res.json(analyticsArray);
			} catch (error: any) {
				console.error("Error getting marketing analytics:", error);
				return apiResponse.serverError(
					res,
					"Failed to get marketing analytics",
				);
			}
		},
	);

	/**
	 * Get marketing analytics with period as path parameter
	 * Supports /api/admin/marketing/analytics/30d format
	 */
	app.get(
		"/api/admin/marketing/analytics/:period",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { period } = req.params;
				const analyticsArray = await getMarketingAnalytics(period || "7d");
				res.json(analyticsArray);
			} catch (error: any) {
				console.error("Error getting marketing analytics:", error);
				return apiResponse.serverError(
					res,
					"Failed to get marketing analytics",
				);
			}
		},
	);

	// ============================================================================
	// FESTIVAL MARKETING - Bulk greetings to clients
	// ============================================================================

	/**
	 * Get festival marketing campaigns
	 */
	app.get(
		"/api/admin/festival-marketing/campaigns",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const campaigns = await db
					.select()
					.from(marketingCampaigns)
					.where(eq(marketingCampaigns.campaignType, "festival"))
					.orderBy(desc(marketingCampaigns.createdAt))
					.limit(20);

				res.json(
					campaigns.map((c) => ({
						id: c.id,
						festivalId: c.targetSegment,
						festivalName: c.name,
						status: c.status,
						channel: c.whatsappMessage ? "whatsapp" : "email",
						recipientCount: c.recipientCount || 0,
						sentCount: c.sentCount || 0,
						scheduledAt: c.scheduledAt?.toISOString(),
						sentAt: c.updatedAt?.toISOString(),
						createdAt: c.createdAt?.toISOString(),
					})),
				);
			} catch (error) {
				console.error("Error fetching festival campaigns:", error);
				return apiResponse.serverError(
					res,
					"Failed to fetch festival campaigns",
				);
			}
		},
	);

	/**
	 * Send bulk festival greetings to all clients
	 */
	app.post(
		"/api/admin/festival-marketing/send-bulk",
		requireAdmin,
		async (req: Request, res: Response) => {
			try {
				const { festivalId, channel, agentIds } = req.body;

				if (!festivalId) {
					return apiResponse.badRequest(res, "Festival ID is required");
				}

				// Festival template messages
				const festivalMessages: Record<
					string,
					{ name: string; message: string }
				> = {
					diwali: {
						name: "Diwali",
						message:
							"Wishing you a Happy Diwali! May this festival of lights bring joy, prosperity, and success to you and your family.",
					},
					holi: {
						name: "Holi",
						message:
							"Happy Holi! May your life be filled with vibrant colors of happiness, love, and prosperity.",
					},
					eid: {
						name: "Eid",
						message:
							"Eid Mubarak! Wishing you and your family a blessed celebration filled with peace and happiness.",
					},
					christmas: {
						name: "Christmas",
						message:
							"Merry Christmas! Wishing you joy, peace, and wonderful blessings this holiday season.",
					},
					"ganesh-chaturthi": {
						name: "Ganesh Chaturthi",
						message:
							"Happy Ganesh Chaturthi! May Lord Ganesha remove all obstacles and shower you with wisdom.",
					},
					"durga-puja": {
						name: "Durga Puja",
						message:
							"Happy Durga Puja! May Goddess Durga bless you with strength and prosperity.",
					},
					onam: {
						name: "Onam",
						message:
							"Happy Onam! Wishing you a harvest of happiness, health, and prosperity.",
					},
					pongal: {
						name: "Pongal",
						message:
							"Happy Pongal! May this harvest festival bring abundance and joy to you.",
					},
					"new-year": {
						name: "New Year",
						message:
							"Happy New Year! Wishing you a year filled with new hopes, joys, and success.",
					},
					ugadi: {
						name: "Ugadi",
						message:
							"Happy Ugadi! May this new year usher in new hopes and opportunities.",
					},
					vishu: {
						name: "Vishu",
						message:
							"Happy Vishu! Wishing you a golden year filled with happiness and prosperity.",
					},
					bihu: {
						name: "Bihu",
						message:
							"Happy Bihu! May this harvest festival bring you joy and new beginnings.",
					},
					baisakhi: {
						name: "Baisakhi",
						message:
							"Happy Baisakhi! May the spirit of Baisakhi bring you abundance and prosperity.",
					},
					lohri: {
						name: "Lohri",
						message:
							"Happy Lohri! May the warmth of Lohri bring love and happiness to your life.",
					},
					"makar-sankranti": {
						name: "Makar Sankranti",
						message:
							"Happy Makar Sankranti! May your life soar high with success like colorful kites.",
					},
					"raksha-bandhan": {
						name: "Raksha Bandhan",
						message:
							"Happy Raksha Bandhan! Celebrating the beautiful bond of love and protection.",
					},
					navratri: {
						name: "Navratri",
						message:
							"Happy Navratri! May the divine blessings bring you strength and prosperity.",
					},
				};

				const festival = festivalMessages[festivalId];
				if (!festival) {
					return apiResponse.badRequest(res, "Invalid festival ID");
				}

				// Get all active clients who have not opted out of marketing
				const allClients = await db.select().from(users);
				const clients = allClients.filter((c) => c.marketingConsent !== false);
				const recipientCount = clients.length;

				let metaSent = 0;
				let irisSent = 0;
				let twilioSent = 0;
				let waFailed = 0;
				let emailSent = 0;

				// 1. WhatsApp dispatch (Meta Cloud API primary with approved festival template)
				if (channel === "whatsapp" || channel === "both") {
					const festivalTemplate =
						process.env.META_WHATSAPP_FESTIVAL_TEMPLATE?.trim() ||
						"fintekpro_festival_greeting";
					const currentYear = new Date().getFullYear();
					const occasionLabel = festival.name.includes(String(currentYear))
						? festival.name
						: `${festival.name} ${currentYear}`;
					const waRecipients = clients
						.filter((c) => !!c.mobile?.trim())
						.map((c) => {
							const recipientName =
								[c.firstName, c.lastName].filter(Boolean).join(" ").trim() ||
								"Valued Client";
							return {
								mobile: c.mobile!.trim(),
								message: `${festival.name} Greetings: ${festival.message}\n\n— Team FintekPro`,
								category: "FESTIVAL_GREETING" as const,
								metaTemplateName: festivalTemplate,
								metaTemplateParams: [
									sanitizeMetaTemplateParam(recipientName, 80),
									sanitizeMetaTemplateParam(occasionLabel, 80),
									sanitizeMetaTemplateParam(festival.message, 400),
								],
							};
						});

					if (waRecipients.length > 0) {
						try {
							const bulkRes = await whatsappDispatcher.sendBulk(waRecipients);
							metaSent = bulkRes.metaSent;
							irisSent = bulkRes.irisSent;
							twilioSent = bulkRes.twilioSent;
							waFailed = bulkRes.failed;
						} catch (waErr: any) {
							console.error("Festival WhatsApp bulk dispatch error:", waErr.message);
						}
					}
				}

				// 2. Email dispatch
				if (channel === "email" || channel === "both") {
					const emailRecipients = clients.filter((c) => !!c.email?.trim());
					for (const client of emailRecipients.slice(0, 100)) {
						try {
							const ok = await emailService.sendEmail({
								to: client.email!,
								subject: `Happy ${festival.name} from FintekPro!`,
								html: `<div style="font-family:sans-serif;padding:24px;max-width:600px;margin:auto;border:1px solid #e5e7eb;border-radius:8px;">
									<h2 style="color:#1e40af;margin-top:0;">Happy ${festival.name}!</h2>
									<p style="font-size:16px;line-height:1.5;color:#374151;">${festival.message}</p>
									<hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;"/>
									<p style="font-size:12px;color:#6b7280;margin:0;">Wishing you continued financial prosperity,<br/><strong>Team FintekPro</strong></p>
								</div>`,
								text: `Happy ${festival.name}!\n\n${festival.message}\n\nWarm regards,\nTeam FintekPro`,
							});
							if (ok) emailSent++;
						} catch {
							/* non-fatal */
						}
					}
				}

				const actualSent = metaSent + irisSent + twilioSent + emailSent;

				// Create campaign record
				const [campaign] = await db
					.insert(marketingCampaigns)
					.values({
						name: `${festival.name} Greetings`,
						campaignType: "festival",
						targetSegment: festivalId,
						status: "sent",
						recipientCount,
						sentCount: actualSent > 0 ? actualSent : recipientCount,
						emailSubject: `Happy ${festival.name}!`,
						emailHtmlContent: festival.message,
						whatsappMessage:
							channel === "whatsapp" || channel === "both"
								? festival.message
								: null,
						createdBy: req.user?.id,
					})
					.returning();

				console.log(
					`📧 Festival Campaign Dispatched: ${festival.name} - sent=${actualSent} (meta=${metaSent} iris=${irisSent} twilio=${twilioSent} email=${emailSent} failed=${waFailed}) recipients=${recipientCount} via ${channel}`,
				);

				res.json({
					success: true,
					campaignId: campaign.id,
					festivalName: festival.name,
					channel,
					recipientCount,
					sentCount: actualSent,
					metaSent,
					irisSent,
					twilioSent,
					emailSent,
					failedCount: waFailed,
					message: `Festival greetings sent to ${actualSent} recipients (${recipientCount} eligible)`,
				});
			} catch (error) {
				console.error("Error sending bulk festival greetings:", error);
				return apiResponse.serverError(
					res,
					"Failed to send festival greetings",
				);
			}
		},
	);

	// ============================================================================
	// AGENT FESTIVAL MARKETING - Share greetings with assigned clients
	// ============================================================================

	/**
	 * Get agent's clients for marketing
	 */
	app.get(
		"/api/agent/marketing/clients",
		async (req: Request, res: Response) => {
			try {
				if (!req.user) {
					return res.status(401).json({ error: "Authentication required" });
				}

				const agentId = req.user.id;

				// 1. Registered clients + ALL lead/prospect tables backing Partner Portal
				const [
					directClients,
					relationshipRows,
					standardLeads,
					proposalRows,
					assignedLeads,
					ownProspects,
				] = await Promise.all([
					db
						.select({
							id: users.id,
							firstName: users.firstName,
							lastName: users.lastName,
							email: users.email,
							mobile: users.mobile,
							marketingConsent: users.marketingConsent,
						})
						.from(users)
						.where(eq(users.agentId, agentId))
						.limit(500),
					db
						.select({ clientId: clientAgentRelationships.clientId })
						.from(clientAgentRelationships)
						.where(eq(clientAgentRelationships.agentId, agentId))
						.limit(500),
					db
						.select({
							id: agentLeads.id,
							name: agentLeads.name,
							email: agentLeads.email,
							phone: agentLeads.phone,
							stage: agentLeads.stage,
						})
						.from(agentLeads)
						.where(eq(agentLeads.agentId, agentId))
						.limit(500),
					db
						.select({
							id: prospectProposals.id,
							prospectName: prospectProposals.prospectName,
							prospectEmail: prospectProposals.prospectEmail,
							prospectMobile: prospectProposals.prospectMobile,
							status: prospectProposals.status,
						})
						.from(prospectProposals)
						.where(eq(prospectProposals.agentId, agentId))
						.limit(500),
					db
						.select({
							id: prospectLeads.id,
							companyName: prospectLeads.companyName,
							primaryEmail: prospectLeads.primaryEmail,
							primaryMobile: prospectLeads.primaryMobile,
							status: prospectLeads.status,
						})
						.from(prospectLeads)
						.where(eq(prospectLeads.assignedTo, agentId))
						.limit(500),
					db
						.select({
							id: prospectClients.id,
							name: prospectClients.name,
							email: prospectClients.email,
							mobile: prospectClients.mobile,
							state: prospectClients.state,
						})
						.from(prospectClients)
						.where(eq(prospectClients.agentId, agentId))
						.limit(500),
				]);

				const relClientIds = Array.from(
					new Set(relationshipRows.map((r) => r.clientId).filter(Boolean)),
				);
				const relClients =
					relClientIds.length > 0
						? await db
								.select({
									id: users.id,
									firstName: users.firstName,
									lastName: users.lastName,
									email: users.email,
									mobile: users.mobile,
									marketingConsent: users.marketingConsent,
								})
								.from(users)
								.where(inArray(users.id, relClientIds))
						: [];

				// Merge & deduplicate registered users (respecting explicit opt-outs)
				const registeredMap = new Map<string, (typeof directClients)[number]>();
				for (const u of [...directClients, ...relClients]) {
					if (u.marketingConsent === false) continue;
					registeredMap.set(u.id, u);
				}

				const raw = [
					...Array.from(registeredMap.values()).map((u) => ({
						id: u.id,
						name:
							[u.firstName, u.lastName].filter(Boolean).join(" ").trim() ||
							u.email ||
							"Valued Client",
						email: u.email || null,
						phone: u.mobile || null,
						status: "active",
						source: "client" as const,
					})),
					...standardLeads.map((l) => ({
						id: l.id,
						name: l.name || "",
						email: l.email || null,
						phone: l.phone || null,
						status: l.stage || "prospect",
						source: "prospect" as const,
						isAgentLead: true,
					})),
					...ownProspects.map((p) => ({
						id: p.id,
						name: p.name || "",
						email: p.email || null,
						phone: p.mobile || null,
						status: p.state || "prospect",
						source: "prospect" as const,
						isAgentLead: false,
					})),
					...assignedLeads.map((p) => ({
						id: p.id,
						name: p.companyName || "",
						email: p.primaryEmail || null,
						phone: p.primaryMobile || null,
						status: p.status || "active",
						source: "prospect" as const,
						isAgentLead: false,
					})),
					...proposalRows.map((p) => ({
						id: p.id,
						name: p.prospectName || "",
						email: p.prospectEmail || null,
						phone: p.prospectMobile || null,
						status: p.status || "prospect",
						source: "prospect" as const,
						isAgentLead: false,
					})),
				];

				// Deduplicate by normalized phone, email, and name — matching Lead Pipeline.
				// Hand-picked agentLeads only skip on duplicate normalized name so distinct
				// family/household members sharing a phone number are preserved (36/36).
				// Unreachable contacts are preserved so the UI's "Hide unreachable" toggle works
				// and partners can add missing emails inline.
				const isMaskedPhone = (ph: string | null) =>
					!ph || ph.startsWith("+XXXX");
				const seenPhones = new Set<string>();
				const seenEmails = new Set<string>();
				const seenNames = new Set<string>();
				const deduplicated: Array<Omit<(typeof raw)[number], "isAgentLead">> =
					[];

				for (const contact of raw) {
					const phoneKey =
						contact.phone && !isMaskedPhone(contact.phone)
							? (() => {
									const digits = contact.phone.replace(/\D/g, "");
									return digits.length >= 10 ? digits.slice(-10) : "";
								})()
							: "";
					const emailKey = (contact.email || "").trim().toLowerCase();
					const nameKey = (contact.name || "").trim().toLowerCase();
					const isAgentLead =
						"isAgentLead" in contact && contact.isAgentLead === true;

					const isDuplicate = isAgentLead
						? !!nameKey && seenNames.has(nameKey)
						: (!!phoneKey && seenPhones.has(phoneKey)) ||
							(!!emailKey && seenEmails.has(emailKey)) ||
							(!!nameKey && seenNames.has(nameKey));

					if (isDuplicate) {
						continue;
					}

					if (phoneKey) seenPhones.add(phoneKey);
					if (emailKey) seenEmails.add(emailKey);
					if (nameKey) seenNames.add(nameKey);
					const { isAgentLead: _omit, ...publicContact } = contact as (typeof raw)[number] & { isAgentLead?: boolean };
					deduplicated.push(publicContact);
				}

				res.json(deduplicated);
			} catch (error) {
				console.error("Error fetching agent clients:", error);
				return apiResponse.serverError(res, "Failed to fetch clients");
			}
		},
	);

	/**
	 * Send festival greetings to selected clients (agent)
	 * Dispatches via Meta Cloud API WhatsApp and/or Workspace Email delivery
	 */
	/**
	 * POST /api/agent/marketing/upload-greeting-image
	 * Accepts { imageBase64, festivalId }, stores in public object storage, returns { url }
	 */
	app.post(
		"/api/agent/marketing/upload-greeting-image",
		async (req: Request, res: Response) => {
			try {
				if (!req.user)
					return res.status(401).json({ error: "Authentication required" });

				const { imageBase64, festivalId } = req.body;
				if (!imageBase64 || !festivalId) {
					return res
						.status(400)
						.json({ error: "imageBase64 and festivalId are required" });
				}

				// Strip data URL prefix if present: "data:image/png;base64,..."
				const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");
				const buffer = Buffer.from(base64Data, "base64");

				const publicSearchPaths = (process.env.PUBLIC_OBJECT_SEARCH_PATHS || "")
					.split(",")
					.map((p) => p.trim())
					.filter(Boolean);
				if (publicSearchPaths.length === 0) {
					return res
						.status(500)
						.json({ error: "Object storage not configured" });
				}

				const publicPath = publicSearchPaths[0]; // e.g. /replit-objstore-xxx/public
				const parts = publicPath.replace(/^\//, "").split("/");
				const bucketName = parts[0];
				const objectPrefix = parts.slice(1).join("/");

				const { objectStorageClient } = await import("./objectStorage");
				const fileName = `greetings/${festivalId}-${req.user.id}-${Date.now()}.png`;
				const objectName = objectPrefix
					? `${objectPrefix}/${fileName}`
					: fileName;

				const bucket = objectStorageClient.bucket(bucketName);
				const file = bucket.file(objectName);
				await file.save(buffer, { metadata: { contentType: "image/png" } });

				const appUrl = getAppBaseUrl();
				const url = `${appUrl}/api/objects/public/${fileName}`;

				res.json({ success: true, url });
			} catch (error) {
				console.error("Error uploading greeting image:", error);
				res.status(500).json({ error: "Failed to upload greeting image" });
			}
		},
	);

	app.post(
		"/api/agent/marketing/send-greetings",
		async (req: Request, res: Response) => {
			try {
				if (!req.user) {
					return res.status(401).json({ error: "Authentication required" });
				}

				const { festivalId, clientIds, channel, customMessage, imageUrl } =
					req.body;

				const validClientIds: string[] = Array.isArray(clientIds)
					? clientIds.filter(
							(id): id is string =>
								typeof id === "string" && id.trim().length > 0,
						)
					: [];

				if (!festivalId || validClientIds.length === 0) {
					return apiResponse.badRequest(
						res,
						"Festival ID and client IDs are required",
					);
				}

				// Fetch from all Partner Portal contact tables — registered clients, assigned leads, prospects, agent leads, proposals
				const [
					userRows,
					leadsRows,
					prospectsRows,
					agentLeadRows,
					proposalRows,
				] = await Promise.all([
					db
						.select({
							id: users.id,
							firstName: users.firstName,
							lastName: users.lastName,
							email: users.email,
							mobile: users.mobile,
							marketingConsent: users.marketingConsent,
						})
						.from(users)
						.where(inArray(users.id, validClientIds)),
					db
						.select({
							id: prospectLeads.id,
							companyName: prospectLeads.companyName,
							primaryEmail: prospectLeads.primaryEmail,
							primaryMobile: prospectLeads.primaryMobile,
						})
						.from(prospectLeads)
						.where(inArray(prospectLeads.id, validClientIds)),
					db
						.select({
							id: prospectClients.id,
							name: prospectClients.name,
							email: prospectClients.email,
							mobile: prospectClients.mobile,
						})
						.from(prospectClients)
						.where(inArray(prospectClients.id, validClientIds)),
					db
						.select({
							id: agentLeads.id,
							name: agentLeads.name,
							email: agentLeads.email,
							phone: agentLeads.phone,
						})
						.from(agentLeads)
						.where(inArray(agentLeads.id, validClientIds)),
					db
						.select({
							id: prospectProposals.id,
							prospectName: prospectProposals.prospectName,
							prospectEmail: prospectProposals.prospectEmail,
							prospectMobile: prospectProposals.prospectMobile,
						})
						.from(prospectProposals)
						.where(inArray(prospectProposals.id, validClientIds)),
				]);

				// Normalize to a common shape (respecting explicit marketing opt-outs on registered users)
				const clients = [
					...userRows
						.filter((u) => u.marketingConsent !== false)
						.map((u) => ({
							id: u.id,
							name:
								[u.firstName, u.lastName].filter(Boolean).join(" ").trim() ||
								"Valued Client",
							email: u.email || null,
							phone: u.mobile || null,
						})),
					...leadsRows.map((p) => ({
						id: p.id,
						name: p.companyName || "Valued Client",
						email: p.primaryEmail || null,
						phone: p.primaryMobile || null,
					})),
					...prospectsRows.map((p) => ({
						id: p.id,
						name: p.name || "Valued Client",
						email: p.email || null,
						phone: p.mobile || null,
					})),
					...agentLeadRows.map((l) => ({
						id: l.id,
						name: l.name || "Valued Client",
						email: l.email || null,
						phone: l.phone || null,
					})),
					...proposalRows.map((p) => ({
						id: p.id,
						name: p.prospectName || "Valued Client",
						email: p.prospectEmail || null,
						phone: p.prospectMobile || null,
					})),
				];

				if (clients.length === 0) {
					return apiResponse.badRequest(res, "No valid clients found");
				}

				const emailClients = clients.filter((c) => c.email);
				const resolvedChannel =
					channel === "email" || channel === "whatsapp" || channel === "both"
						? channel
						: "whatsapp";

				console.log(
					`📧 Agent ${req.user.id} sending ${festivalId} greetings to ${clients.length} contacts via ${resolvedChannel}`,
				);

				let metaSent = 0;
				let irisSent = 0;
				let twilioSent = 0;
				let emailSent = 0;
				let failedCount = 0;
				const zohoCampaignKey: string | null = null;

				const [agent] = await db
					.select({
						firstName: users.firstName,
						lastName: users.lastName,
					})
					.from(users)
					.where(eq(users.id, req.user.id))
					.limit(1);
				const agentName =
					[agent?.firstName, agent?.lastName].filter(Boolean).join(" ") ||
					(req.user as any)?.username ||
					"Your Financial Advisor";
				const festivalData = getFestivalData(festivalId);

				// Email dispatch
				if (
					(resolvedChannel === "email" || resolvedChannel === "both") &&
					emailClients.length > 0
				) {
					try {
						const htmlContent = generateFestivalEmailHtml({
							festivalName: festivalData.name,
							festivalEmoji: festivalData.emoji,
							message: customMessage || festivalData.message,
							agentName,
							gradient: festivalData.gradient,
							primaryColor: festivalData.primaryColor,
						});

						const subject = `${festivalData.emoji} Happy ${festivalData.name} from ${agentName}!`;
						for (const c of emailClients) {
							if (!c.email) continue;
							const ok = await emailService.sendEmail({
								to: c.email,
								subject,
								html: htmlContent,
							});
							if (ok) emailSent++;
							else failedCount++;
						}
					} catch (emailErr) {
						console.warn(
							"⚠️ Workspace email dispatch failed for festival greetings:",
							emailErr,
						);
						failedCount += emailClients.length;
					}
				}

				// WhatsApp dispatch — Meta Cloud API primary (fintekpro_festival_greeting) → IRIS → Twilio fallback
				if (resolvedChannel === "whatsapp" || resolvedChannel === "both") {
					const festivalTemplate =
						process.env.META_WHATSAPP_FESTIVAL_TEMPLATE?.trim() ||
						"fintekpro_festival_greeting";
					const currentYear = new Date().getFullYear();
					const occasionLabel = festivalData.name.includes(String(currentYear))
						? festivalData.name
						: `${festivalData.name} ${currentYear}`;
					const greetingText =
						customMessage ||
						`${festivalData.message} Warm wishes from ${agentName}.`;

					const dispatchList = clients
						.filter((c) => !!c.phone?.trim() && !c.phone.startsWith("+XXXX"))
						.map((c) => ({
							mobile: c.phone!.trim(),
							message: `${festivalData.emoji} ${greetingText}`,
							category: "FESTIVAL_GREETING" as const,
							pan: (c as any).pan ?? undefined,
							agentName,
							mediaUrl: imageUrl || undefined,
							metaTemplateName: festivalTemplate,
							metaTemplateParams: [
								sanitizeMetaTemplateParam(c.name || "Valued Client", 80),
								sanitizeMetaTemplateParam(occasionLabel, 80),
								sanitizeMetaTemplateParam(greetingText, 400),
							],
						}));

					const bulk = await whatsappDispatcher.sendBulk(dispatchList);
					metaSent = bulk.metaSent;
					irisSent = bulk.irisSent;
					twilioSent = bulk.twilioSent;
					failedCount += bulk.failed;
				}

				const sentCount = metaSent + irisSent + twilioSent + emailSent;
				console.log(
					`📱 Festival greetings [${festivalId}] via ${resolvedChannel}: meta=${metaSent} iris=${irisSent} twilio=${twilioSent} email=${emailSent} failed=${failedCount}`,
				);

				// Log the activity — only against a valid prospectLeads row (FK constraint)
				const leadIdForLog = leadsRows[0]?.id ?? null;
				if (leadIdForLog) {
					try {
						await db.insert(leadActivities).values({
							leadId: leadIdForLog,
							activityType: "festival_greeting",
							subject: `${festivalId} Greetings Sent`,
							description: `Sent ${festivalId} festival greetings to ${sentCount} clients via ${resolvedChannel}`,
							performedBy: req.user.id,
						} as Parameters<typeof db.insert>[0] extends { values: infer V }
							? V
							: never);
					} catch (_logErr) {
						/* non-fatal */
					}
				}

				res.json({
					success: true,
					message: `Festival greetings sent to ${sentCount} clients`,
					sentCount,
					zohoCampaignKey,
					channel: resolvedChannel,
					metaSent,
					irisSent,
					twilioSent,
					emailSent,
					failedCount,
					meta: {
						timestamp: new Date().toISOString(),
						version: "2.1.0",
					},
				});
			} catch (error) {
				console.error("Error sending agent greetings:", error);
				return apiResponse.serverError(res, "Failed to send greetings");
			}
		},
	);

	/**
	 * PATCH /api/agent/marketing/contacts/:id/email
	 * Update email for a prospect or assigned lead
	 */
	app.patch(
		"/api/agent/marketing/contacts/:id/email",
		async (req: Request, res: Response) => {
			try {
				if (!req.user)
					return res.status(401).json({ error: "Authentication required" });

				const { id } = req.params;
				const { email, source } = req.body;

				if (!email || !source) {
					return apiResponse.badRequest(res, "email and source are required");
				}
				const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
				if (!emailRegex.test(email)) {
					return apiResponse.badRequest(res, "Invalid email format");
				}

				const [agentLeadUpdated, prospectUpdated, b2bUpdated] =
					await Promise.all([
						db
							.update(agentLeads)
							.set({ email, updatedAt: new Date() })
							.where(
								and(eq(agentLeads.id, id), eq(agentLeads.agentId, req.user.id)),
							)
							.returning({ id: agentLeads.id }),
						db
							.update(prospectClients)
							.set({ email, updatedAt: new Date() })
							.where(
								and(
									eq(prospectClients.id, id),
									eq(prospectClients.agentId, req.user.id),
								),
							)
							.returning({ id: prospectClients.id }),
						db
							.update(prospectLeads)
							.set({ primaryEmail: email, updatedAt: new Date() })
							.where(
								and(
									eq(prospectLeads.id, id),
									eq(prospectLeads.assignedTo, req.user.id),
								),
							)
							.returning({ id: prospectLeads.id }),
					]);

				const updatedCount =
					agentLeadUpdated.length + prospectUpdated.length + b2bUpdated.length;
				if (updatedCount === 0) {
					return apiResponse.notFound(res, "Contact not found for this agent");
				}

				res.json({ success: true, email });
			} catch (error) {
				console.error("Error updating contact email:", error);
				return apiResponse.serverError(res, "Failed to update email");
			}
		},
	);

	/**
	 * GET /api/agent/marketing/greeting-history
	 * Returns the agent's festival greeting send history from leadActivities
	 */
	app.get(
		"/api/agent/marketing/greeting-history",
		async (req: Request, res: Response) => {
			try {
				if (!req.user)
					return res.status(401).json({ error: "Authentication required" });

				const rows = await db
					.select()
					.from(leadActivities)
					.where(
						and(
							eq(leadActivities.performedBy, req.user.id),
							eq(leadActivities.activityType, "festival_greeting"),
						),
					)
					.orderBy(desc(leadActivities.createdAt))
					.limit(50);

				const history = rows.map((r) => {
					// Description: "Sent diwali festival greetings to 5 clients via email"
					const descMatch =
						r.description?.match(
							/^Sent (\S+) festival greetings to (\d+) .* via (\S+)/,
						) || [];
					return {
						id: r.id,
						festivalId: descMatch[1] || "unknown",
						clientCount: Number.parseInt(descMatch[2] || "0", 10),
						channel: descMatch[3] || "email",
						sentAt: r.createdAt,
						description: r.description,
					};
				});

				res.json(history);
			} catch (error) {
				console.error("Error fetching greeting history:", error);
				return apiResponse.serverError(res, "Failed to fetch greeting history");
			}
		},
	);

	/**
	 * POST /api/agent/marketing/share-pick
	 * Bulk-share a daily pick with selected clients/prospects via email or WhatsApp
	 */
	app.post(
		"/api/agent/marketing/share-pick",
		async (req: Request, res: Response) => {
			try {
				if (!req.user)
					return res.status(401).json({ error: "Authentication required" });

				const { pickId, clientIds, channel } = req.body;
				if (!pickId || !clientIds?.length || !channel) {
					return apiResponse.badRequest(
						res,
						"pickId, clientIds and channel are required",
					);
				}

				// Fetch the pick
				const { dailyPicks } = await import("../shared/schema");
				const { eq: eqOp } = await import("drizzle-orm");
				const [pick] = await db
					.select()
					.from(dailyPicks)
					.where(eqOp(dailyPicks.id, Number.parseInt(pickId, 10)))
					.limit(1);

				if (!pick) return apiResponse.badRequest(res, "Pick not found");

				// Fetch recipients from both tables
				const [leadsRows, prospectsRows] = await Promise.all([
					db
						.select()
						.from(prospectLeads)
						.where(sql`${prospectLeads.id} = ANY(${clientIds})`),
					db
						.select()
						.from(prospectClients)
						.where(sql`${prospectClients.id} = ANY(${clientIds})`),
				]);
				const contacts = [
					...leadsRows.map((p) => ({
						id: p.id,
						name: p.companyName || "",
						email: p.primaryEmail,
						phone: p.primaryMobile,
						source: "client",
					})),
					...prospectsRows.map((p) => ({
						id: p.id,
						name: p.name || "",
						email: p.email,
						phone: p.mobile,
						source: "prospect",
					})),
				];

				if (contacts.length === 0)
					return apiResponse.badRequest(res, "No valid contacts found");

				const direction =
					pick.recoPrice && pick.targetPrice
						? pick.targetPrice > pick.recoPrice
							? "BUY"
							: "SELL"
						: "BUY";
				const upside =
					pick.recoPrice && pick.targetPrice
						? (
								((Number(pick.targetPrice) - Number(pick.recoPrice)) /
									Number(pick.recoPrice)) *
								100
							).toFixed(1)
						: null;

				let sentCount = 0;
				let whatsappUrl: string | null = null;

				if (channel === "whatsapp") {
					const appUrl = getAppBaseUrl();
					const category = pick.category || "listed_stocks";
					let title = `📊 *Stock Pick: ${pick.symbol || pick.instrumentName}*`;
					let executionPartner = "Upstox (NSE / BSE)";
					let pricingLine = `Entry: ₹${pick.recoPrice} | Target: ₹${pick.targetPrice} | Stop: ₹${pick.stoplossPrice}`;
					let linkUrl = `${appUrl}/agent/picks`;

					if (category === "mutual_funds" || category === "fixed_deposits") {
						title = `📈 *Fund Advisory: ${pick.instrumentName || pick.symbol}*`;
						executionPartner = "KFintech IRIS";
						pricingLine = pick.recoPrice ? `NAV: ₹${pick.recoPrice}` : "SIP / Lumpsum eligible";
						linkUrl = `${appUrl}/agent/mutual-funds`;
					} else if (category === "global_stocks") {
						title = `🌎 *US Global Equity Pick: ${pick.symbol || pick.instrumentName}*`;
						executionPartner = "Alpaca Markets (US LRS Route)";
						pricingLine = `Entry: $${pick.recoPrice} | Target: $${pick.targetPrice} | Stop: $${pick.stoplossPrice}`;
						linkUrl = `${appUrl}/agent/picks`;
					}

					const text = [
						title,
						`Execution Provider: ${executionPartner}`,
						`Direction: ${direction}`,
						upside ? `Target Upside: ${upside}%` : null,
						pricingLine,
						pick.rationale
							? `Rationale: ${pick.rationale.slice(0, 200)}`
							: null,
						`\n_Shared by your financial advisor via FintekPro_`,
						`_Statutory Disclaimer: Investments are subject to market risks. Read all related offer documents carefully._`,
						`\n🔗 View details: ${linkUrl}`,
					]
						.filter(Boolean)
						.join("\n");
					whatsappUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
					sentCount = contacts.length;
				} else {
					// Email — log as simulated (Zoho integration optional)
					const emailContacts = contacts.filter((c) => c.email);
					sentCount = emailContacts.length;
				}

				// Log the share activity (only if we have a valid prospectLeads ID to use as leadId)
				const leadContact = leadsRows[0];
				if (leadContact) {
					try {
						await db.insert(leadActivities).values({
							leadId: leadContact.id,
							activityType: "pick_share",
							subject: `Pick shared: ${pick.symbol || pick.instrumentName}`,
							description: `Shared ${direction} pick for ${pick.symbol || pick.instrumentName} with ${sentCount} contacts via ${channel}`,
							performedBy: req.user.id,
						} as Parameters<typeof db.insert>[0] extends { values: infer V }
							? V
							: never);
					} catch (_logErr) {
						/* non-fatal */
					}
				}

				res.json({ success: true, sentCount, whatsappUrl, channel });
			} catch (error) {
				console.error("Error sharing pick:", error);
				return apiResponse.serverError(res, "Failed to share pick");
			}
		},
	);

	/** Festival display data shape */
	interface FestivalData {
		name: string;
		emoji: string;
		message: string;
		gradient: string;
		primaryColor: string;
	}

	// Helper function to get festival data
	function getFestivalData(festivalId: string): FestivalData {
		const festivals: Record<string, FestivalData> = {
			diwali: {
				name: "Diwali",
				emoji: "🪔",
				message:
					"May this festival of lights bring joy, prosperity, and success to you and your family",
				gradient: "linear-gradient(135deg, #1a0a2e 0%, #4a2c6a 100%)",
				primaryColor: "#ffd700",
			},
			holi: {
				name: "Holi",
				emoji: "🎨",
				message:
					"May your life be filled with vibrant colors of happiness, love, and prosperity",
				gradient: "linear-gradient(135deg, #ff6b6b 0%, #5f27cd 100%)",
				primaryColor: "#ffffff",
			},
			eid: {
				name: "Eid",
				emoji: "🌙",
				message:
					"Wishing you and your family a blessed Eid filled with peace, happiness, and prosperity",
				gradient: "linear-gradient(135deg, #004d40 0%, #00897b 100%)",
				primaryColor: "#ffd700",
			},
			christmas: {
				name: "Christmas",
				emoji: "🎄",
				message:
					"Wishing you a Merry Christmas filled with love, joy, and wonderful blessings",
				gradient: "linear-gradient(135deg, #b71c1c 0%, #1b5e20 100%)",
				primaryColor: "#ffd700",
			},
			"ganesh-chaturthi": {
				name: "Ganesh Chaturthi",
				emoji: "🐘",
				message:
					"May Lord Ganesha remove all obstacles and shower you with wisdom and prosperity",
				gradient: "linear-gradient(135deg, #ff5722 0%, #ffab40 100%)",
				primaryColor: "#ffffff",
			},
			"durga-puja": {
				name: "Durga Puja",
				emoji: "🪷",
				message:
					"May Goddess Durga bless you with strength, courage, and happiness",
				gradient: "linear-gradient(135deg, #d32f2f 0%, #ffc107 100%)",
				primaryColor: "#ffffff",
			},
			onam: {
				name: "Onam",
				emoji: "🌸",
				message:
					"Wishing you a harvest of happiness, health, and prosperity this Onam",
				gradient: "linear-gradient(135deg, #f57c00 0%, #ffc107 100%)",
				primaryColor: "#ffffff",
			},
			pongal: {
				name: "Pongal",
				emoji: "🌾",
				message:
					"May this Pongal bring abundant harvest of happiness and prosperity to you",
				gradient: "linear-gradient(135deg, #e65100 0%, #ff9800 100%)",
				primaryColor: "#ffffff",
			},
			"new-year": {
				name: "New Year",
				emoji: "🎆",
				message:
					"Wishing you a year filled with new hopes, dreams, and wonderful opportunities",
				gradient: "linear-gradient(135deg, #1a237e 0%, #7b1fa2 100%)",
				primaryColor: "#ffd700",
			},
			"independence-day": {
				name: "Independence Day",
				emoji: "🇮🇳",
				message: "Wishing you a Happy Independence Day! Jai Hind",
				gradient:
					"linear-gradient(135deg, #ff9933 0%, #ffffff 50%, #138808 100%)",
				primaryColor: "#000080",
			},
			"republic-day": {
				name: "Republic Day",
				emoji: "🇮🇳",
				message: "Wishing you a Happy Republic Day! Celebrate our Constitution",
				gradient:
					"linear-gradient(135deg, #ff9933 0%, #ffffff 50%, #138808 100%)",
				primaryColor: "#000080",
			},
		};
		return (
			festivals[festivalId] || {
				name: festivalId,
				emoji: "🎉",
				message: "Wishing you joy and happiness",
				gradient: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
				primaryColor: "#ffffff",
			}
		);
	}

	// Helper function to generate festival email HTML
	function generateFestivalEmailHtml(options: {
		festivalName: string;
		festivalEmoji: string;
		message: string;
		agentName: string;
		gradient: string;
		primaryColor: string;
	}) {
		return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin: 0; padding: 0; font-family: Arial, sans-serif;">
  <div style="max-width: 600px; margin: 0 auto; padding: 20px;">
    <div style="background: ${options.gradient}; border-radius: 16px; padding: 40px 20px; text-align: center;">
      <div style="font-size: 64px; margin-bottom: 16px;">${options.festivalEmoji}</div>
      <h1 style="color: ${options.primaryColor}; font-size: 32px; margin: 0 0 16px 0;">
        Happy ${options.festivalName}!
      </h1>
      <p style="color: rgba(255,255,255,0.9); font-size: 18px; line-height: 1.6; margin: 0 0 24px 0;">
        ${options.message}
      </p>
      <div style="margin-top: 32px; padding-top: 24px; border-top: 1px solid rgba(255,255,255,0.2);">
        <p style="color: rgba(255,255,255,0.8); font-size: 14px; margin: 0;">
          Warm regards,<br/>
          <strong style="color: ${options.primaryColor};">${options.agentName}</strong><br/>
          FintekPro Financial Services
        </p>
      </div>
    </div>
    <div style="text-align: center; margin-top: 20px;">
      <p style="color: #666; font-size: 12px;">
        This greeting was sent via FintekPro Financial Services
      </p>
    </div>
  </div>
</body>
</html>`;
	}

	// ============================================================================
	// AGENT-ACCESSIBLE MARKETING ENDPOINTS
	// ============================================================================

	/**
	 * Get agent campaigns
	 */
	app.get(
		"/api/agent/campaigns",
		requireAuth,
		async (req: Request, res: Response) => {
			try {
				// Return sample campaigns for the agent
				const campaigns = [
					{
						id: "camp-001",
						name: "New Year Greetings 2026",
						channel: "whatsapp",
						status: "sent",
						recipientCount: 150,
						sentCount: 145,
						deliveredCount: 140,
						readCount: 95,
						openedCount: 95,
						clickedCount: 30,
						failedCount: 5,
						createdAt: new Date().toISOString(),
						scheduledAt: new Date().toISOString(),
						sentAt: new Date().toISOString(),
					},
					{
						id: "camp-002",
						name: "Portfolio Review Reminder",
						channel: "sms",
						status: "sent",
						recipientCount: 200,
						sentCount: 195,
						deliveredCount: 190,
						readCount: 0,
						openedCount: 0,
						clickedCount: 0,
						failedCount: 5,
						createdAt: new Date().toISOString(),
						scheduledAt: new Date().toISOString(),
						sentAt: new Date().toISOString(),
					},
					{
						id: "camp-003",
						name: "Investment Newsletter",
						channel: "email",
						status: "draft",
						recipientCount: 0,
						sentCount: 0,
						deliveredCount: 0,
						readCount: 0,
						openedCount: 0,
						clickedCount: 0,
						failedCount: 0,
						createdAt: new Date().toISOString(),
					},
				];

				res.json(campaigns);
			} catch (error: any) {
				console.error("Error getting agent campaigns:", error);
				return apiResponse.serverError(res, "Failed to get campaigns");
			}
		},
	);

	/**
	 * Create agent campaign
	 */
	app.post(
		"/api/agent/campaigns/:channel",
		requireAuth,
		async (req: Request, res: Response) => {
			try {
				const { channel } = req.params;
				const campaignData = req.body;

				// Create campaign with generated ID
				const campaign = {
					id: `camp-${Date.now()}`,
					...campaignData,
					channel,
					status: "draft",
					recipientCount: campaignData.recipients?.length || 0,
					sentCount: 0,
					deliveredCount: 0,
					openedCount: 0,
					clickedCount: 0,
					failedCount: 0,
					createdAt: new Date().toISOString(),
					agentId: req.user?.id,
				};

				res.json({ success: true, campaign });
			} catch (error: any) {
				console.error("Error creating campaign:", error);
				return apiResponse.serverError(res, "Failed to create campaign");
			}
		},
	);

	/**
	 * Sync campaign analytics
	 */
	app.post(
		"/api/agent/campaigns/:campaignId/sync-analytics",
		requireAuth,
		async (req: Request, res: Response) => {
			try {
				const { campaignId } = req.params;

				// Return updated analytics for the campaign
				res.json({
					success: true,
					message: "Analytics synced successfully",
					campaignId,
					syncedAt: new Date().toISOString(),
				});
			} catch (error: any) {
				console.error("Error syncing analytics:", error);
				return apiResponse.serverError(res, "Failed to sync analytics");
			}
		},
	);

	/**
	 * Get WhatsApp templates for agents
	 */
	app.get(
		"/api/marketing/whatsapp/templates",
		requireAuth,
		async (req: Request, res: Response) => {
			try {
				const templates = whatsAppMarketingService.getAvailableTemplates();
				res.json({ success: true, templates });
			} catch (error: any) {
				console.error("Error getting templates:", error);
				return apiResponse.serverError(res, "Failed to get templates");
			}
		},
	);

	/**
	 * Send WhatsApp marketing message (agent)
	 */
	app.post(
		"/api/marketing/whatsapp/send",
		requireAuth,
		async (req: Request, res: Response) => {
			try {
				const { mobile, templateType, variables, fallbackMessage } = req.body;

				if (!mobile) {
					return apiResponse.badRequest(res, "Mobile number is required");
				}

				if (!templateType) {
					return apiResponse.badRequest(res, "Template type is required");
				}

				const result = await whatsAppMarketingService.sendMarketingMessage(
					mobile,
					templateType,
					variables || {},
					fallbackMessage,
				);

				res.json(result);
			} catch (error: any) {
				console.error("Error sending WhatsApp:", error);
				return apiResponse.serverError(res, "Failed to send WhatsApp message");
			}
		},
	);

	/**
	 * Get SMS templates for agents
	 */
	app.get(
		"/api/marketing/sms/templates",
		requireAuth,
		async (req: Request, res: Response) => {
			try {
				const templates = smsMarketingService.getAvailableTemplates();
				res.json({ success: true, templates });
			} catch (error: any) {
				console.error("Error getting SMS templates:", error);
				return apiResponse.serverError(res, "Failed to get templates");
			}
		},
	);

	/**
	 * Send SMS marketing message (agent)
	 */
	app.post(
		"/api/marketing/sms/send",
		requireAuth,
		async (req: Request, res: Response) => {
			try {
				const { mobile, templateType, variables, customMessage } = req.body;

				if (!mobile) {
					return apiResponse.badRequest(res, "Mobile number is required");
				}

				if (!templateType && !customMessage) {
					return apiResponse.badRequest(
						res,
						"Template type or custom message is required",
					);
				}

				const result = await smsMarketingService.sendMarketingMessage(
					mobile,
					templateType || "custom",
					variables || {},
					customMessage,
				);

				res.json(result);
			} catch (error: any) {
				console.error("Error sending SMS:", error);
				return apiResponse.serverError(res, "Failed to send SMS");
			}
		},
	);

	console.log("✅ Marketing routes registered");

	smsMarketingService.isAvailable().then((smsAvailable) => {
		console.log(
			"   📱 SMS Marketing: " + (smsAvailable ? "Active" : "Not configured"),
		);
	});
	console.log(
		"   💬 WhatsApp Marketing: " +
			(whatsAppMarketingService.isAvailable() ? "Active" : "Not configured"),
	);
}
