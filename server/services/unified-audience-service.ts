import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import {
	agentLeads,
	clientAgentRelationships,
	kycVault,
	portfolios,
	prospectClients,
	prospectLeads,
	prospectProposals,
	users,
} from "@shared/schema";
import {
	type UnifiedAudienceOrigin,
	deduplicateUnifiedAudience,
} from "../core/marketing-guardrails";
import { db } from "../db";
import { logger } from "../logger";

export interface UnifiedAudienceMember {
	id: string;
	name: string;
	firstName: string;
	lastName: string;
	email: string;
	phone: string;
	pan: string;
	origin: UnifiedAudienceOrigin;
	source: string;
	isProspect: boolean;
	status: string;
	clientType: string;
	kycStatus: string;
	riskProfile: string;
	clientCategory: "retail" | "hni" | "shni" | "bhni" | "corporate";
	totalPortfolioValue: number;
	potentialValue: number;
	score: number;
	companyName?: string;
	leadQuality?: string | null;
	marketingConsent?: boolean | null;
	isActive: boolean;
	createdAt: Date | null;
	updatedAt: Date | null;
}

export interface GetAgentAudienceOptions {
	includeProspects?: boolean;
	includeProposals?: boolean;
	respectRegisteredOptOut?: boolean;
	enrichPortfolioAndKyc?: boolean;
}

/**
 * Purpose: Split a full display name into firstName and lastName safely.
 * Inputs: fullName - raw name string (nullable), fallback - default firstName.
 * Outputs: { firstName, lastName }.
 * Edge cases: Collapses extra whitespace; single-word names yield empty lastName.
 */
function splitName(
	fullName?: string | null,
	fallback = "Contact",
): { firstName: string; lastName: string } {
	const cleaned = (fullName || "").trim().replace(/\s+/g, " ");
	if (!cleaned) return { firstName: fallback, lastName: "" };
	const parts = cleaned.split(" ");
	return {
		firstName: parts[0] || fallback,
		lastName: parts.slice(1).join(" "),
	};
}

/**
 * Single source of truth for loading and deduplicating an agent/partner's audience
 * across registered clients, hand-picked agent leads, wizard prospects, assigned B2B
 * leads, and optional proposal contacts.
 */
