/**
 * Explorium AgentSource API Service
 *
 * Unified B2B data enrichment & lead discovery client.
 * Aggregates 50+ data providers: firmographics, intent signals,
 * technographics, professional profiles, and business events.
 *
 * Architecture: /services layer — no direct DB access, no route logic.
 * Security: API key read from env (EXPLORIUM_API_KEY). Never logged.
 * FASP-AI: Every enrichment call logs { event, latency_ms, status }.
 * Self-Healing: Retry on transient failures (max 3, exponential backoff).
 */

import { logger } from "../logger";

// ── Constants ─────────────────────────────────────────────────────────────────

const BASE_URL = (
  process.env.EXPLORIUM_BASE_URL ?? "https://api.explorium.ai/v1"
).trim();
const API_KEY = (process.env.EXPLORIUM_API_KEY ?? "").trim();
const PARTNER_ID = (process.env.EXPLORIUM_PARTNER_ID ?? "").trim();
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_RETRIES = 3;
const RETRY_BASE_MS = 500;
const CIRCUIT_BREAKER_COOLDOWN_MS = 5 * 60 * 1000;

let exploriumCooldownUntil = 0;

/**
 * Purpose: Reset the Explorium circuit-breaker cooldown (used in tests or manual retries).
 * Inputs: None.
 * Outputs: void.
 * Edge cases: Safe to call at any time.
 */
export function resetExploriumCooldown(): void {
  exploriumCooldownUntil = 0;
}

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ExploriumBusinessFilters {
  country?: string;
  city?: string | string[];
  state?: string | string[];
  revenue_band?: string;
  employee_count_min?: number;
  employee_count_max?: number;
  industry?: string | string[];
  technology?: string[];
  founded_after?: number;
  has_recent_funding?: boolean;
}

export interface ExploriumBusiness {
  business_id: string;
  name: string;
  domain?: string;
  city?: string;
  state?: string;
  country?: string;
  revenue_band?: string;
  employee_count?: number;
  industry?: string;
  founded_year?: number;
  website?: string;
}

export type ExploriumSignalType =
  | "funding_round"
  | "ipo_announcement"
  | "executive_hire"
  | "cost_cutting"
  | "legal_proceedings"
  | "new_partnership"
  | "new_product"
  | "office_opening"
  | "office_closing"
  | "m_and_a"
  | "outage"
  | "company_award"
  | "workforce_increase"
  | "workforce_decrease";

export interface ExploriumSignal {
  signal_type: ExploriumSignalType;
  detected_at: string;
  summary?: string;
  metadata?: Record<string, unknown>;
}

export interface ExploriumEnrichment {
  business_id: string;
  firmographics: {
    revenue_band?: string;
    employee_count?: number;
    industry?: string;
    founded_year?: number;
    company_type?: string;
    hq_city?: string;
    hq_state?: string;
    description?: string;
  };
  financials?: {
    revenue?: number;
    ebitda?: number;
    funding_total?: number;
    last_funding_round?: string;
    last_funding_date?: string;
  };
  technographics?: {
    technologies: string[];
  };
  workforce?: {
    headcount_trend?: "growing" | "stable" | "shrinking";
  };
  signals?: ExploriumSignal[];
}

export interface ExploriumMatchResult {
  business_id: string;
  match_confidence: number;
  name: string;
  domain?: string;
}

export interface ExploriumDiscoveryResult {
  businesses: ExploriumBusiness[];
  total: number;
  page: number;
  page_size: number;
}

// ── Internal HTTP helper ──────────────────────────────────────────────────────

