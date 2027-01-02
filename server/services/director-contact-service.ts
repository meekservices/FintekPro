/**
 * DirectorContactService
 *
 * Purpose:
 *   Single-responsibility service that takes the complete director universe
 *   returned by CredHive and produces up to three contactable tiers
 *   (Primary / Secondary / Tertiary) for the agent inbox.
 *
 * Algorithm (per user specification):
 *   1. Fetch all directors from CredHive for a CIN.
 *   2. Normalize & score every director with a configurable decision-maker score.
 *   3. Validate the mobile for each director (Indian number normalisation).
 *   4. Deduplicate mobiles — higher-scored director wins the slot.
 *   5. Filter contactable directors (mobileStatus === "found").
 *   6. Sort contactable directors by decisionMakerScore DESC.
 *   7. Assign Primary → contacts[0], Secondary → contacts[1], Tertiary → contacts[2].
 *   8. Persist atomically to prospect_leads.
 *   9. Return the full result (contacts + full universe for "Other Directors" display).
 *
 * Key rule:
 *   Do NOT stop at the first three ranked directors.
 *   The system must find the three BEST CONTACTABLE decision-makers —
 *   skipping any higher-ranked director who has no usable mobile.
 *
 * GCR compliance:
 *   - Drizzle ORM only — no raw SQL writes.
 *   - Phone numbers masked in all logs.
 *   - Structured logs: { event, lead_id, latency_ms, status }.
 *   - Errors: { error_code, message, retryable }.
 *   - Idempotent: skips tiers already having a valid mobile.
 *   - CredHive failure → enrichment_failed status → lead assignment unblocked.
 */

import { db } from "../db";
import { prospectLeads } from "@shared/schema";
import { eq } from "drizzle-orm";
import { logger } from "../logger";
import {
  credhiveService,
  type CredhiveDirector,
} from "./credhive-service";
import { probe42Service } from "./probe42-service";
import {
  runDirectorContactPipeline,
  normalizeIndianMobile,
  normalizeEmailAddress,
  scoreDirector,
  DECISION_MAKER_SCORE_RULES,
  type DirectorInput,
  type ScoredDirector,
  type ContactTier,
  type DirectorContactTier,
  type MobileStatus,
  type EmailStatus,
  type PipelineResult,
  type DirectorDataSource,
} from "./director-contact-logic";

// Re-export pure types/functions for consumers
export {
  normalizeIndianMobile,
  normalizeEmailAddress,
  scoreDirector,
  DECISION_MAKER_SCORE_RULES,
};
export type {
  ScoredDirector,
  ContactTier,
  DirectorContactTier,
  MobileStatus,
  EmailStatus,
  DirectorDataSource,
};

// ── Service-level result type ─────────────────────────────────────────────────

export interface DirectorContactResult {
  leadId: string;
  cin: string;
  contacts: DirectorContactTier[];
  allDirectors: ScoredDirector[];
  totalDirectors: number;
  contactableDirectors: number;
  /** Which external provider successfully returned director data */
  enrichmentSource: DirectorDataSource;
  lookupAt: string;
  enrichmentStatus: "success" | "partial" | "no_contacts" | "lookup_error";
  engine_version: string;
  calculation_timestamp: string;
}

// ── Main service ───────────────────────────────────────────────────────────────

const ENGINE_VERSION = "director-contact-service-v2.0";

