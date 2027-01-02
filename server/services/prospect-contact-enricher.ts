/**
 * Prospect Contact Enricher (v3.1)
 *
 * Purpose:
 *   Multi-source contact enrichment orchestrator for `prospect_leads`:
 *   1. If CIN or primaryEmail is missing, run `leadMcaEnrichmentService.enrichLead()`
 *      to resolve CIN from company name and capture statutory MCA21 / Probe42 / CredHive email.
 *   2. If CIN is present, run `directorContactService.getBestDirectorContacts()`
 *      to rank all directors and populate Primary/Secondary/Tertiary tiers (email + mobile).
 *   3. If primaryEmail or primaryMobile is STILL missing (or masked `+XXXX...`),
 *      query Explorium `fetchBusinessDecisionMakerContacts()` and non-destructively backfill.
 *
 * GCR compliance:
 *   - Drizzle ORM only.
 *   - Non-destructive: never overwrites valid existing emails/phones with null.
 *   - Masked phones/emails in all structured logs.
 *   - Self-healing: provider failures never throw or block callers.
 */

import { and, eq, sql, type SQL } from "drizzle-orm";
import { prospectLeads } from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";
import {
	directorContactService,
	normalizeEmailAddress,
	normalizeIndianMobile,
} from "./director-contact-service";
import type {
	ContactTier,
	DirectorContactResult,
	DirectorDataSource,
} from "./director-contact-service";
import { fetchBusinessDecisionMakerContacts } from "./explorium-service";
import { leadMcaEnrichmentService } from "./lead-mca-enrichment-service";

export type { DirectorContactResult, ContactTier };

const ENGINE_VERSION = "prospect-contact-enricher-v3.1";

export interface ContactEnrichmentResult {
	leadId: string;
	cin: string | null;
	enriched: boolean;
	enrichmentStatus:
		| "success"
		| "partial"
		| "no_contacts"
		| "lookup_error"
		| "skipped";
	primaryContactName: string | null;
	primaryMobile: string | null;
	primaryEmail: string | null;
	primaryContactDesignation: string | null;
	primaryContactDin: string | null;
	secondaryContactName: string | null;
	secondaryMobile: string | null;
	secondaryEmail: string | null;
	secondaryContactDesignation: string | null;
	secondaryContactDin: string | null;
	tertiaryContactName: string | null;
	tertiaryMobile: string | null;
	tertiaryEmail: string | null;
	tertiaryContactDesignation: string | null;
	tertiaryContactDin: string | null;
	directorsFound: number;
	contactableDirectors: number;
	enrichmentSource: DirectorDataSource | "mca" | "explorium";
	emailsPopulated: boolean;
	mobilesPopulated: boolean;
	skipped_reason?: string;
	engine_version: string;
	calculation_timestamp: string;
}

/**
 * Purpose: Check if a stored mobile number string is usable (non-masked and >=10 digits).
 * Inputs: raw - stored mobile string (nullable).
 * Outputs: true if usable, false if empty, masked (+XXXX), or too short.
 * Edge cases: Accepts +91XXXXXXXXXX or 10-digit strings.
 */
function hasUsableMobile(raw?: string | null): boolean {
	if (!raw || typeof raw !== "string") return false;
	const trimmed = raw.trim();
	if (!trimmed || trimmed.startsWith("+XXXX") || /[xX*]{4}/.test(trimmed)) {
		return false;
	}
	return trimmed.replace(/\D/g, "").length >= 10;
}

/**
 * Purpose: Enrich a single prospect_lead with email ID and mobile number across MCA/Probe42/CredHive/Explorium.
 * Inputs: leadId - prospect_leads.id UUID.
 * Outputs: ContactEnrichmentResult with tier assignments, populated flags, engine_version, and timestamp.
 * Edge cases: Resolves CIN from companyName when missing; never overwrites valid existing contacts; never throws.
 */