async function callExplorium<T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  attempt = 1,
): Promise<T> {
  if (!API_KEY) {
    throw new Error("EXPLORIUM_API_KEY is not configured. Set it in .env.");
  }
  if (!PARTNER_ID) {
    throw new Error("EXPLORIUM_PARTNER_ID is not configured. Set it in .env.");
  }
  if (Date.now() < exploriumCooldownUntil) {
    throw new Error("Explorium circuit breaker open due to recent network/auth failure");
  }

  const url = `${BASE_URL}${path}`;
  const startMs = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method,
      headers: {
        "api_key": API_KEY,
        "X-Context-Partner-ID": PARTNER_ID,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startMs;

    if (!response.ok) {
      const errorBody = await response.text();
      if (response.status === 401 || response.status === 403) {
        exploriumCooldownUntil = Date.now() + CIRCUIT_BREAKER_COOLDOWN_MS;
      }
      if ((response.status === 429 || response.status >= 500) && attempt <= MAX_RETRIES) {
        const waitMs = RETRY_BASE_MS * 2 ** (attempt - 1);
        logger.warn(`[Explorium] ${method} ${path} → ${response.status} — retrying in ${waitMs}ms (attempt ${attempt}/${MAX_RETRIES})`);
        await sleep(waitMs);
        return callExplorium(method, path, body, attempt + 1);
      }
      logger.error("EXPLORIUM_API_ERROR", { path, status: response.status, latency_ms: latencyMs });
      throw new Error(`Explorium API error ${response.status}: ${errorBody.slice(0, 200)}`);
    }

    const data: T = await response.json();
    logger.info("EXPLORIUM_API_CALL", { path, method, status: response.status, latency_ms: latencyMs });
    return data;
  } catch (err: any) {
    const errCode = err?.code || err?.cause?.code || "";
    if (errCode === "ENOTFOUND" || errCode === "EAI_AGAIN") {
      exploriumCooldownUntil = Date.now() + CIRCUIT_BREAKER_COOLDOWN_MS;
      logger.warn("EXPLORIUM_DNS_CIRCUIT_OPEN", {
        event: "EXPLORIUM_DNS_CIRCUIT_OPEN",
        path,
        error_code: errCode,
        cooldown_ms: CIRCUIT_BREAKER_COOLDOWN_MS,
        status: "fallback",
      });
    }
    if (err.name === "AbortError") throw new Error(`Explorium API timeout after ${DEFAULT_TIMEOUT_MS}ms: ${path}`);
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Discover companies matching given filters.
 * @param filters   - firmographic/geographic/technographic filters
 * @param page      - 1-indexed page number
 * @param pageSize  - records per page (max 100)
 */
export async function discoverCompanies(
  filters: ExploriumBusinessFilters,
  page = 1,
  pageSize = 100,
): Promise<ExploriumDiscoveryResult> {
  return callExplorium<ExploriumDiscoveryResult>("POST", "/businesses/fetch", {
    filters,
    page,
    page_size: pageSize,
  });
}

/**
 * Get audience size estimate BEFORE fetching full records.
 * Use to budget API credits.
 */
export async function getDiscoveryStats(
  filters: ExploriumBusinessFilters,
): Promise<{ total_matches: number; estimated_credits: number }> {
  return callExplorium("POST", "/businesses/stats", { filters });
}

/**
 * Resolve company name + domain → canonical business_id.
 * @param name    - company name (required)
 * @param domain  - website domain (optional, improves accuracy)
 */
export async function matchBusiness(
  name: string,
  domain?: string,
): Promise<ExploriumMatchResult | null> {
  try {
    const entry: { name: string; domain?: string } = { name };
    if (domain) entry.domain = domain;
    const result = await callExplorium<{
      matched_businesses?: ExploriumMatchResult[];
      matches?: ExploriumMatchResult[];
      data?: ExploriumMatchResult[];
    }>("POST", "/businesses/match", { businesses_to_match: [entry] });
    return (
      result.matched_businesses?.[0] ??
      result.matches?.[0] ??
      result.data?.[0] ??
      null
    );
  } catch {
    return null;
  }
}

/**
 * Bulk match up to 1000 businesses in a single call.
 */
export async function bulkMatchBusinesses(
  entities: Array<{ name: string; domain?: string }>,
): Promise<Array<ExploriumMatchResult | null>> {
  const result = await callExplorium<{
    results: Array<{ matches: ExploriumMatchResult[] }>;
  }>("POST", "/businesses/bulk-match", { entities });
  return result.results.map((r) => r.matches?.[0] ?? null);
}

/**
 * Enrich a matched business with firmographics, financials, workforce, technographics.
 * @param businessId - canonical business_id from matchBusiness()
 */
export async function enrichBusiness(
  businessId: string,
): Promise<ExploriumEnrichment | null> {
  try {
    const result = await callExplorium<{ enrichments: ExploriumEnrichment[] }>(
      "POST",
      "/businesses/bulk-enrich",
      { business_ids: [businessId] },
    );
    return result.enrichments?.[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Bulk enrich up to 50 businesses per call.
 */
export async function bulkEnrichBusinesses(
  businessIds: string[],
): Promise<ExploriumEnrichment[]> {
  if (businessIds.length === 0) return [];
  const chunk = businessIds.slice(0, 50);
  const result = await callExplorium<{ enrichments: ExploriumEnrichment[] }>(
    "POST",
    "/businesses/bulk-enrich",
    { business_ids: chunk },
  );
  return result.enrichments ?? [];
}

/**
 * Fetch business signals/events for a matched business.
 * @param businessId   - canonical business_id
 * @param signalTypes  - filter to specific types (empty = all)
 * @param since        - only events after this ISO date
 */
export async function getBusinessSignals(
  businessId: string,
  signalTypes?: ExploriumSignalType[],
  since?: string,
): Promise<ExploriumSignal[]> {
  const result = await callExplorium<{ events: ExploriumSignal[] }>(
    "POST",
    "/businesses/events",
    { business_id: businessId, event_types: signalTypes, since },
  );
  return result.events ?? [];
}

/**
 * Enroll a business_id for real-time webhook push delivery.
 * Events will be POSTed to /api/webhooks/explorium.
 * @param businessId     - business to monitor
 * @param enrollmentKey  - internal lead ID for routing
 * @param signalTypes    - which events to watch
 */
export async function enrollBusinessForWebhooks(
  businessId: string,
  enrollmentKey: string,
  signalTypes: ExploriumSignalType[],
): Promise<{ enrollment_id: string; status: string }> {
  return callExplorium("POST", "/webhooks/enrollments", {
    business_id: businessId,
    enrollment_key: enrollmentKey,
    event_types: signalTypes,
    webhook_url: `${process.env.APP_BASE_URL ?? ""}/api/webhooks/explorium`,
  });
}

/**
 * Verify HMAC signature on incoming webhook payloads.
 * @param payload   - raw request body string
 * @param signature - X-Explorium-Signature header value
 */
export function verifyWebhookSignature(payload: string, signature: string): boolean {
  const webhookSecret = process.env.EXPLORIUM_WEBHOOK_SECRET ?? "";
  if (!webhookSecret) return false;
  const { createHmac } = require("crypto");
  const expected = createHmac("sha256", webhookSecret).update(payload).digest("hex");
  return signature === `sha256=${expected}`;
}

export interface ExploriumProspectContact {
  fullName: string;
  jobTitle?: string;
  email?: string | null;
  mobile?: string | null;
  linkedinUrl?: string | null;
}

/**
 * Purpose: Report whether Explorium API credentials are present in runtime env.
 * Inputs: None.
 * Outputs: true when both EXPLORIUM_API_KEY and EXPLORIUM_PARTNER_ID are configured.
 * Edge cases: Never logs or leaks secret values.
 */
export function isExploriumConfigured(): boolean {
  return Boolean(API_KEY && PARTNER_ID);
}

/**
 * Purpose: Fetch decision-maker contacts (name, title, email, mobile) for a company via Explorium.
 * Inputs: params - { businessId?, companyName?, domain? }.
 * Outputs: Array of normalized ExploriumProspectContact (empty array on missing config or non-fatal failure).
 * Edge cases: Gracefully matches businessId by name/domain if absent; attempts contact reveal if IDs are returned without direct email/phone; never throws.
 */
export async function fetchBusinessDecisionMakerContacts(params: {
  businessId?: string;
  companyName?: string;
  domain?: string;
}): Promise<ExploriumProspectContact[]> {
  if (!isExploriumConfigured()) return [];

  try {
    let businessId = params.businessId;
    if (!businessId && params.companyName) {
      const matched = await matchBusiness(params.companyName, params.domain);
      businessId = matched?.business_id;
    }
    if (!businessId && !params.companyName) return [];

    const filters: Record<string, unknown> = {
      job_level: ["cxo", "owner", "partner", "vp", "director"],
    };
    if (businessId) {
      filters.business_id = { values: [businessId] };
    } else if (params.companyName) {
      filters.company_name = { values: [params.companyName] };
    }

    const rawResponse = await callExplorium<{
      data?: Array<Record<string, unknown>>;
      prospects?: Array<Record<string, unknown>>;
      results?: Array<Record<string, unknown>>;
    }>("POST", "/prospects/fetch", {
      filters,
      page: 1,
      page_size: 5,
    });

    const rows =
      rawResponse?.data ?? rawResponse?.prospects ?? rawResponse?.results ?? [];
    if (!Array.isArray(rows) || rows.length === 0) return [];

    const extractContacts = (
      items: Array<Record<string, unknown>>,
    ): ExploriumProspectContact[] =>
      items
        .map((p) => {
          const fullName = String(
            p.full_name ||
              p.name ||
              [p.first_name, p.last_name].filter(Boolean).join(" ") ||
              "",
          ).trim();
          const email =
            (p.work_email || p.email || p.professional_email || null) as
              | string
              | null;
          const mobile =
            (p.mobile_phone || p.phone || p.direct_phone || null) as
              | string
              | null;
          const jobTitle = String(p.job_title || p.title || "").trim() || undefined;
          const linkedinUrl =
            String(p.linkedin_url || p.linkedin || "").trim() || null;
          return {
            fullName,
            jobTitle,
            email: typeof email === "string" ? email.trim() : null,
            mobile: typeof mobile === "string" ? mobile.trim() : null,
            linkedinUrl,
          };
        })
        .filter((c) => c.fullName && (c.email || c.mobile));

    let contacts = extractContacts(rows);
    if (contacts.length === 0) {
      const prospectIds = rows
        .map((r) => r.prospect_id || r.id)
        .filter((id): id is string => typeof id === "string" && id.length > 0)
        .slice(0, 5);
      if (prospectIds.length > 0) {
        try {
          const revealRes = await callExplorium<{
            data?: Array<Record<string, unknown>>;
            contacts?: Array<Record<string, unknown>>;
            enrichments?: Array<Record<string, unknown>>;
          }>("POST", "/prospects/contacts_information/bulk_enrich", {
            prospect_ids: prospectIds,
          });
          const revealRows =
            revealRes?.data ?? revealRes?.contacts ?? revealRes?.enrichments ?? [];
          if (Array.isArray(revealRows)) {
            contacts = extractContacts(revealRows);
          }
        } catch {
          // Non-fatal: contact reveal may require additional plan credits
        }
      }
    }

    return contacts;
  } catch (err: unknown) {
    logger.warn("[Explorium] Decision-maker contact lookup skipped", {
      event: "EXPLORIUM_PROSPECT_CONTACT_WARN",
      company: params.companyName,
      error: err instanceof Error ? err.message : String(err),
      status: "fallback",
    });
    return [];
  }
}

/**
 * FintekPro ICP (Ideal Customer Profile) for Indian B2B lead discovery.
 * Targets SMEs and growth-stage companies likely to need wealth advisory.
 */
export function buildFintekProICP(
  overrides: Partial<ExploriumBusinessFilters> = {},
): ExploriumBusinessFilters {
  return {
    country: "IN",
    employee_count_min: 20,
    employee_count_max: 5000,
    revenue_band: "1M+",
    city: [
      "Mumbai", "Delhi", "Bangalore", "Hyderabad", "Pune",
      "Chennai", "Ahmedabad", "Kolkata", "Surat", "Jaipur",
    ],
    industry: [
      "Financial Services", "Manufacturing", "Technology",
      "Healthcare", "Real Estate", "Pharmaceuticals", "FMCG",
      "Retail", "Logistics",
    ],
    ...overrides,
  };
}