export class DirectorContactService {
  /**
   * Full pipeline: fetch → score → validate → dedup → tier → persist.
   *
   * @param leadId      - prospect_leads.id
   * @param cin         - Company Identification Number
   * @param companyName - for logging
   */
  async getBestDirectorContacts(
    leadId: string,
    cin: string,
    companyName?: string,
  ): Promise<DirectorContactResult> {
    const startMs = Date.now();
    const lookupAt = new Date().toISOString();

    // ── Step 1: Fetch directors from CredHive (primary) ───────────────────────
    let rawDirectors: CredhiveDirector[] | null = await this._fetchFromCredhive(
      leadId, cin, companyName, startMs,
    );
    let enrichmentSource: DirectorDataSource = "credhive";

    // ── Step 2: Fall back to Probe42 if CredHive returned nothing ─────────────
    if (!rawDirectors) {
      if (probe42Service.isAvailable()) {
        logger.info("DIRECTOR_CONTACT_PROBE42_FALLBACK", {
          event: "DIRECTOR_CONTACT_PROBE42_FALLBACK",
          lead_id: leadId,
          cin,
          company: companyName,
          reason: "credhive_unavailable_or_failed",
          engine_version: ENGINE_VERSION,
          status: "info",
        });
        rawDirectors = await this._fetchFromProbe42(leadId, cin, companyName, startMs);
        enrichmentSource = "probe42";
      } else {
        logger.warn("DIRECTOR_CONTACT_NO_PROVIDER", {
          event: "DIRECTOR_CONTACT_NO_PROVIDER",
          lead_id: leadId,
          cin,
          reason: "credhive_failed_and_probe42_not_configured",
          engine_version: ENGINE_VERSION,
          status: "warn",
        });
      }
    }

    // ── Step 3: If both providers failed, return error result ─────────────────
    if (!rawDirectors) {
      const errorResult = this._buildErrorResult(leadId, cin, lookupAt, "All providers failed");
      await this._persistResult(leadId, errorResult);
      return errorResult;
    }

    // ── Steps 2-5: Pure pipeline (score → validate → dedup → tier) ───────────
    const pipeline = runDirectorContactPipeline(rawDirectors, lookupAt, enrichmentSource);

    const enrichmentStatus =
      pipeline.contacts.length === 0 ? "no_contacts"
      : pipeline.contacts.length < 3 ? "partial"
      : "success";

    logger.info("DIRECTOR_CONTACT_ENRICHMENT_COMPLETE", {
      event: "DIRECTOR_CONTACT_ENRICHMENT_COMPLETE",
      lead_id: leadId, cin, company: companyName,
      total_directors: pipeline.totalDirectors,
      contactable_directors: pipeline.contactableDirectors,
      tiers_assigned: pipeline.contacts.length,
      enrichment_status: enrichmentStatus,
      latency_ms: Date.now() - startMs,
      engine_version: ENGINE_VERSION,
      status: "success",
    });

    const result: DirectorContactResult = {
      leadId, cin,
      contacts: pipeline.contacts,
      allDirectors: pipeline.allDirectors,
      totalDirectors: pipeline.totalDirectors,
      contactableDirectors: pipeline.contactableDirectors,
      enrichmentSource,
      lookupAt,
      enrichmentStatus,
      engine_version: ENGINE_VERSION,
      calculation_timestamp: lookupAt,
    };

    // ── Step 6: Persist atomically ────────────────────────────────────────────
    await this._persistResult(leadId, result);

    return result;
  }

  // ── Persistence ─────────────────────────────────────────────────────────────