export async function enrichProspectContacts(
	leadId: string,
): Promise<ContactEnrichmentResult> {
	const startMs = Date.now();
	const calculation_timestamp = new Date().toISOString();

	const [initial] = await db
		.select({
			id: prospectLeads.id,
			cin: prospectLeads.cin,
			companyName: prospectLeads.companyName,
			website: prospectLeads.website,
			primaryContactName: prospectLeads.primaryContactName,
			primaryContactDesignation: prospectLeads.primaryContactDesignation,
			primaryContactDin: prospectLeads.primaryContactDin,
			primaryEmail: prospectLeads.primaryEmail,
			primaryMobile: prospectLeads.primaryMobile,
			secondaryContactName: prospectLeads.secondaryContactName,
			secondaryContactDesignation: prospectLeads.secondaryContactDesignation,
			secondaryContactDin: prospectLeads.secondaryContactDin,
			secondaryEmail: prospectLeads.secondaryEmail,
			secondaryMobile: prospectLeads.secondaryMobile,
			tertiaryContactName: prospectLeads.tertiaryContactName,
			tertiaryContactDesignation: prospectLeads.tertiaryContactDesignation,
			tertiaryContactDin: prospectLeads.tertiaryContactDin,
			tertiaryEmail: prospectLeads.tertiaryEmail,
			tertiaryMobile: prospectLeads.tertiaryMobile,
			enrichmentData: prospectLeads.enrichmentData,
			enrichmentSources: prospectLeads.enrichmentSources,
		})
		.from(prospectLeads)
		.where(eq(prospectLeads.id, leadId))
		.limit(1);

	if (!initial) {
		logger.warn("CONTACT_ENRICHMENT_LEAD_NOT_FOUND", {
			event: "CONTACT_ENRICHMENT_LEAD_NOT_FOUND",
			lead_id: leadId,
			retryable: false,
			status: "warn",
		});
		return _skippedResult(
			leadId,
			null,
			"lead_not_found",
			calculation_timestamp,
		);
	}

	const hadEmailBefore = Boolean(normalizeEmailAddress(initial.primaryEmail));
	const hadMobileBefore = hasUsableMobile(initial.primaryMobile);
	let activeSource: DirectorDataSource | "mca" | "explorium" = "credhive";
	let directorsFound = 0;
	let contactableDirectors = 0;

	// Step 1: Resolve CIN + statutory MCA/Probe42/CredHive email if CIN or email missing
	if (!initial.cin || !hadEmailBefore) {
		try {
			await leadMcaEnrichmentService.enrichLead(leadId);
			activeSource = "mca";
		} catch (err: unknown) {
			logger.warn("CONTACT_ENRICHMENT_MCA_STEP_WARN", {
				event: "CONTACT_ENRICHMENT_MCA_STEP_WARN",
				lead_id: leadId,
				error: err instanceof Error ? err.message : String(err),
				status: "fallback",
			});
		}
	}

	// Re-read after MCA step
	const [afterMca] = await db
		.select({
			cin: prospectLeads.cin,
			companyName: prospectLeads.companyName,
			website: prospectLeads.website,
			primaryContactName: prospectLeads.primaryContactName,
			primaryContactDesignation: prospectLeads.primaryContactDesignation,
			primaryEmail: prospectLeads.primaryEmail,
			primaryMobile: prospectLeads.primaryMobile,
			enrichmentData: prospectLeads.enrichmentData,
			enrichmentSources: prospectLeads.enrichmentSources,
		})
		.from(prospectLeads)
		.where(eq(prospectLeads.id, leadId))
		.limit(1);

	// Step 2: Run director contact pipeline if CIN is available
	if (afterMca?.cin) {
		try {
			const serviceResult: DirectorContactResult =
				await directorContactService.getBestDirectorContacts(
					leadId,
					afterMca.cin,
					afterMca.companyName ?? undefined,
				);
			directorsFound = serviceResult.totalDirectors;
			contactableDirectors = serviceResult.contactableDirectors;
			if (serviceResult.contacts.length > 0) {
				activeSource = serviceResult.enrichmentSource;
			}
		} catch (err: unknown) {
			logger.warn("CONTACT_ENRICHMENT_DIRECTOR_STEP_WARN", {
				event: "CONTACT_ENRICHMENT_DIRECTOR_STEP_WARN",
				lead_id: leadId,
				error: err instanceof Error ? err.message : String(err),
				status: "fallback",
			});
		}
	}

	// Re-read before Explorium fallback
	const [afterDirector] = await db
		.select({
			cin: prospectLeads.cin,
			companyName: prospectLeads.companyName,
			website: prospectLeads.website,
			primaryContactName: prospectLeads.primaryContactName,
			primaryContactDesignation: prospectLeads.primaryContactDesignation,
			primaryContactDin: prospectLeads.primaryContactDin,
			primaryEmail: prospectLeads.primaryEmail,
			primaryMobile: prospectLeads.primaryMobile,
			enrichmentData: prospectLeads.enrichmentData,
			enrichmentSources: prospectLeads.enrichmentSources,
		})
		.from(prospectLeads)
		.where(eq(prospectLeads.id, leadId))
		.limit(1);

	const stillNeedsEmail = !normalizeEmailAddress(afterDirector?.primaryEmail);
	const stillNeedsMobile = !hasUsableMobile(afterDirector?.primaryMobile);

	// Step 3: Non-destructive Explorium decision-maker contact backfill
	if (afterDirector && (stillNeedsEmail || stillNeedsMobile)) {
		const enrichMeta =
			afterDirector.enrichmentData &&
			typeof afterDirector.enrichmentData === "object"
				? (afterDirector.enrichmentData as Record<string, unknown>)
				: {};
		const exploriumBusinessId =
			typeof enrichMeta.explorium_business_id === "string"
				? enrichMeta.explorium_business_id
				: undefined;

		const contacts = await fetchBusinessDecisionMakerContacts({
			businessId: exploriumBusinessId,
			companyName: afterDirector.companyName,
			domain: afterDirector.website || undefined,
		});

		if (contacts.length > 0) {
			const bestEmail =
				contacts
					.map((c) => normalizeEmailAddress(c.email))
					.find((e): e is string => Boolean(e)) ?? null;
			const bestMobile =
				contacts
					.map((c) => (c.mobile ? normalizeIndianMobile(c.mobile) : null))
					.find((m): m is string => Boolean(m)) ?? null;
			const bestContact = contacts[0];

			const patch: Partial<typeof prospectLeads.$inferInsert> = {};
			if (stillNeedsEmail && bestEmail) patch.primaryEmail = bestEmail;
			if (stillNeedsMobile && bestMobile) patch.primaryMobile = bestMobile;
			if (!afterDirector.primaryContactName && bestContact?.fullName) {
				patch.primaryContactName = bestContact.fullName;
			}
			if (
				!afterDirector.primaryContactDesignation &&
				bestContact?.jobTitle
			) {
				patch.primaryContactDesignation = bestContact.jobTitle;
			}

			if (Object.keys(patch).length > 0) {
				const sources = Array.isArray(afterDirector.enrichmentSources)
					? [...(afterDirector.enrichmentSources as string[])]
					: [];
				if (!sources.includes("explorium_contacts")) {
					sources.push("explorium_contacts");
				}
				await db
					.update(prospectLeads)
					.set({
						...patch,
						enrichmentSources: sources,
						enrichedAt: new Date(),
						updatedAt: new Date(),
					})
					.where(eq(prospectLeads.id, leadId));
				activeSource = "explorium";
			}
		}
	}

	// Final snapshot
	const [finalLead] = await db
		.select({
			cin: prospectLeads.cin,
			primaryContactName: prospectLeads.primaryContactName,
			primaryMobile: prospectLeads.primaryMobile,
			primaryEmail: prospectLeads.primaryEmail,
			primaryContactDesignation: prospectLeads.primaryContactDesignation,
			primaryContactDin: prospectLeads.primaryContactDin,
			secondaryContactName: prospectLeads.secondaryContactName,
			secondaryMobile: prospectLeads.secondaryMobile,
			secondaryEmail: prospectLeads.secondaryEmail,
			secondaryContactDesignation: prospectLeads.secondaryContactDesignation,
			secondaryContactDin: prospectLeads.secondaryContactDin,
			tertiaryContactName: prospectLeads.tertiaryContactName,
			tertiaryMobile: prospectLeads.tertiaryMobile,
			tertiaryEmail: prospectLeads.tertiaryEmail,
			tertiaryContactDesignation: prospectLeads.tertiaryContactDesignation,
			tertiaryContactDin: prospectLeads.tertiaryContactDin,
		})
		.from(prospectLeads)
		.where(eq(prospectLeads.id, leadId))
		.limit(1);

	const hasEmailAfter = Boolean(normalizeEmailAddress(finalLead?.primaryEmail));
	const hasMobileAfter = hasUsableMobile(finalLead?.primaryMobile);
	const emailsPopulated = !hadEmailBefore && hasEmailAfter;
	const mobilesPopulated = !hadMobileBefore && hasMobileAfter;

	const enrichmentStatus: ContactEnrichmentResult["enrichmentStatus"] =
		hasEmailAfter && hasMobileAfter
			? "success"
			: hasEmailAfter || hasMobileAfter
				? "partial"
				: "no_contacts";

	logger.info("CONTACT_ENRICHMENT_COMPLETE", {
		event: "CONTACT_ENRICHMENT_COMPLETE",
		lead_id: leadId,
		cin: finalLead?.cin ?? null,
		enrichment_status: enrichmentStatus,
		emails_populated: emailsPopulated,
		mobiles_populated: mobilesPopulated,
		source: activeSource,
		latency_ms: Date.now() - startMs,
		engine_version: ENGINE_VERSION,
		status: "success",
	});

	return {
		leadId,
		cin: finalLead?.cin ?? null,
		enriched: emailsPopulated || mobilesPopulated,
		enrichmentStatus,
		primaryContactName: finalLead?.primaryContactName ?? null,
		primaryMobile: finalLead?.primaryMobile ?? null,
		primaryEmail: finalLead?.primaryEmail ?? null,
		primaryContactDesignation: finalLead?.primaryContactDesignation ?? null,
		primaryContactDin: finalLead?.primaryContactDin ?? null,
		secondaryContactName: finalLead?.secondaryContactName ?? null,
		secondaryMobile: finalLead?.secondaryMobile ?? null,
		secondaryEmail: finalLead?.secondaryEmail ?? null,
		secondaryContactDesignation: finalLead?.secondaryContactDesignation ?? null,
		secondaryContactDin: finalLead?.secondaryContactDin ?? null,
		tertiaryContactName: finalLead?.tertiaryContactName ?? null,
		tertiaryMobile: finalLead?.tertiaryMobile ?? null,
		tertiaryEmail: finalLead?.tertiaryEmail ?? null,
		tertiaryContactDesignation: finalLead?.tertiaryContactDesignation ?? null,
		tertiaryContactDin: finalLead?.tertiaryContactDin ?? null,
		directorsFound,
		contactableDirectors,
		enrichmentSource: activeSource,
		emailsPopulated,
		mobilesPopulated,
		engine_version: ENGINE_VERSION,
		calculation_timestamp,
	};
}