class UnifiedAudienceService {
	/**
	 * Purpose: Load and deduplicate all contacts assigned to a given agent/partner.
	 * Inputs: agentId - authenticated partner/agent user UUID; options - inclusion & enrichment flags.
	 * Outputs: Array of UnifiedAudienceMember deduplicated using canonical Lead Pipeline rules.
	 * Edge cases: Preserves distinct household members in agent_leads sharing a phone number (36/36);
	 *             preserves unreachable contacts so UI-level reachability filters stay accurate.
	 */
	async getAgentAudience(
		agentId: string,
		options: GetAgentAudienceOptions = {},
	): Promise<UnifiedAudienceMember[]> {
		const t0 = Date.now();
		const {
			includeProspects = true,
			includeProposals = false,
			respectRegisteredOptOut = false,
			enrichPortfolioAndKyc = false,
		} = options;

		const [
			directUsers,
			relationshipRows,
			manualLeads,
			wizardProspects,
			b2bLeads,
			proposalRows,
		] = await Promise.all([
			includeProposals
				? db
						.select({
							id: users.id,
							firstName: users.firstName,
							lastName: users.lastName,
							email: users.email,
							mobile: users.mobile,
							panNumber: users.panNumber,
							riskTolerance: users.riskTolerance,
							clientType: users.clientType,
							kycStatus: users.kycStatus,
							marketingConsent: users.marketingConsent,
							isActive: users.isActive,
							createdAt: users.createdAt,
							updatedAt: users.updatedAt,
						})
						.from(users)
						.where(eq(users.agentId, agentId))
						.limit(500)
				: Promise.resolve([]),
			db
				.select({
					clientId: clientAgentRelationships.clientId,
				})
				.from(clientAgentRelationships)
				.where(
					and(
						eq(clientAgentRelationships.agentId, agentId),
						eq(clientAgentRelationships.isActive, true),
					),
				)
				.limit(500),
			includeProspects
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
							createdAt: agentLeads.createdAt,
							updatedAt: agentLeads.updatedAt,
						})
						.from(agentLeads)
						.where(eq(agentLeads.agentId, agentId))
						.orderBy(desc(agentLeads.createdAt))
						.limit(500)
				: Promise.resolve([]),
			includeProspects
				? db
						.select({
							id: prospectClients.id,
							name: prospectClients.name,
							email: prospectClients.email,
							mobile: prospectClients.mobile,
							pan: prospectClients.pan,
							clientType: prospectClients.clientType,
							state: prospectClients.state,
							indicativeRiskProfile: prospectClients.indicativeRiskProfile,
							createdAt: prospectClients.createdAt,
							updatedAt: prospectClients.updatedAt,
						})
						.from(prospectClients)
						.where(
							and(
								eq(prospectClients.agentId, agentId),
								ne(prospectClients.state, "inactive"),
							),
						)
						.orderBy(desc(prospectClients.createdAt))
						.limit(500)
				: Promise.resolve([]),
			includeProspects
				? db
						.select({
							id: prospectLeads.id,
							companyName: prospectLeads.companyName,
							primaryEmail: prospectLeads.primaryEmail,
							primaryMobile: prospectLeads.primaryMobile,
							status: prospectLeads.status,
							leadQuality: prospectLeads.leadQuality,
							source: prospectLeads.source,
							investableSurplus: prospectLeads.investableSurplus,
							leadScore: prospectLeads.leadScore,
							createdAt: prospectLeads.createdAt,
							updatedAt: prospectLeads.updatedAt,
						})
						.from(prospectLeads)
						.where(eq(prospectLeads.assignedTo, agentId))
						.orderBy(desc(prospectLeads.createdAt))
						.limit(500)
				: Promise.resolve([]),
			includeProposals
				? db
						.select({
							id: prospectProposals.id,
							prospectName: prospectProposals.prospectName,
							prospectEmail: prospectProposals.prospectEmail,
							prospectMobile: prospectProposals.prospectMobile,
							status: prospectProposals.status,
							createdAt: prospectProposals.createdAt,
							updatedAt: prospectProposals.updatedAt,
						})
						.from(prospectProposals)
						.where(eq(prospectProposals.agentId, agentId))
						.orderBy(desc(prospectProposals.createdAt))
						.limit(500)
				: Promise.resolve([]),
		]);

		const relClientIds = Array.from(
			new Set(relationshipRows.map((r) => r.clientId).filter(Boolean)),
		);
		const relUsers =
			relClientIds.length > 0
				? await db
						.select({
							id: users.id,
							firstName: users.firstName,
							lastName: users.lastName,
							email: users.email,
							mobile: users.mobile,
							panNumber: users.panNumber,
							riskTolerance: users.riskTolerance,
							clientType: users.clientType,
							kycStatus: users.kycStatus,
							marketingConsent: users.marketingConsent,
							isActive: users.isActive,
							createdAt: users.createdAt,
							updatedAt: users.updatedAt,
						})
						.from(users)
						.where(inArray(users.id, relClientIds))
				: [];

		// Optional portfolio & KYC enrichment for registered clients
		const portfolioMap = new Map<string, number>();
		const kycMap = new Map<string, string>();
		const allRegisteredIds = Array.from(
			new Set([...directUsers.map((u) => u.id), ...relUsers.map((u) => u.id)]),
		);

		if (enrichPortfolioAndKyc && allRegisteredIds.length > 0) {
			const [portfolioRows, kycRows] = await Promise.all([
				db
					.select({
						userId: portfolios.userId,
						totalValue: sql<string>`COALESCE(SUM(CAST(${(portfolios as unknown as Record<string, unknown>).currentValue} AS NUMERIC)), 0)::text`,
					})
					.from(portfolios)
					.where(inArray(portfolios.userId, allRegisteredIds))
					.groupBy(portfolios.userId),
				db
					.select({
						userId: kycVault.userId,
						kycStatus: kycVault.kycStatus,
					})
					.from(kycVault)
					.where(inArray(kycVault.userId, allRegisteredIds)),
			]);

			for (const p of portfolioRows) {
				if (p.userId) portfolioMap.set(p.userId, Number(p.totalValue) || 0);
			}
			for (const k of kycRows) {
				if (k.userId && k.kycStatus) kycMap.set(k.userId, k.kycStatus);
			}
		}

		// Merge registered users (dedup by user ID)
		const registeredMap = new Map<string, (typeof relUsers)[number]>();
		for (const u of [...directUsers, ...relUsers]) {
			if (respectRegisteredOptOut && u.marketingConsent === false) continue;
			registeredMap.set(u.id, u);
		}

		const candidates: UnifiedAudienceMember[] = [];

		for (const u of Array.from(registeredMap.values())) {
			const fullName =
				[u.firstName, u.lastName].filter(Boolean).join(" ").trim() ||
				u.email ||
				"Client";
			const { firstName, lastName } = splitName(fullName, "Client");
			const aum = portfolioMap.get(u.id) ?? 0;
			const rawKyc = kycMap.get(u.id) || u.kycStatus || "pending";
			const kycStatus = rawKyc === "verified" ? "enhanced" : rawKyc;

			let clientCategory: UnifiedAudienceMember["clientCategory"] =
				u.clientType === "corporate" ? "corporate" : "retail";
			if (clientCategory !== "corporate") {
				if (aum >= 50000000) clientCategory = "bhni";
				else if (aum >= 10000000) clientCategory = "shni";
				else if (aum >= 5000000) clientCategory = "hni";
			}

			candidates.push({
				id: u.id,
				name: fullName,
				firstName: u.firstName || firstName,
				lastName: u.lastName || lastName,
				email: u.email || "",
				phone: u.mobile || "",
				pan: u.panNumber || "",
				origin: "client",
				source: "registered",
				isProspect: false,
				status: u.isActive === false ? "inactive" : "active",
				clientType: "registered",
				kycStatus,
				riskProfile: u.riskTolerance || "moderate",
				clientCategory,
				totalPortfolioValue: aum,
				potentialValue: aum,
				score: 100,
				marketingConsent: u.marketingConsent,
				isActive: u.isActive ?? true,
				createdAt: u.createdAt ?? null,
				updatedAt: u.updatedAt ?? null,
			});
		}

		for (const l of manualLeads) {
			const { firstName, lastName } = splitName(l.name, "Lead");
			const potVal = Number(l.potentialValue) || 0;
			candidates.push({
				id: l.id,
				name: l.name || "Lead",
				firstName,
				lastName,
				email: l.email || "",
				phone: l.phone || "",
				pan: "",
				origin: "agent_lead",
				source: l.source || "manual",
				isProspect: true,
				status: l.stage || "new",
				clientType: "individual",
				kycStatus: "pending",
				riskProfile: "moderate",
				clientCategory: potVal >= 5000000 ? "hni" : "retail",
				totalPortfolioValue: potVal,
				potentialValue: potVal,
				score: l.score ?? 50,
				isActive: true,
				createdAt: l.createdAt ?? null,
				updatedAt: l.updatedAt ?? null,
			});
		}

		for (const p of wizardProspects) {
			const { firstName, lastName } = splitName(p.name, "Prospect");
			candidates.push({
				id: p.id,
				name: p.name || "Prospect",
				firstName,
				lastName,
				email: p.email || "",
				phone: p.mobile || "",
				pan: p.pan || "",
				origin: "prospect_client",
				source: "prospect_wizard",
				isProspect: true,
				status: p.state || "prospect",
				clientType: p.clientType || "individual",
				kycStatus: "pending",
				riskProfile: p.indicativeRiskProfile || "moderate",
				clientCategory: "retail",
				totalPortfolioValue: 0,
				potentialValue: 0,
				score: 55,
				isActive: true,
				createdAt: p.createdAt ?? null,
				updatedAt: p.updatedAt ?? null,
			});
		}

		for (const b of b2bLeads) {
			const { firstName, lastName } = splitName(b.companyName, "Lead");
			const surplus = Number(b.investableSurplus) || 0;
			candidates.push({
				id: b.id,
				name: b.companyName || "Corporate Lead",
				firstName,
				lastName,
				email: b.primaryEmail || "",
				phone: b.primaryMobile || "",
				pan: "",
				origin: "prospect_lead",
				source: b.source || "credhive_mca",
				isProspect: true,
				status: b.status || "new",
				clientType: "b2b",
				kycStatus: "pending",
				riskProfile: "moderate",
				clientCategory: "corporate",
				totalPortfolioValue: 0,
				potentialValue: surplus,
				score: b.leadScore ?? 65,
				companyName: b.companyName || undefined,
				leadQuality: b.leadQuality,
				isActive: true,
				createdAt: b.createdAt ?? null,
				updatedAt: b.updatedAt ?? null,
			});
		}

		for (const pr of proposalRows) {
			const { firstName, lastName } = splitName(pr.prospectName, "Prospect");
			candidates.push({
				id: pr.id,
				name: pr.prospectName || "Prospect",
				firstName,
				lastName,
				email: pr.prospectEmail || "",
				phone: pr.prospectMobile || "",
				pan: "",
				origin: "proposal",
				source: "proposal",
				isProspect: true,
				status: pr.status || "prospect",
				clientType: "individual",
				kycStatus: "pending",
				riskProfile: "moderate",
				clientCategory: "retail",
				totalPortfolioValue: 0,
				potentialValue: 0,
				score: 70,
				isActive: true,
				createdAt: pr.createdAt ?? null,
				updatedAt: pr.updatedAt ?? null,
			});
		}

		const unified = deduplicateUnifiedAudience(candidates);
		unified.sort((a, b) => {
			const dateA = a.createdAt ? a.createdAt.getTime() : 0;
			const dateB = b.createdAt ? b.createdAt.getTime() : 0;
			return dateB - dateA;
		});

		logger.info("[UnifiedAudience] Loaded agent audience", {
			event: "UNIFIED_AUDIENCE_LOADED",
			user_id: agentId,
			total: unified.length,
			includeProspects,
			includeProposals,
			latency_ms: Date.now() - t0,
			status: "success",
		});

		return unified;
	}
}

export const unifiedAudienceService = new UnifiedAudienceService();