  /**
   * Purpose: Persist discovered director contacts non-destructively to prospect_leads.
   * Inputs: leadId - prospect_leads.id; result - DirectorContactResult.
   * Outputs: Promise<void>.
   * Edge cases: Never overwrites existing valid (non-masked) phone/email/name with null when
   *             an enrichment run returns partial or empty results; replaces masked +XXXX phones.
   */
  private async _persistResult(
    leadId: string,
    result: DirectorContactResult,
  ): Promise<void> {
    const [primary, secondary, tertiary] = result.contacts;
    const lookupAt = new Date(result.lookupAt);

    const [existing] = await db
      .select({
        enrichmentSources: prospectLeads.enrichmentSources,
        primaryMobile: prospectLeads.primaryMobile,
        primaryEmail: prospectLeads.primaryEmail,
        primaryContactName: prospectLeads.primaryContactName,
        primaryContactDesignation: prospectLeads.primaryContactDesignation,
        primaryContactDin: prospectLeads.primaryContactDin,
        secondaryMobile: prospectLeads.secondaryMobile,
        secondaryEmail: prospectLeads.secondaryEmail,
        secondaryContactName: prospectLeads.secondaryContactName,
        secondaryContactDesignation: prospectLeads.secondaryContactDesignation,
        secondaryContactDin: prospectLeads.secondaryContactDin,
        tertiaryMobile: prospectLeads.tertiaryMobile,
        tertiaryEmail: prospectLeads.tertiaryEmail,
        tertiaryContactName: prospectLeads.tertiaryContactName,
        tertiaryContactDesignation: prospectLeads.tertiaryContactDesignation,
        tertiaryContactDin: prospectLeads.tertiaryContactDin,
      })
      .from(prospectLeads)
      .where(eq(prospectLeads.id, leadId))
      .limit(1);

    const keepValidMobile = (
      incoming?: string | null,
      current?: string | null,
    ): string | null => {
      const normalizedIncoming = incoming ? normalizeIndianMobile(incoming) : null;
      if (normalizedIncoming) return normalizedIncoming;
      if (current && !current.trim().startsWith("+XXXX")) {
        const digits = current.replace(/\D/g, "");
        if (digits.length >= 10) return current.trim();
      }
      return null;
    };

    const keepValidEmail = (
      incoming?: string | null,
      current?: string | null,
    ): string | null => {
      const normalizedIncoming = normalizeEmailAddress(incoming);
      if (normalizedIncoming) return normalizedIncoming;
      const normalizedCurrent = normalizeEmailAddress(current);
      if (normalizedCurrent) return normalizedCurrent;
      return null;
    };

    const sources: string[] = (existing?.enrichmentSources as string[]) ?? [];
    const sourceLabel = result.enrichmentSource; // "credhive" | "probe42"
    if (!sources.includes(sourceLabel)) sources.push(sourceLabel);

    const updatePayload: Partial<typeof prospectLeads.$inferInsert> = {
      // Primary contact tier (non-destructive backfill)
      primaryMobile: keepValidMobile(primary?.mobile, existing?.primaryMobile),
      primaryContactName:
        primary?.name?.trim() || existing?.primaryContactName || null,
      primaryContactDesignation:
        primary?.designation?.trim() ||
        existing?.primaryContactDesignation ||
        null,
      primaryContactDin:
        primary?.din?.trim() || existing?.primaryContactDin || null,
      primaryEmail: keepValidEmail(primary?.email, existing?.primaryEmail),
      // Secondary contact tier
      secondaryMobile: keepValidMobile(
        secondary?.mobile,
        existing?.secondaryMobile,
      ),
      secondaryContactName:
        secondary?.name?.trim() || existing?.secondaryContactName || null,
      secondaryContactDesignation:
        secondary?.designation?.trim() ||
        existing?.secondaryContactDesignation ||
        null,
      secondaryContactDin:
        secondary?.din?.trim() || existing?.secondaryContactDin || null,
      secondaryEmail: keepValidEmail(
        secondary?.email,
        existing?.secondaryEmail,
      ),
      // Tertiary contact tier
      tertiaryMobile: keepValidMobile(
        tertiary?.mobile,
        existing?.tertiaryMobile,
      ),
      tertiaryContactName:
        tertiary?.name?.trim() || existing?.tertiaryContactName || null,
      tertiaryContactDesignation:
        tertiary?.designation?.trim() ||
        existing?.tertiaryContactDesignation ||
        null,
      tertiaryContactDin:
        tertiary?.din?.trim() || existing?.tertiaryContactDin || null,
      tertiaryEmail: keepValidEmail(tertiary?.email, existing?.tertiaryEmail),
      // Enrichment metadata
      enrichmentSources: sources,
      enrichedAt: lookupAt,
    };

    if (result.allDirectors.length > 0) {
      updatePayload.directors = result.allDirectors;
    }

    await db
      .update(prospectLeads)
      .set(updatePayload)
      .where(eq(prospectLeads.id, leadId));

    logger.info("DIRECTOR_CONTACT_PERSISTED", {
      event: "DIRECTOR_CONTACT_PERSISTED",
      lead_id: leadId,
      cin: result.cin,
      tiers_written: result.contacts.length,
      total_directors_stored: result.allDirectors.length,
      engine_version: ENGINE_VERSION,
      status: "success",
    });
  }

  // ── Provider fetch helpers ────────────────────────────────────────────────