export interface BatchEnrichJobStatus {
	jobId: string;
	status: "idle" | "running" | "completed";
	total: number;
	processed: number;
	enriched: number;
	emailsPopulated: number;
	mobilesPopulated: number;
	skipped: number;
	failed: number;
	startedAt: string | null;
	completedAt: string | null;
	engine_version: string;
	calculation_timestamp: string;
}

const activeEnrichJobs = new Map<string, BatchEnrichJobStatus>();

/**
 * Purpose: Return the current async batch contact-enrichment job status for an agent (or global admin scope).
 * Inputs: agentId - optional agent UUID.
 * Outputs: BatchEnrichJobStatus snapshot (defaults to idle if no run yet).
 * Edge cases: Never throws; safe to poll every 2s.
 */
export function getBatchEnrichContactsStatus(
	agentId?: string,
): BatchEnrichJobStatus {
	const key = agentId || "global";
	const existing = activeEnrichJobs.get(key);
	if (existing) {
		return { ...existing, calculation_timestamp: new Date().toISOString() };
	}
	return {
		jobId: "",
		status: "idle",
		total: 0,
		processed: 0,
		enriched: 0,
		emailsPopulated: 0,
		mobilesPopulated: 0,
		skipped: 0,
		failed: 0,
		startedAt: null,
		completedAt: null,
		engine_version: ENGINE_VERSION,
		calculation_timestamp: new Date().toISOString(),
	};
}

