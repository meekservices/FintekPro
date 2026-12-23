/**
 * CA Cockpit Triage, Global Quick Search (`⌘K`), Client 360° Prefill,
 * and 3-Way Reconciliation Working Paper Lock Service.
 *
 * Strictly uses Drizzle ORM and masks all PANs before returning DTOs.
 */

import { and, asc, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { db } from "../db";
import {
	agentItrCases,
	caClientCarryForwardItems,
	caClientForeignLotDisposals,
	caClientForeignLots,
	caCompanyEntities,
	caEntityDscTokens,
	caEntityNotices,
	caIndividualClients,
	caPbcDocumentRequests,
	caWorkingPapers,
} from "@shared/schema";
import { caFirmGovernanceService } from "./ca-firm-governance-service";
import { caAssuranceService } from "./ca-assurance-service";
import { maskDetectedPan } from "../core/ca-form16-and-domestic-cg-engine";
import { logger } from "../logger";

export interface StatutoryMilestone {
	id: string;
	date: string;
	title: string;
	regime: string;
	priority: "CRITICAL" | "HIGH" | "MEDIUM";
}

function buildStatutoryMilestones(): StatutoryMilestone[] {
	return [
		{
			id: "fast-ds-2026",
			date: "2026-12-31",
			title: "FAST-DS 2026 Form 1 & Revised/Belated ITR (AY 2026-27) u/s 139(4)/(5)",
			regime: "DIRECT_TAX",
			priority: "CRITICAL",
		},
		{
			id: "adv-tax-q4-2027",
			date: "2027-03-15",
			title: "Advance Tax Q4 (100% cumulative) — FY 2026-27",
			regime: "ADVANCE_TAX",
			priority: "HIGH",
		},
		{
			id: "sft-tds-q4-2027",
			date: "2027-05-31",
			title: "TDS Q4 (24Q/26Q/27Q) & SFT Reporting",
			regime: "TDS_TCS",
			priority: "HIGH",
		},
		{
			id: "itr-non-audit-2027",
			date: "2027-07-31",
			title: "Non-Audit ITR Due Date u/s 139(1) — AY 2027-28",
			regime: "DIRECT_TAX",
			priority: "MEDIUM",
		},
	];
}

export class CACockpitTriageService {
	/**
	 * Aggregates live triage metrics, pipeline funnel counts, urgent deadlines,
	 * pending consents, open PBCs, notices, and expiring DSC tokens for the CA Overview Cockpit.
	 */
	async getCockpitSummary(
		partnerId: string,
		userId?: string,
		assessmentYear = "2026-27",
	) {
		const startMs = Date.now();
		const caIdMatch = userId
			? or(eq(agentItrCases.caId, userId), eq(agentItrCases.caId, partnerId))
			: eq(agentItrCases.caId, partnerId);

		const [
			casesRows,
			indClientsRows,
			pbcRows,
			cfOpenRows,
			noticeRows,
			dscRows,
		] = await Promise.all([
			db
				.select({
					id: agentItrCases.id,
					status: agentItrCases.status,
					assessmentYear: agentItrCases.assessmentYear,
					itrFormType: agentItrCases.itrFormType,
					priority: agentItrCases.priority,
				})
				.from(agentItrCases)
				.where(caIdMatch)
				.catch(() => []),
			db
				.select({
					id: caIndividualClients.id,
					fullName: caIndividualClients.fullName,
					maskedPan: caIndividualClients.maskedPan,
					consentStatus: caIndividualClients.consentStatus,
					updatedAt: caIndividualClients.updatedAt,
				})
				.from(caIndividualClients)
				.where(eq(caIndividualClients.caPartnerId, partnerId))
				.orderBy(desc(caIndividualClients.updatedAt))
				.catch(() => []),
			db
				.select({
					id: caPbcDocumentRequests.id,
					clientName: caPbcDocumentRequests.clientName,
					assessmentOrFy: caPbcDocumentRequests.assessmentOrFy,
					dueDate: caPbcDocumentRequests.dueDate,
					status: caPbcDocumentRequests.status,
					escalationLevel: caPbcDocumentRequests.escalationLevel,
					requestedDocuments: caPbcDocumentRequests.requestedDocuments,
				})
				.from(caPbcDocumentRequests)
				.where(eq(caPbcDocumentRequests.caPartnerId, partnerId))
				.orderBy(asc(caPbcDocumentRequests.dueDate))
				.catch(() => []),
			db
				.select({
					id: caClientCarryForwardItems.id,
					individualClientId: caClientCarryForwardItems.individualClientId,
					companyEntityId: caClientCarryForwardItems.companyEntityId,
					title: caClientCarryForwardItems.title,
					category: caClientCarryForwardItems.category,
					priority: caClientCarryForwardItems.priority,
					targetTaxYear: caClientCarryForwardItems.targetTaxYear,
					dueDate: caClientCarryForwardItems.dueDate,
				})
				.from(caClientCarryForwardItems)
				.where(
					and(
						eq(caClientCarryForwardItems.caPartnerId, partnerId),
						eq(caClientCarryForwardItems.status, "OPEN"),
					),
				)
				.orderBy(asc(caClientCarryForwardItems.dueDate))
				.catch(() => []),
			db
				.select({
					id: caEntityNotices.id,
					regime: caEntityNotices.regime,
					noticeSection: caEntityNotices.noticeSection,
					responseDueDate: caEntityNotices.responseDueDate,
					demandAmount: caEntityNotices.demandAmount,
					status: caEntityNotices.status,
				})
				.from(caEntityNotices)
				.where(
					and(
						eq(caEntityNotices.caPartnerId, partnerId),
						inArray(caEntityNotices.status, [
							"OPEN",
							"DRAFTING",
							"HEARING_SCHEDULED",
						]),
					),
				)
				.orderBy(asc(caEntityNotices.responseDueDate))
				.catch(() => []),
			db
				.select({
					id: caEntityDscTokens.id,
					holderName: caEntityDscTokens.holderName,
					validTo: caEntityDscTokens.validTo,
					custodyStatus: caEntityDscTokens.custodyStatus,
				})
				.from(caEntityDscTokens)
				.where(eq(caEntityDscTokens.partnerId, partnerId))
				.catch(() => []),
		]);

		const funnel = {
			pbcPending: 0,
			inReviewAndRecon: 0,
			draftReady: 0,
			filedAndVerified: 0,
			total: casesRows.length,
		};
		for (const c of casesRows) {
			if (c.status === "initiated" || c.status === "documents_pending") {
				funnel.pbcPending++;
			} else if (
				c.status === "documents_received" ||
				c.status === "under_review" ||
				c.status === "ca_assigned"
			) {
				funnel.inReviewAndRecon++;
			} else if (c.status === "processing") {
				funnel.draftReady++;
			} else if (
				c.status === "filed" ||
				c.status === "acknowledged" ||
				c.status === "completed"
			) {
				funnel.filedAndVerified++;
			}
		}

		const pendingConsents = indClientsRows.filter(
			(c) => c.consentStatus === "PENDING_CONSENT",
		);
		const todayIso = new Date().toISOString().split("T")[0];
		const openPbc = pbcRows.filter((p) => p.status !== "COMPLETED");
		const overduePbc = openPbc.filter((p) => p.dueDate < todayIso);

		const dscCutoffMs = Date.now() + 45 * 86_400_000;
		const expiringDscs = dscRows.filter((d) => {
			const ts = new Date(d.validTo).getTime();
			return Number.isFinite(ts) && ts <= dscCutoffMs;
		});

		const openCases =
			funnel.pbcPending + funnel.inReviewAndRecon + funnel.draftReady;

		logger.info("CA_COCKPIT_SUMMARY_FETCHED", {
			event: "CA_COCKPIT_SUMMARY_FETCHED",
			user_id: userId || partnerId,
			latency_ms: Date.now() - startMs,
			status: "success",
		});

		return {
			assessmentYear,
			badges: {
				openCases,
				pendingConsents: pendingConsents.length,
				openPbc: openPbc.length,
				openNotices: noticeRows.length,
				openTaxMemoryAlerts: cfOpenRows.length,
			},
			funnel,
			statutoryMilestones: buildStatutoryMilestones(),
			taxMemoryAlerts: cfOpenRows.slice(0, 8),
			pendingConsents: pendingConsents.slice(0, 5),
			urgentPbc: openPbc.slice(0, 5).map((p) => {
				const docs = p.requestedDocuments || [];
				return {
					id: p.id,
					clientName: p.clientName,
					assessmentOrFy: p.assessmentOrFy,
					dueDate: p.dueDate,
					status: p.status,
					escalationLevel: p.escalationLevel,
					receivedCount: docs.filter((d) => d.received).length,
					totalDocs: docs.length,
					isOverdue: p.dueDate < todayIso,
				};
			}),
			overduePbcCount: overduePbc.length,
			openNotices: noticeRows.slice(0, 5),
			expiringDscs: expiringDscs.slice(0, 5),
			totalIndividualClients: indClientsRows.length,
		};
	}

	/**
	 * Global `⌘K` search across individual clients, company entities, and tax cases.
	 */
	async quickSearch(partnerId: string, userId: string | undefined, q: string) {
		const term = q.trim();
		const pattern = term ? `%${term}%` : "%";
		const caIdMatch = userId
			? or(eq(agentItrCases.caId, userId), eq(agentItrCases.caId, partnerId))
			: eq(agentItrCases.caId, partnerId);

		const [individuals, companies, cases] = await Promise.all([
			db
				.select({
					id: caIndividualClients.id,
					fullName: caIndividualClients.fullName,
					maskedPan: caIndividualClients.maskedPan,
					taxpayerCategory: caIndividualClients.taxpayerCategory,
					residentialStatus: caIndividualClients.residentialStatus,
					consentStatus: caIndividualClients.consentStatus,
					email: caIndividualClients.email,
					mobile: caIndividualClients.mobile,
					clientUserId: caIndividualClients.clientUserId,
					defaultItrForm: caIndividualClients.defaultItrForm,
					assessmentYear: caIndividualClients.assessmentYear,
				})
				.from(caIndividualClients)
				.where(
					and(
						eq(caIndividualClients.caPartnerId, partnerId),
						term
							? or(
									ilike(caIndividualClients.fullName, pattern),
									ilike(caIndividualClients.maskedPan, pattern),
									ilike(caIndividualClients.email, pattern),
								)
							: undefined,
					),
				)
				.limit(8)
				.catch(() => []),
			db
				.select({
					id: caCompanyEntities.id,
					legalName: caCompanyEntities.legalName,
					entityType: caCompanyEntities.entityType,
					maskedPan: caCompanyEntities.maskedPan,
					pan: caCompanyEntities.pan,
					cinOrLlpin: caCompanyEntities.cinOrLlpin,
					registeredState: caCompanyEntities.registeredState,
				})
				.from(caCompanyEntities)
				.where(
					and(
						eq(caCompanyEntities.caPartnerId, partnerId),
						term
							? or(
									ilike(caCompanyEntities.legalName, pattern),
									ilike(caCompanyEntities.maskedPan, pattern),
									ilike(caCompanyEntities.cinOrLlpin, pattern),
								)
							: undefined,
					),
				)
				.limit(8)
				.catch(() => []),
			db
				.select({
					id: agentItrCases.id,
					assessmentYear: agentItrCases.assessmentYear,
					itrFormType: agentItrCases.itrFormType,
					status: agentItrCases.status,
					priority: agentItrCases.priority,
					clientId: agentItrCases.clientId,
				})
				.from(agentItrCases)
				.where(
					and(
						caIdMatch,
						term
							? or(
									ilike(agentItrCases.itrFormType, pattern),
									ilike(agentItrCases.assessmentYear, pattern),
									ilike(agentItrCases.status, pattern),
								)
							: undefined,
					),
				)
				.orderBy(desc(agentItrCases.updatedAt))
				.limit(8)
				.catch(() => []),
		]);

		return {
			individuals,
			companies: companies.map((c) => ({
				id: c.id,
				legalName: c.legalName,
				entityType: c.entityType,
				maskedPan: c.maskedPan || maskDetectedPan(c.pan),
				cinOrLlpin: c.cinOrLlpin,
				registeredState: c.registeredState,
			})),
			cases,
		};
	}

	/**
	 * Aggregates unified Client 360° data for either an individual client or company entity,
	 * including cases, PBC requests, working papers, and Tax Memory capital-gain prefill totals.
	 */
	async getClient360Prefill(
		partnerId: string,
		userId: string | undefined,
		params: {
			ownerType: "individual" | "company";
			ownerId: string;
			assessmentYear: string;
		},
	) {
		const isInd = params.ownerType === "individual";
		let profile: {
			ownerType: "individual" | "company";
			id: string;
			name: string;
			maskedPan: string;
			category: string;
			residentialStatus: string;
			consentStatus: string;
			email: string | null;
			mobile: string | null;
			clientUserId: string | null;
		} | null = null;

		if (isInd) {
			const [row] = await db
				.select()
				.from(caIndividualClients)
				.where(
					and(
						eq(caIndividualClients.caPartnerId, partnerId),
						eq(caIndividualClients.id, params.ownerId),
					),
				)
				.limit(1);
			if (row) {
				profile = {
					ownerType: "individual",
					id: row.id,
					name: row.fullName,
					maskedPan: row.maskedPan,
					category: row.taxpayerCategory,
					residentialStatus: row.residentialStatus,
					consentStatus: row.consentStatus,
					email: row.email,
					mobile: row.mobile,
					clientUserId: row.clientUserId,
				};
			}
		} else {
			const [row] = await db
				.select()
				.from(caCompanyEntities)
				.where(
					and(
						eq(caCompanyEntities.caPartnerId, partnerId),
						eq(caCompanyEntities.id, params.ownerId),
					),
				)
				.limit(1);
			if (row) {
				profile = {
					ownerType: "company",
					id: row.id,
					name: row.legalName,
					maskedPan: row.maskedPan || maskDetectedPan(row.pan),
					category: row.entityType,
					residentialStatus: "RESIDENT",
					consentStatus: "ACTIVE",
					email: null,
					mobile: null,
					clientUserId: row.clientUserId,
				};
			}
		}

		if (!profile) return null;

		const caIdMatch = userId
			? or(eq(agentItrCases.caId, userId), eq(agentItrCases.caId, partnerId))
			: eq(agentItrCases.caId, partnerId);

		const [cases, pbcRequests, workingPapers, lots, cfItems] = await Promise.all([
			profile.clientUserId
				? db
						.select()
						.from(agentItrCases)
						.where(
							and(caIdMatch, eq(agentItrCases.clientId, profile.clientUserId)),
						)
						.orderBy(desc(agentItrCases.createdAt))
						.catch(() => [])
				: Promise.resolve([]),
			db
				.select()
				.from(caPbcDocumentRequests)
				.where(
					and(
						eq(caPbcDocumentRequests.caPartnerId, partnerId),
						isInd
							? eq(caPbcDocumentRequests.individualClientId, params.ownerId)
							: eq(caPbcDocumentRequests.companyEntityId, params.ownerId),
					),
				)
				.orderBy(desc(caPbcDocumentRequests.createdAt))
				.catch(() => []),
			db
				.select()
				.from(caWorkingPapers)
				.where(
					and(
						eq(caWorkingPapers.caPartnerId, partnerId),
						isInd
							? eq(caWorkingPapers.clientName, profile.name)
							: eq(caWorkingPapers.entityId, params.ownerId),
					),
				)
				.orderBy(desc(caWorkingPapers.createdAt))
				.catch(() => []),
			db
				.select({ id: caClientForeignLots.id })
				.from(caClientForeignLots)
				.where(
					and(
						eq(caClientForeignLots.caPartnerId, partnerId),
						isInd
							? eq(caClientForeignLots.individualClientId, params.ownerId)
							: eq(caClientForeignLots.companyEntityId, params.ownerId),
					),
				)
				.catch(() => []),
			db
				.select({
					id: caClientCarryForwardItems.id,
					status: caClientCarryForwardItems.status,
					title: caClientCarryForwardItems.title,
					priority: caClientCarryForwardItems.priority,
					dueDate: caClientCarryForwardItems.dueDate,
				})
				.from(caClientCarryForwardItems)
				.where(
					and(
						eq(caClientCarryForwardItems.caPartnerId, partnerId),
						isInd
							? eq(caClientCarryForwardItems.individualClientId, params.ownerId)
							: eq(caClientCarryForwardItems.companyEntityId, params.ownerId),
					),
				)
				.catch(() => []),
		]);

		let stcgInr = 0;
		let ltcgInr = 0;
		if (lots.length > 0) {
			const disposals = await db
				.select({
					gainInr: caClientForeignLotDisposals.gainInr,
					indiaTerm: caClientForeignLotDisposals.indiaTerm,
					taxYear: caClientForeignLotDisposals.taxYear,
				})
				.from(caClientForeignLotDisposals)
				.where(
					inArray(
						caClientForeignLotDisposals.lotId,
						lots.map((l) => l.id),
					),
				)
				.catch(() => []);
			for (const d of disposals) {
				const gain = Number(d.gainInr || 0);
				if (d.indiaTerm === "ST") stcgInr += gain;
				else ltcgInr += gain;
			}
		}

		const activeCase =
			cases.find((c) => c.assessmentYear === params.assessmentYear) ||
			cases[0] ||
			null;

		return {
			profile,
			assessmentYear: params.assessmentYear,
			cases: cases.map((c) => ({
				id: c.id,
				assessmentYear: c.assessmentYear,
				itrFormType: c.itrFormType,
				filingType: c.filingType,
				status: c.status,
				priority: c.priority,
				itrAcknowledgementNo: c.itrAcknowledgementNo,
				taxRegime: c.taxRegime,
				salaryIncome: Number(c.salaryIncome || 0),
				interestIncome: Number(c.interestIncome || 0),
				dividendIncome: Number(c.dividendIncome || 0),
				capitalGainsStcg: Number(c.capitalGainsStcg || 0),
				capitalGainsLtcg: Number(c.capitalGainsLtcg || 0),
				tdsPaid: Number(c.tdsPaid || 0),
			})),
			pbcRequests,
			workingPapers,
			taxMemorySummary: {
				totalLots: lots.length,
				openAlertsCount: cfItems.filter((i) => i.status === "OPEN").length,
				openAlerts: cfItems.filter((i) => i.status === "OPEN").slice(0, 5),
				foreignDisposalStcgInr: Math.round(stcgInr),
				foreignDisposalLtcgInr: Math.round(ltcgInr),
			},
			reconPrefill: {
				salary: activeCase ? Number(activeCase.salaryIncome || 0) : 0,
				domesticDividends: activeCase
					? Number(activeCase.dividendIncome || 0)
					: 0,
				savingsInterest: activeCase
					? Number(activeCase.interestIncome || 0)
					: 0,
				stcg:
					(activeCase ? Number(activeCase.capitalGainsStcg || 0) : 0) +
					Math.round(stcgInr),
				ltcg:
					(activeCase ? Number(activeCase.capitalGainsLtcg || 0) : 0) +
					Math.round(ltcgInr),
				tdsTotal: activeCase ? Number(activeCase.tdsPaid || 0) : 0,
			},
		};
	}

	/**
	 * Saves a signed-off 3-Way AIS/TIS/26AS Reconciliation report into `ca_working_papers`
	 * and immediately applies the 8-year WORM retention lock.
	 */
	async lockReconReportToWorkingPapers(
		partnerId: string,
		uploadedBy: string,
		input: {
			assessmentYear: string;
			clientName: string;
			caseId?: string;
			individualClientId?: string;
			companyEntityId?: string;
			report: Record<string, unknown>;
			notes?: string;
		},
	) {
		const startMs = Date.now();
		const serialized = JSON.stringify(input.report);
		const wp = await caFirmGovernanceService.addWorkingPaper(partnerId, {
			clientName: input.clientName,
			financialYear: `AY ${input.assessmentYear}`,
			folderSection: "TAX_COMPUTATION",
			indexCode: "RECON-3WAY",
			title: `3-Way AIS/TIS/26AS Recon (AY ${input.assessmentYear})`,
			fileName: `3way-recon-AY${input.assessmentYear}.json`,
			mimeType: "application/json",
			fileSizeBytes: Buffer.byteLength(serialized, "utf8"),
			uploadedBy,
			caseId: input.caseId,
			entityId: input.companyEntityId,
			notes: input.notes || "Locked 3-Way Reconciliation snapshot",
		});

		const locked = await caFirmGovernanceService.lockWorkingPaperWorm(
			partnerId,
			wp.id,
		);

		try {
			await caAssuranceService.appendWormAuditEvent(partnerId, {
				actorUserId: uploadedBy,
				eventType: "RECON_WORKPAPER_LOCKED",
				entityType: "WORKING_PAPER",
				entityId: locked.id,
				inputContext: {
					assessmentYear: input.assessmentYear,
					clientName: input.clientName,
					caseId: input.caseId || null,
				},
				outputSummary: `3-Way AIS/TIS/26AS reconciliation locked to 8-year working papers for ${input.clientName} (AY ${input.assessmentYear})`,
				modelVersion: "CA_THREE_WAY_RECON_V1.0",
			});
		} catch {
			// Non-blocking audit fallback
		}

		logger.info("CA_RECON_WORKPAPER_LOCKED", {
			event: "CA_RECON_WORKPAPER_LOCKED",
			user_id: uploadedBy,
			working_paper_id: locked.id,
			latency_ms: Date.now() - startMs,
			status: "success",
		});

		return locked;
	}
}

export const caCockpitTriageService = new CACockpitTriageService();