  /**
   * Attempt to fetch directors from CredHive.
   * Returns the director array on success, or null if the service is
   * unavailable / returns an error (so the caller can fall back to Probe42).
   */
  private async _fetchFromCredhive(
    leadId: string,
    cin: string,
    companyName: string | undefined,
    startMs: number,
  ): Promise<CredhiveDirector[] | null> {
    if (!credhiveService.isAvailable()) {
      logger.warn("DIRECTOR_CONTACT_CREDHIVE_UNAVAILABLE", {
        event: "DIRECTOR_CONTACT_CREDHIVE_UNAVAILABLE",
        lead_id: leadId, cin,
        reason: "CREDHIVE_API_KEY not configured",
        engine_version: ENGINE_VERSION,
        status: "warn",
      });
      return null;
    }
    try {
      const result = await credhiveService.getDirectors(cin);
      if (!result.success || !result.data) {
        logger.warn("DIRECTOR_CONTACT_CREDHIVE_NO_DATA", {
          event: "DIRECTOR_CONTACT_CREDHIVE_NO_DATA",
          lead_id: leadId, cin, company: companyName,
          error: result.error ?? "no data returned",
          latency_ms: Date.now() - startMs,
          engine_version: ENGINE_VERSION,
          status: "warn",
        });
        return null;
      }
      return result.data;
    } catch (err: any) {
      logger.error("DIRECTOR_CONTACT_CREDHIVE_FETCH_FAILED", {
        event: "DIRECTOR_CONTACT_CREDHIVE_FETCH_FAILED",
        lead_id: leadId, cin, company: companyName,
        error: err?.message ?? String(err),
        retryable: true,
        latency_ms: Date.now() - startMs,
        engine_version: ENGINE_VERSION,
        status: "error",
      });
      return null;
    }
  }

  /**
   * Attempt to fetch directors from Probe42 (secondary fallback).
   * Returns the director array on success, or null on failure.
   */
  private async _fetchFromProbe42(
    leadId: string,
    cin: string,
    companyName: string | undefined,
    startMs: number,
  ): Promise<CredhiveDirector[] | null> {
    try {
      const result = await probe42Service.getDirectors(cin);
      if (!result.success || !result.data) {
        logger.warn("DIRECTOR_CONTACT_PROBE42_NO_DATA", {
          event: "DIRECTOR_CONTACT_PROBE42_NO_DATA",
          lead_id: leadId, cin, company: companyName,
          error: result.error ?? "no data returned",
          latency_ms: Date.now() - startMs,
          engine_version: ENGINE_VERSION,
          status: "warn",
        });
        return null;
      }
      return result.data;
    } catch (err: any) {
      logger.error("DIRECTOR_CONTACT_PROBE42_FETCH_FAILED", {
        event: "DIRECTOR_CONTACT_PROBE42_FETCH_FAILED",
        lead_id: leadId, cin, company: companyName,
        error: err?.message ?? String(err),
        retryable: true,
        latency_ms: Date.now() - startMs,
        engine_version: ENGINE_VERSION,
        status: "error",
      });
      return null;
    }
  }

  // ── Error result builder ─────────────────────────────────────────────────────

  private _buildErrorResult(
    leadId: string,
    cin: string,
    lookupAt: string,
    errorMessage?: string,
  ): DirectorContactResult {
    logger.error("DIRECTOR_CONTACT_ENRICHMENT_FAILED", {
      event: "DIRECTOR_CONTACT_ENRICHMENT_FAILED",
      lead_id: leadId,
      cin,
      error: errorMessage,
      error_code: "ALL_PROVIDERS_FAILED",
      retryable: true,
      engine_version: ENGINE_VERSION,
      status: "error",
    });

    return {
      leadId,
      cin,
      contacts: [],
      allDirectors: [],
      totalDirectors: 0,
      contactableDirectors: 0,
      enrichmentSource: "credhive",  // default; both providers failed
      lookupAt,
      enrichmentStatus: "lookup_error",
      engine_version: ENGINE_VERSION,
      calculation_timestamp: lookupAt,
    };
  }
}

// Singleton export
export const directorContactService = new DirectorContactService();