/**
 * Purpose: Start an async idempotent background contact-enrichment job and return immediately (<50ms) to prevent 60s HTTP proxy timeouts.
 * Inputs: opts - optional { agentId?, limit? }.
 * Outputs: Immediate BatchEnrichJobStatus (status: "running").
 * Edge cases: If a job is already running for the same key, returns the active job instead of launching a duplicate.
 */
export function startAsyncBatchEnrichContacts(
	opts: { agentId?: string; limit?: number } = {},
): BatchEnrichJobStatus {
	const key = opts.agentId || "global";
	const existing = activeEnrichJobs.get(key);
	if (existing && existing.status === "running") {
		return { ...existing };
	}

	const nowIso = new Date().toISOString();
	const job: BatchEnrichJobStatus = {
		jobId: `enrich-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
		status: "running",
		total: 0,
		processed: 0,
		enriched: 0,
		emailsPopulated: 0,
		mobilesPopulated: 0,
		skipped: 0,
		failed: 0,
		startedAt: nowIso,
		completedAt: null,
		engine_version: ENGINE_VERSION,
		calculation_timestamp: nowIso,
	};
	activeEnrichJobs.set(key, job);

	setImmediate(() => {
		void batchEnrichMissingContacts({
			agentId: opts.agentId,
			limit: opts.limit,
			onProgress: (snap) => {
				const cur = activeEnrichJobs.get(key);
				if (cur && cur.jobId === job.jobId) {
					Object.assign(cur, snap, {
						calculation_timestamp: new Date().toISOString(),
					});
				}
			},
		})
			.then((summary) => {
				const cur = activeEnrichJobs.get(key);
				if (cur && cur.jobId === job.jobId) {
					cur.status = "completed";
					cur.total = summary.processed;
					cur.processed = summary.processed;
					cur.enriched = summary.enriched;
					cur.emailsPopulated = summary.emailsPopulated;
					cur.mobilesPopulated = summary.mobilesPopulated;
					cur.skipped = summary.skipped;
					cur.failed = summary.failed;
					cur.completedAt = new Date().toISOString();
					cur.calculation_timestamp = cur.completedAt;
				}
			})
			.catch((err) => {
				const cur = activeEnrichJobs.get(key);
				if (cur && cur.jobId === job.jobId) {
					cur.status = "completed";
					cur.completedAt = new Date().toISOString();
					cur.calculation_timestamp = cur.completedAt;
				}
				logger.error("ASYNC_BATCH_CONTACT_ENRICH_ERROR", {
					event: "ASYNC_BATCH_CONTACT_ENRICH_ERROR",
					user_id: key,
					error: err instanceof Error ? err.message : String(err),
					status: "error",
				});
			});
	});

	return { ...job };
}

/**
 * Purpose: Batch-enrich prospect_leads missing a valid email OR usable mobile number (CIN resolved automatically).
 * Inputs: opts - optional { agentId?, limit?, onProgress? }.
 * Outputs: Aggregate summary with counts, engine_version, and calculation_timestamp.
 * Edge cases: Runs in concurrent chunks of 3 with 150ms pacing; scoped to assignedTo when agentId is provided.
 */
export async function batchEnrichMissingContacts(
	opts: {
		agentId?: string;
		limit?: number;
		onProgress?: (snap: Partial<BatchEnrichJobStatus>) => void;
	} = {},
): Promise<{
	processed: number;
	enriched: number;
	emailsPopulated: number;
	mobilesPopulated: number;
	skipped: number;
	failed: number;
	engine_version: string;
	calculation_timestamp: string;
}> {
	const limit = Math.min(500, Math.max(1, opts.limit ?? (opts.agentId ? 50 : 200)));
	const missingContactSql = sql`(
		${prospectLeads.primaryEmail} IS NULL OR ${prospectLeads.primaryEmail} = '' OR
		${prospectLeads.primaryMobile} IS NULL OR ${prospectLeads.primaryMobile} = '' OR
		${prospectLeads.primaryMobile} LIKE '+XXXX%' OR
		LENGTH(REGEXP_REPLACE(COALESCE(${prospectLeads.primaryMobile}, ''), '[^0-9]', '', 'g')) < 10
	)`;

	const whereCond: SQL = opts.agentId
		? and(eq(prospectLeads.assignedTo, opts.agentId), missingContactSql)!
		: missingContactSql;

	const leadsNeedingEnrichment = await db
		.select({ id: prospectLeads.id, cin: prospectLeads.cin })
		.from(prospectLeads)
		.where(whereCond)
		.limit(limit);

	let processed = 0;
	let enriched = 0;
	let emailsPopulated = 0;
	let mobilesPopulated = 0;
	let skipped = 0;
	let failed = 0;

	opts.onProgress?.({
		total: leadsNeedingEnrichment.length,
		processed: 0,
		enriched: 0,
		emailsPopulated: 0,
		mobilesPopulated: 0,
		skipped: 0,
		failed: 0,
	});

	const chunkSize = 3;
	for (let i = 0; i < leadsNeedingEnrichment.length; i += chunkSize) {
		const chunk = leadsNeedingEnrichment.slice(i, i + chunkSize);
		const settled = await Promise.allSettled(
			chunk.map((lead) => enrichProspectContacts(lead.id)),
		);

		settled.forEach((outcome, idx) => {
			processed += 1;
			if (outcome.status === "fulfilled") {
				const result = outcome.value;
				if (result.emailsPopulated) emailsPopulated++;
				if (result.mobilesPopulated) mobilesPopulated++;
				if (result.enriched) enriched++;
				else skipped++;
			} else {
				failed++;
				const lead = chunk[idx];
				logger.error("BATCH_CONTACT_ENRICHMENT_ERROR", {
					event: "BATCH_CONTACT_ENRICHMENT_ERROR",
					lead_id: lead?.id,
					cin: lead?.cin,
					error:
						outcome.reason instanceof Error
							? outcome.reason.message
							: String(outcome.reason),
					retryable: true,
					status: "error",
				});
			}
		});

		opts.onProgress?.({
			total: leadsNeedingEnrichment.length,
			processed,
			enriched,
			emailsPopulated,
			mobilesPopulated,
			skipped,
			failed,
		});

		if (i + chunkSize < leadsNeedingEnrichment.length) {
			await new Promise((r) => setTimeout(r, 150));
		}
	}

	const calculation_timestamp = new Date().toISOString();
	logger.info("BATCH_CONTACT_ENRICHMENT_COMPLETE", {
		event: "BATCH_CONTACT_ENRICHMENT_COMPLETE",
		total: leadsNeedingEnrichment.length,
		enriched,
		emailsPopulated,
		mobilesPopulated,
		skipped,
		failed,
		engine_version: ENGINE_VERSION,
		status: "success",
	});

	return {
		processed: leadsNeedingEnrichment.length,
		enriched,
		emailsPopulated,
		mobilesPopulated,
		skipped,
		failed,
		engine_version: ENGINE_VERSION,
		calculation_timestamp,
	};
}

function _skippedResult(
	leadId: string,
	cin: string | null,
	reason: string,
	calculation_timestamp: string,
): ContactEnrichmentResult {
	return {
		leadId,
		cin,
		enriched: false,
		enrichmentStatus: "skipped",
		primaryContactName: null,
		primaryMobile: null,
		primaryEmail: null,
		primaryContactDesignation: null,
		primaryContactDin: null,
		secondaryContactName: null,
		secondaryMobile: null,
		secondaryEmail: null,
		secondaryContactDesignation: null,
		secondaryContactDin: null,
		tertiaryContactName: null,
		tertiaryMobile: null,
		tertiaryEmail: null,
		tertiaryContactDesignation: null,
		tertiaryContactDin: null,
		directorsFound: 0,
		contactableDirectors: 0,
		enrichmentSource: "credhive",
		emailsPopulated: false,
		mobilesPopulated: false,
		skipped_reason: reason,
		engine_version: ENGINE_VERSION,
		calculation_timestamp,
	};
}
